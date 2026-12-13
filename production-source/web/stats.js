// Training volume & progression statistics (v39).
//
// Everything here is DERIVED: pure functions over the journal's session
// records and the program modules' exercise definitions. Nothing in this file
// writes to the journal, and nothing stores a total — every figure is
// recomputed from the logged sets, so it can never disagree with history and
// re-finishing, editing or re-syncing a session can never double-count it.
//
// Counting rules (owner-approved, Dec 6 2026):
//  - Only COMPLETED sets count: a row with `done` set. Draft, incomplete and
//    skipped rows never count, in any tally.
//  - Tonnage (volume) = logged load x logged reps, for loaded work measured
//    in reps. Dumbbell work whose definition says the load is logged per hand
//    (`perHand`) counts both hands (x2). Unilateral work counts exactly as
//    logged per side — the logged sets already are per side, reps are never
//    doubled.
//  - Bodyweight, timed, distance and explosive work (jumps, throws, swings,
//    carries by time or distance) are tracked in SEPARATE tallies and never
//    enter tonnage.
//  - Stats follow the PERFORMED exercise: a swapped exercise is keyed by its
//    swap log key, the original by its own id, so the two stay distinct.
//
// "volumeVersion" in a journal row is the program's set-count generation
// marker (which generation of set counts the session was logged under); it is
// not a tonnage version and plays no part here.

const STATS_EXPLOSIVE_IDS = new Set(["broad-jump", "cmj", "db-jump", "assisted", "p-cmj", "p-db", "p-pogos"]);
const STATS_EXPLOSIVE_NAME = /\b(jumps?|throws?|slams?|bounds?|pogos?|hops?|toss|swings?|sprints?|snatch|jerk|clean|plyo|explosive)\b/i;
const STATS_DISTANCE_UNITS = new Set(["ft", "m", "yd", "in"]);
const STATS_E1RM_MAX_REPS = 12;
const statsNumber = value => value !== "" && value != null && Number.isFinite(Number(value));

// Which tally an exercise definition belongs to. The definition's own
// metadata (plyo/jump flags, weighted, unit) decides first; the explosive id
// list covers the original drill slots, and the name pattern is the last
// resort for explosive work a definition does not flag. Swaps share their
// slot's id, so the id list is only trusted for the slot's own original.
function statsExerciseKind(exercise) {
  if (!exercise) return "other";
  const swapped = !!exercise.logKey;
  if (exercise.plyo || exercise.jump || exercise.explosive ||
      (!swapped && STATS_EXPLOSIVE_IDS.has(exercise.id)) ||
      STATS_EXPLOSIVE_NAME.test(String(exercise.name ?? ""))) return "explosive";
  const unit = String(exercise.unit ?? "reps");
  if (unit === "sec" || unit === "min") return "timed";
  if (STATS_DISTANCE_UNITS.has(unit)) return "distance";
  if (unit !== "reps" && unit !== "reps/side") return "other";
  return exercise.weighted ? "loaded" : "bodyweight";
}

// Whether the logged load is per hand (both hands carry it). The exercise
// definition decides, never the name string.
function statsPerHand(exercise) {
  if (!exercise) return false;
  // A swap is built by spreading its slot's definition under the catalog
  // option, so its own perHand flag may be INHERITED from the slot (a seated
  // cable row swapped into a per-hand row slot would look per hand). What
  // counts is what the catalog option itself declares — the db() helper and
  // explicit perHand:true entries in swaps.js. An original is per hand when
  // its definition says so or when progression.js lists it (the rule the
  // load prescriptions use).
  if (exercise.challengeOnly) return exercise.perHand === true;
  if (exercise.logKey) {
    const option = (typeof swaps !== "undefined" ? swaps[exercise.id] ?? [] : []).find(candidate =>
      exercise.id + ":" + candidate.name.toLowerCase().replace(/[^a-z0-9]+/g, "-") === exercise.logKey);
    return option?.perHand === true;
  }
  return exercise.perHand === true || (typeof perHandLifts !== "undefined" && perHandLifts.has(exercise.id));
}

// Epley estimate of a one-rep max, for sets of up to 12 reps.
function statsEstimatedMax(load, reps) {
  if (!(load > 0) || !(reps >= 1) || reps > STATS_E1RM_MAX_REPS) return null;
  return Math.round(load * (1 + reps / 30) * 10) / 10;
}

// The default exercise lookup: every definition a session's rows could have
// been logged under (planned exercises and their swap alternatives), keyed
// by performed-exercise key. Built from the loaded program module.
function statsDefaultContext() {
  const cache = new Map();
  return {
    definitions(week, day, record) {
      const found = new Map();
      for (const original of journalExercises(week, day, record)) {
        found.set(exerciseLogKey(original), original);
        for (const option of (typeof performedSwapChoices === "function" ? performedSwapChoices(original) : swapChoices(original))) found.set(exerciseLogKey(option), option);
      }
      return found;
    },
    phaseStyle(week) {
      if (typeof cgaPhaseFor === "function") return cgaPhaseFor(week)?.style ?? "strength";
      return phases.find(phase => week >= phase.start && week < phase.end)?.style ?? "strength";
    },
    phaseName(week) {
      if (typeof cgaPhaseFor === "function") return cgaPhaseFor(week)?.name ?? "";
      return phases.find(phase => week >= phase.start && week < phase.end)?.name ?? "";
    },
    isDeloadWeek(week, record) {
      return (typeof cgaIsUnloadWeek === "function" && cgaIsUnloadWeek(week)) ||
        (typeof cgaTemplateUnload === "function" ? cgaTemplateUnload(week, record) : typeof unloadWeek !== "undefined" && week === unloadWeek) ||
        (typeof legacyUnload === "function" && !!legacyUnload(week, record));
    },
    blocks() { return statsBlocks(); },
    cache
  };
}

// Training blocks: a block ends after an "unloading" phase, so the Triphasic
// program has two (weeks 1-9, 10-17), the RPE template four, and programs
// with no unloading phase are one block.
function statsBlocks() {
  const blocks = [];
  let start = 0;
  const last = weeks.length;
  for (const phase of phases) {
    if (phase.style === "unloading") {
      blocks.push({start, end: Math.min(phase.end, last)});
      start = phase.end;
    }
  }
  if (start < last) blocks.push({start, end: last});
  return blocks.map((block, index) => ({...block, name: "Block " + (index + 1), index}));
}

// One session's derived summary. `record` is the journal row (read only).
function statsSessionSummary(key, record, ctx) {
  const [week, day] = key.split("-").map(Number);
  const definitions = ctx.definitions(week, day, record);
  const summary = {
    key, week, day, finished: record.finished ?? null,
    tonnage: 0, completedSets: 0,
    bodyweight: {sets: 0, reps: 0},
    timed: {sets: 0, seconds: 0},
    explosive: {sets: 0, reps: 0},
    distance: {},
    exercises: {}, rpeTotal: 0, rpeCount: 0, avgRpe: null,
    band: record.band ?? null
  };
  for (const [exerciseKey, rows] of Object.entries(record.sets ?? {})) {
    const exercise = definitions.get(exerciseKey);
    const kind = statsExerciseKind(exercise);
    const entry = {key: exerciseKey, id: exercise?.id ?? exerciseKey.split(":")[0], name: exercise?.name ?? exerciseKey,
      kind, tonnage: 0, sets: [], bestSet: null, bestEstimate: null};
    for (const [index, row] of Object.entries(rows ?? {})) {
      if (!row || !row.done) continue;
      const load = statsNumber(row.load) ? Number(row.load) : 0;
      const value = statsNumber(row.value) ? Number(row.value) : 0;
      if (!(value > 0)) continue;
      summary.completedSets++;
      if (statsNumber(row.rpe) && Number(row.rpe) > 0) {
        summary.rpeTotal += Number(row.rpe);
        summary.rpeCount++;
      }
      const set = {index: Number(index), load, value, rpe: statsNumber(row.rpe) ? Number(row.rpe) : null, volume: 0, estimate: null};
      if (kind === "loaded" && load > 0) {
        set.volume = load * value * (statsPerHand(exercise) ? 2 : 1);
        set.estimate = statsEstimatedMax(load, value);
        entry.tonnage += set.volume;
        summary.tonnage += set.volume;
        if (!entry.bestSet || set.load > entry.bestSet.load || (set.load === entry.bestSet.load && set.value > entry.bestSet.value)) {
          entry.bestSet = {load: set.load, value: set.value};
        }
        if (set.estimate !== null && (entry.bestEstimate === null || set.estimate > entry.bestEstimate)) entry.bestEstimate = set.estimate;
      } else if (kind === "loaded" || kind === "bodyweight") {
        // Loaded work logged at 0 lb is bodyweight work.
        summary.bodyweight.sets++;
        summary.bodyweight.reps += value;
      } else if (kind === "timed") {
        summary.timed.sets++;
        summary.timed.seconds += String(exercise.unit) === "min" ? value * 60 : value;
      } else if (kind === "distance") {
        summary.distance[exercise.unit] = (summary.distance[exercise.unit] ?? 0) + value;
      } else if (kind === "explosive") {
        summary.explosive.sets++;
        summary.explosive.reps += value;
      }
      entry.sets.push(set);
    }
    if (entry.sets.length) summary.exercises[exerciseKey] = entry;
  }
  summary.avgRpe = summary.rpeCount ? Math.round(summary.rpeTotal / summary.rpeCount * 10) / 10 : null;
  summary.context = statsSessionContext(summary, record, ctx);
  summary.tonnage = Math.round(summary.tonnage * 100) / 100;
  return summary;
}

// What kind of training period a session belongs to, for framing: a planned
// deload, an explosive-power phase, a recovery-tier (LOW readiness) day, or
// ordinary work. Deload wins, then recovery, then power.
function statsSessionContext(summary, record, ctx) {
  if (ctx.isDeloadWeek(summary.week, record) || ctx.phaseStyle(summary.week) === "unloading") return "deload";
  if (String(record.band ?? "").toLowerCase() === "low") return "recovery";
  if (ctx.phaseStyle(summary.week) === "power") return "power";
  return "normal";
}

// Every finished session, summarized and in chronological order. Sessions
// that are not finished never enter the history (and never earn anything).
function statsHistory(sessions, ctx = statsDefaultContext()) {
  const out = [];
  for (const [key, record] of Object.entries(sessions ?? {})) {
    if (!record?.finished || !/^\d+-\d+$/.test(key)) continue;
    out.push(statsSessionSummary(key, record, ctx));
  }
  out.sort((a, b) => a.finished.localeCompare(b.finished) || a.key.localeCompare(b.key, undefined, {numeric: true}));
  return out;
}

// Per-exercise progression keyed by performed-exercise key: best set,
// estimated top performance, volume over time and personal records. A
// personal record is a session whose best estimated max beats every EARLIER
// session's for the same performed exercise (the first appearance is the
// baseline, not a record). Deload sessions never set records.
function statsExerciseProgress(history) {
  const byKey = {};
  for (const session of history) {
    for (const entry of Object.values(session.exercises)) {
      if (entry.kind !== "loaded") continue;
      const item = byKey[entry.key] ??= {key: entry.key, name: entry.name, points: [], bestSet: null, bestEstimate: null, records: [], tonnage: 0};
      const point = {session: session.key, at: session.finished, tonnage: entry.tonnage,
        bestSet: entry.bestSet, estimate: entry.bestEstimate, context: session.context};
      const earlier = item.bestEstimate;
      item.points.push(point);
      item.tonnage += entry.tonnage;
      if (entry.bestSet && (!item.bestSet || entry.bestSet.load > item.bestSet.load ||
          (entry.bestSet.load === item.bestSet.load && entry.bestSet.value > item.bestSet.value))) item.bestSet = entry.bestSet;
      if (entry.bestEstimate !== null) {
        if (earlier !== null && entry.bestEstimate > earlier && session.context !== "deload") {
          item.records.push({session: session.key, at: session.finished, estimate: entry.bestEstimate, previous: earlier});
        }
        if (earlier === null || entry.bestEstimate > earlier) item.bestEstimate = entry.bestEstimate;
      }
    }
  }
  return byKey;
}

// ---- Periods -----------------------------------------------------------------

const statsLocalDate = iso => {
  const date = new Date(iso);
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0")].join("-");
};
const statsMonthLabel = key => {
  const [year, month] = key.split("-").map(Number);
  return new Date(year, month - 1, 1).toLocaleDateString(undefined, {month: "long", year: "numeric"});
};
const statsPeriodKinds = sessions => {
  const kinds = new Set(sessions.map(session => session.context));
  return ["deload", "recovery", "power"].filter(kind => kinds.has(kind));
};

function statsTotals(sessions) {
  const total = {tonnage: 0, sessions: sessions.length, completedSets: 0,
    bodyweight: {sets: 0, reps: 0}, timed: {sets: 0, seconds: 0}, explosive: {sets: 0, reps: 0}, distance: {}};
  let rpeTotal = 0, rpeCount = 0;
  for (const session of sessions) {
    total.tonnage += session.tonnage;
    total.completedSets += session.completedSets;
    total.bodyweight.sets += session.bodyweight.sets;
    total.bodyweight.reps += session.bodyweight.reps;
    total.timed.sets += session.timed.sets;
    total.timed.seconds += session.timed.seconds;
    total.explosive.sets += session.explosive.sets;
    total.explosive.reps += session.explosive.reps;
    for (const [unit, value] of Object.entries(session.distance)) total.distance[unit] = (total.distance[unit] ?? 0) + value;
    rpeTotal += session.rpeTotal;
    rpeCount += session.rpeCount;
  }
  total.tonnage = Math.round(total.tonnage * 100) / 100;
  total.avgRpe = rpeCount ? Math.round(rpeTotal / rpeCount * 10) / 10 : null;
  return total;
}

// The periods of one time frame, oldest first, each carrying its totals, the
// context kinds it contains, and a `baseline` period — the comparable prior
// period named on screen (week vs the previous program week, block vs the
// previous block, month vs the previous calendar month, session vs the
// previous session on the same training day). Lifetime has no baseline.
function statsPeriods(history, frame, ctx = statsDefaultContext()) {
  let groups = [];
  const add = (id, label, sessions, extra = {}) => groups.push({id, label, sessions, ...extra});
  if (frame === "session") {
    for (const session of history) add(session.key, `Week ${session.week + 1} · Day ${session.day + 1}`, [session], {slot: session.day});
  } else if (frame === "week") {
    const byWeek = new Map();
    for (const session of history) (byWeek.get(session.week) ?? byWeek.set(session.week, []).get(session.week)).push(session);
    for (const week of [...byWeek.keys()].sort((a, b) => a - b)) add("w" + week, `Week ${week + 1}`, byWeek.get(week), {index: week});
  } else if (frame === "month") {
    const byMonth = new Map();
    for (const session of history) {
      const month = statsLocalDate(session.finished);
      (byMonth.get(month) ?? byMonth.set(month, []).get(month)).push(session);
    }
    for (const month of [...byMonth.keys()].sort()) {
      const [year, number] = month.split("-").map(Number);
      add("m" + month, statsMonthLabel(month), byMonth.get(month), {index: year * 12 + number});
    }
  } else if (frame === "block") {
    for (const block of ctx.blocks()) {
      const sessions = history.filter(session => session.week >= block.start && session.week < block.end);
      if (sessions.length) add("b" + block.index, block.name, sessions, {index: block.index});
    }
  } else {
    add("lifetime", "Lifetime", history);
  }
  groups = groups.map(group => ({...group, totals: statsTotals(group.sessions), kinds: statsPeriodKinds(group.sessions)}));
  groups.forEach((group, position) => {
    if (frame === "week" || frame === "month" || frame === "block") {
      group.baseline = groups[position - 1]?.index === group.index - 1 ? groups[position - 1] : null;
    } else if (frame === "session") {
      let previous = null;
      for (let back = position - 1; back >= 0; back--) {
        if (groups[back].slot === group.slot) { previous = groups[back]; break; }
      }
      group.baseline = previous;
    } else group.baseline = null;
  });
  // Cumulative tonnage across the frame's periods, oldest first.
  let running = 0;
  for (const group of groups) {
    running += group.totals.tonnage;
    group.cumulative = Math.round(running * 100) / 100;
  }
  return groups;
}

// Percentage change of volume against the baseline period, one decimal; null
// when there is no comparable baseline or it carried no tonnage to compare.
function statsChange(period) {
  const base = period?.baseline?.totals?.tonnage;
  if (!period || !(base > 0)) return null;
  return Math.round((period.totals.tonnage - base) / base * 1000) / 10;
}

// ---- Adaptive framing --------------------------------------------------------
//
// Copy rules: a change in volume is context, never a verdict. Planned lighter
// periods (deload, recovery tier, explosive power) are framed neutrally or
// positively; no wording asks the member to beat a figure, protects a streak
// or chases load. test-harness/framing.check.mjs enforces the banned wording.

const STATS_FRAMING_NOTES = {
  deload: "Planned lighter week — lower volume is the point of a deload.",
  recovery: "Recovery-tier day — lighter by design.",
  power: "Explosive-power phase — jumps and throws are tracked separately, so lifted volume runs lower by design."
};

function statsFramingFor(period) {
  const change = statsChange(period);
  const baselineName = period?.baseline?.label ?? null;
  const kinds = period?.kinds ?? [];
  const baseKinds = period?.baseline?.kinds ?? [];
  const lines = [];
  let changeText = null;
  if (change !== null && baselineName) {
    const sign = change > 0 ? "+" : "";
    changeText = `${sign}${change}% vs ${baselineName}`;
  } else if (period && period.totals.sessions && period.id !== "lifetime") {
    changeText = "No earlier period to compare yet";
  }
  const lighterKind = ["deload", "recovery", "power"].find(kind => kinds.includes(kind));
  if (lighterKind) {
    lines.push(period.sessions.every(session => session.context === lighterKind) ?
      STATS_FRAMING_NOTES[lighterKind] : "Includes planned lighter work, so a lower total is expected.");
  }
  if (!lines.length && change !== null) {
    if (baseKinds.length) lines.push(`${baselineName} included planned lighter work, so differences are expected.`);
    else if (change < 0) lines.push("Lower weeks are a normal part of training.");
  }
  const rpe = period?.totals?.avgRpe;
  if (rpe !== null && rpe !== undefined && rpe >= 9) lines.push("Effort ran high — recovery is part of progress.");
  return {change, baseline: baselineName, changeText, lines, tone: "neutral", lighter: kinds.length > 0};
}

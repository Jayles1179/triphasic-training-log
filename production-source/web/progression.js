const validNumber = value => value !== "" && value != null && Number.isFinite(Number(value));

const progressiveLifts = new Set([
  "squat", "bench", "deadlift", "lunge", "row", "press", "face", "pulldown", "step-up", "incline-db", "db-rdl", "ring-row",
  // Megan's program (v23): her weighted originals progress the same way.
  "goblet-squat", "db-bench", "hip-thrust", "split-squat", "kb-deadlift", "cable-row", "cable-kickback"
]);
const perHandLifts = new Set(["lunge", "row", "step-up", "incline-db", "db-rdl", "db-bench", "split-squat"]);
const originalMainSets = [
  [3,4,4,4,4,3,3],
  [3,4,4,4,4,4,4],
  [3,3,3,3,3,3,2]
];

function previousLiftRecord(sessions, week, day, current) {
  const searchDays = [day,...[0,1,2].filter(index=>index!==day)];
  for (let prior = week - 1; prior >= 0; prior--) {
    if (typeof cgaTemplateUnload === "function" ? cgaTemplateUnload(prior,sessions[`${prior}-${day}`]) : prior===unloadWeek) continue;
    for (const priorDay of searchDays) {
      const session = sessions[`${prior}-${priorDay}`];
      if (!session?.finished || legacyUnload(prior,session)) continue;
      const original = journalExercises(prior,priorDay,session).find(lift => lift.id === current.id);
      if (!original) continue;
      const exercise = substitutedExercise(original,current.logKey);
      if (exerciseLogKey(exercise)!==exerciseLogKey(current)) continue;
      const sets = Object.values(session.sets[exerciseLogKey(exercise)] ?? {})
        .filter(row => validNumber(row?.load) && Number(row.load) >= 0 &&
          validNumber(row?.value) && Number(row.value) >= 0)
        .map(row => ({load:Number(row.load),reps:Number(row.value),
          rpe:validNumber(row.rpe) && Number(row.rpe) >= 1 && Number(row.rpe) <= 10 ? Number(row.rpe) : null}));
      if (!sets.length) continue;

      const legacy = !exercise.logKey && ["squat","bench","deadlift"].includes(exercise.id) && !session.volumeVersion;
      const oldAccessorySets = {"step-up":2,lunge:2,press:2,pulldown:2};
      const expectedSets = legacy ? (originalMainSets[priorDay][prior] ?? exercise.sets) :
        (session.volumeVersion ?? 0)<3 ? oldAccessorySets[exercise.id] ?? exercise.sets : exercise.sets;
      let target = exercise.target;
      if (exercise.logKey && (session.volumeVersion ?? 0)<3 && exercise.repOffset) target = original.target;
      if (legacy && (prior === 0 || (priorDay === 2 && prior === 1))) target = 4;
      if (legacy && priorDay === 2 && prior === 6) target = 2;
      return {week:prior,exercise,sets,expectedSets,target};
    }
  }
  return null;
}

function liftMethod(week,id) {
  if (week>unloadWeek) return weeks[week].phase;
  if (week<2) return "eccentric";
  if (week<4) return "paused";
  if ((week===5 || week===6) && id==="squat") return "French Contrast";
  return "speed";
}

// A lighter session is a fresh prescription, not permission to increase from
// last week's higher effort target. This only adjusts today's advice; seed
// history remains untouched. Unknown effort cannot qualify for an increase.
function capAdjustedStartingLoad(weight, reference, cap, previousCap, rows, increment, floor=increment) {
  if (!validNumber(cap) || !validNumber(previousCap) || Number(cap) >= Number(previousCap)) return null;
  const harder = rows.some(row => validNumber(row.rpe) && Number(row.rpe) > Number(cap));
  const limit = harder ? Math.min(reference,Math.max(floor, Math.floor(reference / increment) * increment - increment)) : reference;
  return Math.min(weight, limit);
}

// Delegate the program-specific seed algorithm unchanged; apply the present
// cap to its exact-key prior session, with the same newest-slot ordering.
function capAdjustedTemplateAdvice(sessions, week, day, exercise, advice) {
  if (!advice || !validNumber(exercise.cap) || !validNumber(advice.weight) ||
      !validNumber(advice.attempted) || advice.direction === "Work up") return advice;
  const keys = Object.keys(sessions ?? {}).filter(key => {
    const [w,d] = key.split("-").map(Number);
    return w < week || (w === week && d < day);
  }).sort((a,b) => {
    const [aw,ad] = a.split("-").map(Number), [bw,bd] = b.split("-").map(Number);
    return bw-aw || bd-ad;
  });
  for (const key of keys) {
    const record = sessions[key];
    if (!record?.finished) continue;
    const rows = Object.values(record.sets?.[exercise.logKey ?? exercise.id] ?? {})
      .filter(row => Number(row?.load) > 0);
    if (!rows.length) continue;
    const [w,d] = key.split("-").map(Number);
    const base = typeof rpeUnadapted === "function" ? rpeUnadapted(record) :
      typeof athUnadapted === "function" ? athUnadapted(record) :
      typeof conjUnadapted === "function" ? conjUnadapted(record) : record;
    const original = journalExercises(w,d,base).find(entry => entry.id === exercise.id);
    if (!original) return advice;
    const deployed = exercise.logKey && typeof swapChoices === "function"
      ? ((typeof performedSwapChoices === "function" ? performedSwapChoices(original) : swapChoices(original))
        .find(option => option.logKey === exercise.logKey) ?? original) : original;
    const reference = Number(advice.attempted);
    const increment = exercise.perHand ? 2.5 : 5;
    const adjusted = capAdjustedStartingLoad(Number(advice.weight), reference, exercise.cap, deployed.cap,
      rows.filter(row => Number(row.load) === reference), increment,
      typeof rpeLoadFloor === "function" ? rpeLoadFloor(exercise) :
      typeof athLoadFloor === "function" ? athLoadFloor(exercise) :
      typeof conjLoadFloor === "function" ? conjLoadFloor(exercise) : increment);
    if (adjusted === null) return advice;
    return {...advice, weight:adjusted, direction:adjusted < reference ? "down" : "hold",
      reason: "Today's lower effort cap takes priority. Start conservatively and adjust by feel."};
  }
  return advice;
}

function recommendLift(sessions, week, day, exercise) {
  // The readiness templates (RPE, Athlete and Conjugate) run their own
  // percentage-table progression (defined in their program modules);
  // every other program takes the stock path below.
  if (typeof programMeta !== "undefined" && ["rpe", "athlete", "furnace", "conjugate", "functional", "essentials", "alloy", "tut", "ignition", "cobalt", "vise"].includes(programMeta.program) &&
      typeof rpeRecommendLift === "function") return capAdjustedTemplateAdvice(sessions, week, day, exercise, rpeRecommendLift(sessions, week, day, exercise));
  if (!exercise.weighted || !progressiveLifts.has(exercise.id)) return null;
  const last = previousLiftRecord(sessions,week,day,exercise);
  if (!last) return null;

  const {id} = exercise;
  const previousCap = last.exercise.cap ?? 8;
  const hardest = Math.max(0,...last.sets.map(set => set.rpe ?? 0));
  const attempted = Math.max(...last.sets.map(set => set.load));
  const successful = last.sets.filter(set => set.reps >= last.target);
  const best = successful.length ? Math.max(...successful.map(set => set.load)) : null;
  const setbacks = last.sets.filter(set => set.reps < last.target || (set.rpe ?? 0) > previousCap);
  const tempoWork = !!last.exercise.tempoGuidance;
  const increment = (tempoWork || exercise.tempoGuidance) && exercise.perHand ? 2.5 : 5;
  let weight = best ?? attempted;
  let reason;

  if (setbacks.length) {
    weight = Math.min(weight,Math.max(0,Math.min(...setbacks.map(set => set.load)) - increment));
    reason = "You missed the rep target or exceeded the effort cap.";
  } else if (last.sets.length < last.expectedSets) {
    reason = "Only part of the lift was logged, so repeat your heaviest successful weight.";
  } else {
    const topSets = successful.filter(set => set.load === best);
    const effortSets = tempoWork ? last.sets : topSets;
    const effortSupportsIncrease = effortSets.every(set => set.rpe !== null && set.rpe <= previousCap - 1);
    if (hardest < previousCap && effortSupportsIncrease) {
      weight += increment;
      reason = "You hit every set and had room to progress at your top weight.";
    } else {
      reason = hardest >= previousCap ? "You reached the effort cap, so repeat the load." :
        effortSets.some(set=>set.rpe===null) ? "Log your RPE at the working weight to qualify for an increase." :
        "You hit the reps at your top weight. Repeat it to build consistency.";
    }
  }

  const roundDown = load => Math.floor(load/increment)*increment;
  if (typeof cgaTemplateUnload === "function" ? cgaTemplateUnload(week) : week===unloadWeek) {
    const deloadLimit = roundDown((best ?? attempted) * 0.85);
    weight = Math.min(weight,deloadLimit,exercise.high ?? exercise.low ?? Infinity);
    if (id==="step-up" && !exercise.logKey) weight = 0;
    reason = "Keep the load light for the deload.";
  } else if (exercise.target > last.target+1) {
    weight = Math.min(weight,roundDown((best ?? attempted)*0.9),exercise.high ?? Infinity);
    reason = "Start lighter for the higher rep target.";
  } else if (["squat","bench","deadlift"].includes(id) && liftMethod(week,id)!==liftMethod(last.week,id)) {
    const phaseLimit = exercise.tempoGuidance ? exercise.low : exercise.high;
    const priorLimit = exercise.tempoGuidance ? Math.max(0,(best ?? attempted) - increment) :
      week>=15 && last.week<15 ? roundDown((best ?? attempted)*0.85) : best ?? attempted;
    weight = Math.min(weight,priorLimit,phaseLimit ?? Infinity);
    reason += " Use a conservative load for the new lifting phase.";
  } else if (id==="deadlift" && exercise.cap < previousCap) {
    weight = Math.min(weight,best ?? attempted,exercise.low ?? Infinity);
    reason += " This session has a lower effort target.";
  }

  const cappedWeight = capAdjustedStartingLoad(weight, best ?? attempted, exercise.cap, previousCap,
    last.sets.filter(set => set.load === (best ?? attempted)), increment,
    !exercise.logKey && ["squat","bench","deadlift"].includes(id) ? 45 : increment);
  if (cappedWeight !== null) {
    weight = cappedWeight;
    reason += " Today's lower effort cap takes priority; start conservatively and adjust by feel.";
  }
  const direction = weight > attempted ? "Increase" : weight < attempted ? "Reduce" : "Hold";
  const units = (exercise.logKey ? exercise.perHand : perHandLifts.has(id)) ? " lb per hand" : " lb";
  return {weight,units,direction,attempted,week:last.week+1,reason};
}

// Within-session progression (v21): where recommendLift looks at the last
// finished session to set a starting weight, this looks at the set just
// logged in THIS session and suggests the next set's weight. It is a pure
// function of the exercise (the active one — a substitute shares its slot's
// id, rep target and RPE cap through swapChoices) and the logged set
// {load, reps, rpe} as numbers (rpe may be null). Advisory only: nothing
// here writes to the journal.
//
// The adjustment is a percentage of the load just lifted, driven by the
// worse of two signals — how the set's RPE compares to the exercise's cap,
// and how its reps compare to the target (repsShort, never below 0; extra
// reps do not push past the RPE bands). RPE is logged in half steps, so the
// bands are ranges:
//   RPE >= cap+2, or reps missed by 2+  ->  -7.5%  (-10% when both are true)
//   RPE over the cap (any amount), or exactly 1 rep short
//                                       ->  -2.5%  (-5% when RPE >= cap+1
//                                            and the set was also short)
//   RPE at the cap, or up to half a point under it, reps met -> hold
//   RPE a full point or more under the cap, reps met -> +2.5%
//   RPE two or more points under the cap, reps met   -> +5%
// A set that missed reps never earns an increase, however easy it felt.
// The percentage is rounded to the app's loadable increments — 5 lb, or
// 2.5 lb per hand for per-hand lifts (recommendLift reserves the 2.5 step
// for tempo per-hand work between sessions; within a session the finer
// grid is what lets a percentage of a dumbbell load move at all) — and an
// adjustment always moves at least one increment. The result never drops
// below 45 lb (an empty bar) for the original barbell lifts, or below one
// increment for anything else, so it is always a positive, loadable weight.
// No RPE, no suggestion: the app already nudges logging RPE to qualify.
function nextSetSuggestion(exercise, set) {
  // The readiness templates (RPE, Athlete and Conjugate) run their own
  // percentage-table suggestion (defined in their program modules);
  // every other program takes the stock path below.
  if (typeof programMeta !== "undefined" && ["rpe", "athlete", "furnace", "conjugate", "functional", "essentials", "alloy", "tut", "ignition", "cobalt", "vise"].includes(programMeta.program) &&
      typeof rpeNextSetSuggestion === "function") return rpeNextSetSuggestion(exercise, set);
  if (!exercise?.weighted || !progressiveLifts.has(exercise.id)) return null;
  if (!validNumber(set?.load) || !validNumber(set?.reps) || !validNumber(set?.rpe)) return null;
  const load = Number(set.load);
  if (!(load > 0)) return null;
  const reps = Number(set.reps);
  const rpe = Number(set.rpe);
  if (reps < 0 || rpe < 1 || rpe > 10 || !validNumber(exercise.cap)) return null;
  const cap = Number(exercise.cap);
  const repsShort = validNumber(exercise.target) ? Math.max(0,Number(exercise.target) - reps) : 0;
  const delta = rpe - cap;
  let pct;
  if (delta >= 2 || repsShort >= 2) pct = delta >= 2 && repsShort >= 2 ? -10 : -7.5;
  else if (repsShort === 1) pct = delta >= 1 ? -5 : -2.5;
  else if (delta > 0) pct = -2.5;
  else if (delta <= -2) pct = 5;
  else if (delta <= -1) pct = 2.5;
  else pct = 0;
  const perHand = exercise.logKey ? !!exercise.perHand : perHandLifts.has(exercise.id);
  const increment = perHand ? 2.5 : 5;
  let weight = Math.round(load * (1 + pct/100) / increment) * increment;
  if (pct !== 0 && weight === load) weight = load + Math.sign(pct) * increment;
  const floor = !exercise.logKey && ["squat","bench","deadlift"].includes(exercise.id) ? 45 : increment;
  weight = Math.max(floor,weight);
  let reason;
  if (weight === load) {
    reason = pct === 0 ? `hold — RPE ${rpe} ${delta === 0 ? "at" : "just under"} the cap` :
      "hold — no loadable step to move to";
    pct = 0;
  } else if (pct > 0) {
    reason = `up ${pct}% — RPE ${rpe} left room to push`;
  } else {
    const drivers = [];
    if (delta >= 2) drivers.push(`RPE ${rpe} was well over the cap`);
    else if (delta > 0) drivers.push(`RPE ${rpe} was over the cap`);
    if (repsShort >= 2) drivers.push(`${repsShort} reps short of the target`);
    else if (repsShort === 1) drivers.push("one rep short of the target");
    reason = `down ${-pct}% — ${drivers.join(" and ")}`;
  }
  return {weight, units:perHand ? " lb per hand" : " lb", pct,
    direction:pct > 0 ? "Increase" : pct < 0 ? "Reduce" : "Hold", reason};
}

// The most recent logged set of an exercise in a session record, at an
// index before beforeIndex — the set a within-session suggestion for that
// index keys off. "Logged" mirrors setRecorded in app.js: a result value,
// plus a load for weighted work. Draft rows with partial entries do not
// count. Returns {load, reps, rpe} as numbers (rpe null when unlogged), or
// null. Pure: it reads the record and never mutates it.
function loggedSetRow(record, exercise, beforeIndex) {
  const rows = record?.sets?.[exerciseLogKey(exercise)] ?? {};
  for (let index = beforeIndex - 1; index >= 0; index--) {
    const row = rows[index];
    if (!row || !validNumber(row.value) || Number(row.value) < 0 ||
        (exercise.weighted && (!validNumber(row.load) || Number(row.load) < 0))) continue;
    return {load:Number(row.load), reps:Number(row.value),
      rpe:validNumber(row.rpe) && Number(row.rpe) >= 1 && Number(row.rpe) <= 10 ? Number(row.rpe) : null};
  }
  return null;
}

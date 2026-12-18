// 8-week training cycles — every template (Jason, 2026-12-13; queue task 50).
//
// Every template now runs in 8-week cycles, up to 6 cycles (48 weeks). Data
// keys stay the real week ("<week>-<day>", week 0-47), so nothing a member
// has logged moves. This layer translates a real week into the template's
// own ("base") week at the few shared entry points that read a template's
// week tables, so the templates themselves are unchanged.
//
//  * Cycle c = floor(week / 8), cycle week k = week % 8.
//  * Base week: Forged runs "Triphasic 8" — weeks 1-2 eccentric, 3-4
//    isometric (4 is the unload), 5 concentric, 6-7 power, 8 unload + retest
//    — taken from its original weeks [0,1,2,3,4,6,7,8]. Every other template
//    uses its own first eight weeks (k).
//  * Members past week 8 continue in cycle 2: a real week 9-17 is simply
//    cycle 2. A day that was already started or finished under the old
//    plan (no cycleVersion stamp) keeps the old plan's week, so history
//    never changes; every new day is stamped cycleVersion 1.
//  * The pivot: from cycle 2 on, accessories start as one of their listed
//    alternatives (cycle 2 the first, cycle 3 the second, ...) through the
//    existing planned-swap mechanism. Main lifts, power work, benchmarks
//    and anything already swapped stay. Research: systematic, not random,
//    exercise variation (Kassiano et al. 2022, J Strength Cond Res
//    36:1753).
//
// Loads after the program script, engine.js, conditioning.js, swaps.js and
// progression.js, and before unload.js (which applies the unload weeks on
// top of these cycles).

const CGA_CYCLE_WEEKS = 8;
const CGA_MAX_CYCLES = 6;
const CGA_TOTAL_WEEKS = CGA_CYCLE_WEEKS * CGA_MAX_CYCLES;
const cgaForgedCycleMap = [0, 1, 2, 3, 4, 6, 7, 8];
const cgaTemplateWeekCount = typeof weeks !== "undefined" && Array.isArray(weeks) ? weeks.length : CGA_CYCLE_WEEKS;

function cgaTemplateName() {
  return typeof programMeta !== "undefined" && programMeta?.program ? programMeta.program : "triphasic";
}
function cgaCycleOf(week) { return Math.floor(Number(week) / CGA_CYCLE_WEEKS); }
function cgaCycleWeek(week) { return ((Number(week) % CGA_CYCLE_WEEKS) + CGA_CYCLE_WEEKS) % CGA_CYCLE_WEEKS; }
function cgaMappedWeek(week) {
  const k = cgaCycleWeek(week);
  return cgaTemplateName() === "triphasic" ? cgaForgedCycleMap[k] : k;
}
function cgaRecordStarted(record) {
  return !!(record && (record.finished || record.workoutStartedAt || record.circuitStartedAt || Object.keys(record.sets ?? {}).length));
}
// A day started under the old plan keeps the old plan's week.
function cgaLegacyRecord(week, record) {
  return !!record && !record.cycleVersion && cgaRecordStarted(record) &&
    Number(week) < cgaTemplateWeekCount && cgaMappedWeek(week) !== Number(week);
}
function cgaBaseWeek(week, record) {
  const w = Number(week);
  if (!Number.isFinite(w)) return week;
  if (cgaLegacyRecord(w, record)) return w;
  return cgaMappedWeek(w);
}
function cgaWeekLabel(week) {
  const c = cgaCycleOf(week), k = cgaCycleWeek(week);
  return c === 0 ? `Week ${k + 1}` : `Cycle ${c + 1} · Week ${k + 1}`;
}
// Phases for one 8-week cycle, as cycle-week ranges [start, end).
function cgaCyclePhases() {
  const list = typeof phases !== "undefined" && Array.isArray(phases) ? phases : [];
  if (cgaTemplateName() === "triphasic") {
    const style = index => list[index]?.style ?? "strength";
    return [
      { name: list[0]?.name ?? "Tempo Strength", style: style(0), start: 0, end: 2 },
      { name: list[1]?.name ?? "Strength Capacity", style: style(1), start: 2, end: 4 },
      { name: list[2]?.name ?? "Explosive Power", style: style(2), start: 4, end: 7 },
      { name: "Unload + retest", style: "unloading", start: 7, end: 8 }
    ];
  }
  return list.filter(phase => phase.start < CGA_CYCLE_WEEKS)
    .map(phase => ({ ...phase, start: Math.max(0, phase.start), end: Math.min(CGA_CYCLE_WEEKS, phase.end) }))
    .filter(phase => phase.end > phase.start);
}
function cgaPhaseFor(week) {
  const k = cgaCycleWeek(week);
  return cgaCyclePhases().find(phase => k >= phase.start && k < phase.end) ?? null;
}
function cgaWeekInfo(week, record) {
  const base = cgaBaseWeek(week, record);
  return (typeof weeks !== "undefined" && weeks[base]) || (typeof weeks !== "undefined" && weeks[cgaCycleWeek(week)]) || {};
}
// Cycles to show: every cycle that holds a record, plus the next one once
// the latest cycle's last week has a finished day ("the next cycle appears
// when one ends"), and always the cycle of the viewed week.
function cgaVisibleCycles(sessions, viewedWeek) {
  let latest = 0;
  for (const [key, record] of Object.entries(sessions ?? {})) {
    const w = Number(key.split("-")[0]);
    if (Number.isFinite(w) && cgaRecordStarted(record)) latest = Math.max(latest, cgaCycleOf(w));
  }
  const lastWeek = latest * CGA_CYCLE_WEEKS + CGA_CYCLE_WEEKS - 1;
  const ended = Object.entries(sessions ?? {}).some(([key, record]) => Number(key.split("-")[0]) === lastWeek && record?.finished);
  const count = Math.min(CGA_MAX_CYCLES, Math.max(latest + 1 + (ended ? 1 : 0), cgaCycleOf(viewedWeek ?? 0) + 1));
  return Array.from({ length: count }, (_, index) => index);
}

// --- The pivot: accessories rotate each new cycle ---------------------------
const cgaMainLiftIds = new Set([
  "squat", "bench", "deadlift", "squat-primer", "broad-jump", "cmj", "db-jump", "assisted", "p-cmj", "p-db", "p-pogos",
  "goblet-squat", "row", "kb-deadlift",
  // Functional Performance: the paired strength lifts and the power drills
  "fp-split", "fp-dbbench", "fp-slrdl", "fp-row", "fp-step", "fp-reverse", "fp-lateral", "fp-csrow", "fp-pullup", "fp-pulldown",
  "fp-kneelpress", "fp-jump", "fp-bound", "fp-hop", "fp-march", "fp-slam",
  // ALLOY: the main lifts, power openers and engine finishers stay; the
  // unilateral pair and core move pivot each new cycle.
  "al-squat", "al-goblet", "al-rdl", "al-dbrdl", "al-bench", "al-dbbench", "al-boxsquat", "al-bridge", "al-incline",
  "al-boxjump", "al-squatjump", "al-snapdown", "al-march", "al-kbswing", "al-dbswing", "al-mbpass", "al-plyopush",
  "ig-squat", "ig-goblet", "ig-rdl", "ig-dbrdl", "ig-bench", "ig-dbbench",
  "ig-box", "ig-bridge", "ig-incline", "ig-jump", "ig-rise", "ig-squat-easy", "ig-swing", "ig-snap", "ig-hinge-easy", "ig-throw", "ig-fastpush", "ig-wall",
  "al-fin-carry", "al-fin-lunge", "al-fin-wallball", "al-fin-thruster"
]);
function cgaIsMainWork(exercise) {
  const id = String(exercise?.id ?? "");
  const detail = String(exercise?.detail ?? "");
  // Foundry (essentials) is a beginner program: its four movement patterns
  // are its main lifts, and beginners progress best on the same lifts.
  if (cgaTemplateName() === "essentials") return true;
  return cgaMainLiftIds.has(id) || exercise?.conjMain === true || exercise?.anchor === true ||
    /^(Main lift|Power block|Anchor)/i.test(detail) || /\b(clean|snatch|jerk)\b/i.test(exercise?.name ?? "") ||
    id.includes("benchmark") || id.startsWith("conj-test-") ||
    exercise?.plyo === true || (Number(exercise?.jump) > 0);
}
// A new cycle never adds a harder implement: no barbell or Olympic lift
// replaces an accessory that was not already one.
function cgaPivotOptionAllowed(exercise, option) {
  if (/\b(clean|snatch|jerk)\b/i.test(option.name)) return false;
  if (/barbell/i.test(option.name) && !/barbell/i.test(exercise.name)) return false;
  return true;
}
function cgaPivotSession(session, week, record) {
  const c = cgaCycleOf(week);
  if (!session || !Array.isArray(session.exercises) || c < 1 || cgaLegacyRecord(week, record) || typeof swapChoices !== "function") return session;
  const exercises = session.exercises.map(exercise => {
    if (exercise.plannedSwap || cgaIsMainWork(exercise)) return exercise;
    const options = swapChoices(exercise).filter(option => !option.challengeOnly &&
      (typeof swapOptionVisible !== "function" || swapOptionVisible(option)) &&
      (option.weighted ?? exercise.weighted) === exercise.weighted && cgaPivotOptionAllowed(exercise, option));
    if (!options.length) return exercise;
    const pick = options[(c - 1) % options.length];
    return { ...exercise, plannedSwap: pick.logKey, cyclePivot: pick.name };
  });
  return { ...session, exercises };
}

// --- Translate real weeks at the shared entry points ------------------------
let cgaInTemplate = 0;
function cgaTranslated(original, weekArg = 0, recordArg = -1) {
  return function (...args) {
    if (cgaInTemplate) return original.apply(this, args);
    const mapped = [...args];
    mapped[weekArg] = cgaBaseWeek(args[weekArg], recordArg >= 0 ? args[recordArg] : undefined);
    cgaInTemplate++;
    try { return original.apply(this, mapped); } finally { cgaInTemplate--; }
  };
}
const cgaTemplateSessionBuilder = getSession;
// eslint-disable-next-line no-global-assign
getSession = function (week, day, record) {
  if (cgaInTemplate) return cgaTemplateSessionBuilder(week, day, record);
  cgaInTemplate++;
  let session;
  try { session = cgaTemplateSessionBuilder(cgaBaseWeek(week, record), day, record); } finally { cgaInTemplate--; }
  if (!session) return session;
  const pivoted = cgaPivotSession(session, week, record);
  return { ...pivoted, cycle: cgaCycleOf(week) + 1, cycleWeek: cgaCycleWeek(week) + 1 };
};
if (typeof rpeDeployPlan === "function") rpeDeployPlan = cgaTranslated(rpeDeployPlan, 0, 2);
if (typeof conjugateDeployStamps === "function") conjugateDeployStamps = cgaTranslated(conjugateDeployStamps, 0);
if (typeof conjugateFinishStamps === "function") conjugateFinishStamps = cgaTranslated(conjugateFinishStamps, 0, 2);
if (typeof conjMeRow === "function") conjMeRow = cgaTranslated(conjMeRow, 0);
if (typeof meganConditioningPlans === "function") meganConditioningPlans = cgaTranslated(meganConditioningPlans, 0);
if (typeof weekProfile === "function") weekProfile = cgaTranslated(weekProfile, 0);
if (typeof liftMethod === "function") liftMethod = cgaTranslated(liftMethod, 0);
if (typeof recommendedConditioning === "function") recommendedConditioning = cgaTranslated(recommendedConditioning, 0);
// The template's own unload week (Forged base week 8, Megan 7, ...).
function cgaTemplateUnload(week, record) {
  return typeof unloadWeek !== "undefined" && unloadWeek >= 0 && cgaBaseWeek(week, record) === unloadWeek;
}
// Week dropdowns (Exercise Swaps, Conditioning): the viewed cycle's weeks.
function cgaCycleWeekOptions(selected) {
  const start = cgaCycleOf(selected) * CGA_CYCLE_WEEKS;
  return Array.from({ length: CGA_CYCLE_WEEKS }, (_, offset) => {
    const index = start + offset;
    const info = cgaWeekInfo(index);
    return `<option value="${index}" ${index === Number(selected) ? "selected" : ""}>${cgaWeekLabel(index)} · ${info.phase ?? cgaPhaseFor(index)?.name ?? ""}</option>`;
  }).join("");
}

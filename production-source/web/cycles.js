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
//  * The pivot: accessories rotate every two weeks through their listed
//    alternatives (see cgaPivotSession), and each new cycle starts one step
//    further on (cycle 2 the first alternative, cycle 3 the second, ...),
//    through the existing planned-swap mechanism. Main lifts, power work, benchmarks
//    and anything already swapped stay. Research: systematic, not random,
//    exercise variation (Kassiano et al. 2022, J Strength Cond Res
//    36:1753).
//
// Loads after the program script, engine.js, conditioning.js, swaps.js and
// progression.js, and before unload.js (which applies the unload weeks on
// top of these cycles).

// REACT is the only nine-week template. Five cycles keep its journal
// keys within the existing server envelope (0–47); no schema expansion.
const CGA_CYCLE_WEEKS = typeof programMeta !== "undefined" && programMeta.program === "react" ? 9 : 8;
const CGA_MAX_CYCLES = CGA_CYCLE_WEEKS === 9 ? 5 : 6;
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
  "al-fin-carry", "al-fin-lunge", "al-fin-wallball", "al-fin-thruster",
  // COBALT: the main lifts (HIGH/MID and the LOW versions) and the week-8
  // retests stay; the stretch-focused accessories rotate.
  "co-squat", "co-goblet", "co-rdl", "co-dbrdl", "co-dbbench", "co-bwsquat", "co-hingedrill", "co-incline",
  "co-squat-benchmark", "co-goblet-benchmark", "co-rdl-benchmark", "co-dbrdl-benchmark", "co-dbbench-benchmark"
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
// Accessories rotate every two weeks, inside every cycle (Jason,
// 2026-12-18: "change up the accessories so the program doesn't get
// stale ... instead of pull-ups do lat pulldowns, instead of kickbacks do
// cable pushdowns"). Each accessory walks a coach-picked list — the
// original, then three alternatives that train the same muscle or pattern
// with the same kind of dose — one step per two weeks, and each new cycle
// starts one step further on (cycle 2 opens on the first alternative, cycle
// 3 on the second, ...). Main lifts, power and jump work, benchmarks and
// conditioning days never rotate. An alternative that needs gear the member
// has not ticked is skipped. Research: systematic, not random, exercise
// variation (Kassiano et al. 2022, J Strength Cond Res 36:1753).
const CGA_ROTATION_WEEKS = 2;
function cgaRotationStep(week) {
  return cgaCycleOf(week) + Math.floor(cgaCycleWeek(week) / CGA_ROTATION_WEEKS);
}
// [name, options]: w = loaded (log the weight), ph = log load per hand,
// needs = gear key (templates with a gear survey only).
const cgaW = { weighted: true }, cgaPH = { weighted: true, perHand: true }, cgaBW = { weighted: false };
const cgaGoblet = { weighted: true, perHand: false, perSide: false };
const cgaGobletLunge = { weighted: true, perHand: false, perSide: true };
const cgaMB = note => ({ weighted: true, perHand: false, low: 5, medBall: true, note });
const cgaNeed = (base, needs) => ({ ...base, needs });
const cgaCoachRotations = {
  triphasic: {
    "ham-curl": [["Lying leg curl", cgaW], ["Single-leg dumbbell Romanian deadlift", cgaPH], ["Nordic curl negatives", cgaBW]],
    "incline-db": [["Neutral-grip dumbbell bench press", cgaPH], ["Dumbbell floor press", cgaPH], ["Landmine press", cgaW]],
    "ring-row": [["Seated cable row", cgaW], ["Chest-supported dumbbell row", cgaPH], ["Inverted row", cgaBW]],
    "plank": [["Elevated side plank", cgaBW], ["Suitcase hold", cgaW], ["Side plank with rotation", cgaBW]],
    "calf": [["Seated dumbbell calf raise", cgaW], ["Supported single-leg calf raise", cgaBW], ["Bent-knee calf raise", cgaBW]],
    "lunge": [["Dumbbell split squat", cgaPH], ["Rear-foot-elevated split squat", cgaPH], ["Dumbbell lateral lunge", cgaPH]],
    "db-rdl": [["Kettlebell Romanian deadlift", cgaW], ["Dumbbell kickstand Romanian deadlift", cgaPH], ["Cable pull-through", cgaW]],
    "rotation-reach": [["Quadruped reach-through", cgaBW], ["Half-kneeling thoracic rotation", cgaBW], ["Bent-knee side plank reach-through", cgaBW]],
    "step-up": [["Dumbbell lateral step-up", cgaPH], ["Goblet reverse lunge", cgaGobletLunge], ["Dumbbell step-up", cgaPH]],
    "press": [["Seated dumbbell overhead press", cgaPH], ["Landmine press", cgaW], ["Standing single-arm dumbbell press", cgaW]],
    "pulldown": [["Pull-up", cgaBW], ["Neutral-grip pulldown", cgaW], ["Chin-up", cgaBW]],
    "sandbag": [["DB farmer carry", cgaPH], ["Double dumbbell front-rack carry", cgaPH], ["Dumbbell suitcase carry", cgaW]],
    "rotation-chop": [["Half-kneeling cable chop", cgaBW], ["Standing medicine-ball lift", cgaMB("Light ball, low to high, with control. Log seconds per side.")], ["Cable wood chop", cgaBW]]
  },
  megan: {
    "db-rdl": [["Kettlebell Romanian deadlift", cgaW], ["Single-leg dumbbell Romanian deadlift", cgaPH], ["Dumbbell kickstand Romanian deadlift", cgaPH]],
    "db-bench": [["Neutral-grip dumbbell bench press", cgaPH], ["Dumbbell floor press", cgaPH], ["Cable chest press", cgaW]],
    "hip-thrust": [["Cable pull-through", cgaW], ["Single-leg glute bridge", cgaBW], ["Frog pump", cgaBW]],
    "plank": [["Elevated side plank", cgaBW], ["Suitcase hold", cgaW], ["Side plank with rotation", cgaBW]],
    "cable-chop": [["Half-kneeling cable lift", cgaW], ["Cable wood chop", cgaW], ["Standing medicine-ball chop", cgaMB("Use a light ball and move with control. Log reps per side.")]],
    "dead-bug": [["Stability-ball dead bug", cgaBW], ["Bird dog", cgaBW], ["Heel tap dead bug", cgaBW]],
    "press": [["Seated dumbbell overhead press", cgaPH], ["Landmine press", cgaW], ["Half-kneeling single-arm DB press", cgaW]],
    "split-squat": [["Dumbbell reverse lunge", cgaPH], ["Rear-foot-elevated split squat", cgaPH], ["Low dumbbell step-up", cgaPH]],
    "pulldown": [["Single-arm cable pulldown", cgaW], ["Neutral-grip pulldown", cgaW], ["Assisted pull-up", cgaBW]],
    "cable-kickback": [["Cable pull-through", cgaW], ["Cable hip abduction", cgaW], ["Single-leg glute bridge", cgaBW]],
    "cable-rotation": [["Half-kneeling cable rotation", cgaW], ["Cable wood chop", cgaW], ["Standing medicine-ball chop", cgaMB("Use a light ball and move with control. Log reps per side.")]],
    "pallof": [["Half-kneeling pallof press", cgaW], ["Band Pallof press", cgaBW], ["Stability-ball rollout", cgaBW]],
    "push-up": [["Hand-release push-up", cgaBW], ["Decline push-up", cgaBW], ["Close-grip push-up", cgaBW]],
    "lunge": [["Dumbbell split squat", cgaPH], ["Dumbbell lateral lunge", cgaPH], ["Low dumbbell step-up", cgaPH]],
    "cable-row": [["Single-arm cable row", cgaW], ["Chest-supported dumbbell row", cgaPH], ["Band row", cgaBW]],
    "farmer": [["Dumbbell suitcase carry", cgaW], ["Double dumbbell front-rack carry", cgaPH], ["Goblet carry", cgaGoblet]],
    "cable-lift": [["Half-kneeling cable chop", cgaW], ["Standing medicine-ball lift", cgaMB("Use a light ball, low to high, with control. Log reps per side.")], ["Cable wood chop", cgaW]],
    "rotation-reach": [["Quadruped reach-through", cgaBW], ["Half-kneeling thoracic rotation", cgaBW], ["Bent-knee side plank reach-through", cgaBW]],
    "glute-bridge": [["Single-leg glute bridge", cgaBW], ["Frog pump", cgaBW], ["Staggered glute bridge", cgaBW]],
    "calf": [["Bent-knee calf raise", cgaBW], ["Supported single-leg calf raise", cgaBW], ["Seated dumbbell calf raise", cgaW]]
  },
  rpe: {
    "rpe-db-rdl": [["Dumbbell kickstand Romanian deadlift", cgaPH], ["Single-leg dumbbell Romanian deadlift", cgaPH], ["Cable pull-through", cgaNeed(cgaW, "cables")]],
    "rpe-db-row": [["Chest-supported dumbbell row", cgaPH], ["Seated cable row", cgaNeed(cgaW, "cables")], ["Bent-over dumbbell row", cgaPH]],
    "rpe-farmer": [["Dumbbell suitcase carry", cgaW], ["Double dumbbell front-rack carry", cgaPH], ["Goblet carry", cgaGoblet]],
    "rpe-goblet-squat": [["Double dumbbell front squat", cgaPH], ["Dumbbell box squat", cgaW], ["Goblet reverse lunge", cgaGobletLunge]],
    "rpe-push-up": [["Hand-release push-up", cgaBW], ["Decline push-up", cgaBW], ["Close-grip push-up", cgaBW]],
    "rpe-cable-row": [["Single-arm cable row", cgaNeed(cgaW, "cables")], ["One-arm dumbbell row", cgaPH], ["Band row", cgaNeed(cgaBW, "bands")]],
    "rpe-glute-bridge": [["Single-leg glute bridge", cgaBW], ["Frog pump", cgaBW], ["Staggered glute bridge", cgaBW]]
  },
  athlete: {
    "ath-db-rdl": [["Dumbbell kickstand Romanian deadlift", cgaPH], ["Single-leg dumbbell Romanian deadlift", cgaPH], ["Cable pull-through", cgaNeed(cgaW, "cables")]],
    "ath-db-row": [["Chest-supported dumbbell row", cgaPH], ["Bent-over dumbbell row", cgaPH], ["Seated cable row", cgaNeed(cgaW, "cables")]],
    "ath-pallof": [["Half-kneeling cable Pallof press", cgaNeed(cgaW, "cables")], ["Cable wood chop", cgaNeed(cgaW, "cables")], ["Band Pallof press", cgaNeed(cgaBW, "bands")]]
  },
  conjugate: {
    "conj-cable-crunch": [["Hanging knee raise", cgaNeed(cgaBW, "pullUp")], ["Band crunch", cgaNeed(cgaBW, "bands")], ["Stability-ball rollout", cgaNeed(cgaBW, "stabilityBall")]],
    "conj-pallof": [["Half-kneeling cable Pallof press", cgaNeed(cgaW, "cables")], ["Band Pallof press", cgaNeed(cgaBW, "bands")], ["Cable wood chop", cgaNeed(cgaW, "cables")]]
  },
  functional: {
    "fp-side": [["Elevated side plank", cgaBW], ["Side plank with staggered feet", cgaBW], ["Suitcase hold", cgaW]],
    "fp-carry": [["Single-arm front rack carry", cgaW], ["Suitcase march", cgaW], ["Goblet carry", cgaW]],
    "fp-deadbug": [["Bird dog", cgaBW], ["Heel tap dead bug", cgaBW], ["Stability-ball dead bug", cgaNeed(cgaBW, "stabilityBall")]]
  },
  furnace: {
    "fur-thruster": [["Kettlebell thruster", cgaNeed(cgaW, "kettlebells")], ["Dumbbell push press", cgaPH], ["Double dumbbell front squat", cgaPH]],
    "fur-burpee": [["Step-back push-up burpee", cgaBW], ["Walk-out burpee", cgaBW], ["Mountain climbers", cgaBW]],
    "fur-kb-swing": [["Dumbbell swing", cgaW], ["Kettlebell high pull", cgaNeed(cgaW, "kettlebells")], ["Dumbbell hang high pull", cgaPH]],
    "fur-push-up": [["Hand-release push-up", cgaBW], ["Plyo push-up", cgaBW], ["Decline push-up", cgaBW]],
    "fur-dead-bug": [["Bird dog", cgaBW], ["Lying knee tuck", cgaBW], ["Heel tap dead bug", cgaBW]]
  },
  alloy: {
    "al-revlunge": [["Dumbbell split squat", cgaPH], ["Dumbbell lateral lunge", cgaPH], ["Dumbbell step-up", cgaPH]],
    "al-row": [["Single-arm cable row", cgaNeed(cgaW, "cables")], ["Bench-supported dumbbell row", cgaW], ["Chest-supported dumbbell row", cgaPH]],
    "al-pallof": [["Half-kneeling cable Pallof press", cgaNeed(cgaBW, "cables")], ["Dead bug", cgaBW], ["Bird dog", cgaBW]],
    "al-rfess": [["Dumbbell split squat", cgaPH], ["Dumbbell reverse lunge", cgaPH], ["Dumbbell lateral lunge", cgaPH]]
  },
  // COBALT: every pick keeps the stretched position the template is built on.
  cobalt: {
    "co-legcurl": [["Single-leg dumbbell Romanian deadlift", cgaW], ["Stability-ball hamstring curl", cgaNeed(cgaBW, "stabilityBall")], ["Slider hamstring curl", cgaBW]],
    "co-pullover": [["Single-arm cable pulldown", cgaNeed(cgaW, "cables")], ["Bent-over dumbbell row", cgaPH], ["Band pulldown", cgaNeed(cgaBW, "bands")]],
    "co-rfess": [["Dumbbell split squat", cgaPH], ["Dumbbell reverse lunge", cgaPH], ["Goblet reverse lunge", cgaGobletLunge]],
    "co-incline-db": [["Neutral-grip dumbbell bench press", cgaPH], ["Landmine press", cgaW], ["Cable chest press", cgaNeed(cgaW, "cables")]],
    "co-cablerow": [["Single-arm cable row", cgaW], ["Chest-supported dumbbell row", cgaPH], ["Bench-supported dumbbell row", cgaW]],
    "co-cablelat": [["Lateral raise", cgaPH], ["Rear-delt raise", cgaPH], ["Seated dumbbell overhead press", cgaPH]],
    "co-goblet-deep": [["Double dumbbell front squat", cgaPH], ["Dumbbell split squat", cgaPH], ["Dumbbell box squat", cgaW]],
    "co-calf": [["Seated dumbbell calf raise", cgaW], ["Bent-knee calf raise", cgaBW], ["Supported single-leg calf raise", cgaBW]]
  },
  ignition: {
    "ig-row": [["Chest-supported dumbbell row", cgaPH], ["Bench-supported dumbbell row", cgaW], ["Band row", cgaNeed(cgaBW, "bands")]],
    "ig-floor": [["Dumbbell bench press", cgaPH], ["Neutral-grip dumbbell bench press", cgaPH], ["Incline push-up", cgaBW]],
    "ig-lunge": [["Dumbbell split squat", cgaPH], ["Dumbbell step-up", cgaPH], ["Supported reverse lunge", cgaBW]],
    "ig-deadbug": [["Heel tap dead bug", cgaBW], ["Bird dog", cgaBW], ["Supine alternating march", cgaBW]]
  },
  tut: {
    "tut-revlunge": [["Dumbbell lateral lunge", cgaPH], ["Dumbbell step-up", cgaPH], ["Goblet reverse lunge", cgaGobletLunge]],
    "tut-kneelpress": [["Seated dumbbell overhead press", cgaPH], ["Standing one-arm dumbbell press", cgaW], ["Landmine press", cgaW]],
    "tut-calf": [["Bent-knee calf raise", cgaBW], ["Supported single-leg calf raise", cgaBW], ["Seated dumbbell calf raise", cgaW]],
    "tut-deadbug": [["Heel tap dead bug", cgaBW], ["Bird dog", cgaBW], ["Stability-ball dead bug", cgaNeed(cgaBW, "stabilityBall")]],
    "tut-hipthrust": [["Single-leg glute bridge", cgaBW], ["Frog pump", cgaBW], ["Cable pull-through", cgaNeed(cgaW, "cables")]],
    "tut-pulldown": [["Neutral-grip pulldown", cgaNeed(cgaW, "cables")], ["Single-arm cable pulldown", cgaNeed(cgaW, "cables")], ["Band-assisted pull-up", cgaNeed(cgaBW, "pullUp")]],
    "tut-slider": [["Stability-ball hamstring curl", cgaNeed(cgaBW, "stabilityBall")], ["Hamstring walkout", cgaBW], ["Nordic curl negatives", cgaBW]],
    "tut-carry": [["Dumbbell suitcase carry", cgaW], ["Double dumbbell front-rack carry", cgaPH], ["Goblet carry", cgaGoblet]],
    "tut-row": [["Seated cable row", cgaNeed(cgaW, "cables")], ["Bench-supported dumbbell row", cgaW], ["Bent-over dumbbell row", cgaPH]],
    "tut-latraise": [["Cable lateral raise", cgaNeed(cgaW, "cables")], ["Cable reverse fly", cgaNeed(cgaW, "cables")], ["Chest-supported dumbbell reverse fly", cgaPH]],
    "tut-pushdown": [["Dumbbell floor extension", cgaW], ["Band pushdown", cgaNeed(cgaBW, "bands")], ["Close-grip push-up", cgaBW]],
    "tut-pallof": [["Half-kneeling cable Pallof press", cgaNeed(cgaW, "cables")], ["Band Pallof press", cgaNeed(cgaBW, "bands")], ["Dead bug", cgaBW]]
  }
};
function cgaCoachList(id) { return cgaCoachRotations[cgaTemplateName()]?.[id] ?? null; }
// Every coach pick is also a normal manual swap choice for that slot, with
// its own journal key, demo video and PR history.
// Registered on first use: swaps.js may load after this file.
let cgaCoachPicksRegistered = false;
function cgaRegisterCoachPicks() {
  if (cgaCoachPicksRegistered) return;
  try { if (typeof swaps === "undefined") return; } catch { return; }
  cgaCoachPicksRegistered = true;
  for (const [id, list] of Object.entries(cgaCoachRotations[cgaTemplateName()] ?? {})) {
    const entry = (swaps[id] ??= []);
    for (const [name, options] of list)
      if (!entry.some(option => option.name === name)) entry.push({ name, note: "Coach's rotation pick.", ...options });
  }
}
cgaRegisterCoachPicks();
// Main lifts of the RPE, Athlete and Time-Under-Tension templates.
for (const id of ["rpe-squat", "rpe-bench", "ath-squat", "ath-bench", "tut-goblet", "tut-dbbench", "tut-dbrdl", "tut-csrow", "tut-split", "tut-incline"])
  cgaMainLiftIds.add(id);
function cgaPivotSession(session, week, record) {
  // REACT changes only through its own safety-qualified plan; never pivot.
  if (cgaTemplateName() === "react") return session;
  const step = cgaRotationStep(week);
  if (!session || !Array.isArray(session.exercises) || session.conditioning || cgaLegacyRecord(week, record) || typeof swapChoices !== "function") return session;
  cgaRegisterCoachPicks();
  const visible = option => !option.challengeOnly && (typeof swapOptionVisible !== "function" || swapOptionVisible(option));
  const exercises = session.exercises.map(exercise => {
    if (cgaIsMainWork(exercise) || exercise.unit === "min") return exercise;
    const coach = cgaCoachList(exercise.id);
    if (coach) {
      const choices = swapChoices(exercise);
      const picks = coach.map(([name]) => choices.find(option => option.name === name)).filter(option => option && visible(option));
      const index = step % (picks.length + 1);
      const { plannedSwap, cyclePivot, ...plain } = exercise;
      if (index === 0) return plain;
      const pick = picks[index - 1];
      return { ...plain, plannedSwap: pick.logKey, cyclePivot: pick.name };
    }
    // No coach list (Tempered's own weekly accessory pools): the original
    // once-per-cycle pivot.
    const c = cgaCycleOf(week);
    if (c < 1 || exercise.plannedSwap) return exercise;
    const options = swapChoices(exercise).filter(option => visible(option) &&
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
  if (cgaTemplateName() === "react" && (!Number.isInteger(week) || week < 0 || week >= CGA_TOTAL_WEEKS)) return null;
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
if (typeof recommendedConditioning === "function") recommendedConditioning = cgaTemplateName() === "react"
  ? () => ({plans:[],reason:"REACT prescribes no extra conditioning. Rest between demanding sessions."})
  : cgaTranslated(recommendedConditioning, 0);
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

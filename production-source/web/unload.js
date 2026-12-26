// Shared unload rules — every template (Jason, 2026-12-13; queue task 49).
//
// Research basis (Bell et al. 2023 Delphi consensus, Sports Med Open 9:87;
// Bell et al. 2025 practical recommendations; Rogerson et al. 2024 survey,
// Sports Med Open 10:26): plan a lighter week every 4-6 weeks (4-8 in the
// practical guide) that cuts volume and load while keeping how often you
// train; exercise selection may change to suit recovery.
//
// The rules, applied on top of each template's own plan:
//  * Unload weeks: weeks 4 and 8 of every 8-week cycle (cycles.js), on
//    every template.
//  * Weights start lighter automatically: 75% of the last working weight
//    (the heaviest load from the most recent normal-week session of that
//    lift), rounded down to the plate step. Unload-week loads never feed
//    later progression, so week 5 picks up from week 3, not week 4.
//  * Half the sets (rounded up, at least 1). Weeks that were already an
//    unload in the template (Forged week 9, Megan week 8) keep their own
//    reduced volume rather than halving it again (Forged's week 8 is its
//    original unload + retest week). Sets already logged are
//    never hidden.
//  * Heavy barbell lifts start as an easier version through the existing
//    planned-swap mechanism (own log key, own history; the member can
//    still switch back from the swap list).
//  * Benchmarks and tests (Megan, Athlete, the Tempered test week) are
//    never changed.
//  * FURNACE has no loads: its unload weeks run the circuit at the LOW
//    level (shorter clock, fewer rounds) at an easy pace.
//
// This file wraps the active template's getSession and recommendLift;
// it loads after the program script, swaps.js and progression.js.

const CGA_UNLOAD_LOAD = 0.75;
const cgaUnloadSwapNames = {
  // Forged (Jason's triphasic template)
  "squat": "Goblet squat", "squat-primer": "Goblet squat",
  "bench": "Flat dumbbell bench press", "deadlift": "Dumbbell deadlift",
  // RPE and Athlete
  "rpe-squat": "Goblet squat", "rpe-bench": "Dumbbell bench press",
  "ath-squat": "Goblet squat", "ath-bench": "Dumbbell bench press",
  // Tempered (conjugate)
  "conj-box-squat": "Goblet squat", "conj-pin-squat": "Goblet squat", "conj-front-squat": "Goblet squat",
  "conj-rdl": "Dumbbell Romanian deadlift", "conj-deficit-deadlift": "Dumbbell Romanian deadlift",
  "conj-good-morning": "Dumbbell Romanian deadlift", "conj-gm-reps": "Dumbbell Romanian deadlift",
  "conj-good-morning-wide": "Dumbbell Romanian deadlift", "conj-rack-pull": "Dumbbell Romanian deadlift",
  "conj-floor-press": "Dumbbell floor press", "conj-cg-bench-acc": "Dumbbell bench press",
  "conj-close-grip-bench": "Dumbbell bench press", "conj-incline-press": "Dumbbell bench press",
  "conj-paused-bench": "Dumbbell bench press", "conj-close-grip-incline": "Dumbbell bench press",
  "conj-pin-press": "Dumbbell bench press", "conj-board-press": "Dumbbell bench press",
  "conj-bb-row": "One-arm dumbbell row",
  // IGNITION
  "ig-squat": "Goblet squat", "ig-rdl": "Dumbbell Romanian deadlift", "ig-bench": "Dumbbell bench press",
  // ALLOY
  "al-squat": "Goblet squat", "al-rdl": "Dumbbell Romanian deadlift", "al-bench": "Dumbbell bench press",
  // COBALT (its dumbbell main lifts need no easier version)
  "co-squat": "Goblet squat", "co-rdl": "Dumbbell Romanian deadlift"
};

function cgaProgramName() {
  return typeof programMeta !== "undefined" && programMeta?.program ? programMeta.program : "triphasic";
}
// Since the 8-week cycles (task 50): weeks 4 and 8 of every cycle.
function cgaUnloadWeekList() {
  const total = typeof CGA_TOTAL_WEEKS !== "undefined" ? CGA_TOTAL_WEEKS : 8;
  const list = [];
  for (let week = 0; week < total; week++) if (week % 8 === 3 || week % 8 === 7) list.push(week);
  return list;
}
function cgaIsUnloadWeek(week) { const w = Number(week); return Number.isFinite(w) && w >= 0 && (w % 8 === 3 || w % 8 === 7); }
// Weeks the template already built as an unload (Forged's unload + retest,
// Megan's week 8) keep their own reduced volume.
function cgaBuiltInUnload(week, record) {
  return typeof cgaTemplateUnload === "function" ? cgaTemplateUnload(week, record) : false;
}
function cgaIsTestExercise(exercise) {
  const id = String(exercise?.id ?? "");
  return exercise?.benchmark === true || exercise?.test === true || id.includes("benchmark") || id.startsWith("conj-test-");
}
function cgaLoggedSetCount(record, exercise) {
  let most = 0;
  for (const [key, rows] of Object.entries(record?.sets ?? {})) {
    if (key !== exercise.id && !key.startsWith(exercise.id + ":")) continue;
    for (const index of Object.keys(rows ?? {})) if (Number.isFinite(Number(index))) most = Math.max(most, Number(index) + 1);
  }
  return most;
}
function cgaUnloadNote(program) {
  return program === "furnace"
    ? "Unload week: today's circuit runs at the LOW level — a shorter clock and fewer rounds — at an easy pace. A planned lighter week every four weeks helps you recover and come back stronger."
    : "Unload week: weights start at about 75% of your last working weight, every exercise has half the sets, and heavy barbell lifts start as an easier version. A planned lighter week every four weeks helps you recover and come back stronger.";
}
function cgaUnloadSession(session, week, record, forced = false) {
  // forced is used only by the optional PIVOT 7-day bridge / recovery window,
  // which reuses these exact unload rules on a non-unload week.
  if (!session || !Array.isArray(session.exercises) || (!forced && !cgaIsUnloadWeek(week))) return session;
  // A day already started under the old plan keeps exactly what it had.
  if (typeof cgaLegacyRecord === "function" && cgaLegacyRecord(week, record)) return session;
  const program = cgaProgramName();
  const halve = !cgaBuiltInUnload(week, record) && program !== "furnace";
  const exercises = session.exercises.map(exercise => {
    if (cgaIsTestExercise(exercise)) return exercise;
    let next = exercise;
    if (halve && Number.isFinite(exercise.sets) && exercise.sets > 1) {
      const sets = Math.max(Math.ceil(exercise.sets / 2), cgaLoggedSetCount(record, exercise));
      if (sets < exercise.sets) next = { ...next, sets, unloadFromSets: exercise.sets };
    }
    const swapName = cgaUnloadSwapNames[exercise.id];
    if (swapName && !exercise.plannedSwap && typeof swapChoices === "function") {
      const option = swapChoices(next).find(choice => choice.name === swapName);
      if (option) next = { ...next, plannedSwap: option.logKey, unloadSwap: option.name };
    }
    return next === exercise ? exercise : { ...next, unload: true };
  });
  return { ...session, exercises, unload: true, focus: cgaUnloadNote(program) + (session.focus ? " " + session.focus : "") };
}

// --- Wrap the template's session builder ---------------------------------
const cgaTemplateGetSession = getSession;
// eslint-disable-next-line no-global-assign
getSession = function (week, day, record) {
  let base = record;
  // FURNACE: preview and deploy the same recovery circuit on an unload week
  // and during a PIVOT 7-day adjustment (bridge or recovery). For a fresh day
  // keep the launch gate; only its authored preview is LOW.
  const transitionUnload = typeof cgaPivotAdjustmentFor === "function" && !!cgaPivotAdjustmentFor(record);
  const furnaceUnload = cgaProgramName() === "furnace" && (cgaIsUnloadWeek(week) || transitionUnload);
  if (furnaceUnload && record?.band !== "low") base = { ...record, band: "low" };
  const session = cgaUnloadSession(cgaTemplateGetSession(week, day, base), week, record);
  return furnaceUnload && !record?.band ? { ...session, rpePicker: true } : session;
};

// --- Wrap the between-session weight suggestion --------------------------
function cgaSlotBefore(key, week, day) {
  const [w, d] = key.split("-").map(Number);
  return Number.isFinite(w) && Number.isFinite(d) && (w < week || (w === week && d < day));
}
// Sessions from earlier unload weeks never steer progression.
function cgaWithoutUnloadSessions(sessions, week) {
  const out = {};
  for (const [key, record] of Object.entries(sessions ?? {})) {
    const w = Number(key.split("-")[0]);
    if (w !== Number(week) && cgaIsUnloadWeek(w)) continue;
    out[key] = record;
  }
  return out;
}
function cgaLastWorkingLoad(sessions, week, day, exercise) {
  const logKey = exercise.logKey ?? exercise.id;
  const keys = Object.keys(sessions ?? {}).filter(key => cgaSlotBefore(key, week, day) && !cgaIsUnloadWeek(Number(key.split("-")[0])))
    .sort((a, b) => { const [aw, ad] = a.split("-").map(Number), [bw, bd] = b.split("-").map(Number); return bw - aw || bd - ad; });
  for (const key of keys) {
    const record = sessions[key];
    if (!record?.finished) continue;
    const loads = Object.values(record.sets?.[logKey] ?? {}).map(row => Number(row?.load)).filter(load => load > 0);
    if (loads.length) return { load: Math.max(...loads), week: Number(key.split("-")[0]) + 1 };
  }
  return null;
}
const cgaTemplateRecommendLift = recommendLift;
// eslint-disable-next-line no-global-assign
recommendLift = function (sessions, week, day, exercise) {
  const history = cgaWithoutUnloadSessions(sessions, week);
  const bridge = !cgaIsUnloadWeek(week) && typeof cgaPivotBridgeActive === "function" && cgaPivotBridgeActive();
  if ((!cgaIsUnloadWeek(week) && !bridge) || !exercise?.weighted || cgaIsTestExercise(exercise) || cgaProgramName() === "furnace")
    return cgaTemplateRecommendLift(history, week, day, exercise);
  const last = cgaLastWorkingLoad(history, week, day, exercise);
  if (!last) return null;
  const step = exercise.perHand ? 2.5 : 5;
  const weight = Math.max(step, Math.floor(last.load * CGA_UNLOAD_LOAD / step) * step);
  // Shape matches the templates' own suggestions (the weight box shows
  // "<direction> · Start at <weight>" and "Week <week> top logged load").
  return { weight, units: " lb", direction: bridge ? "Lighter (7-day adjustment)" : "Lighter (unload week)", attempted: last.load, week: last.week,
    unload: true, bridge,
    reason: bridge ? "7-day adjustment: start at 75% of that weight, rounded down (same rule as an unload week)."
      : "Unload week: start at 75% of that weight, rounded down." };
};

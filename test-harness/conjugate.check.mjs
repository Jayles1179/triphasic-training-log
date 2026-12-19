// Conjugate template program check: loads web/program-conjugate.js
// alone in a vm (the way athlete.check.mjs loads the Athlete module)
// and verifies the Conjugate design (Conjugate-Template-Design.md):
// the 4-day ME/DE rotation with the 8-week ME variation tables (no
// repeats, good mornings never singled), the tiered top-set caps
// (§10), the DE waves audited against §2 with the bands split, the
// shutdown rules, the 4-slot accessory system with weak-point
// emphasis and the weeks 4–6 rotation, Week 8's test deployment,
// Option B readiness (fixed skeleton; pain swaps, accessory-only
// easing, the one advisory), the §1A plain-language strings verbatim,
// and the §5A prescribed rests and day totals.
// Run: node conjugate.check.mjs
import { readFileSync } from "node:fs";
import vm from "node:vm";

const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
const results = [];
function check(name, condition, detail = "") {
  results.push({ name, pass: !!condition });
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}

const store = new Map();
const context = vm.createContext({
  console,
  localStorage: {
    getItem: key => store.has(key) ? store.get(key) : null,
    setItem: (key, value) => store.set(key, String(value)),
    removeItem: key => store.delete(key)
  },
  state: { sessions: {} }
});
const source = readFileSync(SOURCE_DIR + "web/program-conjugate.js", "utf8");
const swapsSource = readFileSync(SOURCE_DIR + "web/swaps.js", "utf8");
vm.runInContext(source + "\n" + swapsSource + `
;globalThis.__api = { programMeta, weeks, phases, phaseGroups, days, getSession, journalExercises,
  rpeNextSetSuggestion, rpeRecommendLift, rpeSettings, rpeSaveSettings,
  rpeHealthPayload, rpeHealthURL, swapChoices, swaps,
  rpeCheckinScore, rpeCheckinResult, rpeDeployPlan, rpeFatigueAreas,
  conjDayInfo, conjInfoTips, conjMeLower, conjMeUpper, conjTestDeadlift, conjMeRow,
  conjTopTarget, conjMeState, conjWaveLoad, conjEffectiveMax, conjEffectiveMaxes,
  conjugateDeployStamps, conjugateFinishStamps, conjFamilies, conjNoviceDecline, conjAdvisory };`, context);
const api = context.__api;
const { getSession } = api;
const finishedAt = "2026-12-03T15:00:00.000Z";

function setSettings(patch = {}) {
  api.rpeSaveSettings({
    experience: "intermediate",
    gear: { cables: true, dipBars: false, stabilityBall: false, kettlebells: true, treadmill: true, bands: false, pullUp: false, plyoBox: false, medBalls: false },
    maxes: { squat: "", bench: "", deadlift: "" },
    maxKinds: { squat: "single", bench: "single", deadlift: "single" },
    weakPoints: { squat: "none", bench: "none", deadlift: "none" },
    ...patch
  });
}
const withMaxes = (patch = {}) => setSettings({
  maxes: { squat: 315, bench: 225, deadlift: 405 },
  ...patch
});
const ids = session => session.exercises.map(exercise => exercise.id);
const byId = (session, id) => session.exercises.find(exercise => exercise.id === id);

// --- Skeleton ---------------------------------------------------------------
setSettings();
check("program stamps conjugate/v7", api.programMeta.program === "conjugate" && api.programMeta.version === "v7");
check("8 weeks", api.weeks.length === 8);
check("every week resolves a phase", api.weeks.every((_, week) =>
  api.phases.some(phase => week >= phase.start && week < phase.end)));
check("phase groups cover all 8 weeks", api.phaseGroups.flatMap(([, group]) =>
  group.flatMap(phase => api.weeks.slice(phase.start, phase.end))).length === 8);
check("four lifting days", api.days.length === 4);
check("no Apple Health hand-off in v1", api.rpeHealthPayload() === null && api.rpeHealthURL() === null);

// --- §1A plain language, verbatim --------------------------------------------
const expectedDays = [
  ["Heavy Day: Legs", "Max Effort Lower", "Build up to the heaviest clean squat or deadlift variation you can lift today — then train the muscles that make it stronger."],
  ["Heavy Day: Press", "Max Effort Upper", "Build up to the heaviest clean press you can lift today — then train the arms and back that drive it."],
  ["Speed Day: Legs", "Dynamic Effort Lower", "Lighter squats and deadlifts moved as fast as you can — this is how heavy weight learns to move."],
  ["Speed Day: Press", "Dynamic Effort Upper", "Lighter bench presses moved as fast as you can, in lots of short sets."],
  ["Extra Work Day", "GPP / Conditioning", "Easy carries and light work that build fitness and help you recover between the heavy days. Nothing here is heavy."]
];
check("§1A day names, subtitles and one-liners are verbatim", expectedDays.every(([name, subtitle, description], index) => {
  const day = api.conjDayInfo[index];
  return day.name === name && day.subtitle === subtitle && day.description === description;
}));
const expectedTips = {
  "conj-me": "Heavy work: you add weight set by set until you reach the heaviest clean lift you can do today. That's what builds top-end strength.",
  "conj-de": "Speed work: lighter weights lifted as fast as you can. Moving light weight fast is what makes heavy weight move later.",
  "conj-topset": "Your heaviest clean set of the day — the one that counts. Everything before it is the build-up.",
  "conj-ramp": "Adding weight a set at a time toward your top set, in smaller jumps the heavier it gets, so you don't spend your strength on the way up.",
  "conj-variation": "A close cousin of a main lift — a squat onto a box instead of a regular squat, say. It changes every week, so you never stall on the same lift.",
  "conj-accessory": "Support exercises done after the main lift. They build the muscles the main lift depends on — most of your training volume lives here.",
  "conj-weakpoint": "The spot in a lift where you usually stall — stuck halfway up in a squat, or stuck near the top of a deadlift. Pick yours and the program gives it extra work, first in line.",
  "conj-bands": "Bands make the weight heavier as you lift — lighter at the bottom, heavier at the top — so you learn to keep pushing through the whole lift.",
  "conj-gpp": "General fitness work: carries and easy conditioning. It builds the engine that lets you recover between hard days."
};
check("§1A explainer strings are verbatim", Object.entries(expectedTips).every(([key, body]) =>
  api.conjInfoTips[key]?.body === body), Object.keys(api.conjInfoTips).join(","));
check("day headers carry the plain name + subtitle", [0, 1, 2, 3].every(day => {
  const session = getSession(0, day, { sets: {} });
  return session.name === expectedDays[day][0] && session.focus.includes(expectedDays[day][1]) &&
    session.focus.includes(expectedDays[day][2]);
}));

// --- The picker is the first step --------------------------------------------
const fresh = getSession(0, 0, { sets: {} });
check("a fresh slot opens on the check-in picker", fresh.rpePicker === true);
check("the day line names the day, term and week", fresh.conjDayLine === "Heavy Day: Legs · Max Effort Lower · Week 1 of 8");
check("a picked band deploys the day", getSession(0, 0, { sets: {}, band: "mid" }).rpePicker === false);

// --- The ME rotation (§3): no repeats, tests in week 8 ------------------------
const lowerIds = [], upperIds = [];
for (let week = 0; week < 7; week++) {
  lowerIds.push(getSession(week, 0, { sets: {}, band: "high" }).exercises[0].id);
  upperIds.push(getSession(week, 1, { sets: {}, band: "high" }).exercises[0].id);
}
check("ME Lower rotation matches §3", lowerIds.join(",") ===
  "conj-box-squat,conj-deficit-deadlift,conj-good-morning,conj-front-squat,conj-pin-squat,conj-rack-pull,conj-good-morning-wide", lowerIds.join(","));
check("ME Upper rotation matches §3", upperIds.join(",") ===
  "conj-floor-press,conj-close-grip-bench,conj-pin-press,conj-incline-press,conj-board-press,conj-paused-bench,conj-close-grip-incline", upperIds.join(","));
check("no ME variation repeats in 8 weeks", new Set([...lowerIds, ...upperIds]).size === 14);
check("week 8 tests replace the rotation", getSession(7, 0, { sets: {}, band: "high" }).exercises[0].id === "conj-test-squat" &&
  getSession(7, 1, { sets: {}, band: "high" }).exercises[0].id === "conj-test-bench" &&
  getSession(7, 2, { sets: {}, band: "high" }).exercises[0].id === "conj-test-deadlift");

// --- Tier caps (§10) ------------------------------------------------------------
setSettings({ experience: "experienced" });
check("Experienced takes the tabled singles", [0, 1, 3, 4, 5].every(week =>
  getSession(week, 0, { sets: {}, band: "high" }).exercises[0].target === 1));
check("good mornings are never singled (Experienced)", [2, 6].every(week => {
  const target = getSession(week, 0, { sets: {}, band: "high" }).exercises[0].target;
  return target >= 3 && target <= 5;
}));
setSettings({ experience: "intermediate" });
check("Intermediate caps every ME day at a 3RM top set", [0, 1, 2, 3, 4, 5, 6].every(week =>
  [0, 1].every(day => {
    const target = getSession(week, day, { sets: {}, band: "high" }).exercises[0].target;
    const row = api.conjMeRow(week, day);
    return row.gm ? target === 5 : target === 3;
  })));
check("Intermediate is never offered a single", [0, 1, 2, 3, 4, 5, 6, 7].every(week =>
  [0, 1, 2].every(day => getSession(week, day, { sets: {}, band: "high" }).exercises
    .filter(exercise => exercise.conjMe).every(exercise => exercise.target >= 3 || week === 7))));
// (Week 8 tests are the exception that proves the rule: a test IS a
// single, at every tier — the design's §4 receipt.)
check("week 8 tests are singles", [0, 1, 2].every(day =>
  getSession(7, day, { sets: {}, band: "high" }).exercises[0].target === 1));

// --- Novice decline (§10) -------------------------------------------------------
setSettings({ experience: "novice" });
const noviceSession = getSession(0, 0, { sets: {}, band: "high" });
check("Novice is declined, in the design's words", noviceSession.exercises.length === 0 &&
  noviceSession.conjNotice === api.conjNoviceDecline &&
  noviceSession.conjNotice.includes("Tempered is built for experienced lifters — RPE Training or Athlete is the road here"));
check("Novice decline covers speed days too", getSession(2, 2, { sets: {}, band: "high" }).exercises.length === 0);
setSettings();

// --- The DE waves (§2) ------------------------------------------------------------
withMaxes();
const deLower = week => getSession(week, 2, { sets: {}, band: "high" });
check("DE Lower wave table matches §2", [
  [50, 12, 60, 6], [55, 10, 65, 6], [60, 8, 70, 8], [50, 12, 60, 6],
  [55, 10, 65, 8], [60, 8, 70, 10], [55, 8, 60, 6]
].every(([sqPct, sqSets, dlPct, dlSets], week) => {
  const session = deLower(week);
  const squat = byId(session, "conj-speed-box-squat"), dl = byId(session, "conj-speed-deadlift");
  return squat.sets === sqSets && squat.detail.includes(`${sqPct}%`) &&
    squat.low === Math.max(5, Math.round(315 * sqPct / 100 / 5) * 5) &&
    dl.sets === dlSets && dl.detail.includes(`${dlPct}%`) &&
    dl.low === Math.max(5, Math.round(405 * dlPct / 100 / 5) * 5);
}));
check("DE Upper wave table matches §2", [
  [50, 9], [50, 9], [55, 9], [50, 9], [50, 9], [55, 9], [50, 6]
].every(([pct, sets], week) => {
  const bench = byId(getSession(week, 3, { sets: {}, band: "high" }), "conj-speed-bench");
  return bench.sets === sets && bench.target === 3 && bench.detail.includes(`${pct}%`) &&
    bench.low === Math.max(5, Math.round(225 * pct / 100 / 5) * 5);
}));
check("speed bench rotates three grips", byId(deLower(0), "conj-speed-box-squat") &&
  byId(getSession(0, 3, { sets: {}, band: "high" }), "conj-speed-bench").detail.includes("three grips"));
setSettings({ maxes: { squat: 315, bench: 225, deadlift: 405 },
  gear: { cables: true, dipBars: false, stabilityBall: false, kettlebells: true, treadmill: true, bands: true, pullUp: false, plyoBox: false, medBalls: false } });
const banded = byId(deLower(0), "conj-speed-box-squat");
check("bands: percentages are totals — the bar load drops", banded.low === 120, `bar ${banded.low}`);
check("bands: the split shows as guidance text", banded.detail.includes("about 120 lb on the bar + your light bands ≈ 160 lb at the top") &&
  banded.detail.includes("Bands count inside the total"), banded.detail.slice(0, 200));
check("wave math: 50% of 315 = 160 total, 120 bar + bands", (() => {
  const wave = api.conjWaveLoad(50, 315);
  return wave.total === 160 && wave.bar === 120;
})());
withMaxes();
check("no maxes entered — no invented wave load", (() => {
  setSettings();
  const squat = byId(deLower(0), "conj-speed-box-squat");
  return squat.low === undefined && squat.detail.includes("enter it in Your plan setup");
})());
withMaxes();

// --- Maxes: entry, conversion, estimates (§10) -------------------------------------
setSettings({ maxes: { squat: 270, bench: "", deadlift: "" }, maxKinds: { squat: "3", bench: "single", deadlift: "single" } });
check("a hard set of 3 converts to an estimated best (270 → 300)", api.conjEffectiveMax(api.rpeSettings(), "squat") === 300);
setSettings({ maxes: { squat: 255, bench: "", deadlift: "" }, maxKinds: { squat: "5", bench: "single", deadlift: "single" } });
check("a hard set of 5 converts to an estimated best (255 → 300)", api.conjEffectiveMax(api.rpeSettings(), "squat") === 300);
setSettings({ maxes: { squat: 315, bench: "", deadlift: "" } });
check("a single stands as entered", api.conjEffectiveMax(api.rpeSettings(), "squat") === 315 &&
  api.conjEffectiveMax(api.rpeSettings(), "bench") === null);
withMaxes();

// --- §5A prescribed rests and day totals ----------------------------------------------
const meDetail = getSession(0, 0, { sets: {}, band: "high" }).exercises[0].detail;
check("§5A ME rests: 60–90 sec warm-ups, 2 min from ~85%, 3 min before the top attempt",
  meDetail.includes("Rest 60–90 sec") && meDetail.includes("Rest 2 min") && meDetail.includes("Rest 3 min before the top attempt"));
check("§5A DE rests: 60 sec on the clock", ["conj-speed-box-squat", "conj-speed-deadlift", "conj-speed-bench"].every(id => {
  const session = id === "conj-speed-bench" ? getSession(0, 3, { sets: {}, band: "high" }) : deLower(0);
  return byId(session, id).detail.includes("Rest 60 sec between sets, on the clock");
}));
check("§5A pair rests: 60 sec between movements, 45–60 in the final pair", [0, 1, 2, 3].every(day => {
  const accessories = getSession(0, day, { sets: {}, band: "high" }).exercises.filter(exercise => !exercise.conjMain);
  return accessories.length === 4 &&
    accessories.slice(0, 2).every(exercise => exercise.detail.includes("Rest 60 sec between movements")) &&
    accessories.slice(2).every(exercise => exercise.detail.includes("Rest 45–60 sec between movements"));
}));
setSettings({ experience: "intermediate", maxes: { squat: 315, bench: 225, deadlift: 405 } });
check("§5A day totals (Intermediate): 47 / 45 / 51 / 41, test days 43",
  getSession(0, 0, { sets: {}, band: "high" }).duration === 47 &&
  getSession(0, 1, { sets: {}, band: "high" }).duration === 45 &&
  getSession(0, 2, { sets: {}, band: "high" }).duration === 51 &&
  getSession(0, 3, { sets: {}, band: "high" }).duration === 41 &&
  getSession(7, 0, { sets: {}, band: "high" }).duration === 43 &&
  getSession(2, 2, { sets: {}, band: "high" }).duration === 44);
setSettings({ experience: "experienced", maxes: { squat: 315, bench: 225, deadlift: 405 } });
check("§5A day totals (Experienced): Heavy Legs is the tightest day at ~54",
  getSession(0, 0, { sets: {}, band: "high" }).duration === 54 &&
  getSession(0, 1, { sets: {}, band: "high" }).duration === 50);
withMaxes();

// --- Accessories: slots, menus, rotation (§5) -----------------------------------------
const accessoryIds = session => session.exercises.filter(exercise => !exercise.conjMain).map(exercise => exercise.id);
check("every day carries 4 accessory slots with abs last", [0, 1, 2, 3].every(day => {
  const accessories = getSession(0, day, { sets: {}, band: "high" }).exercises.filter(exercise => !exercise.conjMain);
  return accessories.length === 4 && api.conjFamilies.abs.some(entry => entry.id === accessories[3].id);
}));
check("Heavy Legs slots: PC heavy, single-leg, PC repetition, abs", (() => {
  const list = accessoryIds(getSession(0, 0, { sets: {}, band: "high" }));
  return api.conjFamilies.pcHeavy.some(e => e.id === list[0]) &&
    api.conjFamilies.singleLeg.some(e => e.id === list[1]) &&
    api.conjFamilies.pcRep.some(e => e.id === list[2]);
})());
check("Speed Press slots: triceps repetition, shoulders, lats, abs", (() => {
  const list = accessoryIds(getSession(0, 3, { sets: {}, band: "high" }));
  return api.conjFamilies.tricepsRep.some(e => e.id === list[0]) &&
    api.conjFamilies.shoulders.some(e => e.id === list[1]) &&
    api.conjFamilies.lats.some(e => e.id === list[2]);
})());
check("accessory sets/targets match §5 (Heavy Legs 4×6, 3×8, 4×10, abs 3)", (() => {
  const accessories = getSession(0, 0, { sets: {}, band: "high" }).exercises.filter(exercise => !exercise.conjMain);
  return accessories.map(e => `${e.sets}x${e.target}`).join(",") === "4x6,3x8,4x10,3x10";
})());
check("weeks 4–6 rotate each slot to the next movement in its family", (() => {
  const week1 = accessoryIds(getSession(0, 0, { sets: {}, band: "high" }));
  const week4 = accessoryIds(getSession(3, 0, { sets: {}, band: "high" }));
  return week1[0] === "conj-rdl" && week4[0] === "conj-gm-reps" && week1[2] !== week4[2];
})());
check("week 7 holds the week 4–6 movements", accessoryIds(getSession(6, 0, { sets: {}, band: "high" })).join() ===
  accessoryIds(getSession(3, 0, { sets: {}, band: "high" })).join());
check("week 8 accessories run at half volume", (() => {
  const accessories = getSession(7, 0, { sets: {}, band: "high" }).exercises.filter(exercise => !exercise.conjMain);
  return accessories.map(e => e.sets).join(",") === "2,2,2,2";
})());
check("week 8 Speed Press: light speed work, accessories optional", (() => {
  const session = getSession(7, 3, { sets: {}, band: "high" });
  const bench = byId(session, "conj-speed-bench");
  return session.optional === true && bench.sets === 6 &&
    session.exercises.filter(e => !e.conjMain).every(e => e.optional === true);
})());
check("every accessory has Alternatives with a bodyweight fallback", (() => {
  const seen = new Set();
  const profiles = [
    {},
    { gear: { cables: true, dipBars: true, stabilityBall: true, kettlebells: true, treadmill: true, bands: true, pullUp: true, plyoBox: true, medBalls: true } },
    { weakPoints: { squat: "forward", bench: "chest", deadlift: "lockout" } },
    { weakPoints: { squat: "halfway", bench: "lockout", deadlift: "floor" } }
  ];
  for (const patch of profiles) {
    setSettings({ maxes: { squat: 315, bench: 225, deadlift: 405 }, ...patch });
    for (let week = 0; week < 8; week++) for (let day = 0; day < 4; day++) {
      for (const exercise of getSession(week, day, { sets: {}, band: "high" }).exercises) {
        if (exercise.conjMain || seen.has(exercise.id)) continue;
        seen.add(exercise.id);
        const choices = api.swapChoices(exercise);
        if (!choices.length || !choices.some(option => option.weighted === false)) return false;
      }
    }
  }
  withMaxes();
  return seen.size >= 24;
})());
check("every ME variation carries at least one same-pattern Alternative", (() => {
  for (let week = 0; week < 8; week++) for (const day of [0, 1, 2]) {
    const me = getSession(week, day, { sets: {}, band: "high" }).exercises.find(e => e.conjMe);
    if (me && api.swapChoices(me).length < 1) return false;
  }
  return true;
})());

// --- Weak-point emphasis (§5) -----------------------------------------------------------
setSettings({ maxes: { squat: 315, bench: 225, deadlift: 405 },
  weakPoints: { squat: "none", bench: "none", deadlift: "floor" } });
check("deadlift 'off the floor': PC-heavy leads with the RDL and gains a set", (() => {
  const accessories = getSession(0, 0, { sets: {}, band: "high" }).exercises.filter(e => !e.conjMain);
  return accessories[0].id === "conj-rdl" && accessories[0].sets === 5;
})());
check("deadlift 'off the floor': Speed Legs repetition slot leads with the DB RDL", (() => {
  const accessories = getSession(0, 2, { sets: {}, band: "high" }).exercises.filter(e => !e.conjMain);
  return accessories[0].id === "conj-db-rdl" && accessories[0].sets === 5;
})());
setSettings({ maxes: { squat: 315, bench: 225, deadlift: 405 },
  weakPoints: { squat: "none", bench: "lockout", deadlift: "none" } });
check("bench 'lockout / triceps': the heavy triceps slot gains a set on both press days", [1, 3].every(day => {
  const accessories = getSession(0, day, { sets: {}, band: "high" }).exercises.filter(e => !e.conjMain);
  return accessories[0].sets === 5;
}));
setSettings({ maxes: { squat: 315, bench: 225, deadlift: 405 },
  weakPoints: { squat: "halfway", bench: "none", deadlift: "none" } });
check("squat 'stalls halfway up': the quad single-leg slot leads Heavy Legs with an extra set", (() => {
  const accessories = getSession(0, 0, { sets: {}, band: "high" }).exercises.filter(e => !e.conjMain);
  return accessories[0].id === "conj-step-up" && accessories[0].sets === 4 &&
    accessories[accessories.length - 1].id !== "conj-step-up";
})());
check("a weak-point pick never removes a slot family", (() => {
  for (const weakPoints of [{ squat: "forward", bench: "chest", deadlift: "lockout" }]) {
    setSettings({ maxes: { squat: 315, bench: 225, deadlift: 405 }, weakPoints });
    for (let day = 0; day < 4; day++) {
      if (getSession(0, day, { sets: {}, band: "high" }).exercises.filter(e => !e.conjMain).length !== 4) return false;
    }
  }
  return true;
})());
withMaxes();

// --- Shutdown rules (§1) ------------------------------------------------------------------
const meRecord = rows => ({ sets: { "conj-box-squat": rows }, finished: finishedAt });
const meExercise = getSession(0, 0, { sets: {}, band: "high" }).exercises[0];
check("shutdown: two misses at the same load end the ME work", (() => {
  const state = api.conjMeState(meRecord([
    { load: 275, value: 1, rpe: 9 }, { load: 315, value: 0 }, { load: 315, value: 0 }
  ]), meExercise);
  return state.derived === "shutdown" && state.shutdownLoad === 315 && state.top.load === 275;
})());
check("a grinder is the top set and ends it", (() => {
  const state = api.conjMeState(meRecord([
    { load: 275, value: 1, rpe: 9 }, { load: 300, value: 1, rpe: 10 }
  ]), meExercise);
  return state.derived === "grinder" && state.top.load === 300;
})());
check("a clean day derives clean; attempts with no clean set derive missed", (() => {
  const clean = api.conjMeState(meRecord([{ load: 315, value: 1, rpe: 9 }]), meExercise);
  const missed = api.conjMeState(meRecord([{ load: 315, value: 0 }]), meExercise);
  return clean.derived === "clean" && missed.derived === "missed";
})());

// --- Stamps (§9) ----------------------------------------------------------------------------
const deployDE = api.conjugateDeployStamps(0, 2);
check("DE deploy stamps the wave week, the bests used and the weak points",
  deployDE.deWaveWeek === 1 && deployDE.maxesUsed.squat === 315 && deployDE.maxesUsed.deadlift === 405 &&
  deployDE.weakPoints.squat === "none");
check("ME deploy stamps weak points only (no wave fields)", (() => {
  const stamps = api.conjugateDeployStamps(0, 0);
  return stamps.weakPoints && stamps.deWaveWeek === undefined && stamps.maxesUsed === undefined;
})());
const finishedMe = { sets: { "conj-box-squat": [
  { load: 135, value: 5, rpe: 6 }, { load: 225, value: 3, rpe: 7 }, { load: 315, value: 1, rpe: 9 }
] }, finished: finishedAt };
const finishStamps = api.conjugateFinishStamps(0, 0, finishedMe);
check("finish stamps the ME outcome: variation, top load, top reps, result",
  finishStamps.meLift === "conj-box-squat" && finishStamps.meTopLoad === 315 &&
  finishStamps.meTopReps === 1 && finishStamps.meResult === "clean");
check("the member's call wins over the derivation", api.conjugateFinishStamps(0, 0,
  { ...finishedMe, meResult: "grinder" }).meResult === "grinder");
check("no ME sets logged — no ME stamps", Object.keys(api.conjugateFinishStamps(0, 0, { sets: {} })).length === 0);
check("a speed day finishes with no ME stamps", Object.keys(api.conjugateFinishStamps(0, 2, finishedMe)).length === 0);

// --- The ME work-up guide (§9) ------------------------------------------------------------------
context.state = { sessions: { "0-0": finishedMe } };
const guide = api.rpeRecommendLift(context.state.sessions, 3, 0, getSession(3, 0, { sets: {} }).exercises[0]);
check("a variation with no history seeds from the entered best", guide &&
  guide.weight === 250 && guide.reason.includes("seeded from your best squat"), guide?.reason);
context.state = { sessions: { "0-0": { ...finishedMe } } };
const boxSquat = getSession(0, 0, { sets: {} }).exercises[0];
const swapGuide = api.rpeRecommendLift(context.state.sessions, 1, 0,
  api.swapChoices(boxSquat).find(option => option.name === "High-bar back squat"));
check("a swap keeps its own top-set history (none yet — no guide)", swapGuide === null);
context.state = { sessions: { "0-0": { sets: { "conj-box-squat:high-bar-back-squat": [
  { load: 100, value: 5, rpe: 6 }, { load: 295, value: 1, rpe: 9 }
] }, finished: finishedAt, swaps: { "conj-box-squat": "conj-box-squat:high-bar-back-squat" } } } };
const swapGuide2 = api.rpeRecommendLift(context.state.sessions, 1, 0,
  api.swapChoices(boxSquat).find(option => option.name === "High-bar back squat"));
check("the swap's own record reads back: 'Last time on High-bar back squat: 295 × 1 — Week 1'",
  !!swapGuide2 && swapGuide2.reason.includes("Last time on High-bar back squat: 295 × 1 — Week 1"), swapGuide2?.reason);
context.state = { sessions: {} };

// --- The % table: accessories only (§6) ---------------------------------------------------------
const accessory = getSession(0, 0, { sets: {}, band: "high" }).exercises.find(e => e.id === "conj-rdl");
check("the % table never touches the ME work-up", api.rpeNextSetSuggestion(meExercise, { load: 225, reps: 3, rpe: 7 }) === null);
check("the % table never touches the DE wave", api.rpeNextSetSuggestion(
  byId(deLower(0), "conj-speed-box-squat"), { load: 160, reps: 2, rpe: 6 }) === null);
check("the % table drives accessories: under cap → +2.5%", (() => {
  const suggestion = api.rpeNextSetSuggestion(accessory, { load: 200, reps: 6, rpe: 7 });
  return suggestion && suggestion.direction === "up" && suggestion.weight === 205;
})());
check("accessory seeds come from the last finished session", (() => {
  context.state = { sessions: { "0-0": { sets: { "conj-rdl": [
    { load: 200, reps: 6, rpe: 7 }, { load: 200, reps: 6, rpe: 7 }, { load: 200, reps: 6, rpe: 7 }, { load: 200, reps: 6, rpe: 8 }
  ] }, finished: finishedAt } } };
  const seed = api.rpeRecommendLift(context.state.sessions, 1, 0,
    getSession(1, 0, { sets: {} }).exercises.find(e => e.id === "conj-rdl"));
  context.state = { sessions: {} };
  return seed && seed.weight === 200 && seed.direction === "hold";
})());

// --- Option B readiness (§6) ----------------------------------------------------------------------
check("check-in scoring matches the house machinery", api.rpeCheckinScore({ workdayRpe: 3, energy: 9, soreness: 2 }) === 26 &&
  api.rpeCheckinResult({ workdayRpe: 3, energy: 9, soreness: 2 }, "intermediate").band === "high" &&
  api.rpeCheckinResult({ workdayRpe: 1, energy: 2, soreness: 1 }, "intermediate").capsFired.join() === "energy 2" &&
  api.rpeCheckinResult({ workdayRpe: 1, energy: 2, soreness: 1 }, "intermediate").band === "mid");
check("Option B: the band never restructures the day", (() => {
  const shape = band => getSession(1, 0, { sets: {}, band }).exercises
    .map(e => `${e.id}:${e.sets}x${e.target}`).join(",");
  return shape("high") === shape("mid") && shape("mid") === shape("low");
})());
check("sore flags ease accessories only — the ME lift stands", (() => {
  const checkin = { workdayRpe: 4, energy: 7, soreness: 5, fatigue: [{ area: "quads", kind: "sore" }] };
  const record = { sets: {}, band: "mid", checkin };
  const plan = api.rpeDeployPlan(0, 0, record);
  const deployed = getSession(0, 0, { ...record, adaptations: plan.adaptations });
  const singleLeg = deployed.exercises.find(e => api.conjFamilies.singleLeg.some(f => f.id === e.id));
  const me = deployed.exercises[0];
  return plan.adaptations.length === 1 && plan.adaptations[0].slot === "squat" &&
    singleLeg.cap === 7 && me.id === "conj-box-squat" && me.target === 3;
})());
check("pain swaps the ME variation for its alternative, with the note", (() => {
  const checkin = { workdayRpe: 4, energy: 7, soreness: 5, fatigue: [{ area: "lowback", kind: "pain" }] };
  const record = { sets: {}, band: "high", checkin };
  const plan = api.rpeDeployPlan(1, 0, record);
  const deployed = getSession(1, 0, { ...record, adaptations: plan.adaptations });
  return plan.adaptations.some(a => a.slot === "hinge" && a.kind === "pain") &&
    deployed.exercises[0].name === "Deadlift" &&
    deployed.exercises[0].detail.includes("Pain swap") &&
    deployed.exercises[0].detail.includes("stop and reassess");
})());
check("the advisory fires on extreme ME days — and only there", (() => {
  const rough = { workdayRpe: 6, energy: 5, soreness: 9, fatigue: [] };
  const mePlan = api.rpeDeployPlan(0, 0, { sets: {}, band: "mid", checkin: rough });
  const dePlan = api.rpeDeployPlan(0, 2, { sets: {}, band: "mid", checkin: rough });
  const meSession = getSession(0, 0, { sets: {}, band: "mid", checkin: rough });
  return mePlan.whyLine.includes(api.conjAdvisory) && !dePlan.whyLine.includes(api.conjAdvisory) &&
    meSession.rpeCondNote === api.conjAdvisory;
})());
check("the advisory is the design's verbatim sentence",
  api.conjAdvisory === "Rough day on paper. The ramp will tell the truth — shut it down early if the warm-ups feel heavy.");

// --- History rendering ------------------------------------------------------------------------------
check("journalExercises keeps an archived variation on the page", (() => {
  // Pull-ups deploy as the lats primary only while the pull-up tick
  // is on; logged under that profile, they must still render after
  // the profile changes (the catalog carries every menu movement).
  const record = { sets: { "conj-pull-up": [{ load: "", value: 8, rpe: 7 }] }, finished: finishedAt, band: "high" };
  return api.journalExercises(0, 1, record).some(e => e.id === "conj-pull-up");
})());
check("the pull-up tick leads the lats slot; unticked it falls to the barbell row", (() => {
  setSettings({ maxes: { squat: 315, bench: 225, deadlift: 405 },
    gear: { cables: true, dipBars: false, stabilityBall: false, kettlebells: true, treadmill: true, bands: false, pullUp: true, plyoBox: false, medBalls: false } });
  const ticked = getSession(0, 1, { sets: {}, band: "high" }).exercises.filter(e => !e.conjMain);
  withMaxes();
  const unticked = getSession(0, 1, { sets: {}, band: "high" }).exercises.filter(e => !e.conjMain);
  return ticked[1].id === "conj-pull-up" && unticked[1].id === "conj-bb-row";
})());

const failed = results.filter(result => !result.pass);
console.log(`\n${results.length - failed.length}/${results.length} conjugate checks passed.`);
if (failed.length) process.exit(1);

// RPE template program check: loads web/program-rpe.js alone in a vm (the
// way megan-program.check.mjs loads Megan's module) and verifies the
// Full-Body Tiers design — the 9 tabled sessions, the readiness picker
// state, anchor rotation by completed sessions, equipment/experience
// resolution, deload and density levers, the percentage load table, and
// next-session seeding. Run: node rpe-program.check.mjs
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
const source = readFileSync(SOURCE_DIR + "web/program-rpe.js", "utf8");
vm.runInContext(source + `
;globalThis.__api = { programMeta, weeks, phases, phaseGroups, days, getSession, journalExercises,
  startingLoads, rpeNextSetSuggestion, rpeRecommendLift, rpeSettings, rpeSaveSettings };`, context);
const api = context.__api;
const { getSession, journalExercises } = api;
const finishedAt = "2026-11-30T15:00:00.000Z";

// Fabricate rotation state: finished lifting sessions in earlier slots.
function rotation(...finishedKeys) {
  const sessions = {};
  for (const key of finishedKeys) sessions[key] = { sets: {}, finished: finishedAt };
  context.state = { sessions };
}
const ids = session => session.exercises.map(exercise => exercise.id);

// --- Skeleton ---------------------------------------------------------------
check("program stamps rpe/v1", api.programMeta.program === "rpe" && api.programMeta.version === "v1");
check("16 weeks = 4 blocks of 4", api.weeks.length === 16);
check("every week resolves a phase", api.weeks.every((_, week) =>
  api.phases.some(phase => week >= phase.start && week < phase.end)));
check("phase groups cover all 16 weeks", api.phaseGroups.flatMap(([, group]) =>
  group.flatMap(phase => api.weeks.slice(phase.start, phase.end))).length === 16);

// --- The picker is the first step -------------------------------------------
rotation();
const fresh = getSession(0, 0, { sets: {} });
check("a fresh slot opens on the readiness picker", fresh.rpePicker === true);
check("the first anchor is squat", fresh.rpeAnchor === "squat");
check("a picked band deploys the tier", getSession(0, 0, { sets: {}, band: "mid" }).rpePicker === false);

// --- Anchor rotation advances per completed session -------------------------
rotation("0-0");
check("one finished session -> press anchor", getSession(0, 1, { sets: {} }).rpeAnchor === "press");
rotation("0-0", "0-1");
check("two finished sessions -> hinge anchor", getSession(0, 2, { sets: {} }).rpeAnchor === "hinge");
rotation("0-0", "0-1", "0-2");
check("three finished sessions -> squat again", getSession(1, 0, { sets: {} }).rpeAnchor === "squat");
rotation("0-3");
check("a finished conditioning day does not advance the rotation",
  getSession(1, 0, { sets: {} }).rpeAnchor === "squat");
rotation("0-0");
check("a stamped anchor on the record wins over derivation",
  getSession(0, 1, { sets: {}, anchor: "hinge", band: "high" }).rpeAnchor === "hinge");

// --- The 9 tabled sessions ----------------------------------------------------
rotation();
const squatHigh = getSession(0, 0, { sets: {}, band: "high" });
check("squat HIGH: barbell day, anchor 4x5 cap 8",
  ids(squatHigh).join() === "rpe-squat,rpe-bench,rpe-db-rdl,rpe-db-row,rpe-farmer" &&
  squatHigh.exercises[0].sets === 4 && squatHigh.exercises[0].target === 5 && squatHigh.exercises[0].cap === 8,
  ids(squatHigh).join(", "));
check("squat HIGH budgets ~57 min", squatHigh.duration === 57);
const squatMid = getSession(0, 0, { sets: {}, band: "mid" });
check("squat MID: two circuits, cap 7",
  ids(squatMid).join() === "rpe-goblet-squat,rpe-db-bench,rpe-db-rdl,rpe-db-row,rpe-dead-bug" &&
  squatMid.exercises.every(exercise => exercise.cap === null || exercise.cap === 7) && squatMid.duration === 42,
  ids(squatMid).join(", "));
const squatLow = getSession(0, 0, { sets: {}, band: "low" });
check("squat LOW: bodyweight circuit + mobility, cap 6",
  ids(squatLow).join() === "rpe-db-box-squat,rpe-push-up,rpe-glute-bridge,rpe-mobility" && squatLow.duration === 28,
  ids(squatLow).join(", "));
rotation("0-0");
const pressHigh = getSession(0, 1, { sets: {}, band: "high" });
check("press HIGH: bench anchor, pulldown + pallof with cables",
  ids(pressHigh).join() === "rpe-bench,rpe-squat,rpe-pulldown,rpe-db-rdl,rpe-pallof", ids(pressHigh).join(", "));
const pressMid = getSession(0, 1, { sets: {}, band: "mid" });
check("press MID: cable row in circuit A with cables",
  ids(pressMid).join() === "rpe-db-bench,rpe-goblet-squat,rpe-cable-row,rpe-db-press,rpe-farmer", ids(pressMid).join(", "));
const pressLow = getSession(0, 1, { sets: {}, band: "low" });
check("press LOW: push-up / box squat / inverted row + mobility",
  ids(pressLow).join() === "rpe-push-up,rpe-bw-box-squat,rpe-inverted-row,rpe-mobility", ids(pressLow).join(", "));
rotation("0-0", "0-1");
const hingeHigh = getSession(0, 2, { sets: {}, band: "high" });
check("hinge HIGH: deadlift 4x4 anchor, press second, farmer x3",
  ids(hingeHigh).join() === "rpe-deadlift,rpe-bb-press,rpe-split-squat,rpe-cs-row,rpe-farmer" &&
  hingeHigh.exercises[0].target === 4 && hingeHigh.exercises[4].sets === 3, ids(hingeHigh).join(", "));
const hingeMid = getSession(0, 2, { sets: {}, band: "mid" });
check("hinge MID: KB deadlift (profile), pulldown, pallof",
  ids(hingeMid).join() === "rpe-db-deadlift,rpe-db-press,rpe-pulldown,rpe-glute-bridge,rpe-pallof" &&
  hingeMid.exercises[0].name === "Kettlebell deadlift", ids(hingeMid).join(", "));
const hingeLow = getSession(0, 2, { sets: {}, band: "low" });
check("hinge LOW: pull-through with cables",
  ids(hingeLow).join() === "rpe-pull-through,rpe-incline-push-up,rpe-dead-bug,rpe-mobility", ids(hingeLow).join(", "));

// --- Equipment profile resolves the swap chains -------------------------------
api.rpeSaveSettings({ experience: "intermediate", gear: { cables: false, dipBars: false, stabilityBall: false, medicineBall: false, kettlebells: false, treadmill: false } });
rotation("0-0");
check("no cables: press HIGH falls to pullover + dead bug",
  ids(getSession(0, 1, { sets: {}, band: "high" })).join() === "rpe-bench,rpe-squat,rpe-db-pullover,rpe-db-rdl,rpe-dead-bug");
check("no cables: press MID circuit A falls to the one-arm row",
  ids(getSession(0, 1, { sets: {}, band: "mid" }))[2] === "rpe-db-row");
rotation("0-0", "0-1");
check("no cables: hinge LOW falls to the light DB deadlift",
  ids(getSession(0, 2, { sets: {}, band: "low" }))[0] === "rpe-db-deadlift");
check("no kettlebells: hinge MID deadlift is the dumbbell version",
  getSession(0, 2, { sets: {}, band: "mid" }).exercises[0].name === "Dumbbell deadlift");
api.rpeSaveSettings({ experience: "intermediate", gear: { cables: true, dipBars: false, stabilityBall: false, medicineBall: true, kettlebells: true, treadmill: true } });

// --- Experience scaling -------------------------------------------------------
api.rpeSaveSettings({ experience: "novice", gear: { cables: true, dipBars: false, stabilityBall: false, medicineBall: true, kettlebells: true, treadmill: true } });
rotation();
const noviceHigh = getSession(0, 0, { sets: {}, band: "high" });
check("novice: accessories drop to 2 sets, anchor untouched",
  noviceHigh.exercises[0].sets === 4 && noviceHigh.exercises[2].sets === 2 && noviceHigh.exercises[4].sets === 2);
check("novice: MID week 3 keeps circuit A at 3 rounds",
  getSession(2, 0, { sets: {}, band: "mid" }).exercises[0].sets === 3);
api.rpeSaveSettings({ experience: "experienced", gear: { cables: true, dipBars: false, stabilityBall: false, medicineBall: true, kettlebells: true, treadmill: true } });
const expHigh = getSession(0, 0, { sets: {}, band: "high" });
check("experienced: HIGH finisher gains a set", expHigh.exercises[4].sets === 3);
api.rpeSaveSettings({ experience: "intermediate", gear: { cables: true, dipBars: false, stabilityBall: false, medicineBall: true, kettlebells: true, treadmill: true } });
check("intermediate: MID block week 3 boosts circuit A to 4 rounds",
  getSession(2, 0, { sets: {}, band: "mid" }).exercises[0].sets === 4);

// --- Deload-leaning week 4 ------------------------------------------------------
rotation();
const deloadHigh = getSession(3, 0, { sets: {}, band: "high" });
check("deload week: anchor loses a set and caps drop to 7",
  deloadHigh.exercises[0].sets === 3 && deloadHigh.exercises[0].cap === 7 && deloadHigh.rpeDeload === true);
check("deload week: LOW cap drops to 5",
  getSession(3, 0, { sets: {}, band: "low" }).exercises[0].cap === 5);

// --- Conditioning mini-day -------------------------------------------------------
rotation();
const condHigh = getSession(0, 3, { sets: {}, band: "high" });
check("conditioning HIGH: sprints + steady walk, ~30 min",
  ids(condHigh).join() === "rpe-cond-sprints,rpe-cond-walk" && condHigh.duration === 30 && condHigh.optional === true);
check("conditioning LOW: one easy walk, ~20 min",
  ids(getSession(0, 3, { sets: {}, band: "low" })).join() === "rpe-cond-walk" &&
  getSession(0, 3, { sets: {}, band: "low" }).duration === 20);
check("conditioning also opens on the picker", getSession(0, 3, { sets: {} }).rpePicker === true);

// --- History resurrection ---------------------------------------------------------
rotation();
const mixedRecord = { sets: { "rpe-goblet-squat": { 0: { load: 40, value: 8, rpe: 7 } } }, band: "high", anchor: "squat" };
check("journalExercises resurrects sets logged under another tier",
  journalExercises(0, 0, mixedRecord).some(exercise => exercise.id === "rpe-goblet-squat"));

// --- The percentage table (the design's worked bench example) ----------------------
const bench = { id: "rpe-bench", weighted: true, perHand: false, cap: 8, target: 5 };
const suggest = (load, reps, rpe, exercise = bench) => api.rpeNextSetSuggestion(exercise, { load, reps, rpe });
check("185x5 @ RPE 8 (at cap) holds at 185", suggest(185, 5, 8)?.weight === 185 && suggest(185, 5, 8)?.direction === "hold");
check("185x5 @ RPE 9 (over cap) drops 5% to 175", suggest(185, 5, 9)?.weight === 175);
check("185x4 (1 missed) drops 5% to 175", suggest(185, 4, 8)?.weight === 175);
check("185x3 (2 missed) drops 7.5% to 170", suggest(185, 3, 8)?.weight === 170);
check("185x2 (3+ missed) drops 10% to 165", suggest(185, 2, 8)?.weight === 165);
check("185x5 @ RPE 10 drops 10% to 165", suggest(185, 5, 10)?.weight === 165);
check("185x5 @ RPE 7 (under cap) adds 2.5% to 190", suggest(185, 5, 7)?.weight === 190);
check("no RPE, no suggestion", api.rpeNextSetSuggestion(bench, { load: 185, reps: 5 }) === null);
check("bodyweight work gets no load suggestion",
  api.rpeNextSetSuggestion({ id: "rpe-push-up", weighted: false, cap: 6, target: 12 }, { load: 0, reps: 10, rpe: 6 }) === null);
check("LOW-band blowout says to skip the last set",
  /skip this exercise's last set/.test(suggest(100, 2, 9, { ...bench, cap: 6 })?.reason ?? ""));

// --- Next-session seeding ------------------------------------------------------------
rotation();
const squatExercise = { id: "rpe-squat", weighted: true, perHand: false, cap: 8, target: 5 };
const highDay = load => ({ finished: finishedAt, band: "high", anchor: "squat",
  sets: { "rpe-squat": [{ load, reps: 5, rpe: 8, done: true }] } });
const twoHighDays = { "0-0": highDay(180), "0-1": highDay(185) };
context.state = { sessions: twoHighDays };
check("clean HIGH days past calibration step the anchor up 5 lb",
  api.rpeRecommendLift(twoHighDays, 0, 2, squatExercise)?.weight === 190,
  JSON.stringify(api.rpeRecommendLift(twoHighDays, 0, 2, squatExercise)));
const oneHighDay = { "0-0": highDay(185) };
context.state = { sessions: oneHighDay };
check("inside the calibration window the step is withheld (table holds at cap)",
  api.rpeRecommendLift(oneHighDay, 0, 1, squatExercise)?.weight === 185);
const midDay = { finished: finishedAt, band: "mid", anchor: "press",
  sets: { "rpe-db-bench": [{ load: 40, reps: 8, rpe: 7.5, done: true }] } };
const midSessions = { "0-0": midDay };
context.state = { sessions: midSessions };
const dbBench = { id: "rpe-db-bench", weighted: true, perHand: true, cap: 7, target: 8 };
check("a MID day's over-cap final set seeds -5% next session (40 -> 37.5 per hand)",
  api.rpeRecommendLift(midSessions, 0, 1, dbBench)?.weight === 37.5,
  JSON.stringify(api.rpeRecommendLift(midSessions, 0, 1, dbBench)));
check("no history, no seed (startingLoads text carries the first day)",
  api.rpeRecommendLift({}, 0, 0, squatExercise) === null && typeof api.startingLoads["rpe-squat"] === "string");

const failed = results.filter(result => !result.pass);
console.log(`\n${results.length - failed.length}/${results.length} rpe-program checks passed.`);
if (failed.length) process.exit(1);
console.log("PASS  rpe program: picker-first sessions, rotation by completion, 9 tabled tiers, profile/experience resolution, deload + density levers, the % table, and next-session seeding.");

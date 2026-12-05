// RPE template program check: loads web/program-rpe.js alone in a vm (the
// way megan-program.check.mjs loads Megan's module) and verifies the
// Full-Body Tiers design — the 9 tabled sessions, the readiness picker
// state, anchor rotation by completed sessions, equipment/experience
// resolution, deload and density levers, the percentage load table, and
// next-session seeding. v3 adds the pull-up bar: default-off resolution
// for v1/v2 profiles, its two chain deployments, and the gear-gated
// pull-up / chin-up Alternatives. Run: node rpe-program.check.mjs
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
const swapsSource = readFileSync(SOURCE_DIR + "web/swaps.js", "utf8");
vm.runInContext(source + "\n" + swapsSource + `
;globalThis.__api = { programMeta, weeks, phases, phaseGroups, days, getSession, journalExercises,
  startingLoads, rpeNextSetSuggestion, rpeRecommendLift, rpeSettings, rpeSaveSettings,
  rpeHealthPayload, rpeHealthURL, swapChoices, swapOptionVisible, swaps,
  rpeCheckinScore, rpeCheckinResult, rpeDeployPlan, rpeGentlestAlternative,
  rpeApplySlotAction, rpePlanAdaptations, rpeFatigueAreas, rpeCondTier };`, context);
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
check("program stamps rpe/v12", api.programMeta.program === "rpe" && api.programMeta.version === "v12");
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
check("squat HIGH: barbell day, anchor 5x5 cap 8, finisher trimmed to 1 set (v2 rebalance)",
  ids(squatHigh).join() === "rpe-squat,rpe-bench,rpe-db-rdl,rpe-db-row,rpe-farmer" &&
  squatHigh.exercises[0].sets === 5 && squatHigh.exercises[0].target === 5 && squatHigh.exercises[0].cap === 8 &&
  squatHigh.exercises[4].sets === 1,
  ids(squatHigh).join(", "));
check("squat HIGH budgets ~57 min (<= 60 cap)", squatHigh.duration === 57);
const squatMid = getSession(0, 0, { sets: {}, band: "mid" });
check("squat MID: 4 straight main-lift sets + one accessory circuit x2 rounds, cap 7",
  ids(squatMid).join() === "rpe-goblet-squat,rpe-db-bench,rpe-db-rdl,rpe-db-row,rpe-dead-bug" &&
  squatMid.exercises[0].sets === 4 && squatMid.exercises[0].group === undefined &&
  squatMid.exercises.slice(1).every(exercise => exercise.sets === 2 && exercise.group === "A") &&
  squatMid.exercises.every(exercise => exercise.cap === null || exercise.cap === 7) && squatMid.duration === 42,
  ids(squatMid).join(", "));
const squatLow = getSession(0, 0, { sets: {}, band: "low" });
check("squat LOW: bodyweight circuit + mobility, cap 6",
  ids(squatLow).join() === "rpe-db-box-squat,rpe-push-up,rpe-glute-bridge,rpe-inverted-row,rpe-mobility" && squatLow.duration === 28,
  ids(squatLow).join(", "));
rotation("0-0");
const pressHigh = getSession(0, 1, { sets: {}, band: "high" });
check("press HIGH: bench anchor, pulldown + pallof with cables",
  ids(pressHigh).join() === "rpe-bench,rpe-squat,rpe-pulldown,rpe-db-rdl,rpe-pallof", ids(pressHigh).join(", "));
const pressMid = getSession(0, 1, { sets: {}, band: "mid" });
check("press MID: DB bench main lift, cable row in the accessory circuit with cables",
  ids(pressMid).join() === "rpe-db-bench,rpe-goblet-squat,rpe-cable-row,rpe-db-press,rpe-farmer" &&
  pressMid.exercises[0].sets === 4 && pressMid.duration === 41, ids(pressMid).join(", "));
const pressLow = getSession(0, 1, { sets: {}, band: "low" });
check("press LOW: push-up / box squat / inverted row + mobility",
  ids(pressLow).join() === "rpe-push-up,rpe-bw-box-squat,rpe-inverted-row,rpe-glute-bridge,rpe-mobility", ids(pressLow).join(", "));
rotation("0-0", "0-1");
const hingeHigh = getSession(0, 2, { sets: {}, band: "high" });
check("hinge HIGH: deadlift 5x4 anchor, press second, farmer x2",
  ids(hingeHigh).join() === "rpe-deadlift,rpe-bb-press,rpe-split-squat,rpe-cs-row,rpe-farmer" &&
  hingeHigh.exercises[0].sets === 5 && hingeHigh.exercises[0].target === 4 && hingeHigh.exercises[4].sets === 2 &&
  hingeHigh.duration === 57, ids(hingeHigh).join(", "));
check("press HIGH budgets ~56 min (<= 60 cap)",
  getSession(0, 1, { sets: {}, band: "high", anchor: "press" }).duration === 56);
const hingeMid = getSession(0, 2, { sets: {}, band: "mid" });
check("hinge MID: KB deadlift main lift (profile), pulldown + pallof in the circuit",
  ids(hingeMid).join() === "rpe-db-deadlift,rpe-db-press,rpe-pulldown,rpe-glute-bridge,rpe-pallof" &&
  hingeMid.exercises[0].name === "Kettlebell deadlift" && hingeMid.exercises[0].sets === 4 &&
  hingeMid.duration === 42, ids(hingeMid).join(", "));
const hingeLow = getSession(0, 2, { sets: {}, band: "low" });
check("hinge LOW: pull-through with cables",
  ids(hingeLow).join() === "rpe-pull-through,rpe-incline-push-up,rpe-dead-bug,rpe-bw-box-squat,rpe-mobility", ids(hingeLow).join(", "));

// --- Equipment profile resolves the swap chains -------------------------------
api.rpeSaveSettings({ experience: "intermediate", gear: { cables: false, dipBars: false, stabilityBall: false, medicineBall: false, kettlebells: false, treadmill: false } });
rotation("0-0");
check("no cables: press HIGH falls to pullover + dead bug",
  ids(getSession(0, 1, { sets: {}, band: "high" })).join() === "rpe-bench,rpe-squat,rpe-db-pullover,rpe-db-rdl,rpe-dead-bug");
check("no cables: press MID accessory circuit falls to the one-arm row",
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
check("novice: accessories drop to 2 sets, anchor untouched at 5",
  noviceHigh.exercises[0].sets === 5 && noviceHigh.exercises[2].sets === 2 && noviceHigh.exercises[4].sets === 1);
check("novice: MID week 3 main stays 4 straight sets, circuit stays 2 rounds",
  getSession(2, 0, { sets: {}, band: "mid" }).exercises[0].sets === 4 &&
  getSession(2, 0, { sets: {}, band: "mid" }).exercises[1].sets === 2);
api.rpeSaveSettings({ experience: "experienced", gear: { cables: true, dipBars: false, stabilityBall: false, medicineBall: true, kettlebells: true, treadmill: true } });
const expHigh = getSession(0, 0, { sets: {}, band: "high" });
check("experienced: HIGH finisher gains a set (1 -> 2)", expHigh.exercises[4].sets === 2);
api.rpeSaveSettings({ experience: "intermediate", gear: { cables: true, dipBars: false, stabilityBall: false, medicineBall: true, kettlebells: true, treadmill: true } });
check("intermediate: MID block week 3 adds a 3rd circuit round, main lift unchanged",
  getSession(2, 0, { sets: {}, band: "mid" }).exercises[0].sets === 4 &&
  getSession(2, 0, { sets: {}, band: "mid" }).exercises[1].sets === 3);

// --- Deload-leaning week 4 ------------------------------------------------------
rotation();
const deloadHigh = getSession(3, 0, { sets: {}, band: "high" });
check("deload week: HIGH anchor drops 5 -> 4 sets and caps drop to 7",
  deloadHigh.exercises[0].sets === 4 && deloadHigh.exercises[0].cap === 7 && deloadHigh.rpeDeload === true);
check("deload week: MID main lift drops 4 -> 3 sets, cap 6",
  getSession(3, 0, { sets: {}, band: "mid" }).exercises[0].sets === 3 &&
  getSession(3, 0, { sets: {}, band: "mid" }).exercises[0].cap === 6);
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

// --- v2: settings defaults — v1-saved profiles keep working -----------------------
const fullGear = { cables: true, dipBars: false, stabilityBall: false, medicineBall: true, kettlebells: true, treadmill: true, bands: false };
api.rpeSaveSettings({ experience: "intermediate", gear: { cables: true, dipBars: false, stabilityBall: false, medicineBall: true, kettlebells: true, treadmill: true } });
check("v2: a v1-saved profile (no bands/modality/health keys) resolves bands off, treadmill, health off",
  api.rpeSettings().gear.bands === false && api.rpeSettings().conditioningModality === "treadmill" && api.rpeSettings().appleHealth === false);
api.rpeSaveSettings({ experience: "intermediate", gear: fullGear, conditioningModality: "elliptical", appleHealth: true });
check("v2: an unknown modality falls back to treadmill; the health opt-in persists",
  api.rpeSettings().conditioningModality === "treadmill" && api.rpeSettings().appleHealth === true);

// --- v2: resistance bands in the swap chains ---------------------------------------
const bandsGear = { cables: false, dipBars: false, stabilityBall: false, medicineBall: false, kettlebells: true, treadmill: true, bands: true };
api.rpeSaveSettings({ experience: "intermediate", gear: bandsGear });
rotation();
check("bands, no cables: press HIGH pull slot is the band row",
  ids(getSession(0, 1, { sets: {}, band: "high", anchor: "press" }))[2] === "rpe-band-row",
  ids(getSession(0, 1, { sets: {}, band: "high", anchor: "press" })).join(", "));
check("bands, no cables: press HIGH finisher is the band Pallof press",
  ids(getSession(0, 1, { sets: {}, band: "high", anchor: "press" })).at(-1) === "rpe-band-pallof");
check("bands, no cables: hinge LOW opens with the band pull-through",
  ids(getSession(0, 2, { sets: {}, band: "low", anchor: "hinge" }))[0] === "rpe-band-pull-through");
check("bands, no cables: hinge MID circuit pull is the band row, core the band Pallof",
  ids(getSession(0, 2, { sets: {}, band: "mid", anchor: "hinge" }))[2] === "rpe-band-row" &&
  ids(getSession(0, 2, { sets: {}, band: "mid", anchor: "hinge" })).at(-1) === "rpe-band-pallof",
  ids(getSession(0, 2, { sets: {}, band: "mid", anchor: "hinge" })).join(", "));
check("bands, no cables: press MID circuit pull is the band row",
  ids(getSession(0, 1, { sets: {}, band: "mid", anchor: "press" }))[2] === "rpe-band-row",
  ids(getSession(0, 1, { sets: {}, band: "mid", anchor: "press" })).join(", "));
check("bands keep session math: press HIGH still 5 exercises, hinge LOW still 5 (v8: circuit + optional + mobility)",
  getSession(0, 1, { sets: {}, band: "high", anchor: "press" }).exercises.length === 5 &&
  getSession(0, 2, { sets: {}, band: "low", anchor: "hinge" }).exercises.length === 5);
api.rpeSaveSettings({ experience: "experienced", gear: bandsGear });
check("bands + experienced: press MID accessory circuit gains the band pull-apart",
  ids(getSession(0, 1, { sets: {}, band: "mid", anchor: "press" })).includes("rpe-band-pull-apart"),
  ids(getSession(0, 1, { sets: {}, band: "mid", anchor: "press" })).join(", "));
check("bands + experienced: press LOW push-up becomes the band-resisted push-up",
  ids(getSession(0, 1, { sets: {}, band: "low", anchor: "press" }))[0] === "rpe-band-push-up");
api.rpeSaveSettings({ experience: "intermediate", gear: { ...bandsGear, bands: false } });
const anyBandExercise = ["squat", "press", "hinge"].some(anchor =>
  ["high", "mid", "low"].some(band =>
    ids(getSession(0, 0, { sets: {}, band, anchor })).some(id => id.includes("band"))));
check("bands unticked: no band exercise appears in any session", !anyBandExercise);
api.rpeSaveSettings({ experience: "experienced", gear: { ...bandsGear, bands: false } });
check("bands unticked (experienced): no pull-apart, plain push-up returns",
  !ids(getSession(0, 1, { sets: {}, band: "mid", anchor: "press" })).some(id => id.includes("band")) &&
  ids(getSession(0, 1, { sets: {}, band: "low", anchor: "press" }))[0] === "rpe-push-up");

// --- v2: conditioning modalities — correlated versions of the same tiers ------------
for (const [modality, sprintId, steadyId, sprintName, lowName] of [
  ["treadmill", "rpe-cond-sprints", "rpe-cond-walk", "Alactic treadmill sprints", "Light treadmill walk"],
  ["bike", "rpe-cond-bike-sprints", "rpe-cond-bike", "Alactic bike sprints", "Easy spin"],
  ["rower", "rpe-cond-row-sprints", "rpe-cond-row", "Alactic rowing sprints", "Easy row"]
]) {
  api.rpeSaveSettings({ experience: "intermediate", gear: fullGear, conditioningModality: modality });
  rotation();
  const high = getSession(0, 3, { sets: {}, band: "high" });
  const mid = getSession(0, 3, { sets: {}, band: "mid" });
  const low = getSession(0, 3, { sets: {}, band: "low" });
  check(`${modality}: HIGH correlates — sprints + steady, 30 min, 6 x 15 s on 85 s, grade translated`,
    ids(high).join() === `${sprintId},${steadyId}` && high.duration === 30 && high.rpeModality === modality &&
    high.exercises[0].name === sprintName && /6 × 15/.test(high.exercises[0].detail) &&
    /85 seconds/.test(high.exercises[0].detail) && /12–15% grade/.test(high.exercises[0].detail),
    ids(high).join(", "));
  check(`${modality}: MID/LOW correlate — 28/20 min on the steady id`,
    ids(mid).join() === steadyId && mid.duration === 28 &&
    ids(low).join() === steadyId && low.duration === 20 && low.exercises[0].name === lowName);
}
api.rpeSaveSettings({ experience: "intermediate", gear: fullGear, conditioningModality: "treadmill" });
const bikeLogRecord = { sets: { "rpe-cond-bike": { 0: { value: 28 } } }, band: "mid", anchor: "conditioning", modality: "bike" };
check("journalExercises resurrects bike sets after the toggle returns to treadmill",
  journalExercises(0, 3, bikeLogRecord).some(exercise => exercise.id === "rpe-cond-bike"));

// --- v2: Apple Health payload — the four-line plain-text contract ---------------------
api.rpeSaveSettings({ experience: "intermediate", gear: fullGear, conditioningModality: "treadmill", appleHealth: false });
rotation();
const liftSession = getSession(0, 0, { sets: {}, band: "high", anchor: "squat" });
const liftRecord = { finished: finishedAt, duration: "57", band: "high", anchor: "squat", sets: {} };
check("health payload: lifting is Strength, four lines in contract order",
  api.rpeHealthPayload(liftSession, liftRecord) === "Strength\n57\n2026-11-30\nSquat — HIGH",
  JSON.stringify(api.rpeHealthPayload(liftSession, liftRecord)));
for (const [modality, type, label] of [["treadmill", "Walking", "Treadmill"], ["bike", "Cycling", "Bike"], ["rower", "Rowing", "Rower"]]) {
  api.rpeSaveSettings({ experience: "intermediate", gear: fullGear, conditioningModality: modality });
  const session = getSession(0, 3, { sets: {}, band: "mid" });
  const record = { finished: finishedAt, duration: 28, band: "mid", anchor: "conditioning", modality, sets: {} };
  check(`health payload: ${modality} conditioning is ${type}`,
    api.rpeHealthPayload(session, record) === `${type}\n28\n2026-11-30\n${label} — MID`,
    JSON.stringify(api.rpeHealthPayload(session, record)));
}
check("health payload: an unfinished session sends nothing",
  api.rpeHealthPayload(liftSession, { sets: {} }) === null && api.rpeHealthURL(liftSession, { sets: {} }) === null);
check("health URL calls the Shortcut by its exact name, payload as text input",
  api.rpeHealthURL(liftSession, liftRecord) ===
    "shortcuts://run-shortcut?name=Log%20RPE%20Workout&input=text&text=" +
    encodeURIComponent("Strength\n57\n2026-11-30\nSquat — HIGH"),
  api.rpeHealthURL(liftSession, liftRecord));

// --- v4: payload line 5 — the stamped session average rides along --------------
check("v4: payload line 5 carries the stamped average, lines 1-4 byte-unchanged",
  api.rpeHealthPayload(liftSession, { ...liftRecord, avgRpe: 7.3 }) ===
    "Strength\n57\n2026-11-30\nSquat — HIGH\nAvg RPE 7.3",
  JSON.stringify(api.rpeHealthPayload(liftSession, { ...liftRecord, avgRpe: 7.3 })));
check("v4: a whole-number average still prints one decimal on line 5 (Avg RPE 8.0)",
  api.rpeHealthPayload(liftSession, { ...liftRecord, avgRpe: 8 }).endsWith("\nAvg RPE 8.0"));
check("v4: the URL encodes the five-line payload whole",
  api.rpeHealthURL(liftSession, { ...liftRecord, avgRpe: 7.3 }) ===
    "shortcuts://run-shortcut?name=Log%20RPE%20Workout&input=text&text=" +
    encodeURIComponent("Strength\n57\n2026-11-30\nSquat — HIGH\nAvg RPE 7.3"));
api.rpeSaveSettings({ experience: "intermediate", gear: fullGear });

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
// --- Cousin report, pinned (2026-12-04 investigation): RPE direction ------
// A member reported that entering RPE 5 sent the suggested weight DOWN.
// The source trace (rpeAdjustment) showed the RPE comparison is not
// inverted: at full reps an easy set rises under every tier cap. The
// only downward routes are the ones the table checks BEFORE RPE —
// missed reps (which override RPE by design), RPE 10, RPE over the cap.
// Both halves are pinned here so the behavior is a tested contract.
check("RPE 5 at full reps rises 2.5% under the HIGH cap 8",
  suggest(185, 5, 5)?.weight === 190 && suggest(185, 5, 5)?.direction === "up");
check("RPE 5 at full reps rises under the MID cap 7 and the LOW cap 6",
  suggest(185, 5, 5, { ...bench, cap: 7 })?.direction === "up" &&
  suggest(185, 5, 5, { ...bench, cap: 6 })?.direction === "up");
check("RPE 5 with 1 missed rep drops 5% — missed reps override RPE, and the reason names them",
  suggest(185, 4, 5)?.weight === 175 && /missed 1 rep/.test(suggest(185, 4, 5)?.reason ?? ""));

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
const easyHighDay = load => ({ finished: finishedAt, band: "high", anchor: "squat",
  sets: { "rpe-squat": [{ load, reps: 5, rpe: 5, done: true }] } });
const easySessions = { "0-0": easyHighDay(180), "0-1": easyHighDay(185) };
context.state = { sessions: easySessions };
check("an all-easy HIGH day (RPE 5, full reps) seeds the anchor UP next session",
  api.rpeRecommendLift(easySessions, 0, 2, squatExercise)?.direction === "up",
  JSON.stringify(api.rpeRecommendLift(easySessions, 0, 2, squatExercise)));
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

// --- v2 addendum: Alternatives — every lifting exercise, bodyweight always there ----
api.rpeSaveSettings({ experience: "intermediate", gear: fullGear });
rotation();
const deployable = new Map();
for (const profile of [fullGear, bandsGear, { cables: false, dipBars: false, stabilityBall: false, medicineBall: false, kettlebells: false, treadmill: false, bands: false }]) {
  api.rpeSaveSettings({ experience: "intermediate", gear: profile });
  for (const anchor of ["squat", "press", "hinge"]) for (const band of ["high", "mid", "low"]) {
    for (const exercise of getSession(0, 0, { sets: {}, band, anchor }).exercises) {
      if (exercise.id !== "rpe-mobility") deployable.set(exercise.id, exercise);
    }
  }
}
api.rpeSaveSettings({ experience: "experienced", gear: bandsGear });
for (const exercise of getSession(0, 1, { sets: {}, band: "mid", anchor: "press" }).exercises) deployable.set(exercise.id, exercise);
for (const exercise of getSession(0, 1, { sets: {}, band: "low", anchor: "press" }).exercises) {
  if (exercise.id !== "rpe-mobility") deployable.set(exercise.id, exercise);
}
api.rpeSaveSettings({ experience: "intermediate", gear: fullGear });
const altProblems = [];
for (const [id, exercise] of deployable) {
  const choices = api.swapChoices(exercise);
  // v3: gear-gated options (pull-up / chin-up carry needs:"pullUp") ride
  // the full resolution list but are only OFFERED while their tick is on,
  // so the 2-3 count and the bodyweight presence are judged on the
  // visible window under the profile in force — none of the profiles
  // above ticks the pull-up bar, so their visible lists are the v2 lists.
  // The slot invariants below still run against the full list.
  const visible = choices.filter(choice => api.swapOptionVisible(choice, exercise.logKey ?? exercise.id));
  if (visible.length < 2 || visible.length > 3) altProblems.push(`${id}: ${visible.length} visible alternatives`);
  if (!visible.some(choice => choice.weighted === false)) altProblems.push(`${id}: no bodyweight option`);
  if (!choices.every(choice => choice.logKey.startsWith(id + ":") && choice.sets === exercise.sets && Number.isFinite(choice.target)))
    altProblems.push(`${id}: a choice lost the slot's sets/target or key`);
  if (Number.isFinite(exercise.cap) && !choices.every(choice => choice.cap === exercise.cap))
    altProblems.push(`${id}: a choice lost the slot's RPE cap`);
}
check("alternatives: every deployable lifting exercise offers 2-3, bodyweight always among them",
  altProblems.length === 0, altProblems.join("; "));
check("alternatives: the mobility flow and conditioning work get no fold",
  (api.swaps["rpe-mobility"] ?? []).length === 0 &&
  Object.keys(api.swaps).filter(id => id.startsWith("rpe-cond")).length === 0);

// A mid-session swap keeps two clean history lines: the barbell seed reads
// only the barbell rows, the goblet variation seeds from its own rows.
const swapDay = { finished: finishedAt, band: "high", anchor: "squat",
  sets: {
    "rpe-squat": [{ load: 185, reps: 5, rpe: 8, done: true }],
    "rpe-squat:goblet-squat": [{ load: 80, reps: 8, rpe: 7, done: true }]
  },
  swaps: { "rpe-squat": "rpe-squat:goblet-squat" } };
const swapSessions = { "0-0": swapDay };
context.state = { sessions: swapSessions };
check("swap history: the barbell squat seed ignores the goblet rows (holds 185)",
  api.rpeRecommendLift(swapSessions, 0, 1, squatExercise)?.weight === 185,
  JSON.stringify(api.rpeRecommendLift(swapSessions, 0, 1, squatExercise)));
rotation();
const squatSlot = getSession(0, 0, { sets: {}, band: "high", anchor: "squat" }).exercises[0];
const gobletChoice = api.swapChoices(squatSlot).find(choice => choice.name === "Goblet squat");
context.state = { sessions: swapSessions };
check("swap history: the goblet variation seeds from its own rows (80 @ RPE 7 under cap -> 85)",
  gobletChoice?.logKey === "rpe-squat:goblet-squat" && gobletChoice.cap === 8 && gobletChoice.target === 8 &&
  api.rpeRecommendLift(swapSessions, 0, 1, gobletChoice)?.weight === 85,
  JSON.stringify(api.rpeRecommendLift(swapSessions, 0, 1, gobletChoice)));
const swapDayAtCap = { finished: finishedAt, band: "high", anchor: "squat",
  sets: {
    "rpe-squat": [{ load: 185, reps: 5, rpe: 8, done: true }],
    "rpe-squat:goblet-squat": [{ load: 80, reps: 8, rpe: 8, done: true }]
  },
  swaps: { "rpe-squat": "rpe-squat:goblet-squat" } };
check("swap history: a variation never earns the anchor step rule (at-cap day holds 80, no +5 step)",
  api.rpeRecommendLift({ "0-0": swapDayAtCap, "0-1": swapDayAtCap }, 0, 2, gobletChoice)?.weight === 80,
  JSON.stringify(api.rpeRecommendLift({ "0-0": swapDayAtCap, "0-1": swapDayAtCap }, 0, 2, gobletChoice)));

// MID main lift calibration: a fresh trainee's MID main carries the
// calibration-set note, exactly like a HIGH main.
rotation();
api.rpeSaveSettings({ experience: "intermediate", gear: fullGear });
check("MID main lift carries the calibration-set note while the window is open",
  getSession(0, 0, { sets: {}, band: "mid", anchor: "squat" }).exercises[0].detail.includes("Calibration set"));

// --- v3: pull-up bar — default-off, chain deployments, gated alternatives ---------
const pullUpGear = { cables: false, dipBars: false, stabilityBall: false, medicineBall: false, kettlebells: true, treadmill: true, bands: true, pullUp: true };
api.rpeSaveSettings({ experience: "intermediate", gear: { cables: true, dipBars: false, stabilityBall: false, medicineBall: true, kettlebells: true, treadmill: true, bands: true } });
check("v3: a v2-saved profile (bands key, no pullUp key) resolves the pull-up bar off",
  api.rpeSettings().gear.pullUp === false);
api.rpeSaveSettings({ experience: "intermediate", gear: pullUpGear });
rotation();
check("v3: pull-up bar, no cables: press HIGH pull slot deploys the pull-up, ahead of the band row",
  ids(getSession(0, 1, { sets: {}, band: "high", anchor: "press" }))[2] === "rpe-pull-up",
  ids(getSession(0, 1, { sets: {}, band: "high", anchor: "press" })).join(", "));
const pullUpSlot = getSession(0, 1, { sets: {}, band: "high", anchor: "press" }).exercises[2];
check("v3: the deployed pull-up is bodyweight — 3 sets of 8, no RPE cap, pair group A",
  pullUpSlot.sets === 3 && pullUpSlot.target === 8 && pullUpSlot.weighted === false &&
  pullUpSlot.cap === null && pullUpSlot.group === "A");
check("v3: pull-up bar: hinge MID circuit pull deploys the pull-up",
  ids(getSession(0, 2, { sets: {}, band: "mid", anchor: "hinge" }))[2] === "rpe-pull-up",
  ids(getSession(0, 2, { sets: {}, band: "mid", anchor: "hinge" })).join(", "));
check("v3: pull-up bar keeps session math: press HIGH still 5 exercises, hinge MID still 5",
  getSession(0, 1, { sets: {}, band: "high", anchor: "press" }).exercises.length === 5 &&
  getSession(0, 2, { sets: {}, band: "mid", anchor: "hinge" }).exercises.length === 5);
api.rpeSaveSettings({ experience: "intermediate", gear: { ...pullUpGear, cables: true } });
check("v3: cables + pull-up bar: cables still head the press HIGH pull slot",
  ids(getSession(0, 1, { sets: {}, band: "high", anchor: "press" }))[2] === "rpe-pulldown");
api.rpeSaveSettings({ experience: "intermediate", gear: { ...pullUpGear, pullUp: false } });
const anyPullUp = ["squat", "press", "hinge"].some(anchor =>
  ["high", "mid", "low"].some(band =>
    ids(getSession(0, 0, { sets: {}, band, anchor })).includes("rpe-pull-up")));
check("v3: pull-up bar unticked: the pull-up deploys nowhere", !anyPullUp);
// The fold gate is display-only: with the bar off, the pulldown fold
// offers exactly the v2 three while resolution keeps all five options.
api.rpeSaveSettings({ experience: "intermediate", gear: { ...pullUpGear, cables: true, pullUp: false } });
rotation("0-0");
const pulldownSlot = getSession(0, 1, { sets: {}, band: "high", anchor: "press" }).exercises[2];
const visibleNames = slot => api.swapChoices(slot)
  .filter(choice => api.swapOptionVisible(choice, slot.id)).slice(0, 3).map(choice => choice.name).join(",");
check("v3: the pulldown slot is deployed for the alternatives checks", pulldownSlot.id === "rpe-pulldown");
check("v3: bar unticked, the pulldown fold offers exactly the v2 three",
  visibleNames(pulldownSlot) === "Band row,Dumbbell pullover,Inverted row", visibleNames(pulldownSlot));
check("v3: resolution still carries all five pull options with the bar unticked",
  api.swapChoices(pulldownSlot).map(choice => choice.name).join(",") === "Pull-up,Chin-up,Band row,Dumbbell pullover,Inverted row",
  api.swapChoices(pulldownSlot).map(choice => choice.name).join(","));
api.rpeSaveSettings({ experience: "intermediate", gear: { ...pullUpGear, cables: true, pullUp: true } });
check("v3: bar ticked, the pulldown fold leads with pull-up and chin-up",
  visibleNames(pulldownSlot) === "Pull-up,Chin-up,Band row", visibleNames(pulldownSlot));
api.rpeSaveSettings({ experience: "intermediate", gear: pullUpGear });
rotation();
const deployedPullUp = getSession(0, 1, { sets: {}, band: "high", anchor: "press" }).exercises[2];
const pullUpVisible = api.swapChoices(deployedPullUp).filter(choice => api.swapOptionVisible(choice, deployedPullUp.id));
check("v3: the deployed pull-up offers 2-3 alternatives with a bodyweight option",
  deployedPullUp.id === "rpe-pull-up" && pullUpVisible.length >= 2 && pullUpVisible.length <= 3 &&
  pullUpVisible.some(choice => choice.weighted === false), pullUpVisible.map(choice => choice.name).join(", "));
const pullUpRecord = { sets: { "rpe-pull-up": { 0: { value: 6, rpe: 7 } } }, band: "high", anchor: "press" };
api.rpeSaveSettings({ experience: "intermediate", gear: fullGear });
check("v3: journalExercises resurrects pull-up sets after the bar is unticked",
  journalExercises(0, 1, pullUpRecord).some(exercise => exercise.id === "rpe-pull-up"));
api.rpeSaveSettings({ experience: "intermediate", gear: fullGear });

// --- v5: check-in scoring, bands, sleep, caps --------------------------------
const ci = (workdayRpe, energy, soreness, extra = {}) => ({ workdayRpe, energy, soreness, fatigue: [], ...extra });
check("v5 score: all-neutral inputs land mid-range",
  api.rpeCheckinScore(ci(5, 5, 5)) === 17);
check("v5 bands: score 22 is HIGH", api.rpeCheckinResult(ci(3, 8, 5), "intermediate").band === "high"); // 8+8+6
check("v5 bands: score 20 is MID", api.rpeCheckinResult(ci(4, 7, 5), "intermediate").band === "mid"); // 7+7+6
check("v5 bands: score 13 is MID", api.rpeCheckinResult(ci(8, 5, 6), "intermediate").band === "mid"); // 3+5+5
check("v5 bands: score 12 is LOW", api.rpeCheckinResult(ci(9, 5, 6), "intermediate").band === "low"); // 2+5+5
check("v5 bands: score 30 is HIGH", api.rpeCheckinResult(ci(1, 10, 1), "intermediate").band === "high");
check("v5 bands: score 3 is LOW", api.rpeCheckinResult(ci(10, 1, 10), "intermediate").band === "low");
// Sleep: the adjustment, its floor/cap, and the one-band-step guarantee.
check("v5 sleep: under 5.5h takes 2 off", api.rpeCheckinScore(ci(5, 5, 5, { sleepHours: 5 })) === 15);
check("v5 sleep: 8h or more adds 1", api.rpeCheckinScore(ci(5, 5, 5, { sleepHours: 8.5 })) === 18);
check("v5 sleep: not entered changes nothing", api.rpeCheckinScore(ci(5, 5, 5)) === 17
  && api.rpeCheckinScore(ci(5, 5, 5, { sleepHours: null })) === 17);
check("v5 sleep: the score floors at 3", api.rpeCheckinScore(ci(10, 1, 10, { sleepHours: 4 })) === 3);
check("v5 sleep: the score caps at 30", api.rpeCheckinScore(ci(1, 10, 1, { sleepHours: 9 })) === 30);
check("v5 sleep: poor sleep moves a HIGH score down one step at most",
  api.rpeCheckinResult(ci(3, 8, 5, { sleepHours: 5 }), "intermediate").band === "mid"); // 22 -> 20
check("v5 sleep: great sleep moves a LOW score up one step at most",
  api.rpeCheckinResult(ci(9, 5, 6, { sleepHours: 9 }), "intermediate").band === "mid"); // 12 -> 13
// Extreme-input caps: never raise, never push past MID, named in the plan.
const capEnergy = api.rpeCheckinResult(ci(1, 1, 1), "intermediate");
check("v5 caps: energy 1 with a raw score of 21 caps HIGH to MID",
  capEnergy.score === 21 && capEnergy.band === "mid" && capEnergy.capsFired.join(" ") === "energy 1");
check("v5 caps: soreness 9 caps HIGH to MID",
  api.rpeCheckinResult(ci(1, 10, 9), "intermediate").band === "mid");
check("v5 caps: a workday of 10 caps HIGH to MID",
  api.rpeCheckinResult(ci(10, 10, 1), "intermediate").band === "mid");
check("v5 caps: caps never raise a LOW band",
  api.rpeCheckinResult(ci(10, 1, 10), "intermediate").band === "low");
check("v5 caps: a MID band is untouched by the caps",
  api.rpeCheckinResult(ci(5, 2, 5), "intermediate").band === "mid"); // 6+2+6=14, energy 2 but not HIGH
// Novice boundary nudge: an exact boundary score deploys the lower band.
check("v5 novice: score exactly 21 nudges down", (() => {
  const r = api.rpeCheckinResult(ci(2, 9, 8), "novice"); // 9+9+3=21
  return r.score === 21 && r.band === "mid";
})());
check("v5 novice: score exactly 13 nudges down", (() => {
  const r = api.rpeCheckinResult(ci(8, 5, 6), "novice"); // 3+5+5=13
  return r.score === 13 && r.band === "low";
})());
check("v5 novice: a non-boundary score is not nudged",
  api.rpeCheckinResult(ci(4, 7, 5), "novice").band === "mid"); // 20

// --- v5: localized fatigue — hierarchy steps, floors, pain -------------------
const v5rec = (band, fatigue, extra = {}) => ({
  sets: {}, band, anchor: "squat",
  checkin: { workdayRpe: 3, energy: 8, soreness: 4, fatigue },
  ...extra
});
// Step 1: one sore area on a slot, HIGH — the slot's cap drops by 1.
let sess = getSession(0, 0, v5rec("high", [{ area: "quads", kind: "sore" }], {
  adaptations: [{ slot: "squat", step: 1, kind: "sore", reason: "Quadriceps / knees" }]
}));
check("v5 step 1: the squat slot's cap eases by 1 on a HIGH day",
  sess.exercises.find(e => e.id === "rpe-squat").cap === 7);
check("v5 step 1: sets are untouched and other slots keep their caps",
  sess.exercises.find(e => e.id === "rpe-squat").sets === 5 &&
  sess.exercises.find(e => e.id === "rpe-bench").cap === 8);
// Step 2: two sore areas on the same slot — cap -1 AND one fewer set.
sess = getSession(0, 2, v5rec("high", [{ area: "hamstrings", kind: "sore" }, { area: "lowback", kind: "sore" }], {
  anchor: "hinge",
  adaptations: [{ slot: "hinge", step: 2, kind: "sore", reason: "Hamstrings / glutes + Low back" }]
}));
const easedDeadlift = sess.exercises.find(e => e.id === "rpe-deadlift");
check("v5 step 2: two areas on one slot trim the cap and a set",
  easedDeadlift.cap === 7 && easedDeadlift.sets === 4);
sess = getSession(0, 1, v5rec("high", [{ area: "upperback", kind: "sore" }, { area: "grip", kind: "sore" }], {
  anchor: "press",
  adaptations: [{ slot: "pull", step: 2, kind: "sore", reason: "Upper back + Grip / forearms" }]
}));
const easedPulldown = sess.exercises.find(e => e.id === "rpe-pulldown");
check("v5 step 2: an accessory trims to its floor of one set at most",
  easedPulldown.cap === 7 && easedPulldown.sets === 2);
// Step 3 on LOW: substitute to the slot's gentlest alternative.
const lowPlanRec = v5rec("low", [{ area: "lowback", kind: "sore" }], { anchor: "hinge" });
const lowPlan = api.rpeDeployPlan(0, 2, { ...lowPlanRec, band: "low" });
sess = getSession(0, 2, { ...lowPlanRec, adaptations: lowPlan.adaptations });
const hingeRow = sess.exercises.find(e => e.id === "rpe-pull-through");
check("v5 step 3: a LOW day substitutes the slot's gentlest alternative",
  lowPlan.adaptations.length === 1 && lowPlan.adaptations[0].step === 3 &&
  !!hingeRow && hingeRow.logKey === "rpe-pull-through:glute-bridge");
// The planner picks the steps itself (deploy path, no hand-stamped plan).
const planStep1 = api.rpeDeployPlan(0, 0, v5rec("high", [{ area: "quads", kind: "sore" }]));
check("v5 planner: one sore area on HIGH plans step 1",
  planStep1.adaptations.length === 1 && planStep1.adaptations[0].step === 1 &&
  planStep1.whyLine.includes("squat slot eased"));
const planStep2 = api.rpeDeployPlan(0, 2, v5rec("high",
  [{ area: "hamstrings", kind: "sore" }, { area: "lowback", kind: "sore" }], { anchor: "hinge" }));
check("v5 planner: two sore areas on one slot plan step 2",
  planStep2.adaptations.length === 1 && planStep2.adaptations[0].step === 2);
// Floor rule: a slot already at cap 6 stays, and the why-line says so.
const floorPlan = api.rpeDeployPlan(3, 0, v5rec("mid", [{ area: "quads", kind: "sore" }]));
check("v5 floor: a MID deload slot at cap 6 is kept, with the kept note",
  floorPlan.adaptations.length === 0 && floorPlan.whyLine.includes("already at its lightest"));
// Pain on a lifting day: swap out with the stop-and-reassess note.
const painPlan = api.rpeDeployPlan(0, 2, v5rec("high", [{ area: "lowback", kind: "pain" }], { anchor: "hinge" }));
sess = getSession(0, 2, { ...v5rec("high", [{ area: "lowback", kind: "pain" }], { anchor: "hinge" }),
  adaptations: painPlan.adaptations });
const painRow = sess.exercises.find(e => e.id === "rpe-deadlift");
check("v5 pain: the movement swaps to the gentlest alternative with a stop note",
  painPlan.adaptations[0]?.kind === "pain" && painPlan.adaptations[0]?.step === 3 &&
  !!painRow && painRow.logKey === "rpe-deadlift:glute-bridge" &&
  painRow.detail.includes("stop and reassess"));
check("v5 pain: step 4 removes a movement with no alternative",
  api.rpeApplySlotAction({ id: "rpe-mobility", name: "Mobility flow", sets: 1, cap: null, weighted: false },
    { slot: "hinge", step: 4, kind: "pain" }, false) === null);
// Pain on the conditioning day, and the full-body soreness rule.
sess = getSession(0, 3, v5rec("high", [{ area: "grip", kind: "pain" }]));
check("v5 conditioning: any pain flag deploys the gentlest tier with a note",
  sess.exercises[0].id === "rpe-cond-walk" && sess.duration === 20 &&
  typeof sess.rpeCondNote === "string" && sess.rpeCondNote.includes("Stop and reassess"));
sess = getSession(0, 3, v5rec("high", [{ area: "fullbody", kind: "sore" }]));
check("v5 conditioning: full-body soreness deploys one tier gentler",
  sess.duration === 28 && sess.rpeCondNote.includes("one tier gentler"));
sess = getSession(0, 3, v5rec("mid", [{ area: "quads", kind: "sore" }]));
check("v5 conditioning: a single sore area leaves the tier alone",
  sess.duration === 28 && sess.rpeCondNote === null);
// The why-line names a fired cap.
const capPlan = api.rpeDeployPlan(0, 0, v5rec("high", [], { checkin: { workdayRpe: 1, energy: 1, soreness: 1, fatigue: [] } }));
check("v5 why-line: a fired cap is named",
  capPlan.whyLine.includes("capped at MID") && capPlan.whyLine.includes("energy 1"));
// A pre-v5 record (readiness stamp, no check-in) deploys exactly as before.
sess = getSession(0, 0, { sets: {}, readiness: 9, band: "high" });
check("v5 compat: a pre-v5 record deploys uneased",
  sess.exercises.find(e => e.id === "rpe-squat").cap === 8 && sess.rpePicker === false);
// Seed protection: an eased day's recommendation is judged un-eased.
api.rpeSaveSettings({ experience: "intermediate" }); // gear defaults are all-on
const easedRecord = {
  sets: { "rpe-squat": [0, 1, 2, 3, 4].map(() => ({ load: 185, reps: 5, rpe: 8, done: true })) },
  finished: finishedAt, band: "high", anchor: "squat",
  checkin: { workdayRpe: 3, energy: 8, soreness: 4, fatigue: [{ area: "quads", kind: "sore" }] },
  adaptations: [{ slot: "squat", step: 1, kind: "sore", reason: "Quadriceps / knees" }]
};
const easedSessions = { "0-0": easedRecord };
context.state = { sessions: easedSessions };
const easedView = getSession(0, 0, easedRecord);
check("v5 seed protection: the eased day itself still shows the eased cap",
  easedView.exercises.find(e => e.id === "rpe-squat").cap === 7);
const seedRec = api.rpeRecommendLift(easedSessions, 1, 0, easedView.exercises.find(e => e.id === "rpe-squat"));
check("v5 seed protection: an eased day never lowers the base lift's seed",
  seedRec !== null && seedRec.weight === 185 && seedRec.direction === "hold");

// --- v12: the optional circuit day (Day 5) ------------------------------------
rotation();
api.rpeSaveSettings({ experience: "intermediate", gear: fullGear, conditioningModality: "treadmill" });
check("v12: the week gains a fifth day slot — the conditioning circuit",
  api.days.length === 5 && api.days[4].name === "Conditioning circuit");
const circuitHigh = getSession(0, 4, { sets: {}, band: "high" });
check("v12: the circuit day is optional, circuit-marked, and conditioning-anchored",
  circuitHigh.optional === true && circuitHigh.rpeCircuit === true && circuitHigh.rpeAnchor === "conditioning");
check("v12: the circuit day also opens on the readiness picker",
  getSession(0, 4, { sets: {} }).rpePicker === true);
check("v12 HIGH circuit: five stations at three rounds, then the treadmill sprint finisher",
  ids(circuitHigh).join() === "rpe-goblet-squat,rpe-push-up,rpe-cable-row,rpe-glute-bridge,rpe-farmer,rpe-cond-sprints" &&
  circuitHigh.exercises.slice(0, 5).every(exercise => exercise.sets === 3) && circuitHigh.duration === 25);
const circuitMid = getSession(0, 4, { sets: {}, band: "mid" });
check("v12 MID circuit: two rounds, gentler push, steady-walk finisher",
  ids(circuitMid).join() === "rpe-goblet-squat,rpe-incline-push-up,rpe-cable-row,rpe-glute-bridge,rpe-cond-walk" &&
  circuitMid.exercises.slice(0, 4).every(exercise => exercise.sets === 2) &&
  circuitMid.exercises.at(-1).target === 12 && circuitMid.duration === 22);
const circuitLow = getSession(0, 4, { sets: {}, band: "low" });
check("v12 LOW circuit: bodyweight squat and push, two rounds, easy-walk finisher",
  ids(circuitLow).join() === "rpe-bw-box-squat,rpe-incline-push-up,rpe-cable-row,rpe-glute-bridge,rpe-cond-walk" &&
  circuitLow.exercises.at(-1).target === 10 && circuitLow.duration === 18);
check("v12: no jumping or plyometric movement at any circuit tier",
  [circuitHigh, circuitMid, circuitLow].every(session =>
    session.exercises.every(exercise => !/jump|plyo/i.test(exercise.id + " " + exercise.name))));
check("v12: the circuit day is lighter than the mini-day at every tier",
  [circuitHigh, circuitMid, circuitLow].every((session, index) =>
    session.duration < getSession(0, 3, { sets: {}, band: ["high", "mid", "low"][index] }).duration));
// The row station resolves through the gear profile like the lifting circuits.
api.rpeSaveSettings({ experience: "intermediate", gear: { ...fullGear, cables: false, bands: true }, conditioningModality: "treadmill" });
check("v12: the circuit row is the band row when cables are off and bands are on",
  getSession(0, 4, { sets: {}, band: "high" }).exercises.some(exercise => exercise.id === "rpe-band-row"));
api.rpeSaveSettings({ experience: "intermediate", gear: { ...fullGear, cables: false, bands: false }, conditioningModality: "treadmill" });
check("v12: the circuit row falls back to the inverted row with neither cables nor bands",
  getSession(0, 4, { sets: {}, band: "high" }).exercises.some(exercise => exercise.id === "rpe-inverted-row"));
api.rpeSaveSettings({ experience: "intermediate", gear: fullGear, conditioningModality: "treadmill" });
// The conditioning tier rules gentle the circuit day exactly as the mini-day.
const circuitPain = getSession(0, 4, v5rec("high", [{ area: "grip", kind: "pain" }]));
check("v12: any pain flag deploys the gentlest circuit tier with the stop note",
  circuitPain.duration === 18 && circuitPain.exercises[0].id === "rpe-bw-box-squat" &&
  typeof circuitPain.rpeCondNote === "string" && circuitPain.rpeCondNote.includes("Stop and reassess"));
const circuitSore = getSession(0, 4, v5rec("high", [{ area: "fullbody", kind: "sore" }]));
check("v12: full-body soreness deploys the circuit one tier gentler",
  circuitSore.duration === 22 && circuitSore.rpeCondNote.includes("one tier gentler"));
// The finisher swaps with the modality toggle; the stations never do.
for (const [modality, highFinisher, midFinisher] of [
  ["treadmill", "rpe-cond-sprints", "rpe-cond-walk"],
  ["bike", "rpe-cond-bike-sprints", "rpe-cond-bike"],
  ["rower", "rpe-cond-row-sprints", "rpe-cond-row"]
]) {
  api.rpeSaveSettings({ experience: "intermediate", gear: fullGear, conditioningModality: modality });
  const high = getSession(0, 4, { sets: {}, band: "high" });
  const mid = getSession(0, 4, { sets: {}, band: "mid" });
  check(`v12: the ${modality} finisher follows the modality toggle, stations unchanged`,
    high.rpeModality === modality && high.exercises.at(-1).id === highFinisher &&
    mid.exercises.at(-1).id === midFinisher &&
    high.exercises.slice(0, -1).map(exercise => exercise.id).join() === ids(circuitHigh).slice(0, -1).join());
}
api.rpeSaveSettings({ experience: "intermediate", gear: fullGear, conditioningModality: "treadmill" });
// Optional in the strong sense: finishing it moves nothing.
rotation("0-4");
check("v12: a finished circuit day does not advance the rotation",
  getSession(1, 0, { sets: {} }).rpeAnchor === "squat");
rotation("0-3", "0-4");
check("v12: both conditioning days finished still leave the rotation at squat",
  getSession(1, 0, { sets: {} }).rpeAnchor === "squat");
rotation();
check("v12: the circuit stations and finishers resolve through the journal catalog",
  ["rpe-goblet-squat", "rpe-push-up", "rpe-inverted-row", "rpe-cond-bike-sprints", "rpe-cond-row"]
    .every(id => journalExercises(0, 4, { sets: { [id]: { 0: { done: true } } } })
      .some(exercise => exercise.id === id)));

const failed = results.filter(result => !result.pass);
console.log(`\n${results.length - failed.length}/${results.length} rpe-program checks passed.`);
if (failed.length) process.exit(1);
console.log("PASS  rpe program: picker-first sessions, rotation by completion, 9 tabled tiers, profile/experience resolution, deload + density levers, the % table, next-session seeding, v2 bands in the chains, correlated conditioning modalities, the Apple Health payload contract, HIGH 5-set mains and the MID straight-sets restructure, Alternatives with per-variation history, the v3 pull-up bar (default-off, chain deployments, gated alternatives), and the v4 payload's fifth line carrying the stamped session average, plus v5: the pre-workout check-in (score bands, sleep adjustment, extreme-input caps, the novice boundary nudge), the localized-fatigue hierarchy (steps, floors, pain swaps and removals, conditioning rules), the why-line, and seed protection for eased days, plus v12: the optional Day 5 circuit (tier-scaled stations, gear-resolved row, pain/soreness gentling, the modality-toggled finisher, and no rotation footprint).");

// Athlete template program check: loads web/program-athlete.js alone in
// a vm (the way rpe-program.check.mjs loads the RPE module) and verifies
// the Athlete design — the same v5 readiness machinery as the RPE
// template (check-in score/bands/sleep/caps/novice nudge, the
// localized-fatigue hierarchy, pain swaps, seed protection) deploying
// the athlete tier table: 3 rotating total-body days (squat + clean
// family, hinge + plyo primer, press + snatch/jerk family) x 3 tiers,
// Olympic guardrails (opener cap 7 at every tier, positional
// progressions hang -> below-knee -> floor and push press -> push
// jerk, experience gating of the barbell versions), plyo ground-contact
// caps (HIGH <= 30, MID <= 16, LOW 0 jumps), 8 weeks = 2 blocks of 4
// with deload-leaning week 4s, week-8 benchmarks, the plyoBox/medBalls
// equipment additions, and the percentage load table.
// Run: node athlete.check.mjs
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
const source = readFileSync(SOURCE_DIR + "web/program-athlete.js", "utf8");
const swapsSource = readFileSync(SOURCE_DIR + "web/swaps.js", "utf8");
vm.runInContext(source + "\n" + swapsSource + `
;globalThis.__api = { programMeta, weeks, phases, phaseGroups, days, getSession, journalExercises,
  startingLoads, rpeNextSetSuggestion, rpeRecommendLift, rpeSettings, rpeSaveSettings,
  rpeHealthPayload, rpeHealthURL, swapChoices, swapOptionVisible, swaps,
  rpeCheckinScore, rpeCheckinResult, rpeDeployPlan, athGentlestAlternative,
  athApplySlotAction, athPlanAdaptations, rpeFatigueAreas, athCondTier };`, context);
const api = context.__api;
const { getSession, journalExercises } = api;
const finishedAt = "2026-12-03T15:00:00.000Z";

function rotation(...finishedKeys) {
  const sessions = {};
  for (const key of finishedKeys) sessions[key] = { sets: {}, finished: finishedAt };
  context.state = { sessions };
}
const ids = session => session.exercises.map(exercise => exercise.id);
const contacts = session => session.exercises
  .filter(exercise => exercise.plyo)
  .reduce((total, exercise) => total + exercise.sets * (Number(exercise.target) || 0), 0);
const byId = (session, id) => session.exercises.find(exercise => exercise.id === id);

// --- Skeleton ---------------------------------------------------------------
check("program stamps athlete/v12", api.programMeta.program === "athlete" && api.programMeta.version === "v12");
check("8 weeks = 2 blocks of 4", api.weeks.length === 8);
check("every week resolves a phase", api.weeks.every((_, week) =>
  api.phases.some(phase => week >= phase.start && week < phase.end)));
check("phase groups cover all 8 weeks", api.phaseGroups.flatMap(([, group]) =>
  group.flatMap(phase => api.weeks.slice(phase.start, phase.end))).length === 8);
check("no Apple Health hand-off in v1", api.rpeHealthPayload() === null && api.rpeHealthURL() === null);

// --- The picker is the first step -------------------------------------------
rotation();
const fresh = getSession(0, 0, { sets: {} });
check("a fresh slot opens on the readiness picker", fresh.rpePicker === true);
check("the first anchor is squat", fresh.rpeAnchor === "squat");
check("the picker badge range is the athlete range", fresh.pickerRange === "27–58");
check("a picked band deploys the tier", getSession(0, 0, { sets: {}, band: "mid" }).rpePicker === false);

// --- Anchor rotation advances per completed session (squat -> hinge -> press)
rotation("0-0");
check("one finished session -> hinge anchor", getSession(0, 1, { sets: {} }).rpeAnchor === "hinge");
rotation("0-0", "0-1");
check("two finished sessions -> press anchor", getSession(0, 2, { sets: {} }).rpeAnchor === "press");
rotation("0-0", "0-1", "0-2");
check("three finished sessions -> squat again", getSession(1, 0, { sets: {} }).rpeAnchor === "squat");
rotation("0-3");
check("a finished conditioning day does not advance the rotation",
  getSession(1, 0, { sets: {} }).rpeAnchor === "squat");
rotation("0-0");
check("a stamped anchor on the record wins over derivation",
  getSession(0, 1, { sets: {}, anchor: "hinge", band: "high" }).rpeAnchor === "hinge");

// --- The 9 tabled sessions (default profile: intermediate, cables + KBs) -----
rotation();
const squatHigh = getSession(0, 0, { sets: {}, band: "high", anchor: "squat" });
check("squat HIGH: power block (wall drive + broad jump), DB clean opener, squat anchor 5x5 cap 8, bench, pair, Pallof finisher",
  ids(squatHigh).join() === "ath-wall-drive,ath-broad-jump,ath-db-hang-clean,ath-squat,ath-bench,ath-db-rdl,ath-db-row,ath-pallof" &&
  squatHigh.exercises[3].sets === 5 && squatHigh.exercises[3].target === 5 && squatHigh.exercises[3].cap === 8 &&
  squatHigh.duration === 57, ids(squatHigh).join(", "));
const squatMid = getSession(0, 0, { sets: {}, band: "mid", anchor: "squat" });
check("squat MID: power block, opener + goblet main 4 straight sets + accessory circuit x2, cap 7",
  ids(squatMid).join() === "ath-wall-drive,ath-broad-jump,ath-db-hang-clean,ath-goblet-squat,ath-db-bench,ath-db-rdl,ath-db-row,ath-dead-bug" &&
  squatMid.exercises[3].sets === 4 && squatMid.exercises[3].group === undefined &&
  squatMid.exercises.slice(4).every(exercise => exercise.sets === 2 && exercise.group === "A") &&
  squatMid.duration === 44, ids(squatMid).join(", "));
const squatLow = getSession(0, 0, { sets: {}, band: "low", anchor: "squat" });
check("squat LOW: balance primer, tall clean drill + bodyweight circuit + mobility, cap 6",
  ids(squatLow).join() === "ath-balance-reach,ath-tall-clean,ath-db-box-squat,ath-push-up,ath-glute-bridge,ath-mobility" &&
  squatLow.duration === 28, ids(squatLow).join(", "));
const hingeHigh = getSession(0, 0, { sets: {}, band: "high", anchor: "hinge" });
check("hinge HIGH: power block, deadlift anchor 5x4 cap 8, press second, pair, farmer finisher",
  ids(hingeHigh).join() === "ath-wall-drive,ath-broad-jump,ath-deadlift,ath-bb-press,ath-split-squat,ath-cs-row,ath-farmer" &&
  hingeHigh.exercises[2].sets === 5 && hingeHigh.exercises[2].target === 4 && hingeHigh.exercises[2].cap === 8 &&
  hingeHigh.duration === 56, ids(hingeHigh).join(", "));
const hingeMid = getSession(0, 0, { sets: {}, band: "mid", anchor: "hinge" });
check("hinge MID: power block, KB deadlift main, circuit with pulldown + Pallof",
  ids(hingeMid).join() === "ath-wall-drive,ath-broad-jump,ath-db-deadlift,ath-db-press,ath-pulldown,ath-glute-bridge,ath-pallof" &&
  hingeMid.exercises[2].name === "Kettlebell deadlift" && hingeMid.exercises[2].sets === 4 &&
  hingeMid.duration === 43, ids(hingeMid).join(", "));
const hingeLow = getSession(0, 0, { sets: {}, band: "low", anchor: "hinge" });
check("hinge LOW: balance primer, pull-through circuit + mobility, no jumps",
  ids(hingeLow).join() === "ath-balance-reach,ath-pull-through,ath-incline-push-up,ath-dead-bug,ath-mobility" &&
  hingeLow.duration === 27, ids(hingeLow).join(", "));
const pressHigh = getSession(0, 0, { sets: {}, band: "high", anchor: "press" });
check("press HIGH: power block, DB snatch + DB push press openers, bench anchor 5x5, pair, chop finisher",
  ids(pressHigh).join() === "ath-wall-drive,ath-broad-jump,ath-db-snatch,ath-db-push-press,ath-bench,ath-split-squat,ath-db-rdl,ath-cable-chop" &&
  pressHigh.exercises[4].sets === 5 && pressHigh.exercises[4].cap === 8 &&
  pressHigh.duration === 58, ids(pressHigh).join(", "));
const pressMid = getSession(0, 0, { sets: {}, band: "mid", anchor: "press" });
check("press MID: power block, DB snatch lead-in, DB bench main 4 sets, circuit",
  ids(pressMid).join() === "ath-wall-drive,ath-broad-jump,ath-db-snatch,ath-db-bench,ath-goblet-squat,ath-cable-row,ath-db-press,ath-farmer" &&
  pressMid.exercises[3].sets === 4 && pressMid.duration === 44, ids(pressMid).join(", "));
const pressLow = getSession(0, 0, { sets: {}, band: "low", anchor: "press" });
check("press LOW: balance primer, snatch drill + bodyweight circuit + mobility",
  ids(pressLow).join() === "ath-balance-reach,ath-snatch-drill,ath-push-up,ath-bw-box-squat,ath-inverted-row,ath-mobility" &&
  pressLow.duration === 28, ids(pressLow).join(", "));
check("every tabled session inside the 30-60 min envelope (LOW technique days run short)",
  [squatHigh, squatMid, hingeHigh, hingeMid, pressHigh, pressMid].every(s => s.duration >= 30 && s.duration <= 60));

// --- Olympic guardrails -------------------------------------------------------
check("openers are capped at RPE 7 on HIGH while the anchor works at 8",
  byId(squatHigh, "ath-db-hang-clean").cap === 7 && byId(pressHigh, "ath-db-snatch").cap === 7 &&
  byId(pressHigh, "ath-db-push-press").cap === 7);
check("openers stay capped at 7 on MID too",
  byId(squatMid, "ath-db-hang-clean").cap === 7 && byId(pressMid, "ath-db-snatch").cap === 7);
check("HIGH openers trimmed to 3 sets behind the power block (v9 time envelope)",
  byId(squatHigh, "ath-db-hang-clean").sets === 3 && byId(pressHigh, "ath-db-snatch").sets === 3 &&
  byId(pressHigh, "ath-db-push-press").sets === 3);
api.rpeSaveSettings({ experience: "experienced", gear: { cables: true, dipBars: false, stabilityBall: false, kettlebells: true, treadmill: true, bands: false, pullUp: false, plyoBox: false, medBalls: false } });
rotation();
check("experienced: Block 1 weeks 1-2 deploy the hang power clean",
  !!byId(getSession(0, 0, { sets: {}, band: "high", anchor: "squat" }), "ath-hang-clean") &&
  !!byId(getSession(1, 0, { sets: {}, band: "high", anchor: "squat" }), "ath-hang-clean"));
check("experienced: Block 1 weeks 3-4 move below the knee",
  !!byId(getSession(2, 0, { sets: {}, band: "high", anchor: "squat" }), "ath-bk-clean"));
check("experienced: Block 2 pulls from the floor",
  !!byId(getSession(4, 0, { sets: {}, band: "high", anchor: "squat" }), "ath-power-clean"));
check("experienced: push press in Block 1 becomes push jerk in Block 2",
  !!byId(getSession(0, 0, { sets: {}, band: "high", anchor: "press" }), "ath-push-press") &&
  !!byId(getSession(4, 0, { sets: {}, band: "high", anchor: "press" }), "ath-push-jerk"));
check("experienced: the barbell snatch deploys on the press day",
  !!byId(getSession(0, 0, { sets: {}, band: "high", anchor: "press" }), "ath-hang-snatch"));
api.rpeSaveSettings({ experience: "intermediate", gear: { cables: true, dipBars: false, stabilityBall: false, kettlebells: true, treadmill: true, bands: false, pullUp: false, plyoBox: false, medBalls: false } });
check("intermediate: the barbell clean waits in the derivative's Alternatives",
  api.swapChoices(byId(getSession(0, 0, { sets: {}, band: "high", anchor: "squat" }), "ath-db-hang-clean"))
    .some(choice => choice.name === "Hang power clean"));
api.rpeSaveSettings({ experience: "novice", gear: { cables: true, dipBars: false, stabilityBall: false, kettlebells: true, treadmill: true, bands: false, pullUp: false, plyoBox: false, medBalls: false } });
check("novice: HIGH still deploys the dumbbell derivative opener",
  !!byId(getSession(0, 0, { sets: {}, band: "high", anchor: "squat" }), "ath-db-hang-clean"));
api.rpeSaveSettings({ experience: "intermediate", gear: { cables: true, dipBars: false, stabilityBall: false, kettlebells: true, treadmill: true, bands: false, pullUp: false, plyoBox: false, medBalls: false } });

// --- Plyo ground-contact caps ---------------------------------------------------
rotation();
const capProblems = [];
for (const week of [0, 4]) for (const anchor of ["squat", "hinge", "press"]) {
  const high = getSession(week, 0, { sets: {}, band: "high", anchor });
  const mid = getSession(week, 0, { sets: {}, band: "mid", anchor });
  const low = getSession(week, 0, { sets: {}, band: "low", anchor });
  if (contacts(high) > 30) capProblems.push(`${anchor} HIGH wk${week + 1}: ${contacts(high)} contacts`);
  if (contacts(mid) > 16) capProblems.push(`${anchor} MID wk${week + 1}: ${contacts(mid)} contacts`);
  if (low.exercises.some(exercise => exercise.plyo)) capProblems.push(`${anchor} LOW wk${week + 1}: a jump deployed`);
}
check("plyo caps hold by construction: HIGH <= 30, MID <= 16, LOW no jumps",
  capProblems.length === 0, capProblems.join("; "));
check("the power block's primer is the only jump in the session; MID halves it to 2 sets",
  squatHigh.exercises.filter(exercise => exercise.plyo).length === 1 &&
  byId(squatMid, "ath-broad-jump").sets === 2 && contacts(squatMid) === 6 && contacts(squatHigh) === 9);

// --- Equipment additions: plyo box + medicine balls ------------------------------
api.rpeSaveSettings({ experience: "intermediate", gear: { cables: true, dipBars: false, stabilityBall: false, kettlebells: true, treadmill: true, bands: false, pullUp: false, plyoBox: true, medBalls: true } });
rotation();
check("plyo box ticked: box jumps replace broad jumps in the power block",
  getSession(0, 0, { sets: {}, band: "high", anchor: "squat" }).exercises[1].id === "ath-box-jump" &&
  getSession(0, 0, { sets: {}, band: "high", anchor: "hinge" }).exercises[1].id === "ath-box-jump");
check("med balls ticked: the block leads with the day's throw (scoop on squat, rotational on hinge)",
  getSession(0, 0, { sets: {}, band: "high", anchor: "squat" }).exercises[0].id === "ath-mb-scoop" &&
  getSession(0, 0, { sets: {}, band: "high", anchor: "hinge" }).exercises[0].id === "ath-mb-rotational" &&
  getSession(0, 0, { sets: {}, band: "high", anchor: "press" }).exercises[0].id === "ath-mb-overhead");
check("med balls ticked: the throw finisher and the LOW throw station deploy",
  getSession(0, 0, { sets: {}, band: "high", anchor: "squat" }).exercises.at(-1).id === "ath-mb-throw" &&
  ids(getSession(0, 0, { sets: {}, band: "low", anchor: "squat" })).includes("ath-mb-throw"));
check("med balls ticked: the LOW primer leads with the rotational throw, then balance work",
  ids(getSession(0, 0, { sets: {}, band: "low", anchor: "squat" })).slice(0, 2).join() === "ath-mb-rotational,ath-balance-reach");
api.rpeSaveSettings({ experience: "intermediate", gear: { cables: true, dipBars: false, stabilityBall: false, kettlebells: true, treadmill: true, bands: false, pullUp: false, plyoBox: false, medBalls: false } });
check("both unticked: no box jump and no throw anywhere",
  ["squat", "hinge", "press"].every(anchor => ["high", "mid", "low"].every(band =>
    !ids(getSession(0, 0, { sets: {}, band, anchor })).some(id =>
      ["ath-box-jump", "ath-mb-throw", "ath-mb-scoop", "ath-mb-overhead", "ath-mb-rotational"].includes(id)))));
api.rpeSaveSettings({ experience: "intermediate", gear: { cables: true, dipBars: false, stabilityBall: false, kettlebells: true, treadmill: true } });
check("a profile saved without the new keys resolves plyoBox and medBalls OFF",
  api.rpeSettings().gear.plyoBox === false && api.rpeSettings().gear.medBalls === false);
check("athlete settings carry no Apple Health key",
  api.rpeSettings().appleHealth === undefined);

// --- The v9 power block: rotation by completed sessions -------------------------
api.rpeSaveSettings({ experience: "intermediate", gear: { cables: true, dipBars: false, stabilityBall: false, kettlebells: true, treadmill: true, bands: false, pullUp: false, plyoBox: false, medBalls: true } });
rotation("0-0");
const rotatedOnce = getSession(1, 0, { sets: {}, band: "high", anchor: "squat" });
check("power block rotation: one finished session walks the throw and primer forward",
  rotatedOnce.exercises[0].id === "ath-mb-rotational" && rotatedOnce.exercises[1].id === "ath-skater" &&
  contacts(rotatedOnce) === 18, ids(rotatedOnce).join(", "));
rotation("0-0", "0-1");
const rotatedTwice = getSession(1, 1, { sets: {}, band: "high", anchor: "squat" });
check("power block rotation: two finished sessions reach the third throw and primer",
  rotatedTwice.exercises[0].id === "ath-mb-overhead" && rotatedTwice.exercises[1].id === "ath-cmj",
  ids(rotatedTwice).join(", "));
rotation();
check("power block rotation: Block 2 layers the step-behind momentum cue onto the rotational throw",
  (byId(getSession(4, 0, { sets: {}, band: "high", anchor: "hinge" }), "ath-mb-rotational")?.detail ?? "").includes("step behind") &&
  !(byId(getSession(0, 0, { sets: {}, band: "high", anchor: "hinge" }), "ath-mb-rotational")?.detail ?? "").includes("step behind"));
check("power block: the rotational throw coaches a light ball and hip-driven rotation",
  /4–8 lb/.test(byId(getSession(0, 0, { sets: {}, band: "high", anchor: "hinge" }), "ath-mb-rotational")?.detail ?? "") &&
  /hips, not your low back/.test(byId(getSession(0, 0, { sets: {}, band: "high", anchor: "hinge" }), "ath-mb-rotational")?.detail ?? ""));

// --- v11: the throw is the main exercise (Jason, Dec 6) -------------------------
// 4-5 sets by tier, and its Alternatives are plyometric or med-ball
// work only. Settings here: medBalls ticked, plyoBox unticked.
rotation();
check("v11: the main throw carries 5 sets on HIGH, 4 on MID, 4 on LOW",
  byId(getSession(0, 0, { sets: {}, band: "high", anchor: "squat" }), "ath-mb-scoop").sets === 5 &&
  byId(getSession(0, 0, { sets: {}, band: "mid", anchor: "squat" }), "ath-mb-scoop").sets === 4 &&
  byId(getSession(0, 0, { sets: {}, band: "low", anchor: "squat" }), "ath-mb-rotational").sets === 4 &&
  byId(getSession(0, 0, { sets: {}, band: "high", anchor: "press" }), "ath-mb-overhead").sets === 5);
check("v11: the extra throw sets add no ground contacts (caps arithmetic unchanged)",
  contacts(getSession(0, 0, { sets: {}, band: "high", anchor: "squat" })) === 9 &&
  contacts(getSession(0, 0, { sets: {}, band: "mid", anchor: "squat" })) === 6 &&
  contacts(getSession(0, 0, { sets: {}, band: "low", anchor: "squat" })) === 0);
const MB_SWAPS = ["Med-ball chest throw", "Medicine-ball scoop toss", "Medicine-ball overhead throw", "Rotational med-ball throw"];
const PLYO_SWAPS = ["Broad jump", "Box jump", "Skater hops", "Countermovement jump"];
const throwExercises = {
  "ath-mb-scoop": byId(getSession(0, 0, { sets: {}, band: "high", anchor: "squat" }), "ath-mb-scoop"),
  "ath-mb-overhead": byId(getSession(0, 0, { sets: {}, band: "high", anchor: "press" }), "ath-mb-overhead"),
  "ath-mb-rotational": byId(getSession(0, 0, { sets: {}, band: "low", anchor: "squat" }), "ath-mb-rotational"),
  "ath-mb-throw": byId(getSession(0, 0, { sets: {}, band: "high", anchor: "squat" }), "ath-mb-throw")
};
const swapProblems = [];
for (const [id, exercise] of Object.entries(throwExercises)) {
  const choices = api.swapChoices(exercise);
  if (choices.length < 3) swapProblems.push(`${id}: only ${choices.length} alternatives`);
  for (const choice of choices)
    if (!MB_SWAPS.includes(choice.name) && !PLYO_SWAPS.includes(choice.name))
      swapProblems.push(`${id}: "${choice.name}" is neither med-ball nor plyometric`);
  if (!MB_SWAPS.includes(choices.at(-1)?.name)) swapProblems.push(`${id}: gentlest (last) alternative is not a throw`);
}
check("v11: every throw Alternative is a med-ball throw or a plyometric jump, gentlest last is a throw",
  swapProblems.length === 0, swapProblems.join("; "));
check("v11: the LOW-deployed throws (rotational, chest) offer no jump swap — LOW stays jump-free",
  ["ath-mb-rotational", "ath-mb-throw"].every(id =>
    api.swapChoices(throwExercises[id]).every(choice => MB_SWAPS.includes(choice.name) && !choice.plyo)));
check("v11: HIGH/MID-only throws may swap to a jump, dosed at the primer's 3 reps and plyo-flagged",
  ["ath-mb-scoop", "ath-mb-overhead"].every(id => {
    const jumps = api.swapChoices(throwExercises[id]).filter(choice => PLYO_SWAPS.includes(choice.name));
    return jumps.length === 1 && jumps[0].plyo === true && jumps[0].target === 3;
  }));
api.rpeSaveSettings({ experience: "intermediate", gear: { cables: true, dipBars: false, stabilityBall: false, kettlebells: true, treadmill: true, bands: false, pullUp: false, plyoBox: false, medBalls: false } });

// --- Chain resolution (bands / pull-up bar), as on the RPE template -------------
api.rpeSaveSettings({ experience: "intermediate", gear: { cables: false, dipBars: false, stabilityBall: false, kettlebells: true, treadmill: true, bands: true, pullUp: false, plyoBox: false, medBalls: false } });
rotation();
check("bands, no cables: hinge MID pull is the band row, core the band Pallof",
  ids(getSession(0, 0, { sets: {}, band: "mid", anchor: "hinge" }))[4] === "ath-band-row" &&
  ids(getSession(0, 0, { sets: {}, band: "mid", anchor: "hinge" })).at(-1) === "ath-band-pallof");
check("bands, no cables: hinge LOW leads with the band pull-through behind the primer",
  ids(getSession(0, 0, { sets: {}, band: "low", anchor: "hinge" }))[1] === "ath-band-pull-through");
api.rpeSaveSettings({ experience: "experienced", gear: { cables: false, dipBars: false, stabilityBall: false, kettlebells: true, treadmill: true, bands: true, pullUp: false, plyoBox: false, medBalls: false } });
check("bands + experienced: press LOW push-up becomes the band-resisted push-up",
  ids(getSession(0, 0, { sets: {}, band: "low", anchor: "press" }))[2] === "ath-band-push-up");
api.rpeSaveSettings({ experience: "intermediate", gear: { cables: false, dipBars: false, stabilityBall: false, kettlebells: false, treadmill: true, bands: false, pullUp: true, plyoBox: false, medBalls: false } });
check("pull-up bar, no cables: hinge MID pull is the pull-up",
  ids(getSession(0, 0, { sets: {}, band: "mid", anchor: "hinge" }))[4] === "ath-pull-up");
check("no kettlebells: hinge MID deadlift is the dumbbell version",
  getSession(0, 0, { sets: {}, band: "mid", anchor: "hinge" }).exercises[2].name === "Dumbbell deadlift");
api.rpeSaveSettings({ experience: "intermediate", gear: { cables: true, dipBars: false, stabilityBall: false, kettlebells: true, treadmill: true, bands: false, pullUp: false, plyoBox: false, medBalls: false } });

// --- Deload-leaning week 4 ---------------------------------------------------------
rotation();
const deloadHigh = getSession(3, 0, { sets: {}, band: "high", anchor: "squat" });
check("deload week: HIGH anchor drops 5 -> 4 sets and caps drop to 7",
  byId(deloadHigh, "ath-squat").sets === 4 && byId(deloadHigh, "ath-squat").cap === 7 && deloadHigh.rpeDeload === true);
check("deload week: MID main lift drops 4 -> 3 sets, cap 6",
  byId(getSession(3, 0, { sets: {}, band: "mid", anchor: "squat" }), "ath-goblet-squat").sets === 3 &&
  byId(getSession(3, 0, { sets: {}, band: "mid", anchor: "squat" }), "ath-goblet-squat").cap === 6);
check("deload week: LOW cap drops to 5",
  byId(getSession(3, 0, { sets: {}, band: "low", anchor: "squat" }), "ath-tall-clean").cap === 5);

// --- Week 8 benchmarks ----------------------------------------------------------------
rotation();
check("week 8 squat day carries the clean single and squat top set benchmarks",
  ids(getSession(7, 0, { sets: {}, band: "high", anchor: "squat" })).slice(-2).join() === "ath-benchmark-clean,ath-benchmark-squat");
check("week 8 hinge day carries the vertical jump, press day the broad jump",
  ids(getSession(7, 0, { sets: {}, band: "high", anchor: "hinge" })).at(-1) === "ath-benchmark-vjump" &&
  ids(getSession(7, 0, { sets: {}, band: "high", anchor: "press" })).at(-1) === "ath-benchmark-bjump");
check("benchmarks appear in week 8 only — not week 7, not on the picker",
  !ids(getSession(6, 0, { sets: {}, band: "high", anchor: "squat" })).some(id => id.includes("benchmark")) &&
  !ids(getSession(7, 0, { sets: {}, anchor: "squat" })).some(id => id.includes("benchmark")));

// --- Conditioning mini-day --------------------------------------------------------------
rotation();
const condHigh = getSession(0, 3, { sets: {}, band: "high" });
check("conditioning HIGH: sprints + steady walk, ~30 min",
  ids(condHigh).join() === "ath-cond-sprints,ath-cond-walk" && condHigh.duration === 30 && condHigh.optional === true);
check("conditioning LOW: one easy walk, ~20 min",
  ids(getSession(0, 3, { sets: {}, band: "low" })).join() === "ath-cond-walk" &&
  getSession(0, 3, { sets: {}, band: "low" }).duration === 20);
check("conditioning also opens on the picker", getSession(0, 3, { sets: {} }).rpePicker === true);
for (const [modality, sprintId, steadyId, sprintName, lowName] of [
  ["treadmill", "ath-cond-sprints", "ath-cond-walk", "Alactic treadmill sprints", "Light treadmill walk"],
  ["bike", "ath-cond-bike-sprints", "ath-cond-bike", "Alactic bike sprints", "Easy spin"],
  ["rower", "ath-cond-row-sprints", "ath-cond-row", "Alactic rowing sprints", "Easy row"]
]) {
  api.rpeSaveSettings({ experience: "intermediate", gear: { cables: true, dipBars: false, stabilityBall: false, kettlebells: true, treadmill: true, bands: false, pullUp: false, plyoBox: false, medBalls: false }, conditioningModality: modality });
  rotation();
  const high = getSession(0, 3, { sets: {}, band: "high" });
  const mid = getSession(0, 3, { sets: {}, band: "mid" });
  const low = getSession(0, 3, { sets: {}, band: "low" });
  check(`${modality}: HIGH correlates — sprints + steady, 30 min, 6 x 15 s on 85 s`,
    ids(high).join() === `${sprintId},${steadyId}` && high.duration === 30 && high.rpeModality === modality &&
    high.exercises[0].name === sprintName && /6 × 15/.test(high.exercises[0].detail) &&
    /85 seconds/.test(high.exercises[0].detail), ids(high).join(", "));
  check(`${modality}: MID/LOW correlate — 28/20 min on the steady id`,
    ids(mid).join() === steadyId && mid.duration === 28 &&
    ids(low).join() === steadyId && low.duration === 20 && low.exercises[0].name === lowName);
}
api.rpeSaveSettings({ experience: "intermediate", gear: { cables: true, dipBars: false, stabilityBall: false, kettlebells: true, treadmill: true, bands: false, pullUp: false, plyoBox: false, medBalls: false }, conditioningModality: "treadmill" });
const bikeLogRecord = { sets: { "ath-cond-bike": { 0: { value: 28 } } }, band: "mid", anchor: "conditioning", modality: "bike" };
check("journalExercises resurrects bike sets after the toggle returns to treadmill",
  journalExercises(0, 3, bikeLogRecord).some(exercise => exercise.id === "ath-cond-bike"));
const mixedRecord = { sets: { "ath-goblet-squat": { 0: { load: 40, value: 8, rpe: 7 } } }, band: "high", anchor: "squat" };
check("journalExercises resurrects sets logged under another tier",
  journalExercises(0, 0, mixedRecord).some(exercise => exercise.id === "ath-goblet-squat"));

// --- The percentage table (the design's worked bench example) ---------------------------
const bench = { id: "ath-bench", weighted: true, perHand: false, cap: 8, target: 5 };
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
  api.rpeNextSetSuggestion({ id: "ath-push-up", weighted: false, cap: 6, target: 12 }, { load: 0, reps: 10, rpe: 6 }) === null);
check("LOW-band blowout says to skip the last set",
  /skip this exercise's last set/.test(suggest(100, 2, 9, { ...bench, cap: 6 })?.reason ?? ""));

// --- Next-session seeding ------------------------------------------------------------------
rotation();
const squatExercise = { id: "ath-squat", weighted: true, perHand: false, cap: 8, target: 5 };
const highDay = load => ({ finished: finishedAt, band: "high", anchor: "squat",
  sets: { "ath-squat": [{ load, reps: 5, rpe: 8, done: true }] } });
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
  sets: { "ath-db-bench": [{ load: 40, reps: 8, rpe: 7.5, done: true }] } };
const midSessions = { "0-0": midDay };
context.state = { sessions: midSessions };
const dbBench = { id: "ath-db-bench", weighted: true, perHand: true, cap: 7, target: 8 };
check("a MID day's over-cap final set seeds -5% next session (40 -> 37.5 per hand)",
  api.rpeRecommendLift(midSessions, 0, 1, dbBench)?.weight === 37.5,
  JSON.stringify(api.rpeRecommendLift(midSessions, 0, 1, dbBench)));
check("no history, no seed (startingLoads text carries the first day)",
  api.rpeRecommendLift({}, 0, 0, squatExercise) === null && typeof api.startingLoads["ath-squat"] === "string");

// --- Alternatives: every deployable lifting exercise, bodyweight always there ------------
const fullGear = { cables: true, dipBars: true, stabilityBall: true, kettlebells: true, treadmill: true, bands: true, pullUp: true, plyoBox: true, medBalls: true };
const deployable = new Map();
for (const profile of [
  { experience: "experienced", gear: fullGear },
  { experience: "intermediate", gear: { cables: true, dipBars: false, stabilityBall: false, kettlebells: true, treadmill: true, bands: false, pullUp: false, plyoBox: false, medBalls: false } },
  { experience: "novice", gear: { cables: false, dipBars: false, stabilityBall: false, kettlebells: false, treadmill: true, bands: false, pullUp: false, plyoBox: false, medBalls: false } },
  { experience: "experienced", gear: { cables: false, dipBars: false, stabilityBall: false, kettlebells: true, treadmill: true, bands: true, pullUp: false, plyoBox: false, medBalls: false } },
  { experience: "intermediate", gear: { cables: false, dipBars: false, stabilityBall: false, kettlebells: false, treadmill: true, bands: false, pullUp: true, plyoBox: false, medBalls: false } }
]) {
  api.rpeSaveSettings(profile);
  rotation();
  for (const week of [0, 2, 4]) for (const anchor of ["squat", "hinge", "press"]) for (const band of ["high", "mid", "low"]) {
    for (const exercise of getSession(week, 0, { sets: {}, band, anchor }).exercises) {
      if (exercise.id !== "ath-mobility") deployable.set(exercise.id, exercise);
    }
  }
}
// Rotations 1-2 deploy the rest of the v9 power block (skater hops,
// countermovement jump, and each anchor's later throws) — collect
// those too, so every rotated exercise is alternatives-checked.
api.rpeSaveSettings({ experience: "experienced", gear: fullGear });
for (const [finished, week, day] of [[["0-0"], 1, 0], [["0-0", "0-1"], 1, 1]]) {
  rotation(...finished);
  for (const anchor of ["squat", "hinge", "press"]) for (const band of ["high", "mid", "low"]) {
    for (const exercise of getSession(week, day, { sets: {}, band, anchor }).exercises) {
      if (exercise.id !== "ath-mobility") deployable.set(exercise.id, exercise);
    }
  }
}
rotation();
const altProblems = [];
for (const [id, exercise] of deployable) {
  const choices = api.swapChoices(exercise);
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
check("alternatives: the mobility flow, benchmarks and conditioning work get no fold",
  (api.swaps["ath-mobility"] ?? []).length === 0 &&
  (api.swaps["ath-benchmark-squat"] ?? []).length === 0 &&
  Object.keys(api.swaps).filter(id => id.startsWith("ath-cond")).length === 0);
check("alternatives: the Olympic rows carry a derivative, a bodyweight power option and the med-ball throw",
  (() => {
    const names = api.swapChoices(byId(getSession(0, 0, { sets: {}, band: "high", anchor: "squat" }), "ath-hang-clean")).map(c => c.name);
    return names.join() === "Dumbbell hang clean,Broad jump,Med-ball chest throw";
  })());
api.rpeSaveSettings({ experience: "intermediate", gear: { cables: true, dipBars: false, stabilityBall: false, kettlebells: true, treadmill: true, bands: false, pullUp: false, plyoBox: false, medBalls: false } });

// --- Check-in scoring, bands, sleep, caps (the RPE v5 machinery, unchanged) ----------------
const ci = (workdayRpe, energy, soreness, extra = {}) => ({ workdayRpe, energy, soreness, fatigue: [], ...extra });
check("score: all-neutral inputs land mid-range", api.rpeCheckinScore(ci(5, 5, 5)) === 17);
check("bands: score 22 is HIGH", api.rpeCheckinResult(ci(3, 8, 5), "intermediate").band === "high");
check("bands: score 20 is MID", api.rpeCheckinResult(ci(4, 7, 5), "intermediate").band === "mid");
check("bands: score 13 is MID", api.rpeCheckinResult(ci(8, 5, 6), "intermediate").band === "mid");
check("bands: score 12 is LOW", api.rpeCheckinResult(ci(9, 5, 6), "intermediate").band === "low");
check("bands: score 30 is HIGH", api.rpeCheckinResult(ci(1, 10, 1), "intermediate").band === "high");
check("bands: score 3 is LOW", api.rpeCheckinResult(ci(10, 1, 10), "intermediate").band === "low");
check("sleep: under 5.5h takes 2 off", api.rpeCheckinScore(ci(5, 5, 5, { sleepHours: 5 })) === 15);
check("sleep: 8h or more adds 1", api.rpeCheckinScore(ci(5, 5, 5, { sleepHours: 8.5 })) === 18);
check("sleep: not entered changes nothing", api.rpeCheckinScore(ci(5, 5, 5)) === 17
  && api.rpeCheckinScore(ci(5, 5, 5, { sleepHours: null })) === 17);
check("sleep: the score floors at 3", api.rpeCheckinScore(ci(10, 1, 10, { sleepHours: 4 })) === 3);
check("sleep: the score caps at 30", api.rpeCheckinScore(ci(1, 10, 1, { sleepHours: 9 })) === 30);
const capEnergy = api.rpeCheckinResult(ci(1, 1, 1), "intermediate");
check("caps: energy 1 with a raw score of 21 caps HIGH to MID",
  capEnergy.score === 21 && capEnergy.band === "mid" && capEnergy.capsFired.join(" ") === "energy 1");
check("caps: soreness 9 caps HIGH to MID", api.rpeCheckinResult(ci(1, 10, 9), "intermediate").band === "mid");
check("caps: a workday of 10 caps HIGH to MID", api.rpeCheckinResult(ci(10, 10, 1), "intermediate").band === "mid");
check("caps: caps never raise a LOW band", api.rpeCheckinResult(ci(10, 1, 10), "intermediate").band === "low");
check("caps: a MID band is untouched by the caps", api.rpeCheckinResult(ci(5, 2, 5), "intermediate").band === "mid");
check("novice: score exactly 21 nudges down", (() => {
  const r = api.rpeCheckinResult(ci(2, 9, 8), "novice");
  return r.score === 21 && r.band === "mid";
})());
check("novice: score exactly 13 nudges down", (() => {
  const r = api.rpeCheckinResult(ci(8, 5, 6), "novice");
  return r.score === 13 && r.band === "low";
})());
check("novice: a non-boundary score is not nudged", api.rpeCheckinResult(ci(4, 7, 5), "novice").band === "mid");

// --- Localized fatigue: hierarchy steps, floors, pain -----------------------------------------
const arec = (band, fatigue, extra = {}) => ({
  sets: {}, band, anchor: "squat",
  checkin: { workdayRpe: 3, energy: 8, soreness: 4, fatigue },
  ...extra
});
let sess = getSession(0, 0, arec("high", [{ area: "quads", kind: "sore" }], {
  adaptations: [{ slot: "squat", step: 1, kind: "sore", reason: "Quadriceps / knees" }]
}));
check("step 1: the squat slot's cap eases by 1 on a HIGH day",
  sess.exercises.find(e => e.id === "ath-squat").cap === 7);
check("step 1: sets are untouched and other slots keep their caps",
  sess.exercises.find(e => e.id === "ath-squat").sets === 5 &&
  sess.exercises.find(e => e.id === "ath-bench").cap === 8);
sess = getSession(0, 0, arec("high", [{ area: "hamstrings", kind: "sore" }, { area: "lowback", kind: "sore" }], {
  anchor: "hinge",
  adaptations: [{ slot: "hinge", step: 2, kind: "sore", reason: "Hamstrings / glutes + Low back" }]
}));
const easedDeadlift = sess.exercises.find(e => e.id === "ath-deadlift");
check("step 2: two areas on one slot trim the cap and a set (the Day B anchor)",
  easedDeadlift.cap === 7 && easedDeadlift.sets === 4);
sess = getSession(0, 0, arec("high", [{ area: "chest", kind: "sore" }, { area: "shoulders", kind: "sore" }], {
  anchor: "press",
  adaptations: [{ slot: "press", step: 2, kind: "sore", reason: "Chest + Shoulders" }]
}));
const easedBench = sess.exercises.find(e => e.id === "ath-bench");
check("step 2: the Day C anchor (third exercise) is protected by the anchor floor",
  easedBench.cap === 7 && easedBench.sets === 4);
const lowPlanRec = arec("low", [{ area: "lowback", kind: "sore" }], { anchor: "hinge" });
const lowPlan = api.rpeDeployPlan(0, 0, { ...lowPlanRec, band: "low" });
sess = getSession(0, 0, { ...lowPlanRec, adaptations: lowPlan.adaptations });
const hingeRow = sess.exercises.find(e => e.id === "ath-pull-through");
check("step 3: a LOW day substitutes the slot's gentlest alternative",
  lowPlan.adaptations.length === 1 && lowPlan.adaptations[0].step === 3 &&
  !!hingeRow && hingeRow.logKey === "ath-pull-through:glute-bridge");
const planStep1 = api.rpeDeployPlan(0, 0, arec("high", [{ area: "quads", kind: "sore" }]));
check("planner: one sore area on HIGH plans step 1",
  planStep1.adaptations.length === 1 && planStep1.adaptations[0].step === 1 &&
  planStep1.whyLine.includes("squat slot eased"));
const planStep2 = api.rpeDeployPlan(0, 0, arec("high",
  [{ area: "hamstrings", kind: "sore" }, { area: "lowback", kind: "sore" }], { anchor: "hinge" }));
check("planner: two sore areas on one slot plan step 2",
  planStep2.adaptations.length === 1 && planStep2.adaptations[0].step === 2);
const floorPlan = api.rpeDeployPlan(3, 0, arec("mid", [{ area: "quads", kind: "sore" }]));
check("floor: a MID deload slot at cap 6 is kept, with the kept note",
  floorPlan.adaptations.length === 0 && floorPlan.whyLine.includes("already at its lightest"));
const painPlan = api.rpeDeployPlan(0, 0, arec("high", [{ area: "lowback", kind: "pain" }], { anchor: "hinge" }));
sess = getSession(0, 0, { ...arec("high", [{ area: "lowback", kind: "pain" }], { anchor: "hinge" }),
  adaptations: painPlan.adaptations });
const painRow = sess.exercises.find(e => e.id === "ath-deadlift");
check("pain: the movement swaps to the gentlest alternative with a stop note",
  painPlan.adaptations[0]?.kind === "pain" && painPlan.adaptations[0]?.step === 3 &&
  !!painRow && painRow.logKey === "ath-deadlift:glute-bridge" &&
  painRow.detail.includes("stop and reassess"));
check("pain: step 4 removes a movement with no alternative",
  api.athApplySlotAction({ id: "ath-mobility", name: "Mobility flow", sets: 1, cap: null, weighted: false },
    { slot: "hinge", step: 4, kind: "pain" }, false) === null);
sess = getSession(0, 3, arec("high", [{ area: "grip", kind: "pain" }]));
check("conditioning: any pain flag deploys the gentlest tier with a note",
  sess.exercises[0].id === "ath-cond-walk" && sess.duration === 20 &&
  typeof sess.rpeCondNote === "string" && sess.rpeCondNote.includes("Stop and reassess"));
sess = getSession(0, 3, arec("high", [{ area: "fullbody", kind: "sore" }]));
check("conditioning: full-body soreness deploys one tier gentler",
  sess.duration === 28 && sess.rpeCondNote.includes("one tier gentler"));
sess = getSession(0, 3, arec("mid", [{ area: "quads", kind: "sore" }]));
check("conditioning: a single sore area leaves the tier alone",
  sess.duration === 28 && sess.rpeCondNote === null);
const capPlan = api.rpeDeployPlan(0, 0, arec("high", [], { checkin: { workdayRpe: 1, energy: 1, soreness: 1, fatigue: [] } }));
check("why-line: a fired cap is named",
  capPlan.whyLine.includes("capped at MID") && capPlan.whyLine.includes("energy 1"));

// --- Seed protection ----------------------------------------------------------------------------
api.rpeSaveSettings({ experience: "intermediate", gear: { cables: true, dipBars: false, stabilityBall: false, kettlebells: true, treadmill: true, bands: false, pullUp: false, plyoBox: false, medBalls: false } });
const easedRecord = {
  sets: { "ath-squat": [0, 1, 2, 3, 4].map(() => ({ load: 185, reps: 5, rpe: 8, done: true })) },
  finished: finishedAt, band: "high", anchor: "squat",
  checkin: { workdayRpe: 3, energy: 8, soreness: 4, fatigue: [{ area: "quads", kind: "sore" }] },
  adaptations: [{ slot: "squat", step: 1, kind: "sore", reason: "Quadriceps / knees" }]
};
const easedSessions = { "0-0": easedRecord };
context.state = { sessions: easedSessions };
const easedView = getSession(0, 0, easedRecord);
check("seed protection: the eased day itself still shows the eased cap",
  easedView.exercises.find(e => e.id === "ath-squat").cap === 7);
const seedRec = api.rpeRecommendLift(easedSessions, 1, 0, easedView.exercises.find(e => e.id === "ath-squat"));
check("seed protection: an eased day never lowers the base lift's seed",
  seedRec !== null && seedRec.weight === 185 && seedRec.direction === "hold");

const failed = results.filter(result => !result.pass);
console.log(`\n${results.length - failed.length}/${results.length} athlete-program checks passed.`);
if (failed.length) process.exit(1);
console.log("PASS  athlete program: athlete/v11 stamps, picker-first sessions, rotation squat -> hinge -> press by completion, the 9 tabled tiers, the v9 dynamic power block (throws + primers rotated by completed sessions, Block 2 momentum cue, MID primer halved, LOW throws-and-balance only), the v11 main-throw rule (5/4/4 sets by tier, throw Alternatives plyometric or med-ball only, LOW throws swap to throws only), Olympic guardrails (cap 7 openers, hang -> below-knee -> floor cleans, push press -> push jerk, experience gating with the barbell in the fold), plyo contact caps by construction, plyoBox/medBalls equipment (default off, preset + Alternatives gating), deload levers, week-8 benchmarks, correlated conditioning modalities, the % table and next-session seeding, Alternatives with bodyweight always present, and the v5 check-in machinery (score bands, sleep, extreme caps, novice nudge, fatigue hierarchy, pain swaps, conditioning rules, why-line, seed protection).");

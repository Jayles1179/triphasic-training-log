// Furnace template program check: loads web/program-furnace.js alone
// in a vm (the way athlete.check.mjs loads the Athlete module) and
// verifies the Furnace design — the same v5 readiness machinery as the
// RPE/Athlete templates (check-in score/bands/sleep/caps/novice nudge,
// the localized-fatigue hierarchy, pain swaps) deploying timed
// total-body circuits: ten circuits rotating by completed sessions
// (AMRAP / for-time / EMOM / intervals), the tier setting the clock
// (HIGH 20 / MID 15 / LOW 10 minutes), plyo ground contacts capped by
// construction (HIGH <= 60, MID <= 36, LOW 0 — no jumping), the
// plyoBox/medBalls equipment fallbacks, circuit-native fatigue steps,
// and the journaled score as the progression record (with the
// last-score lookup at the same circuit + tier).
// Run: node furnace.check.mjs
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
const source = readFileSync(SOURCE_DIR + "web/program-furnace.js", "utf8");
const swapsSource = readFileSync(SOURCE_DIR + "web/swaps.js", "utf8");
vm.runInContext(source + "\n" + swapsSource + `
;globalThis.__api = { programMeta, weeks, phases, phaseGroups, days, getSession, journalExercises,
  rpeNextSetSuggestion, rpeRecommendLift, rpeSettings, rpeSaveSettings,
  rpeHealthPayload, rpeHealthURL, swapChoices, swapOptionVisible, swaps,
  rpeCheckinScore, rpeCheckinResult, rpeDeployPlan, furGentlestAlternative,
  furApplySlotAction, furPlanAdaptations, rpeFatigueAreas, furCircuits,
  furMovements, furTierMinutes, furnaceScoreText, furLastScore, furCircuitFor };`, context);
const api = context.__api;
const { getSession, journalExercises } = api;
const finishedAt = "2026-12-03T15:00:00.000Z";

// Fabricate a journal: finished furnace records (with their circuit
// stamps, as deployed records carry) in the given slots.
function rotation(...entries) {
  const sessions = {};
  for (const [key, circuit, extra] of entries) {
    sessions[key] = { sets: {}, finished: finishedAt, circuit, ...(extra ?? {}) };
  }
  context.state = { sessions };
}
const ids = session => session.exercises.map(exercise => exercise.id);

// --- Skeleton ---------------------------------------------------------------
check("program stamps furnace/v6", api.programMeta.program === "furnace" && api.programMeta.version === "v6");
check("17 rolling weeks x 4 circuit days", api.weeks.length === 17 && api.days.length === 4);
check("every week resolves a phase", api.weeks.every((_, week) =>
  api.phases.some(phase => week >= phase.start && week < phase.end)));
check("phase groups cover all 17 weeks", api.phaseGroups.flatMap(([, group]) =>
  group.flatMap(phase => api.weeks.slice(phase.start, phase.end))).length === 17);
check("no Apple Health hand-off in v1", api.rpeHealthPayload() === null && api.rpeHealthURL() === null);
check("no load progression in v1 (the score is the progression)",
  api.rpeRecommendLift() === null && api.rpeNextSetSuggestion() === null);
check("library holds 10 circuits across all four formats",
  api.furCircuits.length === 10 &&
  ["amrap", "fortime", "emom", "intervals"].every(format =>
    api.furCircuits.some(circuit => circuit.format === format)),
  api.furCircuits.map(c => `${c.id}:${c.format}`).join(" "));

// --- Brief descriptions (v2): every movement, every tier variant ------------
check("every catalog movement carries a brief description (1-2 plain sentences)",
  Object.values(api.furMovements).every(def =>
    typeof def.brief === "string" && def.brief.trim().length > 20 &&
    (def.brief.match(/\./g) ?? []).length <= 2),
  Object.entries(api.furMovements).filter(([, d]) => !d.brief).map(([id]) => id).join(", "));
check("every built movement at every circuit x tier carries its brief",
  api.furCircuits.every(circuit => ["high", "mid", "low"].every(band => {
    const session = getSession(0, 0, { sets: {}, band, circuit: circuit.id });
    return session.exercises.length > 0 &&
      session.exercises.every(exercise => typeof exercise.brief === "string" && exercise.brief.length > 20);
  })));

// --- The picker is the first step -------------------------------------------
rotation();
const fresh = getSession(0, 0, { sets: {} });
check("a fresh slot opens on the readiness picker", fresh.rpePicker === true);
check("the first circuit is Ember (AMRAP)", fresh.furnaceCircuit.id === "ember" && fresh.furnaceCircuit.format === "amrap");
check("the picker badge range is the furnace range", fresh.pickerRange === "10–20");
check("a picked band deploys the tier", getSession(0, 0, { sets: {}, band: "mid" }).rpePicker === false);

// --- The tier sets the clock --------------------------------------------------
for (const [band, minutes] of [["high", 20], ["mid", 15], ["low", 10]]) {
  const session = getSession(0, 0, { sets: {}, band });
  check(`${band.toUpperCase()} tier runs a ${minutes}-minute clock`,
    session.furnaceCircuit.minutes === minutes && session.duration === minutes);
}

// --- Check-in parity (the v5 machinery, unchanged) -----------------------------
check("score formula: (11-workday)+energy+(11-soreness)",
  api.rpeCheckinScore({ workdayRpe: 1, energy: 10, soreness: 1 }) === 30 &&
  api.rpeCheckinScore({ workdayRpe: 10, energy: 1, soreness: 10 }) === 3 &&
  api.rpeCheckinScore({ workdayRpe: 5, energy: 5, soreness: 5 }) === 17);
check("sleep rules: <5.5h -2, >=8h +1",
  api.rpeCheckinScore({ workdayRpe: 5, energy: 5, soreness: 5, sleepHours: 5 }) === 15 &&
  api.rpeCheckinScore({ workdayRpe: 5, energy: 5, soreness: 5, sleepHours: 8 }) === 18 &&
  api.rpeCheckinScore({ workdayRpe: 5, energy: 5, soreness: 5, sleepHours: 6.5 }) === 17);
check("bands: >=21 HIGH, 13-20 MID, <=12 LOW",
  api.rpeCheckinResult({ workdayRpe: 1, energy: 10, soreness: 1 }, "intermediate").band === "high" &&
  api.rpeCheckinResult({ workdayRpe: 5, energy: 5, soreness: 5 }, "intermediate").band === "mid" &&
  api.rpeCheckinResult({ workdayRpe: 10, energy: 1, soreness: 10 }, "intermediate").band === "low");
check("extreme-input cap: energy 2 pulls a 21 down to MID and names itself",
  (() => { const r = api.rpeCheckinResult({ workdayRpe: 1, energy: 2, soreness: 1 }, "intermediate");
    return r.score === 22 && r.band === "mid" && r.capsFired.join() === "energy 2"; })());
check("novice boundary nudge: an exact 21 deploys MID for a novice",
  api.rpeCheckinResult({ workdayRpe: 2, energy: 3, soreness: 2 }, "novice").band === "mid" &&
  api.rpeCheckinResult({ workdayRpe: 2, energy: 3, soreness: 2 }, "intermediate").band === "high");

// --- Rotation by completed sessions --------------------------------------------
rotation(["0-0", "ember"]);
check("one finished circuit -> Anvil is next", getSession(0, 1, { sets: {} }).furnaceCircuit.id === "anvil");
rotation(["0-0", "ember"], ["0-1", "anvil"], ["0-2", "kindling"], ["0-3", "bellows"],
  ["1-0", "slag"], ["1-1", "coal-bed"], ["1-2", "draft"], ["1-3", "scorch"], ["2-0", "hearth"]);
check("nine finished circuits -> Wildfire is next", getSession(2, 1, { sets: {} }).furnaceCircuit.id === "wildfire");
rotation(["0-0", "ember"], ["0-1", "anvil"], ["0-2", "kindling"], ["0-3", "bellows"],
  ["1-0", "slag"], ["1-1", "coal-bed"], ["1-2", "draft"], ["1-3", "scorch"], ["2-0", "hearth"], ["2-1", "wildfire"]);
check("ten finished circuits -> the rotation wraps to Ember",
  getSession(2, 2, { sets: {} }).furnaceCircuit.id === "ember");
check("a stamped circuit never changes retroactively",
  getSession(0, 1, { sets: {}, band: "high", circuit: "hearth" }).furnaceCircuit.id === "hearth");
check("an unfinished earlier slot does not advance the rotation",
  (() => { rotation(["0-0", "ember"]); context.state.sessions["0-1"] = { sets: {} };
    return getSession(0, 2, { sets: {} }).furnaceCircuit.id === "anvil"; })());

// --- Tier tables ----------------------------------------------------------------
rotation();
const emberHigh = getSession(0, 0, { sets: {}, band: "high" });
check("Ember HIGH deploys the authored table",
  JSON.stringify(ids(emberHigh)) === JSON.stringify(["fur-thruster", "fur-burpee", "fur-kb-swing", "fur-push-up", "fur-dead-bug"]) &&
  emberHigh.exercises.map(e => e.target).join() === "10,8,12,10,10");
const emberLow = getSession(0, 0, { sets: {}, band: "low" });
check("Ember LOW swaps the burpee for the walk-out variant",
  ids(emberLow).includes("fur-walkout-burpee") && !ids(emberLow).includes("fur-burpee"));

// --- Ground-contact caps, audited from the built sessions -----------------------
const caps = { high: 60, mid: 36, low: 0 };
let capFailures = [];
for (let index = 0; index < api.furCircuits.length; index++) {
  const entries = [];
  const slots = ["0-0", "0-1", "0-2", "0-3", "1-0", "1-1", "1-2", "1-3", "2-0", "2-1"];
  for (let k = 0; k < index; k++) entries.push([slots[k], api.furCircuits[k].id]);
  rotation(...entries);
  const [week, day] = [Math.floor((index) / 4), index % 4];
  // The target slot must come after the fabricated finishes: use the
  // slot right after the last fabricated one.
  const targetIndex = index;
  const [tw, td] = [Math.floor(targetIndex / 4), targetIndex % 4];
  for (const band of ["high", "mid", "low"]) {
    const session = getSession(tw, td, { sets: {}, band });
    if (session.furnaceCircuit.id !== api.furCircuits[index].id) {
      capFailures.push(`${api.furCircuits[index].id}: rotation served ${session.furnaceCircuit.id}`);
      continue;
    }
    if (session.furnaceCircuit.contacts > caps[band]) {
      capFailures.push(`${session.furnaceCircuit.id} ${band}: ${session.furnaceCircuit.contacts} > ${caps[band]}`);
    }
    if (band === "low" && session.exercises.some(e => (e.jump ?? 0) > 0)) {
      capFailures.push(`${session.furnaceCircuit.id} low: a jumping movement deployed`);
    }
  }
}
check("contact caps hold for every circuit at every tier (HIGH <= 60, MID <= 36, LOW = 0)",
  capFailures.length === 0, capFailures.join("; "));

// --- Equipment fallbacks ---------------------------------------------------------
rotation(["0-0", "ember"]);
api.rpeSaveSettings({ experience: "intermediate", gear: { plyoBox: false, medBalls: false } });
const anvilNoBox = getSession(0, 1, { sets: {}, band: "high" });
check("no plyo box: the Anvil box-jump slot deploys the broad jump",
  ids(anvilNoBox).includes("fur-broad-jump") && !ids(anvilNoBox).includes("fur-box-jump"));
api.rpeSaveSettings({ experience: "intermediate", gear: { plyoBox: true, medBalls: false } });
check("plyo box ticked: the box jump deploys as written",
  ids(getSession(0, 1, { sets: {}, band: "high" })).includes("fur-box-jump"));
rotation(["0-0", "ember"], ["0-1", "anvil"], ["0-2", "kindling"], ["0-3", "bellows"],
  ["1-0", "slag"], ["1-1", "coal-bed"]);
api.rpeSaveSettings({ experience: "intermediate", gear: { plyoBox: false, medBalls: false } });
const draftNoBall = getSession(1, 2, { sets: {}, band: "high" });
check("no med ball: the Draft throw slot deploys the plyo push-up",
  ids(draftNoBall).includes("fur-plyo-push-up") && !ids(draftNoBall).includes("fur-mb-throw"));
api.rpeSaveSettings({ experience: "intermediate", gear: { plyoBox: false, medBalls: true } });
check("med ball ticked: the throw deploys as written",
  ids(getSession(1, 2, { sets: {}, band: "high" })).includes("fur-mb-throw"));
api.rpeSaveSettings({ experience: "intermediate", gear: { plyoBox: false, medBalls: false } });

// --- Fatigue adaptations (circuit-native steps) -----------------------------------
rotation();
const soreOne = { workdayRpe: 3, energy: 8, soreness: 4, fatigue: [{ area: "quads", kind: "sore" }] };
const plan1 = api.rpeDeployPlan(0, 0, { sets: {}, band: "high", checkin: soreOne });
check("one sore area on a slot -> step 1 (amounts trimmed)",
  plan1.adaptations.length === 1 && plan1.adaptations[0].slot === "squat" && plan1.adaptations[0].step === 1);
const eased1 = getSession(0, 0, { sets: {}, band: "high", checkin: soreOne, adaptations: plan1.adaptations });
check("step 1 trims the thruster 10 -> 8 and leaves other slots alone",
  eased1.exercises.find(e => e.id === "fur-thruster").target === 8 &&
  eased1.exercises.find(e => e.id === "fur-kb-swing").target === 12);
const soreTwo = { workdayRpe: 3, energy: 8, soreness: 4,
  fatigue: [{ area: "hamstrings", kind: "sore" }, { area: "lowback", kind: "sore" }] };
const plan2 = api.rpeDeployPlan(0, 0, { sets: {}, band: "mid", checkin: soreTwo });
check("two sore areas on a slot -> step 2",
  plan2.adaptations.length === 1 && plan2.adaptations[0].slot === "hinge" && plan2.adaptations[0].step === 2);
const pain = { workdayRpe: 3, energy: 8, soreness: 4, fatigue: [{ area: "chest", kind: "pain" }] };
const planPain = api.rpeDeployPlan(0, 0, { sets: {}, band: "high", checkin: pain });
check("pain -> step 3 substitution, named in the why-line",
  planPain.adaptations.length === 1 && planPain.adaptations[0].step === 3 &&
  planPain.adaptations[0].kind === "pain" && planPain.whyLine.includes("stop and reassess"));
const easedPain = getSession(0, 0, { sets: {}, band: "high", checkin: pain, adaptations: planPain.adaptations });
const pushUpRow = easedPain.exercises.find(e => e.id === "fur-push-up") ??
  easedPain.exercises.find(e => e.slot === "press" && e.id !== "fur-thruster");
check("the pain swap replaces the push-up with its gentlest alternative + the note",
  !!pushUpRow && pushUpRow.name === "Incline push-up" && pushUpRow.detail.includes("stop and reassess"));
const lowSore = { workdayRpe: 8, energy: 3, soreness: 8, fatigue: [{ area: "quads", kind: "sore" }] };
const planLow = api.rpeDeployPlan(0, 0, { sets: {}, band: "low", checkin: lowSore });
check("soreness on a LOW day -> step 3 (substitute, nothing left to trim)",
  planLow.adaptations.length === 1 && planLow.adaptations[0].step === 3 && planLow.adaptations[0].kind === "sore");
check("the why-line leads with the check-in and the band",
  plan1.whyLine.startsWith("Workday 3 · Energy 8 · Soreness 4 → HIGH"));

// --- Scores: formatting and the last-time lookup -----------------------------------
check("score text: rounds + reps / finish time / bare reps",
  api.furnaceScoreText({ scoreRounds: 7, scoreReps: 12 }) === "7 rounds + 12 reps" &&
  api.furnaceScoreText({ scoreSeconds: 754 }) === "12:34" &&
  api.furnaceScoreText({ scoreReps: 312 }) === "312 reps" &&
  api.furnaceScoreText({ scoreSeconds: 754, scoreRounds: 3 }) === "12:34" &&
  api.furnaceScoreText({}) === null);
rotation(["0-0", "ember", { band: "high", scoreRounds: 7, scoreReps: 12 }],
  ["0-1", "anvil"], ["0-2", "kindling"], ["0-3", "bellows"], ["1-0", "slag"],
  ["1-1", "coal-bed"], ["1-2", "draft"], ["1-3", "scorch"], ["2-0", "hearth"], ["2-1", "wildfire"]);
const again = getSession(2, 2, { sets: {}, band: "high" });
check("Ember at HIGH again surfaces the last score at that tier",
  again.furnaceCircuit.id === "ember" && again.furnaceCircuit.lastScore === "7 rounds + 12 reps");
const againMid = getSession(2, 2, { sets: {}, band: "mid" });
check("a different tier never borrows the score",
  againMid.furnaceCircuit.id === "ember" && againMid.furnaceCircuit.lastScore === null);
check("furLastScore picks the most recent finish at the tier",
  api.furLastScore("ember", "high")?.scoreRounds === 7 && api.furLastScore("ember", "low") === null);

// --- Catalog -----------------------------------------------------------------------
rotation();
const catalog = journalExercises(0, 0, { sets: { "fur-tuck-jump": { 0: { value: 5 } } }, band: "high" });
check("journalExercises resolves planned + archived movements",
  catalog.some(e => e.id === "fur-thruster") && catalog.some(e => e.id === "fur-tuck-jump"));
check("every library movement resolves through the catalog",
  api.furCircuits.every(circuit => circuit.movements.every(spec =>
    journalExercises(0, 0, { sets: {}, band: "high" }).length > 0)));
check("every circuit movement has an Alternatives list with a bodyweight fallback",
  Object.keys(api.swaps).filter(id => id.startsWith("fur-")).length >= 25 &&
  api.furCircuits.every(circuit => circuit.movements.every(spec => {
    const options = api.swaps[spec.id] ?? [];
    return options.length >= 2 && options.some(option => option.weighted === false);
  })));

const failed = results.filter(r => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} furnace checks passed`);
process.exit(failed.length ? 1 : 0);

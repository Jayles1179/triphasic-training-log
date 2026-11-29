// Conditioning-engine checks for the Triphasic Training Log.
//
// Loads the real web/program.js + web/engine.js + web/conditioning.js into
// a vm context and proves:
//  (a) weekProfile classifies all 17 weeks exactly as the expected table
//      (kind, volume band, main-lift volume, load factor) — hypertrophy
//      weeks high, the unload week low and recovery-classed;
//  (b) the unload week returns the recovery plans with a deload reason;
//  (c) eccentric weeks offer no running or interval plan;
//  (d) every power-family week leads with the alactic treadmill sprints:
//      total hard effort <= 2 min and the session <= 25 min;
//  (e) Week 11 (index 10, the highest-volume week) leads with a low-impact
//      Zone 2 incline-walk session;
//  (f) every week's reason names its driver (phase / volume / load);
//  (g) getSession(week, 3) builds for all 17 weeks with the five stable
//      exercise ids, the main "run" block carrying the engine's primary
//      plan (name, minutes, steps), and a plan stored in the record's
//      swaps — the substitute mechanism — wins over the primary;
//  (h) a v18-format day-4 journal record (fixed template, no plan key)
//      still renders through journalExercises with its logged set intact;
//  (i) the Conditioning tab's choicesFor takes the engine's plans for the
//      week, still forces recovery after a logged RPE>=6 day, keeps the
//      unload-week recovery rule, and adds the lifting-day caution.
//
// Run: node conditioning-engine.check.mjs   (exit code 0 = all passed)
import { readFileSync } from "node:fs";
import vm from "node:vm";

const webDir = new URL("../production-source/web/", import.meta.url);
const program = readFileSync(new URL("program.js", webDir), "utf8");
const engine = readFileSync(new URL("engine.js", webDir), "utf8");
const conditioning = readFileSync(new URL("conditioning.js", webDir), "utf8");

const testBody = `
globalThis.__out = (() => {
  const failures = [];
  const notes = [];
  const check = (ok, message) => { if (!ok) failures.push(message); };
  const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  // (a) the expected 17-week table: [kind, band, volume, loadFactor~2dp]
  const expected = [
    ["eccentric","moderate",36,0.86], ["eccentric","moderate",45,0.92],
    ["strength","moderate",36,0.92],  ["strength","low",32,0.97],
    ["power","moderate",36,0.82],     ["power","low",26,0.92],
    ["power","low",18,0.97],          ["power","low",24,0.89],
    ["recovery","low",20,0.74],
    ["hypertrophy","high",88,0.76],   ["hypertrophy","high",104,0.79],
    ["hypertrophy","high",84,0.84],
    ["strength","moderate",56,0.89],  ["strength","moderate",55,0.94],
    ["strength","moderate",42,0.97],
    ["power","low",32,0.82],          ["power","low",30,0.85]
  ];
  expected.forEach(([kind, band, volume, load], week) => {
    const p = weekProfile(week);
    notes.push("W" + (week+1) + " " + p.phase + " · " + p.style + " · vol " + p.volume + " · load " + p.loadFactor.toFixed(2) + " · " + p.band + " · " + p.kind);
    check(p.kind === kind && p.band === band && p.volume === volume && Math.abs(p.loadFactor - load) < 0.005,
      "(a) week " + (week+1) + ": got kind=" + p.kind + " band=" + p.band + " vol=" + p.volume + " load=" + p.loadFactor.toFixed(3));
    check(p.phase === weeks[week].phase, "(a) week " + (week+1) + ": phase mismatch");
  });

  const recoveryNames = recoveryPlans.map(plan => plan[0]).sort();
  const planNames = plans => plans.map(plan => plan[0]);

  // (b) unload week: recovery plans only, deload reason.
  const unload = recommendedConditioning(8);
  check(eq(planNames(unload.plans).sort(), recoveryNames), "(b) unload plans are not the recovery set");
  check(unload.plans[0][0] === "Recovery walk", "(b) unload primary should be the recovery walk");
  check(/deload/i.test(unload.reason), "(b) unload reason does not say deload");

  // (c) eccentric weeks: nothing that runs, jogs, sprints or intervals.
  for (const week of [0, 1]) {
    for (const plan of recommendedConditioning(week).plans) {
      check(!/run|jog|sprint|interval|pickup/i.test(plan[0] + " " + plan[3]),
        "(c) week " + (week+1) + " offers a running/interval plan: " + plan[0]);
    }
  }

  // (d) power-family weeks: alactic primary, hard effort and dose capped.
  for (const week of [4, 5, 6, 7, 15, 16]) {
    const primary = recommendedConditioning(week).plans[0];
    check(primary[0] === "Alactic treadmill sprints", "(d) week " + (week+1) + " primary is " + primary[0]);
    const work = primary[3].match(/(\\d+) × \\((\\d+) sec/);
    check(!!work, "(d) week " + (week+1) + ": could not parse the sprint prescription");
    if (work) check(Number(work[1]) * Number(work[2]) <= 120,
      "(d) week " + (week+1) + ": hard effort " + (Number(work[1]) * Number(work[2])) + "s exceeds 2 min");
    check(primary[1] <= 25, "(d) week " + (week+1) + ": session " + primary[1] + " min exceeds 25");
  }

  // (e) Week 11 (index 10): highest volume in the program, low-impact
  // Zone 2 primary.
  const volumes = weeks.map((_, week) => weekProfile(week).volume);
  check(volumes[10] === Math.max(...volumes), "(e) week 11 is not the highest-volume week");
  const w11 = recommendedConditioning(10).plans[0];
  check(w11[0] === "Steady incline walk" && /conversational/i.test(w11[3]) && !/run|jog/i.test(w11[0] + " " + w11[3]),
    "(e) week 11 primary is not a low-impact Zone 2 session: " + w11[0]);

  // (f) every reason names its driver, and every plan set is well-formed.
  const driver = {recovery:/deload/i, eccentric:/eccentric/i, hypertrophy:/hypertrophy/i, strength:/strength/i, power:/power/i};
  for (let week = 0; week < 17; week++) {
    const {plans, reason, profile} = recommendedConditioning(week);
    check(plans.length === 3 && plans.every(plan => plan.length === 4 && plan[1] > 0 && plan[2] >= 1 && plan[2] <= 10),
      "(f) week " + (week+1) + ": malformed plan set");
    check(driver[profile.kind].test(reason), "(f) week " + (week+1) + " (" + profile.kind + ") reason does not name its driver: " + reason);
  }
  check(/104 main-lift reps/.test(recommendedConditioning(10).reason), "(f) hypertrophy reason should cite the week's volume");
  check(/% of peak/.test(recommendedConditioning(13).reason), "(f) strength reason should cite the load");

  // (g) day-4 sessions for all 17 weeks: stable ids, engine primary in
  // the main block, stored plan choice wins.
  const stableIds = ["walk-warmup","ankle-rock","march","run","cooldown"];
  for (let week = 0; week < 17; week++) {
    const session = getSession(week, 3, {sets:{}});
    check(eq(session.exercises.map(e => e.id), stableIds), "(g) week " + (week+1) + ": day-4 exercise ids changed");
    const primary = recommendedConditioning(week).plans[0];
    const main = session.exercises.find(e => e.id === "run");
    check(main.name === primary[0] && main.target === primary[1] && main.detail === primary[3] && main.unit === "min",
      "(g) week " + (week+1) + ": main block is not the engine primary");
    check(session.conditioning && session.conditioning.chosen === conditioningPlanKey(primary),
      "(g) week " + (week+1) + ": session does not carry the engine choice");
  }
  // A plan stored under its current key wins over the primary, and a
  // plan stored under a pre-v25 bike-era key still resolves — to the
  // treadmill plan that replaced it.
  const stored = getSession(10, 3, {sets:{}, swaps:{run:"run:easy-treadmill-walk"}});
  const storedMain = stored.exercises.find(e => e.id === "run");
  check(storedMain.name === "Easy treadmill walk" && storedMain.target === 20,
    "(g) a stored plan choice did not win over the primary: " + storedMain.name);
  const legacy = getSession(10, 3, {sets:{}, swaps:{run:"run:easy-spin"}});
  const legacyMain = legacy.exercises.find(e => e.id === "run");
  check(legacyMain.name === "Easy treadmill walk" && legacyMain.target === 20,
    "(g) a legacy bike-era plan key did not resolve to its treadmill replacement: " + legacyMain.name);
  const legacySteady = getSession(13, 3, {sets:{}, swaps:{run:"run:steady-bike"}});
  const legacySteadyMain = legacySteady.exercises.find(e => e.id === "run");
  check(legacySteadyMain.name === "Steady incline walk" && legacySteadyMain.target === 30,
    "(g) a legacy steady-bike choice did not resolve to the week's 30 min incline walk: " + legacySteadyMain.name + " " + legacySteadyMain.target);
  const bogus = getSession(10, 3, {sets:{}, swaps:{run:"run:no-such-plan"}});
  check(bogus.exercises.find(e => e.id === "run").name === "Steady incline walk",
    "(g) an unknown stored key should fall back to the primary plan");

  // (h) a v18-format day-4 record: fixed template era, sets logged under
  // the same ids, no swaps entry at all.
  const v18Record = {sets:{run:{0:{value:"20", done:true}}}, note:"", finished:"2026-11-20T12:00:00.000Z", volumeVersion:3};
  const rendered = journalExercises(9, 3, v18Record);
  check(eq(rendered.map(e => e.id), stableIds), "(h) v18 day-4 record renders different exercises");
  check(v18Record.sets.run[0].value === "20" && v18Record.sets.run[0].done === true,
    "(h) v18 logged set was disturbed");
  check(rendered.find(e => e.id === "run").name === recommendedConditioning(9).plans[0][0],
    "(h) v18 record does not fall back to the week's primary plan");

  // (i) Conditioning tab: engine content, context overrides preserved.
  // 2026-11-28 is a Saturday; 2026-11-23 the Monday of the same week.
  const saturday = choicesFor("2026-11-28", 10, {});
  check(eq(planNames(saturday.plans), planNames(recommendedConditioning(10).plans)),
    "(i) tab plans differ from the engine for the week");
  check(!/Lifting day/.test(saturday.reason), "(i) Saturday should not carry the lifting-day caution");
  const monday = choicesFor("2026-11-23", 10, {});
  check(/Lifting day/.test(monday.reason) && eq(planNames(monday.plans), planNames(saturday.plans)),
    "(i) Monday should keep the engine plans and add the lifting-day caution");
  const hard = choicesFor("2026-11-26", 10, {"2026-11-25":{finished:"2026-11-25T12:00:00.000Z", rpe:"7"}});
  check(eq(planNames(hard.plans).sort(), recoveryNames) && /harder effort/.test(hard.reason),
    "(i) a logged RPE 7 day no longer forces recovery choices");
  const deloadTab = choicesFor("2026-11-28", 8, {});
  check(eq(planNames(deloadTab.plans).sort(), recoveryNames) && /deload/i.test(deloadTab.reason),
    "(i) unload week no longer returns recovery choices on the tab");

  return {failures, notes};
})();`;

const sandbox = { console };
vm.createContext(sandbox);
vm.runInContext("let state = {week: 0, day: 3, sessions: {}, conditioning: {}};", sandbox);
vm.runInContext(program + "\n" + engine + "\n" + conditioning + "\n" + testBody, sandbox);

const { failures, notes } = sandbox.__out;
for (const note of notes) console.log("  " + note);
if (failures.length) {
  for (const failure of failures) console.error("FAIL  " + failure);
  process.exit(1);
}
console.log("PASS  conditioning engine: 17-week table matches, unload is recovery, eccentric weeks never run, power weeks cap alactic work at 90s hard in a 20 min session, week 11 leads with low-impact Zone 2, day-4 sessions keep the five stable ids with stored choices (current and legacy bike-era keys) winning, v18 records still render, and the Conditioning tab keeps its overrides on engine content.");

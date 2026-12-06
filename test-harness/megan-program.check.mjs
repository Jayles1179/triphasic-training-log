// Megan's program checks (v1, shipped with the multi-account v23 release).
//
// Loads the real web/program-megan.js + web/swaps.js + web/conditioning.js
// into a vm context and proves:
//  (a) getSession builds for all 8 weeks x 4 days;
//  (b) every lifting day ENDS with the day's two rotational/core finishers,
//      in the design's order, at 2 sets — and 1 set in the unload week;
//  (c) week 8 Day 3 is benchmark day (goblet reps, hip-thrust top set,
//      side-plank hold, in that order, before the finishers) and week 8
//      Day 4 carries the 15-minute treadmill test;
//  (d) Day 4's walk scales by week (20 min steady in week 1, the 24 min
//      intervals variant in week 3, 30 min steady in week 7);
//  (e) no impact work anywhere she can reach: every exercise name/detail
//      her module produces and every alternative offered for her lifting
//      days is free of jumping/hopping/burpee/skipping terms (word-
//      boundary match — her mandated "cable chop" finishers are rotation
//      work, not impact, and must not trip the scan);
//  (f) every exercise id on her days 0-2 (benchmarks exempt, the same
//      rule as Jason's) has >= 3 alternatives, each resolving through
//      swapChoices with the slot's sets, cap and unit intact;
//  (g) her phases resolve for all 8 weeks with the design's styles
//      (tempo Foundation, strength Build/Peak, unloading week 8);
//  (h) her Conditioning tab branch serves treadmill plans, keeps the
//      recent-hard-effort recovery override on her own recovery set,
//      returns recovery plans in the unload week, and adds the
//      lifting-day caution only on Mon/Wed/Fri;
//  (i) journalExercises resurrects an off-day exercise from her archived
//      list when a record holds sets for it.
//
// Run: node megan-program.check.mjs   (exit code 0 = all checks passed)
import { readFileSync } from "node:fs";
import vm from "node:vm";

const webDir = new URL("../production-source/web/", import.meta.url);
const program = readFileSync(new URL("program-megan.js", webDir), "utf8");
const swapsSource = readFileSync(new URL("swaps.js", webDir), "utf8");
const conditioningSource = readFileSync(new URL("conditioning.js", webDir), "utf8");

const testBody = `
globalThis.__out = (() => {
  const failures = [];
  const notes = [];
  const check = (ok, message) => { if (!ok) failures.push(message); };
  const session = (w, d) => getSession(w, d, {sets: {}});
  const ids = s => s.exercises.map(e => e.id);
  const impact = /\\b(jump|jumps|jumped|jumping|hop|hops|hopped|hopping|burpee|burpees|skip|skips|skipped|skipping)\\b/i;

  // (a) all 32 sessions build
  for (let w = 0; w < 8; w++) for (let d = 0; d < 4; d++) {
    const s = session(w, d);
    check(s.exercises.length >= 4, "(a) week " + (w + 1) + " day " + (d + 1) + " has too few exercises");
    check(typeof s.duration === "number" && s.duration >= 30 && s.duration <= 50,
      "(a) week " + (w + 1) + " day " + (d + 1) + " duration out of range: " + s.duration);
  }

  // (b) finishers close every lifting day, in order
  const finishers = {0: ["cable-chop", "dead-bug"], 1: ["cable-rotation", "pallof"], 2: ["cable-lift", "rotation-reach"]};
  for (let w = 0; w < 8; w++) for (let d = 0; d < 3; d++) {
    const s = session(w, d);
    const tail = ids(s).slice(-2);
    check(JSON.stringify(tail) === JSON.stringify(finishers[d]),
      "(b) week " + (w + 1) + " day " + (d + 1) + " should end with " + finishers[d].join(" + ") + ", got " + ids(s).join(","));
    const want = w === 7 ? 1 : 2;
    for (const e of s.exercises.slice(-2))
      check(e.sets === want, "(b) week " + (w + 1) + " day " + (d + 1) + " finisher " + e.id + " should be " + want + " set(s), got " + e.sets);
  }
  notes.push("finishers verified on all 24 lifting days");

  // (c) benchmark day + treadmill test
  const bench = session(7, 2);
  check(JSON.stringify(ids(bench).slice(0, 3)) === JSON.stringify(["benchmark-goblet", "benchmark-thrust", "benchmark-plank"]),
    "(c) week 8 day 3 should open with the three benchmarks, got " + ids(bench).join(","));
  const test4 = session(7, 3);
  const treadmillTest = test4.exercises.find(e => e.id === "treadmill-test");
  check(treadmillTest && treadmillTest.target === 15 && treadmillTest.unit === "min",
    "(c) week 8 day 4 should carry the 15-minute treadmill test");

  // (d) day-4 walk scaling
  const walk = w => session(w, 3).exercises[0];
  check(walk(0).id === "treadmill-walk" && walk(0).target === 20 && /steady/.test(walk(0).name),
    "(d) week 1 day 4 should be a 20 min steady walk");
  check(walk(2).target === 24 && /intervals/.test(walk(2).name),
    "(d) week 3 day 4 should be the 24 min intervals walk");
  check(walk(6).target === 30 && /steady/.test(walk(6).name),
    "(d) week 7 day 4 should be a 30 min steady walk");

  // (e) no impact work in anything she is prescribed or offered
  for (let w = 0; w < 8; w++) for (let d = 0; d < 4; d++)
    for (const e of session(w, d).exercises) {
      check(!impact.test(e.name), "(e) impact term in exercise name: " + e.name);
      check(!impact.test(e.detail), "(e) impact term in detail of " + e.id + ": " + e.detail);
    }
  const liftIds = new Set();
  for (let w = 0; w < 8; w++) for (let d = 0; d < 3; d++)
    for (const e of session(w, d).exercises) liftIds.add(e.id);
  for (const id of ["benchmark-goblet", "benchmark-thrust", "benchmark-plank"]) liftIds.delete(id);
  for (const id of liftIds) for (const option of swaps[id] ?? []) {
    check(!impact.test(option.name), "(e) impact term in alternative name for " + id + ": " + option.name);
    check(!impact.test(option.note), "(e) impact term in alternative note for " + id + ": " + option.note);
  }
  notes.push("impact scan clean across sessions and alternatives");

  // (f) swaps coverage + faithful resolution
  for (const id of [...liftIds].sort())
    check((swaps[id] ?? []).length >= 3, "(f) " + id + " has fewer than 3 alternatives: " + (swaps[id] ?? []).length);
  for (const w of [0, 3, 6]) for (let d = 0; d < 3; d++)
    for (const e of session(w, d).exercises) {
      if (!liftIds.has(e.id)) continue;
      const choices = swapChoices(e);
      check(choices.length >= 3, "(f) " + e.id + " resolves fewer than 3 choices in week " + (w + 1));
      for (const c of choices)
        check(c.sets === e.sets && c.cap === e.cap && c.unit === e.unit && c.detail.length > 0,
          "(f) substitute for " + e.id + " lost the slot's sets/cap/unit or detail in week " + (w + 1));
    }
  notes.push("all " + liftIds.size + " lifting-day ids covered: " + [...liftIds].sort().join(", "));

  // (g) phases/styles
  const styles = [];
  for (let w = 0; w < 8; w++) {
    const phase = phases.find(p => w >= p.start && w < p.end);
    styles.push(phase ? phase.style : null);
  }
  check(JSON.stringify(styles) === JSON.stringify(["tempo","tempo","tempo","strength","strength","strength","strength","unloading"]),
    "(g) phase styles wrong: " + styles.join(","));
  check(programMeta.program === "megan" && programMeta.version === "v11", "(g) programMeta wrong");
  check(unloadWeek === 7 && isPowerWeek(3) === false && legacyUnload(0, {sets: {}}) === false,
    "(g) stubs wrong: unloadWeek/isPowerWeek/legacyUnload");

  // (h) conditioning tab branch
  const monday = "2026-01-05", tuesday = "2026-01-06";
  const calm = choicesFor(monday, 0, {});
  check(calm.plans[0][0] === "Treadmill walk · steady", "(h) week 1 tab should lead with the steady walk, got " + calm.plans[0][0]);
  check(/Lifting day/.test(calm.reason), "(h) Monday should gain the lifting-day caution");
  const tue = choicesFor(tuesday, 0, {});
  check(!/Lifting day/.test(tue.reason), "(h) Tuesday should not gain the lifting-day caution");
  check(!/bike|run/i.test(calm.plans.map(p => p[0]).join(" ")), "(h) tab plans must be treadmill plans, not bike/run");
  const hard = choicesFor(monday, 0, {"2026-01-04": {finished: "2026-01-04T15:00:00.000Z", rpe: "7"}});
  check(hard.plans.every(p => meganRecoveryPlans.some(r => r[0] === p[0])),
    "(h) a hard recent effort should force her recovery set, got " + hard.plans.map(p => p[0]).join(", "));
  const unload = choicesFor(monday, 7, {});
  check(unload.plans[0][0] === "Recovery walk", "(h) unload week tab should lead with the recovery walk");

  // (i) archived resurrection through journalExercises
  const record = {sets: {farmer: {0: {load: "25", value: "60", done: true}}}};
  const rendered = journalExercises(0, 0, record);
  check(rendered.some(e => e.id === "farmer"), "(i) an off-day logged exercise should render from the archived list");

  return {failures, notes};
})();`;

const context = vm.createContext({});
vm.runInContext(program + "\n" + swapsSource + "\n" + conditioningSource + "\n" + testBody, context);
const { failures, notes } = context.__out;
for (const note of notes) console.log("  " + note);
if (failures.length) {
  for (const failure of failures) console.log("FAIL  " + failure);
  console.log(`\n${failures.length} megan-program checks FAILED`);
  process.exit(1);
}
console.log("PASS  megan program: 32 sessions build, finishers close every lifting day, week 8 benchmarks + treadmill test, no impact work anywhere, full swaps coverage, phases resolve, treadmill conditioning branch with overrides intact.");

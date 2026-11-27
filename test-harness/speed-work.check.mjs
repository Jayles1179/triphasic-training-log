// Speed-work checks for the Triphasic Training Log (v22).
//
// Loads the real web/program.js + web/swaps.js into a vm context and proves
// the concentric/speed work added to the back half (weeks 10-17):
//  (a) weeks 10-12: Monday opens with the countermovement-jump primer (3x3),
//      Wednesday opens with the medicine-ball wall throw (3x3), and Friday
//      has no kettlebell swing;
//  (b) weeks 13-15: Monday's jump primer grows to 4x3, Wednesday still opens
//      with the wall throw, and Friday carries the kettlebell swing (5x5)
//      immediately after the deadlift;
//  (c) weeks 16-17: Monday runs the full French Contrast path (primer +
//      cmj / db-jump / assisted) with the week's primer loads and a squat
//      round text naming the week's squat reps, Wednesday still opens with
//      the wall throw, and Friday has no kettlebell swing;
//  (d) week 17 Friday opens with the standing broad-jump retest;
//  (e) weeks 10-15 squat and bench details carry the "explode up" concentric
//      cue, while weeks 1-9 details are byte-identical to before (week 3 and
//      week 9 spot-asserted in full, weeks 6-7 contrast text and primer
//      loads unchanged);
//  (f) week 9 Friday is untouched: broad jump first, deadlift 4x1 at cap 6;
//  (g) week 5 Monday is untouched: practice jumps present, no standalone
//      jump primer or contrast block;
//  (h) the two new exercises (mb-throw, kb-swing) each resolve at least
//      three alternatives through the swaps catalog.
//
// Run: node speed-work.check.mjs   (exit code 0 = all checks passed)
import { readFileSync } from "node:fs";
import vm from "node:vm";

const webDir = new URL("../production-source/web/", import.meta.url);
const program = readFileSync(new URL("program.js", webDir), "utf8");
const swapsSource = readFileSync(new URL("swaps.js", webDir), "utf8");

const testBody = `
globalThis.__out = (() => {
  const failures = [];
  const notes = [];
  const check = (ok, message) => { if (!ok) failures.push(message); };
  const session = (w, d) => getSession(w, d, {sets: {}});
  const ids = s => s.exercises.map(e => e.id);
  const find = (s, id) => s.exercises.find(e => e.id === id);

  // (a) weeks 10-12 (indexes 9-11): jump primer 3x3 Monday, wall throw
  // Wednesday, no swing Friday.
  for (const w of [9, 10, 11]) {
    const mon = session(w, 0);
    check(mon.exercises[0].id === "cmj" && mon.exercises[0].sets === 3 && mon.exercises[0].target === 3,
      "(a) week " + (w + 1) + " Mon should open with cmj 3x3, got " + ids(mon).join(","));
    check(!find(mon, "squat-primer"), "(a) week " + (w + 1) + " Mon should have no squat primer");
    const wed = session(w, 1);
    check(wed.exercises[0].id === "mb-throw" && wed.exercises[0].sets === 3 && wed.exercises[0].target === 3,
      "(a) week " + (w + 1) + " Wed should open with mb-throw 3x3, got " + ids(wed).join(","));
    check(wed.exercises[0].low === 8 && wed.exercises[0].high === 14,
      "(a) week " + (w + 1) + " mb-throw loads should be 8-14 lb, got " + wed.exercises[0].low + "-" + wed.exercises[0].high);
    check(!find(session(w, 2), "kb-swing"), "(a) week " + (w + 1) + " Fri should have no kb-swing");
  }

  // (b) weeks 13-15 (indexes 12-14): jump primer 4x3, wall throw, swing
  // 5x5 immediately after the deadlift.
  for (const w of [12, 13, 14]) {
    const mon = session(w, 0);
    check(mon.exercises[0].id === "cmj" && mon.exercises[0].sets === 4 && mon.exercises[0].target === 3,
      "(b) week " + (w + 1) + " Mon should open with cmj 4x3, got " + ids(mon).join(","));
    const wed = session(w, 1);
    check(wed.exercises[0].id === "mb-throw" && wed.exercises[0].sets === 3 && wed.exercises[0].target === 3,
      "(b) week " + (w + 1) + " Wed should open with mb-throw 3x3, got " + ids(wed).join(","));
    const fri = session(w, 2);
    const list = ids(fri);
    check(find(fri, "kb-swing")?.sets === 5 && find(fri, "kb-swing")?.target === 5,
      "(b) week " + (w + 1) + " Fri kb-swing should be 5x5");
    check(list.indexOf("kb-swing") === list.indexOf("deadlift") + 1,
      "(b) week " + (w + 1) + " Fri kb-swing should sit immediately after the deadlift, got " + list.join(","));
  }

  // (c) weeks 16-17 (indexes 15-16): full French Contrast Mondays with the
  // week's primer loads and round text, wall throw Wednesday, no swing.
  const primerLoads = {15: [165, 175], 16: [175, 185]};
  const roundReps = {15: 3, 16: 2};
  for (const w of [15, 16]) {
    const mon = session(w, 0);
    check(mon.contrast === true, "(c) week " + (w + 1) + " Mon should carry the contrast flag");
    for (const id of ["squat-primer", "cmj", "db-jump", "assisted"])
      check(!!find(mon, id), "(c) week " + (w + 1) + " Mon is missing " + id + ": " + ids(mon).join(","));
    const primer = find(mon, "squat-primer");
    check(primer.low === primerLoads[w][0] && primer.high === primerLoads[w][1],
      "(c) week " + (w + 1) + " primer loads should be " + primerLoads[w].join("-") + ", got " + primer.low + "-" + primer.high);
    check(find(mon, "squat").detail.includes("with " + roundReps[w] + " squat reps"),
      "(c) week " + (w + 1) + " squat round text should name " + roundReps[w] + " reps: " + find(mon, "squat").detail);
    check(session(w, 1).exercises[0].id === "mb-throw",
      "(c) week " + (w + 1) + " Wed should open with mb-throw");
    check(!find(session(w, 2), "kb-swing"), "(c) week " + (w + 1) + " Fri should have no kb-swing");
  }

  // (d) week 17 Friday opens with the broad-jump retest.
  check(session(16, 2).exercises[0].id === "broad-jump",
    "(d) week 17 Fri should open with broad-jump, got " + ids(session(16, 2)).join(","));

  // (e) the concentric cue in weeks 10-15, and weeks 1-9 text unchanged.
  for (const w of [9, 10, 11, 12, 13, 14]) {
    check(find(session(w, 0), "squat").detail.includes("Lower under control, then explode up."),
      "(e) week " + (w + 1) + " squat detail should carry the explode-up cue: " + find(session(w, 0), "squat").detail);
    check(find(session(w, 1), "bench").detail.includes("Lower under control, then explode up."),
      "(e) week " + (w + 1) + " bench detail should carry the explode-up cue: " + find(session(w, 1), "bench").detail);
  }
  check(find(session(2, 0), "squat").detail === "Lower for about 2 sec, pause 3 sec, then drive up. RPE cap 7. Rest 3–4 min.",
    "(e) week 3 squat detail changed: " + find(session(2, 0), "squat").detail);
  check(find(session(2, 1), "bench").detail === "Lower for about 2 sec, pause 3 sec, then drive up. RPE cap 7. Rest 3–4 min.",
    "(e) week 3 bench detail changed: " + find(session(2, 1), "bench").detail);
  check(find(session(8, 0), "squat").detail === "Lower under control and drive up smoothly. RPE cap 6. Rest 2–3 min.",
    "(e) week 9 squat detail changed: " + find(session(8, 0), "squat").detail);
  for (const w of [5, 6]) {
    check(find(session(w, 0), "squat").detail.includes("with 2 squat reps"),
      "(e) week " + (w + 1) + " contrast round text should still name 2 reps");
    const primer = find(session(w, 0), "squat-primer");
    const want = w === 5 ? [195, 205] : [205, 215];
    check(primer.low === want[0] && primer.high === want[1],
      "(e) week " + (w + 1) + " primer loads changed: " + primer.low + "-" + primer.high);
  }

  // (f) week 9 Friday untouched.
  const w9fri = session(8, 2);
  check(w9fri.exercises[0].id === "broad-jump", "(f) week 9 Fri should open with broad-jump");
  const w9dead = find(w9fri, "deadlift");
  check(w9dead.sets === 4 && w9dead.target === 1 && w9dead.cap === 6,
    "(f) week 9 deadlift should be 4x1 cap 6, got " + w9dead.sets + "x" + w9dead.target + " cap " + w9dead.cap);

  // (g) week 5 Monday untouched: practice jumps, no primer/contrast block.
  const w5mon = session(4, 0);
  for (const id of ["p-cmj", "p-db", "p-pogos"])
    check(!!find(w5mon, id), "(g) week 5 Mon is missing practice drill " + id);
  check(!find(w5mon, "cmj") && !find(w5mon, "squat-primer"),
    "(g) week 5 Mon should have no standalone cmj or squat primer: " + ids(w5mon).join(","));

  // (h) the new exercises resolve >= 3 alternatives each.
  const throwSlot = session(12, 1).exercises[0];
  check(swapChoices(throwSlot).length >= 3,
    "(h) mb-throw resolves only " + swapChoices(throwSlot).length + " alternatives");
  const swingSlot = find(session(12, 2), "kb-swing");
  check(swapChoices(swingSlot).length >= 3,
    "(h) kb-swing resolves only " + swapChoices(swingSlot).length + " alternatives");
  notes.push("mb-throw alternatives: " + swapChoices(throwSlot).map(o => o.name).join(" | "));
  notes.push("kb-swing alternatives: " + swapChoices(swingSlot).map(o => o.name).join(" | "));

  return {failures, notes};
})();`;

const sandbox = { console };
vm.createContext(sandbox);
vm.runInContext("let state = {week: 0, day: 0, sessions: {}};", sandbox);
vm.runInContext(program + "\n" + swapsSource + "\n" + testBody, sandbox);

const { failures, notes } = sandbox.__out;
for (const note of notes) console.log("  " + note);
if (failures.length) {
  for (const failure of failures) console.error("FAIL  " + failure);
  process.exit(1);
}
console.log("PASS  speed work: jump primers weeks 10-15, wall throw weeks 10-17, swings weeks 13-15, contrast weeks 16-17, week 17 retest, weeks 1-9 text unchanged, new exercises fully swappable.");

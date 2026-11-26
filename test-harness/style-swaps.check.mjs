// Style-matched swap ordering checks for the Triphasic Training Log.
//
// Loads the real web/program.js + web/swaps.js into a vm context and proves:
//  (a) the top inline alternative for a lift differs between a tempo-phase
//      week and a power-phase week, in the expected direction (heavy,
//      controllable variations lead on tempo days; light, fast variations
//      lead on power days), and a strength week keeps the authored order;
//  (b) for every exercise in the catalog, the option logKeys returned by
//      swapChoices are exactly the catalog's keys under every style —
//      no alternative lost, renamed or duplicated by the ranking;
//  (c) the displayed list (first 3, plus the selected swap) still contains
//      a selected swap even when the style ranking puts it last.
//
// Run: node style-swaps.check.mjs   (exit code 0 = all checks passed)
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
  const slug = name => name.toLowerCase().replace(/[^a-z0-9]+/g, "-");

  // (b) logKey sets are identical to the catalog under every style.
  for (const [id, options] of Object.entries(swaps)) {
    const expected = options.map(o => id + ":" + slug(o.name)).sort();
    const exercise = {id, name: id, detail: "", sets: 3, target: 3, cap: 8, weighted: true, low: 100};
    for (const style of [undefined, "tempo", "power", "strength", "unloading"]) {
      const got = swapChoices(exercise, style).map(o => o.logKey).sort();
      check(JSON.stringify(got) === JSON.stringify(expected),
        "(b) " + id + " style=" + style + ": logKeys changed");
    }
  }

  // (a) inline order (first 3, as the workout page shows) by week style.
  const inlineTop = (week, day, id) => {
    state.week = week; state.day = day;
    const original = getSession(week, day, {sets: {}}).exercises.find(e => e.id === id);
    return swapChoices(original, sessionStyle()).slice(0, 3).map(o => o.name);
  };
  const squatTempo = inlineTop(0, 0, "squat");      // Week 1 · Tempo Strength
  const squatPower = inlineTop(15, 0, "squat");     // Week 16 · Power
  const squatStrength = inlineTop(12, 0, "squat");  // Week 13 · Strength
  notes.push("squat tempo week:   " + squatTempo.join(" | "));
  notes.push("squat power week:   " + squatPower.join(" | "));
  notes.push("squat strength week:" + squatStrength.join(" | "));
  check(squatTempo[0] === "Safety squat bar squat", "(a) tempo squat should lead with the safety-bar squat");
  check(squatPower[0] === "Goblet squat", "(a) power squat should lead with the goblet squat");
  check(squatTempo[0] !== squatPower[0], "(a) squat top alternative must differ tempo vs power");
  check(JSON.stringify(squatStrength) === JSON.stringify(["Safety squat bar squat", "Barbell front squat", "Goblet squat"]),
    "(a) strength week should keep the authored squat order");

  const deadTempo = inlineTop(0, 2, "deadlift");
  const deadPower = inlineTop(15, 2, "deadlift");
  notes.push("deadlift tempo week:" + deadTempo.join(" | "));
  notes.push("deadlift power week:" + deadPower.join(" | "));
  check(deadTempo[0] === "Barbell block pull", "(a) tempo deadlift should lead with a heavy variation");
  check(deadPower[0] === "Dumbbell deadlift", "(a) power deadlift should lead with the light dumbbell variation");

  const benchTempo = inlineTop(0, 1, "bench");
  const benchPower = inlineTop(15, 1, "bench");
  notes.push("bench tempo week:   " + benchTempo.join(" | "));
  notes.push("bench power week:   " + benchPower.join(" | "));
  check(benchTempo[0] === "Dumbbell floor press", "(a) tempo bench should lead with the paused floor press");
  check(benchPower[0] === "Push-up", "(a) power bench should lead with the push-up");

  // (c) a selected swap ranked last still appears in the displayed list.
  const displayedWith = (week, day, id, activeKey) => {
    state.week = week; state.day = day;
    const original = getSession(week, day, {sets: {}}).exercises.find(e => e.id === id);
    return swapChoices(original, sessionStyle())
      .filter((option, index) => index < 3 || option.logKey === activeKey)
      .map(o => o.logKey);
  };
  check(displayedWith(15, 2, "deadlift", "deadlift:barbell-romanian-deadlift")
      .includes("deadlift:barbell-romanian-deadlift"),
    "(c) selected deadlift swap ranked last on a power day would be hidden");
  check(displayedWith(15, 0, "squat", "squat:barbell-front-squat")
      .includes("squat:barbell-front-squat"),
    "(c) selected squat swap ranked last on a power day would be hidden");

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
console.log("PASS  style-swap ordering: tempo/power tops differ as expected, strength weeks keep authored order, all catalog logKeys preserved under every style, selected swap stays visible.");

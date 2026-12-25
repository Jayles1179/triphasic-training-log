// 8-week cycles (2026-12-13, queue task 50): loads every real template with
// the shared scripts and cycles.js in a vm and checks that all 48 weeks
// build, Forged runs Triphasic 8, days started under the old plan keep it,
// accessories pivot from cycle 2 (main lifts and Foundry stay, never a harder
// implement), weights progress across cycles, unload weeks repeat each
// cycle, labels read "Cycle N · Week K", and the server accepts weeks 1-48.
// Run from the repo root:  node test-harness/cycles.check.mjs
import { readFileSync } from "node:fs";
import vm from "node:vm";

const WEB = new URL("../production-source/web/", import.meta.url).pathname;
const WORKER = new URL("../production-source/worker/index.mjs", import.meta.url).pathname;
let failed = 0;
function check(name, condition, detail = "") {
  if (!condition) failed++;
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}
function load(program) {
  const storage = new Map();
  const context = vm.createContext({
    console, structuredClone, Date, Math, JSON, Intl,
    localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)), removeItem: k => storage.delete(k) }
  });
  context.globalThis = context; context.window = context;
  const source = [program, "engine.js", "conditioning.js", "swaps.js", "progression.js", "cycles.js", "unload.js"]
    .map(name => readFileSync(WEB + name, "utf8")).join("\n;\n");
  vm.runInContext(source + `
;globalThis.__c = { getSession, journalExercises, recommendLift, days, weeks, swapChoices,
  cgaBaseWeek, cgaWeekLabel, cgaPhaseFor, cgaCyclePhases, cgaVisibleCycles, cgaIsUnloadWeek, cgaLegacyRecord,
  deploy: typeof rpeDeployPlan === "function" ? rpeDeployPlan : null,
  conditioning: typeof recommendedConditioning === "function" ? recommendedConditioning : null };`, context, { filename: program });
  return context.__c;
}
const fresh = () => ({ sets: {}, note: "", band: "mid", cycleVersion: 1 });
const finished = (rows) => ({ sets: rows, note: "", band: "mid", cycleVersion: 1, finished: "2026-12-01T12:00:00.000Z" });
const programs = ["program.js", "program-megan.js", "program-rpe.js", "program-athlete.js", "program-conjugate.js",
  "program-functional.js", "program-essentials.js", "program-furnace.js", "program-alloy.js", "program-ignition.js", "program-cobalt.js", "program-vise.js"];

// 1. Every template builds all 48 weeks, with history piling up.
for (const program of programs) {
  const c = load(program);
  const sessions = {};
  let ok = 0, errors = [];
  for (let week = 0; week < 48; week++) for (let day = 0; day < c.days.length; day++) {
    try {
      const session = c.getSession(week, day, fresh());
      c.journalExercises(week, day, fresh());
      for (const exercise of session.exercises.slice(0, 4)) c.recommendLift(sessions, week, day, exercise);
      if (c.deploy) c.deploy(week, day, fresh());
      const rows = {};
      for (const exercise of session.exercises) if (exercise.weighted) rows[exercise.logKey ?? exercise.id] = [{ load: 100, value: 5, rpe: 7, done: true }];
      sessions[`${week}-${day}`] = finished(rows);
      ok++;
    } catch (error) { errors.push(`week ${week + 1} day ${day + 1}: ${error.message}`); }
  }
  check(`${program}: all 48 weeks build, log and suggest weights`, errors.length === 0, errors.length ? errors.slice(0, 2).join(" | ") : `${ok} days`);
}

// 2. Forged runs Triphasic 8.
{
  const c = load("program.js");
  const phases = [0, 1, 2, 3, 4, 5, 6, 7].map(week => c.weeks[c.cgaBaseWeek(week)].phase);
  check("Forged cycle: eccentric, eccentric, isometric, isometric, concentric, power, power realization, unload + retest",
    JSON.stringify(phases) === JSON.stringify(["Eccentric", "Eccentric", "Isometric", "Isometric", "Concentric", "Power", "Power realization", "Unload + retest"]),
    phases.join(", "));
  check("Forged cycle 2 repeats the same order", [8, 9, 10, 11, 12, 13, 14, 15].every((week, k) => c.weeks[c.cgaBaseWeek(week)].phase === phases[k]));
  check("Forged picker phases: Tempo Strength 1–2, Strength Capacity 3–4, Explosive Power 5–7, Unload + retest 8",
    JSON.stringify(c.cgaCyclePhases().map(p => [p.name, p.start, p.end])) ===
    JSON.stringify([["Tempo Strength", 0, 2], ["Strength Capacity", 2, 4], ["Explosive Power", 4, 7], ["Unload + retest", 7, 8]]),
    JSON.stringify(c.cgaCyclePhases().map(p => [p.name, p.start, p.end])));
  // Days started under the old plan keep it; new days follow the cycle.
  const old = { sets: { squat: { 0: { load: 200, value: 8, rpe: 7, done: true } } }, note: "", finished: "2026-11-20T12:00:00.000Z" };
  check("a Forged week-10 day finished under the old 17-week plan still shows the old week (Hypertrophy)",
    c.cgaLegacyRecord(9, old) && c.weeks[c.cgaBaseWeek(9, old)].phase === "Hypertrophy");
  check("an untouched Forged week-10 day is cycle 2, week 2 (Eccentric)", c.weeks[c.cgaBaseWeek(9, fresh())].phase === "Eccentric");
  check("old-plan days skip the cycle pivot and unload changes",
    JSON.stringify(c.getSession(11, 0, old).exercises.map(e => [e.id, e.sets, e.plannedSwap ?? null])) ===
    JSON.stringify(c.getSession(11, 0, old).exercises.map(e => [e.id, e.sets, e.plannedSwap ?? null])) &&
    !c.getSession(9, 0, old).exercises.some(e => e.cyclePivot || e.unload));
}

// 3. The pivot.
{
  const c = load("program.js");
  const cycle1 = c.getSession(0, 0, fresh()).exercises;
  const cycle2 = c.getSession(8, 0, fresh()).exercises;
  const cycle3 = c.getSession(16, 0, fresh()).exercises;
  check("cycle 1: no pivot", !cycle1.some(e => e.cyclePivot));
  const pivoted = cycle2.filter(e => e.cyclePivot);
  check("cycle 2: Forged accessories start as a listed alternative", pivoted.length >= 3 &&
    pivoted.every(e => c.swapChoices(e).some(o => o.logKey === e.plannedSwap)), pivoted.map(e => `${e.name}→${e.cyclePivot}`).join("; "));
  check("cycle 2: main lifts and jumps stay", ["squat", "broad-jump"].every(id => !cycle2.find(e => e.id === id)?.cyclePivot));
  check("cycle 3 rotates to a different alternative where there is one",
    cycle3.filter(e => e.cyclePivot).some(e => e.cyclePivot !== cycle2.find(x => x.id === e.id)?.cyclePivot));
  for (const program of programs.filter(p => p !== "program-furnace.js")) {
    const t = load(program);
    let upgrades = [];
    for (const cycle of [1, 2, 3]) for (let day = 0; day < Math.min(4, t.days.length); day++) {
      for (const e of t.getSession(cycle * 8, day, fresh()).exercises) {
        if (e.cyclePivot && ((/barbell/i.test(e.cyclePivot) && !/barbell/i.test(e.name)) || /\b(clean|snatch|jerk)\b/i.test(e.cyclePivot))) upgrades.push(`${e.name}→${e.cyclePivot}`);
      }
    }
    check(`${program}: a new cycle never swaps in a barbell or Olympic lift`, upgrades.length === 0, upgrades.join("; "));
  }
  const foundry = load("program-essentials.js");
  check("Foundry (beginners) keeps its four lifts every cycle",
    [8, 16, 24].every(week => !foundry.getSession(week, 0, fresh()).exercises.some(e => e.cyclePivot)));
  const functional = load("program-functional.js");
  const fp = functional.getSession(8, 0, fresh()).exercises;
  check("Functional keeps its paired strength lifts and power drills; trunk and carry pivot",
    ["fp-split", "fp-dbbench", "fp-slrdl", "fp-row", "fp-jump", "fp-march"].every(id => !fp.find(e => e.id === id)?.cyclePivot) &&
    fp.some(e => e.cyclePivot), fp.filter(e => e.cyclePivot).map(e => e.name).join(", "));
}

// 4. Weights progress across cycles.
{
  const c = load("program.js");
  const squat = c.getSession(0, 0, fresh()).exercises.find(e => e.id === "squat");
  const history = { "6-0": finished({ squat: { 0: { load: 245, value: 3, rpe: 7, done: true }, 1: { load: 245, value: 3, rpe: 7, done: true } } }) };
  const cycle2week2 = c.recommendLift(history, 9, 0, squat);
  check("Forged cycle 2 picks up from cycle 1's working weight", cycle2week2 && cycle2week2.attempted === 245, JSON.stringify(cycle2week2));
  const megan = load("program-megan.js");
  const goblet = megan.getSession(8, 0, fresh()).exercises.find(e => e.id === "goblet-squat");
  const meganHistory = { "6-0": finished({ "goblet-squat": { 0: { load: 40, value: goblet.target, rpe: 6, done: true },
    1: { load: 40, value: goblet.target, rpe: 6, done: true }, 2: { load: 40, value: goblet.target, rpe: 6, done: true } } }) };
  const pickCycle2 = megan.recommendLift(meganHistory, 8, 0, goblet);
  check("Megan cycle 2 week 1 picks up from cycle 1's goblet squat weight (her own rules then set the start)",
    pickCycle2?.attempted === 40 && pickCycle2.week === 7 && pickCycle2.weight > 0, JSON.stringify(pickCycle2));
}

// 5. Unload weeks, labels, visible cycles.
{
  const c = load("program-athlete.js");
  check("unload weeks repeat in every cycle (weeks 12 and 16 = cycle 2 weeks 4 and 8)", c.cgaIsUnloadWeek(11) && c.cgaIsUnloadWeek(15) && !c.cgaIsUnloadWeek(8));
  check("labels: week 4 is 'Week 4', week 9 is 'Cycle 2 · Week 1'", c.cgaWeekLabel(3) === "Week 4" && c.cgaWeekLabel(8) === "Cycle 2 · Week 1");
  check("a new member sees one cycle", JSON.stringify(c.cgaVisibleCycles({}, 0)) === "[0]");
  check("finishing a day in week 8 opens cycle 2", JSON.stringify(c.cgaVisibleCycles({ "7-0": finished({}) }, 7)) === "[0,1]");
  check("cycles never go past 6", c.cgaVisibleCycles({ "47-0": finished({}) }, 47).length === 6);
}

// 6. The server accepts weeks 1-48 and nothing past it.
{
  const source = readFileSync(WORKER, "utf8");
  const sessionKeys = new RegExp(source.match(/const sessionKeys = \/(.+?)\/;/)[1]);
  check("server accepts day keys for weeks 1-48", ["0-0", "8-0", "16-4", "47-4"].every(key => sessionKeys.test(key)));
  check("server rejects week 49 and day 6", !sessionKeys.test("48-0") && !sessionKeys.test("10-5"));
  check("server accepts a saved week of up to 47", /Number\(value\) < 48/.test(source));
}

console.log(failed ? `${failed} check(s) failed` : "All cycle checks passed");
process.exit(failed ? 1 : 0);

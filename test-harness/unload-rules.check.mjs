// Shared unload rules (2026-12-13, queue task 49): loads each real
// template with swaps.js, progression.js and unload.js in a vm and checks
// the rules on every template — which weeks unload, half the sets,
// planned easier barbell swaps, benchmarks untouched, 75% starting loads,
// unload weeks kept out of later progression, built-in unload weeks not
// halved again, and FURNACE running its LOW level.
// Run from the repo root:  node test-harness/unload-rules.check.mjs
import { readFileSync } from "node:fs";
import vm from "node:vm";

const WEB = new URL("../production-source/web/", import.meta.url).pathname;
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
;globalThis.__u = { getSession, recommendLift, cgaTemplateGetSession, cgaIsUnloadWeek, cgaUnloadWeekList,
  weeks, swapChoices, programName: cgaProgramName() };`, context, { filename: program });
  return context.__u;
}
const finishedWith = (logKey, load, sets = 3) => ({
  finished: "2026-12-01T12:00:00.000Z", note: "",
  sets: { [logKey]: Object.fromEntries(Array.from({ length: sets }, (_, i) => [i, { load, value: 5, rpe: 7, done: true }])) }
});

// Since the 8-week cycles (task 50): weeks 4 and 8 of every cycle, all templates.
const CYCLE_UNLOADS = [3, 7, 11, 15, 19, 23, 27, 31, 35, 39, 43, 47];
const templates = {
  "program.js": { name: "triphasic", weeks: 17, unload: CYCLE_UNLOADS },
  "program-megan.js": { name: "megan", weeks: 8, unload: CYCLE_UNLOADS },
  "program-rpe.js": { name: "rpe", weeks: 16, unload: CYCLE_UNLOADS },
  "program-athlete.js": { name: "athlete", weeks: 8, unload: CYCLE_UNLOADS },
  "program-conjugate.js": { name: "conjugate", weeks: 8, unload: CYCLE_UNLOADS },
  "program-functional.js": { name: "functional", weeks: 8, unload: CYCLE_UNLOADS },
  "program-essentials.js": { name: "essentials", weeks: 8, unload: CYCLE_UNLOADS },
  "program-ignition.js": { name: "ignition", weeks: 8, unload: CYCLE_UNLOADS },
  "program-alloy.js": { name: "alloy", weeks: 8, unload: CYCLE_UNLOADS },
  // COBALT's week 4 is its own "in between" bridge unload (sets kept, see
  // below); its week 8 is the full shared unload, so that is the week halved.
  "program-cobalt.js": { name: "cobalt", weeks: 8, unload: CYCLE_UNLOADS, halveWeek: 7 },
  // VISE uses the same pattern: an "in between" week-4 bridge, full week-8 unload.
  "program-vise.js": { name: "vise", weeks: 8, unload: CYCLE_UNLOADS, halveWeek: 7 },
  "program-furnace.js": { name: "furnace", weeks: 17, unload: CYCLE_UNLOADS }
};

for (const [file, expect] of Object.entries(templates)) {
  const u = load(file);
  const label = expect.name;
  check(`${label}: unload weeks are weeks 4 and 8 of every cycle (${expect.unload.slice(0, 4).map(w => w + 1).join(", ")}, …)`,
    JSON.stringify(u.cgaUnloadWeekList()) === JSON.stringify(expect.unload), JSON.stringify(u.cgaUnloadWeekList().map(w => w + 1)));
  if (label === "furnace") continue;
  // Half the sets on a normal unload week, benchmarks untouched.
  const week = expect.halveWeek ?? expect.unload[0];
  let halved = 0, kept = 0, tests = 0, testsKept = 0;
  for (let day = 0; day < 4; day++) {
    let raw, wrapped;
    try {
      raw = u.cgaTemplateGetSession(week, day, { sets: {}, band: "mid" });
      wrapped = u.getSession(week, day, { sets: {}, band: "mid" });
    } catch { continue; }
    if (!raw?.exercises) continue;
    check(`${label}: week ${week + 1} day ${day + 1} says it is an unload week`, wrapped.unload === true && /^Unload week/.test(wrapped.focus));
    raw.exercises.forEach((ex, i) => {
      const out = wrapped.exercises[i];
      const isTest = String(ex.id).includes("benchmark") || String(ex.id).startsWith("conj-test-");
      if (isTest) { tests++; if (out.sets === ex.sets && !out.plannedSwap) testsKept++; return; }
      if (Number.isFinite(ex.sets) && ex.sets > 1) {
        if (out.sets === Math.ceil(ex.sets / 2) && out.unloadFromSets === ex.sets) halved++; else kept++;
      }
    });
  }
  check(`${label}: every multi-set exercise has half the sets in week ${week + 1}`, kept === 0 && (halved > 0 || label === "essentials"),
    `${halved} halved, ${kept} not${label === "essentials" ? " (Foundry's own week-4 deload is already 1 set each)" : ""}`);
  if (tests) check(`${label}: benchmarks and tests are untouched`, tests === testsKept, `${testsKept}/${tests}`);
  // A non-unload week is unchanged.
  const normal = u.getSession(1, 0, { sets: {}, band: "mid" });
  const normalRaw = u.cgaTemplateGetSession(1, 0, { sets: {}, band: "mid" });
  check(`${label}: week 2 is unchanged`, JSON.stringify(normal) === JSON.stringify(normalRaw));
}

// Already-logged sets are never hidden.
{
  const u = load("program-athlete.js");
  let day = 0, raw, ex;
  for (; day < 4; day++) { raw = u.cgaTemplateGetSession(3, day, { sets: {}, band: "mid" }); ex = raw.exercises.find(item => item.sets >= 3); if (ex) break; }
  const logged = { sets: { [ex.id]: Object.fromEntries(Array.from({ length: ex.sets }, (_, i) => [i, { load: 100, value: 5, rpe: 7, done: true }])) }, band: "mid" };
  const wrapped = u.getSession(3, day, logged).exercises.find(item => item.id === ex.id);
  check("sets already logged in an unload week stay visible", wrapped.sets === ex.sets, `${wrapped.sets} of ${ex.sets}`);
}

// Built-in unload weeks keep their own volume (Forged's unload + retest, now
// cycle week 8, Megan week 8, and COBALT's week-4 bridge unload).
for (const [file, week] of [["program.js", 7], ["program-megan.js", 7], ["program-cobalt.js", 3], ["program-vise.js", 3]]) {
  const u = load(file);
  let same = true;
  for (let day = 0; day < 3; day++) {
    const raw = u.cgaTemplateGetSession(week, day, { sets: {} });
    const out = u.getSession(week, day, { sets: {} });
    raw.exercises.forEach((ex, i) => { if (out.exercises[i].sets !== ex.sets) same = false; });
  }
  check(`${file === "program.js" ? "Forged week 8 (its unload + retest)" : file === "program-cobalt.js" ? "COBALT week 4 (its bridge unload)" : file === "program-vise.js" ? "VISE week 4 (its bridge unload)" : "Megan week 8"} (already an unload) keeps its own set counts`, same);
}

// Heavy barbell lifts start as the easier version (planned swap).
{
  const u = load("program.js");
  const sessions = [0, 1, 2].map(day => u.getSession(3, day, { sets: {} }));
  const all = sessions.flatMap(s => s.exercises);
  const squat = all.find(ex => ex.id === "squat"), bench = all.find(ex => ex.id === "bench"), dead = all.find(ex => ex.id === "deadlift");
  check("Forged unload: back squat starts as a goblet squat", squat?.plannedSwap === "squat:goblet-squat", squat?.plannedSwap);
  check("Forged unload: bench starts as a dumbbell bench press", bench?.plannedSwap === "bench:flat-dumbbell-bench-press", bench?.plannedSwap);
  check("Forged unload: deadlift starts as a dumbbell deadlift", dead?.plannedSwap === "deadlift:dumbbell-deadlift", dead?.plannedSwap);
  const normal = [0, 1, 2].flatMap(day => u.getSession(2, day, { sets: {} }).exercises);
  check("Forged week 3: no unload swaps", !normal.some(ex => ex.unloadSwap));
}
{
  const u = load("program-conjugate.js");
  const all = [0, 1, 2, 3].flatMap(day => u.getSession(3, day, { sets: {}, band: "mid" }).exercises);
  const swapped = all.filter(ex => ex.unloadSwap);
  check("Tempered unload: heavy barbell lifts get an easier planned swap", swapped.length >= 3, swapped.map(ex => `${ex.id}→${ex.unloadSwap}`).join(", "));
  check("Tempered unload: every planned swap is a real listed alternative",
    swapped.every(ex => u.swapChoices(ex).some(option => option.logKey === ex.plannedSwap)));
  const week8 = [0, 1, 2, 3].flatMap(day => u.getSession(7, day, { sets: {}, band: "mid" }).exercises);
  const tests = week8.filter(ex => String(ex.id).startsWith("conj-test-"));
  check("Tempered week 8: the tests keep their sets and lift", tests.length > 0 && tests.every(ex => !ex.unload && !ex.plannedSwap), `${tests.length} tests`);
}

// Weights: 75% of the last working weight; unload weeks never steer progression.
{
  const u = load("program.js");
  const squat = u.cgaTemplateGetSession(0, 0, { sets: {} }).exercises.find(ex => ex.id === "squat");
  const history = { "2-0": finishedWith("squat", 225) };
  const pick = u.recommendLift(history, 3, 0, squat);
  check("unload week: the starting weight is 75% of the last working weight, rounded down to 5 lb",
    pick?.weight === 165 && pick?.direction === "Lighter (unload week)" && pick?.week === 3 && pick?.attempted === 225 && /75%/.test(pick?.reason ?? ""), JSON.stringify(pick));
  const perHand = { ...squat, id: "x-db", perHand: true };
  const pick2 = u.recommendLift({ "2-0": finishedWith("x-db", 45) }, 3, 0, perHand);
  check("unload week: a per-hand dumbbell rounds down to 2.5 lb", pick2?.weight === 32.5, JSON.stringify(pick2));
  const afterUnload = { "2-0": finishedWith("squat", 225), "3-0": finishedWith("squat", 165) };
  const week5 = u.recommendLift(afterUnload, 4, 0, squat);
  const week5WithoutUnload = u.recommendLift({ "2-0": finishedWith("squat", 225) }, 4, 0, squat);
  check("week 5 picks up from week 3's working weight, not the unload week's",
    JSON.stringify(week5) === JSON.stringify(week5WithoutUnload) && week5?.attempted === 225, JSON.stringify(week5));
  check("unload week with no history: no made-up weight", u.recommendLift({}, 3, 0, squat) === null);
}

// FURNACE: an unload week deploys the LOW level of the circuit.
{
  const u = load("program-furnace.js");
  const mid = u.cgaTemplateGetSession(3, 0, { sets: {}, band: "mid" });
  const low = u.cgaTemplateGetSession(3, 0, { sets: {}, band: "low" });
  const unload = u.getSession(3, 0, { sets: {}, band: "mid" });
  check("FURNACE unload: the circuit runs at the LOW level",
    unload.duration === low.duration && unload.duration < mid.duration && unload.unload === true && /LOW level/.test(unload.focus),
    `${unload.duration} min (mid ${mid.duration}, low ${low.duration})`);
  const normal = u.getSession(2, 0, { sets: {}, band: "mid" });
  check("FURNACE week 3 keeps the picked level", normal.duration === mid.duration);
}

console.log(failed ? `${failed} check(s) failed` : "All unload-rule checks passed");
process.exit(failed ? 1 : 0);

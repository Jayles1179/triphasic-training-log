// ALLOY (hybrid strength + engine) template checks — 2026-12-13.
// Run: node test-harness/alloy.check.mjs   (exit code 0 = all checks passed)
import { readFileSync } from "node:fs";
import vm from "node:vm";

const WEB = new URL("../production-source/web/", import.meta.url);
let failed = 0;
function check(name, condition, detail = "") {
  if (!condition) failed++;
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}
function load(files, settings) {
  const store = new Map();
  if (settings) store.set("triphasic-alloy-settings:alloy", JSON.stringify(settings));
  const context = vm.createContext({ console, localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) } });
  vm.runInContext(files.map(f => readFileSync(new URL(f, WEB), "utf8")).join("\n;\n") +
    "\n;globalThis.__a = { getSession, weeks, days, swapChoices, athEntrySlots, programMeta, rpeCheckinResult, athExerciseCatalog," +
    " unloadWeek: typeof cgaIsUnloadWeek === 'function' ? cgaIsUnloadWeek : null };", context);
  return context.__a;
}
const base = ["program-alloy.js", "swaps.js"];
const shared = ["program-alloy.js", "engine.js", "conditioning.js", "swaps.js", "progression.js", "cycles.js", "unload.js"];
const caps = { high: 8, mid: 7, low: 6 };
const a = load(base);

check("program id is alloy", a.programMeta.program === "alloy");
check("8 weeks, 4 days (3 strength + engine, 1 engine day)", a.weeks.length === 8 && a.days.length === 4);

let sessions = 0, problems = [];
for (let w = 0; w < 8; w++) for (const anchor of ["squat", "hinge", "press"]) for (const band of ["high", "mid", "low"]) {
  const s = a.getSession(w, 0, { anchor, band });
  sessions++;
  const ids = s.exercises.map(e => e.id);
  const where = `week ${w + 1} ${anchor} ${band}`;
  if (s.exercises.length < 5) problems.push(`${where}: only ${s.exercises.length} exercises`);
  if (new Set(ids).size !== ids.length) problems.push(`${where}: duplicate ids`);
  if (!s.exercises.every(e => Number.isInteger(e.sets) && e.sets > 0)) problems.push(`${where}: bad sets`);
  const capLimit = caps[band] - (w % 4 === 3 ? 1 : 0);
  if (!s.exercises.filter(e => e.weighted).every(e => e.cap <= capLimit)) problems.push(`${where}: cap over ${capLimit}`);
  if (band === "low" && !s.exercises.every(e => !e.plyo && !e.weighted)) problems.push(`${where}: LOW has jumps or loads`);
  const finisher = s.exercises.findIndex(e => e.id.startsWith("al-fin-"));
  if (band === "low" && finisher !== -1) problems.push(`${where}: LOW has a finisher`);
  if (band !== "low" && finisher !== s.exercises.length - 1) problems.push(`${where}: finisher missing or not last`);
  for (const e of s.exercises) if ((a.swapChoices(e) ?? []).length < 3) problems.push(`${where}: ${e.id} has fewer than 3 alternatives`);
}
check(`${sessions} tier sessions build: caps, LOW safety, finisher last, 3+ alternatives each`, problems.length === 0, problems.slice(0, 3).join(" | "));

const high = a.getSession(0, 0, { anchor: "squat", band: "high" }).exercises;
check("power comes first, then the main lift (concurrent-training order)", high[0].group === "P" && high[1].id === "al-squat");
check("main-lift sets and reps build across the cycle (3×8 → 5×3)",
  JSON.stringify([0, 6].map(w => { const e = a.getSession(w, 0, { anchor: "squat", band: "high" }).exercises[1]; return [e.sets, e.target]; })) === "[[3,8],[5,3]]");
check("finisher grows 8 → 14 min across the cycle on HIGH",
  a.getSession(0, 0, { anchor: "hinge", band: "high" }).exercises.at(-1).target === 8 &&
  a.getSession(6, 0, { anchor: "hinge", band: "high" }).exercises.at(-1).target === 14);
check("MID finisher is 6 minutes", a.getSession(5, 0, { anchor: "press", band: "mid" }).exercises.at(-1).target === 6);
check("pain removes the flagged slot", a.getSession(0, 0, { anchor: "squat", band: "high", adaptations: [{ slot: "squat", step: 4, kind: "pain" }] })
  .exercises.every(e => !a.athEntrySlots(e, "main").includes("squat")));
check("HIGH engine day is the Norwegian 4×4", /4×4/.test(a.getSession(0, 3, { band: "high" }).exercises[0].name));
check("unload weeks never run the 4×4", !/4×4/.test(a.getSession(3, 3, { band: "high" }).exercises[0].name) && !/4×4/.test(a.getSession(7, 3, { band: "high" }).exercises[0].name));
check("check-in score works (strong day → HIGH)", a.rpeCheckinResult({ workdayRpe: 2, energy: 9, soreness: 2 }, "intermediate").band === "high");

const novice = load(base, { experience: "novice", gear: {}, conditioningModality: "rower" });
const nov = novice.getSession(0, 0, { anchor: "squat", band: "high" }).exercises;
check("novices get dumbbell main lifts and no jumps", nov.some(e => e.id === "al-goblet") && !nov.some(e => e.plyo));
check("rower modality gives the rower 4×4", /rower/.test(novice.getSession(0, 3, { band: "high" }).exercises[0].name));

// Shared rules: unload weeks 4 and 8, easier barbell versions, pivot each new cycle.
const s = load(shared);
check("unload weeks are 4 and 8 of every cycle", [3, 7, 11, 15].every(w => s.unloadWeek(w)) && !s.unloadWeek(4));
const unload = s.getSession(3, 0, { anchor: "squat", band: "high", sets: {}, cycleVersion: 1 }).exercises.find(e => e.id === "al-squat");
check("unload week: back squat starts as a goblet squat with half the sets", unload?.unloadSwap === "Goblet squat" && unload.sets <= 2, JSON.stringify(unload && [unload.sets, unload.unloadSwap]));
const c2 = s.getSession(8, 0, { anchor: "squat", band: "high", sets: {}, cycleVersion: 1 }).exercises;
check("cycle 2: accessories pivot, main lift and finisher stay",
  c2.some(e => e.cyclePivot) && !c2.find(e => e.id === "al-squat").cyclePivot && !c2.find(e => e.id === "al-fin-carry").cyclePivot,
  c2.filter(e => e.cyclePivot).map(e => `${e.name}→${e.cyclePivot}`).join("; "));

if (failed) { console.log(`${failed} check(s) failed`); process.exit(1); }
console.log("PASS alloy template: all checks");

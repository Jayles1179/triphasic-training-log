// COBALT (stretch-focused muscle building) template checks — 2026-12-18.
// Run: node test-harness/cobalt.check.mjs   (exit code 0 = all checks passed)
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
  if (settings) store.set("triphasic-cobalt-settings:cobalt", JSON.stringify(settings));
  const context = vm.createContext({ console, localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) } });
  vm.runInContext(files.map(f => readFileSync(new URL(f, WEB), "utf8")).join("\n;\n") +
    "\n;globalThis.__a = { getSession, weeks, days, swapChoices, athEntrySlots, programMeta, rpeCheckinResult, athExerciseCatalog," +
    " recommendLift: typeof recommendLift === 'function' ? recommendLift : rpeRecommendLift," +
    " unloadWeek: typeof cgaIsUnloadWeek === 'function' ? cgaIsUnloadWeek : null };", context);
  return context.__a;
}
const base = ["program-cobalt.js", "swaps.js"];
const shared = ["program-cobalt.js", "engine.js", "conditioning.js", "swaps.js", "progression.js", "cycles.js", "unload.js"];
const caps = { high: 8, mid: 7, low: 6 };
const fullGear = { cables: true, dipBars: true, stabilityBall: true, kettlebells: true, treadmill: true, bands: true, pullUp: true };
const a = load(base);
const pinned = readFileSync(new URL("exercise-videos.js", WEB), "utf8");
const hasDemo = name => pinned.includes(JSON.stringify(name) + ":");

check("program id is cobalt", a.programMeta.program === "cobalt");
check("8 weeks, 4 days (3 muscle sessions + 1 Zone 2 day)", a.weeks.length === 8 && a.days.length === 4);

let sessions = 0;
const problems = [];
for (const settings of [undefined, { experience: "experienced", gear: fullGear }, { experience: "novice", gear: {} }, { experience: "intermediate", gear: { cables: false } }]) {
  const t = settings ? load(base, settings) : a;
  for (let w = 0; w < 8; w++) for (const anchor of ["squat", "hinge", "press"]) for (const band of ["high", "mid", "low"]) {
    const s = t.getSession(w, 0, { anchor, band });
    sessions++;
    const ids = s.exercises.map(e => e.id);
    const where = `${settings?.experience ?? "default"} week ${w + 1} ${anchor} ${band}`;
    if (s.exercises.length < 4) problems.push(`${where}: only ${s.exercises.length} exercises`);
    if (new Set(ids).size !== ids.length) problems.push(`${where}: duplicate ids`);
    if (!s.exercises.every(e => Number.isInteger(e.sets) && e.sets > 0 && e.sets <= 3)) problems.push(`${where}: sets outside 1–3`);
    const capLimit = caps[band] - (w % 4 === 3 ? 1 : 0);
    if (!s.exercises.filter(e => e.weighted).every(e => e.cap <= capLimit)) problems.push(`${where}: cap over ${capLimit}`);
    if (band === "low" && !s.exercises.every(e => !e.weighted && !e.plyo)) problems.push(`${where}: LOW has loads or jumps`);
    for (const e of s.exercises) {
      const options = t.swapChoices(e) ?? [];
      if (options.length < 3) problems.push(`${where}: ${e.id} has fewer than 3 alternatives`);
      if (options.length && options.at(-1).weighted !== false) problems.push(`${where}: ${e.id} last alternative is not bodyweight`);
      if (!hasDemo(e.name)) problems.push(`${where}: ${e.name} has no pinned demo`);
      for (const o of options) if (!hasDemo(o.name) && o.name !== "Wall sit") problems.push(`${where}: alternative ${o.name} has no pinned demo`);
    }
  }
}
check(`${sessions} tier sessions build: ≤3 sets, caps, LOW bodyweight only, 3+ alternatives (bodyweight last), every name has a demo`,
  problems.length === 0, problems.slice(0, 3).join(" | "));

const high = a.getSession(0, 0, { anchor: "squat", band: "high" }).exercises;
check("the main lift comes first and stretch cues are on every lifting exercise",
  high[0].id === "co-squat" && high.every(e => /stretch|deep|sink|straightens|long|lowest|low|bottom/i.test(e.detail)));
check("main lift reps move 12 → 10 → 8 → 6 across the cycle",
  JSON.stringify([0, 1, 4, 6].map(w => a.getSession(w, 0, { anchor: "hinge", band: "high" }).exercises[0].target)) === "[12,10,8,6]");
// Weekly hard sets on HIGH days: legs and back outweigh chest/arms (the "mirror tax" fix).
{
  const sets = { quads: 0, hams: 0, back: 0, chest: 0 };
  const map = { "co-squat": "quads", "co-rfess": "quads", "co-goblet-deep": "quads", "co-rdl": "hams", "co-legcurl": "hams",
    "co-pullover": "back", "co-pulldown": "back", "co-cablerow": "back", "co-latpull": "back", "co-chinup": "back",
    "co-dbbench": "chest", "co-incline-db": "chest", "co-dips": "chest", "co-cgpush": "chest" };
  for (const anchor of ["squat", "hinge", "press"]) for (const e of a.getSession(1, 0, { anchor, band: "high" }).exercises) if (map[e.id]) sets[map[e.id]] += e.sets;
  check("weekly HIGH volume: 9–12 sets per major muscle, back ≥ chest", Object.values(sets).every(n => n >= 9 && n <= 12) && sets.back >= sets.chest, JSON.stringify(sets));
}
const partialsIn = w => a.getSession(w, 0, { anchor: "squat", band: "high" }).exercises.filter(e => e.lengthenedPartials).length;
check("stretched half reps: HIGH weeks 5–7 only", partialsIn(4) > 0 && partialsIn(6) > 0 && partialsIn(0) === 0 && partialsIn(3) === 0 && partialsIn(7) === 0 &&
  a.getSession(4, 0, { anchor: "squat", band: "mid" }).exercises.every(e => !e.lengthenedPartials));
check("pain removes the flagged slot", a.getSession(0, 0, { anchor: "squat", band: "high", adaptations: [{ slot: "squat", step: 4, kind: "pain" }] })
  .exercises.every(e => !a.athEntrySlots(e, "main").includes("squat")));
check("Zone 2 day: 40 min HIGH, 30 MID, 20 easy LOW",
  [["high", 40], ["mid", 30], ["low", 20]].every(([band, min]) => a.getSession(0, 3, { band }).exercises[0].target === min) &&
  /Zone 2/.test(a.getSession(0, 3, { band: "high" }).exercises[0].name) && /Easy/.test(a.getSession(0, 3, { band: "low" }).exercises[0].name));
check("check-in score works (strong day → HIGH)", a.rpeCheckinResult({ workdayRpe: 2, energy: 9, soreness: 2 }, "intermediate").band === "high");

const novice = load(base, { experience: "novice", gear: {}, conditioningModality: "rower" });
const nov = novice.getSession(4, 0, { anchor: "squat", band: "high" }).exercises;
check("novices: goblet squat main lift, 2 sets on accessories, no half reps",
  nov[0].id === "co-goblet" && nov.slice(1).every(e => e.sets <= 2) && !nov.some(e => e.lengthenedPartials));
check("novices get the dumbbell RDL", novice.getSession(0, 0, { anchor: "hinge", band: "high" }).exercises[0].id === "co-dbrdl");
check("rower modality gives the Zone 2 row", /row/.test(novice.getSession(0, 3, { band: "high" }).exercises[0].name));

// Shared rules: week 4 bridge, week 8 unload + retest, pivot.
const s = load(shared);
const rec = { anchor: "squat", band: "high", sets: {}, cycleVersion: 1 };
check("unload weeks are 4 and 8 of every cycle", [3, 7, 11, 15].every(w => s.unloadWeek(w)) && !s.unloadWeek(4));
const w4 = s.getSession(3, 0, rec).exercises;
const w4squat = w4.find(e => e.id === "co-squat");
check("week 4 bridge: sets stay at 3, cap drops to 7, back squat starts as a goblet squat",
  w4squat?.unloadSwap === "Goblet squat" && w4.every(e => !e.weighted || e.cap === 7) && w4.filter(e => e.id !== "co-calf").every(e => e.sets === 3),
  JSON.stringify(w4.map(e => [e.id, e.sets, e.cap])));
const w8 = s.getSession(7, 0, rec).exercises;
const retest = w8.find(e => e.benchmark);
check("week 8 HIGH: the main lift is a one-set retest, untouched by the unload; accessories are halved",
  retest?.id === "co-squat-benchmark" && retest.sets === 1 && !retest.unload && !retest.plannedSwap &&
  w8.filter(e => !e.benchmark).every(e => e.sets === 2), JSON.stringify(w8.map(e => [e.id, e.sets])));
check("week 8 MID/LOW days have no retest", !s.getSession(7, 0, { ...rec, band: "mid" }).exercises.some(e => e.benchmark) &&
  !s.getSession(7, 0, { ...rec, band: "low" }).exercises.some(e => e.benchmark));
{
  const history = { "0-0": { finished: "2026-12-01T12:00:00Z", anchor: "squat", band: "high", cycleVersion: 1,
    sets: { "co-squat": [{ load: 135, reps: 12, rpe: 7 }, { load: 145, reps: 12, rpe: 7 }] } } };
  const pick = s.recommendLift(history, 7, 0, retest);
  check("the retest loads the week-1 weight", pick?.weight === 145 && /week-1/.test(pick?.reason ?? ""), JSON.stringify(pick));
}
const c2 = s.getSession(8, 0, rec).exercises;
check("cycle 2: accessories rotate, the main lift stays",
  c2.some(e => e.cyclePivot) && !c2.find(e => e.id === "co-squat").cyclePivot,
  c2.filter(e => e.cyclePivot).map(e => `${e.name}→${e.cyclePivot}`).join("; "));

if (failed) { console.log(`${failed} check(s) failed`); process.exit(1); }
console.log("PASS cobalt template: all checks");

// VISE (strength + isometric holds + balance) template checks — 2026-12-25.
// Run: node test-harness/vise.check.mjs   (exit code 0 = all checks passed)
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
  if (settings) store.set("triphasic-vise-settings:vise", JSON.stringify(settings));
  const context = vm.createContext({ console, localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) } });
  vm.runInContext(files.map(f => readFileSync(new URL(f, WEB), "utf8")).join("\n;\n") +
    "\n;globalThis.__a = { getSession, weeks, days, swapChoices, athEntrySlots, programMeta, rpeCheckinResult, athExerciseCatalog," +
    " recommendLift: typeof recommendLift === 'function' ? recommendLift : rpeRecommendLift," +
    " unloadWeek: typeof cgaIsUnloadWeek === 'function' ? cgaIsUnloadWeek : null };", context);
  return context.__a;
}
const base = ["program-vise.js", "swaps.js"];
const shared = ["program-vise.js", "engine.js", "conditioning.js", "swaps.js", "progression.js", "cycles.js", "unload.js"];
const caps = { high: 8, mid: 7, low: 6 };
const fullGear = { cables: true, kettlebells: true, treadmill: true, bands: true, pullUp: true, stabilityBall: true };
const a = load(base);
const videos = readFileSync(new URL("exercise-videos.js", WEB), "utf8");
const hasDemo = name => videos.includes(JSON.stringify(name) + ":");

check("program id is vise", a.programMeta.program === "vise");
check("8 weeks, 4 days (3 lifting sessions + 1 walking day)", a.weeks.length === 8 && a.days.length === 4);

// 1. Every tier session across four equipment/experience profiles.
let sessions = 0;
const problems = [];
const profiles = [undefined, { experience: "experienced", gear: fullGear }, { experience: "novice", gear: {} }, { experience: "intermediate", gear: { cables: false } }];
for (const settings of profiles) {
  const t = settings ? load(base, settings) : a;
  for (let w = 0; w < 8; w++) for (const anchor of ["squat", "hinge", "press"]) for (const band of ["high", "mid", "low"]) {
    const s = t.getSession(w, 0, { anchor, band });
    sessions++;
    const ids = s.exercises.map(e => e.id);
    const where = `${settings?.experience ?? "default"} week ${w + 1} ${anchor} ${band}`;
    if (s.exercises.length !== 6) problems.push(`${where}: ${s.exercises.length} exercises, expected 6`);
    if (new Set(ids).size !== ids.length) problems.push(`${where}: duplicate ids`);
    if (!s.exercises.every(e => Number.isInteger(e.sets) && e.sets > 0 && e.sets <= 4)) problems.push(`${where}: sets outside 1–4`);
    const capLimit = caps[band] - (w % 4 === 3 ? 1 : 0);
    if (!s.exercises.filter(e => e.weighted).every(e => e.cap <= capLimit)) problems.push(`${where}: cap over ${capLimit}`);
    if (band === "low" && !s.exercises.every(e => !e.weighted && !e.plyo)) problems.push(`${where}: LOW has loads or jumps`);
    if (s.exercises.some(e => /undefined|NaN/.test(`${e.name} ${e.detail} ${e.target}`))) problems.push(`${where}: undefined/NaN text`);
    if (ids[0] && !/balance|stance|reach/i.test(s.exercises[0].name)) problems.push(`${where}: first exercise is not the balance primer`);
    if (ids.at(-1) !== "vi-wallsit") problems.push(`${where}: does not end with the Vise set`);
    for (const e of s.exercises) {
      const options = t.swapChoices(e) ?? [];
      if (options.length < 3) problems.push(`${where}: ${e.id} has fewer than 3 alternatives`);
      if (options.length && options.at(-1).weighted !== false) problems.push(`${where}: ${e.id} last alternative is not bodyweight`);
      if (!hasDemo(e.name)) problems.push(`${where}: ${e.name} has no demo`);
      for (const o of options) {
        if (!hasDemo(o.name)) problems.push(`${where}: alternative ${o.name} has no demo`);
        if (/undefined|NaN/.test(`${o.name} ${o.detail} ${o.target} ${o.unit}`)) problems.push(`${where}: alternative ${o.name} has undefined/NaN`);
      }
    }
  }
}
check(`${sessions} tier sessions build: balance first, Vise set last, ≤4 sets, caps, LOW bodyweight only, 3+ alternatives (bodyweight last), every name has a demo`,
  problems.length === 0, problems.slice(0, 3).join(" | "));

// 2. The Vise set: the research protocol, built up over three weeks.
const wall = (t, w, band, anchor = "squat") => t.getSession(w, 0, { anchor, band }).exercises.find(e => e.id === "vi-wallsit");
check("HIGH wall sits: 4 × 60 s, 4 × 90 s, then 4 × 2 min from week 3 on, rest 2 min",
  JSON.stringify([0, 1, 2, 4, 5, 6].map(w => [wall(a, w, "high").sets, wall(a, w, "high").target])) === "[[4,60],[4,90],[4,120],[4,120],[4,120],[4,120]]" &&
  wall(a, 2, "high").unit === "sec" && /Rest 2 min/.test(wall(a, 2, "high").detail));
check("the Vise set runs on every lifting day (squat, hinge and press anchors)",
  ["squat", "hinge", "press"].every(anchor => wall(a, 2, "high", anchor)?.target === 120));
check("MID: 3 wall sits of up to 90 s; LOW: 2 easy 45-s holds on a high seat",
  [0, 2, 6].every(w => wall(a, w, "mid").sets === 3 && wall(a, w, "mid").target <= 90) &&
  [0, 2, 6].every(w => wall(a, w, "low").sets === 2 && wall(a, w, "low").target === 45 && /high seat/.test(wall(a, w, "low").detail)));
check("every hold tells members to breathe and the wall sit carries the blood-pressure caution",
  a.getSession(2, 0, { anchor: "squat", band: "high" }).exercises.filter(e => /sec/.test(e.unit)).every(e => /never hold your breath/.test(e.detail)) &&
  /high blood pressure, check with your clinician/.test(wall(a, 2, "high").detail));
check("effort is set by the seat height: HIGH 7–8, MID 6–7, LOW about 5",
  /7–8 out of 10/.test(wall(a, 2, "high").detail) && /6–7 out of 10/.test(wall(a, 2, "mid").detail) && /about 5 out of 10/.test(wall(a, 2, "low").detail));

// 3. Main lift and pair.
const high = a.getSession(0, 0, { anchor: "squat", band: "high" }).exercises;
check("the main lift is second, a back squat with a 1-second pause, then a single-leg + pull pair with a plank",
  high[1].id === "vi-squat" && /Pause for 1 second/.test(high[1].detail) &&
  JSON.stringify(high.slice(2, 5).map(e => e.id)) === '["vi-split","vi-dbrow","vi-plank"]');
check("main lift reps move 8 → 6 → 5 across the cycle, sets 3 → 4",
  JSON.stringify([0, 2, 5].map(w => { const m = a.getSession(w, 0, { anchor: "hinge", band: "high" }).exercises[1]; return [m.sets, m.target]; })) === "[[3,8],[4,6],[4,5]]");
check("hinge day: tandem balance, barbell RDL, step-up, pulldown (cables) and a farmer carry",
  JSON.stringify(a.getSession(0, 0, { anchor: "hinge", band: "high" }).exercises.map(e => e.id)) === '["vi-tandem","vi-rdl","vi-stepup","vi-pulldown","vi-farmer","vi-wallsit"]');
check("press day: cross-body reach, barbell bench, single-leg RDL, cable row and a suitcase hold",
  JSON.stringify(a.getSession(0, 0, { anchor: "press", band: "high" }).exercises.map(e => e.id)) === '["vi-crossreach","vi-bench","vi-sldl","vi-cablerow","vi-suitcase","vi-wallsit"]');
check("from week 5 the split squat becomes rear-foot-elevated (not for novices)",
  a.getSession(4, 0, { anchor: "squat", band: "high" }).exercises.some(e => e.id === "vi-rfess"));
check("MID: one main-lift set fewer and two sets on the pair",
  (m => m[1].sets === 3 && m.slice(2, 5).every(e => e.sets === 2))(a.getSession(2, 0, { anchor: "squat", band: "mid" }).exercises));
check("LOW: supported single-leg stance, sit-to-stand, then bodyweight moves only",
  (l => l[0].id === "vi-stance" && l[1].id === "vi-sitstand" && l.every(e => !e.weighted))(a.getSession(0, 0, { anchor: "squat", band: "low" }).exercises));
check("pain removes the flagged slot", a.getSession(0, 0, { anchor: "squat", band: "high", adaptations: [{ slot: "squat", step: 4, kind: "pain" }] })
  .exercises.every(e => !a.athEntrySlots(e, "main").includes("squat")));
check("check-in score works (strong day → HIGH)", a.rpeCheckinResult({ workdayRpe: 2, energy: 9, soreness: 2 }, "intermediate").band === "high");

// 4. Walking day.
check("walking day: brisk walking intervals 35 min HIGH, steady brisk walk 30 MID, easy walk 20 LOW",
  JSON.stringify(["high", "mid", "low"].map(band => { const e = a.getSession(0, 3, { band }).exercises[0]; return [e.name, e.target]; })) ===
  '[["Brisk walking intervals",35],["Steady brisk walk",30],["Easy walk",20]]' && /5 rounds of 3 min brisk/.test(a.getSession(0, 3, { band: "high" }).exercises[0].detail));
check("unload weeks never run the intervals", [3, 7].every(w => a.getSession(w, 3, { band: "high" }).exercises[0].name === "Steady brisk walk"));
check("pain flagged on the walking day deploys a recovery check", a.getSession(0, 3, { band: "high", checkin: { fatigue: [{ area: "quads", kind: "pain" }] } }).exercises.length === 0);

// 5. Novices.
const novice = load(base, { experience: "novice", gear: { cables: false }, conditioningModality: "bike" });
const nov = novice.getSession(4, 0, { anchor: "squat", band: "high" }).exercises;
check("novices: supported balance reach, goblet squat, split squat (no RFESS), 2 sets on the pair, 3 wall sits",
  nov[0].id === "vi-slreach-sup" && nov[1].id === "vi-goblet" && nov.some(e => e.id === "vi-split") && !nov.some(e => e.id === "vi-rfess") &&
  nov.slice(2, 5).every(e => e.sets <= 2) && nov.at(-1).sets === 3, JSON.stringify(nov.map(e => [e.id, e.sets])));
check("novices get the dumbbell RDL and dumbbell bench",
  novice.getSession(0, 0, { anchor: "hinge", band: "high" }).exercises[1].id === "vi-dbrdl" &&
  novice.getSession(0, 0, { anchor: "press", band: "high" }).exercises[1].id === "vi-dbbench");
check("no cable machine: chest-supported and bent-over dumbbell rows; bike modality gives a steady ride",
  novice.getSession(0, 0, { anchor: "hinge", band: "high" }).exercises.some(e => e.id === "vi-csrow") &&
  novice.getSession(0, 0, { anchor: "press", band: "high" }).exercises.some(e => e.id === "vi-bodrow") &&
  /bike/.test(novice.getSession(0, 3, { band: "high" }).exercises[0].name));

// 6. Shared rules: week 4 bridge, week 8 unload + retest, pivot.
const s = load(shared);
const rec = { anchor: "squat", band: "high", sets: {}, cycleVersion: 1 };
check("unload weeks are 4 and 8 of every cycle", [3, 7, 11, 15].every(w => s.unloadWeek(w)) && !s.unloadWeek(4));
const raw4 = a.getSession(3, 0, rec).exercises;
const w4 = s.getSession(3, 0, rec).exercises;
check("week 4 bridge: every set stays, cap drops to 7, back squat starts as a goblet squat, the wall sits stay 4 × 2 min",
  w4.find(e => e.id === "vi-squat")?.unloadSwap === "Goblet squat" && w4.every(e => !e.weighted || e.cap === 7) &&
  w4.every((e, i) => e.sets === raw4[i].sets) && (ws => ws.sets === 4 && ws.target === 120)(w4.find(e => e.id === "vi-wallsit")),
  JSON.stringify(w4.map(e => [e.id, e.sets, e.cap])));
const raw8 = a.getSession(7, 0, rec).exercises;
const w8 = s.getSession(7, 0, rec).exercises;
const retest = w8.find(e => e.benchmark);
check("week 8 HIGH: the main lift is a one-set retest, untouched by the unload; multi-set work is halved",
  retest?.id === "vi-squat-benchmark" && retest.sets === 1 && !retest.unload && !retest.plannedSwap &&
  w8.filter(e => !e.benchmark).every(e => { const r = raw8.find(x => x.id === e.id); return r.sets < 2 || e.sets < r.sets; }),
  JSON.stringify(w8.map(e => [e.id, e.sets])));
check("week 8 MID/LOW days have no retest", !s.getSession(7, 0, { ...rec, band: "mid" }).exercises.some(e => e.benchmark) &&
  !s.getSession(7, 0, { ...rec, band: "low" }).exercises.some(e => e.benchmark));
{
  const history = { "0-0": { finished: "2026-12-01T12:00:00Z", anchor: "squat", band: "high", cycleVersion: 1,
    sets: { "vi-squat": [{ load: 135, reps: 8, rpe: 7 }, { load: 145, reps: 8, rpe: 7 }] } } };
  const pick = s.recommendLift(history, 7, 0, retest);
  check("the retest loads the week-1 weight", pick?.weight === 145 && /week-1/.test(pick?.reason ?? ""), JSON.stringify(pick));
}
const c2 = s.getSession(8, 0, rec).exercises;
check("cycle 2: accessories rotate; the main lift and the Vise set stay",
  c2.some(e => e.cyclePivot) && !c2.find(e => e.id === "vi-squat").cyclePivot && !c2.find(e => e.id === "vi-wallsit").cyclePivot,
  c2.filter(e => e.cyclePivot).map(e => `${e.name}→${e.cyclePivot}`).join("; "));
check("the history catalog knows every exercise the builders emit", (cat => ["vi-wallsit", "vi-squat-benchmark", "vi-bench-benchmark", "vi-walk-int", "vi-bike-z2", "vi-row-easy", "vi-sldl-sup", "vi-bodrow"].every(id => cat[id]))(a.athExerciseCatalog()));

if (failed) { console.log(`${failed} check(s) failed`); process.exit(1); }
console.log("PASS vise template: all checks");

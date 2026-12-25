// Coach's accessory rotation (Jason, 2026-12-18): in every template each
// accessory walks a coach-picked list every two weeks — original (weeks
// 1-2), first pick (3-4), second (5-6), third (7-8) — and each new cycle
// starts one step further on. Main lifts and conditioning never rotate.
// Every pick is a real swap choice with its own journal key and a pinned
// demo video. Days already started keep what was planned for them.
// Run from the repo root:  node test-harness/coach-rotation.check.mjs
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
  const context = vm.createContext({ console, structuredClone, Date, Math, JSON, Intl,
    localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)), removeItem: k => storage.delete(k) } });
  context.globalThis = context; context.window = context;
  const source = [program, "engine.js", "conditioning.js", "swaps.js", "progression.js", "cycles.js", "unload.js"]
    .map(name => readFileSync(WEB + name, "utf8")).join("\n;\n");
  vm.runInContext(source + `;globalThis.__c = { getSession, days, swapChoices, cgaCoachRotations, cgaTemplateName, cgaIsMainWork,
    activeExercises: typeof activeExercises === "function" ? activeExercises : null };`, context, { filename: program });
  return context.__c;
}
const videos = readFileSync(WEB + "exercise-videos.js", "utf8");
const fresh = () => ({ sets: {}, note: "", band: "mid", cycleVersion: 1 });
const nameOf = (c, e) => e.plannedSwap ? c.swapChoices(e).find(o => o.logKey === e.plannedSwap)?.name : e.name;
const programs = ["program.js", "program-megan.js", "program-rpe.js", "program-athlete.js", "program-conjugate.js",
  "program-functional.js", "program-essentials.js", "program-furnace.js", "program-alloy.js", "program-ignition.js", "program-cobalt.js", "program-vise.js", "program-tut.js"];

for (const program of programs) {
  const c = load(program);
  const coach = c.cgaCoachRotations[c.cgaTemplateName()] ?? {};
  // Every pick resolves to a swap choice and has a pinned demo.
  const bad = [];
  for (const [id, list] of Object.entries(coach)) for (const [name] of list) {
    const option = c.swapChoices({ id, name: id, detail: "", weighted: false }).find(o => o.name === name);
    if (!option) bad.push(`${id}: ${name} not a swap choice`);
    if (!videos.includes(JSON.stringify(name) + ":")) bad.push(`${name} has no pinned video`);
  }
  check(`${program}: every coach pick is a real swap choice with a pinned demo video`, bad.length === 0, bad.slice(0, 3).join("; "));
  // Main lifts and conditioning never rotate; accessories follow the list.
  const mainMoved = [], wrong = [];
  let rotated = 0;
  for (let day = 0; day < c.days.length; day++) {
    const base = c.getSession(0, day, fresh());
    for (let week = 0; week < 16; week++) {
      const session = c.getSession(week, day, fresh());
      const step = Math.floor(week / 8) + Math.floor((week % 8) / 2);
      for (const e of session.exercises) {
        if (c.cgaIsMainWork(e) || e.unit === "min" || session.conditioning) {
          if (e.cyclePivot) mainMoved.push(`week ${week + 1}: ${e.name}`);
          continue;
        }
        const list = coach[e.id];
        if (!list) continue;
        const picks = list.map(([n]) => c.swapChoices(e).find(o => o.name === n)).filter(o => o && !o.needs);
        if (picks.length !== list.length) continue; // gear-gated slot: checked in the app with that gear
        const index = step % (picks.length + 1);
        const expected = index === 0 ? e.name : picks[index - 1].name;
        if (nameOf(c, e) !== expected) wrong.push(`week ${week + 1} ${e.id}: ${nameOf(c, e)} ≠ ${expected}`);
        if (index > 0) rotated++;
      }
    }
    void base;
  }
  check(`${program}: main lifts, power work and conditioning never rotate`, mainMoved.length === 0, mainMoved.slice(0, 3).join("; "));
  check(`${program}: accessories rotate every two weeks through the coach's list, a step further each cycle`, wrong.length === 0,
    wrong.length ? wrong.slice(0, 3).join("; ") : `${rotated} rotated slot-weeks`);
}

// Forged: the example that started this — Monday's hamstring accessory.
{
  const c = load("program.js");
  const ham = week => nameOf(c, c.getSession(week, 0, fresh()).exercises.find(e => e.id === "ham-curl"));
  const seen = [0, 2, 4, 6, 8].map(ham);
  check("Forged Monday hamstring slot: ball curl → lying leg curl → single-leg DB RDL → Nordic negatives → (cycle 2) lying leg curl",
    JSON.stringify(seen) === JSON.stringify(["Stability-ball hamstring curl", "Lying leg curl", "Single-leg dumbbell Romanian deadlift", "Nordic curl negatives", "Lying leg curl"]),
    seen.join(" → "));
  const pull = [0, 2, 4, 6].map(week => nameOf(c, c.getSession(week, 2, fresh()).exercises.find(e => e.id === "pulldown")));
  check("Forged Friday pull: lat pulldown → pull-up → neutral-grip pulldown → chin-up", 
    JSON.stringify(pull) === JSON.stringify(["Cable lat pulldown", "Pull-up", "Neutral-grip pulldown", "Chin-up"]), pull.join(" → "));
  check("Forged main lifts stay the same all cycle",
    [0, 1, 2].every(day => [0, 2, 4, 6].every(week => c.getSession(week, day, fresh()).exercises
      .filter(e => ["squat", "bench", "deadlift"].includes(e.id)).every(e => !e.plannedSwap))));
  // History: a day already started under the old plan keeps the original.
  if (c.activeExercises) {
    const started = { sets: { "ham-curl": { 0: { value: 8, done: true } } }, workoutStartedAt: 1, cycleVersion: 1 };
    const slot = c.activeExercises(c.getSession(2, 0, started), started).find(e => e.id === "ham-curl");
    check("a day already started keeps the exercise it was started with", slot?.name === "Stability-ball hamstring curl", slot?.name);
  }
}

if (failed) { console.log(`${failed} check(s) failed`); process.exit(1); }
console.log("PASS coach's accessory rotation");

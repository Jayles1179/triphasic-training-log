// REC-TUT-001: Time Under Tension program + tempo bar engine + journal field.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
const store = new Map();
const ctx = vm.createContext({ console, localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) } });
for (const file of ["program-tut.js", "swaps.js", "exercise-videos.js", "conditioning.js", "tempo-bar.js"])
  vm.runInContext(readFileSync(new URL("../production-source/web/" + file, import.meta.url), "utf8"), ctx);
const api = vm.runInContext("({getSession, rpeDeployPlan, rpeCheckinResult, swapChoices, journalExercises, CGATempoBar, videoFor: n => exerciseVideoURL(n)})", ctx);
let checks = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); checks++; };

// Every week/band/day builds; tempos, caps, demos, swaps all present.
for (let w = 0; w < 8; w++) for (const band of ["high", "mid", "low"]) {
  for (let d = 0; d < 3; d++) {
    const s = api.getSession(w, d, { sets: {}, band });
    ok(s.exercises.length === 6, `w${w} ${band} d${d} six exercises`);
    ok(s.optional === (d === 2), "Day C optional only");
    ok(s.duration >= 25 && s.duration <= 45, "planned duration stamps for timer cap");
    for (const e of s.exercises) {
      ok(/^\d+-\d+-\d+$/.test(e.tempo), `${e.name} tempo prescribed`);
      ok(e.sets >= 1 && e.sets <= 4, `${e.name} sets in range`);
      ok(/^https:\/\//.test(api.videoFor(e.name) ?? ""), `${e.name} pinned demo`);
      const options = api.swapChoices(e);
      ok(options.length === 3, `${e.name} three swaps`);
      ok(options.some(o => !o.weighted), `${e.name} bodyweight fallback`);
      for (const o of options) {
        ok(o.tempo === e.tempo, `${o.name} inherits tempo`);
        ok(/^https:\/\//.test(api.videoFor(o.name) ?? ""), `${o.name} pinned demo`);
      }
    }
  }
  const c = api.getSession(w, 3, { sets: {}, band });
  ok(c.optional && c.exercises.length === 1, "conditioning mini-day");
}
// Tempo progression: week 4 eccentric +1 everywhere; week 7 slowest; carry stays 0-0-0.
const goblet = w => api.getSession(w, 0, { sets: {}, band: "high" }).exercises[0].tempo;
ok(goblet(0) === "3-1-2" && goblet(3) === "4-1-2" && goblet(6) === "4-2-2", "tempo progression");
ok(api.getSession(6, 1, { sets: {}, band: "high" }).exercises.at(-1).tempo === "0-0-0", "carry counts up");
// Readiness: hard day cuts a set, keeps tempo; pain empties the day.
const high = api.getSession(4, 0, { sets: {}, band: "high" }).exercises[0];
const low = api.getSession(4, 0, { sets: {}, band: "low" }).exercises[0];
ok(low.sets === high.sets - 1 && low.tempo === high.tempo, "hard day: fewer sets, same tempo");
ok(api.getSession(0, 0, { band: "high", sets: {}, checkin: { fatigue: [{ area: "quads", kind: "pain" }] } }).exercises.length === 0, "pain stops lifting");
// Check-in deploy plan scores bands like the other templates.
ok(api.rpeCheckinResult({ workdayRpe: 3, energy: 9, soreness: 2 }, "intermediate").band === "high", "check-in HIGH");
ok(api.rpeDeployPlan(0, 0, { band: "high", checkin: { workdayRpe: 3, energy: 9, soreness: 2 } }).whyLine.includes("HIGH"), "deploy why-line");
// Tempo engine: phases, pause freeze, finish cap, zero-tempo carry.
let now = 0;
const eng = api.CGATempoBar.createEngine({ tempo: "3-1-2", targetReps: 8, now: () => now });
eng.start(); now = 3500;
let st = eng.state();
ok(st.phase.label === "HOLD" && st.rep === 1, "phase timing LOWER->HOLD");
eng.pause(); now = 60000;
ok(eng.state().tutMs === 3500, "pause freezes TUT");
eng.start(); now = 60000 + 44500;
st = eng.state();
ok(st.finished && st.tutMs === 48000 && st.repsCompleted === 8, "finish capped at 48s/8 reps");
const carry = api.CGATempoBar.createEngine({ tempo: "0-0-0", targetReps: 4, now: () => now });
carry.start(); now += 40000;
ok(carry.state().tutMs === 40000 && !carry.state().finished, "carry counts TUT up");
assert.throws(() => api.CGATempoBar.parseTempo("3-1"), /bad tempo/); checks++;
// Worker validator accepts tutSeconds, stays closed to unknown fields.
const worker = readFileSync(new URL("../production-source/worker/index.mjs", import.meta.url), "utf8");
ok(worker.includes("tutSeconds:value => metric(value)"), "validator accepts tutSeconds");
ok(worker.includes('id:"tut"') && worker.includes("<span>09</span>Time Under Tension"), "registry + gateway ninth program");
console.log(`PASS tut.check — ${checks} checks passed`);

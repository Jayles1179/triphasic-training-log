// REC-TUT-001: Time Under Tension program + tempo bar engine + journal field.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import {assertDemoOrKnownHold} from "./known-demo-hold-contract.mjs";
const store = new Map();
const ctx = vm.createContext({ console, localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v), removeItem: k => store.delete(k) } });
for (const file of ["program-tut.js", "swaps.js", "exercise-videos.js", "conditioning.js", "tempo-bar.js"])
  vm.runInContext(readFileSync(new URL("../production-source/web/" + file, import.meta.url), "utf8"), ctx);
const api = vm.runInContext("({getSession, rpeDeployPlan, rpeCheckinResult, swapChoices, journalExercises, CGATempoBar, exerciseDemoHeld,exerciseDemoHolds,exerciseVideoPin,exerciseVideoURL,exerciseVideoEmbedURL,exercisePhotoFor,cgaPhotoDemonstrations,exerciseTechniqueCue,exerciseInlineDemoHTML,exerciseVideoLink,exerciseVideoButtonHTML})", ctx);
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
      ok(assertDemoOrKnownHold(api,e.name), `${e.name} pinned demo or exact local safety hold`);
      const options = api.swapChoices(e);
      ok(options.length === 3, `${e.name} three swaps`);
      ok(options.some(o => !o.weighted), `${e.name} bodyweight fallback`);
      for (const o of options) {
        ok(o.tempo === e.tempo, `${o.name} inherits tempo`);
        ok(assertDemoOrKnownHold(api,o.name), `${o.name} pinned demo or exact local safety hold`);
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
// Traveling line (REC-TUT-001 correction): position maps to rep position.
// 4-1-2: 4s fall top->bottom, 1s hold at bottom, 2s rise bottom->top.
let t2 = 0;
const line = api.CGATempoBar.createEngine({ tempo: "4-1-2", targetReps: 2, now: () => t2 });
ok(line.state().linePosition === 0, "line starts at top");
line.start();
t2 = 2000; ok(line.state().phase.label === "LOWER" && line.state().linePosition === 0.5, "mid-fall line halfway down");
t2 = 4000; ok(line.state().phase.label === "HOLD" && line.state().linePosition === 1, "line reaches bottom at 4s, holds");
t2 = 4999; ok(line.state().linePosition === 1, "line stays at bottom through hold");
t2 = 6000; ok(line.state().phase.label === "LIFT" && line.state().linePosition === 0.5, "mid-lift line halfway up");
t2 = 7000; ok(line.state().rep === 2 && line.state().linePosition === 0, "rep completes at top, next rep starts");
line.pause(); const frozen = line.state().linePosition; t2 = 999999;
ok(line.state().linePosition === frozen && line.state().tutMs === 7000, "pause freezes line and TUT");
line.start(); t2 = 999999 + 7000;
ok(line.state().finished && line.state().linePosition === 0 && line.state().tutMs === 14000, "finish at top, TUT capped");
ok(api.CGATempoBar.linePosition({ phase: null, finished: false }) === 0.5, "carry line rests mid-screen");
ok(api.CGATempoBar.linePosition({ phase: { key: "concentric" }, phaseProgress: 0.25, finished: false }) === 0.75, "linePosition pure from state");
// Focus-mode UI ships in source: overlay, tap toggle, reduced-motion path, no audio.
const tempoSrc = readFileSync(new URL("../production-source/web/tempo-bar.js", import.meta.url), "utf8");
ok(tempoSrc.includes("Follow the line") && tempoSrc.includes("tb-focus-line"), "focus mode + traveling line in source");
ok(tempoSrc.includes("prefers-reduced-motion: reduce") && tempoSrc.includes("requestAnimationFrame(render)"), "reduced-motion + rAF rendering");
ok(!/new Audio|AudioContext|\.play\(\)/.test(tempoSrc), "no-audio rule preserved");
const styleSrc = readFileSync(new URL("../production-source/web/style.css", import.meta.url), "utf8");
ok(styleSrc.includes(".tb-focus{position:fixed;inset:0"), "full-screen focus styles");
// Worker validator accepts tutSeconds, stays closed to unknown fields.
const worker = readFileSync(new URL("../production-source/worker/index.mjs", import.meta.url), "utf8");
ok(worker.includes("tutSeconds:value => metric(value)"), "validator accepts tutSeconds");
ok(worker.includes('id:"tut"') && worker.includes("<span>09</span>PULSE"), "registry + gateway ninth program");
console.log(`PASS tut.check — ${checks} checks passed`);

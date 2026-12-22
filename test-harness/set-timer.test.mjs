// Exercise set timer and hands-free cues (master mandate §10, §12).
// Loads web/set-timer.js into a jsdom window with a controllable clock and
// drives real set cards: start, pause, resume, reset, prep countdown, early
// completion, left/right sides, reopen persistence, and independence from the
// workout and rest timers (the module never touches them or the journal).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const source = readFileSync(new URL("../production-source/web/set-timer.js", import.meta.url), "utf8");
const code = source.split("\n").filter(line => !line.trim().startsWith("//")).join("\n");
const app = readFileSync(new URL("../production-source/web/app.js", import.meta.url), "utf8");

function setup(storage = {}) {
  const dom = new JSDOM(`<!doctype html><body><div class="set-card" id="card"><p class="set-prescription">Target · 30 sec/side</p><div id="slot"></div>
    <input data-field="value"><input data-field="rpe"></div></body>`, { runScripts: "outside-only", url: "https://app.test/" });
  const { window } = dom;
  let now = 1_000_000;
  window.Date.now = () => now;
  window.setInterval = () => 0; // tests paint explicitly; no live ticking keeps the window open
  for (const [k, v] of Object.entries(storage)) window.localStorage.setItem(k, v);
  const spoken = [], vibrated = [];
  window.speechSynthesis = { cancel() {}, speak(u) { spoken.push(u.text); } };
  window.SpeechSynthesisUtterance = function (text) { this.text = text; };
  Object.defineProperty(window.navigator, "vibrate", { value: p => { vibrated.push(p); return true; }, configurable: true });
  window.escapeHTML = v => String(v).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");
  window.eval(source.replace("cgaSetTimerEnsureTicking();\n", "") + "\nwindow.T={cgaSetTimerSeconds,cgaSetTimerHTML,cgaPaintSetTimer,cgaSetTimerLoad,cgaSpeak,cgaVoicePrefsHTML,cgaRestCue,cgaSetTimerClear};");
  const T = window.T;
  const mount = (exercise, key = "0-0:plank:0") => {
    window.document.querySelector("#slot").innerHTML = T.cgaSetTimerHTML(exercise, key);
    return window.document.querySelector(".cga-set-timer");
  };
  const click = (box, action) => box.querySelector(`[data-st="${action}"]`).dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
  const advance = ms => { now += ms; };
  return { window, T, mount, click, advance, spoken, vibrated, get now() { return now; } };
}

test("only timed prescriptions get a set timer, with the prescribed duration", () => {
  const { T } = setup();
  assert.equal(T.cgaSetTimerSeconds({ unit: "sec", target: 45 }), 45);
  assert.equal(T.cgaSetTimerSeconds({ unit: "sec/side", target: "20–30" }), 20);
  assert.equal(T.cgaSetTimerSeconds({ unit: "min", target: 8 }), 480);
  assert.equal(T.cgaSetTimerSeconds({ unit: "reps", target: 8 }), null);
  assert.equal(T.cgaSetTimerSeconds({ unit: "sec", target: 40, tempo: "3-1-1" }), null, "PULSE tempo sets keep their own tempo bar");
  assert.equal(T.cgaSetTimerHTML({ unit: "reps", target: 8, name: "Squat" }, "k"), "");
});

test("start, pause, resume and reset; the prep countdown is not counted as work", () => {
  const t = setup();
  const box = t.mount({ unit: "sec", target: 30, name: "Plank" });
  assert.equal(box.querySelector("output").textContent, "0:30");
  assert.ok(box.querySelector("[data-st-prep]").checked, "get-ready countdown offered and on by default");
  t.click(box, "start");
  t.advance(3000); t.T.cgaPaintSetTimer(box, t.now);
  assert.match(box.querySelector("output").textContent, /^Ready 2$/);
  t.advance(2000 + 10000); t.T.cgaPaintSetTimer(box, t.now);
  assert.equal(box.querySelector("output").textContent, "0:20");
  t.click(box, "pause");
  t.advance(60000); t.T.cgaPaintSetTimer(box, t.now);
  assert.equal(box.querySelector("output").textContent, "0:20", "paused timer does not move");
  assert.equal(box.querySelector('[data-st="start"]').textContent, "Resume");
  t.click(box, "start"); // resume: no second prep
  t.advance(5000); t.T.cgaPaintSetTimer(box, t.now);
  assert.equal(box.querySelector("output").textContent, "0:15");
  t.click(box, "reset");
  t.T.cgaPaintSetTimer(box, t.now);
  assert.equal(box.querySelector("output").textContent, "0:30");
  assert.equal(t.T.cgaSetTimerLoad("0-0:plank:0").startedAt, null);
});

test("timer end fills the actual duration as a draft and asks for RPE; nothing is logged", () => {
  const t = setup();
  const box = t.mount({ unit: "sec", target: 30, name: "Plank" });
  box.querySelector("[data-st-prep]").checked = false;
  t.click(box, "start");
  t.advance(31000); t.T.cgaPaintSetTimer(box, t.now);
  const card = t.window.document.querySelector("#card");
  assert.equal(card.querySelector('[data-field="value"]').value, "30");
  assert.equal(card.querySelector('[data-field="rpe"]').value, "", "RPE is never filled by the timer");
  assert.match(box.querySelector(".cga-set-timer-status").textContent, /Enter your RPE, then tap COMPLETE SET/);
  assert.deepEqual(t.vibrated.length, 1, "vibration on completion where supported");
  assert.equal(box.querySelector(".cga-set-timer-label").textContent, "Time held");
});

test("early completion records the shorter actual time", () => {
  const t = setup();
  const box = t.mount({ unit: "sec", target: 60, name: "Wall sit" });
  box.querySelector("[data-st-prep]").checked = false;
  t.click(box, "start");
  t.advance(42400);
  t.click(box, "done");
  assert.equal(t.window.document.querySelector('#card [data-field="value"]').value, "42");
});

test("left and right sides time separately; the per-side result is the shorter side", () => {
  const t = setup();
  const box = t.mount({ unit: "sec/side", target: 30, name: "Side plank" });
  box.querySelector("[data-st-prep]").checked = false;
  assert.equal(box.querySelector(".cga-set-timer-side").textContent, "Left side");
  t.click(box, "start");
  t.advance(30500); t.T.cgaPaintSetTimer(box, t.now);
  assert.equal(box.querySelector(".cga-set-timer-side").textContent, "Right side");
  assert.equal(box.querySelector('[data-st="start"]').textContent, "Start right side");
  assert.equal(t.window.document.querySelector('#card [data-field="value"]').value, "", "not written until both sides finish");
  t.click(box, "start");
  t.advance(25000);
  t.click(box, "done");
  assert.equal(t.window.document.querySelector('#card [data-field="value"]').value, "25");
  assert.match(box.querySelector(".cga-set-timer-status").textContent, /per side/);
});

test("a running timer survives leaving and reopening the app (timestamps, not ticks)", () => {
  const t = setup();
  const box = t.mount({ unit: "sec", target: 45, name: "Plank" });
  box.querySelector("[data-st-prep]").checked = false;
  t.click(box, "start");
  const saved = { "cga-set-timer:0-0:plank:0": t.window.localStorage.getItem("cga-set-timer:0-0:plank:0") };
  const reopened = setup(saved);
  Object.defineProperty(reopened, "now", { value: t.now });
  reopened.window.Date.now = () => t.now + 20000; // 20 s later, e.g. after the phone slept
  const again = reopened.mount({ unit: "sec", target: 45, name: "Plank" });
  reopened.T.cgaPaintSetTimer(again, t.now + 20000);
  assert.equal(again.querySelector("output").textContent, "0:25");
  assert.ok(again.classList.contains("running"));
});

test("independent of the workout clock, the rest timer and the journal", () => {
  for (const shared of ["workoutStartedAt", "workoutElapsedMs", "activeRest", "state.sessions", "persist(", "scheduleJournalSync", "stopRest", "pauseWorkout", "resumeWorkout"])
    assert.ok(!code.includes(shared), `set-timer.js must not touch ${shared}`);
  assert.ok(app.includes('cgaSetTimerHTML(exercise,restKey)'), "every timed set card embeds its own timer");
  assert.ok(app.includes('cgaSetTimerClear(timerKey)'), "a confirmed set clears its timer state");
  assert.ok(app.includes('const fields = [...card.querySelectorAll("input[data-field]")];'), "COMPLETE SET records only the set's own fields, never the timer's controls");
  assert.ok(app.includes('item?.startsWith("cga-set-timer:"+key+":")'), "Reset workout clears that workout's set timers");
});

test("sound and speech are opt-in; vibration and spoken cues are member preferences", () => {
  const t = setup();
  assert.equal(t.T.cgaSpeak("Go"), false, "silent by default (v26 no-sound rule)");
  assert.match(t.T.cgaVoicePrefsHTML(), /data-cga-voice >|data-cga-voice>/);
  assert.match(t.T.cgaVoicePrefsHTML(), /data-cga-vibrate checked/);
  const on = setup({ "cga-voice-cues": "1" });
  assert.equal(on.T.cgaSpeak("Go"), true);
  on.T.cgaRestCue("start", 90, "Side plank");
  assert.equal(on.spoken.at(-1), "Rest 90 seconds. Next, Side plank.");
  on.T.cgaRestCue("end", 0, "Side plank");
  assert.equal(on.spoken.at(-1), "Rest is over. Next, Side plank.");
});

test("spoken cues: deep, quick delivery with the best male US voice on the phone, and the default voice when there is none", () => {
  const say = voices => {
    const t = setup({ "cga-voice-cues": "1" });
    const said = [];
    t.window.speechSynthesis = { cancel() {}, speak(u) { said.push(u); }, getVoices: voices };
    assert.equal(t.T.cgaSpeak("Rest is over"), true);
    assert.ok(said[0].rate > 1 && said[0].pitch < 1);
    return said[0].voice?.name;
  };
  const v = (name, lang = "en-US") => ({ name, lang });
  assert.equal(say(() => [v("Samantha"), v("Aaron"), v("Evan"), v("Evan (Enhanced)")]), "Evan (Enhanced)");
  assert.equal(say(() => [v("Daniel", "en-GB"), v("en-us-x-iom-local", "en_US")]), "en-us-x-iom-local");
  assert.equal(say(() => [v("Samantha")]), undefined);
  assert.equal(say(() => []), undefined, "voices not loaded yet");
  assert.equal(say(() => { throw new Error("blocked"); }), undefined, "a voice list error never silences the cue");
});

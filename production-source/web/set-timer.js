// CGA Athletics — exercise set timer and hands-free cues (master mandate §10, §12).
//
// Three independent clocks run during a workout:
//   * the workout timer (app.js: workoutStartedAt / workoutElapsedMs),
//   * the rest timer (app.js: activeRest),
//   * this set timer, one per timed set card (holds, planks, carries by time,
//     wall sits, stretches, intervals — units sec, sec/side and min).
// The set timer keeps its own state under its own storage key and never reads
// or writes the workout clock, the rest timer or the journal. When a timed set
// ends it only fills the card's duration field with the actual time held;
// the member still confirms weight and RPE and taps COMPLETE SET, which is
// what records the set and starts the rest timer. Nothing is ever logged
// automatically.
//
// State is stored as timestamps, so the countdown stays correct through
// navigation, backgrounding, device sleep and a reload (within what the
// platform allows: a sleeping phone cannot play the end tone on time, but the
// timer shows the true elapsed time as soon as the app is visible again).

const CGA_SET_TIMER_PREFIX = "cga-set-timer:";
const CGA_SET_TIMER_PREP_KEY = "cga-set-timer-prep";
const CGA_VOICE_KEY = "cga-voice-cues";
const CGA_VIBRATE_KEY = "cga-vibrate-cues";
const CGA_PREP_MS = 5000;

function cgaSetTimerSeconds(exercise) {
  if (!exercise || exercise.tempo) return null; // PULSE tempo sets have their own tempo bar
  const unit = exercise.unit;
  if (!["sec", "sec/side", "min"].includes(unit)) return null;
  const first = Number(String(exercise.target ?? "").match(/\d+(?:\.\d+)?/)?.[0]);
  if (!Number.isFinite(first) || first <= 0) return null;
  return Math.round(unit === "min" ? first * 60 : first);
}
function cgaSetTimerSides(exercise) {
  return String(exercise?.unit ?? "").endsWith("/side") ? 2 : 1;
}
function cgaStoredPref(key, fallback) {
  try { const value = localStorage.getItem(key); return value == null ? fallback : value === "1"; } catch { return fallback; }
}
function cgaStorePref(key, on) {
  try { localStorage.setItem(key, on ? "1" : "0"); } catch {}
}
function cgaSetTimerLoad(key) {
  try { return JSON.parse(localStorage.getItem(CGA_SET_TIMER_PREFIX + key) ?? "null"); } catch { return null; }
}
function cgaSetTimerSave(key, timer) {
  try {
    if (timer) localStorage.setItem(CGA_SET_TIMER_PREFIX + key, JSON.stringify(timer));
    else localStorage.removeItem(CGA_SET_TIMER_PREFIX + key);
  } catch {}
}
function cgaSetTimerFresh(target, sides) {
  return { target, sides, side: 1, startedAt: null, elapsedMs: 0, prepUntil: null, prepRemainingMs: null, results: [], done: false };
}
// Elapsed work time on the current side, excluding the get-ready countdown.
function cgaSetTimerElapsed(timer, now = Date.now()) {
  if (!timer) return 0;
  if (!timer.startedAt) return timer.elapsedMs;
  const from = Math.max(timer.startedAt, timer.prepUntil ?? 0);
  return timer.elapsedMs + Math.max(0, now - from);
}
function cgaSetTimerClock(seconds) {
  const s = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
function cgaSetTimerSideLabel(timer) {
  return timer.sides === 2 ? (timer.side === 1 ? "Left side" : "Right side") : "";
}
function cgaSetTimerHTML(exercise, key) {
  const target = cgaSetTimerSeconds(exercise);
  if (!target) return "";
  const sides = cgaSetTimerSides(exercise);
  const timer = cgaSetTimerLoad(key) ?? cgaSetTimerFresh(target, sides);
  const prep = cgaStoredPref(CGA_SET_TIMER_PREP_KEY, true);
  return `<div class="cga-set-timer" data-set-timer="${escapeHTML(key)}" data-target="${target}" data-sides="${sides}" data-unit="${escapeHTML(exercise.unit)}" data-name="${escapeHTML(exercise.name)}">
    <div class="cga-set-timer-face"><span class="cga-set-timer-label">Set timer</span><output aria-live="off">${cgaSetTimerClock(target - cgaSetTimerElapsed(timer) / 1000)}</output><span class="cga-set-timer-side">${cgaSetTimerSideLabel(timer)}</span></div>
    <div class="cga-set-timer-controls">
      <button type="button" class="button primary" data-st="start">Start</button>
      <button type="button" class="button" data-st="pause" hidden>Pause</button>
      <button type="button" class="button" data-st="done">Done</button>
      <button type="button" class="button" data-st="reset">Reset</button>
    </div>
    <label class="cga-set-timer-prep"><input type="checkbox" data-st-prep ${prep ? "checked" : ""}> 5-second get-ready countdown</label>
    <p class="cga-set-timer-status" role="status" aria-live="polite"></p>
  </div>`;
}
// ---- cues: vibration and (opt-in) voice ----------------------------------
// No tones (Jason, 2026-11-30, rest-alert.check.mjs): the app never creates or
// plays audio, because playback takes over the phone's sound and pauses the
// member's music. The only sound is the member's own opt-in to spoken cues
// (speech synthesis) in Workout settings, off by default.
function cgaVibrate(pattern = 200) {
  if (!cgaStoredPref(CGA_VIBRATE_KEY, true)) return;
  try { navigator.vibrate?.(pattern); } catch {}
}
function cgaVoiceOn() { return cgaStoredPref(CGA_VOICE_KEY, false); }
// Delivery (Jason, 2026-12-22): deep, quick and energetic, not slow or thin.
// Uses a male US voice already on the phone, best first; a phone without one
// keeps its default voice, still lower and faster. Nothing is downloaded.
const CGA_SPEECH_RATE = 1.15, CGA_SPEECH_PITCH = 0.8;
const CGA_SPEECH_VOICES = [/^(Evan|Nathan|Tom)\b/i, /^(Alex|Aaron)\b/i, /^Microsoft (Andrew|Guy|Christopher|Mark|David)\b/i, /^en-us-x-(iom|iol|tpd)\b/i, /^(Reed|Rocko|Eddy)\b/i];
function cgaSpeechVoice(synth) {
  try {
    const voices = [...(synth.getVoices?.() ?? [])].filter(v => /^en[-_]US/i.test(v.lang));
    for (const name of CGA_SPEECH_VOICES) {
      const found = voices.filter(v => name.test(v.name));
      if (found.length) return found.find(v => /premium|enhanced|natural/i.test(v.name)) ?? found[0];
    }
  } catch {}
  return null;
}
function cgaSpeak(text) {
  if (!cgaVoiceOn() || !text) return false;
  try {
    const synth = window.speechSynthesis;
    if (!synth || typeof SpeechSynthesisUtterance !== "function") return false;
    synth.cancel();
    const say = new SpeechSynthesisUtterance(text);
    say.lang = "en-US"; say.rate = CGA_SPEECH_RATE; say.pitch = CGA_SPEECH_PITCH;
    const voice = cgaSpeechVoice(synth);
    if (voice) say.voice = voice;
    synth.speak(say);
    return true;
  } catch { return false; }
}
// Workout settings controls (rendered by app.js inside the settings menu).
function cgaVoicePrefsHTML() {
  const voice = cgaVoiceOn(), vibrate = cgaStoredPref(CGA_VIBRATE_KEY, true);
  return `<div class="cga-voice-prefs">
    <p class="cga-menu-label">Hands-free cues</p>
    <label class="cga-toggle"><input type="checkbox" data-cga-voice ${voice ? "checked" : ""}> Spoken cues <small>Announces each exercise, its target, timer countdowns and rest. Off by default: sound can pause your music.</small></label>
    <label class="cga-toggle"><input type="checkbox" data-cga-vibrate ${vibrate ? "checked" : ""}> Vibrate <small>When a timer ends (where the phone supports it).</small></label>
  </div>`;
}
// Spoken announcement of the next set: name, target, load (never logs anything).
function cgaAnnounceCard(card) {
  if (!card || !cgaVoiceOn()) return;
  const name = card.querySelector(".cga-active-exercise-title")?.textContent?.replace(/^Exercise [A-Z]: /, "").trim() ?? "";
  const set = card.querySelector(".set-target strong")?.textContent?.trim() ?? "";
  const target = (card.querySelector(".set-prescription")?.childNodes?.[0]?.textContent ?? "").replace(/^Target · /, "").replace(/ · Rest.*$/, "").trim();
  const load = card.querySelector('input[data-field="load"]')?.value;
  const pair = card.dataset.pair ? `Exercise ${card.dataset.pair}. ` : "";
  cgaSpeak(`${pair}${name}. ${set}. ${target ? "Target " + target.replace(/\bsec\b/, "seconds").replace(/\bmin\b/, "minutes") + "." : ""}${load ? ` Suggested weight ${load} pounds.` : ""}`);
}
// ---- the ticking loop ------------------------------------------------------
const cgaSetTimerAnnounced = new Map();
function cgaPaintSetTimer(box, now = Date.now()) {
  const key = box.dataset.setTimer, target = Number(box.dataset.target), sides = Number(box.dataset.sides);
  let timer = cgaSetTimerLoad(key) ?? cgaSetTimerFresh(target, sides);
  const running = !!timer.startedAt;
  const preparing = running && timer.prepUntil && now < timer.prepUntil;
  const elapsed = cgaSetTimerElapsed(timer, now);
  const remaining = target - elapsed / 1000;
  const out = box.querySelector("output");
  if (timer.done) out.textContent = cgaSetTimerClock(Math.min(...(timer.results?.length ? timer.results : [0])));
  else if (preparing) out.textContent = "Ready " + Math.ceil((timer.prepUntil - now) / 1000);
  else out.textContent = remaining >= 0 ? cgaSetTimerClock(remaining) : "+" + cgaSetTimerClock(-remaining);
  box.querySelector(".cga-set-timer-side").textContent = cgaSetTimerSideLabel(timer);
  box.classList.toggle("running", running && !preparing);
  box.classList.toggle("preparing", !!preparing);
  box.classList.toggle("over", running && remaining < 0);
  box.classList.toggle("complete", !!timer.done);
  const start = box.querySelector('[data-st="start"]'), pause = box.querySelector('[data-st="pause"]');
  start.hidden = running || timer.done;
  pause.hidden = !running;
  box.querySelector('[data-st="done"]').hidden = !!timer.done;
  box.querySelector(".cga-set-timer-label").textContent = timer.done ? "Time held" : "Set timer";
  start.textContent = timer.elapsedMs > 0 || timer.prepRemainingMs > 0 ? "Resume" : timer.sides === 2 && timer.side === 2 ? "Start right side" : "Start";
  // Cues at the 10-second mark and at zero, once per side.
  const marks = cgaSetTimerAnnounced.get(key) ?? new Set();
  const sideTag = timer.side + ":";
  if (running && !preparing) {
    if (timer.prepUntil && !marks.has(sideTag + "go") && now - timer.prepUntil < 1500) {
      marks.add(sideTag + "go"); cgaSpeak("Go");
    }
    if (target >= 20 && remaining <= 10 && remaining > 9 && !marks.has(sideTag + "10")) {
      marks.add(sideTag + "10"); cgaSpeak("Ten seconds");
    }
    if (remaining <= 0 && !marks.has(sideTag + "end")) {
      marks.add(sideTag + "end");
      cgaVibrate([200, 100, 200]);
      if (timer.sides === 2 && timer.side === 1) {
        cgaSpeak("Time. Switch to the right side.");
        timer = cgaSetTimerFinishSide(key, timer, Math.round(target * 1000));
      } else {
        cgaSpeak("Time. Enter your effort, then complete the set.");
        timer = cgaSetTimerFinishSide(key, timer, Math.round(target * 1000));
        cgaSetTimerWriteResult(box, timer);
      }
      cgaSetTimerAnnounced.set(key, marks);
      return cgaPaintSetTimer(box, now); // repaint the new side / finished state
    }
  }
  cgaSetTimerAnnounced.set(key, marks);
}
// Ends the current side at `ms` of work. Two-sided sets move to the right side;
// the last side marks the timer done. Returns the new state.
function cgaSetTimerFinishSide(key, timer, ms) {
  const next = { ...timer, results: [...(timer.results ?? []), Math.max(0, Math.round(ms / 1000))], startedAt: null, prepUntil: null, prepRemainingMs: null, elapsedMs: 0 };
  if (next.sides === 2 && next.side === 1) next.side = 2;
  else next.done = true;
  cgaSetTimerSave(key, next);
  return next;
}
// Fills the card's duration field with the actual time (the shorter side for
// per-side holds), as an ordinary typed draft. The member confirms the set.
function cgaSetTimerWriteResult(box, timer) {
  const card = box.closest(".set-card");
  const field = card?.querySelector('input[data-field="value"]');
  if (!field || !timer.results?.length) return;
  const seconds = Math.min(...timer.results);
  const isMinutes = box.dataset.unit === "min";
  field.value = isMinutes ? String(Math.max(0.1, Math.round(seconds / 6) / 10)) : String(seconds);
  field.dispatchEvent(new Event("input", { bubbles: true }));
  const status = box.querySelector(".cga-set-timer-status");
  if (status) status.textContent = `Recorded ${isMinutes ? field.value + " min" : seconds + " sec"}${timer.sides === 2 ? " per side" : ""}. Enter your RPE, then tap COMPLETE SET.`;
  card.querySelector('input[data-field="rpe"]')?.focus({ preventScroll: true });
}
function cgaSetTimerTick() {
  for (const box of document.querySelectorAll(".cga-set-timer[data-set-timer]")) cgaPaintSetTimer(box);
  globalThis.cgaPaintDockSetTimer?.();
}
let cgaSetTimerInterval = null;
function cgaSetTimerEnsureTicking() {
  if (cgaSetTimerInterval) return;
  cgaSetTimerInterval = setInterval(cgaSetTimerTick, 250);
}
document.addEventListener("visibilitychange", () => { if (!document.hidden) cgaSetTimerTick(); });
document.addEventListener("click", event => {
  const button = event.target.closest?.("[data-st]");
  const box = button?.closest(".cga-set-timer");
  if (!box) return;
  event.stopPropagation();
  const key = box.dataset.setTimer, target = Number(box.dataset.target), sides = Number(box.dataset.sides);
  let timer = cgaSetTimerLoad(key) ?? cgaSetTimerFresh(target, sides);
  const now = Date.now();
  const action = button.dataset.st;
  if (action === "start" && !timer.startedAt && !timer.done) {
    // A resume is not a fresh start: it keeps the cue marks already
    // announced (Go / ten seconds never repeat) and, when paused during
    // the get-ready countdown, continues that countdown where it froze
    // instead of restarting a full five seconds (Refs #304 KI-02).
    const savedPrep = Number(timer.prepRemainingMs);
    const resuming = timer.elapsedMs > 0 || (Number.isFinite(savedPrep) && savedPrep > 0);
    const prepMs = timer.elapsedMs === 0 && box.querySelector("[data-st-prep]")?.checked
      ? (Number.isFinite(savedPrep) && savedPrep > 0 ? Math.min(savedPrep, CGA_PREP_MS) : CGA_PREP_MS)
      : null;
    timer = { ...timer, startedAt: now, prepUntil: prepMs ? now + prepMs : null, prepRemainingMs: null };
    if (!resuming) {
      cgaSetTimerAnnounced.set(key, new Set([...(cgaSetTimerAnnounced.get(key) ?? [])].filter(mark => !mark.startsWith(timer.side + ":"))));
      if (prepMs) cgaSpeak(`Get ready. ${cgaSetTimerSideLabel(timer) || box.dataset.name}. ${target} seconds.`.replace(/(\d+) seconds/, (_, n) => n >= 120 ? Math.round(n / 60) + " minutes" : n + " seconds"));
      else cgaSpeak("Go");
    }
  } else if (action === "pause" && timer.startedAt) {
    const preparing = timer.prepUntil && now < timer.prepUntil;
    timer = { ...timer, elapsedMs: cgaSetTimerElapsed(timer, now), startedAt: null, prepUntil: null,
      prepRemainingMs: preparing ? timer.prepUntil - now : null };
  } else if (action === "reset") {
    timer = cgaSetTimerFresh(target, sides);
    cgaSetTimerAnnounced.delete(key);
    box.querySelector(".cga-set-timer-status").textContent = "";
  } else if (action === "done" && !timer.done) {
    // During the get-ready countdown no work has happened yet: Done must
    // not record a zero-second side or advance to the other side.
    if (timer.prepUntil && now < timer.prepUntil) { cgaPaintSetTimer(box, now); return; }
    // Early (or on-time) completion: record the actual time worked on this side.
    timer = cgaSetTimerFinishSide(key, timer, cgaSetTimerElapsed(timer, now));
    if (timer.done) cgaSetTimerWriteResult(box, timer);
    else cgaSpeak("Switch to the right side.");
    cgaSetTimerSave(key, timer);
    cgaPaintSetTimer(box, now);
    return;
  }
  cgaSetTimerSave(key, timer);
  cgaSetTimerEnsureTicking();
  cgaPaintSetTimer(box, now);
}, true);
document.addEventListener("change", event => {
  const input = event.target;
  if (input.matches?.("[data-st-prep]")) cgaStorePref(CGA_SET_TIMER_PREP_KEY, input.checked);
  else if (input.matches?.("[data-cga-voice]")) {
    cgaStorePref(CGA_VOICE_KEY, input.checked);
    if (input.checked) cgaSpeak("Spoken cues are on.");
    else try { window.speechSynthesis?.cancel(); } catch {}
  } else if (input.matches?.("[data-cga-vibrate]")) cgaStorePref(CGA_VIBRATE_KEY, input.checked);
}, true);
// A confirmed set's timer state is no longer needed.
function cgaSetTimerClear(key) { cgaSetTimerSave(key, null); cgaSetTimerAnnounced.delete(key); }
cgaSetTimerEnsureTicking();
// Rest cues (called by app.js's rest timer): never logs or advances anything.
function cgaRestCue(phase, seconds, nextName) {
  if (phase === "start") cgaSpeak(`Rest ${seconds >= 120 ? Math.round(seconds / 60) + " minutes" : seconds + " seconds"}.${nextName ? " Next, " + nextName + "." : ""}`);
  else if (phase === "end") { cgaVibrate([150, 80, 150]); cgaSpeak(`Rest is over.${nextName ? " Next, " + nextName + "." : ""}`); }
}

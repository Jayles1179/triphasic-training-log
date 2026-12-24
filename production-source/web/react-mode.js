// CGA REACT — optional bounded cue bouts, never an exercise log or a test of biomechanics.
// REACT's core program owns eligibility, rest and impact/recovery policy. Mount
// only in the currently active eligible timed drill, in place of the ordinary
// set timer. Call cancelActive() before rendering/advancing/pausing/finishing,
// and re-check eligibility on every tick. No workout, rest or journal mutation.
const CGAReactMode = (() => {
  "use strict";
  const LEVELS = Object.freeze(["foundation", "athletic", "performance"]);
  const GAPS = Object.freeze([[2800, 3400], [2400, 3000], [1950, 2500]]);
  const CUES = Object.freeze(["Left", "Right", "Forward", "Backward", "Stop"]);
  const SYMBOLS = Object.freeze({Left:"←", Right:"→", Forward:"↑", Backward:"↓", Stop:"■"});
  const CHECK_MS = 100;
  const MAX_DIRECTION_CUES = 3;
  const safe = fn => { try { return fn() === true; } catch { return false; } };
  const quiet = fn => { try { fn(); } catch {} };

  // Dependency injection permits testable deadlines and fail-closed behavior.
  // start() requires explicit space confirmation and either visual stationary
  // mode or an affirmative, user-confirmed spoken test. Never resume a bout.
  function create(options) {
    const {now, random, schedule, unschedule, eligible, visible, voiceAvailable,
      speak, stopSpeech, onCue, onState} = options || {};
    let active = null, nextId = 0, timer = null, terminalSpeech = false;

    function silence() {
      terminalSpeech = false;
      if (typeof stopSpeech === "function") quiet(stopSpeech);
    }
    function clearTimer() {
      const pending = timer;
      timer = null;
      if (pending !== null) quiet(() => unschedule(pending));
    }
    function stop(reason, mayAnnounce = false) {
      const bout = active;
      if (!bout) {
        if (terminalSpeech && !mayAnnounce) silence();
        return false;
      }
      // Invalidate all queued callbacks before notifying UI or speech.
      active = null;
      clearTimer();
      if (bout.mode === "spoken") {
        silence();
        if (mayAnnounce && safe(visible) && safe(eligible) && safe(voiceAvailable)) {
          terminalSpeech = safe(() => speak("Stop"));
        }
      }
      quiet(() => onCue("Stop"));
      quiet(() => onState("stopped", reason));
      return true;
    }
    function rand() {
      const value = random();
      if (!Number.isFinite(value) || value < 0 || value >= 1) throw new Error("invalid random input");
      return value;
    }
    function clock() {
      const value = now();
      if (!Number.isFinite(value) || value < 0) throw new Error("invalid clock");
      return value;
    }
    function queue(bout, time) {
      // A single scheduled pulse checks visibility/eligibility even between
      // cues. Never replay missed cues from a throttled/backgrounded tab.
      const wait = Math.max(1, Math.ceil(Math.min(CHECK_MS, bout.deadline-time,
        bout.nextCueAt-time)));
      if (timer !== null) clearTimer();
      timer = schedule(() => {
        if (active !== bout) return;
        timer = null;
        tick(bout);
      }, wait);
      if (timer === null || timer === undefined) throw new Error("scheduler unavailable");
    }
    function tick(bout) {
      if (active !== bout) return;
      try {
        if (!safe(visible) || !safe(eligible)) { stop("inactive"); return; }
        if (bout.mode === "spoken" && !safe(voiceAvailable)) { stop("voice-unavailable"); return; }
        const t = clock();
        // A reversed clock or unexpectedly late callback means timing is no
        // longer reliable. End rather than catch up or add movement volume.
        if (t < bout.lastAt) { stop("clock"); return; }
        bout.lastAt = t;
        if (t >= bout.deadline) { stop("expired", true); return; }
        if (t >= bout.nextCueAt) {
          if (t - bout.nextCueAt > 500) { stop("timing-interrupted", true); return; }
          // First cue is directional. Later Stop is a real early termination,
          // not a rest-clock mutation. Never repeat the last direction.
          const choices = CUES.filter(cue => cue !== bout.lastCue &&
            (cue !== "Stop" || bout.count > 0) &&
            (cue !== "Backward" || bout.backward));
          const cue = choices[Math.floor(rand() * choices.length)];
          if (cue === "Stop") { stop("stop-cue", true); return; }
          // Resolve the next delay *before* emitting movement; invalid RNG
          // cannot leave a partially initialized live bout.
          const count = bout.count + 1;
          const [lo, hi] = GAPS[bout.level];
          const gap = lo + Math.floor(rand() * (hi - lo + 1));
          bout.count = count;
          bout.lastCue = cue;
          bout.nextCueAt = count >= MAX_DIRECTION_CUES ? bout.deadline : Math.min(t + gap, bout.deadline);
          if (bout.mode === "spoken" && !safe(() => speak(cue))) {
            stop("voice-unavailable"); return;
          }
          onCue(cue);
        }
        if (active === bout) queue(bout, t);
      } catch {
        stop("unavailable");
      }
    }

    function start(config) {
      if (active || !config || typeof config !== "object") return false;
      const {difficulty, maxDifficulty, durationSeconds, mode, spaceConfirmed,
        stationaryConfirmed, audioConfirmed, allowBackward} = config;
      const level = LEVELS.indexOf(difficulty), maximum = LEVELS.indexOf(maxDifficulty);
      if (level < 0 || maximum < level || !Number.isInteger(durationSeconds) ||
          durationSeconds < 5 || durationSeconds > 10 || spaceConfirmed !== true ||
          (mode !== "visual" && mode !== "spoken") ||
          (mode === "visual" && stationaryConfirmed !== true) ||
          (mode === "spoken" && (audioConfirmed !== true || !safe(voiceAvailable))) ||
          !safe(eligible) || !safe(visible)) return false;
      if ([now,random,schedule,unschedule,onCue,onState].some(fn => typeof fn !== "function")) return false;
      if (mode === "spoken" && (typeof speak !== "function" || typeof stopSpeech !== "function")) return false;
      try {
        if (terminalSpeech) silence();
        const t = clock();
        // Initial one-second get-ready delay; not counted in movement time.
        const first = t + 1000;
        if (!Number.isFinite(first + durationSeconds * 1000) || first <= t ||
            first + durationSeconds * 1000 <= first) return false;
        const bout = {id:++nextId, mode, level, deadline:first + durationSeconds * 1000,
          nextCueAt:first, lastAt:t, count:0, lastCue:null,
          backward:level === 2 && allowBackward === true};
        active = bout;
        onState("running", "get-ready");
        // If starting the display synchronously canceled, don't revive it.
        if (active !== bout) return false;
        queue(bout, t);
        return active === bout;
      } catch {
        stop("unavailable");
        return false;
      }
    }
    return Object.freeze({
      start,
      stop:() => stop("manual-stop", true),
      cancel:() => stop("inactive"),
      running:() => active !== null
    });
  }

  // Optional browser adapter. Fixed DOM strings only; no storage, networking,
  // journal, movement sensing or speech recognition. Visual mode is an in-place
  // pointing/coordination alternative; spoken mode allows short controlled
  // steps in cleared space. It cannot verify actual audibility or biomechanics.
  let mounted = null;
  function cancelActive() {
    if (mounted) mounted.dispose();
  }
  function mount(root, config) {
    cancelActive();
    if (!root || root.isConnected !== true || typeof root.querySelector !== "function" || !config || typeof config.isEligible !== "function" ||
        !LEVELS.includes(config.maxDifficulty) || !Number.isInteger(config.durationSeconds) ||
        config.durationSeconds < 5 || config.durationSeconds > 10 ||
        !safe(config.isEligible)) return null;
    const limit = LEVELS.indexOf(config.maxDifficulty);
    root.innerHTML = '<section aria-label="REACT cue drill">'+
      '<p>Move with control, not speed. Clear the floor in every permitted direction and place your phone securely. Stop if a cue is missing or you feel pain. For spoken cues, take one controlled step, brake and reset. For visual cues, stay in place and point. Never sprint backwards or jump in response to a cue.</p>'+
      '<label>Difficulty <select data-react-level>'+LEVELS.slice(0,limit+1).map(level =>
        '<option value="'+level+'">'+level[0].toUpperCase()+level.slice(1)+'</option>').join("")+'</select></label>'+
      '<label>Cues <select data-react-channel><option value="visual">Visual (stay in place and point)</option><option value="spoken">Spoken + visual (controlled steps)</option></select></label>'+
      '<p>Spoken cues use your existing opt-in Workout setting and may pause music. Test them before moving; keep the app visible. Stop if you cannot hear the cue.</p>'+
      '<label><input type="checkbox" data-react-space> Space is clear; I can stop safely.</label>'+
      '<label data-react-visual-confirm><input type="checkbox" data-react-stationary> I will remain in place for visual cues.</label>'+
      '<button type="button" class="button" data-react-audio-test hidden>Test spoken cue</button>'+
      '<label data-react-heard-label hidden><input type="checkbox" data-react-heard disabled> I heard the test clearly.</label>'+
      '<h2 role="status" aria-live="polite" data-react-status>Ready for a controlled '+config.durationSeconds+'-second bout.</h2>'+
      '<h2 aria-hidden="true" data-react-symbol></h2>'+
      '<button type="button" class="button primary" data-react-start>Start</button> '+
      '<button type="button" class="button" data-react-stop disabled>Stop</button>'+
      '<p>No automatic logging. Rest fully between bouts and confirm your own result in the exercise card.</p></section>';
    const q = name => root.querySelector("[data-react-"+name+"]");
    const level = q("level"), channel = q("channel"), space = q("space"), stationary = q("stationary"),
      heard = q("heard"), test = q("audio-test"), start = q("start"), stop = q("stop"),
      status = q("status"), symbol = q("symbol");
    let tested = false, disposed = false, ownsTestSpeech = false;
    const listeners = [];
    function bind(target, event, fn) {
      target.addEventListener(event, fn);
      listeners.push(() => target.removeEventListener(event, fn));
    }
    const available = () => typeof cgaVoiceOn === "function" && cgaVoiceOn() === true &&
      typeof cgaSpeak === "function" && typeof window.speechSynthesis?.cancel === "function" &&
      typeof SpeechSynthesisUtterance === "function";
    const cancelSpeech = () => window.speechSynthesis?.cancel();
    const controller = create({
      now:() => performance.now(), random:Math.random,
      schedule:(fn, ms) => setTimeout(fn, ms), unschedule:id => clearTimeout(id),
      eligible:() => !disposed && root.isConnected === true && config.isEligible() === true,
      visible:() => document.visibilityState === "visible",
      voiceAvailable:available,
      speak:text => cgaSpeak(text), stopSpeech:cancelSpeech,
      onCue:cue => { status.textContent = cue; symbol.textContent = SYMBOLS[cue]; },
      onState:(state,reason) => {
        const running = state === "running";
        for (const input of [start, level, channel, space, stationary, test]) input.disabled = running;
        heard.disabled = running || !tested;
        stop.disabled = !running;
        if (running) { status.textContent = "Get ready. Move only on the cue."; symbol.textContent = ""; }
        else {
          status.textContent = reason === "voice-unavailable" ? "Stop. Spoken cues unavailable; use the stationary visual alternative." :
            "Stop. Recover fully before the next bout.";
          symbol.textContent = SYMBOLS.Stop;
          tested = false; heard.checked = false; heard.disabled = true;
          space.checked = false; stationary.checked = false;
        }
      }
    });
    function clearTest() {
      if (ownsTestSpeech) quiet(cancelSpeech);
      ownsTestSpeech = false; tested = false; heard.checked = false; heard.disabled = true;
    }
    function changeChannel() {
      clearTest();
      const spoken = channel.value === "spoken";
      test.hidden = !spoken;
      q("heard-label").hidden = !spoken;
      q("visual-confirm").hidden = spoken;
    }
    function dispose() {
      if (disposed) return;
      disposed = true;
      controller.cancel();
      clearTest();
      for (const remove of listeners.splice(0)) quiet(remove);
      start.disabled = true; stop.disabled = true;
      status.textContent = "Stop. Drill ended.";
      symbol.textContent = SYMBOLS.Stop;
      if (mounted?.root === root) mounted = null;
    }
    bind(channel,"change", () => { controller.cancel(); changeChannel(); });
    bind(test,"click", event => {
      event.stopPropagation();
      if (disposed || controller.running()) return;
      clearTest();
      if (!safe(config.isEligible) || document.visibilityState !== "visible" || !safe(available)) {
        status.textContent = "Spoken cues are off or unavailable. Enable them in Workout settings or select stationary visual cues.";
        return;
      }
      tested = safe(() => cgaSpeak("Test cue. Stop."));
      ownsTestSpeech = tested; heard.disabled = !tested;
      status.textContent = tested ? "Tick confirmation only if you heard the test." : "No speech available; select stationary visual cues.";
    });
    bind(start,"click", event => {
      event.stopPropagation();
      if (controller.running()) return;
      const audioConfirmed = tested && heard.checked === true;
      clearTest();
      if (!controller.start({
        difficulty:level.value, maxDifficulty:config.maxDifficulty,
        durationSeconds:config.durationSeconds, mode:channel.value,
        spaceConfirmed:space.checked, stationaryConfirmed:stationary.checked,
        audioConfirmed, allowBackward:config.allowBackward === true
      })) status.textContent = "Cannot start. Confirm a clear space and the selected cue mode while this drill is active.";
    });
    bind(stop,"click", event => { event.stopPropagation(); controller.stop(); });
    bind(document,"visibilitychange", () => { if (document.visibilityState !== "visible") dispose(); });
    bind(window,"pagehide",dispose);
    bind(window,"hashchange",dispose);
    bind(document,"keydown", event => { if (event.key === "Escape") dispose(); });
    mounted = {root,dispose};
    return Object.freeze({dispose, running:controller.running});
  }
  return Object.freeze({create,mount,cancelActive});
})();

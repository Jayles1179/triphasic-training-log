/* CGA Tempo Bar — original implementation. Pure engine (testable) + UI mount.
   Tempo format "eccentric-isometric-concentric" seconds, e.g. "3-1-2".
   Phases: Lower (eccentric) -> Hold (isometric) -> Lift (concentric). Zero phases skipped. */
(function (global) {
  "use strict";
  function parseTempo(t) {
    var p = String(t).split("-").map(Number);
    if (p.length !== 3 || p.some(function (n) { return !isFinite(n) || n < 0; })) throw new Error("bad tempo: " + t);
    return { eccentric: p[0], isometric: p[1], concentric: p[2] };
  }
  function phasesOf(t) {
    var d = parseTempo(t), out = [];
    if (d.eccentric > 0) out.push({ key: "eccentric", label: "LOWER", seconds: d.eccentric });
    if (d.isometric > 0) out.push({ key: "isometric", label: "HOLD", seconds: d.isometric });
    if (d.concentric > 0) out.push({ key: "concentric", label: "LIFT", seconds: d.concentric });
    return out;
  }
  function repSeconds(t) { return phasesOf(t).reduce(function (a, p) { return a + p.seconds; }, 0); }

  /* Traveling-line position: 0 = top of screen, 1 = bottom. Vertical
     position maps to rep position — the line falls during LOWER (client
     follows the fall), holds at the bottom during HOLD, rises during LIFT,
     and the rep completes back at the top. Pure function of engine state,
     so position derives from elapsed time, never frame count. */
  function linePosition(s) {
    if (!s || s.finished) return 0;
    if (!s.phase) return 0.5; // zero-tempo carry: line rests mid-screen, TUT counts up
    var p = Math.min(1, Math.max(0, s.phaseProgress || 0));
    if (s.phase.key === "eccentric") return p;
    if (s.phase.key === "isometric") return 1;
    return 1 - p; // concentric
  }

  /* Engine: deterministic state from accumulated active milliseconds.
     now() injectable for tests. Pause freezes accumulation. */
  function createEngine(opts) {
    opts = opts || {};
    var tempo = opts.tempo || "3-1-2", targetReps = opts.targetReps || 8;
    var now = opts.now || function () { return Date.now(); };
    var running = false, startedAt = 0, accumulatedMs = 0, finished = false;
    function activeMs() { return accumulatedMs + (running ? now() - startedAt : 0); }
    function state() {
      var phases = phasesOf(tempo), repMs = repSeconds(tempo) * 1000;
      var ms = activeMs();
      if (repMs === 0) { var zs = { running: running, finished: finished, phase: null, phaseIndex: -1,
        phaseElapsedMs: 0, phaseTotalMs: 0, phaseProgress: 0, rep: 0, repsCompleted: 0, targetReps: targetReps,
        tutMs: ms, countInPhase: 0, tempo: tempo }; zs.linePosition = linePosition(zs); return zs; }
      var totalMs = repMs * targetReps;
      var done = ms >= totalMs;
      var clamped = Math.min(ms, totalMs - 1);
      var rep = Math.floor(clamped / repMs);
      var inRep = clamped - rep * repMs, acc = 0, idx = 0;
      while (idx < phases.length - 1 && inRep >= acc + phases[idx].seconds * 1000) { acc += phases[idx].seconds * 1000; idx++; }
      var ph = phases[idx], phMs = ph.seconds * 1000, phEl = inRep - acc;
      var out = { running: running, finished: done, phase: ph, phaseIndex: idx, phases: phases,
        phaseElapsedMs: phEl, phaseTotalMs: phMs, phaseProgress: phMs ? phEl / phMs : 0,
        rep: done ? targetReps : rep + 1, repsCompleted: done ? targetReps : rep,
        targetReps: targetReps, tutMs: Math.min(ms, totalMs),
        countInPhase: Math.floor(phEl / 1000) + 1, tempo: tempo };
      out.linePosition = linePosition(out);
      return out;
    }
    return {
      start: function () { if (!running && !state().finished) { running = true; startedAt = now(); } },
      pause: function () { if (running) { accumulatedMs = activeMs(); running = false; } },
      reset: function () { running = false; accumulatedMs = 0; finished = false; },
      setTempo: function (t) { parseTempo(t); tempo = t; },
      setTargetReps: function (n) { targetReps = Math.max(1, n | 0); },
      state: state
    };
  }

  /* UI mount: large type, high contrast, thumb targets, mute, reduced-motion aware. */
  function mount(el, opts) {
    opts = opts || {};
    var engine = createEngine(opts), raf = 0, lastPhaseKey = "", muted = !!opts.muted, overlay = null;
    var reduced = global.matchMedia && global.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.innerHTML =
      '<div class="tb" role="timer" aria-label="Tempo bar">' +
      '<div class="tb-top"><span class="tb-phase">READY</span><span class="tb-count"></span></div>' +
      '<div class="tb-track"></div>' +
      '<div class="tb-meta"><span class="tb-rep"></span><span class="tb-tut"></span></div>' +
      '<div class="tb-controls">' +
      '<button type="button" class="tb-btn tb-follow">Follow the line</button>' +
      '<button type="button" class="tb-btn tb-main">Start set</button>' +
      '<button type="button" class="tb-btn tb-reset">Reset</button>' +
      '<button type="button" class="tb-btn tb-mute" aria-pressed="' + muted + '">' + (muted ? "Cues off" : "Cues on") + '</button>' +
      '</div></div>';
    var phaseEl = el.querySelector(".tb-phase"), countEl = el.querySelector(".tb-count"),
        trackEl = el.querySelector(".tb-track"), repEl = el.querySelector(".tb-rep"),
        tutEl = el.querySelector(".tb-tut"), mainBtn = el.querySelector(".tb-main");
    function buildTrack(phases) {
      trackEl.innerHTML = phases.map(function (p) {
        return '<div class="tb-seg tb-' + p.key + '" style="flex:' + p.seconds + '">' +
               '<div class="tb-fill"></div><span>' + p.label + " " + p.seconds + 's</span></div>';
      }).join("");
    }
    function cue() {
      // Vibration + visual phase change only: CGA's served source carries no
      // audio playback (rest-alert standing rule), so cues stay silent.
      if (muted) return;
      try { if (navigator.vibrate) navigator.vibrate(35); } catch (e) { /* cues are optional */ }
    }
    /* Full-screen focus mode: a glowing ember line travels down the screen
       during LOWER — the client follows the fall — holds at the bottom, then
       rises during LIFT. Position comes from elapsed time via
       state.linePosition, rendered each animation frame. Tap anywhere to
       pause/resume; Log set and Exit stay reachable. Reduced motion: the
       line rests at the phase endpoint and the phase word + count carry it. */
    function openOverlay() {
      if (overlay) return;
      overlay = document.createElement("div");
      overlay.className = "tb-focus";
      overlay.setAttribute("role", "dialog");
      overlay.setAttribute("aria-label", "Tempo line. Tap to pause or resume.");
      overlay.innerHTML =
        '<div class="tb-focus-hud"><span class="tb-focus-phase">READY</span>' +
        '<span class="tb-focus-count"></span></div>' +
        '<div class="tb-focus-meta"><span class="tb-focus-rep"></span><span class="tb-focus-tut"></span></div>' +
        '<div class="tb-focus-field"><div class="tb-focus-line"></div></div>' +
        '<div class="tb-focus-controls">' +
        '<button type="button" class="tb-btn tb-focus-exit">Exit</button>' +
        '<button type="button" class="tb-btn tb-focus-mute" aria-pressed="' + muted + '">' + (muted ? "Cues off" : "Cues on") + '</button>' +
        '<button type="button" class="tb-btn tb-main tb-focus-main">Start set</button>' +
        '</div>';
      document.body.appendChild(overlay);
      document.body.classList.add("tb-focus-open");
      overlay.addEventListener("click", function () { toggleMain(); });
      overlay.querySelector(".tb-focus-exit").addEventListener("click", function (ev) {
        ev.stopPropagation(); closeOverlay();
      });
      overlay.querySelector(".tb-focus-mute").addEventListener("click", function (ev) {
        ev.stopPropagation(); toggleMute(ev.target);
      });
      overlay.querySelector(".tb-focus-main").addEventListener("click", function (ev) {
        ev.stopPropagation(); toggleMain();
      });
      render();
    }
    function closeOverlay() {
      if (!overlay) return;
      var s = engine.state();
      if (s.running) { engine.pause(); cancelAnimationFrame(raf); }
      overlay.remove(); overlay = null;
      document.body.classList.remove("tb-focus-open");
      render();
    }
    function renderOverlay(s) {
      if (!overlay) return;
      var pos = s.linePosition;
      if (reduced && s.phase && !s.finished)
        pos = s.phase.key === "concentric" ? 0 : 1;
      overlay.querySelector(".tb-focus-line").style.top = (pos * 100) + "%";
      overlay.querySelector(".tb-focus-phase").textContent =
        s.finished ? "SET DONE" : (s.phase ? s.phase.label : (s.running || s.tutMs > 0 ? "HOLD" : "READY"));
      overlay.querySelector(".tb-focus-count").textContent =
        s.phase && !s.finished && (s.running || s.tutMs > 0) ? s.countInPhase : "";
      overlay.querySelector(".tb-focus-rep").textContent =
        s.phase ? "Rep " + Math.min(s.rep, s.targetReps) + " / " + s.targetReps : "Carry — time under tension";
      overlay.querySelector(".tb-focus-tut").textContent = "TUT " + Math.floor(s.tutMs / 1000) + "s";
      overlay.querySelector(".tb-focus-main").textContent = mainLabel(s);
      overlay.classList.toggle("tb-focus-paused", !s.running && s.tutMs > 0 && !s.finished);
    }
    function mainLabel(s) {
      return s.finished || (repSeconds(s.tempo) === 0 && s.tutMs > 0) ? "Log set" :
        (s.running ? "Pause" : (s.tutMs > 0 ? "Resume" : "Start set"));
    }
    function toggleMute(btn) {
      muted = !muted;
      var label = muted ? "Cues off" : "Cues on";
      el.querySelector(".tb-mute").textContent = label;
      el.querySelector(".tb-mute").setAttribute("aria-pressed", String(muted));
      if (btn) { btn.textContent = label; btn.setAttribute("aria-pressed", String(muted)); }
      if (overlay) {
        var om = overlay.querySelector(".tb-focus-mute");
        om.textContent = label; om.setAttribute("aria-pressed", String(muted));
      }
    }
    function toggleMain() {
      var s = engine.state();
      if (s.finished || (repSeconds(s.tempo) === 0 && s.tutMs > 0)) {
        if (opts.onLogSet) opts.onLogSet(s);
        engine.reset(); lastPhaseKey = ""; buildTrack(phasesOf(s.tempo));
        if (overlay) { overlay.remove(); overlay = null; document.body.classList.remove("tb-focus-open"); }
        render(); return;
      }
      if (s.running) { engine.pause(); cancelAnimationFrame(raf); render(); }
      else { engine.start(); raf = requestAnimationFrame(render); }
    }
    function render() {
      var s = engine.state();
      if (!trackEl.children.length && s.phases) buildTrack(s.phases);
      phaseEl.textContent = s.finished ? "SET DONE" : (s.phase ? s.phase.label : "READY");
      countEl.textContent = s.phase && !s.finished ? s.countInPhase : "";
      repEl.textContent = "Rep " + Math.min(s.rep, s.targetReps) + " / " + s.targetReps;
      tutEl.textContent = "TUT " + Math.floor(s.tutMs / 1000) + "s";
      mainBtn.textContent = mainLabel(s);
      renderOverlay(s);
      var fills = trackEl.querySelectorAll(".tb-fill");
      fills.forEach(function (f, i) {
        f.style.width = (i < s.phaseIndex || s.finished) ? "100%" :
          (i === s.phaseIndex ? (reduced ? (s.phaseProgress > 0 ? "100%" : "0%") : (s.phaseProgress * 100) + "%") : "0%");
      });
      var key = s.repsCompleted + ":" + s.phaseIndex + ":" + s.finished;
      if (s.running && key !== lastPhaseKey) { if (lastPhaseKey) cue(); lastPhaseKey = key; }
      if (s.running) raf = requestAnimationFrame(render);
    }
    mainBtn.addEventListener("click", toggleMain);
    el.querySelector(".tb-follow").addEventListener("click", openOverlay);
    el.querySelector(".tb-reset").addEventListener("click", function () {
      engine.reset(); lastPhaseKey = ""; cancelAnimationFrame(raf);
      buildTrack(phasesOf(engine.state().tempo)); render();
    });
    el.querySelector(".tb-mute").addEventListener("click", function (ev) { toggleMute(ev.target); });
    buildTrack(phasesOf(engine.state().tempo)); render();
    return { engine: engine, setExercise: function (tempo, reps) {
      engine.reset(); engine.setTempo(tempo); if (reps) engine.setTargetReps(reps);
      lastPhaseKey = ""; buildTrack(phasesOf(tempo)); render(); } };
  }
  var api = { parseTempo: parseTempo, phasesOf: phasesOf, repSeconds: repSeconds,
              linePosition: linePosition, createEngine: createEngine, mount: mount };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.CGATempoBar = api;
})(typeof window !== "undefined" ? window : globalThis);

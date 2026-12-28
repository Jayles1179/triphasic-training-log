let state = {...emptyJournal(), week:0, day:0, ...journalCache.state};
let storageAvailable = true;
const view = document.querySelector("#view");
const statusLine = document.querySelector("#status");
let activeRest;
let cgaRestScopeToken = null, cgaRestHydrated = false, cgaRestSignature = "";
// Presentation only: the last successfully completed set, not a new journal field.
let lastSetEffort = null;
let timerTick;
const restedSets = new Set();
// Traffic-light set flow (first-client survey fix, all programs): when
// a set's Done lands, the completed set's card wears the resting
// treatment (red — the rest timer's own color language) and the next
// unlogged set in the page's sequence wears the up-next treatment
// (green) and arrives pre-filled from its own exercise's last completed
// set. The marks are view state keyed like the rest keys, so a
// re-render re-applies them; the colors advance on the next Done — the
// previous red card settles back to neutral then, while a card whose
// rest expired keeps its own rest-expired treatment, unchanged. Focus
// never moves into an input on the advance: on iOS that would pop the
// keyboard uninvited, so the advance is scroll + highlight only (the
// Done button keeps focus, as it always has).
let flowRestingKey = null;
let flowNextKey = null;
const flowCardKey = card =>
  `${keyFor(state.week,state.day)}:${card.dataset.rowLogKey}:${card.dataset.rowSet}`;
let workoutTick;
// "Send to Apple Health on finish" (v35): Jason's standing rule is
// that the box stays ticked — on every program that offers the
// hand-off and on every future one — so the shared finish panel
// renders it checked by default, and this set remembers only the
// sessions where the trainee deliberately unticked it. Finishing a
// workout clears that session's entry, so the next workout starts
// ticked again. Programs with no hand-off (healthExportEnabled false)
// never render the box at all; that is unchanged.
const healthExportOptOuts = new Set();
const rpeProgram = typeof programMeta !== "undefined" && programMeta.program === "rpe";
const athleteProgram = typeof programMeta !== "undefined" && programMeta.program === "athlete";
const furnaceProgram = typeof programMeta !== "undefined" && programMeta.program === "furnace";
const conjugateProgram = typeof programMeta !== "undefined" && programMeta.program === "conjugate";
// The readiness templates (RPE, Athlete and Furnace) share the template
// chrome: setup panel, check-in picker, band banner and modality
// toggle. The Apple Health hand-off stays RPE-only (athlete v1 and
// furnace v1 have none). Furnace sessions render through their own
// circuit panel (timer + score) instead of the set-logging body.
// Conjugate joins the same chrome (its check-in is a guardrail only —
// the module's sessions never restructure by band), with its own
// setup section, ME panel and A/B accessory pairing below, every piece
// gated on conjugateProgram so the other programs render untouched.
const functionalProgram = typeof programMeta !== "undefined" && programMeta.program === "functional";
const essentialsProgram = typeof programMeta !== "undefined" && programMeta.program === "essentials";
const alloyProgram = typeof programMeta !== "undefined" && programMeta.program === "alloy";
const tutProgram = typeof programMeta !== "undefined" && programMeta.program === "tut";
const ignitionProgram = typeof programMeta !== "undefined" && programMeta.program === "ignition";
const cobaltProgram = typeof programMeta !== "undefined" && programMeta.program === "cobalt";
const templateProgram = cobaltProgram || ignitionProgram || rpeProgram || athleteProgram || furnaceProgram || conjugateProgram || functionalProgram || essentialsProgram || alloyProgram || tutProgram;
// The control-room preview keeps its journal in memory and disables trainer writes and Apple Health hand-off.
const previewActive = () => typeof previewMode !== "undefined" && previewMode;
// PWA update safety (Issue #122): pwa-update.js reads this before it may
// activate a waiting service worker or reload. Any active/paused workout,
// end-of-workout flow or readiness draft defers the update.
globalThis.cgaPwaSafetyState = () => ({
  // Only a workout touched within 12h blocks updates; an abandoned
  // unfinished session from days ago must not defer updates forever.
  activeWorkout: Object.entries(state.sessions ?? {}).some(([slot,r]) => {
    if (!r || r.finished) return false;
    const circuitPaused=r.circuitElapsedMs!=null&&!r.circuitStartedAt;
    const touched = Math.max(Number(r.workoutStartedAt) || 0,
      Number(r.workoutPausedAt) || 0, Number(r.circuitStartedAt) || 0,
      circuitPaused ? Number(r.workoutLastActiveAt)||0 : 0);
    // Older paused Furnace rows did not stamp activity. An unfinished
    // paused circuit on the current day is not safe to reload.
    if(circuitPaused&&!touched)return slot===keyFor(state.week,state.day);
    return touched > 0 && Date.now() - touched < 12 * 60 * 60 * 1000;
  }),
  endFlow: typeof cgaEndStage !== "undefined" && cgaEndStage != null,
  readinessDraft: typeof cgaPreflightDraft !== "undefined" && cgaPreflightDraft != null
});
const triphasicProgram = typeof programMeta !== "undefined" && programMeta.program === "triphasic";
// RPE template: whether the one-time Shortcut setup steps are expanded in
// the setup panel (view state only — opened automatically the first time
// the Apple Health checkbox is ticked, re-openable from the same panel).
let rpeHealthSetupOpen = false;
// Whether the Avg RPE breakdown is expanded under the finish row (view
// state only, shared by all three programs — nothing is journaled).
let avgRpeBreakdownOpen = false;
// Plain-language explainers (first-client survey fix, all programs):
// the cousin forgot what RPE stood for mid-session, so the labels a
// client can trip over — RPE on the set rows and the check-in's workday
// row, the tier/band on the check-in and the deployed banner — carry a
// small "i" button that opens one shared panel with the explanation.
// The copy is static and lives here, once; which tip is open is view
// state only, and a closed tip changes no layout.
const infoTips = {
  rpe: { title: "What is RPE?",
    body: "RPE stands for Rate of Perceived Exertion — a 1–10 rating of how hard a set feels, judged by the reps you had left. Log the set you just did, honestly — the number steers the next set's suggested weight and the next session's starting load.",
    // The full explainer (v11): the color-coded scale, how the logged
    // number moves the weight, typical targets and the cardio talk
    // test. Rendered as structured HTML by infoPanelHTML; the plain
    // body above stays as the text fallback.
    bodyHTML: `<p>RPE stands for <strong>Rate of Perceived Exertion</strong> — a 1–10 rating of how hard a set feels. Judge it by the reps you had left:</p>
<div class="rpe-scale">
<div class="rpe-row z-red"><b>10</b><span>All-out, max effort</span><em>0 left</em></div>
<div class="rpe-row z-red"><b>9</b><span>Very hard</span><em>1 left</em></div>
<div class="rpe-row z-amber"><b>8</b><span>Hard, bar slowing</span><em>2 left</em></div>
<div class="rpe-row z-amber"><b>7</b><span>Challenging, reps still fast</span><em>3 left</em></div>
<div class="rpe-row z-teal"><b>6</b><span>Moderate</span><em>4 left</em></div>
<div class="rpe-row z-teal"><b>5</b><span>Comfortable work</span><em>5+ left</em></div>
<div class="rpe-row z-teal"><b>3–4</b><span>Easy, can chat</span><em></em></div>
<div class="rpe-row z-teal"><b>1–2</b><span>Very light, warm-up</span><em></em></div>
</div>
<p>The colors describe effort, not whether you passed the set. Follow your prescribed effort limit.</p>
<p><strong>How the weight moves:</strong> “Squat 3×5 @ RPE 8” means pick a weight where you finish each set with about 2 reps left. Log RPE after each set — the app sets the next set's weight from it: under the day's cap it goes up, over the cap it comes down, and missed reps bring it down too, however easy the set felt. When the same weight feels easier week to week, you're getting stronger.</p>
<p><strong>Typical targets:</strong> warm-ups and technique 5–6 · muscle building 7–9 · strength 7–9, with an occasional top set at 9–10 · beginners 6–8 while you learn to judge reps left.</p>
<p><strong>Cardio — the talk test:</strong> 3–4 full conversation · 5–6 short sentences · 7–8 a few words at a time · 9–10 can't talk.</p>
<p>Readiness-template days carry an RPE cap (HIGH 8 · MID 7 · LOW 6): sets should stay at or under the cap, and the app eases the weight when one goes over. The older Borg scale runs 6–20 (roughly heart rate ÷ 10) — 1–10 is the gym standard.</p>` },
  band: { title: "HIGH, MID and LOW days",
    body: "Your check-in answers pick one of three levels for today. HIGH is the full workout — the main barbell lift for all its sets, kept at effort 8 or below. MID is a lighter version — the main lift, then a dumbbell or kettlebell circuit, kept at effort 7 or below. LOW is an easy day — a bodyweight circuit and stretching, effort 6 or below. A LOW day still counts: it moves you forward in the program and is never a failed day." }
};
// Conjugate's plain-language explainers (design §1A) live in its
// program module; they join the shared map only when that module is
// the loaded one, so the other programs' tip map is exactly as before.
if (typeof conjInfoTips !== "undefined") Object.assign(infoTips, conjInfoTips);
if (essentialsProgram) {
  infoTips.band.body = "HIGH: up to two controlled sets, RPE 7 maximum. MID: up to two sets at RPE 6. LOW: one easy bodyweight set at RPE 5 or less. Weeks 4 and 8 lower the caps by one point. Skip training when the check-in records pain.";
  infoTips.rpe.bodyHTML = `<p>RPE is Rate of Perceived Exertion, a 1–10 rating of how hard a set feels. RPE 7 means about three good reps left, RPE 6 about four, and RPE 5 about five or more.</p>
<p>Stay within the cap shown for this exercise. The next-set suggestion holds or lowers your load based on your reps and effort. Consider the smallest available increase only after two comfortable sessions.</p>
<p>Keep optional conditioning at a pace that lets you speak in full sentences.</p>`;
}
if (functionalProgram) infoTips.band.body = "HIGH: full power and paired strength work. MID: fewer sets and lower effort limits. LOW: supported, low-impact movement with no jumps. If something hurts, stop and swap it.";
if (tutProgram) infoTips.band.body = "HIGH: the full PULSE workout at the timed pace. MID: one set fewer and 10–20% lighter, same timed pace. LOW: the lightest version — fewer sets, easy weights, same timed pace. If something hurts, stop and swap it.";
if (alloyProgram) infoTips.band.body = "HIGH: a quick power exercise, the heavy main lift at effort 8 or below, a single-leg pair and the full cardio finisher. MID: fewer sets, effort 7 or below, a 6-minute finisher. LOW: bodyweight strength and balance only — no jumps, no finisher. If something hurts, stop and swap it.";
if (ignitionProgram) infoTips.band.body = "HIGH: a heavy set, then a fast movement, with full rest; only experienced, cleared lifters use jumps or throws. MID: fast movements that keep your feet on the ground, lighter weights and fewer rounds. LOW: slow, controlled bodyweight work only. Lighter weeks also keep your feet on the ground. Stop if something hurts or you slow down noticeably.";
if (cobaltProgram) infoTips.band.body = "HIGH: the main lift and two stretch-focused pairs, three sets each at effort 8 or below; in weeks 5–7 some last sets add a few half reps in the stretch. MID: the same exercises, two sets on the accessories, effort 7 or below. LOW: bodyweight only, slow with a pause at the bottom. Week 4 keeps the sets but lightens the weights; week 8 halves the sets and retests the main lift. If something hurts, stop and swap it.";
let openInfoTip = null;
function infoButtonHTML(tip) {
  return `<button type="button" class="info-tip-button" data-info-tip="${tip}" aria-expanded="${openInfoTip===tip}" aria-label="What does this mean?">i</button>`;
}
// ---- Shared modal component (Issue #255) ----------------------------------
// One dismissal standard for every informational panel, pop-up and shadow
// box. Markup contract: a native <dialog class="cga-modal"> holding
// .cga-modal-shell > .cga-modal-head (title + visible X with
// data-cga-modal-close), .cga-modal-body (the only scrolling region) and
// .cga-modal-foot (fixed primary action, usually "Got it"). The native
// dialog supplies the backdrop and focus containment; this component adds
// the safe-area geometry, a body scroll lock that restores the exact workout
// position, focus restoration to the trigger and a Tab loop for older
// browsers. Opening or closing a modal never calls render() and never
// touches logged sets, weights, RPE values or timer state.
const cgaModalState = new WeakMap();
const cgaOpenModals = [];
let cgaModalScrollLock = null;
const CGA_MODAL_FOCUS = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';
// Live countdown in the shared modal header (Refs #169, Claude FAIL on
// 67f0d469): the RPE tip / Workout settings / demo panels cover the timer
// dock completely, so every shared .cga-modal head carries a compact
// read-only mirror of the dock clock while a rest, timed set or FURNACE
// circuit is active. It is painted only by the existing tickers
// (updateTimer, syncCircuitClock, the set-timer tick via
// cgaPaintDockSetTimer) from the already-painted dock outputs: no second
// timer, no new state, no cues, and aria-hidden so screen readers keep
// hearing only the dock's own labels, never a per-second duplicate.
// Hidden when no timer is active, so
// screening/pre-flight and idle panels are unchanged.
function cgaLiveTimerSnapshot() {
  if (typeof document === "undefined") return null;
  const circuit = document.querySelector("#circuit-clock");
  if (circuit) {
    const dock = circuit.closest(".circuit-timer");
    const running = !!dock?.querySelector('[data-circuit-timer="pause"]');
    const resume = dock?.querySelector('[data-circuit-timer="start"]');
    const paused = !!resume && /resume/i.test(resume.textContent || "");
    const expired = !!dock?.classList.contains("circuit-expired");
    if (!running && !paused && !expired) return null;
    return { label: expired && !running ? "Circuit complete" : paused ? "Circuit paused" : "Circuit",
      time: (circuit.textContent || "").trim() };
  }
  const dock = document.querySelector(".workout-clock:not(.circuit-timer)");
  const label = (dock?.querySelector("#rest-label")?.textContent || "").trim();
  const time = (dock?.querySelector("#timer")?.textContent || "").trim();
  if (/^Rest( complete| paused)?\s*·/.test(label))
    return { label: label.split("·")[0].trim(), time };
  const setBox = document.querySelector(".set-card.up-next .cga-set-timer.running,.set-card.up-next .cga-set-timer.preparing")
    || document.querySelector(".set-card:not([hidden]) .cga-set-timer.running,.set-card:not([hidden]) .cga-set-timer.preparing");
  if (setBox) return { label: "Set timer", time: (setBox.querySelector("output")?.textContent || time).trim() };
  if (label === "Set timer") {
    // A paused timed set keeps its frozen countdown; a finished one does not.
    const pausedBox = [...document.querySelectorAll(".cga-set-timer:not(.complete)")].find(box =>
      /^Resume/.test(box.querySelector('[data-st="start"]')?.textContent || ""));
    if (pausedBox) return { label: "Set timer paused", time };
  }
  return null;
}
function cgaPaintModalTimers() {
  if (typeof document === "undefined") return;
  const chips = document.querySelectorAll("[data-cga-modal-timer],[data-cga-live-timer]");
  if (!chips.length) return;
  const snap = cgaLiveTimerSnapshot();
  for (const chip of chips) {
    chip.hidden = !snap;
    if (!snap) continue;
    const labelEl = chip.querySelector("[data-cga-modal-timer-label]");
    const timeEl = chip.querySelector("[data-cga-modal-timer-time]");
    if (labelEl && labelEl.textContent !== snap.label) labelEl.textContent = snap.label;
    if (timeEl && timeEl.textContent !== snap.time) timeEl.textContent = snap.time;
  }
}
function cgaModalTimerChip() {
  const chip = document.createElement("output");
  chip.className = "cga-modal-timer";
  chip.dataset.cgaModalTimer = "";
  chip.setAttribute("aria-hidden", "true");
  chip.hidden = true;
  const label = document.createElement("span");
  label.dataset.cgaModalTimerLabel = "";
  const time = document.createElement("strong");
  time.dataset.cgaModalTimerTime = "";
  chip.append(label, time);
  return chip;
}
function cgaLiveTimerChipHTML() {
  return `<output class="cga-modal-timer cga-live-timer" data-cga-live-timer aria-hidden="true" hidden><span data-cga-modal-timer-label></span><strong data-cga-modal-timer-time></strong></output>`;
}
function cgaEnsureModalTimer(dialog) {
  const head = dialog?.querySelector?.(".cga-modal-head");
  if (!head) return;
  if (!head.querySelector("[data-cga-modal-timer]")) {
    const chip = cgaModalTimerChip();
    const closer = head.querySelector(".cga-modal-x,[data-cga-modal-close]");
    if (closer) head.insertBefore(chip, closer); else head.appendChild(chip);
  }
  cgaPaintModalTimers();
}
function cgaModalFocusable(dialog) {
  return [...dialog.querySelectorAll(CGA_MODAL_FOCUS)].filter(el =>
    !el.hidden && !el.closest("[hidden]") && el.getAttribute("aria-hidden") !== "true" &&
    !el.closest("[inert]") && !el.closest("details:not([open])"));
}
function cgaModalLockScroll() {
  if (typeof document === "undefined" || cgaModalScrollLock) return;
  const y = typeof window !== "undefined" ? (window.scrollY || window.pageYOffset || 0) : 0;
  const x = typeof window !== "undefined" ? (window.scrollX || window.pageXOffset || 0) : 0;
  cgaModalScrollLock = { x, y };
  document.body.classList.add("cga-modal-open");
  document.body.style.top = `-${y}px`;
}
function cgaModalPruneOpen() {
  // A re-render can detach a dialog while it is still tracked as open.
  // Drop disconnected entries so the scroll lock can never outlive them.
  for (let i = cgaOpenModals.length - 1; i >= 0; i--) {
    const dialog = cgaOpenModals[i]?.dialog;
    if (dialog && dialog.isConnected) continue;
    cgaOpenModals.splice(i, 1);
    if (dialog) {
      cgaModalState.delete(dialog);
      if (dialog.open || dialog.hasAttribute("open")) {
        if (typeof dialog.close === "function") { try { dialog.close(); } catch {} }
        dialog.removeAttribute("open");
      }
    }
  }
}
function cgaModalUnlockScroll() {
  cgaModalPruneOpen();
  if (cgaOpenModals.length || !cgaModalScrollLock) return;
  const { x, y } = cgaModalScrollLock;
  cgaModalScrollLock = null;
  document.body.classList.remove("cga-modal-open");
  document.body.style.top = "";
  if (x || y) { try { window.scrollTo(x, y); } catch { /* jsdom and older browsers */ } }
}
function cgaModalRequestDismiss(dialog) {
  const state = cgaModalState.get(dialog);
  const dismiss = state?.options?.onDismiss;
  if (typeof dismiss === "function") dismiss();
  else cgaModalClose(dialog);
}
function cgaModalSetup(dialog, options = {}) {
  if (!dialog || dialog.dataset.cgaModalReady === "1") return;
  dialog.dataset.cgaModalReady = "1";
  dialog.setAttribute("aria-modal", dialog.getAttribute("aria-modal") || "true");
  if (!dialog.hasAttribute("tabindex")) dialog.tabIndex = -1;
  dialog.addEventListener("cancel", event => { event.preventDefault(); cgaModalRequestDismiss(dialog); });
  dialog.addEventListener("click", event => {
    if (event.target === dialog) {
      if (cgaModalState.get(dialog)?.options?.dismissBackdrop === false) return;
      cgaModalRequestDismiss(dialog);
      return;
    }
    const closer = event.target.closest?.("[data-cga-modal-close]");
    if (closer && dialog.contains(closer)) {
      event.preventDefault();
      cgaModalRequestDismiss(dialog);
    }
  });
  dialog.addEventListener("keydown", event => {
    if (event.key !== "Tab") return;
    const list = cgaModalFocusable(dialog);
    if (!list.length) return;
    const first = list[0], last = list[list.length - 1];
    const active = document.activeElement;
    if (event.shiftKey && (active === first || !dialog.contains(active))) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && (active === last || !dialog.contains(active))) { event.preventDefault(); first.focus(); }
  });
}
function cgaModalOpen(dialog, options = {}) {
  if (!dialog) return;
  cgaModalPruneOpen();
  cgaModalSetup(dialog, options);
  cgaEnsureModalTimer(dialog);
  if (dialog.open) { const prior = cgaModalState.get(dialog); if (prior) prior.options = options; return; }
  const active = document.activeElement;
  const returnFocus = options.returnFocus ?? (active && active !== document.body ? active : null);
  cgaModalState.set(dialog, { options, returnFocus });
  cgaOpenModals.push({ dialog });
  cgaModalLockScroll();
  dialog.hidden = false;
  if (typeof dialog.showModal === "function") {
    try { dialog.showModal(); } catch { dialog.setAttribute("open", ""); }
  } else dialog.setAttribute("open", "");
  if (options.initialFocus !== false) {
    const target = (options.initialFocus && typeof options.initialFocus === "string" ? dialog.querySelector(options.initialFocus) : options.initialFocus) ||
      dialog.querySelector("[data-cga-modal-close]") || cgaModalFocusable(dialog)[0] || dialog;
    try { target.focus({ preventScroll: true }); } catch { try { target.focus(); } catch {} }
  }
}
function cgaModalClose(dialog, options = {}) {
  if (!dialog) return;
  const state = cgaModalState.get(dialog);
  cgaModalState.delete(dialog);
  const index = cgaOpenModals.findIndex(entry => entry.dialog === dialog);
  if (index >= 0) cgaOpenModals.splice(index, 1);
  if (dialog.open || dialog.hasAttribute("open")) {
    if (typeof dialog.close === "function") { try { dialog.close(); } catch {} }
    dialog.removeAttribute("open");
  }
  dialog.hidden = true;
  cgaModalUnlockScroll();
  if (options.restoreFocus !== false) {
    const back = options.returnFocus || state?.returnFocus;
    if (back && back.isConnected && !back.disabled && typeof back.focus === "function") {
      try { back.focus({ preventScroll: true }); } catch { try { back.focus(); } catch {} }
    }
  }
}
function cgaCloseInfoTip(options = {}) {
  const dialog = document.getElementById("cga-info-modal");
  const returnFocus = dialog ? cgaModalState.get(dialog)?.returnFocus : null;
  openInfoTip = null;
  for (const button of document.querySelectorAll("[data-info-tip]")) button.setAttribute("aria-expanded", "false");
  if (!dialog) return;
  cgaModalClose(dialog, { restoreFocus: false });
  dialog.remove();
  if (options.restoreFocus !== false && returnFocus && returnFocus.isConnected && typeof returnFocus.focus === "function") {
    try { returnFocus.focus({ preventScroll: true }); } catch { returnFocus.focus(); }
  }
}
function cgaOpenInfoTip(tip, trigger) {
  const data = infoTips[tip];
  if (!data) return;
  const existing = document.getElementById("cga-info-modal");
  if (existing) {
    if (!trigger) trigger = cgaModalState.get(existing)?.returnFocus ?? null;
    cgaModalClose(existing, { restoreFocus: false });
    existing.remove();
  }
  openInfoTip = tip;
  const dialog = document.createElement("dialog");
  dialog.id = "cga-info-modal";
  dialog.className = "cga-modal info-tip-panel";
  dialog.setAttribute("aria-labelledby", "cga-info-title");
  dialog.setAttribute("aria-modal", "true");
  dialog.tabIndex = -1;
  const body = data.bodyHTML ?? `<p>${data.body}</p>`;
  dialog.innerHTML = `<div class="cga-modal-shell">
    <div class="cga-modal-head">
      <h2 id="cga-info-title">${data.title}</h2>
      <button type="button" class="cga-modal-x" data-cga-modal-close aria-label="Close ${escapeHTML(data.title)}"><span aria-hidden="true">✕</span></button>
    </div>
    <div class="cga-modal-body" tabindex="0">${body}</div>
    <div class="cga-modal-foot"><button type="button" class="button primary cga-modal-gotit" data-cga-modal-close>Got it</button></div>
  </div>`;
  // Always mount in document.body (top layer): the phone workout takeover
  // hides non-workout #view children, so a view-mounted modal would vanish.
  document.body.appendChild(dialog);
  for (const button of document.querySelectorAll("[data-info-tip]")) button.setAttribute("aria-expanded", String(button.dataset.infoTip === tip));
  cgaModalOpen(dialog, { returnFocus: trigger || null, onDismiss: () => cgaCloseInfoTip() });
}
// Compatibility for callers that still ask for inline info-panel markup:
// the explainers are now always a shared modal and never render inline.
function infoPanelHTML() { return ""; }
// RPE template (v5): the in-progress pre-workout check-in, held as view
// state until the Deploy tap stamps it into the journal. Keyed to the
// session slot, so moving between days starts each check-in fresh; the
// three score rows start unselected (the honesty rule — no defaults).
// The band banner's fatigue editor has its own draft for the same reason.
let rpeCheckinDraft = null;
const cgaPreflightZones = [
  { zone:"Recover", color:"red", cue:"Cap volume, prioritize crisp technique & mobility." },
  { zone:"Manage", color:"amber", cue:"Trim 1 accessory set if needed, keep main lifts controlled." },
  { zone:"Steady", color:"yellow", cue:"Hit prescribed weights and target RPE." },
  { zone:"Sharp", color:"lime", cue:"Good energy—chase clean bar speed and solid top sets." },
  { zone:"Go", color:"green", cue:"Fully locked in. Attack today's prescribed loads." }
];
const cgaPreflightTags = ["Low Sleep", "Sore / Beat Up", "Work Shift", "Short on Time"];
let cgaPreflightDraft = null;
const cgaDismissedPreflights = new Set();
function cgaPreflightZone(score) { return cgaPreflightZones[Math.floor((score-1)/2)]; }
function cgaPreflightPayload(draft, skipped, now = new Date()) {
  const score = skipped ? null : draft.score;
  return { readiness_score:score, zone:skipped ? null : cgaPreflightZone(score).zone,
    tags:!skipped && score<=4 ? cgaPreflightTags.filter(tag=>draft.tags.has(tag)) : [],
    skipped, timestamp:now.toISOString() };
}
function cgaPreflightNeeded(record) {
  return sessionStatus(record)==="Ready" && !record.preFlight && !record.band && !record.checkin;
}
function cgaPreflightBlocked(record) {
  return (occupationalCurrent(record) && (record.occupationalHold || record.occupationalTier===4)) ||
    record?.readinessScore?.restRecommended || record?.readinessScore?.overrides?.includes("feeling_sick");
}
function cgaOpenPreflight() {
  if (!cgaPreflightNeeded(currentRecord())) return;
  landingTouched=true;
  rpeCheckinDraft=null;
  cgaPreflightDraft={key:keyFor(state.week,state.day), score:6, tags:new Set(), detailed:false};
  render();
}
function cgaClosePreflight() {
  cgaPreflightDraft=null;
  rpeCheckinDraft=null;
  render();
  view.querySelector("#start-workout")?.focus({preventScroll:true});
}
function cgaPreflightHTML() {
  const draft=cgaPreflightDraft;
  if (!draft || draft.key!==keyFor(state.week,state.day) || !cgaPreflightNeeded(currentRecord())) return "";
  const z=cgaPreflightZone(draft.score);
  // Known safety holds are never bypassed by either quick action.
  const detailed=rpeCheckinDraft;
  const safetyHold=cgaPreflightBlocked(currentRecord()) || detailed?.illness==="below" ||
    detailed?.illness==="above" || Object.values(detailed?.fatigue ?? {}).includes("pain");
  return `<dialog class="cga-preflight cga-modal" id="cga-preflight" aria-labelledby="cga-preflight-title" aria-describedby="cga-preflight-sub" aria-modal="true" tabindex="-1">
    <div class="cga-modal-shell cga-preflight-inner">
      <div class="cga-preflight-head cga-modal-head"><div><h2 id="cga-preflight-title">Pre-Flight Check</h2><p id="cga-preflight-sub">Slide to set today's pace · ~5 sec</p></div>
        <button type="button" class="cga-preflight-close cga-modal-x" data-preflight-cancel aria-label="Cancel pre-flight check"><span aria-hidden="true">✕</span></button></div>
      <div class="cga-modal-body cga-preflight-body">
        <div class="cga-preflight-zone" data-color="${z.color}" role="status" aria-live="polite">
          <div><strong data-preflight-score>${draft.score} / 10</strong><span data-preflight-zone>${z.zone}</span></div>
          <p data-preflight-cue>${z.cue}</p>
        </div>
        <label class="cga-preflight-range"><span class="sr-only">Today's readiness, 1 exhausted to 10 ready to go</span>
          <input data-preflight-slider type="range" min="1" max="10" step="1" value="${draft.score}" aria-valuetext="${draft.score} out of 10, ${z.zone}" aria-label="Today's readiness">
        </label>
        <div class="cga-preflight-endpoints"><span>1 · Exhausted</span><span>10 · Ready to Go</span></div>
        <div class="cga-preflight-context${draft.score<=4?" is-open":""}" data-preflight-context ${draft.score<=4?"":"inert"} aria-hidden="${draft.score>4}">
          <div class="cga-preflight-context-inner">
            <p>What's affecting you today? <small>Optional</small></p>
            <div class="cga-preflight-tags">${cgaPreflightTags.map(tag=>`<button type="button" data-preflight-tag="${tag}" aria-pressed="${draft.tags.has(tag)}">${tag}</button>`).join("")}</div>
          </div>
        </div>
        ${safetyHold ? '<p class="cga-preflight-hold" role="alert">Your safety details call for caution. Rest or complete the detailed check below; quick start and skip are unavailable.</p>' : ""}
        ${templateProgram ? `<details class="cga-preflight-details" ${draft.detailed?"open":""}><summary>Detailed safety check (optional)</summary>${rpeCheckinHTML(getSession(state.week,state.day,currentRecord()))}</details>` : '<p class="cga-preflight-safety">If you feel sick or have new pain, rest instead of training.</p>'}
      </div>
      <div class="cga-modal-foot cga-preflight-foot">
        <button type="button" class="cga-preflight-start" data-preflight-start ${safetyHold?"disabled":""}>Start Session</button>
        <button type="button" class="cga-preflight-skip" data-preflight-skip ${safetyHold?"disabled":""}>Skip for today</button>
      </div>
    </div></dialog>`;
}
function cgaPaintPreflightSlider(input) {
  const draft=cgaPreflightDraft;
  const modal=input.closest(".cga-preflight");
  if (!draft || !modal) return;
  const score=Number(input.value);
  if (!Number.isInteger(score) || score<1 || score>10) return;
  draft.score=score;
  if (score>4) draft.tags.clear();
  const z=cgaPreflightZone(score);
  modal.querySelector(".cga-preflight-zone").dataset.color=z.color;
  modal.querySelector("[data-preflight-score]").textContent=score+" / 10";
  modal.querySelector("[data-preflight-zone]").textContent=z.zone;
  modal.querySelector("[data-preflight-cue]").textContent=z.cue;
  input.setAttribute("aria-valuetext",score+" out of 10, "+z.zone);
  const context=modal.querySelector("[data-preflight-context]");
  context.classList.toggle("is-open",score<=4);
  context.toggleAttribute("inert",score>4);
  context.setAttribute("aria-hidden",String(score>4));
  for (const chip of context.querySelectorAll("[data-preflight-tag]")) chip.setAttribute("aria-pressed",String(draft.tags.has(chip.dataset.preflightTag)));
}
function cgaMountPreflight(previous) {
  const modal=view.querySelector("#cga-preflight");
  if (!modal) return;
  modal.querySelector(".cga-preflight-details")?.addEventListener("toggle",e=>{
    if (cgaPreflightDraft && e.target.isConnected) cgaPreflightDraft.detailed=e.target.open;
  });
  cgaModalOpen(modal, {
    returnFocus: previous?.returnFocus ?? null,
    onDismiss: cgaClosePreflight,
    initialFocus: false
  });
  const preferred=previous?.selector ? modal.querySelector(previous.selector) : null;
  (preferred ?? modal.querySelector("[data-preflight-slider]"))?.focus({preventScroll:true});
  if (previous) {
    const scroller = modal.querySelector(".cga-modal-body") ?? modal;
    scroller.scrollTop = previous.scroll;
  }
}
function cgaPreflightPillHTML(record) {
  const p=record?.preFlight;
  if (!p || p.skipped || record.finished || cgaDismissedPreflights.has(p.timestamp)) return "";
  const z=cgaPreflightZone(p.readiness_score);
  if (!z) return "";
  return `<button type="button" class="cga-preflight-pill" data-color="${z.color}" data-preflight-dismiss aria-label="Dismiss readiness status"><span>${p.zone} · ${p.readiness_score}/10${p.tags.length ? " ("+escapeHTML(p.tags.join(", "))+")" : ""}</span><span aria-hidden="true">×</span></button>`;
}
function cgaRecoveryNotice(){
  const meta=name=>document.querySelector(`meta[name="${name}"]`)?.content??"";
  const name=meta("workout-recovery-name"),week=Number(meta("workout-recovery-week")),day=Number(meta("workout-recovery-day")),href=meta("workout-recovery-link");
  statusLine.textContent="";
  if(name&&Number.isInteger(week)&&Number.isInteger(day)){
    statusLine.append(`Finish or reset ${name} Week ${week+1}, Day ${day+1} before starting a new workout. `);
    if(href){const link=document.createElement("a");link.href=href;link.textContent=`Open ${name} Week ${week+1}, Day ${day+1} to finish or reset it`;statusLine.append(link);}
  }else statusLine.textContent="Finish or reset an existing unfinished workout in My programs before starting a new one.";
}
function cgaRecoveryStartAllowed(record=currentRecord()){
  if(!document.querySelector('meta[name="workout-recovery-only"]')||sessionStatus(record)!=="Ready")return true;
  cgaRecoveryNotice();return false;
}
function cgaStartWorkout() {
  if(!cgaRecoveryStartAllowed())return;
    cgaLookBack=false; cgaFinishing=false; cgaFixKey=null; cgaEndStage=null;
    if (furnaceProgram) {
      persist(); render();
      view.querySelector(".circuit-moves")?.scrollIntoView({block:"start",behavior:"instant"});
      return;
    }
    const status = sessionStatus(currentRecord());
    if (status!=="Finished" && !currentRecord().workoutStartedAt) {
      const record = mutateCurrent();
      if (typeof cgaPivot !== "undefined" && typeof cgaPivot.captureTransition === "function") {
        cgaPivot.captureTransition(record);
        // Keep the adjustment's easier listed versions on this workout too:
        // started records stop reading planned swaps, so stamp them now.
        if (record.pivotAdjustment && typeof stampPlannedExerciseDefaults === "function") {
          stampPlannedExerciseDefaults(getSession(state.week, state.day, record), record);
        }
      }
      stampPlannedWorkoutMinutes(record, currentPlannedEstimateMin(record));
      resumeWorkout(record);
      cgaRestWorkoutAction("resume");
      persist();
      render();
    }
    const selector = status==="Finished" ? ".set-card.recorded" : ".set-card:not(.recorded)";
    const set = status==="Ready" ? null : view.querySelector(selector);
    const round = set?.closest(".round");
    if (round) round.open = true;
    const target = set?.querySelector("[data-next-set]") ?? view.querySelector("#workout-warmup");
    cgaApplyWorkoutFocus(false);
    const upNext=document.body.classList.contains("cga-takeover") ? view.querySelector(".set-card.up-next") : null;
    if (upNext) {
      // One-exercise screen: bring the bar and the active card into view.
      cgaApplyWorkoutFocus(true);
      view.querySelector(".set-card.up-next [data-next-set]")?.focus({preventScroll:true});
    } else {
      target?.focus({preventScroll:true});
      (set ?? target)?.scrollIntoView({block:"start",behavior:"instant"});
    }
}
function cgaStampTemplateDay(session,record) {
  if (furnaceProgram) {
    if (session.furnaceCircuit) Object.assign(record,{circuit:session.furnaceCircuit.id,format:session.furnaceCircuit.format});
  } else if (conjugateProgram) {
    if (typeof conjugateDeployStamps==="function") Object.assign(record,conjugateDeployStamps(state.week,state.day));
  } else {
    if (session.rpeAnchor) record.anchor=session.rpeAnchor;
    if (session.rpeAnchor==="conditioning") record.modality=session.rpeModality;
    record.block=session.rpeBlock;
    record.blockWeek=session.rpeBlockWeek;
  }
}
function cgaCommitPreflight(skipped) {
  const draft=cgaPreflightDraft;
  if (!draft || draft.key!==keyFor(state.week,state.day) || !cgaPreflightNeeded(currentRecord()) ||
      cgaPreflightBlocked(currentRecord()) || ["above","below"].includes(rpeCheckinDraft?.illness) ||
      Object.values(rpeCheckinDraft?.fatigue ?? {}).includes("pain")) return;
  const session=getSession(state.week,state.day,currentRecord());
  const record=mutateCurrent();
  record.preFlight=cgaPreflightPayload(draft,skipped);
  if (templateProgram && session.rpePicker) {
    // The authored preview's band (usually HIGH) is the default prescription.
    // The slider is pace guidance, not invented sleep/workday/illness answers.
    if(!occupationalCurrent(record))for(const key of ["occupationalTier","occupationalScore","occupationalHold","occupationalCheckin","occupationalDate"])delete record[key];
    record.band=occupationalBand(session.rpeBand,record);
    cgaStampTemplateDay(session,record);
  }
  cgaPreflightDraft=null; rpeCheckinDraft=null;
  cgaStartWorkout();
}
let rpeFatigueEditOpen = false;
let rpeFatigueDraft = null;
function rpeDraft() {
  const key = keyFor(state.week, state.day);
  if (!rpeCheckinDraft || rpeCheckinDraft.key !== key) {
    rpeCheckinDraft = { key, workday: null, energy: null, soreness: null, sleep: "", fatigue: {}, illness: "none" };
  }
  return rpeCheckinDraft;
}
function rpeSetsLogged(record) {
  return Object.values(record?.sets ?? {}).some(sets =>
    Object.values(sets ?? {}).some(row => row && (validNumber(row?.value) || validNumber(row?.load))));
}
// Furnace: the session counts as started — for the band banner's and
// the fatigue editor's downgrade-only rules — once the circuit timer
// has run or a score is on the record. Checked separately from logged
// sets because a circuit logs a score, not sets; other programs'
// records never carry these fields.
function furnaceStarted(record) {
  return !!(record?.circuitStartedAt || record?.circuitElapsedMs != null ||
    validNumber(record?.scoreRounds) || validNumber(record?.scoreReps) || validNumber(record?.scoreSeconds));
}

function notify(message) {
  statusLine.textContent = message;
}
// Apple Health (mandate priority 5): inside the CGA Athletics iPhone app a
// finished workout can be saved to Apple Health by the app itself (HealthKit,
// write-only: CGA asks to save workouts and never reads Health data). Off
// until the member opts in on this device; ticking the box shows Apple's
// permission sheet, and turning it off stops future saves (Health access
// itself is managed in the Health app). Each workout carries one stable
// HealthKit sync identifier (account, program, workout), so saving again —
// a reopened and re-finished workout, a retry, a second tap — replaces the
// earlier record instead of adding a duplicate. In a browser the plugin is
// absent and nothing renders. The journal is never changed.
// The floating CGA Coach bubble (master mandate §13): during an active set it
// opens that set's contextual help as a sheet instead of leaving the workout.
// Anywhere else it is the ordinary link to the full CGA Coach page.
let cgaCoachOpener=null;
function cgaCloseCoachSheet(restoreFocus=false){
  const sheet=document.querySelector("body.cga-takeover .workout-panel .set-card.up-next .cga-set-coach");
  document.body.classList.remove("cga-coach-sheet");
  if (sheet) sheet.open=false;
  const opener=cgaCoachOpener;
  cgaCoachOpener=null;
  if (!restoreFocus) return;
  const target=document.querySelector("body.cga-takeover .workout-panel .cga-workout-coach")
    || (opener && opener.isConnected ? opener : document.querySelector(".pulse-pt-bubble"));
  if (target && typeof target.focus==="function") {
    try { target.focus({ preventScroll:true }); } catch { target.focus(); }
  }
}
document.addEventListener("click",event=>{
  const bubble=event.target.closest?.(".pulse-pt-bubble, .cga-workout-coach");
  if (!bubble) {
    if (document.body.classList.contains("cga-coach-sheet") && (!event.target.closest?.(".cga-set-coach") || event.target.closest?.("[data-cga-coach-close]"))) {
      const coachClose=!!event.target.closest?.("[data-cga-coach-close]");
      cgaCloseCoachSheet(coachClose);
    }
    return;
  }
  const help=document.querySelector("body.cga-takeover .workout-panel .set-card.up-next .cga-set-coach");
  if (!help) return;
  event.preventDefault();
  const open=!document.body.classList.contains("cga-coach-sheet");
  document.body.classList.toggle("cga-coach-sheet",open);
  help.open=open;
  if (open) { cgaCoachOpener=bubble;
    const summary=help.querySelector("summary");
    if (summary && !summary.querySelector("[data-cga-modal-timer]")) summary.appendChild(cgaModalTimerChip());
    cgaPaintModalTimers();
    summary?.focus({preventScroll:true}); }
  else cgaCoachOpener=null;
},true);
document.addEventListener("keydown",event=>{
  if (event.key==="Escape" && document.body.classList.contains("cga-coach-sheet")) {
    event.preventDefault();
    cgaCloseCoachSheet(true);
  }
});
const cgaHealthPrefKey = () => "cga-apple-health:" + (typeof journalAccount !== "undefined" ? journalAccount : "default");
function cgaNativeHealth() {
  const plugin = window.Capacitor?.Plugins?.CGANative;
  return plugin?.healthSaveWorkout && plugin?.healthAuthorize ? plugin : null;
}
function cgaHealthOn() {
  try { return localStorage.getItem(cgaHealthPrefKey()) === "on"; } catch { return false; }
}
function cgaHealthSetPref(on) {
  try { localStorage.setItem(cgaHealthPrefKey(), on ? "on" : "off"); } catch {}
}
function cgaHealthWorkout(record, key, session) {
  const finished = Date.parse(record?.finished);
  const minutes = Number(durationMinutes(record ?? {}));
  if (!Number.isFinite(finished) || !Number.isFinite(minutes) || minutes <= 0) return null;
  const program = typeof programMeta !== "undefined" ? programMeta.program : "default";
  const conditioning = !!(session?.furnaceCircuit || session?.rpeCircuit || session?.rpeAnchor === "conditioning");
  return {
    syncId: ["cga", typeof journalAccount !== "undefined" ? journalAccount : "default", program, key].join(":"),
    start: new Date(finished - Math.round(minutes * 60000)).toISOString(),
    end: new Date(finished).toISOString(),
    activity: conditioning ? "hiit" : "strength",
    title: String(session?.name ?? "CGA workout").slice(0, 80)
  };
}
function cgaNativeHealthHTML(saved, session) {
  if (!cgaNativeHealth() || saved.finished || session.optional) return "";
  return `<label class="health-export"><input id="cga-native-health" type="checkbox" ${cgaHealthOn() ? "checked" : ""}>
      <span><strong>Save workouts to Apple Health</strong><small>Saves this workout's type, start time and duration when you tap Finish. CGA only writes to Health; turn access off any time in the Health app.</small></span></label>`;
}
async function cgaNativeHealthSave(record, key, session) {
  const plugin = cgaNativeHealth();
  if (!plugin || !cgaHealthOn()) return;
  const workout = cgaHealthWorkout(record, key, session);
  if (!workout) { notify("Workout saved. Apple Health needs the workout clock or a duration."); return; }
  try {
    const result = await plugin.healthSaveWorkout(workout);
    if (result?.saved) notify("Workout saved here and to Apple Health.");
  } catch { notify("Workout saved. Apple Health didn't accept it — check CGA Athletics in the Health app's Sharing settings."); }
}
// iOS app hook: inside the CGA Athletics app, a finished workout tells the
// native layer how many workouts this journal has finished, after the
// completion summary has rendered — the native side decides, within
// Apple's own limits, whether this natural stopping point may show the
// App Store rating prompt. In a browser the plugin is absent: no-op.
function cgaNativeWorkoutFinished() {
  try {
    const plugin = window.Capacitor?.Plugins?.CGANative;
    if (!plugin?.workoutFinished) return;
    const completedWorkouts = Object.values(state.sessions ?? {}).filter(record => record?.finished).length;
    setTimeout(() => plugin.workoutFinished({completedWorkouts}).catch?.(() => {}), 2500);
  } catch { /* never let the native hook affect the workout */ }
}
function persist() {
  const running = currentRecord();
  if (running?.workoutStartedAt) running.workoutLastActiveAt = Date.now();
  const saved = saveJournalCache();
  scheduleJournalSync();
  return saved;
}
function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, character => (
    {"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[character]
  ));
}
const keyFor = (week, day) => `${week}-${day}`;
const recordFor = (week, day) => {const record=state.sessions[keyFor(week,day)];return record?.sets!=null?record:{note:"",...record,sets:{}};};
const currentRecord = () => recordFor(state.week,state.day);
const dose = exercise => exercise.id === "assisted" && !exercise.logKey ? "3 jumps or 4 pogos" :
  exercise.target === undefined ? "Max distance" : `${exercise.target} ${exercise.unit}`;
const targetText = exercise => exercise.target === undefined ?
  `${exercise.sets} attempts` : `${exercise.sets} ${exercise.sets === 1 ? "set" : "sets"} × ${dose(exercise)}` +
  (exercise.unloadFromSets ? ` (unload week — normally ${exercise.unloadFromSets})` : "");
// The within-session suggestion for one set row (v21): keyed off the last
// set actually logged for this exercise in the current record, via
// progression.js. Null when there is nothing to base one on.
// Recommendations are based on an explicitly completed set of this exact
// performed exercise, not a typed draft or a skipped superset partner.
function cgaCompletedPrior(record, exercise, beforeIndex) {
  const rows=record?.sets?.[exerciseLogKey(exercise)] ?? {};
  for(let i=beforeIndex-1;i>=0;i--){
    const row=rows[i];
    if(!row || row.skipped || !(row.done===true || (record.finished && row.done!==false))) continue;
    if(!validNumber(row.load)||!validNumber(row.value)||!validNumber(row.rpe)) continue;
    const load=Number(row.load),reps=Number(row.value),rpe=Number(row.rpe);
    if(load>=0 && rpe>=1 && rpe<=10)return {load,reps,rpe};
  }
  return null;
}
// For weighted movements outside the existing progression tables, never
// manufacture an increase: hold or ease the last real load using the cap.
// This also handles a bodyweight calibration without guessing a DB load.
function cgaFallbackNextWeight(exercise, prior) {
  if(!exercise?.weighted || !prior || prior.load<0) return null;
  const load=prior.load,rpe=prior.rpe;
  const cap=validNumber(exercise.cap)?Number(exercise.cap):null;
  const short=/^reps(?:\/side)?$/.test(exercise.unit) && validNumber(exercise.target) && prior.reps<Number(exercise.target);
  const ease=(cap!=null && rpe>cap) || short;
  const units=exercise.perHand?" lb per hand":" lb";
  if(load===0)return {weight:0,units,pct:0,direction:"Hold",reason:ease?`RPE ${rpe}: stay unloaded; rest or choose an easier movement`:`RPE ${rpe}: hold the unloaded calibration; use a light load only if appropriate`};
  const step=exercise.perHand?2.5:5;
  const floor=!exercise.logKey&&["squat","bench","deadlift"].includes(exercise.id)&&load>=45?45:Math.min(step,load);
  const reduced=ease?Math.min(load,Math.max(floor,Math.min(load-step,Math.round(load*.9/step)*step))):load;
  return {weight:reduced,units,pct:load?Math.round((reduced/load-1)*100):0,direction:reduced<load?"Reduce":"Hold",reason:ease?`RPE ${rpe}${short?", reps below target":""}: ${reduced<load?"down to a lighter load":"hold only if comfortable; choose a lighter available option"}`:`hold — RPE ${rpe} within the target`};
}
function nextSetAdvice(exercise, index) {
  if(!exercise.weighted)return null;
  const prior=cgaCompletedPrior(currentRecord(),exercise,index);
  return prior ? nextSetSuggestion(exercise,prior) ?? cgaFallbackNextWeight(exercise,prior) : null;
}
// Presentation uses the already resolved effective prescription. Never
// echo a higher authored effort target or its starting weight after a cap
// overlay; no change to journal values, tempo, sets, or progression math.
function cgaEffortRestricted(exercise) {
  if(!validNumber(exercise?.cap)) return false;
  const cap=Number(exercise.cap);
  if(exercise.screeningCapped||Number(exercise.readinessCapFrom)>cap)return true;
  const authored=[String(exercise.detail??""),String(exercise.tempoGuidance??"")].join(" ");
  const matches=authored.matchAll(/\bRPE\s*(?:cap\s*|[≤<]\s*)?(\d+(?:\.\d+)?)(?:\s*[–-]\s*(\d+(?:\.\d+)?))?/gi);
  return [...matches].some(m=>Number(m[2]??m[1])>cap);
}
function cgaEffectiveDetail(exercise) {
  const detail=String(exercise.detail??"");
  if(!cgaEffortRestricted(exercise))return detail;
  const cap=Number(exercise.cap);
  return detail.replace(/\bRPE\s*(?:cap\s*|[≤<]\s*)?(\d+(?:\.\d+)?)(?:\s*[–-]\s*(\d+(?:\.\d+)?))?(?:\s+or less)?/gi,(m,lo,hi)=>Number(hi??lo)>cap?"RPE cap "+cap:m);
}
// The only authored HTML in exercise detail is the shell-generated info
// button. Escape all text and re-emit only exact known static tip buttons;
// arbitrary markup, unknown tip keys and modified attributes stay text.
function cgaEffectiveDetailHTML(exercise) {
  const detail=cgaEffectiveDetail(exercise);
  const buttonPattern=/(<button type="button" class="info-tip-button" data-info-tip="[a-z0-9-]+" aria-expanded="(?:true|false)" aria-label="What does this mean\?">i<\/button>)/g;
  return detail.split(buttonPattern).map(part=>{
    const key=part.match(/^<button type="button" class="info-tip-button" data-info-tip="([a-z0-9-]+)" aria-expanded="(?:true|false)" aria-label="What does this mean\?">i<\/button>$/)?.[1];
    return key && Object.hasOwn(infoTips,key) ? infoButtonHTML(key) : escapeHTML(part);
  }).join("");
}
function cgaEffectiveTempoGuidance(exercise) {
  if(!exercise.tempoGuidance)return "";
  if(!exercise.weighted)return "Choose a variation that lets you keep the full tempo. Log reps that met the tempo.";
  if(cgaEffortRestricted(exercise))return "Keep the full prescribed tempo and stay at RPE "+exercise.cap+" or less. Start light; do not increase load just to meet the original target. Log the weight, RPE, and reps that met the full tempo.";
  return exercise.tempoGuidance;
}
function loadTarget(exercise, advice) {
  if (advice) return advice.weight ? `start at ${advice.weight}${advice.units}` : "bodyweight";
  if (exercise.weighted && cgaEffortRestricted(exercise)) return "Start light · RPE "+exercise.cap+" or less; use the first set to calibrate.";
  if (exercise.weighted && exercise.name === "Dumbbell split squat" && !(exercise.low != null && validNumber(exercise.low))) return "Calibration: start with bodyweight (0 lb), then use a light pair only if appropriate. Log effort to set the next load.";
  if (exercise.logKey) {
    if (!exercise.weighted) return "";
    const effort = ((typeof cgaTemplateUnload==="function" ? cgaTemplateUnload(state.week,currentRecord()) : state.week===unloadWeek) || legacyUnload(state.week,currentRecord())) ? "light effort" : exercise.cap ? `RPE ${exercise.cap} or less` : "RPE 6 or less";
    if (exercise.low) return `try ~${exercise.low} lb${exercise.perHand ? " per hand" : ""} · ${effort}`;
    // No history for this exact exercise yet: a conservative calibration set.
    // Its weight, reps and RPE set the next set's number.
    return `calibration set: start light${exercise.perHand ? " (weight per hand)" : ""}, ${effort} — your next set's weight is set from it`;
  }
  if (exercise.id === "step-up" && ((typeof cgaTemplateUnload==="function" ? cgaTemplateUnload(state.week,currentRecord()) : state.week===unloadWeek) || legacyUnload(state.week,currentRecord()))) return "Bodyweight";
  if (exercise.tempoGuidance && exercise.low) return `~${exercise.low} lb start · RPE ${Math.min(6,exercise.cap??7)}–${Math.min(7,exercise.cap??7)}`;
  if (exercise.high) return `${exercise.low}–${exercise.high} lb${exercise.id === "db-jump" ? " per hand or bodyweight" : ""}`;
  if (exercise.low) return exercise.cap ? `~${exercise.low} lb start` : `${exercise.low} lb`;
  if (startingLoads[exercise.id]) return startingLoads[exercise.id];
  // Weighted with no history and no programmed start: a calibration set.
  return exercise.weighted ? `calibration set: start light${exercise.perHand ? " (weight per hand)" : ""}, ${exercise.cap ? `RPE ${Math.min(6, exercise.cap)} or less` : "RPE 6 or less"} — your next set's weight is set from it` : "";
}

// ---- CGA Live Coaching (Jason directive, Dec 21 2026) -------------------
// Presentation over the existing autoregulation: simplify the experience,
// not the intelligence. One panel per active set card — direction state,
// large recommended weight, dose chips, one coaching instruction, and an
// expandable "Why this weight?" — replacing the duplicated suggested-load
// line and exercise-level advice fold. Missing history is "Not recorded",
// never evidence for a conclusion; maintain/reduce are the plan working,
// not failure. Nothing here writes to the journal or changes a dose: the
// member can always adjust the weight by hand.
function cgaLiveDirection(source) {
  const raw = String(source?.direction ?? "").toLowerCase();
  if (["increase","up","work up"].includes(raw)) return {key:"increase",label:"Increase",icon:"▲"};
  if (["reduce","down"].includes(raw)) return {key:"reduce",label:"Reduce",icon:"▼"};
  if (["hold","maintain"].includes(raw)) return {key:"maintain",label:"Maintain",icon:"●"};
  return {key:"maintain",label:"Maintain",icon:"●"};
}
function cgaLivePrevious(exercise, index) {
  const prior = cgaCompletedPrior(currentRecord(), exercise, index);
  if (prior) return {...prior, label:"Last set"};
  const key = exerciseLogKey(exercise);
  const currentKey = keyFor(state.week, state.day);
  const keys = Object.keys(state.sessions ?? {})
    .filter(k => k !== currentKey && state.sessions[k]?.finished)
    .sort((a,b) => { const [aw,ad]=a.split("-").map(Number), [bw,bd]=b.split("-").map(Number);
      return bw-aw || bd-ad; });
  for (const k of keys) {
    const rows = Object.values(state.sessions[k].sets?.[key] ?? {})
      .filter(row => row && !row.skipped && validNumber(row.load) && Number(row.load) >= 0 &&
        validNumber(row.value) && Number(row.value) >= 0);
    if (!rows.length) continue;
    const row = rows[rows.length-1];
    return {load:Number(row.load), reps:Number(row.value),
      rpe:validNumber(row.rpe) && Number(row.rpe) >= 1 && Number(row.rpe) <= 10 ? Number(row.rpe) : null,
      label:"Previous session"};
  }
  return null;
}
function cgaLiveReadinessText() {
  const record = currentRecord();
  const parts = [];
  if (record.band) parts.push(String(record.band).toUpperCase() + " day");
  if (validNumber(record.preFlight?.readiness_score)) parts.push("readiness " + record.preFlight.readiness_score + "/10");
  if (validNumber(record.readinessScore?.total)) parts.push("readiness score " + record.readinessScore.total + "/100");
  if (validNumber(record.occupationalTier)) parts.push("work tier " + record.occupationalTier);
  return parts.length ? parts.join(" · ") : "Not recorded";
}
function cgaLiveCoachingHTML(exercise, index, within, advice, suggestion, recommended, initialLoad) {
  const source = within ?? advice;
  const direction = cgaLiveDirection(source);
  const weight = recommended != null ? recommended :
    validNumber(advice?.weight) ? Number(advice.weight) : initialLoad;
  const units = source?.units ?? (exercise.perHand ? " lb per hand" : " lb");
  const bigWeight = !exercise.weighted ? "Bodyweight" :
    weight != null && weight > 0 ? weight + units :
    weight === 0 ? "Bodyweight (0 lb)" : "Start light";
  const doseText = (exercise.sets ? exercise.sets + " sets × " : "") + dose(exercise);
  const tempoText = exercise.tempo ? "Tempo " + exercise.tempo : null;
  const rpeText = validNumber(exercise.cap) ? "Your effort limit: RPE ≤ " + exercise.cap : "Controlled, pain-free effort";
  const cue = (typeof exerciseTechniqueCue === "function" ? exerciseTechniqueCue(exercise.name) : "") ||
    cgaEffectiveDetail(exercise);
  const instruction = (cue.match(/^[^.!]+[.!]?/)?.[0] ?? "").trim();
  const timedBall = exercise.medBall === true && exercise.unit !== "reps";
  const doseWord = timedBall ? "seconds" : "reps";
  const prev = cgaLivePrevious(exercise, index);
  const prevText = prev
    ? prev.label + ": " + prev.load + " lb × " + prev.reps + (timedBall ? " sec" : " reps") + " · RPE " +
      (prev.rpe == null ? "Not recorded" : prev.rpe)
    : (timedBall ? "Previous weight/seconds/RPE: Not recorded" : "Previous weight/reps/RPE: Not recorded");
  const rationale = source?.reason ||
    (timedBall
      ? "No logged history for this exact medicine-ball exercise yet — your first set, logged with ball weight, seconds and RPE, sets the next recommendation."
      : exercise.weighted
      ? "No logged history for this exact exercise yet — this calibration set, logged with reps and RPE, sets the next weight."
      : "Follow the prescribed dose and log how hard it felt; effort guides the next set.");
  const stateLine = direction.key === "increase" ? "You earned a small step up." :
    direction.key === "reduce" ? "Lighter today protects the next session — this is the plan working, not a failure." :
    "Holding steady builds consistency — maintain is progress, not a stall.";
  return `<section class="cga-live-coach cga-live-${direction.key}" data-cga-weight-guidance data-live-direction="${direction.key}" aria-label="Live coaching for ${escapeHTML(exercise.name)} set ${index+1}">
    <div class="cga-live-top"><span class="cga-live-badge"><span aria-hidden="true">${direction.icon}</span> ${direction.label}</span>
    <span class="cga-live-state">${stateLine}</span></div>
    <p class="cga-live-weight"><small>Recommended weight</small><strong>${escapeHTML(bigWeight)}</strong></p>
    <p class="cga-live-chips"><span>${escapeHTML(doseText)}</span>${tempoText ? `<span>${escapeHTML(tempoText)}</span>` : ""}<span>${escapeHTML(rpeText)}</span></p>
    ${instruction ? `<p class="cga-live-instruction">${escapeHTML(instruction)}</p>` : ""}
    ${suggestion ? `<p class="cga-live-hint"><span class="load-hint">${escapeHTML(suggestion)}</span></p>` : `<span class="load-hint" hidden></span>`}
    <details class="cga-live-why"><summary>Why this weight?</summary>
      <ul>
        <li>${escapeHTML(prevText)}</li>
        <li>Readiness today: ${escapeHTML(cgaLiveReadinessText())}</li>
        <li>${escapeHTML(rationale)}</li>
        <li>Safety limits: ${validNumber(exercise.cap) ? "stay at or under RPE " + exercise.cap + "; " : ""}stop if it hurts, keep technique clean, and adjust the weight by hand any time — your logged weight, ${doseWord} and RPE set the next recommendation.</li>
      </ul>
    </details>
  </section>`;
}
// Rest-period tips: a small curated local library (no external AI calls).
// Shown only while a rest is actually running; timers are untouched.
const cgaRestTips = Object.freeze([
  "Breathe out slowly through your mouth; let your shoulders drop before the next set.",
  "Shake out your hands and forearms — grip recovers faster when it relaxes.",
  "Picture the first rep: setup, brace, then move. One clean rep sets the tone.",
  "Walk a few easy steps. Light movement beats standing still between sets.",
  "Check your setup now — plates, pins, bench — so the next set starts calm.",
  "Sip water if you're thirsty. Small sips, no need to force it.",
  "Relax your jaw and neck. Tension there steals strength from the lift.",
  "Think about one cue only for the next set. One cue, executed well.",
  "Notice how the last set felt. That RPE you logged is already coaching the next one.",
  "Keep warm: gentle movement of the joints you just used, nothing that tires you.",
  "Slow nasal breaths — in for four counts, out for six — settle your heart rate.",
  "Set your feet and grip in your mind before you touch the weight."
]);
let cgaRestTipHidden = false;
function cgaRestTipFor(key) {
  let hash = 0;
  for (const ch of String(key ?? "")) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return cgaRestTips[hash % cgaRestTips.length];
}
function workoutElapsed(record,now=Date.now()) {
  const raw = (record.workoutElapsedMs ?? 0) +
    (record.workoutStartedAt != null ? Math.max(0,now-record.workoutStartedAt) : 0);
  // REC-TIMER-002 hard cap: an unfinished workout's clock never counts
  // past planned duration + 60 minutes grace (see autoStopWorkout).
  return record.finished ? raw : Math.min(raw, workoutCapMs(record));
}
// Auto-stop cap (REC-TIMER-002, Dec 17 2026, Jason's rule): "if the
// timer continues to run and doesn't stop for longer than a normal
// duration of a workout it will automatically stop. so if the workout
// calls for an hour or more and the time is at 2 hours it needs to
// stop and reset." Interpretation: hard cap = the template's planned
// duration + 60 minutes grace (planned 60 -> stop at 120, planned 30
// -> 90, planned 90 -> 150). Planned minutes are stamped on the record
// at start from the current workout template standard (session
// estimate / member time budget / Day 5 or FURNACE clock), defaulting
// to 60 where unknown. Only running time counts — paused/away time is
// excluded, consistent with REC-TIMER-001.
const WORKOUT_CAP_GRACE_MS = 60*60*1000;
const WORKOUT_DEFAULT_PLANNED_MIN = 60;
function plannedWorkoutMinutes(record) {
  const stamped = Number(record?.workoutPlannedMin);
  if (Number.isFinite(stamped) && stamped > 0) return stamped;
  const budget = Number(record?.timeBudget);
  if (Number.isFinite(budget) && budget > 0) return budget;
  const day5 = Number(record?.day5Option?.minutes);
  if (Number.isFinite(day5) && day5 > 0) return day5;
  return WORKOUT_DEFAULT_PLANNED_MIN;
}
function workoutCapMs(record) {
  return plannedWorkoutMinutes(record)*60*1000 + WORKOUT_CAP_GRACE_MS;
}
function workoutCapReached(record,now=Date.now()) {
  if (record?.workoutStartedAt == null || record.finished) return false;
  const raw = (record.workoutElapsedMs ?? 0) + Math.max(0,now-record.workoutStartedAt);
  return raw >= workoutCapMs(record);
}
// Stop and reset the clock at the cap: elapsed freezes exactly at the
// cap (never beyond, even if the app was closed when it crossed),
// logged sets and note are preserved in the journal — member work is
// never silently erased — and the clock bar presents
// resume-or-erase/finish. Explicit Resume is the member choosing to
// continue, so it re-plans from the frozen elapsed (another grace
// hour); the cap then applies again from there.
function autoStopWorkout(record,now=Date.now()) {
  if (!workoutCapReached(record,now)) return false;
  record.workoutElapsedMs = workoutCapMs(record);
  delete record.workoutStartedAt;
  record.workoutPausedAt = now;
  record.workoutLastActiveAt = now;
  record.workoutAutoStopped = true;
  delete record.workoutAutoPaused;
  return true;
}
// Stamp the template's planned duration at start so later template
// changes never move a running workout's cap. Estimate is rounded up
// to the next 5 minutes and clamped to a sane session range.
function stampPlannedWorkoutMinutes(record,estimateMin) {
  if (!record || Number(record.workoutPlannedMin) > 0) return false;
  const estimate = Number(estimateMin);
  record.workoutPlannedMin = Number.isFinite(estimate) && estimate > 0 ?
    Math.min(180, Math.max(15, Math.ceil(estimate/5)*5)) :
    plannedWorkoutMinutes(record);
  return true;
}
// Workout pause / save-for-later (REC-TIMER-001, Dec 16 2026): the
// elapsed clock used to be pure wall-clock since workoutStartedAt with
// no stop/start, and the start stamp is journaled — so closing the app
// mid-workout and reopening the next day showed 19+ hours and kept
// counting. Pause folds the running segment into workoutElapsedMs and
// stamps workoutPausedAt; the record (sets, position, elapsed) is
// already journaled, so a paused workout survives app close/reload and
// resume restarts the segment from the saved elapsed, never from
// wall-clock since the original start.
const WORKOUT_STALE_MS = 2*60*60*1000;
function workoutRunning(record) {
  return record?.workoutStartedAt != null && !record.finished;
}
function workoutPaused(record) {
  return !record?.finished && !record?.workoutStartedAt && record?.workoutPausedAt != null;
}
function pauseWorkout(record,now=Date.now()) {
  if (record?.workoutStartedAt == null) return false;
  record.workoutElapsedMs = workoutElapsed(record,now);
  delete record.workoutStartedAt;
  record.workoutPausedAt = now;
  record.workoutLastActiveAt = now;
  return true;
}
function resumeWorkout(record,now=Date.now()) {
  if (!record || record.finished || record.workoutStartedAt != null) return false;
  if (record.workoutAutoStopped) {
    // Member explicitly continues past the cap: re-plan from the
    // frozen elapsed so the cap applies again after another grace
    // hour instead of re-stopping on the next tick.
    record.workoutPlannedMin = Math.round((record.workoutElapsedMs ?? 0)/60000);
    delete record.workoutAutoStopped;
  }
  record.workoutStartedAt = now;
  record.workoutLastActiveAt = now;
  delete record.workoutPausedAt;
  delete record.workoutAutoPaused;
  return true;
}
// A running workout nobody has touched for over two hours is abandoned,
// not in progress: on load/sync it is auto-paused (frozen) and flagged
// so the clock bar presents resume-or-erase instead of silently
// counting. The frozen segment counts only up to the last recorded
// activity when one exists, so away-time never inflates the duration;
// legacy records with no activity stamp freeze at detection time.
function workoutStale(record,now=Date.now()) {
  if (record?.workoutStartedAt == null || record.finished) return false;
  const last = record.workoutLastActiveAt ?? record.workoutStartedAt;
  return now - last > WORKOUT_STALE_MS;
}
function autoPauseStaleWorkout(record,now=Date.now()) {
  if (!workoutStale(record,now)) return false;
  const last = record.workoutLastActiveAt;
  const freezeAt = last && last > record.workoutStartedAt ? last : now;
  record.workoutElapsedMs = (record.workoutElapsedMs ?? 0) +
    Math.max(0,freezeAt - record.workoutStartedAt);
  delete record.workoutStartedAt;
  record.workoutPausedAt = now;
  record.workoutAutoPaused = true;
  return true;
}
// Settle one running workout on boot / journal sync. Order matters:
// a session abandoned before the cap freezes at last activity
// (REC-TIMER-001 stale rule); a session that crossed the cap while
// active — or a legacy record with no activity stamp — auto-stops
// frozen exactly at the cap (REC-TIMER-002), never beyond it.
function settleWorkoutTimer(record,now=Date.now()) {
  if (record?.workoutStartedAt == null || record.finished) return false;
  const last = record.workoutLastActiveAt;
  const elapsedAtLast = last && last > record.workoutStartedAt ?
    (record.workoutElapsedMs ?? 0) + (last - record.workoutStartedAt) : null;
  if (workoutStale(record,now) && elapsedAtLast != null &&
      elapsedAtLast < plannedWorkoutMinutes(record)*60*1000) {
    return autoPauseStaleWorkout(record,now);
  }
  if (autoStopWorkout(record,now)) return true;
  return autoPauseStaleWorkout(record,now);
}
function settleStaleWorkouts(now=Date.now()) {
  let changed = false;
  for (const record of Object.values(state.sessions ?? {})) {
    if (record && settleWorkoutTimer(record,now)) changed = true;
  }
  if (changed) persist();
  if(typeof cgaEnsureRestScope==="function")cgaEnsureRestScope();
  if(typeof cgaRestReconcile==="function")cgaRestReconcile();
  return changed;
}
// Two-strike erase (REC-TIMER-001): the first Reset tap only arms the
// button for a few seconds; a second tap inside the window erases.
// A single tap — or a second tap after the window — never erases.
const ERASE_ARM_MS = 4000;
let eraseArm = {key:null, until:0};
function eraseStrike(key,now=Date.now()) {
  if (eraseArm.key === key && now < eraseArm.until) {
    eraseArm = {key:null, until:0};
    return "erase";
  }
  eraseArm = {key, until:now + ERASE_ARM_MS};
  return "arm";
}
function eraseArmed(key,now=Date.now()) {
  return eraseArm.key === key && now < eraseArm.until;
}
// Erase the in-progress workout: logged sets, note, both clocks and
// score/outcome stamps go; the day's check-in, swaps and equipment
// answers stay, so restarting the same day does not re-ask them.
function eraseWorkoutRecord(record) {
  record.sets = {};
  record.note = "";
  for (const field of ["finished","avgRpe","duration","workoutStartedAt",
      "workoutElapsedMs","workoutPausedAt","workoutLastActiveAt",
      "workoutAutoPaused","workoutAutoStopped","workoutPlannedMin",
      "circuitStartedAt","circuitElapsedMs","pivotAdjustment",
      "scoreRounds","scoreReps","scoreSeconds","meLift","meTopLoad",
      "meTopReps","meResult","testedMaxes"]) delete record[field];
  return record;
}
function clockText(totalSeconds) {
  const hours = Math.floor(totalSeconds/3600);
  const minutes = Math.floor(totalSeconds/60)%60;
  const seconds = String(totalSeconds%60).padStart(2,"0");
  return hours ? `${hours}:${String(minutes).padStart(2,"0")}:${seconds}` : `${minutes}:${seconds}`;
}
function elapsedText(record) {
  return clockText(Math.floor(workoutElapsed(record)/1000));
}
function durationMinutes(record) {
  if (validNumber(record.duration)) return record.duration;
  if (record.workoutElapsedMs != null) return Number((record.workoutElapsedMs/60000).toFixed(2));
  return "";
}
// The session's RPE summary (all programs): every set row in the record
// carrying an RPE value counts once — per-set granularity, across all
// exercises and swap variations, whose rows share the one sets map. A
// set with no RPE entered is skipped, never counted as zero. Computed
// from the record wherever it is shown, so it is live while logging and
// correct on locked (finished) sessions.
function sessionRpeSummary(record) {
  let total = 0, count = 0;
  for (const sets of Object.values(record?.sets ?? {})) {
    for (const row of Object.values(sets ?? {})) {
      if (!row || !validNumber(row.rpe) || Number(row.rpe) <= 0) continue;
      total += Number(row.rpe);
      count += 1;
    }
  }
  return { count, total, average: count ? Math.round((total / count) * 10) / 10 : null };
}
// The average a finished session shows in the log: the avgRpe stamp the
// finish wrote, or — for workouts finished before the stamp existed —
// the same mean computed from the record's sets.
function sessionAvgRpe(record) {
  if (validNumber(record?.avgRpe) && Number(record.avgRpe) > 0) return Number(record.avgRpe);
  return sessionRpeSummary(record).average;
}
function healthShortcutURL(record) {
  const finished = Date.parse(record.finished);
  const duration = Number(durationMinutes(record));
  if (!Number.isFinite(finished) || !Number.isFinite(duration) || duration <= 0) return null;
  const summary = {
    startDate:new Date(finished - Math.round(duration * 60000)).toISOString(),
    durationMinutes:duration
  };
  return "shortcuts://run-shortcut?name=Log%20Triphasic%20Workout&input=text&text=" +
    encodeURIComponent(JSON.stringify(summary));
}
function durationLabel(record) {
  if (validNumber(record.duration)) return `${record.duration} min`;
  return record.workoutElapsedMs != null ? elapsedText(record) : "";
}
function restRecommendation(exercise) {
  if (validNumber(exercise.restSeconds) && exercise.restSeconds > 0)
    return {text: exercise.restSeconds >= 60 ? `${Math.round(exercise.restSeconds/60*10)/10} min` : `${exercise.restSeconds} sec`, seconds:Number(exercise.restSeconds)};
  if (typeof exercise.rest === "string" && exercise.rest) {
    const structured = exercise.rest.match(/(\d+)(?:[–-](\d+))?\s*(sec|min)/i);
    if (structured) return {text:`${structured[1]}${structured[2] ? "–"+structured[2] : ""} ${structured[3]}`,seconds:Number(structured[1])*(structured[3]==="min" ? 60 : 1)};
  }
  const rest = String(exercise.detail ?? "").match(/\bRest (?:about )?(\d+)(?:[–-](\d+))? (sec|min)\b/i);
  if (!rest) {
    if (["p-cmj","p-db"].includes(exercise.id)) return {text:"15 sec",seconds:15};
    return null;
  }
  const [,first,last,unit] = rest;
  return {text:`${first}${last ? "–"+last : ""} ${unit}`,seconds:Number(first)*(unit==="min" ? 60 : 1)};
}
function workoutClockHTML(record) {
  const paused = workoutPaused(record);
  const notice = paused && record.workoutAutoStopped ?
    `<div class="clock-notice">Workout auto-stopped at ${elapsedText(record)} — longer than a normal session. Your logged sets are saved. Resume to keep going, or Finish to log it. Reset is under Workout settings.</div>` :
    paused && record.workoutAutoPaused ?
    `<div class="clock-notice">This workout was left running, so it was paused and saved at ${elapsedText(record)}. Resume when ready, or reset it under Workout settings.</div>` :
    paused ? `<div class="clock-notice">Paused — saved. Resume any time; the clock restarts from ${elapsedText(record)}.</div>` : "";
  return `<div class="workout-clock" tabindex="-1" aria-label="Workout and rest timers">
    <div><span>${paused && record.workoutAutoStopped ? "Workout · auto-stopped" : paused ? "Workout · paused" : !record.finished && !record.workoutStartedAt && record.workoutElapsedMs != null ? "Workout · paused" : "Workout"}</span><output id="workout-clock" aria-label="Elapsed workout time" aria-live="off">${elapsedText(record)}</output></div>
    ${!record.finished && (record.workoutStartedAt || record.workoutElapsedMs != null || sessionStatus(record)==="In progress") ? `<button type="button" class="button clock-pause" id="${record.workoutStartedAt || record.workoutElapsedMs == null ? "pause-workout" : "resume-workout"}" data-workout-pause aria-label="${record.workoutStartedAt || record.workoutElapsedMs == null ? "Pause workout" : "Resume workout"}" aria-pressed="${!record.workoutStartedAt && record.workoutElapsedMs != null}">${record.workoutStartedAt || record.workoutElapsedMs == null ? "Pause" : "Resume"}</button>` : ""}
    <div class="banner-rest"><span id="rest-label" aria-live="polite">Rest timer</span>
      <output id="timer" aria-label="Rest time remaining" aria-live="off">0:00</output></div>
    <a class="cga-workout-coach" href="#trainer" aria-label="Open CGA Coach, your in-app training guide">Coach</a>
    <div class="cga-rest-controls" hidden>
      <button type="button" class="button" data-rest-action="adjust" data-rest-delta="-30000" aria-label="Subtract 30 seconds">−30</button>
      <button type="button" class="button" data-rest-action="pause" aria-label="Pause rest">Pause</button>
      <button type="button" class="button" data-rest-action="reset" aria-label="Reset prescribed rest">Reset</button>
      <button type="button" class="button" data-rest-action="adjust" data-rest-delta="30000" aria-label="Add 30 seconds">+30</button>
      <button type="button" class="button clock-reset" id="stop-rest" data-rest-ready hidden>Ready</button>
      <details class="cga-dock-more"><summary>More</summary><div class="cga-dock-more-panel">
        <button type="button" class="button" id="cga-stop-rest" data-rest-stop>Stop rest</button>
        <div class="cga-dock-more-head"><strong>Rest options</strong><button type="button" class="button cga-dock-more-close" data-cga-dock-more-close aria-label="Close rest options">Close</button></div>
        <div class="rest-chips" id="rest-chips" hidden>
          <button type="button" class="rest-chip" data-rest-chip="30">30</button>
          <button type="button" class="rest-chip" data-rest-chip="60">60</button>
          <button type="button" class="rest-chip" data-rest-chip="90">90</button>
        </div>
        <details id="cga-rest-tip" class="cga-rest-tip" hidden><summary>Rest tip</summary><p data-cga-rest-tip-text></p></details>
        <div id="last-set-effort" class="last-set-effort" role="status" aria-live="polite" aria-atomic="true" hidden></div>
      </div></details>
    </div>
    ${notice}
  </div>`;
}
function sessionStatus(record) {
  if (record.finished) return "Finished";
  if (record.workoutStartedAt || record.workoutPausedAt != null || record.workoutElapsedMs != null) return "In progress";
  if (furnaceProgram && furnaceStarted(record)) return "In progress";
  const hasResults = Object.values(record.sets ?? {}).some(sets =>
    Object.values(sets ?? {}).some(row => row && (validNumber(row.value) || validNumber(row.load))));
  return hasResults ? "In progress" : "Ready";
}
function workoutAction(status) {
  return status==="Finished" ? "View logged sets" : status==="In progress" ? "Resume workout" : "Start workout";
}
// Auto-advance (v37): opening the app lands on the next workout — the
// first slot in the program's own week/day order that is not finished.
// A day started but not finished is resumed, never skipped; an
// untouched OPTIONAL day (the conditioning mini-days, the RPE circuit
// day, Tempered's test-week fourth day) never blocks the next required
// day, though a started optional day resumes like any other. When
// every required day is finished, the first untouched optional day is
// the landing; a fully finished program lands on its last slot. The
// scan only reads the journal and moves the view (state.week/day) —
// it writes nothing to the journal.
let landingTouched = false;
function landingSlot() {
  // Resume an explicitly started workout before an untouched earlier slot.
  // Legacy draft-only records retain the existing program-order landing.
  const started=[];
  const totalWeeks = typeof CGA_TOTAL_WEEKS !== "undefined" ? CGA_TOTAL_WEEKS : weeks.length;
  for (let week=0;week<totalWeeks;week++) {
    for (let day=0;day<days.length;day++) {
      const record=recordFor(week,day);
      if (!record.finished && (record.workoutStartedAt || record.circuitStartedAt)) {
        started.push({week,day,at:Number(record.workoutStartedAt || record.circuitStartedAt)||0});
      }
    }
  }
  if (started.length) {
    const {week,day}=started.sort((a,b)=>b.at-a.at)[0];
    return {week,day};
  }
  let firstOptional = null;
  for (let week = 0; week < totalWeeks; week++) {
    for (let day = 0; day < days.length; day++) {
      const record = recordFor(week, day);
      if (record.finished) continue;
      if (sessionStatus(record) === "In progress") return { week, day };
      let optional = false;
      try { optional = getSession(week, day, record).optional === true; } catch { optional = false; }
      if (!optional) return { week, day };
      firstOptional ??= { week, day };
    }
  }
  return firstOptional ?? { week:totalWeeks - 1, day:days.length - 1 };
}
function applyLanding() {
  const slot = landingSlot();
  state.week = slot.week;
  state.day = slot.day;
}
// The boot landing reads the device cache; the first sync can correct
// it (the journal may have moved on another device since). After that
// first settle the position is the member's own — manual navigation
// (which sets landingTouched) is never overridden.
let landingSettled = false;
let bootWeek = 0;
let bootDay = 0;
function settleLanding() {
  if (landingSettled) return;
  landingSettled = true;
  if (landingTouched) return;
  // Never override a position that has already moved away from the
  // boot landing, however it got there — only a member still sitting
  // on the boot slot is re-landed from the freshly synced journal.
  if (state.week !== bootWeek || state.day !== bootDay) return;
  applyLanding();
  cgaResumePending=true;
  saveJournalCache();
}
function weekPlanHTML() {
  // Furnace counts all four days — every day is a circuit day there;
  // Conjugate counts its four lifting days; the other programs keep
  // the 3-lifting-day tally.
  const finished = days.slice(0, (furnaceProgram || conjugateProgram) ? days.length : 3).filter((_,index) => recordFor(state.week,index).finished).length;
  const cycleIndex = cgaCycleOf(state.week);
  const cycleStart = cycleIndex * CGA_CYCLE_WEEKS;
  const selectedPhase = cgaPhaseFor(state.week) ?? {name:""};
  const selectedWeek = cgaWeekInfo(state.week,currentRecord());
  const oldUnload = legacyUnload(state.week,currentRecord());
  const cyclePhases = cgaCyclePhases();
  const visibleCycles = cgaVisibleCycles(state.sessions,state.week);
  const dayLabels = days.map((day,index) => day.label ?? ["Squat","Press","Hinge","Conditioning"][index] ?? day.name ?? "Workout");
  const selectedDay = state.day;
  const selectedStatus = sessionStatus(recordFor(state.week,selectedDay));
  const phaseLabel = oldUnload ? "Unload (earlier plan)" : selectedPhase.name;
  // Every template runs 8-week cycles (2026-12-13): the picker shows the
  // viewed cycle's weeks, grouped by phase, with a button per cycle.
  return `<section class="panel week-plan" aria-label="Weekly training plan">
    <details id="training-phases" class="training-phases">
    <summary class="week-nav-trigger">
      <span class="week-nav-copy">
        <strong class="week-nav-week">${visibleCycles.length > 1 || cycleIndex > 0 ? `Cycle ${cycleIndex+1} · ` : ""}Week ${cgaCycleWeek(state.week)+1}</strong>
        <span class="week-nav-phase">${escapeHTML(phaseLabel)}</span>
      </span>
      <span class="week-nav-action">Change <i class="week-nav-chevron" aria-hidden="true"></i></span>
    </summary>
    ${visibleCycles.length > 1 ? `<div class="cycle-picker" role="group" aria-label="Training cycles">${visibleCycles.map(cycle =>
      `<button type="button" class="phase-week cycle-button" data-week="${cycle*CGA_CYCLE_WEEKS + cgaCycleWeek(state.week)}" aria-pressed="${cycle===cycleIndex}" aria-label="Cycle ${cycle+1}">Cycle ${cycle+1}</button>`).join("")}</div>` : ""}
      <h3 class="block-heading">Cycle ${cycleIndex+1} · Weeks ${cycleStart+1}–${cycleStart+CGA_CYCLE_WEEKS}</h3>
      <div class="phase-timeline" data-phase-count="${cyclePhases.length}">${cyclePhases.map(phase => `
      <div class="phase-group" data-phase="${phase.style}" role="group" aria-label="${phase.name}">
        <h4>${phase.name}</h4>
        <div class="phase-weeks">${Array.from({length:phase.end-phase.start},(_,offset) => {
          const index = cycleStart + phase.start + offset;
          const info = cgaWeekInfo(index,recordFor(index,0));
          return `<button type="button" class="phase-week" aria-label="${cgaWeekLabel(index)}, ${info.phase ?? phase.name}"
            data-week="${index}" aria-pressed="${state.week===index}"${typeof cgaIsUnloadWeek==="function" && cgaIsUnloadWeek(index) ? ' data-unload="true" title="Unload week"' : ""}>W${phase.start+offset+1}</button>`;
        }).join("")}</div></div>`).join("")}</div>
    <p class="muted">${oldUnload ? weeks[unloadWeek].focus : selectedWeek.focus ?? ""}</p>
    </details>
    <p class="week-tally">${furnaceProgram ? `${finished} of 4 circuit days finished` : conjugateProgram ? `${finished} of 4 lifting days finished` : `${finished} of 3 lifting days finished`}</p>
    <div class="days" role="group" aria-label="Training days">${days.map((day,index) => {
      const status = sessionStatus(recordFor(state.week,index));
      return `<button type="button" class="day" data-day="${index}" data-status="${status}" aria-pressed="${state.day===index}">
        <span class="day-number">Day <b>${index+1}</b></span>
        <small class="week-nav-sr">${escapeHTML(dayLabels[index])}</small>
        <span class="day-status week-nav-sr ${status==="Finished" ? "finished" : ""}">${status}</span>
        <span class="week-nav-status-icon" aria-hidden="true"></span>
      </button>`;
    }).join("")}</div>
    <div class="week-nav-selected" aria-live="polite">
      <strong>${escapeHTML(dayLabels[selectedDay] ?? "Workout")}</strong>
      <span class="week-nav-selected-status" data-status="${selectedStatus}">${selectedStatus}</span>
    </div>
  </section>`;
}
function setRecorded(exercise,row) {
  if (!row || !validNumber(row.value)) return false;
  if (!exercise.weighted || validNumber(row.load)) return true;
  // Loadless medicine-ball rows logged before the ball was a weighted
  // implement stay completed history; their weight reads "Not recorded".
  return exercise.medBall === true && row.done === true;
}
function prescription(exercise) {
  return `<p class="prescription"><strong>${targetText(exercise)}</strong> · ${cgaEffectiveDetailHTML(exercise)}</p>`;
}
// The RPE strip is a preview as you type and a bright, single-zone
// confirmation after Complete Set. The number stays exactly as entered in
// the journal; the ten lamps round half steps visually to the nearest lamp.
// Color describes effort, not whether the set met its prescribed cap.
function rpeVisual(value) {
  if (!validNumber(value)) return null;
  const number = Number(value);
  if (number < 1 || number > 10 || !Number.isInteger(number * 2)) return null;
  const level = Math.round(number);
  const zone = level <= 6 ? "green" : level <= 8 ? "yellow" : "red";
  const label = number === 10 ? "Max effort" : level >= 9 ? "Very hard" : level >= 7 ? "Hard" : level >= 5 ? "Moderate" : "Light";
  return {number,level,zone,label};
}
function rpeCaptionText(value) {
  // Empty/out-of-range: no caption. The field label already asks
  // effort question — repeating it under the strip was the
  // duplicate Jason flagged 2026-12-17 8:03 PM ET.
  if (!validNumber(value)) return "";
  const rpe = Number(value);
  if (rpe < 1 || rpe > 10) return "";
  if (rpe >= 10) return "0 reps left — max effort";
  if (rpe >= 9) return "≈ 1 rep left";
  if (rpe >= 8) return "≈ 2 reps left";
  if (rpe >= 7) return "≈ 3 reps left";
  if (rpe >= 6) return "≈ 4 reps left";
  if (rpe >= 5) return "≈ 5+ reps left";
  if (rpe >= 3) return "Easy — lots left";
  return "Warm-up light";
}
function rpeMeterHTML(value,confirmed=false) {
  const visual = rpeVisual(value);
  return `<span class="rpe-strip${confirmed && visual ? " confirmed" : ""}" data-rpe-zone="${visual?.zone ?? ""}" aria-hidden="true">${Array.from({length:10},(_,i)=>`<i class="${i < (visual?.level ?? 0) ? "on" : ""}"></i>`).join("")}</span>`;
}
function rpeStripHTML(value,confirmed=false) {
  return `${rpeMeterHTML(value,confirmed)}<span class="rpe-caption">${rpeVisual(value) ? rpeCaptionText(value) : ""}</span>`;
}
function cgaEffortLimit(exercise) {
  return validNumber(exercise?.cap) ? Number(exercise.cap) : null;
}
function cgaRpePlainText(value, limit, rated=true) {
  const visual = rpeVisual(value);
  if (!visual) return "1 is very light · 10 is max effort. Half points can be typed below.";
  if (!rated) {
    if (limit != null && visual.number > limit)
      return "Last set was rated " + visual.number + "/10 — above your effort limit of RPE " + limit +
        ". Tap or type this set's effort. Nothing here recommends going above your limit.";
    return "Last set was rated " + visual.number + "/10. Tap or type this set's effort.";
  }
  if (limit != null && visual.number > limit)
    return "You rated " + visual.number + "/10 — above your effort limit of RPE " + limit +
      ". Logged honestly; the next set eases down. Nothing here recommends going above your limit.";
  return "You rated " + visual.number + "/10 — " + rpeCaptionText(value) + ".";
}
function cgaRpeIsPrefill(input) {
  return !!input && input.dataset.cgaRpePrefill !== undefined && String(input.value) === String(input.dataset.cgaRpePrefill);
}
function cgaRpePickerHTML(exercise,index,value,rated=true) {
  const visual = rpeVisual(value);
  const limit = cgaEffortLimit(exercise);
  const above = visual != null && limit != null && visual.number > limit;
  const target = limit != null ? "Your effort limit: RPE ≤ " + limit + " · " : "";
  return `<div class="cga-rpe-picker" role="group" data-effort-limit="${limit ?? ""}" data-above-limit="${above}" aria-label="How hard did that feel? Choose RPE 1 to 10 for set ${index+1}">
    <p class="cga-rpe-question"><strong>How hard did that feel?</strong><span>${target}tap your effort</span></p>
    <div class="cga-rpe-scale">${Array.from({length:10},(_,i)=>i+1).map(n =>
      `<button type="button" class="cga-rpe-choice${limit != null && n > limit ? " above-limit" : ""}" data-cga-rpe="${n}" data-zone="${n<=4?"easy":n<=6?"moderate":n<=8?"hard":"max"}" aria-pressed="${visual != null && visual.level===n}" aria-label="RPE ${n} of 10${limit != null && n > limit ? ", above your effort limit" : ""}">${n}</button>`).join("")}</div>
    <p class="cga-rpe-plain" aria-live="polite">${escapeHTML(cgaRpePlainText(value, limit, rated))}</p>
  </div>`;
}
function paintRpeHint(input,confirmed=false) {
  const card = input?.closest(".set-card");
  const picker = card?.querySelector(".cga-rpe-picker");
  if (picker && input) {
    const visual = rpeVisual(input.value);
    for (const button of picker.querySelectorAll("[data-cga-rpe]")) {
      button.setAttribute("aria-pressed", String(visual != null && Number(button.dataset.cgaRpe) === visual.level));
    }
    const limit = validNumber(picker.dataset.effortLimit) ? Number(picker.dataset.effortLimit) : null;
    picker.dataset.aboveLimit = String(visual != null && limit != null && visual.number > limit);
    const plain = picker.querySelector(".cga-rpe-plain");
    if (plain) plain.textContent = cgaRpePlainText(input.value, limit, confirmed || !cgaRpeIsPrefill(input));
  }
  const label = input?.closest("label");
  if (!label) return;
  const visual = rpeVisual(input.value);
  const caption = label.querySelector(".rpe-caption");
  if (caption) caption.textContent = visual ? rpeCaptionText(input.value) : "";
  const meter = label.querySelector(".rpe-strip");
  if (!meter) return;
  const cardLimit = card && validNumber(card.dataset.effortLimit) ? Number(card.dataset.effortLimit) : null;
  meter.dataset.rpeZone = visual && cardLimit != null && visual.number > cardLimit ? "above" : visual?.zone ?? "";
  meter.classList.toggle("confirmed",confirmed && !!visual);
  meter.querySelectorAll("i").forEach((segment,i)=>segment.classList.toggle("on",i < (visual?.level ?? 0)));
}
function loggedEffortHTML(value) {
  const visual = rpeVisual(value);
  if (!visual) return "";
  return `<strong>Last set · ${visual.number}/10 · ${visual.label}</strong>${rpeMeterHTML(value,true)}`;
}
function paintLastSetEffort() {
  const region = view.querySelector("#last-set-effort");
  if (!region) return;
  const record = currentRecord();
  const row = lastSetEffort?.session === keyFor(state.week,state.day) && !record.finished ?
    record.sets?.[lastSetEffort.logKey]?.[lastSetEffort.set] : null;
  const html = row?.done ? loggedEffortHTML(row.rpe) : "";
  const signature = html ? JSON.stringify([lastSetEffort, row.rpe]) : "";
  if (region.dataset.effortSignature !== signature) {
    region.dataset.effortSignature = signature;
    region.innerHTML = html;
  }
  region.hidden = !html;
}
function logField(exercise,index,key,label,value,max,step,placeholder,min=0,confirmed=false) {
  if (key === "value" && !["min","ft","in","mi","km","yd","m"].includes(exercise.unit)) step = 1;
  // The RPE label carries the shared info button (survey fix): a client
  // who forgets what RPE means is looking at exactly this label.
  const labelHTML = key === "rpe" ? `<span class="field-label"><span class="cga-effort-guided">How hard did that feel? (RPE 1–10)</span><span class="cga-effort-compact">${label}</span> ${infoButtonHTML("rpe")}</span>` : label;
  const hintHTML = key === "rpe" ? rpeStripHTML(value,confirmed) : "";
  return `<label${key === "rpe" ? ' class="cga-effort-field"' : ""}>${labelHTML}<input aria-label="${exercise.name}, set ${index+1}, ${label}" data-exercise="${exerciseLogKey(exercise)}" data-set="${index}" data-field="${key}" type="number" min="${min}" max="${max}" step="${step}" inputmode="${step===1 ? "numeric" : "decimal"}" value="${escapeHTML(value)}" placeholder="${placeholder}" ${currentRecord().finished ? "readonly" : ""}>${hintHTML}</label>`;
}
const valueLabel = {reps:"Reps", "reps/side":"Reps per side", ft:"Feet", in:"Inches", sec:"Seconds", "sec/side":"Seconds per side", min:"Minutes", mi:"Miles", km:"Kilometres", yd:"Yards", m:"Metres"};
// Store broad jumps in inches so old journals and synced entries share one format.
const jumpInchesToFeet = inches => Number((Number(inches) / 12).toFixed(2));
const displayResult = (exercise,value) => exerciseLogKey(exercise)==="broad-jump" && validNumber(value) ?
  jumpInchesToFeet(value) : value;

 // Adaptive Challenge selections are temporary until the chosen set is
 // logged under its own existing swap key. Completed and draft rows are
 // resolved through performedExercise; abandoning a selection changes no data.
const rpeChallengeSelection = new Map();
// Optional self-reported effort on ordinary bodyweight sets; never prefill this effort.
function rpeBodyweightChallengeSource(exercise) {
  if (furnaceProgram || exercise.weighted || exercise.logKey || !challengeVariantsFor(exercise).length) return false;
  if (rpeProgram) return true;
  const record=currentRecord();
  const session=getSession(state.week,state.day,record);
  return sharedChallengeAllowed(record,session,exercise,1,state.week);
}
function rpeChallengeKey(id,index) { return keyFor(state.week,state.day) + ":" + id + ":" + index; }
function rpeChallengeChoices(id,index) {
  if (currentRecord().occupationalTier>=3 || (currentRecord().preFlight?.skipped===false && currentRecord().preFlight.readiness_score<=4)) return [];
  if (furnaceProgram) return [];
  const record = currentRecord();
  const session = getSession(state.week,state.day,record);
  const original = session.exercises.find(item => item.id === id);
  return rpeProgram && typeof rpeChallengeOptions === "function"
    ? rpeChallengeOptions(record,session,original,index)
    : sharedChallengeOptions(record,session,original,index,typeof rpeSettings === "function" ? rpeSettings() : {},state.week);
}
function rpeChallengeSelected(exercise,index) {
  if (furnaceProgram) return exercise;
  const record = currentRecord();
  // Resolve an already-started challenge draft even after reload. Do not
  // discard its entered weight/reps/RPE or let a normal swap overwrite it.
  const draft = performedSwapChoices(exercise).find(option => option.challengeOnly &&
    Object.values(record.sets?.[option.logKey]?.[index] ?? {}).some(value =>
      value !== "" && value != null && value !== false));
  if (draft) return draft;
  const key = rpeChallengeSelection.get(rpeChallengeKey(exercise.id,index));
  if (!key) return exercise;
  return rpeChallengeChoices(exercise.id,index).find(option => option.logKey === key) ?? exercise;
}
function rpeChallengePanel(id,index) {
  const options = rpeChallengeChoices(id,index);
  if (!options.length) return "";
  const key = rpeChallengeSelection.get(rpeChallengeKey(id,index));
  const selected = options.find(option => option.logKey === key);
  return '<div class="notice"><strong>Adaptive Challenge</strong><p class="muted">' +
    (selected ? escapeHTML(selected.note) : "Feeling stronger? Only choose a challenge if the previous set felt easy and pain-free. Keep today's effort cap.") +
    '</p><div class="inline-swap-options">' + options.map(option =>
    '<button type="button" class="button" data-rpe-challenge="' + escapeHTML(option.logKey) +
    '" data-challenge-id="' + escapeHTML(id) + '" data-challenge-index="' + index +
    '" aria-pressed="' + (key === option.logKey) + '"><strong>' + escapeHTML(option.name) +
    '</strong><small>' + escapeHTML(dose(option)) + ' · RPE ≤ ' + option.cap + '</small></button>').join("") +
    (selected ? '<button type="button" class="button" data-rpe-challenge="" data-challenge-id="' +
      escapeHTML(id) + '" data-challenge-index="' + index + '">Restore original set</button>' : "") + '</div></div>';
}
function refreshRpeChallenges() {
  if (furnaceProgram) return;
  for (const panel of view.querySelectorAll("[data-rpe-challenge-panel]")) {
    const card = panel.closest(".set-card");
    if (card) panel.innerHTML = rpeChallengePanel(card.dataset.rowExercise,Number(card.dataset.rowSet));
  }
}

// Customer education is a presentation layer. These prompts never modify a set,
// choose a dose, save a check-in, or bypass screening/effort limits.
function cgaSetEducationHTML(exercise,index,confirmed) {
  if (confirmed) return "";
  const first=index===0;
  const cue=typeof exerciseTechniqueCue==="function" ? exerciseTechniqueCue(exercise.name) : "";
  return `<div class="cga-set-education">
    ${first ? `<div class="cga-learn-note"><strong>Learn this movement</strong><p>Watch the demonstration above and review Technique &amp; coaching before beginning.</p><p>Practice controlled, pain-free repetitions within the prescribed effort limit.</p></div>` : ""}
    <details class="cga-set-coach"><summary><span>Ask CGA Coach</span><small>Help with this set</small></summary>
      <button type="button" class="cga-coach-x" data-cga-coach-close aria-label="Close CGA Coach help"><span aria-hidden="true">✕</span></button>
      <div class="cga-coach-body">
        <div class="cga-coach-choices">
          <button type="button" class="button" data-cga-coach-action="load">${exercise.weighted?"Choose my weight":"How hard should I work?"}</button>
          <button type="button" class="button" data-cga-coach-action="demo">Show me the movement</button>
          <button type="button" class="button" data-cga-coach-action="equipment">Equipment or alternative</button>
          <button type="button" class="button" data-cga-coach-action="time">Short on time</button>
          <button type="button" class="button" data-cga-coach-action="recovery">Low energy</button>
          <button type="button" class="button" data-cga-coach-action="pain">Movement hurts</button>
        </div>
        <p class="cga-set-coach-answer" role="status" hidden></p>
        <p class="cga-coach-more"><a href="#trainer">Open full CGA Coach</a><button type="button" class="button" data-cga-coach-close>Close</button></p>
      </div>
    </details></div>`;
}
function cgaSetCoachAction(button) {
  const card=button.closest(".set-card");
  const answer=card?.querySelector(".cga-set-coach-answer");
  if (!card || !answer || currentRecord().finished || card.classList.contains("recorded")) return;
  const action=button.dataset.cgaCoachAction;
  const ex=cgaCardExercise(card);
  if (!ex) return;
  if (action==="load") {
    // Use the actual rendered recommendation, including any fatigue adjustment.
    // Never invent, overwrite, or save a weight.
    const hint=card.querySelector(".load-hint")?.textContent.trim().replace(/^·\s*/,"");
    answer.textContent=ex.weighted
      ? (hint ? "Your plan: "+hint+". " : "No starting weight is established for this set. ")+"Choose a controllable load within today's prescribed effort limit. Log the weight and reps you actually complete; stop if the movement causes pain."
      : "Follow the prescribed reps or time. Keep the movement controlled and stay within today's effort limit; stop if it causes pain.";
  } else if (action==="demo") {
    const photo=card.querySelector(".cga-photo-guide");
    const demo=card.querySelector("details.inline-demo");
    const technique=card.querySelector("details.technique");
    if (demo) demo.open=true;
    if (technique) technique.open=true;
    answer.textContent=photo ? "Review the two positions above and the technique cues. Tap the pictures to enlarge them." : demo ? "View the exact movement above, then review the technique cues." : "A demonstration is not available for this movement. Review its technique; do not guess at an unfamiliar movement.";
    (photo || demo || technique)?.scrollIntoView?.({block:"nearest"});
  } else if (["equipment","time","recovery","pain"].includes(action)) {
    if (action==="pain") {
      answer.textContent="Stop the movement that causes pain. Do not try to train through it or swap to another painful movement.";
      answer.hidden=false;
    }
    if (typeof trainerOpenQuickCoach==="function") trainerOpenQuickCoach(action, card.dataset.rowExercise);
    return;
  } else return;
  answer.hidden=false;
}
// Exercise-specific tempo (Refs #54): a read-only strip on the performed set
// that restates the tempo the program already wrote in the exercise's
// coaching text. It never infers a duration from a rest timer, hold target
// or RPE, and it stays out of the way where the PULSE Tempo Line runs.
const workoutTempoPatterns = [
  [/Lower for about 2 sec, pause 3 sec, then drive up\./i, [["Lower","~2 sec"],["Pause","3 sec"],["Lift","Drive up"]]],
  [/Lower 5 sec, then drive up\./i, [["Lower","5 sec"],["Lift","Drive up"]]],
  [/Lower for three seconds\b/i, [["Lower","3 sec"]]],
  [/full 3-second pause\b/i, [["Pause","3 sec"]]],
  [/Control the descent and accelerate up\./i, [["Lower","Controlled"],["Lift","Accelerate"]]],
  [/Lower under control, then explode up\./i, [["Lower","Controlled"],["Lift","Explosive intent"]]],
  [/Lower under control and drive up smoothly\./i, [["Lower","Controlled"],["Lift","Smooth"]]],
  [/\b(?:Control the lowering phase|Control the lowering|Lower under control|lower with control)\b/i, [["Lower","Controlled"]]],
  [/Pause briefly at the top\./i, [["Top","Brief pause"]]]
];
function workoutTempoCue(exercise) {
  if (!exercise || exercise.tempo || !["reps","reps/side"].includes(exercise.unit)) return null;
  const detail = String(exercise.detail ?? "");
  return workoutTempoPatterns.find(([pattern]) => pattern.test(detail))?.[1] ?? null;
}
function workoutTempoBanner(exercise) {
  const phases = workoutTempoCue(exercise);
  if (!phases) return "";
  return `<p class="cga-tempo-banner" data-tempo-cue><span class="cga-tempo-label">Tempo</span>${phases.map(([phase,cue])=>`<span class="cga-tempo-phase"><small>${escapeHTML(phase)}</small> <strong>${escapeHTML(cue)}</strong></span>`).join("")}</p>`;
}
// A weight the app filled in (not typed) carries data-cga-prefill, so a later
// recalculation — after the member edits an earlier set — may replace it;
// a typed weight is never replaced.
function cgaMarkPrefill(html, prefill) {
  return prefill == null ? html : html.replace('data-field="load"', `data-field="load" data-cga-prefill="${escapeHTML(String(prefill))}"`);
}
function cgaPrefillable(input, touchKey) {
  return !!input && !touchedLoadFields.has(touchKey) && (input.value === "" || (input.dataset.cgaPrefill !== undefined && input.value === input.dataset.cgaPrefill));
}
// A numeric placeholder is guidance, not a fabricated journal entry. Only use
// an authored starting load, or the exact DB split squat's unloaded calibration.
// Never infer a weight for an unknown strength movement from age or body mass.
function cgaInitialLoadNumber(exercise) {
  if (!exercise.weighted || cgaEffortRestricted(exercise)) return null;
  if (exercise.low != null && validNumber(exercise.low)) return Number(exercise.low);
  if (exercise.name === "Dumbbell split squat") return 0;
  if (exercise.logKey) return null; // alternative: do not borrow the original lift's load
  const authored=String(startingLoads[exercise.id]??"");
  if (/^bodyweight or /i.test(authored)) return 0;
  const match=authored.match(/(\d+(?:\.\d+)?)(?:\s*[–-]\s*\d+(?:\.\d+)?)?\s*lb\b/i);
  return match ? Number(match[1]) : null;
}
function logRow(exercise,index,inRound=false,advice=null,alreadyLogged=false,pairSide=null) {
  const values = currentRecord().sets[exerciseLogKey(exercise)]?.[index] ?? {};
  const recorded = setRecorded(exercise,values);
  const confirmed = recorded && (values.done || currentRecord().finished);
  // Skipped (master mandate §4): the member could not do this set. It is
  // passed over in the workout flow but never counted as done, and any
  // value typed into it later logs it normally.
  const skipped = values.skipped === true && !confirmed;
  // A within-session suggestion (v21) outranks the between-session starting
  // advice on rows after a logged set: it is based on what just happened.
  const within = alreadyLogged ? null : nextSetAdvice(exercise,index);
  const suggestion = within ? `try ~${within.weight}${within.units} (${within.reason})` :
    loadTarget(exercise,advice);
  // The suggestion also prefills this row's weight field when the field is
  // still untouched: the journal holds no load for the row and the user has
  // not typed in the field (touchedLoadFields also covers type-then-clear).
  // It is a render-time default only — nothing is written to the journal
  // unless the user taps Done on this set, like anything typed.
  // Set-by-set recommendation (master mandate §3): with no logged set before
  // this one, the between-session advice (this exact exercise's history)
  // prefills the field too, so every weighted set opens with a number.
  const recommended = within ? within.weight : (!alreadyLogged && validNumber(advice?.weight) && Number(advice.weight) > 0 && exercise.weighted ? Number(advice.weight) : null);
  const prefill = recommended != null && !validNumber(values.load) &&
    !touchedLoadFields.has(loadTouchKey(exercise,index)) ? recommended : null;
  // The program's own starting weight (no history yet) shows inside the
  // field as a placeholder: visible, but never logged until the member
  // enters or confirms a number.
  const initialLoad = !advice ? cgaInitialLoadNumber(exercise) : advice.weight === 0 ? 0 : null;
  const loadPlaceholder = recommended != null ? String(recommended) :
    initialLoad != null ? `~${initialLoad}` : "Start light";
  const rest = restRecommendation(exercise);
  const restKey = `${keyFor(state.week,state.day)}:${exerciseLogKey(exercise)}:${index}`;
  const setNumber = exercise.id === "broad-jump" ? "Attempt" : "Set";
  const broadJump = exerciseLogKey(exercise)==="broad-jump";
  const flowClass = restKey===flowRestingKey ? " resting" : restKey===flowNextKey ? " up-next" : "";
  return `<div class="set-card ${confirmed || skipped ?"recorded":""}${skipped ? " cga-skipped" : ""}${(confirmed || skipped) && !flowClass ? " collapsed" : ""}${flowClass}"${pairSide ? ` data-pair="${pairSide}"` : ""} data-row-exercise="${exercise.id}" data-row-log-key="${exerciseLogKey(exercise)}" data-row-set="${index}"${validNumber(exercise.cap) ? ` data-effort-limit="${exercise.cap}"` : ""}
    ${rest ? `data-rest-key="${restKey}" data-rest-seconds="${rest.seconds}"
      data-rest-label="${escapeHTML(exercise.name)} · ${setNumber} ${index+1}"` : ""}>
    <span class="cga-rest-next-label">Next set</span>${pairSide ? `<div class="cga-pair-label"><span class="cga-pair-letter" aria-hidden="true">${pairSide}</span>Exercise ${pairSide}<small>${pairSide==="A" ? "then B" : "after A"}</small></div>` : ""}<div class="cga-active-exercise-title" role="heading" aria-level="4">${escapeHTML(exercise.name)}</div>
    <div class="set-target"><strong>${setNumber} ${index+1}${exercise.sets ? " of " + exercise.sets : ""}</strong><span class="set-kind">${exercise.weighted ? "Weighted exercise" : "Bodyweight exercise"}</span></div>
    <p class="set-prescription">${alreadyLogged ? "Logged as " + escapeHTML(exercise.name) :
      "Target · " + dose(exercise)}${rest ? " · Rest " + rest.text : ""}</p>
    ${alreadyLogged || confirmed || skipped || currentRecord().finished ? "" :
      cgaLiveCoachingHTML(exercise,index,within,advice,suggestion,recommended,initialLoad)}
    ${alreadyLogged ? "" : workoutTempoBanner(exercise)}
    ${!alreadyLogged && !confirmed && !currentRecord().finished && typeof cgaSetTimerHTML==="function" ? cgaSetTimerHTML(exercise,restKey) : ""}
    ${typeof exerciseInlineDemoHTML === "function" ? exerciseInlineDemoHTML(exercise.name) : howToHTML(exercise,true)}
    <div class="log-row ${exercise.weighted ? "" : "loadless"}">
    ${exercise.weighted ? cgaMarkPrefill(logField(exercise,index,"load","Weight",validNumber(values.load) ? values.load : prefill ?? values.load,2000,0.25,loadPlaceholder),prefill) : `<div class="log-tile" aria-label="Weight: bodyweight"><span class="field-label">Weight</span><span class="log-tile-value">BW</span></div>`}
    ${logField(exercise,index,"value",valueLabel[exercise.unit] ?? "Result",displayResult(exercise,values.value),
      exercise.unit==="reps" ? 100 : 2000,broadJump ? 0.01 : 0.25,"—")}
    ${logField(exercise,index,"rpe","RPE",values.rpe,10,0.5,"1–10",1,confirmed)}
    <button type="button" class="button set-done complete-set" data-next-set ${currentRecord().finished ? "disabled" : ""} aria-label="Complete set ${index+1} of ${exercise.name}">COMPLETE SET</button>
    </div>
    ${alreadyLogged || confirmed || skipped || currentRecord().finished ? "" : cgaRpePickerHTML(exercise,index,values.rpe)}
    <details class="technique"><summary>Technique &amp; coaching ${cgaLiveTimerChipHTML()}</summary><p>${cgaEffectiveDetailHTML(exercise)}</p>${exercise.tempoGuidance ? `<p>${escapeHTML(cgaEffectiveTempoGuidance(exercise))}</p>` : ""}${typeof exerciseTechniqueCue === "function" && exerciseTechniqueCue(exercise.name) ? `<p>${escapeHTML(exerciseTechniqueCue(exercise.name))}</p>` : ""}${exercise.tempo ? `<p>Tempo ${escapeHTML(String(exercise.tempo))} — follow the Tempo Line: lower, hold, lift.</p>` : ""}</details>
    ${cgaSetEducationHTML(exercise,index,confirmed)}
    ${!confirmed && !skipped && !alreadyLogged && !currentRecord().finished && typeof cgaVoiceRecognition !== "undefined" && cgaVoiceRecognition ? `<button type="button" class="button cga-voice-button" data-cga-voice-set>Log by voice</button>` : ""}
    ${!confirmed && !skipped && !alreadyLogged && !currentRecord().finished ? `<button type="button" class="cga-skip-set" data-skip-set aria-label="Skip set ${index+1} of ${escapeHTML(exercise.name)}">Couldn't do this set? Skip it</button>` : ""}
    ${skipped ? `<div class="set-summary cga-skip-summary"><span>Set ${index+1} skipped — not counted as done</span>${currentRecord().finished ? "" : `<button type="button" class="button set-edit" data-unskip-set>Log it instead</button>`}</div>` : ""}
    ${confirmed ? `<div class="set-summary"><span>Set ${index+1} logged${exercise.weighted ? " · " + (validNumber(values.load) ? escapeHTML(String(values.load)) + " lb" : "weight Not recorded") : ""} · ${validNumber(values.value) ? escapeHTML(String(displayResult(exercise,values.value))) + " " + escapeHTML(valueLabel[exercise.unit] ?? "") : "result Not recorded"} · ${validNumber(values.rpe) ? "RPE " + escapeHTML(String(values.rpe)) : "RPE Not recorded"}</span><button type="button" class="button set-edit" data-edit-set aria-expanded="false">Review / edit</button></div>` : ""}${exercise.tempo && !currentRecord().finished ? `<div class="tempo-bar" data-tempo-bar data-tempo="${exercise.tempo}" data-target-reps="${exercise.unit === "sec" ? Math.max(1, Math.round(exercise.target / 10)) : exercise.target}" data-log-key="${exerciseLogKey(exercise)}" data-set-index="${index}"></div>` : ""}
    <div class="set-footer">
      ${values.tutSeconds ? `<span class="muted">TUT ${values.tutSeconds}s logged</span>` : ""}
      ${rest ? `<span class="muted">Rest ${rest.text}</span>` : ""}
      <small class="set-status" aria-live="polite">${confirmed ? "Set logged" : skipped ? "Skipped" : recorded ? "Draft saved" : ""}</small>
    </div>${!furnaceProgram && index>0 && (exercise.challengeOnly || challengeVariantsFor(exercise).length) ? `<div data-rpe-challenge-panel>${rpeChallengePanel(exercise.id,index)}</div>` : ""}</div>`;
}
function adviceHTML(advice) {
  if (!advice) return "";
  const target = advice.weight ? `${advice.weight}${advice.units}` : "bodyweight";
  return `<details class="notice load-advice"><summary><strong>${advice.direction} · Start at ${target}</strong> <span class="muted">Why?</span></summary>
    <div>Week ${advice.week} top logged load: ${advice.attempted}${advice.units}. ${advice.reason}</div></details>`;
}
function performedExercise(active,index,original) {
  const results = currentRecord().sets;
  if (setRecorded(active,results[exerciseLogKey(active)]?.[index])) return active;
  return [original,...performedSwapChoices(original)].find(option =>
    setRecorded(option,results[exerciseLogKey(option)]?.[index])) ?? active;
}
// Which exercises' Alternatives folds are expanded, keyed by session and
// exercise id. Kept outside the journal record: it is pure view state, so
// re-renders (set logging, sync redraws) leave the fold as the user set it.
const openSwapFolds = new Set();
// Exercise demo videos (Jason's standing rule, 2026-12-14): every
// exercise on every template opens a demonstration video. Where the
// exercise name is on its own it IS the link (swapLink / exerciseVideoLink
// in exercise-videos.js); where the name sits inside a button (an
// Alternatives option, a conditioning plan, a logged set) this small
// "Watch how" link rides beside it. Replaces the "Show me how" photos.
function howToHTML(exercise, compact = false) {
  if (!exercise?.name || typeof exerciseVideoButtonHTML !== "function") return "";
  return exerciseVideoButtonHTML(exercise.name, compact);
}
// Load fields the user has typed in, keyed by session, exercise log key
// and set (v21). A within-session suggestion may prefill a load field only
// while it is untouched; once the user types in it — including typing and
// then clearing it — no render or Done-flow update may put a value back.
const touchedLoadFields = new Set();
// Same rule for RPE fields (survey fix): once the trainee types an RPE
// — including typing then clearing — the Done-flow prefill never puts a
// value back.
const touchedRpeFields = new Set();
const loadTouchKey = (exercise,index) =>
  `${keyFor(state.week,state.day)}:${exerciseLogKey(exercise)}:${index}`;
function inlineSwapsHTML(exercise,original) {
  if (currentRecord().finished || (state.day===3 && !furnaceProgram) || original.id==="broad-jump") return "";
  if (!swaps[original.id]?.length) return "";
  const choices = displayedSwapChoices(original,exercise,sessionStyle());
  const foldKey = `${keyFor(state.week,state.day)}:${original.id}`;
  const open = openSwapFolds.has(foldKey);
  return `<div class="inline-swaps" role="group" aria-label="Alternatives to ${original.plannedSwap ? exercise.name : original.name}">
    <button type="button" class="swap-fold" data-swap-fold="${original.id}" aria-expanded="${open}">
      <span class="swap-fold-label">Swap exercise</span>
      ${exercise.logKey ? `<span class="swap-fold-active">${exercise.name}</span>` : ""}
      <span class="swap-fold-chevron" aria-hidden="true">${open ? "▾" : "▸"}</span>
    </button>
    ${open ? `<div class="inline-swap-options">${choices.map(option=>{
      const suggestion = recommendLift(state.sessions,state.week,state.day,option);
      const load = loadTarget(option,suggestion) || "Bodyweight";
      const button = `<button type="button" class="button" data-lift="${original.id}" data-inline-swap="${exerciseLogKey(option)}"
        aria-pressed="${exerciseLogKey(exercise)===exerciseLogKey(option)}">
        <strong>${option.name}</strong><small>${dose(option)} · ${load}</small>${essentialsProgram ? `<small>${escapeHTML(foundryExerciseCues[option.name][0])}</small>` : ""}
      </button>`;
      const how = howToHTML(option,true);
      return how ? `<div class="swap-option-cell">${button}${how}</div>` : button;
    }).join("")}</div>
    ${exercise.logKey && !original.plannedSwap ? `<button type="button" class="button" data-lift="${original.id}" data-inline-swap="">Restore ${original.name}</button>` : ""}` : ""}
    </div>`;
}
function conditioningAlternativesHTML(exercise,original) {
  if (state.day!==3 || original.id!=="run" || currentRecord().finished) return "";
  const cond = getSession(state.week,state.day,currentRecord()).conditioning;
  if (!cond) return "";
  return `<div class="inline-swaps" role="group" aria-label="Conditioning options for this week">
    <span class="muted">Recommended for this week · ${cond.reason}</span>
    <div class="inline-swap-options">${cond.plans.map(plan=>{
      const key = conditioningPlanKey(plan);
      return `<div class="swap-option-cell"><button type="button" class="button" data-cond-plan="${key}"
        aria-pressed="${exercise.name===plan[0]}">
        <strong>${plan[0]}</strong><small>${plan[1]} min · RPE ${plan[2]}</small>
      </button>${howToHTML({name:plan[0]},true)}</div>`;
    }).join("")}</div>
    </div>`;
}
function exerciseHTML(exercise,advice,original) {
  const title = swapLink(exercise);
  return `<section class="exercise"><h3>${title}${exercise.optional ? ` <span class="optional-tag">Optional</span>` : ""}</h3>${prescription(exercise)}
    ${inlineSwapsHTML(exercise,original)}
    ${conditioningAlternativesHTML(exercise,original)}
    ${exercise.tempoGuidance ? `<p>${escapeHTML(cgaEffectiveTempoGuidance(exercise))}</p>` : ""}
    ${exercise.conjMe && typeof conjugateMePanelHTML === "function" ? conjugateMePanelHTML(exercise,original) : ""}
    ${Array.from({length:exercise.sets},(_,index)=>{
      const planned = rpeChallengeSelected(exercise,index);
      const performed = performedExercise(planned,index,original);
      return logRow(performed,index,false,performed===exercise ? advice : null,performed!==planned || (!!performed.challengeOnly && !!currentRecord().sets?.[exerciseLogKey(performed)]?.[index]?.done));
    }).join("")}</section>`;
}
// Guided Practice Mode (master mandate §5): a practice round's short drills
// show together on one screen and can be logged with one tap at the end of
// the round. Each drill keeps its own row in the journal; results start at
// the prescribed reps only when the member taps "Log round", and any drill
// they changed or skipped keeps what they entered.
function cgaPracticeRoundHTML(drills, index) {
  if (currentRecord().finished) return "";
  const contacts = drills.reduce((sum, item) => sum + (Number(item.target) || 0), 0);
  return `<div class="cga-practice-log" data-practice-log-round="${index}">
    <p class="cga-practice-note"><strong>Practice round ${index+1}</strong> · ${contacts} easy contacts · quality over effort. Did every drill as written? Log the whole round at once.</p>
    <label class="cga-practice-rpe">Round RPE (1–10)<input type="number" min="1" max="10" step="0.5" inputmode="decimal" data-practice-rpe placeholder="1–10"></label>
    <button type="button" class="button set-done" data-practice-log>LOG ROUND AS WRITTEN</button>
    <small class="cga-practice-status" aria-live="polite"></small>
  </div>`;
}
function drillGroup(session,advice,originals) {
  const groupIds = session.contrast ? ["squat","cmj","db-jump","assisted"] : ["p-cmj","p-db","p-pogos"];
  const drills = session.exercises.filter(item=>groupIds.includes(item.id));
  return `<section class="exercise"><h3>${session.contrast ? "French Contrast" : "Jump practice"}</h3>
    <p>${session.contrast ? `After the primer, complete ${drills[0].sets} rounds for ${drills[0].sets + 1} squat working sets total. End the complex if jump height drops, landings get loud, or the squat grinds.` : "2 easy rounds before the squat."}</p>
    ${session.contrast ? `<div data-cga-exercise-context="squat"><h4>${swapLink(drills[0])}</h4>${inlineSwapsHTML(drills[0],originals.get("squat"))}</div>` : ""}
    ${drills.slice(session.contrast?1:0).map(item=>`<div class="drill-demo"><h4>${swapLink(item)}</h4>${session.contrast ? "" : inlineSwapsHTML(item,originals.get(item.id))}</div>`).join("")}
    ${Array.from({length:drills[0].sets},(_,index)=>`<details class="round" data-round="${keyFor(state.week,state.day)}:${index}"${session.contrast ? "" : ` data-cga-practice-round="${index}"`} ${index===0?"open":""}><summary>Round ${index+1}</summary>${drills.map(item=>{
      const performed = performedExercise(item,index,originals.get(item.id));
      return `<div class="drill"><p>${performed.detail}</p>${logRow(performed,index,true,advice[item.id],performed!==item)}</div>`;
    }).join("")}${session.contrast ? "" : cgaPracticeRoundHTML(drills,index)}</details>`).join("")}</section>`;
}
// --- Superset flow (v26, Jason's program only) -------------------------
// On Jason's lifting days the main lift stays standalone in straight
// sets, exactly as before; the accessories after it run as A/B pairs.
// Pairs form from consecutive accessories in the day's authored order,
// skipping a pairing only when the two exercises genuinely compete
// (same movement pattern below) — then the pairing shifts by one and
// the first of the two runs as a straight-sets single. A pair's sets
// interleave A, B, A, B …; when one exercise runs out of sets the other
// finishes its remaining sets straight, and an unpaired odd accessory
// runs straight sets after the pairs. Nothing about a set itself
// changes: it is logged against its own exercise with the same Done
// flow, journal entries and rest timer as a straight set.
// Patterns are keyed by program slot id: a substitute inherits its
// slot's pattern, since alternatives are same-pattern by design. An id
// missing from the table gets a pattern of its own and never competes.
const accessoryPatterns = {
  "ham-curl":"knee flexion", "incline-db":"horizontal press", "ring-row":"horizontal pull",
  "plank":"core", "calf":"calf", "row":"horizontal pull", "lunge":"single-leg",
  "db-rdl":"hinge", "rotation-reach":"core", "kb-swing":"hinge", "step-up":"single-leg",
  "press":"vertical press", "pulldown":"vertical pull", "sandbag":"carry",
  "rotation-chop":"core"
};
const accessoryPattern = exercise => accessoryPatterns[exercise.id] ?? `solo:${exercise.id}`;
function pairAccessoryBlocks(accessories) {
  const blocks = [];
  let pending = null;
  for (const exercise of accessories) {
    if (!pending) { pending = exercise; continue; }
    if (accessoryPattern(pending) !== accessoryPattern(exercise)) {
      blocks.push([pending,exercise]);
      pending = null;
    } else {
      blocks.push([pending]);
      pending = exercise;
    }
  }
  if (pending) blocks.push([pending]);
  return blocks;
}
function accessoryPairHTML(a, b, advice, originals, contrast = false) {
  const head = (exercise,tag) => { return `<div class="cga-pair-heading" data-pair="${tag}" data-cga-exercise-context="${escapeHTML(exercise.id)}"><h3><span class="pair-tag">${tag}</span> ${swapLink(exercise)}</h3>${prescription(exercise)}
    ${inlineSwapsHTML(exercise,originals.get(exercise.id))}
    ${exercise.tempoGuidance ? `<p>${escapeHTML(cgaEffectiveTempoGuidance(exercise))}</p>` : ""}
    </div>`; };
  const cards = (exercise,tag) => Array.from({length:exercise.sets},(_,index)=>{
    const planned = rpeChallengeSelected(exercise,index);
    const performed = performedExercise(planned,index,originals.get(exercise.id));
    return logRow(performed,index,true,performed===exercise ? advice[exercise.id] : null,performed!==planned || (!!performed.challengeOnly && !!currentRecord().sets?.[exerciseLogKey(performed)]?.[index]?.done),tag);
  });
  const aCards = cards(a,"A");
  const bCards = cards(b,"B");
  let body = "";
  for (let index=0; index<Math.max(aCards.length,bCards.length); index++) {
    body += (aCards[index] ?? "") + (bCards[index] ?? "");
  }
  return `<section class="exercise superset-pair">
    <p class="superset-note">${contrast ? "<strong>Strength + speed pair</strong> — finish A, take the full rest, then B. Recover again before repeating. Stop if speed drops or technique changes." : "<strong>Superset</strong> — alternate sets: A, then B, then A again. Each exercise rests while the other works, and the rest timer still runs after every set."}</p>
    ${head(a,"A")}
    ${head(b,"B")}
    ${body}</section>`;
}
function pairedAccessoriesHTML(accessories, advice, originals) {
  return pairAccessoryBlocks(accessories).map(block => block.length===2 ?
    accessoryPairHTML(block[0],block[1],advice,originals) :
    exerciseHTML(block[0],advice[block[0].id],originals.get(block[0].id))).join("");
}
function rpeCircuitRowsHTML(session,advice,originals) {
  // The optional conditioning circuit includes all movement stations.
  // Normal LOW anchor days have an authored group-A main circuit, then
  // a separate optional extra and mobility flow. Normal MID days keep their
  // straight-set anchor before the group-A accessory circuit. Never pull
  // separate extras into rounds; honor adaptations/removals and set counts.
  const isStation=e=>session.rpeCircuit ? !e.id.startsWith("rpe-cond-") : e.group==="A"&&!e.optional&&e.id!=="rpe-mobility";
  const stations=session.exercises.filter(isStation);
  const straight=session.exercises.filter(e=>!isStation(e));
  if(!stations.length)return straight.map(e=>exerciseHTML(e,advice[e.id],originals.get(e.id))).join("");
  const prefix=session.rpeCircuit||session.rpeBand!=="mid"?[]:straight;
  const finishers=prefix.length?[]:straight;
  const rounds=Math.max(...stations.map(e=>e.sets));
  let html=prefix.map(e=>exerciseHTML(e,advice[e.id],originals.get(e.id))).join("");
  for(let index=0;index<rounds;index++){
    const active=stations.filter(e=>index<e.sets);
    active.forEach((exercise,position)=>{
      const original=originals.get(exercise.id),planned=rpeChallengeSelected(exercise,index);
      const performed=performedExercise(planned,index,original);
      // Rest before the next station or full recovery after the last,
      // including before the separate conditioning finisher.
      const row={...performed,restSeconds:position===active.length-1?60:20};
      // A station is the exercise section, not the enclosing round.
      // Keep the genuine linked exercise heading and the direct-child
      // .exercise contract used by the focus/takeover and media audit.
      html+=`<section class="exercise" data-rpe-circuit-round="${index+1}" data-cga-exercise-context="${escapeHTML(exercise.id)}"><h3>${swapLink(exercise)}</h3><p class="superset-note">Round ${index+1} of ${rounds} · Station ${position+1} of ${active.length}. Take about 20 seconds between stations and 60 seconds after the round.</p>${inlineSwapsHTML(exercise,original)}${logRow(row,index,false,performed===exercise?advice[exercise.id]:null,performed!==planned || (!!performed.challengeOnly&&!!currentRecord().sets?.[exerciseLogKey(performed)]?.[index]?.done))}</section>`;
    });
  }
  return html+finishers.map(e=>exerciseHTML(e,advice[e.id],originals.get(e.id))).join("");
}
function sessionExercises(session) {
  const originals = new Map(getSession(state.week,state.day,currentRecord()).exercises.map(item=>[item.id,item]));
  const groupIds = session.contrast ? ["squat","cmj","db-jump","assisted"] : session.practice ? ["p-cmj","p-db","p-pogos"] : [];
  const advice = Object.fromEntries(session.exercises.map(item =>
    [item.id,recommendLift(state.sessions,state.week,state.day,item)]));
  if (rpeProgram && (session.rpeCircuit || (["low","mid"].includes(session.rpeBand) && session.rpeAnchor!=="conditioning"))) return rpeCircuitRowsHTML(session,advice,originals);
  if (ignitionProgram) {
    const strength = session.exercises.find(e => e.contrastRole === "strength");
    const power = session.exercises.find(e => e.contrastRole === "power");
    const paired = strength && power ? accessoryPairHTML(strength,power,advice,originals,true) : "";
    return paired + session.exercises.filter(e => !paired || (e !== strength && e !== power))
      .map(e => exerciseHTML(e,advice[e.id],originals.get(e.id))).join("");
  }
  if (conjugateProgram) {
    // Conjugate (design §5A): the main work — the ME lift, the DE
    // speed lifts, the Week 8 tests — stands alone in straight sets;
    // the accessories after it pair up A/B exactly like Jason's own
    // program (their ids carry no pattern-table entries, so
    // consecutive accessories pair, in the module's authored order).
    const head = session.exercises.filter(item => item.conjMain);
    const accessories = session.exercises.filter(item => !item.conjMain);
    return head.map(item => exerciseHTML(item,advice[item.id],originals.get(item.id))).join("") +
      pairedAccessoriesHTML(accessories,advice,originals);
  }
  if (!triphasicProgram || state.day===3) {
    return session.exercises.map(item => item.id === groupIds[0] ?
      drillGroup(session,advice,originals) : groupIds.includes(item.id) ? "" : exerciseHTML(item,advice[item.id],originals.get(item.id))).join("");
  }
  // Jason's lifting day: everything up to and including the main lift
  // (primers, the practice/contrast group, the lift itself) renders
  // exactly as before; the accessories after it pair up A/B.
  const mainLiftIds = ["squat","bench","deadlift"];
  const head = [];
  const accessories = [];
  let mainDone = false;
  for (const item of session.exercises) {
    if (groupIds.includes(item.id)) {
      if (item.id === groupIds[0]) {
        head.push(drillGroup(session,advice,originals));
        if (session.contrast) mainDone = true;
      }
    } else if (!mainDone) {
      head.push(exerciseHTML(item,advice[item.id],originals.get(item.id)));
      if (mainLiftIds.includes(item.id)) mainDone = true;
    } else accessories.push(item);
  }
  return head.join("") + pairedAccessoriesHTML(accessories,advice,originals);
}
// --- RPE template surfaces (rendered only when the rpe program is active;
// every other program's markup passes through untouched) -------------------
let cgaSetupOpen = null; // the member's own open/closed choice this visit
function rpeSetupPanelHTML() {
  const settings = rpeSettings();
  const gearLabels = typeof templateGearLabels !== "undefined" ? templateGearLabels :
    {cables:"Cable machine", dipBars:"Dip bars", stabilityBall:"Stability ball", medicineBall:"Medicine ball", kettlebells:"Kettlebells", treadmill:"Treadmill", bands:"Resistance bands", pullUp:"Pull-up bar"};
  const expLabels = {novice:"Novice", intermediate:"Intermediate", experienced:"Experienced"};
  // Your plan setup (mandate priority 3): open on the first visit so a new
  // member sets experience and equipment before training; once any workout
  // in this program has been started it folds to one summary line, so
  // today's workout leads the screen. The same controls sit one tap away.
  const trained = Object.values(state.sessions ?? {}).some(record => record && (record.finished || record.workoutStartedAt || record.workoutElapsedMs != null || record.circuitStartedAt));
  const gearCount = Object.entries(gearLabels).filter(([key]) => settings.gear[key]).length;
  const summary = `${expLabels[settings.experience] ?? "Experience"} · ${gearCount ? gearCount + " equipment " + (gearCount === 1 ? "choice" : "choices") : "bodyweight and dumbbells"}`;
  return `<details class="panel rpe-setup" aria-label="Your plan setup"${(cgaSetupOpen ?? !trained) ? " open" : ""}>
    <summary><h2>Your plan setup</h2><span class="rpe-setup-summary">${escapeHTML(summary)} · Edit</span></summary>
    ${!trained ? `<button type="button" class="button primary rpe-start-now" data-rpe-start-now>Start today's workout</button><p class="rpe-start-hint muted" data-rpe-start-hint>Training with less equipment? Check your list below first.</p>` : ""}
    <p class="muted">${essentialsProgram
      ? "Weighted sessions use dumbbells and a stable bench. Every lifting exercise has a bodyweight alternative. Turn on cable access only if you have a cable machine."
      : "Experience and equipment resolve the preset swap chains and scale accessory volume. Pre-ticked for a full basement gym — untick anything you don't have. Barbell, bench and dumbbells are always assumed; bodyweight is the floor."}</p>
    <div class="rpe-setup-row"><span>Experience</span><div class="rpe-setup-buttons">${Object.entries(expLabels).map(([value,label]) =>
      `<button type="button" class="button" data-rpe-exp="${value}" aria-pressed="${settings.experience===value}">${label}</button>`).join("")}</div></div>
    <div class="rpe-setup-row"><span>Equipment</span><div class="rpe-gear">${Object.entries(gearLabels).map(([key,label]) =>
      `<label><input type="checkbox" data-rpe-gear="${key}" ${settings.gear[key] ? "checked" : ""}> ${label}</label>`).join("")}</div></div>
    ${rpeProgram ? `<div class="rpe-setup-row"><span>Apple Health</span><div class="rpe-gear">
      <label><input type="checkbox" data-rpe-health ${settings.appleHealth ? "checked" : ""}> Upload finished workouts to Apple Health</label>
      <button type="button" class="button" data-rpe-health-setup aria-expanded="${rpeHealthSetupOpen}">Shortcut setup</button></div></div>
    ${rpeHealthSetupOpen ? rpeHealthSetupHTML() : ""}` : ""}${conjugateProgram && typeof conjugateSetupHTML === "function" ? conjugateSetupHTML(settings) : ""}
    
  </details>`;
}
// The one-time Shortcut recipe, mirrored word-for-word in intent from the
// template's companion guide (Apple-Health-Shortcut-Setup.md): the app
// hands each finished workout to a Shortcut named exactly "Log RPE
// Workout" as four lines of text (type, minutes, date, label), and the
// Shortcut — never the app — does the actual Health write.
function rpeHealthSetupHTML() {
  return `<div class="rpe-health-setup">
    <h3>Set up the “Log RPE Workout” Shortcut — one time, about 2 minutes</h3>
    <p class="muted">This app can't write to Apple Health by itself, so it hands each finished workout to a Shortcut, and the Shortcut does the logging. Build it once; after that, tapping Finish hands the workout over automatically — and a “Send to Apple Health” button stays on the finished workout in case you ever need to send it again.</p>
    <ol>
      <li>Open the <strong>Shortcuts</strong> app and tap <strong>+</strong> at the top right.</li>
      <li>Tap the name at the top, tap <strong>Rename</strong>, and type exactly <strong>Log RPE Workout</strong> — the name has to match letter for letter, or the app can't find it.</li>
      <li>Tap <strong>Add Action</strong>, search for <strong>Split Text</strong>, and add it: Split <strong>Shortcut Input</strong> at <strong>New Lines</strong>.</li>
      <li>Add <strong>Get Item from List</strong>: <strong>First Item</strong> from Split Text. (That's the workout type.)</li>
      <li>Add <strong>Get Item from List</strong> a second time: <strong>Item at Index 2</strong> from Split Text. (That's the minutes.)</li>
      <li>Add <strong>Get Numbers from Input</strong> and set its input to the item from the previous step (tap the field → Select Variable → the second Get Item result).</li>
      <li>Add an <strong>If</strong> block: the First Item <strong>contains Strength</strong>. Inside it, add <strong>Log Workout</strong> — Workout Type <strong>Traditional Strength Training</strong>, Duration set to the <strong>Numbers</strong> variable. Leave Calories and Distance blank.</li>
      <li>Add three more If blocks the same way, changing only the word and the type: <strong>Walking</strong> → Walking, <strong>Cycling</strong> → Cycling, <strong>Rowing</strong> → Rowing — each Log Workout with Duration set to the Numbers variable. (Walking is the treadmill, Cycling the stationary bike, Rowing the rowing machine.)</li>
      <li>Optional: add <strong>Show Notification</strong> at the very end with the text “Saved to Apple Health”. Then tap <strong>Done</strong>.</li>
    </ol>
    <p class="muted">The first time you send a workout, iOS asks whether the Shortcut may access your Health data — tap Allow (choose “always allow” if offered). That happens once.</p>
  </div>`;
}
function rpeModalityToggleHTML(session) {
  const options = essentialsProgram
    ? [["treadmill","Outdoor or treadmill walk"],["bike","Stationary bike"],["rower","Rowing machine"]]
    : [["treadmill","Treadmill"],["bike","Bike"],["rower","Rower"]];
  const locked = essentialsProgram && currentRecord().finished;
  return `<div class="rpe-modality"><span>Modality</span><div class="rpe-setup-buttons">${options.map(([value,label]) =>
    `<button type="button" class="button" data-rpe-modality="${value}" aria-pressed="${session.rpeModality===value}"${locked ? " disabled" : ""}>${label}</button>`).join("")}</div></div>`;
}
// The v5 pre-workout check-in — the session's first screen, replacing
// the single readiness tap in the same place in the flow. Three score
// rows (workday RPE, energy, soreness — distinct measurements), an
// optional sleep select, and optional multi-select localized fatigue
// with a sore/pain follow-up per flagged area. Nothing is pre-selected;
// the Deploy button arms once the three scores are answered.
// Optional occupational check-in: no changes to an existing workout, no
// implicit wearable data, and no path that raises an authored/screening cap.
function occupationalLimit(tier){return ({1:"high",2:"mid",3:"low",4:"low"})[tier]??null;}
function occupationalBand(band,record){
  const limit=occupationalLimit(record?.occupationalTier), order={low:1,mid:2,high:3};
  return limit&&order[band]>order[limit]?limit:band;
}
function occupationalDay(){
  const d=new Date();
  return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");
}
function occupationalCurrent(record){
  return record?.occupationalDate===occupationalDay() || Boolean(record?.band);
}
function occupationalResultHTML(record){
  if(!record.occupationalTier||!occupationalCurrent(record)||record.readinessScore)return "";
  return '<div class="notice"><strong>Occupational readiness · Tier '+record.occupationalTier+' · '+Math.round(record.occupationalScore)+'/100</strong><p>'+
    (record.occupationalHold?'Rest or reschedule today. If pain or illness persists, seek qualified advice.':"Today's existing program and screening limits still apply. Maximum band: "+occupationalLimit(record.occupationalTier).toUpperCase()+".")+'</p></div>';
}
// Saves the day's readiness answers and score to the member's private
// history (POST /api/occupational-readiness, scored again on the server
// with any same-source wearable baseline). Runs after the day is deployed
// and never blocks or changes it; the server's professional-check notice
// (pain 3+ days running) is added to the day when it comes back.
function cgaReadinessSave(week, day, input) {
  if (previewActive() || typeof fetch !== "function") return;
  fetch("/api/occupational-readiness",{method:"POST",headers:{"Content-Type":"application/json",...accountContextHeaders()}, body: JSON.stringify(input) })
    .then(response => response.ok ? response.json() : null)
    .then(result => {
      if (!result || typeof result.id !== "string") return;
      const saved = state.sessions[keyFor(week, day)];
      if (!saved || saved.occupationalCheckin) return;
      saved.occupationalCheckin = result.id;
      if (result.notice && saved.readinessScore) saved.readinessScore.notice = result.notice;
      persist();
      if (state.week === week && state.day === day) render();
    })
    .catch(() => { /* offline: the score already on the day stands */ });
}
// Usual work (task 35): asked once, remembered on this device, and used by
// the readiness score's occupational pillar together with "How physical was
// your day?". Unanswered, the score assumes mostly seated work, so it can
// only be gentler, never stricter, than the member's real job would make it.
// The day's readiness line under the band banner (task 35/36): kept out of
// whyLine (a 400-character journal field) and built from the stamp.
function cgaReadinessBannerHTML(saved) {
  const stamp = saved?.readinessScore;
  if (!stamp || stamp.version !== "readiness-v2") return "";
  const rx = !furnaceProgram && typeof cgaReadinessRx === "function" ? cgaReadinessRx(stamp.tier) : null;
  const line = stamp.limited ? `Readiness score ${stamp.total}/100 (Tier ${stamp.tier}) kept today at ${rpeBandLabels[saved.band] ?? saved.band}.`
    : rx ? `Readiness score ${stamp.total}/100 (Tier ${stamp.tier}): RPE capped at ${rx.cap}${rx.fraction < 1 ? ", extra work trimmed" : ""}; your main lift keeps every set.`
    : `Readiness score ${stamp.total}/100 (Tier ${stamp.tier}).`;
  return `<br><span class="rpe-whyline cga-readiness-day">${escapeHTML(line)}${stamp.restRecommended ? " Rest was recommended — this is the lightest version." : ""}</span>` +
    (stamp.notice ? `<br><strong class="rpe-whyline">${escapeHTML(stamp.notice)}</strong>` : "");
}
function cgaJobRowHTML() {
  if (typeof cgaJobTier !== "function" || previewActive()) return "";
  const tier = cgaJobTier();
  if (tier) return `<p class="muted cga-job-line">Usual work: <strong>${cgaJobTierLabels[tier]}</strong> <button type="button" class="button cga-job-change" data-cga-job-change>Change</button></p>`;
  return `<div class="rpe-checkin-row cga-job"><div class="rpe-checkin-head"><strong>Your usual work</strong><span>Asked once — it sharpens your readiness score</span></div>
    <div class="cga-choices">${[1, 2, 3].map(value => `<button type="button" class="button" data-cga-job="${value}">${cgaJobTierLabels[value]}</button>`).join("")}</div></div>`;
}
function rpeCheckinHTML(session) {
  // Readiness check-in, redesigned 2026-12-13 (queue task 51): the same
  // 1-10 answers and scoring, in plain words — an illness "neck check"
  // first, word labels on every scale, quick sleep choices, compact sore
  // areas, and today's level shown live before the start button.
  const draft = rpeDraft();
  const anchorLine = session.conjDayLine ?
    `Next up: ${session.conjDayLine}. Your answers can't change the day's lifts — pain swaps a movement, soreness eases the extras, and the warm-up sets are the real test.` :
    furnaceProgram && session.furnaceCircuit ?
    `Next: Circuit ${session.furnaceCircuit.number} — ${escapeHTML(session.furnaceCircuit.name)} (${session.furnaceCircuit.formatLabel}). Your level sets the clock: HIGH 20 · MID 15 · LOW 10 minutes.` :
    session.rpeCircuit ?
    "Conditioning circuit day — a short, easy circuit plus a finisher on your chosen machine." :
    session.rpeAnchor === "conditioning" ?
    "Conditioning day." :
    `Today: ${rpeAnchorTitles[session.rpeAnchor]} day · Block ${session.rpeBlock}, week ${session.rpeBlockWeek}${session.rpeDeload ? " · a lighter week" : ""}`;
  const scaleWords = {
    workday: ["Desk or day off", "Moderate", "Brutal"],
    energy: ["Empty", "OK", "Fully charged"],
    soreness: ["None", "Some", "Very sore"]
  };
  const scoreRow = (field, label, hint) => `
    <div class="rpe-checkin-row"><div class="rpe-checkin-head"><strong>${label}</strong>${field==="workday" ? infoButtonHTML("rpe") : ""}<span>${hint}</span></div>
    <div class="rpe-scores">${[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(score =>
      `<button type="button" class="button rpe-score" data-rpe-checkin="${field}" data-value="${score}" aria-pressed="${draft[field] === score}"${draft[field] === score ? ` aria-label="${score} selected"` : ""}>${score}</button>`).join("")}</div>
    <div class="cga-scale-words" aria-hidden="true"><span>1 · ${scaleWords[field][0]}</span><span>5 · ${scaleWords[field][1]}</span><span>10 · ${scaleWords[field][2]}</span></div></div>`;
  const sleepChoices = [["5", "Under 5½ h"], ["6.5", "5½–7 h"], ["7.5", "7–8 h"], ["8.5", "8 h or more"]];
  const record = currentRecord();
  const occupationalHold = cgaPreflightBlocked(record);
  const sickRest = draft.illness === "below";
  const answered = draft.workday !== null && draft.energy !== null && draft.soreness !== null;
  const ready = answered && !occupationalHold && !draft.occPending && !sickRest;
  // Today's level, live: the same rule the start button stamps.
  let levelHTML = `<div class="cga-level cga-level-waiting"><div class="cga-level-head"><strong>Today's level</strong>${infoButtonHTML("band")}</div><span>Answer the three questions above to see it.</span></div>`;
  if (sickRest) {
    levelHTML = `<div class="cga-level cga-level-rest" role="status"><strong>Rest today</strong><span>Fever, chest, stomach or whole-body symptoms mean rest — the "neck check" doctors use. Your workout stays here for when you feel better. If you're unsure, check with your doctor.</span></div>`;
  } else if (answered && typeof rpeCheckinResult === "function") {
    const preview = { workdayRpe: draft.workday, energy: draft.energy, soreness: draft.soreness, fatigue: Object.entries(draft.fatigue ?? {}).map(([area, kind]) => ({ area, kind })) };
    if (draft.sleep !== "") preview.sleepHours = Number(draft.sleep);
    if (draft.illness === "above") preview.illness = "above";
    const result = rpeCheckinResult(preview, rpeSettings().experience);
    const band = occupationalBand(result.band, record);
    const meaning = { high: "The full plan.", mid: "The plan, a step easier.", low: "A lighter day — it still counts and keeps you moving forward." }[band] ?? "";
    const capWords = { energy: "very low energy", soreness: "heavy soreness", workday: "a brutal day" };
    const v2 = result.readinessV2;
    const why = [
      ...(result.capsFired ?? []).map(cap => cap === "head-cold symptoms" ? cap : capWords[cap.split(" ")[0]] ?? cap),
      ...(v2?.limited ? [`your readiness score (${v2.total}/100)`] : []),
      ...(band !== result.band ? ["your work and pain details"] : [])
    ];
    levelHTML = `<div class="cga-level cga-level-${band}" role="status"><div class="cga-level-head"><strong>Today's level: ${rpeBandLabels[band] ?? band}</strong>${infoButtonHTML("band")}</div><span>${meaning}${why.length ? ` Kept lower for ${why.join(" and ")}.` : ""}</span></div>`;
    const rx = v2 && typeof cgaReadinessRx === "function" && !furnaceProgram ? cgaReadinessRx(v2.tier) : null;
    if (v2) levelHTML = levelHTML.replace(/<\/div>$/, `<small class="cga-readiness-line">Readiness score ${v2.total}/100 · Tier ${v2.tier}${rx ? ` · RPE capped at ${rx.cap}${rx.fraction < 1 ? ", extra work trimmed" : ""}; your main lift keeps every set` : ""}${v2.jobTierAssumed ? " · tell us your usual work below for a sharper score" : ""}${v2.restRecommended ? " · <strong>Rest is recommended today.</strong> If you train, it's the lightest version." : ""}</small></div>`);
  }
  return `<div class="rpe-picker rpe-checkin cga-checkin">
    <h3>Today's check-in</h3>
    <p class="muted">About 15 seconds. Honest answers pick today's level — an easier day still counts and never sets you back.</p>
    <p class="cga-ci-next"><strong>${anchorLine}</strong></p>
    <div class="rpe-checkin-row"><div class="rpe-checkin-head"><strong>Feeling sick?</strong><span>The "neck check"</span></div>
    <div class="cga-choices cga-ill">${[["none", "No"], ["above", "Head cold only", "Runny nose, sneezing, mild sore throat"], ["below", "Fever, chest, stomach or body aches"]].map(([value, label, sub]) =>
      `<button type="button" class="button" data-cga-ill="${value}" aria-pressed="${draft.illness === value}">${label}${sub ? `<small>${sub}</small>` : ""}</button>`).join("")}</div></div>
    ${scoreRow("workday", "How physical was your day?", "Your job or day so far")}
    ${scoreRow("energy", "Energy right now?", "")}
    ${scoreRow("soreness", "Overall soreness?", "")}
    <div class="rpe-checkin-row"><div class="rpe-checkin-head"><strong>Sleep last night</strong><span>Optional</span></div>
    <div class="cga-choices cga-sleep">${sleepChoices.map(([value, label]) =>
      `<button type="button" class="button" data-cga-sleep="${value}" aria-pressed="${draft.sleep === value}">${label}</button>`).join("")}</div></div>
    <div class="rpe-checkin-row"><div class="rpe-checkin-head"><strong>Anything sore or painful?</strong><span>Optional — tap an area</span></div>
    <div class="rpe-fatigue cga-areas">${rpeFatigueAreas.map(area => {
      const kind = draft.fatigue[area.id];
      return `<div class="rpe-fatigue-item${kind ? " is-flagged" : ""}">
        <button type="button" class="button rpe-area" data-rpe-area="${area.id}" aria-pressed="${!!kind}">${area.label}</button>
        ${kind ? `<span class="rpe-kind" role="group" aria-label="${area.label} — sore or pain?">
          <button type="button" class="button" data-rpe-kind="sore" data-area="${area.id}" aria-pressed="${kind === "sore"}">Sore</button>
          <button type="button" class="button" data-rpe-kind="pain" data-area="${area.id}" aria-pressed="${kind === "pain"}">Pain</button></span>` : ""}
      </div>`;
    }).join("")}</div>
    <p class="muted cga-ci-note">Sore eases that part of the workout. Pain swaps the movement out and adds a stop-and-check note.</p></div>
    ${cgaJobRowHTML()}
    ${levelHTML}
    <div class="actions"><button type="button" class="button primary" data-rpe-deploy ${ready ? "" : "disabled"}>Start today's plan</button></div>
    ${ready || sickRest ? "" : occupationalHold ? '<p class="muted">Your work and pain details recommend rest today. Check in again on your next training day.</p>' : ""}
  </div>`;
}
// The fatigue editor inside the band banner (v5): the flagged areas can
// be revisited after deploy. Before the first logged set the edit is
// free; after that it is downgrade-only — areas can be added, and an
// area can be marked as pain, but nothing flagged can be taken away.
// Either way the easings re-plan; the check-in answers, the computed
// score and the computed band are never rewritten.
function rpeFatigueEditorHTML(logged) {
  const draft = rpeFatigueDraft ?? {};
  return `<div class="rpe-fatigue rpe-fatigue-editor">${rpeFatigueAreas.map(area => {
    const kind = draft[area.id];
    return `<div class="rpe-fatigue-item">
      <button type="button" class="button rpe-area" data-rpe-edit-area="${area.id}" aria-pressed="${!!kind}">${area.label}</button>
      ${kind ? `<span class="rpe-kind" role="group" aria-label="${area.label} — sore or pain?">
        <button type="button" class="button" data-rpe-edit-kind="sore" data-area="${area.id}" aria-pressed="${kind === "sore"}">Sore</button>
        <button type="button" class="button" data-rpe-edit-kind="pain" data-area="${area.id}" aria-pressed="${kind === "pain"}">Pain</button></span>` : ""}
    </div>`;
  }).join("")}</div>
  <p class="muted">${logged
    ? furnaceProgram
      ? "The circuit has started: you can add fatigue or mark an area as pain, but not take any away."
      : "Sets are logged: you can add fatigue or mark an area as pain, but not take any away."
    : "Applying re-deploys today's easings. Your check-in answers and computed band stay as recorded."}</p>
  <div class="rpe-band-actions"><button type="button" class="button primary" data-rpe-edit-done>Apply fatigue changes</button></div>`;
}
// Recovery only offers actions at or below the already deployed plan.
function cgaRecoveryStop(record) {
  const draft = templateProgram && !record.band ? rpeDraft() : null;
  const illness = draft?.illness ?? record.checkin?.illness;
  const overrides = record.readinessScore?.overrides ?? [];
  if (["above","below"].includes(illness) || overrides.includes("feeling_sick")) {
    return "Rest today. Check in again when you’re feeling well.";
  }
  if (overrides.includes("acute_pain") || record.checkin?.fatigue?.some(flag => flag.kind === "pain") ||
      Object.values(draft?.fatigue ?? {}).includes("pain")) {
    return "Stop any movement that hurts. Rest today, and seek qualified advice if pain persists.";
  }
  if ((occupationalCurrent(record) && (record.occupationalHold || record.occupationalTier === 4)) ||
      record.readinessScore?.restRecommended || record.readinessScore?.tier === 4) {
    return "Your readiness check recommends rest today. Check in again on your next training day.";
  }
  return "";
}
function cgaRecoveryBands(record) {
  if (!templateProgram || !record.band || record.finished || cgaRecoveryStop(record)) return [];
  const bands = ["low","mid","high"];
  return bands.slice(0, Math.max(0, bands.indexOf(record.band)))
    .filter(band => occupationalBand(band,record) === band).reverse();
}
function cgaRecoveryHTML(record) {
  if (record.finished) return "";
  const stop = cgaRecoveryStop(record);
  const bands = cgaRecoveryBands(record);
  return `<details class="quick-note cga-workout-help cga-recovery">
    <summary>Recovery mode</summary>
    ${stop ? `<p role="status">${stop}</p>` : `
      ${templateProgram && !record.band ? "<p>Rest today if you need it. Complete your readiness check before choosing a workout.</p>" : `
        ${bands.length ? `<p>Use a lighter version of this workout. Today’s readiness and screening limits still apply.</p>
          <div class="rpe-band-actions">${bands.map(band => `<button type="button" class="button" data-cga-recovery-band="${band}">Use ${rpeBandLabels[band]} level</button>`).join("")}</div>` : ""}
        <p>Or take a rest day. If movement feels comfortable, choose a short, easy walk or gentle unloaded mobility at a conversational pace. Stop if you feel pain or feel unwell.</p>
      `}
    `}
  </details>`;
}
function rpeBandBannerHTML(session,saved) {
  if (saved.preFlight && !saved.checkin) return "";
  const band = session.rpeBand;
  const order = {high:3, mid:2, low:1};
  const logged = rpeSetsLogged(saved) || (furnaceProgram && furnaceStarted(saved));
  const options = ["high","mid","low"].filter(other => other!==band && (!logged || order[other]<order[band]) && occupationalBand(other,saved)===other);
  const anchorText = session.rpeAnchor==="conditioning" ? "Conditioning" : `${rpeAnchorTitles[session.rpeAnchor]} anchor`;
  // Furnace sessions carry a circuit instead of an anchor and a block:
  // the banner's context names the circuit, its format and its clock.
  // Conjugate sessions carry their day line (plain name, the method's
  // term, the week) instead — the band never restructures their day.
  const contextText = session.conjDayLine ? session.conjDayLine :
    furnaceProgram && session.furnaceCircuit ?
    `Circuit ${session.furnaceCircuit.number} · ${escapeHTML(session.furnaceCircuit.name)} · ${session.furnaceCircuit.formatLabel}` :
    `${anchorText} · Block ${session.rpeBlock}, week ${session.rpeBlockWeek}${session.rpeDeload ? " · deload-leaning" : ""}`;
  const bandActions = !saved.finished && options.length ? `<div class="rpe-band-actions"><span>${logged ? "Running on empty? Drop a tier:" : furnaceProgram ? "Wrong tier? Change it before the circuit starts:" : "Wrong tier? Change it before the first working set:"}</span>${options.map(other =>
      `<button type="button" class="button" data-rpe-band="${other}">${rpeBandLabels[other]}</button>`).join("")}</div>` : "";
  const downgradeLine = saved.downgrade ? `<br>Started ${saved.downgrade.replaceAll(">", " → ").toUpperCase()} — ${furnaceProgram ? "the check-in and its easings stand." : "logged sets are kept."}` : "";
  if (!saved.checkin) {
    // Sessions deployed before v5 carry the single readiness number and
    // no check-in; their banner renders exactly as it always has.
    return `<div class="notice rpe-band-banner"><strong>Readiness ${saved.readiness} · ${rpeBandLabels[band]} band</strong> ${infoButtonHTML("band")} · ${contextText}
    ${downgradeLine}
    ${bandActions}
  </div>`;
  }
  const fatigue = Array.isArray(saved.checkin.fatigue) ? saved.checkin.fatigue : [];
  const fatigueLine = !saved.finished ? `<div class="rpe-fatigue-line"><span>Fatigue: ${fatigue.length
      ? fatigue.map(flag => `${rpeAreaLabel(flag.area)} (${flag.kind})`).join(" · ")
      : "none flagged"}</span>
    <button type="button" class="button" data-rpe-fatigue-edit aria-expanded="${rpeFatigueEditOpen}">${rpeFatigueEditOpen ? "Close editor" : "Edit fatigue"}</button></div>
    ${rpeFatigueEditOpen ? rpeFatigueEditorHTML(logged) : ""}` : "";
  return `<div class="notice rpe-band-banner"><strong>${rpeBandLabels[band]} band</strong> ${infoButtonHTML("band")} · ${contextText}
    ${downgradeLine}
    ${occupationalResultHTML(saved)}
    ${saved.whyLine ? `<br><span class="rpe-whyline">${escapeHTML(saved.whyLine)}</span>` : ""}
    ${cgaReadinessBannerHTML(saved)}
    ${session.rpeCondNote ? `<br><strong>${escapeHTML(session.rpeCondNote)}</strong>` : ""}
    ${bandActions}
    ${fatigueLine}
  </div>`;
}
// The finish row (all programs): the duration field and the Avg RPE box
// side by side at the bottom of the workout panel. The box is read-only —
// it shows the session's running average from sessionRpeSummary, an em
// dash until the first set carries an RPE — and tapping it folds the
// per-exercise breakdown open and shut. Exercises are identified the way
// the journal sees them: the deployed exercise / swap variation that
// owns the logged rows, in the session's exercise order.
function avgRpeBreakdownLines(week, day, record) {
  return journalExercises(week, day, record).flatMap(original =>
    [original, ...performedSwapChoices(original)].flatMap(exercise => {
      const values = Object.entries(record.sets?.[exerciseLogKey(exercise)] ?? {})
        .sort(([a], [b]) => Number(a) - Number(b))
        .map(([, row]) => row)
        .filter(row => row && validNumber(row.rpe) && Number(row.rpe) > 0)
        .map(row => Number(row.rpe));
      return values.length ? [{ name: exercise.name, values }] : [];
    }));
}
function finishBoxesHTML(saved) {
  const summary = sessionRpeSummary(saved);
  const average = summary.average === null ? "—" : summary.average.toFixed(1);
  let breakdown = "";
  if (avgRpeBreakdownOpen && summary.count) {
    const lines = avgRpeBreakdownLines(state.week, state.day, saved);
    if (lines.length) {
      const total = Number.isInteger(summary.total) ? String(summary.total) :
        String(Math.round(summary.total * 10) / 10);
      breakdown = `<div class="avg-rpe-breakdown">${lines.map(line =>
        `<p><strong>${escapeHTML(line.name)}</strong> — ${line.values.join(" · ")}</p>`).join("")}
        <p class="muted">${summary.count} ${summary.count === 1 ? "set" : "sets"} · total ${total} · average ${average}</p></div>`;
    }
  }
  return `<p class="cga-unfinished" id="cga-unfinished" aria-live="polite" hidden></p><div class="finish-row">
    <label class="field duration">Actual duration (min)<input id="duration" ${saved.finished ? "readonly" : ""} type="number" min="0" max="300" step="1" inputmode="numeric" value="${escapeHTML(saved.duration)}" placeholder="${durationMinutes(saved)}"></label>
    <button type="button" class="avg-rpe-box" data-avg-rpe-toggle aria-expanded="${avgRpeBreakdownOpen}">
      <span>Avg RPE</span><span class="avg-rpe-value">${average}</span>
    </button>
    ${typeof sessionVolumeBoxHTML === "function" ? sessionVolumeBoxHTML(saved) : ""}
  </div>${breakdown}`;
}
// Typing a set and tapping Done do not re-render the session, so the
// finish row is refreshed in place when an RPE field changes — the same
// in-place pattern updateNextSet uses for the next set's suggestion.
function refreshAvgRpe() {
  const row = view.querySelector(".finish-row");
  if (!row) return;
  const holder = document.createElement("div");
  holder.innerHTML = finishBoxesHTML(currentRecord());
  const oldBreakdown = view.querySelector(".avg-rpe-breakdown");
  row.replaceWith(...holder.childNodes);
  if (oldBreakdown) oldBreakdown.remove();
}
// The circuit timer uses the same elapsed time in the full session and focused view.
let circuitTick;
function circuitElapsedMs(record,now=Date.now()) {
  return (record.circuitElapsedMs ?? 0) +
    (record.circuitStartedAt ? Math.max(0,now-record.circuitStartedAt) : 0);
}
function circuitDisplay(session,record,now=Date.now()) {
  const info = session.furnaceCircuit;
  const capMs = info.minutes*60000;
  const elapsed = circuitElapsedMs(record,now);
  const names = session.exercises.map(exercise => exercise.name);
  if (info.format === "fortime") {
    const remaining = Math.max(0,capMs-elapsed);
    return { main: clockText(Math.ceil(remaining/1000)), expired: elapsed >= capMs && elapsed > 0, flash: false,
      sub: elapsed >= capMs ? "Time — the clock wins. Record the rounds + reps you reached below." :
        `${info.rounds} rounds for time · ${clockText(Math.floor(elapsed/1000))} elapsed` };
  }
  if (info.format === "emom") {
    const minute = Math.min(info.minutes, Math.floor(elapsed/60000)+1);
    const movement = names.length ? names[(minute-1)%names.length] : "";
    return { main: clockText(Math.floor(Math.min(elapsed,capMs)/1000)), expired: elapsed >= capMs, flash: !!record.circuitStartedAt && elapsed > 0 && elapsed < capMs && (elapsed%60000) < 1000,
      sub: elapsed >= capMs ? "Time — every minute is done. Record your total reps below." :
        `Minute ${minute} of ${info.minutes} · ${movement}` };
  }
  if (info.format === "intervals") {
    const cycle = info.workSec+info.restSec;
    const stations = Math.max(1,names.length);
    const totalSec = info.rounds*stations*cycle;
    const elapsedSec = elapsed/1000;
    if (elapsedSec >= totalSec) {
      return { main: "0:00", expired: true, flash: false,
        sub: "Time — every round is done. Record your total reps below." };
    }
    const position = Math.floor(elapsedSec/cycle);
    const station = position%stations;
    const round = Math.floor(position/stations)+1;
    const phaseT = elapsedSec%cycle;
    if (phaseT < info.workSec) {
      return { main: clockText(Math.ceil(info.workSec-phaseT)), expired: false, flash: false,
        sub: `WORK · Round ${round} of ${info.rounds} · Station ${station+1} of ${stations} — ${names[station] ?? ""}` };
    }
    const next = (station+1)%stations;
    return { main: clockText(Math.ceil(cycle-phaseT)), expired: false, flash: false,
      sub: `REST · Round ${round} of ${info.rounds} · Next — ${names[next] ?? ""}` };
  }
  // AMRAP: count up to the cap, then freeze on Time.
  return { main: clockText(Math.floor(Math.min(elapsed,capMs)/1000)), expired: elapsed >= capMs, flash: false,
    sub: elapsed >= capMs ? "Time — record your rounds + reps below." :
      `AMRAP · ${info.minutes}:00 cap · ${clockText(Math.floor(Math.max(0,capMs-elapsed)/1000))} left` };
}
function syncCircuitClock() {
  clearInterval(circuitTick);
  const display = document.querySelector("#circuit-clock");
  if (!display) return;
  const record = currentRecord();
  const session = getSession(state.week,state.day,record);
  if (!session.furnaceCircuit) return;
  session.exercises = activeExercises(session,record);
  const phase = document.querySelector("#circuit-phase");
  const panel = document.querySelector(".circuit-timer");
  const update = () => {
    const shown = circuitDisplay(session,record);
    if (display.textContent!==shown.main) display.textContent = shown.main;
    if (phase && phase.textContent!==shown.sub) phase.textContent = shown.sub;
    if (panel) {
      panel.classList.toggle("circuit-expired",shown.expired);
      panel.classList.toggle("circuit-flash",shown.flash);
    }
    cgaPaintModalTimers();
  };
  update();
  if (record.circuitStartedAt) circuitTick = setInterval(update,250);
}
function furnaceTimerHTML(session,saved) {
  const info = session.furnaceCircuit;
  const shown = circuitDisplay(session,saved);
  const running = !!saved.circuitStartedAt;
  const started = running || saved.circuitElapsedMs != null;
  const structure = info.format === "fortime" ? `${info.rounds} rounds for time · ${info.minutes} min cap` :
    info.format === "intervals" ? `${info.rounds} rounds · ${info.workSec}s work / ${info.restSec}s rest` :
    info.format === "emom" ? `${info.minutes} minutes · one movement on the minute` :
    `${info.minutes} min cap · as many rounds as possible`;
  return `<div class="workout-clock circuit-timer${shown.expired ? " circuit-expired" : ""}" tabindex="-1" aria-label="Circuit timer dock">
    <div class="circuit-structure">${structure}${info.contacts ? ` · Jump contacts ${info.contacts}${info.format === "amrap" ? " / round" : ""}` : ""}</div>
    <output id="circuit-clock" aria-label="Circuit timer" aria-live="off">${shown.main}</output>
    <div id="circuit-phase" aria-live="polite">${shown.sub}</div>
    ${saved.finished ? "" : `<div class="actions circuit-actions">
      ${running ? `<button type="button" class="button" data-circuit-timer="pause">Pause</button>` :
        `<button type="button" class="button primary" data-circuit-timer="start">${started ? "Resume the clock" : "Start the clock"}</button>`}
      ${started ? `<button type="button" class="button" data-circuit-timer="reset">Reset</button>` : ""}
    </div>`}
    <a class="cga-workout-coach" href="#trainer" aria-label="Open CGA Coach, your in-app training guide">Coach</a>
  </div>`;
}
function furnaceMovementsHTML(session) {
  const originals = new Map(getSession(state.week,state.day,currentRecord()).exercises.map(exercise => [exercise.id,exercise]));
  const info = session.furnaceCircuit;
  const doseLabel = info.format === "emom" ? "per minute" : info.format === "intervals" ? "per work window" : "per round";
  return `<div class="circuit-moves">${session.exercises.map(exercise => {
    const original = originals.get(exercise.id) ?? exercise;
    return `<section class="exercise circuit-move">
      <h3><span class="circuit-move-name">${swapLink(exercise)}</span></h3>
      <p class="prescription"><strong>${dose(exercise)}</strong> ${doseLabel}</p>
      ${typeof exerciseInlineDemoHTML === "function" ? exerciseInlineDemoHTML(exercise.name) : ""}
      ${exercise.brief ? `<p class="circuit-brief">${escapeHTML(exercise.brief)}</p>` : ""}<details class="technique"><summary>Technique &amp; coaching</summary><p>${cgaEffectiveDetailHTML(exercise)}</p>${typeof exerciseTechniqueCue === "function" && exerciseTechniqueCue(exercise.name) ? `<p>${escapeHTML(exerciseTechniqueCue(exercise.name))}</p>` : ""}</details>
      ${inlineSwapsHTML(exercise,original)}
    </section>`;
  }).join("")}</div>`;
}
function furnaceScoreHTML(session,saved) {
  const info = session.furnaceCircuit;
  const readonly = saved.finished ? "readonly" : "";
  const num = (field,label,value,max) =>
    `<label class="field">${label}<input data-score="${field}" type="number" min="0" max="${max}" step="1" inputmode="numeric" value="${value ?? ""}" ${readonly}></label>`;
  let fields = "";
  if (info.format === "amrap") {
    fields = num("rounds","Rounds completed",saved.scoreRounds,99) +
      num("reps","Extra reps into the next round",saved.scoreReps,9999);
  } else if (info.format === "fortime") {
    const seconds = Number(saved.scoreSeconds);
    const hasTime = Number.isFinite(seconds) && seconds > 0;
    fields = num("minutes","Finish time — minutes",hasTime ? Math.floor(seconds/60) : "",59) +
      num("secondsPart","Finish time — seconds",hasTime ? seconds%60 : "",59) +
      `<p class="muted">Finished inside the ${info.minutes}:00 cap? Enter the finish time. The clock won instead? Leave the time blank and enter what you reached:</p>` +
      num("rounds","Rounds completed (if capped)",saved.scoreRounds,99) +
      num("reps","Extra reps (if capped)",saved.scoreReps,9999);
  } else {
    fields = num("reps","Total reps completed",saved.scoreReps,99999) +
      `<p class="muted">Count every rep across the whole session — ${info.format === "emom" ? "every minute, every movement" : "every station, every round"}. Timed holds (the plank) don't count toward reps.</p>`;
  }
  return `<section class="exercise circuit-score"><h3>Your score</h3>
    <div class="conditioning-fields">${fields}</div>
    ${info.lastScore ? `<p class="muted">Last time (${rpeBandLabels[info.lastBand]}): ${escapeHTML(info.lastScore)}. Beat it.</p>` :
      `<p class="muted">First time on this circuit at this tier — this score sets the mark.</p>`}
  </section>`;
}
// Progress belongs at the end, not between the start action and the workout.
function workoutProgressHTML(saved) {
  if (typeof momentumHTML !== "function") return "";
  return `<details class="workout-momentum"${saved?.finished ? " open" : ""}>
    <summary>Your progress</summary>${momentumHTML()}
    <a class="button workout-progress-link" href="#progress">View full progress</a>
  </details>`;
}
function furnaceSessionHTML(session,saved) {
  const info = session.furnaceCircuit;
  return `<div class="workout-layout">${rpeSetupPanelHTML()}${weekPlanHTML()}<section class="panel workout-panel">
    <div class="session-head"><div><p class="eyebrow">${session.when.toUpperCase()}</p><h2>${session.name}</h2></div>
    <span class="badge ${saved.finished ? "done" : ""}">${saved.finished ? "Finished · " : ""}${info.minutes} min · ${info.formatLabel}</span></div>
    <p class="intro">${session.focus}</p>
    ${trainerWorkoutLink()}
    ${cgaDensityHTML()}
    ${cgaRecoveryHTML(saved)}
    <div class="notice" id="workout-warmup" tabindex="-1"><strong>Warm-up</strong> · ${session.warmup}</div>
    ${rpeBandBannerHTML(session,saved)}
    ${!furnaceStarted(saved) ? cgaPreflightPillHTML(saved) : ""}
    ${furnaceTimerHTML(session,saved)}
    ${cgaRestartable(saved) ? `<details class="cga-workout-settings"><summary>Workout settings</summary>${restartDayHTML(saved)}</details>` : ""}
    ${furnaceMovementsHTML(session)}
    ${furnaceScoreHTML(session,saved)}
    <label class="field">Session notes<textarea rows="2" id="notes" ${saved.finished ? "readonly" : ""} placeholder="How the circuit felt, swaps or adjustments">${escapeHTML(saved.note)}</textarea></label>
    ${finishBoxesHTML(saved)}
    ${cgaNativeHealthHTML(saved,session)}
    <div class="actions"><button type="button" class="button primary" id="finish">${saved.finished ? "Reopen workout" : "Finish workout"}</button></div>
    ${workoutProgressHTML(saved)}
    </section></div>`;
}
function renderSession() {
  const session = getSession(state.week,state.day,currentRecord());
  const saved = currentRecord();
  session.exercises = activeExercises(session,saved);
  const action = workoutAction(sessionStatus(saved));
  if (templateProgram && session.rpePicker) return `<div class="workout-layout">${rpeSetupPanelHTML()}${weekPlanHTML()}<section class="panel workout-panel">
    <div class="session-head"><div><p class="eyebrow">${session.when.toUpperCase()}${session.optional ? " · OPTIONAL" : ""}</p><h2>${session.name}</h2></div>
    <span class="badge">${session.rpeCircuit ? (session.pickerRange ?? "12–20") : session.rpeAnchor==="conditioning" ? "20–30" : (session.pickerRange ?? "27–57")} min</span></div>
    ${session.rpeAnchor==="conditioning" ? rpeModalityToggleHTML(session) : ""}
    ${trainerWorkoutLink()}
    ${cgaDensityHTML()}
    <button id="start-workout" class="button primary workout-start" type="button">Start workout</button>
    ${cgaRecoveryHTML(saved)}
    </section></div>`;
  if (furnaceProgram && session.furnaceCircuit) return furnaceSessionHTML(session,saved);
  return `<div class="workout-layout">${templateProgram ? rpeSetupPanelHTML() : ""}${weekPlanHTML()}<section class="panel workout-panel">
    <div class="session-head"><div><p class="eyebrow">${session.when.toUpperCase()}${session.optional ? " · OPTIONAL" : ""}</p><h2>${session.name}</h2></div>
    <span class="badge ${saved.finished ? "done" : ""}">${saved.finished ? "Finished · " : ""}~${session.duration} min</span></div>
    <p class="intro">${session.focus}${((typeof cgaTemplateUnload==="function" ? cgaTemplateUnload(state.week,currentRecord()) : state.week===unloadWeek) || legacyUnload(state.week,currentRecord())) && state.day<3 ? " Keep accessory sets easy and stop with at least 3 reps in reserve on weighted movements." : ""}</p>
    <button id="start-workout" class="button primary workout-start" type="button">${action}</button>
    ${trainerWorkoutLink()}
    ${cgaDensityHTML()}
    ${workoutClockHTML(saved)}
    ${cgaRecoveryHTML(saved)}
    ${cgaRestartable(saved) ? `<details class="cga-workout-settings"><summary>Workout settings</summary>${restartDayHTML(saved)}</details>` : ""}
    <details class="quick-note cga-workout-help"><summary>How to log your workout</summary><p>Enter the weight and repetitions you completed, then rate how hard the set felt (RPE, 1–10). Tap COMPLETE SET to save and start rest. Use 0 lb for bodyweight on weighted movements.${!furnaceProgram ? " Record your actual effort on eligible bodyweight sets to unlock optional later-set challenges." : ""}</p></details>
    <div class="notice" id="workout-warmup" tabindex="-1"><strong>Warm-up</strong> · ${session.warmup}</div>
    ${templateProgram ? rpeBandBannerHTML(session,saved) : ""}
    ${templateProgram && session.rpeAnchor==="conditioning" ? rpeModalityToggleHTML(session) : ""}${session.conjNotice ? `<div class="notice">${escapeHTML(session.conjNotice)}</div>` : ""}
    <div class="cga-preview-tools"><button class="button" type="button" data-cga-preview aria-expanded="false">Review all sets</button></div>
    ${sessionExercises(session)}
    <label class="field">Session notes<textarea rows="2" id="notes" ${saved.finished ? "readonly" : ""} placeholder="Tempo, jump quality or adjustments">${escapeHTML(saved.note)}</textarea></label>
    ${finishBoxesHTML(saved)}
    ${typeof sessionRecapHTML === "function" ? sessionRecapHTML(saved) : ""}
    ${cgaNativeHealthHTML(saved,session)}
    ${!cgaNativeHealth() && !saved.finished && !session.optional && (typeof healthExportEnabled === "undefined" || healthExportEnabled) ? `<label class="health-export"><input id="send-apple-health" type="checkbox"
      ${healthExportOptOuts.has(keyFor(state.week,state.day)) ? "" : "checked"}>
      <span><strong>Send to Apple Health on finish</strong><small>Requires the Log Triphasic Workout iPhone Shortcut. Skip if your Watch recorded this session.</small></span></label>` : ""}
    ${rpeProgram && saved.finished && rpeSettings().appleHealth ? `<div class="rpe-health-send">
      <button type="button" class="button" data-rpe-health-send>Send to Apple Health</button>
      <p class="muted">Hands this workout to your “Log RPE Workout” Shortcut — the Shortcut writes it to Apple Health.</p></div>` : ""}
    <div class="actions"><button type="button" class="button primary" id="finish">${saved.finished ? "Reopen workout" : "Finish workout"}</button></div>
    ${workoutProgressHTML(saved)}
    </section></div>`;
}
function bestJump(week,day) {
  const record = recordFor(week,day);
  const rows = record.finished ? record.sets["broad-jump"] ?? {} : {};
  const jumps = Object.values(rows).filter(row => validNumber(row.value) && Number(row.value)>0);
  return jumps.length ? Math.max(...jumps.map(row=>Number(row.value))) : null;
}
function completed() {
  return Object.entries(state.sessions).filter(([,entry])=>entry.finished)
    .sort((a,b)=>b[1].finished.localeCompare(a[1].finished));
}
let logMonth = "";
let logDate = "";

function recordedExercises(week,day,record) {
  return journalExercises(week,day,record).flatMap(original =>
    [original,...performedSwapChoices(original)].flatMap(exercise=>{
      const rows = Object.entries(record.sets[exerciseLogKey(exercise)] ?? {})
        .filter(([,row])=>setRecorded(exercise,row));
      return rows.length ? [{exercise,rows}] : [];
    }));
}
function resultHTML(exercise,index,row) {
  const perHand = exercise.logKey ? exercise.perHand : exercise.perHand || perHandLifts.has(exercise.id) || exercise.id==="farmer";
  const load = exercise.weighted
    ? (validNumber(row.load) ? `${Number(row.load)} lb${perHand ? " per hand" : ""} × ` : "weight Not recorded · ")
    : "";
  const effort = validNumber(row.rpe) ? ` @ RPE ${Number(row.rpe)}` : "";
  return `${exercise.id==="broad-jump" ? "Attempt" : "Set"} ${Number(index)+1} · ${load}${Number(displayResult(exercise,row.value))} ${exercise.unit}${effort}`;
}
function workoutLogHTML(key,record,expanded=false) {
  const [week,day] = key.split("-").map(Number);
  const date = new Date(record.finished).toLocaleDateString(undefined,{weekday:"short",month:"short",day:"numeric"});
  if (furnaceProgram && record.circuit) {
    // A furnace log entry is the circuit, the tier and the score — the
    // progression record — over the movement list, not set rows.
    const session = getSession(week,day,record);
    const info = session.furnaceCircuit;
    const score = typeof furnaceScoreText === "function" ? furnaceScoreText(record) : null;
    return `<details class="exercise-history workout-log" ${expanded ? "open" : ""}>
    <summary>${info ? `Circuit ${info.number} · ${escapeHTML(info.name)}` : "Furnace circuit"} <small>${date}${record.band ? " · "+rpeBandLabels[record.band] : ""}${score ? ` · Score ${escapeHTML(score)}` : ""}${durationLabel(record) ? " · "+durationLabel(record) : ""}</small></summary>
    <div class="workout-log-results">
    ${info ? `<p>${info.formatLabel} · ${info.minutes} min clock${record.whyLine ? ` — ${escapeHTML(record.whyLine)}` : ""}</p>` : ""}
    <p class="muted">${session.exercises.map(exercise => escapeHTML(exercise.name)).join(" · ")}</p>
    ${record.note ? `<p class="logged-note">${escapeHTML(record.note)}</p>` : ""}
    <button type="button" class="button" data-history="${key}">Open workout</button>
    </div></details>`;
  }
  const exercises = recordedExercises(week,day,record);
  const avgRpe = sessionAvgRpe(record);
  const dayTitle = templateProgram && record.anchor ?
    (record.anchor==="conditioning" ? `${day===4 ? "Conditioning circuit" : "Conditioning mini-day"}${record.modality ? " · "+({treadmill:"Treadmill",bike:"Bike",rower:"Rower"})[record.modality] : ""}` : `${rpeAnchorTitles[record.anchor]} anchor session`) : days[day].name;
  return `<details class="exercise-history workout-log" ${expanded ? "open" : ""}>
    <summary>${dayTitle} <small>${date}${durationLabel(record) ? " · "+durationLabel(record) : ""}${avgRpe !== null ? ` · Avg RPE ${avgRpe.toFixed(1)}` : ""}</small></summary>
    <div class="workout-log-results">
    ${exercises.length ? exercises.map(({exercise,rows})=>`<div><h4>${exercise.name}</h4><ul>
      ${rows.map(([index,row])=>`<li>${resultHTML(exercise,index,row)}</li>`).join("")}</ul></div>`).join("") :
      '<p class="muted">No complete sets were recorded.</p>'}
    ${record.note ? `<p class="logged-note">${escapeHTML(record.note)}</p>` : ""}
    <button type="button" class="button" data-history="${key}">Open workout</button>
    </div></details>`;
}
// The Progress tab's headline number (all programs): the account's
// overall average RPE across every finished workout, computed per set —
// every RPE-logged set in every finished workout counts once — with the
// finished-workout and set counts it rests on. An em dash until the
// first RPE is logged anywhere.
function overallRpeHTML(finished) {
  let total = 0, count = 0;
  for (const [, record] of finished) {
    const summary = sessionRpeSummary(record);
    total += summary.total;
    count += summary.count;
  }
  const average = count ? (Math.round((total / count) * 10) / 10).toFixed(1) : "—";
  return `<h2>Overall avg RPE</h2><div class="summary-grid">
    <div class="metric"><span>Overall avg RPE</span><strong>${average}</strong>
    <small>${finished.length} finished ${finished.length === 1 ? "workout" : "workouts"} · ${count} RPE-logged ${count === 1 ? "set" : "sets"}</small></div>
    </div>`;
}
function weeklyLogHTML(finished) {
  const grouped = Array.from({length:CGA_TOTAL_WEEKS},(_,week)=>finished.filter(([key])=>key.startsWith(week+"-")));
  const latestWeek = Number(finished[0]?.[0].split("-")[0]);
  return `<h2>Weekly log</h2>${finished.length ? grouped.map((entries,week)=>entries.length ?
    `<details class="exercise-history" ${week===latestWeek ? "open" : ""}><summary>${cgaWeekLabel(week)}
      <small>${entries.length} ${entries.length===1 ? "workout" : "workouts"}</small></summary>
      ${entries.slice().sort(([a],[b])=>a.localeCompare(b)).map(([key,record])=>workoutLogHTML(key,record)).join("")}</details>` : "").join("") :
    '<p class="muted">Finished workouts appear here by training week.</p>'}`;
}
function monthlyLogHTML(finished) {
  const daysWithWorkouts = new Map();
  for (const entry of finished) {
    const date = localDateKey(new Date(entry[1].finished));
    const matches = daysWithWorkouts.get(date) ?? [];
    matches.push(entry);
    daysWithWorkouts.set(date,matches);
  }
  const latestDate = daysWithWorkouts.keys().next().value;
  const month = logMonth || latestDate?.slice(0,7) || localDateKey().slice(0,7);
  const selectedDate = logDate || (latestDate?.startsWith(month) ? latestDate : "");
  const [year,number] = month.split("-").map(Number);
  const first = new Date(year,number-1,1,12);
  const count = new Date(year,number,0,12).getDate();
  const previous = localDateKey(new Date(year,number-2,1,12)).slice(0,7);
  const next = localDateKey(new Date(year,number,1,12)).slice(0,7);
  const label = first.toLocaleDateString(undefined,{month:"long",year:"numeric"});
  const selected = daysWithWorkouts.get(selectedDate) ?? [];
  return `<h2>Monthly log</h2><div class="month-navigation">
    <button type="button" class="button" data-log-month="${previous}">Previous</button>
    <strong>${label}</strong>
    <button type="button" class="button" data-log-month="${next}">Next</button>
    </div><div class="month-grid" role="group" aria-label="Workouts in ${label}">
    ${["Mon","Tue","Wed","Thu","Fri","Sat","Sun"].map(day=>`<span class="muted">${day}</span>`).join("")}
    ${"<span></span>".repeat((first.getDay()+6)%7)}
    ${Array.from({length:count},(_,index)=>{
      const day = index+1;
      const date = month + "-" + String(day).padStart(2,"0");
      const workouts = daysWithWorkouts.get(date);
      return workouts ? `<button type="button" class="button" data-log-date="${date}" aria-pressed="${date===selectedDate}"
        aria-label="${day} ${label}, ${workouts.length} ${workouts.length===1 ? "workout" : "workouts"}">${day}</button>` :
        `<span>${day}</span>`;
    }).join("")}</div>
    ${selected.length ? selected.map(([key,record])=>workoutLogHTML(key,record,true)).join("") :
    `<p class="muted">${[...daysWithWorkouts.keys()].some(date=>date.startsWith(month)) ?
      "Tap a highlighted date to see the workout and weights." : "No finished workouts this month."}</p>`}`;
}
function nextLoadsHTML() {
  // The lifts the Progress tab tracks starting loads for: [id, day] pairs.
  // A program module may name its own via progressLifts; Jason's program
  // supplies none and gets the original three, unchanged.
  const liftDays = typeof progressLifts !== "undefined" ? progressLifts :
    [["squat",0],["bench",1],["deadlift",2]];
  const suggestions = liftDays.map(([lift,day])=>{
    let next;
    for (let week=0;week<CGA_TOTAL_WEEKS;week++) {
      const record = recordFor(week,day);
      const exercise = activeExercises(getSession(week,day,record),record).find(item=>item.id===lift);
      if (!exercise) continue;
      const logged = Object.values(record.sets[exerciseLogKey(exercise)] ?? {}).some(row=>setRecorded(exercise,row));
      if (logged || record.finished) {
        next = undefined;
        continue;
      }
      const advice = recommendLift(state.sessions,week,day,exercise);
      if (!next && advice) next = {week,exercise,advice};
    }
    if (!next) return "";
    return `<li><div><strong>${next.exercise.name}</strong><small>Next unlogged workout · ${cgaWeekLabel(next.week)}</small>
      ${adviceHTML(next.advice)}</div><a class="button" href="#workouts" data-next-workout="${next.week}-${day}">Open workout</a></li>`;
  }).filter(Boolean);
  return `<h2>Next suggested loads</h2>${suggestions.length ?
    `<ul class="history">${suggestions.join("")}</ul>` :
    '<p class="muted">Finish a workout to get starting-load recommendations for the next planned session.</p>'}`;
}
function exerciseLogHTML() {
  const exercises = new Map();
  for (const [key,record] of completed()) {
    const [week,day] = key.split("-").map(Number);
    for (const {exercise,rows} of recordedExercises(week,day,record)) {
      const logKey = exerciseLogKey(exercise);
      const entries = exercises.get(logKey) ?? {name:exercise.name, workouts:[]};
      entries.workouts.push(`<li><div><strong>${cgaWeekLabel(week)} · ${days[day].name}</strong>
        <small>${rows.map(([index,row])=>resultHTML(exercise,index,row)).join("<br>")}</small></div>
        <button class="button" type="button" data-history="${key}">Open log</button></li>`);
      exercises.set(logKey,entries);
    }
  }
  const entries = [...exercises.values()].sort((a,b)=>a.name.localeCompare(b.name));
  return `<h2>Exercise log</h2>${entries.length ? entries.map(entry=>
    `<details class="exercise-history"><summary>${entry.name} <small>${entry.workouts.length} ${entry.workouts.length===1?"workout":"workouts"}</small></summary>
      <ul class="history">${entry.workouts.join("")}</ul></details>`).join("") :
    '<p class="muted">Log a set to see its weight, reps or distance, and effort under the exercise you performed.</p>'}`;
}
// My Progress hub (Issue #178) loads on first visit to this tab only, so
// the workout screen never downloads it.
let cgaHubLoading = false;
function cgaProgressHubSlot() {
  if (typeof progressHubHTML === "function") return progressHubHTML();
  if (!cgaHubLoading) {
    cgaHubLoading = true;
    const script = document.createElement("script");
    script.src = "progress-hub.js?v=20261222-hub";
    script.onload = () => { if (activeTab() === "progress") render(); };
    script.onerror = () => { cgaHubLoading = false; };
    document.head.append(script);
  }
  return '<section class="hub hub-loading" aria-busy="true"><p>Loading your progress dashboard…</p></section>';
}
function renderProgress() {
  const initial = bestJump(0,0);
  // 8-week cycles: each cycle's week 8 is Forged's unload + retest; the
  // latest one with a jump wins, then the old plan's week 9 and week 8.
  let retest = null, retestLabel = "";
  for (let cycle = CGA_MAX_CYCLES - 1; cycle >= 0 && retest === null; cycle--) {
    const week = cycle * CGA_CYCLE_WEEKS + CGA_CYCLE_WEEKS - 1;
    const jump = bestJump(week,2);
    if (jump !== null) { retest = jump; retestLabel = cgaWeekLabel(week); }
  }
  if (retest === null && bestJump(unloadWeek,2) !== null) { retest = bestJump(unloadWeek,2); retestLabel = `Week ${unloadWeek+1}`; }
  const delta = initial != null && retest != null ? retest - initial : null;
  const finished = completed();
  // The standing broad-jump summary belongs to programs whose benchmark
  // exercise is the broad jump (program module global); other programs
  // skip the section entirely.
  const jumpSummary = typeof benchmarkExerciseId !== "undefined" && benchmarkExerciseId==="broad-jump" ? `
    <h2>Standing broad jump</h2><div class="summary-grid">
    <div class="metric"><span>Week 1</span><strong>${initial==null ? "—" : jumpInchesToFeet(initial)+" ft"}</strong></div>
    <div class="metric"><span>${retestLabel || "Retest"}</span><strong>${retest==null ? "—" : jumpInchesToFeet(retest)+" ft"}</strong></div>
    <div class="metric"><span>Change</span><strong>${delta==null ? "—" : (delta>0?"+":"")+jumpInchesToFeet(delta)+" ft"}</strong></div>
    </div>` : "";
  return `${cgaProgressHubSlot()}${typeof cgaAboutSummaryHTML === "function" ? cgaAboutSummaryHTML() : ""}${typeof momentumHTML === "function" ? `<section class="panel progress-overview"><h2 id="progress-heading" tabindex="-1">Your progress</h2><p class="muted">See how often you train, what you've completed and how far you've come.</p>${momentumHTML()}</section>` : ""}${typeof weeklyReportHTML === "function" ? weeklyReportHTML() : ""}${typeof progressDashboardHTML === "function" ? progressDashboardHTML() : ""}<section class="panel summary">${overallRpeHTML(finished)}${weeklyLogHTML(finished)}${monthlyLogHTML(finished)}${nextLoadsHTML()}${jumpSummary}
    ${exerciseLogHTML()}
    <div class="actions"><button type="button" class="button" id="export">Export journal CSV</button>
    ${journalReady && !legacyImported && readLegacyJournal() ?
      '<button type="button" class="button" id="import-journal">Import earlier workouts from this browser</button>' : ""}</div></section>`;
}
function activeTab() {
  const hash = location.hash.slice(1);
  return ["progress","conditioning","swaps","achievements","trainer","about"].includes(hash) ? hash : "workouts";
}

// Current-workout fatigue can ease a load suggestion. The separate
// performance trend only describes comparable training history.
const cgaFatigueConfig = Object.freeze({
  triggerRpe:8, triggerSets:5, recoveryRpe:7, recoverySets:2, reduction:0.05, severeReduction:0.10,
  trendDays:28, trendMinSpanDays:7, trendDrop:0.10, trendRpeRise:1
});
function cgaFatigueState(rows, config) {
  let streak=0, movements=new Set(), active=false, recovery=0, severity=0;
  for (const row of rows) {
    if (!row.done) continue;
    const rpe=Number(row.rpe);
    const rated=rpe>=1 && rpe<=10;
    if (rated && rpe>=config.triggerRpe) {
      streak++; movements.add(row.movement); recovery=0;
      if (streak>=config.triggerSets && movements.size>=2) active=true;
      if (active) severity=Math.max(severity, rpe>=9 || row.missed ? config.severeReduction : config.reduction);
    } else {
      streak=0; movements.clear();
      if (rpe<=config.recoveryRpe && !row.missed) recovery++;
      else recovery=0;
      if (recovery>=config.recoverySets) {active=false; severity=0;}
    }
  }
  return {active,streak,reduction:active?severity:0};
}
function cgaPerformanceTrend(sessions, logKey, config, now = Date.now()) {
  const dayMs = 86400000;
  const cutoff = now - config.trendDays * dayMs;
  const attempts = Object.values(sessions).map(session => ({
    date: new Date(session?.finished ?? NaN), rows: Object.values(session?.sets?.[logKey] ?? {})
  })).filter(({date,rows}) => date >= cutoff && date <= now && rows.length)
    .sort((a,b) => a.date - b.date);
  // The latest attempt on each local training day counts once. If one of
  // the latest days is incomplete or used a different load, wait for a
  // clean comparison instead of looking past it to an older decline.
  const byDay = new Map();
  for (const {date,rows} of attempts) {
    const day = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / dayMs;
    byDay.set(day, rows);
  }
  const recent = [...byDay.entries()].slice(-3);
  if (recent.length < 3 || recent[2][0] - recent[0][0] < config.trendMinSpanDays) return null;

  const load = Number(recent[0][1][0]?.load);
  const count = recent[0][1].length;
  if (!Number.isFinite(load) || load <= 0) return null;
  const summaries = recent.map(([,rows]) => {
    if (rows.length !== count || !rows.every(row => {
      const reps = Number(row?.value), rpe = Number(row?.rpe);
      return row?.done && !row.skipped && Number(row.load) === load &&
        row.value !== "" && row.value != null && Number.isInteger(reps) && reps >= 0 && rpe >= 1 && rpe <= 10;
    })) return null;
    return {
      reps: rows.reduce((total,row) => total + Number(row.value), 0),
      rpe: rows.reduce((total,row) => total + Number(row.rpe), 0) / count
    };
  });
  if (summaries.some(summary => !summary)) return null;
  const [a,b,c] = summaries;
  if (b.reps < a.reps && c.reps < b.reps && c.reps <= a.reps * (1 - config.trendDrop) &&
      b.rpe >= a.rpe && c.rpe >= b.rpe && c.rpe - a.rpe >= config.trendRpeRise) {
    return {drop:Math.round(100 * (a.reps - c.reps) / a.reps), rpeRise:Number((c.rpe - a.rpe).toFixed(1))};
  }
  return null;
}
function cgaFatigueMessages(fatigue, trend) {
  const warnings = [];
  if (fatigue.active) warnings.push("High effort in this workout: take more rest and use lighter loads within your effort cap. Stop if technique deteriorates.");
  if (trend) warnings.push(`Recent performance trend: ${trend.drop}% fewer reps at the same load across three comparable training days, with RPE up ${trend.rpeRise}. Consider Recovery mode and check how the next session feels.`);
  return warnings;
}
function cgaReducedLoad(base,suggested,increment,floor,reduction) {
  if (!Number.isFinite(base) || base<=0 || !Number.isFinite(increment) || increment<=0) return null;
  const limit=Math.max(floor,Math.floor((base*(1-reduction)+1e-8)/increment)*increment);
  return Math.min(base,Number.isFinite(suggested)?suggested:base,limit);
}
// Presentation preference only; never changes the workout record or prescription.
let cgaWorkoutDensity = "guided";
try { const savedDensity=localStorage.getItem("cga-workout-density-v1"); if (["learn","guided","compact"].includes(savedDensity)) cgaWorkoutDensity=savedDensity; } catch {}
let cgaPreviewExpanded = true; // universal cards visible pre-start (Jason 2026-12-17 defect)
function cgaDensityHTML() {
  return `<div class="cga-density" role="group" aria-label="Choose your guidance level"><button class="button" type="button" data-cga-density="learn" aria-pressed="${cgaWorkoutDensity==="learn"}">Learn</button><button class="button" type="button" data-cga-density="guided" aria-pressed="${cgaWorkoutDensity==="guided"}">Guided</button><button class="button" type="button" data-cga-density="compact" aria-pressed="${cgaWorkoutDensity==="compact"}">Compact</button></div>`;
}
function cgaPaintDensity(panel) {
  panel.dataset.density=cgaWorkoutDensity;
  for (const button of panel.querySelectorAll("[data-cga-density]")) {
    button.setAttribute("aria-pressed",String(button.dataset.cgaDensity===cgaWorkoutDensity));
  }
}
function cgaPaintPreview(panel) {
  panel.classList.toggle("cga-preview-expanded",cgaPreviewExpanded);
  const button=panel.querySelector("[data-cga-preview]");
  if (button) {
    button.setAttribute("aria-expanded",String(cgaPreviewExpanded));
    button.textContent=cgaPreviewExpanded?"Show exercise overview":"Review all sets";
  }
}
let cgaFullWorkout = false;
// Workout screen v2 (Jason, 2026-12-12): Whole workout opens a read-only
// look-back; Fix reopens one logged set; Finish leaves the card for the
// finish section; Pause freezes the clock and shows the normal page.
let cgaLookBack = false;
let cgaFinishing = false;
// End-of-workout flow (Jason, 2026-12-21): completing the last set fills
// the screen with Session notes; Finish fills it with the workout
// summary; the summary's X closes back to programs/home. View state
// only — notes, duration and the Apple Health choice already persist
// through the existing field handlers, so Back and re-entry lose
// nothing and the finish itself is the existing handler, unchanged.
let cgaEndStage = null; // "notes" | "summary" | null
let cgaEndSession = null;
let cgaEndFocusPending = false;
let cgaEndReturnScroll = null;
let cgaFixKey = null;
let cgaFocusSession = null;
let cgaResumePending = true;
function cgaCardExercise(card) {
  const original=getSession(state.week,state.day,currentRecord()).exercises.find(x=>x.id===card.dataset.rowExercise);
  return original ? substitutedExercise(original,card.dataset.rowLogKey) : null;
}
function cgaSetLabel(card) {
  const ex=cgaCardExercise(card);
  return ex?.id==="broad-jump" ? "Attempt" : "Set";
}
function cgaExerciseGroups(cards) {
  const groups=new Map();
  for (const card of cards) {
    const key=card.dataset.rowLogKey;
    if (!groups.has(key)) groups.set(key,{ex:cgaCardExercise(card),cards:[]});
    groups.get(key).cards.push(card);
  }
  return [...groups.values()];
}
function cgaPaintWorkBar(panel,cards,completed,next,focus,active=false) {
  let bar=panel.querySelector("#cga-work-bar");
  if (!bar) {
    bar=document.createElement("div");
    bar.id="cga-work-bar";
    bar.className="cga-work-bar";
    panel.prepend(bar);
  }
  let line=panel.querySelector(".cga-next-line");
  if (!next) { bar.hidden=true; line?.remove(); return; }
  bar.hidden=false;
  bar.classList.toggle("cga-work-bar-compact",!focus);
  const groups=cgaExerciseGroups(cards);
  const index=groups.findIndex(group=>group.cards.includes(next));
  const group=groups[index];
  const setIndex=group.cards.indexOf(next);
  // Back button (Jason, 2026-12-22): one tap reopens the nearest logged set
  // before this one through the same Fix path as Whole workout -> Fix, so
  // a correction never clears or re-logs any other set.
  const prevCard=cards.slice(0,cards.indexOf(next)).reverse().find(card=>card.classList.contains("recorded"));
  const segments=groups.map(g=>{
    const done=g.cards.filter(card=>card.classList.contains("recorded") && !card.classList.contains("cga-skipped")).length;
    return `<span${g===group?' class="here"':""}><i style="width:${Math.round(done/g.cards.length*100)}%;height:${Math.round(done/g.cards.length*100)}%"></i></span>`;
  }).join("");
  bar.innerHTML=`${cgaBarRowHTML()}
    ${cgaBarMenusHTML(currentRecord())}
    ${focus && index===0 ? cgaPreflightPillHTML(currentRecord()) : ""}
    <div class="cga-progress" role="img" aria-label="${completed.filter(card=>!card.classList.contains("cga-skipped")).length} of ${cards.length} sets done${completed.some(card=>card.classList.contains("cga-skipped")) ? ", " + completed.filter(card=>card.classList.contains("cga-skipped")).length + " skipped" : ""}">${segments}</div>
    <p class="cga-where">Exercise ${index+1} of ${groups.length} · ${cgaSetLabel(next)} ${setIndex+1} of ${group.cards.length}${cgaFixKey ? " · fixing a logged set" : ""}</p>
    ${focus && prevCard ? `<button type="button" class="button cga-prev-set" data-cga-fix="${escapeHTML(flowCardKey(prevCard))}" aria-label="Back to the previous set to review or correct it"><span aria-hidden="true">‹</span> Previous set</button>` : ""}
    ${previewActive() ? `<details class="cga-preview-chip"><summary>Preview · synthetic data</summary><p>Control Room preview — synthetic isolation: nothing here is saved to a member journal. Guidance: ${cgaWorkoutDensity} (change in Workout settings). Week ${state.week+1} · Day ${state.day+1}.</p></details>` :
      !active ? `<details class="cga-preview-chip"><summary>Preview</summary><p>Review the workout before you start. Guidance: ${cgaWorkoutDensity} (change in Workout settings once started). Week ${state.week+1} · Day ${state.day+1}.</p></details>` : ""}`;
  const after=cards.slice(cards.indexOf(next)+1).find(card=>!card.classList.contains("recorded"))
    ?? cards.slice(0,cards.indexOf(next)).find(card=>!card.classList.contains("recorded"));
  if (!line) { line=document.createElement("p"); line.className="cga-next-line"; }
  const afterEx=after ? cgaCardExercise(after) : null;
  line.innerHTML=after ? `<span>Next</span>${after.dataset.pair ? `<b class="pair-tag" data-pair="${after.dataset.pair}">${after.dataset.pair}</b> ` : ""}${escapeHTML(afterEx?.name ?? "")} · ${cgaSetLabel(after)} ${Number(after.dataset.rowSet)+1}` :
    `<span>Next</span>${cgaFixKey ? "Back to your workout" : "Last set — then Finish"}`;
  next.after(line);
}
function cgaPaintLookBack(panel,cards,record,next,lookBack) {
  let page=panel.querySelector("#cga-lookback");
  if (!lookBack) { page?.remove(); return; }
  if (!page) {
    page=document.createElement("div");
    page.id="cga-lookback";
    page.className="cga-lookback";
    panel.prepend(page);
  }
  const done=cards.filter(card=>card.classList.contains("recorded") && !card.classList.contains("cga-skipped")).length;
  const sections=cgaExerciseGroups(cards).map(({ex,cards:group})=>{
    const weighted=!!ex?.weighted;
    const hasRpe=group.some(card=>card.querySelector('input[data-field="rpe"]'));
    const rows=group.map(card=>{
      const row=record.sets?.[card.dataset.rowLogKey]?.[card.dataset.rowSet] ?? {};
      const skippedRow=card.classList.contains("cga-skipped");
      const logged=card.classList.contains("recorded") && !skippedRow;
      const show=value=>logged && validNumber(value) ? escapeHTML(String(value)) : logged ? "Not recorded" : "—";
      const result=logged && validNumber(row.value) && ex ? escapeHTML(String(displayResult(ex,row.value))) : logged ? "Not recorded" : "—";
      const action=logged || skippedRow ? `${skippedRow ? '<span class="cga-skip-tag">Skipped</span> ' : ""}<button type="button" class="cga-fix" data-cga-fix="${escapeHTML(flowCardKey(card))}">${skippedRow ? "Log it" : "Fix"}</button>` :
        card===next ? '<span class="cga-up">Up next</span>' : "";
      return `<tr class="${logged ? "done" : skippedRow ? "skipped" : card===next ? "current" : "todo"}"><td>${Number(card.dataset.rowSet)+1}</td>${weighted ? `<td>${show(row.load)}</td>` : ""}<td>${result}</td>${hasRpe ? `<td>${show(row.rpe)}</td>` : ""}<td>${action}</td></tr>`;
    }).join("");
    return `<section class="cga-lb-ex"><h3>${escapeHTML(ex?.name ?? "")}</h3><table><thead><tr><th>${cgaSetLabel(group[0])}</th>${weighted ? "<th>Weight (lb)</th>" : ""}<th>${escapeHTML(valueLabel[ex?.unit] ?? "Result")}</th>${hasRpe ? "<th>RPE</th>" : ""}<th></th></tr></thead><tbody>${rows}</tbody></table></section>`;
  }).join("");
  page.innerHTML=`<div class="cga-lookback-bar"><div><strong>Whole workout</strong><small>View only · ${done} of ${cards.length} sets logged</small></div><button type="button" class="button primary" data-cga-back>Back to my set</button></div>${sections}`;
}
// Restart day (Jason, 2026-12-13): a started day that is not finished can
// be cleared back to "Start workout" — clock, logged sets, swaps and notes
// for that one day. Two taps (the first arms it) so a stray tap never wipes
// a workout. The deletion syncs as a null patch, which the worker removes.
let cgaRestartArmed=null;
// Finish menu and Workout settings (master mandate §11): Finish offers Pause /
// Finish / Continue; the destructive Reset lives only in Workout settings.
let cgaFinishMenu=false;
let cgaAnnouncedKey=null; // the set card most recently announced by spoken cues
let cgaSettingsOpen=false;
let cgaFinishedAt=0;
function cgaBarMenusHTML(record) {
  const finishMenu="";
  const settings=cgaSettingsOpen ? `<dialog class="cga-modal cga-settings-dialog" id="cga-settings-modal" aria-labelledby="cga-settings-title" aria-modal="true" tabindex="-1">
    <div class="cga-modal-shell">
      <div class="cga-modal-head"><h2 id="cga-settings-title">Workout settings</h2>
        <button type="button" class="cga-modal-x" data-cga-settings-close data-cga-modal-close aria-label="Close workout settings"><span aria-hidden="true">✕</span></button></div>
      <div class="cga-modal-body cga-settings-menu" role="group" aria-label="Workout settings">
        <p class="cga-menu-label">Guidance on screen</p>${cgaDensityHTML()}
        ${typeof cgaVoicePrefsHTML==="function" ? cgaVoicePrefsHTML() : ""}
        ${cgaRecoveryHTML(record)}
        ${restartDayHTML(record)}
      </div>
      <div class="cga-modal-foot"><button type="button" class="button" data-cga-settings-close data-cga-modal-close>Close settings</button></div>
    </div>
  </dialog>` : "";
  return finishMenu+settings;
}
function cgaOpenSettingsModal(returnFocus){
  const dialog=document.getElementById("cga-settings-modal");
  if (!dialog) return;
  const gear=returnFocus || document.querySelector("#cga-work-bar [data-cga-settings]");
  cgaModalOpen(dialog, { returnFocus: gear, onDismiss: () => cgaCloseSettingsModal(true) });
}
function cgaCloseSettingsModal(restoreFocus=true){
  cgaSettingsOpen=false;
  const dialog=document.getElementById("cga-settings-modal");
  if (!dialog) return;
  cgaModalClose(dialog, { restoreFocus });
  dialog.remove();
  const gear=document.querySelector("#cga-work-bar [data-cga-settings]");
  if (gear) gear.setAttribute("aria-expanded","false");
}
function cgaBarRowHTML() {
  return `<div class="cga-work-row"><button type="button" class="button" data-cga-lookback>Whole workout</button><strong>CGA Athletics</strong><button type="button" class="button cga-settings-btn" data-cga-settings aria-expanded="${cgaSettingsOpen}" aria-label="Workout settings">⚙</button></div>`;
}

// ---- End-of-workout screens (Jason, 2026-12-21) --------------------------
// The notes screen relocates the EXISTING finish nodes (notes field,
// duration/Avg RPE/volume row, Apple Health checkbox, Finish button —
// plus the FURNACE score section) into a full-screen overlay, so every
// id, handler, value and the Apple Health hand-off behave exactly as
// before. A re-render rebuilds those nodes from the record and the
// paint moves them again; Back is just a stage clear + render.
function cgaEndAllRecorded(panel) {
  const cards=[...panel.querySelectorAll(".set-card")];
  return cards.length>0 && cards.every(card=>card.classList.contains("recorded"));
}
function cgaOpenEndNotes() {
  if (cgaEndStage !== "notes") cgaEndReturnScroll={x:window.scrollX||0,y:window.scrollY||0};
  cgaEndStage="notes";
  cgaEndSession=keyFor(state.week,state.day);
  cgaEndFocusPending=true;
  cgaFinishing=true; cgaFixKey=null; cgaLookBack=false; cgaFinishMenu=false;
}
function cgaEndSummaryMetrics(record) {
  const summary=typeof dashSessionSummary==="function" ? dashSessionSummary(record) : null;
  const skipped=Object.values(record.sets ?? {}).flatMap(rows=>Object.values(rows ?? {}))
    .filter(row=>row?.skipped).length;
  const avg=sessionAvgRpe(record);
  const duration=validNumber(record.duration) ? `${record.duration} min`
    : record.workoutStartedAt != null || record.workoutElapsedMs != null ? elapsedText(record)
    : record.circuitStartedAt != null || record.circuitElapsedMs != null
      ? clockText(Math.floor(circuitElapsedMs(record)/1000)) : "—";
  const metrics=[
    ["Duration",duration,"blue"],
    ["Avg RPE",avg===null ? "—" : avg.toFixed(1),"green"],
    ["Volume",summary?.tonnage>0 ? dashLb(summary.tonnage) : "—","orange"],
    ["Sets completed",summary ? String(summary.completedSets) : "—","blue"],
    ["Exercises",summary ? String(Object.keys(summary.exercises ?? {}).length) : "—","green"]
  ];
  if (skipped) metrics.push(["Sets skipped",String(skipped),"orange"]);
  if (validNumber(record.scoreRounds) || validNumber(record.scoreReps))
    metrics.push(["Circuit score",`${record.scoreRounds ?? 0} rounds · ${record.scoreReps ?? 0} reps`,"blue"]);
  if (validNumber(record.scoreSeconds) && record.scoreSeconds>0)
    metrics.push(["Finish time",clockText(record.scoreSeconds),"green"]);
  return {summary,metrics};
}
function cgaPaintEndFlow(panel) {
  const record=currentRecord();
  const sessionKey=keyFor(state.week,state.day);
  if (cgaEndSession!==sessionKey) { cgaEndStage=null; cgaEndSession=sessionKey; }
  if (cgaEndStage==="notes" && record.finished) cgaEndStage="summary";
  if (cgaEndStage==="summary" && !record.finished) cgaEndStage=null;
  document.body.classList.toggle("cga-end-notes",cgaEndStage==="notes");
  document.body.classList.toggle("cga-end-summary",cgaEndStage==="summary");
  let banner=panel.querySelector("#cga-end-return");
  const showReturn=!cgaEndStage && !record.finished && cgaEndAllRecorded(panel);
  if (showReturn) {
    if (!banner) {
      banner=document.createElement("button");
      banner.type="button"; banner.id="cga-end-return"; banner.className="cga-end-return";
      banner.setAttribute("data-cga-end-open","");
      banner.innerHTML="<span aria-hidden=\"true\">✓</span> All sets logged — Finish / session notes";
      panel.append(banner);
    }
  } else banner?.remove();
  let finishBottom=panel.querySelector("#cga-finish-bottom");
  if (!record.finished) {
    if (!finishBottom) {
      finishBottom=document.createElement("button");
      finishBottom.type="button"; finishBottom.id="cga-finish-bottom";
      finishBottom.className="button cga-finish-bottom";
      finishBottom.setAttribute("data-cga-finish","");
      finishBottom.textContent="FINISH WORKOUT";
      const progress=panel.querySelector("details.workout-momentum");
      if (progress) progress.before(finishBottom); else panel.append(finishBottom);
    }
    finishBottom.hidden=!!cgaEndStage;
  } else finishBottom?.remove();
  let screen=panel.querySelector("#cga-end-screen");
  if (!cgaEndStage) { screen?.remove(); return; }
  if (screen && screen.dataset.stage!==cgaEndStage) { screen.remove(); screen=null; }
  const session=getSession(state.week,state.day,record);
  if (!screen) {
    screen=document.createElement("section");
    screen.id="cga-end-screen";
    screen.className="cga-end-screen cga-end-"+cgaEndStage;
    screen.dataset.stage=cgaEndStage;
    screen.setAttribute("role","dialog");
    screen.setAttribute("aria-modal","true");
    screen.setAttribute("aria-labelledby","cga-end-title");
    if (cgaEndStage==="notes") {
      const allDone=cgaEndAllRecorded(panel) || (furnaceProgram && !panel.querySelector(".set-card"));
      screen.innerHTML=`<div class="cga-end-inner">
        <button type="button" class="cga-end-close" data-cga-end-back aria-label="Close session notes and return to workout"><span aria-hidden="true">✕</span></button>
        <div class="cga-end-head">
          <button type="button" class="button cga-end-back" data-cga-end-back aria-label="Back to workout to review or change a set"><span aria-hidden="true">←</span> Back to workout</button>
          <p class="cga-end-eyebrow">${allDone ? "✓ Workout complete" : "Finish workout"}</p>
          <h2 id="cga-end-title" tabindex="-1">Workout summary</h2>
          <p class="cga-end-sub">${escapeHTML(session.name)} — review your session, add Session notes (save as you type), then confirm to log it. Back keeps everything as-is.</p>
        </div>
        <div class="cga-end-scroll"><div class="cga-end-metrics">${cgaEndSummaryMetrics(record).metrics.map(([label,value,tone])=>`<div class="cga-end-metric" data-tone="${tone}"><span>${label}</span><strong>${escapeHTML(value)}</strong></div>`).join("")}</div><div class="cga-end-body"></div></div>
      </div>`;
    } else {
      const {summary,metrics}=cgaEndSummaryMetrics(record);
      const finishCopy=typeof globalThis.cgaJournalFinishCopy==="function"?globalThis.cgaJournalFinishCopy():{eyebrow:"✓ Saved to your log",saved:"Session saved and syncing to your journal. Tap ✕ to close."};
      screen.innerHTML=`<div class="cga-end-inner">
        <button type="button" class="cga-end-close" data-cga-end-close aria-label="Close summary and return to programs"><span aria-hidden="true">✕</span></button>
        <div class="cga-end-head">
          <p class="cga-end-eyebrow">${finishCopy.eyebrow}</p>
          <h2 id="cga-end-title" tabindex="-1">Workout complete</h2>
          <p class="cga-end-sub">${escapeHTML(session.name)}</p>
        </div>
        <div class="cga-end-scroll">
          <div class="cga-end-metrics">${metrics.map(([label,value,tone])=>
            `<div class="cga-end-metric" data-tone="${tone}"><span>${label}</span><strong>${escapeHTML(value)}</strong></div>`).join("")}
          </div>
          ${summary && typeof dashTalliesLine==="function" ? dashTalliesLine(summary) : ""}
          ${record.note ? `<div class="cga-end-note"><span>Session notes</span><p>${escapeHTML(record.note)}</p></div>` : ""}
          <div class="cga-end-body"></div>
        <div class="cga-fb" data-cga-fb hidden></div>
        <p class="cga-end-saved">${finishCopy.saved}</p>
        </div>
      </div>`;
    }
    panel.append(screen);
  }
  if (cgaEndStage==="summary" && record.finished) cgaFeedbackOffer(screen,sessionKey,record);
  const body=screen.querySelector(".cga-end-body");
  if (cgaEndStage==="notes") {
    // Move the existing finish nodes in, in reading order. Each lookup
    // skips nodes already inside the overlay, so repainting is a no-op.
    const take=selector=>{ const node=panel.querySelector(selector);
      if (node && !screen.contains(node)) body.append(node); };
    take(".circuit-score");
    const notesField=panel.querySelector("#notes")?.closest("label.field");
    if (notesField && !screen.contains(notesField)) body.append(notesField);
    take("#cga-unfinished");
    take(".finish-row");
    take(".avg-rpe-breakdown");
    for (const node of [...panel.querySelectorAll(".health-export")])
      if (!screen.contains(node)) body.append(node);
    take(".rpe-health-send");
    const finishButton=panel.querySelector("#finish");
    const actions=finishButton?.closest(".actions");
    if (actions && !screen.contains(actions)) body.append(actions);
    else if (finishButton && !screen.contains(finishButton)) body.append(finishButton);
  } else {
    const recap=panel.querySelector(".session-recap");
    if (recap && !screen.contains(recap)) body.append(recap);
  }
  if (cgaEndFocusPending) {
    cgaEndFocusPending=false;
    screen.querySelector(cgaEndStage==="summary" ? "[data-cga-end-close]" : "#cga-end-title")
      ?.focus({preventScroll:true});
  }
}
// One-tap product feedback (Issue #207) and optional private written feedback
// (Issue #232): one optional, dismissible fixed-choice question in the
// finished-workout summary only. The server verifies the finished journal
// session, applies the weekly cap and cooldown, and rotates the question.
// Thumbs stay anonymous and one-tap; Write a comment opens an accessible modal
// without requiring a vote. Doing nothing or dismissing is fine, and automatic
// invitation failures stay silent. No feedback is required to save a workout.
let cgaFeedbackDismissed=null;
function cgaFeedbackOffer(screen,sessionKey,record) {
  const slot=screen.querySelector("[data-cga-fb]");
  if (!slot || previewActive() || (typeof navigator!=="undefined" && navigator.onLine===false) || typeof fetch!=="function") return;
  const sessionId=sessionKey+"|"+record.finished;
  if (slot.dataset.state || cgaFeedbackDismissed===sessionId) return;
  slot.dataset.state="loading";
  const post=payload=>fetch("/api/product-feedback",{method:"POST",headers:{"Content-Type":"application/json"},
    body:JSON.stringify({...payload,sessionKey,finishedAt:record.finished}),cache:"no-store"})
    .then(async response=>({ok:response.ok,status:response.status,data:response.ok?await response.json().catch(()=>null):null}))
    .catch(()=>({ok:false,status:0,data:null}));
  const offer=attempt=>{
    post({action:"invite"}).then(result=>{
      if (!slot.isConnected) return;
      // The journal sync may still be in flight right after Finish. Retry
      // silently a few times only for the eligibility refusal.
      if (!result.ok && result.status===403 && attempt<3) { setTimeout(()=>offer(attempt+1),attempt===0?1200:2400); return; }
      const data=result.data;
      if (!result.ok || !data?.show || !data.question) { slot.dataset.state="done"; return; }
      slot.dataset.state="shown";
      slot.innerHTML=`<div class="cga-fb-head"><p class="cga-fb-q" id="cga-fb-q">${escapeHTML(data.question.text)}</p>
          <button type="button" class="cga-fb-dismiss" data-cga-fb-dismiss>Not now</button></div>
        <div class="cga-fb-row" role="group" aria-labelledby="cga-fb-q">
          <button type="button" class="cga-fb-btn" data-cga-fb-answer="up" aria-label="Yes: ${escapeHTML(data.question.up ?? "Yes")}"><span aria-hidden="true">👍</span></button>
          <button type="button" class="cga-fb-btn" data-cga-fb-answer="down" aria-label="No: ${escapeHTML(data.question.down ?? "No")}"><span aria-hidden="true">👎</span></button>
        </div>
        <button type="button" class="cga-fb-write" data-cga-fb-write aria-haspopup="dialog" aria-expanded="false">Write a comment</button>
        <p class="cga-fb-note">Optional · Thumbs count anonymously in weekly totals. Written feedback is private, not anonymous.</p>
        <p class="cga-fb-status" role="status"></p>
        <div class="cga-fb-modal" data-cga-fb-modal hidden>
          <div class="cga-fb-backdrop" data-cga-fb-cancel></div>
          <div class="cga-fb-dialog" role="dialog" aria-modal="true" aria-labelledby="cga-fb-title" aria-describedby="cga-fb-prompt cga-fb-warning" tabindex="-1">
            <div class="cga-fb-dialog-head">
              <h2 class="cga-fb-title" id="cga-fb-title">Share your feedback</h2>
              <button type="button" class="cga-fb-x" data-cga-fb-cancel aria-label="Close feedback dialog">✕</button>
            </div>
            <div class="cga-fb-dialog-body" data-cga-fb-dialog-body>
              <p class="cga-fb-prompt" id="cga-fb-prompt">What worked well, or what could we improve?</p>
              <label class="cga-fb-label" for="cga-fb-text">Your comment (up to 500 characters)</label>
              <textarea class="cga-fb-text" id="cga-fb-text" data-cga-fb-text rows="4" maxlength="500" placeholder="What helped, or what would make it better?"></textarea>
              <p class="cga-fb-count" data-cga-fb-count aria-live="polite">0 / 500</p>
              <p class="cga-fb-warning" id="cga-fb-warning">Do not include names, contact information, medical details or other personal information. Your comment is private feedback to CGA Athletics, not an anonymous vote, and is never published.</p>
              <p class="cga-fb-dialog-status" data-cga-fb-dialog-status role="status"></p>
            </div>
            <p class="cga-fb-thanks" data-cga-fb-thanks tabindex="-1" hidden>Thanks for your feedback.</p>
            <div class="cga-fb-actions">
              <button type="button" class="cga-fb-send" data-cga-fb-send>Send feedback</button>
              <button type="button" class="cga-fb-cancel" data-cga-fb-cancel>Cancel</button>
            </div>
          </div>
        </div>`;
      slot.hidden=false;
      const modal=slot.querySelector("[data-cga-fb-modal]");
      const writeButton=slot.querySelector("[data-cga-fb-write]");
      const dialogBody=slot.querySelector("[data-cga-fb-dialog-body]");
      const thanks=slot.querySelector("[data-cga-fb-thanks]");
      const textField=slot.querySelector("[data-cga-fb-text]");
      const dialogStatus=slot.querySelector("[data-cga-fb-dialog-status]");
      const countLabel=slot.querySelector("[data-cga-fb-count]");
      const sendButton=slot.querySelector("[data-cga-fb-send]");
      const cancelButton=slot.querySelector(".cga-fb-cancel");
      let modalKeyHandler=null, modalRestore=null;
      const closeDialog=()=>{
        if (!modal || modal.hidden) return;
        modal.hidden=true;
        writeButton?.setAttribute("aria-expanded","false");
        if (modalKeyHandler) { document.removeEventListener("keydown",modalKeyHandler); modalKeyHandler=null; }
        const target=modalRestore && modalRestore.isConnected && !modalRestore.disabled ? modalRestore
          : (writeButton && !writeButton.disabled ? writeButton : slot.querySelector("[data-cga-fb-dismiss]"));
        if (target && typeof target.focus==="function") target.focus({preventScroll:true});
      };
      const openDialog=()=>{
        if (!modal) return;
        modalRestore=writeButton || document.activeElement;
        modal.hidden=false;
        writeButton?.setAttribute("aria-expanded","true");
        if (dialogStatus) dialogStatus.textContent="";
        if (countLabel) countLabel.textContent=`${(textField?.value??"").length} / 500`;
        modalKeyHandler=event=>{
          if (event.key==="Escape") event.stopPropagation();
          if (event.key==="Escape") { event.preventDefault(); closeDialog(); return; }
          if (event.key!=="Tab") return;
          const list=[...modal.querySelectorAll('button:not([disabled]),textarea')].filter(el=>!el.closest('[hidden]'));
          if (!list.length) return;
          const first=list[0], last=list[list.length-1];
          const inside=modal.contains(document.activeElement);
          if (event.shiftKey && (!inside || document.activeElement===first)) { event.preventDefault(); last.focus(); }
          else if (!event.shiftKey && (!inside || document.activeElement===last)) { event.preventDefault(); first.focus(); }
        };
        document.addEventListener("keydown",modalKeyHandler);
        textField?.focus({preventScroll:true});
      };
      modal?.addEventListener("input",event=>{
        if (event.target===textField && countLabel) countLabel.textContent=`${textField.value.length} / 500`;
      });
      modal?.addEventListener("click",event=>{
        if (event.target.closest?.("[data-cga-fb-cancel]")) { closeDialog(); return; }
        const send=event.target.closest?.("[data-cga-fb-send]");
        if (!send || send.disabled) return;
        const value=(textField?.value??"").trim();
        if (!value) { if (dialogStatus) dialogStatus.textContent="Add a comment before sending."; textField?.focus(); return; }
        if (value.length>500) { if (dialogStatus) dialogStatus.textContent="Keep your comment to 500 characters or fewer."; return; }
        send.disabled=true;
        if (cancelButton) cancelButton.disabled=true;
        if (dialogStatus) dialogStatus.textContent="Sending…";
        post({action:"comment",comment:value}).then(result=>{
          send.disabled=false;
          if (cancelButton) cancelButton.disabled=false;
          if (!result.ok) {
            if (dialogStatus) dialogStatus.textContent=result.status===429
              ? "You've sent several comments recently. Try again later."
              : "Could not send. Check your connection and try again.";
            return;
          }
          slot.dataset.comment="sent";
          if (writeButton) { writeButton.textContent="Comment sent"; writeButton.disabled=true; }
          if (dialogBody) dialogBody.hidden=true;
          if (dialogStatus) dialogStatus.textContent="";
          if (thanks) { thanks.hidden=false; thanks.focus?.(); }
          if (cancelButton) cancelButton.textContent="Close";
        });
      });
      slot.addEventListener("click",event=>{
        const dismiss=event.target.closest?.("[data-cga-fb-dismiss]");
        if (dismiss) {
          cgaFeedbackDismissed=sessionId; slot.hidden=true; slot.dataset.state="dismissed";
          post({action:"dismiss"});
          return;
        }
        if (event.target.closest?.("[data-cga-fb-write]")) { openDialog(); return; }
        const status=slot.querySelector(".cga-fb-status");
        const answerButton=event.target.closest?.("[data-cga-fb-answer]");
        if (answerButton) {
          if (slot.dataset.sent) return;
          slot.dataset.sent="1";
          for (const b of slot.querySelectorAll("[data-cga-fb-answer]")) b.disabled=true;
          post({action:"answer",answer:answerButton.dataset.cgaFbAnswer}).then(answer=>{
            if (answer.ok && status) status.textContent="Thanks — noted.";
          });
          return;
        }
      });
    });
  };
  offer(0);
}
function cgaEndBack() {
  const pos=cgaEndReturnScroll; cgaEndReturnScroll=null;
  cgaEndStage=null; cgaFinishing=false;
  render();
  window.scrollTo?.(pos?.x ?? 0,pos?.y ?? 0);
}
function cgaEndClose() {
  cgaEndReturnScroll=null;
  cgaEndStage=null; cgaFinishing=false;
  if (typeof scheduleJournalSync==="function") scheduleJournalSync(0);
  const programs=document.querySelector('a[href="/programs"]');
  if (programs) { window.location.href="/programs"; return; }
  if (location.hash!=="#workouts") location.hash="workouts";
  render();
  window.scrollTo?.(0,0);
}
function cgaRestartable(record) {
  return !!record && !record.finished && (!!record.workoutStartedAt || record.workoutElapsedMs != null ||
    !!record.circuitStartedAt || record.circuitElapsedMs != null ||
    validNumber(record.scoreRounds) || validNumber(record.scoreReps) || validNumber(record.scoreSeconds) ||
    Object.values(record.sets ?? {}).some(rows=>Object.values(rows ?? {}).some(row=>validNumber(row?.value) || validNumber(row?.load) || row?.done)));
}
function cgaRestartDay() {
  const key=keyFor(state.week,state.day);
  if (!cgaRestartable(state.sessions[key])) return;
  if (activeRest?.session===key) stopRest();
  for (const rest of [...restedSets]) if (rest.startsWith(key+":")) restedSets.delete(rest);
  try {
    const prefix="cga-workout-cursor:";
    for (let i=localStorage.length-1;i>=0;i--) {
      const item=localStorage.key(i);
      if (item?.startsWith(prefix) && item.endsWith(":"+key)) localStorage.removeItem(item);
      else if (item?.startsWith("cga-set-timer:"+key+":")) localStorage.removeItem(item);
    }
  } catch {}
  // Clear only the selected workout, plus its transient set navigation.
  if (flowRestingKey?.startsWith(key+":")) flowRestingKey=null;
  if (flowNextKey?.startsWith(key+":")) flowNextKey=null;
  for (const field of [...touchedLoadFields]) if (field.startsWith(key+":")) touchedLoadFields.delete(field);
  if (typeof healthExportOptOuts!=="undefined") healthExportOptOuts.delete(key);
  if (rpeCheckinDraft?.key===key) rpeCheckinDraft=null;
  rpeFatigueEditOpen=false; rpeFatigueDraft=null;
  landingTouched=true;
  // A deletion intent survives reloads, so a stale server snapshot can't revive the workout.
  if (typeof queueJournalReset==="function") queueJournalReset(key);
  delete state.sessions[key];
  cgaRestartArmed=null; cgaLookBack=false; cgaFinishing=false; cgaFixKey=null; cgaFullWorkout=false; cgaEndStage=null; cgaSettingsOpen=false;
  persist();
  if (typeof scheduleJournalSync==="function") scheduleJournalSync(0);
  render();
  notify("Day restarted — it now uses the current plan. Tap Start workout when you're ready.");
  window.scrollTo?.(0,0);
}
function restartDayHTML(record) {
  if (!cgaRestartable(record)) return "";
  const armed=cgaRestartArmed===keyFor(state.week,state.day);
  return `<div class="restart-day"><button type="button" class="button${armed ? " danger" : ""}" data-restart-day>${armed ? "Tap again to reset this workout" : "Reset workout"}</button>
    <small>${armed ? "Clears the clock and every set logged today. This can't be undone." : "Clears this workout's clock and logged sets so you can start it fresh. Your other workouts and history are kept."}</small></div>`;
}
// One-time cleanup (Jason, 2026-12-13): a day whose clock was started under
// the old plan (before 8-week cycles stamped cycleVersion) but that has
// nothing logged is cleared, so the clock stops running and the day picks up
// the current plan. Days with any logged set, score, check-in or finish are
// never touched.
function cgaClearOldPlanStarts() {
  if (typeof previewActive==="function" && previewActive()) return false;
  let cleared=false;
  for (const [key,record] of Object.entries(state.sessions ?? {})) {
    if (!record || record.finished || record.cycleVersion===1) continue;
    const clockOnly=record.workoutStartedAt || record.workoutElapsedMs != null || record.circuitStartedAt || record.circuitElapsedMs != null;
    if (!clockOnly) continue;
    const logged=Object.values(record.sets ?? {}).some(rows=>Object.values(rows ?? {}).some(row=>validNumber(row?.value) || validNumber(row?.load) || row?.done));
    const other=record.band || validNumber(record.scoreRounds) || validNumber(record.scoreReps) || validNumber(record.scoreSeconds) ||
      (typeof record.note==="string" && record.note.trim()) || record.meResult || record.occ;
    if (logged || other) continue;
    delete state.sessions[key];
    cleared=true;
  }
  return cleared;
}
function cgaPauseToggle() {
  if (currentRecord().finished) return;
  const record=mutateCurrent();
  if (record.workoutStartedAt) {
    pauseWorkout(record);
    cgaRestWorkoutAction("pause",record.workoutPausedAt);
  } else if (record.workoutElapsedMs == null) {
    // Sets logged but the clock never started (older days): Pause still
    // leaves the card, so Resume and Restart day are reachable.
    record.workoutElapsedMs=0;
    record.workoutPausedAt=Date.now();
    record.workoutLastActiveAt=Date.now();
    cgaRestWorkoutAction("pause",record.workoutPausedAt);
  } else {
    stampPlannedWorkoutMinutes(record, currentPlannedEstimateMin(record));
    resumeWorkout(record);
    cgaRestWorkoutAction("resume");
    cgaLookBack=false;
    cgaFinishing=false;
  }
  persist();
  if (typeof scheduleJournalSync==="function") scheduleJournalSync(0);
  render();
  window.scrollTo?.(0,0);
}
// FURNACE workout screen (Jason, 2026-12-12: the new workout screen on every
// template). Once the circuit clock has started, the top bar, the circuit
// clock (with its own Pause / Resume the clock / Reset) and a compact list of
// the round's moves fill the screen. Whole workout opens a read-only sheet of
// the circuit; Finish goes to the score and Finish workout section.
function cgaApplyCircuitFocus(panel) {
  const record=currentRecord();
  const sessionKey=keyFor(state.week,state.day);
  if (cgaFocusSession!==sessionKey) {
    cgaLookBack=false; cgaFinishing=false; cgaFixKey=null;
    cgaFocusSession=sessionKey;
  }
  const timer=panel.querySelector(".circuit-timer");
  const moves=panel.querySelector(".circuit-moves");
  if (!timer || !moves) return;
  const started=!record.finished && !!(record.circuitStartedAt || record.circuitElapsedMs != null);
  const focus=started && !cgaLookBack && !cgaFinishing && !cgaEndStage;
  const lookBack=started && cgaLookBack;
  document.body.classList.toggle("cga-takeover",focus);
  document.body.classList.toggle("cga-circuit",focus || lookBack);
  document.body.classList.toggle("cga-lookback",lookBack);
  panel.classList.toggle("cga-focus",focus);
  const structure=timer.querySelector(".circuit-structure")?.textContent ?? "";
  const moveList=[...moves.querySelectorAll(".circuit-move")].map(section=>({
    name:section.querySelector(".circuit-move-name")?.textContent ?? "",
    dose:section.querySelector(".prescription strong")?.textContent ?? "",
    detail:section.querySelector(".prescription")?.textContent ?? "",
    brief:section.querySelector(".circuit-brief")?.textContent ?? ""
  }));
  let bar=panel.querySelector("#cga-work-bar");
  if (!bar) {
    bar=document.createElement("div");
    bar.id="cga-work-bar";
    bar.className="cga-work-bar";
    panel.prepend(bar);
  }
  let line=panel.querySelector(".cga-next-line");
  if (!focus) { bar.hidden=true; line?.remove(); }
  else {
    bar.hidden=false;
    bar.innerHTML=`${cgaBarRowHTML()}
    ${cgaBarMenusHTML(currentRecord())}
      ${cgaPreflightPillHTML(record)}
      <p class="cga-where">${escapeHTML(panel.querySelector(".session-head h2")?.textContent ?? "Circuit")} · ${moveList.length} ${moveList.length===1?"move":"moves"}</p>`;
    if (!line) { line=document.createElement("p"); line.className="cga-next-line"; }
    line.innerHTML="<span>Next</span>When the clock ends, tap Finish and enter your score";
    moves.after(line);
  }
  let page=panel.querySelector("#cga-lookback");
  if (!lookBack) page?.remove();
  else {
    if (!page) {
      page=document.createElement("div");
      page.id="cga-lookback";
      page.className="cga-lookback";
      panel.prepend(page);
    }
    page.innerHTML=`<div class="cga-lookback-bar"><div><strong>Whole workout</strong><small>View only · ${escapeHTML(structure)}</small></div><button type="button" class="button primary" data-cga-back>Back to clock</button></div>
      <section class="cga-lb-ex"><table><thead><tr><th>#</th><th>Move</th><th>Dose</th></tr></thead><tbody>${moveList.map((move,i)=>
        `<tr class="done"><td>${i+1}</td><td>${escapeHTML(move.name)}</td><td>${escapeHTML(move.dose)}</td></tr>`).join("")}</tbody></table></section>
      ${moveList.map(move=>`<section class="cga-lb-ex"><h3>${escapeHTML(move.name)}</h3><p class="muted">${escapeHTML(move.detail)}</p>${move.brief?`<p class="muted">${escapeHTML(move.brief)}</p>`:""}</section>`).join("")}`;
  }
  cgaPaintEndFlow(panel);
}
function cgaApplyWorkoutFocus(scroll=false) {
  const panel=view.querySelector(".workout-panel");
  document.body.classList.remove("cga-takeover","cga-lookback","cga-circuit","cga-coach-sheet","cga-end-notes","cga-end-summary");
  if (!panel || activeTab()!=="workouts") return;
  const cards=[...panel.querySelectorAll(".set-card")];
  if (!cards.length) { // FURNACE circuits: the clock and the round's moves take over instead.
    if (furnaceProgram) cgaApplyCircuitFocus(panel);
    else cgaPaintEndFlow(panel);
    cgaPaintDensity(panel);
    return;
  }
  const record=currentRecord();
  const sessionKey=keyFor(state.week,state.day);
  if (cgaFocusSession!==sessionKey) {
    cgaFullWorkout=false;
    cgaPreviewExpanded=true;
    cgaLookBack=false;
    cgaFinishing=false;
    cgaFixKey=null;
    cgaFocusSession=sessionKey;
  }
  const completed=cards.filter(card=>card.classList.contains("recorded"));
  const remaining=cards.filter(card=>!card.classList.contains("recorded"));
  // Unfinished movements (master mandate §4/§11): the finish section says
  // what is not logged; finishing early never marks those sets done.
  const unfinishedLine=panel.querySelector("#cga-unfinished");
  if (unfinishedLine) {
    const skippedCount=completed.filter(card=>card.classList.contains("cga-skipped")).length;
    const openCount=remaining.length;
    const parts=[openCount ? `${openCount} ${openCount===1?"set":"sets"} not logged` : "", skippedCount ? `${skippedCount} skipped` : ""].filter(Boolean);
    unfinishedLine.hidden=!parts.length || (!record.finished && !completed.length);
    unfinishedLine.textContent=parts.length ? (record.finished ? `Finished with ${parts.join(" and ")} — kept as not done.` : `Finishing now leaves ${parts.join(" and ")}. They stay unlogged, never counted as done.`) : "";
  }
  const cursorKey="cga-workout-cursor:"+ (typeof journalAccount!=="undefined"?journalAccount:"local")+":"+ (typeof programMeta!=="undefined"?programMeta.program:"default")+":"+sessionKey;
  let storedCursor=null;
  try { if (!previewActive()) storedCursor=localStorage.getItem(cursorKey); } catch {}
  const fixCard=cgaFixKey ? cards.find(card=>flowCardKey(card)===cgaFixKey) : null;
  if (cgaFixKey && !fixCard) cgaFixKey=null;
  const next=fixCard ?? remaining.find(card=>flowCardKey(card)===flowNextKey)
    ?? remaining.find(card=>flowCardKey(card)===storedCursor)
    ?? remaining[0];
  const active=!record.finished && !!(record.workoutStartedAt || completed.length || sessionStatus(record)==="In progress");
  const paused=!record.finished && !record.workoutStartedAt && record.workoutElapsedMs != null;
  panel.classList.toggle("cga-preview",!active && !paused && !record.finished);
  cgaPaintPreview(panel);
  const focus=active && !paused && !cgaFullWorkout && !cgaLookBack && !cgaFinishing && !cgaEndStage && !!next;
  const lookBack=active && cgaLookBack;
  const previousFocusCard=document.activeElement?.closest('.set-card');
  panel.classList.add("cga-flow");
  panel.classList.toggle("cga-focus",focus);
  panel.classList.toggle("cga-active",active);
  // Card takeover: while focused, the current set fills the screen and the rest of the page is hidden.
  document.body.classList.toggle("cga-takeover",focus);
  document.body.classList.toggle("cga-lookback",lookBack);
  cgaPaintWorkBar(panel,cards,completed,next,focus,active);
  cgaPaintDensity(panel);
  cgaPaintLookBack(panel,cards,record,next,lookBack);
  let toolbar=panel.querySelector("#cga-workout-flow");
  if (!toolbar) {
    toolbar=document.createElement("div");
    toolbar.id="cga-workout-flow";
    toolbar.className="cga-workout-flow";
    toolbar.innerHTML='<div><strong data-cga-progress></strong><small data-cga-movement></small></div><button class="button" type="button" data-cga-full aria-pressed="false">Full workout</button><p data-cga-fatigue role="status" hidden></p>';
    panel.querySelector(".exercise")?.before(toolbar);
  }
  toolbar.querySelector("[data-cga-progress]").textContent=completed.length+" / "+cards.length+" sets completed";
  const toggle=toolbar.querySelector("[data-cga-full]");
  toggle.textContent=focus?"Full workout / edit sets":active?"Focus mode":"Full workout";
  toggle.setAttribute("aria-pressed",String(!focus));
  toggle.disabled=!active || !next;
  const nextExercise=next?cgaCardExercise(next):null;
  toolbar.querySelector("[data-cga-movement]").textContent=nextExercise?"Up next: "+nextExercise.name: "All sets complete";
  const rows=cards.map(card=>{
    const row=record.sets?.[card.dataset.rowLogKey]?.[card.dataset.rowSet];
    const ex=cgaCardExercise(card);
    return {done:!!row?.done && !row.skipped && card.classList.contains("recorded"),movement:card.dataset.rowExercise,rpe:row?.rpe,
      missed:ex?.unit==="reps" && validNumber(row?.value) && validNumber(ex.target) && Number(row.value)<Number(ex.target)};
  });
  const fatigue=cgaFatigueState(record.finished ? [] : rows,cgaFatigueConfig);
  const trend=nextExercise?.unit==="reps" && nextExercise.weighted ? cgaPerformanceTrend(state.sessions,exerciseLogKey(nextExercise),cgaFatigueConfig):null;
  const warning=toolbar.querySelector("[data-cga-fatigue]");
  const warnings=[];
  if (record.occupationalTier>=3) warnings.push("Occupational readiness: reduced effort today; no optional harder-set challenges.");
  warnings.push(...cgaFatigueMessages(fatigue,trend));
  warning.textContent=warnings.join(" ");
  warning.hidden=!warnings.length;
  // The old progress box and Full workout button are gone; the box stays
  // only to carry a safety warning when there is one.
  toolbar.hidden=!warnings.length;
  const practiceRound=next?.closest("[data-cga-practice-round]") ?? null;
  const practiceOpen=card=>{ const row=record.sets?.[card.dataset.rowLogKey]?.[card.dataset.rowSet]; return !row?.done && !row?.skipped; };
  if (practiceRound && focus) practiceRound.open=true;
  document.body.classList.toggle("cga-practice",!!practiceRound && focus);
  for (const card of cards) {
    card.hidden=focus && card!==next && !(practiceRound && practiceOpen(card) && card.closest("[data-cga-practice-round]")===practiceRound);
    card.classList.toggle("up-next",card===next && active);
    // Never overwrite a saved draft, completed set, or user-entered load.
    if (card.classList.contains("recorded")) continue;
    const ex=cgaCardExercise(card);
    const input=card.querySelector('input[data-field="load"]');
    const hint=card.querySelector(".load-hint");
    const index=Number(card.dataset.rowSet);
    if (!input || !hint || !ex || !ex.weighted || ex.unit!=="reps") continue;
    const held=record.sets?.[card.dataset.rowLogKey]?.[card.dataset.rowSet];
    const touched=touchedLoadFields.has(loadTouchKey(ex,index)) || validNumber(held?.load);
    const heroWeight=card.querySelector(".cga-live-weight strong");
    if (heroWeight?.dataset.cgaBaseWeight!==undefined) {
      heroWeight.textContent=heroWeight.dataset.cgaBaseWeight;
      delete heroWeight.dataset.cgaBaseWeight;
    }
    // Restore the original hint/default before recomputing; no compound reductions.
    if (card.dataset.cgaBaseHint!==undefined) {
      hint.textContent=card.dataset.cgaBaseHint;
      if (!touched) input.value=card.dataset.cgaBaseValue??"";
      delete card.dataset.cgaBaseHint; delete card.dataset.cgaBaseValue;
    }
    if (!fatigue.active || ex.conjMe || (ex.conjMain && !ex.cap)) continue;
    const prior=loggedSetRow(record,ex,index);
    const suggestion=nextSetAdvice(ex,index) ?? recommendLift(state.sessions,state.week,state.day,ex);
    const base=prior?.load>0?prior.load:validNumber(suggestion?.weight)?Number(suggestion.weight):!cgaEffortRestricted(ex)&&validNumber(ex.low)?Number(ex.low):!cgaEffortRestricted(ex)&&validNumber(ex.high)?Number(ex.high):NaN;
    const perHand=ex.logKey ? !!ex.perHand : (ex.perHand || perHandLifts.has(ex.id));
    const increment=perHand?2.5:5;
    const floor=!ex.logKey && ["squat","bench","deadlift"].includes(ex.id)?45:increment;
    const reduced=cgaReducedLoad(base,validNumber(suggestion?.weight)?Number(suggestion.weight):NaN,increment,floor,fatigue.reduction);
    card.dataset.cgaBaseHint=hint.textContent;
    card.dataset.cgaBaseValue=input.value;
    hint.textContent=reduced==null?"Fatigue: choose a "+Math.round(fatigue.reduction*100)+"% lighter load":"Fatigue-adjusted: "+reduced+" lb"+(perHand?" per hand":"");
    if (heroWeight) {
      heroWeight.dataset.cgaBaseWeight=heroWeight.textContent;
      heroWeight.textContent=reduced==null?"Choose lighter load":reduced+" lb"+(perHand?" per hand":"");
    }
    if (!touched && reduced!=null) input.value=String(reduced);
  }
  for (const context of panel.querySelectorAll("[data-cga-exercise-context]")) {
    context.hidden=focus && context.dataset.cgaExerciseContext!==next?.dataset.rowExercise;
  }
  for (const section of panel.querySelectorAll(".exercise")) {
    const sectionCards=[...section.querySelectorAll(".set-card")];
    if (!sectionCards.length) continue;
    section.hidden=focus && !section.contains(next);
    for (const round of section.querySelectorAll(".round")) {
      round.hidden=focus && !round.contains(next);
      if (focus && round.contains(next)) round.open=true;
    }
    for (const drill of section.querySelectorAll(".drill")) drill.hidden=focus && !drill.contains(next) &&
      !(practiceRound && drill.closest("[data-cga-practice-round]")===practiceRound && [...drill.querySelectorAll(".set-card")].some(practiceOpen));
  }
  if (!next || record.finished) {
    try { if (!previewActive()) localStorage.removeItem(cursorKey); } catch {}
  }
  if (next && active && !fixCard) {
    flowNextKey=flowCardKey(next);
    try { if (!previewActive()) localStorage.setItem(cursorKey,flowNextKey); } catch {}
    if (focus) {
      const round=next.closest(".round");
      if (round) round.open=true;
    }
    if (focus && typeof cgaAnnounceCard==="function" && cgaAnnouncedKey!==flowNextKey && !(activeRest && !activeRest.finished)) {
      cgaAnnouncedKey=flowNextKey; cgaAnnounceCard(next);
    } else if (focus) cgaAnnouncedKey=flowNextKey;
    if (focus && previousFocusCard && previousFocusCard!==next) {
      next.querySelector("[data-next-set]")?.focus({preventScroll:true});
    }
    if (scroll && focus && typeof next.scrollIntoView==="function") {
      // Show the whole one-exercise screen: the workout bar, then the card.
      const top=panel.querySelector("#cga-work-bar:not([hidden])");
      const fits=top && typeof window.innerHeight==="number" && next.getBoundingClientRect().bottom-top.getBoundingClientRect().top<=window.innerHeight;
      // Mobile uses a separate scrolling exercise region above the timer.
      // Scroll that region rather than the fixed header when advancing.
      (window.innerWidth<=600 ? next : fits ? top : next).scrollIntoView({block:"start",behavior:"instant"});

    }
  }
  cgaPaintEndFlow(panel);
}

// Tempo Bar tool (REC-TUT-001): exercises carrying a prescribed tempo get a
// live LOWER/HOLD/LIFT bar on each set card. Log set writes the accumulated
// time under tension (tutSeconds, additive journal field) and the completed
// reps into the set row, then runs the standard Done flow — load/RPE prompts,
// rest timer and advance behave exactly as every other template.
function mountTempoBars() {
  if (typeof CGATempoBar === "undefined") return;
  for (const el of view.querySelectorAll("[data-tempo-bar]:not([data-mounted])")) {
    el.dataset.mounted = "1";
    const card = el.closest(".set-card");
    CGATempoBar.mount(el, {
      tempo: el.dataset.tempo,
      targetReps: Number(el.dataset.targetReps) || 8,
      onLogSet: state => {
        const record = mutateCurrent();
        const row = (record.sets[el.dataset.logKey] ??= {})[el.dataset.setIndex] ??= {};
        row.tutSeconds = Math.round(state.tutMs / 1000);
        const valueInput = card?.querySelector('input[data-field="value"]');
        if (valueInput && valueInput.value === "" && state.repsCompleted > 0 &&
            !el.dataset.tempo.startsWith("0-0-0")) valueInput.value = state.repsCompleted;
        if (valueInput && valueInput.value === "" && el.dataset.tempo === "0-0-0")
          valueInput.value = row.tutSeconds;
        persist();
        const done = card?.querySelector("[data-next-set]");
        if (done) advanceSet(done);
      }
    });
  }
}
function render() {
  if (typeof cgaCloseVoiceReview === "function") cgaCloseVoiceReview();
  // A full re-render replaces #view; dismiss any open info or workout-settings
  // modal cleanly (the normal X / Got it / backdrop path never calls render()).
  if (openInfoTip) cgaCloseInfoTip({ restoreFocus: false });
  if (cgaSettingsOpen) {
    const settingsDialog=document.getElementById("cga-settings-modal");
    if (settingsDialog) cgaModalClose(settingsDialog, { restoreFocus: false });
  }
  const tab = activeTab();
  const viewedCycle = cgaCycleOf(state.week);
  const count = completed().filter(([key])=>cgaCycleOf(Number(key.split("-")[0]))===viewedCycle &&
    (furnaceProgram || (!key.endsWith("-3") && !(rpeProgram && key.endsWith("-4"))))).length;
  const heroTotal = CGA_CYCLE_WEEKS * (furnaceProgram ? days.length : 3);
  document.querySelector("#hero-count").innerHTML = `${count}<span> / ${heroTotal}</span>`;
  const blockProgress = document.querySelector("#block-progress");
  blockProgress.max = heroTotal;
  blockProgress.value = count;
  document.querySelectorAll("[data-tab]").forEach(link=>{
    if (link.dataset.tab===(tab==="achievements" ? "progress" : tab)) link.setAttribute("aria-current","page");
    else link.removeAttribute("aria-current");
  });
  const focusedField = document.activeElement?.matches?.("#view input[data-field]") ? document.activeElement : null;
  const focusedKey = focusedField ? [focusedField.dataset.exercise,focusedField.dataset.set,focusedField.dataset.field] : null;
  const previousDialog=view.querySelector("#cga-preflight");
  let preflightFocus=null;
  if (previousDialog) {
    const focused=document.activeElement;
    const details=previousDialog.querySelector(".cga-preflight-details");
    if (details && cgaPreflightDraft) cgaPreflightDraft.detailed=details.open;
    // Keep a tapped detailed control focused when the options rerender.
    const selector=focused?.closest?.("#cga-preflight")===previousDialog && focused.tagName==="BUTTON"
      ? "button"+[...focused.attributes].filter(attr=>attr.name.startsWith("data-")).map(attr=>`[${attr.name}="${CSS.escape(attr.value)}"]`).join("") : null;
    preflightFocus={scroll:(previousDialog.querySelector(".cga-modal-body") ?? previousDialog).scrollTop,selector,returnFocus:cgaModalState.get(previousDialog)?.returnFocus ?? null};
    cgaModalClose(previousDialog,{restoreFocus:false});
  }
  const previousPhases = view.querySelector("#training-phases");
  const previousRounds = new Map([...view.querySelectorAll("[data-round]")].map(round=>[round.dataset.round,round.open]));
  view.innerHTML = tab==="about" && typeof renderAboutYou === "function" ? renderAboutYou() : tab==="trainer" ? renderTrainer() : tab==="achievements" && typeof renderAchievements === "function" ? renderAchievements() : tab==="progress" ? renderProgress() : tab==="conditioning" ? renderConditioning() : tab==="swaps" ? renderSwaps() : renderSession() + cgaPreflightHTML();
  if (tab!=="workouts" || (cgaPreflightDraft && !view.querySelector("#cga-preflight"))) { cgaPreflightDraft=null; rpeCheckinDraft=null; }
  const phasesPanel = view.querySelector("#training-phases");
  if (phasesPanel && previousPhases?.open) phasesPanel.open = true;
  for (const round of view.querySelectorAll("[data-round]")) {
    if (previousRounds.has(round.dataset.round)) round.open = previousRounds.get(round.dataset.round);
  }
  if (focusedKey && !focusedField.isConnected) {
    view.querySelector(`input[data-exercise="${CSS.escape(focusedKey[0])}"][data-set="${focusedKey[1]}"][data-field="${focusedKey[2]}"]`)?.focus({preventScroll:true});
  }
  mountTempoBars();
  updateTimer();
  syncWorkoutClock();
  syncCircuitClock();
  cgaApplyWorkoutFocus(cgaResumePending);
  cgaMountTimerDock();
  cgaResumePending=false;
  cgaMountPreflight(preflightFocus);
  if (cgaSettingsOpen) {
    if (tab==="workouts" && document.getElementById("cga-settings-modal"))
      cgaOpenSettingsModal(view.querySelector("#cga-work-bar [data-cga-settings]"));
    else cgaSettingsOpen=false;
  }
  // Self-heal the modal scroll lock after any re-render. A future feature
  // that renders under an open modal must not freeze the page.
  cgaModalPruneOpen();
  cgaModalUnlockScroll();
}
// The journal must start even if the view fails to boot. A render error
// must not turn an otherwise successful journal sync into a sync error.
function cgaFreshReloadURL() {
  // Cache-busting reload: a plain "/" reload can be served the same
  // shell and asset mix that just failed (owner report Dec 21 2026,
  // RPE member: "I hit the reload button and it isn't working").
  // The fresh query forces a new shell fetch, and the shell's
  // versioned script tags then pull matching assets.
  return window.location.pathname + "?fresh=" + Date.now() + window.location.hash;
}
function renderWorkoutView() {
  try {
    render();
    return true;
  } catch (error) {
    console.error("CGA could not render the workout view.", error);
    // Recovery render: a stale or malformed landing position (week/day
    // or record shape from an older cache) must not blank the workout.
    // Re-land on the first unfinished slot and render once more before
    // giving up to the fallback panel. Journal data is never touched.
    try {
      applyLanding();
      render();
      notify("Workout recovered — your log is unchanged.");
      return true;
    } catch (recoveryError) {
      console.error("CGA recovery render also failed.", recoveryError);
    }
    // Keep the last usable view, if any. The initial shell has its own
    // reload link so it is never an empty screen, even without JavaScript.
    const fallback = view.querySelector("[data-workout-loading]");
    if (fallback) {
      fallback.querySelector("strong").textContent = "Workout didn’t load.";
      const link = fallback.querySelector("a");
      if (link) {
        link.href = cgaFreshReloadURL();
        link.textContent = "reload the workout";
        link.setAttribute("data-cga-fresh-reload", "");
      }
    }
    return false;
  }
}
// The fallback reload always goes through the cache-busting URL, even
// if the href was written before this handler loaded.
document.addEventListener("click", event => {
  const link = event.target.closest?.("[data-cga-fresh-reload]");
  if (!link) return;
  event.preventDefault();
  window.location.replace(cgaFreshReloadURL());
});
function mutateCurrent() {
  const key = keyFor(state.week,state.day);
  const record = state.sessions[key] ??= {sets:{},note:"",volumeVersion:3};
  record.sets ??= {}; // Only initialize missing sets when the member explicitly edits this record.
  // Save the plan's planned exercise choices for every program before the
  // first journal mutation (and at Start, which mutates before it marks the
  // workout started). Existing started/finished records and logged sets are
  // never restamped, and the member's own saved swaps always win.
  if (!record.finished && !record.workoutStartedAt && !Object.keys(record.sets ?? {}).length)
    stampPlannedExerciseDefaults(getSession(state.week,state.day,record),record);
  if (!legacyUnload(state.week,record) && !Object.keys(record.sets).length && !record.finished) record.volumeVersion ??= 3;
  // 8-week cycles (2026-12-13): a day first touched under the cycle plan is
  // stamped, so it keeps the cycle plan; older started days keep theirs.
  if (!record.finished && !record.workoutStartedAt && !record.circuitStartedAt && !Object.keys(record.sets ?? {}).length) record.cycleVersion ??= 1;
  return record;
}
// Planned duration for the REC-TIMER-002 cap, read from the current
// workout template standard: FURNACE tier clock, else an estimate
// from the authored session (sets x work+rest, plus warm-up).
function currentPlannedEstimateMin(record) {
  const fromRecord = plannedWorkoutMinutes(record);
  if (record?.workoutPlannedMin > 0 || record?.timeBudget > 0 ||
      record?.day5Option?.minutes > 0) return fromRecord;
  try {
    const session = getSession(state.week,state.day,record);
    if (session?.furnaceCircuit?.minutes > 0) return session.furnaceCircuit.minutes;
    let minutes = 5;
    for (const exercise of session?.exercises ?? []) {
      const sets = Number(exercise.sets) || 0;
      const rest = restRecommendation(exercise)?.seconds ?? 90;
      minutes += sets * (45 + rest) / 60 + 0.75;
    }
    if (minutes > 5) return minutes;
  } catch { /* estimate unavailable — default planned duration stands */ }
  return fromRecord;
}
function syncWorkoutClock() {
  clearInterval(workoutTick);
  const display = document.querySelector("#workout-clock");
  if (!display) return;
  const record = currentRecord();
  const update = () => {
    // REC-TIMER-002 live cap: stop and reset at planned + 60 grace.
    if (autoStopWorkout(record)) {
      clearInterval(workoutTick);
      persist();
      render();
      notify(`Workout auto-stopped at ${elapsedText(record)} — longer than a normal session. Logged sets are saved.`);
      return;
    }
    display.textContent = elapsedText(record);
  };
  update();
  if (record.workoutStartedAt) workoutTick = setInterval(update,250);
}
// This app never plays sound (v26, Jason's standing rule for every
// future build): the v18 beeps and the v24 media-clip alert are gone,
// along with the Done-tap priming play. Any playback the app made took
// over the phone's sound output and paused the music the trainee was
// listening to — on Done presses and on app switching — so the app
// simply never creates or plays a clip. The rest timer's alert at zero
// is the red banner, exactly as it has always looked: visual only.

globalThis.cgaPaintDockSetTimer=()=>{
  cgaPaintModalTimers();
  const banner=view.querySelector(".workout-clock:not(.circuit-timer)");
  if(!banner||activeRest?.session===keyFor(state.week,state.day))return;
  const box=view.querySelector(".set-card.up-next .cga-set-timer")||view.querySelector(".set-card:not([hidden]) .cga-set-timer.running,.set-card:not([hidden]) .cga-set-timer.preparing");
  const output=box?.querySelector("output");
  if(!output)return;
  banner.querySelector("#rest-label").textContent="Set timer";
  banner.querySelector("#timer").textContent=output.textContent;
  cgaPaintModalTimers();
};
function cgaPaintDockSetTimer(){globalThis.cgaPaintDockSetTimer();}
let cgaDockObserver=null;
function cgaDockViewport() {
  const vv=window.visualViewport;
  const height=Math.max(160,Math.round(vv?.height??window.innerHeight));
  const bottom=Math.max(0,Math.round(window.innerHeight-(vv?.height??window.innerHeight)-(vv?.offsetTop??0)));
  document.documentElement.style.setProperty("--cga-dock-viewport",height+"px");
  document.documentElement.style.setProperty("--cga-dock-keyboard-bottom",bottom+"px");
  const keyboardOpen=bottom>80, wasOpen=document.body.classList.contains("cga-dock-keyboard");
  document.body.classList.toggle("cga-dock-keyboard",keyboardOpen);
  if(keyboardOpen&&!wasOpen){
    const focused=document.activeElement;
    if(focused&&focused.matches?.(".set-card input"))
      setTimeout(()=>focused.scrollIntoView({block:"center",behavior:"instant"}),60);
  }
}
function cgaMountTimerDock() {
  cgaDockViewport();
  const dock=view.querySelector(".workout-clock");
  cgaDockObserver?.disconnect();
  const measure=()=>{
    document.documentElement.style.setProperty("--cga-dock-reserve",Math.ceil(dock?.getBoundingClientRect().height??0)+20+"px");
  };
  measure();
  if(dock&&typeof ResizeObserver==="function"){
    cgaDockObserver=new ResizeObserver(measure);cgaDockObserver.observe(dock);
  }
}
window.visualViewport?.addEventListener("resize",cgaDockViewport);
window.visualViewport?.addEventListener("scroll",cgaDockViewport);
window.addEventListener("resize",cgaDockViewport);
function cgaRestCacheKey() {
  return cgaRestClock.scopeKey(journalAccount,programMeta.program,{preview:previewActive()});
}
function cgaRestLabel(timer) {
  const card=[...view.querySelectorAll("[data-rest-key]")].find(c=>c.dataset.restKey===timer?.key);
  return card?.dataset.restLabel || (activeRest?.key===timer?.key?activeRest?.label:null) || "Previous set";
}
function cgaEnsureRestScope() {
  const key=cgaRestCacheKey(), token=previewActive()?"preview:"+programMeta.program:key;
  if(token!==cgaRestScopeToken){
    activeRest=undefined; clearInterval(timerTick); timerTick=undefined;
    cgaRestScopeToken=token; cgaRestHydrated=false;cgaRestSignature="";
  }
  if(cgaRestHydrated)return;
  // Training-context hold (#264): the in-memory journal may belong to a
  // different account/program. Never restore against it — restore would
  // delete a valid saved rest that simply is not in that journal. The
  // saved record stays untouched under its own account+program key
  // until the member returns to that context.
  if(typeof journalContextHeld!=="undefined"&&journalContextHeld)return;
  if(previewActive()||!key){cgaRestHydrated=true;return;}
  if(!journalReady && journalCache.base?.program!==programMeta.program && journalCache.state?.program!==programMeta.program)return;
  cgaRestHydrated=true;
  const timer=cgaRestClock.restore(key,state.sessions,Date.now(),null,{preview:false});
  if(timer){
    activeRest={...timer,label:cgaRestLabel(timer),finished:timer.status==="finished"};
    if(activeRest.finished)restedSets.add(activeRest.key);
    cgaRestTicker();
  }
}
function cgaRestTicker() {
  if(activeRest?.status==="running"){if(timerTick==null)timerTick=setInterval(updateTimer,250);}
  else{clearInterval(timerTick);timerTick=undefined;}
}
function cgaRestCacheSignature(now=Date.now()){
  return activeRest ? [activeRest.key,activeRest.status,activeRest.prescribedMs,
    Math.ceil(cgaRestClock.remaining(activeRest,now)/1000),activeRest.pauseReason].join("|"):"none";
}
function cgaSaveRest(force=false,now=Date.now()) {
  const key=cgaRestCacheKey();
  if(previewActive()||!key||key!==cgaRestScopeToken||!cgaRestHydrated)return;
  const signature=cgaRestCacheSignature(now);
  if(force||signature!==cgaRestSignature){
    if(cgaRestClock.save(key,activeRest,null,{preview:false}))cgaRestSignature=signature;
  }
}
function cgaAcceptRest(result,force=false) {
  if(!result?.timer)return;
  const label=cgaRestLabel(result.timer);
  activeRest={...result.timer,label,finished:result.timer.status==="finished"};
  if(result.expiredNow)restedSets.add(activeRest.key);
  cgaSaveRest(force||result.expiredNow);
  cgaRestTicker();
  if(result.expiredNow && activeRest.session===keyFor(state.week,state.day) && typeof cgaRestCue==="function")
    cgaRestCue("end",0,view.querySelector(".set-card.up-next .cga-active-exercise-title")?.textContent?.replace(/^Exercise [A-Z]: /,"").trim());
}
function cgaRestWorkoutAction(action,now=Date.now()) {
  cgaEnsureRestScope();
  if(activeRest?.session===keyFor(state.week,state.day))
    cgaAcceptRest(cgaRestClock.mutate(activeRest,action,now,"workout"),true);
}
function cgaRestAction(action,value) {
  if(activeRest?.session!==keyFor(state.week,state.day))return;
  if(action==="resume"&&workoutPaused(currentRecord()))return;
  cgaAcceptRest(cgaRestClock.mutate(activeRest,action,Date.now(),value),true);
  updateTimer();
}
function cgaRestReconcile() {
  if(!activeRest)return;
  // While the journal is not loaded, or a Training-context hold is in
  // force, state.sessions cannot prove this rest's set is gone: a
  // missing/finished-looking record may be another context's journal.
  // Keep the running rest and its saved record exactly where they are;
  // reconciliation resumes once the correct journal is authoritative.
  if(!journalReady||(typeof journalContextHeld!=="undefined"&&journalContextHeld))return;
  const record=state.sessions[activeRest.session];
  const tail=activeRest.key.slice(activeRest.session.length+1),cut=tail.lastIndexOf(":");
  const logKey=tail.slice(0,cut), index=tail.slice(cut+1);
  const rows=record?.sets&&Object.hasOwn(record.sets,logKey)?record.sets[logKey]:null;
  const row=rows&&Object.hasOwn(rows,index)?rows[index]:null;
  // Persisted rest restore already requires a completed row (persistent-rest.js).
  // A live rest may be started directly from a card before a journal row exists
  // (the legacy startSetRest contract), so stop only when the record is gone or a
  // present row is explicitly undone/skipped or the workout is finished.
  if(!record||record.finished||(row&&row.done!==true)||row?.skipped===true){stopRest();return;}
  if(workoutPaused(record)&&activeRest.status==="running"){
    const pausedAt=Math.min(Date.now(),Math.max(activeRest.updatedAt,record.workoutPausedAt));
    cgaAcceptRest(cgaRestClock.mutate(activeRest,"pause",pausedAt,"workout"),true);
  }
}
function updateTimer() {
  cgaEnsureRestScope();
  cgaRestReconcile();
  const now = Date.now();
  if(activeRest)cgaAcceptRest(cgaRestClock.tick(activeRest,now));
  const visible = activeRest?.session===keyFor(state.week,state.day) ? activeRest : null;
  const banner = view.querySelector(".workout-clock");
  if (!banner || banner.classList.contains("circuit-timer")) { cgaPaintModalTimers(); return; }
  paintLastSetEffort();
  banner.closest(".workout-panel")?.classList.toggle("cga-rest-active", Boolean(visible));
  const restLabel = banner.querySelector("#rest-label");
  const output = banner.querySelector("#timer");
  const stop = banner.querySelector("#stop-rest");
  const seconds = visible ? Math.ceil(cgaRestClock.remaining(visible,now)/1000) : 0;
  const label = visible ? `${visible.finished ? "Rest complete" : visible.status==="paused"?"Rest paused":"Rest"} · ${cgaRestLabel(visible)}` : "Rest timer";
  if (restLabel.textContent!==label) restLabel.textContent = label;
  output.textContent = clockText(seconds);
  stop.hidden = !visible || visible.finished;
  // The rest chips ride only while a rest is actually running.
  const chips = banner.querySelector("#rest-chips");
  if (chips) chips.hidden = !(visible && !visible.finished);
  const controls=banner.querySelector(".cga-rest-controls");
  if(controls){
    controls.hidden=!visible;
    const toggle=controls.querySelector('[data-rest-action="pause"],[data-rest-action="resume"]');
    if(toggle){
      const paused=visible?.status==="paused";
      toggle.dataset.restAction=paused?"resume":"pause";
      toggle.textContent=paused?"Resume":"Pause";
      toggle.setAttribute("aria-label",paused?"Resume rest":"Pause rest");
      toggle.disabled=!!visible?.finished || (paused&&workoutPaused(currentRecord()));
    }
    for(const button of controls.querySelectorAll('[data-rest-action="adjust"]'))button.disabled=!!visible?.finished;
  }
  const tip = banner.querySelector("#cga-rest-tip");
  if (tip) {
    const showTip = Boolean(visible && !visible.finished && !cgaRestTipHidden);
    if (showTip && tip.dataset.tipKey !== visible.key) {
      tip.dataset.tipKey = visible.key;
      tip.open = false;
      tip.querySelector("[data-cga-rest-tip-text]").innerHTML = escapeHTML(cgaRestTipFor(visible.key)) +
        ' <button type="button" class="cga-rest-tip-hide" data-cga-rest-tip-hide aria-label="Hide rest tips">Hide</button>';
    }
    tip.hidden = !showTip;
  }
  banner.classList.toggle("rest-expired",Boolean(visible?.finished));
  cgaPaintDockSetTimer();
  cgaPaintModalTimers();
  for (const card of view.querySelectorAll("[data-rest-key]")) {
    card.classList.toggle("rest-expired",restedSets.has(card.dataset.restKey));
  }
}
function cgaCloseDockMore(restoreFocus=false) {
  const more=view.querySelector(".cga-dock-more[open]");
  if(!more)return false;
  more.open=false;
  if(restoreFocus)more.querySelector("summary")?.focus({preventScroll:true});
  return true;
}
function stopRest() {
  clearInterval(timerTick);
  timerTick = undefined;
  activeRest = undefined;
  cgaSaveRest(true);
  updateTimer();
}
// Rest chips (first-client survey fix, all programs): while a rest is
// running, the banner carries [30] [60] [90] [Ready →]. A number
// RETARGETS the rest in progress — the countdown becomes that many
// seconds from the tap — and Ready dismisses the rest and returns the
// eye to the green up-next card. Chips touch only the rest in progress:
// the program's prescribed rests and every later set's default rest are
// exactly as authored, and rests are never journaled, so nothing here
// writes to the journal.
function retargetRest(seconds) {
  if (!activeRest || activeRest.finished || activeRest.session!==keyFor(state.week,state.day)) return;
  if (!Number.isFinite(seconds) || seconds<=0) return;
  cgaRestAction("retarget",seconds*1000);
}
function readyRest() {
  if (!activeRest || activeRest.session!==keyFor(state.week,state.day)) return;
  const next = view.querySelector(".set-card.up-next");
  stopRest();
  if (next) next.scrollIntoView({block:"start", behavior:"instant"});
}
function startSetRest(card) {
  const {restKey,restSeconds,restLabel} = card.dataset;
  // A finished rest clears when the next set is logged (v35), even when
  // that set starts no rest of its own; a new rest below replaces it
  // either way. Without this the red banner outlived the last rested
  // set of an exercise until some later set happened to start a rest.
  if (activeRest?.finished && activeRest.key!==restKey) stopRest();
  if (!restKey || (activeRest?.key===restKey && !activeRest.finished)) return;
  cgaEnsureRestScope();
  const timer=cgaRestClock.start(restKey,keyFor(state.week,state.day),Number(restSeconds),Date.now(),activeRest);
  if(!timer)return;
  restedSets.delete(restKey);
  activeRest = {...timer,label:restLabel,finished:timer.status==="finished"};
  cgaRestHydrated=true;
  cgaSaveRest(true);
  updateTimer();
  if (typeof cgaRestCue==="function") setTimeout(()=>{
    if(activeRest?.key===restKey&&activeRest.status==="running")cgaRestCue("start",Number(restSeconds),view.querySelector(".set-card.up-next .cga-active-exercise-title")?.textContent?.replace(/^Exercise [A-Z]: /,"").trim());
  },50);
}
// Keep the screen awake while the app is open (v26, framework-wide):
// a workout runs with the phone propped nearby between sets, and a
// screen that locks mid-session helps no one. Best-effort by design —
// the lock is requested on load, re-acquired whenever the app returns
// to the foreground (the browser drops it when the page hides), and
// retried on the next tap where a browser demands a user gesture
// first. Browsers without the Wake Lock API simply never grant it;
// nothing here may ever throw into the workout flow.
let screenWakeLock = null;
async function holdScreenAwake() {
  try {
    if (!("wakeLock" in navigator) || document.visibilityState !== "visible") return;
    screenWakeLock = await navigator.wakeLock.request("screen");
    screenWakeLock.addEventListener?.("release", () => { screenWakeLock = null; });
  } catch { /* best-effort only */ }
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") holdScreenAwake();
  else stampWorkoutActivity();
  updateTimer();
  cgaSaveRest(true);
});
window.addEventListener("pagehide", stampWorkoutActivity);
window.addEventListener("pagehide",()=>{updateTimer();cgaSaveRest(true);});
window.addEventListener("storage",event=>{
  if(previewActive()||event.key!==cgaRestCacheKey()||!cgaRestHydrated)return;
  let timer=null;
  try{timer=cgaRestClock.tick(cgaRestClock.validated(JSON.parse(event.newValue??"null"))).timer;}catch{}
  activeRest=timer?{...timer,label:cgaRestLabel(timer),finished:timer.status==="finished"}:undefined;
  cgaRestSignature=cgaRestCacheSignature();
  cgaRestTicker();updateTimer();
});
// Leaving the app mid-workout stamps the last activity (cache only, no
// sync) so a stale restore can freeze the clock at the moment the
// trainee actually left instead of counting the whole absence.
function stampWorkoutActivity() {
  const record = currentRecord();
  if (record?.workoutStartedAt) {
    record.workoutLastActiveAt = Date.now();
    saveJournalCache();
  }
}
document.addEventListener("pointerdown", () => {
  if (!screenWakeLock) holdScreenAwake();
}, true);
holdScreenAwake();
function exportCSV() {
  const rows = [["Week","Day","Exercise","Set","Load (lb)","Actual","Unit","RPE","Finished","Duration (min)","Notes"]];
  for (const [key,entry] of completed()) {
    const [week,day] = key.split("-").map(Number);
    let first = true;
    for (const exercise of journalExercises(week,day,entry).flatMap(item => [item,...performedSwapChoices(item)])) {
      for (const [index,row] of Object.entries(entry.sets[exerciseLogKey(exercise)] ?? {})) {
        if (!setRecorded(exercise,row)) continue;
        rows.push([week+1,days[day].when,exercise.name,Number(index)+1,row.load,displayResult(exercise,row.value),exercise.unit,row.rpe,entry.finished,durationMinutes(entry),first ? entry.note : ""]);
        first = false;
      }
    }
    if (first && (entry.note || entry.duration || entry.finished)) rows.push([week+1,days[day].when,"","","","","","",entry.finished,durationMinutes(entry),entry.note]);
  }
  for (const [date,entry] of Object.entries(state.conditioning ?? {}).sort()) {
    if (!entry.finished) continue;
    const distance = entry.miles ? ` · ${entry.miles} mi` : "";
    rows.push([Number(entry.week)+1,date,`Conditioning · ${entry.activity}${distance}`,1,"",entry.minutes,"min",entry.rpe,entry.finished,entry.minutes,entry.note]);
  }
  if (rows.length===1) return notify("Finish a workout before exporting your journal.");
  const csv = rows.map(row=>row.map(value=>{
    const cell = String(value ?? "");
    const safe = /^[\s]*[=+@-]/.test(cell) ? "'"+cell : cell;
    return '"'+safe.replaceAll('"','""')+'"';
  }).join(",")).join("\r\n");
  const url = URL.createObjectURL(new Blob(["\ufeff",csv],{type:"text/csv;charset=utf-8"}));
  const link = document.createElement("a");
  link.href = url;
  link.download = "triphasic-journal.csv";
  link.click();
  setTimeout(()=>URL.revokeObjectURL(url),10000);
}
function writeSetField(record,field) {
  const {exercise,set,field:property} = field.dataset;
  record.sets[exercise] ??= {};
  const row = record.sets[exercise][set] ??= {};
  const value = exercise==="broad-jump" && property==="value" && field.value!=="" ?
    Number((Number(field.value)*12).toFixed(2)) : field.value;
  if (row[property]!==value) row.done = false;
  row[property] = value;
  if (value !== "") delete row.skipped;
  return row;
}
// Furnace score entry: rounds / reps land as their own fields; the
// for-time finish time is two inputs (minutes + seconds) combined
// into scoreSeconds. Clearing a field clears its stamp.
function writeScoreField(record,field) {
  const kind = field.dataset.score;
  const value = field.value.trim() === "" ? null : Number(field.value);
  if (kind === "rounds") {
    if (value === null) delete record.scoreRounds;
    else record.scoreRounds = value;
  } else if (kind === "reps") {
    if (value === null) delete record.scoreReps;
    else record.scoreReps = value;
  } else if (kind === "minutes" || kind === "secondsPart") {
    const minutes = view.querySelector('[data-score="minutes"]')?.value ?? "";
    const seconds = view.querySelector('[data-score="secondsPart"]')?.value ?? "";
    if (minutes === "" && seconds === "") delete record.scoreSeconds;
    else record.scoreSeconds = (Number(minutes) || 0)*60 + (Number(seconds) || 0);
  }
}
view.addEventListener("input",event=>{
  const field = event.target;
  if (!field.matches("[data-field],[data-score],#notes,#duration") || currentRecord().finished) return;
  if (field.validity && !field.validity.valid) {
    field.setAttribute("aria-invalid","true");
    if (field.dataset.field==="rpe") paintRpeHint(field);
    return;
  }
  field.removeAttribute("aria-invalid");
  if (field.dataset.field==="load") {
    touchedLoadFields.add(`${keyFor(state.week,state.day)}:${field.dataset.exercise}:${field.dataset.set}`);
  }
  if (field.dataset.field==="rpe") {
    touchedRpeFields.add(`${keyFor(state.week,state.day)}:${field.dataset.exercise}:${field.dataset.set}`);
    delete field.dataset.cgaRpePrefill;
  }
  const record = mutateCurrent();
  if (field.id==="notes") record.note = field.value;
  else if (field.id==="duration") record.duration = field.value;
  else if (field.dataset.score!==undefined) writeScoreField(record,field);
  else writeSetField(record,field);
  const saved = persist();
  if (field.dataset.field==="rpe") { refreshAvgRpe(); paintRpeHint(field); }
  const card = field.closest(".set-card");
  if (card) {
    const session = getSession(state.week,state.day,currentRecord());
    const original = session.exercises.find(item=>item.id===card.dataset.rowExercise);
    const exercise = substitutedExercise(original,card.dataset.rowLogKey);
    const logged = setRecorded(exercise,record.sets[exerciseLogKey(exercise)]?.[card.dataset.rowSet]);
    const confirmed = logged && (record.sets[exerciseLogKey(exercise)][card.dataset.rowSet].done || record.finished);
    card.classList.toggle("recorded",confirmed && saved);
    paintLastSetEffort();
    card.querySelector(".set-status").textContent = saved ? (confirmed ? "Set logged" : logged ? "Draft saved" : "") : "Could not save in this browser.";
    const status = sessionStatus(record);
    view.querySelector("#start-workout").textContent = workoutAction(status);
    const statusLabel = view.querySelector(`[data-day="${state.day}"] .day-status`);
    if (statusLabel) {
      statusLabel.textContent = status;
      statusLabel.closest(".day").dataset.status = status;
    }
    const selectedStatus = view.querySelector(".week-nav-selected-status");
    if (selectedStatus) {
      selectedStatus.textContent = status;
      selectedStatus.dataset.status = status;
    }
  }
});
function advanceSet(button) {
  const card = button.closest(".set-card");
  const fields = [...card.querySelectorAll("input[data-field]")];
  if (currentRecord().finished || !fields.length) return;
  const missing = fields.find(field=>!field.validity.valid || field.value==="");
  const status = card.querySelector(".set-status");
  if (missing) {
    status.textContent = missing.validity.valid ? `Enter ${missing.dataset.field==="rpe" ? "your RPE" :
      missing.dataset.field==="load" ? "the weight" : "your actual result"} first.` : "Check the value for this set.";
    missing.focus();
    return;
  }
  const record = mutateCurrent();
  for (const field of fields) {
    writeSetField(record,field);
    field.removeAttribute("aria-invalid");
  }
  record.sets[card.dataset.rowLogKey][card.dataset.rowSet].done = true;
  delete record.sets[card.dataset.rowLogKey][card.dataset.rowSet].skipped;
  card.classList.remove("cga-skipped");
  const saved = persist();
  refreshAvgRpe();
  scheduleJournalSync(0);
  card.classList.toggle("recorded",saved);
  status.textContent = saved ? "Set logged" : "Set waiting to sync";
  button.focus({preventScroll:true});
  updateNextSet(card);
  if (saved) {
    const timerKey = card.querySelector("[data-set-timer]")?.dataset.setTimer;
    if (timerKey && typeof cgaSetTimerClear==="function") cgaSetTimerClear(timerKey);
    lastSetEffort = {session:keyFor(state.week,state.day),logKey:card.dataset.rowLogKey,set:card.dataset.rowSet};
    paintRpeHint(card.querySelector('input[data-field="rpe"]'),true);
    paintLastSetEffort();
    startSetRest(card);
  }
  if (saved) {
    advanceFlow(card);
    // Last set logged (superset/circuit/timed alike — document order):
    // the session-notes screen takes over. The rest timer has no next
    // set to guard, so it stops; the workout clock keeps running
    // until Finish, exactly as before.
    const panel=view.querySelector(".workout-panel");
    if (panel && cgaEndAllRecorded(panel) && !currentRecord().finished) {
      if (activeRest?.session===keyFor(state.week,state.day)) stopRest();
      cgaOpenEndNotes();
    }
    cgaApplyWorkoutFocus(true);
  }
  if (saved && !furnaceProgram) refreshRpeChallenges();
  // Conjugate: the ME panel — top set so far, the two-miss shutdown
  // line, the Week 8 save-my-best button — is live state, refreshed
  // in place from the record the way the traffic-light flow above
  // refreshes the cards. The shutdown line in particular has to be
  // visible the moment the second miss lands, not at the next render.
  if (saved && conjugateProgram && typeof conjugateMePanelHTML === "function") {
    const panel = card.closest(".exercise")?.querySelector(".conj-me-panel");
    if (panel) {
      const primaryId = (card.dataset.rowLogKey ?? "").split(":")[0];
      const planned = getSession(state.week,state.day,record).exercises
        .find(entry => entry.id === primaryId);
      if (planned?.conjMe) {
        const fresh = conjugateMePanelHTML(substitutedExercise(planned,record.swaps?.[planned.id]),planned);
        if (fresh) {
          const template = document.createElement("template");
          template.innerHTML = fresh;
          panel.replaceWith(template.content.firstElementChild);
        }
      }
    }
  }
}
// The traffic-light advance (survey fix): the completed card turns
// resting-red, the next unlogged set card in the page's sequence —
// straight sets, interleaved superset pairs and contrast rounds alike,
// since the sequence is simply the cards' document order — turns
// up-next-green, opens its round if it sits in one, arrives pre-filled,
// and scrolls into view.
function advanceFlow(card) {
  const cards = [...view.querySelectorAll(".set-card")];
  const at = cards.indexOf(card);
  const next = at >= 0 ? cards.slice(at + 1).find(item => !item.classList.contains("recorded")) ?? null : null;
  flowRestingKey = flowCardKey(card);
  flowNextKey = next ? flowCardKey(next) : null;
  for (const item of cards) {
    item.classList.toggle("resting", item === card);
    item.classList.toggle("up-next", !!next && item === next);
  }
  if (!next) return;
  const round = next.closest(".round");
  if (round) round.open = true;
  prefillNextCard(next);
  next.scrollIntoView({block:"start", behavior:"instant"});
}
// The up-next card arrives pre-filled from its OWN exercise's most
// recent logged set in this session (survey fix — the "too much
// tapping" answer): a superset partner never inherits the other
// exercise's numbers, because the values are read per exercise from
// the record. Only empty, untouched fields are filled, and only when
// the journal holds no value for that row — a prefill is a UI default,
// and what the inputs hold when the set is confirmed is exactly what
// journals, in the journal's existing shape.
function prefillNextCard(next) {
  const exercise=cgaCardExercise(next);
  if(!exercise)return;
  const index = Number(next.dataset.rowSet);
  const prior=exercise.weighted?cgaCompletedPrior(currentRecord(),exercise,index):loggedSetRow(currentRecord(),exercise,index);
  if (!prior) return;
  const touchKey = loadTouchKey(exercise,index);
  const held = currentRecord().sets[exerciseLogKey(exercise)]?.[index] ?? {};
  const loadInput = next.querySelector('input[data-field="load"]');
  if (loadInput && exercise.weighted && validNumber(prior.load) && loadInput.value==="" &&
      !touchedLoadFields.has(touchKey) && !validNumber(held.load)) {
    loadInput.value = nextSetAdvice(exercise,index)?.weight ?? prior.load;
    loadInput.dataset.cgaPrefill = loadInput.value;
  }
  const rpeInput = next.querySelector('input[data-field="rpe"]');
  if (rpeInput && !rpeBodyweightChallengeSource(exercise) && !exercise.challengeOnly && validNumber(prior.rpe) && rpeInput.value==="" &&
      !touchedRpeFields.has(touchKey) && !validNumber(held.rpe)) {
    rpeInput.value = prior.rpe;
    rpeInput.dataset.cgaRpePrefill = String(prior.rpe);
    paintRpeHint(rpeInput);
  }
}
// Done does not re-render the session, so the within-session suggestion for
// the next set of the same exercise is applied to its card in place: the
// target line's load hint is recomputed exactly as a render would compute
// it, and the weight field is prefilled under the same rule a render uses
// (empty and untouched only — a typed value is never overwritten).
function updateNextSet(card) {
  const next = view.querySelector(
    `[data-row-log-key="${CSS.escape(card.dataset.rowLogKey)}"][data-row-set="${Number(card.dataset.rowSet)+1}"]`);
  if (!next) return;
  const exercise=cgaCardExercise(next);
  if(!exercise)return;
  const index=Number(next.dataset.rowSet);
  const within=nextSetAdvice(exercise,index);
  const hint = next.querySelector(".load-hint");
  if (hint) {
    const text = within ? `try ~${within.weight}${within.units} (${within.reason})` :
      loadTarget(exercise,recommendLift(state.sessions,state.week,state.day,exercise));
    hint.textContent = text || "";
  }
  if (!within) return;
  // Refresh the prominent recommendation and its explanation, not just the
  // small hint/input. This is the same within-session advice already used
  // by the logger; manual entries still take precedence in the input.
  const coaching = next.querySelector("[data-cga-weight-guidance]");
  if (coaching && !next.classList.contains("recorded")) {
    coaching.outerHTML = cgaLiveCoachingHTML(exercise,index,within,null,
      `try ~${within.weight}${within.units} (${within.reason})`,within.weight,null);
  }
  const input = next.querySelector('input[data-field="load"]');
  const held = currentRecord().sets?.[exerciseLogKey(exercise)]?.[index];
  if (cgaPrefillable(input, loadTouchKey(exercise,index)) && !validNumber(held?.load)) {
    const changed = input.value !== "" && input.value !== String(within.weight);
    input.value = within.weight;
    input.dataset.cgaPrefill = input.value;
    if (changed) input.closest(".set-card")?.classList.add("cga-load-updated");
  }
}
function selectWorkoutSwap(id,key) {
  const record = mutateCurrent();
  record.swaps ??= {};
  if (key) record.swaps[id] = key;
  else if (getSession(state.week,state.day,record).exercises.some(exercise=>exercise.id===id && exercise.plannedSwap))
    record.swaps[id] = id; // Explicit restore of the original rather than re-applying the planned rotation.
  else delete record.swaps[id];
  persist();
}
// Only a tap on the summary is the member's choice (a panel that renders
// open also fires "toggle", which must not count as one).
view.addEventListener("click",event=>{ const summary=event.target.closest?.("details.rpe-setup>summary"); if (summary) cgaSetupOpen = !summary.parentElement.open; },true);
view.addEventListener("input",event=>{
  if (event.target.matches("[data-preflight-slider]")) cgaPaintPreflightSlider(event.target);
});
view.addEventListener("click",event=>{
  const upcoming = event.target.closest("[data-next-workout]");
  if (upcoming) {
    [state.week,state.day] = upcoming.dataset.nextWorkout.split("-").map(Number);
    persist();
    return;
  }
  // Rest-complete banner (v35): the red banner is a status strip, not a
  // control, and in its finished state it carries no buttons at all —
  // so a tap anywhere on it that is not a button dismisses it, the way
  // Stop rest does mid-rest (owner report, 2026-12-04: the banner sat
  // stuck after a rest ended and taps on it did nothing). The set card
  // keeps its rested tint; only the banner clears.
  if (event.target.closest(".workout-clock") && !event.target.closest("button") &&
      activeRest?.finished && activeRest.session===keyFor(state.week,state.day)) {
    stopRest();
    return;
  }
  const button = event.target.closest("button");
  if (!button || activeTab()==="conditioning") return;
  if (button.hasAttribute("data-cga-dock-more-close")) { cgaCloseDockMore(true); return; }
  if (button.hasAttribute("data-preflight-cancel")) { cgaClosePreflight(); return; }
  if (button.hasAttribute("data-preflight-start") || button.hasAttribute("data-preflight-skip")) {
    cgaCommitPreflight(button.hasAttribute("data-preflight-skip")); return;
  }
  if (button.hasAttribute("data-preflight-tag")) {
    const draft=cgaPreflightDraft, tag=button.dataset.preflightTag;
    if (!draft || draft.score>4 || !cgaPreflightTags.includes(tag)) return;
    if (draft.tags.has(tag)) draft.tags.delete(tag); else draft.tags.add(tag);
    button.setAttribute("aria-pressed",String(draft.tags.has(tag)));
    return;
  }
  if (button.hasAttribute("data-preflight-dismiss")) {
    const stamp=currentRecord().preFlight;
    if (stamp) cgaDismissedPreflights.add(stamp.timestamp);
    button.remove();
    return;
  }
  if (button.hasAttribute("data-cga-voice-set")) {
    const card = button.closest(".set-card");
    const session = keyFor(state.week,state.day);
    const row = () => currentRecord().sets[card.dataset.rowLogKey]?.[card.dataset.rowSet];
    if (currentRecord().finished || row()?.done || row()?.skipped) return;
    cgaOpenVoiceReview(card, inputs => {
      if (activeTab() !== "workouts" || keyFor(state.week,state.day) !== session ||
          currentRecord().finished || row()?.done || row()?.skipped) return;
      const touchKey = session + ":" + card.dataset.rowLogKey + ":" + card.dataset.rowSet;
      for (const {field,input} of inputs) {
        field.value = input.value;
        if (field.dataset.field === "load") touchedLoadFields.add(touchKey);
        if (field.dataset.field === "rpe") {
          touchedRpeFields.add(touchKey);
          delete field.dataset.cgaRpePrefill;
        }
      }
      advanceSet(card.querySelector("[data-next-set]"));
    });
    return;
  }
  if (button.hasAttribute("data-cga-job")) { if (typeof cgaSetJobTier === "function") cgaSetJobTier(Number(button.dataset.cgaJob)); render(); return; }
  if (button.hasAttribute("data-cga-job-change")) { if (typeof cgaSetJobTier === "function") cgaSetJobTier(null); render(); return; }
  if (button.hasAttribute("data-workout-pause")) { cgaPauseToggle(); return; }
  if (button.hasAttribute("data-edit-set")) { const card=button.closest(".set-card"); card?.classList.toggle("editing"); card?.classList.toggle("collapsed",!card.classList.contains("editing")); button.setAttribute("aria-expanded",String(card?.classList.contains("editing"))); return; }
  if (button.id==="reset-workout") {
    const key = keyFor(state.week,state.day);
    if (eraseStrike(key) === "arm") {
      render();
      notify("Tap Reset again to erase this workout — logged sets and time will be cleared.");
      setTimeout(() => { if (!eraseArmed(key)) render(); }, ERASE_ARM_MS + 50);
    } else {
      eraseWorkoutRecord(mutateCurrent());
      if (activeRest?.session===key) stopRest();
      persist();
      if (typeof scheduleJournalSync==="function") scheduleJournalSync(0);
      render();
      notify("Workout erased. Start again when ready.");
    }
    return;
  }
  if (button.hasAttribute("data-restart-day")) {
    const key=keyFor(state.week,state.day);
    if (cgaRestartArmed===key) {
      // Close settings through the component before the reset re-renders,
      // so the dialog cannot be detached while still holding the scroll lock.
      cgaCloseSettingsModal(false);
      cgaRestartDay();
      view.querySelector("#start-workout, [data-circuit-timer='start']")?.focus();
    } else { cgaRestartArmed=key; render(); view.querySelector("[data-restart-day]")?.focus({preventScroll:true}); }
    return;
  }
  if (cgaRestartArmed) cgaRestartArmed=null;
  if (button.hasAttribute("data-cga-rpe")) {
    const card = button.closest(".set-card");
    const input = card?.querySelector('input[data-field="rpe"]');
    if (!input || currentRecord().finished) return;
    input.value = button.dataset.cgaRpe;
    input.dispatchEvent(new Event("input", {bubbles:true}));
    paintRpeHint(input);
    return;
  }
  if (button.hasAttribute("data-cga-rest-tip-hide")) {
    cgaRestTipHidden = true;
    const tip = view.querySelector("#cga-rest-tip");
    if (tip) tip.hidden = true;
    return;
  }
  if (button.hasAttribute("data-cga-coach-action")) { cgaSetCoachAction(button); return; }
  if (button.hasAttribute("data-cga-density")) {
    const density=button.dataset.cgaDensity;
    if (["learn","guided","compact"].includes(density)) {
      cgaWorkoutDensity=density;
      try { if (!previewActive()) localStorage.setItem("cga-workout-density-v1",density); } catch {}
      const panel=button.closest(".workout-panel");
      if (panel) cgaPaintDensity(panel);
    }
    return;
  }
  if (button.hasAttribute("data-cga-preview")) {
    cgaPreviewExpanded=!cgaPreviewExpanded;
    const panel=button.closest(".workout-panel");
    if (panel) cgaPaintPreview(panel);
    return;
  }
  if (button.hasAttribute("data-cga-lookback")) {
    cgaLookBack=true; cgaFixKey=null;
    cgaApplyWorkoutFocus(false);
    window.scrollTo?.(0,0);
    return;
  }
  if (button.hasAttribute("data-cga-back")) {
    cgaLookBack=false;
    cgaApplyWorkoutFocus(false);
    window.scrollTo?.(0,0);
    return;
  }
  if (button.hasAttribute("data-cga-fix")) {
    cgaLookBack=false; cgaFixKey=button.dataset.cgaFix;
    cgaApplyWorkoutFocus(false);
    window.scrollTo?.(0,0);
    return;
  }
  if (button.hasAttribute("data-cga-finish")) {
    cgaSettingsOpen=false;
    cgaOpenEndNotes();
    cgaApplyWorkoutFocus(false);
    return;
  }
  if (button.hasAttribute("data-cga-settings")) {
    if (cgaSettingsOpen) { cgaCloseSettingsModal(true); return; }
    cgaSettingsOpen=true; cgaFinishMenu=false;
    cgaApplyWorkoutFocus(false);
    cgaOpenSettingsModal(view.querySelector("#cga-work-bar [data-cga-settings]") || button);
    return;
  }
  if (button.hasAttribute("data-cga-menu-continue")) {
    cgaFinishMenu=false;
    cgaApplyWorkoutFocus(true);
    return;
  }
  if (button.hasAttribute("data-cga-menu-pause")) {
    cgaFinishMenu=false;
    if (!workoutPaused(currentRecord())) cgaPauseToggle(); else render();
    notify("Workout paused — your sets, place and time are saved. Tap Resume when you're ready.");
    return;
  }
  if (button.hasAttribute("data-cga-menu-finish")) {
    cgaOpenEndNotes();
    cgaApplyWorkoutFocus(false);
    return;
  }
  if (button.hasAttribute("data-cga-end-open")) {
    cgaOpenEndNotes();
    cgaApplyWorkoutFocus(false);
    return;
  }
  if (button.hasAttribute("data-cga-end-back")) { cgaEndBack(); return; }
  if (button.hasAttribute("data-cga-end-close")) { cgaEndClose(); return; }
  if (button.hasAttribute("data-cga-full")) {
    cgaFullWorkout=!cgaFullWorkout;
    cgaApplyWorkoutFocus(!cgaFullWorkout);
    return;
  }
  const {week,day,history,openSwap,useSwap} = button.dataset;
  const {logDate:date,logMonth:month} = button.dataset;
  if (button.dataset.infoTip!==undefined) {
    // The info buttons sit inside set-row labels: keep the tap from
    // activating the label (which would focus the input instead).
    event.preventDefault();
    // Shared modal (Issue #255): open in place without render(), so the
    // exact workout position, logged sets, weights, RPE values and timer
    // are untouched. The fixed header X, body scroll and fixed Got it
    // button all dismiss and return focus to this button.
    const tip = button.dataset.infoTip;
    if (openInfoTip === tip && document.getElementById("cga-info-modal")) cgaCloseInfoTip();
    else cgaOpenInfoTip(tip, button);
  } else if (button.dataset.restAction!==undefined) {
    cgaRestAction(button.dataset.restAction,Number(button.dataset.restDelta));
  } else if (button.dataset.restChip!==undefined) {
    retargetRest(Number(button.dataset.restChip));
  } else if (button.dataset.restStop!==undefined) {
    stopRest();
  } else if (button.dataset.restReady!==undefined) {
    readyRest();
  } else if (button.dataset.swapFold!==undefined) {
    const foldKey = `${keyFor(state.week,state.day)}:${button.dataset.swapFold}`;
    if (openSwapFolds.has(foldKey)) openSwapFolds.delete(foldKey);
    else openSwapFolds.add(foldKey);
    render();
    view.querySelector(`[data-swap-fold="${button.dataset.swapFold}"]`)?.focus({preventScroll:true});
  } else if (!furnaceProgram && button.dataset.rpeChallenge!==undefined) {
    const {challengeId,challengeIndex,rpeChallenge} = button.dataset;
    const index = Number(challengeIndex);
    const choices = rpeChallengeChoices(challengeId,index);
    if (!choices.length || (rpeChallenge && !choices.some(option=>option.logKey===rpeChallenge))) return;
    const key = rpeChallengeKey(challengeId,index);
    if (rpeChallenge) rpeChallengeSelection.set(key,rpeChallenge);
    else rpeChallengeSelection.delete(key);
    render();
    const target = view.querySelector(`[data-row-exercise="${CSS.escape(challengeId)}"][data-row-set="${index}"]`);
    target?.scrollIntoView({block:"center"});
  } else if (button.dataset.inlineSwap!==undefined) {
    if (currentRecord().finished) return;
    const {lift,inlineSwap} = button.dataset;
    selectWorkoutSwap(lift,inlineSwap);
    if (document.body.classList.contains("cga-takeover")) openSwapFolds.delete(`${keyFor(state.week,state.day)}:${lift}`);
    render();
    const selector = inlineSwap ? `[data-inline-swap="${inlineSwap}"]` : `[data-lift="${lift}"]`;
    view.querySelector(selector)?.focus({preventScroll:true});
  } else if (button.dataset.condPlan!==undefined) {
    if (currentRecord().finished) return;
    selectWorkoutSwap("run",button.dataset.condPlan);
    render();
    view.querySelector(`[data-cond-plan="${button.dataset.condPlan}"]`)?.focus({preventScroll:true});
  } else if (button.dataset.rpeCheckin !== undefined) {
    // v5 check-in: tapping a score selects it; tapping it again clears it.
    if (currentRecord().finished) return;
    const draft = rpeDraft();
    if(cgaPreflightDraft)cgaPreflightDraft.detailed=true;
    const field = button.dataset.rpeCheckin;
    const value = Number(button.dataset.value);
    if (["workday", "energy", "soreness"].includes(field)) {
      draft[field] = draft[field] === value ? null : value;
      render();
    }
  } else if (button.dataset.cgaIll !== undefined) {
    // Check-in "neck check" (2026-12-13).
    if (currentRecord().finished) return;
    rpeDraft().illness = ["none", "above", "below"].includes(button.dataset.cgaIll) ? button.dataset.cgaIll : "none";
    render();
  } else if (button.dataset.cgaSleep !== undefined) {
    // Quick sleep choices; tapping the chosen one again clears it.
    if (currentRecord().finished) return;
    const draft = rpeDraft();
    draft.sleep = draft.sleep === button.dataset.cgaSleep ? "" : button.dataset.cgaSleep;
    render();
  } else if (button.dataset.rpeArea !== undefined) {
    // Flagging an area defaults it to sore; the sore/pain follow-up is
    // always one tap away, so the distinction is never left ambiguous.
    if (currentRecord().finished) return;
    const draft = rpeDraft();
    const area = button.dataset.rpeArea;
    if (draft.fatigue[area]) delete draft.fatigue[area];
    else draft.fatigue[area] = "sore";
    render();
  } else if (button.dataset.rpeKind !== undefined) {
    if (currentRecord().finished) return;
    const draft = rpeDraft();
    if (draft.fatigue[button.dataset.area]) draft.fatigue[button.dataset.area] = button.dataset.rpeKind;
    render();
  } else if (button.dataset.rpeDeploy !== undefined) {
    // Deploy: stamp the check-in, the computed score and the computed
    // band (stamped once, never overwritten), the deployed band, the
    // day's plan (fatigue adaptations + why-line), and the same day
    // stamps the picker used to write. The single readiness number is
    // gone from new deploys — the three inputs are the record now.
    if (currentRecord().finished) return;
    const draft = rpeDraft();
    if (!cgaPreflightDraft || !cgaPreflightNeeded(currentRecord()) || draft.workday === null || draft.energy === null || draft.soreness === null || draft.occPending || draft.illness === "below" || cgaPreflightBlocked(currentRecord())) return;
    const session = getSession(state.week, state.day, currentRecord());
    const checkin = {
      workdayRpe: draft.workday, energy: draft.energy, soreness: draft.soreness,
      fatigue: Object.entries(draft.fatigue).map(([area, kind]) => ({ area, kind }))
    };
    if (draft.sleep !== "") checkin.sleepHours = Number(draft.sleep);
    if (draft.illness === "above") checkin.illness = "above";
    const result = rpeCheckinResult(checkin, rpeSettings().experience);
    const record = mutateCurrent();
    record.preFlight=cgaPreflightPayload(cgaPreflightDraft,false);
    record.checkin = checkin;
    record.computedScore = result.score;
    record.computedBand = result.templateBand ?? result.band;
    if(!occupationalCurrent(record))for(const key of ["occupationalTier","occupationalScore","occupationalHold","occupationalCheckin","occupationalDate"])delete record[key];
    record.band = occupationalBand(result.band,record);
    // Readiness Rubric v2 (task 35): stamp the score and its tier as the
    // day's downgrade-only limit, so later level changes cannot go above it.
    const readinessV2 = result.readinessV2;
    if (readinessV2) {
      const { input: readinessInput, version, ...readinessStamp } = readinessV2;
      record.readinessScore = { version, ...readinessStamp };
      if (!record.readinessScore.notice) delete record.readinessScore.notice;
      // FURNACE only: the tier is a downgrade-only level limit (its level is
      // the clock). Strength templates keep their own level; the tier is the
      // overlay readiness.js applies to the day (caps, extras trimmed).
      if (furnaceProgram) Object.assign(record, { occupationalTier: readinessV2.tier, occupationalScore: readinessV2.total, occupationalHold: false, occupationalDate: readinessInput.date });
      cgaReadinessSave(state.week, state.day, readinessInput);
    }
    if (furnaceProgram) {
      // Furnace stamps the circuit and its format instead of an anchor
      // and a block — the deployed session never changes its circuit.
      if (session.furnaceCircuit) {
        record.circuit = session.furnaceCircuit.id;
        record.format = session.furnaceCircuit.format;
      }
    } else if (conjugateProgram) {
      // Conjugate stamps its own closed field set instead of an anchor
      // and a block: the weak-point picks on every deployed day, and
      // on the speed days the wave week and the bests the wave was
      // computed from (the ME outcome stamps land at finish).
      if (typeof conjugateDeployStamps === "function") {
        Object.assign(record, conjugateDeployStamps(state.week, state.day));
      }
    } else {
      record.anchor = session.rpeAnchor;
      if (session.rpeAnchor === "conditioning") record.modality = session.rpeModality;
      record.block = session.rpeBlock;
      record.blockWeek = session.rpeBlockWeek;
    }
    const plan = rpeDeployPlan(state.week, state.day, record);
    if (plan.adaptations.length) record.adaptations = plan.adaptations;
    else delete record.adaptations;
    record.whyLine = plan.whyLine;
    rpeCheckinDraft = null; cgaPreflightDraft=null;
    cgaStartWorkout();
  } else if (button.dataset.rpeFatigueEdit !== undefined) {
    rpeFatigueEditOpen = !rpeFatigueEditOpen;
    if (rpeFatigueEditOpen) {
      rpeFatigueDraft = {};
      for (const flag of currentRecord().checkin?.fatigue ?? []) rpeFatigueDraft[flag.area] = flag.kind;
    } else rpeFatigueDraft = null;
    render();
  } else if (button.dataset.rpeEditArea !== undefined) {
    if (currentRecord().finished) return;
    const saved = currentRecord();
    const area = button.dataset.rpeEditArea;
    const draft = rpeFatigueDraft ?? (rpeFatigueDraft = {});
    if (draft[area]) {
      // Downgrade-only once sets are logged: an area flagged at check-in
      // cannot be unflagged mid-session.
      if ((rpeSetsLogged(saved) || (furnaceProgram && furnaceStarted(saved))) && (saved.checkin?.fatigue ?? []).some(flag => flag.area === area)) {
        notify("Sets are logged — fatigue flagged at check-in can't be taken away now.");
        return;
      }
      delete draft[area];
    } else draft[area] = "sore";
    render();
  } else if (button.dataset.rpeEditKind !== undefined) {
    if (currentRecord().finished) return;
    const saved = currentRecord();
    const area = button.dataset.area;
    const draft = rpeFatigueDraft ?? (rpeFatigueDraft = {});
    const original = (saved.checkin?.fatigue ?? []).find(flag => flag.area === area);
    if ((rpeSetsLogged(saved) || (furnaceProgram && furnaceStarted(saved))) && original?.kind === "pain" && button.dataset.rpeEditKind === "sore") {
      notify("Sets are logged — a pain flag can't soften to sore now.");
      return;
    }
    if (draft[area]) draft[area] = button.dataset.rpeEditKind;
    render();
  } else if (button.dataset.rpeEditDone !== undefined) {
    // Commit the fatigue edit: update the check-in's fatigue list and
    // re-plan the easings. The answers, computed score and computed
    // band stay exactly as recorded.
    if (currentRecord().finished) return;
    const draft = rpeFatigueDraft ?? {};
    const record = mutateCurrent();
    record.checkin = { ...record.checkin,
      fatigue: Object.entries(draft).map(([area, kind]) => ({ area, kind })) };
    const plan = rpeDeployPlan(state.week, state.day, record);
    if (plan.adaptations.length) record.adaptations = plan.adaptations;
    else delete record.adaptations;
    rpeFatigueEditOpen = false;
    rpeFatigueDraft = null;
    persist();
    render();
  } else if (button.dataset.rpeBand!==undefined || button.dataset.cgaRecoveryBand!==undefined) {
    // RPE template: free re-pick before the first logged set; after that
    // the band can only drop, and the drop is journaled as a downgrade.
    if (currentRecord().finished) return;
    const recovery = button.dataset.cgaRecoveryBand;
    const next = recovery ?? button.dataset.rpeBand;
    if (recovery !== undefined && !cgaRecoveryBands(currentRecord()).includes(next)) return;
    const record = mutateCurrent();
    const current = record.band;
    if (["high","mid","low"].includes(next) && next!==current && occupationalBand(next,record)===next) {
      const logged = Object.values(record.sets ?? {}).some(sets =>
        Object.values(sets ?? {}).some(row => row && (validNumber(row?.value) || validNumber(row?.load)))) ||
        (furnaceProgram && furnaceStarted(record));
      const order = {high:3, mid:2, low:1};
      if (logged && order[next]>order[current]) {
        notify("Sets are logged — the band can only drop from here.");
      } else {
        if (logged) record.downgrade = record.downgrade ? `${record.downgrade}>${next}` : `${current}>${next}`;
        record.band = next;
        if (!logged && record.checkin) {
          // A pre-set band change is a fresh deploy of the same check-in:
          // re-plan the fatigue easings against the new band. Once sets
          // are logged the stamped adaptations stand — a mid-session drop
          // changes the band, not the recorded prescription — and the
          // check-in, computed score and computed band are never touched.
          const plan = rpeDeployPlan(state.week, state.day, record);
          if (plan.adaptations.length) record.adaptations = plan.adaptations;
          else delete record.adaptations;
        }
        persist();
      }
    }
    render();
    if (recovery !== undefined) notify("Lighter level applied. Your logged sets and readiness check are kept.");
  } else if (button.dataset.rpeExp!==undefined) {
    const settings = rpeSettings();
    settings.experience = button.dataset.rpeExp;
    rpeSaveSettings(settings);
    render();
  } else if (button.dataset.conjWeak!==undefined) {
    // Conjugate setup: the weak-point pickers (device-local settings).
    const settings = rpeSettings();
    if (settings.weakPoints && button.dataset.conjWeak in settings.weakPoints) {
      settings.weakPoints[button.dataset.conjWeak] = button.dataset.value;
      rpeSaveSettings(settings);
    }
    render();
  } else if (button.dataset.conjMaxkind!==undefined) {
    // Conjugate setup: what the entered best was — a single, or a
    // hard set of 3 or 5 the app converts to an estimated best.
    const settings = rpeSettings();
    if (settings.maxKinds && button.dataset.conjMaxkind in settings.maxKinds) {
      settings.maxKinds[button.dataset.conjMaxkind] = button.dataset.value;
      rpeSaveSettings(settings);
    }
    render();
  } else if (button.dataset.conjResult!==undefined) {
    // Conjugate ME panel: the member calls the top set — clean,
    // grinder or missed. Tapping the same call again clears it, and
    // the finish derives the result from the logged ramp instead.
    if (currentRecord().finished) return;
    const record = mutateCurrent();
    if (record.meResult === button.dataset.conjResult) delete record.meResult;
    else record.meResult = button.dataset.conjResult;
    persist();
    render();
  } else if (button.dataset.conjMaxes!==undefined) {
    // Conjugate Week 8: confirm a tested number as the new best. The
    // module verifies the day and the top set before anything moves.
    if (typeof conjugateConfirmMax === "function" && conjugateConfirmMax(button.dataset.conjMaxes)) {
      notify("New best saved — the next block's speed waves run off it.");
    }
    render();
  } else if (button.dataset.rpeModality!==undefined) {
    // RPE template: the conditioning toggle re-renders the correlated
    // workout for the deployed tier, remembers the choice on the device,
    // and re-stamps the session while it is still unfinished — the
    // modality journaled is the modality trained.
    const settings = rpeSettings();
    settings.conditioningModality = button.dataset.rpeModality;
    rpeSaveSettings(settings);
    if ((state.day===3 || state.day===4) && !currentRecord().finished && currentRecord().band) {
      const record = mutateCurrent();
      record.modality = button.dataset.rpeModality;
      persist();
    }
    render();
  } else if (button.dataset.rpeHealthSetup!==undefined) {
    rpeHealthSetupOpen = !rpeHealthSetupOpen;
    render();
  } else if (button.dataset.rpeHealthSend!==undefined) {
    // RPE template: hand the finished workout to the trainee's
    // "Log RPE Workout" Shortcut, which does the Apple Health write.
    if (previewActive()) {
      notify("Apple Health hand-off is off in the control-room preview.");
      return;
    }
    const session = getSession(state.week,state.day,currentRecord());
    const url = typeof rpeHealthURL === "function" ? rpeHealthURL(session,currentRecord()) : null;
    if (url) window.location.href = url;
    else notify("Apple Health needs a duration — enter the actual duration above, then send again.");
  } else if (button.dataset.avgRpeToggle!==undefined) {
    // The Avg RPE box folds the per-exercise breakdown open and shut
    // (view state only — nothing is journaled).
    avgRpeBreakdownOpen = !avgRpeBreakdownOpen;
    render();
    view.querySelector("[data-avg-rpe-toggle]")?.focus({preventScroll:true});
  } else if (date || month) {
    logDate = date ?? "";
    logMonth = month ?? date.slice(0,7);
    render();
    const selector = date ? `[data-log-date="${date}"]` : ".month-navigation button";
    view.querySelector(selector)?.focus({preventScroll:true});
  } else if (openSwap!==undefined) {
    selectedSwapExercise = openSwap;
    location.hash = "swaps";
  } else if (useSwap!==undefined) {
    if (currentRecord().finished) return notify("Reopen this workout before changing exercises.");
    selectWorkoutSwap(selectedSwapExercise,useSwap);
    returnToSwappedExercise = selectedSwapExercise;
    location.hash = "workouts";
  } else if (week!==undefined) {
    const selector = view.querySelector("#training-phases");
    if (selector) selector.open = false;
    landingTouched = true;
    state.week = Number(week);
    persist();
    render();
    view.querySelector("#training-phases summary")?.focus({preventScroll:true});
  } else if (day!==undefined) {
    landingTouched = true;
    state.day = Number(day);
    persist();
    render();
    view.querySelector(`[data-day="${day}"]`).focus({preventScroll:true});
  } else if (button.id==="start-workout") {
    if(!cgaRecoveryStartAllowed())return;
    if (cgaPreflightNeeded(currentRecord())) cgaOpenPreflight();
    else cgaStartWorkout();
  } else if (button.hasAttribute("data-rpe-start-now")) {
    // New-member shortcut (Issue #169): the visible start action at the top
    // of the first-visit plan setup uses the same existing start flow.
    (view.querySelector("#start-workout") ?? view.querySelector('[data-circuit-timer="start"]'))?.click();
  } else if (button.dataset.circuitTimer!==undefined) {
    // Furnace circuit timer: start / pause / reset, persisted on the
    // record like the workout clock. Visual only — no sound, ever.
    if (currentRecord().finished) return;
    if(button.dataset.circuitTimer==="start"&&!cgaRecoveryStartAllowed())return;
    const record = mutateCurrent();
    if (button.dataset.circuitTimer==="start" && !record.circuitStartedAt) {
      if (typeof cgaPivot !== "undefined" && typeof cgaPivot.captureTransition === "function") cgaPivot.captureTransition(record);
      record.circuitStartedAt = Date.now();
      record.workoutLastActiveAt=record.circuitStartedAt;
    } else if (button.dataset.circuitTimer==="pause" && record.circuitStartedAt) {
      const now=Date.now();
      record.circuitElapsedMs = circuitElapsedMs(record,now);
      delete record.circuitStartedAt;
      record.workoutLastActiveAt=now;
    } else if (button.dataset.circuitTimer==="reset") {
      delete record.circuitStartedAt;
      delete record.circuitElapsedMs;
      if(!record.workoutStartedAt&&!record.workoutPausedAt)delete record.workoutLastActiveAt;
    }
    persist();
    render();
  } else if (button.hasAttribute("data-practice-log")) {
    const round = button.closest("[data-cga-practice-round]");
    const footer = button.closest(".cga-practice-log");
    const rpe = footer.querySelector("[data-practice-rpe]");
    const status = footer.querySelector(".cga-practice-status");
    if (!validNumber(rpe.value) || Number(rpe.value) < 1 || Number(rpe.value) > 10) {
      status.textContent = "Enter the round's RPE (1–10) first.";
      rpe.focus();
      return;
    }
    // Open drills: not yet confirmed and not skipped (a typed draft is open).
    const openCards = [...round.querySelectorAll(".set-card")].filter(card => {
      const row = currentRecord().sets?.[card.dataset.rowLogKey]?.[card.dataset.rowSet];
      return !row?.done && !row?.skipped;
    });
    // A weighted drill needs its weight from the member (0 = bodyweight).
    const noWeight = openCards.map(card => card.querySelector('input[data-field="load"]')).find(input => input && input.value === "");
    if (noWeight) {
      status.textContent = `Enter the weight for ${cgaCardExercise(noWeight.closest(".set-card"))?.name ?? "the weighted drill"} (0 for bodyweight).`;
      noWeight.focus();
      return;
    }
    // Only open drills: a logged or skipped drill keeps what the member chose.
    for (const card of openCards) {
      const ex = cgaCardExercise(card);
      const value = card.querySelector('input[data-field="value"]');
      const load = card.querySelector('input[data-field="load"]');
      const effort = card.querySelector('input[data-field="rpe"]');
      if (value && value.value === "" && validNumber(ex?.target)) { value.value = String(ex.target); value.dispatchEvent(new Event("input",{bubbles:true})); }
      if (effort && effort.value === "") { effort.value = rpe.value; effort.dispatchEvent(new Event("input",{bubbles:true})); }
      advanceSet(card.querySelector("[data-next-set]"));
    }
    const left = openCards.filter(card => !currentRecord().sets?.[card.dataset.rowLogKey]?.[card.dataset.rowSet]?.done).length;
    status.textContent = left ? `${left} drill${left===1?"":"s"} still need a value.` : "Round logged.";
    if (!left) cgaApplyWorkoutFocus(true);
  } else if (button.hasAttribute("data-skip-set") || button.hasAttribute("data-unskip-set")) {
    const card = button.closest(".set-card");
    const record = mutateCurrent();
    const rows = record.sets[card.dataset.rowLogKey] ??= {};
    const row = rows[card.dataset.rowSet] ??= {};
    if (button.hasAttribute("data-skip-set")) {
      // Never done: stats, volume and history read only done sets.
      row.skipped = true; row.done = false;
      lastSetEffort = null;
      if (flowNextKey === flowCardKey(card)) flowNextKey = null;
    } else {
      delete row.skipped;
      cgaFixKey = flowCardKey(card);
    }
    persist();
    scheduleJournalSync(0);
    render();
    // Skipping the final open set completes the workout the same way
    // logging it does: session notes fill the screen.
    if (button.hasAttribute("data-skip-set")) {
      const panel=view.querySelector(".workout-panel");
      if (panel && cgaEndAllRecorded(panel) && !currentRecord().finished) {
        if (activeRest?.session===keyFor(state.week,state.day)) stopRest();
        cgaOpenEndNotes();
        cgaApplyWorkoutFocus(false);
      }
    }
    if (button.hasAttribute("data-unskip-set")) view.querySelector(`[data-row-log-key="${CSS.escape(card.dataset.rowLogKey)}"][data-row-set="${card.dataset.rowSet}"] input[data-field]`)?.focus({preventScroll:true});
  } else if (button.hasAttribute("data-next-set")) {
    const fixing=cgaFixKey && flowCardKey(button.closest(".set-card"))===cgaFixKey;
    advanceSet(button);
    if (fixing && button.closest(".set-card")?.classList.contains("recorded")) { cgaFixKey=null; cgaApplyWorkoutFocus(true); }
  }
  else if (button.id==="stop-rest") {
    stopRest();
    view.querySelector(".workout-clock").focus({preventScroll:true});
  }
  else if (history) {
    landingTouched = true;
    [state.week,state.day] = history.split("-").map(Number);
    persist();
    location.hash = "workouts";
  } else if (button.id==="import-journal") importLegacyJournal();
  else if (button.id==="export") exportCSV();
  else if (button.id==="finish") {
    const sendToHealth = view.querySelector("#send-apple-health")?.checked;
    const invalid = view.querySelector("[aria-invalid=true]");
    if (invalid) {
      if (invalid.closest("details")) invalid.closest("details").open = true;
      invalid.reportValidity();
      return;
    }
    // A repeated tap on Finish (the button becomes Reopen) must not undo the finish.
    if (currentRecord().finished && Date.now()-cgaFinishedAt<1200) return;
    const finishKey = keyFor(state.week,state.day);
    const wasFinished = !!currentRecord().finished;
    const beforeFinish = state.sessions[finishKey]
      ? JSON.parse(JSON.stringify(state.sessions[finishKey])) : null;
    const record = mutateCurrent();
    flowRestingKey = null;
    flowNextKey = null;
    if (record.finished) {
      delete record.finished;
      if (record.workoutElapsedMs != null && !record.workoutStartedAt) {
        record.workoutPausedAt = Date.now();
      }
      // An unfinished session carries no final average — the stamp is
      // recomputed from the sets at the next finish.
      delete record.avgRpe;
      delete record.rpeLimit;
      // Conjugate: a reopened ME day carries no outcome stamps either
      // — they are re-derived from the sets at the next finish.
      if (conjugateProgram) {
        delete record.meLift;
        delete record.meTopLoad;
        delete record.meTopReps;
        delete record.meResult;
      }
    }
    else {
      const hasSet = Object.values(record.sets ?? {}).some(sets=>Object.values(sets ?? {}).some(row=>row&&validNumber(row.value)));
      if (!hasSet && !record.workoutStartedAt && record.workoutElapsedMs == null &&
          !(furnaceProgram && furnaceStarted(record))) {
        return notify(furnaceProgram ?
          "Start the circuit clock or enter your score before finishing." :
          "Start the workout or enter a set before finishing.");
      }
      const now = Date.now();
      if (record.workoutStartedAt) {
        record.workoutElapsedMs = workoutElapsed(record,now);
        delete record.workoutStartedAt;
      }
      delete record.workoutPausedAt;
      delete record.workoutAutoPaused;
      delete record.workoutAutoStopped;
      delete record.workoutLastActiveAt;
      if (furnaceProgram && record.circuitStartedAt) {
        record.circuitElapsedMs = circuitElapsedMs(record,now);
        delete record.circuitStartedAt;
      }
      const workoutPrefix = keyFor(state.week,state.day)+":";
      for (const key of restedSets) {
        if (key.startsWith(workoutPrefix)) restedSets.delete(key);
      }
      if (activeRest?.session===keyFor(state.week,state.day)) stopRest();
      const historicalUnload = legacyUnload(state.week,record);
      // Save the resolved working-set limit beside the finish stamp so older
      // records and the Worker keep the exact activeExercises caps the member
      // saw, including readiness, screening and device-local program settings.
      if (typeof trainerSessionRpeLimit === "function" && typeof activeExercises === "function") {
        record.rpeLimit = trainerSessionRpeLimit(
          activeExercises(getSession(state.week,state.day,record), record), record.band);
      }
      record.finished = new Date(now).toISOString();
      cgaFinishedAt = now;
      record.volumeVersion = historicalUnload ? 2 : 3;
      if (conjugateProgram && typeof conjugateFinishStamps === "function") {
        // Conjugate: stamp the ME outcome from the logged ramp — the
        // variation trained, its top load and reps, the result — and
        // any confirmed Week 8 tested bests. Absent stamps are
        // deleted, so a re-finish after edits never keeps a stale one.
        const stamps = conjugateFinishStamps(state.week, state.day, record);
        for (const key of ["meLift", "meTopLoad", "meTopReps", "meResult", "testedMaxes"]) {
          if (stamps[key] === undefined) delete record[key];
          else record[key] = stamps[key];
        }
      }
      // The finish stamps the session's average RPE beside the duration
      // (all programs): the mean of every logged set's RPE, deployed
      // into the Avg RPE box by the render below — or no stamp at all
      // when no set carried one.
      const { average } = sessionRpeSummary(record);
      if (average === null) delete record.avgRpe;
      else record.avgRpe = average;
      healthExportOptOuts.delete(keyFor(state.week,state.day));
    }
    const saved = persist();
    if (!saved && typeof globalThis.cgaJournalFlagStorageFailure === "function") globalThis.cgaJournalFlagStorageFailure();
    const held = typeof globalThis.cgaJournalActionInfo === "function" && globalThis.cgaJournalActionInfo().active;
    if (!saved && !held) {
      // Honest save failure: roll the in-memory finish/reopen back so a
      // retry tap re-attempts the same action instead of toggling it.
      if (beforeFinish) {
        for (const key of Object.keys(record)) delete record[key];
        Object.assign(record,beforeFinish);
      } else delete state.sessions[finishKey];
      cgaFinishedAt = 0;
      cgaEndStage = wasFinished ? "summary" : (cgaEndStage==="notes" ? "notes" : cgaEndStage);
      render();
      notify(wasFinished
        ? "Workout could not be reopened on this device yet. Keep this tab open and tap Reopen again to retry."
        : "Workout not saved on this device yet. Keep this tab open and tap Finish again to retry.");
      document.querySelector("#finish")?.focus({preventScroll:true});
      return;
    }
    // Finish lands on the full-screen summary; Reopen clears it. The
    // save/sync/Apple Health sequence below is unchanged, and the
    // overlay covers the Finish button so a second tap cannot
    // double-save or double-send. A storage failure still shows the
    // summary so the member sees the Keep-this-tab-open warning.
    if (record.finished && (saved || held)) {
      cgaEndStage="summary"; cgaEndSession=keyFor(state.week,state.day);
      cgaEndFocusPending=true; cgaFinishing=false;
    } else if (!record.finished) cgaEndStage=null;
    render();
    scheduleJournalSync(0);
    if (record.finished && typeof syncAchievements === "function") syncAchievements();
    if (saved) notify(record.finished ? "Workout saved to your weekly and monthly logs." : "Workout reopened.");
    if (cgaEndStage!=="summary") document.querySelector("#finish")?.focus({preventScroll:true});
    if (record.finished && saved && !previewActive()) cgaNativeWorkoutFinished();
    if (record.finished && saved && !previewActive()) cgaNativeHealthSave(record, keyFor(state.week,state.day), getSession(state.week,state.day,record));
    if (sendToHealth && saved && !previewActive()) {
      const shortcut = healthShortcutURL(record);
      if (shortcut) window.location.href = shortcut;
      else notify("Workout saved. Apple Health needs a timed workout or an actual duration.");
    }
    // RPE template (v4): with the Apple Health opt-in on, finishing hands
    // the workout to the "Log RPE Workout" Shortcut immediately — no
    // second tap. The post-finish Send button stays as the fallback for
    // sessions finished earlier. RPE account only: the other programs'
    // per-session checkbox flow above is unchanged.
    if (rpeProgram && saved && !previewActive() && record.finished && rpeSettings().appleHealth) {
      const session = getSession(state.week,state.day,record);
      const url = typeof rpeHealthURL === "function" ? rpeHealthURL(session,record) : null;
      if (url) window.location.href = url;
    }
  }
});
view.addEventListener("change",event=>{
  const input = event.target;
  if (input.dataset?.rpeHealth!==undefined) {
    // RPE template setup: the Apple Health opt-in. Turning it on opens
    // the one-time Shortcut setup steps right here in the panel.
    const settings = rpeSettings();
    settings.appleHealth = input.checked;
    if (input.checked) rpeHealthSetupOpen = true;
    rpeSaveSettings(settings);
    render();
  } else if (input.dataset?.rpeGear!==undefined) {
    // RPE template setup: equipment ticks re-resolve the swap chains.
    const settings = rpeSettings();
    settings.gear[input.dataset.rpeGear] = input.checked;
    rpeSaveSettings(settings);
    render();
  } else if (input.dataset?.conjMax!==undefined) {
    // Conjugate setup: "your best so far" fields — the entered number
    // is device-local settings state; the module converts it when the
    // member marked it as a set of 3 or 5.
    const settings = rpeSettings();
    if (settings.maxes && input.dataset.conjMax in settings.maxes) {
      settings.maxes[input.dataset.conjMax] = input.value;
      rpeSaveSettings(settings);
    }
    render();
  } else if (input.id==="cga-native-health") {
    const plugin = cgaNativeHealth();
    if (!input.checked || !plugin) { cgaHealthSetPref(false); return; }
    input.disabled = true;
    plugin.healthAuthorize().then(result => {
      const ok = !!result?.available && !!result?.authorized;
      cgaHealthSetPref(ok);
      input.checked = ok;
      if (!ok) notify(result?.available === false ? "Apple Health isn't available on this device." : "Apple Health access is off. Allow CGA Athletics to write workouts in the Health app, then try again.");
    }).catch(() => { cgaHealthSetPref(false); input.checked = false; }).finally(() => { input.disabled = false; });
  } else if (input.id==="send-apple-health") {
    const key = keyFor(state.week,state.day);
    if (input.checked) healthExportOptOuts.delete(key);
    else healthExportOptOuts.add(key);
  } else if (input.id==="rpe-sleep-hours") {
    // v5 check-in: sleep is optional and lives in the check-in draft
    // until the Deploy tap stamps it ("" = not entered). No re-render —
    // the select holds its own state and the draft survives renders.
    rpeDraft().sleep = input.value;
  } else if (["training-week","swap-day","swap-exercise"].includes(input.id)) {
    if (input.id!=="swap-exercise") {
      landingTouched = true;
      if (input.id==="swap-day") state.day = Number(input.value);
      else state.week = Number(input.value);
      selectedSwapExercise = "";
      persist();
    } else selectedSwapExercise = input.value;
    render();
    view.querySelector(`#${input.id}`).focus({preventScroll:true});
  } else if (input.id==="conditioning-date" && input.value && input.validity.valid) {
    conditioningDate = input.value;
    render();
    view.querySelector("#conditioning-date").focus({preventScroll:true});
  } else if (input.id==="conditioning-week") {
    saveConditioning({week:Number(input.value)});
    render();
    view.querySelector("#conditioning-week").focus({preventScroll:true});
  }
});
function saveConditioning(patch) {
  state.conditioning ??= {};
  state.conditioning[conditioningDate] = {...conditioningCurrent(),...patch};
  return persist();
}
view.addEventListener("click",event=>{
  const button = event.target.closest("button");
  if (!button) return;
  const {plan,conditioningHistory} = button.dataset;
  if (plan!==undefined) {
    const [name] = choicesFor(conditioningDate,conditioningWeek(),state.conditioning ?? {}).plans[Number(plan)];
    const fields = Object.fromEntries(new FormData(view.querySelector("#conditioning-form")));
    saveConditioning(conditioningCurrent().finished ? {plan:name} : {...fields,plan:name});
    render();
    const activity = view.querySelector("[name=activity]");
    activity.focus({preventScroll:true});
    view.querySelector("#conditioning-log").scrollIntoView({block:"start",behavior:"instant"});
  } else if (conditioningHistory) {
    conditioningDate = conditioningHistory;
    render();
    view.querySelector("#conditioning-date").focus();
  }
});
view.addEventListener("input",event=>{
  const field = event.target;
  if (!field.matches("#conditioning-form [name]") || !field.validity.valid || conditioningCurrent().finished) return;
  saveConditioning({[field.name]:field.value});
});
view.addEventListener("submit",event=>{
  if (event.target.id!=="conditioning-form") return;
  event.preventDefault();
  const saved = saveConditioning({
    ...Object.fromEntries(new FormData(event.target)),
    week:conditioningWeek(),
    finished:new Date().toISOString()
  });
  render();
  view.querySelector("#conditioning-status").textContent = saved ?
    "Conditioning log saved." : "Could not save in this browser.";
  scheduleJournalSync(0);
  view.querySelector("#conditioning-form button").focus({preventScroll:true});
});
document.addEventListener("keydown",event=>{
  if (event.key==="Escape" && cgaCloseDockMore(true)) { event.preventDefault(); return; }
  if (event.key!=="Escape" || !cgaEndStage || activeTab()!=="workouts") return;
  // A feedback dialog or shared modal owns Escape; it closes only itself and
  // must never dismiss the workout summary underneath.
  if (document.querySelector("[data-cga-fb-modal]:not([hidden]), dialog[open]")) return;
  if (cgaEndStage==="notes") cgaEndBack(); else cgaEndClose();
});
document.addEventListener("click",event=>{
  const more=view.querySelector(".cga-dock-more[open]");
  if (more && !more.contains(event.target)) more.open=false;
},true);
trainerBind(view);
document.addEventListener("visibilitychange",()=>{
  if (document.visibilityState==="visible" && !cgaFullWorkout &&
      !document.activeElement?.matches("#view input,#view textarea,#view select")) {
    cgaApplyWorkoutFocus(true);
  }
});
window.addEventListener("hashchange",()=>{
  notify("");
  render();
  if (activeTab()==="about") {
    view.querySelector("#cga-about-heading")?.focus({preventScroll:true});
    window.scrollTo(0, Math.max(0, (view.getBoundingClientRect().top + window.scrollY) - 8));
  } else if (activeTab()==="trainer") {
    view.querySelector("#trainer-heading")?.focus({preventScroll:true});
    if (trainerState.record) trainerLoad(true);
  } else if (activeTab()==="progress") {
    const heading = view.querySelector("#progress-heading");
    heading?.focus({preventScroll:true});
    heading?.scrollIntoView?.({block:"start"});
  } else if (activeTab()==="swaps") {
    const picker = view.querySelector("#swap-exercise");
    picker.focus();
  } else if (returnToSwappedExercise && activeTab()==="workouts") {
    const link = view.querySelector(`[data-open-swap="${returnToSwappedExercise}"]`);
    link?.focus();
    link?.scrollIntoView({block:"center"});
    returnToSwappedExercise = "";
  }
});
// The owner alone gets header links to the account station (/members)
// and the control room (/control); the worker 404s both pages for every
// other account anyway.
try {
  if (typeof journalAccount !== "undefined" && journalAccount === "jason") {
    const membersLink = document.createElement("a");
    membersLink.href = "/members";
    membersLink.textContent = "Members";
    membersLink.className = "members-link";
    document.querySelector(".top-inner")?.append(membersLink);
    const controlLink = document.createElement("a");
    controlLink.href = "/control";
    controlLink.textContent = "Control Room";
    controlLink.className = "members-link";
    document.querySelector(".top-inner")?.append(controlLink);
  }
} catch { /* journal.js not loaded (harness) */ }
function applyDirectWorkout(){
  const params=new URLSearchParams(location.search);
  if(!params.has("week")||!params.has("day"))return;
  const week=Number(params.get("week")),day=Number(params.get("day"));
  const totalWeeks=typeof CGA_TOTAL_WEEKS!=="undefined"?CGA_TOTAL_WEEKS:weeks.length;
  if(!Number.isInteger(week)||!Number.isInteger(day)||week<0||week>=totalWeeks||day<0||day>=days.length)return;
  state.week=week;state.day=day;landingTouched=true;
}
settleStaleWorkouts();
applyLanding();
applyDirectWorkout();
if (typeof cgaPivot !== "undefined" && typeof cgaPivot.consumeSwitchRedirect === "function") cgaPivot.consumeSwitchRedirect();
async function cgaBootPivotSwitch() {
  if (/[?&]preview=1/.test(location.search) || !/^https?:$/.test(location.protocol)) return;
  let switched = false, restored = false;
  try {
    const response = await fetch("/api/pivot/switch", {credentials: "same-origin", cache: "no-store"});
    const body = await response.json();
    if (body && body.ok && typeof cgaPivot.activateConfirmedSwitch === "function") {
      switched = cgaPivot.activateConfirmedSwitch(body) || switched;
    }
  } catch {}
  // A second phone or cleared app data restores the confirmed lighter week
  // from the stored PIVOT events. Already-started workouts keep their own
  // snapshot (or stay unchanged if they began before the choice).
  try {
    const response = await fetch("/api/pivot", {credentials: "same-origin", cache: "no-store"});
    if (response.ok) {
      const body = await response.json();
      if (typeof cgaPivot.restoreTransitionFromEvents === "function") {
        restored = !!cgaPivot.restoreTransitionFromEvents(body?.events ?? []);
      }
    }
  } catch {}
  if (switched || restored) {
    if (typeof renderWorkoutView === "function") renderWorkoutView();
    if (switched && typeof scheduleJournalSync === "function") scheduleJournalSync(0);
  }
}
cgaBootPivotSwitch();
bootWeek = state.week;
bootDay = state.day;
renderWorkoutView();
synchronizeJournal();

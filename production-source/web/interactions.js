// CGA premium interaction layer (Issue #295).
// Presentation and recovery only: it never changes a prescription, a safety
// limit, a timer or the stored record shape. app.js and journal.js call the
// few hooks below through optional calls, so the app works without this file.
(() => {
"use strict";
if (typeof document === "undefined" || typeof window === "undefined") return;
const EASE = "cubic-bezier(.22,.8,.3,1)";
const media = query => { try { return !!window.matchMedia?.(query)?.matches; } catch { return false; } };
const reducedMotion = () => media("(prefers-reduced-motion: reduce)");
const viewEl = () => document.querySelector("#view");

// ---- Motion ---------------------------------------------------------------
// Short, interruptible, opacity/transform only. Nothing is held after the
// animation ends, and the first touch or the next render cancels it.
const running = new Set();
function cancelMotion() {
  for (const animation of [...running]) { running.delete(animation); try { animation.cancel(); } catch {} }
}
function animate(el, frames, duration) {
  if (!el || typeof el.animate !== "function" || reducedMotion() || document.hidden) return null;
  const animation = el.animate(frames, {duration, easing: EASE});
  running.add(animation);
  const done = () => running.delete(animation);
  animation.finished?.then(done, done);
  return animation;
}
let lastScreen = null, lastCard = null;
function screenSignature() {
  const body = document.body.classList;
  const stage = ["cga-end-notes", "cga-end-summary", "cga-lookback", "cga-takeover"].find(name => body.contains(name)) ?? "page";
  return (typeof activeTab === "function" ? activeTab() : "") + "|" + stage;
}
function afterFocus(next, focused) {
  // The current set card: forward comes from the right, back from the left.
  const key = focused && next ? next.dataset.rowLogKey + ":" + next.dataset.rowSet : null;
  const prior = lastCard;
  lastCard = key ? {key, at: [...document.querySelectorAll("#view .set-card")].indexOf(next)} : null;
  if (key && prior && prior.key !== key) {
    cancelMotion();
    const from = lastCard.at < prior.at ? -20 : 20;
    animate(next, [{opacity: .25, translate: from + "px 0"}, {opacity: 1, translate: "0 0"}], 200);
  }
  paintScreenChange();
  preloadNextPhoto(next);
}
function paintScreenChange() {
  const now = screenSignature();
  if (lastScreen === now) return;
  const first = lastScreen === null;
  lastScreen = now;
  if (first) return;
  cancelMotion();
  const layer = document.querySelector("#cga-end-screen .cga-end-inner, #cga-lookback");
  animate(layer ?? viewEl(), [{opacity: .2}, {opacity: 1}], 160); // Fade only: nothing moves under a thumb.
}
function afterRender() {
  paintScreenChange();
  dropStaleUndo();
  toast?.move();
  fadePhotosSeen();
}
// Entry for shared panels. A panel that a re-render rebuilt in place was
// already open for the member, so it must not slide in again.
const closedAt = new Map();
function afterModalOpen(dialog) {
  const again = performance.now() - (closedAt.get(dialog.id || dialog.className) ?? -1e4) < 60;
  resetSheet(dialog);
  dialog.classList.toggle("cga-swipeable", swipeable(dialog));
  // Fade in place: a sliding panel would move its buttons out from under a fast tap.
  if (!again) animate(dialog, [{opacity: 0}, {opacity: 1}], 160);
}
function afterModalClose(dialog) {
  closedAt.set(dialog.id || dialog.className, performance.now());
  setTimeout(flushDeferredRefresh, 0);
}

// ---- Swipe to dismiss -----------------------------------------------------
// Information panels, Workout settings, the exercise demo and the Coach sheet
// only. Pre-flight, voice review and feedback hold a safety decision or
// unsaved input, so they keep their explicit buttons.
const SWIPE_IDS = new Set(["cga-info-modal", "cga-settings-modal", "demo-player"]);
const swipeable = dialog => SWIPE_IDS.has(dialog?.id);
let drag = null, settling = null;
function resetSheet(el) {
  if (!el) return;
  el.style.translate = "";
  el.style.transition = "";
  el.style.removeProperty("--cga-drag");
}
function sheetAt(target) {
  const dialog = target.closest?.("dialog.cga-modal[open]");
  if (dialog) {
    if (!swipeable(dialog)) return null;
    return {el: dialog, head: target.closest(".cga-modal-head"), scroller: target.closest(".cga-modal-body"),
      close: () => { if (typeof cgaModalRequestDismiss === "function") cgaModalRequestDismiss(dialog); }};
  }
  if (!document.body.classList.contains("cga-coach-sheet")) return null;
  const coach = target.closest?.(".set-card.up-next .cga-set-coach");
  if (!coach) return null;
  return {el: coach, head: target.closest("summary"), scroller: target.closest(".cga-coach-body"),
    close: () => { if (typeof cgaCloseCoachSheet === "function") cgaCloseCoachSheet(true); }};
}
function scrolledInside(target, scroller) {
  for (let el = target; el && el !== scroller?.parentElement; el = el.parentElement) if (el.scrollTop > 0) return true;
  return false;
}
function moveSheet(el, y) {
  el.style.translate = "0 " + Math.max(0, y) + "px";
  el.style.setProperty("--cga-drag", String(Math.min(1, Math.max(0, y) / Math.max(1, el.offsetHeight))));
}
function currentOffset(el) {
  const value = getComputedStyle(el).translate;
  return Number.parseFloat(String(value).split(" ")[1]) || 0;
}
function settleSheet(sheet, to, done) {
  const {el} = sheet, from = currentOffset(el);
  const finish = () => { if (settling?.el === el) settling = null; done(); };
  if (reducedMotion() || typeof el.animate !== "function") { finish(); return; }
  moveSheet(el, to);
  const animation = el.animate([{translate: `0 ${from}px`}, {translate: `0 ${to}px`}],
    {duration: Math.max(90, Math.min(200, Math.abs(to - from) * .6)), easing: EASE});
  settling = {el, animation, cancelled: false};
  const mine = settling;
  animation.finished.then(() => { if (!mine.cancelled) finish(); }, () => {});
}
document.addEventListener("touchstart", event => {
  cancelMotion();
  if (event.touches.length !== 1) { if (drag) endDrag(true); return; }
  const target = event.target;
  if (!(target instanceof Element) || target.closest("input,select,textarea,video,iframe,[contenteditable]")) return;
  const sheet = sheetAt(target);
  if (!sheet || (!sheet.head && !sheet.scroller)) return;
  let base = 0;
  if (settling?.el === sheet.el) { // Catch a sheet that is still moving.
    base = currentOffset(sheet.el);
    settling.cancelled = true;
    settling.animation.cancel();
    settling = null;
    moveSheet(sheet.el, base);
  }
  const touch = event.touches[0];
  drag = {...sheet, target, base, x: touch.clientX, y: touch.clientY, offset: base, active: base > 0, last: touch.clientY, lastAt: event.timeStamp, speed: 0};
}, {passive: true});
document.addEventListener("touchmove", event => {
  if (!drag) return;
  if (event.touches.length !== 1 || !drag.el.isConnected) { endDrag(true); return; }
  const touch = event.touches[0], dy = touch.clientY - drag.y, dx = touch.clientX - drag.x;
  if (!drag.active) {
    if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
    // Sideways, upward or inside scrolled content: this is not a dismissal.
    if (dy <= 0 || Math.abs(dx) > dy || (!drag.head && scrolledInside(drag.target, drag.scroller))) { drag = null; return; }
    drag.active = true;
    drag.y = touch.clientY;
    drag.el.style.transition = "none";
  }
  if (event.cancelable) event.preventDefault();
  const elapsed = Math.max(1, event.timeStamp - drag.lastAt);
  drag.speed = .6 * ((touch.clientY - drag.last) / elapsed) + .4 * drag.speed;
  drag.last = touch.clientY;
  drag.lastAt = event.timeStamp;
  drag.offset = Math.max(0, drag.base + touch.clientY - drag.y);
  moveSheet(drag.el, drag.offset);
}, {passive: false});
function endDrag(cancelled, at) {
  const sheet = drag;
  drag = null;
  if (!sheet) return;
  if (!sheet.active) return;
  const height = sheet.el.offsetHeight || 1;
  const held = at !== undefined && at - sheet.lastAt > 90; // The finger rested: not a flick.
  const away = !cancelled && (sheet.offset > Math.min(120, height * .28) || (!held && sheet.speed > .5 && sheet.offset > 24));
  if (away) settleSheet(sheet, height, () => { sheet.close(); requestAnimationFrame(() => resetSheet(sheet.el)); });
  else settleSheet(sheet, 0, () => { resetSheet(sheet.el); flushDeferredRefresh(); });
}
document.addEventListener("touchend", event => endDrag(false, event.timeStamp), {passive: true});
document.addEventListener("touchcancel", () => endDrag(true), {passive: true});
document.addEventListener("pointerdown", cancelMotion, {passive: true, capture: true});

// ---- Background refresh ---------------------------------------------------
// journal.js asks before it redraws a synced change. While a panel, the Coach
// sheet or a drag is in use the redraw waits, then runs once.
function busy() {
  return !!drag || !!settling || document.body.classList.contains("cga-coach-sheet") ||
    document.body.classList.contains("cga-modal-open") || !!document.querySelector("dialog[open],[data-cga-fb-modal]:not([hidden])");
}
function flushDeferredRefresh() {
  if (!busy() && typeof refreshSyncedJournal === "function") refreshSyncedJournal();
}
const SCROLLERS = ["#cga-work-bar", ".workout-panel>.exercise:not([hidden])", ".circuit-moves", ".cga-end-scroll", "#cga-lookback"];
function keepScroll(redraw) {
  const x = window.scrollX || 0, y = window.scrollY || 0;
  const card = document.querySelector("#view .set-card.up-next");
  const same = card ? card.dataset.rowLogKey + ":" + card.dataset.rowSet : null;
  const inner = SCROLLERS.map(selector => [...document.querySelectorAll("#view " + selector)].find(el => el.scrollTop > 0)?.scrollTop ?? 0);
  const result = redraw();
  const now = document.querySelector("#view .set-card.up-next");
  if ((now ? now.dataset.rowLogKey + ":" + now.dataset.rowSet : null) === same) {
    if (x || y) window.scrollTo(x, y);
    SCROLLERS.forEach((selector, i) => {
      if (inner[i]) for (const el of document.querySelectorAll("#view " + selector)) el.scrollTop = inner[i];
    });
  }
  return result;
}
// A page brought back from the back/forward cache may belong to someone who
// has signed out since. Everything on it stays hidden until the server
// confirms this session. A server error or a lost connection confirms nothing,
// so the page stays hidden and asks again: by itself, on reconnect, or on tap.
const VERIFY_RETRY_MS = [2000, 5000, 15000, 30000];
let verifying = null;
async function confirmSession() {
  const run = verifying;
  if (!run || run.checking) return;
  run.checking = true;
  clearTimeout(run.timer);
  run.text.textContent = "Checking your sign-in…";
  run.retry.hidden = true;
  const controller = typeof AbortController === "function" ? new AbortController() : null;
  const deadline = setTimeout(() => controller?.abort(), 5000);
  let response = null;
  try {
    response = await fetch("/api/journal", {cache: "no-store", ...(controller ? {signal: controller.signal} : {}),
      headers: typeof journalContextHeaders === "function" ? journalContextHeaders() : {}});
  } catch { /* no answer: not confirmed */ }
  clearTimeout(deadline);
  if (run !== verifying) return; // a newer restore took over
  run.checking = false;
  if (response && (response.redirected || [401, 403, 409].includes(response.status))) { window.location.reload(); return; }
  if (response?.ok) {
    verifying = null;
    run.el.close();
    run.el.remove();
    document.documentElement.classList.remove("cga-verifying");
    if (typeof scheduleJournalSync === "function") scheduleJournalSync(0);
    return;
  }
  run.text.textContent = "We can’t confirm your sign-in right now. Your workout will show as soon as we can.";
  run.retry.hidden = false;
  run.timer = setTimeout(confirmSession, VERIFY_RETRY_MS[Math.min(run.tries++, VERIFY_RETRY_MS.length - 1)]);
}
window.addEventListener("pageshow", event => {
  if (!event.persisted) return;
  if (typeof previewMode !== "undefined" && previewMode) return;
  document.documentElement.classList.add("cga-verifying");
  if (verifying) { clearTimeout(verifying.timer); verifying.el.remove(); }
  const el = document.createElement("dialog"), text = document.createElement("p"), retry = document.createElement("button");
  el.className = "cga-verify";
  text.setAttribute("role", "status");
  retry.type = "button";
  retry.className = "button";
  retry.textContent = "Try again";
  retry.addEventListener("click", confirmSession);
  el.append(text, retry);
  document.body.append(el);
  // A modal, so it sits above a panel that was left open. It cannot be closed.
  el.addEventListener("cancel", event => event.preventDefault());
  el.addEventListener("close", () => { if (verifying?.el === el) el.showModal(); });
  el.showModal();
  verifying = {el, text, retry, tries: 0, timer: 0, checking: false};
  confirmSession();
});
window.addEventListener("online", confirmSession);

// ---- Undo notifications ---------------------------------------------------
const UNDO_MS = 8000;
let toast = null;
function hideToast() {
  if (!toast) return;
  clearTimeout(toast.timer);
  clearInterval(toast.place);
  toast.el.remove();
  toast = null;
}
function showToast(text, {action, onAction, valid, ms = 4000} = {}) {
  hideToast();
  const el = document.createElement("div");
  el.className = "cga-toast";
  el.setAttribute("role", "status");
  const message = document.createElement("span");
  message.textContent = text;
  el.append(message);
  if (action) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = action;
    button.addEventListener("click", () => { hideToast(); onAction(); });
    el.append(button);
  }
  const mine = toast = {el, valid, timer: 0, place: 0};
  // Just above the timer dock and Finish, so no control or title is covered.
  // With the keyboard open that is where the member types, so it goes to the
  // top instead. Checked again on every redraw and while it is up, but it only
  // moves when it would cover something: a message that shifts just because
  // there is room makes a tap on Undo land on whatever is underneath.
  let used = -1, top = false, held = false;
  const place = () => {
    if (held) return;
    const typing = document.body.classList.contains("cga-dock-keyboard");
    let edge = 0;
    for (const selector of typing
      ? ["#journal-action-dock:not([hidden])", "body.cga-takeover #cga-work-bar", "#cga-end-screen .cga-end-close"]
      : [".workout-clock", "#cga-finish-bottom", ".pulse-pt-bubble"]) {
      const box = document.querySelector(selector)?.getBoundingClientRect();
      if (!box?.height) continue;
      if (typing && box.top < window.innerHeight / 3) edge = Math.max(edge, box.bottom);
      if (!typing && box.top > window.innerHeight / 2 && box.top < window.innerHeight) edge = Math.max(edge, window.innerHeight - box.top);
    }
    if (typing === top && edge <= used) return;
    used = edge;
    top = typing;
    el.classList.toggle("cga-toast-top", typing);
    el.style.setProperty("--cga-toast-edge", Math.round(edge) + "px");
  };
  el.addEventListener("pointerdown", () => { held = true; });
  for (const type of ["pointerup", "pointercancel"]) el.addEventListener(type, () => setTimeout(() => { held = false; }, 350));
  place();
  mine.move = place;
  mine.place = setInterval(place, 250);
  document.body.append(el);
  const arm = () => { clearTimeout(mine.timer); if (toast === mine) mine.timer = setTimeout(() => { if (toast === mine) hideToast(); }, ms); };
  const hold = () => clearTimeout(mine.timer);
  el.addEventListener("pointerenter", hold);
  el.addEventListener("focusin", hold);
  el.addEventListener("pointerleave", arm);
  el.addEventListener("focusout", arm);
  arm();
  animate(el, [{opacity: 0, translate: "0 10px"}, {opacity: 1, translate: "0 0"}], 160);
}
const copy = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
// Content comparison: a sync may rebuild the same record with another key order.
const same = (a, b) => (a === undefined) === (b === undefined) &&
  (a === undefined || !Object.keys(journalDelta({value: a}, {value: b})).length);
const scope = key => [typeof journalAccount !== "undefined" ? journalAccount : "", typeof programMeta !== "undefined" ? programMeta.program : "", key].join("|");
const hereNow = key => scope(keyFor(state.week, state.day)) === key;
function offerUndo(text, key, valid, restore) {
  const token = scope(key);
  const ok = () => hereNow(token) && !(typeof journalContextHeld !== "undefined" && journalContextHeld) && valid();
  if (!ok()) return;
  showToast(text, {action: "Undo", ms: UNDO_MS, valid: ok, onAction: () => {
    if (!ok()) { showToast("This changed since, so it can’t be undone."); return; }
    restore();
    persist();
    if (typeof scheduleJournalSync === "function") scheduleJournalSync(0);
    render();
    if (typeof notify === "function") notify("Undone.");
  }});
}
function dropStaleUndo() { if (toast?.valid && !toast.valid()) hideToast(); }
// Each capture runs before the change and returns the call to make after it.
const undo = {
  skip(card) {
    const key = keyFor(state.week, state.day), {rowLogKey: log, rowSet: set} = card.dataset;
    const flowKey = flowCardKey(card), group = copy(state.sessions[key]?.sets?.[log]);
    return () => {
      const after = copy(state.sessions[key]?.sets?.[log]?.[set]);
      offerUndo("Set skipped", key,
        () => { const record = state.sessions[key]; return !!record && !record.finished && same(record.sets?.[log]?.[set], after); },
        () => {
          const record = state.sessions[key];
          if (group?.[set] !== undefined) record.sets[log][set] = copy(group[set]);
          else { delete record.sets[log][set]; if (group === undefined && !Object.keys(record.sets[log]).length) delete record.sets[log]; }
          flowNextKey = flowKey;
          if (cgaEndStage === "notes") cgaEndStage = null;
        });
    };
  },
  swap(id) {
    const key = keyFor(state.week, state.day), before = copy(state.sessions[key]?.swaps);
    return () => {
      const record = state.sessions[key], after = copy(record?.swaps), sets = copy(record?.sets);
      if (same(before ?? {}, after ?? {})) return;
      offerUndo("Exercise swapped", key,
        () => { const now = state.sessions[key]; return !!now && !now.finished && same(now.swaps ?? {}, after ?? {}) && same(now.sets ?? {}, sets ?? {}); },
        () => { const now = state.sessions[key]; if (before === undefined) delete now.swaps; else now.swaps = copy(before); });
    };
  },
  reset() {
    const key = keyFor(state.week, state.day), before = copy(state.sessions[key]), kept = [];
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const name = localStorage.key(i);
        if ((name.startsWith("cga-workout-cursor:") && name.endsWith(":" + key)) || name.startsWith("cga-set-timer:" + key + ":")) kept.push([name, localStorage.getItem(name)]);
      }
    } catch {}
    return () => {
      if (!before) return;
      const after = copy(state.sessions[key]);
      const otherRunning = () => Object.entries(state.sessions).some(([other, record]) => other !== key && record && !record.finished &&
        (record.workoutStartedAt || record.circuitStartedAt));
      offerUndo("Workout reset", key, () => same(state.sessions[key], after) && !otherRunning(), () => {
        // The queued deletion stays queued: the server confirms it first and
        // then stores this record again, exactly like a restarted workout.
        state.sessions[key] = copy(before);
        try { for (const [name, value] of kept) localStorage.setItem(name, value); } catch {}
      });
    };
  }
};
const guarded = capture => (...args) => {
  // Undo is a convenience. A failure here must never block the action itself.
  let commit = null;
  try { commit = capture(...args); } catch (error) { console.error("CGA undo is unavailable.", error); }
  return () => { try { commit?.(); } catch (error) { console.error("CGA undo is unavailable.", error); } };
};

// ---- Back navigation ------------------------------------------------------
// One extra history entry stands for "something is open". Back closes the top
// panel first; in a running workout the first Back stays and says so.
const LEAVE_MS = 4000;
let sentinel = window.history?.state?.cgaLayer ?? null, leaveArmedAt = -1e9;
const shown = selector => { const el = document.querySelector(selector); return el && !el.hidden ? el : null; };
function topLayer() {
  if (typeof cgaOpenModals !== "undefined" && cgaOpenModals.length) {
    const {dialog} = cgaOpenModals[cgaOpenModals.length - 1];
    return () => cgaModalRequestDismiss(dialog);
  }
  const feedback = shown("[data-cga-fb-modal]:not([hidden])");
  if (feedback) return () => feedback.querySelector("button[data-cga-fb-cancel]")?.click();
  if (document.body.classList.contains("cga-coach-sheet")) return () => cgaCloseCoachSheet(true);
  if (typeof cgaEndStage !== "undefined" && cgaEndStage === "notes" && document.querySelector("#cga-end-screen")) return () => cgaEndBack();
  if (document.body.classList.contains("cga-lookback")) return () => document.querySelector("[data-cga-back]")?.click();
  return null;
}
const workoutRunning = () => document.body.classList.contains("cga-takeover");
function syncHistory() {
  if (sentinel !== null || !window.history?.pushState || !(topLayer() || workoutRunning())) return;
  try {
    const id = Date.now() + ":" + Math.random().toString(36).slice(2, 8);
    history.replaceState({...(journalPlain(history.state) ? history.state : {}), cgaBase: id}, "");
    history.pushState({cgaLayer: id}, "");
    sentinel = id;
  } catch { /* history is limited in this browser: Back keeps its default */ }
}
const journalPlain = value => value !== null && typeof value === "object" && !Array.isArray(value);
window.addEventListener("popstate", () => {
  const was = sentinel, now = history.state;
  sentinel = now?.cgaLayer ?? null;
  if (was === null || now?.cgaBase !== was) return; // Not a Back out of our own entry.
  const close = topLayer();
  if (close) { close(); setTimeout(syncHistory, 0); return; }
  if (workoutRunning() && performance.now() - leaveArmedAt > LEAVE_MS) {
    leaveArmedAt = performance.now();
    syncHistory();
    showToast("Workout still running. Back again to leave.", {ms: LEAVE_MS});
    return;
  }
  history.back(); // Nothing of ours is open: let this Back do its normal job.
});
// Only a member's own tap may add the entry (browsers skip others on Back).
document.addEventListener("click", () => setTimeout(syncHistory, 0));
// Warn before leaving only while edits exist nowhere but in this tab. The
// listener is attached just for that time: a permanent one makes the browser
// ask this page before every navigation, which delays all of them.
const warnUnsaved = event => { event.preventDefault(); event.returnValue = ""; };
let warning = false;
function syncLeaveWarning() {
  const sync = typeof previewMode !== "undefined" && previewMode ? null : globalThis.cgaJournalSyncState?.();
  const needed = !!sync?.storageUnavailable && !!(sync.dirty || sync.pendingResets);
  if (needed === warning) return;
  warning = needed;
  window[needed ? "addEventListener" : "removeEventListener"]("beforeunload", warnUnsaved);
}
for (const type of ["click", "input", "change"]) document.addEventListener(type, () => setTimeout(syncLeaveWarning, 0));
const journalLine = document.querySelector("#journal-status");
if (journalLine && typeof MutationObserver === "function")
  new MutationObserver(syncLeaveWarning).observe(journalLine, {childList: true, characterData: true, subtree: true});

// ---- Keyboard -------------------------------------------------------------
// app.js scrolls to the field when the keyboard opens. This keeps the next
// field visible too when the member moves between fields with it already open.
const FIELDS = "input:not([type=checkbox]):not([type=radio]):not([type=range]),textarea,select";
function keepFieldVisible() {
  const field = document.activeElement;
  if (!field?.matches?.(FIELDS) || !document.body.classList.contains("cga-dock-keyboard")) return;
  const viewport = window.visualViewport, top = viewport?.offsetTop ?? 0;
  const dock = shown(".workout-clock")?.getBoundingClientRect();
  let bottom = top + (viewport?.height ?? window.innerHeight);
  if (dock?.height && dock.top > top && !field.closest("#cga-end-screen,dialog")) bottom = Math.min(bottom, dock.top);
  const box = field.getBoundingClientRect();
  if (box.top < top + 8 || box.bottom > bottom - 8) field.scrollIntoView({block: "center", behavior: "instant"});
}
document.addEventListener("focusin", () => setTimeout(keepFieldVisible, 60));
window.visualViewport?.addEventListener("resize", () => setTimeout(keepFieldVisible, 90));

// ---- Exercise photos ------------------------------------------------------
const PHOTOS = "img.cga-photo-image,img.inline-demo-poster";
const photosSeen = new Set();
function fadePhotosSeen() {
  for (const img of document.querySelectorAll(PHOTOS)) if (img.complete && img.naturalWidth) photosSeen.add(img.currentSrc || img.src);
}
document.addEventListener("load", event => {
  const img = event.target;
  if (!img?.matches?.(PHOTOS)) return;
  img.parentElement?.parentElement?.querySelector(".cga-photo-retry")?.remove();
  img.classList.remove("cga-photo-failed");
  const src = img.currentSrc || img.src;
  if (photosSeen.has(src)) return; // Already shown once: no repeat fade after a redraw.
  photosSeen.add(src);
  animate(img, [{opacity: 0}, {opacity: 1}], 180);
}, true);
function retryPhoto(img) {
  const src = img.getAttribute("src");
  img.removeAttribute("src");
  img.setAttribute("src", src);
}
document.addEventListener("error", event => {
  const img = event.target;
  if (!img?.matches?.(PHOTOS)) return;
  img.classList.add("cga-photo-failed");
  const figure = img.closest(".cga-photo-guide");
  if (!figure || figure.querySelector(".cga-photo-retry")) return;
  const button = document.createElement("button");
  button.type = "button";
  button.className = "button cga-photo-retry";
  button.textContent = "Photo didn’t load. Try again";
  button.addEventListener("click", clicked => { clicked.stopPropagation(); button.remove(); retryPhoto(img); });
  img.closest(".cga-photo-enlarge")?.after(button) ?? figure.prepend(button);
}, true);
window.addEventListener("online", () => {
  for (const img of document.querySelectorAll("img.cga-photo-failed")) retryPhoto(img);
});
// The next exercise's photo is fetched while the member rests, so it is ready
// when its card appears. Never on a metered (Save-Data) connection.
let preloaded = null;
function preloadNextPhoto(card) {
  if (!card || navigator.connection?.saveData) return;
  const cards = [...document.querySelectorAll("#view .set-card")];
  const next = cards.slice(cards.indexOf(card) + 1).find(item => !item.classList.contains("recorded") && item.dataset.rowLogKey !== card.dataset.rowLogKey);
  const src = next?.querySelector("img.cga-photo-image")?.getAttribute("src") ??
    next?.closest(".exercise")?.querySelector("img.cga-photo-image")?.getAttribute("src");
  if (!src || preloaded === src) return;
  preloaded = src;
  const load = () => { const image = new Image(); image.decoding = "async"; image.src = src; };
  if (typeof requestIdleCallback === "function") requestIdleCallback(load, {timeout: 3000}); else setTimeout(load, 800);
}

// Layout-matched loading shapes. The text beside them carries the meaning, so
// they are hidden from screen readers.
const skeleton = rows => `<div class="cga-skeleton" aria-hidden="true">${rows.map(row => `<i class="cga-sk cga-sk-${row}"></i>`).join("")}</div>`;
// A hook runs inside a render: an error here must not look like a failed render.
const safe = hook => (...args) => { try { return hook(...args); } catch (error) { console.error("CGA interaction hook failed.", error); } };

globalThis.cgaInteractions = {afterRender: safe(afterRender), afterFocus: safe(afterFocus),
  afterModalOpen: safe(afterModalOpen), afterModalClose: safe(afterModalClose), busy, keepScroll, skeleton,
  undoSkip: guarded(undo.skip), undoSwap: guarded(undo.swap), undoReset: guarded(undo.reset)};
})();

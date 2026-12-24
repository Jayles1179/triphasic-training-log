// CGA Athletics PWA update controller (Issue #122).
//
// Detects a newer build on launch, foreground-resume and reconnect by
// comparing this build's ID against /version.json (public, non-personal
// metadata). When a waiting service worker exists, it activates it and
// reloads exactly once ONLY when nothing can be disturbed: no active or
// paused workout, no end-of-workout flow, no readiness draft, no pending
// or dirty journal sync, no focused input, no preview mode. Otherwise the
// update is deferred with a plain-language notice and re-checked until
// safe ("after my workout"). A sessionStorage guard makes reload loops
// impossible: each build ID can trigger at most one automatic reload.
//
// __CGA_BUILD_ID__ is replaced by scripts/build.mjs with the same content
// hash stamped into sw.js and version.json.
(function () {
  "use strict";
  var CGA_BUILD_ID = "__CGA_BUILD_ID__";
  var RELOAD_GUARD_PREFIX = "cga-pwa-reloaded-";

  // Pure decision logic, exercised directly by test-harness/pwa-update.check.mjs.
  function cgaUpdateBlockers(s) {
    var blockers = [];
    if (!s) return ["unknown-state"];
    if (s.preview) blockers.push("preview");
    if (s.activeWorkout) blockers.push("active-workout");
    if (s.endFlow) blockers.push("end-flow");
    if (s.readinessDraft) blockers.push("readiness-draft");
    if (s.journalDirty || s.journalSyncing || s.pendingResets) blockers.push("journal-sync");
    if (s.focusedInput) blockers.push("focused-input");
    if (s.storageUnavailable) blockers.push("storage-unavailable");
    return blockers;
  }
  function cgaSafeToUpdate(s) { return cgaUpdateBlockers(s).length === 0; }
  function cgaShouldReload(storage, buildId) {
    try { return storage.getItem(RELOAD_GUARD_PREFIX + buildId) !== "1"; }
    catch (e) { return false; } // no storage: never risk a reload loop
  }
  function cgaMarkReloaded(storage, buildId) {
    try { storage.setItem(RELOAD_GUARD_PREFIX + buildId, "1"); return true; }
    catch (e) { return false; } // failed write: caller must treat as unsafe
  }
  // Cross-client coordination (multi-tab / installed-app instances):
  // every client heartbeats its blockers to localStorage; activation and
  // reload are deferred while ANY fresh same-origin client is unsafe.
  var CLIENT_PREFIX = "cga-pwa-client-";
  var CLIENT_FRESH_MS = 15000;
  function cgaOtherClientBlockers(entries, nowMs, selfId) {
    var blockers = [];
    if (!entries) return ["unknown-state"];
    entries.forEach(function (e) {
      if (!e || e.id === selfId) return;
      if (!Array.isArray(e.blockers)) { blockers.push("unknown-state"); return; }
      // Suspended != closed: iOS background timers stop while workout state
      // persists, so a stale heartbeat WITH blockers still blocks. Only a
      // stale heartbeat that last reported safe is ignored.
      if ((typeof e.t !== "number" || nowMs - e.t > CLIENT_FRESH_MS) && !e.blockers.length) return;
      e.blockers.forEach(function (b) { blockers.push("other-client:" + b); });
    });
    return blockers;
  }
  // Reload decision at controllerchange time, rechecked in EVERY client:
  // a client that did not initiate must not reload while unsafe.
  function cgaReloadDecision(ownState, otherBlockers, alreadyReloaded) {
    if (alreadyReloaded) return "skip";
    if (!cgaSafeToUpdate(ownState)) return "defer";
    if (!otherBlockers || otherBlockers.length) return "defer";
    return "reload";
  }

  var api = {
    buildId: CGA_BUILD_ID,
    blockers: cgaUpdateBlockers,
    safeToUpdate: cgaSafeToUpdate,
    shouldReload: cgaShouldReload,
    markReloaded: cgaMarkReloaded,
    otherClientBlockers: cgaOtherClientBlockers,
    reloadDecision: cgaReloadDecision,
    clientPrefix: CLIENT_PREFIX
  };
  if (typeof globalThis !== "undefined") globalThis.cgaPwaUpdate = api;
  if (typeof document === "undefined" || typeof navigator === "undefined") return;

  function gatherSafetyState() {
    var app = {};
    try {
      if (typeof globalThis.cgaPwaSafetyState !== "function") app = {activeWorkout: true};
      else app = globalThis.cgaPwaSafetyState() || {activeWorkout: true};
    } catch (e) { app = {activeWorkout: true}; } // unknown/missing hook: defer, never disturb
    var journal = {};
    try {
      if (typeof globalThis.cgaJournalSyncState !== "function") journal = {dirty: true, storageUnavailable: true};
      else journal = globalThis.cgaJournalSyncState() || {dirty: true, storageUnavailable: true};
    } catch (e) { journal = {dirty: true, storageUnavailable: true}; }
    var active = document.activeElement;
    var focusedInput = !!active && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName || "") &&
      active.type !== "button" && active.type !== "checkbox";
    return {
      preview: !!document.querySelector('meta[name="preview-mode"]'),
      activeWorkout: !!app.activeWorkout,
      endFlow: !!app.endFlow || document.body.classList.contains("cga-end-notes") ||
        document.body.classList.contains("cga-end-summary"),
      readinessDraft: !!app.readinessDraft,
      journalDirty: !!journal.dirty,
      journalSyncing: !!journal.syncing,
      pendingResets: !!journal.pendingResets,
      storageUnavailable: !!journal.storageUnavailable,
      focusedInput: focusedInput
    };
  }

  var registration = null;
  var pendingBuildId = null;
  var banner = null;
  var recheckTimer = null;

  function showBanner(text, canApply) {
    if (!banner) {
      banner = document.createElement("div");
      banner.setAttribute("role", "status");
      // Top of screen, below the safe area: the rest/timer dock occupies
      // roughly the bottom 176px at 390x844, so any bottom placement
      // covers Pause/Stop/30/60/90/Ready for the whole deferral (#169).
      banner.style.cssText = "position:fixed;left:12px;right:12px;top:calc(12px + env(safe-area-inset-top));" +
        "z-index:9999;background:#12161C;color:#F5F7FA;border:1px solid #FF5A1F;border-radius:14px;" +
        "padding:12px 14px;font:14px/1.4 system-ui;display:flex;gap:10px;align-items:center;justify-content:space-between";
      document.body.appendChild(banner);
    }
    banner.style.pointerEvents = canApply ? "auto" : "none";
    banner.innerHTML = "";
    var label = document.createElement("span");
    label.textContent = text;
    banner.appendChild(label);
    if (canApply) {
      var button = document.createElement("button");
      button.type = "button";
      button.textContent = "Update now";
      button.style.cssText = "background:#FF5A1F;color:#fff;border:0;border-radius:10px;padding:10px 14px;font-weight:600";
      button.addEventListener("click", function () { maybeApplyUpdate(true); });
      banner.appendChild(button);
    }
  }
  function hideBanner() { if (banner) { banner.remove(); banner = null; } }

  function waitingWorker() {
    return registration && registration.waiting ? registration.waiting : null;
  }

  function maybeApplyUpdate(userTapped) {
    var worker = waitingWorker();
    if (!worker || !pendingBuildId) return;
    if (!cgaSafeToUpdate(gatherSafetyState())) {
      showBanner("A CGA update is ready. It will apply after your workout — nothing will interrupt this session.", false);
      scheduleRecheck();
      return;
    }
    if (!userTapped && !cgaShouldReload(sessionStorage, pendingBuildId)) { hideBanner(); return; }
    // Do NOT commit the reload guard here: it is written only immediately
    // before the genuine safe reload in controllerchange/recheck, so the
    // initiator actually reloads and an unsafe race can still defer.
    hideBanner();
    // Worker enumerates every open client and requires fresh safety acks
    // from all of them before activating; deferral comes back on the port.
    var channel = new MessageChannel();
    channel.port1.onmessage = function (e) {
      if (e.data && e.data.type === "CGA_ACTIVATION_DEFERRED") {
        showBanner("A CGA update is ready. It will apply after your workout — nothing will interrupt this session.", false);
        scheduleRecheck();
      }
    };
    worker.postMessage({type: "CGA_REQUEST_ACTIVATION"}, [channel.port2]);
    // controllerchange (below) performs the single reload.
  }

  function scheduleRecheck() {
    if (recheckTimer) return;
    recheckTimer = setTimeout(function () {
      recheckTimer = null;
      if (waitingWorker()) { maybeApplyUpdate(false); return; }
      // Worker already activated by another client: reload once when safe.
      if (pendingBuildId && cgaReloadDecision(gatherSafetyState(), [],
          !cgaShouldReload(sessionStorage, pendingBuildId)) === "reload" &&
          cgaMarkReloaded(sessionStorage, pendingBuildId)) location.reload();
      else if (pendingBuildId) scheduleRecheck();
    }, 30000);
  }

  function onUpdateReady(buildId) {
    pendingBuildId = buildId || pendingBuildId || "next";
    maybeApplyUpdate(false);
  }

  function checkVersion() {
    if (!navigator.onLine) return;
    fetch("/version.json", {cache: "no-store", credentials: "same-origin"})
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (v) {
        if (!v || !v.buildId || v.buildId === CGA_BUILD_ID) return;
        pendingBuildId = v.buildId;
        if (registration) registration.update().then(function () {
          if (waitingWorker()) onUpdateReady(v.buildId);
          else showBanner("A CGA update is ready. It will apply after your workout — nothing will interrupt this session.", !!waitingWorker());
        }).catch(function () { /* offline race: next trigger retries */ });
      })
      .catch(function () { /* offline: reconnect trigger retries */ });
  }

  function showBuildIdInControlRoom() {
    var chip = document.querySelector(".cga-preview-chip p");
    if (chip && !chip.querySelector("[data-cga-build]")) {
      var span = document.createElement("span");
      span.setAttribute("data-cga-build", "");
      span.textContent = " Build " + CGA_BUILD_ID + ".";
      chip.appendChild(span);
    }
  }

  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("/sw.js", {scope: "/", updateViaCache: "none"})
      .then(function (reg) {
        registration = reg;
        if (reg.waiting && navigator.serviceWorker.controller) onUpdateReady(pendingBuildId);
        reg.addEventListener("updatefound", function () {
          var installing = reg.installing;
          if (!installing) return;
          installing.addEventListener("statechange", function () {
            if (installing.state === "installed" && navigator.serviceWorker.controller)
              onUpdateReady(pendingBuildId);
          });
        });
        checkVersion();
      })
      .catch(function () { /* SW unsupported/blocked: app works as before */ });
    var reloading = false;
    navigator.serviceWorker.addEventListener("controllerchange", function () {
      if (reloading || !pendingBuildId) return;
      // Recheck safety in THIS client at activation time, whoever
      // initiated: an idle tab must never reload a workout tab.
      var decision = cgaReloadDecision(gatherSafetyState(), [],
        !cgaShouldReload(sessionStorage, pendingBuildId));
      if (decision === "defer") {
        showBanner("A CGA update is ready. It will apply after your workout — nothing will interrupt this session.", false);
        scheduleRecheck();
        return;
      }
      if (decision === "skip") return;
      if (!cgaMarkReloaded(sessionStorage, pendingBuildId)) { scheduleRecheck(); return; }
      reloading = true;
      location.reload();
    });
  }
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.addEventListener("message", function (e) {
      if (e.data && e.data.type === "CGA_SAFETY_QUERY" && e.ports && e.ports[0])
        e.ports[0].postMessage({blockers: cgaUpdateBlockers(gatherSafetyState())});
    });
  }
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") { checkVersion(); maybeApplyUpdate(false); showBuildIdInControlRoom(); }
  });
  window.addEventListener("online", function () { checkVersion(); maybeApplyUpdate(false); });
  window.addEventListener("focus", function () { checkVersion(); });
  showBuildIdInControlRoom();
})();

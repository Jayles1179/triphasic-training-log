// Issue #255 N1 — real built app in real headless Chromium.
// Reset workout inside the Workout settings modal must close the dialog through
// the shared component, release body.cga-modal-open / body.style.top, clear a
// running rest and return the dock to idle, let the page scroll, and move focus
// to the visible Start workout control. Also covers the generic case: a shared
// modal opened, render() called, then closed, releases the scroll lock.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
const browser = ["google-chrome", "chromium", "chromium-browser"]
  .find(cmd => spawnSync(cmd, ["--version"], { encoding: "utf8" }).status === 0);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const until = async (fn, timeout = 10000, step = 50) => {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await fn()) return true;
    await sleep(step);
  }
  return fn();
};

test("real app + Chromium: Reset workout in settings releases scroll lock, clears rest, scrolls, and focuses Start workout", async () => {
  assert.ok(browser, "Chrome/Chromium must be installed for the real-app scroll-lock gate");
  const previewPort = 9400 + Math.floor(Math.random() * 80);
  const debugPort = 9500 + Math.floor(Math.random() * 80);
  const dir = mkdtempSync(join(tmpdir(), "cga-settings-reset-scroll-"));
  const origin = `http://127.0.0.1:${previewPort}`;
  const preview = spawn("node", ["../local-preview.mjs", String(previewPort)], { cwd: SOURCE_DIR, stdio: ["ignore", "pipe", "pipe"] });
  let previewOut = "";
  preview.stdout.on("data", chunk => { previewOut += chunk; });
  preview.stderr.on("data", chunk => process.stderr.write(`[preview] ${chunk}`));
  let chrome;
  let ws;
  try {
    const previewReady = await until(() => previewOut.includes(`127.0.0.1:${previewPort}`), 10000, 50);
    assert.ok(previewReady, "local preview did not start");
    chrome = spawn(browser, [
      "--headless", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
      "--no-first-run", `--remote-debugging-port=${debugPort}`,
      `--user-data-dir=${join(dir, "profile")}`, "--window-size=320,568", "about:blank"
    ], { stdio: ["ignore", "pipe", "pipe"] });
    let chromeErr = "";
    chrome.stderr.on("data", chunk => { chromeErr += chunk; });
    let target;
    const targetReady = await until(async () => {
      try {
        const list = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
        target = list.find(item => item.type === "page" && item.webSocketDebuggerUrl);
        return !!target;
      } catch { return false; }
    }, 10000, 100);
    assert.ok(targetReady, "Chrome remote debugging target did not start: " + chromeErr.slice(-800));
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    let id = 0;
    const pending = new Map();
    const pageErrors = [];
    ws.onmessage = event => {
      const msg = JSON.parse(event.data);
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
      } else if (msg.method === "Runtime.exceptionThrown") {
        pageErrors.push(msg.params?.exceptionDetails?.text ?? "page exception");
      }
    };
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const callId = ++id;
      pending.set(callId, { resolve, reject });
      ws.send(JSON.stringify({ id: callId, method, params }));
    });
    const ev = async expression => {
      const result = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
      return result.result.value;
    };
    const tap = async selector => {
      const point = await ev(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return null;
        const first = el.getBoundingClientRect();
        if (first.width === 0 || first.height === 0 || first.top < 0 || first.bottom > innerHeight) {
          el.scrollIntoView({ block: "center", behavior: "instant" });
        }
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height };
      })()`);
      assert.ok(point && point.w > 0 && point.h > 0, `control not tappable: ${selector}`);
      await send("Input.dispatchMouseEvent", { type: "mousePressed", x: point.x, y: point.y, button: "left", clickCount: 1 });
      await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: point.x, y: point.y, button: "left", clickCount: 1 });
      await sleep(40);
    };
    const waitLoaded = async () => {
      const ok = await until(() => ev("!!document.querySelector('.set-card') && /Log synced|Control-room|Saved|Synced/.test(document.querySelector('#journal-status')?.textContent || '') && !!document.querySelector('#start-workout')"), 12000, 80);
      assert.ok(ok, "real app did not finish loading");
    };
    await send("Page.enable");
    await send("Runtime.enable");
    const results = [];
    for (const viewport of [{ width: 320, height: 568 }, { width: 844, height: 390 }]) {
      // Confirm the previous reset reached the server before a fresh page load.
      if (results.length) {
        const cleared = await until(async () => {
          try { const journal = await (await fetch(origin + "/api/journal")).json(); return !journal.sessions?.["0-0"]; } catch { return false; }
        }, 6000, 80);
        assert.ok(cleared, "reset did not reach the server before the next viewport");
      }
      await send("Emulation.setDeviceMetricsOverride", { width: viewport.width, height: viewport.height, deviceScaleFactor: 2, mobile: true });
      await send("Storage.clearDataForOrigin", { origin, storageTypes: "local_storage" });
      await send("Page.navigate", { url: `${origin}/?flow=${Date.now()}#workouts` });
      await waitLoaded();

      await tap("#start-workout");
      const preflight = await until(() => ev("!!document.querySelector('[data-preflight-skip]')"), 1500, 40);
      if (preflight) await tap("[data-preflight-skip]");
      assert.ok(await until(() => ev("document.body.classList.contains('cga-takeover') && !!document.querySelector('.set-card.up-next')"), 5000), "workout did not start");

      const filled = await ev(`(() => {
        const card = document.querySelector('.set-card.up-next');
        if (!card) return false;
        for (const input of card.querySelectorAll('input[data-field]')) {
          input.value = input.dataset.field === 'load' ? '100' : input.dataset.field === 'rpe' ? '7' : '5';
          input.dispatchEvent(new Event('input', { bubbles: true }));
        }
        return true;
      })()`);
      assert.equal(filled, true, "active set card missing");
      await tap(".set-card.up-next [data-next-set]");
      assert.ok(await until(() => ev("!!document.querySelector('.set-card.recorded') && !document.querySelector('#rest-chips')?.hidden && typeof activeRest !== 'undefined' && !!activeRest && !activeRest.finished"), 5000), "rest did not start after completing a set");
      const restBefore = await ev("({ label: document.querySelector('#rest-label')?.textContent, timer: document.querySelector('#timer')?.textContent, restKey: activeRest?.key })");

      await tap("#cga-work-bar [data-cga-settings]");
      assert.ok(await until(() => ev("!!document.querySelector('#cga-settings-modal')?.open && document.body.classList.contains('cga-modal-open')"), 3000), "settings modal did not open");
      await tap("[data-restart-day]");
      assert.ok(await until(() => ev("/Tap again/.test(document.querySelector('[data-restart-day]')?.textContent || '')"), 3000), "Reset workout did not arm");
      assert.equal(await ev("!!state.sessions['0-0']"), true, "first reset tap must not clear data");
      await tap("[data-restart-day]");
      assert.ok(await until(() => ev("!state.sessions['0-0'] && !document.getElementById('cga-settings-modal')"), 4000), "Reset workout did not clear the workout and close settings");

      const state = await ev(`(() => {
        const start = document.querySelector('#start-workout');
        const r = start?.getBoundingClientRect();
        const bodyStyle = getComputedStyle(document.body);
        return {
          modalOpen: document.body.classList.contains('cga-modal-open'),
          top: document.body.style.top,
          position: bodyStyle.position,
          overflowY: bodyStyle.overflowY,
          dialog: !!document.getElementById('cga-settings-modal'),
          activeId: document.activeElement?.id ?? '',
          startFocused: document.activeElement === start,
          startRect: r ? { width: r.width, height: r.height, top: r.top, bottom: r.bottom } : null,
          restLabel: document.querySelector('#rest-label')?.textContent,
          timer: document.querySelector('#timer')?.textContent,
          chipsHidden: document.querySelector('#rest-chips')?.hidden,
          stopHidden: document.querySelector('#stop-rest')?.hidden,
          restActiveClass: !!document.querySelector('.workout-panel')?.classList.contains('cga-rest-active'),
          restExpiredClass: !!document.querySelector('.workout-clock')?.classList.contains('rest-expired'),
          activeRest: typeof activeRest !== 'undefined' ? !!activeRest : false,
          restedCount: typeof restedSets !== 'undefined' ? restedSets.size : -1,
          lockedByAnyDialog: !!document.querySelector('dialog[open]')
        };
      })()`);
      assert.equal(state.modalOpen, false, JSON.stringify(state));
      assert.equal(state.top, "", JSON.stringify(state));
      assert.notEqual(state.position, "fixed", JSON.stringify(state));
      assert.notEqual(state.overflowY, "hidden", JSON.stringify(state));
      assert.equal(state.dialog, false, JSON.stringify(state));
      assert.equal(state.startFocused, true, JSON.stringify(state));
      assert.equal(state.activeId, "start-workout", JSON.stringify(state));
      assert.ok(state.startRect && state.startRect.width > 0 && state.startRect.height >= 44 &&
        state.startRect.top >= -1 && state.startRect.bottom <= viewport.height + 1, JSON.stringify(state));
      assert.equal(state.restLabel, "Rest timer", JSON.stringify(state));
      assert.equal(state.timer, "0:00", JSON.stringify(state));
      assert.equal(state.chipsHidden, true, JSON.stringify(state));
      assert.equal(state.stopHidden, true, JSON.stringify(state));
      assert.equal(state.restActiveClass, false, JSON.stringify(state));
      assert.equal(state.restExpiredClass, false, JSON.stringify(state));
      assert.equal(state.activeRest, false, JSON.stringify(state));
      assert.equal(state.restedCount, 0, JSON.stringify(state));
      assert.equal(state.lockedByAnyDialog, false, JSON.stringify(state));

      await ev("window.scrollTo(0, 0)");
      await sleep(50);
      const y0 = await ev("scrollY");
      await ev("window.scrollTo(0, 500)");
      await sleep(100);
      const y1 = await ev("scrollY");
      assert.ok(y1 > y0, `page did not scroll: scrollY ${y0} -> ${y1}`);

      // Generic case: open a real shared modal, call render(), close, and assert the lock is released.
      const genericOpened = await ev(`(() => {
        const trigger = document.querySelector("[data-info-tip='rpe'], [data-info-tip]");
        if (!trigger) return false;
        trigger.click();
        return !!document.getElementById("cga-info-modal") && document.body.classList.contains("cga-modal-open");
      })()`);
      assert.equal(genericOpened, true, "shared info modal did not open on the real app");
      await ev("render()");
      await ev(`(() => { const m = document.getElementById("cga-info-modal"); if (m) cgaModalClose(m, { restoreFocus: false }); })()`);
      const generic = await ev(`({
        modalOpen: document.body.classList.contains("cga-modal-open"),
        top: document.body.style.top,
        dialog: !!document.getElementById("cga-info-modal"),
        position: getComputedStyle(document.body).position
      })`);
      assert.equal(generic.modalOpen, false, JSON.stringify(generic));
      assert.equal(generic.top, "", JSON.stringify(generic));
      assert.equal(generic.dialog, false, JSON.stringify(generic));
      assert.notEqual(generic.position, "fixed", JSON.stringify(generic));
      await ev("window.scrollTo(0, 0)");
      await sleep(50);
      const gy0 = await ev("scrollY");
      await ev("window.scrollTo(0, 450)");
      await sleep(100);
      const gy1 = await ev("scrollY");
      assert.ok(gy1 > gy0, `page did not scroll after generic modal close: scrollY ${gy0} -> ${gy1}`);

      results.push({ viewport, restBefore, state, scroll: [y0, y1], generic, genericScroll: [gy0, gy1] });
    }
    assert.deepEqual(pageErrors, [], "page exceptions during reset flow: " + pageErrors.join("; "));
    console.log("SETTINGS RESET SCROLL PASS: " + results.map(entry =>
      `${entry.viewport.width}×${entry.viewport.height} rest=${entry.restBefore.label} → ${entry.state.restLabel} ${entry.state.timer}; lock=${entry.state.modalOpen}/${entry.state.top || "empty"}; scroll ${entry.scroll[0]}→${entry.scroll[1]}; focus=${entry.state.activeId} top=${Math.round(entry.state.startRect.top)}px; generic render/close scroll ${entry.genericScroll[0]}→${entry.genericScroll[1]}`).join("; "));
  } finally {
    try { ws?.close(); } catch {}
    try { chrome?.kill(); } catch {}
    try { preview.kill(); } catch {}
    await sleep(150);
    rmSync(dir, { recursive: true, force: true });
  }
});

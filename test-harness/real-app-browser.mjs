// Shared helper for real built-app + headless Chromium modal tests.
// Starts local-preview.mjs (real Worker, in-memory DB) and Chrome with CDP,
// and exposes real mouse taps, real Escape keys, outside/backdrop taps and a
// page-error collector. Test files only; run-all does not execute this file.
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
export const BROWSER = ["google-chrome", "chromium", "chromium-browser"]
  .find(cmd => spawnSync(cmd, ["--version"], { encoding: "utf8" }).status === 0);
export const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
export const until = async (fn, timeout = 10000, step = 50) => {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (await fn()) return true;
    await sleep(step);
  }
  return fn();
};

export async function launchRealBrowser({ width = 390, height = 844 } = {}) {
  if (!BROWSER) throw new Error("Chrome/Chromium is required for the real-app modal gate");
  const previewPort = 20000 + Math.floor(Math.random() * 15000);
  const debugPort = 35000 + Math.floor(Math.random() * 15000);
  const dir = mkdtempSync(join(tmpdir(), "cga-real-browser-"));
  const origin = `http://127.0.0.1:${previewPort}`;
  const preview = spawn("node", ["../local-preview.mjs", String(previewPort)], { cwd: SOURCE_DIR, stdio: ["ignore", "pipe", "pipe"] });
  let previewOut = "";
  preview.stdout.on("data", chunk => { previewOut += chunk; });
  preview.stderr.on("data", chunk => process.stderr.write(`[preview] ${chunk}`));
  let chrome, ws;
  let id = 0;
  const pending = new Map();
  const pageErrors = [];
  try {
    const previewReady = await until(() => previewOut.includes(`127.0.0.1:${previewPort}`), 10000, 50);
    if (!previewReady) throw new Error("local preview did not start");
    chrome = spawn(BROWSER, [
      "--headless", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
      "--no-first-run", `--remote-debugging-port=${debugPort}`,
      `--user-data-dir=${join(dir, "profile")}`, `--window-size=${width},${height}`, "about:blank"
    ], { stdio: ["ignore", "pipe", "pipe"] });
    let chromeErr = "";
    chrome.stderr.on("data", chunk => { chromeErr += chunk; });
    let target;
    const ready = await until(async () => {
      try {
        const list = await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json();
        target = list.find(item => item.type === "page" && item.webSocketDebuggerUrl);
        return !!target;
      } catch { return false; }
    }, 10000, 100);
    if (!ready) throw new Error("Chrome remote debugging target did not start: " + chromeErr.slice(-800));
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    ws.onmessage = event => {
      const msg = JSON.parse(event.data);
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        msg.error ? reject(new Error(JSON.stringify(msg.error))) : resolve(msg.result);
      } else if (msg.method === "Runtime.exceptionThrown") {
        pageErrors.push(msg.params?.exceptionDetails?.exception?.description ?? msg.params?.exceptionDetails?.text ?? "page exception");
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
    const tapPoint = async (x, y) => {
      await send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount: 1 });
      await send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount: 1 });
      await sleep(45);
    };
    const tap = async selector => {
      const point = await ev(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return null;
        const pointOf = () => {
          const r = el.getBoundingClientRect();
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
        };
        const hitOk = p => {
          if (p.x <= 0 || p.y <= 0 || p.x >= innerWidth || p.y >= innerHeight) return false;
          const hit = document.elementFromPoint(p.x, p.y);
          return !!hit && (hit === el || el.contains(hit));
        };
        let p = pointOf();
        if (!hitOk(p)) {
          el.scrollIntoView({ block: "center", behavior: "instant" });
          p = pointOf();
        }
        return p;
      })()`);
      if (!point) throw new Error(`control not found: ${selector}`);
      await tapPoint(point.x, point.y);
    };
    const tapOutside = async selector => {
      const box = await ev(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return null;
        const r = el.getBoundingClientRect();
        return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: innerWidth, h: innerHeight };
      })()`);
      if (!box) throw new Error(`modal not found for outside tap: ${selector}`);
      const candidates = [
        [4, 4], [box.w - 5, 4], [4, box.h - 5], [box.w - 5, box.h - 5],
        [box.w / 2, Math.max(3, box.t - 4)], [box.w / 2, Math.min(box.h - 3, box.b + 4)],
        [Math.max(3, box.l - 4), box.h / 2], [Math.min(box.w - 3, box.r + 4), box.h / 2]
      ];
      const point = candidates.find(([x, y]) =>
        x > 0 && y > 0 && x < box.w && y < box.h &&
        !(x > box.l + 1 && x < box.r - 1 && y > box.t + 1 && y < box.b - 1));
      if (!point) throw new Error(`no outside point for modal: ${selector}`);
      await tapPoint(point[0], point[1]);
    };
    const pressEscape = async () => {
      const key = { key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 };
      await send("Input.dispatchKeyEvent", { type: "keyDown", ...key });
      await send("Input.dispatchKeyEvent", { type: "keyUp", ...key });
      await sleep(60);
    };
    const setViewport = async (w, h) => {
      await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 2, mobile: true });
      await sleep(30);
    };
    await send("Page.enable");
    await send("Runtime.enable");
    await setViewport(width, height);
    const clearLocalStorage = async () => {
      await send("Storage.clearDataForOrigin", { origin, storageTypes: "local_storage" });
    };
    const navigate = async url => {
      await send("Page.navigate", { url });
      await sleep(80);
    };
    return {
      origin, send, ev, tap, tapPoint, tapOutside, pressEscape, setViewport, clearLocalStorage, navigate, pageErrors,
      close: async () => {
        try { ws?.close(); } catch {}
        try { chrome?.kill(); } catch {}
        try { preview.kill(); } catch {}
        await sleep(150);
        rmSync(dir, { recursive: true, force: true });
      }
    };
  } catch (error) {
    try { ws?.close(); } catch {}
    try { chrome?.kill(); } catch {}
    try { preview.kill(); } catch {}
    rmSync(dir, { recursive: true, force: true });
    throw error;
  }
}

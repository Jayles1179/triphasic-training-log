// Probe 4: probe 1 replay (gated first sync) + fetch log + spies on the
// app's own global functions to see whether advanceSet runs on the Done click.
import { spawn } from "node:child_process";
import { JSDOM, VirtualConsole } from "jsdom";

const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, timeout = 6000, step = 25) {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (fn()) return true; await sleep(step); }
  return fn();
}
function startServer(port) {
  return new Promise((resolve, reject) => {
    const child = spawn("node", ["../local-preview.mjs", String(port)], { cwd: SOURCE_DIR });
    child.stdout.on("data", c => { if (String(c).includes(`:${port}`)) resolve(child); });
    child.stderr.on("data", c => process.stderr.write(`[preview] ${c}`));
    setTimeout(() => reject(new Error("no server")), 10000);
  });
}
const server = await startServer(8796);
const origin = "http://127.0.0.1:8796";
const t0 = Date.now();
const stamp = () => String(Date.now() - t0).padStart(5) + "ms";
try {
  let releaseGate = () => {};
  const gate = new Promise(r => { releaseGate = r; });
  let getCount = 0;
  const nodeFetch = globalThis.fetch;
  const nodeClone = globalThis.structuredClone;
  const vc = new VirtualConsole();
  vc.on("jsdomError", e => console.log(stamp(), "[jsdomError]", e.detail?.stack || e.message));
  const html = await (await nodeFetch(origin + "/")).text();
  const dom = new JSDOM(html, {
    url: origin + "/", resources: "usable", runScripts: "dangerously",
    pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(window) {
      window.structuredClone = v => nodeClone(v);
      window.CSS = window.CSS || {};
      window.CSS.escape = window.CSS.escape || (v => String(v).replace(/[^a-zA-Z0-9_-]/g, c => "\\" + c));
      if (!window.Element.prototype.scrollIntoView) window.Element.prototype.scrollIntoView = () => {};
      window.addEventListener("error", e => console.log(stamp(), "[window error]", e.message));
      window.fetch = async (input, init = {}) => {
        const url = new URL(typeof input === "string" ? input : input.url, origin + "/");
        const headers = new Headers(init.headers || {});
        if (!headers.has("Origin")) headers.set("Origin", origin);
        const method = (init.method || "GET").toUpperCase();
        if (method === "GET" && url.pathname === "/api/journal" && getCount++ === 0) {
          console.log(stamp(), ">> GET /api/journal (GATED)");
          await gate;
        } else {
          console.log(stamp(), `>> ${method} ${url.pathname}`, init.body ? `body=${init.body}` : "");
        }
        const response = await nodeFetch(url, { ...init, headers });
        const clone = response.clone();
        clone.text().then(text => console.log(stamp(), `<< ${method} ${response.status} ${text.slice(0, 200)}`));
        return response;
      };
    }
  });
  const { window } = dom;
  await until(() => window.document.querySelector(".set-card"), 8000);
  // Spies on the app's globals (classic-script function declarations).
  for (const name of ["advanceSet", "synchronizeJournal", "render", "refreshSyncedJournal", "persist"]) {
    const original = window[name];
    if (typeof original !== "function") { console.log("  !! no global", name); continue; }
    window[name] = function (...args) {
      console.log(stamp(), `call ${name}()`);
      return original.apply(this, args);
    };
  }
  const rowEl = s => window.document.querySelector(`[data-row-log-key="squat"][data-row-set="${s}"]`);
  const field = (s, n) => rowEl(s).querySelector(`input[data-field="${n}"]`);
  const type = (input, v) => { input.value = v; input.dispatchEvent(new window.Event("input", { bubbles: true })); };
  const synced = () => window.document.querySelector("#journal-status").textContent === "Log synced";
  field(0, "load").focus(); type(field(0, "load"), "215");
  field(0, "value").focus(); type(field(0, "value"), "3");
  field(0, "rpe").focus(); type(field(0, "rpe"), "7");
  console.log(stamp(), "--- releasing gate ---");
  releaseGate();
  await until(synced);
  console.log(stamp(), "--- sync settled; tapping Done ---");
  const btn = rowEl(0).querySelector("[data-next-set]");
  btn.dispatchEvent(new window.Event("pointerdown", { bubbles: true }));
  field(0, "rpe").dispatchEvent(new window.FocusEvent("focusout", { bubbles: true }));
  await sleep(80);
  btn.dispatchEvent(new window.Event("pointerup", { bubbles: true }));
  btn.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
  await sleep(300);
  const stored = JSON.parse(window.localStorage.getItem("triphasic-training-journal-v2:local-handoff-test")).state;
  console.log(stamp(), "final stored squat:", JSON.stringify(stored?.sessions?.["0-0"]?.sets?.squat ?? null),
    "| status:", JSON.stringify(rowEl(0).querySelector(".set-status").textContent));
  window.close();
} finally {
  server.kill();
}
process.exit(0);

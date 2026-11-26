// Debug probe: replay the failing sequences with full error capture.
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
async function loadPage(origin, { gateFirstGet = false } = {}) {
  let releaseGate = () => {};
  const gate = new Promise(r => { releaseGate = r; });
  let getCount = 0;
  const nodeFetch = globalThis.fetch;
  const nodeClone = globalThis.structuredClone;
  const vc = new VirtualConsole();
  vc.on("jsdomError", e => console.log("  [jsdomError]", e.detail?.stack || e.message));
  vc.on("error", (...a) => console.log("  [page console.error]", ...a));
  const html = await (await nodeFetch(origin + "/")).text();
  const dom = new JSDOM(html, {
    url: origin + "/", resources: "usable", runScripts: "dangerously",
    pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(window) {
      window.structuredClone = v => nodeClone(v);
      window.CSS = window.CSS || {};
      window.CSS.escape = window.CSS.escape || (v => String(v).replace(/[^a-zA-Z0-9_-]/g, c => "\\" + c));
      if (!window.Element.prototype.scrollIntoView) window.Element.prototype.scrollIntoView = () => {};
      window.addEventListener("error", e => console.log("  [window error]", e.message));
      window.fetch = async (input, init = {}) => {
        const url = new URL(typeof input === "string" ? input : input.url, origin + "/");
        const headers = new Headers(init.headers || {});
        if (!headers.has("Origin")) headers.set("Origin", origin);
        const method = (init.method || "GET").toUpperCase();
        if (gateFirstGet && method === "GET" && url.pathname === "/api/journal" && getCount++ === 0) await gate;
        return nodeFetch(url, { ...init, headers });
      };
    }
  });
  const { window } = dom;
  await until(() => window.document.querySelector(".set-card"), 8000);
  return { window, releaseGate };
}
const state = w => JSON.parse(w.localStorage.getItem("triphasic-training-journal-v2:local-handoff-test") || "{}").state;
const row = (w, s) => w.document.querySelector(`[data-row-log-key="squat"][data-row-set="${s}"]`);
const field = (w, s, n) => row(w, s).querySelector(`input[data-field="${n}"]`);
const type = (w, input, v) => { input.value = v; input.dispatchEvent(new w.Event("input", { bubbles: true })); };
const click = (w, el) => el.dispatchEvent(new w.MouseEvent("click", { bubbles: true, cancelable: true }));
const synced = w => w.document.querySelector("#journal-status").textContent === "Log synced";
const dump = (w, label) => console.log(`  ${label}: stored squat =`,
  JSON.stringify(state(w)?.sessions?.["0-0"]?.sets?.squat ?? null),
  "| DOM set0 status =", JSON.stringify(row(w, 0)?.querySelector(".set-status")?.textContent));

// ---- Probe 1: Phase 1 replay with validity dump
{
  console.log("== Probe 1: gated first sync, then Done click ==");
  const server = await startServer(8793);
  const origin = "http://127.0.0.1:8793";
  try {
    const { window, releaseGate } = await loadPage(origin, { gateFirstGet: true });
    let clicksSeen = 0;
    window.document.querySelector("#view").addEventListener("click", () => clicksSeen++);
    field(window, 0, "load").focus(); type(window, field(window, 0, "load"), "215");
    field(window, 0, "value").focus(); type(window, field(window, 0, "value"), "3");
    field(window, 0, "rpe").focus(); type(window, field(window, 0, "rpe"), "7");
    releaseGate();
    await until(() => synced(window));
    dump(window, "after sync settle");
    for (const n of ["load", "value", "rpe"]) {
      const f = field(window, 0, n);
      console.log(`  field ${n}: value=${JSON.stringify(f.value)} validity.valid=${f.validity.valid}`,
        JSON.stringify({ stepMismatch: f.validity.stepMismatch, rangeOverflow: f.validity.rangeOverflow, valueMissing: f.validity.valueMissing, badInput: f.validity.badInput }));
    }
    const btn = row(window, 0).querySelector("[data-next-set]");
    btn.dispatchEvent(new window.Event("pointerdown", { bubbles: true }));
    field(window, 0, "rpe").dispatchEvent(new window.FocusEvent("focusout", { bubbles: true }));
    await sleep(80);
    console.log("  button connected after focusout window:", btn.isConnected, "| activeElement:", window.document.activeElement?.tagName, window.document.activeElement?.dataset?.field || "");
    btn.dispatchEvent(new window.Event("pointerup", { bubbles: true }));
    click(window, btn);
    await sleep(150);
    console.log("  clicks seen by #view listener:", clicksSeen);
    dump(window, "after Done click");
    window.close();
  } finally { server.kill(); }
}

// ---- Probe 2: plain click in settled page (Phase 2a equivalent), then edit + ticks
{
  console.log("== Probe 2: settled page, Done, then watch state over 1.5s ==");
  const server = await startServer(8794);
  const origin = "http://127.0.0.1:8794";
  try {
    const { window } = await loadPage(origin);
    await until(() => synced(window));
    type(window, field(window, 0, "load"), "215");
    type(window, field(window, 0, "value"), "3");
    type(window, field(window, 0, "rpe"), "7");
    click(window, row(window, 0).querySelector("[data-next-set]"));
    dump(window, "after Done");
    for (let i = 0; i < 3; i++) { await sleep(500); dump(window, `after +${(i + 1) * 500}ms`); }
    window.close();
  } finally { server.kill(); }
}
process.exit(0);

// Probe 3: log every /api/journal request/response and every change to the
// stored squat row, timestamped, around a Done click on a settled page.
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
const server = await startServer(8795);
const origin = "http://127.0.0.1:8795";
const t0 = Date.now();
const stamp = () => String(Date.now() - t0).padStart(5) + "ms";
try {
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
        console.log(stamp(), `>> ${method} ${url.pathname}`, init.body ? `body=${init.body}` : "");
        const response = await nodeFetch(url, { ...init, headers });
        const clone = response.clone();
        clone.text().then(text => console.log(stamp(), `<< ${method} ${response.status} ${text.slice(0, 300)}`));
        return response;
      };
    }
  });
  const { window } = dom;
  await until(() => window.document.querySelector(".set-card"), 8000);
  const synced = () => window.document.querySelector("#journal-status").textContent === "Log synced";
  await until(synced);
  const rowEl = s => window.document.querySelector(`[data-row-log-key="squat"][data-row-set="${s}"]`);
  const field = (s, n) => rowEl(s).querySelector(`input[data-field="${n}"]`);
  const type = (input, v) => { input.value = v; input.dispatchEvent(new window.Event("input", { bubbles: true })); };
  // Watch the stored row for transitions.
  let last = undefined;
  const watcher = setInterval(() => {
    const raw = window.localStorage.getItem("triphasic-training-journal-v2:local-handoff-test");
    const squat = raw ? JSON.stringify(JSON.parse(raw).state?.sessions?.["0-0"]?.sets?.squat ?? null) : "no-key";
    if (squat !== last) { console.log(stamp(), "STORED squat ->", squat); last = squat; }
  }, 10);
  type(field(0, "load"), "215");
  type(field(0, "value"), "3");
  type(field(0, "rpe"), "7");
  console.log(stamp(), "--- clicking Done ---");
  rowEl(0).querySelector("[data-next-set]").dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
  console.log(stamp(), "--- clicked; status now:", JSON.stringify(rowEl(0).querySelector(".set-status").textContent));
  await sleep(2500);
  clearInterval(watcher);
  console.log(stamp(), "final stored squat:", last);
  window.close();
} finally {
  server.kill();
}
process.exit(0);

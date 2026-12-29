// Skipped sets and unfinished movements (master mandate §4, §11), real app:
// a set the member can't do is skipped (never counted as done, nothing
// fabricated), the flow moves on, the finish section names what is not
// logged, and "Log it instead" logs it normally.
//
// Run: node skip-set.check.mjs   (exit code 0 = all checks passed)
import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";
import vm from "node:vm";
import { JSDOM } from "jsdom";

const results = [];
function check(name, condition, detail = "") {
  results.push({ name, pass: !!condition, detail });
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, timeout = 6000, step = 25) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (fn()) return true;
    await sleep(step);
  }
  return fn();
}


const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
function startServer(port) {
  return new Promise((resolve, reject) => {
    const child = spawn("node", ["../local-preview.mjs", String(port)], { cwd: SOURCE_DIR });
    let out = "";
    child.stdout.on("data", chunk => {
      out += chunk;
      if (out.includes(`http://127.0.0.1:${port}`)) resolve(child);
    });
    child.stderr.on("data", chunk => process.stderr.write(`[preview] ${chunk}`));
    child.on("exit", code => reject(new Error(`preview exited early (${code}): ${out}`)));
    setTimeout(() => reject(new Error("preview did not start in time")), 10000);
  });
}
async function loadPage(origin) {
  const nodeFetch = globalThis.fetch;
  const nodeClone = globalThis.structuredClone;
  const html = await (await nodeFetch(origin + "/")).text();
  const dom = new JSDOM(html, {
    url: origin + "/",
    resources: "usable",
    runScripts: "dangerously",
    pretendToBeVisual: true,
    beforeParse(window) {
      window.structuredClone = value => nodeClone(value);
      window.CSS = window.CSS || {};
      window.CSS.escape = window.CSS.escape ||
        (value => String(value).replace(/[^a-zA-Z0-9_-]/g, c => "\\" + c));
      if (!window.Element.prototype.scrollIntoView) {
        window.Element.prototype.scrollIntoView = () => {};
      }
      window.fetch = async (input, init = {}) => {
        const url = new URL(typeof input === "string" ? input : input.url, origin + "/");
        const headers = new Headers(init.headers || {});
        if (!headers.has("Origin")) headers.set("Origin", origin);
        return nodeFetch(url, { ...init, headers });
      };
    }
  });
  const { window } = dom;
  const ready = await until(() => window.document.querySelector(".set-card"), 8000);
  if (!ready) throw new Error("app did not render set cards");
  return { dom, window };
}
const journalState = window =>
  JSON.parse(window.localStorage.getItem("triphasic-training-journal-v2:jason") || "{}").state;
const squatRow = (window, set) =>
  window.document.querySelector(`[data-row-log-key="squat"][data-row-set="${set}"]`);
const field = (window, set, name) =>
  squatRow(window, set).querySelector(`input[data-field="${name}"]`);
const hint = (window, set) => squatRow(window, set).querySelector(".load-hint")?.textContent ?? "";
function type(window, input, value) {
  input.value = value;
  input.dispatchEvent(new window.Event("input", { bubbles: true }));
}
function click(window, element) {
  element.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
}
const synced = window => window.document.querySelector("#journal-status").textContent === "Log synced";

const PORT = 8805;
const server = await startServer(PORT);
const origin = `http://127.0.0.1:${PORT}`;
try {
  const { window } = await loadPage(origin);
  await until(() => synced(window));
  const doc = window.document;
  const skipButton = squatRow(window, 0).querySelector("[data-skip-set]");
  check("every open set offers a skip control", !!skipButton && /Skip/.test(skipButton.textContent));
  type(window, field(window, 0, "load"), "185");
  click(window, skipButton);
  await sleep(150);
  let row = journalState(window).sessions["0-0"].sets.squat["0"];
  check("skipping records skipped, not done", row.skipped === true && row.done === false, JSON.stringify(row));
  check("the skipped card is passed over and says so", squatRow(window, 0).classList.contains("cga-skipped") && /skipped — not counted as done/.test(squatRow(window, 0).textContent));
  // The server used to refuse the skipped mark, which paused every later save (#295).
  check("the server stores the skipped set", await until(() => synced(window), 6000));
  const unfinished = doc.querySelector("#cga-unfinished");
  check("the finish section names the skipped and unlogged sets", !unfinished.hidden && /1 skipped/.test(unfinished.textContent) && /not logged/.test(unfinished.textContent), unfinished.textContent);
  const stats = window.eval(`JSON.stringify({n: statsSessionSummary(keyFor(state.week,state.day), currentRecord(), statsDefaultContext()).completedSets})`);
  check("a skipped set never counts as a completed set", JSON.parse(stats).n === 0, stats);
  click(window, squatRow(window, 0).querySelector("[data-unskip-set]"));
  await sleep(150);
  check("Log it instead reopens the set", !squatRow(window, 0).classList.contains("cga-skipped") && !journalState(window).sessions["0-0"].sets.squat["0"].skipped);
  type(window, field(window, 0, "load"), "185");
  type(window, field(window, 0, "value"), "3");
  type(window, field(window, 0, "rpe"), "7");
  click(window, squatRow(window, 0).querySelector("[data-next-set]"));
  await sleep(150);
  row = journalState(window).sessions["0-0"].sets.squat["0"];
  check("the set then logs normally", row.done === true && row.load === "185" && !("skipped" in row), JSON.stringify(row));
  window.close();
} finally {
  server.kill();
}
const failed = results.filter(result => !result.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
process.exit(failed.length ? 1 : 0);

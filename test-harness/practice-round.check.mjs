// Guided Practice Mode (master mandate §5), real app (Forged's jump
// practice): a practice round's drills share one screen during the workout,
// one "Log round as written" logs every open drill with its prescribed reps
// and the round RPE, each drill keeps its own journal row, a weighted drill
// asks for its weight (never assumed), and a skipped drill stays skipped.
//
// Run: node practice-round.check.mjs   (exit code 0 = all checks passed)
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

const PORT = 8807;
const server = await startServer(PORT);
const origin = `http://127.0.0.1:${PORT}`;
try {
  const { window } = await loadPage(origin);
  await until(() => synced(window));
  const doc = window.document;
  const week = window.eval("(()=>{for(let w=0;w<8;w++){if(getSession(w,0,{sets:{}}).practice)return w;}return -1;})()");
  check("a Forged week has the jump practice", week >= 0);
  click(window, doc.querySelector(`[data-week='${week}']`)); await sleep(80);
  click(window, doc.querySelector(".day[data-day='0']")); await sleep(80);
  const rounds = doc.querySelectorAll("[data-cga-practice-round]");
  check("each practice round is a guided round with one Log round control", rounds.length === 2 && [...rounds].every(r => r.querySelector("[data-practice-log]")));
  check("the round states its contacts and quality focus", /8 easy contacts · quality over effort/.test(rounds[0].querySelector(".cga-practice-note").textContent), rounds[0].querySelector(".cga-practice-note")?.textContent);
  check("every drill offers its alternatives (lower-impact options)", doc.querySelectorAll(".drill-demo [data-swap-fold], .drill-demo .inline-swaps, .drill-demo details").length >= 3);
  click(window, doc.querySelector("#start-workout")); await sleep(50);
  check("guided practice opens the pre-flight gate before the round", !!doc.querySelector("[data-preflight-start]"));
  click(window, doc.querySelector("[data-preflight-start]")); await sleep(300);
  const live = () => doc.querySelectorAll("[data-cga-practice-round]");
  const shown = () => [...live()[0].querySelectorAll(".set-card")].filter(c => !c.hidden && !c.closest("[hidden]")).length;
  check("during the workout the whole round shows on one screen", doc.body.classList.contains("cga-practice") && shown() === 3, `shown=${shown()}`);
  const status = () => live()[0].querySelector(".cga-practice-status").textContent;
  click(window, live()[0].querySelector("[data-practice-log]")); await sleep(50);
  check("Log round needs the round RPE", /RPE/.test(status()) && !journalState(window).sessions[`${week}-0`]?.sets?.["p-cmj"]?.["0"]?.done, status());
  const rpe = live()[0].querySelector("[data-practice-rpe]"); rpe.value = "4";
  click(window, live()[0].querySelector("[data-practice-log]")); await sleep(50);
  check("a weighted drill's weight is asked for, never assumed", /Enter the weight for Practice DB squat jump/.test(status()), status());
  // Skip the pogos, change the CMJ reps to 1, enter 0 lb for the DB jump.
  click(window, doc.querySelector('[data-row-log-key="p-pogos"][data-row-set="0"] [data-skip-set]')); await sleep(150);
  const r0 = doc.querySelectorAll("[data-cga-practice-round]")[0];
  type(window, r0.querySelector('[data-row-log-key="p-cmj"] input[data-field="value"]'), "1");
  type(window, r0.querySelector('[data-row-log-key="p-db"] input[data-field="load"]'), "0");
  r0.querySelector("[data-practice-rpe]").value = "4";
  click(window, r0.querySelector("[data-practice-log]")); await sleep(300);
  const sets = journalState(window).sessions[`${week}-0`].sets;
  check("each drill keeps its own row: changed reps kept, others at the prescription, round RPE on each",
    sets["p-cmj"]["0"].done === true && sets["p-cmj"]["0"].value === "1" && sets["p-cmj"]["0"].rpe === "4" &&
    sets["p-db"]["0"].done === true && sets["p-db"]["0"].value === "2" && sets["p-db"]["0"].load === "0", JSON.stringify(sets));
  check("a skipped drill stays skipped, never logged by the round", sets["p-pogos"]["0"].skipped === true && sets["p-pogos"]["0"].done === false);
  const r1 = doc.querySelectorAll("[data-cga-practice-round]")[1];
  check("the workout moves to round 2 with its drills together",
    [...r1.querySelectorAll(".set-card")].filter(c => !c.hidden && !c.closest("[hidden]")).length === 3, String([...r1.querySelectorAll(".set-card")].map(c=>c.hidden)));
  window.close();
} finally {
  server.kill();
}
const failed = results.filter(result => !result.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
process.exit(failed.length ? 1 : 0);


// Set-by-set recommended weight (master mandate §3), in the real app:
//  * no history: the program's starting weight shows inside the weight
//    field (placeholder) and nothing is logged until the member enters it;
//  * history for the exact exercise prefills the first set's field;
//  * each Done recalculates the next set from that set's weight, reps and
//    RPE (low, target and high RPE), marked as an app-filled value;
//  * editing an earlier set and confirming it again replaces an app-filled
//    next-set weight (with a visible change) but never a typed one.
//
// Run: node set-weight-recalc.check.mjs   (exit code 0 = all checks passed)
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

const PORT = 8803;
const server = await startServer(PORT);
const origin = `http://127.0.0.1:${PORT}`;
try {
  const { window } = await loadPage(origin);
  await until(() => synced(window));
  const placeholder = field(window, 0, "load").getAttribute("placeholder");
  check("no history: the program's starting weight shows inside the field, nothing filled",
    placeholder === "~185" && field(window, 0, "load").value === "", `placeholder=${placeholder}`);
  const calibrationRow=window.eval(`logRow({id:"test-split",logKey:"test-split",name:"Dumbbell split squat",unit:"reps/side",target:8,weighted:true,sets:2,cap:5},0)`);
  check("Dumbbell split squat has an unloaded calibration recommendation beside logging", calibrationRow.includes('data-cga-weight-guidance') && calibrationRow.includes('placeholder="~0"') && calibrationRow.includes("bodyweight (0 lb)"));
  const rangeRow=window.eval(`logRow({id:"test-range",name:"Range example",unit:"reps",target:8,weighted:true,sets:2,low:10,high:20,cap:5},0)`);
  check("authored ranges show their lower end inside the weight field",rangeRow.includes('placeholder="~10"'));
  const fallbackCheck=window.eval(`(()=>{const e={id:"other",logKey:"other",name:"Other weighted movement",unit:"reps",target:8,weighted:true,perHand:true,cap:6};
    const record={sets:{other:{"0":{load:"10",value:"8",rpe:"8",done:true},"1":{load:"20",value:"8",rpe:"4",done:false}}}};
    const prior=cgaCompletedPrior(record,e,2);
    return {prior,rec:cgaFallbackNextWeight(e,prior),zero:cgaFallbackNextWeight(e,{load:0,reps:8,rpe:8})};
  })()`);
  check("fallback uses confirmed prior RPE, not a full draft, and reduces excessive effort",fallbackCheck.prior.load===10 && fallbackCheck.rec.weight<10 && fallbackCheck.rec.units===" lb per hand" && fallbackCheck.zero.weight===0);
  const historyRow = window.eval(`logRow(getSession(state.week,state.day,currentRecord()).exercises.find(e=>e.id==="squat"),0,false,{weight:200,units:" lb"})`);
  check("history for the exact exercise prefills set 1 (app-filled, recalculable)",
    /data-field="load" data-cga-prefill="200"/.test(historyRow) && /value="200"/.test(historyRow));
  const bodyweightRow = window.eval(`logRow({id:"plank",name:"Plank",unit:"sec",target:30,weighted:false,sets:2},0,false,{weight:50,units:" lb"})`);
  check("an unweighted movement never gets a weight", !/data-field="load"/.test(bodyweightRow) && /BW/.test(bodyweightRow));

  // Set 1: 185 x 3 at RPE 9 (cap 7) -> high RPE -> set 2 down to 170.
  type(window, field(window, 0, "load"), "185");
  type(window, field(window, 0, "value"), "3");
  type(window, field(window, 0, "rpe"), "9");
  click(window, squatRow(window, 0).querySelector("[data-next-set]"));
  await sleep(150);
  check("high RPE: the next set drops to 170, app-filled with the reason",
    field(window, 1, "load").value === "170" && field(window, 1, "load").dataset.cgaPrefill === "170" && /down/.test(hint(window, 1)),
    `value=${field(window, 1, "load").value} hint=${hint(window, 1)}`);

  check("the next-set hero shows the same RPE-adjusted recommendation",
    squatRow(window,1).querySelector(".cga-live-weight strong")?.textContent === "170 lb");
  // Edit set 1 to RPE 5 (low) and confirm again -> set 2 recalculated up to 195.
  type(window, field(window, 0, "rpe"), "5");
  await sleep(50);
  click(window, squatRow(window, 0).querySelector("[data-next-set]"));
  await sleep(150);
  check("editing set 1 to a low RPE recalculates set 2 up to 195",
    field(window, 1, "load").value === "195" && /up/.test(hint(window, 1)), `value=${field(window, 1, "load").value} hint=${hint(window, 1)}`);
  check("hero refreshes on a corrected earlier set", squatRow(window,1).querySelector(".cga-live-weight strong")?.textContent === "195 lb");
  check("the changed recommendation is highlighted", squatRow(window, 1).classList.contains("cga-load-updated"));

  // Set 2 at 195 x 3, RPE 7 (target) -> hold at 195 for set 3.
  type(window, field(window, 1, "value"), "3");
  type(window, field(window, 1, "rpe"), "7");
  click(window, squatRow(window, 1).querySelector("[data-next-set]"));
  await sleep(150);
  check("target RPE: the next set holds at 195", field(window, 2, "load").value === "195" && /hold/.test(hint(window, 2)),
    `value=${field(window, 2, "load").value} hint=${hint(window, 2)}`);

  // A typed weight in set 3 survives an edit to set 2.
  type(window, field(window, 2, "load"), "200");
  type(window, field(window, 1, "rpe"), "9");
  await sleep(50);
  click(window, squatRow(window, 1).querySelector("[data-next-set]"));
  await sleep(150);
  check("a typed weight is never replaced by a recalculation", field(window, 2, "load").value === "200" && /down/.test(hint(window, 2)),
    `value=${field(window, 2, "load").value} hint=${hint(window, 2)}`);
  const sets = journalState(window).sessions["0-0"].sets.squat;
  check("the journal holds only what the member confirmed or typed (no app-filled weight)", !sets["3"]?.load && sets["2"]?.done === false && sets["2"]?.load === "200" && sets["1"]?.load === "195" && sets["0"]?.rpe === "5",
    JSON.stringify(sets));
  window.close();
} finally {
  server.kill();
}
const failed = results.filter(result => !result.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
process.exit(failed.length ? 1 : 0);

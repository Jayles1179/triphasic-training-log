// Alternatives-everywhere + fold coverage checks for the Triphasic Training Log (v20).
//
// Part A (vm, real program.js + swaps.js):
//  (a) every exercise id getSession() can produce for days 0-2 across all 17
//      weeks — except the standing broad-jump benchmark — has >= 3
//      alternatives in the swaps catalog;
//  (b) for sample weeks in each training style, every alternative resolves
//      through swapChoices() with the slot's sets, RPE cap and unit intact,
//      a finite target, and a non-empty detail;
//  (c) timed slots (side plank, rotation work) yield timed substitutes;
//  (d) the slot's tempo/effort sentence survives into accessory substitutes;
//  (e) sandbag substitutes carry starter loads scaled from the slot's bag;
//  (f) a v18-format record with an accessory swap stored renders the
//      substituted exercise through the journal path.
// Part B (jsdom, real app via local preview):
//  (g) every exercise box on a lifting day renders an Alternatives fold,
//      collapsed by default with no option chips in the DOM, and the
//      broad-jump benchmark renders none;
//  (h) expanding a fold shows the choices; picking one puts the substitute's
//      name on the fold bar, where it stays visible after re-collapsing;
//  (i) Day 4 keeps its v19 conditioning plan row and gains no swap fold.
//
// Run: node swaps-coverage.check.mjs   (exit code 0 = all checks passed)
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

// ---------- Part A: catalog + swapChoices in a vm ----------
const webDir = new URL("../production-source/web/", import.meta.url);
const program = readFileSync(new URL("program.js", webDir), "utf8");
const swapsSource = readFileSync(new URL("swaps.js", webDir), "utf8");

const testBody = `
globalThis.__out = (() => {
  const out = {coverage: [], problems: [], samples: {}, timed: {}, tempo: {}, sandbag: {}, journal: {}};
  const ids = new Set();
  for (let w = 0; w < 17; w++) for (let d = 0; d < 3; d++)
    for (const e of getSession(w, d, {sets: {}}).exercises) ids.add(e.id);
  ids.delete("broad-jump");
  for (const id of [...ids].sort()) out.coverage.push([id, (swaps[id] ?? []).length]);

  // (b) resolution across styles: tempo (W1), tempo/hypertrophy (W11),
  // strength (W13), power (W16).
  for (const w of [0, 10, 12, 15]) {
    state.week = w;
    const style = sessionStyle();
    for (let d = 0; d < 3; d++) {
      const session = getSession(w, d, {sets: {}});
      for (const exercise of session.exercises) {
        if (exercise.id === "broad-jump") continue;
        const choices = swapChoices(exercise, style);
        if (choices.length < 3) out.problems.push("W" + (w + 1) + " " + exercise.id + ": only " + choices.length + " choices");
        for (const c of choices) {
          if (!Number.isFinite(c.target)) out.problems.push("W" + (w + 1) + " " + c.logKey + ": target not finite (" + c.target + ")");
          if (c.unit !== exercise.unit) out.problems.push("W" + (w + 1) + " " + c.logKey + ": unit " + c.unit + " != slot " + exercise.unit);
          if (c.sets !== exercise.sets) out.problems.push("W" + (w + 1) + " " + c.logKey + ": sets changed");
          if (c.cap !== exercise.cap) out.problems.push("W" + (w + 1) + " " + c.logKey + ": cap changed");
          if (!c.detail || !c.detail.trim()) out.problems.push("W" + (w + 1) + " " + c.logKey + ": empty detail");
        }
      }
    }
    out.samples[w] = style;
  }

  // (c) timed slots keep seconds.
  const plank = getSession(0, 0, {sets: {}}).exercises.find(e => e.id === "plank");
  out.timed.plank = swapChoices(plank).map(c => [c.unit, c.target]);
  const reach = getSession(0, 1, {sets: {}}).exercises.find(e => e.id === "rotation-reach");
  out.timed.reach = swapChoices(reach).map(c => [c.unit, c.target]);

  // (d) tempo/effort sentences survive into accessory substitutes.
  const ham1 = getSession(0, 0, {sets: {}}).exercises.find(e => e.id === "ham-curl");
  out.tempo.hamW1 = swapChoices(ham1)[0].detail;
  const ham11 = getSession(10, 0, {sets: {}}).exercises.find(e => e.id === "ham-curl");
  out.tempo.hamW11 = swapChoices(ham11)[0].detail;
  const calf = getSession(0, 0, {sets: {}}).exercises.find(e => e.id === "calf");
  out.tempo.calf = swapChoices(calf)[0].detail;

  // (e) sandbag starter loads scale from the 100 lb slot.
  const bag = getSession(0, 2, {sets: {}}).exercises.find(e => e.id === "sandbag");
  out.sandbag = Object.fromEntries(swapChoices(bag).map(c => [c.name, c.low]));

  // (f) v18-format record with an accessory swap renders via the journal path.
  const record = {sets: {}, note: "", swaps: {"ring-row": "ring-row:seated-cable-row"}};
  const planned = journalExercises(0, 0, record);
  const active = activeExercises(getSession(0, 0, record), record);
  const row = active.find(e => e.id === "ring-row");
  out.journal = {plannedHasRow: planned.some(e => e.id === "ring-row"),
    name: row?.name, logKey: row?.logKey, sets: row?.sets, target: row?.target};
  return out;
})();`;

const sandbox = { console };
vm.createContext(sandbox);
vm.runInContext("let state = {week: 0, day: 0, sessions: {}};", sandbox);
vm.runInContext(program + "\n" + swapsSource + "\n" + testBody, sandbox);
const A = sandbox.__out;

const shortCoverage = A.coverage.filter(([, n]) => n < 3);
check("(a) every in-scope exercise has >= 3 alternatives", shortCoverage.length === 0,
  shortCoverage.length ? "short: " + JSON.stringify(shortCoverage) :
    A.coverage.length + " exercises covered: " + A.coverage.map(([id, n]) => id + "×" + n).join(", "));
check("(b) all alternatives resolve with slot sets/cap/unit, finite targets, non-empty details",
  A.problems.length === 0, A.problems.slice(0, 4).join("; "));
check("(c) side plank substitutes stay timed (sec, slot target)",
  A.timed.plank.length >= 3 && A.timed.plank.every(([u, t]) => u === "sec" && t === 30),
  JSON.stringify(A.timed.plank));
check("(c) rotation substitutes stay timed (sec, slot target)",
  A.timed.reach.length >= 3 && A.timed.reach.every(([u, t]) => u === "sec" && t === 25),
  JSON.stringify(A.timed.reach));
check("(d) eccentric-week hamstring substitute keeps the lowering cue and rest",
  A.tempo.hamW1.includes("Control the lowering phase.") && A.tempo.hamW1.includes("Rest 60–90 sec."),
  A.tempo.hamW1);
check("(d) hypertrophy-week hamstring substitute keeps the reps-in-reserve cue",
  A.tempo.hamW11.includes("reps in reserve"), A.tempo.hamW11);
check("(d) calf substitute keeps the pause cue", A.tempo.calf.includes("Pause briefly at the top."), A.tempo.calf);
check("(e) sandbag substitutes scale starter loads from the 100 lb slot",
  A.sandbag["Goblet carry"] === 50 && A.sandbag["Kettlebell goblet carry"] === 50 &&
  A.sandbag["Double dumbbell front-rack carry"] === 35 && A.sandbag["Sandbag front-load carry"] === 100,
  JSON.stringify(A.sandbag));
check("(f) v18 record with an accessory swap renders the substitute via the journal path",
  A.journal.plannedHasRow && A.journal.name === "Seated cable row" &&
  A.journal.logKey === "ring-row:seated-cable-row" && A.journal.sets === 3 && A.journal.target === 8,
  JSON.stringify(A.journal));

// ---------- Part B: the fold in the real rendered app ----------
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
function click(window, element) {
  element.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
}

const PORT = 8794;
const server = await startServer(PORT);
const origin = `http://127.0.0.1:${PORT}`;
try {
  const { window } = await loadPage(origin);
  const doc = window.document;
  const folds = () => [...doc.querySelectorAll("[data-swap-fold]")];
  const foldFor = id => doc.querySelector(`[data-swap-fold="${id}"]`);

  // Week 1, Day 1 (Squat & jump): folds for squat + every accessory, none
  // for the broad-jump benchmark, all collapsed, no chips in the DOM.
  const expectedFolds = ["squat", "ham-curl", "incline-db", "ring-row", "plank", "calf"];
  check("(g) lifting-day boxes render Alternatives folds (incl. accessories)",
    expectedFolds.every(id => foldFor(id)), "found: " + folds().map(f => f.dataset.swapFold).join(", "));
  check("(g) folds render collapsed by default with no option chips in the DOM",
    folds().every(f => f.getAttribute("aria-expanded") === "false") &&
    doc.querySelectorAll(".inline-swap-options").length === 0);
  check("(g) the broad-jump benchmark renders no fold", !foldFor("broad-jump"));

  // Expand the ring-row fold and pick the seated cable row.
  click(window, foldFor("ring-row"));
  await until(() => foldFor("ring-row")?.getAttribute("aria-expanded") === "true" &&
    doc.querySelector('[data-inline-swap="ring-row:seated-cable-row"]'));
  check("(h) expanding a fold shows its choices",
    !!doc.querySelector('[data-inline-swap="ring-row:seated-cable-row"]'));
  click(window, doc.querySelector('[data-inline-swap="ring-row:seated-cable-row"]'));
  await until(() => foldFor("ring-row")?.querySelector(".swap-fold-active")?.textContent === "Seated cable row");
  check("(h) the fold bar names the active substitute",
    foldFor("ring-row")?.querySelector(".swap-fold-active")?.textContent === "Seated cable row");

  // Re-collapse: the name stays on the bar, the chips leave the DOM.
  click(window, foldFor("ring-row"));
  await until(() => foldFor("ring-row")?.getAttribute("aria-expanded") === "false");
  check("(h) the active substitute stays visible on the collapsed bar",
    foldFor("ring-row")?.querySelector(".swap-fold-active")?.textContent === "Seated cable row" &&
    !doc.querySelector('[data-inline-swap^="ring-row:"]'));

  // Day 4: v19 conditioning row intact, no swap fold on the run block.
  click(window, doc.querySelector('[data-day="3"]'));
  await until(() => doc.querySelector("[data-cond-plan]"));
  check("(i) Day 4 keeps its conditioning plan row and gains no swap fold",
    !!doc.querySelector("[data-cond-plan]") && !foldFor("run"));

  window.close();
} finally {
  server.kill();
}

const failed = results.filter(r => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
process.exit(failed.length ? 1 : 0);

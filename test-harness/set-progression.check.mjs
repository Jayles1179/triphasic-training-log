// Set-to-set RPE progression checks for the Triphasic Training Log (v21).
//
// Part A (vm, real program.js + swaps.js + progression.js):
//  (a) the adjustment table: RPE vs the slot's cap and reps vs its target
//      drive a percentage of the load just lifted — up 5% with two points
//      of RPE room, up 2.5% with one, hold at the cap, down for over-cap
//      RPE or missed reps, worst signal wins, fractional RPE handled;
//  (b) rounding to loadable increments (5 lb, 2.5 lb per hand), the
//      minimum-one-increment rule, and the 45 lb empty-bar floor;
//  (c) no suggestion without RPE, at 0 lb, for bodyweight/timed work, or
//      for lifts outside the progressive set;
//  (d) a real substitute (goblet squat) is judged against the slot's cap
//      and repOffset-adjusted target it inherits through swapChoices;
//  (e) loggedSetRow keys off the most recent recorded set, skips partial
//      drafts, returns null without RPE, and never mutates the record.
// Part B (jsdom, real app via local preview):
//  (f) logging a set in place updates the next set: its target line gains
//      the suggestion and its empty weight field is prefilled — without
//      writing anything to the journal for that next set;
//  (g) the prefilled value saves through Done exactly like typed input;
//  (h) a user-typed value in the next set is never overwritten (the hint
//      still updates), and a typed-then-cleared field is never refilled,
//      in place or across a full re-render;
//  (i) the feature adds no fields to any journal set row.
//
// Run: node set-progression.check.mjs   (exit code 0 = all checks passed)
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

// ---------- Part A: the pure progression logic in a vm ----------
const webDir = new URL("../production-source/web/", import.meta.url);
const program = readFileSync(new URL("program.js", webDir), "utf8");
const swapsSource = readFileSync(new URL("swaps.js", webDir), "utf8");
const progressionSource = readFileSync(new URL("progression.js", webDir), "utf8");

const testBody = `
globalThis.__out = (() => {
  const out = {cases: {}, goblet: {}, rows: {}};
  const squat = {id: "squat", weighted: true, target: 5, cap: 7};
  const sug = (exercise, set) => nextSetSuggestion(exercise, set);
  out.cases.overCap2 = sug(squat, {load: 185, reps: 5, rpe: 9});
  out.cases.room2 = sug(squat, {load: 185, reps: 5, rpe: 5});
  out.cases.atCap = sug(squat, {load: 185, reps: 5, rpe: 7});
  out.cases.room1 = sug(squat, {load: 185, reps: 5, rpe: 6});
  out.cases.overCap1 = sug(squat, {load: 185, reps: 5, rpe: 8});
  out.cases.short1 = sug(squat, {load: 185, reps: 4, rpe: 7});
  out.cases.short1Over = sug(squat, {load: 185, reps: 4, rpe: 8});
  out.cases.short2 = sug(squat, {load: 185, reps: 3, rpe: 7});
  out.cases.short2Over2 = sug(squat, {load: 185, reps: 3, rpe: 9});
  out.cases.halfOver = sug(squat, {load: 185, reps: 5, rpe: 7.5});
  out.cases.halfUnder = sug(squat, {load: 185, reps: 5, rpe: 6.5});
  out.cases.noRpe = sug(squat, {load: 185, reps: 5, rpe: null});
  out.cases.zeroLoad = sug(squat, {load: 0, reps: 5, rpe: 5});
  out.cases.notProgressive = sug({id: "ham-curl", weighted: true, target: 8, cap: 8},
    {load: 50, reps: 8, rpe: 5});
  out.cases.bodyweight = sug({id: "plank", weighted: false, target: 30, unit: "sec"},
    {load: 0, reps: 30, rpe: 5});
  out.cases.perHand = sug({id: "incline-db", weighted: true, perHand: true, target: 8, cap: 8},
    {load: 40, reps: 8, rpe: 6});
  out.cases.perHandStep = sug({id: "db-rdl", weighted: true, perHand: true, target: 8, cap: 8},
    {load: 35, reps: 8, rpe: 9});
  out.cases.barFloor = sug({id: "bench", weighted: true, target: 5, cap: 7},
    {load: 45, reps: 3, rpe: 9});

  // (d) a real substitute inherits the slot's cap and adjusted target.
  const slot = getSession(0, 0, {sets: {}}).exercises.find(e => e.id === "squat");
  const goblet = swapChoices(slot).find(o => o.logKey === "squat:goblet-squat");
  out.goblet = {cap: goblet.cap, target: goblet.target,
    suggestion: sug(goblet, {load: 35, reps: 5, rpe: 5})};

  // (e) loggedSetRow over a v20-format record (string fields, a stored
  // swap, a partial draft), with a mutation check on the record itself.
  const record = {sets: {squat: {
      "0": {load: "185", value: "3", rpe: "9", done: true},
      "1": {load: "", value: "3"}}},
    note: "", swaps: {"ring-row": "ring-row:seated-cable-row"}, volumeVersion: 3};
  const before = JSON.stringify(record);
  out.rows.forSet1 = loggedSetRow(record, slot, 1);
  out.rows.forSet2 = loggedSetRow(record, slot, 2);
  out.rows.forSet0 = loggedSetRow(record, slot, 0);
  const noRpeRecord = {sets: {squat: {"0": {load: "185", value: "3", done: true}}}};
  const noRpeRow = loggedSetRow(noRpeRecord, slot, 1);
  out.rows.noRpeRow = noRpeRow;
  out.rows.noRpeSuggestion = nextSetSuggestion(slot, noRpeRow);
  out.rows.unmutated = JSON.stringify(record) === before;
  return out;
})();`;

const sandbox = { console };
vm.createContext(sandbox);
vm.runInContext("let state = {week: 0, day: 0, sessions: {}};", sandbox);
vm.runInContext(program + "\n" + swapsSource + "\n" + progressionSource + "\n" + testBody, sandbox);
const A = sandbox.__out;
const C = A.cases;

check("(a) RPE 9 vs cap 7, reps met: down 7.5% into the 165-175 range",
  C.overCap2?.pct === -7.5 && C.overCap2.weight >= 165 && C.overCap2.weight <= 175,
  JSON.stringify(C.overCap2));
check("(a) RPE 5 vs cap 7, reps met: up 5% to ~195",
  C.room2?.pct === 5 && C.room2.weight === 195, JSON.stringify(C.room2));
check("(a) RPE 7 at the cap, reps met: hold at the same load",
  C.atCap?.pct === 0 && C.atCap.weight === 185, JSON.stringify(C.atCap));
check("(a) RPE 6 (one point of room): up 2.5%",
  C.room1?.pct === 2.5 && C.room1.weight === 190, JSON.stringify(C.room1));
check("(a) RPE 8 (one over): down 2.5%",
  C.overCap1?.pct === -2.5 && C.overCap1.weight === 180, JSON.stringify(C.overCap1));
check("(a) one rep short at the cap: down 2.5%",
  C.short1?.pct === -2.5 && C.short1.weight === 180, JSON.stringify(C.short1));
check("(a) one rep short AND RPE over: down 5%",
  C.short1Over?.pct === -5 && C.short1Over.weight === 175, JSON.stringify(C.short1Over));
check("(a) two reps short: down 7.5%",
  C.short2?.pct === -7.5 && C.short2.weight === 170, JSON.stringify(C.short2));
check("(a) two reps short AND RPE 9: down 10%",
  C.short2Over2?.pct === -10 && C.short2Over2.weight === 165, JSON.stringify(C.short2Over2));
check("(a) fractional RPE 7.5 vs cap 7: small step down, not up",
  C.halfOver?.pct === -2.5 && C.halfOver.weight === 180, JSON.stringify(C.halfOver));
check("(a) fractional RPE 6.5 vs cap 7: hold (less than a full point of room)",
  C.halfUnder?.pct === 0 && C.halfUnder.weight === 185, JSON.stringify(C.halfUnder));
check("(b) per-hand lift rounds on the 2.5 lb grid and says per hand",
  C.perHand?.weight === 42.5 && C.perHand.units === " lb per hand", JSON.stringify(C.perHand));
check("(b) an adjustment always moves at least one increment (35 -> 32.5, not 35)",
  C.perHandStep?.weight === 32.5, JSON.stringify(C.perHandStep));
check("(b) the empty-bar floor turns an impossible cut into a hold at 45",
  C.barFloor?.weight === 45 && C.barFloor.pct === 0, JSON.stringify(C.barFloor));
check("(c) no RPE logged: no suggestion",
  C.noRpe === null);
check("(c) 0 lb bodyweight on a weighted row: no suggestion",
  C.zeroLoad === null);
check("(c) a weighted lift outside the progressive set: no suggestion",
  C.notProgressive === null);
check("(c) a bodyweight/timed exercise: no suggestion",
  C.bodyweight === null);
check("(d) goblet squat inherits the slot's cap 7 and repOffset target 5",
  A.goblet.cap === 7 && A.goblet.target === 5, JSON.stringify({cap: A.goblet.cap, target: A.goblet.target}));
check("(d) the substitute's suggestion is judged against that cap/target",
  A.goblet.suggestion?.weight === 40 && A.goblet.suggestion.units === " lb",
  JSON.stringify(A.goblet.suggestion));
check("(e) loggedSetRow returns the most recent recorded set as numbers",
  A.rows.forSet1?.load === 185 && A.rows.forSet1?.reps === 3 && A.rows.forSet1?.rpe === 9,
  JSON.stringify(A.rows.forSet1));
check("(e) a partial draft is skipped; the search falls back to the last recorded set",
  A.rows.forSet2?.load === 185 && A.rows.forSet2?.rpe === 9, JSON.stringify(A.rows.forSet2));
check("(e) no earlier set: null",
  A.rows.forSet0 === null);
check("(e) a recorded set without RPE yields a row but no suggestion",
  A.rows.noRpeRow?.rpe === null && A.rows.noRpeSuggestion === null,
  JSON.stringify(A.rows.noRpeRow));
check("(e) suggestion lookups never mutate the journal record",
  A.rows.unmutated === true);

// ---------- Part B: prefill safety in the real rendered app ----------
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

const PORT = 8797;
const server = await startServer(PORT);
const origin = `http://127.0.0.1:${PORT}`;
try {
  const { window } = await loadPage(origin);
  await until(() => synced(window));

  check("(f) before any set is logged, the next set shows starting advice and an empty field",
    field(window, 1, "load").value === "" && hint(window, 1).includes("start") &&
    !hint(window, 1).includes("try ~"),
    `field=${JSON.stringify(field(window, 1, "load").value)} hint=${JSON.stringify(hint(window, 1))}`);

  // Week 1 squat: 4 sets x 3 reps, RPE cap 7. Set 1 at RPE 9 is two points
  // over the cap with reps met: down 7.5% from 185 -> 170.
  type(window, field(window, 0, "load"), "185");
  type(window, field(window, 0, "value"), "3");
  type(window, field(window, 0, "rpe"), "9");
  click(window, squatRow(window, 0).querySelector("[data-next-set]"));
  await sleep(150);
  let sets = journalState(window).sessions["0-0"].sets.squat;
  check("(f) Done logs the first set with exact values",
    sets["0"]?.done === true && sets["0"].load === "185" && sets["0"].rpe === "9",
    JSON.stringify(sets["0"]));
  check("(f) the next set's field is prefilled with the suggested 170 in place",
    field(window, 1, "load").value === "170",
    `field=${JSON.stringify(field(window, 1, "load").value)}`);
  check("(f) the next set's target line shows the suggestion with its reason",
    hint(window, 1).includes("try ~170") && hint(window, 1).includes("down"),
    `hint=${JSON.stringify(hint(window, 1))}`);
  check("(f) the prefill writes nothing to the journal for the next set",
    !sets["1"]?.load, `row=${JSON.stringify(sets["1"])}`);

  // A typed draft in set 3 must survive the update aimed at it.
  type(window, field(window, 2, "load"), "200");
  // Set 2 logs at the prefilled 170, RPE 7 = the cap: hold at 170.
  type(window, field(window, 1, "value"), "3");
  type(window, field(window, 1, "rpe"), "7");
  click(window, squatRow(window, 1).querySelector("[data-next-set]"));
  await sleep(150);
  sets = journalState(window).sessions["0-0"].sets.squat;
  check("(g) the prefilled 170 saves through Done exactly like typed input",
    sets["1"]?.done === true && sets["1"].load === "170", JSON.stringify(sets["1"]));
  check("(h) the typed 200 in the next set is not overwritten by the hold suggestion",
    field(window, 2, "load").value === "200",
    `field=${JSON.stringify(field(window, 2, "load").value)}`);
  check("(h) the next set's hint still updates to the hold suggestion",
    hint(window, 2).includes("try ~170"), `hint=${JSON.stringify(hint(window, 2))}`);

  // Type into set 4 and clear it again: touched, so never refilled.
  type(window, field(window, 3, "load"), "190");
  type(window, field(window, 3, "load"), "");
  // Set 3 logs at its typed 200, RPE 5: two points of room -> up 5% -> 210.
  type(window, field(window, 2, "value"), "3");
  type(window, field(window, 2, "rpe"), "5");
  click(window, squatRow(window, 2).querySelector("[data-next-set]"));
  await sleep(150);
  check("(h) a typed-then-cleared field is not refilled by the Done update",
    field(window, 3, "load").value === "",
    `field=${JSON.stringify(field(window, 3, "load").value)}`);
  check("(h) its hint still shows the new suggestion (try ~210)",
    hint(window, 3).includes("try ~210"), `hint=${JSON.stringify(hint(window, 3))}`);

  // A full re-render (day switch away and back) must agree with the
  // in-place state: journal values render, the cleared field stays empty.
  click(window, window.document.querySelector('[data-day="1"]'));
  await sleep(100);
  click(window, window.document.querySelector('[data-day="0"]'));
  await sleep(100);
  check("(h) after a re-render, logged loads render from the journal (170 / 200)",
    field(window, 1, "load").value === "170" && field(window, 2, "load").value === "200",
    `set2=${JSON.stringify(field(window, 1, "load").value)} set3=${JSON.stringify(field(window, 2, "load").value)}`);
  check("(h) after a re-render, the cleared field is still empty and its hint intact",
    field(window, 3, "load").value === "" && hint(window, 3).includes("try ~210"),
    `field=${JSON.stringify(field(window, 3, "load").value)} hint=${JSON.stringify(hint(window, 3))}`);

  sets = journalState(window).sessions["0-0"].sets.squat;
  const allowed = new Set(["load", "value", "rpe", "done"]);
  check("(i) no journal set row gained fields beyond load/value/rpe/done",
    Object.values(sets).every(row => Object.keys(row).every(key => allowed.has(key))),
    JSON.stringify(sets));

  window.close();
} finally {
  server.kill();
}

const failed = results.filter(result => !result.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
process.exit(failed.length ? 1 : 0);

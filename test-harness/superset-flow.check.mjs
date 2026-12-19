// Superset-flow checks for the Triphasic Training Log (v26, Jason's
// program only).
//
// Jason's ruling (2026-11-30): on his lifting days the main lift stays
// standalone in straight sets; the accessories after it pair up A/B
// with non-competing exercises and interleave set-by-set (A set, B set,
// A set …), the way Megan's program was already built. Program data is
// untouched — this is flow and presentation only.
//
// Drives the REAL app (served by ../local-preview.mjs from the
// production build) inside jsdom and proves:
//  (a) the main lift renders as a plain straight-sets section with no
//      pair tags, on a press day, a squat day and a hinge day;
//  (b) accessories pair consecutively in authored order with A/B tags
//      on every card, and the cards interleave A,B,A,B in the DOM —
//      the next card in the page is always the next set up;
//  (c) unequal set counts: the shorter exercise drops out and the
//      longer one finishes its remaining sets straight inside the pair;
//  (d) an unpaired odd accessory renders as a straight-sets section;
//  (e) the drill groups (jump practice, French Contrast) and Day 4 are
//      untouched — no pair markup anywhere near them;
//  (f) the pairing is stable across weeks for the same day;
//  (g) the pairing algorithm itself (sliced from the shipped app.js):
//      same-pattern exercises never pair — the pairing shifts by one —
//      and unknown ids never compete;
//  (h) a set logged inside a pair lands in the journal under its own
//      exercise, marked done, and starts the rest timer, exactly as a
//      straight set does.
//
// Run: node superset-flow.check.mjs   (exit 0 = all checks pass)
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { JSDOM } from "jsdom";

const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
const results = [];
function check(name, condition, detail = "") {
  results.push({ name, pass: !!condition });
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, timeout = 8000, step = 25) {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (fn()) return true; await sleep(step); }
  return fn();
}
function startServer(port) {
  return new Promise((resolve, reject) => {
    const child = spawn("node", ["../local-preview.mjs", String(port)], { cwd: SOURCE_DIR });
    let out = "";
    child.stdout.on("data", c => { out += c; if (out.includes(`http://127.0.0.1:${port}`)) resolve(child); });
    child.stderr.on("data", c => process.stderr.write(`[preview] ${c}`));
    child.on("exit", code => reject(new Error(`preview exited early (${code})`)));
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
      window.structuredClone = v => nodeClone(v);
      window.CSS = window.CSS || {};
      window.CSS.escape = window.CSS.escape || (v => String(v).replace(/[^a-zA-Z0-9_-]/g, c => "\\" + c));
      if (!window.Element.prototype.scrollIntoView) window.Element.prototype.scrollIntoView = () => {};
      window.fetch = async (input, init = {}) => {
        const url = new URL(typeof input === "string" ? input : input.url, origin + "/");
        const headers = new Headers(init.headers || {});
        if (!headers.has("Origin")) headers.set("Origin", origin);
        return nodeFetch(url, { ...init, headers });
      };
    }
  });
  const ready = await until(() => dom.window.document.querySelector(".set-card"));
  if (!ready) throw new Error("app did not render set cards");
  return dom;
}

// --- (g) the pairing algorithm, sliced verbatim from the shipped source
{
  const appJs = readFileSync(new URL("../production-source/web/app.js", import.meta.url), "utf8");
  const start = appJs.indexOf("const accessoryPatterns");
  const endMarker = "function accessoryPairHTML";
  const slice = appJs.slice(start, appJs.indexOf(endMarker));
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(slice + "\nthis.__pair = pairAccessoryBlocks;", sandbox);
  const pair = ids => sandbox.__pair(ids.map(id => ({ id })))
    .map(block => block.map(ex => ex.id));
  check("(g) authored day-1 accessories pair consecutively",
    JSON.stringify(pair(["row", "lunge", "db-rdl", "rotation-reach"])) ===
    JSON.stringify([["row", "lunge"], ["db-rdl", "rotation-reach"]]));
  check("(g) competing pair shifts by one: first runs single, second pairs onward",
    JSON.stringify(pair(["db-rdl", "kb-swing", "plank"])) ===
    JSON.stringify([["db-rdl"], ["kb-swing", "plank"]]));
  check("(g) two competing exercises both run single",
    JSON.stringify(pair(["db-rdl", "kb-swing"])) === JSON.stringify([["db-rdl"], ["kb-swing"]]));
  check("(g) an odd accessory out is a single, and unknown ids never compete",
    JSON.stringify(pair(["calf", "mystery-x", "mystery-y"])) ===
    JSON.stringify([["calf", "mystery-x"], ["mystery-y"]]));
}

// --- DOM behaviour in the real app
const port = 8910 + Math.floor(Math.random() * 60);
const server = await startServer(port);
const origin = `http://127.0.0.1:${port}`;
try {
  const dom = await loadPage(origin);
  const { window } = dom;
  const doc = window.document;
  const go = (week, day) => window.eval(`state.week=${week}; state.day=${day}; render();`);
  const sections = () => [...doc.querySelectorAll(".workout-panel section.exercise")];
  const pairSections = () => sections().filter(s => s.classList.contains("superset-pair"));
  const cardsOf = section => [...section.querySelectorAll(".set-card")];
  const orderOf = section => cardsOf(section).map(card =>
    `${card.dataset.rowLogKey}#${card.dataset.rowSet}:${card.dataset.pair ?? "-"}`);
  const sectionFor = logKey => sections().find(s =>
    s.querySelector(`[data-row-log-key="${logKey}"]`));
  const pairHeads = section => [...section.querySelectorAll("h3")].map(h => h.textContent.trim());

  // (a)+(b) Week 5 Wednesday (index 4, day 1) — Jason's next lifting day
  // after the week 5 squat session: bench straight, accessories paired.
  go(4, 1);
  const bench = sectionFor("bench");
  check("(a) week 5 press day: bench is a plain section, 4 straight sets, no pair tags",
    !!bench && !bench.classList.contains("superset-pair") &&
    cardsOf(bench).length === 4 && !bench.querySelector(".pair-tag"));
  const pairs = pairSections();
  // Master mandate §8: A and B are distinguishable without colour (the letter is
  // written out above each name) and carry their own accent tokens.
  const firstPair = pairs[0];
  const pairACard = firstPair && cardsOf(firstPair).find(card => card.dataset.pair === "A");
  const pairBCard = firstPair && cardsOf(firstPair).find(card => card.dataset.pair === "B");
  check("(b) pair cards name Exercise A / Exercise B in text directly above the exercise name",
    /Exercise A/.test(pairACard?.querySelector(".cga-pair-label")?.textContent ?? "") &&
    /Exercise B/.test(pairBCard?.querySelector(".cga-pair-label")?.textContent ?? "") &&
    pairACard?.querySelector(".cga-pair-label")?.nextElementSibling?.classList.contains("cga-active-exercise-title"));
  check("(b) each pair heading carries its letter for the accent colour",
    [...firstPair.querySelectorAll(".cga-pair-heading")].map(h => h.dataset.pair).join("") === "AB");
  const css = (await import("node:fs")).readFileSync(new URL("../production-source/web/style.css", import.meta.url), "utf8");
  check("(b) A is glacier blue and B is lavender; effort colours untouched",
    css.includes('.set-card[data-pair],.cga-pair-heading[data-pair],.pair-tag[data-pair]{--pair:#65B8F4') &&
    css.includes('.set-card[data-pair="B"],.cga-pair-heading[data-pair="B"],.pair-tag[data-pair="B"]{--pair:#B7A9FF}'));
  check("(b) week 5 press day: two superset pairs render", pairs.length === 2,
    `found ${pairs.length}`);
  check("(b) pair 1 is A row / B lunge, interleaved A,B,A,B,A,B",
    JSON.stringify(pairHeads(pairs[0]).map(h => h.replace(/\s+/g, " "))) ===
      JSON.stringify(["A Chest-supported DB row", "B Rear-foot-elevated split squat"]) &&
    JSON.stringify(orderOf(pairs[0])) === JSON.stringify(
      ["row#0:A", "lunge:rear-foot-elevated-split-squat#0:B", "row#1:A", "lunge:rear-foot-elevated-split-squat#1:B", "row#2:A", "lunge:rear-foot-elevated-split-squat#2:B"]),
    orderOf(pairs[0]).join(" "));
  check("(b) pair 2 is A kickstand RDL (3 sets) / B half-kneeling thoracic rotation (2) — the week 5-6 coach rotation, then the deadlift finishes straight",
    JSON.stringify(orderOf(pairs[1])) === JSON.stringify(
      ["db-rdl:dumbbell-kickstand-romanian-deadlift#0:A", "rotation-reach:half-kneeling-thoracic-rotation#0:B", "db-rdl:dumbbell-kickstand-romanian-deadlift#1:A", "rotation-reach:half-kneeling-thoracic-rotation#1:B", "db-rdl:dumbbell-kickstand-romanian-deadlift#2:A"]),
    orderOf(pairs[1]).join(" "));

  // (h) log pair 1's A set: journal + rest timer behave as for straight sets
  const aCard = pairs[0].querySelector('[data-row-log-key="row"][data-row-set="0"]');
  const type = (card, field, value) => {
    const input = card.querySelector(`input[data-field="${field}"]`);
    input.value = value;
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
  };
  type(aCard, "load", "30"); type(aCard, "value", "8"); type(aCard, "rpe", "7");
  aCard.querySelector("[data-next-set]").dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
  await until(() => doc.querySelector("#journal-status")?.textContent === "Log synced");
  const journal = JSON.parse(window.localStorage.getItem("triphasic-training-journal-v2:jason") || "{}");
  const row0 = journal.state?.sessions?.["4-1"]?.sets?.row?.["0"];
  check("(h) the pair's A set logs under its own exercise, done, with its values",
    row0?.done === true && row0.load === "30" && row0.value === "8" && row0.rpe === "7",
    JSON.stringify(row0));
  check("(h) Done in a pair starts the rest timer for that exercise",
    doc.querySelector("#rest-label")?.textContent.includes("Chest-supported DB row"),
    doc.querySelector("#rest-label")?.textContent);
  check("(h) the next card after A set 1 is B set 1 — the rotation is the page order",
    orderOf(pairs[0])[1] === "lunge:rear-foot-elevated-split-squat#0:B");

  // (c)+(d) Week 5 Monday (index 4, day 0): practice drills + squat
  // straight; ring row (3 sets) pairs with side plank (2 sets); calf is
  // the odd accessory out.
  go(4, 0);
  check("(e) week 5 squat day: the jump-practice drill group still renders",
    !!doc.querySelector(".workout-panel .round") &&
    doc.querySelector(".workout-panel section.exercise h3")?.textContent.includes("Jump practice"));
  const squat = sectionFor("squat");
  check("(a) week 5 squat day: squat is standalone straight sets, no pair tags",
    !!squat && !squat.classList.contains("superset-pair") && !squat.querySelector(".pair-tag"));
  const dayPairs = pairSections();
  const plankPair = dayPairs.find(s => s.querySelector('[data-row-log-key^="plank"]'));
  check("(c) rotated chest-supported row / suitcase hold interleave, then the row finishes straight",
    !!plankPair && JSON.stringify(orderOf(plankPair)) === JSON.stringify(
      ["ring-row:chest-supported-dumbbell-row#0:A", "plank:suitcase-hold#0:B", "ring-row:chest-supported-dumbbell-row#1:A", "plank:suitcase-hold#1:B", "ring-row:chest-supported-dumbbell-row#2:A"]),
    plankPair ? orderOf(plankPair).join(" ") : "pair not found");
  const calf = sectionFor("calf:supported-single-leg-calf-raise");
  check("(d) the odd accessory (rotated calf raise) renders straight, unpaired",
    !!calf && !calf.classList.contains("superset-pair") && cardsOf(calf).length === 2);

  // (f) pairing stability: week 1 Monday pairs the same accessories
  go(0, 0);
  const slotOrder = section => orderOf(section).map(key => key.replace(/:[^#]+(?=#)/g,""));
  const w1Pairs = pairSections().map(slotOrder);
  check("(f) week 1 and week 5 Monday preserve pairing order by slot despite variation",
    JSON.stringify(w1Pairs) === JSON.stringify(dayPairs.map(slotOrder)),
    w1Pairs.join(" | "));

  // (e) contrast week + hinge day + Day 4
  go(5, 0);
  check("(e) French Contrast week: the contrast group renders and accessories still pair",
    doc.querySelector(".workout-panel")?.textContent.includes("French Contrast") &&
    pairSections().length === 2);
  // The 17-week plan's strength-block hinge day (swing ×5 with step-up ×3)
  // now only appears on a day started under the old plan (8-week cycles,
  // 2026-12-13): seed week 14 day 3 as an old-plan day with one logged
  // warm-up row, then view it.
  window.eval(`state.sessions["13-2"] = {sets:{"rotation-chop":{"0":{"value":"20"}}},note:"",volumeVersion:3}; state.week=13; state.day=2; render();`);
  const swingPair = pairSections().find(s => s.querySelector('[data-row-log-key="kb-swing"]'));
  check("(c) old-plan week 14 hinge day: swing (5 sets) pairs with step-up (3) and finishes straight",
    !!swingPair && JSON.stringify(orderOf(swingPair)) === JSON.stringify(
      ["kb-swing#0:A", "step-up#0:B", "kb-swing#1:A", "step-up#1:B", "kb-swing#2:A", "step-up#2:B",
       "kb-swing#3:A", "kb-swing#4:A"]),
    swingPair ? orderOf(swingPair).join(" ") : "pair not found");
  const deadlift = sectionFor("deadlift");
  check("(a) old-plan week 14 hinge day: deadlift standalone, no pair tags",
    !!deadlift && !deadlift.classList.contains("superset-pair") && !deadlift.querySelector(".pair-tag"));
  go(4, 3);
  check("(e) Day 4 conditioning carries no pair markup at all",
    pairSections().length === 0 && !doc.querySelector(".pair-tag"));

  window.close();
} finally {
  server.kill();
}
const failed = results.filter(r => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} superset-flow checks passed.`);
process.exit(failed.length ? 1 : 0);

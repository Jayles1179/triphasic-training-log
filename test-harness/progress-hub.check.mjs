// My Progress hub (Issue #178), real app in jsdom against the local
// preview: lazy loading, figures derived from the journal (completed sets
// only, per-hand loads, no duplicates), cache invalidation on edits and
// deletes, screening caps, accessibility hooks, member identifiers kept
// off the share card, and the hub rendering on every workout template.
//
// Run: node progress-hub.check.mjs (exit 0 = all checks passed)
import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";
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
async function loadPage(origin, path = "/") {
  const nodeFetch = globalThis.fetch;
  const nodeClone = globalThis.structuredClone;
  const html = await (await nodeFetch(origin + path)).text();
  const dom = new JSDOM(html, {
    url: origin + path,
    resources: "usable",
    runScripts: "dangerously",
    pretendToBeVisual: true,
    beforeParse(window) {
      window.__errors = [];
      window.addEventListener("error", event => window.__errors.push(String(event.error ?? event.message)));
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
  const ready = await until(() => window.document.querySelector(".set-card, .program-card, main, #view"), 8000);
  if (!ready) throw new Error("app did not render");
  return { dom, window };
}
function click(window, element) {
  element.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
}

const css = readFileSync(new URL("../production-source/web/style.css", import.meta.url), "utf8");
check("hub palette and 44px targets are in the stylesheet",
  ["#0A0C0F", "#181E27", "#FF5A1F", "#22C55E", "#F59E0B", "#38BDF8"].every(color => css.includes(color)) &&
  /\.hub-chip\{min-height:44px;min-width:44px/.test(css));
check("share options are 44px targets", /\.hub-check\{[^}]*min-height:44px/.test(css));

const PORT = 9000 + Math.floor(Math.random() * 40);
const server = await startServer(PORT);
const origin = `http://127.0.0.1:${PORT}`;
const hubReady = window => until(() => window.document.querySelector(".hub:not(.hub-loading) .hub-card"), 8000);
const cardValue = (doc, label) => [...doc.querySelectorAll(".hub-card")].find(card => card.querySelector(".hub-card-label")?.textContent === label)?.querySelector(".hub-card-value")?.textContent;
try {
  const { window } = await loadPage(origin);
  const doc = window.document;
  await until(() => doc.querySelector("#journal-status")?.textContent === "Log synced");
  check("the workout screen does not download the hub", !doc.querySelector('script[src^="progress-hub.js"]'));

  // Fixture: one finished session with one plain barbell lift, one
  // bodyweight set and one unfinished row.
  const fixture = window.eval(`(() => {
    const ex = getSession(0, 0, {sets: {}}).exercises;
    const lift = ex.find(e => e.weighted && e.unit === "reps" && !statsPerHand(e) && statsExerciseKind(e) === "loaded");
    const other = ex.find(e => e !== lift && !e.weighted);
    const sets = {};
    sets[exerciseLogKey(lift)] = {0: {done: true, value: 5, load: 200, rpe: 7}, 1: {done: true, value: 5, load: 200, rpe: 8}, 2: {done: false, value: 5, load: 300, rpe: 9}};
    if (other) sets[exerciseLogKey(other)] = {0: {done: true, value: 10, load: "", rpe: 6}};
    for (const k of Object.keys(state.sessions)) delete state.sessions[k];
    state.sessions["0-0"] = {sets, finished: new Date(Date.now() - 3 * 86400000).toISOString(), workoutElapsedMs: 1800000};
    state.week = 0;
    return {lift: lift.name, liftKey: exerciseLogKey(lift), other: other?.name ?? null};
  })()`);
  window.location.hash = "#progress";
  window.dispatchEvent(new window.HashChangeEvent("hashchange"));
  window.eval("render()");
  check("opening My progress loads the hub on demand", await hubReady(window) && !!doc.querySelector('script[src^="progress-hub.js"]'));
  check("four metric cards in order", [...doc.querySelectorAll(".hub-card-label")].map(l => l.textContent).join("|") === "Weight lifted|Personal records|Average effort|Consistency");
  check("weight lifted = completed loaded sets only (200 lb x 5 x 2)", cardValue(doc, "Weight lifted") === "2,000 lb", cardValue(doc, "Weight lifted"));
  const effort = cardValue(doc, "Average effort");
  check("average effort uses rated completed sets with sample size", effort === "RPE 7" && /3 rated sets/.test(doc.querySelector(".hub-amber small").textContent), `${effort} · ${doc.querySelector(".hub-amber small").textContent}`);
  check("weekly goal bar is an accessible progressbar", !!doc.querySelector('.hub-bar[role="progressbar"][aria-valuenow="1"][aria-label]'));

  // Duplicate protection: re-finishing the same session keeps one workout.
  window.eval(`state.sessions["0-0"].finished = new Date(Date.now() - 2 * 86400000).toISOString(); render();`);
  await window.eval("Promise.resolve()");
  check("re-finishing a session never double-counts", cardValue(doc, "Weight lifted") === "2,000 lb" && /\b1\b/.test(doc.querySelector(".hub-goal-count").textContent));
  // Edit invalidates the cached aggregate.
  window.eval(`state.sessions["0-0"].sets["${fixture.liftKey}"][0].load = 250; render();`);
  check("editing a logged set updates the figures", cardValue(doc, "Weight lifted") === "2,250 lb", cardValue(doc, "Weight lifted"));
  // Second session at a higher estimate becomes a personal record.
  window.eval(`state.sessions["1-0"] = {sets: {"${fixture.liftKey}": {0: {done: true, value: 5, load: 300, rpe: 8}}}, finished: new Date(Date.now() - 86400000).toISOString()}; render();`);
  check("a heavier later session counts as an estimated personal record", cardValue(doc, "Personal records") === "1", cardValue(doc, "Personal records"));
  check("strength chart plots one point per session with labels", doc.querySelectorAll(".hub-point[aria-label]").length === 2);
  window.eval(`delete state.sessions["1-0"]; render();`);
  check("deleting a session removes it from every figure", cardValue(doc, "Personal records") === "0" && doc.querySelectorAll(".hub-point").length === 1);

    // Muscle map and calendar.
  const muscles = [...doc.querySelectorAll("[data-hub-muscle]")];
  check("muscle regions are focusable buttons with set counts", muscles.length >= 13 && muscles.every(m => m.getAttribute("tabindex") === "0" && m.getAttribute("role") === "button" && /planned|not in this week/.test(m.getAttribute("aria-label"))));
  check("text breakdown lists all 11 muscle groups", doc.querySelectorAll(".hub-breakdown li").length === 11);
  const day = doc.querySelector("[data-hub-day]");
  click(window, day);
  check("tapping a calendar day shows that session's details", !!doc.querySelector(".hub-cal-detail .hub-session") && doc.querySelector(".hub-cal-detail").textContent.includes(fixture.lift));
  check("session details offer Open workout", !!doc.querySelector('.hub-cal-detail [data-history="0-0"]'));
    check("coach insights are present", doc.querySelectorAll(".hub-insight").length >= 1);

  // Share card: opt-in, no identifiers.
  check("no share card until the member asks", !doc.querySelector(".hub-share-preview"));
  click(window, doc.querySelector('[data-hub-share="open"]'));
  const account = doc.querySelector('meta[name="journal-account"]').content;
  const preview = doc.querySelector(".hub-share-preview");
  check("share preview carries no member identifier", !!preview && !preview.textContent.includes(account) && !preview.getAttribute("aria-label").includes(account), account);
  check("PR line is off by default", !doc.querySelector('[data-hub-share-opt="record"]').checked);

  // Screening caps hide load figures.
  // Members under screening caps (hubCapped() wraps the app's dashCapped() switch).
  window.eval(`window.__hubCapped = hubCapped; hubCapped = () => true; render();`);
  const hubText = doc.querySelector(".hub").textContent;
  check("screening caps: no load figures in the hub", !/\d lb\b/.test(hubText) && !!cardValue(doc, "Sets completed") && !!cardValue(doc, "Workouts finished"));
  window.eval(`hubCapped = window.__hubCapped; render();`);

  // Every interactive hub control has an accessible name.
  const unnamed = [...doc.querySelectorAll(".hub button, .hub select, .hub [role=button], .hub input")].filter(el =>
    !(el.getAttribute("aria-label") || el.textContent.trim() || el.closest("label")?.textContent.trim()));
  check("every hub control has an accessible name", !unnamed.length, unnamed.map(el => el.outerHTML.slice(0, 60)).join(" "));
  check("no page errors on the member app", !window.__errors.length, window.__errors.join(" | "));
  window.close();

  // Every workout template renders the hub (Control Room preview).
  for (const id of ["triphasic", "megan", "rpe", "athlete", "furnace", "conjugate", "functional", "essentials", "alloy", "ignition", "cobalt", "vise", "tut"]) {
    const path = id === "triphasic" ? "/" : `/control/preview/${id}`;
    const { window: w } = await loadPage(origin, path);
    await until(() => { try { return w.eval("typeof render") === "function" && !!w.document.querySelector("#view, main"); } catch { return false; } }, 10000);
    w.location.hash = "#progress";
    w.dispatchEvent(new w.HashChangeEvent("hashchange"));
    w.eval("render()");
    const ok = await hubReady(w);
    check(`${id}: hub renders with goal, cards and strength trend`, ok && w.document.querySelectorAll(".hub-card").length === 4 &&
      !!w.document.querySelector(".hub-goal") && !w.__errors.length, w.__errors.join(" | "));
    check(`${id}: muscle map and calendar render`, !!w.document.querySelector(".hub-figures, .hub-panel h3") && !!w.document.querySelector(".hub-cal"));
    w.close();
  }
} finally {
  server.kill();
}
const failed = results.filter(result => !result.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
process.exit(failed.length ? 1 : 0);

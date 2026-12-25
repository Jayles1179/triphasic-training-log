// Restart day, old-plan cleanup and the Swap exercise button on the set card
// (Jason, 2026-12-13). Drives the REAL app (served by ../local-preview.mjs
// from the production build) in jsdom.
// Run from the repo root after building:  node test-harness/restart-swap.check.mjs
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
const PORT = 8781;
let failed = 0;
function check(name, condition, detail = "") {
  if (!condition) failed++;
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, timeout = 6000) {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (fn()) return true; await sleep(25); }
  return fn();
}

// --- Stylesheet: low-profile timer bar, swap button on every card ---------
const css = readFileSync(new URL("../production-source/web/style.css", import.meta.url), "utf8");
check("rest chips stay in one row (not stacked into a column)", css.includes(".workout-clock .rest-chips{display:flex;flex-direction:row;flex-wrap:nowrap"));
check("the timer bar steps aside while typing in a set", css.includes("body.cga-takeover:has(.set-card input:focus) .workout-clock{display:none!important}"));
check("FURNACE circuit moves keep their Swap exercise button", css.includes(".circuit-move>:not(h3):not(.prescription):not(.inline-swaps){display:none!important}"));

// --- The real app ----------------------------------------------------------
const server = await new Promise((resolve, reject) => {
  const child = spawn("node", ["../local-preview.mjs", String(PORT)], { cwd: SOURCE_DIR });
  let out = "";
  child.stdout.on("data", chunk => { out += chunk; if (out.includes(`127.0.0.1:${PORT}`)) resolve(child); });
  child.on("exit", code => reject(new Error(`preview exited early (${code})`)));
  setTimeout(() => reject(new Error("preview did not start in time")), 10000);
});
try {
  const origin = `http://127.0.0.1:${PORT}`;
  const nodeFetch = globalThis.fetch;
  const html = await (await nodeFetch(origin + "/")).text();
  const dom = new JSDOM(html, {
    url: origin + "/#workouts", resources: "usable", runScripts: "dangerously", pretendToBeVisual: true,
    beforeParse(window) {
      window.structuredClone = value => globalThis.structuredClone(value);
      window.CSS = window.CSS || {};
      window.CSS.escape = window.CSS.escape || (v => String(v).replace(/[^a-zA-Z0-9_-]/g, c => "\\" + c));
      if (!window.Element.prototype.scrollIntoView) window.Element.prototype.scrollIntoView = () => {};
      window.scrollTo = () => {};
      window.fetch = (input, init = {}) => {
        const url = new URL(typeof input === "string" ? input : input.url, origin + "/");
        const headers = new Headers(init.headers || {});
        if (!headers.has("Origin")) headers.set("Origin", origin);
        return nodeFetch(url, { ...init, headers });
      };
    }
  });
  const { window } = dom;
  const doc = window.document;
  const click = el => el.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
  const takeover = () => doc.body.classList.contains("cga-takeover");
  const journal = () => nodeFetch(origin + "/api/journal", { headers: { Origin: origin } }).then(r => r.json());
  await until(() => doc.querySelector("#start-workout"), 8000);

  // --- Old-plan cleanup: a day started before 8-week cycles, nothing logged ---
  window.eval("state").sessions["0-0"] = { sets: {}, note: "", volumeVersion: 3, workoutStartedAt: Date.now() - 3 * 86400000 };
  window.eval("state").sessions["0-1"] = { sets: { "press": { 0: { value: 5, load: 95, done: true } } }, note: "", workoutStartedAt: Date.now() - 86400000 };
  check("cleanup clears an old-plan day with only a running clock, keeps a day with a logged set",
    window.cgaClearOldPlanStarts() === true && !window.eval("state").sessions["0-0"] && !!window.eval("state").sessions["0-1"]);
  window.eval("state").sessions["0-2"] = { sets: {}, note: "", cycleVersion: 1, workoutStartedAt: Date.now() };
  check("cleanup never touches a day started under the current plan",
    window.cgaClearOldPlanStarts() === false && !!window.eval("state").sessions["0-2"]);
  delete window.eval("state").sessions["0-1"]; delete window.eval("state").sessions["0-2"];
  window.persist(); window.render();
  await sleep(1500);

  // --- Swap exercise on the set card -----------------------------------------
  click(doc.querySelector("#start-workout"));
  if (doc.querySelector("[data-preflight-start]")) click(doc.querySelector("[data-preflight-start]"));
  await until(takeover);
  check("Start workout stamps the current plan on the day", window.eval("state").sessions["0-0"]?.cycleVersion === 1);
  for (let i = 0; i < 3; i++) {
    const card = doc.querySelector(".set-card.up-next");
    for (const input of card.querySelectorAll("input")) { input.value = "7"; input.dispatchEvent(new window.Event("input", { bubbles: true })); }
    click(card.querySelector("[data-next-set]"));
    await until(() => card.classList.contains("recorded"));
  }
  const ex = () => doc.querySelector(".set-card.up-next").closest(".exercise");
  const fold = () => ex().querySelector(".inline-swaps .swap-fold");
  check("the set card shows a Swap exercise button", !!fold() && /Swap exercise/.test(fold().textContent));
  const before = ex().querySelector("h3").textContent.trim();
  click(fold());
  await until(() => ex().querySelector("[data-inline-swap]"));
  const option = [...ex().querySelectorAll("[data-inline-swap]")].find(b => b.getAttribute("aria-pressed") !== "true" && b.dataset.inlineSwap);
  const choice = option.querySelector("strong").textContent.trim();
  click(option);
  await until(() => ex()?.querySelector("h3")?.textContent.trim() === choice);
  check("tapping an alternative switches the exercise on the card", ex().querySelector("h3").textContent.trim() === choice && choice !== before, `${before} -> ${choice}`);
  check("after the swap the card stays in focus with the list closed",
    takeover() && !ex().querySelector(".inline-swap-options") && [...doc.querySelectorAll(".set-card")].filter(c => !c.hidden && !c.closest("[hidden]")).length >= 1);

  // --- Reset workout (Workout settings in the active set view, no pausing) ---
  const resetInFocus = () => doc.querySelector("#cga-work-bar [data-restart-day]");
  check("Reset is not exposed in the workout bar until Workout settings is opened", takeover() && !resetInFocus());
  click(doc.querySelector("#cga-work-bar [data-cga-settings]"));
  await until(() => resetInFocus());
  check("Reset workout is in Workout settings in the active set view without pausing", takeover() && !!resetInFocus()?.closest(".cga-settings-menu") && /Reset workout/.test(resetInFocus().textContent) && /history are kept/.test(resetInFocus().closest(".restart-day").textContent));
  click(resetInFocus());
  await until(() => /Tap again/.test(resetInFocus()?.textContent ?? ""));
  check("the first tap only arms it", !!window.eval("state").sessions["0-0"]);
  const restWasRunning = !!window.eval("activeRest") && !window.eval("activeRest.finished");
  click(resetInFocus());
  await until(() => !window.eval("state").sessions["0-0"]);
  check("Reset workout inside Workout settings releases the modal scroll lock",
    !doc.body.classList.contains("cga-modal-open") && doc.body.style.top === "" && !doc.getElementById("cga-settings-modal"),
    `locked=${doc.body.classList.contains("cga-modal-open")} top=${doc.body.style.top} dialog=${!!doc.getElementById("cga-settings-modal")}`);
  const resetFocus = doc.activeElement;
  const resetStart = doc.querySelector("#start-workout");
  check("Reset workout moves focus to the visible Start workout control",
    !!resetStart && resetFocus === resetStart && !resetStart.hidden && resetStart.textContent.trim() === "Start workout" &&
    !resetStart.closest("[hidden]"),
    `active=${resetFocus?.id || resetFocus?.tagName} start=${resetStart?.textContent?.trim()}`);
  check("Reset workout from settings with a running rest clears the rest and returns the dock to idle",
    restWasRunning && !window.eval("activeRest") && window.eval("restedSets").size === 0 &&
    doc.querySelector("#rest-label")?.textContent === "Rest timer" && doc.querySelector("#timer")?.textContent === "0:00" &&
    doc.querySelector("#rest-chips")?.hidden === true && doc.querySelector("#stop-rest")?.hidden === true &&
    !doc.querySelector(".workout-panel")?.classList.contains("cga-rest-active") &&
    !doc.querySelector(".workout-clock")?.classList.contains("rest-expired"),
    `before=${restWasRunning} activeRest=${!!window.eval("activeRest")} restLabel=${doc.querySelector("#rest-label")?.textContent}`);
  await sleep(1500);
  const saved = await journal();
  check("the second tap clears the day here and on the server",
    !window.eval("state").sessions["0-0"] && !saved.sessions?.["0-0"] && doc.querySelector("#start-workout").textContent.trim() === "Start workout" && !doc.querySelector("[data-restart-day]"));
  check("the workout clock is back to 0:00", doc.querySelector("#workout-clock").textContent === "0:00");
  check("focus exited and the transient set cursor cleared", !takeover() && window.eval("flowNextKey")===null && window.eval("flowRestingKey")===null);
  check("no reset is left pending once the server confirmed it", Object.keys(window.eval("pendingJournalResets")).length === 0);
  click(doc.querySelector("#start-workout"));
  if (doc.querySelector("[data-preflight-start]")) click(doc.querySelector("[data-preflight-start]"));
  await until(takeover);
  await until(() => /Exercise 1 of .* (?:Set|Attempt) 1 of /i.test(doc.querySelector("#cga-work-bar .cga-where")?.textContent ?? ""));
  check("a fresh start opens exercise one, set one", /Exercise 1 of .* (?:Set|Attempt) 1 of /i.test(doc.querySelector("#cga-work-bar .cga-where")?.textContent ?? ""), doc.querySelector("#cga-work-bar .cga-where")?.textContent);
  // --- Reset from the paused view still works ---------------------------------
  click(doc.querySelector("[data-workout-pause]"));
  await until(() => doc.querySelector("[data-restart-day]"));
  check("Reset workout also shows on a paused workout", /Reset workout/.test(doc.querySelector("[data-restart-day]")?.textContent ?? ""));
  window.cgaRestartDay();
  await sleep(1500);
  check("the paused reset also clears the server copy", !(await journal()).sessions?.["0-0"]);
  // --- Reset confirm cancellation and repeated confirm safety (follow-up) --
  click(doc.querySelector("#start-workout"));
  await sleep(50);
  if (doc.querySelector("[data-preflight-skip]")) click(doc.querySelector("[data-preflight-skip]"));
  else if (doc.querySelector("[data-preflight-start]")) click(doc.querySelector("[data-preflight-start]"));
  await until(takeover);
  const reopenGear = async () => { click(doc.querySelector("#cga-work-bar [data-cga-settings]")); await until(() => doc.querySelector("#cga-settings-modal")); };
  const closeGearX = () => click(doc.querySelector("#cga-settings-modal .cga-modal-x"));
  await reopenGear();
  click(doc.querySelector("#cga-settings-modal [data-restart-day]"));
  await until(() => /Tap again/.test(doc.querySelector("#cga-settings-modal [data-restart-day]")?.textContent ?? ""));
  doc.getElementById("cga-settings-modal").dispatchEvent(new window.Event("cancel", { cancelable: true }));
  await sleep(30);
  check("Escape during the reset confirm step closes settings, disarms and keeps the workout",
    !doc.getElementById("cga-settings-modal") && window.eval("cgaRestartArmed") === null &&
    !!window.eval("state").sessions["0-0"] && !doc.body.classList.contains("cga-modal-open"),
    `dialog=${!!doc.getElementById("cga-settings-modal")} armed=${window.eval("cgaRestartArmed")} session=${!!window.eval("state").sessions["0-0"]}`);
  await reopenGear();
  check("reopening settings after Escape shows Reset workout again, not the armed state",
    doc.querySelector("#cga-settings-modal [data-restart-day]")?.textContent.trim() === "Reset workout" &&
    !!window.eval("state").sessions["0-0"]);
  click(doc.querySelector("#cga-settings-modal [data-restart-day]"));
  await until(() => /Tap again/.test(doc.querySelector("#cga-settings-modal [data-restart-day]")?.textContent ?? ""));
  closeGearX();
  await sleep(30);
  check("the header X during the reset confirm step closes settings, disarms and keeps the workout",
    !doc.getElementById("cga-settings-modal") && window.eval("cgaRestartArmed") === null &&
    !!window.eval("state").sessions["0-0"] && !doc.body.classList.contains("cga-modal-open") && doc.body.style.top === "");
  await reopenGear();
  check("reopening settings after X shows Reset workout again, not the armed state",
    doc.querySelector("#cga-settings-modal [data-restart-day]")?.textContent.trim() === "Reset workout");
  await window.eval(`(() => {
    window.__jsdomResetCalls = { queue: 0, notify: 0 };
    const originalQueue = queueJournalReset;
    queueJournalReset = function(key) { window.__jsdomResetCalls.queue++; return originalQueue(key); };
    const originalNotify = notify;
    notify = function(message) { if (/Day restarted/i.test(message)) window.__jsdomResetCalls.notify++; return originalNotify(message); };
  })()`);
  const historyBeforeDouble = window.history.length;
  click(doc.querySelector("#cga-settings-modal [data-restart-day]"));
  await until(() => /Tap again/.test(doc.querySelector("#cga-settings-modal [data-restart-day]")?.textContent ?? ""));
  const confirmReset = doc.querySelector("#cga-settings-modal [data-restart-day]");
  click(confirmReset);
  click(confirmReset);
  window.cgaRestartDay();
  window.cgaRestartDay();
  await until(() => !window.eval("state").sessions["0-0"]);
  await sleep(50);
  const doubleCalls = window.eval("JSON.stringify(window.__jsdomResetCalls)");
  check("confirming Reset workout twice quickly executes exactly one reset and one notification",
    doubleCalls === JSON.stringify({ queue: 1, notify: 1 }) &&
    !window.eval("state").sessions["0-0"] && window.eval("cgaRestartArmed") === null &&
    doc.body.style.top === "" && !doc.body.classList.contains("cga-modal-open") &&
    !doc.getElementById("cga-settings-modal") && window.history.length === historyBeforeDouble,
    `calls=${doubleCalls} session=${!!window.eval("state").sessions["0-0"]} locked=${doc.body.classList.contains("cga-modal-open")}`);
  await sleep(1500);
  check("no duplicate record remains after repeated confirm or on the server",
    !(await journal()).sessions?.["0-0"] && !window.eval("state").sessions["0-0"] &&
    Object.keys(window.eval("pendingJournalResets")).length === 0);
  // --- A day with a logged set but no clock (older data) can still pause ----
  window.eval("state").sessions["0-0"] = { sets: { squat: { 0: { load: "215", value: "3", rpe: "6.5", done: true } } }, note: "" };
  window.render();
  await until(() => doc.querySelector("[data-workout-pause]"));
  check("a day with sets but no clock shows Pause", doc.querySelector("[data-workout-pause]")?.textContent === "Pause");
  click(doc.querySelector("[data-workout-pause]"));
  await until(() => doc.querySelector("[data-restart-day]"));
  check("Pause there leaves the card and shows Reset workout and Resume",
    !takeover() && !!doc.querySelector("[data-restart-day]") && doc.querySelector("[data-workout-pause]")?.textContent === "Resume");
  window.close();
} finally {
  server.kill();
}
console.log(failed ? `${failed} check(s) failed` : "All restart-day and swap-button checks passed");
process.exit(failed ? 1 : 0);

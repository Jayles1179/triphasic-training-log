// End-of-workout flow (Jason, 2026-12-21), real app in jsdom:
// last set logged -> full-screen Session notes (existing duration /
// Avg RPE / volume / Apple Health / Finish nodes relocated, same ids);
// Back returns to the workout with notes intact and a Finish/session
// notes affordance; editing a set and re-completing returns to notes;
// Finish -> full-screen summary numbers; X closes to programs/home
// with the session saved. Incomplete finish via the Finish menu and
// skipping the final set are covered, plus a superset day's last set.
//
// Run: node end-workout-flow.check.mjs (exit 0 = all checks passed)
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
function type(window, input, value) {
  input.value = value;
  input.dispatchEvent(new window.Event("input", { bubbles: true }));
}
function click(window, element) {
  element.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
}
function completeCard(window, card) {
  for (const input of card.querySelectorAll("input[data-field]")) {
    const value = input.dataset.field === "load" ? "100"
      : input.dataset.field === "rpe" ? "7" : "5";
    type(window, input, value);
  }
  click(window, card.querySelector("[data-next-set]"));
}
const openCards = doc => [...doc.querySelectorAll(".set-card:not(.recorded)")];
const synced = window => window.document.querySelector("#journal-status").textContent === "Log synced";

// Static contract: shared components, circuit score relocation, CSS.
const app = readFileSync(new URL("../production-source/web/app.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../production-source/web/style.css", import.meta.url), "utf8");
check("notes screen relocates the existing finish nodes (incl. circuit score)",
  app.includes('take(".circuit-score")') && app.includes('take(".finish-row")') &&
  app.includes('panel.querySelector("#notes")') && app.includes('panel.querySelector("#finish")'));
check("end screens are full-screen, safe-area aware, Coach bubble hidden",
  css.includes(".cga-end-screen{position:fixed;inset:0") &&
  css.includes("env(safe-area-inset-bottom)") &&
  css.includes("body.cga-end-notes .pulse-pt-bubble"));
check("summary X and notes Back are labelled 48px+ targets",
  app.includes('aria-label="Close summary and return to programs"') &&
  app.includes('aria-label="Back to workout to review or change a set"') &&
  css.includes(".cga-end-close{") && css.includes("width:52px;height:52px"));
check("summary X stays visible while scrolling and clears the title",
  /\.cga-end-close\{position:fixed;/.test(css) &&
  /\.cga-end-summary \.cga-end-head\{[^}]*padding-right:64px/.test(css) &&
  /\.cga-end-summary \.cga-end-head h2\{[^}]*font-size:clamp\(/.test(css));
check("notes body reserves the sticky Finish bar height so Volume rests above it",
  /\.cga-end-notes \.cga-end-body\{padding-bottom:calc\(96px \+ env\(safe-area-inset-bottom\)\)\}/.test(css) &&
  /\.cga-end-notes \.actions\{position:sticky;bottom:0/.test(css));
check("phone notes finish row stays inside 390px with shrinkable tracks and inputs",
  /\.cga-end-notes \.finish-row input\{width:100%;min-width:0/.test(css) &&
  /@media\(max-width:520px\)\{\.cga-end-notes \.finish-row\{grid-template-columns:minmax\(0,1fr\) minmax\(0,1fr\)\}/.test(css));

const PORT = 8920 + Math.floor(Math.random() * 60);
const server = await startServer(PORT);
const origin = `http://127.0.0.1:${PORT}`;
try {
  const { window } = await loadPage(origin);
  await until(() => synced(window));
  const doc = window.document;
  const screen = () => doc.querySelector("#cga-end-screen");

  // --- Last-set transition (straight sets day) ---
  let guard = 0;
  while (openCards(doc).length > 1 && guard++ < 60) {
    completeCard(window, openCards(doc)[0]);
    await sleep(30);
  }
  check("no notes screen before the last set", !screen(),
    `${openCards(doc).length} card(s) still open`);
  completeCard(window, openCards(doc)[0]);
  await sleep(150);
  check("last set fills the screen with Session notes",
    !!screen() && screen().classList.contains("cga-end-notes") &&
    doc.body.classList.contains("cga-end-notes") &&
    /Session notes/.test(screen().textContent));
  check("notes screen carries duration, Avg RPE, volume, Apple Health and Finish",
    !!screen().querySelector("#notes") && !!screen().querySelector("#duration") &&
    /Avg RPE/.test(screen().textContent) && /Volume/.test(screen().textContent) &&
    !!screen().querySelector("#send-apple-health")?.checked &&
    !!screen().querySelector("#finish"));
  check("one notes field and one Finish button exist (nodes moved, not duplicated)",
    doc.querySelectorAll("#notes").length === 1 && doc.querySelectorAll("#finish").length === 1);

  // --- Notes persist across Back and re-entry ---
  type(window, screen().querySelector("#notes"), "Tempo felt strong");
  type(window, screen().querySelector("#duration"), "40");
  const health = screen().querySelector("#send-apple-health");
  health.checked = false;
  health.dispatchEvent(new window.Event("change", { bubbles: true }));
  click(window, screen().querySelector("[data-cga-end-back]"));
  await sleep(150);
  check("Back returns to the workout, notes saved, return affordance shown",
    !screen() && !!doc.querySelector("#cga-end-return") &&
    journalState(window).sessions["0-0"].note === "Tempo felt strong");
  click(window, doc.querySelector("#cga-end-return"));
  await sleep(150);
  check("re-entry keeps notes, duration and the Apple Health choice",
    screen()?.querySelector("#notes").value === "Tempo felt strong" &&
    screen()?.querySelector("#duration").value === "40" &&
    screen()?.querySelector("#send-apple-health").checked === false);

  // --- Back, alter a set, re-complete -> notes again, intact ---
  click(window, screen().querySelector("[data-cga-end-back]"));
  await sleep(150);
  const recorded = doc.querySelector(".set-card.recorded");
  click(window, recorded.querySelector("[data-edit-set]"));
  await sleep(50);
  const valueInput = recorded.querySelector('input[data-field="value"]');
  type(window, valueInput, "6");
  click(window, recorded.querySelector("[data-next-set]"));
  await sleep(150);
  check("editing a set and re-completing returns to notes, notes intact",
    !!screen() && screen().classList.contains("cga-end-notes") &&
    screen().querySelector("#notes").value === "Tempo felt strong");

  // --- Finish -> summary; double-tap cannot reopen/double-save ---
  click(window, screen().querySelector("#finish"));
  await sleep(200);
  const summary = screen();
  check("Finish fills the screen with the workout summary",
    !!summary && summary.classList.contains("cga-end-summary") &&
    /Workout complete/.test(summary.textContent));
  check("summary shows duration, Avg RPE, volume and sets completed",
    /40 min/.test(summary.textContent) && /Avg RPE/.test(summary.textContent) &&
    /Volume/.test(summary.textContent) && /Sets completed/.test(summary.textContent) &&
    /Tempo felt strong/.test(summary.textContent), summary.textContent.replace(/\s+/g, " ").slice(0, 300));
  const finishedAt = journalState(window).sessions["0-0"].finished;
  check("session is finished and saved with its note",
    !!finishedAt && journalState(window).sessions["0-0"].note === "Tempo felt strong");
  click(window, doc.querySelector("#finish"));
  await sleep(100);
  check("an immediate second Finish tap does not reopen the session",
    journalState(window).sessions["0-0"].finished === finishedAt && !!screen());

  // --- X closes to home; saved session survives ---
  click(window, screen().querySelector("[data-cga-end-close]"));
  await sleep(200);
  check("X closes the summary and keeps the saved session",
    !screen() && journalState(window).sessions["0-0"].finished === finishedAt &&
    journalState(window).sessions["0-0"].note === "Tempo felt strong");

  // --- Incomplete workout: Finish menu -> notes, Back never traps ---
  window.eval("state.week=0; state.day=1; render();");
  await sleep(150);
  completeCard(window, openCards(doc)[0]);
  await sleep(100);
  check("incomplete workout does not auto-open notes", !screen());
  click(window, doc.querySelector("[data-cga-finish]"));
  await sleep(100);
  click(window, doc.querySelector("[data-cga-menu-finish]"));
  await sleep(150);
  check("Finish menu opens the notes screen with the unfinished line",
    !!screen() && screen().classList.contains("cga-end-notes") &&
    /not logged/.test(screen().querySelector("#cga-unfinished")?.textContent ?? ""));
  click(window, screen().querySelector("[data-cga-end-back]"));
  await sleep(150);
  check("Back from an incomplete finish returns to training, no return banner",
    !screen() && !doc.querySelector("#cga-end-return") && openCards(doc).length > 0);

  // --- Skipping the final open set completes into notes ---
  guard = 0;
  while (openCards(doc).length && guard++ < 60) {
    const skip = openCards(doc)[0].querySelector("[data-skip-set]");
    if (!skip) break;
    click(window, skip);
    await sleep(60);
  }
  await sleep(150);
  check("skipping the last open set opens session notes",
    !!screen() && screen().classList.contains("cga-end-notes") &&
    /skipped/.test(screen().textContent));
  click(window, screen().querySelector("[data-cga-end-back]"));
  await sleep(150);

  // --- Superset day: last A/B set -> notes ---
  window.eval("state.week=4; state.day=1; render();");
  await sleep(200);
  check("superset day renders A/B pair cards",
    !!doc.querySelector('.set-card[data-pair="A"]') && !!doc.querySelector('.set-card[data-pair="B"]'));
  guard = 0;
  while (openCards(doc).length && guard++ < 80) {
    completeCard(window, openCards(doc)[0]);
    await sleep(30);
  }
  await sleep(200);
  check("superset day's last set opens session notes",
    !!screen() && screen().classList.contains("cga-end-notes"),
    `${openCards(doc).length} card(s) still open`);
  window.close();
} finally {
  server.kill();
}
const failed = results.filter(result => !result.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
process.exit(failed.length ? 1 : 0);

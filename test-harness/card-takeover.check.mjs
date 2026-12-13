// Card takeover: once a workout starts, the current set card takes over the
// screen. The header, plan banner, tabs, week/day picker, template setup,
// warm-up, how-to, alternatives, notes, finish and survey are hidden; only the
// timer bar, the progress bar with the "Full workout / edit sets" button and
// the current set stay. "Full workout" brings the whole page back.
// Drives the REAL app (served by ../local-preview.mjs from the production
// build) in jsdom, then checks the stylesheet rules that do the hiding.
// Run from the repo root after building:  node test-harness/card-takeover.check.mjs
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
const PORT = 8779;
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

// --- Stylesheet: the takeover rules hide everything but the card ----------
const css = readFileSync(SOURCE_DIR + "web/style.css", "utf8");
const rule = selector => css.includes(selector);
check("CSS hides the header while taking over", rule("body.cga-takeover header.top"));
check("CSS hides the plan banner and tabs", rule("body.cga-takeover .hero") && rule("body.cga-takeover nav.tabs"));
check("CSS hides the week/day picker and template setup",
  rule("body.cga-takeover .workout-layout>:not(.workout-panel)"));
check("CSS keeps only the timer bar, progress bar and exercise inside the workout",
  rule("body.cga-takeover .workout-panel>:not(.workout-clock):not(#cga-workout-flow):not(.exercise)"));
check("CSS hides how-to and alternatives next to the card",
  rule("body.cga-takeover .workout-panel .exercise>.howto") && rule("body.cga-takeover .workout-panel .exercise>.inline-swaps"));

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
  const body = () => doc.body.classList.contains("cga-takeover");
  const shownCards = () => [...doc.querySelectorAll(".set-card")].filter(card => !card.hidden).length;
  const click = el => el.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
  await until(() => doc.querySelector(".set-card") && doc.querySelector("#start-workout"), 8000);
  const total = doc.querySelectorAll(".set-card").length;

  check("before Start workout the page is normal", !body() && shownCards() === total, `${shownCards()}/${total} sets shown`);
  click(doc.querySelector("#start-workout"));
  await until(body);
  check("Start workout turns the card takeover on", body());
  check("only the current set card shows", shownCards() === 1, `${shownCards()} shown`);
  const toggle = doc.querySelector("[data-cga-full]");
  check("the Full workout / edit sets button is there", toggle?.textContent === "Full workout / edit sets", toggle?.textContent);

  click(toggle);
  await until(() => !body());
  check("Full workout turns the takeover off", !body());
  check("Full workout shows every set again", shownCards() === total, `${shownCards()}/${total}`);

  click(doc.querySelector("[data-cga-full]"));
  await until(body);
  check("Focus mode turns the takeover back on", body() && shownCards() === 1);

  window.location.hash = "#progress";
  await until(() => !body());
  check("leaving the Workouts tab ends the takeover", !body());
  window.close();
} finally {
  server.kill();
}
console.log(failed ? `${failed} check(s) failed` : "All card takeover checks passed");
process.exit(failed ? 1 : 0);

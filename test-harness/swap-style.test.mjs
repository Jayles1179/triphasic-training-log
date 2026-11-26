// Regression harness for style-matched exercise swaps.
// The inline Alternatives row and the Swaps tab order the alternatives to fit
// the day: on explosive (power) days the lightest variations lead so the reps
// can stay fast; on tempo days the heaviest barbell variations lead so the
// slow eccentric can be controlled; strength days keep the authored order.
// Only the order changes — log keys, loads and targets are untouched.
// Drives the REAL app (served by ../local-preview.mjs from the production
// build) inside jsdom. Run: node swap-style.test.mjs
// Exit code 0 = all checks pass, 1 = at least one failure.
import { spawn } from "node:child_process";
import { JSDOM } from "jsdom";

const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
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

const names = list => list.map(option => option.name);
const inlineNames = window =>
  [...window.document.querySelectorAll(".inline-swaps [data-inline-swap] strong")]
    .map(el => el.textContent);
function click(window, element) {
  element.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
}
// Since v20 the Alternatives row is folded shut by default; open an
// exercise's fold before reading its rendered chips.
async function openFold(window, id) {
  const toggle = window.document.querySelector(`[data-swap-fold="${id}"]`);
  if (toggle && toggle.getAttribute("aria-expanded") !== "true") click(window, toggle);
  await until(() =>
    window.document.querySelector(`[data-swap-fold="${id}"]`)?.getAttribute("aria-expanded") === "true" &&
    window.document.querySelectorAll(".inline-swaps [data-inline-swap] strong").length > 0);
}

async function run(port) {
  const server = await startServer(port);
  const origin = `http://127.0.0.1:${port}`;
  try {
    const { window } = await loadPage(origin);
    check("swapChoices is reachable from the page", typeof window.swapChoices === "function");

    // Function-level: ordering rules on synthetic exercises (detail is
    // required by the mapping, as in real prescribed exercises).
    const squat = { id: "squat", detail: "Rest 3–4 min." };
    const deadlift = { id: "deadlift", detail: "Rest about 3 min." };
    const bench = { id: "bench", detail: "Rest 3–4 min." };
    check("squat on a power day leads with the light variations",
      JSON.stringify(names(window.swapChoices(squat, "power"))) ===
      JSON.stringify(["Goblet squat", "Double dumbbell front squat", "Safety squat bar squat", "Barbell front squat"]),
      JSON.stringify(names(window.swapChoices(squat, "power"))));
    check("squat on a tempo day leads with the heavy barbell variations",
      JSON.stringify(names(window.swapChoices(squat, "tempo"))) ===
      JSON.stringify(["Safety squat bar squat", "Barbell front squat", "Goblet squat", "Double dumbbell front squat"]),
      JSON.stringify(names(window.swapChoices(squat, "tempo"))));
    check("deadlift on a power day leads with the dumbbell deadlift",
      JSON.stringify(names(window.swapChoices(deadlift, "power"))) ===
      JSON.stringify(["Dumbbell deadlift", "Hex-bar deadlift", "Barbell block pull", "Barbell Romanian deadlift"]),
      JSON.stringify(names(window.swapChoices(deadlift, "power"))));
    check("deadlift on a tempo day leads with the heavy pulls",
      JSON.stringify(names(window.swapChoices(deadlift, "tempo"))) ===
      JSON.stringify(["Barbell block pull", "Barbell Romanian deadlift", "Hex-bar deadlift", "Dumbbell deadlift"]),
      JSON.stringify(names(window.swapChoices(deadlift, "tempo"))));
    check("bench on a strength day keeps the authored order",
      JSON.stringify(names(window.swapChoices(bench, "strength"))) ===
      JSON.stringify(["Flat dumbbell bench press", "Dumbbell floor press", "Push-up"]));
    check("no style and no flags keeps the authored order",
      JSON.stringify(names(window.swapChoices(squat))) ===
      JSON.stringify(["Safety squat bar squat", "Barbell front squat", "Goblet squat", "Double dumbbell front squat"]));
    check("reordering keeps the same log keys",
      JSON.stringify(window.swapChoices(squat, "power").map(o => o.logKey).sort()) ===
      JSON.stringify(window.swapChoices(squat, "tempo").map(o => o.logKey).sort()));

    // Rendered: Week 1 (tempo), Day 1 — squat Alternatives in the workout.
    await openFold(window, "squat");
    check("rendered Week 1 squat Alternatives are the heavy-first top 3",
      JSON.stringify(inlineNames(window)) ===
      JSON.stringify(["Safety squat bar squat", "Barbell front squat", "Goblet squat"]),
      JSON.stringify(inlineNames(window)));

    // Rendered: switch to Week 5 (power) — the same row reorders light-first.
    click(window, window.document.querySelector('[data-week="4"]'));
    await openFold(window, "squat");
    await until(() => inlineNames(window)[0] === "Goblet squat");
    check("rendered Week 5 squat Alternatives lead light-first",
      JSON.stringify(inlineNames(window)) ===
      JSON.stringify(["Goblet squat", "Double dumbbell front squat", "Safety squat bar squat"]),
      JSON.stringify(inlineNames(window)));

    // Rendered: Day 3 (deadlift) on Week 1 tempo vs Week 5 power.
    click(window, window.document.querySelector('[data-week="0"]'));
    click(window, window.document.querySelector('[data-day="2"]'));
    await openFold(window, "deadlift");
    await until(() => inlineNames(window).length === 3);
    check("rendered Week 1 deadlift Alternatives are the heavy-first top 3",
      JSON.stringify(inlineNames(window)) ===
      JSON.stringify(["Barbell block pull", "Barbell Romanian deadlift", "Hex-bar deadlift"]),
      JSON.stringify(inlineNames(window)));
    click(window, window.document.querySelector('[data-week="4"]'));
    await openFold(window, "deadlift");
    await until(() => inlineNames(window)[0] === "Dumbbell deadlift");
    check("rendered Week 5 deadlift Alternatives lead with the dumbbell deadlift",
      JSON.stringify(inlineNames(window)) ===
      JSON.stringify(["Dumbbell deadlift", "Hex-bar deadlift", "Barbell block pull"]),
      JSON.stringify(inlineNames(window)));

    window.close();
  } finally {
    server.kill();
  }
}

await run(8793);
const failed = results.filter(result => !result.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
process.exit(failed.length ? 1 : 0);

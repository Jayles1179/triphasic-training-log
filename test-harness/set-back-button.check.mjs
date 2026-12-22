// Back button for set corrections (Jason, 2026-12-22), real app in jsdom:
// the active set card offers "Previous set" once a set is logged; it
// reopens the nearest logged set (repeat taps step further back), the
// logged values are shown for correction, saving a correction keeps every
// other set and returns to the open set; no button on the first set.
//
// Run: node set-back-button.check.mjs (exit 0 = all checks passed)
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

const app = readFileSync(new URL("../production-source/web/app.js", import.meta.url), "utf8");
const css = readFileSync(new URL("../production-source/web/style.css", import.meta.url), "utf8");
check("Previous set reuses the Fix path and is a labelled 44px target",
  app.includes('class="button cga-prev-set" data-cga-fix=') &&
  app.includes('aria-label="Back to the previous set to review or correct it"') &&
  /\.cga-prev-set\{[^}]*min-height:44px/.test(css));

const PORT = 8980 + Math.floor(Math.random() * 15);
const server = await startServer(PORT);
const origin = `http://127.0.0.1:${PORT}`;
try {
  const { window } = await loadPage(origin);
  await until(() => synced(window));
  const doc = window.document;
  const prev = () => doc.querySelector(".cga-prev-set");
  const focusCard = () => doc.querySelector(".set-card.cga-focus-card") ?? openCards(doc)[0];
  const rowsOf = () => {
    const st = journalState(window);
    const record = st?.sessions?.[`${st.week}-${st.day}`] ?? {};
    return record.sets ?? {};
  };
  // Start: no back button before anything is logged.
  window.eval("cgaApplyWorkoutFocus && cgaApplyWorkoutFocus(false)");
  check("no Previous set before a set is logged", !prev());

  const first = openCards(doc)[0];
  const logKey = first.dataset.rowLogKey;
  completeCard(window, first);
  await sleep(80);
  completeCard(window, openCards(doc)[0]);
  await sleep(120);
  const before = JSON.stringify(rowsOf());
  check("Previous set appears after logging", !!prev());

  click(window, prev());
  await sleep(120);
  let where = doc.querySelector(".cga-where")?.textContent ?? "";
  check("first tap reopens the last logged set for correction",
    /fixing a logged set/.test(where) && / 2 of /.test(where), where);
  click(window, prev());
  await sleep(120);
  where = doc.querySelector(".cga-where")?.textContent ?? "";
  check("second tap steps back to the set before it", / 1 of /.test(where) && /fixing/.test(where), where);
  check("no Previous set on the very first set", !prev());
  check("stepping back changes no logged data", JSON.stringify(rowsOf()) === before);

  const fixCard = [...doc.querySelectorAll(".set-card.recorded")].find(card =>
    card.dataset.rowLogKey === logKey && card.dataset.rowSet === "0");
  check("the reopened set shows its logged value",
    fixCard?.querySelector('input[data-field="value"]')?.value === "5");
  const edit = fixCard.querySelector("[data-edit-set]");
  if (edit && !fixCard.classList.contains("editing")) click(window, edit);
  type(window, fixCard.querySelector('input[data-field="value"]'), "9");
  click(window, fixCard.querySelector("[data-next-set]"));
  await sleep(200);
  const rows = rowsOf()[logKey] ?? {};
  const old = JSON.parse(before)[logKey] ?? {};
  // Stored in the exercise's base unit (broad jump: inches), so compare to
  // the value before the fix rather than the typed feet.
  check("the correction is saved", rows[0]?.done === true && rows[0]?.value !== old[0]?.value &&
    Number(rows[0]?.value) === Number(old[0]?.value) * 9 / 5, `${old[0]?.value} -> ${rows[0]?.value}`);
  check("the other logged set is untouched", JSON.stringify(rows[1]) === JSON.stringify(old[1]));
  where = doc.querySelector(".cga-where")?.textContent ?? "";
  check("after saving, the open set is back in front", !/fixing/.test(where) && / 3 of /.test(where), where);
  window.close();
} finally {
  server.kill();
}
const failed = results.filter(result => !result.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
process.exit(failed.length ? 1 : 0);

// Reproduction + regression harness for the Triphasic Training Log "Done button" issue.
// Drives the REAL app (served by ../local-preview.mjs from the production build)
// inside jsdom. Run: node done-flow.test.mjs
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

// Load the app page in jsdom. Options:
//   gateFirstGet: hold the first GET /api/journal until releaseGate() is called,
//   so a test can be "mid-typing" when the initial sync completes.
async function loadPage(origin, { gateFirstGet = false } = {}) {
  let releaseGate = () => {};
  const gate = new Promise(resolve => { releaseGate = resolve; });
  let getCount = 0;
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
        const method = (init.method || "GET").toUpperCase();
        if (gateFirstGet && method === "GET" && url.pathname === "/api/journal" && getCount++ === 0) {
          await gate;
        }
        return nodeFetch(url, { ...init, headers });
      };
    }
  });
  const { window } = dom;
  const ready = await until(() => window.document.querySelector(".set-card"), 8000);
  if (!ready) throw new Error("app did not render set cards");
  return { dom, window, releaseGate };
}

const journalState = window =>
  JSON.parse(window.localStorage.getItem("triphasic-training-journal-v2:jason") || "{}").state;
const squatRow = (window, set) =>
  window.document.querySelector(`[data-row-log-key="squat"][data-row-set="${set}"]`);
const field = (window, set, name) =>
  squatRow(window, set).querySelector(`input[data-field="${name}"]`);
function type(window, input, value) {
  input.value = value;
  input.dispatchEvent(new window.Event("input", { bubbles: true }));
}
function click(window, element) {
  element.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
}
const statusOf = (window, set) => squatRow(window, set).querySelector(".set-status").textContent;
const synced = window => window.document.querySelector("#journal-status").textContent === "Log synced";

// ---------------------------------------------------------------------------
// Phase 1: regression test for the Done-button data-loss bug.
// Root cause (found by tracing sync traffic): synchronizeJournal() assigned
// the server response object to journalBase and merged that same object into
// the live state, so state and journalBase shared mutable objects. Any edit
// (a typed draft, a Done tap) silently changed journalBase too, the next sync
// computed an empty patch, sent a GET instead of a PATCH, and overwrote the
// local edits with the older server journal — the logged set vanished or
// reverted to a draft within a second. The fix deep-clones the snapshot:
// journalBase = structuredClone(remote).
// This phase types a set while the initial sync is still in flight (so the
// draft is merged in from the first response), then taps Done and checks the
// logged set survives the syncs that follow. Event order includes the
// pointerdown/focusout/pointerup sequence of a real tap for good measure.
// ---------------------------------------------------------------------------
async function reproTest(port) {
  console.log("\n--- Phase 1: Done after typing during the initial sync (data-loss regression) ---");
  const server = await startServer(port);
  const origin = `http://127.0.0.1:${port}`;
  try {
    const { window, releaseGate } = await loadPage(origin, { gateFirstGet: true });
    // The new pre-start overview hides set inputs until Review all sets is expanded.
    // Exercise the real visible logging path, not a hidden input that cannot receive focus.
    const review = window.document.querySelector("[data-cga-preview]");
    click(window, review);
    check("repro setup: review exposes editable sets", review.getAttribute("aria-expanded") === "true");
    // Type a full valid set while the initial journal sync is still in flight.
    field(window, 0, "load").focus();
    type(window, field(window, 0, "load"), "215");
    field(window, 0, "value").focus();
    type(window, field(window, 0, "value"), "3");
    field(window, 0, "rpe").focus();
    type(window, field(window, 0, "rpe"), "7");
    const rpeInput = field(window, 0, "rpe");
    check("repro setup: the RPE input has focus before sync", window.document.activeElement === rpeInput);
    // Let the initial sync finish while focus is in the RPE input.
    releaseGate();
    const settled = await until(() => synced(window));
    check("repro setup: initial sync completed while typing", settled);
    check("repro setup: redraw was deferred (typed nodes not replaced)",
      field(window, 0, "rpe") === rpeInput && rpeInput.isConnected);
    // The tap, in browser order.
    const doneButton = squatRow(window, 0).querySelector("[data-next-set]");
    doneButton.dispatchEvent(new window.Event("pointerdown", { bubbles: true }));
    rpeInput.dispatchEvent(new window.FocusEvent("focusout", { bubbles: true }));
    await sleep(80); // the focusout-deferred redraw gets its chance to run here
    const buttonReplaced = !doneButton.isConnected;
    doneButton.dispatchEvent(new window.Event("pointerup", { bubbles: true }));
    click(window, doneButton); // dispatched to whatever node the press began on
    await sleep(150);
    const row = journalState(window)?.sessions?.["0-0"]?.sets?.squat?.["0"];
    check("no DOM replacement ate the tap (Done button node intact)",
      !buttonReplaced, buttonReplaced ? "button was replaced mid-gesture" : "button node survived");
    check("Done tap logs the set (done=true, status 'Set logged')",
      row?.done === true && statusOf(window, 0) === "Set logged",
      `done=${row?.done}, status=${JSON.stringify(statusOf(window, 0))}`);
    check("entered values still visible after the tap settles",
      field(window, 0, "load").value === "215" &&
      field(window, 0, "value").value === "3" &&
      field(window, 0, "rpe").value === "7");
    window.close();
  } finally {
    server.kill();
  }
}

// ---------------------------------------------------------------------------
// Phase 2: functional suite for the Done flow (spec cases a-f).
// ---------------------------------------------------------------------------
async function functionalSuite(port) {
  console.log("\n--- Phase 2: Done-flow functional suite ---");
  const server = await startServer(port);
  const origin = `http://127.0.0.1:${port}`;
  try {
    const { window } = await loadPage(origin);
    await until(() => synced(window));
    click(window, window.document.querySelector("[data-cga-preview]"));

    // (a) valid weighted row: 215 lb / 3 reps / RPE 7
    type(window, field(window, 0, "load"), "215");
    type(window, field(window, 0, "value"), "3");
    type(window, field(window, 0, "rpe"), "7");
    click(window, squatRow(window, 0).querySelector("[data-next-set]"));
    let row = journalState(window).sessions["0-0"].sets.squat["0"];
    check("(a) Done logs a valid weighted set with exact values",
      row.done === true && row.load === "215" && row.value === "3" && row.rpe === "7",
      JSON.stringify(row));
    check("(a) row shows 'Set logged', keeps values visible, marked recorded",
      statusOf(window, 0) === "Set logged" &&
      field(window, 0, "load").value === "215" && field(window, 0, "value").value === "3" &&
      field(window, 0, "rpe").value === "7" &&
      squatRow(window, 0).classList.contains("recorded"));
    const restLabel = window.document.querySelector("#rest-label").textContent;
    const restTimer = window.document.querySelector("#timer").textContent;
    check("(a) rest banner starts for the logged set",
      restLabel.includes("Back squat") && restTimer !== "0:00" &&
      window.document.querySelector("#stop-rest").hidden === false,
      `label=${JSON.stringify(restLabel)} timer=${restTimer}`);

    // (b) missing RPE must not confirm. Since the survey-fix prefill
    // (triphasic/v31), set 2's RPE field arrives pre-filled from set 1 —
    // so the missing-RPE case is now the trainee clearing that field:
    // an EMPTY RPE field must still block Done, exactly as before.
    type(window, field(window, 1, "load"), "220");
    type(window, field(window, 1, "value"), "3");
    type(window, field(window, 1, "rpe"), "");
    click(window, squatRow(window, 1).querySelector("[data-next-set]"));
    row = journalState(window).sessions["0-0"].sets.squat["1"];
    check("(b) Done with missing RPE does not confirm the set",
      !row?.done && statusOf(window, 1).includes("RPE"),
      `done=${row?.done}, status=${JSON.stringify(statusOf(window, 1))}`);
    check("(b) focus moves to the missing RPE input",
      window.document.activeElement === field(window, 1, "rpe"));

    // (c) 0 lb bodyweight on a weighted row
    type(window, field(window, 1, "load"), "0");
    type(window, field(window, 1, "rpe"), "6");
    click(window, squatRow(window, 1).querySelector("[data-next-set]"));
    row = journalState(window).sessions["0-0"].sets.squat["1"];
    check("(c) 0 lb bodyweight row logs successfully",
      row.done === true && row.load === "0" && statusOf(window, 1) === "Set logged",
      JSON.stringify(row));

    // (d) a draft in the next set survives confirming the previous set
    type(window, field(window, 2, "load"), "225");
    type(window, field(window, 2, "value"), "3");
    type(window, field(window, 2, "rpe"), "7");
    type(window, field(window, 3, "load"), "230"); // draft only
    click(window, squatRow(window, 2).querySelector("[data-next-set]"));
    const draft = journalState(window).sessions["0-0"].sets.squat["3"];
    check("(d) next-set draft survives confirming the previous set",
      journalState(window).sessions["0-0"].sets.squat["2"].done === true &&
      draft?.load === "230" && !draft?.done && field(window, 3, "load").value === "230",
      `draft=${JSON.stringify(draft)}`);

    // (e) values survive timer ticks and a forced sync redraw
    await sleep(1100); // several 250 ms rest-timer ticks
    check("(e) values and logged state survive timer ticks",
      field(window, 0, "load").value === "215" && statusOf(window, 0) === "Set logged");
    await until(() => synced(window));
    const patch = await fetch(origin + "/api/journal", {
      method: "PATCH",
      headers: { Origin: origin, "Content-Type": "application/json" },
      body: JSON.stringify({ sessions: { "0-1": { note: "harness-probe" } } })
    });
    if (!patch.ok) throw new Error("probe PATCH failed: " + patch.status);
    window.dispatchEvent(new window.Event("focus")); // triggers a sync + synced redraw
    await until(() => synced(window));
    await sleep(100);
    check("(e) values and 'Set logged' survive a forced sync redraw",
      field(window, 0, "load").value === "215" && field(window, 0, "value").value === "3" &&
      field(window, 0, "rpe").value === "7" && statusOf(window, 0) === "Set logged");
    const active = window.document.activeElement;
    check("(e) focus is restored to the visible next row's Done button after the redraw",
      active?.hasAttribute?.("data-next-set") &&
      active.closest(".set-card")?.dataset.rowSet === "3" &&
      !active.closest(".set-card").hidden,
      `active=${active?.tagName}.${active?.className} row=${active?.closest?.(".set-card")?.dataset.rowSet}`);

    // Focus mode collapses completed rows, and the full view restores editing.
    check("(g) completed rows are collapsed and the next set stays visible",
      squatRow(window,0).hidden && squatRow(window,2).hidden && !squatRow(window,3).hidden);
    click(window,window.document.querySelector("[data-cga-full]"));
    check("(g) full-workout toggle reveals completed rows for editing",
      !squatRow(window,0).hidden && !squatRow(window,2).hidden);
    // (f) correcting a logged value returns the row to draft until reconfirmed
    type(window, field(window, 0, "rpe"), "7.5");
    row = journalState(window).sessions["0-0"].sets.squat["0"];
    check("(f) editing a logged value returns the row to draft",
      row.done === false && row.rpe === "7.5" && statusOf(window, 0) === "Draft saved" &&
      !squatRow(window, 0).classList.contains("recorded"),
      `done=${row.done}, status=${JSON.stringify(statusOf(window, 0))}`);
    click(window, squatRow(window, 0).querySelector("[data-next-set]"));
    row = journalState(window).sessions["0-0"].sets.squat["0"];
    check("(f) Done reconfirms the corrected set",
      row.done === true && row.rpe === "7.5" && statusOf(window, 0) === "Set logged");

    window.close();
  } finally {
    server.kill();
  }
}

await reproTest(8791);
await functionalSuite(8792);
const failed = results.filter(result => !result.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
process.exit(failed.length ? 1 : 0);

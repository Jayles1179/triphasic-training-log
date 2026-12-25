// Behavioral production-smoke fixture for the reset deletion intent.
// It loads the served shell in a disposable DOM, records a pending reset
// through the real journal client, then reloads with the saved cache and
// proves the deletion is transmitted with valid page context and revision.
import assert from "node:assert/strict";
import {JSDOM} from "jsdom";
import {mockJournalResponse} from "./mock-journal-response.mjs";

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const waitFor = async (condition, message, timeout = 12000) => {
  const until = Date.now() + timeout;
  while (!condition() && Date.now() < until) await sleep(25);
  assert.ok(condition(), message);
};

function attachWindow(shim, window) {
  window.CSS ??= {};
  window.CSS.escape ??= value => String(value).replace(/[^a-z0-9_-]/gi, char => "\\" + char);
  window.Element.prototype.scrollIntoView ??= () => {};
  window.structuredClone = structuredClone;
  window.fetch = async (path, init) => {
    if (path === "/api/journal") return mockJournalResponse(shim.window, shim.state, init, patch => {
      shim.patches.push(patch);
      shim.state = window.mergeJournal(shim.state, patch);
      return shim.state;
    });
    return new Response(null, {status: 404});
  };
}

export async function checkPendingResetPersistence(shellHTML, origin) {
  const shim = {state: {sessions: {"0-0": {sets: {squat: {0: {load: 135, value: 5, rpe: 7, done: true}}}, note: "pending reset smoke"}}, conditioning: {}}, patches: [], window: null};
  const makeWindow = seed => {
    const dom = new JSDOM(shellHTML, {
      url: origin + "/",
      resources: "usable",
      runScripts: "dangerously",
      pretendToBeVisual: true,
      beforeParse(window) {
        shim.window = window;
        attachWindow(shim, window);
        if (seed) window.localStorage.setItem(seed.key, seed.value);
      }
    });
    return dom;
  };
  let first, second;
  try {
    first = makeWindow(null);
    const {window} = first;
    await waitFor(() => window.document.querySelector("#journal-status")?.textContent === "Log synced", "Reset fixture journal never loaded");
    const key = "triphasic-training-journal-v2:" + window.document.querySelector('meta[name="journal-account"]').content;
    window.queueJournalReset("0-0");
    window.eval('delete state.sessions["0-0"]');
    assert.equal(window.saveJournalCache(), true, "Reset cache did not save");
    const seeded = window.localStorage.getItem(key);
    assert.ok(seeded, "Restart intent was not written to local storage");
    const saved = JSON.parse(seeded);
    assert.ok(saved.pendingJournalResets?.["0-0"] > 0, "Pending reset was not persisted");
    assert.equal(saved.state.sessions["0-0"], undefined, "Reset left the deleted workout in local state");
    first.window.close();
    first = null;

    second = makeWindow({key, value: seeded});
    const reloaded = second.window;
    await waitFor(() => shim.patches.some(patch => patch.sessions?.["0-0"] === null), "Pending reset did not survive reload and sync");
    await waitFor(() => !Object.hasOwn(shim.state.sessions, "0-0"), "Reset deletion did not reach the journal");
    const after = JSON.parse(reloaded.localStorage.getItem(key) ?? "{}");
    assert.ok(!after.pendingJournalResets?.["0-0"], "Pending reset was not cleared after a successful deletion");
  } finally {
    if (first) first.window.close();
    if (second) second.window.close();
  }
}

// Issue #272 P2: real Chromium loads the built app for a synthetic Tempered
// member, logs 6 reps on the week 2 day 1 max-effort lift, taps the real
// Finish button, and verifies the set and finish sync to /api/journal.
import test from "node:test";
import assert from "node:assert/strict";
import {spawn, spawnSync} from "node:child_process";
import {createServer} from "node:net";
import {mkdtempSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {JSDOM} from "jsdom";

const root = fileURLToPath(new URL("../", import.meta.url));
const sourceDir = join(root, "production-source");
const browser = [process.env.CHROME_PATH, "google-chrome", "chromium", "chromium-browser"]
  .filter(Boolean).find(cmd => spawnSync(cmd, ["--version"], {encoding: "utf8"}).status === 0);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(label, check, timeout = 30000) {
  const deadline = Date.now() + timeout;
  let last;
  while (Date.now() < deadline) {
    try { last = await check(); if (last) return last; } catch (error) { last = error; }
    await sleep(150);
  }
  throw new Error("Timed out waiting for " + label + ": " + (last instanceof Error ? last.message : JSON.stringify(last)));
}
const freePort = () => new Promise((resolve, reject) => {
  const server = createServer();
  server.once("error", reject);
  server.listen(0, "127.0.0.1", () => {
    const {port} = server.address();
    server.close(() => resolve(port));
  });
});
const cookieFrom = response => response.headers.getSetCookie().map(value => value.split(";")[0]).join("; ");

test("real Chromium Tempered 6-rep Finish syncs the logged set and stamp", async () => {
  assert.ok(browser, "Chrome/Chromium must be installed for the Tempered Finish gate");
  const port = await freePort(), debugPort = await freePort();
  const origin = "http://127.0.0.1:" + port;
  const profile = mkdtempSync(join(tmpdir(), "cga-tempered-finish-"));
  const logs = [];
  let preview, chrome, ws;
  const cleanup = () => {
    try { ws?.close(); } catch {}
    try { chrome?.kill("SIGKILL"); } catch {}
    try { preview?.kill("SIGKILL"); } catch {}
    try { rmSync(profile, {recursive: true, force: true}); } catch {}
  };
  try {
    preview = spawn(process.execPath, [join(root, "local-preview.mjs"), String(port)], {
      cwd: sourceDir, stdio: ["ignore", "pipe", "pipe"],
      env: {...process.env, APP_PIN: "test-pin", SESSION_SECRET: "tempered-finish-browser-test"}
    });
    preview.stdout.on("data", chunk => logs.push(String(chunk)));
    preview.stderr.on("data", chunk => logs.push(String(chunk)));
    await waitFor("local preview", () => logs.join("").includes(origin) || preview.exitCode !== null);
    assert.equal(preview.exitCode, null, "preview exited early: " + logs.join(""));

    // Synthetic Tempered member through the real station route.
    const created = await (await fetch(origin + "/members", {
      method: "POST", redirect: "manual",
      headers: {"Content-Type": "application/x-www-form-urlencoded"},
      body: new URLSearchParams({action: "create", name: `tempered-finish-${Date.now()}@example.test`, program: "conjugate"})
    })).text();
    const pin = created.match(/their PIN is <strong>(\d{6})<\/strong>/)?.[1];
    assert.ok(pin, "synthetic Tempered member PIN issued");

    const signIn = await fetch(origin + "/signin", {
      method: "POST", redirect: "manual",
      headers: {"Content-Type": "application/x-www-form-urlencoded", Cookie: "route-test=1"},
      body: new URLSearchParams({pin})
    });
    assert.equal(signIn.status, 303, "member sign-in");
    let cookie = cookieFrom(signIn);
    const choiceHTML = await (await fetch(origin + "/programs?p=conjugate", {headers: {Cookie: cookie}, redirect: "manual"})).text();
    const choiceDom = new JSDOM(choiceHTML, {url: origin + "/programs?p=conjugate"});
    const form = choiceDom.window.document.querySelector('form[method="post"][action="/programs"]');
    assert.ok(form, "program confirmation form rendered");
    const fields = new URLSearchParams(new choiceDom.window.FormData(form));
    choiceDom.window.close();
    const chosen = await fetch(origin + "/programs", {
      method: "POST", redirect: "manual", headers: {"Content-Type": "application/x-www-form-urlencoded", Cookie: cookie, Origin: origin},
      body: fields
    });
    assert.equal(chosen.status, 303, "Tempered program selected");
    cookie = [cookie, cookieFrom(chosen)].filter(Boolean).join("; ");

    const firstShell = await (await fetch(origin + "/", {headers: {Cookie: cookie}})).text();
    const accountContext = firstShell.match(/<meta name="account-context" content="([A-Za-z0-9_-]{43})">/)?.[1];
    assert.ok(accountContext, "account context proof present");
    const screened = await (await fetch(origin + "/api/screening", {
      method: "POST",
      headers: {"Content-Type": "application/json", Cookie: cookie, Origin: origin, "X-CGA-Account-Context": accountContext},
      body: JSON.stringify({birthYear: 1990, underage: false, answers: Array(7).fill(false), attested: true})
    })).json();
    assert.equal(screened.status, "cleared", "screening cleared");

    const shell = await (await fetch(origin + "/", {headers: {Cookie: cookie}})).text();
    const journalContext = shell.match(/<meta name="journal-context" content="([A-Za-z0-9_-]{43})">/)?.[1];
    assert.ok(journalContext, "journal context present");
    const headers = {Cookie: cookie, "X-CGA-Journal-Context": journalContext, Origin: origin};
    const before = await fetch(origin + "/api/journal", {headers, cache: "no-store"});
    assert.equal(before.status, 200, "journal read for synthetic seed");
    const revision = before.headers.get("x-cga-journal-revision");
    assert.match(revision ?? "", /^[A-Za-z0-9_-]{43}$/, "journal revision issued");
    await before.text();
    // Seed a started Tempered week 2 day 1 (key 1-0) workout, no finished workouts.
    const seeded = await fetch(origin + "/api/journal", {
      method: "PATCH",
      headers: {...headers, "Content-Type": "application/json", "X-CGA-Journal-Revision": revision},
      body: JSON.stringify({sessions: {"1-0": {band: "high", cycleVersion: 1, workoutStartedAt: Date.now() - 900000, sets: {}}}})
    });
    assert.equal(seeded.status, 200, "started synthetic Tempered session saved: " + await seeded.text());

    chrome = spawn(browser, [
      "--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--no-first-run",
      "--remote-debugging-port=" + debugPort, "--user-data-dir=" + profile, "about:blank"
    ], {stdio: "ignore"});
    await waitFor("Chromium debugging endpoint", async () => {
      const response = await fetch("http://127.0.0.1:" + debugPort + "/json/list");
      return response.ok;
    });
    const targets = await (await fetch("http://127.0.0.1:" + debugPort + "/json/list")).json();
    const target = targets.find(item => item.type === "page");
    assert.ok(target?.webSocketDebuggerUrl, "Chromium page target");
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    let sequence = 0;
    const pending = new Map();
    const pageErrors = [];
    ws.onmessage = event => {
      const message = JSON.parse(event.data);
      if (message.id && pending.has(message.id)) {
        const {resolve, reject} = pending.get(message.id);
        pending.delete(message.id);
        if (message.error) reject(new Error(message.error.message)); else resolve(message.result);
      } else if (message.method === "Runtime.exceptionThrown") {
        pageErrors.push(message.params?.exceptionDetails?.exception?.description ?? message.params?.exceptionDetails?.text ?? "page exception");
      }
    };
    const cdp = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++sequence;
      pending.set(id, {resolve, reject});
      ws.send(JSON.stringify({id, method, params}));
    });
    const evaluate = async expression => {
      const result = await cdp("Runtime.evaluate", {expression, awaitPromise: true, returnByValue: true});
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
      return result.result.value;
    };
    const tap = async selector => {
      const point = await evaluate(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return {missing: true};
        const first = el.getBoundingClientRect();
        if (first.width === 0 || first.height === 0 || first.top < 0 || first.bottom > innerHeight) {
          el.scrollIntoView({block: "center", behavior: "instant"});
        }
        const r = el.getBoundingClientRect();
        return {x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height,
          display: getComputedStyle(el).display, visibility: getComputedStyle(el).visibility,
          parent: el.parentElement?.className, html: el.outerHTML.slice(0, 200)};
      })()`);
      assert.ok(point && point.w > 0 && point.h > 0, `control not tappable: ${selector} ${JSON.stringify(point)}`);
      await cdp("Input.dispatchMouseEvent", {type: "mousePressed", x: point.x, y: point.y, button: "left", clickCount: 1});
      await cdp("Input.dispatchMouseEvent", {type: "mouseReleased", x: point.x, y: point.y, button: "left", clickCount: 1});
      await sleep(60);
    };
    await cdp("Page.enable");
    await cdp("Runtime.enable");
    await cdp("Network.enable");
    await cdp("Network.setCookie", {
      name: "triphasic_session", value: cookie.match(/triphasic_session=([^;]+)/)?.[1], url: origin
    });
    await cdp("Emulation.setDeviceMetricsOverride", {width: 390, height: 844, deviceScaleFactor: 2, mobile: true});
    await cdp("Page.navigate", {url: origin + "/?week=1&day=0#workouts"});
    await waitFor("real index.html shell", async () => (await evaluate("document.readyState")) === "complete" &&
      await evaluate("!!document.querySelector('meta[name=\"journal-context\"]') && !!document.querySelector('#journal-status')"));
    await waitFor("initial app sync", async () => !/Loading your saved log/.test(await evaluate("document.querySelector('#journal-status').textContent")));
    await evaluate("state.week=1;state.day=0;render();");
    await waitFor("Tempered ME rep input", () => evaluate("!!document.querySelector('input[data-exercise=\"conj-deficit-deadlift\"][data-set=\"0\"][data-field=\"value\"]')"), 5000).catch(async error => {
      throw new Error(error.message + " | status=" + await evaluate("document.querySelector('#journal-status')?.textContent") + " | hash=" + await evaluate("location.hash") + " | view=" + await evaluate("document.querySelector('#view')?.textContent?.slice(0,400)"));
    });
    // Log a real top set of 6 reps (target is 3) through the real inputs and Complete Set button.
    await evaluate(`(() => {
      const setValue = (field, value) => {
        const input = document.querySelector('input[data-exercise="conj-deficit-deadlift"][data-set="0"][data-field="' + field + '"]');
        input.value = String(value);
        input.dispatchEvent(new Event("input", {bubbles: true}));
      };
      setValue("load", 135); setValue("value", 6); setValue("rpe", 8);
      const input = document.querySelector('input[data-exercise="conj-deficit-deadlift"][data-set="0"][data-field="value"]');
      const card = input.closest(".set-card");
      card.querySelector("[data-next-set]").click();
    })()`);
    await waitFor("logged 6-rep set locally", () => evaluate("(() => { const r=currentRecord(); return Number(r.sets?.['conj-deficit-deadlift']?.['0']?.value)===6 && r.sets?.['conj-deficit-deadlift']?.['0']?.done===true; })()"), 5000);
    // Tap the real Finish button (and the takeover menu path when shown).
    if (await evaluate("!!document.querySelector('[data-cga-finish]')")) {
      await tap("[data-cga-finish]");
      await waitFor("finish menu", () => evaluate("!!document.querySelector('[data-cga-menu-finish]')"));
      await tap("[data-cga-menu-finish]");
    }
    await waitFor("visible Finish button", () => evaluate("(() => { const el=document.querySelector('#finish'); if (!el) return false; const r=el.getBoundingClientRect(); return r.width>0 && r.height>0; })()"));
    await tap("#finish");
    const savedLocal = await waitFor("local finished record", () => evaluate("(() => { const r=currentRecord(); return r.finished ? {finished:r.finished, meTopReps:r.meTopReps, set:r.sets?.['conj-deficit-deadlift']?.['0']?.value} : null; })()"));
    assert.equal(savedLocal.meTopReps, 6, "finish stamped the real top rep count 6");
    assert.equal(Number(savedLocal.set), 6, "logged set kept 6 reps");
    // Wait for normal journal sync to reach the server and finish; do not call sync manually.
    const savedServer = await waitFor("server journal saved Tempered workout", async () => {
      const response = await fetch(origin + "/api/journal", {headers: {Cookie: cookie, "X-CGA-Journal-Context": journalContext}, cache: "no-store"});
      if (response.status !== 200) return null;
      const journal = await response.json();
      return journal.sessions?.["1-0"]?.finished ? journal : null;
    });
    assert.equal(savedServer.sessions["1-0"].meTopReps, 6, "server keeps the real top rep stamp");
    assert.equal(Number(savedServer.sessions["1-0"].sets["conj-deficit-deadlift"]["0"].value), 6, "server keeps the logged 6-rep set");
    assert.equal(savedServer.sessions["1-0"].meLift, "conj-deficit-deadlift", "server keeps the ME lift stamp");
    const statusText = await evaluate("document.querySelector('#journal-status').textContent");
    assert.doesNotMatch(statusText, /Sync paused/i, "journal does not pause after a valid Tempered finish: " + statusText);
    assert.match(statusText, /Log synced/, "journal reports synced: " + statusText);
    assert.deepEqual(pageErrors, [], "no page exceptions during Tempered finish");
  } finally {
    cleanup();
  }
});

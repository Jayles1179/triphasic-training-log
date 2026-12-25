// #272 D5 P2-1: real Chromium loads the built index.html, taps Finish on a
// started IGNITION novice workout, and the saved journal record, the server
// journal and /api/trainer all carry the resolved activeExercises limit of 6.
// Two over-limit sessions then give Coach's caution.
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
function preFlight(score) {
  return {
    readiness_score: score,
    zone: score <= 2 ? "Recover" : score <= 4 ? "Manage" : score <= 6 ? "Steady" : score <= 8 ? "Sharp" : "Go",
    tags: [], skipped: false, timestamp: "2026-12-01T18:00:00.000Z"
  };
}

test("real Chromium Finish saves the IGNITION novice active limit 6 and /api/trainer warns", async () => {
  assert.ok(browser, "Chrome/Chromium must be installed for the RPE limit finish gate");
  const port = await freePort(), debugPort = await freePort();
  const origin = "http://127.0.0.1:" + port;
  const profile = mkdtempSync(join(tmpdir(), "cga-rpe-finish-"));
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
      env: {...process.env, APP_PIN: "test-pin", SESSION_SECRET: "rpe-finish-browser-test"}
    });
    preview.stdout.on("data", chunk => logs.push(String(chunk)));
    preview.stderr.on("data", chunk => logs.push(String(chunk)));
    await waitFor("local preview", () => logs.join("").includes(origin) || preview.exitCode !== null);
    assert.equal(preview.exitCode, null, "preview exited early: " + logs.join(""));

    // Owner creates a synthetic IGNITION member through the real station route.
    const created = await (await fetch(origin + "/members", {
      method: "POST", redirect: "manual",
      headers: {"Content-Type": "application/x-www-form-urlencoded"},
      body: new URLSearchParams({action: "create", name: `rpe-finish-${Date.now()}@example.test`, program: "ignition"})
    })).text();
    const pin = created.match(/their PIN is <strong>(\d{6})<\/strong>/)?.[1];
    assert.ok(pin, "synthetic IGNITION member PIN issued");

    // Sign in, confirm the program, and complete screening through real routes.
    const signIn = await fetch(origin + "/signin", {
      method: "POST", redirect: "manual",
      headers: {"Content-Type": "application/x-www-form-urlencoded", Cookie: "route-test=1"},
      body: new URLSearchParams({pin})
    });
    assert.equal(signIn.status, 303, "member sign-in");
    let cookie = cookieFrom(signIn);
    const choiceResponse = await fetch(origin + "/programs?p=ignition", {headers: {Cookie: cookie}, redirect: "manual"});
    const choiceHTML = await choiceResponse.text();
    const choiceDom = new JSDOM(choiceHTML, {url: origin + "/programs?p=ignition"});
    const form = choiceDom.window.document.querySelector('form[method="post"][action="/programs"]');
    assert.ok(form, "program confirmation form rendered");
    const fields = new URLSearchParams(new choiceDom.window.FormData(form));
    choiceDom.window.close();
    const chosen = await fetch(origin + "/programs", {
      method: "POST", redirect: "manual", headers: {"Content-Type": "application/x-www-form-urlencoded", Cookie: cookie, Origin: origin},
      body: fields
    });
    assert.equal(chosen.status, 303, "IGNITION program selected");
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

    // Seed two started IGNITION workouts in the real journal. Week 6 day 1 and
    // week 5 day 1, HIGH band, each with one logged effort-8 set.
    const shell = await (await fetch(origin + "/", {headers: {Cookie: cookie}})).text();
    const journalContext = shell.match(/<meta name="journal-context" content="([A-Za-z0-9_-]{43})">/)?.[1];
    const account = shell.match(/<meta name="journal-account" content="([^"]+)">/)?.[1];
    assert.ok(journalContext && account, "journal context and account present");
    const headers = {Cookie: cookie, "X-CGA-Journal-Context": journalContext, Origin: origin};
    const before = await fetch(origin + "/api/journal", {headers, cache: "no-store"});
    assert.equal(before.status, 200, "journal read for synthetic seed");
    const revision = before.headers.get("x-cga-journal-revision");
    assert.match(revision ?? "", /^[A-Za-z0-9_-]{43}$/, "journal revision issued");
    await before.text();
    const startedAt = Date.now() - 900000;
    const entry = () => ({
      duration: 40, band: "high", cycleVersion: 1, workoutStartedAt: startedAt,
      preFlight: preFlight(7),
      sets: {"ig-goblet": {"0": {load: 20, value: 5, rpe: 8, done: true}}}
    });
    const seeded = await fetch(origin + "/api/journal", {
      method: "PATCH",
      headers: {...headers, "Content-Type": "application/json", "X-CGA-Journal-Revision": revision},
      body: JSON.stringify({sessions: {"4-0": entry(), "5-0": entry()}})
    });
    assert.equal(seeded.status, 200, "started synthetic IGNITION sessions saved: " + await seeded.text());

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
    await cdp("Page.navigate", {url: origin + "/"});
    await waitFor("real index.html shell", async () => (await evaluate("document.readyState")) === "complete" &&
      await evaluate("!!document.querySelector('meta[name=\"journal-context\"]') && !!document.querySelector('#journal-status')"));
    await waitFor("initial app sync", async () => !/Loading your saved log/.test(await evaluate("document.querySelector('#journal-status').textContent")));
    // Device-local IGNITION novice setting, as the member chooses it in the app.
    await evaluate(`localStorage.setItem(${JSON.stringify("triphasic-ignition-settings:" + account)}, ${JSON.stringify(JSON.stringify({experience: "novice"}))})`);
    await cdp("Page.navigate", {url: origin + "/?rpe-finish=" + Date.now() + "#workouts"});
    await waitFor("reloaded app shell", async () => (await evaluate("document.readyState")) === "complete" &&
      await evaluate("!!document.querySelector('#journal-status') && document.querySelectorAll('.set-card').length > 0"));
    await waitFor("initial app sync", async () => !/Loading your saved log/.test(await evaluate("document.querySelector('#journal-status').textContent")));

    for (const [week, key] of [[5, "5-0"], [4, "4-0"]]) {
      await evaluate(`state.week=${week};state.day=0;render();`);
      await waitFor(`Finish button for ${key}`, () => evaluate("!!document.querySelector('#finish')"));
      const beforeFinish = await evaluate("(() => { const r=currentRecord(); return {finished:r.finished, band:r.band, caps:activeExercises(getSession(state.week,state.day,r),r).map(e=>e.cap).filter(Number.isFinite)}; })()");
      assert.equal(beforeFinish.finished, undefined, `${key} starts unfinished`);
      assert.ok(beforeFinish.caps.length > 0 && Math.max(...beforeFinish.caps) === 6,
        `${key} activeExercises limit is 6 for novice: ${JSON.stringify(beforeFinish)}`);
      if (await evaluate("!!document.querySelector('[data-cga-finish]')")) {
        await tap("[data-cga-finish]");
        await waitFor("finish menu", () => evaluate("!!document.querySelector('[data-cga-menu-finish]')"));
        await tap("[data-cga-menu-finish]");
      }
      await waitFor(`visible Finish button for ${key}`, () => evaluate("(() => { const el=document.querySelector('#finish'); if (!el) return false; const r=el.getBoundingClientRect(); return r.width>0 && r.height>0; })()"));
      await tap("#finish");
      const savedLocal = await waitFor(`local saved rpeLimit for ${key}`, async () => {
        const value = await evaluate("(() => { const r=currentRecord(); return {finished:!!r.finished, rpeLimit:r.rpeLimit, avgRpe:r.avgRpe}; })()");
        return value.finished && value.rpeLimit ? value : null;
      });
      assert.equal(savedLocal.rpeLimit, 6, `${key} finish saved the resolved limit 6`);
      assert.equal(savedLocal.avgRpe, 8, `${key} finish saved the effort-8 average`);
      await waitFor("finish summary", () => evaluate("!!document.querySelector('[data-cga-end-close]')"));
      await tap("[data-cga-end-close]");
    }

    // Wait for the normal journal sync, then read the server record.
    const savedServer = await waitFor("server journal saved rpeLimit", async () => {
      const response = await fetch(origin + "/api/journal", {headers: {Cookie: cookie, "X-CGA-Journal-Context": journalContext}, cache: "no-store"});
      if (response.status !== 200) return null;
      const journal = await response.json();
      return journal.sessions?.["5-0"]?.rpeLimit === 6 && journal.sessions?.["4-0"]?.rpeLimit === 6 ? journal : null;
    });
    assert.equal(savedServer.sessions["5-0"].rpeLimit, 6);
    assert.equal(savedServer.sessions["4-0"].rpeLimit, 6);
    assert.equal(savedServer.sessions["5-0"].avgRpe, 8);

    const localCache = await evaluate(`(() => {
      const key = Object.keys(localStorage).find(name => name.includes("training-journal-v2"));
      return key ? JSON.parse(localStorage.getItem(key)).state.sessions : null;
    })()`);
    assert.equal(localCache["5-0"].rpeLimit, 6, "local journal cache carries the saved limit");
    assert.equal(localCache["4-0"].rpeLimit, 6);

    // Read the real /api/trainer record and create a check-in plan.
    const trainerRead = await fetch(origin + "/api/trainer", {
      headers: {Cookie: cookie, "X-CGA-Journal-Context": journalContext}, cache: "no-store"
    });
    assert.equal(trainerRead.status, 200, "trainer record read");
    const trainer = await trainerRead.json();
    const stored = trainer.workouts.filter(workout => workout.key === "5-0" || workout.key === "4-0");
    assert.equal(stored.length, 2, "saved workouts present in /api/trainer");
    assert.ok(stored.every(workout => workout.rpeLimit === 6), " /api/trainer carries limit 6");
    const planResponse = await fetch(origin + "/api/trainer", {
      method: "POST",
      headers: {Cookie: cookie, "X-CGA-Journal-Context": journalContext, Origin: origin, "Content-Type": "application/json"},
      body: JSON.stringify({
        id: crypto.randomUUID(), program: "ignition", sessionKey: "6-0",
        fit: "fits", barrier: "none", focus: "none", goal: "strength", minutes: 0,
        exerciseKey: "", exercise: "", change: "Synthetic D5 browser", direction: "Synthetic D5 browser"
      })
    });
    const planText = await planResponse.text();
    assert.equal(planResponse.status, 200, "trainer check-in saved: " + planText);
    const plan = JSON.parse(planText).checkins[0].plan;
    assert.equal(plan.tone, "recovery", "two over-limit novice sessions give a recovery tone");
    assert.match(plan.action, /Review today’s readiness before adding work/);
    assert.match(plan.evidence, /2 of your last 2 sessions recorded high effort/);
    assert.deepEqual(pageErrors, [], "no page exceptions during finish");
  } finally {
    cleanup();
  }
});

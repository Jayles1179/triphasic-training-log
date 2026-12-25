// #259/#258 audit FAIL 8074369383: real Chromium checks the PIVOT Start,
// switch-confirmation, scroll and finished FURNACE corrections through the
// built Worker/app served by local-preview. No fixture markup and no mocked
// app scripts.
import test from "node:test";
import assert from "node:assert/strict";
import {spawn, spawnSync} from "node:child_process";
import {createServer} from "node:net";
import {mkdtempSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const sourceDir = join(root, "production-source");
const browser = [process.env.CHROME_PATH, "google-chrome", "chromium", "chromium-browser"]
  .filter(Boolean).find(cmd => spawnSync(cmd, ["--version"], {encoding: "utf8"}).status === 0);
const DAY = 86400000;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const freePort = () => new Promise((resolve, reject) => {
  const server = createServer();
  server.once("error", reject);
  server.listen(0, "127.0.0.1", () => {
    const {port} = server.address();
    server.close(() => resolve(port));
  });
});
async function waitFor(label, check, timeout = 30000) {
  const deadline = Date.now() + timeout;
  let last;
  while (Date.now() < deadline) {
    try { last = await check(); if (last) return last; } catch (error) { last = error; }
    await sleep(120);
  }
  throw new Error("Timed out waiting for " + label + ": " + (last instanceof Error ? last.message : JSON.stringify(last)));
}
const cookieFrom = response => response.headers.getSetCookie().map(value => value.split(";")[0]).join("; ");
const cookiesFrom = cookie => cookie.split("; ").filter(Boolean).map(part => {
  const index = part.indexOf("=");
  return {name: part.slice(0, index), value: part.slice(index + 1)};
});
const profile = {units: "imperial", birthYear: 1990, experience: "advanced", goals: ["strength"],
  jobTier: 1, daysPerWeek: 4, equipment: "full_gym", minutes: 60, limitations: ["none"]};

test("real Chromium: PIVOT Start keeps RECOVER/bridge sets, confirmation page leaves nothing behind, finished FURNACE stays 20 minutes, and choosing keeps the choice and Confirm in view", async () => {
  assert.ok(browser, "Chrome/Chromium must be installed for the PIVOT real-browser gate");
  const port = await freePort(), debugPort = await freePort();
  const origin = "http://127.0.0.1:" + port;
  const temp = mkdtempSync(join(tmpdir(), "cga-pivot-browser-"));
  const logs = [];
  let preview, chrome, ws;
  const cleanup = () => {
    try { ws?.close(); } catch {}
    try { chrome?.kill("SIGKILL"); } catch {}
    try { preview?.kill("SIGKILL"); } catch {}
    try { rmSync(temp, {recursive: true, force: true}); } catch {}
  };
  try {
    preview = spawn(process.execPath, [join(root, "local-preview.mjs"), String(port)], {
      cwd: sourceDir, stdio: ["ignore", "pipe", "pipe"],
      env: {...process.env, APP_PIN: "test-pin", SESSION_SECRET: "pivot-browser-test"}
    });
    preview.stdout.on("data", chunk => logs.push(String(chunk)));
    preview.stderr.on("data", chunk => logs.push(String(chunk)));
    await waitFor("local preview", () => logs.join("").includes(origin) || preview.exitCode !== null);
    assert.equal(preview.exitCode, null, "preview exited early: " + logs.join(""));

    const createMember = async (name, program) => {
      const response = await fetch(origin + "/members", {
        method: "POST", redirect: "manual",
        headers: {"Content-Type": "application/x-www-form-urlencoded"},
        body: new URLSearchParams({action: "create", name: `${name}-${Date.now()}@example.test`, program, all: "1"})
      });
      const html = await response.text();
      const pin = html.match(/their PIN is <strong>(\d{6})<\/strong>/)?.[1];
      assert.ok(pin, "synthetic member PIN issued");
      const signIn = await fetch(origin + "/signin", {method: "POST", redirect: "manual",
        headers: {"Content-Type": "application/x-www-form-urlencoded", Cookie: "route-test=1"},
        body: new URLSearchParams({pin})});
      assert.equal(signIn.status, 303, "member sign-in");
      let cookie = cookieFrom(signIn);
      const choice = await fetch(origin + "/programs?p=" + program, {headers: {Cookie: cookie}});
      const choiceHTML = await choice.text();
      const proof = choiceHTML.match(/name="context" value="([A-Za-z0-9_-]{43})"/)?.[1];
      assert.ok(proof, "program confirmation proof present");
      const chosen = await fetch(origin + "/programs", {method: "POST", redirect: "manual",
        headers: {"Content-Type": "application/x-www-form-urlencoded", Cookie: cookie, Origin: origin},
        body: new URLSearchParams({p: program, context: proof})});
      assert.equal(chosen.status, 303, "program selected");
      cookie = [cookie, cookieFrom(chosen)].filter(Boolean).join("; ");
      const shell = await (await fetch(origin + "/", {headers: {Cookie: cookie}})).text();
      const accountContext = shell.match(/<meta name="account-context" content="([A-Za-z0-9_-]{43})">/)?.[1];
      assert.ok(accountContext, "account context proof present");
      const apiHeaders = {"Content-Type": "application/json", Cookie: cookie, Origin: origin, "X-CGA-Account-Context": accountContext};
      const screened = await fetch(origin + "/api/screening", {method: "POST", headers: apiHeaders,
        body: JSON.stringify({birthYear: 1990, underage: false, answers: Array(7).fill(false), attested: true})});
      assert.equal(screened.status, 200, "screening saved");
      const savedProfile = await fetch(origin + "/api/profile", {method: "PUT", headers: apiHeaders,
        body: JSON.stringify({profile})});
      assert.equal(savedProfile.status, 200, "profile saved: " + await savedProfile.text());
      return cookie;
    };

    chrome = spawn(browser, [
      "--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--no-first-run",
      "--remote-debugging-port=" + debugPort, "--user-data-dir=" + temp, "about:blank"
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
          html: el.outerHTML.slice(0, 160)};
      })()`);
      assert.ok(point && point.w > 0 && point.h > 0 && point.visibility !== "hidden" && point.display !== "none",
        `control not tappable: ${selector} ${JSON.stringify(point)}`);
      await cdp("Input.dispatchMouseEvent", {type: "mousePressed", x: point.x, y: point.y, button: "left", clickCount: 1});
      await cdp("Input.dispatchMouseEvent", {type: "mouseReleased", x: point.x, y: point.y, button: "left", clickCount: 1});
      await sleep(70);
    };
    await cdp("Page.enable");
    await cdp("Runtime.enable");
    await cdp("Network.enable");
    await cdp("Network.setBypassServiceWorker", {bypass: true});
    const useMember = async cookie => {
      await cdp("Network.clearBrowserCookies");
      for (const item of cookiesFrom(cookie)) await cdp("Network.setCookie", {name: item.name, value: item.value, url: origin});
    };
    const load = async url => {
      await cdp("Page.navigate", {url});
      await waitFor("app shell " + url, async () => (await evaluate("document.readyState")) === "complete" &&
        await evaluate("!!document.querySelector('meta[name=\"program-id\"]') && !!document.querySelector('#journal-status')"));
      await waitFor("initial app sync", async () => !/Loading your saved log/.test(await evaluate("document.querySelector('#journal-status').textContent")));
    };
    const openPivot = async (reason, values = {}, reload = true) => {
      if (reload) await load(origin + "/#trainer");
      else await evaluate(`(() => { location.hash = "trainer"; render(); return true; })()`);
      await waitFor("profile loaded", () => evaluate("typeof cgaAboutState !== 'undefined' && cgaAboutState.loaded === true"));
      await waitFor("PIVOT card", () => evaluate("!!document.querySelector('[data-pivot-open]')"));
      await tap("[data-pivot-open]");
      await waitFor("PIVOT form", () => evaluate("!!document.querySelector('#cga-pivot-form')"));
      await evaluate(`(() => {
        const form = document.querySelector('#cga-pivot-form');
        const radio = form.querySelector('input[name="reason"][value=${JSON.stringify(reason)}]');
        radio.checked = true;
        for (const [name, value] of Object.entries(${JSON.stringify(values)})) {
          const field = form.querySelector('[name="' + name + '"]');
          if (field) field.value = String(value);
        }
        return true;
      })()`);
      await tap(".cga-pivot-submit");
      await waitFor("PIVOT result", () => evaluate("!!document.querySelector('.cga-pivot-result')"));
      const kind = await evaluate("document.querySelector('.cga-pivot-result')?.dataset.pivotKind");
      return kind;
    };
    const confirmPivot = async () => {
      await tap("[data-pivot-confirm]");
    };
    const sessionSets = async () => evaluate(`(() => {
      const r = currentRecord();
      const session = getSession(state.week, state.day, r);
      return {record: {started: r.workoutStartedAt != null || r.circuitStartedAt != null, finished: !!r.finished,
          pivotAdjustment: r.pivotAdjustment?.type ?? null},
        exercises: activeExercises(session, r).map(ex => ({id: ex.id, name: ex.name, sets: ex.sets}))};
    })()`);
    const namedSets = (snapshot, names) => names.map(name => {
      const exercise = snapshot.exercises.find(ex => ex.name === name);
      return exercise ? [exercise.name, exercise.sets] : [name, null];
    });
    const startWithPreflight = async () => {
      await waitFor("Start button", () => evaluate("!!document.querySelector('#start-workout')"));
      await tap("#start-workout");
      await waitFor("Pre-Flight dialog", () => evaluate("!!document.querySelector('#cga-preflight [data-preflight-start]')"));
      await tap("[data-preflight-start]");
      await waitFor("started workout", () => evaluate("(() => { const r = currentRecord(); return r.workoutStartedAt != null && !r.finished; })()"));
    };
    const setSession = async (week, day) => evaluate(`(() => { state.week = ${week}; state.day = ${day}; render(); return true; })()`);

    // --- A. Readiness (RPE) with confirmed RECOVER: sets stay the same on Start.
    let cookie = await createMember("Pivot Recover", "rpe");
    await useMember(cookie);
    await cdp("Emulation.setDeviceMetricsOverride", {width: 390, height: 844, deviceScaleFactor: 2, mobile: true});
    let kind = await openPivot("recovery");
    assert.equal(kind, "recover", "RECOVER recommendation");
    await confirmPivot();
    await waitFor("RECOVER saved and active", () => evaluate("!!document.querySelector('[data-pivot-kind=\"done\"]') && cgaPivot.transitionActive()"));
    await load(origin + "/?week=0&day=0#workouts");
    await setSession(0, 0);
    const recoverBefore = await sessionSets();
    const recoverNames = ["Goblet squat", "Dumbbell bench press"];
    assert.deepEqual(namedSets(recoverBefore, recoverNames),
      [["Goblet squat", 3], ["Dumbbell bench press", 2]], "RECOVER preview before Start");
    await startWithPreflight();
    const recoverAfter = await sessionSets();
    assert.deepEqual(namedSets(recoverAfter, recoverNames),
      [["Goblet squat", 3], ["Dumbbell bench press", 2]], "RECOVER sets after real Start");
    assert.equal(recoverAfter.record.pivotAdjustment, "recover", "Start keeps the RECOVER decision on that workout");

    // --- B. Switch to TEMPERED (conjugate) with a bridge: leave confirmation page clean,
    // then confirm for real and check the bridge sets before and after Start at phone widths.
    cookie = await createMember("Pivot Bridge", "rpe");
    await useMember(cookie);
    // Load the new member first (the old page's pagehide may write its dirty
    // journal cache), then clear device caches so no earlier member's
    // unfinished workout is seen by PIVOT's active-workout guard.
    await load(origin + "/");
    await evaluate("(() => { localStorage.clear(); sessionStorage.clear(); return true; })()");
    await cdp("Emulation.setDeviceMetricsOverride", {width: 320, height: 568, deviceScaleFactor: 2, mobile: true});
    kind = await openPivot("program", {minutes: 60, daysPerWeek: 4});
    assert.equal(kind, "switch", "SWITCH recommendation");
    await evaluate(`(() => { const body = document.querySelector('.cga-pivot-dialog .cga-pivot-body'); if (body) body.scrollTop = body.scrollHeight; window.scrollTo(0, 120); return true; })()`);
    await tap('label.cga-pivot-choice:has(input[value="conjugate"])');
    await waitFor("chosen conjugate with Confirm", () => evaluate("!!document.querySelector('[data-pivot-confirm]') && document.querySelector('.cga-pivot-choice.selected input')?.value === 'conjugate'"));
    const phoneLayout = await evaluate(`(() => {
      const body = document.querySelector('.cga-pivot-dialog .cga-pivot-body');
      const dialog = body.closest('.cga-pivot-dialog');
      const choice = body.querySelector('.cga-pivot-choice.selected');
      const confirm = dialog.querySelector('[data-pivot-confirm]');
      const bodyRect = body.getBoundingClientRect(), dialogRect = dialog.getBoundingClientRect();
      const inRect = (el, rect) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.top >= rect.top - 1 && r.bottom <= rect.bottom + 1; };
      return {scrollTop: body.scrollTop, winY: window.scrollY, choiceVisible: inRect(choice, bodyRect), confirmVisible: inRect(confirm, dialogRect)};
    })()`);
    assert.ok(phoneLayout.scrollTop > 0, "choosing keeps the dialog scroll position: " + JSON.stringify(phoneLayout));
    assert.ok(phoneLayout.choiceVisible && phoneLayout.confirmVisible, "choice and Confirm both visible: " + JSON.stringify(phoneLayout));
    await evaluate("document.querySelector('label.cga-pivot-check:has([data-pivot-bridge])').scrollIntoView({block: 'center'})");
    await tap('label.cga-pivot-check:has([data-pivot-bridge])');
    assert.equal(await evaluate("document.querySelector('[data-pivot-bridge]')?.checked"), true, "bridge chosen");
    await confirmPivot();
    await waitFor("confirmation page", async () => (await evaluate("location.pathname")) === "/programs" &&
      await evaluate("!!document.querySelector('#confirm-program')"));
    assert.equal((await fetch(origin + "/api/pivot", {headers: {Cookie: cookie}}).then(r => r.json())).events.length,
      0, "no PIVOT record before the program switch is confirmed");
    // Leave the confirmation page without confirming: nothing may be left behind.
    await tap('a.finder-link[href="/programs"]');
    await waitFor("programs list after leaving", async () => (await evaluate("location.pathname")) === "/programs" &&
      await evaluate("!document.querySelector('#confirm-program')"));
    await sleep(150);
    assert.equal((await fetch(origin + "/api/pivot", {headers: {Cookie: cookie}}).then(r => r.json())).events.length,
      0, "leaving the confirmation page records no switch or follow-up");
    assert.equal(await evaluate(`sessionStorage.getItem("cga-pivot-pending-switch")`), null, "pending choice cleared on leaving");
    await load(origin + "/");
    const left = await evaluate(`(() => ({
      transitions: Object.keys(localStorage).filter(key => key.startsWith("cga-pivot-transition:")).map(key => localStorage.getItem(key)),
      program: document.querySelector('meta[name="program-id"]')?.content
    }))()`);
    assert.deepEqual(left.transitions, [], "no bridge stored on leaving");
    assert.equal(left.program, "rpe", "member stays on the old program after leaving");

    // Now confirm for real at 390x844.
    await cdp("Emulation.setDeviceMetricsOverride", {width: 390, height: 844, deviceScaleFactor: 2, mobile: true});
    kind = await openPivot("program", {minutes: 60, daysPerWeek: 4});
    assert.equal(kind, "switch", "SWITCH recommendation again");
    await evaluate(`(() => { const body = document.querySelector('.cga-pivot-dialog .cga-pivot-body'); if (body) body.scrollTop = body.scrollHeight; window.scrollTo(0, 100); return true; })()`);
    await tap('label.cga-pivot-choice:has(input[value="conjugate"])');
    await waitFor("chosen conjugate with Confirm (390)", () => evaluate("!!document.querySelector('[data-pivot-confirm]') && document.querySelector('.cga-pivot-choice.selected input')?.value === 'conjugate'"));
    const layout390 = await evaluate(`(() => {
      const body = document.querySelector('.cga-pivot-dialog .cga-pivot-body');
      const dialog = body.closest('.cga-pivot-dialog');
      const choice = body.querySelector('.cga-pivot-choice.selected');
      const confirm = dialog.querySelector('[data-pivot-confirm]');
      const bodyRect = body.getBoundingClientRect(), dialogRect = dialog.getBoundingClientRect();
      const inRect = (el, rect) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.top >= rect.top - 1 && r.bottom <= rect.bottom + 1; };
      return {scrollTop: body.scrollTop, winY: window.scrollY, choiceVisible: inRect(choice, bodyRect), confirmVisible: inRect(confirm, dialogRect)};
    })()`);
    assert.ok(layout390.scrollTop > 0, "390 choosing keeps the dialog scroll position: " + JSON.stringify(layout390));
    assert.ok(layout390.choiceVisible && layout390.confirmVisible, "390 choice and Confirm both visible: " + JSON.stringify(layout390));
    await evaluate("document.querySelector('label.cga-pivot-check:has([data-pivot-bridge])').scrollIntoView({block: 'center'})");
    await tap('label.cga-pivot-check:has([data-pivot-bridge])');
    await confirmPivot();
    await waitFor("confirmation page again", async () => (await evaluate("location.pathname")) === "/programs" &&
      await evaluate("!!document.querySelector('#confirm-program')"));
    await tap('#confirm-program button[type="submit"]');
    await waitFor("switched to conjugate home", async () => (await evaluate("document.readyState")) === "complete" &&
      await evaluate("document.querySelector('meta[name=\"program-id\"]')?.content === 'conjugate' && !!document.querySelector('#journal-status')"));
    await waitFor("bridge active after switch", () => evaluate("cgaPivot.transitionState()?.type === 'bridge' && cgaPivot.transitionState()?.program === 'conjugate'"));
    await waitFor("switch recorded after success", async () => {
      const events = (await fetch(origin + "/api/pivot", {headers: {Cookie: cookie}}).then(r => r.json())).events ?? [];
      return events.length === 1 && events[0].kind === "switch" && events[0].targetProgram === "conjugate" && events[0].bridge === true;
    });
    await waitFor("initial conjugate sync", async () => !/Loading your saved log/.test(await evaluate("document.querySelector('#journal-status').textContent")));
    await setSession(0, 0);
    const bridgeBefore = await sessionSets();
    const bridgeNames = ["Goblet squat", "Dumbbell Romanian deadlift"];
    assert.deepEqual(namedSets(bridgeBefore, bridgeNames),
      [["Goblet squat", 4], ["Dumbbell Romanian deadlift", 2]], "bridge preview before Start");
    await startWithPreflight();
    const bridgeAfter = await sessionSets();
    assert.deepEqual(namedSets(bridgeAfter, bridgeNames),
      [["Goblet squat", 4], ["Dumbbell Romanian deadlift", 2]], "bridge sets after real Start");
    assert.equal(bridgeAfter.record.pivotAdjustment, "bridge", "Start keeps the bridge decision on that workout");

    // --- C. Finished FURNACE workout from before RECOVER stays at its 20-minute clock.
    cookie = await createMember("Pivot Furnace", "furnace");
    await useMember(cookie);
    await cdp("Emulation.setDeviceMetricsOverride", {width: 390, height: 844, deviceScaleFactor: 2, mobile: true});
    await load(origin + "/");
    await evaluate("(() => { localStorage.clear(); sessionStorage.clear(); return true; })()");
    await waitFor("furnace app shell", () => evaluate("!!document.querySelector('meta[name=\"program-id\"]') && document.querySelector('meta[name=\"program-id\"]').content === 'furnace'"));
    const furnaceInfo = await evaluate(`(() => {
      const info = getSession(0, 0, {band: "high"}).furnaceCircuit ?? getSession(0, 0, {}).furnaceCircuit;
      const finished = new Date(Date.now() - 2 * 86400000).toISOString();
      state.sessions["0-0"] = {finished, workoutStartedAt: Date.parse(finished) - 1200000, band: "high", duration: 20,
        circuit: info.id, format: info.format, scoreRounds: 3, scoreReps: 12, sets: {}};
      persist();
      render();
      return {id: info.id, format: info.format};
    })()`);
    assert.ok(furnaceInfo.id, "finished FURNACE circuit record seeded through the app");
    kind = await openPivot("recovery", {}, false);
    assert.equal(kind, "recover", "FURNACE RECOVER recommendation");
    await confirmPivot();
    await waitFor("FURNACE RECOVER active", () => evaluate("!!document.querySelector('[data-pivot-kind=\"done\"]') && cgaPivot.transitionActive()"));
    const furnaceCheck = await evaluate(`(() => {
      const record = state.sessions["0-0"];
      const session = getSession(0, 0, record);
      location.hash = "progress";
      render();
      const log = document.querySelector(".workout-log");
      return {minutes: session.furnaceCircuit?.minutes, band: session.band ?? record.band,
        log: log ? log.textContent : "", html: log ? log.outerHTML : ""};
    })()`);
    assert.equal(furnaceCheck.minutes, 20, "finished FURNACE session still uses the 20-minute clock");
    assert.ok(furnaceCheck.log.includes("20 min clock"), "finished FURNACE history shows 20 min clock: " + furnaceCheck.log.slice(0, 500));
    assert.ok(!furnaceCheck.log.includes("10 min clock"), "finished FURNACE history does not show the shortened 10-minute clock");
    assert.ok(furnaceCheck.html.includes("HIGH"), "finished FURNACE history keeps its original HIGH band");
    assert.deepEqual(pageErrors, [], "no page exceptions during PIVOT browser checks");
  } finally {
    cleanup();
  }
});

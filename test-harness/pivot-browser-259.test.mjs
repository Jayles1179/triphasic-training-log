// #259/#258 audit FAILs 8074369383 and 8075280330: real Chromium checks the
// PIVOT Start, switch-confirmation, deep-link, sync, scroll and FURNACE
// corrections through the built Worker/app served by local-preview. No
// fixture markup and no mocked app scripts.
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
// A fresh synthetic member's first exercise; used to log one real set through
// the app's normal record + persist path before Finish.
const logOneSet = `(() => {
  const r = currentRecord();
  const session = getSession(state.week, state.day, r);
  const ex = activeExercises(session, r)[0];
  const key = ex.logKey ?? ex.id;
  r.sets = r.sets || {};
  r.sets[key] = {...(r.sets[key] || {}), "0": {load: 20, value: 8, rpe: 6, done: true}};
  persist(); render();
  return {key, name: ex.name};
})()`;
// Tempered (conjugate) tops its ME ramp at five reps; keep the synthetic set
// inside that program's own limit so this PIVOT test exercises sync, not the
// separate Coach #272 meTopReps refusal.
const logOneSetConjugate = logOneSet.replace('value: 8', 'value: 5').replace('rpe: 6', 'rpe: 5');

test("real Chromium: PIVOT sync, deep link, confirmations, Start/Finish pathways, bridge, FURNACE history and phone layout", async () => {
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
    const journalRequests = new Map();
    const journalPatches = [];
    ws.onmessage = event => {
      const message = JSON.parse(event.data);
      if (message.id && pending.has(message.id)) {
        const {resolve, reject} = pending.get(message.id);
        pending.delete(message.id);
        if (message.error) reject(new Error(message.error.message)); else resolve(message.result);
      } else if (message.method === "Runtime.exceptionThrown") {
        pageErrors.push(message.params?.exceptionDetails?.exception?.description ?? message.params?.exceptionDetails?.text ?? "page exception");
      } else if (message.method === "Network.requestWillBeSent") {
        const {requestId, request} = message.params;
        if (/\/api\/journal$/.test(request.url)) journalRequests.set(requestId, {method: request.method, url: request.url});
      } else if (message.method === "Network.responseReceived") {
        const {requestId, response} = message.params;
        const request = journalRequests.get(requestId);
        if (request?.method === "PATCH") journalPatches.push({status: response.status, requestId});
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
    const clickDom = async selector => {
      const clicked = await evaluate(`(() => {
        const el = document.querySelector(${JSON.stringify(selector)});
        if (!el) return false;
        el.scrollIntoView({block: "center", behavior: "instant"});
        el.click();
        return true;
      })()`);
      assert.ok(clicked, "control missing: " + selector);
      await sleep(60);
    };
    await cdp("Page.enable");
    await cdp("Runtime.enable");
    await cdp("Network.enable");
    await cdp("Network.setBypassServiceWorker", {bypass: true});
    const useMember = async cookie => {
      await cdp("Network.clearBrowserCookies");
      for (const item of cookiesFrom(cookie)) await cdp("Network.setCookie", {name: item.name, value: item.value, url: origin});
    };
    const browserCookie = async () => {
      const result = await cdp("Network.getCookies", {urls: [origin]});
      return result.cookies.map(item => item.name + "=" + item.value).join("; ");
    };
    const serverJournal = async () => {
      const cookie = await browserCookie();
      const shell = await (await fetch(origin + "/", {headers: {Cookie: cookie}})).text();
      const context = shell.match(/<meta name="journal-context" content="([A-Za-z0-9_-]{43})"/)?.[1];
      assert.ok(context, "journal context present");
      const response = await fetch(origin + "/api/journal", {headers: {Cookie: cookie, "X-CGA-Journal-Context": context}, cache: "no-store"});
      assert.equal(response.status, 200, "server journal read");
      return response.json();
    };
    const serverEvents = async () => {
      const response = await fetch(origin + "/api/pivot", {headers: {Cookie: await browserCookie()}, cache: "no-store"});
      assert.equal(response.status, 200, "server PIVOT events read");
      return (await response.json()).events ?? [];
    };
    const load = async url => {
      await cdp("Page.navigate", {url});
      await waitFor("app shell " + url, async () => (await evaluate("document.readyState")) === "complete" &&
        await evaluate("!!document.querySelector('meta[name=\"program-id\"]') && !!document.querySelector('#journal-status')"));
      await waitFor("initial app sync", async () => !/Loading your saved log/.test(await evaluate("document.querySelector('#journal-status').textContent")));
    };
    const waitSynced = async (label = "", minPatches = null) => waitFor("journal synced " + label, async () => {
      if (minPatches != null && journalPatches.length <= minPatches) return null;
      const state = await evaluate(`(() => ({
        text: document.querySelector("#journal-status")?.textContent ?? "",
        sync: typeof cgaJournalSyncState === "function" ? cgaJournalSyncState() : null
      }))()`);
      if (journalPatches.some(patch => patch.status !== 200) && /Sync paused|Retrying/.test(state.text)) {
        throw new Error("journal PATCH was refused: " + JSON.stringify(journalPatches.filter(patch => patch.status !== 200)));
      }
      return /Log synced/.test(state.text) && state.sync && !state.syncing && !state.dirty ? state : null;
    }, 15000);
    const freshMember = async name => {
      const cookie = await createMember(name, "rpe");
      await useMember(cookie);
      await load(origin + "/");
      await evaluate("(() => { localStorage.clear(); sessionStorage.clear(); return true; })()");
      await load(origin + "/?fresh=" + Date.now() + "#workouts");
      await waitFor("profile loaded", () => evaluate("typeof cgaAboutState !== 'undefined' && cgaAboutState.loaded === true"));
      return cookie;
    };
    const openPivot = async (reason, values = {}, reload = true) => {
      if (reload) await load(origin + "/?trainer=" + Date.now() + "#trainer");
      else await evaluate(`(() => { location.hash = "trainer"; render(); return true; })()`);
      await waitFor("profile loaded", () => evaluate("typeof cgaAboutState !== 'undefined' && cgaAboutState.loaded === true"));
      await waitFor("PIVOT card", () => evaluate("!!document.querySelector('[data-pivot-open]')"));
      await waitFor("PIVOT form", async () => {
        if (await evaluate("!!document.querySelector('#cga-pivot-form')")) return true;
        if (await evaluate("!!document.querySelector('[data-pivot-open]')")) await evaluate("document.querySelector('[data-pivot-open]').click()");
        return evaluate("!!document.querySelector('#cga-pivot-form')");
      }, 15000);
      await evaluate(`(() => {
        const form = document.querySelector('#cga-pivot-form');
        const radio = form.querySelector('input[name="reason"][value=${JSON.stringify(reason)}]');
        if (radio) radio.checked = true;
        for (const [name, value] of Object.entries(${JSON.stringify(values)})) {
          const field = form.querySelector('[name="' + name + '"]');
          if (field) field.value = String(value);
        }
        return true;
      })()`);
      await clickDom(".cga-pivot-submit");
      await waitFor("PIVOT result", () => evaluate("!!document.querySelector('.cga-pivot-result')"));
      return evaluate("document.querySelector('.cga-pivot-result')?.dataset.pivotKind");
    };
    const chooseProgram = async id => {
      const chosen = await evaluate(`(() => {
        const input = document.querySelector('.cga-pivot-choice input[value=${JSON.stringify(id)}]');
        if (!input) return false;
        input.checked = true;
        input.dispatchEvent(new Event("change", {bubbles: true}));
        return true;
      })()`);
      assert.ok(chosen, "program choice exists: " + id);
      await waitFor("selected " + id, () => evaluate(`document.querySelector('.cga-pivot-choice.selected input')?.value === ${JSON.stringify(id)}`));
    };
    const setBridgeChoice = async (selector = "[data-pivot-bridge]") => {
      const checked = await evaluate(`(() => {
        const input = document.querySelector(${JSON.stringify(selector)});
        if (!input) return false;
        if (!input.checked) input.click();
        return input.checked;
      })()`);
      assert.ok(checked, "optional lighter week checkbox checked: " + selector);
    };
    const confirmPivot = async () => { await clickDom("[data-pivot-confirm]"); };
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
      await waitFor("Pre-Flight dialog", async () => (await evaluate("!!document.querySelector('#cga-preflight [data-preflight-start]')")) ||
        (await evaluate("(() => { const r = currentRecord(); return r.workoutStartedAt != null || r.circuitStartedAt != null; })()")));
      if (await evaluate("!!document.querySelector('#cga-preflight [data-preflight-start]')")) await clickDom("[data-preflight-start]");
      await waitFor("started workout", () => evaluate("(() => { const r = currentRecord(); return r.workoutStartedAt != null && !r.finished; })()"));
    };
    const finishWorkout = async () => {
      if (await evaluate("!!document.querySelector('[data-cga-finish]')")) {
        await tap("[data-cga-finish]");
        await waitFor("finish menu", () => evaluate("!!document.querySelector('[data-cga-menu-finish]')"));
        await tap("[data-cga-menu-finish]");
      }
      await waitFor("visible Finish button", () => evaluate(`(() => {
        const el = document.querySelector('#finish');
        if (!el) return false;
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0;
      })()`));
      const finishPatchMark = journalPatches.length;
      await tap("#finish");
      await waitFor("finished record", () => evaluate("!!currentRecord().finished"));
      await waitFor("finish summary", () => evaluate("!!document.querySelector('[data-cga-end-close]')"));
      await waitSynced("finish summary", finishPatchMark);
      await tap("[data-cga-end-close]");
      await sleep(150);
      if ((await evaluate("location.pathname")) !== "/") {
        await load(origin + "/?afterfinish=" + Date.now());
        await waitSynced("after finish return");
      }
    };
    const setSession = async (week, day) => evaluate(`(() => { state.week = ${week}; state.day = ${day}; render(); return true; })()`);
    const assertPatchesOkay = before => {
      const fresh = journalPatches.slice(before);
      assert.ok(fresh.length > 0, "journal PATCH occurred");
      assert.ok(fresh.every(patch => patch.status === 200), "every journal PATCH returned 200: " + JSON.stringify(fresh));
    };
    const confirmedSwitch = async target => {
      await confirmPivot();
      await waitFor("confirmation page", async () => (await evaluate("location.pathname")) === "/programs" &&
        await evaluate("!!document.querySelector('#confirm-program')"));
      await tap('#confirm-program button[type="submit"]');
      await waitFor("switched to " + target, async () => (await evaluate("document.readyState")) === "complete" &&
        await evaluate(`document.querySelector('meta[name="program-id"]')?.content === ${JSON.stringify(target)} && !!document.querySelector('#journal-status')`));
      await waitFor("initial app sync after switch", async () => !/Loading your saved log/.test(await evaluate("document.querySelector('#journal-status').textContent")));
    };
    const secondDevice = async (target, snapshot, expectedSets, label) => {
      await evaluate("(() => { localStorage.clear(); sessionStorage.clear(); return true; })()");
      await load(origin + "/?device=2&t=" + Date.now() + "#workouts");
      await waitSynced("second device " + label);
      await setSession(0, 0);
      const second = await sessionSets();
      assert.equal(second.record.finished, true, label + " second device sees finished workout");
      assert.deepEqual(second.exercises, snapshot.exercises, label + " second device shows the same sets");
      if (expectedSets) assert.deepEqual(namedSets(second, expectedSets.map(pair => pair[0])), expectedSets, label + " second device keeps the adjusted sets");
      const localSets = await evaluate(`(() => {
        const r = currentRecord();
        return {sets: r.sets ?? {}, pivotAdjustment: r.pivotAdjustment ?? null};
      })()`);
      assert.deepEqual(localSets.sets, snapshot.record.sets, label + " second device has the same logged set values");
      return second;
    };

    await cdp("Emulation.setDeviceMetricsOverride", {width: 390, height: 844, deviceScaleFactor: 2, mobile: true});

    // ---- A/B/C/D: RECOVER pathway with deep-link, offline recovery, reload, server sync and second device.
    let cookie = await freshMember("Pivot Recover");
    await setSession(0, 0);
    const baseline = await sessionSets();
    await setSession(0, 1);
    const plainNext = await sessionSets();
    await setSession(0, 0);
    // Deep link alone never changes training state.
    await load(origin + "/?pivot=bridge");
    await waitSynced("deep link");
    await sleep(250);
    const deepLinkState = await evaluate(`(() => ({
      search: location.search,
      transition: typeof cgaPivot.transitionState === "function" ? cgaPivot.transitionState() : null,
      keys: Object.keys(localStorage).filter(key => key.startsWith("cga-pivot-transition:"))
    }))()`);
    assert.equal(deepLinkState.search, "", "deep-link parameter is removed from the URL");
    assert.equal(deepLinkState.transition, null, "deep link /?pivot=bridge turns on no adjustment");
    assert.deepEqual(deepLinkState.keys, [], "deep link stores no transition");
    await setSession(0, 0);
    assert.deepEqual(await sessionSets(), baseline, "deep link leaves every set unchanged");

    let kind = await openPivot("recovery");
    assert.equal(kind, "recover", "RECOVER recommendation");
    assert.equal(await evaluate("cgaPivot.transitionState()"), null, "nothing changes before member confirmation");
    await confirmPivot();
    await waitFor("RECOVER saved and active", () => evaluate("!!document.querySelector('[data-pivot-kind=\"done\"]') && cgaPivot.transitionActive()"));
    assert.equal((await serverEvents()).filter(event => event.kind === "recover").length, 1, "RECOVER recorded once on the server");
    // P3: a second phone (or cleared app data) restores the confirmed RECOVER
    // from the server events for the next unstarted workout.
    await setSession(0, 1);
    const recoverNextLocal = await sessionSets();
    await evaluate("(() => { localStorage.clear(); sessionStorage.clear(); return true; })()");
    await load(origin + "/?device=2&week=0&day=1#workouts");
    await waitSynced("second phone before recover start");
    await waitFor("RECOVER restored from server events", () => evaluate("cgaPivot.transitionState()?.type === 'recover' && cgaPivot.transitionState()?.program === 'rpe'"));
    await setSession(0, 1);
    const recoverNextSecond = await sessionSets();
    assert.deepEqual(recoverNextSecond.exercises, recoverNextLocal.exercises, "second phone shows the same reduced next workout");
    assert.notDeepEqual(recoverNextSecond.exercises, plainNext.exercises, "second phone does not fall back to the original sets");
    await setSession(0, 0);
    const recoverRestored = await sessionSets();
    assert.deepEqual(namedSets(recoverRestored, ["Goblet squat", "Dumbbell bench press"]),
      [["Goblet squat", 3], ["Dumbbell bench press", 2]], "cleared app data restores the RECOVER sets");
    await load(origin + "/?week=0&day=0#workouts");
    await setSession(0, 0);
    const recoverBefore = await sessionSets();
    const recoverNames = ["Goblet squat", "Dumbbell bench press"];
    assert.deepEqual(namedSets(recoverBefore, recoverNames),
      [["Goblet squat", 3], ["Dumbbell bench press", 2]], "RECOVER preview before Start");
    // Offline Start: the local snapshot is kept, then syncs when back online.
    await cdp("Network.emulateNetworkConditions", {offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0});
    let patchMark = journalPatches.length;
    await startWithPreflight();
    const recoverAfter = await sessionSets();
    assert.deepEqual(namedSets(recoverAfter, recoverNames),
      [["Goblet squat", 3], ["Dumbbell bench press", 2]], "RECOVER sets after real Start");
    assert.equal(recoverAfter.record.pivotAdjustment, "recover", "Start keeps the RECOVER decision on that workout");
    await sleep(300);
    const offlineServer = await serverJournal();
    assert.equal(offlineServer.sessions?.["0-0"]?.workoutStartedAt, undefined, "offline Start stays local until reconnect");
    await cdp("Network.emulateNetworkConditions", {offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1});
    await evaluate(`window.dispatchEvent(new Event("online")); true`);
    await waitSynced("recover Start sync", patchMark);
    assertPatchesOkay(patchMark);
    const recoverServerStart = await serverJournal();
    assert.equal(recoverServerStart.sessions?.["0-0"]?.pivotAdjustment?.type, "recover", "server holds the RECOVER snapshot after Start");
    assert.equal(typeof recoverServerStart.sessions["0-0"].workoutStartedAt, "number", "server holds the started workout after Start");
    // Reload keeps the started sets and the same decision.
    await load(origin + "/?week=0&day=0#workouts");
    await setSession(0, 0);
    const recoverReload = await sessionSets();
    assert.deepEqual(namedSets(recoverReload, recoverNames),
      [["Goblet squat", 3], ["Dumbbell bench press", 2]], "RECOVER sets kept after Start and reload");
    assert.equal(recoverReload.record.pivotAdjustment, "recover", "RECOVER snapshot kept after reload");
    // Log one set and Finish through the real app.
    patchMark = journalPatches.length;
    await evaluate(logOneSet);
    await finishWorkout();
    await waitSynced("recover Finish sync");
    assertPatchesOkay(patchMark);
    await setSession(0, 0);
    const recoverServer = await serverJournal();
    assert.ok(recoverServer.sessions?.["0-0"]?.finished, "server holds the finished RECOVER workout");
    assert.equal(recoverServer.sessions["0-0"].pivotAdjustment?.type, "recover", "server keeps RECOVER snapshot after Finish");
    const recoverSnapshot = await evaluate(`(() => { const r = currentRecord(); return {
      exercises: activeExercises(getSession(0, 0, r), r).map(ex => ({id: ex.id, name: ex.name, sets: ex.sets})),
      record: {sets: r.sets ?? {}}
    }; })()`);
    assert.ok(Object.values(recoverSnapshot.record.sets).some(group => Object.values(group).some(row => row?.value === 8)),
      "logged set value saved through the app");
    assert.deepEqual(recoverServer.sessions["0-0"].sets, recoverSnapshot.record.sets, "server holds the exact logged sets");
    await secondDevice("rpe", recoverSnapshot, [["Goblet squat", 3], ["Dumbbell bench press", 2]], "RECOVER");

    // ---- ADAPT pathway through real Start and Finish.
    await freshMember("Pivot Adapt");
    kind = await openPivot("time", {minutes: 30, daysPerWeek: 3});
    assert.equal(kind, "adapt", "ADAPT recommendation");
    await confirmPivot();
    await waitFor("ADAPT saved", () => evaluate("!!document.querySelector('[data-pivot-kind=\"done\"]')"));
    await load(origin + "/?week=0&day=0#workouts");
    await setSession(0, 0);
    const adaptBefore = await sessionSets();
    assert.equal(adaptBefore.record.pivotAdjustment, null, "ADAPT changes no sets before Start");
    patchMark = journalPatches.length;
    await startWithPreflight();
    const adaptStarted = await sessionSets();
    assert.deepEqual(adaptStarted.exercises, adaptBefore.exercises, "ADAPT sets stay the same after Start");
    assert.equal(adaptStarted.record.pivotAdjustment, null, "ADAPT stores no adjustment snapshot");
    await waitSynced("adapt Start sync", patchMark);
    await evaluate(logOneSet);
    await finishWorkout();
    await waitSynced("adapt Finish sync");
    assertPatchesOkay(patchMark);
    await setSession(0, 0);
    const adaptServer = await serverJournal();
    assert.ok(adaptServer.sessions?.["0-0"]?.finished, "server holds the finished ADAPT workout");
    const adaptSnapshot = await evaluate(`(() => { const r = currentRecord(); return {
      exercises: activeExercises(getSession(0, 0, r), r).map(ex => ({id: ex.id, name: ex.name, sets: ex.sets})),
      record: {sets: r.sets ?? {}}}; })()`);
    assert.deepEqual(adaptServer.sessions["0-0"].sets, adaptSnapshot.record.sets, "ADAPT server holds exact sets");
    await secondDevice("rpe", adaptSnapshot, null, "ADAPT");

    // ---- SWITCH pathway (no adjustment) through real Start and Finish.
    await freshMember("Pivot Switch");
    kind = await openPivot("program", {minutes: 60, daysPerWeek: 4});
    assert.equal(kind, "switch", "SWITCH recommendation");
    await chooseProgram("conjugate");
    await confirmedSwitch("conjugate");
    await load(origin + "/?week=0&day=0#workouts");
    await setSession(0, 0);
    const switchBefore = await sessionSets();
    assert.equal(await evaluate("cgaPivot.transitionState()"), null, "plain SWITCH turns on no lighter week");
    patchMark = journalPatches.length;
    await startWithPreflight();
    assert.deepEqual((await sessionSets()).exercises, switchBefore.exercises, "SWITCH sets stay the same after Start");
    await waitSynced("switch Start sync", patchMark);
    await evaluate(logOneSetConjugate);
    await finishWorkout();
    await waitSynced("switch Finish sync");
    assertPatchesOkay(patchMark);
    await setSession(0, 0);
    const switchServer = await serverJournal();
    assert.ok(switchServer.sessions?.["0-0"]?.finished, "server holds the finished SWITCH workout");
    const switchSnapshot = await evaluate(`(() => { const r = currentRecord(); return {
      exercises: activeExercises(getSession(0, 0, r), r).map(ex => ({id: ex.id, name: ex.name, sets: ex.sets})),
      record: {sets: r.sets ?? {}}}; })()`);
    assert.deepEqual(switchServer.sessions["0-0"].sets, switchSnapshot.record.sets, "SWITCH server holds exact sets");
    await secondDevice("conjugate", switchSnapshot, null, "SWITCH");

    // ---- BRIDGE pathway: leaving confirmation saves nothing; phone layouts
    // (320x568, 375x667, 390x844, 430x932); explicit confirm -> server proof
    // activates the bridge; real Start/Finish; second device shows bridge sets.
    await freshMember("Pivot Bridge");
    await cdp("Emulation.setDeviceMetricsOverride", {width: 320, height: 568, deviceScaleFactor: 2, mobile: true});
    kind = await openPivot("program", {minutes: 60, daysPerWeek: 4});
    assert.equal(kind, "switch", "SWITCH recommendation for BRIDGE");
    await chooseProgram("conjugate");
    await evaluate(`(() => { const body = document.querySelector('.cga-pivot-dialog .cga-pivot-body'); if (body) body.scrollTop = body.scrollHeight; window.scrollTo(0, 120); return true; })()`);
    await chooseProgram("conjugate");
    await clickDom("[data-pivot-confirm]");
    await waitFor("confirmation page", async () => (await evaluate("location.pathname")) === "/programs" &&
      await evaluate("!!document.querySelector('#confirm-program')"));
    assert.equal((await serverEvents()).length, 0, "no PIVOT record before the program switch is confirmed");
    await evaluate("document.querySelector('a.finder-link[href=\"/programs\"]').click(); true");
    await waitFor("programs list after leaving", async () => (await evaluate("location.pathname")) === "/programs" &&
      await evaluate("!document.querySelector('#confirm-program')"));
    await sleep(150);
    assert.equal((await serverEvents()).length, 0, "leaving the confirmation page records no switch or follow-up");
    assert.equal(await evaluate(`sessionStorage.getItem("cga-pivot-pending-switch")`), null, "pending choice cleared on leaving");
    await load(origin + "/");
    await waitSynced("after leaving confirmation");
    const leftState = await evaluate(`(() => ({
      transitions: Object.keys(localStorage).filter(key => key.startsWith("cga-pivot-transition:")).map(key => localStorage.getItem(key)),
      program: document.querySelector('meta[name="program-id"]')?.content,
      transition: cgaPivot.transitionState()
    }))()`);
    assert.deepEqual(leftState.transitions, [], "no bridge stored on leaving");
    assert.equal(leftState.transition, null, "no bridge active on leaving");
    assert.equal(leftState.program, "rpe", "member stays on the old program after leaving");

    // Mobile layout checks at four browser viewport sizes (browser testing, not physical devices).
    for (const [width, height] of [[320, 568], [375, 667], [390, 844], [430, 932]]) {
      await cdp("Emulation.setDeviceMetricsOverride", {width, height, deviceScaleFactor: 2, mobile: true});
      kind = await openPivot("program", {minutes: 60, daysPerWeek: 4});
      assert.equal(kind, "switch", `SWITCH result at ${width}x${height}`);
      await evaluate(`(() => { const body = document.querySelector('.cga-pivot-dialog .cga-pivot-body'); if (body) body.scrollTop = body.scrollHeight; window.scrollTo(0, 100); return true; })()`);
      await chooseProgram("conjugate");
      await waitFor(`chosen conjugate with Confirm at ${width}x${height}`, () => evaluate("!!document.querySelector('[data-pivot-confirm]') && document.querySelector('.cga-pivot-choice.selected input')?.value === 'conjugate'"));
      const layout = await evaluate(`(() => {
        const body = document.querySelector('.cga-pivot-dialog .cga-pivot-body');
        const dialog = body.closest('.cga-pivot-dialog');
        const choice = body.querySelector('.cga-pivot-choice.selected');
        const confirm = dialog.querySelector('[data-pivot-confirm]');
        const bodyRect = body.getBoundingClientRect(), dialogRect = dialog.getBoundingClientRect();
        const inRect = (el, rect) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.top >= rect.top - 1 && r.bottom <= rect.bottom + 1; };
        const confirmRect = confirm.getBoundingClientRect();
        return {scrollTop: body.scrollTop, winY: window.scrollY, choiceVisible: inRect(choice, bodyRect),
          confirmVisible: inRect(confirm, dialogRect) && confirmRect.top >= 0 && confirmRect.bottom <= innerHeight,
          dialogInViewport: dialogRect.left >= -1 && dialogRect.right <= innerWidth + 1 && dialogRect.top >= -1 && dialogRect.bottom <= innerHeight + 1,
          noHorizontalOverflow: document.documentElement.scrollWidth <= innerWidth + 1,
          viewport: [innerWidth, innerHeight]};
      })()`);
      if (width === 320 || width === 390) assert.ok(layout.scrollTop > 0, `${width}x${height} choosing keeps the dialog scroll position: ` + JSON.stringify(layout));
      assert.ok(layout.choiceVisible && layout.confirmVisible, `${width}x${height} choice and Confirm both visible: ` + JSON.stringify(layout));
      assert.ok(layout.dialogInViewport && layout.noHorizontalOverflow, `${width}x${height} dialog fits with no horizontal overflow: ` + JSON.stringify(layout));
      await clickDom("[data-pivot-close]");
      await waitFor("PIVOT closed at " + width, () => evaluate("!document.querySelector('#cga-pivot-form, .cga-pivot-result')"));
    }
    await cdp("Emulation.setDeviceMetricsOverride", {width: 390, height: 844, deviceScaleFactor: 2, mobile: true});
    // P3: focus returns to the "Open PIVOT" button when the window closes with
    // Close or Escape (keyboard and screen reader access).
    await load(origin + "/?trainer=" + Date.now() + "#trainer");
    await waitFor("profile loaded", () => evaluate("typeof cgaAboutState !== 'undefined' && cgaAboutState.loaded === true"));
    await waitFor("PIVOT card", () => evaluate("!!document.querySelector('[data-pivot-open]')"));
    for (const method of ["close", "escape"]) {
      await evaluate(`(() => { const button = document.querySelector('[data-pivot-open]'); button.focus(); button.click(); return true; })()`);
      await waitFor("PIVOT open for " + method, () => evaluate("!!document.querySelector('[data-pivot-dialog]')"));
      if (method === "close") await clickDom("[data-pivot-close]");
      else await evaluate(`(() => { (document.activeElement || document).dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true})); return true; })()`);
      await waitFor("PIVOT closed for " + method, () => evaluate("!document.querySelector('[data-pivot-dialog]')"));
      const focus = await waitFor(method + " focus returns to Open PIVOT", async () => {
        const current = await evaluate(`(() => { const el = document.activeElement; return { pivotOpen: !!el?.matches?.('[data-pivot-open]'), text: el?.textContent?.trim() ?? '', tag: el?.tagName ?? '' }; })()`);
        return current.pivotOpen && current.text.includes("Open PIVOT") ? current : null;
      }, 2000).catch(async error => { throw new Error(error.message + " active=" + JSON.stringify(await evaluate("document.activeElement?.tagName"))); });
      assert.ok(focus.pivotOpen && focus.text.includes("Open PIVOT"), method + " returns focus to Open PIVOT: " + JSON.stringify(focus));
    }
    kind = await openPivot("program", {minutes: 60, daysPerWeek: 4});
    assert.equal(kind, "switch", "SWITCH result for real BRIDGE confirm");
    await chooseProgram("conjugate");
    await setBridgeChoice();
    await confirmPivot();
    await waitFor("confirmation page again", async () => (await evaluate("location.pathname")) === "/programs" &&
      await evaluate("!!document.querySelector('#confirm-program')"));
    assert.equal((await serverEvents()).length, 0, "bridge is still unrecorded before the switch confirm");
    await tap('#confirm-program button[type="submit"]');
    await waitFor("switched to conjugate home", async () => (await evaluate("document.readyState")) === "complete" &&
      await evaluate("document.querySelector('meta[name=\"program-id\"]')?.content === 'conjugate' && !!document.querySelector('#journal-status')"));
    await waitFor("bridge active from server proof", () => evaluate("cgaPivot.transitionState()?.type === 'bridge' && cgaPivot.transitionState()?.program === 'conjugate'"));
    await waitFor("switch recorded after success", async () => {
      const events = await serverEvents();
      return events.length === 1 && events[0].kind === "switch" && events[0].targetProgram === "conjugate" && events[0].bridge === true;
    });
    await waitFor("initial conjugate sync", async () => !/Loading your saved log/.test(await evaluate("document.querySelector('#journal-status').textContent")));
    await load(origin + "/?week=0&day=0#workouts");
    await setSession(0, 0);
    const bridgeBefore = await sessionSets();
    const bridgeNames = ["Goblet squat", "Dumbbell Romanian deadlift"];
    assert.deepEqual(namedSets(bridgeBefore, bridgeNames),
      [["Goblet squat", 4], ["Dumbbell Romanian deadlift", 2]], "bridge preview before Start");
    patchMark = journalPatches.length;
    await startWithPreflight();
    const bridgeAfter = await sessionSets();
    assert.deepEqual(namedSets(bridgeAfter, bridgeNames),
      [["Goblet squat", 4], ["Dumbbell Romanian deadlift", 2]], "bridge sets after real Start");
    assert.equal(bridgeAfter.record.pivotAdjustment, "bridge", "Start keeps the bridge decision on that workout");
    await waitSynced("bridge Start sync", patchMark);
    assertPatchesOkay(patchMark);
    const bridgeServerStart = await serverJournal();
    assert.equal(bridgeServerStart.sessions?.["0-0"]?.pivotAdjustment?.type, "bridge", "server holds the BRIDGE snapshot after Start");
    await evaluate(logOneSetConjugate);
    await finishWorkout();
    await waitSynced("bridge Finish sync");
    assertPatchesOkay(patchMark);
    await setSession(0, 0);
    const bridgeServer = await serverJournal();
    assert.ok(bridgeServer.sessions?.["0-0"]?.finished, "server holds the finished BRIDGE workout");
    const bridgeSnapshot = await evaluate(`(() => { const r = currentRecord(); return {
      exercises: activeExercises(getSession(0, 0, r), r).map(ex => ({id: ex.id, name: ex.name, sets: ex.sets})),
      record: {sets: r.sets ?? {}}}; })()`);
    assert.deepEqual(bridgeServer.sessions["0-0"].sets, bridgeSnapshot.record.sets, "BRIDGE server holds exact sets");
    await secondDevice("conjugate", bridgeSnapshot, [["Goblet squat", 4], ["Dumbbell Romanian deadlift", 2]], "BRIDGE");

    // ---- PULSE pathway: switch to PULSE (tut) through the confirmation page,
    // then real Start and Finish, server record and second device.
    await freshMember("Pivot Pulse");
    kind = await openPivot("program", {minutes: 60, daysPerWeek: 4});
    assert.equal(kind, "switch", "SWITCH recommendation for PULSE");
    await chooseProgram("tut");
    await confirmedSwitch("tut");
    await load(origin + "/?week=0&day=0#workouts");
    await setSession(0, 0);
    const pulseBefore = await sessionSets();
    patchMark = journalPatches.length;
    await startWithPreflight();
    assert.deepEqual((await sessionSets()).exercises, pulseBefore.exercises, "PULSE sets stay the same after Start");
    await waitSynced("pulse Start sync", patchMark);
    await evaluate(logOneSet);
    await finishWorkout();
    await waitSynced("pulse Finish sync");
    assertPatchesOkay(patchMark);
    await setSession(0, 0);
    const pulseServer = await serverJournal();
    assert.ok(pulseServer.sessions?.["0-0"]?.finished, "server holds the finished PULSE workout");
    const pulseSnapshot = await evaluate(`(() => { const r = currentRecord(); return {
      exercises: activeExercises(getSession(0, 0, r), r).map(ex => ({id: ex.id, name: ex.name, sets: ex.sets})),
      record: {sets: r.sets ?? {}}}; })()`);
    assert.deepEqual(pulseServer.sessions["0-0"].sets, pulseSnapshot.record.sets, "PULSE server holds exact sets");
    await secondDevice("tut", pulseSnapshot, null, "PULSE");

    // ---- C. Finished FURNACE workout from before RECOVER stays at its 20-minute clock.
    await useMember(await createMember("Pivot Furnace", "furnace"));
    await cdp("Emulation.setDeviceMetricsOverride", {width: 390, height: 844, deviceScaleFactor: 2, mobile: true});
    await load(origin + "/");
    await evaluate("(() => { localStorage.clear(); sessionStorage.clear(); return true; })()");
    await load(origin + "/?furnace=" + Date.now());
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
    await waitSynced("furnace recover confirm");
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
    assert.ok(journalPatches.every(patch => patch.status === 200), "every journal PATCH in every pathway returned 200: " + JSON.stringify(journalPatches.filter(patch => patch.status !== 200)));
    assert.deepEqual(pageErrors, [], "no page exceptions during PIVOT browser checks");
  } finally {
    cleanup();
  }
});

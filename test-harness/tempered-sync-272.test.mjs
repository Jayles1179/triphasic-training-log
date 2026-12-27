// #272: synthetic, authenticated real Chromium/Worker Finish regression.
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

test("Tempered actual six-rep top set survives Finish and round-trips through the real journal", async () => {
  assert.ok(browser, "Chrome/Chromium must be installed for the Tempered sync regression gate");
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
      env: {...process.env, APP_PIN: "test-pin", SESSION_SECRET: "tempered-sync-browser-test"}
    });
    preview.stdout.on("data", chunk => logs.push(String(chunk)));
    preview.stderr.on("data", chunk => logs.push(String(chunk)));
    await waitFor("local preview", () => logs.join("").includes(origin) || preview.exitCode !== null);
    assert.equal(preview.exitCode, null, "preview exited early: " + logs.join(""));

    // Owner creates a synthetic Tempered member through the real station route.
    const created = await (await fetch(origin + "/members", {
      method: "POST", redirect: "manual",
      headers: {"Content-Type": "application/x-www-form-urlencoded"},
      body: new URLSearchParams({action: "create", name: `tempered-sync-${Date.now()}@example.test`, program: "conjugate"})
    })).text();
    const pin = created.match(/their PIN is <strong>(\d{6})<\/strong>/)?.[1];
    assert.ok(pin, "synthetic Tempered member PIN issued");

    // Sign in, confirm the program, and complete screening through real routes.
    const signIn = await fetch(origin + "/signin", {
      method: "POST", redirect: "manual",
      headers: {"Content-Type": "application/x-www-form-urlencoded", Cookie: "route-test=1"},
      body: new URLSearchParams({pin})
    });
    assert.equal(signIn.status, 303, "member sign-in");
    let cookie = cookieFrom(signIn);
    const choiceResponse = await fetch(origin + "/programs?p=conjugate", {headers: {Cookie: cookie}, redirect: "manual"});
    const choiceHTML = await choiceResponse.text();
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

    // Seed a synthetic started week 2/max-effort day, then log an actual
    // six-rep set and Finish through the real member UI. The programming
    // target remains three for intermediate lifters.
    const shell = await (await fetch(origin + "/", {headers: {Cookie: cookie}})).text();
    const journalContext = shell.match(/<meta name="journal-context" content="([A-Za-z0-9_-]{43})">/)?.[1];
    const account = shell.match(/<meta name="journal-account" content="([^"]+)">/)?.[1];
    assert.ok(journalContext && account, "real context and account issued");
    const headers = {Cookie: cookie, Origin: origin, "X-CGA-Journal-Context": journalContext};
    const read = async () => {
      const response = await fetch(origin + "/api/journal", {headers, cache: "no-store"});
      assert.equal(response.status, 200);
      return {revision: response.headers.get("x-cga-journal-revision"), journal: await response.json()};
    };
    const patch = async sessions => {
      const {revision} = await read();
      assert.match(revision ?? "", /^[A-Za-z0-9_-]{43}$/);
      return fetch(origin + "/api/journal", {
        method: "PATCH",
        headers: {...headers, "Content-Type": "application/json", "X-CGA-Journal-Revision": revision},
        body: JSON.stringify({sessions})
      });
    };
    const seeded = await patch({"1-0": {
      band: "high", cycleVersion: 1, workoutStartedAt: Date.now() - 900000,
      preFlight: preFlight(7), sets: {}
    }});
    assert.equal(seeded.status, 200, "synthetic started workout saved: " + await seeded.text());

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
    await evaluate(`localStorage.setItem(${JSON.stringify("triphasic-conjugate-settings:" + account)}, ${JSON.stringify(JSON.stringify({experience:"intermediate",maxes:{squat:315,bench:225,deadlift:405}}))})`);
    await cdp("Page.navigate", {url: origin + "/?tempered-sync=" + Date.now() + "#workouts"});
    await waitFor("reloaded member shell", async () => (await evaluate("document.readyState")) === "complete" &&
      await evaluate("!!document.querySelector('#journal-status')"));
    await waitFor("initial journal sync", async () => !/Loading your saved log/.test(await evaluate("document.querySelector('#journal-status').textContent")));
    await evaluate("state.week=1;state.day=0;render();");
    const top = await waitFor("week 2 ME card", () => evaluate(`(() => {
      const e=activeExercises(getSession(state.week,state.day,currentRecord()),currentRecord()).find(x=>x.conjMe);
      return e ? {id:e.id,target:e.target} : null;
    })()`));
    assert.equal(top.target, 3, "intermediate prescription remains at three reps");
    const card = '.set-card[data-row-exercise="' + top.id + '"][data-row-set="0"]';
    await waitFor("real ME set card", () => evaluate("!!document.querySelector(" + JSON.stringify(card) + ")"));
    for (const [field, value] of [["load", 135], ["value", 6], ["rpe", 6]]) {
      const selector=card+' input[data-field="'+field+'"]';
      await evaluate(`(() => {
        const input=document.querySelector(${JSON.stringify(selector)});
        input.value=${JSON.stringify(String(value))};
        input.dispatchEvent(new Event("input",{bubbles:true}));
      })()`);
    }
    // Exercise focus may scroll the complete-set control into view.
    await tap(card + " [data-next-set]");
    const localSet = await waitFor("six-rep set logged in the UI", () => evaluate(`(() => {
      const r=currentRecord();
      const set=Object.values(r.sets??{}).flatMap(rows=>Object.values(rows??{})).find(row=>row?.done && Number(row.value)===6);
      return set || null;
    })()`));
    assert.equal(Number(localSet.value),6);
    const before = await waitFor("server receives actual set", async () => {
      const {journal}=await read();
      return Object.values(journal.sessions?.["1-0"]?.sets??{}).flatMap(rows=>Object.values(rows??{})).some(row=>row?.done && Number(row.value)===6);
    });
    assert.ok(before);
    if (await evaluate("!!document.querySelector('[data-cga-finish]')")) {
      await tap("[data-cga-finish]");
      await waitFor("finish menu", () => evaluate("!!document.querySelector('[data-cga-menu-finish]')"));
      await tap("[data-cga-menu-finish]");
    }
    await waitFor("visible Finish", () => evaluate("(() => {const el=document.querySelector('#finish');const r=el?.getBoundingClientRect();return !!r && r.width>0 && r.height>0;})()"));
    await tap("#finish");
    const local = await waitFor("local finish stamps actual reps", () => evaluate(`(() => {
      const r=currentRecord();
      return r.finished ? {finished:r.finished,reps:r.meTopReps,load:r.meTopLoad} : null;
    })()`));
    assert.equal(local.reps,6);
    assert.equal(local.load,135);
    const saved = await waitFor("server journal receives finished six-rep top set", async () => {
      const {journal}=await read();
      return journal.sessions?.["1-0"]?.finished ? journal.sessions["1-0"] : null;
    },10000);
    assert.equal(saved.meTopReps,6);
    assert.equal(saved.meTopLoad,135);
    assert.equal(saved.meLift,top.id);
    assert.ok(Object.values(saved.sets).flatMap(rows=>Object.values(rows)).some(row=>row.done&&Number(row.value)===6));
    // A larger actual rep count is history, not a new prescription or a
    // rep-based max estimate. The same lift still recommends working up
    // from the actual top load while the entered bests stay unchanged.
    const progression=await evaluate(`(() => {
      const r=currentRecord();
      const e=activeExercises(getSession(state.week,state.day,r),r).find(x=>x.id===${JSON.stringify(top.id)});
      const guide=conjMeGuide({"1-0":r},9,0,e);
      return {target:e.target,weight:guide?.weight,direction:guide?.direction,maxes:rpeSettings().maxes};
    })()`);
    assert.deepEqual(progression,{target:3,weight:135,direction:"Work up",maxes:{squat:315,bench:225,deadlift:405}});
    await waitFor("journal sync settled",()=>evaluate("!cgaJournalSyncState().dirty"));
    // Discard only the disposable client's local storage. Reload must
    // recover the finished record from the server, not from its own cache.
    await evaluate("localStorage.clear()");
    await cdp("Page.navigate",{url:origin+"/?tempered-second-device="+Date.now()+"#workouts"});
    await waitFor("fresh client restored journal",()=>evaluate(`(() => {
      if(typeof state==="undefined"||!state.sessions?.["1-0"]?.finished) return false;
      const r=state.sessions["1-0"];
      return r.meTopReps===6&&Object.values(r.sets??{}).flatMap(rows=>Object.values(rows??{})).some(row=>row?.done&&Number(row.value)===6);
    })()`));
    assert.deepEqual(pageErrors,[],"no browser page exceptions");

    // Closed field set and bounded precision: match the actual 0.25-step
    // reps input; no other stamp or security-validation rule is weakened.
    for (const invalid of [0,-1,100.25,6.1,"6x",true,{}]) {
      const result=await patch({"2-0":{meTopReps:invalid}});
      assert.equal(result.status,400,"reject invalid ME reps: "+JSON.stringify(invalid));
      assert.equal((await read()).journal.sessions?.["2-0"],undefined);
    }
    for (const allowed of [1,3,5,6.25,100,"6"]) {
      const result=await patch({"2-0":{meTopReps:allowed}});
      assert.equal(result.status,200,"accept valid actual ME reps: "+JSON.stringify(allowed));
      assert.equal((await read()).journal.sessions["2-0"].meTopReps,allowed);
    }
    const {revision}=await read();
    const mismatch=await fetch(origin+"/api/journal",{
      method:"PATCH",headers:{...headers,"X-CGA-Journal-Context":"A".repeat(43),"Content-Type":"application/json","X-CGA-Journal-Revision":revision},
      body:JSON.stringify({sessions:{"1-0":{meTopReps:7}}})
    });
    assert.notEqual(mismatch.status,200,"mismatched journal context refused");
    assert.equal((await read()).journal.sessions["1-0"].meTopReps,6,"unchanged authenticated record");
  } finally {
    cleanup();
  }
});

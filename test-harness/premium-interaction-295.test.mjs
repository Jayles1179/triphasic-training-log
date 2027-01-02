// Issue #295: premium interaction standard, proven in real Chromium against
// the real Worker (in-memory D1) with touch input. No Playwright in CI, so
// this drives Chrome through the DevTools protocol like the other suites.
import {test, before, after} from "node:test";
import assert from "node:assert/strict";
import {spawn, spawnSync} from "node:child_process";
import {createServer} from "node:net";
import {mkdtempSync, readFileSync, readdirSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const web = join(root, "production-source/web/");
const css = readFileSync(join(web, "style.css"), "utf8");
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const browser = [process.env.CHROME_PATH, "google-chrome", "chromium", "chromium-browser", "/opt/pw-browsers/chromium"]
  .filter(Boolean).find(cmd => spawnSync(cmd, ["--version"], {encoding: "utf8"}).status === 0);
const freePort = () => new Promise((resolve, reject) => {
  const server = createServer();
  server.once("error", reject);
  server.listen(0, "127.0.0.1", () => { const {port} = server.address(); server.close(() => resolve(port)); });
});
async function until(label, check, timeout = 15000) {
  const deadline = Date.now() + timeout;
  let last;
  while (Date.now() < deadline) {
    try { last = await check(); if (last) return last; } catch (error) { last = error.message; }
    await sleep(60);
  }
  throw new Error("Timed out waiting for " + label + ": " + JSON.stringify(last));
}

let preview, chrome, ws, origin, profile, sequence = 0;
const pending = new Map(), pageErrors = [];
const cdp = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++sequence;
  pending.set(id, {resolve, reject});
  ws.send(JSON.stringify({id, method, params}));
});
async function js(expression) {
  const result = await cdp("Runtime.evaluate", {expression, awaitPromise: true, returnByValue: true, userGesture: true});
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
  return result.result.value;
}
const size = (width, height) => cdp("Emulation.setDeviceMetricsOverride", {width, height, deviceScaleFactor: 1, mobile: true});
const insets = value => cdp("Emulation.setSafeAreaInsetsOverride", {insets: value});
const network = (offline, latency = 0, throughput = -1) => cdp("Network.emulateNetworkConditions",
  {offline, latency, downloadThroughput: throughput, uploadThroughput: throughput});
const motion = value => cdp("Emulation.setEmulatedMedia", {features: [{name: "prefers-reduced-motion", value}]});
async function open(path = "/") {
  await cdp("Page.navigate", {url: "about:blank"});
  await cdp("Page.navigate", {url: origin + path});
  await until("app", () => js("document.readyState==='complete' && typeof cgaInteractions==='object' && !!document.querySelector('#view .panel:not([data-workout-loading])')"));
}
async function resetJournal() {
  // A clean server and device for every scenario.
  await open();
  await until("sync", async () => (await js("journalStatus.textContent")) === "Log synced" || Promise.reject(new Error(await js("journalStatus.textContent"))));
  await js("for (const key of Object.keys(state.sessions)) { queueJournalReset(key); delete state.sessions[key]; } state.week=0; state.day=0; persist(); scheduleJournalSync(0); 1");
  await until("empty journal", async () => Object.keys((await server()).sessions ?? {}).length === 0);
  await js("window.onbeforeunload=null; localStorage.clear(); 1");
}
// Read the stored journal outside the page, with the page's own context proof.
let context = "";
async function server() {
  context ||= (await (await fetch(origin + "/")).text()).match(/name="journal-context" content="([^"]+)"/)?.[1] ?? "";
  const response = await fetch(origin + "/api/journal", {headers: {"X-CGA-Journal-Context": context}});
  assert.equal(response.status, 200, "stored journal readable");
  return response.json();
}
async function tap(selector) {
  const point = await until("tappable " + selector, () => js(`(() => {
    const el=[...document.querySelectorAll(${JSON.stringify(selector)})].find(e=>e.checkVisibility({visibilityProperty:true}));
    if(!el)return null; let r=el.getBoundingClientRect();
    if(r.top<0||r.bottom>innerHeight){el.scrollIntoView({block:"center",behavior:"instant"});r=el.getBoundingClientRect();}
    return {x:r.left+r.width/2,y:r.top+r.height/2};})()`));
  await cdp("Input.dispatchTouchEvent", {type: "touchStart", touchPoints: [point]});
  await cdp("Input.dispatchTouchEvent", {type: "touchEnd", touchPoints: []});
  await sleep(60);
}
async function swipe(from, dy, {steps = 8, pause = 12, hold = 0, end = "touchEnd"} = {}) {
  await cdp("Input.dispatchTouchEvent", {type: "touchStart", touchPoints: [from]});
  for (let i = 1; i <= steps; i++) {
    await cdp("Input.dispatchTouchEvent", {type: "touchMove", touchPoints: [{x: from.x, y: from.y + dy * i / steps}]});
    await sleep(pause);
  }
  if (hold) await sleep(hold);
  if (end) await cdp("Input.dispatchTouchEvent", {type: end, touchPoints: []});
}
const center = selector => js(`(() => {const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2,top:r.top,h:r.height};})()`);
// Pre-Flight opens a moment after Start; some previews go straight in.
async function skipPreflight(skip) {
  const state = await until("Pre-Flight or the workout", () => js("document.querySelector('#cga-preflight[open]')?'check':document.body.classList.contains('cga-takeover')?'running':''"));
  if (state === "check") await skip();
  await until("workout running", () => js("document.body.classList.contains('cga-takeover')&&!document.querySelector('#cga-preflight[open]')"));
}
async function start() {
  await tap("#start-workout");
  await skipPreflight(() => tap("[data-preflight-skip]"));
}
const upNext = () => js("(c=>c&&c.dataset.rowLogKey+':'+c.dataset.rowSet)(document.querySelector('#view .set-card.up-next'))");
async function logSet() {
  await js(`(() => {const c=document.querySelector("#view .set-card.up-next");for(const i of c.querySelectorAll("input[data-field]")){i.value=i.dataset.field==="rpe"?"6":i.dataset.field==="load"?"95":"5";i.dispatchEvent(new Event("input",{bubbles:true}));}})()`);
  await js("document.querySelector('#view .set-card.up-next [data-next-set]').click()");
  await sleep(80);
}
const toastText = () => js("document.querySelector('.cga-toast span')?.textContent ?? ''");
const day = "state.sessions[keyFor(state.week,state.day)]";

before(async () => {
  assert.ok(browser, "Chrome/Chromium is required for the premium interaction gate");
  const port = await freePort(), debugPort = await freePort();
  origin = "http://127.0.0.1:" + port;
  profile = mkdtempSync(join(tmpdir(), "cga-premium-295-"));
  let log = "";
  preview = spawn(process.execPath, [join(root, "local-preview.mjs"), String(port)], {cwd: join(root, "production-source"), stdio: ["ignore", "pipe", "pipe"]});
  preview.stdout.on("data", chunk => { log += chunk; });
  await until("preview", () => log.includes(origin));
  chrome = spawn(browser, ["--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--no-first-run",
    "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "--remote-debugging-port=" + debugPort, "--user-data-dir=" + profile, "about:blank"], {stdio: "ignore"});
  const target = await until("Chromium", async () => (await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()).find(item => item.type === "page"));
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = event => {
    const message = JSON.parse(event.data);
    if (message.id && pending.has(message.id)) {
      const {resolve, reject} = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) reject(new Error(message.error.message)); else resolve(message.result);
    } else if (message.method === "Runtime.exceptionThrown") pageErrors.push(message.params.exceptionDetails.exception?.description ?? message.params.exceptionDetails.text);
    else if (message.method === "Page.javascriptDialogOpening") cdp("Page.handleJavaScriptDialog", {accept: true});
  };
  for (const domain of ["Page", "Runtime", "Network"]) await cdp(domain + ".enable");
  await cdp("Network.setBypassServiceWorker", {bypass: true});
  await cdp("Emulation.setTouchEmulationEnabled", {enabled: true, maxTouchPoints: 2});
  // A controllable visual viewport stands in for the iPhone keyboard.
  await cdp("Page.addScriptToEvaluateOnNewDocument", {source: `(() => {
    const vv=new EventTarget(); let keyboard=0;
    Object.defineProperties(vv,{height:{get:()=>innerHeight-keyboard},width:{get:()=>innerWidth},offsetTop:{get:()=>0},offsetLeft:{get:()=>0},scale:{get:()=>1}});
    Object.defineProperty(window,"visualViewport",{value:vv,configurable:true});
    window.__keyboard=px=>{keyboard=px;vv.dispatchEvent(new Event("resize"));};
    window.__cls=0; new PerformanceObserver(list=>{for(const e of list.getEntries())if(!e.hadRecentInput)window.__cls+=e.value;}).observe({type:"layout-shift",buffered:true});
  })();`});
  await size(390, 844);
  await insets({top: 47, bottom: 34});
});
after(() => {
  try { ws?.close(); } catch {}
  try { chrome?.kill("SIGKILL"); } catch {}
  try { preview?.kill("SIGKILL"); } catch {}
  try { rmSync(profile, {recursive: true, force: true}); } catch {}
});

test("one corner scale, one set of motion tokens, tabular numbers and balanced headings", () => {
  const allowed = new Set(["0", "4px", "8px", "12px", "16px", "20px", "999px", "50%"]);
  const stray = [];
  for (const [, value] of css.matchAll(/border-radius:([^;}!]+)/g))
    for (const part of value.replace(/var\(--cga-radius-(\d+)(?:,[^)]*)?\)/g, "$1px").trim().split(/[\s/]+/)) if (!allowed.has(part)) stray.push(value);
  assert.deepEqual(stray, [], "corner radii outside the shared scale");
  const timed = [...css.matchAll(/transition:([^;}]+)/g)].map(m => m[1]).filter(v => v !== "none" && !v.includes("var(--cga-motion"));
  assert.deepEqual(timed, [], "transitions outside the shared motion tokens");
  assert.match(css, /body\{font-variant-numeric:tabular-nums\}/);
  assert.match(css, /h1,h2,h3,h4[^{]*\{text-wrap:balance\}/);
});

const loadingSnapshot = "(p=>p&&{text:p.textContent,shapes:p.querySelectorAll('[aria-hidden=true] .cga-sk').length,link:!!p.querySelector('a[href=\"/\"]')})(document.querySelector('[data-workout-loading]'))";
// The loading shell is static HTML. Under a slow network the parser can expose
// it before the whole shell has arrived, so wait for its complete state.
const loadingComplete = snapshot => !!snapshot && /Loading your workout…/.test(snapshot.text) && snapshot.shapes >= 8 && snapshot.link;
const assertLoading = loading => {
  assert.match(loading.text, /Loading your workout…/);
  assert.ok(loading.shapes >= 8 && loading.link, JSON.stringify(loading));
};

test("loading states match the layout and do not shift it on a slow network", async () => {
  for (const [width, height] of [[320, 568], [390, 844], [844, 390]]) {
    await size(width, height);
    await cdp("Page.navigate", {url: "about:blank"});
    await network(false, 250, 90000);
    await cdp("Page.navigate", {url: origin + "/"});
    const loading = await until("skeleton", async () => {
      const snapshot = await js(loadingSnapshot);
      return loadingComplete(snapshot) ? snapshot : null;
    });
    assertLoading(loading);
    await network(false);
    await until("workout", () => js("!!document.querySelector('#view .workout-panel')"));
    await sleep(500);
    assert.ok(await js("window.__cls") <= .05, `layout shift ${await js("window.__cls")} at ${width}x${height}`);
  }
  await size(390, 844);
});

test("incomplete or wrong loading snapshots still fail the loading check", () => {
  const snapshots = [
    {text: "Loading your workout…", shapes: 6, link: false},
    {text: "Loading your workout…", shapes: 10, link: false},
    {text: "Loading your workout…", shapes: 6, link: true},
    {text: "Loading your saved log…", shapes: 10, link: true},
  ];
  for (const snapshot of snapshots) {
    assert.equal(loadingComplete(snapshot), false, "not complete: " + JSON.stringify(snapshot));
    assert.throws(() => assertLoading(snapshot), "must fail the assertions: " + JSON.stringify(snapshot));
  }
  assert.doesNotThrow(() => assertLoading({text: "Loading your workout…If this screen doesn’t change", shapes: 10, link: true}));
});

test("a failed save retries quickly, survives a lost reply and stores one record", async () => {
  await resetJournal(); await open(); await start();
  await until("first save", async () => (await server()).sessions?.["0-0"]);
  // The server stores this write, but the reply is lost.
  await js(`(() => {const real=window.fetch;window.__writes=0;let drop=1;window.fetch=async(url,options)=>{const r=await real(url,options);
    if(options?.method==="PATCH"){window.__writes++;if(drop){drop=0;throw new TypeError("connection lost");}}return r;};window.__real=real;})()`);
  await logSet();
  await until("warning", () => js("/Sync paused/.test(journalStatus.textContent)"), 4000);
  const began = Date.now();
  await until("recovery", () => js("/Log synced/.test(journalStatus.textContent)"), 9000);
  assert.ok(Date.now() - began < 8000, "recovered without waiting for the 30-second interval");
  const saved = (await server()).sessions["0-0"].sets;
  assert.equal(Object.values(saved).flatMap(Object.values).filter(row => row.done).length, 1, "one stored set");
  await js("window.fetch=window.__real;1");
});

test("offline edits stay on the device and reach the server on reconnect", async () => {
  await resetJournal(); await open(); await start(); await logSet();
  await until("first set stored", async () => Object.values((await server()).sessions?.["0-0"]?.sets ?? {}).flatMap(Object.values).some(row => row.done));
  await network(true);
  await logSet(); await logSet();
  await until("paused notice", () => js("/Sync paused|Retrying/.test(journalStatus.textContent)"), 5000);
  const local = await js(`Object.values(${day}.sets).flatMap(Object.values).filter(r=>r.done).length`);
  assert.equal(local, 3);
  await network(false);
  await js("window.dispatchEvent(new Event('online'))");
  await until("synced", async () => Object.values((await server()).sessions["0-0"].sets).flatMap(Object.values).filter(row => row.done).length === 3, 8000);
});

test("double taps on Complete set and Finish store one result", async () => {
  await resetJournal(); await open(); await start();
  const first = await upNext();
  await js(`(() => {const c=document.querySelector("#view .set-card.up-next");for(const i of c.querySelectorAll("input[data-field]")){i.value=i.dataset.field==="rpe"?"6":i.dataset.field==="load"?"95":"5";i.dispatchEvent(new Event("input",{bubbles:true}));}const b=c.querySelector("[data-next-set]");b.click();b.click();})()`);
  await sleep(100);
  assert.notEqual(await upNext(), first);
  assert.equal(await js(`Object.values(${day}.sets).flatMap(Object.values).filter(r=>r.done).length`), 1, "the second tap logs nothing");
  await tap("#cga-finish-bottom");
  await until("notes", () => js("document.body.classList.contains('cga-end-notes')"));
  await js("(b=>{b.click();document.querySelector('#finish')?.click();})(document.querySelector('#finish'))");
  const stamp = await until("finished", () => js(`${day}.finished`));
  await until("server finish", async () => (await server()).sessions["0-0"].finished === stamp);
});

test("Undo restores a skipped set exactly, and only while nothing changed", async () => {
  await resetJournal(); await open(); await start(); await logSet();
  const at = await upNext(), before = await js(`JSON.stringify(${day}.sets)`);
  await tap("#view .set-card.up-next [data-skip-set]");
  assert.equal(await toastText(), "Set skipped");
  assert.notEqual(await upNext(), at);
  const fit = await js(`(() => {const t=document.querySelector(".cga-toast").getBoundingClientRect(),b=document.querySelector(".cga-toast button").getBoundingClientRect();
    const hit=s=>{const r=document.querySelector(s)?.getBoundingClientRect();return !!r&&r.height>0&&r.top<t.bottom-10&&r.bottom>t.top+10;};
    return {top:t.top,left:t.left,right:t.right,h:b.height,w:b.width,covers:["#cga-finish-bottom",".workout-clock","#cga-work-bar button"].filter(hit)};})()`);
  assert.ok(fit.top >= 47 && fit.left >= 0 && fit.right <= 390 && fit.h >= 44 && fit.w >= 44, JSON.stringify(fit));
  assert.deepEqual(fit.covers, []);
  await tap(".cga-toast button");
  assert.equal(await upNext(), at, "back on the same set");
  assert.equal(await js(`JSON.stringify(${day}.sets)`), before);
  // Logging that set after a skip makes the old Undo disappear.
  await tap("#view .set-card.up-next [data-skip-set]");
  await until("server accepts a skipped set", async () => Object.values((await server()).sessions["0-0"].sets).flatMap(Object.values).some(row => row.skipped === true && row.done === false), 5000);
  await until("no sync warning", () => js("journalStatus.textContent==='Log synced'"));
  await js(`(() => {const c=document.querySelector('.set-card.cga-skipped');${day}.sets[c.dataset.rowLogKey][c.dataset.rowSet].value=9;render();})()`);
  assert.equal(await toastText(), "", "a changed record withdraws Undo");
});

test("Undo brings back a reset workout with its clock, and the server ends with it", async () => {
  await resetJournal(); await open(); await start(); await logSet();
  await until("server has it", async () => (await server()).sessions?.["0-0"]?.sets && Object.keys((await server()).sessions["0-0"].sets).length);
  const before = await js(`JSON.stringify([${day}.sets,${day}.workoutStartedAt])`);
  await js("cgaRestartDay()");
  assert.equal(await toastText(), "Workout reset");
  assert.equal(await js(`${day}===undefined`), true);
  await until("server deleted it", async () => !(await server()).sessions?.["0-0"]);
  await tap(".cga-toast button");
  assert.equal(await js(`JSON.stringify([${day}.sets,${day}.workoutStartedAt])`), before);
  await until("server restored it", async () => Object.keys((await server()).sessions?.["0-0"]?.sets ?? {}).length > 0);
  await until("settled", () => js("/Log synced/.test(journalStatus.textContent)"));
  assert.equal(await js(`JSON.stringify([${day}.sets,${day}.workoutStartedAt])`), before, "later syncs keep it");
  // Another day must never receive this day's record.
  await js("cgaRestartDay(); state.day=1; render();");
  assert.equal(await toastText(), "", "Undo is withdrawn on another workout");
  assert.equal(await js("state.sessions['0-1']===undefined"), true);
});

test("Undo restores the prior exercise after a swap", async () => {
  await resetJournal(); await open(); await start();
  const names = () => js("activeExercises(getSession(state.week,state.day,currentRecord()),currentRecord()).map(e=>e.name).join('|')");
  const before = await names();
  await js("location.hash='swaps'");
  await until("swap choices", () => js("!!document.querySelector('[data-use-swap]:not([data-use-swap=\"\"]):not([disabled])')"));
  await js("(b=>b.click())([...document.querySelectorAll('[data-use-swap]')].find(b=>b.dataset.useSwap&&!b.disabled&&b.getAttribute('aria-pressed')!=='true'))");
  await until("back on the workout", () => js("activeTab()==='workouts'"));
  assert.notEqual(await names(), before);
  assert.equal(await toastText(), "Exercise swapped");
  await tap(".cga-toast button");
  assert.equal(await names(), before);
});

test("the Undo message holds still, so a tap on Undo cannot miss", async () => {
  // Every position the button has from the moment it can be seen.
  const settled = async what => {
    const seen = await js(`new Promise(done => {const tops=[],until=performance.now()+900;(function look(){
      const b=document.querySelector(".cga-toast button");if(b)tops.push(Math.round(b.getBoundingClientRect().top));
      performance.now()<until?requestAnimationFrame(look):done([...new Set(tops)]);})();})`);
    assert.ok(seen.length, "message shown after " + what);
    assert.ok(Math.max(...seen) - Math.min(...seen) <= 10, `the ${what} message moved: ${seen}`); // 10px is its entrance
  };
  for (const [width, height] of [[390, 844], [320, 568], [844, 390]]) {
    await size(width, height);
    await resetJournal(); await open(); await start();
    await js("location.hash='swaps'");
    await until("swap choices", () => js("!!document.querySelector('[data-use-swap]:not([data-use-swap=\"\"]):not([disabled])')"));
    await js("(b=>b.click())([...document.querySelectorAll('[data-use-swap]')].find(b=>b.dataset.useSwap&&!b.disabled&&b.getAttribute('aria-pressed')!=='true'))");
    await until("back on the workout", () => js("activeTab()==='workouts'"));
    await settled(`swap at ${width}`);
    await js("document.querySelector('#view .set-card.up-next [data-skip-set]').click()");
    await settled(`skip at ${width}`);
  }
  await size(390, 844);
});

test("panels follow the finger: a short pull springs back, a long pull or flick closes", async () => {
  await resetJournal(); await open(); await start();
  const openPanel = async () => { await tap("#view [data-cga-settings]"); await until("settings", () => js("!!document.querySelector('#cga-settings-modal[open]')")); await sleep(260); };
  await openPanel();
  let head = await center("#cga-settings-modal .cga-modal-head h2");
  const top = (await center("#cga-settings-modal")).top;
  await swipe(head, 60, {hold: 150, end: null});
  assert.ok(Math.abs((await center("#cga-settings-modal")).top - top - 48) < 14, "the panel tracks the finger");
  await cdp("Input.dispatchTouchEvent", {type: "touchEnd", touchPoints: []});
  await sleep(300);
  assert.equal(await js("document.querySelector('#cga-settings-modal').open"), true, "below the threshold it stays");
  assert.ok(Math.abs((await center("#cga-settings-modal")).top - top) < 1, "and returns to its place");
  // Interrupted settle: grab it again while it is moving back.
  await swipe(head, 90, {hold: 120});
  await swipe({x: head.x, y: head.y + 40}, 200, {steps: 6, pause: 10});
  await until("closed", () => js("!document.querySelector('#cga-settings-modal[open]')"));
  assert.equal(await js("document.body.classList.contains('cga-modal-open')"), false, "scroll lock released");
  assert.equal(await js("document.activeElement?.matches('[data-cga-settings]')"), true, "focus returns to the opener");
  await openPanel();
  head = await center("#cga-settings-modal .cga-modal-head h2");
  await swipe(head, 70, {steps: 3, pause: 4});
  await until("flick closed", () => js("!document.querySelector('#cga-settings-modal[open]')"));
  // Upward and cancelled gestures never close.
  await openPanel();
  head = await center("#cga-settings-modal .cga-modal-head h2");
  await swipe(head, -80);
  await swipe(head, 200, {end: "touchCancel"});
  await sleep(300);
  assert.equal(await js("document.querySelector('#cga-settings-modal').open"), true);
  await tap("#cga-settings-modal [data-cga-modal-close]");
  // The Coach sheet uses the same gesture.
  await tap(".cga-workout-coach");
  await until("coach", () => js("document.body.classList.contains('cga-coach-sheet')"));
  await swipe(await center(".set-card.up-next .cga-set-coach>summary"), 260);
  await until("coach closed", () => js("!document.body.classList.contains('cga-coach-sheet')"));
});

test("safety and unsaved-input panels do not swipe away", async () => {
  await resetJournal(); await open();
  await tap("#start-workout");
  await until("pre-flight", () => js("!!document.querySelector('#cga-preflight[open]')"));
  await swipe(await center("#cga-preflight .cga-modal-head"), 300);
  await sleep(300);
  assert.equal(await js("document.querySelector('#cga-preflight')?.open"), true);
  await tap("[data-preflight-skip]");
});

test("Back closes what is open first, then asks once before leaving a running workout", async () => {
  await resetJournal(); await open(); await start();
  const back = async () => { await js("history.back()"); await sleep(250); };
  const here = await js("location.href");
  await tap("#view [data-cga-settings]");
  await until("settings", () => js("!!document.querySelector('#cga-settings-modal[open]')"));
  await back();
  assert.equal(await js("!!document.querySelector('#cga-settings-modal[open]')"), false, "Back closed the panel");
  assert.equal(await js("document.body.classList.contains('cga-takeover')"), true, "the workout is still on screen");
  await tap("#cga-finish-bottom");
  await until("notes", () => js("document.body.classList.contains('cga-end-notes')"));
  await back();
  assert.equal(await js("document.body.classList.contains('cga-takeover') && !document.body.classList.contains('cga-end-notes')"), true, "Back returned to the workout");
  await back();
  assert.equal(await js("location.href"), here);
  assert.match(await toastText(), /Workout still running/);
  await js("window.__here=1;history.back()");
  await until("left the page", () => js("window.__here===undefined"), 4000);
  await open();
  assert.equal(await js(`!!${day}.workoutStartedAt`), true, "the workout was kept");
});

test("Back behaves normally when nothing is open, and following a link is not a Back", async () => {
  await resetJournal(); await open("/");
  await js("location.hash='progress'"); await sleep(150);
  await tap("#view button"); // any tap: nothing opens a layer here
  assert.equal(await js("!!history.state?.cgaLayer"), false);
  await js("location.hash='conditioning'"); await sleep(150);
  await js("history.back()"); await sleep(200);
  assert.equal(await js("location.hash"), "#progress");
  await js("location.hash='workouts'"); await sleep(150);
  await tap("[data-info-tip]");
  await until("tip", () => js("!!document.querySelector('#cga-info-modal[open]')"));
  await tap("#cga-info-modal [data-cga-modal-close]");
  await js("document.querySelector('a[data-tab=progress]').click()"); await sleep(250);
  assert.equal(await js("location.hash"), "#progress", "the link was followed");
});

test("leaving warns only while edits exist nowhere but in this tab", async () => {
  await resetJournal();
  // Count this app's own listeners from the first script on.
  const watch = await cdp("Page.addScriptToEvaluateOnNewDocument", {source: `(() => {window.__leave=0;const add=window.addEventListener,remove=window.removeEventListener;
    window.addEventListener=function(t,...r){if(t==="beforeunload")window.__leave++;return add.call(this,t,...r);};
    window.removeEventListener=function(t,...r){if(t==="beforeunload")window.__leave--;return remove.call(this,t,...r);};})()`});
  await open(); await start(); await logSet();
  assert.equal(await js("window.__leave"), 0, "a normal workout never delays navigation");
  await js("globalThis.__sync=globalThis.cgaJournalSyncState;globalThis.cgaJournalSyncState=()=>({...globalThis.__sync(),storageUnavailable:true,dirty:true});document.body.click();1");
  await until("warning on", () => js("window.__leave===1"));
  await js("globalThis.cgaJournalSyncState=globalThis.__sync;document.body.click();1");
  await until("warning off", () => js("window.__leave===0"));
  await cdp("Page.removeScriptToEvaluateOnNewDocument", {identifier: watch.identifier});
});

test("a background change waits for the open panel, then redraws in place", async () => {
  await resetJournal(); await open(); await start();
  await until("saved", async () => (await server()).sessions?.["0-0"]);
  await tap("#view [data-cga-settings]");
  await until("settings", () => js("!!document.querySelector('#cga-settings-modal[open]')"));
  await js("window.__panel=document.querySelector('#cga-settings-modal');renderSyncedJournal=true;refreshSyncedJournal();1");
  assert.equal(await js("window.__panel.isConnected && window.__panel.open && renderSyncedJournal"), true, "the panel was not torn down");
  await js("document.querySelector('#cga-settings-modal [data-cga-modal-close]').click();document.activeElement.blur();1");
  await until("one redraw", () => js("renderSyncedJournal===false"));
  // Scroll position inside the exercise survives a redraw.
  await size(320, 568);
  const scrolled = await js(`(() => {const e=[...document.querySelectorAll(".workout-panel>.exercise")].find(x=>!x.hidden);e.scrollTop=120;return e.scrollTop;})()`);
  assert.ok(scrolled > 40, "the exercise scrolls at 320px");
  await js("document.activeElement.blur();renderSyncedJournal=true;refreshSyncedJournal();1");
  assert.equal(await js(`[...document.querySelectorAll(".workout-panel>.exercise")].find(x=>!x.hidden).scrollTop`), scrolled);
  await size(390, 844);
});

test("a page restored from the back/forward cache stays hidden until the session is confirmed", async () => {
  // Anything a person could still see: every painted element outside the notice.
  const leaked = () => js(`[...document.querySelectorAll("body *")].filter(e=>!e.closest(".cga-verify")&&e.checkVisibility({visibilityProperty:true})).length`);
  const shown = () => js("getComputedStyle(document.querySelector('#view')).visibility==='visible'&&!document.querySelector('.cga-verify')");
  const restore = answer => js(`window.__calls=0;window.fetch=(url,...r)=>{if(!String(url).includes("/api/journal"))return window.__fetch(url,...r);window.__calls++;return (${answer})();};
    window.dispatchEvent(new PageTransitionEvent("pageshow",{persisted:true}));1`);
  const failed = () => js("!!document.querySelector('.cga-verify button:not([hidden])')");
  await resetJournal(); await open(); await start();
  await js("window.__fetch=window.fetch;1");

  // Waiting for the answer: hidden. Confirmed: shown.
  await restore("()=>new Promise(r=>{window.__go=r;})");
  assert.equal(await leaked(), 0, "hidden while waiting");
  await js("window.__go(new Response('{}',{status:200}));1");
  await until("shown after a confirmed session", shown);

  // Any other answer, or none, confirms nothing.
  for (const answer of ["()=>Promise.resolve(new Response('{}',{status:503}))", "()=>Promise.resolve(new Response('{}',{status:500}))",
    "()=>Promise.resolve(new Response('{}',{status:429}))", "()=>Promise.resolve(new Response('{}',{status:404}))",
    "()=>Promise.reject(new TypeError('Failed to fetch'))"]) {
    await restore(answer);
    await until("retry offered: " + answer, failed);
    assert.equal(await leaked(), 0, "still hidden after " + answer);
    const button = await js("(() => {const r=document.querySelector('.cga-verify button').getBoundingClientRect();return [r.width,r.height];})()");
    assert.ok(button[0] >= 44 && button[1] >= 44, "retry is a full touch target: " + button);
    // Asks again by itself; still failing, still hidden.
    await until("automatic retry", () => js("window.__calls>=2"), 6000);
    await until("retry offered again", failed);
    assert.equal(await leaked(), 0, "still hidden after a second failure");
    await js("window.fetch=window.__fetch;1");
    await tap(".cga-verify button");
    await until("shown once the server confirms", shown);
  }
  assert.ok(await js("document.body.classList.contains('cga-takeover')"), "the running workout is still there");

  // A reconnect asks at once, and an open panel is hidden too.
  await tap("#view [data-cga-settings]");
  await until("settings", () => js("!!document.querySelector('#cga-settings-modal[open]')"));
  await restore("()=>Promise.reject(new TypeError('Failed to fetch'))");
  await until("retry offered", failed);
  assert.equal(await leaked(), 0, "open panel hidden");
  await cdp("Input.dispatchKeyEvent", {type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27});
  await cdp("Input.dispatchKeyEvent", {type: "keyUp", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27});
  const calls = await js("window.__calls");
  await tap(".cga-verify button");
  await until("Try again works above an open panel", () => js(`window.__calls>${calls}`), 1500);
  await until("retry offered", failed);
  assert.equal(await leaked(), 0, "still hidden after Escape and Try again");
  await js("window.fetch=window.__fetch;window.dispatchEvent(new Event('online'));1");
  await until("shown after reconnect", shown);
  // Signed out elsewhere, found on a later try: reload instead of showing the old log.
  await restore("()=>Promise.resolve(new Response('{}',{status:503}))");
  await until("retry offered", failed);
  await js("window.__stale=1;window.fetch=()=>Promise.resolve(new Response('{}',{status:401}));document.querySelector('.cga-verify button').click();1");
  await until("reloaded", () => js("window.__stale===undefined && document.readyState==='complete'"));
});

test("motion is short, stops on touch and is absent with reduced motion", async () => {
  await resetJournal(); await open(); await start();
  const probe = "document.getAnimations().filter(a=>a.constructor.name==='Animation').map(a=>({d:a.effect.getTiming().duration,p:Object.keys(a.effect.getKeyframes()[0]).filter(k=>!['offset','easing','composite','computedOffset'].includes(k))}))";
  const card = `(() => {const c=document.querySelector("#view .set-card.up-next");for(const i of c.querySelectorAll("input[data-field]")){i.value=i.dataset.field==="rpe"?"6":"5";i.dispatchEvent(new Event("input",{bubbles:true}));}c.querySelector("[data-next-set]").click();return ${probe};})()`;
  const moving = await js(card);
  assert.ok(moving.length >= 1, "the next set slides in");
  for (const item of moving) { assert.ok(item.d <= 220); assert.ok(item.p.every(name => ["opacity", "translate"].includes(name)), item.p.join()); }
  await js("document.body.dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}));1");
  assert.equal((await js(probe)).length, 0, "touch stops it at once");
  await motion("reduce");
  assert.equal((await js(card)).length, 0, "no motion when the member asks for less");
  await tap("#view [data-cga-settings]");
  await until("settings", () => js("!!document.querySelector('#cga-settings-modal[open]')"));
  await swipe(await center("#cga-settings-modal .cga-modal-head h2"), 260);
  await until("still dismissible", () => js("!document.querySelector('#cga-settings-modal[open]')"));
  await motion("no-preference");
});

test("the keyboard never covers the field being typed in, the rest time or Finish", async () => {
  for (const [width, height, keyboard] of [[320, 568, 253], [390, 844, 336], [430, 932, 346]]) {
    await size(width, height);
    await resetJournal(); await open(); await start();
    const names = await js("[...document.querySelectorAll('#view .set-card.up-next input[data-field]')].filter(i=>i.checkVisibility()).map(i=>i.dataset.field)");
    assert.ok(names.length >= 2, "fields on the active card: " + names);
    for (const name of names) {
      await js(`document.querySelector('#view .set-card.up-next input[data-field=${name}]').focus();window.__keyboard(${keyboard});1`);
      await sleep(220);
      const seen = await js(`(() => {const f=document.activeElement.getBoundingClientRect(),d=document.querySelector(".workout-clock").getBoundingClientRect(),t=document.querySelector("#timer").getBoundingClientRect();
        const el=document.elementFromPoint(f.left+f.width/2,f.top+f.height/2);
        return {field:[f.top,f.bottom],dock:[d.top,d.bottom],timer:t.bottom,limit:innerHeight-${keyboard},own:el===document.activeElement};})()`);
      assert.ok(seen.field[0] >= 0 && seen.field[1] <= Math.min(seen.limit, seen.dock[0]) + 1 && seen.own, `${name} at ${width}: ${JSON.stringify(seen)}`);
      assert.ok(seen.timer <= seen.limit, `rest time at ${width}: ${JSON.stringify(seen)}`);
    }
    await js("document.activeElement.blur();window.__keyboard(0);1");
    await tap("#cga-finish-bottom");
    await until("notes", () => js("document.body.classList.contains('cga-end-notes')"));
    await js(`document.querySelector('#notes').focus();window.__keyboard(${keyboard});1`);
    await sleep(220);
    const notes = await js(`(() => {const r=document.querySelector("#notes").getBoundingClientRect(),b=document.querySelector("#finish").getBoundingClientRect(),x=document.querySelector(".cga-end-close").getBoundingClientRect();
      return {top:r.top,bottom:r.bottom,finishTop:b.top,finishBottom:b.bottom,close:x.top,limit:innerHeight-${keyboard}};})()`);
    assert.ok(notes.top >= 0 && notes.bottom <= notes.finishTop + 1 && notes.finishBottom <= notes.limit + 1 && notes.close >= 0,
      `notes and Finish both clear of the keyboard at ${width}: ${JSON.stringify(notes)}`);
    await js("document.activeElement.blur();window.__keyboard(0);1");
  }
  await size(390, 844);
});

test("exercise photos keep their box, fade in once, and offer a retry when they fail", async () => {
  await resetJournal(); await open(); await start();
  const shot = await js(`(async () => {const make=src=>{const h=document.createElement("div");h.innerHTML='<figure class="cga-photo-guide"><a class="cga-photo-enlarge"><img class="cga-photo-image" width="960" height="640" alt="demo"></a></figure>';
      document.querySelector("#view").prepend(h);const i=h.querySelector("img");const before=i.getBoundingClientRect().height;i.src=src;return {h,i,before};};
    const ok=make("/cga-photo-squat-jump.webp");await new Promise(r=>ok.i.addEventListener("load",r));
    const bad=make("/cga-photo-missing.webp");await new Promise(r=>bad.i.addEventListener("error",r));
    const out={ratio:ok.i.getBoundingClientRect().width/ok.before,same:ok.before===ok.i.getBoundingClientRect().height,fit:getComputedStyle(ok.i).objectFit,retry:bad.h.querySelector("button")?.textContent,box:bad.i.getBoundingClientRect().height===bad.before};
    bad.i.src="/cga-photo-squat-jump.webp";await new Promise(r=>bad.i.addEventListener("load",r));out.gone=!bad.h.querySelector("button");ok.h.remove();bad.h.remove();return out;})()`);
  assert.ok(shot.same && shot.box, "no height change: " + JSON.stringify(shot));
  assert.equal(shot.fit, "contain");
  assert.match(shot.retry, /Try again/);
  assert.equal(shot.gone, true);
});

test("every control is at least 44px and clear of the iPhone safe areas in all 12 programs", async () => {
  const programs = readdirSync(web).filter(name => /^program-.+\.js$/.test(name)).length;
  const ids = ["triphasic", "megan", "rpe", "athlete", "furnace", "conjugate", "functional", "essentials", "alloy", "tut", "ignition", "cobalt"];
  assert.ok(programs >= 10);
  const small = `[...document.querySelectorAll("button,a[href],summary,input:not([type=hidden]),select,textarea")].filter(el=>{
    if(!el.checkVisibility({visibilityProperty:true,opacityProperty:true})||getComputedStyle(el).pointerEvents==="none")return false;
    const box=(el.matches("[type=checkbox],[type=radio]")&&el.closest("label")||el).getBoundingClientRect();
    return box.width&&box.height&&(box.width<43.5||box.height<43.5);}).map(el=>(el.id||el.className||el.tagName)+" "+el.textContent.trim().slice(0,20))`;
  const unsafe = `[...document.querySelectorAll("#cga-work-bar button,.workout-clock button,#cga-finish-bottom")].filter(el=>el.checkVisibility()).map(el=>[el.id||el.className,el.getBoundingClientRect()]).filter(([,r])=>r.height&&(r.left<INSET.left||r.right>innerWidth-INSET.right||r.top<INSET.top||r.bottom>innerHeight-INSET.bottom)).map(([n,r])=>n+" "+[r.left,r.top,r.right,r.bottom].map(Math.round))`;
  for (const [width, height, inset] of [[320, 568, {top: 20, bottom: 0, left: 0, right: 0}], [390, 844, {top: 47, bottom: 34, left: 0, right: 0}], [844, 390, {top: 0, bottom: 21, left: 47, right: 47}]]) {
    await size(width, height); await insets(inset);
    for (const id of ids) {
      await open("/control/preview/" + id + "?band=high");
      assert.deepEqual(await js(small), [], `${id} before the workout at ${width}`);
      await js("(document.querySelector('#start-workout')||document.querySelector('[data-circuit-timer=start]')).click()");
      await skipPreflight(() => js("document.querySelector('#cga-preflight[open] [data-preflight-skip]').click()"));
      await sleep(220);
      assert.deepEqual(await js(small), [], `${id} during the workout at ${width}`);
      assert.deepEqual(await js(unsafe.replaceAll("INSET.left", inset.left).replaceAll("INSET.right", inset.right).replaceAll("INSET.top", inset.top).replaceAll("INSET.bottom", inset.bottom)), [], `${id} safe area at ${width}`);
      assert.ok(await js("document.documentElement.scrollWidth<=innerWidth"), `${id} overflows at ${width}`);
    }
  }
});

test("no page error was thrown in any scenario", () => assert.deepEqual(pageErrors, []));

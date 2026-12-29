// Issue #298: Performance Graphite pilot, FORGED (triphasic) only.
// Static token/contrast/scope checks plus real-Chromium computed-style and
// geometry checks through the synthetic control-room previews (no member
// data). Colour only: geometry, keyboard, dock, Finish, RPE and demo
// aspect must be unchanged from the #169/#295 behaviour.
import {test, before, after} from "node:test";
import assert from "node:assert/strict";
import {spawn, spawnSync} from "node:child_process";
import {createServer} from "node:net";
import {mkdtempSync, readFileSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const css = readFileSync(join(root, "production-source/web/style.css"), "utf8");
const worker = readFileSync(join(root, "production-source/worker/index.mjs"), "utf8");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = [process.env.CHROME_PATH, "google-chrome", "chromium", "chromium-browser", "/opt/pw-browsers/chromium"]
  .filter(Boolean).find(cmd => spawnSync(cmd, ["--version"], {encoding: "utf8"}).status === 0);
const freePort = () => new Promise((resolve, reject) => {
  const s = createServer(); s.once("error", reject);
  s.listen(0, "127.0.0.1", () => { const {port} = s.address(); s.close(() => resolve(port)); });
});
async function until(label, check, timeout = 15000) {
  const deadline = Date.now() + timeout; let last;
  while (Date.now() < deadline) {
    try { last = await check(); if (last) return last; } catch (e) { last = e.message; }
    await sleep(60);
  }
  throw new Error("Timed out waiting for " + label + ": " + JSON.stringify(last));
}
const lum = hex => {
  const c = hex.replace("#", "").match(/../g).map(h => parseInt(h, 16) / 255)
    .map(v => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
  return .2126 * c[0] + .7152 * c[1] + .0722 * c[2];
};
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
const graphite = css.slice(css.indexOf("Issue #298: Performance Graphite"));

test("graphite tokens are FORGED-scoped and meet contrast floors", () => {
  assert.ok(graphite.length > 500, "graphite block present");
  for (const hex of ["#090D13", "#121A23", "#18212C", "#384553", "#68798B", "#F4F7FA",
    "#AAB8C8", "#FF601C", "#269FD9", "#45D18A", "#FFC857", "#FF7777"])
    assert.ok(graphite.includes(hex), hex + " in scoped block");
  // Every selector in the block carries the FORGED scope (no light spill).
  const selectors = graphite.replace(/\/\*[\s\S]*?\*\//g, "")
    .split("}").map(chunk => chunk.split("{")[0].trim()).filter(Boolean)
    .filter(s => !s.startsWith("@media"));
  for (const s of selectors) assert.ok(s.includes('data-program="triphasic"'), "unscoped selector: " + s);
  // Colour only: no geometry/typography/motion declarations in the block.
  assert.doesNotMatch(graphite, /(^|[;{]\s*)(width|height|min-height|max-width|padding|margin|font-size|display|position|top|bottom|left|right|gap|transition|animation)\s*:/);
  const text = [["#F4F7FA", "#090D13"], ["#F4F7FA", "#121A23"], ["#F4F7FA", "#18212C"],
    ["#AAB8C8", "#090D13"], ["#AAB8C8", "#121A23"], ["#AAB8C8", "#18212C"],
    ["#FF601C", "#18212C"], ["#269FD9", "#18212C"], ["#45D18A", "#18212C"],
    ["#FFC857", "#18212C"], ["#FF7777", "#18212C"], ["#090D13", "#FF601C"]];
  for (const [fg, bg] of text) assert.ok(ratio(fg, bg) >= 4.5, `${fg} on ${bg} = ${ratio(fg, bg).toFixed(2)}`);
  for (const bg of ["#090D13", "#121A23", "#18212C"]) {
    assert.ok(ratio("#68798B", bg) >= 3, `functional boundary on ${bg}`);
    assert.ok(ratio("#269FD9", bg) >= 3, `focus on ${bg}`);
  }
  assert.match(worker, /triphasic:\{[^}]*themeColor:"#090D13", attrs:' data-program="triphasic"'/s);
});

let preview, chrome, ws, origin, profile, sequence = 0;
const pending = new Map(), pageErrors = [];
const cdp = (method, params = {}) => new Promise((resolve, reject) => {
  const id = ++sequence; pending.set(id, {resolve, reject});
  ws.send(JSON.stringify({id, method, params}));
});
async function js(expression) {
  const r = await cdp("Runtime.evaluate", {expression, awaitPromise: true, returnByValue: true, userGesture: true});
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}
const size = (width, height) => cdp("Emulation.setDeviceMetricsOverride", {width, height, deviceScaleFactor: 1, mobile: true});
async function open(path) {
  await cdp("Page.navigate", {url: "about:blank"});
  await cdp("Page.navigate", {url: origin + path});
  await until("app", () => js("document.readyState==='complete' && !!document.querySelector('#view .panel:not([data-workout-loading])')"));
}
const computed = selector => js(`(() => {const el=document.querySelector(${JSON.stringify(selector)});
  if(!el) return null; const s=getComputedStyle(el);
  return {bg:s.backgroundColor,color:s.color,border:s.borderTopColor};})()`);

before(async () => {
  assert.ok(browser, "Chrome/Chromium is required for the graphite gate");
  const port = await freePort(), debugPort = await freePort();
  origin = "http://127.0.0.1:" + port;
  profile = mkdtempSync(join(tmpdir(), "cga-graphite-298-"));
  let log = "";
  preview = spawn(process.execPath, [join(root, "local-preview.mjs"), String(port)],
    {cwd: join(root, "production-source"), stdio: ["ignore", "pipe", "pipe"]});
  preview.stdout.on("data", chunk => { log += chunk; });
  await until("preview", () => log.includes(origin));
  chrome = spawn(browser, ["--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
    "--no-first-run", "--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1",
    "--remote-debugging-port=" + debugPort, "--user-data-dir=" + profile, "about:blank"], {stdio: "ignore"});
  const target = await until("Chromium", async () =>
    (await (await fetch(`http://127.0.0.1:${debugPort}/json/list`)).json()).find(i => i.type === "page"));
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
  ws.onmessage = event => {
    const m = JSON.parse(event.data);
    if (m.id && pending.has(m.id)) {
      const {resolve, reject} = pending.get(m.id); pending.delete(m.id);
      if (m.error) reject(new Error(m.error.message)); else resolve(m.result);
    } else if (m.method === "Runtime.exceptionThrown")
      pageErrors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    else if (m.method === "Page.javascriptDialogOpening") cdp("Page.handleJavaScriptDialog", {accept: true});
  };
  for (const domain of ["Page", "Runtime", "Network"]) await cdp(domain + ".enable");
  await cdp("Network.setBypassServiceWorker", {bypass: true});
  await cdp("Emulation.setTouchEmulationEnabled", {enabled: true, maxTouchPoints: 2});
  await cdp("Page.addScriptToEvaluateOnNewDocument", {source: `(() => {
    const vv = new EventTarget(); let keyboard = 0;
    Object.defineProperties(vv, {height: {get: () => innerHeight - keyboard},
      width: {get: () => innerWidth}, offsetTop: {get: () => 0}, offsetLeft: {get: () => 0},
      scale: {get: () => 1}});
    Object.defineProperty(window, "visualViewport", {value: vv, configurable: true});
    window.__keyboard = px => { keyboard = px; vv.dispatchEvent(new Event("resize")); };
  })();`});
  await size(390, 844);
});
after(() => {
  try { ws?.close(); } catch {}
  try { chrome?.kill("SIGKILL"); } catch {}
  try { preview?.kill("SIGKILL"); } catch {}
  try { rmSync(profile, {recursive: true, force: true}); } catch {}
});

test("FORGED computed surfaces are graphite with ignition primary at iPhone sizes", async () => {
  for (const [width, height] of [[320, 568], [390, 844], [430, 932], [844, 390]]) {
    await size(width, height);
    await open("/control/preview/triphasic?band=high");
    assert.equal(await js("document.documentElement.dataset.program"), "triphasic");
    assert.deepEqual(await computed("body"), {bg: "rgb(9, 13, 19)", color: "rgb(244, 247, 250)", border: "rgb(244, 247, 250)"});
    assert.equal((await computed(".hero")).bg, "rgb(24, 33, 44)", `hero card at ${width}`);
    assert.equal((await computed("#view .panel")).bg, "rgb(18, 26, 35)", `raised panel at ${width}`);
    const primary = await computed("#start-workout, .workout-start.primary, .button.primary");
    assert.equal(primary.bg, "rgb(255, 96, 28)", `ignition primary at ${width}`);
    assert.equal(primary.color, "rgb(9, 13, 19)", `dark ink on ignition at ${width}`);
    assert.ok(await js("document.documentElement.scrollWidth<=innerWidth"), `no overflow at ${width}x${height}`);
  }
});

test("other programs keep their identity (no graphite spill)", async () => {
  await size(390, 844);
  for (const id of ["megan", "cobalt", "rpe", "athlete", "furnace", "conjugate",
    "functional", "essentials", "alloy", "tut", "ignition"]) {
    await open("/control/preview/" + id + "?band=high");
    assert.notEqual(await js("document.documentElement.dataset.program"), "triphasic", id);
    assert.notEqual((await computed("body")).bg, "rgb(9, 13, 19)", id + " body not onyx");
    assert.ok(await js("document.documentElement.scrollWidth<=innerWidth"), id + " overflow");
  }
});

test("active FORGED workout keeps dock, Finish, RPE, demo and keyboard geometry", async () => {
  for (const [width, height, keyboard] of [[320, 568, 253], [390, 844, 336], [430, 932, 346], [844, 390, 0]]) {
    await size(width, height);
    await open("/control/preview/triphasic?band=high");
    await js("document.querySelector('#start-workout').click()");
    await until("workout or preflight", () => js(
      "document.querySelector('#cga-preflight[open]') ? 'check' : document.body.classList.contains('cga-takeover') ? 'running' : ''"));
    if (await js("!!document.querySelector('#cga-preflight[open]')"))
      await js("document.querySelector('[data-preflight-skip]').click()");
    await until("running", () => js("document.body.classList.contains('cga-takeover')"));
    await sleep(220);
    const state = await js(`(() => {
      const dock = document.querySelector(".workout-clock");
      const finish = document.querySelector("#cga-finish-bottom");
      const card = document.querySelector("#view .set-card.up-next");
      const demo = document.querySelector("#view .set-card.up-next img, #view .exercise img");
      const rpe = document.querySelector("#view .set-card.up-next input[data-field='rpe']");
      return {dock: !!dock && dock.checkVisibility(), finish: !!finish && finish.checkVisibility(),
        finishBg: finish && getComputedStyle(finish).backgroundColor,
        cardBg: card && getComputedStyle(card).backgroundColor,
        demoFit: demo && getComputedStyle(demo).objectFit, rpe: !!rpe,
        overflow: document.documentElement.scrollWidth > innerWidth};
    })()`);
    assert.equal(state.dock, true, `dock visible at ${width}`);
    assert.equal(state.finish, true, `Finish visible at ${width}`);
    assert.equal(state.finishBg, "rgb(255, 96, 28)", `Finish ignition at ${width}`);
    assert.equal(state.rpe, true, `RPE field at ${width}`);
    if (state.demoFit) assert.equal(state.demoFit, "contain", `demo contain at ${width}`);
    assert.equal(state.overflow, false, `no overflow at ${width}`);
    if (keyboard) {
      await js("document.querySelector('#view .set-card.up-next input[data-field=\"rpe\"]').focus();window.__keyboard(" + keyboard + ");1");
      await sleep(120);
      const visible = await js(`(() => {const f=document.activeElement.getBoundingClientRect();
        return f.top >= 0 && f.bottom <= innerHeight - ${keyboard} + 1;})()`);
      assert.equal(visible, true, `focused RPE field clear of keyboard at ${width}`);
      await js("document.activeElement.blur();window.__keyboard(0);1");
    }
  }
});

test("no page error was thrown in any scenario", () => assert.deepEqual(pageErrors, []));

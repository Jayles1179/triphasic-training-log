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
const i298 = css.indexOf("Issue #298: Performance Graphite"), i299 = css.indexOf("Issue #299: Performance Graphite");
const graphite = css.slice(css.lastIndexOf("/*", i298), css.lastIndexOf("/*", i299));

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
    const week = await js(`(() => {const g=s=>{const el=document.querySelector(s);if(!el)return null;const st=getComputedStyle(el);return {bg:st.backgroundColor,color:st.color,border:st.borderTopColor};};return {trigger:g('.week-nav-trigger'),week:g('.week-nav-week'),action:g('.week-nav-action'),day:g('.week-plan .day:not([aria-pressed="true"])'),selected:g('.week-plan .day[aria-pressed="true"]')};})()`);
    assert.deepEqual(week.trigger, {bg: "rgb(24, 33, 44)", color: "rgb(244, 247, 250)", border: "rgb(104, 121, 139)"}, `week selector at ${width}`);
    assert.equal(week.week.color, "rgb(255, 96, 28)", `week label ignition at ${width}`);
    assert.equal(week.action.color, "rgb(38, 159, 217)", `week action iron blue at ${width}`);
    assert.deepEqual(week.day, {bg: "rgb(18, 26, 35)", color: "rgb(244, 247, 250)", border: "rgb(104, 121, 139)"}, `unselected day at ${width}`);
    assert.deepEqual(week.selected, {bg: "rgb(255, 96, 28)", color: "rgb(9, 13, 19)", border: "rgb(255, 96, 28)"}, `selected day at ${width}`);
    assert.ok(await js("document.documentElement.scrollWidth<=innerWidth"), `no overflow at ${width}x${height}`);
  }
});

test("other programs keep their identity (no FORGED triphasic spill)", async () => {
  // Issue #299 stamps the other eleven programs (including TONE/megan) with
  // data-theme="graphite-dark" and their own data-program; they never take the
  // FORGED (triphasic) scope or Ignition. TONE adds Iron Blue #269FD9.
  await size(390, 844);
  for (const id of ["megan", "cobalt", "rpe", "athlete", "furnace", "conjugate",
    "functional", "essentials", "alloy", "tut", "ignition"]) {
    await open("/control/preview/" + id + "?band=high");
    const state = await js("({program:document.documentElement.dataset.program,theme:document.documentElement.dataset.theme||null})");
    assert.equal(state.program, id, id + " keeps its own program hook");
    assert.notEqual(state.program, "triphasic", id);
    assert.equal(state.theme, "graphite-dark", id + " carries the #299 dark theme hook");
    assert.equal((await computed("body")).bg, "rgb(9, 13, 19)", id + " body graphite-dark");
    if (id === "megan") {
      const primary = await computed("#start-workout, .workout-start.primary, .button.primary");
      assert.equal(primary.bg, "rgb(38, 159, 217)", "TONE primary is Iron Blue");
      assert.equal(primary.color, "rgb(9, 13, 19)", "TONE primary uses dark ink");
    }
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
    const theme = await js(`(() => {
      const pick=(s,props)=>{const el=document.querySelector(s);if(!el)return null;const st=getComputedStyle(el);const o={};for(const p of props)o[p]=st[p];return o;};
      return {
        card: pick('#view .set-card.up-next', ['backgroundImage']),
        presc: pick('.set-prescription', ['color']),
        logTile: pick('.log-tile-value, #view .set-card.up-next input', ['backgroundImage']),
        railHere: pick('.cga-progress span.here', ['outlineColor']),
        railBar: pick('.cga-progress span i', ['backgroundColor']),
        why: pick('.cga-live-why summary', ['color']),
        finish: pick('#cga-finish-bottom', ['backgroundColor', 'color'])
      };
    })()`);
    assert.ok(theme.card.backgroundImage.includes("rgb(24, 33, 44)") && !theme.card.backgroundImage.includes("rgb(29, 48, 70)"), `set card graphite at ${width}: ${theme.card.backgroundImage}`);
    assert.equal(theme.presc.color, "rgb(255, 96, 28)", `prescription ignition at ${width}`);
    assert.ok(theme.logTile.backgroundImage.includes("rgb(24, 33, 44)") && !theme.logTile.backgroundImage.includes("rgb(36, 59, 83)"), `log tile graphite at ${width}: ${theme.logTile.backgroundImage}`);
    if (theme.railHere) assert.equal(theme.railHere.outlineColor, "rgb(255, 96, 28)", `set rail marker at ${width}`);
    if (theme.railBar) assert.equal(theme.railBar.backgroundColor, "rgb(255, 96, 28)", `set rail fill at ${width}`);
    if (theme.why) assert.equal(theme.why.color, "rgb(255, 96, 28)", `why-this-weight at ${width}`);
    assert.deepEqual(theme.finish, {backgroundColor: "rgb(255, 96, 28)", color: "rgb(9, 13, 19)"}, `Finish ignition at ${width}`);
    const expired = await js(`(() => {
      const clock=document.querySelector('.workout-clock'); const card=document.querySelector('#view .set-card.up-next');
      clock.classList.add('rest-expired'); card.classList.add('rest-expired');
      const c=getComputedStyle(clock), k=getComputedStyle(card), p=getComputedStyle(card.querySelector('.set-prescription'));
      const r={clockBg:c.backgroundColor,clockBorder:c.borderTopColor,cardBg:k.backgroundColor,cardBorder:k.borderTopColor,presc:p.color};
      clock.classList.remove('rest-expired'); card.classList.remove('rest-expired');
      return r;
    })()`);
    assert.deepEqual(expired, {clockBg: "rgb(87, 38, 46)", clockBorder: "rgb(255, 135, 144)", cardBg: "rgb(66, 36, 45)", cardBorder: "rgb(255, 135, 144)", presc: "rgb(255, 200, 87)"}, `rest-expired warning at ${width}`);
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

test("finish notes and summary screens are graphite (no old navy)", async () => {
  await size(390, 844);
  await open("/control/preview/triphasic?band=high");
  await js("document.querySelector('#start-workout').click()");
  await until("workout or preflight", () => js(
    "document.querySelector('#cga-preflight[open]') ? 'check' : document.body.classList.contains('cga-takeover') ? 'running' : ''"));
  if (await js("!!document.querySelector('#cga-preflight[open]')"))
    await js("document.querySelector('[data-preflight-skip]').click()");
  await until("running", () => js("document.body.classList.contains('cga-takeover')"));
  await sleep(220);
  await js("document.querySelector('#cga-finish-bottom').click()");
  await until("end notes", () => js("document.body.classList.contains('cga-end-notes') && !!document.querySelector('.cga-end-screen')"));
  const notes = await js(`(() => {
    const pick=(s,props)=>{const el=document.querySelector(s);if(!el)return null;const st=getComputedStyle(el);const o={};for(const p of props)o[p]=st[p];return o;};
    return {
      screen: pick('.cga-end-screen', ['backgroundImage', 'color']),
      notes: pick('#notes', ['backgroundColor', 'borderTopColor']),
      finish: pick('#finish', ['backgroundImage', 'backgroundColor', 'color']),
      row: pick('.cga-end-notes .finish-row>*', ['backgroundImage', 'borderTopColor']),
      back: pick('.cga-end-back', ['backgroundColor', 'borderTopColor'])
    };
  })()`);
  assert.ok(notes.screen.backgroundImage.includes("rgb(24, 33, 44)") && !notes.screen.backgroundImage.includes("rgb(30, 52, 75)"), "finish ground graphite: " + notes.screen.backgroundImage);
  assert.deepEqual({bg: notes.notes.backgroundColor, border: notes.notes.borderTopColor}, {bg: "rgb(18, 26, 35)", border: "rgb(104, 121, 139)"});
  assert.deepEqual({bg: notes.finish.backgroundColor, color: notes.finish.color, img: notes.finish.backgroundImage}, {bg: "rgb(255, 96, 28)", color: "rgb(9, 13, 19)", img: "none"});
  assert.ok(notes.row.backgroundImage.includes("rgb(24, 33, 44)") && !notes.row.backgroundImage.includes("rgb(34, 58, 86)"), "finish row graphite: " + notes.row.backgroundImage);
  assert.equal(notes.row.borderTopColor, "rgb(56, 69, 83)");
  assert.deepEqual(notes.back, {backgroundColor: "rgb(24, 33, 44)", borderTopColor: "rgb(104, 121, 139)"});
  await js("(() => {const d=document.querySelector('#duration'); if(!d) return false; d.value='30'; d.dispatchEvent(new Event('input',{bubbles:true})); d.dispatchEvent(new Event('change',{bubbles:true})); return true;})()");
  await js("document.querySelector('#finish').click()");
  await until("end summary", () => js("document.body.classList.contains('cga-end-summary') && !!document.querySelector('.cga-end-summary')"));
  const summary = await js(`(() => {
    const pick=(s,props)=>{const el=document.querySelector(s);if(!el)return null;const st=getComputedStyle(el);const o={};for(const p of props)o[p]=st[p];return o;};
    return {
      close: pick('.cga-end-close', ['backgroundColor', 'borderTopColor', 'color']),
      metric: pick('.cga-end-metric', ['backgroundImage', 'borderTopColor']),
      span: pick('.cga-end-metric span', ['color']),
      note: pick('.cga-end-note, .cga-end-summary .session-recap', ['backgroundColor', 'borderTopColor', 'color']),
      saved: pick('.cga-end-saved', ['color']),
      fb: pick('.cga-fb', ['backgroundColor', 'borderTopColor'])
    };
  })()`);
  assert.deepEqual(summary.close, {backgroundColor: "rgb(24, 33, 44)", borderTopColor: "rgb(104, 121, 139)", color: "rgb(244, 247, 250)"});
  assert.ok(summary.metric.backgroundImage.includes("rgb(24, 33, 44)") && !summary.metric.backgroundImage.includes("rgb(34, 58, 86)"), "metric graphite: " + summary.metric.backgroundImage);
  assert.ok(["rgb(255, 96, 28)", "rgb(69, 209, 138)", "rgb(255, 200, 87)"].includes(summary.metric.borderTopColor), "metric tone: " + summary.metric.borderTopColor);
  assert.equal(summary.span.color, "rgb(170, 184, 200)");
  assert.ok(summary.note && summary.note.backgroundColor === "rgb(18, 26, 35)" && summary.note.borderTopColor === "rgb(56, 69, 83)", "note graphite: " + JSON.stringify(summary.note));
  if (summary.saved) assert.equal(summary.saved.color, "rgb(69, 209, 138)");
  if (summary.fb) assert.deepEqual({bg: summary.fb.backgroundColor, border: summary.fb.borderTopColor}, {bg: "rgb(18, 26, 35)", border: "rgb(56, 69, 83)"});
});

test("selected-day hover, Pre-Flight sheet, week picker and progress panels are graphite", async () => {
  await size(390, 844);
  await open("/control/preview/triphasic?band=high");
  await cdp("DOM.enable"); await cdp("CSS.enable");
  const {root} = await cdp("DOM.getDocument", {depth: 0});
  const {nodeId} = await cdp("DOM.querySelector", {nodeId: root.nodeId, selector: '.week-plan .day[aria-pressed="true"]'});
  assert.ok(nodeId, "selected day node");
  await cdp("CSS.forcePseudoState", {nodeId, forcedPseudoClasses: ["hover"]});
  const hovered = await js(`(() => {const el=document.querySelector('.week-plan .day[aria-pressed="true"]');const s=getComputedStyle(el);return {bg:s.backgroundColor,color:s.color,border:s.borderTopColor};})()`);
  await cdp("CSS.forcePseudoState", {nodeId, forcedPseudoClasses: []});
  assert.deepEqual(hovered, {bg: "rgb(255, 96, 28)", color: "rgb(9, 13, 19)", border: "rgb(255, 96, 28)"}, "selected day keeps ignition on hover");
  // Week picker, open.
  await js("document.querySelector('.week-nav-trigger').click()");
  await until("week picker open", () => js("(() => {const g=document.querySelector('.phase-group');return g && g.checkVisibility();})()"));
  const picker = await js(`(() => {
    const pick=(s,props)=>{const el=document.querySelector(s);if(!el)return null;const st=getComputedStyle(el);const o={};for(const p of props)o[p]=st[p];return o;};
    return {group: pick('.phase-group', ['backgroundColor','borderTopColor']),
      selected: pick('.phase-week[aria-pressed="true"]', ['backgroundColor','borderTopColor','color']),
      week: pick('.phase-week:not([aria-pressed="true"])', ['backgroundColor','borderTopColor','color'])};
  })()`);
  assert.deepEqual(picker.group, {backgroundColor: "rgb(24, 33, 44)", borderTopColor: "rgb(255, 96, 28)"}, "phase group graphite");
  assert.deepEqual(picker.selected, {backgroundColor: "rgb(255, 96, 28)", borderTopColor: "rgb(255, 96, 28)", color: "rgb(9, 13, 19)"}, "selected week ignition");
  assert.deepEqual(picker.week, {backgroundColor: "rgb(18, 26, 35)", borderTopColor: "rgb(104, 121, 139)", color: "rgb(244, 247, 250)"}, "unselected week graphite");
  // Pre-Flight Check sheet (first screen after Start workout).
  await open("/control/preview/triphasic?band=high");
  await js("document.querySelector('#start-workout').click()");
  await until("preflight", () => js("!!document.querySelector('#cga-preflight[open]')"));
  await sleep(120);
  const pre = await js(`(() => {
    const pick=(s,props)=>{const el=document.querySelector(s);if(!el)return null;const st=getComputedStyle(el);const o={};for(const p of props)o[p]=st[p];return o;};
    return {sheet: pick('.cga-preflight', ['backgroundColor','borderTopColor']),
      head: pick('.cga-preflight .cga-preflight-head', ['backgroundColor','borderBottomColor']),
      foot: pick('.cga-preflight .cga-preflight-foot', ['backgroundColor','borderTopColor']),
      close: pick('.cga-preflight-close', ['backgroundColor','color']),
      h2: pick('.cga-preflight-head h2', ['color']), p: pick('.cga-preflight-head p', ['color']),
      zone: pick('.cga-preflight-zone', ['backgroundColor']),
      zoneP: pick('.cga-preflight-zone p', ['color']),
      tag: pick('.cga-preflight-tags button', ['backgroundColor','borderTopColor','color']),
      start: pick('.cga-preflight-start', ['backgroundColor','borderTopColor','color']),
      skip: pick('.cga-preflight-skip', ['color'])};
  })()`);
  assert.deepEqual(pre.sheet, {backgroundColor: "rgb(18, 26, 35)", borderTopColor: "rgb(104, 121, 139)"}, "preflight sheet graphite");
  assert.deepEqual(pre.head, {backgroundColor: "rgb(18, 26, 35)", borderBottomColor: "rgb(56, 69, 83)"}, "preflight header graphite");
  assert.deepEqual(pre.foot, {backgroundColor: "rgb(18, 26, 35)", borderTopColor: "rgb(56, 69, 83)"}, "preflight footer graphite");
  assert.deepEqual(pre.close, {backgroundColor: "rgb(24, 33, 44)", color: "rgb(244, 247, 250)"});
  assert.equal(pre.h2.color, "rgb(244, 247, 250)");
  assert.equal(pre.p.color, "rgb(170, 184, 200)");
  assert.equal(pre.zone.backgroundColor, "rgb(24, 33, 44)");
  assert.equal(pre.zoneP.color, "rgb(244, 247, 250)");
  if (pre.tag) assert.deepEqual(pre.tag, {backgroundColor: "rgb(24, 33, 44)", borderTopColor: "rgb(104, 121, 139)", color: "rgb(244, 247, 250)"});
  assert.deepEqual(pre.start, {backgroundColor: "rgb(255, 96, 28)", borderTopColor: "rgb(255, 96, 28)", color: "rgb(9, 13, 19)"}, "Start Session ignition");
  assert.equal(pre.skip.color, "rgb(170, 184, 200)");
  // My progress tab: momentum strip and "Your last 7 days" tiles.
  await open("/control/preview/triphasic?band=high#progress");
  await until("progress panels", () => js("!!document.querySelector('.momentum') && !!document.querySelector('.weekly-report .momentum-stat')"));
  const prog = await js(`(() => {
    const pick=(s,props)=>{const el=document.querySelector(s);if(!el)return null;const st=getComputedStyle(el);const o={};for(const p of props)o[p]=st[p];return o;};
    return {momentum: pick('.momentum', ['backgroundImage']),
      stat: pick('.momentum-stat', ['backgroundColor','borderTopColor']),
      span: pick('.momentum-stat span', ['color']), strong: pick('.momentum-stat strong', ['color']),
      weekly: pick('.weekly-report .momentum-stat', ['backgroundColor','borderTopColor'])};
  })()`);
  assert.ok(prog.momentum.backgroundImage.includes("rgb(24, 33, 44)") && prog.momentum.backgroundImage.includes("rgb(18, 26, 35)") && !prog.momentum.backgroundImage.includes("rgb(30, 52, 75)"), "momentum graphite: " + prog.momentum.backgroundImage);
  assert.deepEqual(prog.stat, {backgroundColor: "rgb(18, 26, 35)", borderTopColor: "rgb(56, 69, 83)"});
  assert.equal(prog.span.color, "rgb(38, 159, 217)");
  assert.equal(prog.strong.color, "rgb(244, 247, 250)");
  assert.deepEqual(prog.weekly, {backgroundColor: "rgb(18, 26, 35)", borderTopColor: "rgb(56, 69, 83)"}, "last-7-days tiles graphite");
});

test("sync notice, tempo overlay, selected options, switch card, screening and risk dialog are graphite", async () => {
  await size(390, 844);
  await open("/control/preview/triphasic?band=high");
  // Classes the preview flow does not reach are mounted under the real FORGED document
  // (real stylesheets, html[data-program="triphasic"]) and read through getComputedStyle.
  const r = await js(`(() => {
    const host=document.createElement('div'); host.innerHTML=\`
      <button type="button" class="cga-preflight-pill" data-color="amber">Steady · 6/10</button>
      <div class="journal-version-summary"><p class="journal-exercise-line">x</p></div>
      <div id="journal-action-dock"><div id="journal-status" class="journal-action">sync <a href="#">Retry</a></div></div>
      <div id="journal-status" class="journal-conflict-open"><button>Keep</button><button aria-pressed="true">Use</button><a href="#">Details</a><p class="journal-choice-warning">Careful</p></div>
      <div class="tb-focus"><span class="tb-focus-count">3</span><div class="tb-focus-meta">m</div><div class="tb-focus-line"></div><div class="tb-focus-controls"><button class="tb-btn">Pause</button></div></div>
      <div class="tb-focus tb-focus-paused"><div class="tb-focus-line"></div></div>
      <div class="conditioning-choices"><div class="choice"><p>c</p><button aria-pressed="true">Pick</button></div></div>
      <div class="inline-swap-options"><button class="button" aria-pressed="true">Swap</button></div>
      <div class="pulse-switch-card"><h3>card</h3></div>
      <div class="screening-banner"><p>Notice</p><button>Review</button></div>
      <form class="screening-form"><label>Date <input type="date" value="2026-12-29"></label></form>
      <div class="screening-q"><fieldset><legend>Q</legend><label>Yes</label></fieldset></div>
      <div class="risk-ack"><p class="risk-ack-kicker">K</p><p>Body</p><label class="risk-ack-check"><input type="checkbox"> I agree</label><p class="risk-ack-error">Err</p><p class="risk-ack-note">Note</p></div>\`;
    document.body.appendChild(host);
    const pick=(s,props)=>{const el=host.querySelector(s);if(!el)return null;const st=getComputedStyle(el);const o={};for(const p of props)o[p]=st[p];return o;};
    const out={
      pill: pick('.cga-preflight-pill', ['backgroundColor','borderTopColor','color']),
      jline: pick('.journal-exercise-line', ['borderLeftColor']),
      jstatus: pick('#journal-action-dock #journal-status', ['backgroundColor','borderTopColor','color']),
      jlink: pick('#journal-action-dock #journal-status a', ['color']),
      conflict: pick('#journal-status.journal-conflict-open', ['backgroundColor','borderTopColor','color']),
      cbtn: pick('#journal-status.journal-conflict-open button:not([aria-pressed])', ['backgroundColor','borderTopColor','color']),
      cbtnSel: pick('#journal-status.journal-conflict-open button[aria-pressed="true"]', ['backgroundColor','borderTopColor','color']),
      clink: pick('#journal-status.journal-conflict-open a', ['color']),
      cwarn: pick('#journal-status.journal-conflict-open .journal-choice-warning', ['color']),
      tbf: pick('.tb-focus', ['backgroundColor','color']),
      tbcount: pick('.tb-focus-count', ['color']),
      tbmeta: pick('.tb-focus-meta', ['color']),
      tbbtn: pick('.tb-focus-controls .tb-btn', ['color','borderTopColor']),
      tbpaused: pick('.tb-focus-paused .tb-focus-line', ['backgroundColor']),
      choiceBtn: pick('.choice button[aria-pressed="true"]', ['backgroundColor','borderTopColor','color']),
      swapBtn: pick('.inline-swap-options .button[aria-pressed="true"]', ['backgroundColor','borderTopColor','color']),
      switchCard: pick('.pulse-switch-card', ['backgroundColor','borderTopColor']),
      banner: pick('.screening-banner', ['backgroundColor','borderLeftColor','color']),
      bannerBtn: pick('.screening-banner button', ['color']),
      date: pick('.screening-form input[type="date"]', ['backgroundColor','borderTopColor','color']),
      ack: pick('.risk-ack', ['backgroundColor','borderTopColor','color']),
      ackKicker: pick('.risk-ack .risk-ack-kicker', ['color']),
      ackP: pick('.risk-ack p:not(.risk-ack-kicker):not(.risk-ack-error):not(.risk-ack-note)', ['color']),
      ackCheck: pick('.risk-ack .risk-ack-check', ['backgroundColor','borderTopColor']),
      ackErr: pick('.risk-ack .risk-ack-error', ['color']),
      ackNote: pick('.risk-ack .risk-ack-note', ['color'])
    };
    host.remove(); return out;
  })()`);
  assert.deepEqual(r.pill, {backgroundColor: "rgb(24, 33, 44)", borderTopColor: "rgb(104, 121, 139)", color: "rgb(251, 191, 102)"}, "readiness pill graphite with readiness colour kept");
  assert.equal(r.jline.borderLeftColor, "rgb(255, 96, 28)");
  assert.deepEqual(r.jstatus, {backgroundColor: "rgb(18, 26, 35)", borderTopColor: "rgb(104, 121, 139)", color: "rgb(244, 247, 250)"}, "sync notice graphite");
  assert.equal(r.jlink.color, "rgb(38, 159, 217)");
  assert.deepEqual(r.conflict, {backgroundColor: "rgb(18, 26, 35)", borderTopColor: "rgb(104, 121, 139)", color: "rgb(244, 247, 250)"}, "conflict panel graphite");
  assert.deepEqual(r.cbtn, {backgroundColor: "rgb(24, 33, 44)", borderTopColor: "rgb(104, 121, 139)", color: "rgb(244, 247, 250)"});
  assert.deepEqual(r.cbtnSel, {backgroundColor: "rgb(255, 96, 28)", borderTopColor: "rgb(255, 96, 28)", color: "rgb(9, 13, 19)"});
  assert.equal(r.clink.color, "rgb(38, 159, 217)");
  assert.equal(r.cwarn.color, "rgb(244, 247, 250)");
  assert.deepEqual(r.tbf, {backgroundColor: "rgb(9, 13, 19)", color: "rgb(244, 247, 250)"}, "tempo overlay onyx");
  assert.equal(r.tbcount.color, "rgb(255, 96, 28)");
  assert.equal(r.tbmeta.color, "rgb(170, 184, 200)");
  assert.deepEqual(r.tbbtn, {color: "rgb(244, 247, 250)", borderTopColor: "rgb(104, 121, 139)"});
  assert.equal(r.tbpaused.backgroundColor, "rgb(244, 247, 250)", "paused tempo line stays distinct");
  assert.deepEqual(r.choiceBtn, {backgroundColor: "rgb(255, 96, 28)", borderTopColor: "rgb(255, 96, 28)", color: "rgb(9, 13, 19)"});
  assert.deepEqual(r.swapBtn, {backgroundColor: "rgb(255, 96, 28)", borderTopColor: "rgb(255, 96, 28)", color: "rgb(9, 13, 19)"});
  assert.deepEqual(r.switchCard, {backgroundColor: "rgb(18, 26, 35)", borderTopColor: "rgb(56, 69, 83)"});
  assert.deepEqual(r.banner, {backgroundColor: "rgb(24, 33, 44)", borderLeftColor: "rgb(255, 96, 28)", color: "rgb(244, 247, 250)"});
  assert.equal(r.bannerBtn.color, "rgb(9, 13, 19)");
  assert.deepEqual(r.date, {backgroundColor: "rgb(18, 26, 35)", borderTopColor: "rgb(104, 121, 139)", color: "rgb(244, 247, 250)"});
  assert.deepEqual(r.ack, {backgroundColor: "rgb(18, 26, 35)", borderTopColor: "rgb(104, 121, 139)", color: "rgb(244, 247, 250)"}, "risk-ack dialog graphite");
  assert.equal(r.ackKicker.color, "rgb(255, 96, 28)");
  assert.equal(r.ackP.color, "rgb(170, 184, 200)");
  assert.deepEqual(r.ackCheck, {backgroundColor: "rgb(24, 33, 44)", borderTopColor: "rgb(104, 121, 139)"});
  assert.equal(r.ackErr.color, "rgb(255, 135, 144)", "error state distinct");
  assert.equal(r.ackNote.color, "rgb(170, 184, 200)");
  // TONE is in the #299 graphite scope too: same dialog/pill surfaces, Iron Blue accent.
  await open("/control/preview/megan?band=high");
  const other = await js(`(() => {const h=document.createElement('div');h.innerHTML='<div class="risk-ack"></div><button class="cga-preflight-pill">x</button>';document.body.appendChild(h);const a=getComputedStyle(h.querySelector('.risk-ack')).backgroundColor;const p=getComputedStyle(h.querySelector('.cga-preflight-pill')).backgroundColor;h.remove();return {a,p};})()`);
  assert.equal(other.a, "rgb(18, 26, 35)", "risk-ack is graphite in TONE");
  assert.equal(other.p, "rgb(24, 33, 44)", "preflight pill is graphite in TONE");
});

test("no page error was thrown in any scenario", () => assert.deepEqual(pageErrors, []));

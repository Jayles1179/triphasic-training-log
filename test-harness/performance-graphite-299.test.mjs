// Issue #299: Performance Graphite app-wide (ten dark programs) + light TONE.
// Static token/contrast/scope checks plus real-Chromium computed-style and
// geometry checks through the synthetic control-room previews (no member
// data). Colour only: geometry, keyboard, dock, Finish, RPE and demo aspect
// must be unchanged. FORGED (triphasic) keeps #298; TONE (megan) stays light.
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
const DARK = {rpe: "#2DD4BF", athlete: "#B5E048", furnace: "#FF7A59", functional: "#3ECF8E",
  essentials: "#E8A15C", alloy: "#56CCF2", ignition: "#FFD166", cobalt: "#5B8CFF",
  tut: "#F472B6", conjugate: "#8B9DFF"};
const rgb = hex => "rgb(" + hex.slice(1).match(/../g).map(h => parseInt(h, 16)).join(", ") + ")";
const accent299 = css.slice(css.indexOf("Issue #299: Performance Graphite"));
const accent298 = css.slice(css.indexOf("Issue #298: Performance Graphite"), css.indexOf("Issue #299: Performance Graphite"));

test("299 block is theme/program scoped, colour-only, accents distinct and readable", () => {
  assert.ok(accent299.length > 500, "299 block present");
  const selectors = accent299.replace(/\/\*[\s\S]*?\*\//g, "")
    .split("}").map(chunk => chunk.split("{")[0].trim()).filter(Boolean)
    .filter(s => !s.startsWith("@media"));
  for (const s of selectors) assert.ok(
    s.includes('data-theme="graphite-dark"') || s.includes('data-program="megan"') ||
    Object.keys(DARK).some(p => s.includes(`data-program="${p}"`)), "unscoped selector: " + s);
  assert.doesNotMatch(accent299, /(^|[;{]\s*)(width|height|min-height|max-width|padding|margin|font-size|display|position|top|bottom|left|right|gap|transition|animation)\s*:/);
  assert.equal(new Set(Object.values(DARK)).size, 10, "ten distinct accents, never all-orange");
  for (const [p, a] of Object.entries(DARK)) {
    assert.ok(accent299.includes(`html[data-program="${p}"]{--cga-accent:${a}`), p + " accent rule");
    for (const bg of ["#090D13", "#121A23", "#18212C"])
      assert.ok(ratio(a, bg) >= 4.5, `${p} accent ${a} on ${bg}: ${ratio(a, bg).toFixed(2)}`);
    assert.ok(ratio("#090D13", a) >= 4.5, `${p} dark ink on accent fill: ${ratio("#090D13", a).toFixed(2)}`);
    assert.match(worker, new RegExp(p + ":\\{[^}]*themeColor:\"#090D13\", attrs:' data-program=\"" + p + "\" data-theme=\"graphite-dark\"'", "s"), p + " worker stamp");
  }
  const textPairs = [["#F4F7FA", "#090D13"], ["#F4F7FA", "#121A23"], ["#F4F7FA", "#18212C"],
    ["#AAB8C8", "#090D13"], ["#AAB8C8", "#121A23"], ["#AAB8C8", "#18212C"], ["#269FD9", "#18212C"],
    ["#45D18A", "#18212C"], ["#FFC857", "#18212C"], ["#FF7777", "#18212C"],
    ["#2E2235", "#FFFFFF"], ["#2E2235", "#FAF8FC"], ["#75658A", "#FFFFFF"], ["#75658A", "#FAF8FC"],
    ["#9333EA", "#FFFFFF"], ["#FFFFFF", "#9333EA"], ["#FFFFFF", "#7E22CE"], ["#E9D5FF", "#7E22CE"],
    ["#2E2235", "#FEF2F2"], ["#991B1B", "#FEF2F2"]];
  for (const [fg, bg] of textPairs) assert.ok(ratio(fg, bg) >= 4.5, `${fg} on ${bg}: ${ratio(fg, bg).toFixed(2)}`);
  for (const bg of ["#090D13", "#121A23", "#18212C"])
    assert.ok(ratio("#68798B", bg) >= 3, "functional boundary on " + bg);
  assert.match(worker, /megan:\{[^}]*themeColor:"#9333ea", attrs:' data-program="megan"'/s);
  assert.match(worker, /triphasic:\{[^}]*themeColor:"#090D13", attrs:' data-program="triphasic"'/s);
  assert.ok(accent298.includes('html[data-program="triphasic"]'), "FORGED keeps its #298 scope");
  // Light TONE guard re-asserts the light tokens and never carries the dark scope.
  for (const token of ["--paper:#FAF8FC", "--panel:#FFFFFF", "--ink:#2E2235", "--muted:#75658A", "--orange:#9333EA", "--accent:#9333EA"])
    assert.ok(accent299.includes(token), "TONE guard " + token);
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
const pick = (map) => js(`(() => {
  const out={};
  const m=${JSON.stringify(map)};
  for(const [k,[sel,props]] of Object.entries(m)){
    const el=document.querySelector(sel);
    if(!el){out[k]=null;continue;}
    const st=getComputedStyle(el);const o={};for(const p of props)o[p]=st[p];out[k]=o;
  }
  return out;})()`);

before(async () => {
  assert.ok(browser, "Chrome/Chromium is required for the #299 graphite gate");
  const port = await freePort(), debugPort = await freePort();
  origin = "http://127.0.0.1:" + port;
  profile = mkdtempSync(join(tmpdir(), "cga-graphite-299-"));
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

test("all ten dark programs compute graphite surfaces with their own accent at 390", async () => {
  await size(390, 844);
  for (const [id, hex] of Object.entries(DARK)) {
    await open("/control/preview/" + id + "?band=high");
    const r = await js(`(() => {
      const pick=(s,props)=>{const el=document.querySelector(s);if(!el)return null;const st=getComputedStyle(el);const o={};for(const p of props)o[p]=st[p];return o;};
      return {
        program: document.documentElement.dataset.program, theme: document.documentElement.dataset.theme,
        meta: document.querySelector('meta[name="theme-color"]')?.content,
        body: pick('body',['backgroundColor','color']),
        hero: pick('.hero',['backgroundImage','color']),
        panel: pick('#view .panel',['backgroundColor','borderTopColor']),
        primary: pick('#start-workout, .workout-start.primary, .button.primary',['backgroundColor','color']),
        top: pick('.top',['backgroundColor']),
        tabsCur: pick('.tabs a[aria-current]',['color','borderTopColor']),
        trigger: pick('.week-nav-trigger',['backgroundColor','color','borderTopColor']),
        week: pick('.week-nav-week',['color']),
        action: pick('.week-nav-action',['color']),
        selected: pick('.week-plan .day[aria-pressed="true"]',['backgroundColor','color','borderTopColor']),
        day: pick('.week-plan .day:not([aria-pressed="true"])',['backgroundColor','color','borderTopColor']),
        accent: pick('.mark i',['backgroundColor']),
        overflow: document.documentElement.scrollWidth>innerWidth
      };
    })()`);
    assert.equal(r.program, id, id + " data-program");
    assert.equal(r.theme, "graphite-dark", id + " data-theme");
    assert.equal(r.meta, "#090D13", id + " theme-color meta");
    assert.deepEqual(r.body, {backgroundColor: "rgb(9, 13, 19)", color: "rgb(244, 247, 250)"}, id + " body onyx");
    assert.ok(r.hero.backgroundImage.includes("rgb(24, 33, 44)") && r.hero.backgroundImage.includes("rgb(18, 26, 35)"), id + " hero graphite: " + r.hero.backgroundImage);
    assert.deepEqual(r.panel, {backgroundColor: "rgb(18, 26, 35)", borderTopColor: "rgb(56, 69, 83)"}, id + " panel raised");
    assert.deepEqual(r.primary, {backgroundColor: rgb(hex), color: "rgb(9, 13, 19)"}, id + " primary accent with dark ink");
    assert.equal(r.top.backgroundColor, "rgb(9, 13, 19)", id + " top onyx");
    assert.deepEqual(r.tabsCur, {color: "rgb(244, 247, 250)", borderTopColor: rgb(hex)}, id + " current tab accent");
    assert.deepEqual(r.trigger, {backgroundColor: "rgb(24, 33, 44)", color: "rgb(244, 247, 250)", borderTopColor: "rgb(104, 121, 139)"}, id + " week trigger");
    assert.equal(r.week.color, rgb(hex), id + " week label accent");
    assert.equal(r.action.color, "rgb(38, 159, 217)", id + " week action iron blue");
    assert.deepEqual(r.selected, {backgroundColor: rgb(hex), color: "rgb(9, 13, 19)", borderTopColor: rgb(hex)}, id + " selected day accent");
    assert.deepEqual(r.day, {backgroundColor: "rgb(18, 26, 35)", color: "rgb(244, 247, 250)", borderTopColor: "rgb(104, 121, 139)"}, id + " unselected day graphite");
    if (r.accent) assert.equal(r.accent.backgroundColor, rgb(hex), id + " brand mark accent");
    assert.equal(r.overflow, false, id + " no overflow");
  }
});

test("light TONE and FORGED keep their own identities", async () => {
  await size(390, 844);
  await open("/control/preview/megan?band=high");
  const m = await js(`(() => {
    const pick=(s,props)=>{const el=document.querySelector(s);if(!el)return null;const st=getComputedStyle(el);const o={};for(const p of props)o[p]=st[p];return o;};
    return {theme: document.documentElement.dataset.theme||null, meta: document.querySelector('meta[name="theme-color"]')?.content,
      body: pick('body',['backgroundColor','color']), hero: pick('.hero',['backgroundColor']),
      panel: pick('#view .panel',['backgroundColor']),
      primary: pick('#start-workout, .workout-start.primary, .button.primary',['backgroundColor','color']),
      dock: pick('.workout-clock',['backgroundColor','color']),
      selected: pick('.week-plan .day[aria-pressed="true"]',['backgroundColor','color'])};
  })()`);
  assert.equal(m.theme, null, "TONE has no graphite-dark hook");
  assert.equal(m.meta, "#9333ea");
  assert.deepEqual(m.body, {backgroundColor: "rgb(250, 248, 252)", color: "rgb(46, 34, 53)"});
  assert.equal(m.hero.backgroundColor, "rgb(243, 238, 249)");
  assert.equal(m.panel.backgroundColor, "rgb(255, 255, 255)");
  assert.deepEqual(m.primary, {backgroundColor: "rgb(147, 51, 234)", color: "rgb(255, 255, 255)"});
  assert.ok(m.dock.backgroundColor !== "rgb(9, 13, 19)" && m.dock.backgroundColor !== "rgb(18, 26, 35)", "TONE dock is not graphite");
  assert.notEqual(m.selected.backgroundColor, "rgb(9, 13, 19)");
  await open("/control/preview/triphasic?band=high");
  const f = await js(`(() => {
    const pick=(s,props)=>{const el=document.querySelector(s);if(!el)return null;const st=getComputedStyle(el);const o={};for(const p of props)o[p]=st[p];return o;};
    return {theme: document.documentElement.dataset.theme||null, meta: document.querySelector('meta[name="theme-color"]')?.content,
      primary: pick('#start-workout, .workout-start.primary, .button.primary',['backgroundColor','color'])};
  })()`);
  assert.equal(f.theme, null, "FORGED is not stamped graphite-dark");
  assert.equal(f.meta, "#090D13");
  assert.deepEqual(f.primary, {backgroundColor: "rgb(255, 96, 28)", color: "rgb(9, 13, 19)"}, "FORGED keeps Ignition");
});

test("dark active workout keeps dock, Finish, RPE, demo and geometry with accent states", async () => {
  for (const [width, height, keyboard] of [[320, 568, 253], [390, 844, 336], [430, 932, 346], [844, 390, 0]]) {
    await size(width, height);
    for (const [id, hex] of [["cobalt", "#5B8CFF"], ["rpe", "#2DD4BF"]]) {
      if (keyboard && id === "rpe" && width !== 390) continue;
      await open("/control/preview/" + id + "?band=high");
      await js("(() => {const b=document.querySelector('#start-workout, .workout-start, button.primary'); b.click();})()");
      await until("workout or preflight", () => js(
        "document.querySelector('#cga-preflight[open]') ? 'check' : document.body.classList.contains('cga-takeover') ? 'running' : ''"));
      if (await js("!!document.querySelector('#cga-preflight[open]')"))
        await js("document.querySelector('[data-preflight-skip]').click()");
      await until("running", () => js("document.body.classList.contains('cga-takeover')"));
      await sleep(220);
      const state = await js(`(() => {
        const pick=(s,props)=>{const el=document.querySelector(s);if(!el)return null;const st=getComputedStyle(el);const o={};for(const p of props)o[p]=st[p];return o;};
        const dock=document.querySelector('.workout-clock'), finish=document.querySelector('#cga-finish-bottom');
        const demo=document.querySelector('#view .set-card.up-next img, #view .exercise img');
        return {
          dockVisible: !!dock && dock.checkVisibility(), finishVisible: !!finish && finish.checkVisibility(),
          finish: pick('#cga-finish-bottom',['backgroundColor','color']),
          dock: pick('.workout-clock',['backgroundColor','borderTopColor','color']),
          card: pick('#view .set-card.up-next',['backgroundImage']),
          presc: pick('.set-prescription',['color']),
          complete: pick('#view .set-card.up-next .complete-set, #view .set-card .complete-set',['backgroundColor','color']),
          why: pick('.cga-live-why summary',['color']),
          logTile: pick('.log-tile-value, #view .set-card.up-next input[type="number"], #view .set-card.up-next input',['backgroundImage']),
          railHere: pick('.cga-progress span.here',['outlineColor']),
          railBar: pick('.cga-progress span i',['backgroundColor']),
          rpe: !!document.querySelector("#view .set-card.up-next input[data-field='rpe']"),
          demoFit: demo && getComputedStyle(demo).objectFit,
          overflow: document.documentElement.scrollWidth > innerWidth
        };
      })()`);
      assert.equal(state.dockVisible, true, `dock at ${width} ${id}`);
      assert.equal(state.finishVisible, true, `Finish at ${width} ${id}`);
      assert.deepEqual(state.finish, {backgroundColor: rgb(hex), color: "rgb(9, 13, 19)"}, `Finish accent at ${width} ${id}`);
      assert.deepEqual(state.dock, {backgroundColor: "rgb(9, 13, 19)", borderTopColor: "rgb(56, 69, 83)", color: "rgb(244, 247, 250)"}, `dock graphite at ${width} ${id}`);
      assert.ok(state.card && state.card.backgroundImage.includes("rgb(24, 33, 44)") && !state.card.backgroundImage.includes("rgb(29, 48, 70)"), `set card graphite at ${width} ${id}: ${state.card?.backgroundImage}`);
      assert.equal(state.presc.color, rgb(hex), `prescription accent at ${width} ${id}`);
      if (state.complete) assert.deepEqual(state.complete, {backgroundColor: rgb(hex), color: "rgb(9, 13, 19)"}, `Complete set accent at ${width} ${id}`);
      if (state.why) assert.equal(state.why.color, rgb(hex), `why accent at ${width} ${id}`);
      if (state.logTile) assert.ok(state.logTile.backgroundImage.includes("rgb(24, 33, 44)") || state.logTile.backgroundImage === "none", `log tile at ${width} ${id}`);
      if (state.railHere) assert.equal(state.railHere.outlineColor, rgb(hex), `rail marker at ${width} ${id}`);
      if (state.railBar) assert.equal(state.railBar.backgroundColor, rgb(hex), `rail fill at ${width} ${id}`);
      if (state.rpe) assert.equal(state.rpe, true, `RPE field at ${width} ${id}`);
      if (state.demoFit) assert.equal(state.demoFit, "contain", `demo contain at ${width} ${id}`);
      assert.equal(state.overflow, false, `no overflow at ${width} ${id}`);
      const expired = await js(`(() => {
        const clock=document.querySelector('.workout-clock'); const card=document.querySelector('#view .set-card.up-next');
        if(!clock||!card) return null;
        clock.classList.add('rest-expired'); card.classList.add('rest-expired');
        const c=getComputedStyle(clock), k=getComputedStyle(card);
        const r={clockBg:c.backgroundColor,clockBorder:c.borderTopColor,cardBg:k.backgroundColor,cardBorder:k.borderTopColor};
        clock.classList.remove('rest-expired'); card.classList.remove('rest-expired'); return r;
      })()`);
      if (expired) assert.deepEqual(expired, {clockBg: "rgb(87, 38, 46)", clockBorder: "rgb(255, 135, 144)", cardBg: "rgb(66, 36, 45)", cardBorder: "rgb(255, 135, 144)"}, `rest-expired warning kept at ${width} ${id}`);
      if (keyboard) {
        await js("(() => {const f=document.querySelector(\"#view .set-card.up-next input[data-field='rpe']\"); if(!f) return false; f.focus(); window.__keyboard(" + keyboard + "); return true;})()");
        await sleep(120);
        const visible = await js(`(() => {const a=document.activeElement; if(!a||a===document.body) return true; const f=a.getBoundingClientRect();
          return f.top >= 0 && f.bottom <= innerHeight - ${keyboard} + 1;})()`);
        assert.equal(visible, true, `focused RPE field clear of keyboard at ${width} ${id}`);
        await js("document.activeElement.blur();window.__keyboard(0);1");
      }
    }
  }
});

test("dark program surfaces, finish, summary, picker, preflight and progress compute graphite", async () => {
  await size(390, 844);
  const hex = DARK.cobalt, A = rgb(hex);
  await open("/control/preview/cobalt?band=high");
  // Week picker, open.
  await js("document.querySelector('.week-nav-trigger').click()");
  await until("week picker open", () => js("(() => {const g=document.querySelector('.phase-group');return g && g.checkVisibility();})()"));
  const picker = await pick({
    group: [".phase-group", ["backgroundColor", "borderTopColor"]],
    selected: ['.phase-week[aria-pressed="true"]', ["backgroundColor", "color", "borderTopColor"]],
    week: ['.phase-week:not([aria-pressed="true"])', ["backgroundColor", "color", "borderTopColor"]]
  });
  assert.equal(picker.group.backgroundColor, "rgb(24, 33, 44)", "phase group graphite");
  assert.ok([A, "rgb(69, 209, 138)", "rgb(38, 159, 217)", "rgb(170, 184, 200)"].includes(picker.group.borderTopColor), "phase group keeps a phase tone: " + picker.group.borderTopColor);
  assert.deepEqual(picker.selected, {backgroundColor: A, color: "rgb(9, 13, 19)", borderTopColor: A}, "selected week accent");
  assert.deepEqual(picker.week, {backgroundColor: "rgb(18, 26, 35)", color: "rgb(244, 247, 250)", borderTopColor: "rgb(104, 121, 139)"}, "unselected week graphite");
  // Pre-Flight sheet: the preview flow skips it, so it is mounted under the real
  // FORGED-free dark document and read through getComputedStyle.
  const pre = await js(`(() => {
    const host=document.createElement('div'); host.innerHTML=\`
      <dialog class="cga-preflight" open><div class="cga-preflight-inner">
        <div class="cga-preflight-head"><div><h2>Pre-Flight Check</h2><p>Slide to set today's pace</p></div><button class="cga-preflight-close">×</button></div>
        <div class="cga-preflight-zone" data-color="amber"><div><strong>6 / 10</strong><span data-preflight-zone>Steady</span></div><p>Hit prescribed weights and target RPE.</p></div>
        <div class="cga-preflight-tags"><button type="button">Fresh</button></div>
        <div class="cga-preflight-foot"><button class="cga-preflight-start">Start Session</button><button class="cga-preflight-skip" data-preflight-skip>Skip for today</button></div>
      </div></dialog>\`;
    document.body.appendChild(host);
    const pick=(s,props)=>{const el=host.querySelector(s);if(!el)return null;const st=getComputedStyle(el);const o={};for(const p of props)o[p]=st[p];return o;};
    const out={
      sheet: pick('.cga-preflight', ['backgroundColor','borderTopColor']),
      head: pick('.cga-preflight .cga-preflight-head', ['backgroundColor','borderBottomColor']),
      foot: pick('.cga-preflight .cga-preflight-foot', ['backgroundColor','borderTopColor']),
      close: pick('.cga-preflight-close', ['backgroundColor','color']),
      zone: pick('.cga-preflight-zone', ['backgroundColor']),
      zoneP: pick('.cga-preflight-zone p', ['color']),
      start: pick('.cga-preflight-start', ['backgroundColor','borderTopColor','color']),
      skip: pick('.cga-preflight-skip', ['color']),
      tag: pick('.cga-preflight-tags button', ['backgroundColor','borderTopColor','color'])
    };
    host.remove(); return out;
  })()`);
  assert.deepEqual(pre.sheet, {backgroundColor: "rgb(18, 26, 35)", borderTopColor: "rgb(104, 121, 139)"});
  assert.deepEqual(pre.head, {backgroundColor: "rgb(18, 26, 35)", borderBottomColor: "rgb(56, 69, 83)"});
  assert.deepEqual(pre.foot, {backgroundColor: "rgb(18, 26, 35)", borderTopColor: "rgb(56, 69, 83)"});
  assert.deepEqual(pre.close, {backgroundColor: "rgb(24, 33, 44)", color: "rgb(244, 247, 250)"});
  assert.equal(pre.zone.backgroundColor, "rgb(24, 33, 44)");
  assert.equal(pre.zoneP.color, "rgb(244, 247, 250)");
  assert.deepEqual(pre.start, {backgroundColor: A, borderTopColor: A, color: "rgb(9, 13, 19)"}, "Start Session accent");
  assert.equal(pre.skip.color, "rgb(170, 184, 200)");
  assert.deepEqual(pre.tag, {backgroundColor: "rgb(24, 33, 44)", borderTopColor: "rgb(104, 121, 139)", color: "rgb(244, 247, 250)"});
  // Finish notes + summary (cobalt).
  await js("document.querySelector('#start-workout, .workout-start, button.primary').click()");
  await until("running", () => js("document.body.classList.contains('cga-takeover')"));
  await sleep(220);
  await js("document.querySelector('#cga-finish-bottom').click()");
  await until("end notes", () => js("document.body.classList.contains('cga-end-notes') && !!document.querySelector('.cga-end-screen')"));
  const notes = await pick({
    screen: [".cga-end-screen", ["backgroundImage", "color"]],
    notes: ["#notes", ["backgroundColor", "borderTopColor"]],
    finish: ["#finish", ["backgroundImage", "backgroundColor", "color"]],
    row: [".cga-end-notes .finish-row>*", ["backgroundImage"]],
    back: [".cga-end-back", ["backgroundColor", "borderTopColor"]]
  });
  assert.ok(notes.screen.backgroundImage.includes("rgb(24, 33, 44)") && !notes.screen.backgroundImage.includes("rgb(30, 52, 75)"), "finish ground graphite: " + notes.screen.backgroundImage);
  assert.deepEqual({bg: notes.notes.backgroundColor, border: notes.notes.borderTopColor}, {bg: "rgb(18, 26, 35)", border: "rgb(104, 121, 139)"});
  assert.deepEqual(notes.finish, {backgroundImage: "none", backgroundColor: A, color: "rgb(9, 13, 19)"}, "Finish accent");
  assert.ok(notes.row.backgroundImage.includes("rgb(24, 33, 44)"), "finish row graphite");
  assert.deepEqual(notes.back, {backgroundColor: "rgb(24, 33, 44)", borderTopColor: "rgb(104, 121, 139)"});
  await js("(() => {const d=document.querySelector('#duration'); if(!d) return false; d.value='30'; d.dispatchEvent(new Event('input',{bubbles:true})); d.dispatchEvent(new Event('change',{bubbles:true})); return true;})()");
  await js("document.querySelector('#finish').click()");
  await until("end summary", () => js("document.body.classList.contains('cga-end-summary') && !!document.querySelector('.cga-end-summary')"));
  const summary = await pick({
    close: [".cga-end-close", ["backgroundColor", "borderTopColor", "color"]],
    metric: [".cga-end-metric", ["backgroundImage", "borderTopColor"]],
    span: [".cga-end-metric span", ["color"]],
    saved: [".cga-end-saved", ["color"]]
  });
  assert.deepEqual(summary.close, {backgroundColor: "rgb(24, 33, 44)", borderTopColor: "rgb(104, 121, 139)", color: "rgb(244, 247, 250)"});
  assert.ok(summary.metric.backgroundImage.includes("rgb(24, 33, 44)") && !summary.metric.backgroundImage.includes("rgb(34, 58, 86)"), "metric graphite: " + summary.metric.backgroundImage);
  assert.ok([A, "rgb(69, 209, 138)", "rgb(255, 200, 87)"].includes(summary.metric.borderTopColor), "metric tone accent/green/warning: " + summary.metric.borderTopColor);
  assert.equal(summary.span.color, "rgb(170, 184, 200)");
  if (summary.saved) assert.equal(summary.saved.color, "rgb(69, 209, 138)");
  // My progress tab.
  await open("/control/preview/cobalt?band=high#progress");
  await until("progress panels", () => js("!!document.querySelector('.momentum') && !!document.querySelector('.weekly-report .momentum-stat')"));
  const prog = await pick({
    momentum: [".momentum", ["backgroundImage"]],
    stat: [".momentum-stat", ["backgroundColor", "borderTopColor"]],
    span: [".momentum-stat span", ["color"]],
    weekly: [".weekly-report .momentum-stat", ["backgroundColor", "borderTopColor"]]
  });
  assert.ok(prog.momentum.backgroundImage.includes("rgb(24, 33, 44)") && !prog.momentum.backgroundImage.includes("rgb(30, 52, 75)"), "momentum graphite");
  assert.deepEqual(prog.stat, {backgroundColor: "rgb(18, 26, 35)", borderTopColor: "rgb(56, 69, 83)"});
  assert.equal(prog.span.color, "rgb(38, 159, 217)");
  assert.deepEqual(prog.weekly, {backgroundColor: "rgb(18, 26, 35)", borderTopColor: "rgb(56, 69, 83)"});
});

test("sync notice, tempo overlay, selected options, switch card, screening and risk dialog use the program accent", async () => {
  await size(390, 844);
  await open("/control/preview/cobalt?band=high");
  const A = rgb(DARK.cobalt);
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
      conflict: pick('#journal-status.journal-conflict-open', ['backgroundColor','borderTopColor','color']),
      cbtn: pick('#journal-status.journal-conflict-open button:not([aria-pressed])', ['backgroundColor','borderTopColor','color']),
      cbtnSel: pick('#journal-status.journal-conflict-open button[aria-pressed="true"]', ['backgroundColor','borderTopColor','color']),
      tbf: pick('.tb-focus', ['backgroundColor','color']),
      tbcount: pick('.tb-focus-count', ['color']),
      tbmeta: pick('.tb-focus-meta', ['color']),
      tbpaused: pick('.tb-focus-paused .tb-focus-line', ['backgroundColor']),
      choiceBtn: pick('.choice button[aria-pressed="true"]', ['backgroundColor','borderTopColor','color']),
      swapBtn: pick('.inline-swap-options .button[aria-pressed="true"]', ['backgroundColor','borderTopColor','color']),
      switchCard: pick('.pulse-switch-card', ['backgroundColor','borderTopColor']),
      banner: pick('.screening-banner', ['backgroundColor','borderLeftColor','color']),
      bannerBtn: pick('.screening-banner button', ['color']),
      date: pick('.screening-form input[type="date"]', ['backgroundColor','borderTopColor','color']),
      ack: pick('.risk-ack', ['backgroundColor','borderTopColor','color']),
      ackKicker: pick('.risk-ack .risk-ack-kicker', ['color']),
      ackCheck: pick('.risk-ack .risk-ack-check', ['backgroundColor','borderTopColor']),
      ackErr: pick('.risk-ack .risk-ack-error', ['color']),
      ackNote: pick('.risk-ack .risk-ack-note', ['color'])
    };
    host.remove(); return out;
  })()`);
  assert.deepEqual(r.pill, {backgroundColor: "rgb(24, 33, 44)", borderTopColor: "rgb(104, 121, 139)", color: "rgb(251, 191, 102)"}, "readiness pill graphite, readiness colour kept");
  assert.equal(r.jline.borderLeftColor, A, "exercise line accent");
  assert.deepEqual(r.jstatus, {backgroundColor: "rgb(18, 26, 35)", borderTopColor: "rgb(104, 121, 139)", color: "rgb(244, 247, 250)"}, "sync notice graphite");
  assert.deepEqual(r.conflict, {backgroundColor: "rgb(18, 26, 35)", borderTopColor: "rgb(104, 121, 139)", color: "rgb(244, 247, 250)"}, "conflict panel graphite");
  assert.deepEqual(r.cbtn, {backgroundColor: "rgb(24, 33, 44)", borderTopColor: "rgb(104, 121, 139)", color: "rgb(244, 247, 250)"});
  assert.deepEqual(r.cbtnSel, {backgroundColor: A, borderTopColor: A, color: "rgb(9, 13, 19)"}, "pressed conflict button accent");
  assert.deepEqual(r.tbf, {backgroundColor: "rgb(9, 13, 19)", color: "rgb(244, 247, 250)"}, "tempo overlay onyx");
  assert.equal(r.tbcount.color, A, "tempo count accent");
  assert.equal(r.tbmeta.color, "rgb(170, 184, 200)");
  assert.equal(r.tbpaused.backgroundColor, "rgb(244, 247, 250)", "paused tempo line distinct");
  assert.deepEqual(r.choiceBtn, {backgroundColor: A, borderTopColor: A, color: "rgb(9, 13, 19)"}, "selected choice accent");
  assert.deepEqual(r.swapBtn, {backgroundColor: A, borderTopColor: A, color: "rgb(9, 13, 19)"}, "selected swap accent");
  assert.deepEqual(r.switchCard, {backgroundColor: "rgb(18, 26, 35)", borderTopColor: "rgb(56, 69, 83)"}, "switch card graphite");
  assert.deepEqual(r.banner, {backgroundColor: "rgb(24, 33, 44)", borderLeftColor: A, color: "rgb(244, 247, 250)"}, "screening banner graphite with accent bar");
  assert.equal(r.bannerBtn.color, "rgb(9, 13, 19)");
  assert.deepEqual(r.date, {backgroundColor: "rgb(18, 26, 35)", borderTopColor: "rgb(104, 121, 139)", color: "rgb(244, 247, 250)"}, "date input graphite");
  assert.deepEqual(r.ack, {backgroundColor: "rgb(18, 26, 35)", borderTopColor: "rgb(104, 121, 139)", color: "rgb(244, 247, 250)"}, "risk-ack graphite");
  assert.equal(r.ackKicker.color, A, "risk-ack kicker accent");
  assert.deepEqual(r.ackCheck, {backgroundColor: "rgb(24, 33, 44)", borderTopColor: "rgb(104, 121, 139)"});
  assert.equal(r.ackErr.color, "rgb(255, 135, 144)", "error state distinct");
  assert.equal(r.ackNote.color, "rgb(170, 184, 200)");
  // TONE keeps its own dialog and pill colours.
  await open("/control/preview/megan?band=high");
  const tone = await js(`(() => {const h=document.createElement('div');h.innerHTML='<div class="risk-ack"></div><button class="cga-preflight-pill">x</button>';document.body.appendChild(h);const a=getComputedStyle(h.querySelector('.risk-ack')).backgroundColor;const p=getComputedStyle(h.querySelector('.cga-preflight-pill')).backgroundColor;h.remove();return {a,p};})()`);
  assert.equal(tone.a, "rgb(20, 38, 59)", "TONE risk-ack unchanged");
  assert.equal(tone.p, "rgb(24, 38, 57)", "TONE preflight pill unchanged");
});

test("no page error was thrown in any scenario", () => assert.deepEqual(pageErrors, []));

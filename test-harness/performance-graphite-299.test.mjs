// Issue #299: Performance Graphite across all 12 programs, including TONE.
// Static token/contrast/scope checks plus real-Chromium computed-style and
// geometry checks through the synthetic control-room previews (no member
// data). Colour only: geometry, keyboard, dock, Finish, RPE and demo aspect
// must be unchanged. FORGED (triphasic) keeps #298; TONE (megan) uses the
// shared foundation with Iron Blue #269FD9 and has no legacy light shell.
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
const TONE = "#269FD9";
const ALL = {triphasic: "#FF601C", megan: TONE, ...DARK};
const rgb = hex => "rgb(" + hex.slice(1).match(/../g).map(h => parseInt(h, 16)).join(", ") + ")";
const accent299 = css.slice(css.indexOf("Issue #299: Performance Graphite"));
const accent298 = css.slice(css.indexOf("Issue #298: Performance Graphite"), css.indexOf("Issue #299: Performance Graphite"));
const programIds = (() => {
  const at = worker.indexOf("const PROGRAM_PAGES = {");
  const body = worker.slice(at, worker.indexOf("\n};", at));
  return [...body.matchAll(/^  ([a-z]+):\{script:/gm)].map(m => m[1]);
})();
const GRAPHITE = ["#090D13", "#121A23", "#18212C"];

test("299 block is theme/program scoped, colour-only, all 12 accents readable and TONE legacy removed", () => {
  assert.ok(accent299.length > 500, "299 block present");
  const selectors = accent299.replace(/\/\*[\s\S]*?\*\//g, "")
    .split("}").map(chunk => chunk.split("{")[0].trim()).filter(Boolean)
    .filter(s => !s.startsWith("@media"));
  for (const s of selectors) assert.ok(
    s.includes('data-theme="graphite-dark"') || s.includes('data-program="megan"') ||
    Object.keys(DARK).some(p => s.includes(`data-program="${p}"`)), "unscoped selector: " + s);
  assert.doesNotMatch(accent299, /(^|[;{]\s*)(width|height|min-height|max-width|padding|margin|font-size|display|position|top|bottom|left|right|gap|transition|animation)\s*:/);
  assert.equal(new Set(Object.values(DARK)).size, 10, "ten distinct accents, never all-orange");
  // Source-derived inventory: all 12 current program pages, no invented names.
  assert.deepEqual([...programIds].sort(), Object.keys(ALL).sort(), "all 12 PROGRAM_PAGES entries enumerated from source");
  assert.equal((worker.match(/themeColor:"#090D13"/g) || []).length, 12, "every program page stamps Onyx theme-color");
  for (const [p, a] of Object.entries(DARK)) {
    assert.ok(accent299.includes(`html[data-program="${p}"]{--cga-accent:${a}`), p + " accent rule");
    for (const bg of GRAPHITE)
      assert.ok(ratio(a, bg) >= 4.5, `${p} accent ${a} on ${bg}: ${ratio(a, bg).toFixed(2)}`);
    assert.ok(ratio("#090D13", a) >= 4.5, `${p} dark ink on accent fill: ${ratio("#090D13", a).toFixed(2)}`);
    assert.match(worker, new RegExp(p + ":\\{[^}]*themeColor:\"#090D13\", attrs:' data-program=\"" + p + "\" data-theme=\"graphite-dark\"'", "s"), p + " worker stamp");
  }
  // TONE: shared graphite + Iron Blue accent, no legacy light shell.
  assert.ok(accent299.includes(`html[data-program="megan"]{--cga-accent:${TONE};--orange:${TONE};--cga-brand:${TONE};--cga-elegant-accent:${TONE};--cga-v2-orange:${TONE};--cga-v2-orange-soft:${TONE}`), "TONE Iron Blue accent rule");
  for (const bg of GRAPHITE)
    assert.ok(ratio(TONE, bg) >= 4.5, `TONE Iron Blue on ${bg}: ${ratio(TONE, bg).toFixed(2)}`);
  assert.ok(ratio("#090D13", TONE) >= 4.5, "dark ink on Iron Blue: " + ratio("#090D13", TONE).toFixed(2));
  assert.match(worker, /megan:\{[^}]*themeColor:"#090D13", attrs:' data-program="megan" data-theme="graphite-dark"'/s, "TONE worker stamp");
  assert.match(worker, /triphasic:\{[^}]*themeColor:"#090D13", attrs:' data-program="triphasic"'/s, "FORGED worker stamp");
  assert.ok(accent298.includes('html[data-program="triphasic"]'), "FORGED keeps its #298 scope");
  assert.ok(!/html\[data-program="megan"\]\s/.test(css), "no legacy TONE component selectors");
  assert.equal((css.match(/html\[data-program="megan"\]\{/g) || []).length, 1, "TONE has only its accent rule");
  for (const legacy of ["#9333ea", "#9333EA", "#FAF8FC", "#faf8fc", "#2E2235", "#2e2235", "#75658A", "#75658a",
    "#7E22CE", "#7e22ce", "#E9D5FF", "#e9d5ff", "#F1E7FC", "#f1e7fc", "#C4AEDE", "#c4aede"])
    assert.ok(!css.includes(legacy), "legacy TONE token removed: " + legacy);
  assert.ok(!/[;{]color-scheme:light/.test(css), "no light color-scheme declaration remains");
  // Shared graphite text, semantic and boundary contrast matrix.
  const textPairs = [["#F4F7FA", "#090D13"], ["#F4F7FA", "#121A23"], ["#F4F7FA", "#18212C"],
    ["#AAB8C8", "#090D13"], ["#AAB8C8", "#121A23"], ["#AAB8C8", "#18212C"], ["#269FD9", "#18212C"],
    ["#45D18A", "#18212C"], ["#FFC857", "#18212C"], ["#FF7777", "#18212C"]];
  for (const [fg, bg] of textPairs) assert.ok(ratio(fg, bg) >= 4.5, `${fg} on ${bg}: ${ratio(fg, bg).toFixed(2)}`);
  for (const bg of GRAPHITE) {
    assert.ok(ratio("#68798B", bg) >= 3, "functional boundary on " + bg);
    assert.ok(ratio("#269FD9", bg) >= 3, "focus on " + bg);
  }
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
async function startWorkout() {
  await js("document.querySelector('#start-workout, .workout-start, button.primary').click()");
  await until("workout or preflight", () => js(
    "document.querySelector('#cga-preflight[open]') ? 'check' : document.body.classList.contains('cga-takeover') ? 'running' : ''"));
  if (await js("!!document.querySelector('#cga-preflight[open]')"))
    await js("document.querySelector('[data-preflight-skip]').click()");
  await until("running", () => js("document.body.classList.contains('cga-takeover')"));
  await sleep(180);
}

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

test("all 12 programs compute the shared graphite dashboard at 320, 390, 430 and 844x390", async () => {
  for (const [width, height] of [[320, 568], [390, 844], [430, 932], [844, 390]]) {
    await size(width, height);
    for (const [id, hex] of Object.entries(ALL)) {
      const A = rgb(hex);
      await open("/control/preview/" + id + "?band=high");
      const r = await js(`(() => {
        const pick=(s,props)=>{const el=document.querySelector(s);if(!el)return null;const st=getComputedStyle(el);const o={};for(const p of props)o[p]=st[p];return o;};
        const host=document.createElement('span');host.className='inline-demo-play';document.body.appendChild(host);
        const demo=getComputedStyle(host).backgroundImage;host.remove();
        return {
          program: document.documentElement.dataset.program, theme: document.documentElement.dataset.theme||null,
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
          demoPlay: demo,
          overflow: document.documentElement.scrollWidth>innerWidth
        };
      })()`);
      const tag = `${id} at ${width}x${height}`;
      assert.equal(r.program, id, tag + " data-program");
      if (id === "triphasic") assert.equal(r.theme, null, "FORGED keeps #298 scope");
      else assert.equal(r.theme, "graphite-dark", tag + " data-theme");
      assert.equal(r.meta, "#090D13", tag + " theme-color meta");
      assert.deepEqual(r.body, {backgroundColor: "rgb(9, 13, 19)", color: "rgb(244, 247, 250)"}, tag + " body onyx");
      assert.ok(r.hero.backgroundImage.includes("rgb(24, 33, 44)") && r.hero.backgroundImage.includes("rgb(18, 26, 35)"), tag + " hero graphite: " + r.hero.backgroundImage);
      assert.deepEqual(r.panel, {backgroundColor: "rgb(18, 26, 35)", borderTopColor: "rgb(56, 69, 83)"}, tag + " panel raised");
      assert.deepEqual(r.primary, {backgroundColor: A, color: "rgb(9, 13, 19)"}, tag + " primary accent with dark ink");
      assert.equal(r.top.backgroundColor, "rgb(9, 13, 19)", tag + " top onyx");
      assert.deepEqual(r.tabsCur, {color: "rgb(244, 247, 250)", borderTopColor: A}, tag + " current tab accent");
      assert.deepEqual(r.trigger, {backgroundColor: "rgb(24, 33, 44)", color: "rgb(244, 247, 250)", borderTopColor: "rgb(104, 121, 139)"}, tag + " week trigger");
      assert.equal(r.week.color, A, tag + " week label accent");
      assert.equal(r.action.color, "rgb(38, 159, 217)", tag + " week action iron blue");
      assert.deepEqual(r.selected, {backgroundColor: A, color: "rgb(9, 13, 19)", borderTopColor: A}, tag + " selected day accent");
      assert.deepEqual(r.day, {backgroundColor: "rgb(18, 26, 35)", color: "rgb(244, 247, 250)", borderTopColor: "rgb(104, 121, 139)"}, tag + " unselected day graphite");
      if (r.accent) assert.equal(r.accent.backgroundColor, A, tag + " brand mark accent");
      assert.ok(r.demoPlay.includes(A), tag + " inline demo play uses the program accent: " + r.demoPlay);
      if (id !== "triphasic") assert.ok(!r.demoPlay.includes("rgb(255, 138, 85)"), tag + " inline demo play does not use FORGED orange: " + r.demoPlay);
      assert.equal(r.overflow, false, tag + " no overflow");
    }
  }
});

test("all 12 programs keep the graphite active workout at 320, 390, 430 and 844x390", async () => {
  for (const [width, height, keyboard] of [[320, 568, 253], [390, 844, 336], [430, 932, 346], [844, 390, 0]]) {
    await size(width, height);
    for (const [id, hex] of Object.entries(ALL)) {
      const A = rgb(hex), tag = `${id} active at ${width}x${height}`;
      await open("/control/preview/" + id + "?band=high");
      await startWorkout();
      const state = await js(`(() => {
        const pick=(s,props)=>{const el=document.querySelector(s);if(!el)return null;const st=getComputedStyle(el);const o={};for(const p of props)o[p]=st[p];return o;};
        const dock=document.querySelector('.workout-clock'), finish=document.querySelector('#cga-finish-bottom');
        const demo=document.querySelector('#view .set-card.up-next img, #view .exercise img');
        return {
          circuit: document.body.classList.contains('cga-circuit'),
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
          demoPlay: pick('#view .inline-demo-play',['backgroundImage','color']),
          circuitMove: pick('#view .circuit-move',['backgroundColor','color']),
          circuitPanel: pick('#view .workout-panel',['backgroundColor','borderTopColor']),
          coach: pick('#view .cga-workout-coach',['backgroundColor','color']),
          selectedWeek: pick('.phase-week[aria-pressed="true"]',['backgroundColor','color']),
          overflow: document.documentElement.scrollWidth > innerWidth
        };
      })()`);
      assert.equal(state.dockVisible, true, tag + " dock");
      assert.equal(state.finishVisible, true, tag + " Finish");
      assert.deepEqual(state.finish, {backgroundColor: A, color: "rgb(9, 13, 19)"}, tag + " Finish accent");
      assert.deepEqual(state.dock, {backgroundColor: "rgb(9, 13, 19)", borderTopColor: "rgb(56, 69, 83)", color: "rgb(244, 247, 250)"}, tag + " dock graphite");
      if (state.circuit) {
        assert.equal(id, "furnace", "only FURNACE is the circuit screen");
        assert.deepEqual(state.circuitPanel, {backgroundColor: "rgb(18, 26, 35)", borderTopColor: "rgb(56, 69, 83)"}, tag + " circuit panel graphite");
        assert.ok(state.circuitMove && state.circuitMove.color === "rgb(244, 247, 250)", tag + " circuit move text");
        assert.deepEqual(state.coach, {backgroundColor: "rgb(38, 159, 217)", color: "rgb(9, 13, 19)"}, tag + " circuit Coach Iron Blue with dark ink");

        if (state.selectedWeek) assert.deepEqual(state.selectedWeek, {backgroundColor: A, color: "rgb(9, 13, 19)"}, tag + " circuit selected week accent");
      } else {
        assert.ok(state.card && state.card.backgroundImage.includes("rgb(24, 33, 44)") && !state.card.backgroundImage.includes("rgb(29, 48, 70)"), tag + " set card graphite: " + state.card?.backgroundImage);
        assert.equal(state.presc.color, A, tag + " prescription accent");
        if (state.complete) assert.deepEqual(state.complete, {backgroundColor: A, color: "rgb(9, 13, 19)"}, tag + " Complete set accent");
        if (state.why) assert.equal(state.why.color, A, tag + " why accent");
        if (state.logTile) assert.ok(state.logTile.backgroundImage.includes("rgb(24, 33, 44)") || state.logTile.backgroundImage === "none", tag + " log tile");
        if (state.railHere) assert.equal(state.railHere.outlineColor, A, tag + " rail marker");
        if (state.railBar) assert.equal(state.railBar.backgroundColor, A, tag + " rail fill");
        if (state.rpe) assert.equal(state.rpe, true, tag + " RPE field");
        if (state.demoFit) assert.equal(state.demoFit, "contain", tag + " demo contain");

      }
      if (state.demoPlay) {
        assert.notEqual(state.demoPlay.backgroundImage, "linear-gradient(160deg, rgb(255, 138, 85), rgb(255, 96, 28))", tag + " no FORGED-orange demo play");
        if (state.demoPlay.backgroundImage !== "none") assert.ok(state.demoPlay.backgroundImage.includes(A), tag + " inline demo play accent: " + state.demoPlay.backgroundImage);
        else assert.ok(state.demoPlay.color === A || state.demoPlay.color === "rgb(38, 159, 217)", tag + " active demo icon Iron Blue/accent: " + state.demoPlay.color);
      }
      assert.equal(state.overflow, false, tag + " no overflow");
      const expired = await js(`(() => {
        const clock=document.querySelector('.workout-clock'); const card=document.querySelector('#view .set-card.up-next');
        if(!clock) return null;
        clock.classList.add('rest-expired'); if(card) card.classList.add('rest-expired');
        const c=getComputedStyle(clock), k=card&&getComputedStyle(card);
        const r={clockBg:c.backgroundColor,clockBorder:c.borderTopColor,cardBg:k&&k.backgroundColor,cardBorder:k&&k.borderTopColor,paired:!!(card&&card.dataset.pair)};
        clock.classList.remove('rest-expired'); if(card) card.classList.remove('rest-expired'); return r;
      })()`);
      if (expired) {
        assert.equal(expired.clockBg, "rgb(87, 38, 46)", tag + " rest-expired clock background");
        assert.equal(expired.clockBorder, "rgb(255, 135, 144)", tag + " rest-expired clock border");
        assert.equal(expired.cardBg, id === "furnace" ? null : "rgb(66, 36, 45)", tag + " rest-expired card background");
        // A paired card keeps its 4px pair-marking top border (!important, pre-existing).
        assert.equal(expired.cardBorder, id === "furnace" ? null : expired.paired ? "rgb(101, 184, 244)" : "rgb(255, 135, 144)", tag + " rest-expired card border");
      }
      if (keyboard && id === "megan") {
        await js("(() => {const f=document.querySelector(\"#view .set-card.up-next input[data-field='rpe']\"); if(!f) return false; f.focus(); window.__keyboard(" + keyboard + "); return true;})()");
        await sleep(120);
        const visible = await js(`(() => {const a=document.activeElement; if(!a||a===document.body) return true; const f=a.getBoundingClientRect();
          return f.top >= 0 && f.bottom <= innerHeight - ${keyboard} + 1;})()`);
        assert.equal(visible, true, tag + " focused RPE field clear of keyboard");
        await js("document.activeElement.blur();window.__keyboard(0);1");
      }
    }
  }
});

test("TONE uses Iron Blue graphite for its dashboard, rest timer, Coach, finish and summary", async () => {
  const A = rgb(TONE);
  await size(390, 844);
  await open("/control/preview/megan?band=high");
  const dash = await pick({
    body: ["body", ["backgroundColor", "color"]],
    hero: [".hero", ["backgroundImage", "color"]],
    eyebrow: [".hero .eyebrow", ["color"]],
    panel: ["#view .panel", ["backgroundColor", "borderTopColor"]],
    primary: ["#start-workout, .workout-start.primary", ["backgroundColor", "color"]],
    tabs: [".tabs a[aria-current]", ["color", "borderTopColor"]],
    trigger: [".week-nav-trigger", ["backgroundColor", "borderTopColor", "color"]],
    week: [".week-nav-week", ["color"]],
    action: [".week-nav-action", ["color"]],
    selected: ['.week-plan .day[aria-pressed="true"]', ["backgroundColor", "color"]],
    day: ['.week-plan .day:not([aria-pressed="true"])', ["backgroundColor", "color", "borderTopColor"]],
    top: [".top", ["backgroundColor"]],
    mark: [".mark i", ["backgroundColor"]]
  });
  assert.deepEqual(dash.body, {backgroundColor: "rgb(9, 13, 19)", color: "rgb(244, 247, 250)"}, "TONE body graphite");
  assert.ok(dash.hero.backgroundImage.includes("rgb(24, 33, 44)") && dash.hero.backgroundImage.includes("rgb(18, 26, 35)"), "TONE hero graphite: " + dash.hero.backgroundImage);
  assert.equal(dash.eyebrow.color, A, "TONE eyebrow Iron Blue");
  assert.deepEqual(dash.panel, {backgroundColor: "rgb(18, 26, 35)", borderTopColor: "rgb(56, 69, 83)"}, "TONE panel raised");
  assert.deepEqual(dash.primary, {backgroundColor: A, color: "rgb(9, 13, 19)"}, "TONE Start workout Iron Blue");
  assert.deepEqual(dash.tabs, {color: "rgb(244, 247, 250)", borderTopColor: A}, "TONE current tab Iron Blue");
  assert.deepEqual(dash.trigger, {backgroundColor: "rgb(24, 33, 44)", borderTopColor: "rgb(104, 121, 139)", color: "rgb(244, 247, 250)"}, "TONE week trigger");
  assert.equal(dash.week.color, A, "TONE week label Iron Blue");
  assert.equal(dash.action.color, "rgb(38, 159, 217)", "TONE week action Iron Blue");
  assert.deepEqual(dash.selected, {backgroundColor: A, color: "rgb(9, 13, 19)"}, "TONE selected day Iron Blue");
  assert.deepEqual(dash.day, {backgroundColor: "rgb(18, 26, 35)", color: "rgb(244, 247, 250)", borderTopColor: "rgb(104, 121, 139)"}, "TONE unselected day graphite");
  assert.equal(dash.top.backgroundColor, "rgb(9, 13, 19)", "TONE top onyx");
  assert.equal(dash.mark.backgroundColor, A, "TONE brand mark Iron Blue");
  // Week picker and My Progress surfaces.
  await js("document.querySelector('.week-nav-trigger').click()");
  await until("week picker open", () => js("(() => {const g=document.querySelector('.phase-group');return g && g.checkVisibility();})()"));
  const picker = await pick({
    group: [".phase-group", ["backgroundColor", "borderTopColor"]],
    selected: ['.phase-week[aria-pressed="true"]', ["backgroundColor", "color", "borderTopColor"]],
    week: ['.phase-week:not([aria-pressed="true"])', ["backgroundColor", "color", "borderTopColor"]]
  });
  assert.equal(picker.group.backgroundColor, "rgb(24, 33, 44)", "TONE phase group graphite");
  assert.deepEqual(picker.selected, {backgroundColor: A, color: "rgb(9, 13, 19)", borderTopColor: A}, "TONE selected week Iron Blue");
  assert.deepEqual(picker.week, {backgroundColor: "rgb(18, 26, 35)", color: "rgb(244, 247, 250)", borderTopColor: "rgb(104, 121, 139)"}, "TONE unselected week graphite");
  await open("/control/preview/megan?band=high#progress");
  await until("progress panels", () => js("!!document.querySelector('.momentum') && !!document.querySelector('.weekly-report .momentum-stat')"));
  const prog = await pick({
    momentum: [".momentum", ["backgroundImage"]],
    stat: [".momentum-stat", ["backgroundColor", "borderTopColor"]],
    span: [".momentum-stat span", ["color"]],
    weekly: [".weekly-report .momentum-stat", ["backgroundColor", "borderTopColor"]]
  });
  assert.ok(prog.momentum.backgroundImage.includes("rgb(24, 33, 44)") && !prog.momentum.backgroundImage.includes("rgb(30, 52, 75)"), "TONE momentum graphite");
  assert.deepEqual(prog.stat, {backgroundColor: "rgb(18, 26, 35)", borderTopColor: "rgb(56, 69, 83)"}, "TONE momentum tile");
  assert.equal(prog.span.color, "rgb(38, 159, 217)", "TONE momentum label Iron Blue");
  assert.deepEqual(prog.weekly, {backgroundColor: "rgb(18, 26, 35)", borderTopColor: "rgb(56, 69, 83)"}, "TONE weekly tile");
  // Active workout, rest timer and Coach.
  await open("/control/preview/megan?band=high");
  await startWorkout();
  const active = await pick({
    dock: [".workout-clock", ["backgroundColor", "borderTopColor", "color"]],
    finish: ["#cga-finish-bottom", ["backgroundColor", "color"]],
    card: ["#view .set-card.up-next", ["backgroundImage"]],
    presc: [".set-prescription", ["color"]],
    complete: ["#view .set-card.up-next .complete-set, #view .set-card .complete-set", ["backgroundColor", "color"]],
    coach: [".cga-workout-coach", ["backgroundColor", "color"]],
    logTile: ["#view .set-card.up-next input, .log-tile-value", ["backgroundImage"]],
    railHere: [".cga-progress span.here", ["outlineColor"]],
    railBar: [".cga-progress span i", ["backgroundColor"]]
  });
  assert.deepEqual(active.dock, {backgroundColor: "rgb(9, 13, 19)", borderTopColor: "rgb(56, 69, 83)", color: "rgb(244, 247, 250)"}, "TONE dock graphite");
  assert.deepEqual(active.finish, {backgroundColor: A, color: "rgb(9, 13, 19)"}, "TONE Finish Iron Blue");
  assert.ok(active.card.backgroundImage.includes("rgb(24, 33, 44)") && !active.card.backgroundImage.includes("rgb(29, 48, 70)"), "TONE active card graphite");
  assert.equal(active.presc.color, A, "TONE prescription Iron Blue");
  assert.deepEqual(active.complete, {backgroundColor: A, color: "rgb(9, 13, 19)"}, "TONE Complete set Iron Blue");
  assert.deepEqual(active.coach, {backgroundColor: A, color: "rgb(9, 13, 19)"}, "TONE Coach button Iron Blue with dark ink");
  if (active.logTile) assert.ok(active.logTile.backgroundImage.includes("rgb(24, 33, 44)") || active.logTile.backgroundImage === "none", "TONE log tile graphite");
  if (active.railHere) assert.equal(active.railHere.outlineColor, A, "TONE rail marker Iron Blue");
  if (active.railBar) assert.equal(active.railBar.backgroundColor, A, "TONE rail fill Iron Blue");
  // Rest timer: complete the up-next set to start the real rest state.
  await js(`(() => {
    for (const i of document.querySelectorAll('#view .set-card.up-next input[data-field]')) {
      i.value = i.dataset.field === 'rpe' ? '6' : i.dataset.field === 'load' ? '20' : '10';
      i.dispatchEvent(new Event('input', {bubbles: true}));
      i.dispatchEvent(new Event('change', {bubbles: true}));
    }
    return true;
  })()`);
  await js("document.querySelector('#view .set-card.up-next .complete-set').click()");
  await until("rest timer", () => js("document.body.classList.contains('cga-takeover') && !!document.querySelector('.workout-panel.cga-rest-active') && !document.querySelector('.cga-rest-controls')?.hidden"));
  const rest = await js(`(() => {
    const pick=(s,props)=>{const el=document.querySelector(s);if(!el)return null;const st=getComputedStyle(el);const o={};for(const p of props)o[p]=st[p];return o;};
    return {
      timer: document.querySelector('#timer')?.textContent || '',
      controlsHidden: document.querySelector('.cga-rest-controls')?.hidden,
      btn: pick('.cga-rest-controls .button', ['backgroundColor','borderTopColor','color']),
      stop: pick('#stop-rest', ['backgroundColor','borderTopColor','color']),
      dock: pick('.workout-clock', ['backgroundColor','borderTopColor','color']),
      card: pick('#view .set-card.up-next', ['backgroundImage']),
      presc: pick('#view .set-card.up-next .set-prescription', ['color']),
      confirmed: pick('.cga-rest-controls .button[data-rest-action="pause"]', ['backgroundColor','borderTopColor','color'])
    };
  })()`);
  assert.equal(rest.controlsHidden, false, "TONE rest controls visible");
  assert.match(rest.timer, /^\d+:\d\d$/, "TONE rest timer runs: " + rest.timer);
  assert.notEqual(rest.timer, "0:00", "TONE rest timer has time left");
  assert.deepEqual(rest.dock, {backgroundColor: "rgb(9, 13, 19)", borderTopColor: "rgb(56, 69, 83)", color: "rgb(244, 247, 250)"}, "TONE rest dock graphite");
  assert.deepEqual(rest.btn, {backgroundColor: "rgb(18, 26, 35)", borderTopColor: "rgb(104, 121, 139)", color: "rgb(244, 247, 250)"}, "TONE rest control graphite");
  assert.ok(rest.card.backgroundImage.includes("rgb(24, 33, 44)"), "TONE rest set card graphite");
  assert.equal(rest.presc.color, A, "TONE rest prescription Iron Blue");
  if (rest.stop) assert.deepEqual(rest.stop, {backgroundColor: A, borderTopColor: A, color: "rgb(9, 13, 19)"}, "TONE ready/stop rest Iron Blue");
  const expired = await js(`(() => {
    const clock=document.querySelector('.workout-clock'); const card=document.querySelector('#view .set-card.up-next');
    clock.classList.add('rest-expired'); card.classList.add('rest-expired');
    const c=getComputedStyle(clock), k=getComputedStyle(card), p=getComputedStyle(card.querySelector('.set-prescription'));
    const r={clockBg:c.backgroundColor,clockBorder:c.borderTopColor,cardBg:k.backgroundColor,cardBorder:k.borderTopColor,presc:p.color};
    clock.classList.remove('rest-expired'); card.classList.remove('rest-expired'); return r;
  })()`);
  assert.deepEqual(expired, {clockBg: "rgb(87, 38, 46)", clockBorder: "rgb(255, 135, 144)", cardBg: "rgb(66, 36, 45)", cardBorder: "rgb(255, 135, 144)", presc: "rgb(255, 200, 87)"}, "TONE rest-expired warning kept");
  // Coach sheet from the dock Coach control.
  await js("document.querySelector('.pulse-pt-bubble').click()");
  await until("coach sheet", () => js("document.body.classList.contains('cga-coach-sheet')"));
  const coach = await pick({
    live: [".cga-live-coach", ["backgroundImage"]],
    body: [".cga-coach-body", ["color"]],
    choice: [".cga-coach-choices button", ["backgroundColor", "borderTopColor", "color"]],
    more: [".cga-coach-more", ["color"]],
    answer: [".cga-set-coach-answer", ["color"]],
    bubble: [".pulse-pt-bubble", ["backgroundColor", "color"]]
  });
  assert.ok(coach.live.backgroundImage.includes("rgb(24, 33, 44)") && coach.live.backgroundImage.includes("rgb(18, 26, 35)") && coach.live.backgroundImage.includes("rgb(9, 13, 19)"), "TONE Coach panel graphite: " + coach.live.backgroundImage);
  assert.equal(coach.body.color, "rgb(244, 247, 250)", "TONE Coach body text");
  assert.deepEqual(coach.choice, {backgroundColor: "rgb(18, 26, 35)", borderTopColor: "rgb(104, 121, 139)", color: "rgb(244, 247, 250)"}, "TONE Coach choice graphite");
  assert.equal(coach.more.color, "rgb(170, 184, 200)", "TONE Coach muted text");
  if (coach.answer) assert.equal(coach.answer.color, "rgb(170, 184, 200)", "TONE Coach answer text");
  assert.deepEqual(coach.bubble, {backgroundColor: A, color: "rgb(9, 13, 19)"}, "TONE Coach bubble Iron Blue");
  // Finish notes + summary (fresh session).
  await open("/control/preview/megan?band=high");
  await startWorkout();
  await js("document.querySelector('#cga-finish-bottom').click()");
  await until("end notes", () => js("document.body.classList.contains('cga-end-notes') && !!document.querySelector('.cga-end-screen')"));
  const notes = await pick({
    screen: [".cga-end-screen", ["backgroundImage", "color"]],
    eyebrow: [".cga-end-eyebrow", ["color"]],
    notes: ["#notes", ["backgroundColor", "borderTopColor"]],
    finish: ["#finish", ["backgroundImage", "backgroundColor", "color"]],
    row: [".cga-end-notes .finish-row>*", ["backgroundImage"]],
    back: [".cga-end-back", ["backgroundColor", "borderTopColor"]]
  });
  assert.ok(notes.screen.backgroundImage.includes("rgb(24, 33, 44)") && !notes.screen.backgroundImage.includes("rgb(30, 52, 75)"), "TONE finish notes ground graphite: " + notes.screen.backgroundImage);
  if (notes.eyebrow) assert.equal(notes.eyebrow.color, A, "TONE finish eyebrow Iron Blue");
  assert.deepEqual({bg: notes.notes.backgroundColor, border: notes.notes.borderTopColor}, {bg: "rgb(18, 26, 35)", border: "rgb(104, 121, 139)"}, "TONE notes box graphite");
  assert.deepEqual(notes.finish, {backgroundImage: "none", backgroundColor: A, color: "rgb(9, 13, 19)"}, "TONE Finish Iron Blue");
  assert.ok(notes.row.backgroundImage.includes("rgb(24, 33, 44)"), "TONE finish row graphite");
  assert.deepEqual(notes.back, {backgroundColor: "rgb(24, 33, 44)", borderTopColor: "rgb(104, 121, 139)"}, "TONE finish back graphite");
  await js("(() => {const d=document.querySelector('#duration'); if(!d) return false; d.value='30'; d.dispatchEvent(new Event('input',{bubbles:true})); d.dispatchEvent(new Event('change',{bubbles:true})); return true;})()");
  await js("document.querySelector('#finish').click()");
  await until("end summary", () => js("document.body.classList.contains('cga-end-summary') && !!document.querySelector('.cga-end-summary')"));
  const summary = await pick({
    close: [".cga-end-close", ["backgroundColor", "borderTopColor", "color"]],
    metric: [".cga-end-metric", ["backgroundImage", "borderTopColor"]],
    span: [".cga-end-metric span", ["color"]],
    saved: [".cga-end-saved", ["color"]]
  });
  assert.deepEqual(summary.close, {backgroundColor: "rgb(24, 33, 44)", borderTopColor: "rgb(104, 121, 139)", color: "rgb(244, 247, 250)"}, "TONE summary close graphite");
  assert.ok(summary.metric.backgroundImage.includes("rgb(24, 33, 44)") && !summary.metric.backgroundImage.includes("rgb(34, 58, 86)"), "TONE summary metric graphite: " + summary.metric.backgroundImage);
  assert.ok([A, "rgb(69, 209, 138)", "rgb(255, 200, 87)"].includes(summary.metric.borderTopColor), "TONE summary metric tone accent/green/warning: " + summary.metric.borderTopColor);
  assert.equal(summary.span.color, "rgb(170, 184, 200)", "TONE summary metric label muted");
  if (summary.saved) assert.equal(summary.saved.color, "rgb(69, 209, 138)", "TONE summary saved state green");
});

test("FORGED and the ten dark programs keep their #298/#299 accents and identities", async () => {
  await size(390, 844);
  await open("/control/preview/triphasic?band=high");
  const f = await js(`(() => {
    const pick=(s,props)=>{const el=document.querySelector(s);if(!el)return null;const st=getComputedStyle(el);const o={};for(const p of props)o[p]=st[p];return o;};
    return {theme: document.documentElement.dataset.theme||null, meta: document.querySelector('meta[name="theme-color"]')?.content,
      primary: pick('#start-workout, .workout-start.primary, .button.primary',['backgroundColor','color'])};
  })()`);
  assert.equal(f.theme, null, "FORGED is not stamped graphite-dark");
  assert.equal(f.meta, "#090D13");
  assert.deepEqual(f.primary, {backgroundColor: "rgb(255, 96, 28)", color: "rgb(9, 13, 19)"}, "FORGED keeps Ignition");
  for (const [id, hex] of Object.entries(DARK)) {
    await open("/control/preview/" + id + "?band=high");
    const r = await js(`(() => {
      const pick=(s,props)=>{const el=document.querySelector(s);if(!el)return null;const st=getComputedStyle(el);const o={};for(const p of props)o[p]=st[p];return o;};
      return {program: document.documentElement.dataset.program, theme: document.documentElement.dataset.theme||null,
        primary: pick('#start-workout, .workout-start.primary, .button.primary',['backgroundColor','color'])};
    })()`);
    assert.equal(r.program, id, id + " keeps its own data-program");
    assert.equal(r.theme, "graphite-dark", id + " keeps the #299 theme hook");
    assert.deepEqual(r.primary, {backgroundColor: rgb(hex), color: "rgb(9, 13, 19)"}, id + " keeps its own accent");
  }
});

test("TONE sync notice, tempo overlay, selected options, switch card, screening and risk dialog use Iron Blue graphite", async () => {
  await size(390, 844);
  await open("/control/preview/megan?band=high");
  const A = rgb(TONE);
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
  assert.deepEqual(r.pill, {backgroundColor: "rgb(24, 33, 44)", borderTopColor: "rgb(104, 121, 139)", color: "rgb(251, 191, 102)"}, "TONE readiness pill graphite, readiness colour kept");
  assert.equal(r.jline.borderLeftColor, A, "TONE exercise line Iron Blue");
  assert.deepEqual(r.jstatus, {backgroundColor: "rgb(18, 26, 35)", borderTopColor: "rgb(104, 121, 139)", color: "rgb(244, 247, 250)"}, "TONE sync notice graphite");
  assert.deepEqual(r.conflict, {backgroundColor: "rgb(18, 26, 35)", borderTopColor: "rgb(104, 121, 139)", color: "rgb(244, 247, 250)"}, "TONE conflict panel graphite");
  assert.deepEqual(r.cbtn, {backgroundColor: "rgb(24, 33, 44)", borderTopColor: "rgb(104, 121, 139)", color: "rgb(244, 247, 250)"}, "TONE conflict button graphite");
  assert.deepEqual(r.cbtnSel, {backgroundColor: A, borderTopColor: A, color: "rgb(9, 13, 19)"}, "TONE pressed conflict button Iron Blue");
  assert.deepEqual(r.tbf, {backgroundColor: "rgb(9, 13, 19)", color: "rgb(244, 247, 250)"}, "TONE tempo overlay onyx");
  assert.equal(r.tbcount.color, A, "TONE tempo count Iron Blue");
  assert.equal(r.tbmeta.color, "rgb(170, 184, 200)", "TONE tempo meta muted");
  assert.equal(r.tbpaused.backgroundColor, "rgb(244, 247, 250)", "TONE paused tempo line distinct");
  assert.deepEqual(r.choiceBtn, {backgroundColor: A, borderTopColor: A, color: "rgb(9, 13, 19)"}, "TONE selected choice Iron Blue");
  assert.deepEqual(r.swapBtn, {backgroundColor: A, borderTopColor: A, color: "rgb(9, 13, 19)"}, "TONE selected swap Iron Blue");
  assert.deepEqual(r.switchCard, {backgroundColor: "rgb(18, 26, 35)", borderTopColor: "rgb(56, 69, 83)"}, "TONE switch card graphite");
  assert.deepEqual(r.banner, {backgroundColor: "rgb(24, 33, 44)", borderLeftColor: A, color: "rgb(244, 247, 250)"}, "TONE screening banner graphite with accent bar");
  assert.equal(r.bannerBtn.color, "rgb(9, 13, 19)", "TONE screening banner button dark ink");
  assert.deepEqual(r.date, {backgroundColor: "rgb(18, 26, 35)", borderTopColor: "rgb(104, 121, 139)", color: "rgb(244, 247, 250)"}, "TONE date input graphite");
  assert.deepEqual(r.ack, {backgroundColor: "rgb(18, 26, 35)", borderTopColor: "rgb(104, 121, 139)", color: "rgb(244, 247, 250)"}, "TONE risk-ack graphite");
  assert.equal(r.ackKicker.color, A, "TONE risk-ack kicker Iron Blue");
  assert.deepEqual(r.ackCheck, {backgroundColor: "rgb(24, 33, 44)", borderTopColor: "rgb(104, 121, 139)"}, "TONE risk-ack check graphite");
  assert.equal(r.ackErr.color, "rgb(255, 135, 144)", "TONE error state distinct");
  assert.equal(r.ackNote.color, "rgb(170, 184, 200)", "TONE risk-ack note muted");
  // Cobalt keeps its own accent on the same shared surfaces.
  await open("/control/preview/cobalt?band=high");
  const c = await js(`(() => {const h=document.createElement('div');h.innerHTML='<div class="risk-ack"></div><button class="cga-preflight-pill">x</button>';document.body.appendChild(h);const a=getComputedStyle(h.querySelector('.risk-ack')).backgroundColor;const p=getComputedStyle(h.querySelector('.cga-preflight-pill')).backgroundColor;h.remove();return {a,p};})()`);
  assert.equal(c.a, "rgb(18, 26, 35)", "Cobalt risk-ack graphite");
  assert.equal(c.p, "rgb(24, 33, 44)", "Cobalt preflight pill graphite");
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
  // graphite document and read through getComputedStyle.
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
  await startWorkout();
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

test("no page error was thrown in any scenario", () => assert.deepEqual(pageErrors, []));

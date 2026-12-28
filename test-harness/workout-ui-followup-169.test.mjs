// Issue #169 follow-up (comment 8135106919): four live workout UI defects.
// Real Chromium against the built preview, with iPhone safe areas in landscape
// (and at 390). These assertions fail on the pre-fix main layout/copy.
import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {spawn, spawnSync} from "node:child_process";
import {createServer} from "node:net";
import {mkdtempSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import vm from "node:vm";

const root = new URL("../", import.meta.url).pathname;
const sourceDir = join(root, "production-source");
const web = new URL("../production-source/web/", import.meta.url);
const app = readFileSync(new URL("app.js", web), "utf8");
const css = readFileSync(new URL("style.css", web), "utf8");
const browser = [process.env.CHROME_PATH, "google-chrome", "chromium", "chromium-browser"]
  .find(cmd => cmd && spawnSync(cmd, ["--version"], {encoding: "utf8"}).status === 0);

const LANDSCAPE_SAFE = {top: 0, right: 47, bottom: 21, left: 47};
const PORTRAIT_390_SAFE = {top: 47, right: 0, bottom: 34, left: 0};

const rpeCtx = vm.createContext({
  validNumber: v => v !== "" && v != null && Number.isFinite(Number(v)),
  escapeHTML: s => String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;")
});
vm.runInContext(app.slice(app.indexOf("function rpeVisual("), app.indexOf("function loggedEffortHTML(")) +
  ";this.plain=cgaRpePlainText;this.picker=cgaRpePickerHTML;", rpeCtx);

test("issue 3 unit: unfinished prefill keeps the number and does not say rated or logged", () => {
  assert.match(rpeCtx.plain(9, 7, false), /Last set was rated 9\/10/);
  assert.doesNotMatch(rpeCtx.plain(9, 7, false), /You rated|Logged honestly|Logged/);
  assert.match(rpeCtx.plain(9, 7, true), /You rated 9\/10/);
  assert.match(rpeCtx.plain(9, 7, true), /Logged honestly/);
  const prefill = rpeCtx.picker({cap: 7}, 1, 9, false);
  assert.match(prefill, /data-cga-rpe="9"[^>]*aria-pressed="true"/);
  assert.match(prefill, /Last set was rated 9\/10/);
  assert.doesNotMatch(prefill, /You rated|Logged honestly/);
  const rated = rpeCtx.picker({cap: 7}, 1, 9, true);
  assert.match(rated, /You rated 9\/10/);
  assert.match(rated, /Logged honestly/);
  assert.match(css, /@media\(max-width:340px\)\{\s*\.cga-end-notes \.cga-end-metrics\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
  assert.match(css, /\.cga-end-notes \.cga-end-metric span\{font-size:\.55rem\}/);
});

const freePort = () => new Promise((resolve, reject) => {
  const server = createServer();
  server.once("error", reject);
  server.listen(0, "127.0.0.1", () => {
    const {port} = server.address();
    server.close(() => resolve(port));
  });
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(label, check, timeout = 30000) {
  const deadline = Date.now() + timeout;
  let last;
  while (Date.now() < deadline) {
    try { last = await check(); if (last) return last; } catch (error) { last = error; }
    await sleep(120);
  }
  throw new Error("Timed out waiting for " + label + ": " + (last instanceof Error ? last.message : JSON.stringify(last)));
}

async function withApp(run) {
  assert.ok(browser, "Chrome/Chromium must be installed for the #169 follow-up layout gate");
  const port = await freePort(), debugPort = await freePort();
  const origin = "http://127.0.0.1:" + port;
  const profile = mkdtempSync(join(tmpdir(), "cga-169-followup-"));
  const logs = [];
  const preview = spawn(process.execPath, [join(root, "local-preview.mjs"), String(port)], {cwd: sourceDir, stdio: ["ignore", "pipe", "pipe"]});
  preview.stdout.on("data", d => logs.push(String(d)));
  preview.stderr.on("data", d => logs.push(String(d)));
  let chrome, ws;
  const cleanup = () => {
    try { ws?.close(); } catch {}
    try { chrome?.kill("SIGKILL"); } catch {}
    try { preview.kill("SIGKILL"); } catch {}
    try { rmSync(profile, {recursive: true, force: true}); } catch {}
  };
  try {
    await waitFor("local preview", () => logs.join("").includes(origin) || preview.exitCode !== null);
    assert.equal(preview.exitCode, null, "preview exited early: " + logs.join(""));
    chrome = spawn(browser, [
      "--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--no-first-run",
      "--remote-debugging-port=" + debugPort, "--user-data-dir=" + profile, "about:blank"
    ], {stdio: "ignore"});
    await waitFor("Chromium debugging endpoint", async () => (await fetch("http://127.0.0.1:" + debugPort + "/json/list")).ok);
    const targets = await (await fetch("http://127.0.0.1:" + debugPort + "/json/list")).json();
    const target = targets.find(t => t.type === "page");
    assert.ok(target?.webSocketDebuggerUrl, "Chromium page target");
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    let sequence = 0;
    const pending = new Map();
    ws.onmessage = event => {
      const message = JSON.parse(event.data);
      if (message.id && pending.has(message.id)) {
        const {resolve, reject} = pending.get(message.id);
        pending.delete(message.id);
        if (message.error) reject(new Error(message.error.message)); else resolve(message.result);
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
    await cdp("Page.enable");
    await cdp("Runtime.enable");
    await cdp("Network.enable");
    await cdp("Network.setBypassServiceWorker", {bypass: true});
    const setViewport = async (width, height, safe) => {
      await cdp("Emulation.setDeviceMetricsOverride", {width, height, deviceScaleFactor: 1, mobile: true});
      const insets = safe ?? {top: 0, right: 0, bottom: 0, left: 0};
      await cdp("Emulation.setSafeAreaInsetsOverride", {insets});
    };
    const open = async (path, width, height, safe) => {
      await setViewport(width, height, safe);
      await cdp("Page.navigate", {url: origin + path});
      await waitFor("app shell", async () => (await evaluate("document.readyState")) === "complete" &&
        await evaluate("!!document.querySelector('#journal-status')"));
      await waitFor("journal sync", async () => !/Loading your saved log/.test(await evaluate("document.querySelector('#journal-status')?.textContent ?? 'Loading your saved log'")));
    };
    const signInProgram = async program => {
      if (program === "triphasic") {
        await cdp("Network.deleteCookies", {name: "triphasic_session", url: origin});
        return;
      }
      const created = await fetch(origin + "/members", {
        method: "POST",
        headers: {"Content-Type": "application/x-www-form-urlencoded"},
        body: new URLSearchParams({action: "create", adult: "1", name: "Synthetic " + program, program}),
        redirect: "manual"
      });
      const pin = (await created.text()).match(/<strong>(\d{6})<\/strong>/)?.[1];
      assert.ok(pin, "created " + program + " member");
      const signed = await fetch(origin + "/signin", {
        method: "POST",
        headers: {"Content-Type": "application/x-www-form-urlencoded"},
        body: new URLSearchParams({pin}),
        redirect: "manual"
      });
      const cookie = signed.headers.get("set-cookie")?.split(";")[0];
      assert.ok(cookie, program + " sign-in cookie");
      const value = cookie.slice(cookie.indexOf("=") + 1);
      await cdp("Network.setCookie", {name: "triphasic_session", value, url: origin, path: "/"});
      const page = await fetch(origin + "/", {headers: {Cookie: cookie}});
      const html = await page.text();
      const proof = html.match(/<meta name="account-context" content="([A-Za-z0-9_-]{43})"/)?.[1];
      assert.ok(proof, program + " account context");
      const screened = await fetch(origin + "/api/screening", {
        method: "POST",
        headers: {"Content-Type": "application/json", Cookie: cookie, Origin: origin, "X-CGA-Account-Context": proof},
        body: JSON.stringify({birthYear: 1990, underage: false, answers: [false, false, false, false, false, false, false], attested: true})
      });
      assert.equal(screened.status, 200, program + " screening");
    };
    await run({origin, evaluate, setViewport, open, cdp, signInProgram});
  } finally {
    cleanup();
  }
}

async function startSetWorkout(evaluate) {
  await evaluate(`(()=>{
    const start=document.querySelector('#start-workout');
    if(start) start.click();
    document.querySelector('[data-preflight-start]')?.click();
    return true;
  })()`);
  await waitFor("set takeover", async () => evaluate("document.body.classList.contains('cga-takeover') && !!document.querySelector('.set-card.up-next')"));
}

async function startFurnace(evaluate) {
  await evaluate(`(()=>{
    document.querySelector('[data-circuit-timer="start"], #start-workout')?.click();
    document.querySelector('[data-preflight-start]')?.click();
    document.querySelector('[data-circuit-timer="start"]')?.click();
    return true;
  })()`);
  await waitFor("furnace dock", async () => evaluate("!!document.querySelector('.workout-clock.circuit-timer') && document.body.classList.contains('cga-circuit')"));
}

async function logUpNext(evaluate, rpe) {
  const logged = await evaluate(`(()=>{
    const card=document.querySelector('.set-card.up-next');
    if(!card) return {error:'no up-next card'};
    const load=card.querySelector('input[data-field="load"]');
    const reps=card.querySelector('input[data-field="value"]');
    const rpeInput=card.querySelector('input[data-field="rpe"]');
    if(load && !load.value){ load.value='135'; load.dispatchEvent(new Event('input',{bubbles:true})); }
    if(reps && !reps.value){ reps.value='5'; reps.dispatchEvent(new Event('input',{bubbles:true})); }
    if(rpeInput){ rpeInput.value=${JSON.stringify(String(rpe))}; rpeInput.dispatchEvent(new Event('input',{bubbles:true})); }
    card.querySelector('[data-cga-rpe="${rpe}"]')?.click();
    card.querySelector('[data-next-set]')?.click();
    return {ok:true};
  })()`);
  assert.equal(logged?.ok, true, JSON.stringify(logged));
  await waitFor("rest after log", async () => evaluate("document.querySelector('.workout-panel')?.classList.contains('cga-rest-active') || !document.querySelector('#cga-rest-controls, .cga-rest-controls')?.hidden"));
}

async function showSyncNotice(evaluate) {
  await evaluate(`(()=>{
    window.__cgOrigFetch=window.fetch;
    window.fetch=(input,init={})=>{
      const url=typeof input==='string'?input:input.url;
      if(String(url).includes('/api/journal')) return Promise.reject(new TypeError('Failed to fetch'));
      return window.__cgOrigFetch(input,init);
    };
    const field=document.querySelector('.set-card.up-next input[data-field="load"], .set-card.up-next input[data-field="value"]');
    if(field){ field.value=String(Number(field.value||5)+1); field.dispatchEvent(new Event('input',{bubbles:true})); }
    return typeof synchronizeJournal==='function' ? synchronizeJournal() : null;
  })()`);
  await waitFor("sync notice", async () => evaluate("!!document.querySelector('#journal-action-dock') && !document.querySelector('#journal-action-dock').hidden"));
}

function dockMeasureExpr() {
  return `(()=>{
    const dock=document.querySelector('.workout-clock');
    const buttons=[...(dock?.querySelectorAll('button,a')||[])].filter(el=>{
      const cs=getComputedStyle(el), r=el.getBoundingClientRect();
      return cs.display!=='none' && cs.visibility!=='hidden' && r.width>0 && r.height>0 && !el.closest('[hidden]') && !el.closest('details:not([open])');
    }).map(el=>{
      const r=el.getBoundingClientRect();
      const hit=document.elementFromPoint(Math.min(innerWidth-1, Math.max(0, r.left+r.width/2)), Math.min(innerHeight-1, Math.max(0, r.top+r.height/2)));
      return {label:(el.getAttribute('aria-label')||el.textContent).trim().slice(0,32), top:+r.top.toFixed(1), bottom:+r.bottom.toFixed(1), inView:r.top>=-1 && r.bottom<=innerHeight+1 && r.left>=-1 && r.right<=innerWidth+1, tap:!!(hit && (hit===el || el.contains(hit)))};
    });
    const r=dock.getBoundingClientRect();
    return {W:innerWidth,H:innerHeight,dockBottom:+r.bottom.toFixed(1),dockTop:+r.top.toFixed(1),dockOff:+(r.bottom-innerHeight).toFixed(1),buttons};
  })()`;
}

test("issue 1 real Chromium: sync notice keeps the timer dock and every button on screen", async () => {
  await withApp(async ({evaluate, setViewport, open, signInProgram}) => {
    const programs = [
      {name: "cobalt", program: "cobalt", furnace: false},
      {name: "tone", program: "megan", furnace: false},
      {name: "furnace", program: "furnace", furnace: true}
    ];
    const views = [
      [320, 568, null],
      [390, 844, PORTRAIT_390_SAFE],
      [844, 390, LANDSCAPE_SAFE]
    ];
    for (const program of programs) {
      await signInProgram(program.program);
      await open("/", 390, 844, PORTRAIT_390_SAFE);
      if (program.furnace) await startFurnace(evaluate);
      else {
        await startSetWorkout(evaluate);
        await logUpNext(evaluate, 7);
      }
      await showSyncNotice(evaluate);
      for (const [width, height, safe] of views) {
        await setViewport(width, height, safe);
        await sleep(200);
        const measured = await evaluate(dockMeasureExpr());
        const label = `${program.name} ${width}x${height}`;
        assert.ok(measured.dockBottom <= height + 1, `${label} dock ends at ${measured.dockBottom} on ${height}px screen (${measured.dockOff}px off)`);
        assert.ok(measured.buttons.length >= 3, `${label} dock buttons missing`);
        for (const button of measured.buttons) {
          assert.equal(button.inView, true, `${label} ${button.label} off screen ${button.top}..${button.bottom}`);
          assert.equal(button.tap, true, `${label} ${button.label} cannot be tapped`);
        }
      }
    }
  });
});

test("issue 2 real Chromium: landscape rest card is about 143px and Finish stays tappable", async () => {
  await withApp(async ({evaluate, open}) => {
    await open("/", 844, 390, LANDSCAPE_SAFE);
    await startSetWorkout(evaluate);
    await logUpNext(evaluate, 7);
    await sleep(200);
    const measured = await evaluate(`(()=>{
      const ex=document.querySelector('.exercise:not([hidden])');
      const fin=document.querySelector('#cga-finish-bottom');
      const dock=document.querySelector('.workout-clock');
      const er=ex.getBoundingClientRect(), fr=fin.getBoundingClientRect(), dr=dock.getBoundingClientRect();
      const overlap=(a,b)=>!(a.right<=b.left+1||a.left>=b.right-1||a.bottom<=b.top+1||a.top>=b.bottom-1);
      const hit=document.elementFromPoint(fr.left+fr.width/2, fr.top+fr.height/2);
      return {
        exerciseH:+er.height.toFixed(1),
        finishH:+fr.height.toFixed(1),
        finishVisible: fr.top>=-1 && fr.bottom<=innerHeight+1 && getComputedStyle(fin).display!=='none',
        finishTap: !!(hit && (hit===fin || fin.contains(hit))),
        coversExercise: overlap(fr,er),
        coversDock: overlap(fr,dr),
        finishText: fin.textContent.trim()
      };
    })()`);
    assert.ok(measured.exerciseH >= 135 && measured.exerciseH <= 160, "landscape rest exercise card height " + measured.exerciseH + " (want about 143)");
    assert.equal(measured.finishText, "FINISH WORKOUT");
    assert.equal(measured.finishVisible, true, "FINISH WORKOUT not visible");
    assert.ok(measured.finishH >= 44, "FINISH WORKOUT height " + measured.finishH);
    assert.equal(measured.finishTap, true, "FINISH WORKOUT cannot be tapped");
    assert.equal(measured.coversExercise, false, "FINISH WORKOUT covers the exercise card");
    assert.equal(measured.coversDock, false, "FINISH WORKOUT covers the dock");
    const opened = await evaluate(`(()=>{
      document.querySelector('#cga-finish-bottom').click();
      const screen=document.querySelector('#cga-end-screen');
      return {stage: screen?.dataset.stage ?? null, title: document.querySelector('#cga-end-title')?.textContent ?? ''};
    })()`);
    assert.equal(opened.stage, "notes", "Finish is one tap from the summary: " + JSON.stringify(opened));
    assert.match(opened.title, /Workout summary/);
  });
});

test("issue 3 real Chromium: next set keeps the prefilled RPE without saying it was rated", async () => {
  await withApp(async ({evaluate, open}) => {
    await open("/", 390, 844, PORTRAIT_390_SAFE);
    await startSetWorkout(evaluate);
    await logUpNext(evaluate, 9);
    await sleep(200);
    const next = await evaluate(`(()=>{
      const card=document.querySelector('.set-card.up-next');
      return {
        rpe: card?.querySelector('input[data-field="rpe"]')?.value ?? '',
        plain: card?.querySelector('.cga-rpe-plain')?.textContent ?? '',
        set: card?.dataset.rowSet ?? ''
      };
    })()`);
    assert.equal(next.rpe, "9", "pre-filled RPE number must stay");
    assert.doesNotMatch(next.plain, /You rated|Logged honestly|Logged/);
    assert.match(next.plain, /Last set was rated 9\/10/);
    const rated = await evaluate(`(()=>{
      const card=document.querySelector('.set-card.up-next');
      card.querySelector('[data-cga-rpe="8"]').click();
      return card.querySelector('.cga-rpe-plain').textContent;
    })()`);
    assert.match(rated, /You rated 8\/10/);
  });
});

test("issue 4 real Chromium: summary labels fit at 320 without shrinking type", async () => {
  await withApp(async ({evaluate, open}) => {
    await open("/", 320, 568, null);
    await startSetWorkout(evaluate);
    await evaluate(`document.querySelector('#cga-finish-bottom')?.click()`);
    await waitFor("notes summary", async () => evaluate("document.querySelector('#cga-end-screen')?.dataset.stage==='notes'"));
    const measured = await evaluate(`(()=>{
      const labels=[...document.querySelectorAll('.cga-end-metric')].map(card=>{
        const span=card.querySelector('span');
        const cr=card.getBoundingClientRect(), sr=span.getBoundingClientRect();
        return {
          label: span.textContent,
          font: getComputedStyle(span).fontSize,
          overflow: sr.right>cr.right+0.5 || sr.left<cr.left-0.5 || span.scrollWidth>card.clientWidth+1
        };
      });
      const vis=el=>{ if(!el) return false; const r=el.getBoundingClientRect(); return r.height>0 && r.top>=-1 && r.bottom<=innerHeight+1; };
      return {
        labels,
        duration: vis(document.querySelector('.cga-end-metrics')),
        notes: vis(document.querySelector('#notes')),
        finish: vis(document.querySelector('#finish')),
        notesTop: document.querySelector('#notes') ? +document.querySelector('#notes').getBoundingClientRect().top.toFixed(1) : null,
        finishBottom: document.querySelector('#finish') ? +document.querySelector('#finish').getBoundingClientRect().bottom.toFixed(1) : null
      };
    })()`);
    assert.ok(measured.labels.length >= 5, "summary tiles missing");
    for (const tile of measured.labels) {
      assert.equal(tile.overflow, false, tile.label + " cut off at 320");
      assert.equal(tile.font, "8.8px", tile.label + " text was shrunk to " + tile.font);
    }
    assert.equal(measured.duration, true, "Duration tiles not visible without scrolling: " + JSON.stringify(measured));
    assert.equal(measured.notes, true, "notes field not visible without scrolling: " + JSON.stringify(measured));
    assert.equal(measured.finish, true, "Finish button not visible without scrolling: " + JSON.stringify(measured));
  });
});

// #260 R3: permanent real-browser geometry gate for the conflict review panel.
// It serves the real built Worker/app through local-preview (in-memory SQLite,
// synthetic fixture account) and drives real Chromium over the DevTools
// protocol. No fixture markup and no mocked app scripts: the conflict is
// produced from real server state plus the app's own persisted journal cache,
// then the app's normal sync path renders the review panel at phone widths.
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
    await sleep(150);
  }
  throw new Error("Timed out waiting for " + label + ": " + (last instanceof Error ? last.message : JSON.stringify(last)));
}

const SERVER_NOTE = "Server session note: felt strong today and kept every rep controlled with steady breathing throughout all three exercises.";
const DEVICE_NOTE = "Device session note: added five pounds to each lift and finished every set with two reps still in reserve.";
const SERVER_SETS = {
  squat: {"0": {load: 135, value: 5, rpe: 7, done: true}, "1": {load: 135, value: 5, rpe: 7, done: true}, "2": {load: 135, value: 5, rpe: 7, done: true}},
  "bench-press": {"0": {load: 95, value: 5, rpe: 7, done: true}, "1": {load: 95, value: 5, rpe: 7, done: true}, "2": {load: 95, value: 5, rpe: 7, done: true}},
  "bent-over-row": {"0": {load: 115, value: 8, rpe: 7, done: true}, "1": {load: 115, value: 8, rpe: 7, done: true}, "2": {load: 115, value: 8, rpe: 7, done: true}}
};
const DEVICE_SETS = {
  squat: {"0": {load: 140, value: 5, rpe: 8, done: true}, "1": {load: 140, value: 5, rpe: 8, done: true}, "2": {load: 140, value: 5, rpe: 8, done: true}},
  "bench-press": {"0": {load: 100, value: 5, rpe: 8, done: true}, "1": {load: 100, value: 5, rpe: 8, done: true}, "2": {load: 100, value: 5, rpe: 8, done: true}},
  "bent-over-row": {"0": {load: 120, value: 8, rpe: 8, done: true}, "1": {load: 120, value: 8, rpe: 8, done: true}, "2": {load: 120, value: 8, rpe: 8, done: true}}
};

test("real Chromium 375 and 390: conflict review wraps full summaries, one row per exercise, reachable 44px choices in a scrollable panel", async () => {
  assert.ok(browser, "Chrome/Chromium must be installed for the conflict panel mobile layout gate");
  const port = await freePort(), debugPort = await freePort();
  const origin = "http://127.0.0.1:" + port;
  const profile = mkdtempSync(join(tmpdir(), "cga-conflict-panel-"));
  let preview, chrome, ws;
  const logs = [];
  const cleanup = () => {
    try { ws?.close(); } catch {}
    try { chrome?.kill("SIGKILL"); } catch {}
    try { preview?.kill("SIGKILL"); } catch {}
    try { rmSync(profile, {recursive: true, force: true}); } catch {}
  };
  try {
    preview = spawn(process.execPath, [join(root, "local-preview.mjs"), String(port)], {cwd: sourceDir, stdio: ["ignore", "pipe", "pipe"]});
    preview.stdout.on("data", d => logs.push(String(d)));
    preview.stderr.on("data", d => logs.push(String(d)));
    await waitFor("local preview", () => logs.join("").includes(origin) || preview.exitCode !== null);
    assert.equal(preview.exitCode, null, "preview exited early: " + logs.join(""));

    chrome = spawn(browser, [
      "--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--no-first-run",
      "--remote-debugging-port=" + debugPort, "--user-data-dir=" + profile, "about:blank"
    ], {stdio: "ignore"});
    await waitFor("Chromium debugging endpoint", async () => {
      const response = await fetch("http://127.0.0.1:" + debugPort + "/json/list");
      return response.ok;
    });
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

    await cdp("Emulation.setDeviceMetricsOverride", {width: 390, height: 844, deviceScaleFactor: 1, mobile: true});
    await cdp("Page.navigate", {url: origin + "/"});
    await waitFor("real app shell", async () => (await evaluate("document.readyState")) === "complete" &&
      await evaluate("!!document.querySelector('meta[name=\"journal-context\"]') && !!document.querySelector('#journal-status')"));
    await waitFor("initial app sync", async () => !/Loading your saved log/.test(await evaluate("document.querySelector('#journal-status').textContent")));

    const metas = await evaluate(`(()=>({
      account: document.querySelector('meta[name="journal-account"]').content,
      context: document.querySelector('meta[name="journal-context"]').content,
      program: document.querySelector('meta[name="program-id"]')?.content ?? ""
    }))()`);
    assert.ok(metas.account && metas.context, "served shell carries journal account and context");

    const apiHeaders = {"X-CGA-Journal-Context": metas.context, Origin: origin};
    const before = await fetch(origin + "/api/journal", {headers: apiHeaders, cache: "no-store"});
    assert.equal(before.status, 200, "synthetic server journal read");
    const revision = before.headers.get("x-cga-journal-revision");
    assert.match(revision ?? "", /^[A-Za-z0-9_-]{43}$/);
    await before.text();
    const saved = await fetch(origin + "/api/journal", {
      method: "PATCH",
      headers: {...apiHeaders, "Content-Type": "application/json", "X-CGA-Journal-Revision": revision},
      body: JSON.stringify({sessions: {"0-0": {note: SERVER_NOTE, finished: "2026-12-24T18:00:00.000Z", sets: SERVER_SETS}}})
    });
    assert.equal(saved.status, 200, "synthetic server version saved: " + await saved.text());
    const deviceState = {sessions: {"0-0": {note: DEVICE_NOTE, finished: "2026-12-24T19:00:00.000Z", sets: DEVICE_SETS}}, conditioning: {}};
    const cache = {state: deviceState, base: {sessions: {}, conditioning: {}}, legacyImported: true, pendingJournalResets: {},
      revision: null, conflict: false, attempts: [], resolution: null, unresolved: []};
    const cacheKey = "triphasic-training-journal-v2:" + metas.account;

    for (const [width, height] of [[375, 667], [390, 844]]) {
      await cdp("Emulation.setDeviceMetricsOverride", {width, height, deviceScaleFactor: 1, mobile: true});
      await cdp("Page.navigate", {url: origin + "/"});
      await waitFor("app shell before seed", async () => (await evaluate("document.readyState")) === "complete" &&
        await evaluate("!!document.querySelector('#journal-status')"));
      await evaluate(`(()=>{localStorage.setItem(${JSON.stringify(cacheKey)}, ${JSON.stringify(JSON.stringify(cache))});return true;})()`);
      await cdp("Page.reload", {ignoreCache: true});
      await waitFor("conflict review panel", async () => {
        try {
          return await evaluate(`!!document.querySelector('[aria-label="Resolve saved workout conflicts"]')`);
        } catch { return false; }
      }, 45000);

      const result = await evaluate(`(async()=>{
        const errors=[], W=innerWidth, H=innerHeight;
        const panel=document.querySelector('#journal-status');
        const group=document.querySelector('[aria-label="Resolve saved workout conflicts"]');
        group.querySelectorAll('details').forEach(d=>d.open=true);
        await new Promise(r=>setTimeout(r,80));
        const panelStyle=getComputedStyle(panel);
        const pr=panel.getBoundingClientRect();
        if(W!==${width}||H!==${height})errors.push('wrong viewport '+W+'x'+H);
        if(pr.left<-1||pr.right>W+1||pr.top<-1||pr.bottom>H+1)errors.push('panel outside viewport '+JSON.stringify({left:pr.left,right:pr.right,top:pr.top,bottom:pr.bottom,W,H}));
        if(!['auto','scroll'].includes(panelStyle.overflowY))errors.push('panel not scrollable: '+panelStyle.overflowY);
        if(panelStyle.whiteSpace==='nowrap')errors.push('panel text inherited nowrap');
        if(panel.scrollWidth>panel.clientWidth+1)errors.push('panel horizontal overflow '+panel.scrollWidth+' > '+panel.clientWidth);
        const panelRect=panel.getBoundingClientRect();
        const reveal=async el=>{el.scrollIntoView({block:'center',behavior:'instant'});await new Promise(r=>setTimeout(r,50));};
        const insidePanel=(el,label)=>{
          const r=el.getBoundingClientRect(), p=panel.getBoundingClientRect();
          if(r.width<=0||r.height<=0)errors.push(label+' invisible');
          if(r.left<p.left-1||r.right>p.right+1)errors.push(label+' outside panel width '+JSON.stringify({left:r.left,right:r.right,panelLeft:p.left,panelRight:p.right}));
          if(r.top<p.top-1||r.bottom>p.bottom+1)errors.push(label+' not reachable inside panel viewport '+JSON.stringify({top:r.top,bottom:r.bottom,panelTop:p.top,panelBottom:p.bottom}));
        };
        const full=group.textContent;
        for(const expected of ['Program: Forged','Week 1, Day 1','Exercises: 3','Sets: 9','weight 135','reps 5','weight 95','weight 115','Last saved:',
          ${JSON.stringify(SERVER_NOTE)},${JSON.stringify(DEVICE_NOTE)},
          "Keep server version uses the server version above and drops this device's version of this workout. Keep device version uses this device's version above and drops the server version of this workout. The dropped version stays only in the local recovery copy on this device."]){
          if(!full.includes(expected))errors.push('full text missing: '+expected.slice(0,60));
        }
        const summaries=[...group.querySelectorAll('.journal-version-summary')];
        if(summaries.length!==2)errors.push('expected 2 version summaries, got '+summaries.length);
        for(const [i,s] of summaries.entries()){
          const cs=getComputedStyle(s);
          if(cs.whiteSpace==='nowrap')errors.push('summary '+i+' nowrap');
          if(s.scrollWidth>s.clientWidth+1)errors.push('summary '+i+' clipped horizontally '+s.scrollWidth+' > '+s.clientWidth);
          await reveal(s);insidePanel(s,'summary '+i);
        }
        const lines=[...group.querySelectorAll('.journal-exercise-line')];
        if(lines.length!==6)errors.push('expected 6 exercise lines (3 per version), got '+lines.length);
        for(const l of lines){
          const t=l.textContent;
          if(!/^(Squat|Bench Press|Bent Over Row) \\(3 sets — set 1: weight \\d+, reps \\d+, done; set 2: weight \\d+, reps \\d+, done; set 3: weight \\d+, reps \\d+, done\\)$/.test(t))errors.push('exercise row missing sets/weight/reps: '+t);
          const cs=getComputedStyle(l);
          if(cs.whiteSpace==='nowrap')errors.push('exercise row nowrap: '+t);
          if(l.scrollWidth>l.clientWidth+1)errors.push('exercise row clipped horizontally: '+t+' '+l.scrollWidth+'>'+l.clientWidth);
          await reveal(l);insidePanel(l,'exercise row '+t.slice(0,20));
        }
        const warning=group.querySelector('.journal-choice-warning');
        if(!warning)errors.push('missing choice warning');
        else{
          if(!warning.textContent.includes('The dropped version stays only in the local recovery copy on this device.'))errors.push('warning text truncated');
          if(warning.scrollWidth>warning.clientWidth+1)errors.push('warning clipped horizontally '+warning.scrollWidth+' > '+warning.clientWidth);
          const wr=warning.getBoundingClientRect();
          if(wr.height<=28)errors.push('warning is not wrapped: height '+wr.height);
          await reveal(warning);insidePanel(warning,'choice warning');
        }
        const labels=['Keep server version','Keep device version','Apply selected versions'];
        const buttons=labels.map(label=>[...group.querySelectorAll('button')].find(b=>b.textContent===label));
        buttons.forEach((b,i)=>{
          if(!b){errors.push('missing button '+labels[i]);return;}
          const r=b.getBoundingClientRect();
          if(r.width<44||r.height<44)errors.push(labels[i]+' smaller than 44px: '+r.width+'x'+r.height);
        });
        if(!(panel.scrollHeight>panel.clientHeight))errors.push('long conflict panel is not scrollable: '+panel.scrollHeight+' <= '+panel.clientHeight);
        const apply=buttons[2];
        if(apply){
          await reveal(apply);
          insidePanel(apply,'Apply selected versions');
          const ar=apply.getBoundingClientRect();
          const hit=document.elementFromPoint(ar.left+ar.width/2,ar.top+ar.height/2);
          if(!hit||!(hit===apply||apply.contains(hit)))errors.push('Apply selected versions obstructed');
        }
        const keep=buttons[1];
        if(keep&&apply){
          await reveal(keep);insidePanel(keep,'Keep device version');
          keep.click();
          if(apply.disabled)errors.push('choice did not enable Apply');
        }
        return {errors,width:W,height:H,panel:{clientHeight:panel.clientHeight,scrollHeight:panel.scrollHeight,overflowY:panelStyle.overflowY,whiteSpace:panelStyle.whiteSpace},summaries:summaries.length,exerciseRows:lines.length,warningHeight:warning?.getBoundingClientRect().height??0,textLength:full.length};
      })()`);
      assert.deepEqual(result.errors, [], `${width}x${height} ` + JSON.stringify(result));
      console.log(`CONFLICT PANEL ${width}x${height} PASS: 2 plain summaries, 6 exercise rows, full note and warning wrapped, choices >=44px, panel scroll ${result.panel.scrollHeight}/${result.panel.clientHeight}`);
    }
  } finally {
    cleanup();
  }
});

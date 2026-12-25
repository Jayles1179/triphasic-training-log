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

    // A1 (#260): 320x568 conflict review in dark (Jason) and light (Megan).
    // The panel must have a real box inside the viewport and all three choices
    // must be reachable. The context-changed warning and its help link must be
    // visible and unclipped at 320 and 390.
    const checkConflict320 = async (label, expectedTheme) => {
      await waitFor("conflict review panel", async () => {
        try {
          return await evaluate(`!!document.querySelector('[aria-label="Resolve saved workout conflicts"]')`);
        } catch { return false; }
      }, 45000);
      const result = await evaluate(`(async()=>{
        const errors=[], W=innerWidth, H=innerHeight;
        const panel=document.querySelector('#journal-status');
        const group=document.querySelector('[aria-label="Resolve saved workout conflicts"]');
        if(!panel)errors.push('missing #journal-status');
        if(!group)errors.push('missing conflict group');
        if(errors.length)return {errors,W,H};
        const cs=getComputedStyle(panel);
        if(cs.display==='none')errors.push('panel display none');
        if(cs.visibility==='hidden'||cs.visibility==='collapse')errors.push('panel visibility '+cs.visibility);
        group.querySelectorAll('details').forEach(d=>d.open=true);
        await new Promise(r=>setTimeout(r,80));
        const pr=panel.getBoundingClientRect();
        if(pr.width<=0||pr.height<=0)errors.push('panel zero box '+pr.width+'x'+pr.height);
        if(pr.left<-1||pr.right>W+1||pr.top<-1||pr.bottom>H+1)errors.push('panel outside viewport '+JSON.stringify({left:pr.left,right:pr.right,top:pr.top,bottom:pr.bottom,W,H}));
        if(panel.scrollWidth>panel.clientWidth+1)errors.push('panel horizontal overflow '+panel.scrollWidth+' > '+panel.clientWidth);
        const reveal=async el=>{el.scrollIntoView({block:'center',behavior:'instant'});await new Promise(r=>setTimeout(r,50));};
        const labels=['Keep server version','Keep device version','Apply selected versions'];
        const buttons=labels.map(label=>[...group.querySelectorAll('button')].find(b=>b.textContent===label));
        for(const [i,b] of buttons.entries()){
          if(!b){errors.push('missing button '+labels[i]);continue;}
          const r=b.getBoundingClientRect();
          if(r.width<44||r.height<44)errors.push(labels[i]+' smaller than 44px: '+r.width+'x'+r.height);
          await reveal(b);
          const rr=b.getBoundingClientRect(), p=panel.getBoundingClientRect();
          if(rr.width<=0||rr.height<=0)errors.push(labels[i]+' invisible');
          if(rr.left<p.left-1||rr.right>p.right+1)errors.push(labels[i]+' outside panel width '+JSON.stringify({left:rr.left,right:rr.right,panelLeft:p.left,panelRight:p.right}));
          if(rr.top<p.top-1||rr.bottom>p.bottom+1)errors.push(labels[i]+' not reachable inside panel viewport '+JSON.stringify({top:rr.top,bottom:rr.bottom,panelTop:p.top,panelBottom:p.bottom}));
          const hit=document.elementFromPoint(rr.left+rr.width/2, rr.top+Math.min(rr.height/2, rr.height-1));
          if(!hit||!(hit===b||b.contains(hit)))errors.push(labels[i]+' obstructed');
        }
        const [keepServer,keep,apply]=buttons;
        if(keep&&apply){await reveal(keep);keep.click();if(apply.disabled)errors.push('Keep device version did not enable Apply');}
        if(keepServer&&apply){await reveal(keepServer);keepServer.click();if(apply.disabled)errors.push('Keep server version did not enable Apply');}
        const theme=document.documentElement.getAttribute('data-program')??'dark';
        if(theme!==${JSON.stringify(expectedTheme)})errors.push('wrong theme '+theme);
        return {errors,W,H,theme,panelBox:{left:pr.left,top:pr.top,width:pr.width,height:pr.height},buttons:labels};
      })()`);
      assert.deepEqual(result.errors, [], `${label} ` + JSON.stringify(result));
      console.log(`CONFLICT PANEL ${label} PASS: panel non-zero ${Math.round(result.panelBox.width)}x${Math.round(result.panelBox.height)} inside viewport, Keep server / Keep device / Apply reachable and >=44px, theme ${result.theme}`);
    };

    await cdp("Emulation.setDeviceMetricsOverride", {width: 320, height: 568, deviceScaleFactor: 1, mobile: true});
    await cdp("Network.clearBrowserCookies");
    await cdp("Page.navigate", {url: origin + "/"});
    await waitFor("app shell at 320", async () => (await evaluate("document.readyState")) === "complete" &&
      await evaluate("!!document.querySelector('#journal-status') && !document.documentElement.hasAttribute('data-program')"));
    await evaluate(`(()=>{localStorage.setItem(${JSON.stringify(cacheKey)}, ${JSON.stringify(JSON.stringify(cache))});return true;})()`);
    await cdp("Page.reload", {ignoreCache: true});
    await checkConflict320("320x568 dark", "dark");

    // The light palette is the app's html[data-program="megan"] theme scope.
    // Apply that real theme scope before page scripts run so the same conflict
    // renders under the light palette at 320x568.
    const lightScript = await cdp("Page.addScriptToEvaluateOnNewDocument", {source: `(()=>{const set=()=>{if(document.documentElement)document.documentElement.setAttribute("data-program","megan");else setTimeout(set,0);};set();})()`});
    await cdp("Network.clearBrowserCookies");
    await cdp("Page.navigate", {url: origin + "/"});
    await waitFor("light shell at 320", async () => (await evaluate("document.readyState")) === "complete" &&
      await evaluate("!!document.querySelector('#journal-status') && document.documentElement.getAttribute('data-program') === 'megan'"));
    assert.equal(await evaluate("getComputedStyle(document.body).backgroundColor"), "rgb(250, 248, 252)", "light theme paper is active");
    await evaluate(`(()=>{localStorage.setItem(${JSON.stringify(cacheKey)}, ${JSON.stringify(JSON.stringify(cache))});return true;})()`);
    await cdp("Page.reload", {ignoreCache: true});
    await checkConflict320("320x568 light", "megan");
    await cdp("Page.removeScriptToEvaluateOnNewDocument", {identifier: lightScript.identifier});

    const checkContextWarning = async (width, height) => {
      await cdp("Emulation.setDeviceMetricsOverride", {width, height, deviceScaleFactor: 1, mobile: true});
      await cdp("Network.clearBrowserCookies");
      await cdp("Page.navigate", {url: origin + "/"});
      await waitFor("app shell for context warning", async () => (await evaluate("document.readyState")) === "complete" &&
        await evaluate("!!document.querySelector('#journal-status')"));
      await evaluate("localStorage.clear(); true");
      await cdp("Page.reload", {ignoreCache: true});
      await waitFor("synced log before context change", async () => /Log synced/.test(await evaluate("document.querySelector('#journal-status').textContent")));
      // Send a stale journal context on the app's next sync so the real worker
      // answers 409 JOURNAL_CONTEXT_CHANGED and the app's own error path shows
      // the warning and help link.
      await evaluate(`(()=>{
        const original=window.fetch;
        window.fetch=(input,init={})=>{
          const url=typeof input==="string"?input:input.url;
          if(url.includes("/api/journal")){
            const headers=new Headers(init.headers??{});
            headers.set("X-CGA-Journal-Context","AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA");
            return original(input,{...init,headers});
          }
          return original(input,init);
        };
        return synchronizeJournal();
      })()`);
      await waitFor("context-changed warning", async () => {
        try {
          const text = await evaluate("document.querySelector('#journal-status').textContent");
          return text.includes("Training context changed.") && text.includes("Get help with saved edits.");
        } catch { return false; }
      }, 15000);
      const result = await evaluate(`(()=>{
        const errors=[], W=innerWidth, H=innerHeight;
        const status=document.querySelector('#journal-status');
        if(!status)return {errors:['missing #journal-status'],W,H};
        const expected="Training context changed. Return to the same account and program; local edits are retained on this device.";
        const full=status.textContent;
        if(!full.includes(expected))errors.push('warning text missing or truncated');
        const cs=getComputedStyle(status);
        if(cs.display==='none')errors.push('status display none');
        if(cs.visibility==='hidden'||cs.visibility==='collapse')errors.push('status visibility '+cs.visibility);
        if(cs.whiteSpace==='nowrap')errors.push('status nowrap');
        if(cs.textOverflow==='ellipsis')errors.push('status ellipsis');
        const sr=status.getBoundingClientRect();
        if(sr.width<=0||sr.height<=0)errors.push('status zero box '+sr.width+'x'+sr.height);
        if(sr.left<-1||sr.right>W+1)errors.push('status outside viewport width '+JSON.stringify({left:sr.left,right:sr.right,W}));
        if(sr.top<-1||sr.bottom>H+1)errors.push('status outside viewport height '+JSON.stringify({top:sr.top,bottom:sr.bottom,H}));
        if(status.scrollWidth>status.clientWidth+1)errors.push('status horizontal overflow '+status.scrollWidth+' > '+status.clientWidth);
        const link=status.querySelector('a[href="https://cgaathletics.fit/support"]');
        if(!link)errors.push('missing help link');
        else{
          if(link.textContent.trim()!=="Get help with saved edits.")errors.push('help link text changed: '+link.textContent.trim());
          const lr=link.getBoundingClientRect();
          if(lr.width<=0||lr.height<=0)errors.push('help link invisible '+lr.width+'x'+lr.height);
          if(lr.left<-1||lr.right>W+1||lr.top<-1||lr.bottom>H+1)errors.push('help link outside viewport '+JSON.stringify({left:lr.left,right:lr.right,top:lr.top,bottom:lr.bottom,W,H}));
          if(lr.left<sr.left-1||lr.right>sr.right+1||lr.top<sr.top-1||lr.bottom>sr.bottom+1)errors.push('help link clipped by status '+JSON.stringify({link:{left:lr.left,right:lr.right,top:lr.top,bottom:lr.bottom},status:{left:sr.left,right:sr.right,top:sr.top,bottom:sr.bottom}}));
          const hit=document.elementFromPoint(lr.left+lr.width/2, lr.top+Math.min(lr.height/2, lr.height-1));
          if(!hit||!(hit===link||link.contains(hit)))errors.push('help link obstructed');
        }
        const walker=document.createTreeWalker(status, NodeFilter.SHOW_TEXT);
        let node, maxBottom=0;
        while((node=walker.nextNode())){
          if(!node.textContent.trim())continue;
          const range=document.createRange();range.selectNodeContents(node);
          for(const r of range.getClientRects()){
            if(r.width<=0||r.height<=0){errors.push('empty text run: '+node.textContent.trim().slice(0,30));continue;}
            if(r.left<sr.left-1||r.right>sr.right+1)errors.push('text clipped horizontally: '+node.textContent.trim().slice(0,30));
            if(r.left<-1||r.right>W+1)errors.push('text outside viewport');
            maxBottom=Math.max(maxBottom,r.bottom);
          }
        }
        if(maxBottom>sr.bottom+1)errors.push('text overflows status box '+maxBottom+' > '+sr.bottom);
        const linkBox=link?(()=>{const r=link.getBoundingClientRect();return {left:r.left,right:r.right,top:r.top,bottom:r.bottom,width:r.width,height:r.height};})():null;
        return {errors,W,H,box:{left:sr.left,right:sr.right,top:sr.top,bottom:sr.bottom,width:sr.width,height:sr.height},textLength:full.length,linkBox};
      })()`);
      assert.deepEqual(result.errors, [], `${width}x${height} context warning ` + JSON.stringify(result));
      console.log(`CONTEXT WARNING ${width}x${height} PASS: full text and help link visible and wrapped inside ${Math.round(result.box.width)}x${Math.round(result.box.height)} status box, link ${Math.round(result.linkBox?.width??0)}x${Math.round(result.linkBox?.height??0)} not clipped`);
    };
    await checkContextWarning(320, 568);
    await checkContextWarning(390, 844);
  } finally {
    cleanup();
  }
});
// A2 (#260): during a workout and on the finish screen, every status that
// needs the member to act shows a short in-flow notice. The start of each
// scenario is the real Start workout button plus the Pre-Flight skip. At
// 320x568 and 390x844 this test drives conflict, lost connection, sign-in
// expired and storage failure, checks that workout controls are not covered,
// that the finish copy never claims a sync while a hold is active, and that
// a conflict opens from the notice and resolves by tapping.
test("real Chromium 320 and 390: action notices during a workout and on the finish screen", async () => {
  assert.ok(browser, "Chrome/Chromium must be installed for the action notice layout gate");
  const port = await freePort(), debugPort = await freePort();
  const origin = "http://127.0.0.1:" + port;
  const profile = mkdtempSync(join(tmpdir(), "cga-action-notice-"));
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

    const statusText = () => evaluate("document.querySelector('#journal-status')?.textContent ?? ''");

    const bootFresh = async (width, height) => {
      await cdp("Emulation.setDeviceMetricsOverride", {width, height, deviceScaleFactor: 1, mobile: true});
      await cdp("Network.clearBrowserCookies");
      await cdp("Page.navigate", {url: origin + "/"});
      await waitFor("app shell", async () => (await evaluate("document.readyState")) === "complete" &&
        await evaluate("!!document.querySelector('meta[name=\"journal-context\"]') && !!document.querySelector('#journal-status')"));
      const metas = await evaluate(`(()=>({
        account: document.querySelector('meta[name="journal-account"]').content,
        context: document.querySelector('meta[name="journal-context"]').content
      }))()`);
      const apiHeaders = {"X-CGA-Journal-Context": metas.context, Origin: origin};
      // Start each scenario from an empty server journal so Start workout is real.
      const current = await fetch(origin + "/api/journal", {headers: apiHeaders, cache: "no-store"});
      const revision = current.headers.get("x-cga-journal-revision");
      const data = await current.json();
      const reset = {sessions: {}, conditioning: {}};
      for (const key of Object.keys(data.sessions ?? {})) reset.sessions[key] = null;
      for (const key of Object.keys(data.conditioning ?? {})) reset.conditioning[key] = null;
      if (Object.keys(reset.sessions).length || Object.keys(reset.conditioning).length) {
        const cleared = await fetch(origin + "/api/journal", {
          method: "PATCH",
          headers: {...apiHeaders, "Content-Type": "application/json", "X-CGA-Journal-Revision": revision},
          body: JSON.stringify(reset)
        });
        assert.equal(cleared.status, 200, "reset synthetic server journal: " + await cleared.text());
      }
      // Clear on the new document before app scripts run, so the previous
      // page's unload handlers cannot write its cache back first.
      const clearScript = await cdp("Page.addScriptToEvaluateOnNewDocument", {
        source: "try{localStorage.clear();}catch{}"
      });
      await cdp("Page.reload", {ignoreCache: true});
      await waitFor("initial synced log", async () => /Log synced/.test(await statusText()), 30000);
      await cdp("Page.removeScriptToEvaluateOnNewDocument", {identifier: clearScript.identifier});
      await evaluate("document.querySelector('#start-workout').click(); true");
      await waitFor("Pre-Flight check", async () => await evaluate("!!document.querySelector('[data-preflight-skip]')"));
      await evaluate("document.querySelector('[data-preflight-skip]').click(); true");
      await waitFor("workout takeover", async () => await evaluate("document.body.classList.contains('cga-takeover') && !!document.querySelector('.set-card.up-next')"));
      await waitFor("journal synced after start", async () => /Log synced/.test(await statusText()), 30000);
      await sleep(120);
      return {metas, apiHeaders};
    };

    const checkWorkoutNotice = async label => {
      const result = await evaluate(`(async()=>{
        const errors=[], W=innerWidth, H=innerHeight;
        // The focused exercise is the scrolling region inside the workout panel.
        // Bring its active set input into view, then check the notice and dock
        // do not overlap it or any other workout control.
        const activeInput=document.querySelector('.set-card.up-next input[data-field]');
        if(activeInput){activeInput.scrollIntoView({block:'center',behavior:'instant'});await new Promise(r=>setTimeout(r,80));}
        const dock=document.querySelector('#journal-action-dock');
        const notice=document.querySelector('#journal-action-notice');
        const visible=el=>{if(!el)return false;const cs=getComputedStyle(el),r=el.getBoundingClientRect();return cs.display!=='none'&&cs.visibility!=='hidden'&&r.width>0&&r.height>0;};
        if(!dock||dock.hidden)errors.push('notice dock hidden');
        if(!visible(notice))errors.push('notice not visible');
        const nr=notice?notice.getBoundingClientRect():null;
        if(nr&&(nr.left<-1||nr.right>W+1||nr.top<-1||nr.bottom>H+1))errors.push('notice outside viewport '+JSON.stringify({left:nr.left,right:nr.right,top:nr.top,bottom:nr.bottom,W,H}));
        const text=document.querySelector('#journal-action-notice-text')?.textContent?.trim()??'';
        if(!text)errors.push('notice text empty');
        const panel=document.querySelector('#journal-action-panel');
        if(panel&&!panel.hidden)errors.push('full panel is open before the member taps the notice');
        const status=document.querySelector('#journal-status');
        if(panel&&status&&panel.contains(status)&&status.getBoundingClientRect().width>0)errors.push('status content visible before tap');
        const overlap=(a,b)=>!(a.right<=b.left+1||a.left>=b.right-1||a.bottom<=b.top+1||a.top>=b.bottom-1);
        const dr=dock?dock.getBoundingClientRect():null;
        const pick=selectors=>{for(const sel of selectors){for(const el of document.querySelectorAll(sel)){if(visible(el))return {el,r:el.getBoundingClientRect()};}}return null;};
        const controls=[
          ['set input',pick(['.set-card.up-next input[data-field]','.set-card.up-next input:not([type=hidden])'])],
          ['timer bar',pick(['.workout-clock','#workout-clock'])],
          ['Finish',pick(['[data-cga-finish]'])],
          ['Coach',pick(['.cga-workout-coach','.pulse-pt-bubble'])]
        ];
        for(const [name,c] of controls){
          if(!c){errors.push(name+' missing');continue;}
          const r=c.r;
          if(r.width<=0||r.height<=0)errors.push(name+' zero box');
          if(r.left<-1||r.right>W+1||r.top<-1||r.bottom>H+1)errors.push(name+' outside viewport '+JSON.stringify({left:r.left,right:r.right,top:r.top,bottom:r.bottom,W,H}));
          if(nr&&overlap(nr,r))errors.push(name+' covered by notice');
          if(dr&&overlap(dr,r))errors.push(name+' covered by dock');
          if(r.left>=-1&&r.right<=W+1&&r.top>=-1&&r.bottom<=H+1){
            const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
            if(!hit||!(hit===c.el||c.el.contains(hit)||hit.contains(c.el)))errors.push(name+' obstructed at its center by '+(hit?(hit.id||hit.className||hit.tagName):'none'));
          }
        }
        return {errors,W,H,text,notice:nr?{left:nr.left,top:nr.top,width:nr.width,height:nr.height}:null,dock:dr?{left:dr.left,top:dr.top,width:dr.width,height:dr.height}:null,controls:Object.fromEntries(controls.map(([n,c])=>[n,c?{left:Math.round(c.r.left),top:Math.round(c.r.top),width:Math.round(c.r.width),height:Math.round(c.r.height)}:null]))};
      })()`);
      assert.deepEqual(result.errors, [], `${label} workout notice ` + JSON.stringify(result));
      console.log(`WORKOUT NOTICE ${label} PASS: "${result.text}", notice ${Math.round(result.notice.width)}x${Math.round(result.notice.height)}, controls clear (input ${JSON.stringify(result.controls['set input'])}, timer ${JSON.stringify(result.controls['timer bar'])}, Finish ${JSON.stringify(result.controls.Finish)}, Coach ${JSON.stringify(result.controls.Coach)})`);
    };

    const finishWorkout = async () => {
      await evaluate("document.querySelector('[data-cga-finish]').click(); true");
      await waitFor("finish menu", async () => await evaluate("!!document.querySelector('[data-cga-menu-finish]')"));
      await evaluate("document.querySelector('[data-cga-menu-finish]').click(); true");
      await waitFor("end notes screen", async () => await evaluate("!!document.querySelector('#cga-end-screen.cga-end-notes')"));
      await evaluate("document.querySelector('#cga-end-screen #finish')?.click(); true");
      await waitFor("end summary screen", async () => await evaluate("!!document.querySelector('#cga-end-screen.cga-end-summary') && !!document.querySelector('#cga-end-screen .cga-end-saved')"));
      await sleep(150);
    };

    const checkFinishNotice = async (label, {storage = false, conflict = false} = {}) => {
      const result = await evaluate(`(()=>{
        const errors=[], W=innerWidth, H=innerHeight;
        const screen=document.querySelector('#cga-end-screen.cga-end-summary');
        if(!screen)return {errors:['summary screen missing'],W,H};
        const dock=document.querySelector('#journal-action-dock');
        const notice=document.querySelector('#journal-action-notice');
        const panel=document.querySelector('#journal-action-panel');
        const visible=el=>{if(!el)return false;const cs=getComputedStyle(el),r=el.getBoundingClientRect();return cs.display!=='none'&&cs.visibility!=='hidden'&&r.width>0&&r.height>0;};
        if(!dock||dock.hidden)errors.push('notice dock hidden');
        if(!visible(notice))errors.push('notice not visible');
        const nr=notice?.getBoundingClientRect();
        if(nr&&(nr.left<-1||nr.right>W+1||nr.top<-1||nr.bottom>H+1))errors.push('notice outside viewport '+JSON.stringify({left:nr.left,right:nr.right,top:nr.top,bottom:nr.bottom,W,H}));
        const head=screen.querySelector('.cga-end-head');
        const title=screen.querySelector('#cga-end-title');
        const close=screen.querySelector('[data-cga-end-close]');
        const hr=head?.getBoundingClientRect(), tr=title?.getBoundingClientRect(), cr=close?.getBoundingClientRect(), dr=dock?.getBoundingClientRect();
        const overlap=(a,b)=>a&&b&&!(a.right<=b.left+1||a.left>=b.right-1||a.bottom<=b.top+1||a.top>=b.bottom-1);
        if(overlap(dr,hr))errors.push('dock covers finish heading');
        if(overlap(dr,tr))errors.push('dock covers finish title');
        if(overlap(dr,cr))errors.push('dock covers close button');
        if(!cr||cr.width<=0||cr.height<=0)errors.push('close button missing');
        else{
          const closeHit=document.elementFromPoint(cr.left+cr.width/2, cr.top+cr.height/2);
          if(!closeHit||!(closeHit===close||close.contains(closeHit)))errors.push('close button obstructed by '+(closeHit?(closeHit.id||closeHit.className||closeHit.tagName):'none'));
          if(closeHit&&dock.contains(closeHit))errors.push('dock sits over the close button');
        }
        if(tr&&tr.width>0){
          const titleHit=document.elementFromPoint(tr.left+Math.min(tr.width/2,60), tr.top+tr.height/2);
          if(!titleHit||!(titleHit===title||title.contains(titleHit)||titleHit.contains(title)))errors.push('finish heading obstructed by '+(titleHit?(titleHit.id||titleHit.className||titleHit.tagName):'none'));
        }
        const eyebrow=screen.querySelector('.cga-end-eyebrow')?.textContent?.trim()??'';
        const saved=screen.querySelector('.cga-end-saved')?.textContent?.trim()??'';
        if(/Saved to your log/i.test(eyebrow)||/Session saved and syncing/i.test(saved))errors.push('finish text claims synced while a hold is active');
        if(${storage ? "true" : "false"}){
          if(!/Keep this tab open/i.test(saved))errors.push('storage failure lost the Keep this tab open warning');
        }else{
          if(!/saved on this device only/i.test(saved)||!/not yet synced/i.test(saved))errors.push('finish text must say saved on this device only and not yet synced');
        }
        if(${conflict ? "true" : "false"} && panel && !panel.hidden)errors.push('conflict panel open before tapping the notice');
        return {errors,W,H,eyebrow,saved,notice:nr?{left:nr.left,top:nr.top,width:nr.width,height:nr.height}:null,dock:dr?{left:dr.left,top:dr.top,width:dr.width,height:dr.height}:null,headBottom:hr?.bottom??0,close:cr?{left:cr.left,top:cr.top,width:cr.width,height:cr.height}:null};
      })()`);
      assert.deepEqual(result.errors, [], `${label} finish notice ` + JSON.stringify(result));
      console.log(`FINISH NOTICE ${label} PASS: "${result.eyebrow}" / "${result.saved.slice(0, 80)}...", dock top ${Math.round(result.dock.top)} below heading ${Math.round(result.headBottom)}, close ${Math.round(result.close.width)}x${Math.round(result.close.height)} reachable`);
    };

    const scenarios = ["conflict", "lost connection", "sign-in expired", "storage failure"];
    const noticeLabels = {
      conflict: "Saved log changed — tap to review",
      "lost connection": "Sync paused — tap for details",
      "sign-in expired": "Sign-in expired — tap for details",
      "storage failure": "Edits not saved on this device — tap for details"
    };

    for (const [width, height] of [[320, 568], [390, 844]]) {
      for (const scenario of scenarios) {
        const label = `${width}x${height} ${scenario}`;
        const {metas, apiHeaders} = await bootFresh(width, height);
        let triggered = false;

        if (scenario === "conflict") {
          // Real live conflict: the server saves a new copy of this workout and
          // the member edits a set on this device. The next sync gets the real
          // 409 revision conflict, then the app's recovery path opens the
          // conflict review for the same workout while the workout screen is
          // still active.
          const triggerConflict = async (note, loadValue) => {
            const before = await fetch(origin + "/api/journal", {headers: apiHeaders, cache: "no-store"});
            const revision = before.headers.get("x-cga-journal-revision");
            await before.text();
            const savedServer = await fetch(origin + "/api/journal", {
              method: "PATCH",
              headers: {...apiHeaders, "Content-Type": "application/json", "X-CGA-Journal-Revision": revision},
              body: JSON.stringify({sessions: {"0-0": {note}}})
            });
            const savedServerText = await savedServer.text();
            assert.equal(savedServer.status, 200, "seed server conflict note: " + savedServerText);
            const edited = await evaluate(`(()=>{
              const card=document.querySelector('.set-card.up-next');
              if(!card)return {error:'no active set card'};
              const input=card.querySelector('input[data-field="load"]')||card.querySelector('input[data-field="value"]');
              if(!input)return {error:'no editable set input'};
              input.value=${JSON.stringify(loadValue)};
              input.dispatchEvent(new Event('input',{bubbles:true}));
              return {ok:true,field:input.dataset.field,value:input.value};
            })()`);
            assert.equal(edited.ok, true, label + " local edit for conflict " + JSON.stringify(edited));
            await waitFor("conflict notice", async () => {
              try {
                return await evaluate(`(()=>{
                  const dock=document.querySelector('#journal-action-dock');
                  const status=document.querySelector('#journal-status');
                  return !!dock&&!dock.hidden&&!!status&&status.classList.contains('journal-conflict-open')&&
                    !!document.querySelector('[aria-label="Resolve saved workout conflicts"]')&&
                    (document.querySelector('#journal-action-notice-text')?.textContent??'').includes(${JSON.stringify(noticeLabels.conflict)})&&
                    document.body.classList.contains('cga-takeover');
                })()`);
              } catch { return false; }
            }, 25000);
            await sleep(150);
          };
          await triggerConflict("Server conflict A: saved from another device.", "135");
          triggered = true;
          await checkWorkoutNotice(label);
          // Tapping the notice opens the full review; choose the device copy
          // and apply it to resolve the conflict and sync.
          await evaluate("document.querySelector('#journal-action-notice').click(); true");
          await waitFor("conflict panel open during workout", async () => await evaluate("(()=>{const p=document.querySelector('#journal-action-panel');return !!p&&!p.hidden&&p.contains(document.querySelector('#journal-status'));})()"));
          const opened = await evaluate(`(async()=>{
            const errors=[];
            const status=document.querySelector('#journal-status');
            const group=document.querySelector('[aria-label="Resolve saved workout conflicts"]');
            const panel=document.querySelector('#journal-action-panel');
            if(!panel||panel.hidden)errors.push('panel still hidden after tapping notice');
            if(!group)errors.push('missing conflict group');
            const sr=status.getBoundingClientRect();
            if(sr.width<=0||sr.height<=0)errors.push('conflict panel has no box after tap');
            if(status.scrollWidth>status.clientWidth+1)errors.push('conflict panel horizontal overflow');
            const details=group?.querySelector('details');
            if(!details||!details.open)errors.push('single conflict review is not open by default');
            const summary=details?.querySelector('summary');
            if(!summary||!summary.textContent.includes('Review Week 1, Day 1'))errors.push('review label missing');
            if(summary){const cue=getComputedStyle(summary,'::after').content;if(!cue||cue==='none'||cue==='normal'||cue==='""')errors.push('review summary has no visible cue');}
            const labels=['Keep server version','Keep device version','Apply selected versions'];
            const buttons=labels.map(label=>[...group.querySelectorAll('button')].find(b=>b.textContent===label));
            for(const [i,b] of buttons.entries()){
              if(!b){errors.push('missing '+labels[i]);continue;}
              const r=b.getBoundingClientRect();
              if(r.width<44||r.height<44)errors.push(labels[i]+' smaller than 44px: '+r.width+'x'+r.height);
            }
            const keep=buttons[1], apply=buttons[2];
            if(keep&&apply){
              keep.scrollIntoView({block:'center',behavior:'instant'});
              await new Promise(r=>setTimeout(r,60));
              keep.click();
              if(apply.disabled)errors.push('Keep device version did not enable Apply');
              apply.scrollIntoView({block:'center',behavior:'instant'});
              await new Promise(r=>setTimeout(r,60));
              apply.click();
            }
            return {errors,box:{left:sr.left,top:sr.top,width:sr.width,height:sr.height}};
          })()`);
          assert.deepEqual(opened.errors, [], label + " conflict open and resolve in workout " + JSON.stringify(opened));
          await waitFor("conflict resolved by tapping", async () => {
            try {
              return await evaluate("(()=>{const d=document.querySelector('#journal-action-dock');return (!d||d.hidden)&&document.querySelector('#journal-status')?.textContent==='Log synced';})()");
            } catch { return false; }
          }, 20000);
          const afterResolve = await (await fetch(origin + "/api/journal", {headers: apiHeaders, cache: "no-store"})).json();
          assert.ok(!afterResolve.sessions?.["0-0"]?.note && Object.keys(afterResolve.sessions?.["0-0"]?.sets ?? {}).length > 0, label + " kept device version synced to the server: " + JSON.stringify(afterResolve.sessions?.["0-0"] ?? {}).slice(0, 200));
          console.log(`CONFLICT RESOLVED ${label} PASS: notice opened review ${Math.round(opened.box.width)}x${Math.round(opened.box.height)}, device version synced`);

          // Second live conflict stays open through Finish to check the finish screen.
          await triggerConflict("Server conflict B: saved again on another device.", "140");
          triggered = true;
        } else {
          if (scenario === "lost connection") {
            await evaluate(`(()=>{
              window.__cgOrigFetch=window.fetch;
              window.fetch=(input,init={})=>{
                const url=typeof input==="string"?input:input.url;
                if(url.includes("/api/journal"))return Promise.reject(new TypeError("Failed to fetch"));
                return window.__cgOrigFetch(input,init);
              };
              return synchronizeJournal();
            })()`);
          } else {
            const breakStorage = scenario === "storage failure";
            await evaluate(`(()=>{
              ${breakStorage ? 'window.__cgOrigSetItem=Storage.prototype.setItem;Storage.prototype.setItem=function(){throw new DOMException("QuotaExceededError","QuotaExceededError");};' : ''}
              window.__cgOrigFetch=window.fetch;
              window.fetch=(input,init={})=>{
                const url=typeof input==="string"?input:input.url;
                if(url.includes("/api/journal"))return Promise.resolve(new Response(JSON.stringify({error:"unauthorized"}),{status:401,headers:{"Content-Type":"application/json"}}));
                return window.__cgOrigFetch(input,init);
              };
              return synchronizeJournal();
            })()`);
          }
          await waitFor(scenario + " notice", async () => {
            try {
              return await evaluate(`(()=>{
                const dock=document.querySelector('#journal-action-dock');
                return !!dock&&!dock.hidden&&(document.querySelector('#journal-action-notice-text')?.textContent??'').includes(${JSON.stringify(noticeLabels[scenario])});
              })()`);
            } catch { return false; }
          }, 15000);
          triggered = true;
          await sleep(150);
          await checkWorkoutNotice(label);
        }
        assert.ok(triggered, label + " scenario triggered");

        await finishWorkout();
        await waitFor("finish notice", async () => {
          try {
            return await evaluate(`(()=>{
              const dock=document.querySelector('#journal-action-dock');
              return !!dock&&!dock.hidden&&(document.querySelector('#journal-action-notice-text')?.textContent??'').includes(${JSON.stringify(noticeLabels[scenario])});
            })()`);
          } catch { return false; }
        }, 15000);
        await checkFinishNotice(label, {storage: scenario === "storage failure", conflict: scenario === "conflict"});

        if (scenario === "conflict") {
          await evaluate("document.querySelector('#journal-action-notice').click(); true");
          await waitFor("conflict panel open on finish", async () => await evaluate("(()=>{const p=document.querySelector('#journal-action-panel');return !!p&&!p.hidden&&p.contains(document.querySelector('#journal-status'));})()"));
          const openedOnFinish = await evaluate(`(()=>{
            const errors=[];
            const screen=document.querySelector('#cga-end-screen.cga-end-summary');
            const close=screen.querySelector('[data-cga-end-close]');
            const head=screen.querySelector('.cga-end-head').getBoundingClientRect();
            const cr=close.getBoundingClientRect();
            const status=document.querySelector('#journal-status');
            const group=document.querySelector('[aria-label="Resolve saved workout conflicts"]');
            const dock=document.querySelector('#journal-action-dock');
            const sr=status.getBoundingClientRect(), dr=dock.getBoundingClientRect();
            const overlap=(a,b)=>!(a.right<=b.left+1||a.left>=b.right-1||a.bottom<=b.top+1||a.top>=b.bottom-1);
            if(!group)errors.push('missing conflict group');
            if(sr.width<=0||sr.height<=0)errors.push('conflict panel has no box');
            if(overlap(sr,head)||overlap(dr,head))errors.push('conflict panel covers finish heading');
            if(overlap(sr,cr)||overlap(dr,cr))errors.push('conflict panel covers close button');
            const closeHit=document.elementFromPoint(cr.left+cr.width/2, cr.top+cr.height/2);
            if(!closeHit||!(closeHit===close||close.contains(closeHit))||dock.contains(closeHit))errors.push('close button obstructed while conflict is open');
            if(status.scrollWidth>status.clientWidth+1)errors.push('conflict panel horizontal overflow');
            const labels=['Keep server version','Keep device version','Apply selected versions'];
            const buttons=labels.map(label=>[...group.querySelectorAll('button')].find(b=>b.textContent===label));
            for(const [i,b] of buttons.entries()){
              if(!b){errors.push('missing '+labels[i]);continue;}
              const r=b.getBoundingClientRect();
              if(r.width<44||r.height<44)errors.push(labels[i]+' smaller than 44px: '+r.width+'x'+r.height);
            }
            return {errors,box:{left:sr.left,top:sr.top,width:sr.width,height:sr.height},headBottom:head.bottom};
          })()`);
          assert.deepEqual(openedOnFinish.errors, [], label + " conflict open on finish " + JSON.stringify(openedOnFinish));
          console.log(`CONFLICT ON FINISH ${label} PASS: panel ${Math.round(openedOnFinish.box.width)}x${Math.round(openedOnFinish.box.height)} below heading (bottom ${Math.round(openedOnFinish.headBottom)}), close button reachable`);
        }
      }
    }
  } finally {
    cleanup();
  }
});
// A3 (#260): on the Session notes step the action notice sits in the scroll
// flow above the notes textarea. At 320x568 and 390x844 a one-line notice
// ("Sync paused") and a two-line notice ("Edits not saved on this device")
// must start the textarea below them and must not intersect the textarea,
// Back button, close button or Finish workout button.
test("real Chromium 320 and 390: Session notes notice stays above the textarea and clear of notes controls", async () => {
  assert.ok(browser, "Chrome/Chromium must be installed for the Session notes notice layout gate");
  const port = await freePort(), debugPort = await freePort();
  const origin = "http://127.0.0.1:" + port;
  const profile = mkdtempSync(join(tmpdir(), "cga-notes-notice-"));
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

    const statusText = () => evaluate("document.querySelector('#journal-status')?.textContent ?? ''");

    const bootFresh = async (width, height) => {
      await cdp("Emulation.setDeviceMetricsOverride", {width, height, deviceScaleFactor: 1, mobile: true});
      await cdp("Network.clearBrowserCookies");
      await cdp("Page.navigate", {url: origin + "/"});
      await waitFor("app shell", async () => (await evaluate("document.readyState")) === "complete" &&
        await evaluate("!!document.querySelector('meta[name=\"journal-context\"]') && !!document.querySelector('#journal-status')"));
      const metas = await evaluate(`(()=>({
        context: document.querySelector('meta[name="journal-context"]').content
      }))()`);
      const apiHeaders = {"X-CGA-Journal-Context": metas.context, Origin: origin};
      const current = await fetch(origin + "/api/journal", {headers: apiHeaders, cache: "no-store"});
      const revision = current.headers.get("x-cga-journal-revision");
      const data = await current.json();
      const reset = {sessions: {}, conditioning: {}};
      for (const key of Object.keys(data.sessions ?? {})) reset.sessions[key] = null;
      for (const key of Object.keys(data.conditioning ?? {})) reset.conditioning[key] = null;
      if (Object.keys(reset.sessions).length || Object.keys(reset.conditioning).length) {
        const cleared = await fetch(origin + "/api/journal", {
          method: "PATCH",
          headers: {...apiHeaders, "Content-Type": "application/json", "X-CGA-Journal-Revision": revision},
          body: JSON.stringify(reset)
        });
        assert.equal(cleared.status, 200, "reset synthetic server journal: " + await cleared.text());
      }
      const clearScript = await cdp("Page.addScriptToEvaluateOnNewDocument", {
        source: "try{localStorage.clear();}catch{}"
      });
      await cdp("Page.reload", {ignoreCache: true});
      await waitFor("initial synced log", async () => /Log synced/.test(await statusText()), 30000);
      await cdp("Page.removeScriptToEvaluateOnNewDocument", {identifier: clearScript.identifier});
      await evaluate("document.querySelector('#start-workout').click(); true");
      await waitFor("Pre-Flight check", async () => await evaluate("!!document.querySelector('[data-preflight-skip]')"));
      await evaluate("document.querySelector('[data-preflight-skip]').click(); true");
      await waitFor("workout takeover", async () => await evaluate("document.body.classList.contains('cga-takeover') && !!document.querySelector('.set-card.up-next')"));
      await waitFor("journal synced after start", async () => /Log synced/.test(await statusText()), 30000);
    };

    const openNotesStep = async () => {
      await evaluate("document.querySelector('[data-cga-finish]').click(); true");
      await waitFor("finish menu", async () => await evaluate("!!document.querySelector('[data-cga-menu-finish]')"));
      await evaluate("document.querySelector('[data-cga-menu-finish]').click(); true");
      await waitFor("Session notes step", async () => await evaluate("!!document.querySelector('#cga-end-screen.cga-end-notes') && document.body.classList.contains('cga-end-notes')"));
      await sleep(120);
    };

    const scenarios = [
      {name: "lost connection", label: "Sync paused — tap for details", twoLine: false},
      {name: "storage failure", label: "Edits not saved on this device — tap for details", twoLine: true}
    ];
    for (const [width, height] of [[320, 568], [390, 844]]) {
      for (const scenario of scenarios) {
        const label = `${width}x${height} notes ${scenario.name}`;
        await bootFresh(width, height);
        if (scenario.name === "lost connection") {
          await evaluate(`(()=>{
            window.__cgOrigFetch=window.fetch;
            window.fetch=(input,init={})=>{
              const url=typeof input==="string"?input:input.url;
              if(url.includes("/api/journal"))return Promise.reject(new TypeError("Failed to fetch"));
              return window.__cgOrigFetch(input,init);
            };
            return synchronizeJournal();
          })()`);
        } else {
          await evaluate(`(()=>{
            window.__cgOrigSetItem=Storage.prototype.setItem;
            Storage.prototype.setItem=function(){throw new DOMException("QuotaExceededError","QuotaExceededError");};
            window.__cgOrigFetch=window.fetch;
            window.fetch=(input,init={})=>{
              const url=typeof input==="string"?input:input.url;
              if(url.includes("/api/journal"))return Promise.resolve(new Response(JSON.stringify({error:"unauthorized"}),{status:401,headers:{"Content-Type":"application/json"}}));
              return window.__cgOrigFetch(input,init);
            };
            return synchronizeJournal();
          })()`);
        }
        await waitFor(scenario.name + " notice", async () => {
          try {
            return await evaluate(`(()=>{
              const dock=document.querySelector('#journal-action-dock');
              return !!dock&&!dock.hidden&&(document.querySelector('#journal-action-notice-text')?.textContent??'').includes(${JSON.stringify(scenario.label)});
            })()`);
          } catch { return false; }
        }, 15000);

        await openNotesStep();
        await waitFor("notes flow notice", async () => {
          try {
            return await evaluate(`(()=>{
              const dock=document.querySelector('#journal-action-dock');
              const scroll=document.querySelector('#cga-end-screen.cga-end-notes .cga-end-scroll');
              return !!dock&&!dock.hidden&&!!scroll&&dock.parentElement===scroll&&
                (document.querySelector('#journal-action-notice-text')?.textContent??'').includes(${JSON.stringify(scenario.label)});
            })()`);
          } catch { return false; }
        }, 15000);
        await sleep(150);

        const result = await evaluate(`(async()=>{
          const errors=[], W=innerWidth, H=innerHeight;
          const screen=document.querySelector('#cga-end-screen.cga-end-notes');
          const dock=document.querySelector('#journal-action-dock');
          const notice=document.querySelector('#journal-action-notice');
          const scroll=screen?.querySelector('.cga-end-scroll');
          const textarea=screen?.querySelector('#notes')||screen?.querySelector('textarea');
          const back=screen?.querySelector('.cga-end-back');
          const close=screen?.querySelector('.cga-end-close');
          const finish=screen?.querySelector('#finish');
          const visible=el=>{if(!el)return false;const cs=getComputedStyle(el),r=el.getBoundingClientRect();return cs.display!=='none'&&cs.visibility!=='hidden'&&r.width>0&&r.height>0;};
          const overlap=(a,b)=>!(a.right<=b.left+1||a.left>=b.right-1||a.bottom<=b.top+1||a.top>=b.bottom-1);
          const hitIs=(el,x,y)=>{const hit=document.elementFromPoint(x,y);return hit&&(hit===el||el.contains(hit));};
          if(!screen)return {errors:['notes screen missing'],W,H};
          if(!dock||dock.hidden)errors.push('notice dock hidden');
          if(!visible(notice))errors.push('notice not visible');
          if(dock.parentElement!==scroll)errors.push('notice is not in the notes scroll flow');
          if(!textarea)errors.push('notes textarea missing');
          if(!visible(back))errors.push('Back button not visible');
          if(!visible(close))errors.push('close button not visible');
          if(!finish)errors.push('Finish workout button missing');
          const nr=notice.getBoundingClientRect();
          const tr=textarea?.getBoundingClientRect();
          if(nr.left<-1||nr.right>W+1||nr.top<-1||nr.bottom>H+1)errors.push('notice outside viewport '+JSON.stringify({left:nr.left,right:nr.right,top:nr.top,bottom:nr.bottom,W,H}));
          if(tr&&tr.top<nr.bottom-1)errors.push('notes textarea starts above the notice bottom '+JSON.stringify({noticeBottom:nr.bottom,textareaTop:tr.top}));
          const controls=[['notes textarea',textarea],['Back button',back],['close button',close],['Finish workout button',finish]];
          for(const [name,el] of controls){
            if(!el)continue;
            const r=el.getBoundingClientRect();
            if(r.width<=0||r.height<=0)continue;
            if(overlap(nr,r))errors.push('notice intersects '+name+' '+JSON.stringify({notice:{top:nr.top,bottom:nr.bottom,left:nr.left,right:nr.right},control:{top:r.top,bottom:r.bottom,left:r.left,right:r.right}}));
          }
          if(tr&&tr.width>0&&tr.height>0){
            const hit=document.elementFromPoint(tr.left+Math.min(tr.width/2,60), tr.top+2);
            if(!hit||!(hit===textarea||textarea.contains(hit)||hit.contains(textarea)))errors.push('notes textarea top edge obstructed by '+(hit?(hit.id||hit.className||hit.tagName):'none'));
          }
          if(back&&visible(back)){
            const r=back.getBoundingClientRect();
            if(!hitIs(back,r.left+r.width/2,r.top+r.height/2))errors.push('Back button obstructed by '+(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)?.id||document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)?.className||'overlay'));
          }
          if(close&&visible(close)){
            const r=close.getBoundingClientRect();
            if(!hitIs(close,r.left+r.width/2,r.top+r.height/2))errors.push('close button obstructed by '+(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)?.id||document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)?.className||'overlay'));
          }
          if(finish){
            finish.scrollIntoView({block:'center',behavior:'instant'});
            await new Promise(r=>setTimeout(r,80));
            const fr=finish.getBoundingClientRect();
            const nr2=notice.getBoundingClientRect();
            if(fr.width<=0||fr.height<=0)errors.push('Finish workout button has no box');
            else{
              if(fr.left<-1||fr.right>W+1||fr.top<-1||fr.bottom>H+1)errors.push('Finish workout button outside viewport '+JSON.stringify({left:fr.left,right:fr.right,top:fr.top,bottom:fr.bottom,W,H}));
              if(overlap(nr2,fr))errors.push('notice intersects Finish workout button after scrolling');
              if(!hitIs(finish,fr.left+fr.width/2,fr.top+fr.height/2))errors.push('Finish workout button obstructed by '+(document.elementFromPoint(fr.left+fr.width/2,fr.top+fr.height/2)?.id||document.elementFromPoint(fr.left+fr.width/2,fr.top+fr.height/2)?.className||'overlay'));
            }
          }
          return {errors,W,H,notice:{top:nr.top,bottom:nr.bottom,width:nr.width,height:nr.height},textarea:tr?{top:tr.top,bottom:tr.bottom,width:tr.width,height:tr.height}:null,back:back?{top:back.getBoundingClientRect().top,bottom:back.getBoundingClientRect().bottom}:null,close:close?{top:close.getBoundingClientRect().top,bottom:close.getBoundingClientRect().bottom}:null,finish:finish?{top:finish.getBoundingClientRect().top,bottom:finish.getBoundingClientRect().bottom}:null};
        })()`);
        assert.deepEqual(result.errors, [], label + " " + JSON.stringify(result));
        assert.ok(result.notice.height >= 40, label + " notice should have a real box, got height " + result.notice.height);
        console.log(`NOTES NOTICE ${label} PASS: notice ${Math.round(result.notice.width)}x${Math.round(result.notice.height)} at y ${Math.round(result.notice.top)}-${Math.round(result.notice.bottom)}, textarea starts y ${Math.round(result.textarea.top)}, Back/close/Finish clear`);
      }
    }
  } finally {
    cleanup();
  }
});
// Shared Chromium page helper for the A4 and summary A3 gates. It creates its
// own local preview, Chromium instance and clean synthetic server journal.
async function setupA4Page(prefix) {
  assert.ok(browser, "Chrome/Chromium must be installed for the A4 finish and sync layout gates");
  const port = await freePort(), debugPort = await freePort();
  const origin = "http://127.0.0.1:" + port;
  const profile = mkdtempSync(join(tmpdir(), prefix));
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
    const statusText = () => evaluate("document.querySelector('#journal-status')?.textContent ?? ''");

    const bootFresh = async (width, height) => {
      await cdp("Emulation.setDeviceMetricsOverride", {width, height, deviceScaleFactor: 1, mobile: true});
      await cdp("Network.clearBrowserCookies");
      await cdp("Page.navigate", {url: origin + "/"});
      await waitFor("app shell", async () => (await evaluate("document.readyState")) === "complete" &&
        await evaluate("!!document.querySelector('meta[name=\"journal-context\"]') && !!document.querySelector('#journal-status')"));
      const context = await evaluate("document.querySelector('meta[name=\"journal-context\"]').content");
      const apiHeaders = {"X-CGA-Journal-Context": context, Origin: origin};
      const current = await fetch(origin + "/api/journal", {headers: apiHeaders, cache: "no-store"});
      const revision = current.headers.get("x-cga-journal-revision");
      const data = await current.json();
      const reset = {sessions: {}, conditioning: {}};
      for (const key of Object.keys(data.sessions ?? {})) reset.sessions[key] = null;
      for (const key of Object.keys(data.conditioning ?? {})) reset.conditioning[key] = null;
      if (Object.keys(reset.sessions).length || Object.keys(reset.conditioning).length) {
        const cleared = await fetch(origin + "/api/journal", {
          method: "PATCH",
          headers: {...apiHeaders, "Content-Type": "application/json", "X-CGA-Journal-Revision": revision},
          body: JSON.stringify(reset)
        });
        assert.equal(cleared.status, 200, "reset synthetic server journal: " + await cleared.text());
      }
      const clearScript = await cdp("Page.addScriptToEvaluateOnNewDocument", {source: "try{localStorage.clear();}catch{}"});
      await cdp("Page.reload", {ignoreCache: true});
      await waitFor("initial synced log", async () => /Log synced/.test(await statusText()), 30000);
      await cdp("Page.removeScriptToEvaluateOnNewDocument", {identifier: clearScript.identifier});
      await evaluate("document.querySelector('#start-workout').click(); true");
      await waitFor("Pre-Flight check", async () => await evaluate("!!document.querySelector('[data-preflight-skip]')"));
      await evaluate("document.querySelector('[data-preflight-skip]').click(); true");
      await waitFor("workout takeover", async () => await evaluate("document.body.classList.contains('cga-takeover') && !!document.querySelector('.set-card.up-next')"));
      await waitFor("journal synced after start", async () => /Log synced/.test(await statusText()), 30000);
      await sleep(120);
      return {apiHeaders};
    };

    const openNotesThenSummary = async () => {
      await evaluate("document.querySelector('[data-cga-finish]').click(); true");
      await waitFor("finish menu", async () => await evaluate("!!document.querySelector('[data-cga-menu-finish]')"));
      await evaluate("document.querySelector('[data-cga-menu-finish]').click(); true");
      await waitFor("Session notes step", async () => await evaluate("!!document.querySelector('#cga-end-screen.cga-end-notes')"));
      await evaluate("document.querySelector('#cga-end-screen #finish').click(); true");
      await waitFor("summary screen", async () => await evaluate("!!document.querySelector('#cga-end-screen.cga-end-summary') && !!document.querySelector('#cga-end-screen .cga-end-saved')"));
      return evaluate("true");
    };

    return {origin, evaluate, statusText, bootFresh, openNotesThenSummary, cleanup};
  } catch (error) {
    cleanup();
    throw error;
  }
}

// A3/A4 (#260): the finish summary notice sits in the scroll flow below the
// heading and above the metric cards. At 320x568 and 390x844 a one-line notice
// and a two-line notice must not intersect any summary card, the heading, the
// close button or any button, and must keep the card labels readable.
test("real Chromium 320 and 390: finish summary notice stays in flow above cards and clear of heading, close and buttons", async () => {
  const page = await setupA4Page("cga-summary-notice-");
  const {origin, evaluate, bootFresh, openNotesThenSummary} = page;
  try {
    const scenarios = [
      {name: "lost connection", notice: /Sync paused|Retrying sync/},
      {name: "storage failure", notice: /Edits not saved on this device/}
    ];
    for (const [width, height] of [[320, 568], [390, 844]]) {
      for (const scenario of scenarios) {
        const label = `${width}x${height} summary ${scenario.name}`;
        const {apiHeaders} = await bootFresh(width, height);
        if (scenario.name === "lost connection") {
          await evaluate(`(()=>{
            window.__cgOrigFetch=window.fetch;
            window.fetch=(input,init={})=>{
              const url=typeof input==="string"?input:input.url;
              if(url.includes("/api/journal"))return Promise.reject(new TypeError("Failed to fetch"));
              return window.__cgOrigFetch(input,init);
            };
            return synchronizeJournal();
          })()`);
        } else {
          await evaluate(`(()=>{
            window.__cgOrigSetItem=Storage.prototype.setItem;
            Storage.prototype.setItem=function(){throw new DOMException("QuotaExceededError","QuotaExceededError");};
            window.__cgOrigFetch=window.fetch;
            window.fetch=(input,init={})=>{
              const url=typeof input==="string"?input:input.url;
              if(url.includes("/api/journal"))return Promise.resolve(new Response(JSON.stringify({error:"unauthorized"}),{status:401,headers:{"Content-Type":"application/json"}}));
              return window.__cgOrigFetch(input,init);
            };
            return synchronizeJournal();
          })()`);
        }
        await waitFor(scenario.name + " workout notice", async () => {
          try {
            return await evaluate(`(()=>{const d=document.querySelector('#journal-action-dock');return !!d&&!d.hidden&&${scenario.notice}.test(document.querySelector('#journal-action-notice-text')?.textContent??'');})()`);
          } catch { return false; }
        }, 15000);
        await openNotesThenSummary();
        await waitFor("summary notice visible", async () => {
          try {
            return await evaluate(`(()=>{
              const d=document.querySelector('#journal-action-dock');
              const screen=document.querySelector('#cga-end-screen.cga-end-summary');
              const scroll=screen?.querySelector('.cga-end-scroll');
              return !!d&&!d.hidden&&!!scroll&&d.parentElement===scroll&&${scenario.notice}.test(document.querySelector('#journal-action-notice-text')?.textContent??'');
            })()`);
          } catch { return false; }
        }, 15000);
        await sleep(150);

        const result = await evaluate(`(()=>{
          const errors=[], W=innerWidth, H=innerHeight;
          const screen=document.querySelector('#cga-end-screen.cga-end-summary');
          const dock=document.querySelector('#journal-action-dock');
          const notice=document.querySelector('#journal-action-notice');
          const scroll=screen?.querySelector('.cga-end-scroll');
          const head=screen?.querySelector('.cga-end-head');
          const title=screen?.querySelector('#cga-end-title');
          const close=screen?.querySelector('[data-cga-end-close]');
          const cards=[...screen?.querySelectorAll('.cga-end-metric')??[]];
          const metrics=screen?.querySelector('.cga-end-metrics');
          const visible=el=>{if(!el)return false;const cs=getComputedStyle(el),r=el.getBoundingClientRect();return cs.display!=='none'&&cs.visibility!=='hidden'&&r.width>0&&r.height>0;};
          const overlap=(a,b)=>!(a.right<=b.left+1||a.left>=b.right-1||a.bottom<=b.top+1||a.top>=b.bottom-1);
          const hitIs=(el,x,y)=>{const hit=document.elementFromPoint(x,y);return hit&&(hit===el||el.contains(hit));};
          if(!screen)return {errors:['summary screen missing'],W,H};
          if(!dock||dock.hidden)errors.push('notice dock hidden');
          if(!visible(notice))errors.push('notice not visible');
          if(!scroll||dock.parentElement!==scroll)errors.push('notice is not in the summary scroll flow');
          if(scroll)scroll.scrollTop=0;
          if(!head||!title)errors.push('summary heading missing');
          if(!close||!visible(close))errors.push('close button missing');
          if(cards.length<2)errors.push('summary cards missing: '+cards.length);
          const nr=notice.getBoundingClientRect(), dr=dock.getBoundingClientRect();
          const hr=head?.getBoundingClientRect(), tr=title?.getBoundingClientRect(), cr=close?.getBoundingClientRect(), mr=metrics?.getBoundingClientRect();
          if(nr.left<-1||nr.right>W+1||nr.top<-1||nr.bottom>H+1)errors.push('notice outside viewport '+JSON.stringify({left:nr.left,right:nr.right,top:nr.top,bottom:nr.bottom,W,H}));
          if(hr&&nr.top<hr.bottom-1)errors.push('notice starts above heading bottom '+JSON.stringify({noticeTop:nr.top,headBottom:hr.bottom}));
          if(mr&&nr.bottom>mr.top+1)errors.push('notice is not above the summary cards '+JSON.stringify({noticeBottom:nr.bottom,cardsTop:mr.top}));
          for(const rect of [nr,dr]){
            if(hr&&overlap(rect,hr))errors.push('notice intersects heading');
            if(tr&&overlap(rect,tr))errors.push('notice intersects title');
            if(cr&&overlap(rect,cr))errors.push('notice intersects close button');
            for(const [i,card] of cards.entries())if(overlap(rect,card.getBoundingClientRect()))errors.push('notice intersects summary card '+i);
          }
          const buttons=[...screen.querySelectorAll('button')].filter(button=>visible(button)&&!dock.contains(button));
          for(const button of buttons){
            const r=button.getBoundingClientRect();
            if(overlap(nr,r)||overlap(dr,r))errors.push('notice intersects button '+(button.getAttribute('aria-label')||button.textContent.trim().slice(0,30)));
          }
          if(close&&visible(close)&&cr){
            const hit=document.elementFromPoint(cr.left+cr.width/2,cr.top+cr.height/2);
            if(!hit||!(hit===close||close.contains(hit))||dock.contains(hit))errors.push('close button obstructed by '+(hit?(hit.id||hit.className||hit.tagName):'none'));
          }
          if(title&&tr&&tr.width>0){
            const hit=document.elementFromPoint(tr.left+Math.min(tr.width/2,60), tr.top+tr.height/2);
            if(!hit||!(hit===title||title.contains(hit)||hit.contains(title)))errors.push('heading obstructed by '+(hit?(hit.id||hit.className||hit.tagName):'none'));
          }
          const cardInfo=[];
          for(const [i,card] of cards.entries()){
            const span=card.querySelector('span');
            const sr=span?.getBoundingClientRect();
            const cardRect=card.getBoundingClientRect();
            cardInfo.push({label:span?.textContent??'',top:Math.round(cardRect.top),spanHeight:Math.round(sr?.height??0)});
            if(!span||!sr||sr.width<=0||sr.height<=0)errors.push('summary card '+i+' label missing or hidden');
            else if(overlap(sr,nr)||overlap(sr,dr))errors.push('summary card '+i+' label covered by notice');
            if(sr&&sr.width>0&&sr.top>=0&&sr.bottom<=H){
              const hit=document.elementFromPoint(sr.left+Math.min(sr.width/2,40), sr.top+sr.height/2);
              if(!hit||dock.contains(hit))errors.push('summary card '+i+' label obstructed by '+(hit?(hit.id||hit.className||hit.tagName):'none'));
            }
          }
          return {errors,W,H,label:document.querySelector('#journal-action-notice-text')?.textContent??'',notice:{top:Math.round(nr.top),bottom:Math.round(nr.bottom),width:Math.round(nr.width),height:Math.round(nr.height)},cards:cardInfo,buttons:buttons.map(b=>b.getAttribute('aria-label')||b.textContent.trim().slice(0,24)).filter(Boolean)};
        })()`);
        assert.deepEqual(result.errors, [], label + " " + JSON.stringify(result));
        console.log(`SUMMARY NOTICE ${label} PASS: "${result.label}", notice ${result.notice.width}x${result.notice.height} y ${result.notice.top}-${result.notice.bottom}, cards below (${result.cards.map(c=>c.label+':'+c.spanHeight).join(', ')}), heading/close/buttons clear`);
        const server = await (await fetch(origin + "/api/journal", {headers: apiHeaders, cache: "no-store"})).json();
        assert.ok(server && typeof server === "object", label + " server readable");
      }
    }
  } finally {
    page.cleanup();
  }
});

// A4 (#260): a failing or slow save must keep the action warning until
// "Log synced". The notice must not vanish during a retry, the workout card
// must not move while a save is pending or retrying, and the finish summary
// must not say "Saved to your log" until the server really has the data.
test("real Chromium 320 and 390: slow failing save keeps notice and layout stable; finish never claims saved before server confirms", async () => {
  const page = await setupA4Page("cga-a4-sync-");
  const {origin, evaluate, statusText, bootFresh, openNotesThenSummary} = page;
  try {
    const installSlowFetch = () => evaluate(`(()=>{
      window.__cgOrigFetch=window.fetch;
      window.__cgMode="pass";
      window.__cgJournalCalls=0;
      window.fetch=(input,init={})=>{
        const url=typeof input==="string"?input:input.url;
        if(!url.includes("/api/journal"))return window.__cgOrigFetch(input,init);
        window.__cgJournalCalls++;
        const mode=window.__cgMode, orig=window.__cgOrigFetch;
        if(mode==="pass")return orig(input,init);
        if(mode==="fail")return new Promise((_,reject)=>setTimeout(()=>reject(new TypeError("Failed to fetch")),2200));
        if(mode==="lost"){
          window.__cgMode="pass";
          return orig(input,init).then(()=>new Promise((_,reject)=>setTimeout(()=>reject(new TypeError("Failed to fetch")),2200)));
        }
        if(mode==="slowpass"){
          window.__cgMode="pass";
          return new Promise((resolve,reject)=>setTimeout(()=>orig(input,init).then(resolve,reject),2200));
        }
        return orig(input,init);
      };
      return true;
    })()`);
    const setMode = mode => evaluate(`(window.__cgMode=${JSON.stringify(mode)}, true)`);
    const cardTop = async () => (await evaluate("document.querySelector('.set-card.up-next').getBoundingClientRect().top"));
    const noticeState = () => evaluate(`(()=>{
      const dock=document.querySelector('#journal-action-dock'), notice=document.querySelector('#journal-action-notice'), st=document.querySelector('#journal-status'), info=globalThis.cgaJournalActionInfo();
      return {dockVisible:!!dock&&!dock.hidden&&dock.getBoundingClientRect().height>0,noticeText:document.querySelector('#journal-action-notice-text')?.textContent??'',status:st?.textContent??'',action:st?.classList.contains('journal-action')??false,active:info.active,retrying:info.retrying};
    })()`);
    const editSet = async value => {
      const res = await evaluate(`(()=>{
        const card=document.querySelector('.set-card.up-next');
        const input=card?.querySelector('input[data-field="load"]')||card?.querySelector('input[data-field="value"]')||card?.querySelector('input[data-field]');
        if(!input)return {error:'no editable input'};
        input.value=${JSON.stringify(value)};
        input.dispatchEvent(new Event('input',{bubbles:true}));
        return {ok:true,field:input.dataset.field,value:input.value};
      })()`);
      assert.equal(res.ok, true, "local edit " + JSON.stringify(res));
    };
    const waitForRetrying = () => waitFor("retry in flight", async () => {
      try { const s = await noticeState(); return s.dockVisible && s.action && /Retrying sync/i.test(s.status); } catch { return false; }
    }, 10000);
    const waitForPaused = () => waitFor("slow failure returned", async () => {
      try { const s = await noticeState(); return s.dockVisible && s.action && /Sync paused/i.test(s.status); } catch { return false; }
    }, 10000);

    for (const [width, height] of [[320, 568], [390, 844]]) {
      const label = `${width}x${height}`;
      const {apiHeaders} = await bootFresh(width, height);
      await installSlowFetch();

      // Normal untouched status must not be marked failed.
      await waitFor("normal settled sync state", async () => {
        try { return await evaluate("!globalThis.cgaJournalSyncState().syncing && !globalThis.cgaJournalSyncState().dirty"); } catch { return false; }
      }, 6000);
      const normal = await evaluate(`(()=>{
        const st=document.querySelector('#journal-status'), info=globalThis.cgaJournalActionInfo(), sync=globalThis.cgaJournalSyncState();
        const dock=document.querySelector('#journal-action-dock');
        return {status:st.textContent.trim(),action:st.classList.contains('journal-action'),active:info.active,retrying:info.retrying,syncing:sync.syncing,dirty:sync.dirty,dockHidden:!dock||dock.hidden,eyebrow:globalThis.cgaJournalFinishCopy().eyebrow};
      })()`);
      assert.equal(normal.status, "Log synced", label + " normal status");
      assert.equal(normal.action, false, label + " normal status not marked action");
      assert.equal(normal.active, false, label + " normal action info inactive");
      assert.equal(normal.retrying, false, label + " normal status not marked retrying/failed");
      assert.equal(normal.syncing, false, label + " normal status not syncing");
      assert.equal(normal.dirty, false, label + " normal status no dirty edits");
      assert.equal(normal.dockHidden, true, label + " normal status dock hidden");
      assert.equal(normal.eyebrow, "✓ Saved to your log", label + " normal finish copy");

      const baselineTop = await cardTop();
      // First pending save: layout stays put while the 2.2 s failing save runs.
      await setMode("fail");
      await editSet("111");
      await sleep(800);
      const pendingState = await noticeState();
      assert.equal(pendingState.dockVisible, false, label + " no warning before the first save fails");
      assert.ok(!/Log synced/i.test(pendingState.status), label + " first save is pending: " + pendingState.status);
      assert.ok(Math.abs((await cardTop()) - baselineTop) < 0.6, label + " card stays put while first save is pending");
      // Failure appears after >=2 s.
      await waitForPaused();
      const actionTop = await cardTop();
      const afterFirst = await noticeState();
      assert.equal(afterFirst.dockVisible, true, label + " notice visible after slow failure");
      assert.ok(afterFirst.active && afterFirst.retrying, label + " failure state active after slow fail");
      await sleep(150);
      assert.ok(Math.abs((await cardTop()) - actionTop) < 0.6, label + " card stable after first failure");

      // Repeated slow failures: a retry must keep the notice and layout in place.
      for (const value of ["122", "133"]) {
        await editSet(value);
        await waitForRetrying();
        await sleep(250);
        const retryState = await noticeState();
        assert.equal(retryState.dockVisible, true, label + " notice stays visible during retry");
        assert.equal(retryState.action, true, label + " action marker stays during retry");
        assert.ok(Math.abs((await cardTop()) - actionTop) < 0.6, label + " card does not move while retry is pending");
        await waitForPaused();
        await sleep(120);
        assert.equal((await noticeState()).dockVisible, true, label + " notice visible after repeated slow failure");
        assert.ok(Math.abs((await cardTop()) - actionTop) < 0.6, label + " card does not move after repeated slow failure");
      }

      // Lost reply: the server receives the save but the client sees a slow failure.
      await setMode("lost");
      await editSet("144");
      await waitForRetrying();
      await sleep(250);
      assert.equal((await noticeState()).dockVisible, true, label + " notice stays visible during lost-reply request");
      assert.ok(Math.abs((await cardTop()) - actionTop) < 0.6, label + " card stable during lost-reply request");
      await waitForPaused();
      const serverAfterLost = await (await fetch(origin + "/api/journal", {headers: apiHeaders, cache: "no-store"})).json();
      assert.ok(serverAfterLost.sessions?.["0-0"], label + " server received the lost-reply save");
      // The next retry succeeds and clears the warning only on Log synced.
      await evaluate("void synchronizeJournal(); true");
      await waitFor("log synced after lost reply", async () => {
        try {
          const s = await noticeState();
          return s.status === "Log synced" && !s.action && !s.active && !s.retrying && !s.dockVisible;
        } catch { return false; }
      }, 15000);
      const afterRecovered = await noticeState();
      assert.equal(afterRecovered.dockVisible, false, label + " notice cleared on Log synced");
      assert.equal(afterRecovered.retrying, false, label + " retrying cleared on Log synced");
      const syncAfter = await evaluate("globalThis.cgaJournalSyncState()");
      assert.equal(syncAfter.dirty, false, label + " no unsynced edits after recovery");
      assert.ok(Math.abs((await cardTop()) - baselineTop) < 0.6, label + " card returns to normal layout after recovery");
      console.log(`WORKOUT RETRY ${label} PASS: notice stayed visible, card top stayed at ${Math.round(actionTop)} during repeated 2.2 s failures and lost reply, cleared on Log synced`);

      // Finish summary: first save pending must say saving, never Saved to your log.
      await setMode("fail");
      await openNotesThenSummary();
      const early = await evaluate(`(()=>{
        const screen=document.querySelector('#cga-end-screen.cga-end-summary');
        return {eyebrow:screen?.querySelector('.cga-end-eyebrow')?.textContent?.trim()??'',saved:screen?.querySelector('.cga-end-saved')?.textContent?.trim()??'',dockVisible:!!document.querySelector('#journal-action-dock')&&!document.querySelector('#journal-action-dock').hidden};
      })()`);
      const serverPending = await (await fetch(origin + "/api/journal", {headers: apiHeaders, cache: "no-store"})).json();
      assert.ok(!serverPending.sessions?.["0-0"]?.finished, label + " server has no finished session while first finish save is pending");
      assert.ok(!/Saved to your log/i.test(early.eyebrow), label + " first pending finish save must not say Saved to your log: " + early.eyebrow);
      assert.ok(/Saving/i.test(early.eyebrow), label + " first pending finish save must say saving: " + early.eyebrow);
      assert.ok(!/Session saved and syncing/i.test(early.saved), label + " first pending finish save copy: " + early.saved);
      await sleep(800);
      const mid = await evaluate(`(()=>{const s=document.querySelector('#cga-end-screen.cga-end-summary');return {eyebrow:s?.querySelector('.cga-end-eyebrow')?.textContent?.trim()??'',saved:s?.querySelector('.cga-end-saved')?.textContent?.trim()??''};})()`);
      assert.ok(!/Saved to your log/i.test(mid.eyebrow), label + " still pending finish save must not say Saved to your log: " + mid.eyebrow);
      assert.ok(!/Session saved and syncing/i.test(mid.saved), label + " still pending finish save copy: " + mid.saved);
      // Slow failure: keep warning, honest text, no Saved claim.
      await waitFor("summary failure notice", async () => {
        try {
          const s = await noticeState();
          return s.dockVisible && s.action && s.retrying;
        } catch { return false; }
      }, 10000);
      const failed = await evaluate(`(()=>{const s=document.querySelector('#cga-end-screen.cga-end-summary');return {eyebrow:s?.querySelector('.cga-end-eyebrow')?.textContent?.trim()??'',saved:s?.querySelector('.cga-end-saved')?.textContent?.trim()??''};})()`);
      assert.ok(!/Saved to your log/i.test(failed.eyebrow), label + " failed finish must not say Saved to your log: " + failed.eyebrow);
      assert.ok(/not yet synced/i.test(failed.saved), label + " failed finish copy says not synced: " + failed.saved);
      const serverFailed = await (await fetch(origin + "/api/journal", {headers: apiHeaders, cache: "no-store"})).json();
      assert.ok(!serverFailed.sessions?.["0-0"]?.finished, label + " server still has no finished session after failed finish save");
      // Retry with a slow successful save: notice and honest text stay until server confirms.
      await setMode("slowpass");
      await evaluate("void synchronizeJournal(); true");
      await waitForRetrying();
      await sleep(250);
      const retrySummary = await evaluate(`(()=>{const s=document.querySelector('#cga-end-screen.cga-end-summary');return {eyebrow:s?.querySelector('.cga-end-eyebrow')?.textContent?.trim()??'',saved:s?.querySelector('.cga-end-saved')?.textContent?.trim()??''};})()`);
      assert.equal((await noticeState()).dockVisible, true, label + " summary notice visible during slow successful retry");
      assert.ok(!/Saved to your log/i.test(retrySummary.eyebrow), label + " retry pending summary must not say Saved to your log: " + retrySummary.eyebrow);
      assert.ok(/not yet synced/i.test(retrySummary.saved), label + " retry pending summary copy stays not synced: " + retrySummary.saved);
      await waitFor("finish synced", async () => {
        try {
          const st = await statusText();
          return st === "Log synced" && !(await noticeState()).dockVisible;
        } catch { return false; }
      }, 15000);
      const serverSynced = await (await fetch(origin + "/api/journal", {headers: apiHeaders, cache: "no-store"})).json();
      assert.ok(serverSynced.sessions?.["0-0"]?.finished, label + " server has finished session after success");
      const done = await evaluate(`(()=>{const s=document.querySelector('#cga-end-screen.cga-end-summary');return {eyebrow:s?.querySelector('.cga-end-eyebrow')?.textContent?.trim()??'',saved:s?.querySelector('.cga-end-saved')?.textContent?.trim()??''};})()`);
      assert.equal(done.eyebrow, "✓ Saved to your log", label + " finish says Saved only after server has data");
      assert.ok(!/not yet synced/i.test(done.saved), label + " finish saved copy after sync: " + done.saved);
      console.log(`FINISH SYNC ${label} PASS: pending said "${early.eyebrow}", failure stayed "⚠ Not synced", slow retry never claimed Saved, final "${done.eyebrow}" after server confirmed finished session`);
    }
  } finally {
    page.cleanup();
  }
});

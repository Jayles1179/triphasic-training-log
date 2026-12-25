import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {spawnSync} from "node:child_process";

const web=new URL("../production-source/web/",import.meta.url);
const css=readFileSync(new URL("style.css",web),"utf8");
const fixture=`<!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css.replaceAll("</style","<\\/style")}</style><body class="cga-end-notes"><section id="cga-end-screen" class="cga-end-screen cga-end-notes"><div class="cga-end-inner">
<div class="cga-end-head"><button type="button" class="button cga-end-back">← Back to workout</button><p class="cga-end-eyebrow">✓ Workout complete</p><h2>Session notes</h2><p class="cga-end-sub">Strength — how did it go? Notes save as you type.</p></div>
<div class="cga-end-scroll"><div class="cga-end-body">
<label class="field cga-notes-field"><span>Session notes</span><textarea id="notes" placeholder="Notes"></textarea></label>
<p class="cga-unfinished" hidden></p>
<div class="finish-row"><label class="field duration"><span>Actual duration (min)</span><input id="duration" type="number" value="45"></label><button type="button" class="avg-rpe-box"><span>Avg RPE</span><span class="avg-rpe-value">8.0</span></button><div class="volume-box"><span>Volume</span><span class="volume-value" id="session-volume">12,345 lb</span></div></div>
<div class="avg-rpe-breakdown"><p><strong>Back squat</strong> — 8 · 8</p><p><strong>Bench press</strong> — 8 · 8</p><p><strong>Deadlift</strong> — 8 · 8</p><p class="muted">6 sets · total 48 · average 8.0</p></div>
<label class="health-export"><input type="checkbox" checked><span>Send to Apple Health on finish</span></label>
<div class="actions"><button type="button" id="finish" class="button primary">Finish workout</button></div>
</div></div></div></section></body></html>`;
const browser=["google-chrome","chromium","chromium-browser"].find(cmd=>spawnSync(cmd,["--version"],{encoding:"utf8"}).status===0);
test("real mobile browser 390×844: Volume field rests above the sticky Finish bar at the bottom of the notes scroll",()=>{
  assert.ok(browser,"Chrome/Chromium must be installed for the session notes geometry gate");
  const dir=mkdtempSync(join(tmpdir(),"cga-notes-clearance-"));
  try{
    const source=`<!doctype html><meta charset=utf-8><pre id="result">PENDING</pre><script>
    const html=${JSON.stringify(fixture).replaceAll("<","\\u003c")};
    const frame=document.createElement("iframe");
    frame.style.cssText="display:block;border:0;width:390px;height:844px";
    frame.onload=()=>setTimeout(()=>{
      const d=frame.contentDocument,w=frame.contentWindow;
      const screen=d.querySelector("#cga-end-screen"),body=d.querySelector(".cga-end-body"),scroller=d.querySelector(".cga-end-scroll");
      const volume=d.querySelector(".volume-box"),actions=d.querySelector(".actions"),finish=d.querySelector("#finish");
      const rect=el=>el.getBoundingClientRect();
      const errors=[];
      if(w.innerWidth!==390||w.innerHeight!==844)errors.push("wrong viewport");
      scroller.scrollTop=scroller.scrollHeight;
      if(scroller.scrollHeight<=scroller.clientHeight)errors.push("fixture does not scroll");
      const vr=rect(volume),ar=rect(actions),fr=rect(finish);
      if(w.getComputedStyle(actions).position!=="sticky")errors.push("Finish bar is not sticky");
      if(w.getComputedStyle(actions).bottom!=="0px")errors.push("Finish bar is not pinned to bottom");
      if(parseFloat(w.getComputedStyle(body).paddingBottom)<ar.height)errors.push("body padding shorter than sticky bar");
      if(vr.bottom>ar.top+1)errors.push("Volume field covered by Finish bar");
      if(vr.top<0||vr.bottom>844+1)errors.push("Volume field outside viewport at bottom of scroll");
      if(vr.left<-1||vr.right>390+1)errors.push("Volume field overflows the 390px viewport");
      if(ar.left<-1||ar.right>390+1)errors.push("Finish bar overflows the 390px viewport");
      if(fr.bottom>844+1||fr.top<0)errors.push("Finish button outside viewport");
      const hit=d.elementFromPoint(vr.left+vr.width/2,vr.top+vr.height/2);
      if(!hit||actions.contains(hit)||!volume.contains(hit))errors.push("Volume obstructed at its centre");
      document.querySelector("#result").textContent=JSON.stringify({errors,volume:vr.toJSON(),actions:ar.toJSON(),paddingBottom:w.getComputedStyle(body).paddingBottom,scrollHeight:scroller.scrollHeight,clientHeight:scroller.clientHeight});
    },100);
    frame.srcdoc=html;document.body.append(frame);
    </script>`;
    const file=join(dir,"test.html");writeFileSync(file,source);
    const result=spawnSync(browser,["--headless","--no-sandbox","--disable-gpu","--disable-dev-shm-usage","--no-first-run","--virtual-time-budget=8000","--dump-dom","--user-data-dir="+join(dir,"profile"),"file://"+file],{encoding:"utf8",timeout:45000,maxBuffer:4*1024*1024});
    assert.equal(result.status,0,result.stderr?.slice(-1500));
    const raw=result.stdout.match(/<pre id="result">([^<]*)<\/pre>/)?.[1];
    assert.ok(raw&&raw!=="PENDING","browser did not complete fixture");
    const data=JSON.parse(raw);
    assert.deepEqual(data.errors,[],JSON.stringify(data));
    console.log("SESSION NOTES CLEARANCE PASS: 390×844; Volume field above the sticky Finish bar at bottom of scroll; body padding "+data.paddingBottom+" >= bar height "+Math.round(data.actions.height)+"px");
  }finally{rmSync(dir,{recursive:true,force:true});}
});

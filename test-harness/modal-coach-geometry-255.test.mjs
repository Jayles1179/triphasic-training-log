import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {writeFile,mkdtemp,rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {spawnSync} from "node:child_process";
import {JSDOM} from "jsdom";
const web=new URL("../production-source/web/",import.meta.url);
const app=readFileSync(new URL("app.js",web),"utf8");
const css=readFileSync(new URL("style.css",web),"utf8");
const source=app.slice(app.indexOf("function cgaSetEducationHTML("),app.indexOf("function cgaSetCoachAction("));
const html=new Function(source+"\nreturn cgaSetEducationHTML({name:'Fixture',weighted:true},0,false)")();
const dom=new JSDOM(html);
const sheet=dom.window.document.querySelector(".cga-set-coach");
sheet.open=true;
const close=sheet.querySelector(".cga-coach-head [data-cga-coach-close]");
assert.ok(close&&!close.closest(".cga-coach-scroll"),"actual template close is not a member of the scroll region");
const answer=sheet.querySelector(".cga-set-coach-answer");
answer.hidden=false;answer.textContent="Synthetic long help content to exercise actual scroll bounds. ".repeat(36);
const markup=sheet.outerHTML;
dom.window.close();
const browser=["google-chrome","chromium","chromium-browser"].find(cmd=>spawnSync(cmd,["--version"],{encoding:"utf8"}).status===0);
test("Coach permanent X is hit-testable before and after long scrolling in a real Chromium renderer",{
 skip:browser?false:"Chromium binary unavailable; real mobile layout and physical iPhone remain unverified"
},async()=>{
 const dir=await mkdtemp(join(tmpdir(),"cga-coach-layout-"));
 try {
  // A same-origin iframe gives exact CSS viewport dimensions even if
  // headless Chromium clamps its external window to a 500px minimum.
  // Uses actual Coach markup and complete current stylesheet; the
  // synthetic fixture tests geometry/hit targets, not physical devices
  // or full production event handlers (covered separately in the auth suite).
  const content=(program)=>`<!doctype html><html data-program="${program}"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><body class="cga-takeover cga-coach-sheet"><main class="shell"><div id="view"><section class="workout-panel"><section class="exercise"><div class="set-card up-next">${markup}</div></section></section></div></main></body></html>`;
  const fixtures=[[320,568,"rpe"],[390,844,"rpe"],[320,568,"megan"],[390,844,"megan"]].map(([width,height,program])=>({width,height,program,content:content(program)}));
  const json=JSON.stringify(fixtures).replaceAll("<","\\u003c");
  const parent=`<!doctype html><html><body><pre id="result">PENDING</pre><script>
const fixtures=${json};const results=[];
function run(f){
 return new Promise(resolve=>{
 const frame=document.createElement("iframe");frame.style.cssText="width:"+f.width+"px;height:"+f.height+"px;border:0";
 frame.onload=()=>{
  const w=frame.contentWindow,d=frame.contentDocument,x=d.querySelector(".cga-coach-head [data-cga-coach-close]"),scroll=d.querySelector(".cga-coach-scroll");
  const measure=()=>{const r=x.getBoundingClientRect(),hit=d.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return {left:r.left,top:r.top,right:r.right,bottom:r.bottom,width:r.width,height:r.height,hit:x.contains(hit)}};
  const before=measure();scroll.scrollTop=scroll.scrollHeight;const after=measure();
  results.push({width:w.innerWidth,height:w.innerHeight,program:f.program,before,after,scroll:scroll.scrollTop,max:scroll.scrollHeight-scroll.clientHeight});
  frame.remove();resolve();
 };
 frame.srcdoc=f.content;document.body.append(frame);
 })
}
(async()=>{for(const f of fixtures)await run(f);document.getElementById("result").textContent=JSON.stringify(results)})();
</script></body></html>`;
  const path=join(dir,"layout.html");await writeFile(path,parent);
  const run=spawnSync(browser,["--headless","--no-sandbox","--disable-gpu","--disable-dev-shm-usage","--no-first-run","--virtual-time-budget=8000","--dump-dom","--window-size=900,900","--user-data-dir="+join(dir,"profile"),"file://"+path],{encoding:"utf8",timeout:45000,maxBuffer:6*1024*1024});
  assert.equal(run.status,0,run.stderr);const raw=run.stdout.match(/<pre id="result">([^<]+)<\/pre>/)?.[1];
  assert.ok(raw&&raw!=="PENDING","layout fixture completed");
  const results=JSON.parse(raw);assert.equal(results.length,4);
  for(let i=0;i<results.length;i++){
   const r=results[i],f=fixtures[i];assert.equal(r.width,f.width);assert.equal(r.height,f.height);
   assert.ok(r.max>0&&r.scroll>0,"long content actually scrolled");
   for(const point of [r.before,r.after]){
    assert.ok(point.width>=44&&point.height>=44&&point.left>=0&&point.top>=0&&point.right<=r.width&&point.bottom<=r.height&&point.hit,JSON.stringify(r));
   }
   assert.ok(Math.abs(r.before.top-r.after.top)<1,"X stable after content scroll");
  }
 }finally{await rm(dir,{recursive:true,force:true})}
});

import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {spawnSync} from "node:child_process";

// Real-browser geometry gate (Claude audit PR #235): at 390x844 with an
// active workout and the rest/timer dock visible, the PWA deferral banner
// must not intersect any visible dock button or the PT bubble.
const web=new URL("../production-source/web/",import.meta.url);
const css=readFileSync(new URL("style.css",web),"utf8");
const pwa=readFileSync(new URL("pwa-update.js",web),"utf8");
const cssText=pwa.match(/banner\.style\.cssText = "([^"]+)" \+\s*"([^"]+)"/);
assert.ok(cssText,"banner cssText not found in pwa-update.js");
const bannerStyle=cssText[1]+cssText[2];
const fixture=`<!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css.replaceAll("</style","<\\/style")}</style><body>
<header style="height:56px">CGA ATHLETICS</header>
<main><h2>Back squat</h2><p>Set 2 of 4</p></main>
<div class="workout-clock" id="dock"><span>Rest 0:42</span><button type="button">Pause</button><button type="button">Stop rest</button><button type="button">30</button><button type="button">60</button><button type="button">90</button><button type="button">Ready →</button></div>
<a class="pulse-pt-bubble" id="pt" href="#">PT</a>
<div id="banner" role="status" style="${bannerStyle};pointer-events:none"><span>A CGA update is ready. It will apply after your workout — nothing will interrupt this session.</span></div>
</body></html>`;
const browser=["google-chrome","chromium","chromium-browser"].find(cmd=>spawnSync(cmd,["--version"],{encoding:"utf8"}).status===0);
test("real mobile browser 390×844: deferral banner intersects no dock button or PT bubble",()=>{
  assert.ok(browser,"Chrome/Chromium must be installed for the banner geometry gate");
  const dir=mkdtempSync(join(tmpdir(),"cga-banner-clearance-"));
  try{
    const source=`<!doctype html><meta charset=utf-8><pre id="result">PENDING</pre><script>
    const html=${JSON.stringify(fixture).replaceAll("<","\\u003c")};
    const frame=document.createElement("iframe");
    frame.style.cssText="display:block;border:0;width:390px;height:844px";
    frame.onload=()=>setTimeout(()=>{
      const d=frame.contentDocument,w=frame.contentWindow;
      const banner=d.querySelector("#banner"),dock=d.querySelector("#dock"),pt=d.querySelector("#pt");
      const errors=[];
      if(w.innerWidth!==390||w.innerHeight!==844)errors.push("wrong viewport");
      const br=banner.getBoundingClientRect();
      if(br.width===0||br.height===0)errors.push("banner not rendered");
      if(br.top<0||br.bottom>844)errors.push("banner outside viewport");
      const overlap=(a,b)=>a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;
      const buttons=[...dock.querySelectorAll("button")].filter(b=>b.offsetParent!==null||b.getBoundingClientRect().width>0);
      if(!buttons.length)errors.push("no dock buttons rendered");
      for(const b of buttons){const r=b.getBoundingClientRect();if(overlap(br,r))errors.push("banner covers dock button: "+b.textContent);}
      if(overlap(br,pt.getBoundingClientRect()))errors.push("banner covers PT bubble");
      if(overlap(br,dock.getBoundingClientRect()))errors.push("banner overlaps dock");
      document.querySelector("#result").textContent=JSON.stringify({errors,banner:br.toJSON(),dock:dock.getBoundingClientRect().toJSON()});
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
    console.log("PWA BANNER CLEARANCE PASS: 390×844; banner y="+Math.round(data.banner.top)+"-"+Math.round(data.banner.bottom)+", dock y="+Math.round(data.dock.top)+"-"+Math.round(data.dock.bottom)+", no intersection");
  }finally{rmSync(dir,{recursive:true,force:true});}
});

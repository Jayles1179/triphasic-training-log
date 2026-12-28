// Launch 90 KI-01/KI-02 (Refs #304): keyboard entry and persistent timers.
//
// KI-01: at 320/375/390/430 the focused weight (187.5, decimal) and reps
// fields stay visible and hittable above a simulated iPhone keyboard, with
// the slim timer dock, Coach and workout Pause still on screen and the
// tab nav / Finish yielding. 375 was missing from every earlier matrix,
// and the #282 keyboard case never shrank the viewport, so a field below
// the keyboard line could not fail it.
//
// KI-02: timers survive scroll, keyboard, modal, background and in-app
// navigation; pause freezes exactly (including during the get-ready
// countdown); end cues fire exactly once and never repeat on resume.
//
// Chromium here is emulation, not a physical iPhone. The fixture uses the
// real dock and log-field markup extracted from app.js and the real CSS.
import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {spawnSync} from "node:child_process";
import vm from "node:vm";
import {JSDOM} from "jsdom";

const web=new URL("../production-source/web/",import.meta.url);
const css=readFileSync(new URL("style.css",web),"utf8");
const app=readFileSync(new URL("app.js",web),"utf8");
const index=readFileSync(new URL("index.html",web),"utf8");
const setTimerSource=readFileSync(new URL("set-timer.js",web),"utf8");

// Real dock markup, not a hand copy.
const dockCtx=vm.createContext({workoutPaused:()=>false,sessionStatus:()=>"In progress",elapsedText:()=>"12:34"});
vm.runInContext(app.slice(app.indexOf("function workoutClockHTML("),app.indexOf("function sessionStatus("))+";this.clock=workoutClockHTML;",dockCtx);
const dock=dockCtx.clock({workoutStartedAt:1});

// Real log-field markup: decimal weight/RPE, numeric reps.
const fieldCtx=vm.createContext({
  exerciseLogKey:()=>"squat",
  escapeHTML:s=>String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll('"',"&quot;"),
  currentRecord:()=>({finished:false}),
  infoButtonHTML:()=>"",rpeStripHTML:()=>""
});
vm.runInContext(app.slice(app.indexOf("function logField("),app.indexOf("const valueLabel"))+";this.logField=logField;",fieldCtx);
const squat={name:"Barbell back squat",unit:"reps",weighted:true};
const loadField=fieldCtx.logField(squat,1,"load","Weight","187.5",2000,0.25,"~0");
const repsField=fieldCtx.logField(squat,1,"value","Reps","10",100,0.25,"—");
const rpeField=fieldCtx.logField(squat,1,"rpe","RPE","6",10,0.5,"1–10",1,true);

test("KI-01 unit: 187.5 weight is a decimal field, reps numeric, RPE decimal",()=>{
  assert.match(loadField,/data-field="load"[^>]*step="0\.25" inputmode="decimal" value="187\.5"/);
  assert.match(repsField,/data-field="value"[^>]*step="1" inputmode="numeric" value="10"/,
    "reps are forced to whole numbers even though the caller passes 0.25");
  assert.match(rpeField,/data-field="rpe"[^>]*step="0\.5" inputmode="decimal" value="6"/);
});

test("KI-01/KI-02 wiring: visualViewport, background and navigation hooks stay connected",()=>{
  assert.match(index,/name="viewport" content="width=device-width,initial-scale=1"/);
  assert.match(app,/window\.visualViewport\?\.addEventListener\("resize",cgaDockViewport\)/);
  assert.match(app,/window\.visualViewport\?\.addEventListener\("scroll",cgaDockViewport\)/);
  assert.match(app,/bottom>80/,"keyboard-open threshold drives the slim dock");
  assert.match(app,/focused\.scrollIntoView\(\{block:"center",behavior:"instant"\}\)/,
    "opening the keyboard scrolls the focused set field into the visible area");
  assert.match(css,/body\.cga-dock-keyboard \.workout-panel \.workout-clock \.cga-rest-controls,[^}]*display:none!important/,
    "expanded rest controls yield while typing; the slim time strip stays");
  assert.match(app,/document\.addEventListener\("visibilitychange", \(\) => \{[\s\S]*?updateTimer\(\);\s*cgaSaveRest\(true\);/,
    "background/foreground reconciles and persists the rest timer");
  assert.match(app,/window\.addEventListener\("pagehide",\(\)=>\{updateTimer\(\);cgaSaveRest\(true\);\}\)/);
  assert.match(app,/window\.addEventListener\("hashchange",\(\)=>\{\s*notify\(""\);\s*render\(\);/,
    "in-app navigation re-renders; the absolute-end rest clock is not restarted by it");
  assert.match(app,/cgaRestCue\("end",0,/,"rest expiry cue is wired to the expiry edge");
  assert.doesNotMatch(setTimerSource,/new Audio|AudioContext|\.play\(/,
    "cues stay vibration plus opt-in speech; no audio playback takes over the phone");
});

const fixture=()=>`<!doctype html><html data-program="cobalt"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css.replaceAll("</style","<\\/style")}</style>
<body class="cga-takeover"><header class="top">CGA</header><nav class="tabs" aria-label="Training log"><a href="#workouts">Workouts</a><a href="#trainer">Coach</a></nav>
<main class="shell"><div id="view"><div class="workout-layout">
<section class="panel workout-panel cga-rest-active"><div id="cga-work-bar" class="cga-work-bar"><div class="cga-work-row"><button type="button">Whole workout</button><strong>CGA Athletics</strong><button type="button" data-cga-settings aria-label="Workout settings">⚙</button></div></div>
<section class="exercise"><div class="set-card up-next" data-effort-limit="5">
<div class="cga-active-exercise-title">Barbell back squat</div>
<div class="set-target"><strong>Set 2 of 3</strong></div>
<p class="set-prescription">Target · 10 reps · Rest 2–3 min</p>
<div class="log-row">${loadField}${repsField}${rpeField}
<button type="button" class="button set-done complete-set">COMPLETE SET</button></div>
<details class="technique"><summary>Technique &amp; coaching</summary><p>Chest tall.</p></details>
</div><p class="cga-next-line"><span>Next</span><strong>Romanian deadlift · Set 1 of 3</strong></p></section>${dock}<button type="button" id="cga-finish-bottom" class="button cga-finish-bottom" data-cga-finish>FINISH WORKOUT</button></section>
</div></div></main><a class="pulse-pt-bubble" href="#trainer">Coach</a></body></html>`;

test("KI-01 Chromium: weight 187.5 and reps visible above the keyboard at 320/375/390/430",()=>{
  const browser=[process.env.CHROME_PATH,"google-chrome","chromium","chromium-browser"]
    .find(cmd=>cmd&&spawnSync(cmd,["--version"],{encoding:"utf8"}).status===0);
  assert.ok(browser,"Chrome/Chromium must be installed for the KI-01 keyboard gate");
  const dir=mkdtempSync(join(tmpdir(),"cga-ki01-"));
  try{
    // Keyboard heights match the #296 iPhone simulations, plus 375x667.
    const specs=[[320,568,253],[375,667,260],[390,844,336],[430,932,346]]
      .map(([width,height,keyboard])=>({width,height,keyboard,visible:height-keyboard,html:fixture()}));
    const source=`<!doctype html><meta charset=utf-8><pre id="result">PENDING</pre><script>
    const specs=${JSON.stringify(specs).replaceAll("<","\\u003c")};
    Promise.all(specs.map(spec=>new Promise(resolve=>{
      const frame=document.createElement("iframe");
      frame.style.cssText="display:block;border:0;width:"+spec.width+"px;height:"+spec.height+"px";
      frame.onload=()=>setTimeout(()=>{
        const d=frame.contentDocument,w=frame.contentWindow,errors=[];
        const rect=el=>el.getBoundingClientRect();
        const hit=el=>{const r=rect(el),top=d.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
          return !!top&&(top===el||el.contains(top));};
        const dockEl=d.querySelector(".workout-clock");
        d.querySelector(".cga-rest-controls").hidden=false;
        d.querySelector("#rest-label").textContent="Rest · Barbell back squat";
        d.querySelector("#timer").textContent="1:23";
        // Simulate the iPhone keyboard exactly as cgaDockViewport reports it.
        d.documentElement.style.setProperty("--cga-dock-viewport",spec.visible+"px");
        d.documentElement.style.setProperty("--cga-dock-keyboard-bottom",spec.keyboard+"px");
        d.body.classList.add("cga-dock-keyboard");
        const load=d.querySelector('[data-field="load"]'),reps=d.querySelector('[data-field="value"]');
        load.focus();load.scrollIntoView({block:"center",behavior:"instant"});
        if(d.activeElement!==load)errors.push("weight lost focus");
        if(load.value!=="187.5")errors.push("decimal weight changed: "+load.value);
        for(const [name,field] of [["weight",load],["reps",reps]]){
          const r=rect(field);
          if(field.scrollWidth>field.clientWidth+1)errors.push(name+" value clipped: "+field.scrollWidth+">"+field.clientWidth);
          if(r.height<44)errors.push(name+" under 44px tall: "+r.height);
          if(r.top<0||r.bottom>spec.visible+1)errors.push(name+" below keyboard line: "+r.top+".."+r.bottom+" > "+spec.visible);
          if(r.left<0||r.right>spec.width+1)errors.push(name+" off-screen horizontally");
          if(!hit(field))errors.push(name+" covered (elementFromPoint)");
        }
        const dr=rect(dockEl);
        if(w.getComputedStyle(dockEl).display==="none")errors.push("timer dock hidden while typing");
        if(dr.bottom>spec.visible+1||dr.top<0)errors.push("dock below keyboard line: "+dr.top+".."+dr.bottom);
        if(dr.height>120)errors.push("keyboard dock not slim: "+dr.height);
        if(!hit(d.querySelector("#timer")))errors.push("rest time covered while typing");
        if(!hit(d.querySelector("#workout-clock")))errors.push("workout time covered while typing");
        const coach=dockEl.querySelector(".cga-workout-coach");
        if(coach.getAttribute("href")!=="#trainer"||!hit(coach))errors.push("Coach nav not reachable while typing");
        const pause=dockEl.querySelector("[data-workout-pause]");
        if(!pause||rect(pause).height<44||!hit(pause))errors.push("workout Pause not reachable while typing");
        if(w.getComputedStyle(dockEl.querySelector(".cga-rest-controls")).display!=="none")
          errors.push("expanded rest controls should yield to entry");
        if(w.getComputedStyle(d.querySelector("#cga-finish-bottom")).display!=="none")
          errors.push("Finish should yield to entry");
        if(w.getComputedStyle(d.querySelector("nav.tabs")).display!=="none")
          errors.push("tab nav should stay out of the takeover");
        if(d.documentElement.scrollWidth>spec.width+1)errors.push("page horizontal overflow");
        // KI-02 scroll: the exercise scrolls under a stationary dock.
        const exercise=d.querySelector(".exercise"),dockTop=rect(dockEl).top;
        exercise.scrollTop=exercise.scrollHeight;
        if(Math.abs(rect(dockEl).top-dockTop)>1)errors.push("dock moved when the exercise scrolled");
        if(!hit(d.querySelector("#timer")))errors.push("rest time covered after scroll");
        resolve({spec:spec.width+"x"+spec.height+" kb"+spec.keyboard,errors});
      },30);
      frame.srcdoc=spec.html;document.body.appendChild(frame);
    }))).then(results=>{document.querySelector("#result").textContent="RESULT "+JSON.stringify(results);});
    </script>`;
    const file=join(dir,"fixture.html");writeFileSync(file,source);
    const run=spawnSync(browser,["--headless=new","--disable-gpu","--no-sandbox","--virtual-time-budget=20000","--dump-dom","file://"+file],
      {encoding:"utf8",timeout:120000,maxBuffer:64*1024*1024});
    const m=run.stdout.match(/RESULT (\[.*\])<\/pre>/s)??run.stdout.match(/RESULT (\[.*\])/s);
    assert.ok(m,"chromium produced no result: "+run.stdout.slice(-500)+" "+run.stderr.slice(-500));
    const results=JSON.parse(m[1].replaceAll("&quot;",'"'));
    assert.equal(results.length,4);
    for(const r of results)assert.deepEqual(r.errors,[],r.spec);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

// ---- KI-02 set timer: pause, background, navigation, cues ----------------
function setup(storage={}){
  const dom=new JSDOM(`<!doctype html><body><div class="set-card up-next" id="card"><div id="slot"></div>
    <input data-field="value"><input data-field="rpe"></div></body>`,
    {runScripts:"outside-only",url:"https://app.test/"});
  const {window}=dom;
  let now=1_000_000;
  window.Date.now=()=>now;
  window.setInterval=()=>0;
  for(const [k,v] of Object.entries(storage))window.localStorage.setItem(k,v);
  const spoken=[],vibrated=[];
  window.speechSynthesis={cancel(){},speak(u){spoken.push(u.text);}};
  window.SpeechSynthesisUtterance=function(text){this.text=text;};
  Object.defineProperty(window.navigator,"vibrate",{value:p=>{vibrated.push(p);return true;},configurable:true});
  window.escapeHTML=v=>String(v).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll('"',"&quot;");
  window.eval(setTimerSource.replace("cgaSetTimerEnsureTicking();\n","")+
    "\nwindow.T={cgaSetTimerHTML,cgaPaintSetTimer,cgaSetTimerLoad};");
  const T=window.T;
  const mount=(exercise,key="0-0:plank:0")=>{
    window.document.querySelector("#slot").innerHTML=T.cgaSetTimerHTML(exercise,key);
    return window.document.querySelector(".cga-set-timer");
  };
  const click=(box,action)=>box.querySelector(`[data-st="${action}"]`)
    .dispatchEvent(new window.MouseEvent("click",{bubbles:true}));
  return {window,T,mount,click,spoken,vibrated,advance:ms=>{now+=ms;},get now(){return now;}};
}

test("KI-02: pausing during the get-ready countdown preserves the remaining prep",()=>{
  const t=setup({"cga-voice-cues":"1"});
  const box=t.mount({unit:"sec",target:30,name:"Plank"});
  t.click(box,"start");
  t.advance(3000);t.T.cgaPaintSetTimer(box,t.now);
  assert.match(box.querySelector("output").textContent,/^Ready 2$/);
  t.click(box,"pause");
  t.advance(60000);t.T.cgaPaintSetTimer(box,t.now);
  assert.equal(box.querySelector('[data-st="start"]').textContent,"Resume");
  t.click(box,"start");
  t.advance(1000);t.T.cgaPaintSetTimer(box,t.now);
  assert.match(box.querySelector("output").textContent,/^Ready 1$/,
    "resume continues the prep where it paused, not a fresh five seconds");
  t.advance(1000);t.T.cgaPaintSetTimer(box,t.now); // prep ends; Go cue paints
  t.advance(10000);t.T.cgaPaintSetTimer(box,t.now);
  assert.equal(box.querySelector("output").textContent,"0:20");
  assert.equal(t.spoken.filter(s=>s==="Go").length,1,"Go cue fires once");
});

test("KI-02: Done during get-ready records nothing; the set has not started",()=>{
  const t=setup();
  const box=t.mount({unit:"sec",target:30,name:"Plank"});
  t.click(box,"start");
  t.advance(1000);
  t.click(box,"done");
  assert.equal(t.window.document.querySelector('[data-field="value"]').value,"",
    "no zero-second result is written before the work begins");
  t.advance(4000+5000);t.T.cgaPaintSetTimer(box,t.now);
  assert.equal(box.querySelector("output").textContent,"0:25");
});

test("KI-02: resume repeats no cue; background expiry cues exactly once",()=>{
  const t=setup({"cga-voice-cues":"1"});
  const box=t.mount({unit:"sec",target:30,name:"Plank"});
  box.querySelector("[data-st-prep]").checked=false;
  t.click(box,"start");
  t.advance(20500);t.T.cgaPaintSetTimer(box,t.now);
  assert.equal(t.spoken.filter(s=>s==="Ten seconds").length,1);
  t.click(box,"pause");
  t.advance(600000);t.T.cgaPaintSetTimer(box,t.now);
  assert.equal(box.querySelector("output").textContent,"0:10","pause freezes across a background gap");
  t.click(box,"start");t.T.cgaPaintSetTimer(box,t.now);
  assert.equal(t.spoken.filter(s=>s==="Ten seconds").length,1,"resume does not repeat the ten-second cue");
  assert.equal(t.spoken.filter(s=>s==="Go").length,1,"resume does not repeat Go");
  // Background past the end: one end cue and one vibration on return.
  t.advance(60000);t.T.cgaPaintSetTimer(box,t.now);
  t.T.cgaPaintSetTimer(box,t.now+1000);
  assert.equal(t.vibrated.length,1);
  assert.equal(t.spoken.filter(s=>/^Time\./.test(s)).length,1);
  assert.equal(t.window.document.querySelector('[data-field="value"]').value,"30");
});

test("KI-02: navigating away and back keeps the set timer on absolute time",()=>{
  const t=setup();
  let box=t.mount({unit:"sec",target:45,name:"Plank"});
  box.querySelector("[data-st-prep]").checked=false;
  t.click(box,"start");
  t.window.document.querySelector("#slot").innerHTML=""; // another tab renders
  t.advance(20000);
  box=t.mount({unit:"sec",target:45,name:"Plank"});
  t.T.cgaPaintSetTimer(box,t.now);
  assert.equal(box.querySelector("output").textContent,"0:25");
  assert.ok(box.classList.contains("running"));
  t.window.document.querySelector("#slot").innerHTML="";
  t.advance(30000); // expires while away
  box=t.mount({unit:"sec",target:45,name:"Plank"});
  t.T.cgaPaintSetTimer(box,t.now);
  assert.equal(t.window.document.querySelector('[data-field="value"]').value,"45");
  assert.equal(t.vibrated.length,1,"expiry cue fires once on return");
  box=t.mount({unit:"sec",target:45,name:"Plank"});
  t.T.cgaPaintSetTimer(box,t.now+5000);
  assert.equal(t.vibrated.length,1,"a finished timer never re-cues");
});

test("KI-02: rest clock pause freezes across background; expiry edge fires once",()=>{
  const rest=readFileSync(new URL("persistent-rest.js",web),"utf8");
  const ctx=vm.createContext({});vm.runInContext(rest+";globalThis.clock=cgaRestClock;",ctx);
  const C=ctx.clock,time=1_000_000;
  const timer=C.start("0-1:bench:2","0-1",90,time);
  const paused=C.mutate(timer,"pause",time+10000,"manual").timer;
  assert.equal(C.remaining(paused,time+900000),80000);
  const resumed=C.mutate(paused,"resume",time+900000,"manual").timer;
  assert.equal(C.tick(resumed,time+979999).expiredNow,false);
  const ended=C.tick(resumed,time+980000);
  assert.equal(ended.expiredNow,true);
  assert.equal(C.tick(ended.timer,time+990000).expiredNow,false,"no second expiry edge, no second cue");
});

test("KI-02 Chromium: paused rest stays visible in a modal at 375 and 430",()=>{
  const browser=[process.env.CHROME_PATH,"google-chrome","chromium","chromium-browser"]
    .find(cmd=>cmd&&spawnSync(cmd,["--version"],{encoding:"utf8"}).status===0);
  assert.ok(browser,"Chrome/Chromium must be installed for the KI-02 modal gate");
  const modalSlice=app.slice(app.indexOf("// ---- Shared modal component"),app.indexOf("function infoPanelHTML()"));
  const html=`<!doctype html><html data-program="cobalt"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css.replaceAll("</style","<\\/style")}</style>
<body class="cga-takeover"><main class="shell"><div id="view"><div class="workout-layout">
<section class="panel workout-panel cga-rest-active"><section class="exercise"><div class="set-card up-next">
<div class="cga-active-exercise-title">Split squat</div></div></section>${dock}</section>
</div></div></main>
<dialog class="cga-modal cga-settings-dialog" id="cga-settings-modal" aria-labelledby="cga-settings-title" aria-modal="true" tabindex="-1"><div class="cga-modal-shell"><div class="cga-modal-head"><h2 id="cga-settings-title">Workout settings</h2><button type="button" class="cga-modal-x" data-cga-settings-close data-cga-modal-close aria-label="Close workout settings"><span aria-hidden="true">✕</span></button></div><div class="cga-modal-body"><p>Settings body</p></div></div></dialog>
<script>
let openInfoTip=null;
const escapeHTML=s=>String(s).replaceAll("&","&amp;").replaceAll("<","&lt;");
${modalSlice.replaceAll("</script","<\\/script")}
window.__modal={cgaModalOpen,cgaModalClose,cgaPaintModalTimers};
</script></body></html>`;
  const dir=mkdtempSync(join(tmpdir(),"cga-ki02-modal-"));
  try{
    const specs=[[375,667],[430,932]].map(([width,height])=>({width,height,html}));
    const source=`<!doctype html><meta charset=utf-8><pre id="result">PENDING</pre><script>
    const specs=${JSON.stringify(specs).replaceAll("<","\\u003c")};
    Promise.all(specs.map(spec=>new Promise(resolve=>{
      const frame=document.createElement("iframe");
      frame.style.cssText="display:block;border:0;width:"+spec.width+"px;height:"+spec.height+"px";
      frame.onload=()=>setTimeout(()=>{
        const d=frame.contentDocument,errors=[];
        const rect=el=>el.getBoundingClientRect();
        const hit=el=>{const r=rect(el),top=d.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
          return !!top&&(top===el||el.contains(top));};
        d.querySelector("#rest-label").textContent="Rest paused · Split squat";
        d.querySelector("#timer").textContent="1:23";
        const dlg=d.querySelector("#cga-settings-modal");
        frame.contentWindow.__modal.cgaModalOpen(dlg,{onDismiss:()=>frame.contentWindow.__modal.cgaModalClose(dlg)});
        const chip=dlg.querySelector("[data-cga-modal-timer]");
        if(!chip||chip.hidden)errors.push("paused rest chip hidden in modal");
        else{
          if(chip.querySelector("[data-cga-modal-timer-label]").textContent!=="Rest paused")
            errors.push("chip label is not Rest paused");
          const time=chip.querySelector("[data-cga-modal-timer-time]");
          if(time.textContent!=="1:23")errors.push("chip time "+time.textContent+" != dock 1:23");
          if(!hit(time))errors.push("paused countdown covered in modal");
          const r=rect(chip);
          if(r.left<0||r.right>spec.width+1||r.top<0||r.bottom>spec.height+1)errors.push("chip off-screen");
        }
        const x=dlg.querySelector(".cga-modal-x");
        if(rect(x).width<44||rect(x).height<44||!hit(x))errors.push("modal X under 44px or covered");
        resolve({spec:spec.width+"x"+spec.height,errors});
      },30);
      frame.srcdoc=spec.html;document.body.appendChild(frame);
    }))).then(results=>{document.querySelector("#result").textContent="RESULT "+JSON.stringify(results);});
    </script>`;
    const file=join(dir,"fixture.html");writeFileSync(file,source);
    const run=spawnSync(browser,["--headless=new","--disable-gpu","--no-sandbox","--virtual-time-budget=20000","--dump-dom","file://"+file],
      {encoding:"utf8",timeout:120000,maxBuffer:64*1024*1024});
    const m=run.stdout.match(/RESULT (\[.*\])<\/pre>/s)??run.stdout.match(/RESULT (\[.*\])/s);
    assert.ok(m,"chromium produced no result: "+run.stdout.slice(-500)+" "+run.stderr.slice(-500));
    const results=JSON.parse(m[1].replaceAll("&quot;",'"'));
    assert.equal(results.length,2);
    for(const r of results)assert.deepEqual(r.errors,[],r.spec);
  }finally{rmSync(dir,{recursive:true,force:true});}
});

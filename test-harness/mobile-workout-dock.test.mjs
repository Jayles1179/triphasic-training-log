import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync,writeFileSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {spawnSync} from "node:child_process";
import vm from "node:vm";

const web=new URL("../production-source/web/",import.meta.url);
const css=readFileSync(new URL("style.css",web),"utf8");
const app=readFileSync(new URL("app.js",web),"utf8");
const photo=readFileSync(new URL("cga-photo-db-split-squat.webp",web)).toString("base64");
const context=vm.createContext({workoutPaused:()=>false,sessionStatus:()=>"In progress",elapsedText:()=>"2:15"});
vm.runInContext(app.slice(app.indexOf("function workoutClockHTML("),app.indexOf("function sessionStatus("))+";this.clock=workoutClockHTML;",context);
const dock=context.clock({workoutStartedAt:1});
const fixture=(active,program)=>`<!doctype html><html data-program="${program}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css.replaceAll("</style","<\\/style")}</style><body class="${active?"cga-takeover":""}"><main class="shell"><div id="view"><div class="workout-layout"><section class="panel workout-panel cga-rest-active" data-density="guided"><div id="cga-work-bar" class="cga-work-bar"><div class="cga-work-row"><button>Workout</button><strong>Today's set</strong><button>Finish</button></div></div>${dock}<section class="exercise"><div class="set-card up-next"><span class="cga-rest-next-label">Next set</span><div class="cga-active-exercise-title">Dumbbell split squat</div><div class="set-target"><strong>Set 1 of 2</strong></div><p class="set-prescription">8 reps per side</p><section class="cga-live-coach cga-live-maintain"><div class="cga-live-top"><span class="cga-live-badge">Maintain</span><span class="cga-live-state">Holding steady builds consistency.</span></div><p class="cga-live-weight"><small>Recommended weight</small><strong>155 lb</strong></p><p class="cga-live-chips"><span>8 reps</span></p></section><figure class="cga-photo-guide"><img class="cga-photo-image" width="960" height="640" src="data:image/webp;base64,${photo}"><figcaption>Keep both feet in place.</figcaption></figure><details class="technique"><summary>Technique &amp; coaching</summary></details><div class="cga-load-guidance"><strong>Suggested load</strong><span class="load-hint">Calibration: bodyweight (0 lb)</span></div><div class="log-row"><label>Weight<input type="number" placeholder="~0"></label><label>Reps per side<input type="number"></label><label class="cga-effort-field"><span class="field-label">How hard was that? <button class="info-tip-button">i</button></span><input type="number"></label><button class="button set-done complete-set">COMPLETE SET</button></div><button class="button cga-voice-button">Log by voice</button></div></section></section></div></div></main><a class="pulse-pt-bubble" href="#trainer">Coach</a></body></html>`;
const browser=["google-chrome","chromium","chromium-browser"].find(cmd=>spawnSync(cmd,["--version"],{encoding:"utf8"}).status===0);
test("real mobile browser: dock is separate from the exercise, with complete controls accessible",()=>{
  assert.ok(browser,"Chrome/Chromium must be installed for the mobile layout gate");
  const dir=mkdtempSync(join(tmpdir(),"cga-mobile-dock-"));
  try{
    const inputs=[[320,568,true,"megan"],[390,844,true,"megan"],[390,844,true,"triphasic"],[390,844,false,"megan"]];
    const specs=inputs.map(([width,height,active,program])=>({width,height,active,program,html:fixture(active,program)}));
    const source=`<!doctype html><meta charset=utf-8><pre id="result">PENDING</pre><script>
    const specs=${JSON.stringify(specs).replaceAll("<","\\u003c")};
    Promise.all(specs.map(spec=>new Promise(resolve=>{
      const frame=document.createElement("iframe");
      frame.style.cssText="display:block;border:0;width:"+spec.width+"px;height:"+spec.height+"px";
      frame.onload=()=>{
        const d=frame.contentDocument,w=frame.contentWindow;
        const dock=d.querySelector(".workout-clock"),coach=d.querySelector(".cga-workout-coach"),exercise=d.querySelector(".exercise"),button=d.querySelector(".complete-set");
        // Worst-case dock: quick rest actions and effort feedback are showing.
        d.querySelector(".rest-chips").hidden=false;
        d.querySelector("#stop-rest").hidden=false;
        d.querySelector("#cga-rest-tip").hidden=false;
        d.querySelector("[data-cga-rest-tip-text]").textContent="Relax your grip and get ready for your next set.";
        const feedback=d.querySelector(".last-set-effort");feedback.hidden=false;feedback.textContent="Last set: RPE 9";
        const rect=el=>el.getBoundingClientRect();
        const errors=[];
        const luminance=color=>{const rgb=color.match(/\\d+(?:\\.\\d+)?/g).slice(0,3).map(Number).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2]};
        const contrast=(a,b)=>{const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
        if(w.innerWidth!==spec.width)errors.push("wrong viewport");
        if(w.getComputedStyle(dock).position!=="static")errors.push("floating clock");
        if(w.getComputedStyle(d.querySelector(".pulse-pt-bubble")).display!=="none")errors.push("floating Coach");
        if(!dock.contains(coach)||rect(coach).width<44||rect(coach).height<44)errors.push("Coach not operable in dock");
        if(spec.active){
          // Compare actual computed text to every stop of the active card gradient.
          const card=d.querySelector(".set-card.up-next"),stops=w.getComputedStyle(card).backgroundImage.match(/rgb\\([^)]*\\)/g)||[];
          if(!stops.length)errors.push("missing dark card gradient");
          for(const selector of [".cga-active-exercise-title",".set-target strong",".set-prescription",".log-row label",".field-label",".info-tip-button","figcaption",".cga-rest-next-label"]){
            const color=w.getComputedStyle(card.querySelector(selector)).color;
            if(stops.some(bg=>contrast(color,bg)<4.5))errors.push("low contrast "+selector+" "+color);
          }
          const tipColor=w.getComputedStyle(d.querySelector("#cga-rest-tip summary")).color;
          const dockStyle=w.getComputedStyle(dock);
          const dockStops=dockStyle.backgroundImage.match(/rgb\\([^)]*\\)/g)||[dockStyle.backgroundColor];
          if(dockStops.some(bg=>contrast(tipColor,bg)<4.5))errors.push("rest tip contrast");
          if(w.getComputedStyle(exercise).overflowY!=="auto")errors.push("exercise does not independently scroll");
          if(rect(exercise).bottom>rect(dock).top+1||rect(dock).bottom>spec.height+1)errors.push("clock covers exercise or falls below viewport");
          if(rect(dock).bottom<spec.height-24)errors.push("dead space below dock");
          const preview=rect(d.querySelector(".cga-rest-next-label")),weight=rect(d.querySelector(".cga-live-weight strong"));
          if(preview.height===0||weight.bottom>rect(exercise).bottom+1||weight.top<rect(exercise).top-1)errors.push("next set/weight not visible during rest");
          if(rect(dock).height>spec.height*.4)errors.push("dock consumes too much viewport");
          button.scrollIntoView({block:"center",behavior:"instant"});
          const b=rect(button);
          if(b.top<rect(exercise).top-1||b.bottom>rect(exercise).bottom+1)errors.push("Complete Set cannot be revealed");
          if(!button.contains(d.elementFromPoint(b.left+b.width/2,b.top+b.height/2)))errors.push("Complete Set obstructed");
        }else{
          button.scrollIntoView({block:"center",behavior:"instant"});
          const b=rect(button);
          if(!button.contains(d.elementFromPoint(b.left+b.width/2,b.top+b.height/2)))errors.push("overview Complete Set obstructed");
        }
        resolve({width:spec.width,height:spec.height,active:spec.active,program:spec.program,errors});
      };
      frame.srcdoc=spec.html;document.body.append(frame);
    }))).then(result=>document.querySelector("#result").textContent=JSON.stringify(result));
    </script>`;
    const file=join(dir,"test.html");writeFileSync(file,source);
    const result=spawnSync(browser,["--headless","--no-sandbox","--disable-gpu","--disable-dev-shm-usage","--no-first-run","--virtual-time-budget=8000","--dump-dom","--user-data-dir="+join(dir,"profile"),"file://"+file],{encoding:"utf8",timeout:45000,maxBuffer:4*1024*1024});
    assert.equal(result.status,0,result.stderr?.slice(-1500));
    const raw=result.stdout.match(/<pre id="result">([^<]*)<\/pre>/)?.[1];
    assert.ok(raw&&raw!=="PENDING","browser did not complete fixture");
    const results=JSON.parse(raw);
    assert.equal(results.length,4);
    for(const r of results)assert.deepEqual(r.errors,[],JSON.stringify(r));
    console.log("MOBILE DOCK GEOMETRY PASS: 320×568 and 390×844 active/overview; bottom anchored with last-set feedback, next weight visible; Complete Set unobstructed; active dark-card text contrast >= 4.5:1 in both themes");
  }finally{rmSync(dir,{recursive:true,force:true});}
});

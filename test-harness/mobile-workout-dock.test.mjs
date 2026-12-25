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
context.circuitDisplay=()=>({main:"1:23",sub:"WORK · Round 1 of 3",expired:false});
vm.runInContext(app.slice(app.indexOf("function furnaceTimerHTML("),app.indexOf("function furnaceMovementsHTML("))+";this.circuit=furnaceTimerHTML;",context);
const circuitSession={furnaceCircuit:{format:"intervals",rounds:3,workSec:30,restSec:20,minutes:10}};
const runningCircuitDock=context.circuit(circuitSession,{circuitStartedAt:1});
const idleCircuitDock=context.circuit(circuitSession,{});
const circuitFixture=(running)=>`<!doctype html><html data-program="furnace"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css.replaceAll("</style","<\\/style")}</style><body class="cga-takeover cga-circuit"><main class="shell"><div id="view"><div class="workout-layout"><section class="panel workout-panel cga-focus"><div id="cga-work-bar" class="cga-work-bar"><div class="cga-work-row"><button>Workout</button><strong>Circuit</strong><button class="complete-set">Finish</button></div></div>${running?runningCircuitDock:idleCircuitDock}<div class="circuit-moves">${Array.from({length:8},(_,i)=>`<section class="exercise circuit-move"><h3>Movement ${i+1}</h3><p class="prescription"><strong>10 reps</strong></p></section>`).join("")}</div><p class="cga-next-line">Finish when complete</p></section></div></div></main></body></html>`;
const fixture=(active,program)=>`<!doctype html><html data-program="${program}"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css.replaceAll("</style","<\\/style")}</style><body class="${active?"cga-takeover":""}"><main class="shell"><div id="view"><div class="workout-layout"><section class="panel workout-panel cga-rest-active" data-density="guided"><div id="cga-work-bar" class="cga-work-bar"><div class="cga-work-row"><button>Workout</button><strong>Today's set</strong><button>Finish</button></div></div>${dock}<section class="exercise"><div class="set-card up-next"><span class="cga-rest-next-label">Next set</span><div class="cga-active-exercise-title">Dumbbell split squat</div><div class="set-target"><strong>Set 1 of 2</strong></div><p class="set-prescription">8 reps per side</p><section class="cga-live-coach cga-live-maintain"><div class="cga-live-top"><span class="cga-live-badge">Maintain</span><span class="cga-live-state">Holding steady builds consistency.</span></div><p class="cga-live-weight"><small>Recommended weight</small><strong>155 lb</strong></p><p class="cga-live-chips"><span>8 reps</span></p></section><figure class="cga-photo-guide"><img class="cga-photo-image" width="960" height="640" src="data:image/webp;base64,${photo}"><figcaption>Keep both feet in place.</figcaption></figure><details class="technique"><summary>Technique &amp; coaching</summary></details><div class="cga-load-guidance"><strong>Suggested load</strong><span class="load-hint">Calibration: bodyweight (0 lb)</span></div><div class="log-row"><label>Weight<input type="number" placeholder="~0"></label><label>Reps per side<input type="number"></label><label class="cga-effort-field"><span class="field-label">How hard was that? <button class="info-tip-button">i</button></span><input type="number"></label><button class="button set-done complete-set">COMPLETE SET</button></div><button class="button cga-voice-button">Log by voice</button></div></section></section></div></div></main><a class="pulse-pt-bubble" href="#trainer">Coach</a></body></html>`;
const browser=["google-chrome","chromium","chromium-browser"].find(cmd=>spawnSync(cmd,["--version"],{encoding:"utf8"}).status===0);
test("real mobile browser: dock is separate from the exercise, with complete controls accessible",()=>{
  assert.ok(browser,"Chrome/Chromium must be installed for the mobile layout gate");
  const dir=mkdtempSync(join(tmpdir(),"cga-mobile-dock-"));
  try{
    const inputs=[[320,568,true,"megan",undefined,false,true],[390,844,true,"megan",undefined,false,true],[390,844,true,"triphasic",undefined,false,true],[390,844,false,"megan"],[844,390,true,"triphasic"],[390,844,true,"triphasic",360],[320,568,true,"furnace",undefined,true,false],[320,568,true,"furnace",undefined,false,false],[844,390,true,"furnace",undefined,true,false],[844,390,true,"furnace",undefined,false,false]];
    const specs=inputs.map(([width,height,active,program,keyboardHeight,circuitStarted,moreCheck])=>({width,height,active,program,keyboardHeight:keyboardHeight??null,circuitStarted:!!circuitStarted,moreCheck:!!moreCheck,circuit:program==="furnace",html:program==="furnace"?circuitFixture(!!circuitStarted):fixture(active,program)}));
    const source=`<!doctype html><meta charset=utf-8><pre id="result">PENDING</pre><script>
    const specs=${JSON.stringify(specs).replaceAll("<","\\u003c")};
    Promise.all(specs.map(spec=>new Promise(resolve=>{
      const frame=document.createElement("iframe");
      frame.style.cssText="display:block;border:0;width:"+spec.width+"px;height:"+spec.height+"px";
      frame.onload=()=>{
        const d=frame.contentDocument,w=frame.contentWindow;
        const dock=d.querySelector(".workout-clock"),coach=d.querySelector(".cga-workout-coach"),exercise=d.querySelector(".exercise"),button=d.querySelector(".complete-set");
        // Actual compact rest action row is visible, with optional quick
        // shortcuts/effort available from More instead of consuming space.
        if(!spec.circuit){
          d.querySelector(".cga-rest-controls").hidden=false;
          d.querySelector(".rest-chips").hidden=false;
          d.querySelector("#stop-rest").hidden=false;
          d.querySelector("#cga-rest-tip").hidden=false;
          d.querySelector("[data-cga-rest-tip-text]").innerHTML='Relax <strong>your grip</strong> and get ready for your next set. <button type="button" class="cga-rest-tip-hide" data-cga-rest-tip-hide>Hide</button>';
          const feedback=d.querySelector(".last-set-effort");feedback.hidden=false;feedback.textContent="Last set: RPE 9";
        }
        if(spec.keyboardHeight){
          d.documentElement.style.setProperty("--cga-dock-viewport",spec.keyboardHeight+"px");
          d.documentElement.style.setProperty("--cga-dock-keyboard-bottom",(spec.height-spec.keyboardHeight)+"px");
          d.body.classList.add("cga-dock-keyboard");
          d.querySelector(".log-row input").focus();
        }
        d.documentElement.style.setProperty("--cga-dock-reserve",Math.ceil(dock.getBoundingClientRect().height)+20+"px");
        const rect=el=>el.getBoundingClientRect();
        const errors=[];
        const luminance=color=>{const rgb=color.match(/\\d+(?:\\.\\d+)?/g).slice(0,3).map(Number).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2]};
        const contrast=(a,b)=>{const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
        if(w.innerWidth!==spec.width)errors.push("wrong viewport");
        if(w.getComputedStyle(dock).position!==(spec.active?"static":"fixed"))errors.push("wrong dock position for focused/overview state");
        if(!spec.circuit&&w.getComputedStyle(d.querySelector(".pulse-pt-bubble")).display!=="none")errors.push("floating Coach");
        if(!dock.contains(coach)||rect(coach).width<44||rect(coach).height<44)errors.push("Coach not operable in dock");
        if(spec.circuit){
          const moveList=d.querySelector(".circuit-moves");
          if(d.querySelectorAll(".workout-clock").length!==1||d.querySelectorAll("#circuit-clock").length!==1)errors.push("duplicate circuit clock");
          if(rect(dock).bottom>spec.height+1||rect(dock).bottom<spec.height-24||rect(moveList).bottom>rect(dock).top+1)errors.push("circuit dock out of viewport or overlapped");
          const actions=dock.querySelector(".circuit-actions");
          if(actions&&w.getComputedStyle(actions).flexDirection!=="row")errors.push("Furnace circuit actions not horizontal");
          if(spec.circuitStarted){
            const pause=actions?.querySelector('[data-circuit-timer="pause"]'),reset=actions?.querySelector('[data-circuit-timer="reset"]');
            if(!pause||!reset)errors.push("running Furnace Pause/Reset controls missing");
            else{
              const pr=rect(pause),rr=rect(reset);
              if(Math.abs(pr.top-rr.top)>1||Math.abs(pr.height-rr.height)>1)errors.push("running Furnace Pause/Reset stacked vertically");
              if(pr.right>rr.left+1)errors.push("running Furnace controls not in one horizontal row");
            }
          }
          if(rect(dock).height>120)errors.push("Furnace dock too tall: "+Math.round(rect(dock).height));
          if(rect(dock).height>spec.height*.32)errors.push("Furnace dock consumes too much viewport: "+Math.round(rect(dock).height));
          for(const control of dock.querySelectorAll("button,a"))if(rect(control).width<44||rect(control).height<44)errors.push("small circuit control");
          const b=rect(button);if(!button.contains(d.elementFromPoint(b.left+b.width/2,b.top+b.height/2)))errors.push("Finish obstructed");
        }else if(spec.active){
          // Compare actual computed text to every stop of the active card gradient.
          const card=d.querySelector(".set-card.up-next"),stops=w.getComputedStyle(card).backgroundImage.match(/rgb\\([^)]*\\)/g)||[];
          if(!stops.length)errors.push("missing dark card gradient");
          for(const selector of [".cga-active-exercise-title",".set-target strong",".set-prescription",".log-row label",".field-label",".info-tip-button","figcaption",".cga-rest-next-label"]){
            const color=w.getComputedStyle(card.querySelector(selector)).color;
            if(stops.some(bg=>contrast(color,bg)<4.5))errors.push("low contrast "+selector+" "+color);
          }
          if(w.getComputedStyle(exercise).overflowY!=="auto")errors.push("exercise does not independently scroll");
          const visibleHeight=spec.keyboardHeight||spec.height;
          if(rect(exercise).bottom>rect(dock).top+1||rect(dock).bottom>visibleHeight+1)errors.push("clock covers exercise or falls below viewport");
          if(rect(dock).bottom<visibleHeight-24)errors.push("dead space below dock");
          for(const control of dock.querySelectorAll(".cga-rest-controls>button,.cga-dock-more>summary"))if(rect(control).width<44||rect(control).height<44||rect(control).right>rect(dock).right+1)errors.push("small or overflowing rest control");
          const preview=rect(d.querySelector(".cga-rest-next-label")),weight=rect(d.querySelector(".cga-live-weight strong"));
          if(!spec.keyboardHeight&&(preview.height===0||weight.bottom>rect(exercise).bottom+1||weight.top<rect(exercise).top-1))errors.push("next set/weight not visible during rest");
          if(rect(dock).height>visibleHeight*.4)errors.push("dock consumes too much viewport");
          const more=dock.querySelector(".cga-dock-more");more.open=true;
          const panel=more.querySelector(".cga-dock-more-panel");
          const panelBg=w.getComputedStyle(panel).backgroundColor;
          for(const chip of more.querySelectorAll(".rest-chip"))if(rect(chip).width<44||rect(chip).height<44)errors.push("small quick rest control");
          const close=more.querySelector("[data-cga-dock-more-close]");
          if(!close||rect(close).width<44||rect(close).height<44)errors.push("More close control missing or smaller than 44px");
          if(close&&(rect(close).top<0||rect(close).bottom>spec.height+1||rect(close).left<0||rect(close).right>spec.width+1))errors.push("More close control off-screen");
          const tip=d.querySelector("#cga-rest-tip");tip.open=true;
          for(const el of [more.querySelector("#cga-rest-tip summary"),more.querySelector("[data-cga-rest-tip-text]"),more.querySelector("[data-cga-rest-tip-text] strong"),more.querySelector(".cga-rest-tip-hide")]){
            if(!el){errors.push("missing rest tip contrast target");continue;}
            const color=w.getComputedStyle(el).color;
            if(contrast(color,panelBg)<4.5)errors.push("rest tip panel contrast "+color+" on "+panelBg);
          }
          if(spec.moreCheck){
            button.scrollIntoView({block:"center",behavior:"instant"});
            const b=rect(button);
            if(b.top<rect(exercise).top-1||b.bottom>rect(exercise).bottom+1)errors.push("Complete Set not revealable with More open");
            if(b.bottom>rect(dock).top+1)errors.push("Complete Set overlaps expanded More dock");
            if(!button.contains(d.elementFromPoint(b.left+b.width/2,b.top+b.height/2)))errors.push("Complete Set obstructed with More open");
            const rpeMore=d.querySelector(".cga-effort-field input");rpeMore.scrollIntoView({block:"center",behavior:"instant"});
            const rm=rpeMore.getBoundingClientRect();
            if(rm.width<1||rm.height<1||rm.top<rect(exercise).top-1||rm.bottom>rect(exercise).bottom+1||!rpeMore.contains(d.elementFromPoint(rm.left+rm.width/2,rm.top+rm.height/2)))errors.push("RPE control obstructed with More open");
            if(rect(dock).bottom>spec.height+1)errors.push("expanded More dock off-screen");
          }
          more.open=false;tip.open=false;
          button.scrollIntoView({block:"center",behavior:"instant"});
          const b=rect(button);
          if(b.top<rect(exercise).top-1||b.bottom>rect(exercise).bottom+1)errors.push("Complete Set cannot be revealed");
          if(!button.contains(d.elementFromPoint(b.left+b.width/2,b.top+b.height/2)))errors.push("Complete Set obstructed");
          const rpe=d.querySelector(".cga-effort-field input");rpe.scrollIntoView({block:"center",behavior:"instant"});
          const r=rpe.getBoundingClientRect();
          if(r.width<1||r.height<1||r.top<rect(exercise).top-1||r.bottom>rect(exercise).bottom+1||!rpe.contains(d.elementFromPoint(r.left+r.width/2,r.top+r.height/2)))errors.push("RPE control obstructed or unreachable");
        }else{
          button.scrollIntoView({block:"center",behavior:"instant"});
          const b=rect(button);
          if(!button.contains(d.elementFromPoint(b.left+b.width/2,b.top+b.height/2)))errors.push("overview Complete Set obstructed");
          const rpe=d.querySelector(".cga-effort-field input");rpe.scrollIntoView({block:"center",behavior:"instant"});
          const r=rpe.getBoundingClientRect();
          if(r.width<1||r.height<1||!rpe.contains(d.elementFromPoint(r.left+r.width/2,r.top+r.height/2)))errors.push("overview RPE control obstructed");
        }
        resolve({width:spec.width,height:spec.height,active:spec.active,program:spec.program,circuitStarted:spec.circuitStarted,moreCheck:spec.moreCheck,errors});
      };
      frame.srcdoc=spec.html;document.body.append(frame);
    }))).then(result=>document.querySelector("#result").textContent=JSON.stringify(result));
    </script>`;
    const file=join(dir,"test.html");writeFileSync(file,source);
    const result=spawnSync(browser,["--headless","--no-sandbox","--disable-gpu","--disable-dev-shm-usage","--no-first-run","--virtual-time-budget=8000","--dump-dom","--user-data-dir="+join(dir,"profile"),"file://"+file],{encoding:"utf8",timeout:45000,maxBuffer:16*1024*1024});
    assert.equal(result.status,0,result.stderr?.slice(-1500));
    const raw=result.stdout.match(/<pre id="result">([^<]*)<\/pre>/)?.[1];
    assert.ok(raw&&raw!=="PENDING","browser did not complete fixture");
    const results=JSON.parse(raw);
    assert.equal(results.length,10);
    for(const r of results)assert.deepEqual(r.errors,[],JSON.stringify(r));
    console.log("MOBILE DOCK GEOMETRY PASS: portrait/landscape, simulated reduced keyboard viewport, Furnace idle + running single bottom clock, 44px controls, More close control and open-panel Complete Set/RPE reachability, light/dark rest tip contrast >= 4.5:1, active text contrast >= 4.5:1");
  }finally{rmSync(dir,{recursive:true,force:true});}
});

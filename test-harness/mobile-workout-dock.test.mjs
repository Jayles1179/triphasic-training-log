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
const fixture=(active,program)=>`<!doctype html><html data-program="${program}"${program==="megan"?' data-theme="graphite-dark"':''}><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css.replaceAll("</style","<\\/style")}</style><body class="${active?"cga-takeover":""}"><main class="shell"><div id="view"><div class="workout-layout"><section class="panel workout-panel cga-rest-active" data-density="guided"><div id="cga-work-bar" class="cga-work-bar"><div class="cga-work-row"><button>Workout</button><strong>Today's set</strong><button>Finish</button></div></div>${dock}<section class="exercise"><div class="set-card up-next"><span class="cga-rest-next-label">Next set</span><div class="cga-active-exercise-title">Dumbbell split squat</div><div class="set-target"><strong>Set 1 of 2</strong></div><p class="set-prescription">8 reps per side</p><section class="cga-live-coach cga-live-maintain"><div class="cga-live-top"><span class="cga-live-badge">Maintain</span><span class="cga-live-state">Holding steady builds consistency.</span></div><p class="cga-live-weight"><small>Recommended weight</small><strong>155 lb</strong></p><p class="cga-live-chips"><span>8 reps</span></p></section><figure class="cga-photo-guide"><img class="cga-photo-image" width="960" height="640" src="data:image/webp;base64,${photo}"><figcaption>Keep both feet in place.</figcaption></figure><details class="technique"><summary>Technique &amp; coaching</summary></details><div class="cga-load-guidance"><strong>Suggested load</strong><span class="load-hint">Calibration: bodyweight (0 lb)</span></div><div class="log-row"><label>Weight<input type="number" placeholder="~0"></label><label>Reps per side<input type="number"></label><label class="cga-effort-field"><span class="field-label">How hard was that? <button class="info-tip-button">i</button></span><input type="number"></label><button class="button set-done complete-set">COMPLETE SET</button></div><button class="button cga-voice-button">Log by voice</button></div></section></section></div></div></main><a class="pulse-pt-bubble" href="#trainer">Coach</a></body></html>`;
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
          if(spec.keyboardHeight){
            // Founder keyboard finding: expanded controls yield to entry;
            // slim live strip (Workout + Rest + Coach) stays visible.
            if(w.getComputedStyle(dock.querySelector(".cga-rest-controls")).display!=="none")errors.push("keyboard: rest controls still expanded");
            if(rect(dock).height>120)errors.push("keyboard: dock not slim "+Math.round(rect(dock).height));
            if(rect(dock.querySelector("#timer")).height===0)errors.push("keyboard: rest time hidden");
          } else for(const control of dock.querySelectorAll(".cga-rest-controls>button,.cga-dock-more>summary"))if(rect(control).width<44||rect(control).height<44||rect(control).right>rect(dock).right+1)errors.push("small or overflowing rest control");
          const preview=rect(d.querySelector(".cga-rest-next-label")),weight=rect(d.querySelector(".cga-live-weight strong"));
          if(!spec.keyboardHeight&&(preview.height===0||weight.bottom>rect(exercise).bottom+1||weight.top<rect(exercise).top-1))errors.push("next set/weight not visible during rest");
          if(rect(dock).height>visibleHeight*.4)errors.push("dock consumes too much viewport");
          const more=dock.querySelector(".cga-dock-more");if(!spec.keyboardHeight)more.open=true;
          const panel=more.querySelector(".cga-dock-more-panel");
          const panelBg=w.getComputedStyle(panel).backgroundColor;
          for(const chip of spec.keyboardHeight?[]:more.querySelectorAll(".rest-chip"))if(rect(chip).width<44||rect(chip).height<44)errors.push("small quick rest control");
          const close=more.querySelector("[data-cga-dock-more-close]");
          if(!spec.keyboardHeight&&(!close||rect(close).width<44||rect(close).height<44))errors.push("More close control missing or smaller than 44px");
          if(!spec.keyboardHeight&&close&&(rect(close).top<0||rect(close).bottom>spec.height+1||rect(close).left<0||rect(close).right>spec.width+1))errors.push("More close control off-screen");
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

// Claude FAIL on 67f0d469: RPE tip / Workout settings covered the dock
// timer digits completely (0% visible at all three sizes). The shared
// .cga-modal head now carries a compact read-only countdown mirror painted
// by the existing tickers. This gate opens each panel type over a running
// rest / timed set / FURNACE circuit in real Chromium and proves the time
// is actually visible (elementFromPoint), live-updates, and that the X,
// focus and idle (no-timer) behaviour are unchanged.
const modalSlice=app.slice(app.indexOf("// ---- Shared modal component"),app.indexOf("function infoPanelHTML()"));
const modalFixture=(kind)=>`<!doctype html><html data-program="triphasic"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css.replaceAll("</style","<\\/style")}</style><body class="cga-takeover"><main class="shell"><div id="view"><div class="workout-layout"><section class="panel workout-panel cga-rest-active"><div id="cga-work-bar" class="cga-work-bar"><div class="cga-work-row"><button>Workout</button><strong>Today's set</strong><button data-cga-settings aria-label="Workout settings">⚙</button><button>Finish</button></div></div>${kind==="circuit"?runningCircuitDock:dock}<section class="exercise"><div class="set-card up-next"><div class="cga-active-exercise-title">Split squat</div>${kind==="set"?`<div class="cga-set-timer running" data-set-timer="k"><output>0:42</output><button data-st="start" hidden>Start</button></div>`:""}<details class="cga-set-coach"><summary><span>Ask CGA Coach</span><small>Help with this set</small></summary><button type="button" class="cga-coach-x" data-cga-coach-close aria-label="Close CGA Coach help">✕</button><div class="cga-coach-body"><p>Coach help</p></div></details><button class="info-tip-button" data-info-tip="rpe">i</button></div></section></section></div></div></main>
<dialog class="cga-modal cga-settings-dialog" id="cga-settings-modal" aria-labelledby="cga-settings-title" aria-modal="true" tabindex="-1"><div class="cga-modal-shell"><div class="cga-modal-head"><h2 id="cga-settings-title">Workout settings</h2><button type="button" class="cga-modal-x" data-cga-settings-close data-cga-modal-close aria-label="Close workout settings"><span aria-hidden="true">✕</span></button></div><div class="cga-modal-body"><p>Settings body</p></div><div class="cga-modal-foot"><button type="button" class="button" data-cga-settings-close data-cga-modal-close>Close settings</button></div></div></dialog>
<dialog class="demo-player cga-modal" id="demo-player" aria-labelledby="demo-player-title" aria-modal="true" tabindex="-1"><div class="cga-modal-shell"><div class="cga-modal-head demo-player-head"><h2 id="demo-player-title">Split squat demonstration</h2><button type="button" class="cga-modal-x demo-player-close" data-demo-close data-cga-modal-close aria-label="Close the demo"><span aria-hidden="true">✕</span></button></div><div class="cga-modal-body demo-player-body"><p>Demo</p></div><div class="cga-modal-foot"><button type="button" class="button primary cga-modal-gotit" data-demo-close data-cga-modal-close>Got it</button></div></div></dialog>
<script>
const infoTips={rpe:{title:"What is RPE?",body:"<p>Effort scale.</p>"}};
let openInfoTip=null;
const escapeHTML=s=>String(s).replaceAll("&","&amp;").replaceAll("<","&lt;");
${modalSlice.replaceAll("</script","<\\/script")}
window.__modal={cgaModalOpen,cgaModalClose,cgaOpenInfoTip,cgaCloseInfoTip,cgaPaintModalTimers,cgaModalTimerChip};
</script></body></html>`;
test("real mobile browser: modal header countdown actually visible over RPE tip, settings, demo and Coach at 3 sizes",()=>{
  assert.ok(app.includes("summary.appendChild(cgaModalTimerChip())"),"Coach sheet summary must carry the countdown chip");
  assert.ok(!/cga-modal-timer[^}]*setInterval/.test(app)&&app.includes("cgaEnsureModalTimer(dialog)"),"chip is painted by existing tickers, no new interval");
  const browserCmd=[process.env.CHROME_PATH,"google-chrome","chromium","chromium-browser"].find(cmd=>cmd&&spawnSync(cmd,["--version"],{encoding:"utf8"}).status===0);
  assert.ok(browserCmd,"Chrome/Chromium must be installed for the modal timer gate");
  const dir=mkdtempSync(join(tmpdir(),"cga-modal-timer-"));
  try{
    const specs=[];
    for(const [width,height] of [[320,568],[390,844],[844,390]])
      for(const kind of ["rest","set","circuit","idle"])
        specs.push({width,height,kind,html:modalFixture(kind==="idle"?"rest":kind)});
    const source=`<!doctype html><meta charset=utf-8><pre id="result">PENDING</pre><script>
    const specs=${JSON.stringify(specs).replaceAll("<","\\u003c")};
    Promise.all(specs.map(spec=>new Promise(resolve=>{
      const frame=document.createElement("iframe");
      frame.style.cssText="display:block;border:0;width:"+spec.width+"px;height:"+spec.height+"px";
      frame.onload=()=>setTimeout(()=>{
        const d=frame.contentDocument,w=frame.contentWindow,M=w.__modal,errors=[];
        const rect=el=>el.getBoundingClientRect();
        const hit=el=>{const r=rect(el);const top=d.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return !!top&&(top===el||el.contains(top));};
        // Seed the dock exactly as the existing tickers paint it.
        if(spec.kind==="rest"){d.querySelector("#rest-label").textContent="Rest · Split squat";d.querySelector("#timer").textContent="1:23";}
        if(spec.kind==="set"){d.querySelector("#rest-label").textContent="Set timer";d.querySelector("#timer").textContent="0:42";}
        if(spec.kind==="idle"){d.querySelector("#rest-label").textContent="Rest timer";d.querySelector("#timer").textContent="0:00";}
        const expectTime=spec.kind==="rest"?"1:23":spec.kind==="set"?"0:42":spec.kind==="circuit"?"1:23":null;
        const checkChip=(where,chip)=>{
          if(!chip){errors.push(where+": no countdown chip");return;}
          if(chip.getAttribute("aria-hidden")!=="true")errors.push(where+": chip not aria-hidden");
          if(chip.tabIndex>=0)errors.push(where+": chip is focusable");
          if(!expectTime){if(!chip.hidden||rect(chip).width!==0)errors.push(where+": chip visible with no timer active");return;}
          if(chip.hidden)errors.push(where+": chip hidden while timer active");
          const time=chip.querySelector("[data-cga-modal-timer-time]");
          if(time.textContent!==expectTime)errors.push(where+": chip time "+time.textContent+" != dock "+expectTime);
          if(!hit(time))errors.push(where+": countdown digits covered (elementFromPoint)");
          const r=rect(chip);
          if(r.left<0||r.right>spec.width+1||r.top<0||r.bottom>spec.height+1)errors.push(where+": chip off-screen");
        };
        const panels=[];
        if(spec.kind!=="circuit"){
          M.cgaOpenInfoTip("rpe",d.querySelector("[data-info-tip]"));
          panels.push(["RPE tip",d.querySelector("#cga-info-modal")]);
        }
        for(const [where,dlg] of panels){
          checkChip(where,dlg.querySelector("[data-cga-modal-timer]"));
          const x=dlg.querySelector(".cga-modal-x");
          if(rect(x).width<44||rect(x).height<44||!hit(x))errors.push(where+": X under 44px or covered");
          // Live update through the existing paint path (dock text + paint).
          if(expectTime&&spec.kind==="rest"){d.querySelector("#timer").textContent="1:22";M.cgaPaintModalTimers();
            if(dlg.querySelector("[data-cga-modal-timer-time]").textContent!=="1:22")errors.push(where+": chip did not live-update");
            d.querySelector("#timer").textContent="1:23";M.cgaPaintModalTimers();}
          M.cgaCloseInfoTip();
          if(d.activeElement!==d.querySelector("[data-info-tip]"))errors.push(where+": focus not returned to trigger");
        }
        for(const [where,sel] of [["Workout settings","#cga-settings-modal"],["Demo","#demo-player"]]){
          const dlg=d.querySelector(sel);
          M.cgaModalOpen(dlg,{onDismiss:()=>M.cgaModalClose(dlg)});
          checkChip(where,dlg.querySelector("[data-cga-modal-timer]"));
          const x=dlg.querySelector(".cga-modal-x");
          if(rect(x).width<44||rect(x).height<44||!hit(x))errors.push(where+": X under 44px or covered");
          if(!dlg.contains(d.activeElement))errors.push(where+": focus not inside modal");
          M.cgaModalClose(dlg);
        }
        // Coach sheet summary chip (same insertion the click handler makes).
        const summary=d.querySelector(".cga-set-coach>summary");
        summary.appendChild(M.cgaModalTimerChip());M.cgaPaintModalTimers();
        d.body.classList.add("cga-coach-sheet");d.querySelector(".cga-set-coach").open=true;
        checkChip("Coach",summary.querySelector("[data-cga-modal-timer]"));
        resolve({width:spec.width,height:spec.height,kind:spec.kind,errors});
      },30);
      frame.srcdoc=spec.html;document.body.append(frame);
    }))).then(result=>document.querySelector("#result").textContent=JSON.stringify(result));
    </script>`;
    const file=join(dir,"test.html");writeFileSync(file,source);
    const result=spawnSync(browserCmd,["--headless","--no-sandbox","--disable-gpu","--disable-dev-shm-usage","--no-first-run","--virtual-time-budget=15000","--dump-dom","--user-data-dir="+join(dir,"profile"),"file://"+file],{encoding:"utf8",timeout:60000,maxBuffer:16*1024*1024});
    assert.equal(result.status,0,result.stderr?.slice(-1500));
    const raw=result.stdout.match(/<pre id="result">([^<]*)<\/pre>/)?.[1];
    assert.ok(raw&&raw!=="PENDING","browser did not complete modal timer fixture");
    const results=JSON.parse(raw);
    assert.equal(results.length,12);
    for(const r of results)assert.deepEqual(r.errors,[],JSON.stringify(r));
    console.log("MODAL TIMER VISIBILITY PASS: RPE tip/settings/demo/Coach countdown elementFromPoint-visible at 320x568, 390x844, 844x390 for rest, timed set and FURNACE circuit; live update, X>=44, focus return, idle hidden");
  }finally{rmSync(dir,{recursive:true,force:true});}
});

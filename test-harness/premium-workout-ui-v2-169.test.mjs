// Premium workout UI v2 (Refs #169): Claude review 8111995664 five
// corrections, verified in real Chromium at 320x568 / 390x844 /
// 430x932 / 844x390 for a dark program and TONE (megan, graphite-dark + Iron Blue).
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
const videos=readFileSync(new URL("exercise-videos.js",web),"utf8");
const photo=readFileSync(new URL("cga-photo-db-split-squat.webp",web)).toString("base64");

// Real dock + picker markup from app.js, not a hand copy.
const ctx=vm.createContext({workoutPaused:()=>false,sessionStatus:()=>"In progress",elapsedText:()=>"12:34",
  validNumber:v=>v!==""&&v!=null&&Number.isFinite(Number(v)),
  escapeHTML:s=>String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll('"',"&quot;")});
vm.runInContext(app.slice(app.indexOf("function workoutClockHTML("),app.indexOf("function sessionStatus("))+";this.clock=workoutClockHTML;",ctx);
vm.runInContext(app.slice(app.indexOf("function rpeVisual("),app.indexOf("function paintRpeHint("))+";this.picker=cgaRpePickerHTML;this.plain=cgaRpePlainText;",ctx);
const dock=ctx.clock({workoutStartedAt:1});
const pickerBlank=ctx.picker({cap:5},0,"");
const pickerAbove=ctx.picker({cap:5},0,6);

test("correction 1+5 unit: Workout label, -30/+30, Stop rest vs Ready, honest effort text",()=>{
  assert.match(dock,/<span>Workout<\/span>/);
  assert.match(dock,/data-rest-delta="-30000"[^>]*>−30</);
  assert.match(dock,/data-rest-delta="30000"[^>]*>\+30</);
  assert.match(dock,/data-rest-stop>Stop rest</);
  assert.match(dock,/data-rest-ready hidden>Ready</);
  assert.match(pickerBlank,/Your effort limit: RPE ≤ 5/);
  assert.doesNotMatch(pickerBlank,/Safe|On target/);
  assert.equal((pickerBlank.match(/aria-pressed="true"/g)??[]).length,0,"blank until tap");
  assert.equal((pickerBlank.match(/data-cga-rpe=/g)??[]).length,10,"1-10 complete");
  assert.match(pickerAbove,/data-above-limit="true"/);
  assert.match(pickerAbove,/above your effort limit of RPE 5\. Logged honestly/);
  assert.doesNotMatch(pickerAbove,/On target|Safe/);
  assert.match(ctx.plain(7.5,7),/above your effort limit of RPE 7/,"half points honest");
  assert.match(app,/data-cga-live-timer/,"technique/demo panels carry live chip");
  assert.doesNotMatch(app,/Help with this set<\/small>\$\{cgaLiveTimerChipHTML/,"Coach summary must not duplicate the open-handler chip");
  assert.match(videos,/cgaLiveTimerChipHTML/,"demo panel carries live chip");
  assert.doesNotMatch(app+videos,/#111 badge|>#111</);
  assert.match(app,/FINISH WORKOUT/,"bold bottom finish");
  assert.doesNotMatch(app,/End or pause this workout/,"no intermediate chooser");
  assert.match(app,/Workout summary/,"one tap to summary");
  assert.doesNotMatch(app,/setAttribute\("data-cga-menu-finish"/,"bottom Finish has one handler attribute");
  assert.match(app,/Workout not saved on this device yet/,"honest save-failure retry");
  assert.match(css,/\.workout-panel>:not\(\.workout-clock\)[^}]*:not\(#cga-finish-bottom\)/,"bottom Finish visible in takeover");
});

test("correction 5 unit: -30s adjust clamps at zero, never negative",()=>{
  const rest=readFileSync(new URL("persistent-rest.js",web),"utf8");
  const c=vm.createContext({}); vm.runInContext(rest+";globalThis.clock=cgaRestClock;",c);
  const clock=c.clock;
  assert.ok(clock,"persistent rest clock exported");
  const t0=clock.start("0-1:bench:0","0-1",20,1000000);
  const t1=clock.mutate(t0,"adjust",1000000,-30000).timer;
  const left=clock.remaining(t1,1000000);
  assert.ok(left>=0&&left<=1000,"-30 from 20s clamps at the floor, never below zero: "+left);
});

test("Claude FAIL d16b526b: summary Duration uses running elapsed, never dash",()=>{
  const c=vm.createContext({dashSessionSummary:()=>null,sessionAvgRpe:()=>null,
    validNumber:v=>v!=null&&Number.isFinite(Number(v)),
    elapsedText:r=>r.workoutStartedAt?"12:34":"0:00",
    clockText:sec=>Math.floor(sec/60)+":"+String(sec%60).padStart(2,"0"),
    circuitElapsedMs:r=>(r.circuitElapsedMs??0)+(r.circuitStartedAt?425000:0),dashLb:v=>String(v)});
  vm.runInContext(app.slice(app.indexOf("function cgaEndSummaryMetrics("),app.indexOf("function cgaPaintEndFlow("))+";this.metrics=cgaEndSummaryMetrics;",c);
  assert.equal(c.metrics({sets:{},workoutStartedAt:Date.now()-754000}).metrics[0].join("|"),"Duration|12:34|blue","running workout");
  assert.equal(c.metrics({sets:{},circuitStartedAt:Date.now()-425000}).metrics[0].join("|"),"Duration|7:05|blue","running circuit");
  assert.equal(c.metrics({sets:{}}).metrics[0][1],"—","not started stays dash");
  assert.match(css,/html\[data-program="megan"\]\{--cga-accent:#269FD9/,"TONE Iron Blue accent rule");
  assert.ok(!css.includes("color:#2E2235"),"legacy light TONE ink removed");
  assert.match(css,/#FBBF24/,"above-limit amber kept");
});

const fixture=(program,weight)=>`<!doctype html><html data-program="${program}"${program==="megan"?' data-theme="graphite-dark"':''}><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css.replaceAll("</style","<\\/style")}</style>
<body class="cga-takeover"><main class="shell"><div id="view"><div class="workout-layout">
<section class="panel workout-panel cga-rest-active"><div id="cga-work-bar" class="cga-work-bar"><div class="cga-work-row"><button>Whole workout</button><strong>CGA Athletics</strong><button data-cga-settings aria-label="Workout settings">⚙</button></div></div>
<section class="exercise"><div class="set-card up-next" data-effort-limit="5">
<div class="cga-active-exercise-title">Barbell back squat</div>
<div class="set-target"><strong>Set 2 of 3</strong><span class="set-kind">Weighted exercise</span></div>
<p class="set-prescription">Target · 10 reps · Rest 2–3 min</p>
<figure class="cga-photo-guide"><img class="cga-photo-image" width="960" height="640" src="data:image/webp;base64,${photo}"><figcaption>Feet planted.</figcaption></figure>
<details class="inline-demo inline-demo--photoreal"><summary><img class="inline-demo-poster inline-demo-poster--photoreal" src="data:image/webp;base64,${photo}" alt=""><span class="inline-demo-label">View demonstration</span><span class="cga-demo-origin">Original CGA video</span></summary></details>
<div class="log-row"><label>Weight<input data-field="load" type="number" value="${weight}"></label>
<label>Reps<input data-field="value" type="number" value="10"></label>
<label class="cga-effort-field"><span class="field-label"><span class="cga-effort-guided">How hard did that feel? (RPE 1–10)</span></span><input data-field="rpe" type="number" value="6"><span class="rpe-strip" data-rpe-zone="above" aria-hidden="true">${"<i class=\"on\"></i>".repeat(6)}${"<i></i>".repeat(4)}</span><span class="rpe-caption">≈ 4 reps left</span></label>
<button type="button" class="button set-done complete-set">COMPLETE SET</button></div>
${pickerAbove}
<details class="technique"><summary>Technique &amp; coaching <output class="cga-modal-timer cga-live-timer" data-cga-live-timer aria-hidden="true" hidden><span data-cga-modal-timer-label></span><strong data-cga-modal-timer-time></strong></output></summary><p>Chest tall, knees track over toes.</p><small class="set-status">Draft saved</small></details>
<button type="button" class="cga-skip-set">Couldn't do this set? Skip it</button>
</div><p class="cga-next-line"><span>Next</span><strong>Romanian deadlift · Set 1 of 3</strong></p></section>${dock}<button type="button" id="cga-finish-bottom" class="button cga-finish-bottom" data-cga-finish>FINISH WORKOUT</button></section></div></div></main>
<a class="pulse-pt-bubble" href="#trainer">Coach</a></body></html>`;

test("real Chromium: weights fit, demos contain, AA contrast, honest RPE, dock controls",()=>{
  const browser=[process.env.CHROME_PATH,"google-chrome","chromium","chromium-browser"]
    .find(cmd=>cmd&&spawnSync(cmd,["--version"],{encoding:"utf8"}).status===0);
  assert.ok(browser,"Chrome/Chromium must be installed for the v2 layout gate");
  const dir=mkdtempSync(join(tmpdir(),"cga-ui-v2-"));
  try{
    const specs=[];
    for(const [width,height] of [[320,568],[390,844],[430,932],[844,390]])
      for(const program of ["cobalt","megan"])
        for(const weight of ["187.5","1002.5"])
          specs.push({width,height,program,weight,keyboard:true,html:fixture(program,weight)});
    const source=`<!doctype html><meta charset=utf-8><pre id="result">PENDING</pre><script>
    const specs=${JSON.stringify(specs).replaceAll("<","\\u003c")};
    Promise.all(specs.map(spec=>new Promise(resolve=>{
      const frame=document.createElement("iframe");
      frame.style.cssText="display:block;border:0;width:"+spec.width+"px;height:"+spec.height+"px";
      frame.onload=()=>setTimeout(()=>{
        const d=frame.contentDocument,w=frame.contentWindow,errors=[];
        const cs=el=>w.getComputedStyle(el);
        const lum=c=>{const rgb=c.match(/\\d+(?:\\.\\d+)?/g).slice(0,3).map(Number).map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return .2126*rgb[0]+.7152*rgb[1]+.0722*rgb[2]};
        const cr=(a,b)=>{const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
        const bgOf=el=>{let n=el;while(n){const b=cs(n).backgroundColor;if(b&&!/rgba\\(0, 0, 0, 0\\)|transparent/.test(b))return b;n=n.parentElement}return "rgb(255,255,255)"};
        const checkText=(name,el,min=4.5)=>{if(!el){errors.push(name+" missing");return}const r=cr(cs(el).color,bgOf(el));if(r<min)errors.push(name+" contrast "+r.toFixed(2)+" < "+min)};
        // Correction 3: the actual weight value fits its input.
        const load=d.querySelector('[data-field="load"]');
        if(load.scrollWidth>load.clientWidth+1)errors.push("weight "+spec.weight+" clipped: scroll "+load.scrollWidth+" > client "+load.clientWidth);
        if(d.documentElement.scrollWidth>spec.width+1)errors.push("page horizontal overflow "+d.documentElement.scrollWidth);
        // Correction 4: contain, never cover.
        for(const sel of [".cga-photo-image",".inline-demo-poster--photoreal"]){
          const img=d.querySelector(sel);
          if(cs(img).objectFit!=="contain")errors.push(sel+" object-fit "+cs(img).objectFit);
        }
        // Correction 2: AA text on dock, card, Coach, prescription, timer.
        checkText("exercise title",d.querySelector(".cga-active-exercise-title"),3);
        checkText("prescription",d.querySelector(".set-prescription"));
        checkText("complete set",d.querySelector(".complete-set"));
        checkText("coach bubble",d.querySelector(".pulse-pt-bubble"));
        checkText("rpe plain above limit",d.querySelector(".cga-rpe-plain"));
        checkText("effort question label",d.querySelector(".cga-effort-guided"));
        checkText("rpe caption",d.querySelector(".rpe-caption"));
        checkText("technique summary",d.querySelector(".technique summary"));
        checkText("technique cue",d.querySelector(".technique p"));
        checkText("demo label",d.querySelector(".inline-demo-label"));
        checkText("draft status",d.querySelector(".set-status"));
        const controls=d.querySelector(".cga-rest-controls");controls.hidden=false;
        d.querySelector("#stop-rest").hidden=false;
        d.querySelector("#rest-label").textContent="Rest · Barbell back squat · Set 2";
        d.querySelector("#timer").textContent="1:54";
        checkText("dock timer digits",d.querySelector("#timer"),3);
        checkText("dock rest label",d.querySelector("#rest-label"));
        checkText("ready button",d.querySelector("#stop-rest"));
        checkText("stop rest button",d.querySelector("[data-rest-stop]"));
        // Correction 1: dock present with Workout label + live rest time.
        if(!/Workout/.test(d.querySelector(".workout-clock").textContent))errors.push("dock missing Workout label");
        for(const sel of ["[data-rest-delta='-30000']","[data-rest-stop]","#stop-rest"]){
          const b=d.querySelector(sel),r=b.getBoundingClientRect();
          if(r.height<44)errors.push(sel+" under 44px tall: "+r.height);
        }
        // Correction 5: 2 rows of 5, above-limit selected is not green.
        const choices=[...d.querySelectorAll(".cga-rpe-choice")];
        if(choices.length!==10)errors.push("rpe choices "+choices.length);
        const tops=choices.map(b=>b.getBoundingClientRect().top).sort((a,b)=>a-b);const rows=tops.filter((t,i)=>i===0||t-tops[i-1]>4);
        if(rows.length!==2)errors.push("rpe rows "+rows.length+" != 2");
        for(const b of choices) if(b.getAttribute("aria-pressed")!=="true") checkText("unselected RPE "+b.textContent,b);
        for(const b of d.querySelectorAll(".cga-rest-controls .button"))
          if(b.scrollWidth>b.clientWidth+1)errors.push("dock label wider than button: "+b.textContent+" "+b.scrollWidth+">"+b.clientWidth);
        const sel6=choices[5];
        if(sel6.getAttribute("aria-pressed")!=="true")errors.push("RPE 6 not selected");
        const bg=cs(sel6).backgroundColor;
        if(bg==="rgb(163, 230, 53)"||bg==="rgb(74, 222, 128)")errors.push("above-limit RPE shown green "+bg);
        if(parseFloat(cs(d.querySelector(".rpe-caption")).fontSize)<12)errors.push("rpe caption under 12px");
        // Claude FAIL d16b526b gap 1: ALL visible card text AA on TONE graphite,
        // incl. RPE question/help in the not-above-limit state + demo origin.
        if(spec.program==="megan"){
          const picker=d.querySelector(".cga-rpe-picker");
          if(cs(d.querySelector(".cga-rpe-plain")).color!=="rgb(251, 191, 36)")errors.push("above-limit plain lost amber: "+cs(d.querySelector(".cga-rpe-plain")).color);
          picker.removeAttribute("data-above-limit");
          checkText("rpe question strong",d.querySelector(".cga-rpe-question strong"));
          checkText("rpe help line",d.querySelector(".cga-rpe-plain"));
          checkText("demo origin",d.querySelector(".cga-demo-origin"));
          for(const el of d.querySelectorAll(".set-card.up-next *")){
            const own=[...el.childNodes].some(n=>n.nodeType===3&&n.textContent.trim());
            const r=el.getBoundingClientRect();
            if(!own||r.width===0||r.height===0||cs(el).visibility==="hidden")continue;
            checkText("tone visible <"+el.tagName.toLowerCase()+"."+el.className+"> "+el.textContent.trim().slice(0,24),el);
          }
          picker.setAttribute("data-above-limit","true");
        }
        // Gap 2: resting dock height at 320 during a rest <=106px.
        const dockRest=d.querySelector(".workout-clock").getBoundingClientRect();
        if(spec.width===320&&dockRest.height>106)errors.push("resting dock at 320 too tall: "+dockRest.height+" > 106");
        if(spec.width===320&&cs(controls).flexWrap!=="nowrap")errors.push("rest controls wrap at 320: "+cs(controls).flexWrap);
        const moreSum=d.querySelector(".cga-dock-more>summary"),msr=moreSum.getBoundingClientRect();
        if(msr.height<44)errors.push("More under 44px tall: "+msr.height);
        if(moreSum.scrollWidth>moreSum.clientWidth+1)errors.push("More label clipped: "+moreSum.scrollWidth+">"+moreSum.clientWidth);
        // Gap 3: Finish in layout covers nothing; Next readable at
        // end of scroll; landscape card height restored toward main.
        const fin=d.querySelector("#cga-finish-bottom"),ex=d.querySelector(".exercise"),nxt=d.querySelector(".cga-next-line");
        if(cs(fin).position!=="static")errors.push("Finish not in layout: position "+cs(fin).position);
        ex.scrollTop=ex.scrollHeight;
        const fr2=fin.getBoundingClientRect(),nr=nxt.getBoundingClientRect(),dr2=d.querySelector(".workout-clock").getBoundingClientRect();
        if(fr2.top<nr.bottom&&fr2.bottom>nr.top)errors.push("Finish covers Next line");
        if(!(fr2.right<=dr2.left+1||fr2.left>=dr2.right-1||fr2.bottom<=dr2.top+1||fr2.top>=dr2.bottom-1))errors.push("Finish overlaps dock: "+JSON.stringify({finish:[fr2.left,fr2.top,fr2.right,fr2.bottom],dock:[dr2.left,dr2.top,dr2.right,dr2.bottom]}));
        if(spec.height===390){
          if(ex.getBoundingClientRect().height<110)errors.push("landscape rest card too short: "+ex.getBoundingClientRect().height+" (fault 66, main 143)");
          const notice=d.createElement("div");notice.className="clock-notice";
          notice.textContent="Sync notice: workout saved on this device, syncing when reconnected.";
          d.querySelector(".workout-clock").appendChild(notice);
          const dr3=d.querySelector(".workout-clock").getBoundingClientRect();
          if(dr3.bottom>spec.height+1)errors.push("landscape sync notice pushes dock off screen: "+dr3.bottom+" > "+spec.height);
          if(ex.getBoundingClientRect().height<80)errors.push("landscape+notice card too short: "+ex.getBoundingClientRect().height);
          notice.remove();
        }
        if(spec.keyboard){
          const finishBtn=d.querySelector("#cga-finish-bottom");
          if(!finishBtn||finishBtn.textContent!=="FINISH WORKOUT")errors.push("bottom FINISH WORKOUT missing");
          else{
            const fr=finishBtn.getBoundingClientRect();
            if(cs(finishBtn).display==="none")errors.push("bottom Finish hidden in takeover");
            if(fr.height<52)errors.push("bottom Finish under 52px: "+fr.height);
            if(parseInt(cs(finishBtn).fontWeight)<800)errors.push("bottom Finish not bold: "+cs(finishBtn).fontWeight);
            if(spec.height===390){
              if(fr.width<120)errors.push("landscape bottom Finish too narrow: "+fr.width);
            }else if(fr.width<spec.width*0.7)errors.push("bottom Finish not prominent width: "+fr.width);
          }
          if(d.querySelector(".cga-work-row [data-cga-finish]"))errors.push("header Finish still present");
          d.body.classList.add("cga-dock-keyboard");
          const dockEl=d.querySelector(".workout-clock");
          if(cs(d.querySelector(".cga-workout-coach")).display==="none")errors.push("keyboard: Coach not operable");
          if(dockEl.getBoundingClientRect().height>120)errors.push("keyboard: dock not slim "+dockEl.getBoundingClientRect().height);
          if(cs(d.querySelector("#timer")).display==="none")errors.push("keyboard: rest time hidden");
          if(finishBtn&&cs(finishBtn).display!=="none")errors.push("keyboard: Finish should yield entry space");
          for(const field of ["load","value","rpe"]){
            const inp=d.querySelector('[data-field="'+field+'"]');
            const before=inp.value; inp.focus(); inp.scrollIntoView({block:"center"});
            const r=inp.getBoundingClientRect(),dr=dockEl.getBoundingClientRect();
            if(d.activeElement!==inp||inp.value!==before)errors.push("keyboard: focused "+field+" value lost");
            if(r.bottom<0||r.top>spec.height)errors.push("keyboard: "+field+" outside viewport "+r.top+".."+r.bottom);
            if(r.bottom>dr.top&&r.top<dr.bottom)errors.push("keyboard: dock covers "+field);
          }
        }
        resolve({spec:spec.width+"x"+spec.height+" "+spec.program+" "+spec.weight,errors});
      },30);
      frame.srcdoc=spec.html;document.body.appendChild(frame);
    }))).then(results=>{
      document.querySelector("#result").textContent="RESULT "+JSON.stringify(results);
    });
    </script>`;
    const file=join(dir,"fixture.html"); writeFileSync(file,source);
    const run=spawnSync(browser,["--headless=new","--disable-gpu","--no-sandbox","--virtual-time-budget=20000","--dump-dom","file://"+file],
      {encoding:"utf8",timeout:120000,maxBuffer:64*1024*1024});
    const m=run.stdout.match(/RESULT (\[.*\])<\/pre>/s)??run.stdout.match(/RESULT (\[.*\])/s);
    assert.ok(m,"chromium produced no result: "+run.stdout.slice(-500)+" "+run.stderr.slice(-500));
    const results=JSON.parse(m[1].replaceAll("&quot;",'"'));
    assert.equal(results.length,16);
    for(const r of results) assert.deepEqual(r.errors,[],r.spec);
  } finally { rmSync(dir,{recursive:true,force:true}); }
});

// CGA PRIME guided preparation. One optional primer, not a workout.
// The core owns authenticated context, planner, approved media and persistence.
// The existing set-timer 250ms tick drives tick(); no new interval or journal.
// Mount only on the scheduled Ready workout, with no conflicting timer,
// active/paused workout, pre-flight modal or REACT session. Core must call
// cancelActive() before navigation/rerender/main Start, and include isBlocking()
// in the existing PWA interruption guard (never stamp a workout as started).
const CGAPrimeSession = (() => {
  "use strict";
  const TYPES = Object.freeze(["FLOW","ACTIVATE","IGNITE"]);
  const LEVELS = Object.freeze(["Low","Medium","Hard"]);
  const DURATIONS = Object.freeze([5,6,7,8,9,10]);
  const MAX_TICK_MS = 1000;
  const safe = fn => { try { return fn() === true; } catch { return false; } };
  const quiet = fn => { try { return fn(); } catch {} };
  const text = (v, max=500) => typeof v === "string" && v.trim().length>0 && v.length<=max;
  const whole = (v, min, max) => Number.isInteger(v) && v>=min && v<=max;
  const asset = a => a && typeof a.path==="string" && /^\/cga-photo-[a-z0-9-]+\.webp$/.test(a.path) &&
    typeof a.sha256==="string" && /^[a-f0-9]{64}$/.test(a.sha256);
  const instructions = i => i && ["how","cues","safety","why"].every(key => text(i[key]));
  // The frozen planner carries exact movement/provenance, not role labels.
  // Recovery and both bursts of a split slot must refer to that same
  // movement, exact reviewed asset/instructions and exact alternative.
  function sameMovement(a,b) {
    return a.exerciseKey===b.exerciseKey && a.role===b.role &&
      a.asset.path===b.asset.path && a.asset.sha256===b.asset.sha256 &&
      a.alternativeKey===b.alternativeKey && a.alternative.path===b.alternative.path &&
      a.alternative.sha256===b.alternative.sha256 &&
      ["how","cues","safety","why"].every(key=>a.instructions[key]===b.instructions[key] &&
        a.alternative[key]===b.alternative[key]);
  }
  // Defensive schedule/envelope validation, not a second programming planner.
  // The injected planner must independently certify exact approved exercises.
  function validatePlan(plan) {
    if (!plan || plan.ok!==true || !TYPES.includes(plan.type) || !DURATIONS.includes(plan.durationMinutes) ||
        !LEVELS.includes(plan.intensity) || !Number.isFinite(plan.maxRpe) ||
        plan.maxRpe<({Low:3,Medium:5,Hard:7}[plan.intensity]) || plan.maxRpe>({Low:4,Medium:6,Hard:7}[plan.intensity]) ||
        !Number.isFinite(plan.targetRpe) || plan.targetRpe<3 || plan.targetRpe>Math.min(6,plan.maxRpe) ||
        plan.totalSeconds!==plan.durationMinutes*60 || plan.jumpContacts!==0 ||
        plan.completionDoesNotStartWorkout!==true || !Array.isArray(plan.phases) ||
        plan.phases.length<10 || plan.phases.length>24 || plan.phases.length%2!==0 ||
        !text(plan.reminder)) return null;
    const phases = [], slots = Array(plan.durationMinutes).fill(0);
    let previous=-1, total=0, splitSlots=0;
    for(let n=0;n<plan.phases.length;n+=2) {
      const w=plan.phases[n], r=plan.phases[n+1];
      if (!w || !r || w.phase!=="work" || r.phase!=="recovery" ||
          !whole(w.seconds,1,30) || !whole(r.seconds,10,40) ||
          !whole(w.slot,0,plan.durationMinutes-1) || w.slot!==r.slot ||
          w.slot<previous || w.slot>previous+1 || w.exerciseKey!==r.exerciseKey ||
          !(w.seconds===30&&r.seconds===30 || w.seconds===20&&r.seconds===40 ||
            plan.type==="IGNITE"&&plan.intensity!=="Low"&&w.seconds===20&&r.seconds===10)) return null;
      if (w.slot!==previous && previous>=0 && slots[previous]!==60) return null;
      previous=w.slot; slots[w.slot]+=w.seconds+r.seconds; total+=w.seconds+r.seconds;
      if(slots[w.slot]>60) return null;
      if (w.seconds===20&&r.seconds===10) {
        if(w.slot===0||w.slot===plan.durationMinutes-1)return null;
        if(slots[w.slot]===30)splitSlots++;
      }
      // First/last slot timing come from the reviewed schedule; no hidden
      // extra primer exposure or work before the settle/recovery phase.
      if ((w.slot===0 && (w.seconds!==30||r.seconds!==30)) ||
          (w.slot===plan.durationMinutes-1 && (w.seconds!==20||r.seconds!==40))) return null;
      for(const step of [w,r]) {
        if (!text(step.exerciseKey,120) || !asset(step.asset) || !instructions(step.instructions) ||
            !text(step.alternativeKey,120) || step.alternativeKey===step.exerciseKey || !step.alternative || step.alternative.key!==step.alternativeKey ||
            !asset(step.alternative) || !instructions(step.alternative) ||
            (step.phase==="work"&&!whole(step.repMax,1,5)) ||
            !(step.maxHoldSeconds===null||whole(step.maxHoldSeconds,1,10)) ||
            (step.phase==="recovery"&&(step.repMax!==null||step.maxHoldSeconds!==null))) return null;
        // Copy only known fields, never retain a mutable caller reference.
        const copy={phase:step.phase,seconds:step.seconds,slot:step.slot,exerciseKey:step.exerciseKey,
          asset:Object.freeze({path:step.asset.path,sha256:step.asset.sha256}),
          instructions:Object.freeze({how:step.instructions.how,cues:step.instructions.cues,
            safety:step.instructions.safety,why:step.instructions.why}),
          alternativeKey:step.alternativeKey,
          alternative:Object.freeze({key:step.alternative.key,path:step.alternative.path,sha256:step.alternative.sha256,
            how:step.alternative.how,cues:step.alternative.cues,safety:step.alternative.safety,why:step.alternative.why}),
          repMax:step.repMax,maxHoldSeconds:step.maxHoldSeconds};
        phases.push(Object.freeze(copy));
      }
      if(!sameMovement(w,r))return null;
      // Only a 20/10 + 20/10 pair can share a slot. Distinct movements,
      // review metadata, hold/rep ceilings or roles cannot swap mid-slot.
      if(n>0&&plan.phases[n-2].slot===w.slot){
        const earlier=plan.phases[n-2], earlierRest=plan.phases[n-1];
        if(earlier.seconds!==20||earlierRest.seconds!==10||w.seconds!==20||r.seconds!==10||
          !sameMovement(earlier,w)||earlier.repMax!==w.repMax||earlier.maxHoldSeconds!==w.maxHoldSeconds)return null;
      }
    }
    if(total!==plan.totalSeconds||slots.some(s=>s!==60)||splitSlots>2)return null;
    return Object.freeze({ok:true,type:plan.type,durationMinutes:plan.durationMinutes,intensity:plan.intensity,
      targetRpe:plan.targetRpe,maxRpe:plan.maxRpe,totalSeconds:total,jumpContacts:0,completionDoesNotStartWorkout:true,
      reminder:plan.reminder,phases:Object.freeze(phases)});
  }

  function createController(options={}) {
    const {now, elapsed, isEligible, isCurrent, visible, canSpeak, speak, stopSpeech,
      onFrame, onTerminal} = options;
    let plan=null,state="idle",index=0,phaseMs=0,workMs=0,recoveryMs=0,lastAt=null,skipped=false;
    let ownsSpeech=false, terminalSent=false, reason="";
    const busy=()=>state==="running"||state==="paused";
    const current=()=>safe(isCurrent);
    const permitted=()=>current()&&safe(()=>isEligible(plan));
    const speakCue=t=>{
      if(!safe(canSpeak)){if(ownsSpeech){ownsSpeech=false;quiet(stopSpeech);}return;}
      if(typeof speak==="function"){const queued=safe(()=>speak(t));if(!queued&&ownsSpeech)silence();else ownsSpeech=queued;}
    };
    function silence() {
      if(ownsSpeech){ownsSpeech=false;quiet(stopSpeech);}
    }
    function clock() {
      const t=now();
      if(!Number.isFinite(t)||t<=0)throw new Error("clock");
      return t;
    }
    function frame() {
      const phase=plan?.phases[index]??null;
      const next=plan?.phases.slice(index+1).find(s=>s.phase==="work")??null;
      const previous=plan?.phases.slice(0,index).reverse().find(s=>s.phase==="work")??null;
      return Object.freeze({state,reason,index,phase,next,previous,
        remainingMs:phase?Math.max(0,phase.seconds*1000-phaseMs):0,
        elapsedMs:workMs+recoveryMs,
        plannedMs:plan?plan.totalSeconds*1000:0,workMs,recoveryMs,skipped});
    }
    function publish(){quiet(()=>onFrame(frame()));}
    function announce(resuming=false) {
      const step=plan.phases[index];
      if(step.phase==="work") speakCue(step.exerciseKey+(resuming?". Continue only remaining reps. Do not repeat reps.":". Move with control."));
      else speakCue("Recover. Breathe and settle.");
    }
    function terminate(completed,why) {
      if(!busy())return false;
      state=completed&&!skipped?"complete":"partial";reason=why;lastAt=null;
      silence();
      // Integer seconds credited only for elapsed, accepted ticks. Pauses
      // and skipped work never masquerade as completed duration.
      const workSeconds=Math.floor(workMs/1000), recoverySeconds=Math.floor(recoveryMs/1000);
      const payload=Object.freeze({type:plan.type,selectedMinutes:plan.durationMinutes,
        intensity:plan.intensity,workSeconds,recoverySeconds,
        elapsedSeconds:workSeconds+recoverySeconds,status:state==="complete"?"complete":"early"});
      const deliver=!terminalSent&&current()&&typeof onTerminal==="function";
      terminalSent=true;
      publish();
      // Invoke once only. Never retry after ambiguous persistence failure.
      if(deliver)quiet(()=>onTerminal(payload));
      return true;
    }
    function pause(why="paused") {
      if(state!=="running")return false;
      // Freeze the last verified tick; don't credit unseen movement or
      // task completion if a background/delayed event arrives.
      state="paused";reason=why;lastAt=null;silence();publish();return true;
    }
    function start(candidate) {
      if(state!=="idle"||typeof now!=="function"||typeof elapsed!=="function")return false;
      const normalized=validatePlan(candidate);
      if(!normalized||!current()||!safe(()=>isEligible(normalized))||!safe(visible))return false;
      try {lastAt=clock();}catch{return false;}
      plan=normalized;state="running";reason="";announce();publish();return state==="running";
    }
    function resume() {
      if(state!=="paused"||!permitted()||!safe(visible))return false;
      try {lastAt=clock();}catch{return false;}
      state="running";reason="";announce(true);publish();return true;
    }
    function tick(t) {
      if(!busy())return false;
      if(!permitted())return terminate(false,"ineligible");
      if(!safe(visible)){pause("hidden");return false;}
      if(state!=="running")return false;
      try {
        const stamp=t===undefined?clock():t;
        if(!Number.isFinite(stamp)||stamp<=0||stamp<lastAt)return pause("clock");
        const rawDelta=elapsed({startedAt:lastAt,elapsedMs:0,prepUntil:null},stamp);
        if(!Number.isFinite(rawDelta)||rawDelta<0||rawDelta!==stamp-lastAt||rawDelta>MAX_TICK_MS)return pause("timing-interrupted");
        const delta=Math.floor(rawDelta); // conservative whole milliseconds; never shorten recovery
        const step=plan.phases[index];
        const used=Math.min(delta,step.seconds*1000-phaseMs);
        phaseMs+=used;
        if(step.phase==="work")workMs+=used;else recoveryMs+=used;
        lastAt=stamp;
        if(ownsSpeech&&!safe(canSpeak))silence();
        if(phaseMs===step.seconds*1000) {
          if(index===plan.phases.length-1)return terminate(true,"finished");
          // No carryover of a late tick into the next phase. Extra recovery
          // is safer than truncating mandatory recovery or adding work.
          phaseMs=0;index++;announce();
        }
        publish();return true;
      }catch{return pause("timing-interrupted");}
    }
    function skip() {
      if(!busy()||!permitted())return false;
      const step=plan.phases[index];
      // A work phase can always stop early; the following recovery remains
      // mandatory. Recovery may not be skipped; previous never rewinds time.
      if(step.phase!=="work")return false;
      let stamp=null;
      if(state==="running"){
        if(!safe(visible))pause("hidden");
        else try{stamp=clock();}catch{pause("clock");}
      }
      skipped=true;phaseMs=0;index++;lastAt=state==="running"?stamp:null;
      if(state==="running")announce();
      publish();return true;
    }
    function previousPreview() {
      if(!busy()||!permitted())return null;
      const previous=frame().previous;
      if(!previous)return null;
      pause("previous-preview");
      return previous;
    }
    return Object.freeze({start,tick,pause,resume,skip,previousPreview,
      finishEarly:()=>terminate(false,"finished-early"),
      cancel:()=>terminate(false,"interrupted"),frame,isBlocking:busy});
  }

  // Card intentionally contains no selections, duration, instructions or
  // exercise details. Host must call supported() and authorize Ready state.
  const cardHTML=()=>'<button type="button" class="cga-prime-card" data-cga-prime-open aria-haspopup="dialog"><span aria-hidden="true" class="cga-prime-icon">⚡</span><span><strong>PRIME</strong><small>Prepare. Activate. Perform.</small></span><span aria-hidden="true" class="cga-prime-arrow">›</span></button>';
  const supported=()=>typeof document!=="undefined"&&typeof HTMLDialogElement==="function"&&
    typeof HTMLDialogElement.prototype.showModal==="function";
  let active=null;
  const isBlocking=()=>active!==null;
  function cancelActive(){if(active)active.cancel();}
  function tick(){if(active)active.tick();}
  function optionsOf(raw) {
    if(!raw||raw.ok!==true||!Array.isArray(raw.allowedTypes)||!Array.isArray(raw.allowedLevels)||
      !Array.isArray(raw.allowedDurations)||!raw.recommendation)return null;
    const r=raw.recommendation;
    if(!raw.allowedTypes.length||!raw.allowedLevels.length||!raw.allowedDurations.length||
      !raw.allowedTypes.every(value=>TYPES.includes(value))||!raw.allowedLevels.every(value=>LEVELS.includes(value))||
      !raw.allowedDurations.every(value=>DURATIONS.includes(value))||
      !raw.allowedTypes.includes(r.type)||!raw.allowedLevels.includes(r.intensity)||!raw.allowedDurations.includes(r.duration))return null;
    return raw;
  }
  function open(trigger,config) {
    if(active||!supported()||!config||!text(config.sessionKey,120)||
      typeof config.selectionOptions!=="function"||typeof config.buildPlan!=="function"||
      typeof config.isCurrent!=="function"||typeof config.isEligible!=="function"||
      typeof config.onTerminal!=="function"||!safe(()=>config.isCurrent(config.sessionKey))||
      !safe(()=>config.isEligible(null))||document.visibilityState!=="visible")return null;
    let opts;
    try{opts=optionsOf(config.selectionOptions());}catch{return null;}
    if(!opts)return null;
    const dialog=document.createElement("dialog");
    dialog.className="cga-prime-dialog";dialog.setAttribute("aria-labelledby","cga-prime-title");
    dialog.innerHTML='<div class="cga-prime-inner"><header class="cga-prime-head"><h2 id="cga-prime-title" tabindex="-1">PRIME</h2>'+
      '<button type="button" class="button" data-prime-close aria-label="Close PRIME">×</button></header>'+
      '<section data-prime-selection><p>Prepare. Activate. Perform. Optional preparation — not a replacement for your exercise-specific warm-up sets.</p>'+
      '<fieldset><legend>Choose your preparation</legend><label>Type <select data-prime-type></select></label>'+
      '<label>Minutes <select data-prime-duration></select></label><label>Intensity <select data-prime-intensity></select></label></fieldset>'+
      '<p data-prime-recommendation></p><p data-prime-reason role="status"></p>'+
      '<button type="button" class="button" data-prime-preview>Preview exercises</button>'+
      '<div data-prime-preview-list hidden></div>'+
      '<button type="button" class="button primary" data-prime-start>Start PRIME</button></section>'+
      '<section data-prime-guided hidden><p data-prime-phase role="status"></p><output data-prime-clock aria-live="off"></output>'+
      '<label>Overall scheduled preparation <progress data-prime-total max="1" value="0"></progress></label>'+
      '<label>Current interval <progress data-prime-progress max="1" value="0"></progress></label>'+
      '<article data-prime-movement></article><article data-prime-next hidden></article>'+
      '<article data-prime-previous-view hidden></article><p data-prime-reminder></p>'+
      '<p data-prime-notice role="status"></p><div class="cga-prime-controls">'+
      '<button type="button" class="button" data-prime-pause>Pause</button><button type="button" class="button primary" data-prime-resume hidden>Resume</button>'+
      '<button type="button" class="button" data-prime-skip>Skip work</button><button type="button" class="button" data-prime-previous>Previous (preview)</button>'+
      '<button type="button" class="button" data-prime-finish>Finish early</button></div>'+
      '<p>Pause for extra recovery. Stop for pain, dizziness, unusual fatigue or poor movement quality. Do not rush recovery.</p></section></div>';
    const q=part=>dialog.querySelector("[data-prime-"+part+"]");
    const type=q("type"),duration=q("duration"),intensity=q("intensity"),start=q("start"),preview=q("preview");
    const listeners=[];
    let disposed=false,terminating=false,started=false,selectedPlan=null,lastPhase=-1,returned=false,terminal=null;
    const dialogOpen=()=>!disposed&&dialog.isConnected===true&&dialog.open===true;
    const current=()=>!disposed&&safe(()=>config.isCurrent(config.sessionKey));
    // Integration rechecks authorized plan and active-workout/speech conflicts;
    // if a context is unknown this module cannot make it eligible.
    const eligible=plan=>dialogOpen()&&current()&&safe(()=>config.isEligible(plan));
    function bind(target,event,fn){target.addEventListener(event,fn);listeners.push(()=>target.removeEventListener(event,fn));}
    function removeListeners(){for(const remove of listeners.splice(0))quiet(remove);}
    function close(result=null,saved=false) {
      if(disposed)return;
      disposed=true; removeListeners();
      if(active?.dialog===dialog)active=null;
      // Native close may dispatch a close event. Disarm our listener and
      // blocking state first; never recursively close a finished session.
      if(dialog.open===true)quiet(()=>dialog.close());
      quiet(()=>dialog.remove());
      if(trigger?.isConnected&&!trigger.disabled)quiet(()=>trigger.focus({preventScroll:true}));
      if(!returned){returned=true;quiet(()=>config.onReturn?.({result,saved}));}
    }
    function el(tag,value){const element=document.createElement(tag);if(value!==undefined)element.textContent=value;return element;}
    function appendPhoto(container,name,meta) {
      if(!asset(meta))return;
      const image=el("img");image.src=meta.path;image.alt=name+" — reviewed start and finish";image.loading="lazy";
      container.append(image);
    }
    function appendMove(container,step,prefix="",brief=false) {
      container.replaceChildren();
      if(!step)return;
      container.append(el("h3",prefix+step.exerciseKey));
      appendPhoto(container,step.exerciseKey,step.asset);
      if(brief)return;
      container.append(el("p",step.instructions.how),el("p",step.instructions.cues),el("p",step.instructions.safety));
      if(step.repMax!==null)container.append(el("p","Up to "+step.repMax+" controlled reps total this interval, including reps before any pause. Once reached, rest. Do not repeat reps after resume."));
      if(step.maxHoldSeconds!==null)container.append(el("p","Hold no longer than "+step.maxHoldSeconds+" seconds; breathe."));
      const details=el("details"),summary=el("summary","Easier alternative and why");
      details.append(summary,el("p","Do this instead if needed — never both; same work and recovery."),
        el("h4",step.alternativeKey),el("p",step.alternative.how),el("p",step.alternative.cues),
        el("p",step.alternative.safety),el("p",step.instructions.why),el("p",step.alternative.why));
      appendPhoto(details,step.alternativeKey,step.alternative);container.append(details);
    }
    function selectOptions(control,all,allowed,label) {
      control.replaceChildren(...all.map(value=>{
        const levelLabel={Low:"Low (RPE 3–4)",Medium:"Medium (RPE 5–6)",Hard:"Hard (maximum 7; not maximal)"};
        const option=el("option",levelLabel[value]??(String(value)+(label?" "+label:"")));option.value=String(value);option.disabled=!allowed.includes(value);return option;
      }));
    }
    function chooseRecommendation(){
      type.value=opts.recommendation.type;duration.value=String(opts.recommendation.duration);intensity.value=opts.recommendation.intensity;
    }
    function readSelection(){return {type:type.value,duration:Number(duration.value),intensity:intensity.value};}
    function refreshSelection(keep) {
      let fresh;
      try{fresh=optionsOf(config.selectionOptions());}catch{fresh=null;}
      if(!fresh){start.disabled=true;preview.disabled=true;q("reason").textContent="PRIME is not available with the current safety information.";return false;}
      const selected=keep?readSelection():null;
      opts=fresh;
      selectOptions(type,TYPES,opts.allowedTypes);selectOptions(duration,DURATIONS,opts.allowedDurations,"min");
      selectOptions(intensity,LEVELS,opts.allowedLevels);
      chooseRecommendation();
      if(selected&&opts.allowedTypes.includes(selected.type)&&opts.allowedDurations.includes(selected.duration)&&opts.allowedLevels.includes(selected.intensity)){
        type.value=selected.type;duration.value=String(selected.duration);intensity.value=selected.intensity;
      }
      const r=opts.recommendation;
      q("recommendation").textContent="Recommended: "+r.type+" · "+r.duration+" min · "+r.intensity;
      q("reason").textContent=text(opts.reason)?opts.reason:"Only permitted choices are enabled.";
      start.disabled=false;preview.disabled=false;return true;
    }
    function getPlan(){
      const s=readSelection();
      if(!opts.allowedTypes.includes(s.type)||!opts.allowedDurations.includes(s.duration)||!opts.allowedLevels.includes(s.intensity))return null;
      let result;
      try{result=config.buildPlan(s);}catch{return null;}
      const plan=validatePlan(result);
      if(!plan||plan.type!==s.type||plan.durationMinutes!==s.duration||plan.intensity!==s.intensity||!eligible(plan)){
        if(text(result?.reason))q("reason").textContent=result.reason;
        else q("reason").textContent="This preparation cannot be safely started.";
        return null;
      }
      return plan;
    }
    function validateSelectionControls(){
      const plan=getPlan();start.disabled=!plan;preview.disabled=!plan;return plan;
    }
    const format=ms=>config.formatClock(Math.ceil(Math.max(0,ms)/1000));
    const controller=createController({
      now:config.now,elapsed:config.elapsed,isCurrent:current,isEligible:eligible,
      visible:()=>document.visibilityState==="visible",
      canSpeak:()=>safe(config.canSpeak)&&eligible(selectedPlan),
      speak:config.speak,stopSpeech:config.stopSpeech,
      onFrame:frame=>{
        if(disposed)return;
        if(frame.state==="complete"||frame.state==="partial"){terminal=frame;return;}
        const step=frame.phase;
        if(!step)return;
        q("phase").textContent=frame.state==="paused"?"Paused — resume only when ready":step.phase==="work"?"Move with control":"Recover";
        q("clock").textContent=format(frame.remainingMs);
        q("total").max=frame.plannedMs;q("total").value=frame.elapsedMs;
        q("progress").max=step.seconds*1000;q("progress").value=step.seconds*1000-frame.remainingMs;
        if(lastPhase!==frame.index){
          lastPhase=frame.index;q("previous-view").hidden=true;
          if(step.phase==="work")appendMove(q("movement"),step);
          else {q("movement").replaceChildren(el("h3","Recover"),el("p","Breathe and settle. Do not rush the next movement."));}
          q("next").hidden=step.phase!=="recovery"||!frame.next;
          if(!q("next").hidden)appendMove(q("next"),frame.next,"Next: ",true);
        }
        q("pause").hidden=frame.state!=="running";q("resume").hidden=frame.state!=="paused";
        q("skip").disabled=step.phase!=="work";q("previous").disabled=!frame.previous;
        q("notice").textContent=frame.state==="paused"?"Timer paused. Resume only the remaining reps and time; do not replay reps already done.":"";
      },
      onTerminal:result=>{
        terminating=true; // persistence may synchronously rerender/cancel; never dispose twice
        let saved=false;try{saved=config.onTerminal(result,config.sessionKey)===true;}catch{}
        close(result,saved);
      }
    });
    // If stale context invalidates the terminal callback, still remove the UI.
    function cleanupStale(){if(terminal&&!disposed)close(null,false);}
    function guardedTick(){
      if(disposed)return;
      if(!dialogOpen()||!eligible(started?selectedPlan:null)){cancel();return;}
      if(started){controller.tick();cleanupStale();}
    }
    function canInteract(){
      if(!dialogOpen()||!eligible(started?selectedPlan:null)){cancel();return false;}
      if(document.visibilityState!=="visible"){if(started)controller.pause("hidden");return false;}
      return true;
    }
    function requestClose(){
      if(!dialogOpen()){cancel();return;}
      if(!started){close();return;}
      controller.pause("close-request");q("notice").textContent="Paused. Resume when ready, or finish early to return to your scheduled workout.";
      quiet(()=>q("finish").focus({preventScroll:true}));
    }
    function showPreview(){
      if(!canInteract()||!refreshSelection(true))return;
      const plan=validateSelectionControls();if(!plan)return;
      const list=q("preview-list");list.replaceChildren();
      for(let index=0;index<plan.phases.length;index+=2){
        const step=plan.phases[index],recovery=plan.phases[index+1];
        const details=el("details"),body=el("div");details.append(el("summary",step.exerciseKey+" · "+step.seconds+"s work / "+recovery.seconds+"s recovery"),body);
        // Load each exact approved guide only on expansion; this listener
        // belongs to the preview node and is collected when replaced.
        details.addEventListener("toggle",()=>{if(details.open&&!body.childElementCount)appendMove(body,step);});
        list.append(details);
      }
      list.hidden=false;
    }
    for(const select of [type,duration,intensity])bind(select,"change",()=>{q("preview-list").hidden=true;q("preview-list").replaceChildren();if(refreshSelection(true))validateSelectionControls();});
    bind(preview,"click",showPreview);
    bind(start,"click",()=>{
      if(started||disposed||!canInteract()||!refreshSelection(true))return;
      const plan=validateSelectionControls();
      if(!canInteract()||!plan)return;
      selectedPlan=plan;
      if(!controller.start(plan)){q("reason").textContent="Cannot safely start PRIME right now.";return;}
      started=true;q("selection").hidden=true;q("guided").hidden=false;dialog.classList.add("cga-prime-guided");
      q("reminder").textContent="Do not exceed RPE "+plan.maxRpe+". "+plan.reminder;
      quiet(()=>q("pause").focus({preventScroll:true}));
    });
    bind(q("pause"),"click",()=>{if(!canInteract())return;controller.pause();quiet(()=>q("resume").focus({preventScroll:true}));});
    bind(q("resume"),"click",()=>{
      if(!canInteract())return;
      q("previous-view").hidden=true;
      if(!controller.resume())q("notice").textContent="Cannot safely resume. Finish early if you are not ready.";
      else quiet(()=>q("pause").focus({preventScroll:true}));
    });
    bind(q("skip"),"click",()=>{if(canInteract())controller.skip();});
    bind(q("previous"),"click",()=>{
      if(!canInteract())return;
      const step=controller.previousPreview();if(!step)return;
      appendMove(q("previous-view"),step,"Previous: ");q("previous-view").hidden=false;
      q("notice").textContent="Previous exercise preview only. No added work. Resume the current interval when safe.";
    });
    bind(q("finish"),"click",()=>{controller.finishEarly();cleanupStale();});
    bind(q("close"),"click",requestClose);
    bind(dialog,"cancel",event=>{event.preventDefault();requestClose();});
    bind(dialog,"click",event=>{if(event.target===dialog)requestClose();});
    bind(dialog,"keydown",event=>{
      if(event.key!=="Tab")return;
      const focusable=[...dialog.querySelectorAll("button:not([disabled]),select:not([disabled]),summary")].filter(node=>!node.closest("[hidden]"));
      if(!focusable.length)return;
      const first=focusable[0],last=focusable[focusable.length-1],focused=document.activeElement;
      if(event.shiftKey&&(!dialog.contains(focused)||focused===first)){event.preventDefault();last.focus();}
      else if(!event.shiftKey&&(!dialog.contains(focused)||focused===last)){event.preventDefault();first.focus();}
    });
    bind(document,"visibilitychange",()=>{if(document.visibilityState!=="visible"&&started)controller.pause("hidden");});
    const cancel=()=>{if(disposed||terminating)return;if(started)controller.cancel();cleanupStale();if(!disposed)close();};
    bind(dialog,"close",cancel);
    bind(window,"pagehide",cancel);bind(window,"hashchange",cancel);
    if(![config.now,config.elapsed,config.formatClock].every(fn=>typeof fn==="function")){removeListeners();return null;}
    try{
      document.body.append(dialog);if(!refreshSelection(false))throw new Error("unavailable");
      dialog.showModal();
      if(!dialogOpen())throw new Error("dialog unavailable");
      active={dialog,tick:guardedTick,cancel};
      validateSelectionControls();
      quiet(()=>dialog.querySelector("#cga-prime-title").focus({preventScroll:true}));
      return Object.freeze({cancel});
    }catch{close();return null;}
  }
  return Object.freeze({validatePlan,createController,cardHTML,supported,open,tick,isBlocking,cancelActive});
})();

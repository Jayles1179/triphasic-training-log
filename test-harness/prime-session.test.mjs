import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync,existsSync} from "node:fs";
import {createRequire} from "node:module";
import vm from "node:vm";
const src=readFileSync(new URL("../production-source/web/prime-session.js",import.meta.url),"utf8");
const css=readFileSync(new URL("../production-source/web/prime.css",import.meta.url),"utf8");
function load(globals={}){
  const ctx=vm.createContext(globals);vm.runInContext(src+"\n;globalThis.__prime=CGAPrimeSession;",ctx);return ctx;
}
const api=load().__prime;
const info={how:"Start with a controlled range.",cues:"Move smoothly.",safety:"Stop for pain.",why:"Prepare the movement pattern."};
const guide={path:"/cga-photo-test-guide-abcd1234.webp",sha256:"a".repeat(64)};
function plan(type="ACTIVATE",durationMinutes=5,intensity="Low"){
  const phases=[];
  for(let slot=0;slot<durationMinutes;slot++){
    const exerciseKey="Fixture movement "+(slot+1);
    const properties={slot,exerciseKey,asset:{...guide},instructions:{...info},
      alternativeKey:"Fixture alternative",alternative:{key:"Fixture alternative",...guide,...info},
      repMax:5,maxHoldSeconds:null};
    const split=type==="IGNITE"&&intensity!=="Low"&&slot===1;
    const work=slot===durationMinutes-1||split?20:30,rest=split?10:slot===durationMinutes-1?40:30;
    for(let j=0;j<(split?2:1);j++)phases.push({phase:"work",seconds:work,...properties},{phase:"recovery",seconds:rest,...properties,repMax:null,maxHoldSeconds:null});
  }
  return {ok:true,type,durationMinutes,intensity,maxRpe:intensity==="Hard"?7:intensity==="Medium"?6:4,targetRpe:intensity==="Hard"?6:intensity==="Medium"?6:4,
    totalSeconds:durationMinutes*60,jumpContacts:0,phases,reminder:"Progressive exercise-specific warm-up separately.",completionDoesNotStartWorkout:true};
}
const elapsed=(timer,now)=>timer.elapsedMs+(timer.startedAt?Math.max(0,now-Math.max(timer.startedAt,timer.prepUntil??0)):0);
function fixture(overrides={}){
  let time=1, eligible=true,current=true,visible=true,voice=true;
  const frames=[],terminal=[],spoken=[],silences=[];
  const c=api.createController({now:()=>time,elapsed,isCurrent:()=>current,isEligible:()=>eligible,visible:()=>visible,
    canSpeak:()=>voice,speak:s=>{spoken.push(s);return true;},stopSpeech:()=>silences.push(time),
    onFrame:f=>frames.push(f),onTerminal:r=>terminal.push(r),...overrides});
  return {c,frames,terminal,spoken,silences,advance(ms){
    for(let i=0;i<ms;i+=250){time+=Math.min(250,ms-i);c.tick();}
  },jump(ms){time+=ms;c.tick();},eligible:v=>{eligible=v;},current:v=>{current=v;},visible:v=>{visible=v;},voice:v=>{voice=v;}};
}
test("isolated classic script, minimal card, namespace/theme, no autonomous timer/storage/network or workout mutation",()=>{
  assert.deepEqual(Object.keys(api),["validatePlan","createController","cardHTML","supported","open","tick","isBlocking","cancelActive"]);
  const card=api.cardHTML();
  assert.match(card,/PRIME/);assert.match(card,/Prepare\. Activate\. Perform\./);
  assert.doesNotMatch(card.replace("Prepare. Activate. Perform.",""),/FLOW|ACTIVATE|IGNITE|duration|RPE|minutes|exercise/i);
  assert.match(card,/aria-haspopup="dialog"/);
  assert.match(css,/var\(--panel\)/);assert.match(css,/var\(--ink\)/);
  assert.doesNotMatch(src,/\b(?:setInterval|setTimeout|fetch|XMLHttpRequest|WebSocket|EventSource|AudioContext|webkitAudioContext|SpeechRecognition|MediaRecorder|localStorage|sessionStorage|indexedDB|mutateCurrent|persist|scheduleJournalSync|cgaStartWorkout|cgaCommitPreflight)\s*[.(]|<audio|new Audio\(|\.play\(|\(\?<([=!])/);
});
test("all 54 synthetic plan envelopes validate exact selected duration, zero contacts and independent recovery",()=>{
  let total=0;
  for(const type of ["FLOW","ACTIVATE","IGNITE"])for(let min=5;min<=10;min++)for(const intensity of ["Low","Medium","Hard"]){
    const normalized=api.validatePlan(plan(type,min,intensity));
    assert.ok(normalized,JSON.stringify({type,min,intensity}));
    assert.equal(normalized.phases.reduce((sum,x)=>sum+x.seconds,0),min*60);
    assert.equal(normalized.jumpContacts,0);assert.ok(Object.isFrozen(normalized.phases[0]));
    total++;
  }
  assert.equal(total,54); // Fixture shape coverage, NOT planner authorization for every option.
});
test("malformed plan, missing media/alternate, impossible phase/slot/rest/contacts, bad cap fail closed",()=>{
  for(const mutate of [
    p=>p.durationMinutes=4,p=>p.durationMinutes=11,p=>p.totalSeconds--,p=>p.jumpContacts=1,p=>p.maxRpe=8,
    p=>p.completionDoesNotStartWorkout=false,p=>p.phases.pop(),p=>p.phases[1].phase="work",p=>p.phases[1].seconds=0,
    p=>p.phases[2].slot=4,p=>p.phases[0].asset.path="https://external.invalid/x.webp",
    p=>p.phases[0].asset.sha256="bad",p=>p.phases[0].alternativeKey="other",
    p=>p.phases[0].instructions.safety="",p=>p.phases[0].maxHoldSeconds=60,p=>p.phases[8].seconds=30,
    p=>p.phases[1].exerciseKey="wrong recovery exercise"
  ]){const p=plan();mutate(p);const f=fixture();assert.equal(api.validatePlan(p),null);assert.equal(f.c.start(p),false);}
});
test("full planned schedule has exact actual work/recovery and one terminal record only",()=>{
  const f=fixture(),p=plan();assert.equal(f.c.start(p),true);assert.equal(f.c.start(p),false);
  f.advance(299750);assert.equal(f.c.isBlocking(),true);
  f.advance(250);assert.equal(f.c.frame().state,"complete");assert.equal(f.c.isBlocking(),false);
  assert.equal(f.terminal.length,1);
  const r=f.terminal[0];
  assert.equal(r.status,"complete");assert.equal(r.elapsedSeconds,300);
  assert.equal(r.workSeconds,140);assert.equal(r.recoverySeconds,160);
  assert.equal(f.c.finishEarly(),false);f.c.cancel();f.advance(1000);assert.equal(f.terminal.length,1);
  assert.deepEqual(Object.keys(r),["type","selectedMinutes","intensity","workSeconds","recoverySeconds","elapsedSeconds","status"]);
});
test("work skip goes to mandatory recovery, recovery cannot skip, previous is preview-only and freezes",()=>{
  const f=fixture();f.c.start(plan());f.advance(5000);
  assert.equal(f.c.skip(),true);assert.equal(f.c.frame().phase.phase,"recovery");assert.equal(f.c.frame().remainingMs,30000);
  assert.equal(f.c.skip(),false);const before=f.c.frame();
  const previous=f.c.previousPreview();assert.equal(previous.exerciseKey,"Fixture movement 1");
  assert.equal(f.c.frame().state,"paused");f.advance(20000);
  assert.equal(f.c.frame().index,before.index);assert.equal(f.c.frame().remainingMs,before.remainingMs);
  assert.equal(f.c.resume(),true);f.advance(29750);assert.equal(f.c.frame().phase.phase,"recovery");
  f.advance(250);assert.equal(f.c.frame().phase.phase,"work");
  f.advance(240000);assert.equal(f.c.frame().state,"partial");assert.equal(f.terminal[0].status,"early");
  assert.equal(f.terminal[0].elapsedSeconds,275);assert.equal(f.terminal[0].workSeconds,115);
});
test("pause and late/hidden/reversed clocks never add unseen movement; no automatic resume",()=>{
  const f=fixture();f.c.start(plan());f.advance(2000);assert.equal(f.c.pause(),true);
  f.advance(10000);assert.equal(f.c.frame().elapsedMs,2000);
  assert.equal(f.c.resume(),true);f.jump(1500);assert.equal(f.c.frame().state,"paused");
  assert.equal(f.c.frame().elapsedMs,2000);
  assert.equal(f.c.resume(),true);f.visible(false);f.advance(250);
  assert.equal(f.c.frame().state,"paused");f.visible(true);f.advance(1000);
  assert.equal(f.c.frame().elapsedMs,2000);assert.equal(f.c.resume(),true);
  f.jump(-100);assert.equal(f.c.frame().state,"paused");
  assert.equal(f.c.finishEarly(),true);assert.equal(f.terminal[0].elapsedSeconds,2);
});
test("eligibility loss terminates early and stale context cannot write; callback throw cannot cause retry",()=>{
  const f=fixture();f.c.start(plan());f.advance(1000);f.eligible(false);f.advance(250);
  assert.equal(f.c.frame().state,"partial");assert.equal(f.terminal.length,1);
  assert.equal(f.terminal[0].elapsedSeconds,1);
  const stale=fixture();stale.c.start(plan());stale.current(false);stale.advance(250);
  assert.equal(stale.c.frame().state,"partial");assert.equal(stale.terminal.length,0);
  let writes=0;const thrown=fixture({onTerminal:()=>{writes++;throw Error("unknown commit");}});
  thrown.c.start(plan());assert.equal(thrown.c.finishEarly(),true);assert.equal(thrown.c.cancel(),false);
  assert.equal(writes,1);
});
test("existing optional voice cue injection only; no audio when conflict/disabled, pause stops prior speech",()=>{
  const f=fixture();f.voice(false);f.c.start(plan());assert.deepEqual(f.spoken,[]);
  f.voice(true);f.advance(30000);assert.deepEqual(f.spoken,["Recover. Breathe and settle."]);
  f.c.pause();assert.equal(f.silences.length,1);f.c.resume();assert.equal(f.spoken.length,2);
  f.voice(false);f.advance(250);assert.equal(f.silences.length,2);f.c.finishEarly();
  assert.equal(f.spoken.length,2);
});
test("plan validated and defensively copied; subsequent caller edits cannot change duration or media",()=>{
  const f=fixture(),p=plan();assert.equal(f.c.start(p),true);p.phases[0].seconds=1;p.phases[0].asset.path="/wrong";
  assert.equal(f.c.frame().phase.seconds,30);assert.equal(f.c.frame().phase.asset.path,guide.path);
});

class Element {
  constructor(tag,doc){this.tagName=tag.toUpperCase();this.doc=doc;this.listeners=new Map();this.children=[];this.hidden=false;this.disabled=false;this.value="";this.isConnected=false;this.attrs=new Map();this.classList={add:()=>{}};this.textContent="";}
  addEventListener(e,fn){if(!this.listeners.has(e))this.listeners.set(e,new Set());this.listeners.get(e).add(fn);}
  removeEventListener(e,fn){this.listeners.get(e)?.delete(fn);}
  emit(e,extra={}){for(const fn of [...(this.listeners.get(e)??[])])fn({target:this,preventDefault(){},...extra});}
  setAttribute(k,v){this.attrs.set(k,v);}
  append(...el){for(const node of el){this.children.push(node);node.parent=this;node.isConnected=this.isConnected;}}
  replaceChildren(...el){this.children=[];this.append(...el);}
  get childElementCount(){return this.children.length;}
  remove(){this.isConnected=false;}
  contains(node){return node===this||this.children.some(child=>child.contains(node));}
  closest(s){if(s==="[hidden]"&&this.hidden)return this;return this.parent?.closest(s)??null;}
  focus(){this.doc.activeElement=this;}
  set innerHTML(html){
    this.nodes=new Map();
    for(const match of html.matchAll(/<(\w+)[^>]*data-prime-([\w-]+)[^>]*>/g)){
      const node=new Element(match[1],this.doc);node.hidden=match[0].includes(" hidden");this.nodes.set(match[2],node);this.append(node);
    }
    this.title=new Element("h2",this.doc);this.append(this.title);
  }
  querySelector(s){if(s==="#cga-prime-title")return this.title;return this.nodes?.get(s.match(/data-prime-([\w-]+)/)?.[1]);}
  querySelectorAll(){return [...(this.nodes?.values()??[])].filter(x=>(x.tagName==="BUTTON"||x.tagName==="SELECT"||x.tagName==="SUMMARY")&&!x.disabled);}
}
class Dialog extends Element{
  showModal(){this.open=true;}
  close(){if(!this.open)return;this.open=false;this.emit("close");}
}
function browser(){
  const doc=new Element("document",null);doc.doc=doc;doc.visibilityState="visible";
  doc.body=new Element("body",doc);doc.body.isConnected=true;
  doc.createElement=tag=>tag==="dialog"?new Dialog(tag,doc):new Element(tag,doc);
  const win=new Element("window",doc), trigger=new Element("button",doc);trigger.isConnected=true;
  let time=1,current=true,allowed=true;
  const terminals=[],returns=[],spoken=[];
  const c=load({document:doc,window:win,HTMLDialogElement:Dialog}).__prime;
  const options={ok:true,allowedTypes:["FLOW","ACTIVATE"],allowedLevels:["Low"],allowedDurations:[5,6],
    recommendation:{type:"ACTIVATE",duration:5,intensity:"Low"},reason:"Recovery limits other choices."};
  const config={sessionKey:"test-session",isCurrent:()=>current,isEligible:()=>allowed,selectionOptions:()=>options,
    buildPlan:s=>plan(s.type,s.duration,s.intensity),onTerminal:(r,key)=>{terminals.push({r,key});return true;},
    onReturn:value=>returns.push(value),now:()=>time,elapsed,formatClock:s=>String(s),canSpeak:()=>false,
    speak:s=>{spoken.push(s);return true;},stopSpeech:()=>{}};
  return {c,doc,win,config,options,trigger,terminals,returns,spoken,
    open:()=>c.open(trigger,config),q:key=>doc.body.children[doc.body.children.length-1].nodes.get(key),
    dialog:()=>doc.body.children[doc.body.children.length-1],
    advance(ms){for(let i=0;i<ms;i+=250){time+=Math.min(250,ms-i);c.tick();}},
    current:v=>{current=v;},allowed:v=>{allowed=v;}};
}
test("actual modal mount: recommended permitted selector, restricted options, exact preview, focus return; no log before Start",()=>{
  const b=browser();assert.ok(b.open());assert.equal(b.c.isBlocking(),true);
  assert.equal(b.q("type").value,"ACTIVATE");assert.equal(b.q("duration").value,"5");assert.equal(b.q("intensity").value,"Low");
  assert.equal(b.q("type").children.find(x=>x.value==="IGNITE").disabled,true);
  assert.equal(b.q("intensity").children.find(x=>x.value==="Hard").disabled,true);
  assert.equal(b.q("duration").children.find(x=>x.value==="10").disabled,true);
  b.q("preview").emit("click");assert.equal(b.q("preview-list").hidden,false);
  assert.equal(b.q("preview-list").childElementCount,5);
  const first=b.q("preview-list").children[0];assert.match(first.children[0].textContent,/30s work \/ 30s recovery/);
  first.open=true;first.emit("toggle");assert.ok(first.children[1].childElementCount);
  b.dialog().emit("cancel");assert.equal(b.c.isBlocking(),false);assert.equal(b.terminals.length,0);assert.equal(b.doc.activeElement,b.trigger);
});
test("actual guided mount: phase display, exact recovery next preview, visibility pause, no auto main workout; idempotent finish",()=>{
  const b=browser();assert.ok(b.open());b.q("start").emit("click");assert.equal(b.q("guided").hidden,false);
  assert.equal(b.q("clock").textContent,"30");b.advance(30000);assert.equal(b.q("phase").textContent,"Recover");
  assert.equal(b.q("next").hidden,false);assert.match(b.q("next").children[0].textContent,/Fixture movement 2/);
  assert.equal(b.q("skip").disabled,true);
  b.doc.visibilityState="hidden";b.doc.emit("visibilitychange");b.advance(5000);
  assert.equal(b.q("phase").textContent,"Paused — resume only when ready");
  b.doc.visibilityState="visible";b.advance(5000);assert.equal(b.q("resume").hidden,false);
  b.q("resume").emit("click");b.advance(1000);
  b.q("finish").emit("click");assert.equal(b.c.isBlocking(),false);assert.equal(b.terminals.length,1);
  assert.equal(b.terminals[0].key,"test-session");assert.equal(b.terminals[0].r.status,"early");
  assert.equal(b.terminals[0].r.elapsedSeconds,31);b.c.cancelActive();assert.equal(b.terminals.length,1);
  assert.deepEqual(b.spoken,[]);assert.equal(b.returns[0].saved,true);
});
test("actual modal hard eligibility/current gates, pagehide stale context cancels without record",()=>{
  const b=browser();b.allowed(false);assert.equal(b.open(),null);
  b.allowed(true);assert.ok(b.open());b.q("start").emit("click");b.advance(250);
  b.current(false);b.win.emit("pagehide");assert.equal(b.c.isBlocking(),false);
  assert.equal(b.terminals.length,0);
  const c=browser();assert.ok(c.open());c.q("start").emit("click");c.advance(1000);
  c.allowed(false);c.advance(250);assert.equal(c.c.isBlocking(),false);assert.equal(c.terminals.length,1);
  assert.equal(c.terminals[0].r.elapsedSeconds,1);
});

// Integration against actual planner in combined checkout or explicitly
// provided isolated engine scratch. Synthetic review records only.
const plannerSource=process.env.CGA_PRIME_PLANNER_TEST_PATH??new URL("../production-source/web/prime-planner.js",import.meta.url).pathname;
const planner=existsSync(plannerSource)?createRequire(import.meta.url)(plannerSource):null;
const patternKeys=["squat","hinge","lunge","push","pull","carry","rotation","gait","balance","landing","deceleration","agility"];
function approvedTestExercise(key,roles,regions,alt,extra={}) {
  const slug=key.toLowerCase().replace(/[^a-z0-9]+/g,"-"),sha="b".repeat(64),instructionSha="c".repeat(64);
  const review=digest=>({status:"PASS",independent:true,exactKey:key,sha256:digest,reviewId:"TEST ONLY synthetic approval"});
  return {key,asset:{path:"/cga-photo-"+slug+".webp",sha256:sha,faceless:true,review:review(sha)},
    instructions:{...info,sha256:instructionSha,review:review(instructionSha)},roles:Array.isArray(roles)?roles:[roles],regions,
    patterns:patternKeys.slice(),blocks:["general"],equipment:["none"],impact:"none",fatigueCost:"low",loaded:false,
    difficulty:1,conditioningBurst:false,supportedBalance:true,alternativeKey:alt,...extra};
}
function actualTestCatalog() {
  const rows=[];
  for(const [name,roles,regions] of [["Raise","raise",["upper","lower"]],["Mobility","mobility",["upper","lower"]],
    ["Core",["core","balance"],["trunk","lower"]],["Activation","activation",["upper","lower"]],["Rehearsal","rehearse",["upper","lower"]]]){
    rows.push(approvedTestExercise("Fixture "+name+" A",roles,regions,"Fixture "+name+" B"),
      approvedTestExercise("Fixture "+name+" B",roles,regions,"Fixture "+name+" A"));
  }
  rows.push(approvedTestExercise("Fixture Burst A","activation",["upper","lower"],"Fixture Burst B",{conditioningBurst:true}),
    approvedTestExercise("Fixture Burst B","activation",["upper","lower"],"Fixture Burst A",{conditioningBurst:true}));
  return rows;
}
function realContext() {
  return {authorization:{authenticated:true,adultEligible:true,screeningStatus:"cleared",coachCleared:true,over45:false,rpeCap:10},
    session:{program:"cobalt",phase:"Growth",block:"hypertrophy",active:false,completed:false,current:true,heavy:false,
      upcomingPatterns:["squat","push"],secondaryPatterns:["hinge"],week:2,day:1},
    readiness:{current:true,score:9,tier:1,occupationTier:1,heavyFatigue:false,symptomatic:false,hardHold:false,restRecommended:false,occupationalHold:false,balanceStable:true},
    workload:{known:true,conditioningPlanned:false,recentHard:false,duplicatePreparation:false},experience:"experienced",equipment:["none","mat","wall"]};
}
test("real planner cross-module: 54 allowed forms exact envelope, recovery, duration and no contacts",{skip:!planner},()=>{
  const context=realContext(),catalog=actualTestCatalog(),options=planner.selectionOptions(context);
  assert.equal(options.ok,true);let count=0;
  for(const type of options.allowedTypes)for(const duration of options.allowedDurations)for(const intensity of options.allowedLevels){
    const result=planner.build(context,{type,duration,intensity},catalog);
    assert.equal(result.ok,true,result.reason);
    const validated=api.validatePlan(result);assert.ok(validated,JSON.stringify({type,duration,intensity}));
    assert.equal(validated.totalSeconds,duration*60);assert.equal(validated.jumpContacts,0);
    assert.equal(validated.phases.reduce((sum,step)=>sum+step.seconds,0),duration*60);
    assert.ok(validated.phases.every((step,i)=>step.phase==="work"?validated.phases[i+1]?.phase==="recovery":step.seconds>=10));
    count++;
  }
  assert.equal(count,54);
});
test("real planner cross-module: mounted selection, repeat terminal, mandatory recovery, protected/held/insufficient catalog",{skip:!planner},()=>{
  const b=browser(),context=realContext(),catalog=actualTestCatalog();
  b.config.selectionOptions=()=>planner.selectionOptions(context);
  b.config.buildPlan=selection=>planner.build(context,selection,catalog);
  assert.ok(b.open());assert.equal(b.q("start").disabled,false);
  const rec=planner.selectionOptions(context).recommendation;assert.equal(b.q("type").value,rec.type);
  b.q("start").emit("click");assert.equal(b.q("guided").hidden,false);
  b.advance(1000);b.q("skip").emit("click");assert.equal(b.q("skip").disabled,true);
  const rest=b.q("clock").textContent;b.q("skip").emit("click");assert.equal(b.q("clock").textContent,rest);
  b.advance(1000);b.q("finish").emit("click");b.q("finish").emit("click");
  assert.equal(b.terminals.length,1);assert.equal(b.terminals[0].r.status,"early");
  assert.equal(b.terminals[0].r.elapsedSeconds,2);
  const protectedContext=realContext();protectedContext.session.block="react";
  const protectedUi=browser();protectedUi.config.selectionOptions=()=>planner.selectionOptions(protectedContext);
  protectedUi.config.buildPlan=selection=>planner.build(protectedContext,selection,catalog);
  assert.ok(protectedUi.open());assert.equal(protectedUi.q("type").children.find(x=>x.value==="IGNITE").disabled,true);
  assert.equal(protectedUi.q("intensity").children.find(x=>x.value==="Hard").disabled,true);
  protectedUi.c.cancelActive();
  const holdContext=realContext();holdContext.authorization.screeningStatus="pending_clearance";
  const holdUi=browser();holdUi.config.selectionOptions=()=>planner.selectionOptions(holdContext);
  holdUi.config.buildPlan=selection=>planner.build(holdContext,selection,catalog);
  assert.equal(holdUi.open(),null);
  const onlyThree=[approvedTestExercise("Dead bug","core",["trunk"],"Heel-dig bridge",{patterns:["balance"]}),
    approvedTestExercise("Heel-dig bridge","activation",["lower","trunk"],"Dead bug",{patterns:["hinge"]}),
    approvedTestExercise("Wall push-up",["activation","rehearse"],["upper"],"Heel-dig bridge",{patterns:["push"]})];
  const emptyUi=browser();emptyUi.config.selectionOptions=()=>planner.selectionOptions(context);
  emptyUi.config.buildPlan=selection=>planner.build(context,selection,onlyThree);
  assert.ok(emptyUi.open());assert.equal(emptyUi.q("start").disabled,true);assert.equal(emptyUi.q("preview").disabled,true);
  emptyUi.q("start").emit("click");assert.equal(emptyUi.q("guided").hidden,true);assert.equal(emptyUi.terminals.length,0);
  emptyUi.c.cancelActive();
});

test("audit adversarial input: Hard target ceiling, Low split, rep ceilings, same split movement/provenance",()=>{
  const hard=plan("IGNITE",5,"Hard");hard.targetRpe=7;
  assert.equal(api.validatePlan(hard),null);
  const low=plan("IGNITE",5,"Medium");low.intensity="Low";low.targetRpe=4;low.maxRpe=4;
  assert.equal(api.validatePlan(low),null);
  for(const repMax of [6,60,0,null]){
    const p=plan();p.phases[0].repMax=repMax;assert.equal(api.validatePlan(p),null);
  }
  const split=plan("IGNITE",5,"Medium");
  assert.ok(api.validatePlan(split));
  for(const mutate of [
    p=>{p.phases[4].exerciseKey=p.phases[5].exerciseKey="Different movement";},
    p=>{p.phases[4].role=p.phases[5].role="different role";},
    p=>{p.phases[4].asset={...guide,sha256:"c".repeat(64)};p.phases[5].asset={...p.phases[4].asset};},
    p=>{p.phases[4].repMax=4;},
    p=>{p.phases[3].asset={...guide,sha256:"d".repeat(64)};},
    p=>{p.phases[3].repMax=1;},
    p=>{p.phases[3].maxHoldSeconds=5;}
  ]){const p=plan("IGNITE",5,"Medium");mutate(p);assert.equal(api.validatePlan(p),null);}
});
test("audit native close event while connected: exactly one early terminal, actual accepted elapsed and blocking cleared",()=>{
  const b=browser();assert.ok(b.open());b.q("start").emit("click");b.advance(1000);
  const dialog=b.dialog();assert.equal(dialog.isConnected,true);
  dialog.close();assert.equal(b.c.isBlocking(),false);assert.equal(b.terminals.length,1);
  assert.equal(b.terminals[0].r.status,"early");assert.equal(b.terminals[0].r.elapsedSeconds,1);
  b.advance(299000);dialog.emit("close");b.c.cancelActive();
  assert.equal(b.terminals.length,1);assert.equal(b.returns.length,1);assert.equal(b.returns[0].saved,true);
});
test("audit native close before queued close event: tick, Start, Resume and Skip fail closed",()=>{
  for(const operation of ["tick","resume","skip"]){
    const b=browser();assert.ok(b.open());b.q("start").emit("click");b.advance(1000);
    if(operation==="resume")b.q("pause").emit("click");
    const dialog=b.dialog();dialog.open=false;assert.equal(dialog.isConnected,true);
    if(operation==="tick")b.advance(250);else b.q(operation).emit("click");
    assert.equal(b.c.isBlocking(),false);assert.equal(b.terminals.length,1);
    assert.equal(b.terminals[0].r.status,"early");assert.equal(b.terminals[0].r.elapsedSeconds,1);
    dialog.emit("close");b.advance(299000);assert.equal(b.terminals.length,1);
  }
  for(const disconnected of [false,true]){
    const b=browser();assert.ok(b.open());const dialog=b.dialog();
    if(disconnected)dialog.isConnected=false;else dialog.open=false;
    b.q("start").emit("click");assert.equal(b.c.isBlocking(),false);assert.equal(b.terminals.length,0);
  }
});
test("audit terminal callback may rerender/cancel synchronously without disposal recursion; resume never replays reps",()=>{
  const b=browser();let terminalCalls=0;
  b.config.onTerminal=()=>{terminalCalls++;b.c.cancelActive();return true;};
  assert.ok(b.open());b.q("start").emit("click");b.advance(1000);
  assert.ok(b.q("movement").children.some(el=>el.textContent.includes("including reps before any pause")));
  b.dialog().close();assert.equal(terminalCalls,1);assert.equal(b.returns[0].result.elapsedSeconds,1);
  assert.equal(b.returns[0].saved,true);assert.equal(b.c.isBlocking(),false);
  const f=fixture();f.c.start(plan());f.advance(1000);f.c.pause();f.c.resume();
  assert.match(f.spoken.at(-1),/Continue only remaining reps\. Do not repeat reps\./);
  assert.equal(f.c.frame().elapsedMs,1000);
});

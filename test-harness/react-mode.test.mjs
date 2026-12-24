import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const source = readFileSync(new URL("../production-source/web/react-mode.js", import.meta.url), "utf8");
function load(globals = {}) {
  const context = vm.createContext(globals);
  vm.runInContext(source + "\n;globalThis.__mode = CGAReactMode;", context);
  return context.__mode;
}
const mode = load();
const baseline = Object.freeze({difficulty:"foundation", maxDifficulty:"foundation",
  durationSeconds:5, mode:"visual", spaceConfirmed:true, stationaryConfirmed:true});
function fake({rng = [0,0,0,0,0,0], ...overrides} = {}) {
  let time=0, id=0, index=0, eligible=true, visible=true, voice=true, speech=true;
  const jobs = new Map(), cues=[], states=[], spoken=[], silences=[];
  const ctl = mode.create({now:()=>time, random:()=>rng[index++ % rng.length],
    schedule:(fn,ms)=>{jobs.set(++id,{fn,at:time+ms}); return id;}, unschedule:key=>jobs.delete(key),
    eligible:()=>eligible, visible:()=>visible, voiceAvailable:()=>voice,
    speak:text=>{spoken.push(text); return speech;}, stopSpeech:()=>silences.push(time),
    onCue:cue=>cues.push(cue), onState:(...args)=>states.push(args), ...overrides});
  function due() { return [...jobs].sort((a,b)=>a[1].at-b[1].at)[0]; }
  function runOne() { const item=due(); if (!item) return false; jobs.delete(item[0]); item[1].fn(); return true; }
  function advance(t) {
    assert.ok(t>=time);
    while (due() && due()[1].at<=t) {time=due()[1].at; runOne();}
    time=t;
  }
  return {ctl,jobs,cues,states,spoken,silences,advance,runOne,due,
    time:t=>{time=t;}, eligible:v=>{eligible=v;}, visible:v=>{visible=v;},
    voice:v=>{voice=v;}, speech:v=>{speech=v;}};
}
const spokenConfig={...baseline,mode:"spoken",audioConfirmed:true};
test("classic script loads with no browser globals, no external I/O primitives or journal mutations",()=>{
  assert.deepEqual(Object.keys(mode),["create","mount","cancelActive"]);
  assert.doesNotMatch(source,/\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|AudioContext|webkitAudioContext|SpeechRecognition|MediaRecorder|localStorage|sessionStorage|indexedDB|mutateCurrent|persist|scheduleJournalSync)\s*[.(]|<audio|new Audio\(|\.play\(|\(\?<([=!])/);
});
test("5-second work deadline after ready delay, no movement before first cue, no repeat, one stop",()=>{
  const f=fake(); assert.equal(f.ctl.start(baseline),true);
  f.advance(999); assert.deepEqual(f.cues,[]);
  f.advance(1000); assert.deepEqual(f.cues,["Left"]);
  f.advance(3800); assert.deepEqual(f.cues,["Left","Right"]);
  f.advance(5999); assert.equal(f.ctl.running(),true);
  f.advance(6000); assert.equal(f.ctl.running(),false);
  assert.deepEqual(f.cues,["Left","Right","Stop"]);
  assert.deepEqual(f.states,[["running","get-ready"],["stopped","expired"]]);
  assert.equal(f.jobs.size,0); f.advance(30000); assert.equal(f.cues.length,3);
});
test("10-second maximum, no more than three directions even with fast qualified setting",()=>{
  const f=fake(); assert.equal(f.ctl.start({...baseline,difficulty:"performance",maxDifficulty:"performance",durationSeconds:10}),true);
  f.advance(10999); assert.equal(f.ctl.running(),true);
  assert.equal(f.cues.length,3);
  assert.ok(f.cues.every((cue,i)=>i===0||cue!==f.cues[i-1]));
  f.advance(11000); assert.equal(f.cues[3],"Stop"); assert.equal(f.ctl.running(),false);
});
test("randomized cue pool and no backward unless Performance explicitly qualifies",()=>{
  const first = (difficulty,allowBackward,rng)=>{
    const f=fake({rng:[rng,0]});f.ctl.start({...baseline,maxDifficulty:"performance",difficulty,allowBackward}); f.advance(1000); return f.cues[0];
  };
  assert.equal(first("foundation",true,.99),"Forward");
  assert.equal(first("athletic",true,.99),"Forward");
  assert.equal(first("performance",false,.99),"Forward");
  assert.equal(first("performance",true,.99),"Backward");
  assert.deepEqual([0,.26,.51,.76].map(v=>first("performance",true,v)),["Left","Right","Forward","Backward"]);
});
test("random Stop ends immediately with no next cue, no repeated stop and no stale callback",()=>{
  const f=fake({rng:[0,0,.99,0]});f.ctl.start(spokenConfig);f.advance(1000);
  const stale=f.due()[1].fn; f.advance(3800);
  assert.deepEqual(f.cues,["Left","Stop"]);assert.deepEqual(f.spoken,["Left","Stop"]);
  assert.deepEqual(f.states[1],["stopped","stop-cue"]);
  assert.equal(f.ctl.stop(),false); stale();f.advance(20000);
  assert.equal(f.jobs.size,0);assert.equal(f.cues.length,2);assert.equal(f.spoken.length,2);
  f.ctl.cancel(); assert.equal(f.silences.length,2); // stop and cancel residual Stop speech
  f.ctl.cancel(); assert.equal(f.silences.length,2);
});
test("manual stop and duplicate start, stale callback cannot mutate restarted bout",()=>{
  const f=fake();assert.equal(f.ctl.start(baseline),true);
  assert.equal(f.ctl.start(baseline),false);
  const stale=f.due()[1].fn;
  assert.equal(f.ctl.stop(),true);assert.equal(f.ctl.stop(),false);
  assert.equal(f.jobs.size,0);assert.equal(f.ctl.start(baseline),true);
  const jobs=f.jobs.size;stale();assert.equal(f.jobs.size,jobs);
  f.advance(1000); assert.deepEqual(f.cues,["Stop","Left"]);
});
test("invalid settings and readiness fail closed",()=>{
  for (const invalid of [
    {durationSeconds:4},{durationSeconds:11},{durationSeconds:5.5},{durationSeconds:"5"},{durationSeconds:Infinity},
    {difficulty:"advanced"},{difficulty:"athletic"},{maxDifficulty:"invalid"},{spaceConfirmed:false},
    {spaceConfirmed:1},{mode:"unrecognized"},{stationaryConfirmed:false},{mode:"spoken"},{mode:"spoken",audioConfirmed:1}
  ]) {
    const f=fake(); assert.equal(f.ctl.start({...baseline,...invalid}),false,JSON.stringify(invalid));
    assert.equal(f.jobs.size,0);assert.equal(f.cues.length,0);assert.equal(f.ctl.running(),false);
  }
  for (const flag of ["eligible","visible"]) {const f=fake(); f[flag](false);assert.equal(f.ctl.start(baseline),false);}
  const f=fake();f.voice(false);assert.equal(f.ctl.start(spokenConfig),false);
});
test("invalid random output and invalid second draw end before emitting movement",()=>{
  for (const rng of [[NaN],[-.01],[1],[Infinity],["0"],[0,NaN]]) {
    const f=fake({rng});assert.equal(f.ctl.start(baseline),true);f.advance(1000);
    assert.deepEqual(f.cues,["Stop"]); assert.equal(f.states[1][1],"unavailable");assert.equal(f.jobs.size,0);
  }
});
test("late pulse ends early, no catchup, clock rollback ends",()=>{
  const f=fake(); f.ctl.start(baseline); f.time(2000);f.runOne();
  assert.deepEqual(f.cues,["Stop"]);assert.equal(f.states[1][1],"timing-interrupted");
  const expiry=fake();expiry.ctl.start(baseline);expiry.time(6000);expiry.runOne();
  assert.deepEqual(expiry.cues,["Stop"]);assert.equal(expiry.states[1][1],"expired");
  const rollback=fake();rollback.ctl.start(baseline);rollback.advance(500);
  rollback.time(100);rollback.runOne();assert.equal(rollback.states[1][1],"clock");
});
test("scheduler and clock failures do not leave an active bout",()=>{
  const badClock=fake({now:()=>NaN});assert.equal(badClock.ctl.start(baseline),false);
  const noSchedule=fake({schedule:()=>null});assert.equal(noSchedule.ctl.start(baseline),false);
  assert.equal(noSchedule.ctl.running(),false);
  const badSchedule=fake({schedule:()=>{throw Error("unavailable");}});
  assert.equal(badSchedule.ctl.start(baseline),false);assert.equal(badSchedule.ctl.running(),false);
});
test("pause/visibility/card disconnect eligibility cancels direction and speech without resuming",()=>{
  for(const flag of ["eligible","visible","voice"]) {
    const f=fake();f.ctl.start(spokenConfig);f.advance(1000);
    const stale=f.due()[1].fn;f[flag](false);f.advance(1100);
    assert.equal(f.ctl.running(),false);assert.equal(f.jobs.size,0);
    assert.deepEqual(f.cues,["Left","Stop"]);assert.deepEqual(f.spoken,["Left"]);
    assert.equal(f.silences.length,1);f[flag](true);stale();f.advance(15000);
    assert.deepEqual(f.cues,["Left","Stop"]);
  }
});
test("failed speech emission cancels instead of falling back to movement",()=>{
  const f=fake();f.ctl.start(spokenConfig);f.speech(false);f.advance(1000);
  assert.equal(f.ctl.running(),false);assert.deepEqual(f.cues,["Stop"]);
  assert.equal(f.states[1][1],"voice-unavailable");assert.equal(f.silences.length,1);
});
test("visual mode never speaks, explicit terminal cancellation stops all pending timers",()=>{
  const f=fake();f.ctl.start(baseline); f.advance(1000);assert.equal(f.ctl.cancel(),true);
  assert.deepEqual(f.spoken,[]); assert.deepEqual(f.silences,[]);assert.equal(f.jobs.size,0);
});
class Target {
  constructor() { this.events=new Map();this.checked=false;this.hidden=false;this.disabled=false;this.value="";this.textContent=""; }
  addEventListener(type,fn) {if(!this.events.has(type))this.events.set(type,new Set());this.events.get(type).add(fn);}
  removeEventListener(type,fn) {this.events.get(type)?.delete(fn);}
  emit(type,detail={}) {for(const fn of [...(this.events.get(type)??[])])fn({stopPropagation(){},...detail});}
}
function browser() {
  let visible=true, eligible=true, voice=true, time=0, seq=0;
  const doc=new Target(), win=new Target(), nodes=new Map(), jobs=new Map(), spoken=[],silenced=[];
  Object.defineProperty(doc,"visibilityState",{get:()=>visible?"visible":"hidden"});
  win.speechSynthesis={cancel:()=>silenced.push(time)};
  const root=new Target();
  root.isConnected=true;
  Object.defineProperty(root,"innerHTML",{set(html){
    for(const m of html.matchAll(/data-react-([\w-]+)/g)) nodes.set(m[1],new Target());
    nodes.get("level").value="foundation";nodes.get("channel").value="visual";
  }});
  root.querySelector=s=>nodes.get(s.match(/data-react-([\w-]+)/)[1]);
  const api=load({document:doc,window:win,SpeechSynthesisUtterance:function(){},
    cgaVoiceOn:()=>voice,cgaSpeak:s=>{spoken.push(s);return true;},performance:{now:()=>time},
    setTimeout:(fn,ms)=>{jobs.set(++seq,{fn,at:time+ms});return seq;},clearTimeout:id=>jobs.delete(id),
    Math:Object.create(Math,{random:{value:()=>0}})});
  function advance(t) {
    while(true) {
      const job=[...jobs].sort((a,b)=>a[1].at-b[1].at)[0];
      if(!job||job[1].at>t)break;
      jobs.delete(job[0]);time=job[1].at;job[1].fn();
    } time=t;
  }
  const get=key=>nodes.get(key);
  return {api,root,doc,win,spoken,silenced,jobs,advance,get,
    eligible:v=>{eligible=v;},visible:v=>{visible=v;},voice:v=>{voice=v;},
    cfg:{isEligible:()=>eligible,durationSeconds:5,maxDifficulty:"foundation"}};
}
test("actual mount entry: visual controls, current-card eligibility, cancel/dispose and listener removal",()=>{
  const b=browser();
  const h=b.api.mount(b.root,b.cfg);assert.ok(h);
  b.get("start").emit("click");assert.equal(h.running(),false);
  b.get("space").checked=true;b.get("stationary").checked=true;
  b.get("start").emit("click");assert.equal(h.running(),true);
  b.advance(1000);assert.equal(b.get("status").textContent,"Left");assert.deepEqual(b.spoken,[]);
  b.root.isConnected=false;b.advance(1100);assert.equal(h.running(),false);assert.equal(b.jobs.size,0);
  b.api.cancelActive();assert.equal(b.doc.events.get("visibilitychange").size,0);
  assert.equal(b.win.events.get("pagehide").size,0);
  assert.equal(b.get("start").disabled,true);
});
test("actual spoken entry requires preference, successful test and explicit heard confirmation",()=>{
  const b=browser(),h=b.api.mount(b.root,b.cfg);
  b.get("channel").value="spoken";b.get("channel").emit("change");
  b.get("space").checked=true;b.get("start").emit("click");assert.equal(h.running(),false);
  b.voice(false);b.get("audio-test").emit("click");assert.equal(b.get("heard").disabled,true);assert.deepEqual(b.spoken,[]);
  b.voice(true);b.get("audio-test").emit("click");assert.deepEqual(b.spoken,["Test cue. Stop."]);
  b.get("heard").checked=true;b.get("start").emit("click");assert.equal(h.running(),true);
  b.advance(1000);assert.deepEqual(b.spoken,["Test cue. Stop.","Left"]);
  b.visible(false);b.doc.emit("visibilitychange");
  assert.equal(h.running(),false);assert.equal(b.jobs.size,0);
  assert.deepEqual(b.spoken,["Test cue. Stop.","Left"]);assert.ok(b.silenced.length>=2);
  b.visible(true);b.advance(20000);assert.equal(b.get("start").disabled,true);
});
test("actual hard stop, navigation and hidden state prevent stale work and remount requires eligibility",()=>{
  const b=browser(),h=b.api.mount(b.root,b.cfg);
  b.get("space").checked=true;b.get("stationary").checked=true;b.get("start").emit("click");
  assert.equal(h.running(),true);b.get("stop").emit("click");assert.equal(h.running(),false);
  assert.equal(b.jobs.size,0);
  b.get("space").checked=true;b.get("stationary").checked=true;b.get("start").emit("click");
  assert.equal(h.running(),true);b.win.emit("hashchange");assert.equal(h.running(),false);
  assert.equal(b.jobs.size,0);b.eligible(false);assert.equal(b.api.mount(b.root,b.cfg),null);
});

// Original program-specific acceptance: all doses, settings, safety and demos;
// browser interleaving is exercised in control-room.check.mjs.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import {assertDemoOrKnownHold} from "./known-demo-hold-contract.mjs";
const web = new URL("../production-source/web/", import.meta.url);
const sources=["program-ignition.js","engine.js","conditioning.js","swaps.js","progression.js","cycles.js","unload.js","exercise-videos.js"].map(f=>readFileSync(new URL(f,web),"utf8")).join("\n;\n");
function load(experience,gear,screening){
  const store=new Map([["triphasic-ignition-settings:ignition",JSON.stringify({experience,gear,conditioningModality:"treadmill"})]]);
  const ctx=vm.createContext({console,localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)},URLSearchParams,...(screening?{screeningCaps:screening}:{})});
  return vm.runInContext(sources+"\n;({getSession,weeks,days,swapChoices,exerciseDemoHeld,exerciseDemoHolds,exerciseVideoPin,exerciseVideoURL,exerciseVideoEmbedURL,exercisePhotoFor,cgaPhotoDemonstrations,exerciseTechniqueCue,exerciseInlineDemoHTML,exerciseVideoLink,exerciseVideoButtonHTML,rpeNextSetSuggestion,rpeDeployPlan,programMeta,journalExercises})",ctx);
}
const fresh=(band,extras={})=>({band,sets:{},cycleVersion:1,...extras});
let count=0;
for (const experience of ["novice","intermediate","experienced"]) for(const gear of [{},{kettlebells:true,medBalls:true,cables:true}]) {
  const api=load(experience,gear);
  assert.equal(api.programMeta.program,"ignition");
  assert.equal(api.weeks.length,8); assert.equal(api.days.length,4);
  for(let w=0;w<8;w++)for(let d=0;d<4;d++)for(const band of ["high","mid","low"]){
    const record=fresh(band);
    const s=api.getSession(w,d,record), es=s.exercises;
    assert(es.length>0);assert.equal(new Set(es.map(e=>e.id)).size,es.length);
    assert(es.every(e=>e.sets>0&&Number.isInteger(e.sets)&&assertDemoOrKnownHold(api,e.name)));
    for (const e of es) for(const alt of api.swapChoices(e)) assertDemoOrKnownHold(api,alt.name);
    assert(es.every(e=>e.cap<=({high:8,mid:7,low:5}[band])));
    if(d===3){assert(s.optional);assert(es.every(e=>e.cap<=3));}
    else {
      assert.equal(es[0].contrastRole,"strength");assert.equal(es[1].contrastRole,"power");
      assert.equal(es[0].sets,es[1].sets);
      assert.equal(es[0].restSeconds,band==="low"?60:120);
      assert.equal(es[1].restSeconds,band==="low"?60:180);
      if(band==="low") assert(es.every(e=>!e.weighted&&!e.plyo));
      if(band!=="high"||experience!=="experienced"||w%4===3) assert(es.every(e=>!e.plyo&&!e.powerLoad));
      if(w%4===3){assert(s.unload);assert(es[0].sets<=2);}
    }
    assert(api.journalExercises(w,d,record).length>=es.length);count++;
  }
}
console.log("PASS "+count+" program sessions across 3 bands, 3 experiences, 2 gear profiles; pins, caps, unload, pair order, rest, and history");
const exp=load("experienced",{kettlebells:true,medBalls:true});
assert.equal(exp.getSession(6,0,fresh("high")).exercises[0].name,"Back squat");
assert.equal(exp.getSession(6,0,fresh("high")).exercises[1].name,"Bodyweight squat jump");
assert.equal(exp.getSession(6,1,fresh("high")).exercises[1].name,"Kettlebell swing");
assert.equal(exp.getSession(6,2,fresh("high")).exercises[1].name,"Medicine-ball chest pass");
assert.equal(exp.getSession(7,0,fresh("high")).exercises[0].unloadSwap,"Goblet squat");
const swing=exp.getSession(6,1,fresh("high")).exercises[1];
assert.equal(exp.rpeNextSetSuggestion(swing,{load:35,reps:5,rpe:4}).direction,"hold");
assert.equal(exp.rpeNextSetSuggestion(swing,{load:35,reps:5,rpe:8}).direction,"down");
const restricted=load("experienced",{kettlebells:true,medBalls:true},{rpeCap:5,bodyweightOnly:true});
assert(restricted.getSession(6,0,fresh("high")).exercises.every(e=>!e.weighted&&!e.plyo&&e.cap<=5));
const aged=load("experienced",{kettlebells:true,medBalls:true},{rpeCap:7});
assert(aged.getSession(6,0,fresh("high")).exercises.every(e=>!e.plyo&&!e.powerLoad));
const tier3=exp.getSession(6,0,fresh("high",{readinessScore:{tier:3,version:"readiness-v2"}}));
assert.equal(tier3.exercises[0].name,"Back squat");assert.equal(tier3.exercises[0].sets,4);assert(!tier3.exercises[1].plyo);
const pain=exp.getSession(6,0,fresh("high",{checkin:{fatigue:[{area:"quads",kind:"pain"}]},adaptations:[{slot:"squat",step:4,kind:"pain"}]}));
assert(pain.exercises.every(e=>!e.contrastPair));
console.log("PASS experienced contrast pairs, power load does not increase, screening and readiness gates, pain removes pair");

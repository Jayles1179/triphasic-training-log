import { readFileSync } from "node:fs";
import vm from "node:vm";
import assert from "node:assert/strict";
const root = new URL("../production-source/web/", import.meta.url);
const ctx = vm.createContext({console,state:{sessions:{}}});
vm.runInContext(["program-rpe.js","swaps.js"].map(f=>readFileSync(new URL(f,root),"utf8")).join("\n")+
  "\n;globalThis.api={getSession,rpeChallengeOptions,swapChoices,performedSwapChoices,swapOptionVisible};",ctx);
const {getSession,rpeChallengeOptions,swapChoices,performedSwapChoices,swapOptionVisible}=ctx.api;
const record={band:"low",anchor:"squat",sets:{"rpe-push-up":{0:{value:12,rpe:4,done:true}}}};
const session=getSession(0,0,record);
const exercise=session.exercises.find(x=>x.id==="rpe-push-up");
const settings={experience:"experienced",gear:{}};
const choices=(r=record,s=session,i=1)=>rpeChallengeOptions(r,s,exercise,i,settings);
assert.equal(choices().length,2);
assert.equal(choices()[1].name,"Step-back push-up burpee");
assert.equal(choices()[1].cap,6);
assert.equal(record.band,"low");
assert.equal(choices(record,session,0).length,0);
assert.equal(choices({...record,finished:"yes"}).length,0);
assert.equal(choices({...record,downgrade:"mid>low"}).length,0);
assert.equal(choices({...record,checkin:{fatigue:[{kind:"pain"}]}}).length,0);
assert.equal(choices({...record,adaptations:[{step:1}]}).length,0);
assert.equal(choices(record,{...session,rpeDeload:true}).length,0);
assert.equal(choices(record,{...session,screeningCaps:{rpeCap:5}}).length,0);
assert.equal(choices({...record,sets:{"rpe-push-up":{0:{value:12,rpe:4,done:true},1:{value:1}}}}).length,0);
assert.equal(choices({...record,sets:{"rpe-push-up":{0:{value:12,done:false}}}}).length,0);
assert.equal(choices({...record,sets:{"rpe-push-up":{0:{value:6,done:true}}}}).length,0);
assert.equal(rpeChallengeOptions(record,session,exercise,1,{experience:"novice",gear:{}}).length,1);
assert.ok(swapChoices(exercise).every(x=>!x.challengeOnly));
assert.ok(performedSwapChoices(exercise).filter(x=>x.challengeOnly).every(x=>!swapOptionVisible(x,exercise.id)));
assert.ok(performedSwapChoices(exercise).some(x=>x.logKey===choices()[1].logKey));
assert.equal(choices({...record,sets:{"rpe-push-up":{0:{value:12,done:true}}}}).length,0);
assert.equal(choices({...record,sets:{"rpe-push-up":{0:{value:12,rpe:6,done:true}}}}).length,0);
console.log("Adaptive Challenge eligibility and history checks passed");

 // Check real program prescriptions rather than manufacturing replacements.
 for (const file of ["program.js","program-megan.js","program-athlete.js","program-functional.js","program-conjugate.js","program-furnace.js"]) {
  const store = new Map();
  const sandbox = vm.createContext({console,state:{week:0,day:0,sessions:{}},localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)}});
  vm.runInContext([file,"engine.js","conditioning.js","swaps.js"].map(f=>readFileSync(new URL(f,root),"utf8")).join("\n")+
    ";globalThis.shared={getSession,weeks,sharedChallengeAllowed,sharedChallengeOptions,swapChoices,performedSwapChoices,rpeSaveSettings:typeof rpeSaveSettings==='function'?rpeSaveSettings:()=>{}};",sandbox);
  const api = sandbox.shared;
  const gear={cables:true,dipBars:true,stabilityBall:true,medicineBall:true,kettlebells:true,treadmill:true,bands:true,pullUp:true,plyoBox:true,medBalls:true};
  const settings={experience:"experienced",gear,conditioningModality:"treadmill"};
  api.rpeSaveSettings(settings);
  let allowed=0,denied=0;
  for(let week=0;week<api.weeks.length;week++)for(let day=0;day<4;day++)for(const band of ["low","mid","high"]) {
   const record={band,anchor:"squat",sets:{}};
   const session=api.getSession(week,day,record);
   for(const ex of session.exercises??[]) {
    const prior={done:true,value:ex.target,rpe:3,...(ex.weighted?{load:20}:{})};
    const logged={...record,sets:{[ex.id]:{0:prior}}};
    const options=api.sharedChallengeOptions(logged,session,ex,1,settings,week);
    assert.ok(api.swapChoices(ex).every(o=>!o.challengeOnly));
    if(!options.length){denied++;continue;}
    allowed++;
    assert.ok(api.sharedChallengeAllowed(logged,session,ex,1,week));
    assert.ok(ex.sets>1 && !ex.fastWork && !ex.conjMain && !ex.plannedSwap && !session.rpeDeload);
    assert.ok(options.every(o=>o.challengeOnly && o.target<=ex.target && o.cap<=6 && o.weighted===ex.weighted));
    assert.ok(options.every(o=>api.performedSwapChoices(ex).some(h=>h.logKey===o.logKey)));
    assert.equal(api.sharedChallengeOptions(logged,session,ex,0,settings,week).length,0);
    assert.equal(api.sharedChallengeOptions({...logged,finished:"yes"},session,ex,1,settings,week).length,0);
    assert.equal(api.sharedChallengeOptions({...logged,checkin:{fatigue:[{kind:"pain"}]}},session,ex,1,settings,week).length,0);
    assert.equal(api.sharedChallengeOptions({...logged,sets:{[ex.id]:{0:{...prior,rpe:undefined}}}},session,ex,1,settings,week).length,0);
    assert.equal(api.sharedChallengeOptions({...logged,sets:{[ex.id]:{0:{...prior,rpe:9}}}},session,ex,1,settings,week).length,0);
    assert.equal(api.sharedChallengeOptions({...logged,sets:{[ex.id]:{0:prior,1:{value:1}}}},session,ex,1,settings,week).length,0);
    assert.equal(api.sharedChallengeOptions(logged,{...session,screeningCaps:{rpeCap:5}},ex,1,settings,week).length,0);
    assert.equal(api.sharedChallengeOptions(logged,{...session,rpeDeload:true},ex,1,settings,week).length,0);
   }
  }
  if(file==="program-furnace.js")assert.equal(allowed,0);
  else assert.ok(allowed>0,file+" lacks eligible slots");
  assert.ok(denied>0,file+" lacks prohibited slots");
  console.log(file+": "+allowed+" compatible later-set cases; "+denied+" unchanged cases");
 }

import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
const root = new URL("../production-source/web/",import.meta.url);
const source = name=>readFileSync(new URL(name,root),"utf8");
function context(files) {
  const ctx=vm.createContext({console});
  vm.runInContext("let state={week:0,day:1,sessions:{}};",ctx);
  for(const file of files) vm.runInContext(source(file),ctx);
  return expr=>vm.runInContext(expr,ctx);
}
test("actual Forged prior 165 at RPE6 does not earn an increase against today's cap5",()=>{
 const run=context(["program.js","swaps.js","screening.js","readiness.js","progression.js"]);
 const result=run(`(()=>{
   const prior=getSession(0,1,{}).exercises.find(e=>e.id==="bench");
   const today=getSession(1,1,{preFlight:{readiness_score:1}}).exercises.find(e=>e.id==="bench");
   const logs={"0-1":{finished:true,volumeVersion:3,sets:{bench:Object.fromEntries(Array.from({length:4},(_,i)=>[i,{load:165,value:3,rpe:6}]))}}};
   const before=JSON.stringify(logs);
   const advice=recommendLift(logs,1,1,today);
   const normal=recommendLift(logs,1,1,getSession(1,1,{}).exercises.find(e=>e.id==="bench"));
   return {prior:prior.cap,today:today.cap,advice,normal,unchanged:before===JSON.stringify(logs)};
 })()`);
 assert.equal(result.prior,7); assert.equal(result.today,5);
 assert.equal(result.advice.weight,160); assert.equal(result.advice.direction,"Reduce");
 assert.equal(result.normal.weight,170); assert.equal(result.normal.direction,"Increase");
 assert.ok(result.unchanged);
});
test("conservative cap helper never increases a lower-cap prescription or overrides an existing reduction",()=>{
 const run=context(["progression.js"]);
 assert.equal(run('capAdjustedStartingLoad(105,100,5,7,[{rpe:6}],5)'),95);
 assert.equal(run('capAdjustedStartingLoad(90,100,5,7,[{rpe:6}],5)'),90);
 assert.equal(run('capAdjustedStartingLoad(105,100,5,7,[{rpe:null}],5)'),100);
 assert.equal(run('capAdjustedStartingLoad(42.5,40,6,8,[{rpe:7}],2.5)'),37.5);
 assert.equal(run('capAdjustedStartingLoad(105,100,7,7,[{rpe:6}],5)'),null);
});
test("delegated template wrapper honors exact-key history and preserves same-cap progression",()=>{
 const run=context(["progression.js"]);
 const out=run(`(()=>{
  const exercise={id:"slot",logKey:"slot:variant",weighted:true,cap:5,perHand:true};
  const prior={id:"slot",cap:7};
  const variant={id:"slot",logKey:"slot:variant",cap:7};
  globalThis.journalExercises=()=>[prior]; globalThis.swapChoices=()=>[variant];
  const record={finished:true,sets:{slot:{0:{load:100,rpe:10}},"slot:variant":{0:{load:40,rpe:6}}}};
  const logs={"0-0":record};
  const advice={weight:42.5,attempted:40,direction:"up",units:" lb",week:1,reason:"seed"};
  const before=JSON.stringify(logs);
  return {lower:capAdjustedTemplateAdvice(logs,0,1,exercise,advice),same:capAdjustedTemplateAdvice(logs,0,1,{...exercise,cap:7},advice),unchanged:before===JSON.stringify(logs)};
 })()`);
 assert.equal(out.lower.weight,37.5); assert.equal(out.lower.direction,"down");
 assert.equal(out.same.weight,42.5); assert.equal(out.same.direction,"up"); assert.ok(out.unchanged);
});
test("actual Full-Body Tiers delegated high-day recommendation respects lower current cap",()=>{
 const run=context(["program-rpe.js","swaps.js","progression.js"]);
 const result=run(`(()=>{
   const high=load=>({finished:true,band:"high",anchor:"squat",sets:{"rpe-squat":[{load,reps:5,rpe:6,done:true}]}});
   const logs={"0-0":high(180),"0-1":high(185)};state.sessions=logs;
   const exercise={id:"rpe-squat",weighted:true,cap:5,target:5};
   return {old:rpeRecommendLift(logs,0,2,exercise),now:recommendLift(logs,0,2,exercise),
     unchanged:recommendLift(logs,0,2,{...exercise,cap:8})};
 })()`);
 assert.equal(result.old.weight,190); assert.equal(result.now.weight,180);
 assert.equal(result.now.direction,"down"); assert.equal(result.unchanged.weight,190);
});

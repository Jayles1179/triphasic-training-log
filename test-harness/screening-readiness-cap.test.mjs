import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
const root=new URL("../production-source/web/",import.meta.url);
const source=n=>readFileSync(new URL(n,root),"utf8");
function context(state=null) {
  const store=new Map();
  const ctx=vm.createContext({console,state:{sessions:{}},localStorage:{
    getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},
    document:{readyState:"complete",querySelector:s=>s==='meta[name="screening"]'?{content:state?JSON.stringify(state):""}:null,getElementById:()=>null,addEventListener:()=>{}}});
  // Exact relative shell order: preflight readiness precedes unload, then
  // screening. The generated readiness-v2 rubric is not invoked with a
  // simple preflight slider record (no rubric stamp).
  for(const f of ["program-rpe.js","engine.js","conditioning.js","swaps.js","progression.js","cycles.js","readiness.js","unload.js","screening.js"])
    vm.runInContext(source(f),ctx);
  return expr=>vm.runInContext(expr,ctx);
}
const record='{sets:{},band:"low",anchor:"press",preFlight:{readiness_score:1}}';
const over45={status:"cleared",coachCleared:false,over45:true};
const slot=run=>run(`getSession(0,0,${record}).exercises.find(e=>e.id==="rpe-push-up")`);
test("actual LOW preflight + screening-created resistance cap follows the lower ceiling",()=>{
 const run=context(over45), ex=slot(run);
 assert.ok(ex); assert.equal(ex.readinessAlternativeCap,5); assert.equal(ex.cap,5);
 assert.equal(ex.weighted,false);
 const swaps=run(`swapChoices(getSession(0,0,${record}).exercises.find(e=>e.id==="rpe-push-up"))`);
 assert.ok(swaps.some(e=>e.weighted)); assert.ok(swaps.every(e=>e.cap<=5));
});
test("fixed and coach-cleared accounts retain the authored uncapped original",()=>{
 for(const meta of [null,{status:"cleared",coachCleared:true,over45:true},{status:"cleared",coachCleared:false,over45:false}]){
   const ex=slot(context(meta)); assert.equal(ex.cap,null); assert.equal(ex.readinessAlternativeCap,5);
 }
});
test("pending/unscreened remain bodyweight-only with RPE <=5",()=>{
 for(const status of ["pending_clearance","unscreened"]){
   const run=context({status,coachCleared:false,over45:true});
   const ex=slot(run); assert.equal(ex.cap,5);
   const choices=run(`swapChoices(getSession(0,0,${record}).exercises.find(e=>e.id==="rpe-push-up"))`);
   assert.ok(choices.every(e=>!e.weighted&&e.cap<=5));
 }
});
test("assessment screening behavior, stricter authored caps, and no-marker sessions remain unchanged",()=>{
 const run=context(over45);
 assert.equal(run('screeningCapExercise({id:"conj-test-deadlift",test:true,weighted:true,unit:"reps",cap:null,readinessAlternativeCap:5},{rpeCap:7}).cap'),7);
 assert.equal(run('screeningCapExercise({id:"x",unit:"reps",cap:4,readinessAlternativeCap:5},{rpeCap:7}).cap'),4);
 assert.equal(run('screeningCapExercise({id:"x",unit:"reps",cap:null},{rpeCap:7}).cap'),7);
 assert.equal(run('screeningCapExercise({id:"x",unit:"reps",cap:null,readinessAlternativeCap:5},{}).cap'),null);
});

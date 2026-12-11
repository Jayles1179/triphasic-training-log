import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const store = new Map();
const ctx = vm.createContext({console,localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)}});
for (const file of ["program-essentials.js","swaps.js"]) vm.runInContext(readFileSync(new URL("../production-source/web/"+file,import.meta.url),"utf8"),ctx);
const api=vm.runInContext("({getSession,rpeNextSetSuggestion,rpeRecommendLift,athLoggedRows})",ctx);
for(let w=0;w<8;w++)for(const band of ["low","mid","high"]){
 for(let d=0;d<3;d++){
  const s=api.getSession(w,d,{sets:{},band});
  assert.equal(s.exercises.length,4);
  assert.equal(s.optional,d===2);
  for(const e of s.exercises){
   assert.ok(e.sets>=1&&e.sets<=2);
   assert.ok(e.cap<=({low:5,mid:6,high:7}[band]));
   if(band==="low")assert.equal(e.weighted,false);
   if(band==="low"||w===3||w===7)assert.equal(e.sets,1);
  }
 }
 const c=api.getSession(w,3,{sets:{},band});
 assert.ok(c.optional&&c.duration>=15&&c.duration<=20);
}
assert.equal(api.getSession(0,0,{band:"high",sets:{},checkin:{fatigue:[{kind:"pain"}]}}).exercises.length,0);
const ex=api.getSession(0,0,{band:"high",sets:{}}).exercises[0];
assert.equal(api.rpeNextSetSuggestion(ex,{load:20,value:8,rpe:5}).direction,"hold");
assert.equal(api.rpeNextSetSuggestion(ex,{load:20,value:8,rpe:9}).direction,"down");
assert.equal(api.rpeNextSetSuggestion(ex,{load:20,value:8,rpe:""}),null);
const rows=api.athLoggedRows({sets:{[ex.id]:{0:{load:20,value:8,rpe:5,done:true}}}},ex);
assert.equal(rows.length,1);
console.log("Foundry Strength: readiness, eight weeks, optional sessions, pain, and journal progression passed.");

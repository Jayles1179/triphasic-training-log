import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
const dir=new URL("../production-source/web/",import.meta.url);
const c=vm.createContext({console});
for(const f of ["program-functional.js","swaps.js"])vm.runInContext(fs.readFileSync(new URL(f,dir),"utf8"),c);
const run=code=>vm.runInContext(code,c);
assert.equal(run("programMeta.program"),"functional");
assert.equal(run("weeks.length"),8);assert.equal(run("days.length"),4);
for(let w=0;w<8;w++)for(const anchor of ["squat","hinge","press"])for(const band of ["high","mid","low"]){
 const s=run(`getSession(${w},0,{anchor:"${anchor}",band:"${band}"})`);
 assert.ok(s.exercises.length>=5);
 assert.equal(new Set(s.exercises.map(e=>e.id)).size,s.exercises.length);
 assert.ok(s.exercises.every(e=>Number.isInteger(e.sets)&&e.sets>0));
 assert.ok(s.exercises.filter(e=>e.weighted).every(e=>e.cap<=({high:8,mid:7,low:6}[band]-(w%4===3?1:0))));
 if(band==="low")assert.ok(s.exercises.every(e=>!e.plyo&&!e.weighted));
 if(w%4===3)assert.ok(s.exercises.every(e=>e.sets<=2));
}
assert.ok(run('getSession(0,0,{anchor:"squat",band:"high"}).exercises.some(e=>e.id==="fp-split")'));
assert.ok(run('getSession(4,0,{anchor:"squat",band:"high"}).exercises.some(e=>e.id==="fp-split")'));
assert.ok(run('getSession(0,0,{anchor:"squat",band:"high"}).exercises.some(e=>e.id==="fp-row")'));
assert.ok(run('getSession(2,0,{anchor:"squat",band:"high"}).exercises.some(e=>e.id==="fp-csrow")'));
assert.ok(run('getSession(0,0,{anchor:"squat",band:"high",adaptations:[{slot:"squat",step:4,kind:"pain"}]}).exercises.every(e=>!athEntrySlots(e,"main").includes("squat"))'));
console.log("PASS functional template: 72 tier sessions, rotation, caps, deload, pain and isolation");
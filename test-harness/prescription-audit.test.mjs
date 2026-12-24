import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
import vm from "node:vm";
const web = new URL("../production-source/web/",import.meta.url);
const read = name => readFileSync(new URL(name,web),"utf8");
function load(program, screening = null) {
  const storage=new Map();
  const c=vm.createContext({console,structuredClone,Date,Math,JSON,Intl,
    localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)},
    document:{readyState:"loading",addEventListener(){},querySelector(){return screening?{content:JSON.stringify(screening)}:null}}});
  c.window=c; c.globalThis=c;
  vm.runInContext([program,"engine.js","conditioning.js","swaps.js","progression.js","cycles.js","readiness.js","unload.js","screening.js"].map(read).join("\n;\n")+
  ';globalThis.api={getSession,activeExercises,swapChoices,days,weeks,cgaBaseWeek,recommendLift}',c);
  // Exercise-card restRecommendation is defined by the actual app source.
  const app=read("app.js"), start=app.indexOf("function restRecommendation("), end=app.indexOf("function workoutClockHTML(",start);
  vm.runInContext(app.slice(start,end)+';globalThis.api.restRecommendation=restRecommendation;',c);
  return c.api;
}
const fresh=(band="mid")=>({sets:{},note:"",band,cycleVersion:1});
for(const program of readdirSync(web).filter(n=>/^program(?:-.*)?\.js$/.test(n))) test(program+" every resolved cycle, day and readiness band",()=>{
  const c=load(program);let rows=0, alternatives=0;
  for(let w=0;w<48;w++) for(let d=0;d<c.days.length;d++) for(const band of ["low","mid","high"]){
    const record=fresh(band), session=c.getSession(w,d,record);
    for(const e of c.activeExercises(session,record)){
      rows++;
      if(e.unit==="reps")assert.ok(Number.isFinite(e.target)&&e.target>0,e.name);
      for(const a of c.swapChoices(e)){
        alternatives++;
        if(a.unit==="reps")assert.ok(Number.isFinite(a.target)&&a.target>0,a.name);
        if(Number.isFinite(e.cap))assert.ok(Number.isFinite(a.cap)&&a.cap<=e.cap,`${e.name} -> ${a.name} cap ${e.cap} -> ${a.cap}`);
      }
    }
  }
  console.log(program, rows, "resolved exercise rows;", alternatives, "alternatives");
  assert.ok(rows>0&&alternatives>0);
});
test("RPE low readiness swap cannot raise effort cap; stronger cap remains stricter",()=>{
  const c=load("program-rpe.js");
  const record={...fresh("low"),preFlight:{readiness_score:1,skipped:false}};
  const e=c.getSession(0,0,record).exercises.find(x=>x.id==="rpe-push-up");
  assert.ok(e, "expected low-readiness press");assert.equal(e.cap,null);assert.equal(e.readinessAlternativeCap,5);
  const a=c.swapChoices(e).find(x=>x.name==="Dumbbell bench press");
  assert.equal(a.cap,5);
  const harder={...e,cap:8,readinessAlternativeCap:undefined};assert.equal(c.swapChoices(harder).find(x=>x.name===a.name).cap,6);
  const resolved=c.activeExercises({exercises:[e]},{swaps:{[e.id]:a.logKey},sets:{}})[0];
  assert.equal(resolved.cap,5);
});
test("Forged exact screenshot power doubles valid; contrast primer has enforceable cap",()=>{
  const c=load("program.js");
  const press=c.getSession(5,1,fresh()).exercises.find(e=>e.id==="bench");
  assert.deepEqual([press.sets,press.target,press.cap],[4,2,8]);
  assert.match(press.detail,/accelerate/);
  const primer=c.getSession(5,0,fresh()).exercises.find(e=>e.id==="squat-primer");
  assert.equal(primer.cap,6);
  assert.ok(c.swapChoices(primer).every(a=>a.cap<=6));
});
test("Tempered ramp UI timer defaults to full heavy-set recovery, speed work stays separate",()=>{
  const c=load("program-conjugate.js");
  const me=c.getSession(0,0,fresh()).exercises.find(e=>e.conjMe);
  assert.ok(me);assert.equal(c.restRecommendation(me).seconds,180);
  const de=c.getSession(0,2,fresh()).exercises.find(e=>e.conjDe);
  assert.ok(de);assert.equal(c.restRecommendation(de).seconds,60);
});

test("new Pre-Flight records prior finite cap only on actual reductions",()=>{
  const c=load("program.js"), record={...fresh(),preFlight:{readiness_score:1,skipped:false}};
  const normal=c.getSession(0,1,fresh()).exercises.find(e=>e.id==="bench");
  const low=c.getSession(0,1,record).exercises.find(e=>e.id==="bench");
  assert.equal(normal.cap,7);assert.equal(low.cap,5);assert.equal(low.readinessCapFrom,7);
  const normalBenchmark=c.getSession(0,0,fresh()).exercises.find(e=>e.id==="broad-jump");
  const lowBenchmark=c.getSession(0,0,record).exercises.find(e=>e.id==="broad-jump");
  assert.equal(lowBenchmark.cap,normalBenchmark.cap);assert.equal(lowBenchmark.readinessCapFrom,undefined);
  const rpe=load("program-rpe.js");
  const push=rpe.getSession(0,0,{...record,band:"low"}).exercises.find(e=>e.id==="rpe-push-up");
  assert.equal(push.cap,null);assert.equal(push.readinessCapFrom,undefined);
  assert.equal(push.readinessAlternativeCap,5);
});

import {test} from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
const source=readFileSync(new URL("../production-source/web/persistent-rest.js",import.meta.url),"utf8");
const context=vm.createContext({});
vm.runInContext(source+";globalThis.clock=cgaRestClock;",context);
const C=context.clock, time=1_000_000;
const mutate=(...args)=>C.mutate(...args).timer;
const Session="0-1", Key="0-1:bench:dumbbell-bench:2";
const make=()=>C.start(Key,Session,90,time);
const key=C.scopeKey("member-abc","cobalt");
const storage=()=>{
  const map=new Map();
  return {map,getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,String(v)),removeItem:k=>map.delete(k)};
};
const journal=()=>({[Session]:{sets:{"bench:dumbbell-bench":{2:{done:true,load:"30",value:"8",rpe:"5"}}},workoutStartedAt:time-1000}});
test("absolute end persists through render, background gap and reload; no duplicate start",()=>{
  const s=storage(), t=make();
  assert.equal(C.remaining(t,time),90000);
  assert.equal(C.remaining(t,time+40000),50000);
  assert.equal(C.start(Key,Session,90,time+40000,t).end,t.end);
  assert.equal(C.save(key,{...t,label:"secret label",load:"30",rpe:"5"},s),true);
  assert.doesNotMatch(s.getItem(key),/secret label|load|rpe/);
  const j=journal(),before=JSON.stringify(j);
  assert.equal(C.remaining(C.restore(key,j,time+40000,s),time+40000),50000);
  assert.equal(JSON.stringify(j),before);
});
test("manual pause freezes and remains independent of workout pause/resume",()=>{
  const p=mutate(make(),"pause",time+10000,"manual");
  assert.equal(p.pauseReason,"manual");
  assert.equal(C.remaining(p,time+900000),80000);
  assert.equal(mutate(p,"pause",time+20000,"workout").pauseReason,"manual");
  assert.equal(mutate(p,"resume",time+900000,"workout").status,"paused");
  const resumed=mutate(p,"resume",time+900000,"manual");
  assert.equal(C.remaining(resumed,time+905000),75000);
});
test("workout pause freezes and only workout resume restarts it",()=>{
  const p=mutate(make(),"pause",time+10000,"workout");
  assert.equal(C.remaining(p,time+100000),80000);
  assert.equal(mutate(p,"resume",time+100000).status,"paused");
  assert.equal(mutate(p,"resume",time+100000,"workout").end,time+180000);
});
test("additive adjustment, legacy retarget, and reset never change prescribed default",()=>{
  const t=make(),adjusted=mutate(t,"adjust",time+10000,15000);
  assert.equal(C.remaining(adjusted,time+10000),95000);
  assert.equal(adjusted.prescribedMs,90000);
  const minus=mutate(adjusted,"adjust",time+10000,-15000);
  assert.equal(C.remaining(minus,time+10000),80000);
  assert.equal(C.remaining(mutate(minus,"reset",time+20000),time+20000),90000);
  const paused=mutate(minus,"pause",time+10000,"manual");
  const pausedReset=mutate(paused,"reset",time+100000);
  assert.equal(pausedReset.status,"paused");
  assert.equal(C.remaining(pausedReset,time+150000),90000);
  assert.equal(C.remaining(mutate(minus,"retarget",time+10000,30000),time+10000),30000);
  assert.equal(C.remaining(mutate(minus,"adjust",time+10000,-100000),time+10000),C.MIN_MS);
  const max=mutate(minus,"adjust",time+10000,C.MAX_MS);
  assert.equal(C.remaining(max,time+10000),C.MAX_MS);
  assert.equal(C.remaining(mutate(max,"adjust",time+10000,NaN),time+10000),C.MAX_MS);
});
test("expiry reports exactly once, and reload of an expired rest is silent complete",()=>{
  const s=storage(),t=make();
  assert.equal(C.tick(t,time+89999).expiredNow,false);
  const ended=C.tick(t,time+90000);
  assert.equal(ended.expiredNow,true);assert.equal(ended.timer.status,"finished");
  assert.equal(C.tick(ended.timer,time+90001).expiredNow,false);
  assert.equal(C.start(Key,Session,90,time+91000,ended.timer).status,"running","a completed set starts a new rest after expiry");
  assert.equal(mutate(ended.timer,"adjust",time+90001,15000).status,"finished");
  const reset=mutate(ended.timer,"reset",time+91000);
  assert.equal(reset.status,"paused");assert.equal(reset.remainingMs,90000);
  C.save(key,t,s);
  const reopened=C.restore(key,journal(),time+100000,s);
  assert.equal(reopened.status,"finished");
  assert.equal(C.tick(reopened,time+100001).expiredNow,false);
});
test("account/program scopes are isolated; invalid scope never maps to default",()=>{
  const s=storage(),t=make();C.save(key,t,s);
  assert.equal(C.restore(C.scopeKey("member-different","cobalt"),journal(),time,s),null);
  assert.equal(C.restore(C.scopeKey("member-abc","athlete"),journal(),time,s),null);
  assert.notEqual(C.scopeKey("a:b","c"),C.scopeKey("a","b:c"));
  assert.equal(C.scopeKey("", "cobalt"),null);
  assert.equal(C.scopeKey("a/b","cobalt"),null);
  assert.equal(C.save(null,t,s),false);
  assert.equal(s.map.size,1);
});
test("restore requires completed unskipped exact log key and unfinished session",()=>{
  const s=storage();
  for(const j of [{}, {[Session]:{finished:"done",sets:journal()[Session].sets}},
      {[Session]:{sets:{"bench:dumbbell-bench":{2:{done:false}}}}},
      {[Session]:{sets:{"bench:dumbbell-bench":{2:{done:true,skipped:true}}}}},
      {[Session]:{sets:{"bench":{2:{done:true}}}}}]) {
    C.save(key,make(),s);
    assert.equal(C.restore(key,j,time+5000,s),null);assert.equal(s.getItem(key),null);
  }
  C.save(key,make(),s);
  assert.equal(C.restore(key,null,time,s),null,"journal not loaded yet");
  assert.ok(s.getItem(key),"loading doesn't delete checkpoint");
});
test("restore after a persisted workout pause reconciles at pause stamp, not reopen time",()=>{
  const s=storage(),j=journal();delete j[Session].workoutStartedAt;j[Session].workoutPausedAt=time+12000;
  C.save(key,make(),s);
  const restored=C.restore(key,j,time+500000,s);
  assert.equal(restored.status,"paused");assert.equal(restored.pauseReason,"workout");
  assert.equal(C.remaining(restored,time+500000),78000);
});
test("reject malformed or unbounded input and storage failures without throwing",()=>{
  const s=storage(),t=make();
  assert.equal(C.start(Key,"other",90,time),null);
  assert.equal(C.start(Key,Session,0,time),null);
  assert.equal(C.start(Key,Session,1801,time),null);
  assert.equal(C.start(Key,Session,90,NaN),null);
  assert.equal(C.validated({...t,end:Infinity}),null);
  assert.equal(C.validated({...t,end:time+C.MAX_MS+1}),null);
  s.setItem(key,"oops");assert.equal(C.restore(key,journal(),time,s),null);
  assert.equal(s.getItem(key),null);
  const bad={getItem(){throw Error()},setItem(){throw Error()},removeItem(){throw Error()}};
  assert.equal(C.save(key,t,bad),false);assert.equal(C.restore(key,journal(),time,bad),null);
  assert.equal(C.remaining(t,time-500000),90000,"backward clock cannot inflate rest");
  const backward=C.tick(t,time-500000);
  assert.equal(backward.timer.status,"paused");
  assert.equal(backward.expiredNow,false);
  assert.equal(mutate(backward.timer,"resume",time-500000).end,time-500000+90000);
  assert.equal(C.save("cga-rest-clock-v1:malformed",t,s),false);
  assert.equal(C.remaining(t,-1),0);
});

test("same-key reuse applies only while running or paused; a finished rest does not block a new prescribed rest",()=>{
  const t=make();
  const ended=C.tick(t,time+90000);
  assert.equal(ended.timer.status,"finished");
  const again=C.start(Key,Session,90,time+91000,ended.timer);
  assert.equal(again.status,"running");
  assert.equal(again.prescribedMs,90000);
  assert.equal(again.end,time+181000);
  assert.equal(C.remaining(again,time+91000),90000);
  assert.equal(C.start(Key,Session,75,time+92000,again).end,again.end,"running same-key rest is reused without retargeting");
  const paused=mutate(again,"pause",time+10000,"manual");
  const reusedPaused=C.start(Key,Session,75,time+20000,paused);
  assert.equal(reusedPaused.status,"paused");
  assert.equal(reusedPaused.remainingMs,paused.remainingMs,"paused same-key rest is reused without retargeting");
});

test("sub-second pause preserves exact balance; a new actual set replaces the old timer",()=>{
  const p=mutate(make(),"pause",time+89500,"manual");
  assert.equal(p.remainingMs,500);
  const resumed=mutate(p,"resume",time+100000);
  assert.equal(resumed.end,time+100500);
  const newSet=C.start("0-1:bench:3",Session,60,time+100000,p);
  assert.equal(newSet.key,"0-1:bench:3");assert.equal(newSet.prescribedMs,60000);
  const s=storage();C.save(key,newSet,s);const other=C.scopeKey("member-other","cobalt");
  C.save(other,make(),s);C.save(key,null,s);
  assert.equal(s.getItem(key),null);assert.ok(s.getItem(other));
});

test("partial rollback after observation cannot inflate, even when newer than original start",()=>{
  const t=make(), observed=C.tick(t,time+45000).timer;
  assert.equal(observed.updatedAt,time+45000);
  assert.equal(C.remaining(observed,time+45000),45000);
  assert.equal(C.remaining(observed,time+30000),45000);
  const rolled=C.tick(observed,time+30000);
  assert.equal(rolled.timer.status,"paused");
  assert.equal(rolled.timer.remainingMs,45000);
  assert.equal(rolled.expiredNow,false);
  const s=storage();
  C.save(key,observed,s);
  const restored=C.restore(key,journal(),time+30000,s);
  assert.equal(restored.status,"paused");
  assert.equal(restored.remainingMs,45000);
  assert.equal(C.tick(restored,time+70000).expiredNow,false);
  assert.equal(mutate(restored,"resume",time+70000).end,time+115000);
});
test("an action at expiry forwards the expiry edge once, not lost or replayed",()=>{
  for(const action of ["pause","reset","adjust","retarget","resume"]){
    const ended=C.mutate(make(),action,time+90000,15000);
    assert.equal(ended.expiredNow,true,action);
    assert.equal(C.tick(ended.timer,time+90001).expiredNow,false,action);
    assert.equal(ended.timer.status,action==="reset"?"paused":"finished");
  }
  const s=storage(), expired=C.mutate(make(),"pause",time+90000);
  C.save(key,expired.timer,s);
  assert.equal(C.tick(C.restore(key,journal(),time+90001,s),time+90001).expiredNow,false);
});
test("preview/control-room uses memory-only timing and never touches storage even with normal key",()=>{
  const s=storage();C.save(key,make(),s);
  let calls=0;
  const forbidden={getItem(){calls++;throw Error()},setItem(){calls++;throw Error()},removeItem(){calls++;throw Error()}};
  const preview={preview:true};
  assert.equal(C.scopeKey("member-abc","cobalt",preview),null);
  assert.equal(C.restore(key,journal(),time,forbidden,preview),null);
  assert.equal(C.save(key,make(),forbidden,preview),false);
  assert.equal(C.save(key,null,forbidden,preview),false);
  assert.equal(C.restore(null,journal(),time,forbidden),null);
  assert.equal(C.save(null,make(),forbidden),false);
  const runtime=C.tick(make(),time+10000).timer;
  assert.equal(C.remaining(runtime,time+10000),80000);
  assert.equal(calls,0);
  assert.equal(C.remaining(C.restore(key,journal(),time,s),time),90000,"preview left real saved state untouched");
});

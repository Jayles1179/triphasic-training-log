import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const source=readFileSync(new URL("../production-source/web/app.js",import.meta.url),"utf8");
new vm.Script(source);
const start=source.indexOf("const cgaFatigueConfig =");
const end=source.indexOf("let cgaFullWorkout",start);
assert.ok(start>=0 && end>start);
const {config, fatigue, trend, reduce}=vm.runInNewContext(source.slice(start,end)+"; ({config:cgaFatigueConfig,fatigue:cgaFatigueState,trend:cgaPerformanceTrend,reduce:cgaReducedLoad})");
const set=(movement,rpe,extra={})=>({movement,rpe,done:true,...extra});
const high=[set("a",8),set("a",8),set("a",8),set("b",8),set("b",8)];
test("five completed high-effort sets across movements trigger; drafts and missing RPE do not",()=>{
  assert.equal(fatigue(high.slice(0,4),config).active,false);
  assert.equal(fatigue(high,config).active,true);
  assert.equal(fatigue(high.map(x=>({...x,movement:"a"})),config).active,false);
  assert.equal(fatigue([...high.slice(0,4),set("b",9,{done:false})],config).active,false);
  assert.equal(fatigue([...high.slice(0,3),set("b",null),...high.slice(3)],config).active,false);
});
test("fatigue increases conservatively and clears after two successful recovery sets",()=>{
  assert.equal(fatigue(high,config).reduction,.05);
  assert.equal(fatigue([...high,set("c",9)],config).reduction,.10);
  assert.equal(fatigue([...high,set("c",7)],config).active,true);
  assert.equal(fatigue([...high,set("c",7),set("c",7,{missed:true})],config).active,true);
  assert.equal(fatigue([...high,set("c",7),set("c",7)],config).active,false);
});
test("load adjustment never increases the original load or overrides a lower suggestion",()=>{
  assert.equal(reduce(135,135,5,45,.05),125);
  assert.equal(reduce(135,115,5,45,.05),115);
  assert.equal(reduce(45,45,5,45,.10),45);
  assert.equal(reduce(NaN,NaN,5,45,.05),null);
});
test("trend requires three comparable completed sessions with falling reps and rising RPE",()=>{
  const sessions=Object.fromEntries([30,27,24].map((value,i)=>[i,{finished:"2026-12-0"+(i+1),sets:{row:{0:{done:true,load:100,value,rpe:7+i}}}}]));
  assert.equal(trend(sessions,"row",config).drop,20);
  sessions[2].sets.row[0].load=90;
  assert.equal(trend(sessions,"row",config),null);
});

import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {checkFatigueDistinction, fatigueHistory, loadFatigueEngine, workout} from "./fatigue-fixture.mjs";
const source=readFileSync(new URL("../production-source/web/app.js",import.meta.url),"utf8");
const {config, fatigue, trend, reduce}=loadFatigueEngine(source);
const now=Date.parse("2026-12-19T12:00:00Z");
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
test("acute fatigue and sustained decline make separate recommendations",()=>{
  checkFatigueDistinction(source);
});
test("trend excludes same-day, short-window and stale history",()=>{
  const history=fatigueHistory();
  assert.equal(trend(history,"row",config,Date.parse("2027-01-22T12:00:00Z")),null);
  history.second.finished="2026-12-15T10:00:00Z";
  assert.equal(trend(history,"row",config,now),null);
  history.first.finished="2026-12-12T12:00:00Z";
  history.second.finished="2026-12-14T12:00:00Z";
  assert.equal(trend(history,"row",config,now),null);
});
test("trend does not skip past recent non-comparable or improving attempts",()=>{
  const history=fatigueHistory();
  const recent="2026-12-17T12:00:00Z";
  for (const attempt of [workout(recent,7,10,{load:90}), workout(recent,7,10,{skipped:true}),
    workout(recent,7,10,{done:false}), workout(recent,7,""), workout(recent,11,7)]) {
    assert.equal(trend({...history,recent:attempt},"row",config,now),null);
  }
  assert.equal(trend({...history,future:workout("2026-12-23T12:00:00Z",11,7)},"row",config,now).drop,20);
});

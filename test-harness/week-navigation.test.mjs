import { readFileSync } from "node:fs";
import { test } from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
const source = readFileSync(new URL("../production-source/web/app.js", import.meta.url), "utf8");
const start = source.indexOf("function weekPlanHTML()");
const end = source.indexOf("function setRecorded(", start);
assert.ok(start >= 0 && end > start);
const weekPlan = source.slice(start, end);
function fixture({ count=5, week=0, day=0, furnace=false, conjugate=false, history={}, legacy=false }={}) {
  const days = Array.from({length:count},(_,i)=>({short:"Day "+(i+1),label:["Full-body","Full-body","Full-body","Conditioning","Circuit"][i]}));
  const phases = [{name:"Block 1 · Build",style:"strength",start:0,end:4},{name:"Block 2 · Peak",style:"power",start:4,end:7},{name:"Unload",style:"unloading",start:7,end:8}];
  const state = {week,day,sessions:history};
  const recordFor = (w,d)=>history[w+"-"+d]??{};
  const context = {days,state,furnaceProgram:furnace,conjugateProgram:conjugate,CGA_CYCLE_WEEKS:8,
    recordFor,sessionStatus:r=>r.finished?"Finished":r.started?"In progress":"Ready",
    cgaCycleOf:w=>Math.floor(w/8),cgaCycleWeek:w=>w%8,cgaPhaseFor:w=>phases.find(p=>w%8>=p.start&&w%8<p.end),
    cgaWeekInfo:()=>({focus:"Train with control"}),currentRecord:()=>recordFor(week,day),
    legacyUnload:()=>legacy,weeks:[{focus:"Earlier unload"}],unloadWeek:0,cgaCyclePhases:()=>phases,
    cgaVisibleCycles:()=>week>=8?[0,1]:[0],cgaWeekLabel:w=>"Week "+(w%8+1),cgaIsUnloadWeek:w=>w%8===7,
    escapeHTML:s=>String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;")
  };
  return vm.runInNewContext(weekPlan+"\nweekPlanHTML()",context);
}
test("compact navigation retains native week disclosure, all five day buttons and selected state",()=>{
  const html=fixture({day:3});
  assert.match(html,/<details id="training-phases"/);
  assert.match(html,/<summary class="week-nav-trigger">/);
  assert.match(html,/class="week-nav-week">Week 1<\/strong>/);
  assert.match(html,/class="week-nav-phase">Block 1 · Build<\/span>/);
  assert.equal((html.match(/data-day="/g)??[]).length,5);
  assert.match(html,/data-day="3" data-status="Ready" aria-pressed="true"/);
  assert.match(html,/week-nav-selected[^]*?<strong>Conditioning<\/strong>/);
  assert.doesNotMatch(html,/Day 4 · Conditioning/);
  assert.equal((html.match(/data-week="/g)??[]).length,8);
});
test("finished and in-progress statuses stay distinguishable and accessible",()=>{
  const html=fixture({day:1,history:{"0-0":{finished:true},"0-1":{started:true}}});
  assert.match(html,/1 of 3 lifting days finished/);
  assert.match(html,/data-day="0" data-status="Finished" aria-pressed="false"/);
  assert.match(html,/data-day="1" data-status="In progress" aria-pressed="true"/);
  assert.match(html,/class="day-status week-nav-sr finished">Finished/);
  assert.match(html,/class="week-nav-selected-status" data-status="In progress">In progress/);
});
test("cycles, unloads, and four-day program counts remain selectable",()=>{
  const html=fixture({count:4,week:15,day:3,furnace:true,history:{"15-3":{finished:true}}});
  assert.match(html,/Cycle 2 · Week 8/);
  assert.match(html,/data-week="15" aria-pressed="true" data-unload="true"/);
  assert.match(html,/1 of 4 circuit days finished/);
  assert.equal((html.match(/data-day="/g)??[]).length,4);
  assert.match(fixture({count:4,conjugate:true}),/0 of 4 lifting days finished/);
  assert.match(fixture({legacy:true}),/Unload \(earlier plan\)/);
});

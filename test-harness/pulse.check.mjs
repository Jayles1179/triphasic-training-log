import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const root=new URL("../production-source/web/",import.meta.url);
const ctx=vm.createContext({console,state:{week:0,day:0},keyFor:()=> "0-0",previewActive:()=>false,escapeHTML:v=>String(v).replaceAll("&","&amp;").replaceAll('"',"&quot;").replaceAll("<","&lt;"),FormData:class {constructor(form){this.form=form} [Symbol.iterator](){return Object.entries(this.form)[Symbol.iterator]();}}});
vm.runInContext(readFileSync(new URL("trainer-coaching.js",root),"utf8"),ctx);
vm.runInContext(readFileSync(new URL("trainer.js",root),"utf8"),ctx);
const html=vm.runInContext('pulseCheckin({fit:"fits",barrier:"none",focus:"none",goal:"maintain",minutes:"",exercise:"",change:"",direction:""},{"":"No specific exercise","squat":"Back squat"},null)',ctx);
assert.match(html,/CGA COACH/);
assert.doesNotMatch(html,/<select/);
for(const name of ["fit","barrier","goal","focus","minutes","exercise"])assert.match(html,new RegExp('name="'+name+'"'));
assert.match(html,/name="goal" value="maintain" checked/);
assert.match(html,/name="barrier" value="pain"/);
assert.match(html,/Stop any movement that causes pain/);
assert.match(html,/<details class="pulse-drawer"\s*>/);
assert.match(html,/APPLY &amp; REVIEW SESSION/);
assert.match(html,/Choose your time available so CGA Coach can match a program/);
const p=vm.runInContext('trainerFormValue({fit:"fits",barrier:"none",goal:"strength",minutes:"20"})',ctx);
assert.equal(p.minutes,"20");assert.equal(p.focus,"none");assert.equal(p.exercise,"");
const missing=vm.runInContext('trainerFormValue({fit:"pivot",barrier:"none",goal:"strength"})',ctx);
assert.equal(missing.minutes,"");
const t=vm.runInContext('trainerFormValue({fit:"tight",barrier:"time",goal:"time",minutes:"20"})',ctx);
assert.equal(t.minutes,"20");
console.log("PASS Pulse renders native choices, collapsed optional details, pain warning, and compatible trainer payload");


const coaching = vm.runInContext(`(() => {
  const profile = {fit:"fits",barrier:"none",focus:"none",goal:"strength",minutes:0,exerciseKey:"",exercise:""};
  const history = [
    {program:"rpe",kind:"workout",effort:9,band:"mid",exercises:[]},
    {program:"rpe",kind:"workout",effort:8,band:"mid",exercises:[]},
    {program:"athlete",kind:"workout",effort:10,band:"low",exercises:[]}
  ];
  const hard = trainerPlan(profile,"rpe",history);
  const pain = trainerPlan({...profile,barrier:"pain"},"rpe",history);
  const other = trainerPlan(profile,"athlete",history);
  const low = trainerPlan(profile,"rpe",[
    {program:"rpe",kind:"workout",band:"low",exercises:[]},
    {program:"rpe",kind:"workout",band:"low",exercises:[]}
  ]);
  const sparse = trainerPlan(profile,"rpe",[{program:"rpe",kind:"workout",exercises:[{id:"squat",sets:[{rpe:9}]}]}]);
  return {hard,pain,other,low,sparse,priorities:Object.keys(trainerPrograms).map(program=>trainerPlan(profile,program,[]).programPriority)};
})()`,ctx);
assert.equal(coaching.hard.tone,"recovery");
assert.match(coaching.hard.evidence,/2 of your last 2 sessions recorded high effort/);
assert.equal(coaching.hard.alternative,null);
assert.match(coaching.hard.next,/Check readiness/);
assert.equal(coaching.pain.tone,"stop");
assert.match(coaching.pain.action,/Stop the movement/);
assert.equal(coaching.pain.programPriority,"");
assert.equal(coaching.pain.alternative,null);
assert.doesNotMatch(coaching.pain.next,/heavier|add load/i);
assert.equal(coaching.other.tone,"plan");
assert.equal(coaching.low.tone,"recovery");
assert.equal(coaching.sparse.tone,"plan");
assert.equal(coaching.priorities.length,13);
assert.ok(coaching.priorities.some(priority=>/strength and power pairs together/.test(priority)));
assert.ok(coaching.priorities.every(Boolean));
assert.ok(coaching.priorities.some(priority=>/full stretched range/.test(priority)));
assert.ok(coaching.priorities.some(priority=>/four 2-minute wall sits/.test(priority)));
assert.equal(new Set(coaching.priorities).size,13);
console.log("PASS Pulse coaching respects pain precedence, repeated effort/readiness signals, program isolation, sparse history and all thirteen program priorities");

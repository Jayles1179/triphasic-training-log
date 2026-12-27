import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import {assertDemoOrKnownHold} from "./known-demo-hold-contract.mjs";
const store = new Map();
const ctx = vm.createContext({console,localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)}});
for (const file of ["program-essentials.js","swaps.js","exercise-videos.js","conditioning.js"]) vm.runInContext(readFileSync(new URL("../production-source/web/"+file,import.meta.url),"utf8"),ctx);
const api=vm.runInContext("({getSession,rpeNextSetSuggestion,athLoggedRows,swapChoices,displayedSwapChoices,substitutedExercise,foundryExerciseCues,rpeSettings,rpeSaveSettings,choicesFor,exerciseDemoHeld,exerciseDemoHolds,exerciseVideoPin,exerciseVideoURL,exerciseVideoEmbedURL,exercisePhotoFor,cgaPhotoDemonstrations,exerciseTechniqueCue,exerciseInlineDemoHTML,exerciseVideoLink,exerciseVideoButtonHTML})",ctx);
const checkedNames = new Set();
function checkInstructions(exercise) {
  const cues = api.foundryExerciseCues[exercise.name];
  assert.ok(cues?.length >= 2, `Missing instructions for ${exercise.name}`);
  assert.ok(exercise.detail.includes(cues[1]), `Prescription and how-to differ for ${exercise.name}`);
  assertDemoOrKnownHold(api,exercise.name);
  checkedNames.add(exercise.name);
}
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
   checkInstructions(e);
   const options = api.swapChoices(e);
   assert.equal(options.length, 3);
   assert.equal(new Set(options.map(choice => choice.name)).size, options.length);
   assert.ok(options.some(choice => !choice.weighted && !choice.needs));
   for (const choice of options) {
     assert.notEqual(choice.name, e.name);
     assert.equal(choice.sets, e.sets);
     assert.equal(choice.target, e.target);
     assert.equal(choice.cap, e.cap);
     assert.equal(choice.perSide, e.perSide);
     assert.equal(choice.unit, e.unit);
     if (!choice.weighted) assert.equal(choice.perHand, false);
     if (band === "low") assert.equal(choice.weighted, false);
     assert.equal(api.substitutedExercise(e, choice.logKey).name, choice.name);
     assert.ok(choice.detail.includes("Rest 60–90 sec"));
     checkInstructions(choice);
   }
  }
 }
 const c=api.getSession(w,3,{sets:{},band});
 assert.ok(c.optional&&c.duration>=15&&c.duration<=20);
 checkInstructions(c.exercises[0]);
}
assert.equal(api.getSession(0,0,{band:"high",sets:{},checkin:{fatigue:[{kind:"pain"}]}}).exercises.length,0);
const ex=api.getSession(0,0,{band:"high",sets:{}}).exercises[0];
assert.equal(api.rpeNextSetSuggestion(ex,{load:20,value:8,rpe:5}).direction,"hold");
assert.equal(api.rpeNextSetSuggestion(ex,{load:20,value:8,rpe:9}).direction,"down");
assert.equal(api.rpeNextSetSuggestion(ex,{load:20,value:8,rpe:""}),null);
const rows=api.athLoggedRows({sets:{[ex.id]:{0:{load:20,value:8,rpe:5,done:true}}}},ex);
assert.equal(rows.length,1);
const settings = api.rpeSettings();
settings.gear.cables = false;
api.rpeSaveSettings(settings);
const row = api.getSession(0, 0, {band:"high", sets:{}}).exercises.find(exercise => exercise.id === "fp-row");
const cableRow = api.swapChoices(row).find(choice => choice.needs === "cables");
assert.ok(!api.displayedSwapChoices(row, row).some(choice => choice.logKey === cableRow.logKey));
assert.ok(api.displayedSwapChoices(row, row).some(choice => !choice.weighted));
const savedRow = api.substitutedExercise(row, cableRow.logKey);
assert.equal(savedRow.name, "Single-arm cable row");
assert.ok(api.displayedSwapChoices(row, savedRow).some(choice => choice.logKey === cableRow.logKey));

for (const [modality, steady, easy] of [
  ["treadmill", "Steady brisk walk", "Easy walk"],
  ["bike", "Steady bike", "Easy spin"],
  ["rower", "Steady row", "Easy row"]
]) {
  for (const [band, name, duration] of [["high", steady, 20], ["mid", steady, 20], ["low", easy, 15]]) {
    const session = api.getSession(0, 3, {band, modality, finished:true, sets:{}});
    assert.equal(session.rpeModality, modality);
    assert.equal(session.duration, duration);
    assert.equal(session.exercises[0].name, name);
    checkInstructions(session.exercises[0]);
  }
  api.rpeSaveSettings({...settings, conditioningModality:modality});
  const {plans} = api.choicesFor("2026-12-11", 0, {});
  assert.deepEqual(Array.from(plans, ([name, minutes]) => [name, minutes]), [[steady, 20], [easy, 15], ["Recovery walk", 15]]);
  for (const [name, target, , detail] of plans) checkInstructions({name, target, detail});
}
const skipped = api.getSession(0, 3, {band:"high", checkin:{fatigue:[{kind:"pain"}]}, sets:{}});
assert.equal(skipped.exercises.length, 0);
console.log(`Foundry Strength: readiness, exercise instructions and alternatives verified for ${checkedNames.size} named movements.`);

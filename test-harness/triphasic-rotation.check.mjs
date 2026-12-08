// Two-week rotations: run the real classic scripts in a VM, compare every
// exercise to the unchanged base prescription, and verify record continuity.
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import assert from "node:assert/strict";
const source = name => readFileSync(new URL("../production-source/web/"+name,import.meta.url),"utf8");
const context = {check:(ok,message)=>assert.ok(ok,message)};
runInNewContext(["program.js","engine.js","swaps.js"].map(source).join("\n"),context);
runInNewContext(`
const rotationExpected = [
  ["Ring row","Inverted barbell row","Seated cable row","Chest-supported dumbbell row"],
  ["DB reverse lunge","Dumbbell split squat","Supported reverse lunge","Low dumbbell step-up"],
  ["Cable lat pulldown","Pull-up","Chin-up","Single-arm cable pulldown"]
];
for(let w=0;w<17;w++) for(let d=0;d<4;d++){
  const record={sets:{}};
  const base=getBaseTriphasicSession(w,d,record);
  const session=getSession(w,d,record);
  const active=activeExercises(session,record);
  check(active.length===base.exercises.length,"exercise count");
  const changed=active.filter((e,i)=>e.name!==base.exercises[i].name);
  check(changed.length===(w>=2&&w<8&&d<3?1:0),"one rotating slot");
  for(let i=0;i<active.length;i++){
    const a=active[i], b=base.exercises[i];
    check(a.id===b.id && a.sets===b.sets && a.target===b.target && a.cap===b.cap && a.unit===b.unit,"dose and slot unchanged");
    if(a.name===b.name) check(JSON.stringify(a)===JSON.stringify(b),"unmodified slot");
  }
  if(d<3&&w<8){
    const id=triphasicAccessoryRotation[d].id;
    const expected=rotationExpected[d][Math.floor(w/2)];
    const slot=active.find(e=>e.id===id);
    check(slot.name===expected,"prescribed variation");
    if(w>=2){
      const original=session.exercises.find(e=>e.id===id);
      const variants=[original,...swapChoices(original)];
      check(variants.length===4,"four legitimate variations");
      for(const selected of variants){
        const options=displayedSwapChoices(original,selected,"power");
        const keys=options.map(exerciseLogKey);
        check(keys.length===3 && new Set(keys).size===3,"three unique alternatives");
        check(!keys.includes(exerciseLogKey(selected)),"current movement is excluded");
        check(variants.every(e=>exerciseLogKey(e)===exerciseLogKey(selected)||keys.includes(exerciseLogKey(e))),"every other movement available");
        for(const option of options){
          check(option.sets===original.sets && option.target===original.target && option.cap===original.cap && option.unit===original.unit,"alternative retains prescription");
          check(exerciseLogKey(substitutedExercise(original,exerciseLogKey(option)))===exerciseLogKey(option),"alternative resolves to its own journal key");
        }
      }
      const saved={sets:{},volumeVersion:3};
      stampPlannedExerciseDefaults(session,saved);
      check(saved.swaps[id]===slot.logKey,"default persisted");
      saved.workoutStartedAt=1;
      saved.sets[slot.logKey]={0:{value:6,load:10,done:true}};
      saved.finished="2026-12-07";
      check(activeExercises(getSession(w,d,saved),saved).find(e=>e.id===id).name===expected,"finished rotation retained");
      check(journalExercises(w,d,saved).flatMap(e=>[e,...swapChoices(e)]).filter(e=>exerciseLogKey(e)===slot.logKey).length===1,"one journal identity");
      const legacy={sets:{[id]:{0:{value:6,load:10}}},finished:"2026-12-06"};
      stampPlannedExerciseDefaults(session,legacy);
      check(!legacy.swaps && activeExercises(getSession(w,d,legacy),legacy).find(e=>e.id===id).name===rotationExpected[d][0],"historic layout preserved");
      const started={sets:{},workoutStartedAt:1};
      check(activeExercises(session,started).find(e=>e.id===id).name===rotationExpected[d][0],"started layout preserved");
      const manual={sets:{},swaps:{[id]:id}};
      stampPlannedExerciseDefaults(session,manual);
      check(activeExercises(session,manual).find(e=>e.id===id).name===rotationExpected[d][0],"manual restore wins");
    }
  }
}
`,context);
console.log("PASS two-week accessory rotation, dose, and historical continuity");

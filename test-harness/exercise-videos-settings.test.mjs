import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
import vm from "node:vm";
const web=new URL("../production-source/web/",import.meta.url);
const read=n=>readFileSync(new URL(n,web),"utf8");
const files=readdirSync(web).filter(n=>/^program(?:-[a-z0-9-]+)?\.js$/.test(n)).sort();
const vid=vm.createContext({URLSearchParams});
vm.runInContext(read("exercise-videos.js")+";globalThis.api={exerciseVideoURL,pinnedExerciseVideos,cgaOriginalDemos,cgaPhotoDemonstrations,cgaDemoPlaceholders,brandedDemoBlocklist};",vid);
const fullGear={cables:true,dipBars:true,stabilityBall:true,medicineBall:true,kettlebells:true,treadmill:true,bands:true,pullUp:true,plyoBox:true,medBalls:true};
const excluded=new Set(["HIGH tier — 20-minute circuit","MID tier — 15-minute circuit","LOW tier — 10-minute circuit"]);
for(const program of files)test("Every generated exercise has a direct demo: "+program,()=>{
 const store=new Map();
 const ctx=vm.createContext({localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)},state:{week:0,day:0,sessions:{}},console:{log:()=>{}}});
 vm.runInContext([program,"baselines.js","cycles.js","progression.js","engine.js","conditioning.js","unload.js","swaps.js"].map(read).join("\n")+";globalThis.api={getSession,weeks,swaps,rpeChallengeSwaps,performedSwapChoices,rpeSaveSettings:typeof rpeSaveSettings!=='undefined'?rpeSaveSettings:()=>{},catalog:typeof conjExerciseCatalog!=='undefined'?conjExerciseCatalog:typeof furExerciseCatalog!=='undefined'?furExerciseCatalog:typeof athExerciseCatalog!=='undefined'?athExerciseCatalog:typeof rpeExerciseCatalog!=='undefined'?rpeExerciseCatalog:()=>({})};",ctx);
 const api=ctx.api,names=new Set();
 const add=e=>{if(e?.name)names.add(e.name)};
 for(const x of Object.values(api.swaps))x.forEach(add);
 for(const x of Object.values(api.rpeChallengeSwaps))x.forEach(add);
 let sessions=0;
 for(const experience of ["novice","intermediate","experienced"])for(const gear of [{},fullGear])for(const modality of ["treadmill","bike","rower"]){
 api.rpeSaveSettings({experience,gear,conditioningModality:modality,maxes:{squat:315,bench:225,deadlift:405},maxKinds:{squat:"single",bench:"single",deadlift:"single"},weakPoints:{squat:"floor",bench:"chest",deadlift:"lockout"}});
 for(const e of Object.values(api.catalog()))add(e);
 for(let w=0;w<api.weeks.length;w++)for(let day=0;day<4;day++)for(const band of ["low","mid","high"])for(const anchor of ["squat","press","hinge"]){
 const ss=api.getSession(w,day,{sets:{},band,anchor});sessions++;
 for(const e of ss.exercises??[]){add(e);api.performedSwapChoices(e).forEach(add)}
 for(const x of ss.conditioning?.plans??[])names.add(x[0]);
 }
 }
 assert.ok(sessions>0&&names.size>0);
 const missing=[...names].filter(n=>!excluded.has(n)&&!Object.hasOwn(vid.api.cgaOriginalDemos,n)&&!Object.hasOwn(vid.api.cgaPhotoDemonstrations,n)&&!/^https:\/\/www\.youtube\.com\/watch\?v=[A-Za-z0-9_-]{11}(?:&t=\d+s)?$/.test(vid.api.exerciseVideoURL(n)??"")); assert.ok(!Object.values(vid.api.pinnedExerciseVideos).some(pin=>vid.api.brandedDemoBlocklist.includes(pin.split("@")[0])),"branded demo id pinned");
 assert.deepEqual(missing,[]);
 console.log(program+": "+sessions+" generated sessions, "+names.size+" names checked");
});

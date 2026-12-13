import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync,readdirSync} from "node:fs";
import vm from "node:vm";
const web=new URL("../production-source/web/",import.meta.url);
const read=p=>readFileSync(new URL(p,web),"utf8");
const files=readdirSync(web).filter(name=>/^program(?:-[a-z0-9-]+)?\.js$/.test(name)).sort();
const context=vm.createContext({console});vm.runInContext(read("exercise-media.js")+"\n"+read("movement-diagrams.js")+"\n;globalThis.__media={exerciseMedia,cgaMovementDiagrams};",context);
const {exerciseMedia:photo,cgaMovementDiagrams:diagram}=context.__media;
const gear={cables:true,dipBars:true,stabilityBall:true,medicineBall:true,kettlebells:true,treadmill:true,bands:true,pullUp:true,plyoBox:true,medBalls:true};
test("Every enumerated program exercise, alternative and conditioning plan has an actual image sequence",()=>{
 const names=new Set(),plans=new Set(),counts={};for(const p of files){
  const store=new Map();const ctx=vm.createContext({console,localStorage:{getItem:k=>store.get(k)||null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)},state:{week:0,day:0,sessions:{}}});
  vm.runInContext([p,"engine.js","conditioning.js","swaps.js"].map(read).join("\n")+";globalThis.__api={getSession,weeks,swaps,swapChoices,performedSwapChoices,choicesFor,furMovements:typeof furMovements!=='undefined'?furMovements:null,rpeSaveSettings:typeof rpeSaveSettings!=='undefined'?rpeSaveSettings:()=>{},catalog:typeof conjExerciseCatalog!=='undefined'?conjExerciseCatalog:typeof furExerciseCatalog!=='undefined'?furExerciseCatalog:typeof athExerciseCatalog!=='undefined'?athExerciseCatalog:typeof rpeExerciseCatalog!=='undefined'?rpeExerciseCatalog:()=>({})};",ctx);
  const api=ctx.__api;let n=0;
  for(const options of Object.values(api.swaps))for(const e of options)names.add(e.name);
  if(api.furMovements)for(const e of Object.values(api.furMovements))names.add(e.name);
  for(const e of Object.values(api.catalog()))if(e.name){names.add(e.name);for(const o of api.performedSwapChoices(e))names.add(o.name);}
  for(const experience of ["novice","intermediate","experienced"])for(const g of [{},gear])for(const modality of ["treadmill","bike","rower"]){
   api.rpeSaveSettings({experience,gear:g,conditioningModality:modality,maxes:{squat:315,bench:225,deadlift:405},maxKinds:{squat:"single",bench:"single",deadlift:"single"},weakPoints:{squat:"floor",bench:"chest",deadlift:"lockout"}});
   for(let w=0;w<api.weeks.length;w++){
    for(const date of ["2026-12-07","2026-12-12","2026-12-13"])for(const plan of api.choicesFor(date,w,{}).plans)plans.add(plan[0]);
    for(let d=0;d<4;d++)for(const band of ["high","mid","low"])for(const anchor of ["squat","press","hinge"]){
      const s=api.getSession(w,d,{sets:{},band,anchor});
      for(const plan of s.conditioning?.plans??[])plans.add(plan[0]);
      for(const e of s.exercises??[]){names.add(e.name);n++;for(const o of api.performedSwapChoices(e))names.add(o.name);}
    }
   }
  }counts[p]=n;
 }
 assert.ok(Object.values(counts).every(n=>n>0),JSON.stringify(counts));
 const missing=[...new Set([...names,...plans])].filter(n=>!photo[n]&&!diagram.get(n));assert.deepEqual(missing,[]);
 let illustrated=0;for(const n of names)if(!photo[n])illustrated++;
 assert.ok(names.size>=333);assert.ok(plans.size>=29);
 console.log("CGA visual coverage: "+names.size+" exercise names ("+illustrated+" local illustrations, "+(names.size-illustrated)+" existing photos), "+plans.size+" conditioning plan names; no missing media.");
 for(const entry of Object.values(diagram.catalog)){
   const m=diagram.get(entry.name);assert.ok(m.images.length>=2);assert.equal(m.images.length,m.labels.length);assert.ok(m.desc.length>=2);
   for(const url of m.images){const svg=decodeURIComponent(url.slice("data:image/svg+xml;charset=utf-8,".length));assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'));assert.ok(svg.endsWith("</svg>"));assert.ok(svg.includes('role="img"'));assert.ok(svg.includes('aria-label="'));assert.ok(svg.includes("<polyline"));assert.ok(svg.includes("<ellipse"));assert.ok((svg.match(/<path /g)||[]).length>=12);assert.ok(!/NaN|undefined/.test(svg));}
 }
});

 test("Side plank rotation has a distinct reach-under phase and correct support geometry",()=>{
 const m=diagram.get("Side plank with rotation");
 assert.deepEqual(Array.from(m.labels),["Side plank","Reach under","Open"]);
 assert.notEqual(m.images[0],m.images[1]);
 const setup=decodeURIComponent(m.images[0]);
 assert.ok(setup.includes('points="44,96 88,110 115,119 143,130"'));
 assert.ok(setup.includes('aria-label="Side plank with rotation — Side plank"'));
 });

 test("Specific exercise variants override nonmatching legacy photographs",()=>{
  for(const name of ["Bodyweight box squat","Sit-to-stand","Bodyweight reverse lunge","Dumbbell push press","Band push-up","Band-resisted push-up","Band crunch","Band face pull","Band pull-through","Band pushdown","Barbell block pull","Supported step-up"]){
    assert.equal(diagram.prefersIllustration(name),true,name);
    const m=diagram.get(name);assert.ok(m&&m.images.length>=3,name);
    assert.ok(m.images.every(x=>x.startsWith("data:image/svg+xml")),name);
    assert.notEqual(m.images[0],m.images[1],name);
  }
  assert.ok(!diagram.prefersIllustration("Barbell bench press"));
  assert.ok(diagram.get("Tempo band-resisted push-up").images.every(x=>x.startsWith("data:image/svg+xml")));
 });

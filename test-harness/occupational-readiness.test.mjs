import test from 'node:test';
import assert from 'node:assert/strict';
import {scoreReadiness,baselineFor} from '../production-source/readiness/scoring.mjs';
import {prescribe} from '../production-source/readiness/prescription.mjs';
import {validateExerciseLibrary} from '../production-source/readiness/library.mjs';
const fixtures=[
  {
    "jobTier": 1,
    "shift": "normal",
    "stress": 1,
    "soreness": 5,
    "acutePain": true,
    "painAreas": [
      "knee"
    ],
    "feelingSick": false,
    "sleepHours": 8,
    "biometric": {
      "source": "apple",
      "hrvType": "SDNN",
      "hrv": 50,
      "rhr": 55,
      "sleepHours": 8
    },
    "baseline": {
      "source": "apple",
      "hrvType": "SDNN",
      "nights": 30,
      "hrvMean": 50,
      "hrvSD": 10,
      "rhrMean": 55
    }
  },
  {
    "jobTier": 3,
    "shift": "normal",
    "stress": 2,
    "soreness": 2,
    "acutePain": false,
    "painAreas": [],
    "feelingSick": false,
    "sleepHours": 8,
    "biometric": {
      "source": "apple",
      "hrvType": "SDNN",
      "hrv": 50,
      "rhr": 55,
      "sleepHours": 6.8
    },
    "baseline": {
      "source": "apple",
      "hrvType": "SDNN",
      "nights": 30,
      "hrvMean": 50,
      "hrvSD": 10,
      "rhrMean": 55
    }
  },
  {
    "jobTier": 2,
    "shift": "brutal",
    "stress": 3,
    "soreness": 3,
    "acutePain": false,
    "painAreas": [],
    "feelingSick": false,
    "sleepHours": 8,
    "biometric": {
      "source": "apple",
      "hrvType": "SDNN",
      "hrv": 50,
      "rhr": 55,
      "sleepHours": 8
    },
    "baseline": {
      "source": "apple",
      "hrvType": "SDNN",
      "nights": 30,
      "hrvMean": 50,
      "hrvSD": 10,
      "rhrMean": 55
    }
  },
  {
    "jobTier": 1,
    "shift": "normal",
    "stress": 4,
    "soreness": 2,
    "acutePain": false,
    "painAreas": [],
    "feelingSick": false,
    "sleepHours": 6,
    "biometric": null,
    "baseline": null
  }
];
for(const [index,total,tier] of [[0,88,3],[1,74,2],[2,65,3],[3,64,2]])test('fixture '+['A','B','C (written conflict rule)','D'][index],()=>{const r=scoreReadiness(fixtures[index]);assert.equal(r.total,total);assert.equal(r.tier,tier);});
test('fixture C: safety override takes precedence over base tier 2',()=>{const r=scoreReadiness(fixtures[2]);assert.equal(r.baseTier,2);assert.equal(r.tier,3);assert.ok(r.overrides.includes("subjective_objective_conflict"));});
test('missing autonomic is not zero',()=>assert.equal(scoreReadiness(fixtures[3]).pillars.autonomic,null));
test('source and HRV metric isolation',()=>{const x=structuredClone(fixtures[0]);x.baseline.hrvType='RMSSD';assert.equal(scoreReadiness(x).pillars.autonomic,null);});
test('sick cannot be upgraded by conflict',()=>assert.equal(scoreReadiness({...fixtures[0],feelingSick:true}).tier,4));
test('early users use 75-point denominator',()=>assert.equal(scoreReadiness({...fixtures[0],daysSinceStart:14}).availableMax,75));
test('step threshold drops one shift row',()=>assert.equal(scoreReadiness({...fixtures[1],nonGymSteps:1500,workdayAverageSteps:1000}).effectiveShift,'hard'));
test('baseline rejects mixed sources, future dates and duplicates',()=>{const cur={date:'2026-12-09',source:'apple',hrvType:'SDNN'};const h=Array.from({length:14},(_,i)=>({date:new Date(Date.UTC(2026,11,8-i)).toISOString().slice(0,10),source:'apple',hrvType:'SDNN',hrv:50,rhr:55}));assert.equal(baselineFor([...h,h[0],{...h[0],source:'other',hrv:500}],cur).nights,14);assert.equal(baselineFor(h.slice(1),cur),null);});
const meta=(pattern,areas,swap=null)=>({movement_pattern:pattern,cns_demand:1,axial_load:1,equipment_tier:'bodyweight',swap_tier3_id:swap,swap_tier4_id:swap,body_area_loaded:areas,laterality:'bilateral',skill_level:'beginner',default_rpe_range:[5,8],est_set_time_sec:120,video_url:null,cue_setup:'Stand tall with feet comfortably apart',cue_execution:'Move smoothly through a comfortable range',cue_tempo:'Keep each repetition slow and controlled'});
test('pain loaded exercise cannot survive without a safe swap',()=>{const lib={squat:meta('squat',['knee'],'box'),box:meta('squat',['knee'])};assert.deepEqual(validateExerciseLibrary(lib),[]);const p=prescribe({exercises:[{id:'squat',sets:4}]},scoreReadiness(fixtures[0]),lib,{resolveSwap:()=>({id:'box'})});assert.equal(p.session.exercises.length,0);});
test('screening cap preserved, planned sets only',()=>{const lib={row:meta('pull_h',[])};const session={exercises:[{id:'row',sets:4,cap:8}]};const p=prescribe(session,{tier:2},lib,{screeningCap:5});assert.equal(p.session.exercises[0].cap,5);assert.equal(p.session.exercises[0].sets,4);assert.equal(session.exercises[0].cap,8);assert.equal(prescribe(session,{tier:2},lib,{started:true}).session,session);});
test('required work cannot be rushed to fit an impossible time budget',()=>{const lib={row:meta('pull_h',[])};const p=prescribe({exercises:[{id:'row',sets:4}]},{tier:1},lib,{minutes:6});assert.equal(p.ready,false);assert.equal(p.requiresTimeTrim,true);});

import { RPE_LIBRARY } from '../production-source/readiness/rpe-library.mjs';
test('curated RPE metadata is valid',()=>assert.deepEqual(validateExerciseLibrary(RPE_LIBRARY),[]));
test('tier 4 keeps already-gentle movements',()=>{const p=prescribe({exercises:[{id:'rpe-dead-bug',sets:4}]},{tier:4},RPE_LIBRARY);assert.equal(p.session.exercises[0].sets,2);assert.equal(p.session.exercises[0].cap,5);});
test('knee flagged in fixture A removes knee-loaded squat',()=>{const p=prescribe({exercises:[{id:'rpe-squat',sets:4},{id:'rpe-dead-bug',sets:4}]},scoreReadiness(fixtures[0]),RPE_LIBRARY,{equipmentTier:'full_gym',skillLevel:'advanced',gear:['barbell','rack'],resolveSwap:(e,k)=>({id:k})});assert.ok(p.session.exercises.every(e=>!RPE_LIBRARY[e.id].body_area_loaded.includes('knee')));assert.ok(p.decisions.some(d=>d.id==='rpe-squat'));});

test('optional work trims before accessory sets; required work and groups stay intact',()=>{
 const library={main:meta('squat',[]),extra:meta('pull_h',[]),optional:meta('core',[])};
 const original={exercises:[{id:'main',sets:2},{id:'extra',sets:3,role:'accessory'},{id:'optional',sets:2,optional:true}]};
 const p=prescribe(original,{tier:1},library,{minutes:13});
 assert.equal(p.ready,true);assert.deepEqual(p.session.exercises.map(e=>[e.id,e.sets]),[['main',2],['extra',2]]);
 assert.equal(original.exercises[2].sets,2);
 const grouped={exercises:[{id:'main',sets:2},{id:'extra',sets:3,role:'accessory',group:'A'}]};
 assert.equal(prescribe(grouped,{tier:1},library,{minutes:9}).ready,false);
});

import {validateReadinessInput,readinessBandLimit,readinessHold,conservativeBand} from '../production-source/readiness/api.mjs';
test('manual API requires explicit answers; rejects foreign account and forged baseline',()=>{
 const good={date:'2026-12-11',jobTier:3,shift:'hard',stress:3,soreness:3,acutePain:false,painAreas:[],feelingSick:false,sleepHours:6};
 assert.equal(validateReadinessInput(good),true);
 assert.equal(validateReadinessInput({...good,userId:'other'}),false);
 assert.equal(validateReadinessInput({...good,baseline:{nights:30}}),false);
 assert.equal(validateReadinessInput({...good,acutePain:true}),false);
 assert.equal(validateReadinessInput({...good,date:'2026-02-31'}),false);
 assert.equal(validateReadinessInput({...good,biometric:{source:'apple',hrvType:'SDNN',hrv:50,rhr:55}}),true);
});
test('occupational band is downgrade-only and pain or illness offers rest',()=>{
 assert.equal(readinessBandLimit(3),'low');assert.equal(conservativeBand('high',3),'low');
 assert.equal(conservativeBand('low',1),'low');assert.equal(readinessHold({acutePain:true},{tier:1}),true);
 assert.equal(readinessHold({feelingSick:true},{tier:1}),true);assert.equal(readinessHold({},{tier:4}),true);
});

import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {readinessRoute} from '../production-source/readiness/api.mjs';
test('real SQLite persistence isolates accounts, prevents forged identity and stores checkin plus result atomically',async()=>{
 const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON');
 const db={prepare(source){const statement=sql.prepare(source);const wrap=(args)=>({run:async()=>statement.run(...args),all:async()=>({results:statement.all(...args)})});return {...wrap([]),bind:(...args)=>wrap(args)};},async batch(statements){sql.exec('BEGIN');try{for(const statement of statements)await statement.run();sql.exec('COMMIT');}catch(e){sql.exec('ROLLBACK');throw e;}}};
 const schema=readFileSync(new URL('../production-source/drizzle/0001_occupational_readiness.sql',import.meta.url),'utf8');
 const url=new URL('https://cga.test/api/occupational-readiness'),json=(data,status=200)=>Response.json(data,{status});
 const input={date:new Date().toISOString().slice(0,10),jobTier:3,shift:'hard',stress:3,soreness:3,acutePain:false,painAreas:[],feelingSick:false,sleepHours:6};
 const post=(payload,origin=url.origin)=>new Request(url,{method:'POST',headers:{Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(payload)});
 assert.equal((await readinessRoute(post({...input,userId:'bob'}),db,'alice',url,json,schema)).status,400);
 assert.equal((await readinessRoute(post(input,'https://foreign.test'),db,'alice',url,json,schema)).status,403);
 const response=await readinessRoute(post(input),db,'alice',url,json,schema);assert.equal(response.status,200);
 const result=await response.json();assert.ok(result.id);assert.ok([1,2,3,4].includes(result.tier));
 assert.equal(sql.prepare('SELECT count(*) AS n FROM daily_readiness_checkins').get().n,1);
 assert.equal(sql.prepare('SELECT count(*) AS n FROM daily_readiness_results').get().n,1);
 assert.equal((await (await readinessRoute(new Request(url),db,'bob',url,json,schema)).json()).checkins.length,0);
 const own=(await (await readinessRoute(new Request(url),db,'alice',url,json,schema)).json()).checkins;assert.equal(own[0].id,result.id);assert.equal(own[0].inputs,undefined);
 const pain=await (await readinessRoute(post({...input,acutePain:true,painAreas:['knee']}),db,'alice',url,json,schema)).json();assert.equal(pain.hold,true);
 sql.close();
});

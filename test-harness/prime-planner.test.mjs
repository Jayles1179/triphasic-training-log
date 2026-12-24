import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url);
const {build,selectionOptions,classify}=require('../production-source/web/prime-planner.js');
// Synthetic fixture names and approvals only. No actual exercise/media is
// certified by this test, or exposed in production.
const patterns=['squat','hinge','lunge','push','pull','carry','rotation','gait','balance','landing','deceleration','agility'];
const review=(key,sha256)=>({status:'PASS',independent:true,exactKey:key,sha256,reviewId:'TEST-ONLY synthetic review'});
function fixture(key,role,regions,altern,opts={}) {
 const slug=key.toLowerCase().replace(/[^a-z0-9]+/g,'-'), sha='b'.repeat(64), inst='c'.repeat(64);
 return {key,asset:{path:'/cga-photo-'+slug+'.webp',sha256:sha,faceless:true,review:review(key,sha)},instructions:{how:'Synthetic fixture instructions',cues:'TEST cue',safety:'TEST only',why:'TEST task relevance',sha256:inst,review:review(key,inst)},roles:Array.isArray(role)?role:[role],regions,patterns:patterns.slice(),blocks:['general'],equipment:['none'],impact:'none',fatigueCost:'low',loaded:false,difficulty:1,conditioningBurst:false,supportedBalance:true,alternativeKey:altern,...opts};
}
const catalog=()=>[
 fixture('Fixture Raise A','raise',['upper','lower'],'Fixture Raise B'),fixture('Fixture Raise B','raise',['upper','lower'],'Fixture Raise A'),
 fixture('Fixture Mobility A','mobility',['upper','lower'],'Fixture Mobility B'),fixture('Fixture Mobility B','mobility',['upper','lower'],'Fixture Mobility A'),
 fixture('Fixture Core Balance A',['core','balance'],['trunk','lower'],'Fixture Core Balance B'),fixture('Fixture Core Balance B',['core','balance'],['trunk','lower'],'Fixture Core Balance A'),
 fixture('Fixture Activation A','activation',['upper','lower'],'Fixture Activation B'),fixture('Fixture Activation B','activation',['upper','lower'],'Fixture Activation A'),
 fixture('Fixture Rehearsal A','rehearse',['upper','lower'],'Fixture Rehearsal B'),fixture('Fixture Rehearsal B','rehearse',['upper','lower'],'Fixture Rehearsal A'),
 fixture('Fixture Burst A','activation',['upper','lower'],'Fixture Burst B',{conditioningBurst:true}),fixture('Fixture Burst B','activation',['upper','lower'],'Fixture Burst A',{conditioningBurst:true})
];
const ctx=()=>({authorization:{authenticated:true,adultEligible:true,screeningStatus:'cleared',coachCleared:true,over45:false,rpeCap:10},session:{program:'cobalt',phase:'Growth',block:'hypertrophy',active:false,completed:false,current:true,heavy:false,upcomingPatterns:['squat','push'],secondaryPatterns:['hinge'],week:2,day:1},readiness:{current:true,score:9,tier:1,occupationTier:1,heavyFatigue:false,symptomatic:false,hardHold:false,restRecommended:false,occupationalHold:false,balanceStable:true},workload:{known:true,conditioningPlanned:false,recentHard:false,duplicatePreparation:false},experience:'experienced',equipment:['none','mat','wall']});
const sel=(type='ACTIVATE',duration=6,intensity='Low')=>({type,duration,intensity});
const hold=(patch={},part='authorization')=>{const c=ctx();Object.assign(c[part],patch);return c;};
function verifySchedule(plan,selection) {
 assert.equal(plan.ok,true,plan.reason); assert.equal(plan.totalSeconds,selection.duration*60);assert.equal(plan.phases.reduce((sum,p)=>sum+p.seconds,0),plan.totalSeconds);assert.equal(plan.jumpContacts,0);assert.equal(plan.completionDoesNotStartWorkout,true);assert.equal(Object.isFrozen(plan),true);assert.equal(Object.isFrozen(plan.phases),true);
 const perSlot=new Map();plan.phases.forEach((p,i)=>{assert.ok(Number.isInteger(p.seconds)&&p.seconds>0);assert.ok(p.asset.path.startsWith('/cga-photo-'));assert.equal(p.asset.sha256.length,64);assert.ok(p.exerciseKey&&p.alternativeKey&&p.exerciseKey!==p.alternativeKey);assert.ok(p.instructions.how&&p.instructions.cues&&p.instructions.safety&&p.instructions.why);assert.equal(p.alternative.key,p.alternativeKey);assert.ok(Object.isFrozen(p));const cur=perSlot.get(p.slot)??[];cur.push(p);perSlot.set(p.slot,cur);if(p.phase==='work'){assert.equal(plan.phases[i+1]?.phase,'recovery');assert.equal(plan.phases[i+1]?.slot,p.slot);assert.ok(plan.phases[i+1].seconds>=10);assert.ok(p.repMax<=5);}});
 assert.equal(perSlot.size,selection.duration);for(const steps of perSlot.values())assert.equal(steps.reduce((n,p)=>n+p.seconds,0),60);
 assert.deepEqual(perSlot.get(0).map(p=>p.seconds),[30,30]);assert.deepEqual(perSlot.get(selection.duration-1).map(p=>p.seconds),[20,40]);
 const bursts=[...perSlot.values()].filter(steps=>steps.length===4);assert.ok(bursts.length<=2);for(const steps of bursts)assert.deepEqual(steps.map(p=>p.seconds),[20,10,20,10]);
 if(selection.type!=='IGNITE'||selection.intensity==='Low')assert.equal(bursts.length,0);
}
test('all 54 type-duration-intensity combinations, exact minutes & frozen validated plans',()=>{
 const c=ctx();const options=selectionOptions(c);assert.deepEqual(options.allowedTypes,['FLOW','ACTIVATE','IGNITE']);assert.deepEqual(options.allowedLevels,['Low','Medium','Hard']);assert.deepEqual(options.allowedDurations,[5,6,7,8,9,10]);
 let n=0;for(const t of options.allowedTypes)for(const d of options.allowedDurations)for(const l of options.allowedLevels){const s=sel(t,d,l);verifySchedule(build(c,s,catalog()),s);n++;}assert.equal(n,54);
});
test('block classification existing 12 programs and REACT; unknown is conservative; protected flags win',()=>{
 const cases=[['triphasic','Eccentric','eccentric'],['triphasic','Isometric','isometric'],['triphasic','Concentric','concentric'],['triphasic','French Contrast','contrast'],['triphasic','Power realization','power'],['alloy','Unload + retest','unload'],['athlete','Block 2 · Deload-leaning','unload'],['cobalt','Growth','hypertrophy'],['conjugate','Week 7 · Sharpen','general'],['essentials','Consolidate','general'],['functional','Strength + power','power'],['furnace','Rolling circuits','conditioning'],['ignition','Convert','power'],['megan','Foundation','general'],['rpe','Block 1 · Build','general'],['tut','unknown','general'],['react','Baseline','react']];
 for(const [program,phase,expected]of cases){const c=ctx();Object.assign(c.session,{program,phase,block:undefined});assert.equal(classify(c.session),expected);const p=selectionOptions(c);assert.equal(p.ok,true);assert.equal(p.block,expected);verifySchedule(build(c,p.recommendation,catalog()),p.recommendation);}
 assert.equal(classify({program:'future',phase:'Power',block:'heavy-upper'}),'general');assert.equal(classify({...ctx().session,phase:'Unload',block:'hypertrophy'}),'unload');
 assert.equal(classify({...ctx().session,phase:'Base',block:undefined,rpeAnchor:'squat'}),'heavy-lower');assert.equal(classify({...ctx().session,phase:'Base',block:undefined,rpeAnchor:'press'}),'heavy-upper');
});
test('PAR-Q+, adult eligibility, authenticated screening, and symptomatic/active hard holds',()=>{
 for(const patch of [{authenticated:false},{adultEligible:false},{screeningStatus:'pending_clearance'},{screeningStatus:'unscreened'},{screeningStatus:undefined},{rpeCap:2},{rpeCap:NaN},{coachCleared:undefined}])assert.equal(build(hold(patch),sel(),catalog()).ok,false);
 for(const patch of [{symptomatic:true},{symptomatic:undefined},{hardHold:true},{restRecommended:true},{occupationalHold:true},{score:2},{tier:4}])assert.equal(build(hold(patch,'readiness'),sel('FLOW',5),catalog()).ok,false);
 for(const patch of [{active:true},{active:undefined},{completed:true},{current:false}])assert.equal(build(hold(patch,'session'),sel('FLOW',5),catalog()).ok,false);
});
test('unknown/stale readiness, workload, equipment, patterns, heavy occupation & recent load only allow short gentle FLOW',()=>{
 const inputs=[hold({current:false},'readiness'),hold({score:undefined},'readiness'),hold({occupationTier:3},'readiness'),hold({tier:3},'readiness'),hold({score:5},'readiness'),hold({heavyFatigue:true},'readiness'),hold({known:false},'workload'),hold({recentHard:true},'workload'),hold({upcomingPatterns:undefined},'session'),{...ctx(),equipment:undefined}];
 for(const c of inputs){const p=selectionOptions(c);assert.deepEqual(p.allowedTypes,['FLOW']);assert.deepEqual(p.allowedLevels,['Low']);assert.deepEqual(p.allowedDurations,[5]);const result=build(c,sel('FLOW',5),catalog());verifySchedule(result,sel('FLOW',5));assert.deepEqual(result.phases.filter(x=>x.slot===2).map(x=>x.seconds),[20,40]);assert.equal(build(c,sel('ACTIVATE',5),catalog()).ok,false);}
});
test('power, REACT, unload, conditioning, current extra workload, heavy and novice restrictions',()=>{
 for(const block of ['contrast','power','react','unload','recovery','conditioning','heavy-lower','heavy-upper','eccentric','isometric','general']){const c=ctx();Object.assign(c.session,{phase:'Base',block});const p=selectionOptions(c);assert.ok(!p.allowedLevels.includes('Hard'));assert.ok(!p.allowedTypes.includes('IGNITE'));assert.equal(build(c,sel('IGNITE',5,'Hard'),catalog()).ok,false);}
 assert.equal(build(hold({conditioningPlanned:true},'workload'),sel('IGNITE',5,'Hard'),catalog()).ok,false);
 assert.equal(build(hold({heavy:true},'session'),sel('IGNITE',5,'Hard'),catalog()).ok,false);
 assert.equal(build({...ctx(),experience:'novice'},sel('ACTIVATE',6,'Hard'),catalog()).ok,false);
 const react=ctx();react.session.program='react';react.workload.duplicatePreparation=true;assert.equal(selectionOptions(react).ok,false);
});
test('supported balance protection, current RPE ceilings including 45+ and readiness cap',()=>{
 const c=ctx();c.authorization.over45=true;c.authorization.coachCleared=false;c.readiness.balanceStable=false;
 const p=selectionOptions(c);assert.ok(!p.allowedLevels.includes('Hard'));assert.ok(p.maxRpe<=5);
 const unsupported=catalog().map(x=>({...x,supportedBalance:false}));assert.equal(build(c,sel(),unsupported).ok,false);
 const result=build(c,sel(),catalog());assert.equal(result.ok,true);assert.ok(result.maxRpe<=4);
 const lower=ctx();lower.authorization.rpeCap=3;const q=build(lower,sel(),catalog());assert.equal(q.ok,true);assert.equal(q.targetRpe,3);assert.equal(build(lower,sel('ACTIVATE',5,'Medium'),catalog()).ok,false);
 const iso=ctx();iso.session.phase='Isometric';const z=build(iso,sel(),catalog());assert.equal(z.ok,true);for(const p of z.phases)if(p.phase==='work')assert.equal(p.maxHoldSeconds,10);
});
test('unapproved, non-faceless, wrong hash/key, missing instruction, missing alternate, unsupported equipment, impact, loaded, duplicate catalog all fail closed',()=>{
 for(const patch of [{impact:'low'},{loaded:true},{fatigueCost:'moderate'},{equipment:['band']},{alternativeKey:'missing key'},{supportedBalance:false}]){
   const c=ctx();c.readiness.balanceStable=false;const bad=catalog().map(x=>({...x,...patch}));assert.equal(build(c,sel(),bad).ok,false);
 }
 for(const mut of [e=>e.asset.faceless=false,e=>e.asset.path='https://example.invalid/test.webp',e=>e.asset.review.status='FAIL',e=>e.asset.review.sha256='d'.repeat(64),e=>e.asset.review.exactKey='different',e=>e.instructions.review.independent=false,e=>e.instructions.why='',e=>e.instructions.review.sha256='e'.repeat(64)]){
   const bad=catalog();bad.forEach(mut);assert.equal(build(ctx(),sel(),bad).ok,false);
 }
 const dupe=catalog();dupe.push(dupe[0]);assert.equal(build(ctx(),sel(),dupe).ok,false);assert.equal(build(ctx(),sel(),[]).ok,false);
 assert.equal(build(ctx(),sel(),catalog().filter(x=>!x.roles.includes('core'))).ok,false);
});
test('deterministic rotation and explicit upcoming movement preference, no arbitrary fallback',()=>{
 const c=ctx();const catalog1=catalog();const a=build(c,sel(),catalog1);const b=build(c,sel(),catalog1.slice().reverse());assert.deepEqual(a,b);
 const shifted=ctx();shifted.session.day=2;const f=build(shifted,sel(),catalog1);assert.notDeepEqual(a.phases,f.phases);
 const mismatched=catalog();mismatched.filter(x=>x.roles.includes('rehearse')).forEach(x=>x.patterns=['rotation']);assert.equal(build(c,sel(),mismatched).ok,false);
});
test('invalid selections refuse rather than silently truncate or upscale',()=>{
 for(const s of [null,sel('HIIT'),sel('FLOW',4),sel('FLOW',11),sel('FLOW',5.5),sel('FLOW',6,'Max')])assert.equal(build(ctx(),s,catalog()).ok,false);
});
test('pure planner does not freeze or mutate caller objects; alternate graph must be closed',()=>{
 const c=ctx(), fixtureCatalog=catalog(), before=JSON.stringify([c,fixtureCatalog]);selectionOptions(c);build(c,sel(),fixtureCatalog);assert.equal(JSON.stringify([c,fixtureCatalog]),before);assert.equal(Object.isFrozen(c.equipment),false);assert.equal(Object.isFrozen(c.session.upcomingPatterns),false);assert.equal(Object.isFrozen(fixtureCatalog),false);
 const broken=catalog();broken.find(x=>x.key==='Fixture Core Balance B').alternativeKey='absent';assert.equal(build(c,sel(),broken).ok,false);
});
test('three existing faceless review names alone do not supply a whole-body primer',()=>{
 // #253 media audit: Dead bug, Heel-dig bridge, Wall push-up. Synthetic
 // approval/instruction fields deliberately assume best case to test coverage,
 // not to certify those actual instruction/asset bytes or expose them.
 const three=[fixture('Dead bug','core',['trunk'],'Heel-dig bridge',{patterns:['balance']}),fixture('Heel-dig bridge','activation',['lower','trunk'],'Dead bug',{patterns:['hinge']}),fixture('Wall push-up',['activation','rehearse'],['upper'],'Heel-dig bridge',{patterns:['push']})];
 const c=ctx();const p=selectionOptions(c);for(const t of p.allowedTypes)for(const d of p.allowedDurations)for(const l of p.allowedLevels)assert.equal(build(c,sel(t,d,l),three).ok,false);
});
test('independent finding 1: alternate must preserve selection, role, pattern, region, and burst schedule',()=>{
 const c=ctx();
 const badBurst=catalog();badBurst.find(x=>x.key==='Fixture Mobility B').conditioningBurst=true;
 // Only mobility candidate A would have selected B as its alternate: B is
 // both disallowed at FLOW/Low and a different schedule class at IGNITE/Hard.
 assert.equal(build(c,sel('FLOW',5,'Low'),badBurst).ok,false);
 assert.equal(build(c,sel('IGNITE',6,'Hard'),badBurst).ok,false);
 const lossRole=catalog();lossRole.find(x=>x.key==='Fixture Core Balance B').roles=['core'];assert.equal(build(c,sel(),lossRole).ok,false);
 const lossRegion=catalog();lossRegion.find(x=>x.key==='Fixture Core Balance B').regions=['lower'];assert.equal(build(c,sel(),lossRegion).ok,false);
 const lossPattern=catalog();lossPattern.find(x=>x.key==='Fixture Rehearsal B').patterns=['rotation'];assert.equal(build(c,sel(),lossPattern).ok,false);
 const raisedDifficulty=catalog();raisedDifficulty.find(x=>x.key==='Fixture Mobility B').difficulty=2;assert.equal(build(c,sel('FLOW',5,'Low'),raisedDifficulty).ok,false);
 for(const s of [sel('FLOW',5,'Low'),sel('IGNITE',10,'Hard')]){
   const pool=catalog(), plan=build(c,s,pool), byKey=new Map(pool.map(x=>[x.key,x]));verifySchedule(plan,s);
   const originals=new Set(),alternates=new Set(),originalRegions=new Set(),alternateRegions=new Set();
   for(const step of plan.phases){const e=byKey.get(step.exerciseKey),a=byKey.get(step.alternativeKey);assert.equal(a.conditioningBurst,e.conditioningBurst);assert.ok(a.difficulty<=e.difficulty);for(const role of e.roles){originals.add(role);assert.ok(a.roles.includes(role));}for(const role of a.roles)alternates.add(role);for(const region of e.regions){originalRegions.add(region);assert.ok(a.regions.includes(region));}for(const region of a.regions)alternateRegions.add(region);for(const pattern of e.patterns)assert.ok(a.patterns.includes(pattern));}
   assert.equal(originals.size,6);assert.equal(alternates.size,6);assert.equal(originalRegions.size,3);assert.equal(alternateRegions.size,3);
 }
});
test('independent finding 2: Hard ceiling 7 is not the target',()=>{
 for(const t of ['FLOW','ACTIVATE','IGNITE']){const plan=build(ctx(),sel(t,6,'Hard'),catalog());assert.equal(plan.ok,true);assert.equal(plan.targetRpe,6);assert.equal(plan.maxRpe,7);}
 const lowCap=ctx();lowCap.authorization.rpeCap=6;assert.equal(build(lowCap,sel('ACTIVATE',6,'Hard'),catalog()).ok,false);
});
test('independent finding 3: unknown template and unverified block only gentle FLOW5 Low difficulty1',()=>{
 const future=ctx();Object.assign(future.session,{program:'future',phase:'Power',block:'hypertrophy'});
 const opts=selectionOptions(future);assert.equal(opts.block,'general');assert.equal(opts.conservative,true);assert.match(opts.reason,/no verified specific preparation mapping/);assert.deepEqual(opts.allowedTypes,['FLOW']);assert.deepEqual(opts.allowedDurations,[5]);assert.deepEqual(opts.allowedLevels,['Low']);assert.deepEqual(opts.recommendation,{type:'FLOW',duration:5,intensity:'Low'});
 for(const t of ['FLOW','ACTIVATE','IGNITE'])for(const d of [5,6,7,8,9,10])for(const l of ['Low','Medium','Hard'])assert.equal(build(future,sel(t,d,l),catalog()).ok,t==='FLOW'&&d===5&&l==='Low');
 assert.equal(build(future,sel('FLOW',5),catalog().map(e=>({...e,difficulty:2}))).ok,false);
});
test('independent finding 4: duplicate preparation or planned conditioning suppresses intensity and burst on every block',()=>{
 for(const block of ['eccentric','isometric','concentric','heavy-lower','heavy-upper','total-strength','hypertrophy','contrast','power','react','conditioning','unload','recovery','general']){
   const c=ctx();Object.assign(c.session,{phase:'Base',block});c.workload.duplicatePreparation=true;const p=selectionOptions(c);
   if(['contrast','power','react'].includes(block)){assert.equal(p.ok,false);continue;}
   assert.equal(p.ok,true);assert.equal(p.allowBurst,false);assert.deepEqual(p.allowedTypes,['FLOW']);assert.deepEqual(p.allowedLevels,['Low']);assert.deepEqual(p.allowedDurations,[5]);assert.match(p.reason,/already included/);assert.equal(build(c,sel('IGNITE',5,'Hard'),catalog()).ok,false);
   const plan=build(c,sel('FLOW',5),catalog());verifySchedule(plan,sel('FLOW',5));assert.equal(plan.phases.some(step=>step.phase==='work'&&step.exerciseKey.includes('Burst')),false);
 }
 const c=ctx();c.workload.conditioningPlanned=true;const p=selectionOptions(c);assert.ok(!p.allowedTypes.includes('IGNITE'));assert.ok(!p.allowedLevels.includes('Hard'));assert.equal(p.allowBurst,false);assert.equal(build(c,sel('IGNITE',6,'Hard'),catalog()).ok,false);
});

test('conditioning overrides generic power style for Furnace and Ignition conditioning day',()=>{
 for(const program of ['furnace','ignition']){const c=ctx();Object.assign(c.session,{program,phase:'Power',power:true,conditioning:true});const p=selectionOptions(c);assert.equal(p.block,'conditioning');assert.ok(!p.allowedTypes.includes('IGNITE'));assert.ok(!p.allowedLevels.includes('Hard'));}
});

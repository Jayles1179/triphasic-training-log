import test from 'node:test';
import assert from 'node:assert/strict';
import {resume} from '../ops/capacity-checkpoints.mjs';
const time='2026-12-24T03:02:00Z',before='2026-12-24T03:01:00Z';
// The fake adapter tests the actual corrected #245 policy, never an injected verdict.
const run=(h,e,n)=>resume(h,e,n);
const base={rev:0,issue:245,branch:'isolated',head:'a'.repeat(40),owner:'Freebuff',reviewer:'Claude',paths:['docs/ops'],attempts:0};
function harness(initial=base){
 let state=structuredClone(initial);
 const h={
  get state(){return structuredClone(state)},patch:{},
  async read(e){const s=structuredClone(state);return {state:s,authority:{...s,source:'simulated authenticated GitHub adapter',at:time,activeClaims:[],eventActor:s.owner,...h.patch}}},
  async compareAndSwap({expectedRev,expectedHead,state:next}){if(state.rev!==expectedRev||state.head!==expectedHead)return false;state=structuredClone(next);return true},
  event(type,id=type){return {type,id,expectedRev:state.rev,expectedHead:state.head,issue:state.issue,branch:state.branch,head:state.head}},
  run(type,id,now=time){return run(h,h.event(type,id),now)}
 };return h;
}
const checkpoint=h=>({...h.state,verified:true,at:before,ref:'synthetic-proof'});
function handoffProof(h){const s=h.state;return {
 candidate:{...s,agent:'Kilo',eligible:true,idle:true,at:time},
 triageInput:{now:time,claim:{...s,agent:s.owner,active:true,ack:true,ackAt:before,capacityPoolVerified:true,capacityPoolId:'1'.repeat(64)},pr:{...s,open:true},otherClaims:[],candidate:{...s,agent:'Kilo',eligible:true,idle:true,ack:true,ackAt:time,independentReviewer:s.reviewer,capacityEvidence:{verified:true,available:true,poolId:'2'.repeat(64),at:time}},checkpoint:{...s,ref:s.checkpoint.ref,verified:true,at:before},release:{...s,by:s.owner,explicit:true,checkpointRef:s.checkpoint.ref,at:before}},
 protectedLock:{...s,at:time,permitted:true,baseHead:'b'.repeat(40)},reviewer:{agent:'Claude',available:true,at:time}
}}
async function prepare(h){h.patch={checkpoint:checkpoint(h)};assert.equal((await h.run('checkpoint')).ok,true);
 h.patch={release:{...h.state,checkpointRef:h.state.checkpoint.ref,version:h.state.checkpoint.version,at:before}};assert.equal((await h.run('release')).ok,true);h.patch=handoffProof(h)}
test('synthetic release, CAS contenders, interrupted resume, ACK, checkpoint',async()=>{
 const h=harness();await prepare(h);
 const e=h.event('handoff','worker-a'),e2=h.event('handoff','worker-b');const outcomes=await Promise.all([run(h,e,time),run(h,e2,time)]);
 assert.equal(outcomes.filter(x=>x.ok).length,1);assert.equal(h.state.owner,'Kilo');assert.equal(h.state.pendingAck,true);assert.equal(h.state.resumeFrom.ref,'synthetic-proof');assert.equal(h.state.resumeFrom.owner,'Freebuff');
 h.patch={};assert.equal((await run(h,e,time)).unchanged,true);
 assert.equal((await run(h,e2,time)).ok,false);
 h.patch={ackAt:time,ack:{handoffId:'wrong',ref:h.state.resumeFrom.ref,head:h.state.resumeFrom.head,version:h.state.resumeFrom.version}};assert.equal((await h.run('ack')).ok,false);h.patch.ack.handoffId=h.state.resumeFrom.handoffId;assert.equal((await h.run('ack')).ok,true);
 h.patch={checkpoint:checkpoint(h)};assert.equal((await h.run('checkpoint','new-checkpoint')).ok,true);
 assert.equal(h.state.checkpoint.owner,'Kilo');
});
test('overlap, stale revision, stale head, no available candidate fail closed',async()=>{
 const h=harness();await prepare(h);
 h.patch.activeClaims=[{issue:246,active:true,paths:['docs/**']}];assert.equal((await h.run('handoff')).ok,false);
 h.patch={...handoffProof(h),candidate:null};assert.equal((await h.run('handoff')).ok,false);
 h.patch=handoffProof(h);assert.equal((await run(h,{...h.event('handoff'),expectedHead:'b'.repeat(40)},time)).ok,false);
 assert.equal((await run(h,{...h.event('handoff'),expectedRev:1},time)).ok,false);
 assert.equal(h.state.owner,'Freebuff');
});
test('auth no blind retry, one changed-credential verification, observed recovery',async()=>{
 const h=harness();h.patch={failure:{...h.state,code:401,at:before,channel:'Claude Action',credentialVersion:'v1'}};
 await h.run('failure');assert.equal((await h.run('reserve_retry')).ok,false);
 h.patch={recovery:{...h.state,channel:'Claude Action',observed:true,at:time,credentialVersion:'v2'}};
 assert.equal((await h.run('reserve_retry')).ok,true);assert.equal((await h.run('reserve_retry','retry2')).ok,false);
 h.patch.recovery.retryEvent='reserve_retry';h.patch.recovery.verified=true;h.patch.recovery.at='2026-12-24T03:02:01Z';
 assert.equal((await h.run('recovered','recovered','2026-12-24T03:02:01Z')).ok,true);assert.equal(h.state.hold,null);
});
test('quota requires authoritative cooldown or observed recovery',async()=>{
 const h=harness();h.patch={failure:{...h.state,code:429,at:before,channel:'provider',retryAt:'2026-12-24T03:03:00Z',authoritative:false}};
 await h.run('failure');assert.equal((await h.run('reserve_retry')).ok,false);
 h.patch={recovery:{...h.state,channel:'provider',observed:true,at:time}};
 assert.equal((await h.run('reserve_retry')).ok,true);
 const h2=harness();h2.patch={failure:{...h2.state,code:429,at:before,channel:'provider',retryAt:'2026-12-24T03:03:00Z',authoritative:true}};
 await h2.run('failure');h2.patch={};assert.equal((await h2.run('reserve_retry')).ok,false);
 assert.equal((await h2.run('reserve_retry','after-quota','2026-12-24T03:04:00Z')).ok,true); // adapter's evidence timestamp still older but valid; see explicit now below
});
test('transient retries bounded and increasing',async()=>{
 const h=harness();let t=Date.parse(time);
 for(let i=0;i<3;i++){t+=1;let n=new Date(t).toISOString();h.patch={failure:{...h.state,code:503,at:n,channel:'provider',retryEvent:h.state.retry?.event},at:n};assert.equal((await h.run('failure','f'+i,n)).ok,true);
 assert.equal((await h.run('reserve_retry','early'+i,n)).ok,false);
 t=h.state.hold.until; n=new Date(t).toISOString();h.patch={at:n};assert.equal((await h.run('reserve_retry','r'+i,n)).ok,true);}
 const n=new Date(t+1).toISOString();h.patch={failure:{...h.state,code:503,at:n,channel:'provider',retryEvent:h.state.retry?.event},at:n};await h.run('failure','f4',n);
 const next=new Date(h.state.hold.until).toISOString();h.patch={at:next};assert.equal((await h.run('reserve_retry','r4',next)).ok,false);
});

test('duplicate retry reservations and replayed auth observations cannot reset budget',async()=>{
 const h=harness();h.patch={failure:{...h.state,code:401,at:before,channel:'Claude Action',credentialVersion:'v1'}};await h.run('failure');
 h.patch={recovery:{...h.state,channel:'Claude Action',observed:true,at:time,credentialVersion:'v2'}};
 const e=h.event('reserve_retry','reserve');assert.equal((await run(h,e,time)).ok,true);assert.equal((await run(h,e,time)).unchanged,true);
 assert.equal((await h.run('reserve_retry','another')).ok,false);
 const t='2026-12-24T03:02:01Z';h.patch={failure:{...h.state,code:401,at:t,channel:'Claude Action',credentialVersion:'v2',retryEvent:'reserve'}};
 assert.equal((await h.run('failure','f2',t)).ok,true);assert.equal(h.state.attempts,1);
 h.patch.failure.at='2026-12-24T03:02:02Z';assert.equal((await h.run('failure','dup','2026-12-24T03:02:02Z')).unchanged,true);
 h.patch={recovery:{...h.state,channel:'Claude Action',observed:true,at:'2026-12-24T03:02:03Z',credentialVersion:'v2'}};
 assert.equal((await h.run('reserve_retry','repeat','2026-12-24T03:02:03Z')).ok,false);
});
test('lost CAS response readback never permits dispatch; unknown identities and aliases rejected',async()=>{
 const h=harness();await prepare(h);
 h.patch.candidate.agent='Unknown';h.patch.triageInput.candidate.agent='Unknown';assert.equal((await h.run('handoff')).ok,false);
 h.patch=handoffProof(h);const cas=h.compareAndSwap;h.compareAndSwap=async x=>{await cas(x);throw Error('lost response')};
 const r=await h.run('handoff');assert.equal(r.unchanged,true);assert.equal(r.dispatch,false);assert.equal(h.state.owner,'Kilo');
 const alias=harness({...base,owner:'Ren'});await prepare(alias);assert.equal((await alias.run('handoff')).ok,false);
});

test('consumer holds revoked protected lock and newer unverified FAIL',async()=>{
 const h=harness();await prepare(h);h.patch.protectedLock.permitted=false;
 assert.equal((await h.run('handoff')).ok,false);h.patch=handoffProof(h);
 h.patch.triageInput.reviews=[{...h.state,reviewer:'Claude',verdict:'FAIL',verified:false,at:time}];
 assert.equal((await h.run('handoff')).ok,false);
});

test('simulated quota exhaustion auto-releases only a preauthorized durable checkpoint; replacement resumes; old agent cannot steal it',async()=>{
 const h=harness();const cp=checkpoint(h);cp.quotaHandoffConsent={verified:true,owner:'Freebuff',head:h.state.head,checkpointRef:cp.ref,remoteClean:true,ref:'synthetic-prior-consent',at:before};
 h.patch={checkpoint:cp};assert.equal((await h.run('checkpoint')).ok,true);
 h.patch={failure:{...h.state,code:429,at:before,channel:'provider',verified:true}};
 assert.equal((await h.run('failure')).ok,true);assert.equal(h.state.release.reason,'verified_quota_with_prior_consent');
 h.patch=handoffProof(h);h.patch.triageInput.release.at=h.state.release.at;h.patch.triageInput.release.consentRef=h.state.release.consentRef;
 h.patch.triageInput.failures=[{...h.state,agent:'Freebuff',role:'builder',source:'provider',code:429,at:time}];
 assert.equal((await h.run('handoff','auto-replace')).ok,true);assert.equal(h.state.owner,'Kilo');assert.equal(h.state.resumeFrom.ref,cp.ref);
 const oldEvent={...h.event('ack','old-reset'),expectedRev:1};assert.equal((await run(h,oldEvent,time)).ok,false);
 h.patch={ackAt:time,ack:{handoffId:h.state.resumeFrom.handoffId,ref:cp.ref,head:h.state.resumeFrom.head,version:h.state.resumeFrom.version}};
 assert.equal((await h.run('ack')).ok,true);h.patch={checkpoint:checkpoint(h)};
 assert.equal((await h.run('checkpoint','replacement-progress')).ok,true);assert.equal(h.state.checkpoint.owner,'Kilo');
 const noConsent=harness();noConsent.patch={checkpoint:checkpoint(noConsent)};await noConsent.run('checkpoint');
 noConsent.patch={failure:{...noConsent.state,code:429,at:before,channel:'provider',verified:true}};await noConsent.run('failure');assert.equal(noConsent.state.release,null);
});

test('reducer blocks overlapping path aliases in both authoritative and triage claims',async()=>{
 const h=harness();await prepare(h);
 for(const path of ['./docs/ops','docs//ops','docs/./ops',' docs/ops','docs/ops ','docs/','docs/**']){
  const other={issue:246,agent:'Ren',active:true,paths:[path]};
  h.patch={...handoffProof(h),activeClaims:[other]};assert.equal((await h.run('handoff')).ok,false,path);
  h.patch=handoffProof(h);h.patch.triageInput.otherClaims=[other];assert.equal((await h.run('handoff')).ok,false,path);
 }
 assert.equal(h.state.owner,'Freebuff');
});

test('reducer cannot handoff across issues with auditor auth hold; only verified current channel recovery clears',async()=>{
 const h=harness();await prepare(h);
 for(const issue of [246,undefined]){
  h.patch=handoffProof(h);h.patch.triageInput.failures=[{role:'auditor',agent:'Claude',issue,source:'Claude Action',at:'2026-12-20T00:00:00Z',code:401}];
  assert.equal((await h.run('handoff')).ok,false);
  const recovery={role:'auditor',agent:'Claude',source:'Claude Action',at:time,confirmed:true,observed:true,verified:true};
  for(const bad of [{verified:false},{observed:false},{source:'manual app'},{at:'2026-12-21T00:00:00Z'}]){
   h.patch.triageInput.recoveries=[{...recovery,...bad}];assert.equal((await h.run('handoff')).ok,false);
  }
  h.patch.triageInput.failures[0].source=undefined;assert.equal((await h.run('handoff')).ok,false);
 }
 h.patch=handoffProof(h);h.patch.triageInput.failures=[{role:'auditor',agent:'Claude',issue:246,source:'Claude Action',at:before,code:401}];
 h.patch.triageInput.recoveries=[{role:'auditor',agent:'Claude',source:'Claude Action',at:time,confirmed:true,observed:true,verified:true}];
 assert.equal((await h.run('handoff')).ok,true);assert.equal(h.state.owner,'Kilo');
});

test('simultaneous distinct quota holds allow one reserved successor; duplicate event and unknown or occupied capacity hold',async()=>{
 const a=harness({...base,issue:998,branch:'synthetic-a'});
 const b=harness({...base,issue:999,branch:'synthetic-b',owner:'Codex',paths:['web/other']});
 await Promise.all([prepare(a),prepare(b)]);
 for(const h of [a,b]) h.patch={failure:{...h.state,code:429,at:before,channel:'synthetic-provider',verified:true}};
 assert.deepEqual((await Promise.all([a.run('failure','quota-a'),b.run('failure','quota-b')])).map(r=>r.ok),[true,true]);
 a.patch=handoffProof(a);b.patch=handoffProof(b);
 b.patch.candidate.idle=undefined;b.patch.triageInput.candidate.idle=undefined;
 assert.equal((await b.run('handoff','unknown-capacity')).ok,false);
 const event=a.event('handoff','reserve-once');assert.equal((await run(a,event,time)).ok,true);
 const rev=a.state.rev;assert.equal((await run(a,event,time)).unchanged,true);assert.equal(a.state.rev,rev);
 b.patch=handoffProof(b);
 const occupied={...a.state,agent:'Ren',active:true}; // Ren/Kilo shared lane, distinct nonoverlapping source scope
 b.patch.activeClaims=[occupied];b.patch.triageInput.otherClaims=[occupied];
 assert.equal((await b.run('handoff','occupied-shared-lane')).ok,false);
 assert.equal(a.state.owner,'Kilo');assert.equal(b.state.owner,'Codex');
});

test('same quota pool or missing provider capacity evidence stops checkpoint transfer',async()=>{
 const h=harness();await prepare(h);h.patch.triageInput.candidate.capacityEvidence.poolId='1'.repeat(64);
 assert.equal((await h.run('handoff')).ok,false);h.patch=handoffProof(h);delete h.patch.triageInput.candidate.capacityEvidence;
 assert.equal((await h.run('handoff')).ok,false);assert.equal(h.state.owner,'Freebuff');
});

test('reducer prevents alias-hidden 401 and cross-issue or missing-issue 403 ownership transfers',async()=>{
 for(const [reviewer,alias] of [['ChatGPT','Muse'],['Ren+Kilo','Ren'],['Claude','Claude']]) {
  for(const code of [401,403]) for(const issue of [245,246,undefined]){
   const h=harness({...base,reviewer});await prepare(h);
   h.patch.reviewer.agent=reviewer;
   h.patch.candidate.agent='Codex';h.patch.triageInput.candidate.agent='Codex';
   h.patch.triageInput.failures=[{role:'auditor',agent:alias,issue,source:'audit channel',at:before,code}];
   assert.equal((await h.run('handoff')).ok,false,JSON.stringify({reviewer,alias,code,issue}));
   assert.equal(h.state.owner,'Freebuff');
   const recovery={role:'auditor',agent:reviewer,source:'audit channel',at:time,confirmed:true,observed:true,verified:true};
   for(const bad of [{agent:'Antigravity'},{source:'other'},{verified:false},{at:before}]){
    h.patch.triageInput.recoveries=[{...recovery,...bad}];assert.equal((await h.run('handoff')).ok,false);
   }
   if(reviewer==='Ren+Kilo'){
    h.patch.triageInput.recoveries=[{...recovery,agent:'Kilo'}];assert.equal((await h.run('handoff')).ok,false);
   }
   h.patch.triageInput.recoveries=[recovery];assert.equal((await h.run('handoff')).ok,true);assert.equal(h.state.owner,'Codex');
  }
 }
});

test('resume holds alias-hidden 429/500 and shared failures until complete actor recovery',async()=>{
 for(const [reviewer,aliases] of [['ChatGPT',['Muse','ChatGPT/Muse']],['Ren+Kilo',['Ren','Kilo','Ren+Kilo']]]){
  for(const agent of aliases) for(const code of [401,403,429,500]){
   const h=harness({...base,reviewer});await prepare(h);
   h.patch.reviewer.agent=reviewer;
   h.patch.candidate.agent='Codex';h.patch.triageInput.candidate.agent='Codex';
   const failure={...h.state,role:'auditor',agent,source:'audit channel',code,at:before};
   h.patch.triageInput.failures=[failure];
   assert.equal((await h.run('handoff')).ok,false,JSON.stringify({reviewer,agent,code}));
   const recovery={...failure,agent:reviewer,at:time,confirmed:true,observed:true,verified:true};
   for(const bad of [{agent:'Unknown'},{source:'other'},{verified:false},{observed:false},{at:before}]){
    h.patch.triageInput.recoveries=[{...recovery,...bad}];assert.equal((await h.run('handoff')).ok,false);
   }
   if(agent==='Ren+Kilo') for(const member of ['Ren','Kilo']){
    h.patch.triageInput.recoveries=[{...recovery,agent:member}];assert.equal((await h.run('handoff')).ok,false);
   }
   if(code===429||code===500){
    h.patch.triageInput.recoveries=[];h.patch.triageInput.failures=[{...failure,issue:undefined}];assert.equal((await h.run('handoff')).ok,false);
    h.patch.triageInput.failures=[failure];
   }
   h.patch.triageInput.recoveries=[recovery];assert.equal((await h.run('handoff')).ok,true);assert.equal(h.state.owner,'Codex');
  }
 }
});

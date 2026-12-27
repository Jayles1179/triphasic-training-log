import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {triage,classifyStartup} from '../ops/capacity-triage.mjs';
const a='2026-12-24T03:00:00Z', b='2026-12-24T03:01:00Z', c='2026-12-24T03:02:00Z';
const fixtures=issue=>{
  const scope={issue,branch:'work/'+issue,head:'a'.repeat(40),paths:['docs/ops.md']};
  return {now:c,claim:{...scope,agent:'Freebuff',reviewer:'Claude',active:true,ack:true,ackAt:a,capacityPoolVerified:true,capacityPoolId:'1'.repeat(64)}, pr:{...scope,open:true},otherClaims:[]};
};
const review=(x,verdict,at=b)=>({...x.pr,verdict,reviewer:'Claude',independent:true,verified:true,permitted:true,at});
test('#243 audit channel auth hold; manual exact PASS records audit, not credential recovery',()=>{
 const x=fixtures(243);
 x.failures=[{...x.pr,role:'auditor',agent:'Claude',source:'Claude Action',at:a,code:401}];
 assert.equal(triage(x).status,'audit_channel_auth_blocked');
 x.reviews=[review(x,'PASS')];
 assert.equal(triage(x).status,'independently_reviewed');
 for(const patch of [{reviewer:'Freebuff'},{reviewer:'Other'},{verified:false},{permitted:false},{head:'b'.repeat(40)}])
   assert.equal(triage({...x,reviews:[{...x.reviews[0],...patch}]}).status,'audit_channel_auth_blocked');
});
test('#235 latest exact FAIL returns to current builder; superseding PASS must be exact',()=>{
 const x=fixtures(235);
 x.reviews=[review(x,'PASS',a),review(x,'FAIL',b)];
 assert.equal(triage(x).recommendation,'return_findings_to_current_owner');
 assert.equal(triage({...x,reviews:[...x.reviews,review(x,'PASS',c)]}).status,'independently_reviewed');
 assert.equal(triage({...x,reviews:[...x.reviews,review(x,'PASS',b)]}).status,'audit_failed');
});
test('stale duplicate render claim remains conflict; overlap across distinct active issues',()=>{
 const x=fixtures(111);
 const dup={...x.claim,agent:'Ren',ackAt:'2026-12-01T06:00:00Z'};
 for (const other of [dup,{...dup,issue:112,paths:['docs/**']},{...dup,issue:112,paths:['docs/ops.md']},{...dup,issue:112,paths:undefined}])
   assert.equal(triage({...x,otherClaims:[other]}).status,'conflicting_claim');
 assert.equal(triage({...x,otherClaims:[{...dup,issue:112,paths:['web/app.js']}]}).status,'unknown');
});
test('eligible explicit exact handoff during builder quota cap, no actual dispatch',()=>{
 const x=fixtures(219);
 x.checkpoint={...x.pr,verified:true,at:a,ref:'verified-checkpoint'};
 x.release={...x.pr,by:'Freebuff',explicit:true,at:b,checkpointRef:x.checkpoint.ref};
 x.candidate={...x.pr,agent:'Ren',eligible:true,idle:true,ack:true,ackAt:c,independentReviewer:'Claude',capacityEvidence:{verified:true,available:true,poolId:'2'.repeat(64),at:c}};
 x.failures=[{...x.pr,source:'Freebuff Action',role:'builder',agent:'Freebuff',at:a,code:429}];
 assert.equal(triage(x).status,'handoff_ready');
 for (const patch of [{release:undefined},{candidate:{...x.candidate,idle:false}},{candidate:{...x.candidate,ack:false}},{candidate:{...x.candidate,independentReviewer:'Other'}},{candidate:{...x.candidate,agent:'Claude'}}])
   assert.equal(triage({...x,...patch}).status,'quota_limited');
 assert.equal(triage({...x,pr:{...x.pr,head:'b'.repeat(40)}}).status,'unknown');
 assert.equal(triage({...x,release:undefined,recoveries:[{...x.failures[0],at:b,confirmed:true,observed:false}]}).status,'quota_limited');
 assert.equal(triage({...x,release:undefined,recoveries:[{...x.failures[0],at:b,confirmed:true,observed:true}]}).status,'unknown');
});
test('unknown evidence fails closed, expired or future ACK rejected, deterministic key',()=>{
 assert.equal(classifyStartup(503),'unknown');
 assert.equal(triage().status,'unknown');
 const x=fixtures(220);
 assert.equal(triage({...x,now:'2026-12-26T03:02:00Z'}).status,'unknown');
 assert.equal(triage({...x,now:'2026-12-23T03:02:00Z'}).status,'unknown');
 assert.equal(triage(x).key,triage(structuredClone(x)).key);
 assert.match(triage({...x,claim:{...x.claim,agent:'DO_NOT_ECHO'}}).key,/^[a-f0-9]{64}$/);
 assert.equal(triage({...x,claim:{...x.claim,agent:'toString'}}).status,'unknown');
 assert.equal(triage({...x,claim:{...x.claim,agent:'Ren+Kilo',reviewer:'Kilo'}}).status,'unknown');
});

test('CLI returns only compact decision and rejects oversized or malformed input without echoing it',()=>{
 const script=fileURLToPath(new URL('../ops/capacity-triage.mjs',import.meta.url));
 const good=spawnSync(process.execPath,[script],{input:JSON.stringify(fixtures(220)),encoding:'utf8'});
 assert.equal(good.status,0); assert.deepEqual(JSON.parse(good.stdout),triage(fixtures(220))); assert.equal(good.stderr,'');
 for(const input of ['{"credential":"DO_NOT_ECHO"', 'x'.repeat(32769)]) {
  const bad=spawnSync(process.execPath,[script],{input,encoding:'utf8'});
  assert.equal(bad.status,1); assert.equal(bad.stdout,''); assert.equal(bad.stderr,'capacity-triage: invalid or oversized input\n');
 }
});

test('newer exact-head unverified FAIL holds, malformed evidence fails closed',()=>{
 const x=fixtures(245);const pass=review(x,'PASS',b);
 assert.equal(triage({...x,reviews:[pass,{...review(x,'FAIL',c),verified:false}]}).status,'audit_failed');
 for(const field of ['failures','recoveries','reviews']) assert.equal(triage({...x,[field]:[null]}).status,'unknown');
});

test('path aliases and malformed path evidence hold; directory and wildcard prefixes still overlap',()=>{
 const x=fixtures(219);
 for(const path of ['./docs/ops.md','docs//ops.md','docs/./ops.md',' docs/ops.md','docs/ops.md ','docs//','docs/../ops.md','docs/','docs/**']){
  assert.equal(triage({...x,otherClaims:[{issue:220,agent:'Kilo',paths:[path]}]}).status,'conflicting_claim',path);
 }
 for(const path of ['./docs/ops.md','docs//ops.md','docs/./ops.md',' docs/ops.md','docs/ops.md ']){
  assert.equal(triage({...x,claim:{...x.claim,paths:[path]},pr:{...x.pr,paths:[path]}}).status,'unknown',path);
 }
 assert.equal(triage({...x,otherClaims:[{issue:220,agent:'Kilo',paths:['other/']}]}).status,'unknown');
});

test('auditor 401 persists across issues, missing issue and old ACK until verified newer same-channel recovery',()=>{
 const x=fixtures(219);
 x.checkpoint={...x.pr,verified:true,at:a,ref:'verified-checkpoint'};
 x.release={...x.pr,by:'Freebuff',explicit:true,at:b,checkpointRef:x.checkpoint.ref};
 x.candidate={...x.pr,agent:'Ren',eligible:true,idle:true,ack:true,ackAt:c,independentReviewer:'Claude',capacityEvidence:{verified:true,available:true,poolId:'2'.repeat(64),at:c}};
 for(const issue of [246,undefined]){
  const failure={issue,role:'auditor',agent:'Claude',source:'Claude Action',at:'2026-12-20T00:00:00Z',code:401};
  const base={...x,failures:[failure]};
  assert.equal(triage(base).status,'audit_channel_auth_blocked');
  const recovery={role:'auditor',agent:'Claude',source:'Claude Action',at:b,confirmed:true,observed:true,verified:true};
  for(const bad of [{verified:false},{observed:false},{confirmed:false},{source:'manual app'},{at:'2026-12-21T00:00:00Z'},{at:'2026-12-25T00:00:00Z'}])
   assert.equal(triage({...base,recoveries:[{...recovery,...bad}]}).status,'audit_channel_auth_blocked');
  assert.equal(triage({...base,recoveries:[recovery]}).status,'handoff_ready');
  assert.equal(triage({...base,reviews:[review(x,'PASS')]}).status,'independently_reviewed');
  for(const patch of [{agent:undefined},{source:undefined},{at:'bad'},{code:undefined},{role:undefined}])
   assert.equal(triage({...base,failures:[{...failure,...patch}]}).status,'unknown');
 }
});

test('different agent labels do not prove separate eligible capacity pools',()=>{
 const x=fixtures(219);x.checkpoint={...x.pr,verified:true,at:a,ref:'verified-checkpoint'};
 x.release={...x.pr,by:'Freebuff',explicit:true,at:b,checkpointRef:x.checkpoint.ref};
 x.candidate={...x.pr,agent:'Ren',eligible:true,idle:true,ack:true,ackAt:c,independentReviewer:'Claude',capacityEvidence:{verified:true,available:true,poolId:'2'.repeat(64),at:c}};
 assert.equal(triage(x).status,'handoff_ready');
 for(const evidence of [undefined,{...x.candidate.capacityEvidence,poolId:'1'.repeat(64)},{...x.candidate.capacityEvidence,verified:false},{...x.candidate.capacityEvidence,available:false},{...x.candidate.capacityEvidence,at:'2026-12-24T02:00:00Z'}])
   assert.notEqual(triage({...x,candidate:{...x.candidate,capacityEvidence:evidence}}).status,'handoff_ready');
 assert.notEqual(triage({...x,claim:{...x.claim,capacityPoolVerified:false}}).status,'handoff_ready');
});

test('reviewer aliases and 403 across issue boundaries hold until same-channel verified recovery',()=>{
 const x=fixtures(219);
 x.checkpoint={...x.pr,verified:true,at:a,ref:'verified-checkpoint'};
 x.release={...x.pr,by:'Freebuff',explicit:true,at:b,checkpointRef:x.checkpoint.ref};
 for(const [reviewer,alias] of [['ChatGPT','Muse'],['Ren+Kilo','Ren'],['Claude','Claude']]){
  x.claim.reviewer=reviewer;
  x.candidate={...x.pr,agent:'Codex',eligible:true,idle:true,ack:true,ackAt:c,independentReviewer:reviewer,capacityEvidence:{verified:true,available:true,poolId:'2'.repeat(64),at:c}};
  assert.equal(triage(x).status,'handoff_ready');
  for(const code of [401,403]) for(const issue of [219,246,undefined]){
   const failure={issue,role:'auditor',agent:alias,source:'audit channel',code,at:a};
   const base={...x,failures:[failure]};
   assert.equal(triage(base).status,'audit_channel_auth_blocked',JSON.stringify({reviewer,alias,code,issue}));
   const recovery={role:'auditor',agent:reviewer,source:'audit channel',at:b,confirmed:true,observed:true,verified:true};
   for(const bad of [{agent:'Antigravity'},{source:'other'},{verified:false},{at:a}])
    assert.equal(triage({...base,recoveries:[{...recovery,...bad}]}).status,'audit_channel_auth_blocked');
   if(reviewer==='Ren+Kilo') assert.equal(triage({...base,recoveries:[{...recovery,agent:'Kilo'}]}).status,'audit_channel_auth_blocked');
   assert.equal(triage({...base,recoveries:[recovery]}).status,'handoff_ready');
  }
 }
});

test('alias failures across startup codes and full-member recovery coverage',()=>{
 const x=fixtures(219);
 x.checkpoint={...x.pr,verified:true,at:a,ref:'verified-checkpoint'};
 x.release={...x.pr,by:'Freebuff',explicit:true,at:b,checkpointRef:x.checkpoint.ref};
 for(const [reviewer,aliases] of [['ChatGPT',['Muse','ChatGPT/Muse']],['Ren+Kilo',['Ren','Kilo','Ren+Kilo']]]){
  x.claim.reviewer=reviewer;
  x.candidate={...x.pr,agent:'Codex',eligible:true,idle:true,ack:true,ackAt:c,independentReviewer:reviewer,capacityEvidence:{verified:true,available:true,poolId:'2'.repeat(64),at:c}};
  for(const agent of aliases) for(const code of [401,403,429,500]){
   const failure={...x.pr,role:'auditor',agent,source:'audit channel',at:a,code};
   const base={...x,failures:[failure]};
   const status=code===429?'audit_channel_quota_limited':code===500?'unknown':'audit_channel_auth_blocked';
   assert.equal(triage(base).status,status);
   const recovery={...failure,agent:reviewer,at:b,confirmed:true,observed:true,verified:true};
   for(const bad of [{agent:'Unknown'},{source:'other'},{verified:false},{observed:false},{at:a}])
    assert.equal(triage({...base,recoveries:[{...recovery,...bad}]}).status,status);
   if(agent==='Ren+Kilo') for(const member of ['Ren','Kilo'])
    assert.equal(triage({...base,recoveries:[{...recovery,agent:member}]}).status,status);
   assert.equal(triage({...base,recoveries:[recovery]}).status,'handoff_ready');
   if(code===429||code===500){
    assert.equal(triage({...base,failures:[{...failure,issue:undefined}]}).status,'unknown');
    assert.equal(triage({...base,failures:[{...failure,head:'b'.repeat(40)}]}).status,'unknown');
    assert.equal(triage({...base,failures:[{...failure,issue:246}]}).status,'handoff_ready');
   }
  }
 }
});

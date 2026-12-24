import { test } from 'node:test';
import assert from 'node:assert';
import { mkdtempSync, writeFileSync, readFileSync, statSync, symlinkSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { auditFallbackState, classifyRun, readQueue, writeQueue, enqueue, claim, decide, replayable, evidencePack } from '../scripts/audit-fallback.mjs';
const infra = { conclusion:'failure', verdict_posted:false, started_at:'2026-12-24T22:08:24Z', completed_at:'2026-12-24T22:08:52Z' };
test('infra vs verdict vs skipped', () => {
  assert.equal(classifyRun(infra), 'infra_failure');
  assert.equal(classifyRun({...infra, verdict_posted:true}), 'verdict_fail');
  assert.equal(classifyRun({conclusion:'skipped'}), 'ignored');
});
test('3 infra opens breaker, no retrigger, alternate routed', () => {
  const s = auditFallbackState({ runs:[infra,infra,infra], pending:[{key:'Cable pushdown'}], builder:'Ren' });
  assert.equal(s.state,'DOWN'); assert.equal(s.retriggerAllowed,false);
  assert.equal(s.alternateReviewer,'ChatGPT'); assert.equal(s.autoApprove,false);
});
test('unavailable alternate retains gate, no auto-approve', () => {
  const s = auditFallbackState({ runs:[infra,infra,infra], pending:[{}], builder:'Ren', alternateAvailable:false });
  assert.equal(s.gateRetained,true); assert.equal(s.alternateReviewer,null); assert.equal(s.autoApprove,false);
});
test('builder ChatGPT gets no alternate', () => {
  const s = auditFallbackState({ runs:[infra,infra,infra], pending:[{}], builder:'ChatGPT' });
  assert.equal(s.alternateReviewer,null); assert.equal(s.gateRetained,true);
});
test('queue persists across restart, dedupes exact hash', () => {
  const p = join(mkdtempSync(join(tmpdir(),'af-')), 'queue.json');
  let q = readQueue(p);
  const req = { key:'Cable pushdown', artifactHash:'2a44ad83', builder:'Ren', branch:'cga/render-cable-pushdown-correction-20261224', path:'artifacts/render-intake/cable-pushdown-faceless.webp' };
  assert.equal(enqueue(q, req).deduped,false);
  assert.equal(enqueue(q, req).deduped,true);
  writeQueue(p,q);
  const q2 = readQueue(p); // simulated restart
  assert.equal(q2.requests.length,1); assert.equal(q2.requests[0].status,'queued_checkpoint');
});
test('builder cannot claim or decide own work', () => {
  const q={requests:[]}; const {id}=enqueue(q,{key:'X',artifactHash:'aabbccdd',builder:'Ren'});
  assert.equal(claim(q,id,'Ren').reason,'self_audit_forbidden');
  assert.equal(decide(q,id,{reviewer:'Ren',verdict:'PASS',reviewedHash:'aabbccdd'}).reason,'self_audit_forbidden');
});
test('approval exact hash only; stale invalid; no duplicate decision', () => {
  const q={requests:[]}; const {id}=enqueue(q,{key:'X',artifactHash:'aabbccdd',builder:'Ren'});
  assert.equal(claim(q,id,'ChatGPT').ok,true);
  assert.equal(claim(q,id,'Claude').reason,'already_claimed');
  assert.equal(decide(q,id,{reviewer:'ChatGPT',verdict:'PASS',reviewedHash:'stale'}).reason,'stale_or_mismatched_hash');
  assert.equal(decide(q,id,{reviewer:'ChatGPT',verdict:'PASS',reviewedHash:'aabbccdd'}).ok,true);
  assert.equal(decide(q,id,{reviewer:'ChatGPT',verdict:'PASS',reviewedHash:'aabbccdd'}).reason,'already_decided');
  assert.equal(replayable(q).length,0);
});
test('recovery replays only unclaimed undecided', () => {
  const q={requests:[]};
  enqueue(q,{key:'A',artifactHash:'11111111',builder:'Ren'});
  const b=enqueue(q,{key:'B',artifactHash:'22222222',builder:'Ren'}); claim(q,b.id,'ChatGPT');
  assert.deepEqual(replayable(q).map(r=>r.key),['A']);
});
test('evidence pack gives alternate exact access path', () => {
  const p=evidencePack({key:'Cable pushdown',artifactHash:'2a44ad83',builder:'Ren',branch:'b1',path:'artifacts/render-intake/cable-pushdown-faceless.webp',criteria:'elbows pinned'});
  assert.match(p.github,/github\.com\/Jayles1179\/triphasic-training-log\/blob\/b1\/artifacts/);
  assert.equal(p.exactHash,'2a44ad83');
});
test('healthy closes breaker', () => {
  const s=auditFallbackState({runs:[{conclusion:'success'}],pending:[]});
  assert.equal(s.state,'HEALTHY'); assert.equal(s.retriggerAllowed,true);
});
// --- Regression tests for inferred findings F1-F8 (PR #267 corrections) ---
test('F1 breaker: unordered/duplicate runs and bad timestamps cannot misfire', () => {
  const mk=(id,t)=>({id,conclusion:'failure',verdict_posted:false,started_at:t,completed_at:t});
  // Same run x3 must not open breaker
  assert.equal(auditFallbackState({runs:[mk(1,'2026-12-24T01:00:00Z'),mk(1,'2026-12-24T01:00:00Z'),mk(1,'2026-12-24T01:00:00Z')]}).circuitBreakerOpen,false);
  // Oldest-first input: newest is healthy, so breaker stays closed
  const s=auditFallbackState({runs:[mk(1,'2026-12-24T01:00:00Z'),mk(2,'2026-12-24T02:00:00Z'),mk(3,'2026-12-24T03:00:00Z'),{id:4,conclusion:'success',completed_at:'2026-12-24T04:00:00Z'}]});
  assert.equal(s.circuitBreakerOpen,false);
  // Clock skew / missing timestamps: unknown, neither counts nor resets streak
  assert.equal(classifyRun({conclusion:'failure',verdict_posted:false,started_at:'2026-12-24T02:00:00Z',completed_at:'2026-12-24T01:00:00Z'}),'unknown_failure');
  assert.equal(classifyRun({conclusion:'failure',verdict_posted:false}),'unknown_failure');
  const s2=auditFallbackState({runs:[mk(1,'2026-12-24T01:00:00Z'),mk(2,'2026-12-24T02:00:00Z'),{id:9,conclusion:'failure',verdict_posted:false},mk(3,'2026-12-24T03:00:00Z')]});
  assert.equal(s2.circuitBreakerOpen,true); assert.equal(s2.retriggerAllowed,false);
});
test('F2 corrupt queue is loud and preserved, never silently emptied', () => {
  const p=join(mkdtempSync(join(tmpdir(),'af-')),'queue.json');
  writeFileSync(p,'{not json'); assert.throws(()=>readQueue(p),/corrupt queue/);
  assert.equal(readFileSync(p,'utf8'),'{not json');
  writeFileSync(p,JSON.stringify({requests:[{id:'A@aabbccdd',builder:'Ren',artifactHash:'aabbccdd',status:'queued_checkpoint',verdict:null},{id:'A@aabbccdd',builder:'Ren',artifactHash:'aabbccdd',status:'queued_checkpoint',verdict:null}]}));
  assert.throws(()=>readQueue(p),/duplicate/);
  writeFileSync(p,JSON.stringify({requests:[{id:'A@aabbccdd',builder:'Ren',artifactHash:'aabbccdd',status:'approved_exact_hash',verdict:'FAIL'}]}));
  assert.throws(()=>readQueue(p),/mismatch/);
});
test('F3 queue write is 0600, symlink-refusing, no fixed tmp left behind', () => {
  const dir=mkdtempSync(join(tmpdir(),'af-')); const p=join(dir,'queue.json');
  const q={requests:[]}; enqueue(q,{key:'X',artifactHash:'aabbccdd',builder:'Ren'}); writeQueue(p,q);
  assert.equal(statSync(p).mode & 0o777,0o600); assert.equal(existsSync(p+'.tmp'),false);
  const link=join(dir,'link.json'); symlinkSync(p,link);
  assert.throws(()=>writeQueue(link,q),/symlink/); assert.throws(()=>readQueue(link),/symlink/);
});
test('F4 self-approve aliases and non-claimant decide are forbidden', () => {
  const q={requests:[]}; const {id}=enqueue(q,{key:'X',artifactHash:'aabbccdd',builder:'Ren'});
  assert.equal(claim(q,id,' ren ').reason,'self_audit_forbidden');
  assert.equal(decide(q,id,{reviewer:'ChatGPT',verdict:'PASS',reviewedHash:'aabbccdd'}).reason,'not_claimant');
  claim(q,id,'ChatGPT');
  assert.equal(decide(q,id,{reviewer:'Claude',verdict:'PASS',reviewedHash:'aabbccdd'}).reason,'not_claimant');
  assert.equal(auditFallbackState({runs:[infra,infra,infra],builder:' chatgpt '}).gateRetained,true);
});
test('F5 exact hash format, ambiguity and case normalization', () => {
  const q={requests:[]};
  assert.throws(()=>enqueue(q,{key:'X',artifactHash:'abc',builder:'Ren'}),/8-64 hex/);
  assert.throws(()=>enqueue(q,{key:'X',artifactHash:'zzzzzzzz',builder:'Ren'}),/8-64 hex/);
  assert.throws(()=>enqueue(q,{key:'X',artifactHash:'aabbccdd',commitSha:'11223344',builder:'Ren'}),/ambiguous/);
  const {id}=enqueue(q,{key:'X',artifactHash:'AABBCCDD',builder:'Ren'}); claim(q,id,'ChatGPT');
  assert.equal(decide(q,id,{reviewer:'ChatGPT',verdict:'PASS',reviewedHash:'aabbccdd'}).ok,true);
});
test('F6 unavailable alternate is not assigned in queued requests; gate retained per builder', () => {
  const s=auditFallbackState({runs:[infra,infra,infra],pending:[{key:'A',builder:'Ren'},{key:'B',builder:'ChatGPT'}],builder:'Ren',alternateAvailable:false});
  assert.deepEqual(s.queuedRequests.map(r=>r.alternateReviewer),[null,null]); assert.equal(s.gateRetained,true);
  const s2=auditFallbackState({runs:[infra,infra,infra],pending:[{key:'B',builder:'ChatGPT'}],builder:'Ren'});
  assert.equal(s2.queuedRequests[0].alternateReviewer,null); assert.equal(s2.gateRetained,true);
  assert.throws(()=>auditFallbackState({alternateAvailable:'yes'}),/boolean/);
});
test('F7 stale claim expires, takeover works, requeue after rejection has no duplicate id', () => {
  const q={requests:[]}; const {id}=enqueue(q,{key:'X',artifactHash:'aabbccdd',builder:'Ren'});
  const t0=Date.parse('2026-12-24T00:00:00Z'); claim(q,id,'ChatGPT',{now:t0,leaseMs:1000});
  assert.equal(replayable(q,t0+500).length,0);
  assert.equal(replayable(q,t0+2000).length,1);
  assert.equal(decide(q,id,{reviewer:'ChatGPT',verdict:'PASS',reviewedHash:'aabbccdd',now:t0+2000}).reason,'claim_expired');
  assert.equal(claim(q,id,'Claude',{now:t0+2000}).ok,true);
  assert.equal(decide(q,id,{reviewer:'Claude',verdict:'FAIL',reviewedHash:'aabbccdd',now:t0+3000}).ok,true);
  assert.equal(enqueue(q,{key:'X',artifactHash:'aabbccdd',builder:'Ren'}).deduped,false);
  assert.equal(q.requests.filter(r=>r.id===id).length,1);
});
test('F8 input validation: key delimiter, traversal, injected fields stripped', () => {
  const q={requests:[]};
  assert.throws(()=>enqueue(q,{key:'a@b',artifactHash:'aabbccdd',builder:'Ren'}),/invalid key/);
  assert.throws(()=>enqueue(q,{key:'X',artifactHash:'aabbccdd',builder:'Ren',path:'../secret'}),/invalid path/);
  assert.throws(()=>evidencePack({key:'X',artifactHash:'aabbccdd',builder:'Ren',branch:'b?x=1',path:'a.webp'}),/invalid branch/);
  const {id}=enqueue(q,{key:'Y',artifactHash:'aabbccdd',builder:'Ren',status:'approved_exact_hash',verdict:'PASS',claimedBy:'Ren',token:'secret'});
  const r=q.requests.find(x=>x.id===id);
  assert.equal(r.status,'queued_checkpoint'); assert.equal(r.verdict,null); assert.equal(r.claimedBy,null); assert.equal('token' in r,false);
});

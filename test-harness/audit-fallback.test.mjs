import { test } from 'node:test';
import assert from 'node:assert';
import { mkdtempSync } from 'node:fs';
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
  const q={requests:[]}; const {id}=enqueue(q,{key:'X',artifactHash:'abc',builder:'Ren'});
  assert.equal(claim(q,id,'Ren').reason,'self_audit_forbidden');
  assert.equal(decide(q,id,{reviewer:'Ren',verdict:'PASS',reviewedHash:'abc'}).reason,'self_audit_forbidden');
});
test('approval exact hash only; stale invalid; no duplicate decision', () => {
  const q={requests:[]}; const {id}=enqueue(q,{key:'X',artifactHash:'abc',builder:'Ren'});
  assert.equal(claim(q,id,'ChatGPT').ok,true);
  assert.equal(claim(q,id,'Claude').reason,'already_claimed');
  assert.equal(decide(q,id,{reviewer:'ChatGPT',verdict:'PASS',reviewedHash:'stale'}).reason,'stale_or_mismatched_hash');
  assert.equal(decide(q,id,{reviewer:'ChatGPT',verdict:'PASS',reviewedHash:'abc'}).ok,true);
  assert.equal(decide(q,id,{reviewer:'ChatGPT',verdict:'PASS',reviewedHash:'abc'}).reason,'already_decided');
  assert.equal(replayable(q).length,0);
});
test('recovery replays only unclaimed undecided', () => {
  const q={requests:[]};
  enqueue(q,{key:'A',artifactHash:'1',builder:'Ren'});
  const b=enqueue(q,{key:'B',artifactHash:'2',builder:'Ren'}); claim(q,b.id,'ChatGPT');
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

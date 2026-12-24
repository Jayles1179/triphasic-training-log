import { test } from 'node:test';
import assert from 'node:assert';
import { auditFallbackState, classifyRun } from '../scripts/audit-fallback.mjs';
const infra = { conclusion:'failure', verdict_posted:false, started_at:'2026-12-24T22:08:24Z', completed_at:'2026-12-24T22:08:52Z' };
test('2s failure no verdict = infra', () => assert.equal(classifyRun(infra), 'infra_failure'));
test('verdict FAIL is not infra', () => assert.equal(classifyRun({...infra, verdict_posted:true}), 'verdict_fail'));
test('skipped ignored', () => assert.equal(classifyRun({conclusion:'skipped'}), 'ignored'));
test('3 infra opens breaker, queues, no retrigger', () => {
  const s = auditFallbackState({ runs:[infra,infra,infra], pending:[{key:'Cable pushdown'}], builder:'Ren' });
  assert.equal(s.state,'DOWN'); assert.equal(s.retriggerAllowed,false);
  assert.equal(s.queuedRequests[0].status,'queued_checkpoint');
  assert.equal(s.alternateReviewer,'ChatGPT'); assert.equal(s.selfAuditForbidden,true);
});
test('healthy closes breaker', () => {
  const s = auditFallbackState({ runs:[{conclusion:'success'}], pending:[] });
  assert.equal(s.state,'HEALTHY'); assert.equal(s.retriggerAllowed,true);
});
test('builder ChatGPT gets no alternate (no self-audit)', () => {
  const s = auditFallbackState({ runs:[infra,infra,infra], pending:[{}], builder:'ChatGPT' });
  assert.equal(s.alternateReviewer,null);
});

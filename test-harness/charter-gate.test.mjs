import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluateCharterGate } from '../ops/charter-gate.mjs';

const full = `- What changed: charter templates
- Proof it works: node --test on this SHA
- Files touched: docs/governance/CHARTER.md
- How to test: read the template
Builder: Ren`;

test('complete 4-line handoff passes', () => {
  assert.equal(evaluateCharterGate({ body: full, labels: [] }).pass, true);
});
test('missing line bounces with smallest fix named', () => {
  const r = evaluateCharterGate({ body: full.replace('How to test', 'Testing'), labels: [] });
  assert.equal(r.pass, false);
  assert.match(r.problems.join(' '), /How to test/);
});
test('template comments do not count as filled lines', () => {
  const r = evaluateCharterGate({ body: '<!-- What changed: x Proof it works: y Files touched: z How to test: w -->', labels: [] });
  assert.equal(r.pass, false);
});
test('unlabeled Codex PR bounces; exactly one label passes', () => {
  const body = full.replace('Builder: Ren', 'Builder: Codex');
  assert.equal(evaluateCharterGate({ body, labels: [] }).pass, false);
  assert.equal(evaluateCharterGate({ body, labels: ['dev-support'] }).pass, true);
  assert.equal(evaluateCharterGate({ body, labels: ['dev-support', 'media-asset'] }).pass, false);
});
test('media-asset requires media 4-line', () => {
  assert.equal(evaluateCharterGate({ body: full, labels: ['media-asset'] }).pass, false);
  const media = full + `\n- What is shipping and where: suitcase hold, app
- iPhone preview link: https://example.invalid/p
- Rights and form-safety check: original, Claude verdict pending
- How to verify on device: open COBALT on iPhone`;
  assert.equal(evaluateCharterGate({ body: media, labels: ['media-asset'] }).pass, true);
});

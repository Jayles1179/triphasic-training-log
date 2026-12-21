import assert from 'node:assert/strict';
import { test } from 'node:test';
import { inMaintenanceWindow, runDiagnostic } from '../ops/reliability-diagnostic.mjs';

const clock = () => new Date('2026-12-21T07:30:00Z');
const passed = async () => ({ state: 'passed' });

test('02:00 through 03:59 New York, including DST transitions', () => {
  const inWindow = s => inMaintenanceWindow(new Date(s));
  assert.equal(inWindow('2026-12-21T06:59:59Z'), false);
  assert.equal(inWindow('2026-12-21T07:00:00Z'), true);
  assert.equal(inWindow('2026-12-21T08:59:59Z'), true);
  assert.equal(inWindow('2026-12-21T09:00:00Z'), false);
  assert.equal(inWindow('2026-07-21T06:30:00Z'), true);
  assert.equal(inWindow('2027-03-14T07:00:00Z'), true); // jumps to 03:00 ET
  assert.equal(inWindow('2026-11-01T06:30:00Z'), false); // repeated 01:30
});

test('outside window or confirmed production failure does no local work', async () => {
  const forbidden = () => assert.fail('should not run');
  assert.equal((await runDiagnostic({
    clock: () => new Date('2026-12-21T19:30:00Z'), canary: forbidden, execute: forbidden,
  })).state, 'deferred');
  const r = await runDiagnostic({
    clock, canary: async () => ({ state: 'confirmed_failure', raw: 'not allowed' }), execute: forbidden,
  });
  assert.deepEqual(r.checks, [{ name: 'production_canary', result: 'confirmed_failure' }]);
  assert.equal(r.state, 'failed');
});

test('runs only fixed suites with timeouts and discards unexpected output', async () => {
  const invocations = [];
  const report = await runDiagnostic({ auditOnly: true, canary: () => assert.fail('no network'), elapsed: () => 10, execute: (args, timeout) => {
    invocations.push({ args, timeout });
    if (invocations.length === 1) return { stdout: 'private' };
    return invocations.length === 2 ? 'timed_out' : 'passed';
  } });
  assert.equal(report.state, 'failed');
  assert.deepEqual(report.checks, [
    { name: 'exercise_media', result: 'unavailable', durationMs: 0 },
    { name: 'workout_templates', result: 'timed_out', durationMs: 0 },
    { name: 'readiness_prescription', result: 'passed', durationMs: 0 },
  ]);
  assert.equal(JSON.stringify(report).includes('private'), false);
  assert.deepEqual(invocations, [
    { args: ['--test', 'test-harness/original-guides.test.mjs'], timeout: 15000 },
    { args: ['test-harness/template-audit.check.mjs'], timeout: 120000 },
    { args: ['test-harness/readiness-prescription.check.mjs'], timeout: 45000 },
  ]);
});

test('rechecks the time before launching a suite', async () => {
  const times = [clock(), clock(), new Date('2026-12-21T09:00:00Z')];
  let count = 0;
  const r = await runDiagnostic({ clock: () => times.shift(), canary: passed, execute: () => {
    count++;
    return 'passed';
  } });
  assert.equal(r.state, 'deferred');
  assert.equal(count, 1);
});

// Bounded off-peak checks. Production traffic is limited to the read-only canary.
// All workout and media suites run against a checkout and synthetic local data.
import { spawn as spawnChild } from 'node:child_process';
import { dirname, delimiter } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runCanary } from './reliability-canary.mjs';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const AUDITS = [
  ['exercise_media', ['--test', 'test-harness/original-guides.test.mjs'], 15_000],
  ['workout_templates', ['test-harness/template-audit.check.mjs'], 120_000],
  ['readiness_prescription', ['test-harness/readiness-prescription.check.mjs'], 45_000],
];

const hoursInNewYork = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York', hourCycle: 'h23', hour: 'numeric',
});

export function inMaintenanceWindow(date) {
  const hour = Number(hoursInNewYork.format(date));
  return hour >= 2 && hour < 4;
}

function runAudit(args, timeout) {
  // The scheduled checkout runs on Linux: a separate process group lets us
  // terminate child builds and any descendants, not just the test harness.
  if (process.platform !== 'linux') return Promise.resolve('unavailable');
  return new Promise(resolve => {
    let child;
    try {
      child = spawnChild(process.execPath, args, {
        cwd: ROOT, stdio: 'ignore', detached: true,
        env: { PATH: [dirname(process.execPath), '/usr/bin', '/bin'].join(delimiter), TZ: 'UTC' },
      });
    } catch { resolve('unavailable'); return; }
    const finish = result => { clearTimeout(timer); resolve(result); };
    const timer = setTimeout(() => {
      if (child.pid) {
        try { process.kill(-child.pid, 'SIGKILL'); } catch { /* no live group */ }
      }
      finish('timed_out');
    }, timeout);
    child.once('error', () => finish('unavailable'));
    child.once('close', (code, signal) => finish(signal ? 'unavailable' : code === 0 ? 'passed' : 'failed'));
  });
}

export async function runDiagnostic({
  auditOnly = false, clock = () => new Date(), canary = runCanary, execute = runAudit,
  elapsed = () => performance.now(),
} = {}) {
  const start = clock();
  const report = { checkedAt: start.toISOString(), mode: auditOnly ? 'local_only' : 'off_peak', checks: [] };
  const fits = (date, budget) => inMaintenanceWindow(date) && inMaintenanceWindow(new Date(+date + budget));
  if (!auditOnly && !fits(start, 40_000)) return { ...report, state: 'deferred' };

  if (!auditOnly) {
    const probe = await canary().catch(() => null);
    const result = ['passed', 'confirmed_failure', 'inconclusive'].includes(probe?.state)
      ? probe.state : 'unavailable';
    report.checks.push({ name: 'production_canary', result });
    if (result !== 'passed') return { ...report, state: result === 'confirmed_failure' ? 'failed' : 'inconclusive' };
  }

  for (const [name, args, timeout] of AUDITS) {
    if (!auditOnly && !fits(clock(), timeout)) return { ...report, state: 'deferred' };
    const started = elapsed();
    const outcome = await execute(args, timeout);
    const result = ['passed', 'timed_out', 'unavailable', 'failed'].includes(outcome) ? outcome : 'unavailable';
    report.checks.push({ name, result, durationMs: Math.max(0, Math.round((elapsed() - started) / 10) * 10) });
  }
  return { ...report, state: report.checks.every(x => x.result === 'passed') ? 'passed' : 'failed' };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args[0] !== undefined && args[0] !== '--local-only')) {
    console.error('Usage: node ops/reliability-diagnostic.mjs [--local-only]');
    process.exitCode = 64;
  } else {
    const report = await runDiagnostic({ auditOnly: args[0] === '--local-only' });
    console.log(JSON.stringify(report));
    process.exitCode = { passed: 0, failed: 1, inconclusive: 2, deferred: 3 }[report.state];
  }
}

// Deterministic fallback for failed Claude audit jobs (Refs #148 #111).
// Pure classifier + durable queue: no network, no credentials, never triggers workflows.
// Circuit breaker: >=3 consecutive infra failures -> OPEN, stop re-triggers,
// queue verdict requests durably, route to genuinely independent alternate
// reviewer (never the builder), auto-resume on health probe success.
// Approval binds to exact commit/artifact hash; unavailable alternate retains gate.
import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
export const INFRA_FAILURE = 'infra_failure';
export function classifyRun(run) {
  if (!run || run.conclusion === 'skipped' || run.conclusion === 'cancelled') return 'ignored';
  if (run.conclusion === 'success') return 'healthy';
  const dur = (Date.parse(run.completed_at) - Date.parse(run.started_at)) / 1000;
  if (run.conclusion === 'failure' && !run.verdict_posted && dur <= 120) return INFRA_FAILURE;
  if (run.conclusion === 'failure' && run.verdict_posted) return 'verdict_fail';
  return 'other_failure';
}
export function auditFallbackState({ runs = [], pending = [], now = Date.now(), builder = null, alternateAvailable = true }) {
  const classified = runs.map(classifyRun).filter(c => c !== 'ignored');
  let consecutiveInfra = 0;
  for (const c of classified) { if (c === INFRA_FAILURE) consecutiveInfra++; else break; }
  const breakerOpen = consecutiveInfra >= 3;
  const alternate = builder === 'ChatGPT' ? null : 'ChatGPT';
  const gateRetained = breakerOpen && (!alternate || !alternateAvailable);
  return {
    state: breakerOpen ? 'DOWN' : consecutiveInfra > 0 ? 'DEGRADED' : 'HEALTHY',
    consecutiveInfraFailures: consecutiveInfra,
    circuitBreakerOpen: breakerOpen,
    retriggerAllowed: !breakerOpen,
    backoffHours: breakerOpen ? 12 : consecutiveInfra * 2,
    queuedRequests: breakerOpen ? pending.map(p => ({ ...p, status: 'queued_checkpoint', alternateReviewer: alternate })) : pending,
    alternateReviewer: breakerOpen && alternateAvailable ? alternate : null,
    gateRetained,
    autoApprove: false,
    selfAuditForbidden: true,
    healthProbe: breakerOpen ? 'watch_next_organic_claude_run_success_then_close_breaker_and_replay_queue_once' : 'none',
    autoResume: breakerOpen ? 'on_first_successful_claude_run' : 'immediate',
    evidence: { classifiedRuns: classified, evaluatedAt: new Date(now).toISOString() },
  };
}
// Durable queue: JSON file, atomic replace, survives restarts/deployments.
export function readQueue(path) {
  try { const q = JSON.parse(readFileSync(path, 'utf8')); return Array.isArray(q.requests) ? q : { requests: [] }; }
  catch { return { requests: [] }; }
}
export function writeQueue(path, queue) {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = path + '.tmp';
  writeFileSync(tmp, JSON.stringify(queue, null, 2));
  renameSync(tmp, path);
  return queue;
}
const reqId = r => `${r.key}@${r.artifactHash || r.commitSha}`;
export function enqueue(queue, request) {
  if (!request.key || !(request.artifactHash || request.commitSha) || !request.builder) throw new Error('key, exact hash, builder required');
  const id = reqId(request);
  if (queue.requests.some(r => r.id === id && r.status !== 'rejected')) return { queue, deduped: true, id };
  queue.requests.push({ ...request, id, status: 'queued_checkpoint', claimedBy: null, verdict: null });
  return { queue, deduped: false, id };
}
export function claim(queue, id, reviewer) {
  const r = queue.requests.find(x => x.id === id);
  if (!r) return { ok: false, reason: 'not_found' };
  if (reviewer === r.builder) return { ok: false, reason: 'self_audit_forbidden' };
  if (r.claimedBy && r.claimedBy !== reviewer) return { ok: false, reason: 'already_claimed', claimedBy: r.claimedBy };
  if (r.verdict) return { ok: false, reason: 'already_decided' };
  r.claimedBy = reviewer; r.status = 'in_review';
  return { ok: true, request: r };
}
export function decide(queue, id, { reviewer, verdict, reviewedHash }) {
  const r = queue.requests.find(x => x.id === id);
  if (!r) return { ok: false, reason: 'not_found' };
  if (reviewer === r.builder) return { ok: false, reason: 'self_audit_forbidden' };
  if (r.verdict) return { ok: false, reason: 'already_decided', verdict: r.verdict };
  const exact = r.artifactHash || r.commitSha;
  if (reviewedHash !== exact) return { ok: false, reason: 'stale_or_mismatched_hash', exact };
  if (!['PASS', 'FAIL'].includes(verdict)) return { ok: false, reason: 'bad_verdict' };
  r.verdict = verdict; r.reviewer = reviewer; r.status = verdict === 'PASS' ? 'approved_exact_hash' : 'rejected';
  return { ok: true, request: r };
}
// Recovery: replay queued (unclaimed, undecided) once; claimed/decided never duplicate.
export function replayable(queue) {
  return queue.requests.filter(r => !r.verdict && !r.claimedBy);
}
export function evidencePack(request, repo = 'Jayles1179/triphasic-training-log') {
  return {
    key: request.key, builder: request.builder,
    exactHash: request.artifactHash || request.commitSha,
    branch: request.branch, path: request.path, criteria: request.criteria || null,
    github: request.branch && request.path ? `https://github.com/${repo}/blob/${request.branch}/${request.path}` : null,
    issue: `https://github.com/${repo}/issues/111`,
  };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const input = JSON.parse(process.argv[2] || '{}');
  console.log(JSON.stringify(auditFallbackState(input), null, 2));
}

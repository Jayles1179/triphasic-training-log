// Deterministic fallback for failed Claude audit jobs (Refs #148 #111).
// Pure classifier: no network, no credentials, never triggers workflows.
// Circuit breaker: >=3 consecutive infra failures -> OPEN, stop re-triggers,
// queue verdict requests with checkpoint, route to genuinely independent
// alternate reviewer (never the builder), auto-resume on health probe success.
export const INFRA_FAILURE = 'infra_failure';
export function classifyRun(run) {
  if (!run || run.conclusion === 'skipped' || run.conclusion === 'cancelled') return 'ignored';
  if (run.conclusion === 'success') return 'healthy';
  // Failure within 120s of start with no verdict posted = infrastructure, not audit FAIL.
  const dur = (Date.parse(run.completed_at) - Date.parse(run.started_at)) / 1000;
  if (run.conclusion === 'failure' && !run.verdict_posted && dur <= 120) return INFRA_FAILURE;
  if (run.conclusion === 'failure' && run.verdict_posted) return 'verdict_fail';
  return 'other_failure';
}
export function auditFallbackState({ runs = [], pending = [], now = Date.now(), builder = null }) {
  const classified = runs.map(classifyRun).filter(c => c !== 'ignored');
  let consecutiveInfra = 0;
  for (const c of classified) { if (c === INFRA_FAILURE) consecutiveInfra++; else break; }
  const breakerOpen = consecutiveInfra >= 3;
  const lastHealthy = classified.includes('healthy');
  // Alternate reviewer: ChatGPT evaluator route only; Kilo/Ren/Freebuff are builders, never auditors of own work.
  const alternate = builder === 'ChatGPT' ? null : 'ChatGPT';
  return {
    state: breakerOpen ? 'DOWN' : consecutiveInfra > 0 ? 'DEGRADED' : 'HEALTHY',
    consecutiveInfraFailures: consecutiveInfra,
    circuitBreakerOpen: breakerOpen,
    retriggerAllowed: !breakerOpen,
    backoffHours: breakerOpen ? 12 : consecutiveInfra * 2,
    queuedRequests: breakerOpen ? pending.map(p => ({ ...p, status: 'queued_checkpoint', alternateReviewer: alternate })) : pending,
    alternateReviewer: breakerOpen ? alternate : null,
    selfAuditForbidden: true,
    healthProbe: breakerOpen ? 'watch_next_organic_claude_run_success_then_close_breaker_and_replay_queue_once' : 'none',
    autoResume: breakerOpen && lastHealthy === false ? 'on_first_successful_claude_run' : 'immediate',
    evidence: { classifiedRuns: classified, evaluatedAt: new Date(now).toISOString() },
  };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const input = JSON.parse(process.argv[2] || '{}');
  console.log(JSON.stringify(auditFallbackState(input), null, 2));
}

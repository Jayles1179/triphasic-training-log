#!/usr/bin/env node
// Controlled off-peak maintenance execution (Refs #148). Deterministic.
// Consumes real shapes: #242 confirmedZombieCount, #244 actionable[].
// Default dry-run. Execution requires ALL: off-peak America/New_York
// 01:00-06:00, explicit authorization token flag, rollbackReady true,
// item non-destructive or separately authorized. Bounded retries (max 2),
// per-item safety check, abort-all on first failure (rollback protection:
// no partial destructive sequence). Executor is injected; CLI never runs
// destructive commands itself.
export function easternHour(date = new Date()) {
  return Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", hour: "numeric", hour12: false }).format(date)) % 24;
}
export function planMaintenance({ metrics242 = {}, stalled244 = {}, now = new Date() } = {}) {
  const hour = easternHour(now);
  const offPeak = hour >= 1 && hour < 6;
  const items = [];
  if ((metrics242.confirmedZombieCount ?? 0) > 0)
    items.push({ id: "zombie-branch-cleanup", destructive: true, count: metrics242.confirmedZombieCount });
  for (const a of stalled244.actionable ?? [])
    items.push({ id: `stalled:${a.id ?? a.pr ?? "unknown"}`, destructive: false, action: a.action ?? "checkpoint" });
  return { offPeak, easternHour: hour, items: items.map(i => ({ ...i, eligible: offPeak })) };
}
export async function executeMaintenance(plan, { authorize = false, rollbackReady = false, executor, maxRetries = 2, abortSignal = null } = {}) {
  const retries = Math.max(0, Math.min(Number.isFinite(maxRetries) ? maxRetries : 0, 2));
  if (!plan.offPeak) return { executed: [], deferred: plan.items.map(i => i.id), reason: "not off-peak America/New_York" };
  if (!authorize) return { executed: [], deferred: plan.items.map(i => i.id), reason: "dry-run: explicit authorization required" };
  if (!rollbackReady) return { executed: [], deferred: plan.items.map(i => i.id), reason: "rollback not ready" };
  const executed = [];
  for (const item of plan.items) {
    if (abortSignal?.aborted) return { executed, aborted: true, reason: "emergency abort: no further items run" };
    if (item.destructive && !item.authorized) { executed.push({ id: item.id, status: "skipped-destructive-unauthorized" }); continue; }
    let attempt = 0, ok = false;
    while (attempt <= retries && !ok) {
      attempt++;
      try { await executor(item); ok = true; } catch { if (attempt > retries) break; }
    }
    executed.push({ id: item.id, status: ok ? "done" : "failed", attempts: attempt });
    if (!ok) return { executed, aborted: true, reason: `item ${item.id} failed after bounded retries; sequence aborted, no further items run` };
  }
  return { executed, aborted: false };
}

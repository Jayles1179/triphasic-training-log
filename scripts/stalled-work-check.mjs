// Deterministic stalled-work detection (#148 reliability lane).
// Replaces repetitive AI polling of open PRs: given PR metadata (number,
// head SHA, updated_at, CI conclusion, latest AUDIT-VERDICT for that head,
// audit-job error count), classify each PR so a human/agent only acts on
// real stalls. Read-only; no credentials retained, compact output only.
import {pathToFileURL} from "node:url";

export const STALE_MS = 6 * 60 * 60 * 1000; // no update for 6h = stalled

export function classifyPr(pr, nowMs) {
  if (!pr || typeof pr.number !== "number") return {state: "unknown"};
  const age = nowMs - Date.parse(pr.updated_at || "");
  if (pr.ci === "failure") return {number: pr.number, state: "ci-failed", action: "builder-fix"};
  if (pr.auditVerdict === "FAIL") return {number: pr.number, state: "audit-failed", action: "builder-fix"};
  if (pr.ci === "success" && pr.auditVerdict === "PASS")
    return {number: pr.number, state: "ready-to-merge", action: "merge-deploy-verify"};
  if (pr.ci === "success" && (pr.auditErrors || 0) >= 2 && !pr.auditVerdict)
    return {number: pr.number, state: "audit-infra-blocked", action: "retrigger-audit"};
  if (Number.isFinite(age) && age > STALE_MS)
    return {number: pr.number, state: "stalled", action: "checkpoint-or-reassign", ageHours: Math.round(age / 36e5)};
  return {number: pr.number, state: "in-progress", action: "none"};
}

export function summarize(prs, nowMs = Date.now()) {
  const rows = (prs || []).map(pr => classifyPr(pr, nowMs));
  const actionable = rows.filter(r => r.action && r.action !== "none");
  return {total: rows.length, actionable, rows};
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const input = JSON.parse(process.argv[2] || "[]");
  console.log(JSON.stringify(summarize(input), null, 2));
}

#!/usr/bin/env node
// CGA off-peak maintenance planner (Refs #148). DRY-RUN ONLY: lists eligible
// maintenance from deterministic inputs (#242 metrics / #244 stalled output
// shapes where present). Never executes, deletes, merges, or deploys.
import { readFileSync } from "node:fs";
export function planMaintenance(input = {}, now = new Date()) {
  const hour = now.getHours();
  const offPeak = hour >= 1 && hour < 6;
  const items = [];
  for (const s of input.stalled || []) items.push({ kind: "stalled-work", ref: s.ref ?? s.number ?? null, action: s.action ?? "review", destructive: false });
  if ((input.metrics?.openIssueEvidence?.confirmedZombies ?? 0) > 0)
    items.push({ kind: "zombie-issues", count: input.metrics.openIssueEvidence.confirmedZombies, action: "explicit closure review", destructive: false });
  for (const b of input.mergedBranches || []) items.push({ kind: "merged-branch-cleanup", ref: b, action: "delete after audit (manual)", destructive: true });
  return { dryRun: true, offPeak, generatedAt: now.toISOString(),
    eligible: offPeak ? items : [], deferred: offPeak ? [] : items,
    note: "Planner only. Destructive items require explicit human/agent authorization at execution time." };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const input = process.argv[2] ? JSON.parse(readFileSync(process.argv[2], "utf8")) : {};
  console.log(JSON.stringify(planMaintenance(input), null, 2));
}

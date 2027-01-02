import {test} from "node:test";
import assert from "node:assert/strict";
import {classifyPr, summarize, STALE_MS} from "../scripts/stalled-work-check.mjs";

const now = Date.parse("2026-12-24T00:00:00Z");
const fresh = new Date(now - 60e3).toISOString();
const stale = new Date(now - STALE_MS - 60e3).toISOString();

test("ci failure and audit FAIL route to builder", () => {
  assert.equal(classifyPr({number: 1, updated_at: fresh, ci: "failure"}, now).action, "builder-fix");
  assert.equal(classifyPr({number: 2, updated_at: fresh, ci: "success", auditVerdict: "FAIL"}, now).action, "builder-fix");
});
test("CI success + audit PASS is ready to merge", () => {
  assert.equal(classifyPr({number: 3, updated_at: fresh, ci: "success", auditVerdict: "PASS"}, now).state, "ready-to-merge");
});
test("repeated audit-job errors with CI green = infra blocked, retrigger", () => {
  const r = classifyPr({number: 4, updated_at: fresh, ci: "success", auditErrors: 3}, now);
  assert.equal(r.state, "audit-infra-blocked");
  assert.equal(r.action, "retrigger-audit");
});
test("stale PR flagged; fresh in-progress untouched; duplicates not created", () => {
  assert.equal(classifyPr({number: 5, updated_at: stale, ci: "in_progress"}, now).state, "stalled");
  const s = summarize([
    {number: 5, updated_at: stale, ci: "in_progress"},
    {number: 6, updated_at: fresh, ci: "in_progress"},
  ], now);
  assert.equal(s.total, 2);
  assert.deepEqual(s.actionable.map(r => r.number), [5]);
});

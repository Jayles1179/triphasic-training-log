import { test } from "node:test";
import assert from "node:assert/strict";
import { assessRollback } from "../scripts/rollback-readiness.mjs";
import { validateCheckpoint, claimCheck } from "../scripts/continuation-checkpoint.mjs";
import { planMaintenance } from "../scripts/offpeak-maintenance-plan.mjs";

const good = { lastDeploy: { conclusion: "success", sha: "abc1234", runId: 1 }, mainSha: "abc1234",
  liveBuildId: "b1", expectedBuildId: "b1", previousGoodSha: "def5678", smokeAssetsMatch: true };
test("rollback ready when all facts good", () => assert.equal(assessRollback(good).ready, true));
test("rollback not ready on failed deploy / build mismatch / no revert target", () => {
  assert.equal(assessRollback({ ...good, lastDeploy: { conclusion: "failure", sha: "abc1234" } }).ready, false);
  assert.equal(assessRollback({ ...good, liveBuildId: "old" }).ready, false);
  assert.equal(assessRollback({ ...good, previousGoodSha: "abc1234" }).ready, false);
  assert.equal(assessRollback({}).ready, false);
});
const cp = { owner: "Ren+Kilo", branch: "cga/x", sha: "abc1234", tests: "4/4", audit: "pending", nextAction: "audit", updatedAt: new Date().toISOString() };
test("checkpoint validates and rejects bad schema", () => {
  assert.equal(validateCheckpoint(cp).valid, true);
  assert.equal(validateCheckpoint({ owner: "x" }).valid, false);
  assert.equal(validateCheckpoint({ ...cp, audit: "maybe" }).valid, false);
});
test("claim check prevents duplicate execution, allows stale/other branch", () => {
  assert.equal(claimCheck([cp], { ...cp, owner: "Freebuff" }).allowed, false);
  assert.equal(claimCheck([cp], { ...cp, branch: "cga/y", owner: "Freebuff" }).allowed, true);
  assert.equal(claimCheck([{ ...cp, updatedAt: "2020-01-01T00:00:00Z" }], { ...cp, owner: "Freebuff" }).allowed, true);
});
test("maintenance planner is dry-run, off-peak gated, reuses metrics/stalled shapes", () => {
  const input = { stalled: [{ ref: 235, action: "builder-fix" }], metrics: { openIssueEvidence: { confirmedZombies: 2 } }, mergedBranches: ["old"] };
  const night = planMaintenance(input, new Date("2026-12-24T03:00:00"));
  assert.equal(night.dryRun, true); assert.equal(night.eligible.length, 3);
  const day = planMaintenance(input, new Date("2026-12-24T12:00:00"));
  assert.equal(day.eligible.length, 0); assert.equal(day.deferred.length, 3);
});

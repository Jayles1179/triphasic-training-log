#!/usr/bin/env node
// CGA deterministic rollback-readiness check (Refs #148). Read-only.
// Collect inputs: lastDeploy + previousGoodDeploy from GitHub Actions deploy
// runs (conclusion, head_sha, id); mainSha/previousGoodSha full 40-char SHAs;
// liveBuildId from GET /version.json; expectedBuildId from deployed /sw.js;
// smokeAssetsMatch from production-readiness-smoke result.
// Output separates productionHealthy from rollbackReady: a failed deploy with
// a valid revert target is rollback-ready exactly when rollback is needed.
// Exit 0 rollbackReady, 1 not ready, 2 bad input. No shell command is emitted;
// recovery is a revert PR through the protected flow.
import { readFileSync } from "node:fs";
const FULL_SHA = /^[0-9a-f]{40}$/i;
export function assessRollback(f) {
  const checks = [];
  const add = (name, ok, detail) => checks.push({ name, ok: !!ok, detail });
  const mainOk = FULL_SHA.test(f?.mainSha ?? "");
  const targetOk = FULL_SHA.test(f?.previousGoodSha ?? "") && f.previousGoodSha !== f?.mainSha;
  add("main-sha-full", mainOk, mainOk ? f.mainSha : "missing or not a full 40-char SHA");
  add("last-deploy-success", f?.lastDeploy?.conclusion === "success", f?.lastDeploy?.conclusion ?? "missing");
  add("deploy-sha-is-main", mainOk && f?.lastDeploy?.sha === f.mainSha, "deploy head vs main");
  add("live-build-matches", !!f?.liveBuildId && f.liveBuildId === f?.expectedBuildId, "live vs expected build ID");
  add("smoke-assets-match", f?.smokeAssetsMatch === true, String(f?.smokeAssetsMatch ?? "missing"));
  add("revert-target-full-sha", targetOk, targetOk ? f.previousGoodSha : "missing, short, hostile, or equal to main");
  add("revert-target-own-deploy-success",
    targetOk && f?.previousGoodDeploy?.conclusion === "success" && f.previousGoodDeploy?.sha === f.previousGoodSha,
    f?.previousGoodDeploy?.conclusion ?? "missing");
  const byName = Object.fromEntries(checks.map(c => [c.name, c.ok]));
  const productionHealthy = ["main-sha-full","last-deploy-success","deploy-sha-is-main","live-build-matches","smoke-assets-match"].every(n => byName[n]);
  const rollbackReady = byName["main-sha-full"] && byName["revert-target-full-sha"] && byName["revert-target-own-deploy-success"];
  return {
    productionHealthy, rollbackReady, checks,
    recovery: rollbackReady
      ? `Open a revert PR reverting range ${f.previousGoodSha}..${f.mainSha} through the protected flow (CI + independent audit); production ships only via the GitHub workflow.`
      : null,
  };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const raw = process.argv[2] ? readFileSync(process.argv[2], "utf8") : readFileSync(0, "utf8");
    const r = assessRollback(JSON.parse(raw));
    console.log(JSON.stringify(r, null, 2));
    process.exit(r.rollbackReady ? 0 : 1);
  } catch (e) { console.error(JSON.stringify({ rollbackReady: false, error: String(e.message || e) })); process.exit(2); }
}

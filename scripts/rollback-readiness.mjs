#!/usr/bin/env node
// CGA deterministic rollback-readiness check (Refs #148). Read-only.
// Input: JSON facts (file arg or stdin): {lastDeploy:{conclusion,sha,runId},
// mainSha, liveBuildId, expectedBuildId, previousGoodSha, smokeAssetsMatch}
// Output: JSON verdict. Exit 0 ready, 1 not ready, 2 bad input.
import { readFileSync } from "node:fs";
export function assessRollback(f) {
  const checks = [];
  const add = (name, ok, detail) => checks.push({ name, ok: !!ok, detail });
  add("last-deploy-success", f?.lastDeploy?.conclusion === "success", f?.lastDeploy?.conclusion ?? "missing");
  add("deploy-sha-is-main", !!f?.lastDeploy?.sha && f.lastDeploy.sha === f?.mainSha, `${f?.lastDeploy?.sha ?? "?"} vs main ${f?.mainSha ?? "?"}`);
  add("live-build-matches", !!f?.liveBuildId && f.liveBuildId === f?.expectedBuildId, `${f?.liveBuildId ?? "?"} vs ${f?.expectedBuildId ?? "?"}`);
  add("revert-target-identified", /^[0-9a-f]{7,40}$/i.test(f?.previousGoodSha ?? "") && f.previousGoodSha !== f?.mainSha, f?.previousGoodSha ?? "missing");
  add("smoke-assets-match", f?.smokeAssetsMatch === true, String(f?.smokeAssetsMatch ?? "missing"));
  return { ready: checks.every(c => c.ok), checks, revertCommand: f?.previousGoodSha ? `git revert --no-commit ${f.mainSha} # or reset deploy to ${f.previousGoodSha}` : null };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    const raw = process.argv[2] ? readFileSync(process.argv[2], "utf8") : readFileSync(0, "utf8");
    const r = assessRollback(JSON.parse(raw));
    console.log(JSON.stringify(r, null, 2));
    process.exit(r.ready ? 0 : 1);
  } catch (e) { console.error(JSON.stringify({ ready: false, error: String(e.message || e) })); process.exit(2); }
}

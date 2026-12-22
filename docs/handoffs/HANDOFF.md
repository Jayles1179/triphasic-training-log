# CGA Athletics handoff

Canonical handoff record for Issues, batches and agent coordination (Issue #174).
Every handoff records: changed files, script/test output, open risk, next
command. Rules and definition of done are in `CLAUDE.md`; queue is `QUEUE.md`.

## Current handoff — Issue #174 governance cutover

- **Batch / issue:** #174 CGA Development Operations 2.0 — governance freeze
  and batched delivery.
- **Branch:** `ops/issue-174-governance-cutover`
- **Base:** `main` at `d89b3ea3c84fc0095a8e149dac54d13ccefdb84f` after PR
  #189 merged the trusted `workflow_run` guard (PR #177 merged earlier at
  `14538a65e189dbc738c11c0fd3557227dd5151d7`). This follow-up on the same branch
  removes the temporary `pull_request` bootstrap trigger and verifies the
  trusted check on the PR head. Exact PR head SHAs and required-check run URLs
  are canonical on each PR.
- **Backup:** `backup/pre-governance-20261222` at `720a9d74e6f108566696cfc19d2df2c0088d07be`
  (existing branch; main advanced after the backup through PRs #176 and
  #180–#184).
- **Active builder:** Freebuff. **Independent auditor:** opposite-model reviewer
  (independent cross-model audit required once per batch; routine human
  approval is not required under the autonomous, exception-based ruleset).
  Independent audit of PR #177 head `1f4f1aa`: **PASS for merge readiness**
  with the mandatory post-merge cleanup of the bootstrap trigger on this branch.
- **Batch lock:** `docs/governance/batch-lock.json` is bootstrapped here with
  freeze active and batch state `open`; the governance PR is authorized by
  `GOVERNANCE-AUTHORIZED` in owner-authored Issue #174. The follow-on batch is
  authorized only by a separate governance change after this PR is merged and
  verified.

### Changed files

- `CLAUDE.md` — canonical queue reference and Development Operations 2.0 rules;
  existing safety, testing and production verification rules preserved.
- `QUEUE.md` — canonical CGA queue, lane map, reconciled outstanding work,
  cadence, budget and schedule gates.
- `docs/handoffs/HANDOFF.md` — this handoff record.
- `docs/governance/batch-lock.json` — base-branch batch lock and freeze state.
- `.github/CODEOWNERS` — valid owner (`@Jayles1179`) and governance paths.
- `.github/pull_request_template.md` — batch, tests, safety, audit and
  production verification fields.
- `.github/workflows/governance-guard.yml` — deterministic read-only guard.
- `.github/workflows/auto-merge-bot-prs.yml` — bot auto-merge also refuses
  governance path changes.
- `ops/governance-guard.mjs` — base-branch lock/freeze/authorization policy;
  malformed locks and empty file lists fail closed.
- `test-harness/governance-guard.test.mjs` — permitted, prohibited, bootstrap,
  freeze, fail-closed and unauthorized-override tests.

### Script and test output

- `node --check ops/governance-guard.mjs` — passed.
- `node --test test-harness/governance-guard.test.mjs` — 18 tests passed, 0
  failed (bootstrap, permitted change, prohibited change, freeze, P0 override,
  unauthorized PR-body marker, pull request rejected as an authorization issue,
  base-lock protection, malformed lock and empty file-list fail-closed cases,
  locked batch scope).
- `node production-source/scripts/build.mjs` — exit 0.
- `bash cga-agent-ops-build.sh --self-test` — 15 tests passed, 0 failed; no
  repository files changed.
- PR #177 required checks on merged head `1f4f1aa`: `tests` **success**
  (run 51080513507), `governance-guard` **success** (runs 51080513519 and
  51082203660). PR #177 squash-merged at `14538a6`.
- Production deploy run 51082702816 **success** on `main` at `14538a6`: all
  build, harness, node-test, journal smoke, Cloudflare deploy, live asset,
  App Store/public page, growth, authenticated readiness/trainer and live
  account setup steps succeeded. Live verification: cgaathletics.fit public
  pages HTTP 200 with CGA ATHLETICS, subscription $7.99, app root 302,
  `/api/app/me` and forged Apple notification 401, CORS `capacitor://localhost`,
  live `app.js` / `style.css` / `exercise-videos.js` hashes match tested source.
- Independent audit iterations: `f244924` failed (trust boundary, malformed
  locks, empty file list); `4d81c05` failed (pull request accepted as an
  authorization issue); `1f4f1aa` passed with the cleanup condition.
- Independent audit of PR #189 `53abf8b`: **PASS for merge readiness — bootstrap
  only**; PR #189 squash-merged at `d89b3ea` (trusted `workflow_run` code with
  temporary `pull_request` bootstrap job).
- PR #171 review: merged `main` into
  `cga/half-kneeling-thoracic-photo-guide`, resolved the
  `production-source/CHANGELOG.md` conflict by keeping both entries, and moved
  the exercise-render `CLAUDE.md` rule into this governance PR (branch commit
  `067f22d`). PR #171 is mergeable again; its `tests` workflow runs on the new
  head.

### Operating rules (reconciled 2026-12-22)

- Autonomous, exception-based development: automatically diagnose, repair,
  test, merge, deploy and verify approved changes.
- The owner configured the `main safety` ruleset: required pull request,
  required `tests` and `governance-guard` checks, deletion and force-push
  protection, 0 required human approvals and no bypass permissions.
- Do not request routine human approvals. Independent cross-model auditing
  remains required once per batch, with evidence in the PR, `QUEUE.md` and
  this handoff. Never bypass failing tests or fabricate audit results.
- Escalate only for additional spending, destructive database changes, security
  permission changes or unrecoverable technical blockers. Maintain $0 additional
  costs and preserve all training engine, customer-data and rollback safeguards.

### Open risks

- Independent cross-model audit for the latest PR commit is required before
  merge; it must not be fabricated or skipped.
- Trusted guard cleanup: PR #189 merged trusted `workflow_run` code with a
  temporary `pull_request` bootstrap job. This PR removes that trigger. Verify
  the API-created `governance-guard` check satisfies the required ruleset on
  this PR and on `main` before closing Issue #174 or merging another batch.
- D1 backup retention and free Actions quota remain owner-gated before any new
  schedule is enabled.

### Next command

- Verify this PR's trusted `governance-guard` check, merge it, wait for the
  deploy on `main`, verify production, and close Issue #174 only after that
  verified state. Then authorize a separate governance change that lifts the
  freeze and locks the next batch (PR #179, one active builder, independent
  auditor), install the governance agent-operations package into that
  authorized batch, complete tests and independent audit, merge/deploy/verify
  PR #179 through the same workflow, and update `QUEUE.md` and this handoff.
  Resume the consolidated UI polish batch only in its own locked batch.

## Handoff template

- **Batch / issue:**
- **Branch / base SHA:**
- **Builder / independent auditor:**
- **Changed files:**
- **Script/test output (exact commit):**
- **Open risk:**
- **Next command:**

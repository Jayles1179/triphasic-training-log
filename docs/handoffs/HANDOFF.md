# CGA Athletics handoff

Canonical handoff record for Issues, batches and agent coordination (Issue #174).
Every handoff records: changed files, script/test output, open risk, next
command. Rules and definition of done are in `CLAUDE.md`; queue is `QUEUE.md`.

## Current handoff — Issue #174 governance cutover

- **Batch / issue:** #174 CGA Development Operations 2.0 — governance freeze
  and batched delivery.
- **Branch:** `ops/issue-174-governance-cutover`
- **Base:** `main` at `e54505e` (latest synchronized main; branch also merged
  current main at `e54505e` to stay mergeable).
- **Backup:** `backup/pre-governance-20261222` at `720a9d74e6f108566696cfc19d2df2c0088d07be`
  (existing branch; main advanced after the backup through PRs #176 and
  #180–#184).
- **Active builder:** Freebuff. **Independent auditor:** opposite-model reviewer
  (independent cross-model audit required once per batch; routine human
  approval is not required under the autonomous, exception-based ruleset).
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
- `ops/governance-guard.mjs` — base-branch lock/freeze/authorization policy.
- `test-harness/governance-guard.test.mjs` — permitted, prohibited, bootstrap,
  freeze and unauthorized-override tests.

### Script and test output

- `node --check ops/governance-guard.mjs` — passed.
- `node --test test-harness/governance-guard.test.mjs` — 14 tests passed, 0
  failed (bootstrap, permitted change, prohibited change, freeze, P0 override,
  unauthorized PR-body marker, base-lock protection).
- `node production-source/scripts/build.mjs` — exit 0.
- `node test-harness/run-all.mjs` — 98/99 suites passed; `journal-smoke.mjs`
  passed. The only failure was `mobile-workout-dock.test.mjs`, which requires a
  local Chrome/Chromium binary that is not installed in this workspace VM
  (`Chrome/Chromium must be installed for the mobile layout gate`). The GitHub
  `PR tests` workflow is the authoritative clean-runner result for that suite.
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
- `main safety` ruleset changes must not weaken deletion/force-push protection
  or add bypass actors.
- D1 backup retention and free Actions quota remain owner-gated before any new
  schedule is enabled.

### Next command

- Verify the latest PR checks and independent cross-model audit, squash-merge
  PR #177, wait for **Deploy Triphasic Training Log** on `main`, verify live
  production at cgaathletics.fit, and close Issue #174 only after verified
  deployment. Then authorize a separate governance change that lifts the freeze
  and locks the next batch (PR #179, one active builder, independent auditor),
  install the governance agent-operations package into that authorized batch,
  complete tests and independent audit, merge/deploy/verify PR #179 through the
  same workflow, and update `QUEUE.md` and this handoff. Resume the consolidated
  UI polish batch only in its own locked batch.

## Handoff template

- **Batch / issue:**
- **Branch / base SHA:**
- **Builder / independent auditor:**
- **Changed files:**
- **Script/test output (exact commit):**
- **Open risk:**
- **Next command:**

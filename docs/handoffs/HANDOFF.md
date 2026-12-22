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
  / repository owner (required approval pending).
- **Batch lock:** `docs/governance/batch-lock.json` is added by this governance
  PR and, once this PR is approved and merged, pre-authorizes the Issue #174
  agent-operations and security-triage batch on
  `feat/security-reachability-triage` (builder Freebuff, independent auditor,
  restricted allowed_paths, freeze lifted for this batch). The governance PR
  itself is authorized by `GOVERNANCE-AUTHORIZED` in owner-authored Issue #174.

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

### Open risks

- Required independent PR approval is a hard requirement; the PR author cannot
  self-approve. Merge, production deploy and live verification must wait for
  that approval.
- `main safety` ruleset updates must not weaken existing deletion/force-push
  protection or add bypass actors.
- D1 backup retention and free Actions quota remain owner-gated before any new
  schedule is enabled.

### Next command

- After required independent approval: run the governance PR merge (squash),
  wait for **Deploy Triphasic Training Log** on `main`, verify live production,
  then install the agent-operations package into the authorized
  `feat/security-reachability-triage` batch, run its tests and independent
  audit, deploy through the same workflow, verify production, update `QUEUE.md`
  and this handoff with the verified deploy run, and close Issue #174. Only
  after that resume the consolidated UI polish batch.

## Handoff template

- **Batch / issue:**
- **Branch / base SHA:**
- **Builder / independent auditor:**
- **Changed files:**
- **Script/test output (exact commit):**
- **Open risk:**
- **Next command:**

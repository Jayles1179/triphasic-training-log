# CGA Athletics handoff

Canonical handoff record for Issues, batches and agent coordination (Issue #174).
Every handoff records: changed files, script/test output, open risk, next
command. Rules and definition of done are in `CLAUDE.md`; queue is `QUEUE.md`.

## Current handoff — Issue #197 security triage batch lock and records correction

- **Batch / issue:** Issue #197 Advisory Security & Reachability Triage Agent
  (deterministic-only) redesign. Owner-authored Issue #197 carries
  `GOVERNANCE-AUTHORIZED`; its number appears in every branch name for this work.
- **Branch:** `ops/issue-197-batch-lock`
- **Base:** `main` at `eb3b49521c9290e24e33ac3c6fb91179b0ff3e7f` (PR #171).
- **Active builder:** Freebuff. **Independent auditor:** Claude (owner account,
  separate model). Routine human approval is not required; the owner-account
  audit PASS on the exact head is required.

### Verified history retained

- **Issue #174:** closed as completed 2026-12-22T17:19:05Z. Records PR #193
  (`adf8ffa`, PASS `auditor=Claude builder=Freebuff`) merged at `9e7e2ac`;
  deploy run 51119218463 printed `PASS deploy audit gate` and live checks
  passed. Cutover releases: #192 (deploy 51105629569), #185 (deploy
  51110627484, `LIVE GPX IMPORT`), #188 (deploy 51114668786). Live gate proof on
  #185: no verdict `failure` 16:24:58 UTC blocked; FAIL `failure` 16:25:40 UTC
  blocked; PASS `success` 16:31:54 UTC allowed.
- **FAIL history kept:** PR #177 (`1f4f1aa`), #189 (`53abf8b`) and #190
  (`e484880`) were merged on FAIL, not audited passing. Links:
  - https://github.com/Jayles1179/triphasic-training-log/pull/177#pullrequestreview-6461882386
  - https://github.com/Jayles1179/triphasic-training-log/pull/189#pullrequestreview-6462405428
  - https://github.com/Jayles1179/triphasic-training-log/pull/190#issuecomment-7956050156
- **Tracking issue #194 / PR #171 (half-kneeling thoracic rotation):** closed
  as completed 2026-12-22T17:41:00Z. PR #171 PASS on `c9f627b`
  (`auditor=Claude builder=Codex/Freebuff`), merged at `eb3b495`; deploy run
  51123755546 printed `PASS deploy audit gate`; live image SHA256
  `a952f7ed1e0abf7d5cd84854a2e4573a91bdd77ab3b00408316e0742529222a7` matches
  the audited manifest and live `exercise-videos.js` matches `main`.
- **Tracking references corrected:** tracking issues are real issues, not pull
  request numbers. PR #171 is tracked by Issue #194; the security triage
  redesign is tracked by Issue #197. Old PR #179 is the superseded early-FAIL
  implementation; its PR number is not a tracking issue.

### Active locked batch (Issue #197)

- **Authorization:** owner-authored Issue #197 `GOVERNANCE-AUTHORIZED` for the
  security triage redesign, its `.github/` workflow changes, the batch lock and
  the QUEUE/HANDOFF tracking-reference correction. No marker was added to any
  other issue.
- **Lock change in this PR:** `docs/governance/batch-lock.json` sets freeze
  `active: false` for this single batch and `batch.state: locked` with issue
  `197`, branch `ops/issue-197-security-reachability-triage`, builder Freebuff,
  auditor Claude, and allowed paths limited to the triage workflow, rules,
  script, docs and test.
- **Old PR #179 audit FAIL (redesign required):** no `pull_request_target`; use
  `workflow_run` after `PR tests`; check out the default branch and compare from
  the merge base; pin Semgrep and keep rules in the repository; report plainly
  when the scan did not run; put the report in the job summary with no write
  token or comment job; simplify the 990-line script; use the Issue #197
  authorization and branch naming. Keep deterministic-only, read-only analysis
  of PR files as data, $0 cost, no secrets, schedules or app/customer-data
  changes.
- **Queue state:** #187 GPX verified, Apple Health (TestFlight + real iPhone),
  Health Connect (Android app) and Strava (off) remain open; #186 spoken cues
  live and waiting for Jason to listen on iPhone; UI polish stays held until
  this locked batch is verified.

### Accepted limits from the #192 audit

- All agents share one login, so a fake PASS or a deleted FAIL cannot be
  detected.
- Changing a PR's description after the check passes does not re-run the
  check.
- Re-running an old deploy as a rollback is refused by design. Roll back with a
  revert PR, or a PASS naming that exact `main` commit.

### Changed files in this PR

- `docs/governance/batch-lock.json` — lock Issue #197 batch and lift freeze for
  that batch only.
- `QUEUE.md` — correct tracking references (#194 for PR #171, #197 for the
  triage redesign), update verified #171 status and active batch state.
- `docs/handoffs/HANDOFF.md` — this handoff.

### Script and test output (exact commit is canonical on the PR)

- Governance-only change; `git diff --check` clean; `batch-lock.json` parsed as
  valid JSON.
- Required checks (`tests`, trusted `governance-guard`) and Claude's exact-head
  `AUDIT-VERDICT: PASS` are pending; do not merge without them.

### Open risks

- Independent audit and required checks are required on this exact head.
- The lock is read from the protected base branch; until this PR merges, the
  redesign PR cannot pass `governance-guard`.
- The redesign must keep PR-head files as data only and prove no untrusted PR
  code executes in privileged workflow paths.

### Next command

- Wait for `tests`, trusted `governance-guard` and Claude's PASS on this exact
  head; merge only this exact head, let **Deploy Triphasic Training Log** pass
  the audit gate, verify production, then push the redesigned triage PR on
  `ops/issue-197-security-reachability-triage` and request Claude's full audit.

### Operating rules (reconciled 2026-12-22)

- Autonomous, exception-based development: automatically diagnose, repair,
  test, merge, deploy and verify approved changes.
- The owner configured the `main safety` ruleset: required pull request,
  required `tests` and `governance-guard` checks, deletion and force-push
  protection, 0 required human approvals and no bypass permissions.
- Routine human approval is not requested. Independent cross-model auditing
  remains required once per batch; the merge gate reads the newest owner-account
  `AUDIT-VERDICT` comment on the exact head (PASS required). Never bypass
  failing tests, required checks, deploy gates or fabricate audit results.
- Escalate only for additional spending, destructive database changes, security
  permission changes or unrecoverable technical blockers. Maintain $0 additional
  costs and preserve all training engine, customer-data and rollback safeguards.
- `pull_request_target` is blocked by GitHub default in public repositories;
  trusted code runs from the default branch on `workflow_run` and
  `issue_comment` and posts commit statuses. Untrusted PR code is never
  executed.

## Handoff template

- **Batch / issue:**
- **Branch / base SHA:**
- **Builder / independent auditor:**
- **Changed files:**
- **Script/test output (exact commit):**
- **Open risk:**
- **Next command:**

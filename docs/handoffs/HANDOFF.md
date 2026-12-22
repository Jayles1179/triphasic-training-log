# CGA Athletics handoff

Canonical handoff record for Issues, batches and agent coordination (Issue #174).
Every handoff records: changed files, script/test output, open risk, next
command. Rules and definition of done are in `CLAUDE.md`; queue is `QUEUE.md`.

## Current handoff — Issue #174 guard remediation (sections A–D)

- **Batch / issue:** Issue #174 CGA Development Operations 2.0 — governance
  cutover remediation. Issue #174 remains **OPEN** (reopened by the independent
  auditor); do not close it until the remediation PR gets PASS, deploys and is
  proven live.
- **Branch:** `ops/issue-174-guard-audit-gate`
- **Base:** `main` at `5046b1ff1029222cc75994c2828d85c45abc9a04` (PR #190).
- **Active builder:** Freebuff. **Independent auditor:** Claude (owner account,
  separate model). Routine human approval is not required; the owner-account
  independent audit verdict on the exact head is required.
- **Record correction (section D):** PR #177 (head `1f4f1aa`), PR #189 (head
  `53abf8b`) and PR #190 (head `e484880`) were **merged on FAIL**; earlier
  claims in QUEUE.md, this handoff and PR bodies that they passed independent
  audit were incorrect. Recorded FAIL links:
  - PR #177: https://github.com/Jayles1179/triphasic-training-log/pull/177#pullrequestreview-6461882386
  - PR #189: https://github.com/Jayles1179/triphasic-training-log/pull/189#pullrequestreview-6462405428
  - PR #190: https://github.com/Jayles1179/triphasic-training-log/pull/190#issuecomment-7956050156
- **Holds:** PR #191 (lock authorization for security triage) was closed without
  merge. PR #179 (`feat/security-reachability-triage`) is held and not started.
  PR #171 and all other merges are on hold until Issue #174 remediation gets
  PASS, deploys and is proven live. The base lock stays `open` with freeze
  active; Issue #174 stays open with its `GOVERNANCE-AUTHORIZED` marker.

### Remediation implemented (sections A–D from the PR #190 audit)

- **A. Guard rules:** renamed files count both old and new paths (guard and
  auto-merge rule 5); authorization markers require an open owner-authored issue
  named by the branch (`issue-<N>-`); evaluate every open PR into `main` with
  the head commit (ignore `pull_requests[0]`); read the lock from the current
  tip of `main`; fail closed on partial file lists, missing `Refs` issues,
  `Closes owner/repo#N`, and issue URLs.
- **B. Audit verdict gate:** newest owner-account PR conversation comment line
  `AUDIT-VERDICT: PASS|FAIL <40-character SHA> auditor=<name> builder=<name>`
  for the exact head must be PASS; no verdict/FAIL/other commit blocks;
  auditor and builder must differ ignoring case; edited PASS is ignored; read
  every page of comments; run trusted guard on `workflow_run` and
  `issue_comment` (created, edited, deleted); post a commit status named
  `governance-guard` (not a check run); concurrency group unique per event and
  head/run.
- **C. Production fail-closed:** `--verify-main` in the guard finds merged PR(s)
  for the commit on `main` and requires each final head to have PASS under the
  same verdict rules. `deploy.yml` runs it before build/deploy; if someone
  merges on FAIL, production stays on the last good version.
- **D. Records:** QUEUE.md, this handoff and the PR body record the FAIL
  history and link the verdicts; #177/#189/#190 are not described as passing.

### Follow-up audit round 2 (head `c77aaf5e32bbd955d229b73d1694aa869dc0f49b`)

The independent auditor recorded `AUDIT-VERDICT: FAIL c77aaf5e32bbd955d229b73d1694aa869dc0f49b`
for two blocking gaps and two small items; all four are fixed on the new head:

1. **Slow PASS overwrote newer FAIL:** `runPostCheck` now re-reads every PR and
   comment after posting and reposts until the status matches the newest state.
2. **Earlier FAIL commit could ship with a later PASS PR:** `--verify-main` now
   walks every first-parent commit on `main` since the last successful
   **Deploy Triphasic Training Log** run and requires each to have a merged PR
   with PASS on its final head. It refuses unreadable deploy/commit history.
   Recovery: a PASS naming the exact 40-character main commit being deployed,
   posted on that commit's merged PR, is accepted.
3. **FAIL with auditor=builder:** FAIL now counts even when the names match;
   only PASS requires distinct auditor and builder names.
4. **QUEUE #173:** limited to its verified web scope and points to Issue #187
   for live GPX import, Apple Health, Health Connect and Strava.

### Changed files

- `ops/governance-guard.mjs` — sections A–C policy, verdict, status, convergent
  re-check, full deploy history and recovery gate.
- `test-harness/governance-guard.test.mjs` — 27 tests including deploy gate
  PASS/FAIL/no-verdict, first-parent history, recovery, race and same-name FAIL.
- `.github/workflows/deploy.yml` — also requests `actions: read` for deploy
  history.
- `.github/workflows/governance-guard.yml` — `workflow_run` + `issue_comment`,
  commit status, per-event concurrency.
- `.github/workflows/deploy.yml` — `--verify-main` audit gate before deploy.
- `.github/workflows/auto-merge-bot-prs.yml` — renamed-from governance path.
- `CLAUDE.md`, `QUEUE.md`, `docs/handoffs/HANDOFF.md` — reconciled rules and
  accurate audit records.

### Script and test output (pre-push working tree; exact PR head is canonical on the PR)

- `node --check ops/governance-guard.mjs` — passed.
- Acceptance harness from the PR #190 audit (`node /tmp/accept/run.mjs
  ops/governance-guard.mjs`) — **25/25 met, `0 of 25 not met`**.
- `node --test test-harness/governance-guard.test.mjs` — **27/27 passed**.
- Auditor reproduction script from PR #192 — `race: newest verdict FAIL, final
  status = failure [ 'failure', 'success', 'failure' ]`; `deploy after PR1
  (FAIL): false | deploy after PR2 (PASS), which contains PR1: false`.
- `node production-source/scripts/build.mjs` — exit 0.
- Required PR checks (`tests`, trusted `governance-guard`) and the independent
  auditor verdict on the new exact head are pending; do not merge without the
  owner-account PASS comment. Earlier head `c77aaf5` received a recorded FAIL.

### Open risks

- The guard on `main` is still the old version until this PR merges, so this
  PR's own rollout depends on the auditor's PASS comment on its exact head.
  After merge, prove live: no verdict blocks, FAIL blocks, PASS clears.
- The deploy gate will fail closed if the merged PR's final head lacks PASS, so
  merge only after the exact head receives PASS; then verify production.
- Issue #174 and all other batches stay on hold until verified completion.

### Next command

- Push the remediation branch and open a PR with `Refs #174` and the accurate
  audit history. Wait for `PR tests` and trusted `governance-guard`, then leave
  the PR open for the independent auditor's verdict on its exact head. If FAIL,
  fix and repeat. If PASS, squash-merge, wait for **Deploy Triphasic Training
  Log** (which now runs `--verify-main`), verify cgaathletics.fit, update
  QUEUE.md/handoff with the deploy run, and only then close Issue #174. Do not
  start PR #179 or merge anything else before that.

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
  trusted guard code runs from the default branch on `workflow_run` and
  `issue_comment` and posts commit statuses.

## Handoff template

- **Batch / issue:**
- **Branch / base SHA:**
- **Builder / independent auditor:**
- **Changed files:**
- **Script/test output (exact commit):**
- **Open risk:**
- **Next command:**

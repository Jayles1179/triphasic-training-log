# CGA Athletics handoff

Canonical handoff record for Issues, batches and agent coordination (Issue #174).
Every handoff records: changed files, script/test output, open risk, next
command. Rules and definition of done are in `CLAUDE.md`; queue is `QUEUE.md`.

## Current handoff — Issue #195 app-verified audit identities

- **Batch / issue:** Issue #195 App-verified independent audit identities and
  permanent FAIL statuses. Owner-authored Issue #195 carries
  `GOVERNANCE-AUTHORIZED`; its number appears in the branch name. This PR also
  carries the authorized #194/#171 and #196 tracking-reference corrections in
  `QUEUE.md` and this handoff.
- **Branch:** `ops/issue-195-app-verified-audit`
- **Base:** `main` at `eb3b49521c9290e24e33ac3c6fb91179b0ff3e7f` (PR #171).
- **Active builder:** Freebuff. **Independent auditor:** Claude (owner account,
  separate model). Routine human approval is not required; the owner-account
  audit PASS on the exact head is required.
- **Base lock and freeze:** unchanged. The base lock stays `open` and freeze
  stays `active`; there is no batch-lock or freeze change in this PR. Issue #196
  also requires no freeze or lock file change.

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
  redesign is tracked by owner-authored Issue #196. Old PR #179 is the
  superseded early-FAIL implementation; its PR number is not a tracking issue.
  Issue #197 was a duplicate tracking issue: its marker was removed and it was
  closed `not_planned`; PR #198 was closed without merge on Claude's FAIL.
  No marker was added to any other issue.

### Issue #195 changes (app-verified audit identities)

- **Authorization:** owner-authored Issue #195 `GOVERNANCE-AUTHORIZED` covers
  app-verified audit identities, permanent FAIL statuses, the guard, workflow
  and deploy-gate changes, tests, and the QUEUE/HANDOFF tracking corrections.
  No lock or freeze change. `deploy.yml` gets only `statuses: read` added.
- **App stamps:** the guard reads `performed_via_github_app` from the API for
  the PR (`/issues/<n>`) and each comment, matching numeric app ids only
  (Claude `1236702`; Freebuff `null`; Codex `1144995`). Missing, unreadable or
  unrecognized app data blocks PASS and blocks the deploy gate.
- **PASS rules:** a PR not opened through the Claude app needs a PASS comment
  made through the Claude app with typed `auditor=Claude`. A PR opened through
  the Claude app needs a PASS from a non-Claude app whose typed `auditor=`
  matches its stamp, plus an owner-account comment made through the Claude app
  with `BUILD-CONFIRM: <40-character SHA>` for the exact head. Claude cannot
  pass its own PR; a commit pushed after `BUILD-CONFIRM` is refused. An edited
  `BUILD-CONFIRM`, or one missing `created_at`/`updated_at`, does not count, by
  the same rule as an edited PASS: the app stamp shows who created a comment,
  not who edited it.
- **FAIL rules:** a FAIL for the head counts from any owner-account app stamp,
  including unstamped comments. A FAIL verdict writes a permanent commit status
  with context `governance-audit-fail` and description
  `FAIL <comment.created_at>`. It is recorded on `issue_comment` created, edited
  and deleted events using the comment in `GITHUB_EVENT_PATH` (including
  `changes.body.from` for edits), and any FAIL found while reading comments is
  also recorded. A PASS counts only if its comment is newer than every recorded
  FAIL for that head; deleting or editing a FAIL never revives an older PASS.
  The merge check and deploy gate read every page of `/commits/<sha>/statuses`;
  unreadable history blocks and a record from any creator counts.
- **Recovery and retained rules:** a recovery PASS naming the exact `main`
  commit must come through the Claude app, is refused when PR app data is
  missing, and must be newer than every recorded FAIL for that commit. Existing
  protections stay: exact head, newest verdict, no edited PASS, all comment
  pages, re-check after posting, all open PRs sharing the head, no partial file
  lists, base-branch batch lock, and exact-head deploy gate.
- **Audit history:** Claude's first verdict on `786724b` was
  `AUDIT-VERDICT: FAIL`, because a Claude comment edited into a `BUILD-CONFIRM`
  still counted. This commit ignores an edited or undated `BUILD-CONFIRM` and
  adds the merge-check and deploy-gate regression tests.
- **Tests:** guard unit tests cover every rule (41 tests). The existing 25
  acceptance cases were updated with app stamps and all pass; 11 additional
  acceptance cases cover impersonation, BUILD-CONFIRM, typed-name mismatch,
  permanent FAIL statuses, malformed statuses, and deleted/edited comment
  events via `GITHUB_EVENT_PATH`.
- **Tracking corrections and next work:** Issue #196 is the sole authorization
  for the security triage redesign, starting only after #195 is live. One PR on
  a branch containing `issue-196-` replaces PR #179; close PR #179 with a link
  to the replacement. The triage stays advisory, deterministic, read-only,
  job-summary only and $0, with no app, training, customer-data, guard, deploy,
  freeze or lock changes. Issue #196 closes after the triage PR is live and one
  real run is verified.
- **Queue state:** #187 GPX verified; Apple Health (TestFlight + real iPhone),
  Health Connect (Android app) and Strava (off) remain open. #186 spoken cues
  are live and waiting for Jason to listen on iPhone. UI polish stays held until
  #195 is live and #196 is verified.

### Accepted limits after #195

- Remaining #192 limits: changing a PR description after the check passes does
  not re-run the check; re-running an old deploy as a rollback is refused by
  design, so rollback needs a revert PR or a PASS naming the exact `main`
  commit.
- Residual #195 limits: no record is written if GitHub Actions is down when a
  FAIL is posted and deleted; the owner's own comments from the website are
  unstamped and look like Freebuff's; every Claude session on the owner account
  shares one app stamp; a FAIL naming a commit that does not exist may make
  GitHub reject the status, so the check stays red until that comment is
  removed, which fails safe.

### Changed files in this PR

- `ops/governance-guard.mjs` — numeric app-stamp verification, PR-open app
  rules, Claude-opened PR `BUILD-CONFIRM`, typed auditor matching, permanent
  `governance-audit-fail` statuses from events and comment reads, all-pages
  status history, recovery and deploy-gate checks, and fail-closed app/status
  handling.
- `test-harness/governance-guard.test.mjs` — updated fixtures with app stamps
  and added tests for every #195 rule, events, status pages and deploy gate.
- `.github/workflows/governance-guard.yml` — passes `GITHUB_EVENT_PATH` to the
  trusted default-branch guard; keeps `statuses: write` only for that job.
- `.github/workflows/deploy.yml` — adds only `statuses: read` for the deploy
  audit gate.
- `CLAUDE.md` — documents the app-verified audit and permanent FAIL rules.
- `QUEUE.md` — corrects #194/#171, #195 and #196 tracking status and queue
  state; keeps #174/#171 evidence and accepted limits.
- `docs/handoffs/HANDOFF.md` — this handoff.

### Script and test output (exact commit is canonical on the PR)

- `node --test test-harness/governance-guard.test.mjs`: 41 passed, 0 failed.
- Existing 25 acceptance cases (updated with app stamps): 0 of 25 not met.
- Additional #195 acceptance cases: 0 of 11 not met.
- `git diff --check` clean; guard syntax check passed.
- Required PR checks (`tests`, trusted `governance-guard`) and Claude's
  exact-head `AUDIT-VERDICT: PASS` are pending; do not merge without them.

### Open risks

- Independent audit and required checks are required on this exact head; this
  PR is judged by the current guard, and the new guard/deploy gate take effect
  after merge.
- Missing or unreadable app data blocks deployment by design. Historical
  Claude-opened PRs did not have `BUILD-CONFIRM`; the new rule applies to PRs
  merged after this change.
- The triage redesign must wait until #195 is live and must keep PR-head files
  as data only, with no untrusted PR code in privileged workflows.

### Next command

- Wait for `tests`, trusted `governance-guard` and Claude's exact-head
  `AUDIT-VERDICT: PASS` on this PR. If FAIL, fix and repeat. If PASS,
  squash-merge this exact head, wait for **Deploy Triphasic Training Log** to
  print `PASS deploy audit gate`, verify production, then close Issue #195.
  Only after #195 is live, restore the triage redesign onto a branch containing
  `issue-196-` based on the new `main`, open its PR with `Refs #196`, close PR
  #179 with a link to it, request Claude's exact-head PASS, merge/deploy, verify
  one real triage run, and close Issue #196.

### Operating rules (reconciled 2026-12-22)

- Autonomous, exception-based development: automatically diagnose, repair,
  test, merge, deploy and verify approved changes.
- The owner configured the `main safety` ruleset: required pull request,
  required `tests` and `governance-guard` checks, deletion and force-push
  protection, 0 required human approvals and no bypass permissions.
- Routine human approval is not requested. Independent cross-model auditing
  remains required once per batch; the merge gate reads the newest owner-account
  `AUDIT-VERDICT` comment on the exact head with app-verified identity
  (PASS required). Never bypass failing tests, required checks, deploy gates or
  fabricate audit results.
- Escalate only for additional spending, destructive database changes, security
  permission changes or unrecoverable technical blockers. Maintain $0 additional
  costs and preserve all training engine, customer-data and rollback safeguards.
- `pull_request_target` is blocked by GitHub default in public repositories;
  trusted guard code runs from the default branch on `workflow_run` and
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

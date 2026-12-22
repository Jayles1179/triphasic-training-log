# CGA Athletics handoff

Canonical handoff record for Issues, batches and agent coordination (Issue #174).
Every handoff records: changed files, script/test output, open risk, next
command. Rules and definition of done are in `CLAUDE.md`; queue is `QUEUE.md`.

## Current handoff — Issue #196 closing records

- **Batch / issue:** Issue #196 closing records PR (Replaces-PR #200). Owner
  authored Issue #196 carries `GOVERNANCE-AUTHORIZED`; its number appears in
  the branch name. This PR records the verified triage release, the accepted
  limits from Claude's audit and the real triage run to verify.
- **Branch:** `ops/issue-196-closing-records`
- **Base:** `main` at `83a0f0aa3cb8188866d641b84e732b94c82b8a3c` (PR #200).
- **Active builder:** Freebuff. **Independent auditor:** Claude (owner account,
  separate model). Routine human approval is not required; the owner-account
  audit PASS on the exact head is required.
- **Base lock and freeze:** unchanged. The base lock stays `open` and freeze
  stays `active`; there is no batch-lock or freeze change in this PR. Issue #196
  requires no freeze or lock file change.

### Issue #196 closing changes

- **Recorded release:** PR #200 head
  `4cff63a64a0281d603d95918d1dbfbe5d0ca9c36` had Claude's exact-head PASS
  (`auditor=Claude builder=Freebuff`, 19:58:23Z, app `1236702`), squash-merged
  at `83a0f0aa3cb8188866d641b84e732b94c82b8a3c`. Deploy run 51155731310 printed
  `PASS deploy audit gate: merged PR for 83a0f0a has an independent audit
  PASS.`, verified live assets against `83a0f0a` and passed the live checks.
- **Tracking:** old PR #179 (`feat/security-reachability-triage`) was closed
  2026-12-22T19:27:13Z with a link to PR #200; its FAIL history stays recorded.
  Issue #197 (duplicate tracking issue) was closed `not_planned` with its
  marker removed; PR #198 was closed without merge on Claude's FAIL.
- **Triage design verified on `main`:** advisory `workflow_run` after **PR
  tests**; default-branch checkout; open PR found through the read-only API;
  PR head fetched as data into a separate detached worktree and checked
  against the event SHA; merge-base diff with git `--text` and
  `-c core.quotePath=false`, quoted path decoding and hunk line counting;
  pinned `semgrep==1.190.0` with `--disable-nosem` and repository-owned
  `.github/security-triage/rules.yml`; every Semgrep result listed (a result
  outside the parsed diff is `needs_human_review`); deterministic sink scan on
  every added line; statement-local verdicts with the strict `guarded` rule;
  `unreachable` removed from the counts; explicit `Semgrep scan did not run`
  reporting; job-summary output only with `contents: read` and
  `pull-requests: read`; no write token, comment job, artifact upload, secrets,
  schedule or external AI call.
- **Audit history:** Claude's first FAIL on `c2b6193` required ten fixes
  (diff parser bypasses, unsafe labels from neighbouring lines, `unreachable`
  for helper files, `// nosemgrep`, skipped sink-scan lines and backtick
  breakouts). Claude's second FAIL on `b4967e1` required the strict `guarded`
  rule and removal of `unreachable` from counts. All 18 items were fixed with
  regression tests; the final PASS on `4cff63a` confirmed all 18 are closed
  and that planted PR files were not executed.
- **Accepted #196 limits:** if one line holds two operations of the same kind,
  only the first is judged, so `prepare("SELECT 1")...; prepare(id)` on one
  line can still read `guarded`; only 2 of 232 lines with such operations in
  our code have more than one. Semgrep also lists older code in a changed
  file, marked "not matched to the parsed merge-base diff"; that is extra
  noise, not a new problem in the PR. The triage stays advisory, scans changed
  files against the merge base only, and a reviewer must verify every
  `likely_reachable` and `needs_human_review` item.

### Verified history retained

- **Issue #196 security triage redesign:** triage PR #200 merged and deployed
  as recorded above. Issue #196 stays open until Claude confirms one real
  triage run from this closing records PR; then #196 closes as completed.
- **Issue #195 (app-verified audit identities):** closed as completed
  2026-12-22T19:24:12Z after Claude confirmed the live gate. PR #199 head
  `58aede24474e59e6a89c9bf8e1a0460977d4dfdf` had Claude's PASS
  (`auditor=Claude builder=Freebuff`, 19:13:15Z, app `1236702`), merged at
  `42a64e81c3072cbb732f4711a8a38da5f489901b`; deploy run 51146142339 printed
  `PASS deploy audit gate`, verified live assets for `42a64e8` and passed live
  checks. Claude proved the live deleted-FAIL case on PR #179 (`4993f7a`): the
  deleted FAIL comment returns 404, while `governance-audit-fail` =
  `FAIL 2026-12-22T19:22:41Z` stays on the commit. The guard on `main` matches
  the audited file. Claude's first FAIL on `786724b` (an edited comment could
  act as `BUILD-CONFIRM`) was fixed by ignoring edited or undated
  `BUILD-CONFIRM` comments, with merge-check and deploy-gate tests.
- **Issue #195 guard rules live on `main`:**
  - App stamps: `performed_via_github_app` numeric ids only (Claude `1236702`,
    Freebuff `null`, Codex `1144995`); missing, unreadable or unrecognized app
    data blocks PASS and blocks the deploy gate.
  - PASS: a non-Claude PR needs a Claude-app PASS with typed `auditor=Claude`.
    A Claude-opened PR needs a non-Claude-app PASS whose typed `auditor=`
    matches its stamp, plus an owner-account Claude-app
    `BUILD-CONFIRM: <40-char SHA>` for the exact head. Claude cannot pass its
    own PR; a commit pushed after `BUILD-CONFIRM` is refused; an edited or
    undated `BUILD-CONFIRM` does not count, same as an edited PASS.
  - FAIL: counts from any owner-account stamp, including unstamped comments;
    writes a permanent commit status with context `governance-audit-fail` and
    description `FAIL <comment.created_at>`, recorded from created/edited/
    deleted `issue_comment` events (`GITHUB_EVENT_PATH`, `changes.body.from`)
    and from comment reads. A PASS counts only if newer than every recorded
    FAIL for that head; the merge check and deploy gate read every status page.
  - Recovery: a recovery PASS naming the exact `main` commit must come through
    the Claude app, is refused when PR app data is missing, and must be newer
    than every recorded FAIL for that commit. `deploy.yml` adds only
    `statuses: read`.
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

### Accepted limits after #195 and #196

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
- Issue #196 limits: advisory and never a required check; scans changed files
  against the merge base only; Semgrep rules are repository-owned and pinned;
  the deterministic sink scan also runs on its own; a static trace cannot
  prove every path is guarded, so a reviewer must verify every
  `likely_reachable` and `needs_human_review` item; `unreachable` is removed
  from the counts and no entry point gives `needs_human_review`; one line with
  two operations of the same kind judges only the first; Semgrep lists older
  code in a changed file as "not matched to the parsed merge-base diff".

### Changed files in this PR

- `QUEUE.md` — records the #196 release and accepted limits; keeps #195 and
  #174 verified evidence and marks the next UI polish batch held until #196 is
  verified and closed.
- `docs/handoffs/HANDOFF.md` — this closing handoff and retained history.

### Script and test output (exact commit is canonical on the PR)

- `node --test test-harness/security-triage-deterministic.test.mjs`: 11
  passed, 0 failed.
- `node --test test-harness/governance-guard.test.mjs`: 41 passed, 0 failed.
- `git diff --check` clean.
- Required PR checks (`tests`, trusted `governance-guard`) and Claude's
  exact-head `AUDIT-VERDICT: PASS` are pending; do not merge without them.

### Open risks

- Issue #196 stays open until Claude confirms one real triage run from this
  PR's `PR tests` workflow_run; the triage workflow is advisory and its report
  is only in the job summary.
- The closing records PR changes governance files, so it needs its own
  owner-account exact-head PASS before merge.

### Next command

- Wait for `tests`, trusted `governance-guard` and Claude's exact-head
  `AUDIT-VERDICT: PASS` on this PR. Verify the real **Security reachability
  triage** workflow run triggered by this PR's `PR tests`, read its job summary
  and ask Claude to confirm it. If PASS, squash-merge this exact head, wait for
  **Deploy Triphasic Training Log** to print `PASS deploy audit gate` and verify
  production, then close Issue #196 as completed. The next consolidated UI
  polish batch needs its own authorization after #196 closes.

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
- The target-context pull request trigger is blocked by GitHub default in public
  repositories; trusted guard code runs from the default branch on
  `workflow_run` and `issue_comment` and posts commit statuses. Untrusted PR
  code is never executed.

## Handoff template

- **Batch / issue:**
- **Branch / base SHA:**
- **Builder / independent auditor:**
- **Changed files:**
- **Script/test output (exact commit):**
- **Open risk:**
- **Next command:**

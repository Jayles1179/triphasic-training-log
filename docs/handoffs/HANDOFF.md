# CGA Athletics handoff

Canonical handoff record for Issues, batches and agent coordination (Issue #174).
Every handoff records: changed files, script/test output, open risk, next
command. Rules and definition of done are in `CLAUDE.md`; queue is `QUEUE.md`.

## Current handoff — Issue #196 security triage redesign

- **Batch / issue:** Issue #196 Security & Reachability Triage Agent redesign
  (replaces PR #179). Owner-authored Issue #196 carries `GOVERNANCE-AUTHORIZED`;
  its number appears in the branch name. This PR also records #195 as done and
  verified in `QUEUE.md` and this handoff.
- **Branch:** `ops/issue-196-security-reachability-triage`
- **Base:** `main` at `42a64e81c3072cbb732f4711a8a38da5f489901b` (PR #199).
- **Active builder:** Freebuff. **Independent auditor:** Claude (owner account,
  separate model). Routine human approval is not required; the owner-account
  audit PASS on the exact head is required.
- **Base lock and freeze:** unchanged. The base lock stays `open` and freeze
  stays `active`; there is no batch-lock or freeze change in this PR. Issue #196
  requires no freeze or lock file change.

### Issue #196 changes (security triage redesign)

- **Authorization:** owner-authored Issue #196 `GOVERNANCE-AUTHORIZED` covers
  one triage PR on a branch containing `issue-196-`, replacing PR #179. It
  stays advisory, deterministic, read-only, job-summary only and $0, with no
  app, training, customer-data, guard, deploy, freeze or lock changes.
- **Trusted execution:** `.github/workflows/security-reachability-triage.yml`
  runs on `workflow_run` after **PR tests** completes. It checks out the
  protected default branch, finds the open PR for the head commit through the
  read-only API, fetches `refs/pull/<n>/head` into a separate detached worktree
  as data only, and checks the fetched head matches the workflow event SHA.
  PR-head files are never imported, built, installed or executed.
- **Least privilege:** the workflow and job have only `contents: read` and
  `pull-requests: read`. There is no write token, no comment job, no artifact
  upload, no secrets and no schedule. The report goes only to
  `$GITHUB_STEP_SUMMARY`.
- **Analysis:** merge-base diff against the verified PR head (git `--text`
  and `-c core.quotePath=false`, quoted path decoding, hunk line counting);
  pinned `semgrep==1.190.0` with `--disable-nosem` and repository-owned
  `.github/security-triage/rules.yml` (no remote rule packs); deterministic
  sink scan in `scripts/reachability-triage.mjs` on every added line; Entry ->
  Policy -> Sink report with `likely_reachable`, `needs_human_review` or
  `guarded` verdicts. Properties are judged only on the finding's own
  statement. `guarded` is allowed only when the statement proves it: HTML
  whole fixed literal or every `${...}` exactly one `esc()`-type call ending
  the slot; SQL first `prepare()`/`exec()` argument fixed literal; fetch/eval
  first argument fixed literal. Everything else is never `guarded`; nearby
  guards are hints only. `unreachable` is removed from the counts. No entry
  point or unproven guard gives `needs_human_review`. A Semgrep result outside
  the parsed diff is still listed as `needs_human_review`. When Semgrep cannot
  install, exits non-zero, produces unreadable output or reports errors, the
  report says plainly `Semgrep scan did not run` and that this is not a clean
  bill of health. Report names and evidence replace backticks and the code
  fence grows past any backtick run.
- **No AI service:** deterministic-only. No external AI API call, no provider
  key read, even with dummy `ANTHROPIC_API_KEY`/`OPENAI_API_KEY` in the
  environment.
- **Audit history:** Claude's first verdict on `c2b6193` was
  `AUDIT-VERDICT: FAIL` with ten required fixes: diff parser bypasses
  (`.gitattributes -diff`, quoted non-ASCII paths, header-like added lines),
  unsafe labels from neighbouring lines, `unreachable` for helper files,
  `// nosemgrep`, skipped sink-scan lines and backtick breakouts. All ten are
  fixed with a regression test each in the follow-up commit on this PR.
  Claude's second verdict on `b4967e1` was `AUDIT-VERDICT: FAIL` for one last
  item: `guarded` still appeared on unsafe code. The verdict logic now uses
  one strict rule (statement proves HTML/SQL/fetch/eval safety; everything
  else is never `guarded`), `unreachable` is removed from the counts, and the
  eight reported cases are regression tests in the next commit.
- **Docs and tests:** `docs/SECURITY-TRIAGE-AGENT.md` documents the design,
  local run commands, tests and limits.
  `test-harness/security-triage-deterministic.test.mjs` covers parsing, sink
  detection, the ten diff/verdict/nosem regressions, the eight strict `guarded`
  cases, deterministic-only execution without network, the explicit failure
  report, workflow trust and least-privilege assertions, and the absence of AI
  endpoints or comment-posting code.

### Verified history retained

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

### Issue #195 guard rules (live on `main`)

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
- Issue #196 limits: the triage is advisory and never a required check. It
  scans changed files against the merge base only; unchanged code is out of
  scope. Semgrep rules are repository-owned and pinned; the deterministic sink
  scan also runs on its own. A static trace cannot prove every path is guarded,
  so a reviewer must verify every `likely_reachable` and `needs_human_review`
  item; `unreachable` is removed from the counts, and no entry point gives
  `needs_human_review`. `workflow_run` only runs from `main`, so the workflow
  cannot run until this PR is merged and deployed.

### Changed files in this PR

- `.github/workflows/security-reachability-triage.yml` — new read-only
  `workflow_run` triage workflow (default-branch code, PR head as data,
  merge-base, pinned Semgrep with `--disable-nosem`, explicit scan-not-run
  report, job summary).
- `.github/security-triage/rules.yml` — repository-owned Semgrep rules.
- `scripts/reachability-triage.mjs` — deterministic triage and report script
  with robust diff parsing, statement-local verdicts and safe report escaping.
- `test-harness/security-triage-deterministic.test.mjs` — deterministic,
  no-network, failure-report, workflow-assertion and audit-regression tests
  (ten parser/verdict/nosem cases plus the eight strict `guarded` cases).
- `docs/SECURITY-TRIAGE-AGENT.md` — triage design, usage, tests and limits.
- `QUEUE.md` — marks #195 done with deploy evidence; marks #196 active with the
  branch and checks; adds the #196 fail-safe limit note.
- `docs/handoffs/HANDOFF.md` — this handoff.

### Script and test output (exact commit is canonical on the PR)

- `node --test test-harness/security-triage-deterministic.test.mjs`: 11
  passed, 0 failed.
- `node --test test-harness/governance-guard.test.mjs`: 41 passed, 0 failed.
- Local run with pinned Semgrep 1.190.0 on real PR #199 files (base
  `eb3b495`, head `42a64e8`): 7 changed files, `Semgrep scan ran: 0 result(s)`,
  0 findings. A synthetic check confirmed all four repository rules fire with
  their severities; with `--disable-nosem` two `// nosemgrep` lines still
  produced 2 results; a `.gitattributes` `*.js -diff` fixture with real
  Semgrep produced 2 findings, both `needs_human_review`.
- `git diff --check` clean; `node --check scripts/reachability-triage.mjs`
  passed.
- Required PR checks (`tests`, trusted `governance-guard`) and Claude's
  exact-head `AUDIT-VERDICT: PASS` are pending; do not merge without them.

### Open risks

- Independent audit and required checks are required on this exact head; the
  workflow file is new and cannot run on `main` until this PR is merged and
  deployed. After deploy, verify one real triage run before closing #196.
- The workflow relies on the free GitHub Actions tier and the `PR tests`
  workflow continuing to run for pull requests.
- The triage report is advisory; it must not become a required check or a
  merge blocker without a new owner authorization.

### Next command

- Wait for `tests`, trusted `governance-guard` and Claude's exact-head
  `AUDIT-VERDICT: PASS` on this PR. If FAIL, fix and repeat. If PASS,
  squash-merge this exact head, wait for **Deploy Triphasic Training Log** to
  print `PASS deploy audit gate`, verify production and one real triage run on
  a live PR, then close Issue #196 and close old PR #179 with a link to this PR.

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

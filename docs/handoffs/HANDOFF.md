# CGA Athletics handoff

Canonical handoff record for Issues, batches and agent coordination (Issue #174).
Every handoff records: changed files, script/test output, open risk, next
command. Rules and definition of done are in `CLAUDE.md`; queue is `QUEUE.md`.

## Current handoff — Issue #174 governance cutover verified (records PR)

- **Batch / issue:** Issue #174 CGA Development Operations 2.0 — governance
  cutover. Issue #174 remains **OPEN** only until this records PR gets an
  independent PASS, merges, deploys and is verified live; close it after that.
- **Branch:** `ops/issue-174-final-records`
- **Base:** `main` at `3763cbd7ad37a7ea6923927a43f5e7cade125959` (PR #188).
- **Active builder:** Freebuff. **Independent auditor:** Claude (owner account,
  separate model). Routine human approval is not required; the owner-account
  independent audit verdict on the exact head is required.

### Verified release evidence

| PR | Builder / auditor | Head and merge | Deploy | Proof |
|---|---|---|---|---|
| #192 | Freebuff / Claude | PASS on `b1a357321661d909bd5eb5b379a8512b1f1b1bc8`; merged `e9eb12052b6f715059343d31f392e9ce6dfa549a` | [51105629569](https://github.com/Jayles1179/triphasic-training-log/actions/runs/51105629569) | `PASS deploy audit gate`; live production checks passed |
| #185 | Claude / Freebuff | PASS on `25172dbe234429b62b995e425f1cc85866b6523f`; merged `5ef1bd85cbbdf3cf75683acba8a5c595542a65dc` | [51110627484](https://github.com/Jayles1179/triphasic-training-log/actions/runs/51110627484) | `PASS deploy audit gate`, `LIVE GPX IMPORT`; no synthetic import left in the database |
| #188 | Claude / Freebuff | PASS on `a58468dc08603d34b8b7f8a9023f3912ed45960d`; merged `3763cbd7ad37a7ea6923927a43f5e7cade125959` | [51114668786](https://github.com/Jayles1179/triphasic-training-log/actions/runs/51114668786) | live `set-timer.js` SHA256 `30c7e3fb500d11b24542663453e8e1f08ca2823ba821631942f178003d94ebcb` identical to the merged file |

### Live gate proof on PR #185 at `25172db` (tests green throughout)

| Verdict on the head | `governance-guard` status | Merge |
|---|---|---|
| None | `failure`, 16:24:58 UTC | blocked |
| FAIL | `failure`, 16:25:40 UTC | blocked |
| PASS from an independent auditor | `success`, 16:31:54 UTC | allowed |

### History correction (retained)

PR #177 (head `1f4f1aa`), PR #189 (head `53abf8b`) and PR #190 (head
`e484880`) were **merged on FAIL**; earlier claims that they passed independent
audit were incorrect. Recorded FAIL links:

- PR #177: https://github.com/Jayles1179/triphasic-training-log/pull/177#pullrequestreview-6461882386
- PR #189: https://github.com/Jayles1179/triphasic-training-log/pull/189#pullrequestreview-6462405428
- PR #190: https://github.com/Jayles1179/triphasic-training-log/pull/190#issuecomment-7956050156

### Queue state after the cutover

- **#187:** GPX import and duplicate prevention are verified in production
  (deploy run 51110627484, PR #185, main `5ef1bd8`; `LIVE GPX IMPORT` printed
  and synthetic imports removed). Still open: Apple Health reading (TestFlight
  build and a real iPhone), Health Connect (CGA Android app) and Strava (off;
  needs paid Strava and secrets). Do not start until a later locked batch
  authorizes it.
- **#186:** spoken cues are live (PR #188, deploy run 51114668786) and remain
  off by default. How they sound on a real iPhone is untested; the issue stays
  open until Jason has listened on his iPhone.
- **#171:** next queue item after #174 closure; sync the open PR with `main`,
  add `Refs #171` on its own open issue, run required tests, and leave it for
  the independent auditor's PASS on the exact head before merge.
- **#179:** after #171. It is a feature that also changes governance paths, so
  propose the freeze and lock change as its own governance PR first. If #179
  needs an authorization marker, ask the independent auditor to take it to
  Jason; **do not add a marker to any issue yourself**. PR #191 was closed
  without merge. Keep deterministic-only and $0.
- **Base lock:** remains `open` with freeze `active` until a separate
  governance change locks the next batch. No other PR was merged.

### Accepted limits from the #192 audit

- All agents share one login, so a fake PASS or a deleted FAIL cannot be
  detected.
- Changing a PR's description after the check passes does not re-run the
  check.
- Re-running an old deploy as a rollback is refused by design. Roll back with a
  revert PR, or a PASS naming that exact `main` commit.

### Changed files

- `QUEUE.md` — verified evidence for #174/#185/#188, GPX-verified #187 scope,
  #186 live status, next queue order #171 then #179, and accepted limits.
- `docs/handoffs/HANDOFF.md` — this verified handoff with release evidence,
  history correction, live gate proof, queue state, accepted limits and next
  commands.

### Script and test output (exact commit is canonical on the PR)

- Docs-only change; `git diff --check` clean.
- Required PR checks (`tests` and trusted `governance-guard`) and the
  independent auditor PASS verdict on this exact head are pending; do not merge
  without the owner-account PASS comment.
- Earlier PR #192 acceptance/guard evidence remains: acceptance harness 0 of 25
  not met; guard tests 27/27; build exit 0.

### Open risks

- Independent audit and required checks are still required on this exact head.
- The base lock is `open` with freeze `active`; #179 cannot start until a
  separate governance PR proposes the freeze and lock change and gets audited.
- #179 changes governance paths and may need an owner-issued marker; do not add
  authorization markers to issues yourself.
- Rollback uses a revert PR or an independent PASS naming the exact `main`
  commit; re-running an old deploy is refused by design.

### Next command

- Wait for `tests` and trusted `governance-guard` to pass and for Claude's
  `AUDIT-VERDICT: PASS <40-char-head> auditor=Claude builder=Freebuff` on this
  PR. If FAIL, fix and repeat. If PASS, squash-merge this exact head, wait for
  **Deploy Triphasic Training Log** (must print `PASS deploy audit gate`),
  verify production, then close Issue #174. After closure, resume the queue
  one PR at a time: #171 first, then propose #179's freeze/lock governance PR.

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

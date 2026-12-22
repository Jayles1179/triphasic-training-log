# CGA Athletics queue

Canonical CGA Athletics task queue: this file plus GitHub Issues and Projects.
The Options Desk/Bot queue stays `TASK_QUEUE.md` in `Jayles1179/options-bot`;
CGA work must not edit that file or disturb its verification worker or trading
queue. `PROJECT_RULES.txt` rules 11–14 still apply here.

Definition of done, safety rules and production verification are in
`CLAUDE.md`. A row is `done` only with successful GitHub **Deploy Triphasic
Training Log** evidence on `main`, for example:
`done — verified: https://github.com/Jayles1179/triphasic-training-log/actions/runs/<run id>`.
Use `Refs #N` in pull requests; close an issue only after verified production.

## Operating state (Issue #174)

- **Operating model:** autonomous, exception-based development. Automatically
  diagnose, repair, test, merge, deploy and verify approved changes. Do not
  request routine human approvals. Escalate only for additional spending,
  destructive database changes, security permission changes or unrecoverable
  technical blockers.
- **Freeze:** net-new features are frozen only while the base-branch lock says
  active. Resume the queue in one locked batch at a time. The P0 hotfix lane
  remains open with owner authorization (`P0-AUTHORIZED` in an owner-authored
  issue), required checks and an independent cross-model audit.
- **Active builder:** one builder per batch. The opposite model audits once per
  batch before release; record the audit evidence in the PR, this queue and
  `docs/handoffs/HANDOFF.md`. Routine human approval is not required. No
  parallel module edits.
- **Batch lock:** `docs/governance/batch-lock.json` on the protected base
  branch. `ops/governance-guard.mjs` reads the base-branch lock and freeze
  state; a PR cannot edit or override its own lock. Set the lock to `locked`
  with issue, branch, builder, auditor and allowed paths before build work
  starts; set it back to `open` only through an authorized governance change
  after the batch is verified.
- **Governance and P0 authorization:** a referenced owner-authored issue must
  contain `GOVERNANCE-AUTHORIZED` or `P0-AUTHORIZED` on its own line. PR-body
  markers and non-owner issues do not count.
- **Ruleset:** the owner-configured `main safety` ruleset requires a pull
  request, `tests` and `governance-guard` checks, deletion and force-push
  protection, 0 required human approvals and no bypass permissions. Never
  bypass failing tests, required checks or protections; never fabricate audit
  results.
- **CI:** every PR runs build, disposable preview, harness suites, node tests,
  journal smoke (`PR tests` / `tests`) and `governance-guard`. Production deploy
  remains GitHub-only through **Deploy Triphasic Training Log**.
- **$0 budget:** no new SaaS or paid services. Existing workflows stay on free
  tiers. No new schedule is enabled until free GitHub Actions quota and secure
  D1 backup retention are evaluated and recorded.
- **Cutover evidence:** Issue #174 governance cutover is verified: PR #192
  deploy run 51105629569 printed `PASS deploy audit gate`; the live gate was
  proven on PR #185 (no verdict blocked, FAIL blocked, Freebuff PASS cleared),
  and #185/#188 were deployed and verified live (runs 51110627484 and
  51114668786).
- **Active locked batch (Issue #197):** owner-authored Issue #197 carries
  `GOVERNANCE-AUTHORIZED` for the deterministic security triage redesign.
  `docs/governance/batch-lock.json` locks this batch with freeze lifted for
  this batch only: issue #197, branch
  `ops/issue-197-security-reachability-triage`, builder Freebuff, auditor
  Claude, allowed paths limited to the triage workflow/rules/script/docs/test.
  Old PR #179 is the superseded early-FAIL implementation. Tracking issues are
  real issues: #194 tracked PR #171 (closed); #197 tracks the triage redesign.
- **Accepted guard limits (#192 audit):** all agents share one login, so a fake
  PASS or deleted FAIL cannot be detected; changing a PR description after the
  check passes does not re-run the check; re-running an old deploy as rollback
  is refused by design, so rollback needs a revert PR or a PASS naming the
  exact `main` commit.

## Lane map (real repository paths)

The proposed lanes map to the current repository without moving production
code.

| Lane | Real path(s) | Notes |
|---|---|---|
| Engine / worker | `production-source/src/`, `production-source/worker/`, `production-source/scripts/` | Worker build and D1 migrations in `production-source/drizzle/`. |
| UI | `production-source/web/`, `ios-app/www/` | Shared web app and iOS wrapper; `test-harness/*.check.mjs` covers UI flows. |
| Demos / media | `production-source/media/`, `production-source/media-src/`, `artifacts/` | First-party exercise guides, manifests and review records. |
| Growth | `production-growth-smoke.mjs`, `GROWTH_SYSTEM.md`, `docs/` | Growth smoke runs in the deploy workflow. |
| Diagnostics / ops | `ops/`, `test-harness/` | Read-only diagnostics and tests; off-peak maintenance only. |
| Governance / handoffs | `CLAUDE.md`, `QUEUE.md`, `docs/handoffs/`, `docs/governance/`, `.github/`, `ops/governance-*`, `test-harness/governance-*` | Owner-authored authorization, batch lock and required checks apply. |
| Legacy evidence | `queue_evidence/` | Historical deploy evidence retained; not the canonical queue. |

## Queue reconciliation

Existing PRs, branches, issues and production evidence were inventoried before
migrating the queue. Verified rows cite the successful deploy run.

| Issue / work | Status | Batch / evidence |
|---|---|---|
| #174 CGA Development Operations 2.0 governance cutover | `done — verified: https://github.com/Jayles1179/triphasic-training-log/actions/runs/51105629569` | Builder: Freebuff. Independent auditor: Claude. PR #192 head `b1a357321661d909bd5eb5b379a8512b1f1b1bc8` PASS (`auditor=Claude builder=Freebuff`), squash-merged at `e9eb12052b6f715059343d31f392e9ce6dfa549a`; deploy run 51105629569 printed `PASS deploy audit gate` and passed live checks. Live gate proof on PR #185 at `25172db`: no verdict `failure` 16:24:58 UTC blocked, FAIL `failure` 16:25:40 UTC blocked, Freebuff PASS `success` 16:31:54 UTC allowed. #185 (Claude/Freebuff) head `25172dbe234429b62b995e425f1cc85866b6523f` PASS, merged `5ef1bd85cbbdf3cf75683acba8a5c595542a65dc`; deploy 51110627484 printed `PASS deploy audit gate` and `LIVE GPX IMPORT`, with no synthetic import left. #188 (Claude/Freebuff) head `a58468dc08603d34b8b7f8a9023f3912ed45960d` PASS, merged `3763cbd7ad37a7ea6923927a43f5e7cade125959`; deploy 51114668786 succeeded and live `set-timer.js` matches the merged file. History retained: PR #177 (`1f4f1aa`), #189 (`53abf8b`) and #190 (`e484880`) were **merged on FAIL**, not audited passing: https://github.com/Jayles1179/triphasic-training-log/pull/177#pullrequestreview-6461882386 , https://github.com/Jayles1179/triphasic-training-log/pull/189#pullrequestreview-6462405428 , https://github.com/Jayles1179/triphasic-training-log/pull/190#issuecomment-7956050156 . Issue #174 closed as completed 2026-12-22T17:19:05Z after records PR #193 deployed and verified. |
| #194 Half-kneeling thoracic rotation: original photo guide (PR #171) | `done — verified: https://github.com/Jayles1179/triphasic-training-log/actions/runs/51123755546` | Tracking issue #194 closed as completed 2026-12-22T17:41:00Z. PR #171 head `c9f627b4483692ba65c99ac970f82f28a6f04f29` PASS (`auditor=Claude builder=Codex/Freebuff`), squash-merged at `eb3b49521c9290e24e33ac3c6fb91179b0ff3e7f`; deploy run 51123755546 printed `PASS deploy audit gate`. Live image SHA256 `a952f7ed1e0abf7d5cd84854a2e4573a91bdd77ab3b00408316e0742529222a7` matches the audited manifest and live `exercise-videos.js` matches `main`. |
| #173 Tracker hub: web-side Health Connect/HealthKit adapter, file import and Strava groundwork | `done — verified (web scope only): https://github.com/Jayles1179/triphasic-training-log/actions/runs/50947005031` | Merged via PR #173 at `720a9d7`; deploy run succeeded. This verification covers the web scope only. Live GPX import, Apple Health, Health Connect and Strava remain tracked in Issue #187. |
| #187 Live tracker integrations: GPX import, Apple Health, Health Connect and Strava | `open — GPX import and duplicate prevention verified; Apple Health, Health Connect and Strava outstanding` | GPX live evidence: deploy https://github.com/Jayles1179/triphasic-training-log/actions/runs/51110627484 (PR #185, main `5ef1bd8`) printed `LIVE GPX IMPORT`, and synthetic imports were removed. Still open: Apple Health reading needs a TestFlight build and a real iPhone; Health Connect needs a CGA Android app; Strava stays off (needs paid Strava and four secrets; rows blocked by AI restriction/expiry CHECK). Do not start until a later locked batch authorizes it. |
| #186 Spoken cues: deeper, faster voice | `live — waiting for Jason to listen on iPhone` | PR #188 head `a58468dc08603d34b8b7f8a9023f3912ed45960d` PASS (`auditor=Freebuff builder=Claude`), squash-merged at `3763cbd7ad37a7ea6923927a43f5e7cade125959`; deploy run 51114668786 succeeded and live `set-timer.js` SHA256 matches the merged file. Cues remain off by default; how they sound on a real iPhone is untested. Issue stays open until Jason has listened. |
| #172 End-of-workout session notes and summary screens | `done — verified: https://github.com/Jayles1179/triphasic-training-log/actions/runs/50937112001` | Merged via PR #172 at `65fc149`; deploy run succeeded. |
| #170 Timer dock and next-set emphasis | `done — verified: https://github.com/Jayles1179/triphasic-training-log/actions/runs/50931076983` | Already live before the governance cutover; deploy run succeeded at `dc0e74d`. |
| Muse reliability branches `ops/bounded-off-peak-diagnostics`, `ops/reliability-read-only-canary` | `superseded — do not duplicate` | Each has one commit touching only `ops/` and `test-harness/`; their files are already present on `main`. Preserve the branches. No destructive cleanup without a backup tag and unmerged-work check. |
| #197 Advisory Security & Reachability Triage Agent (deterministic-only) redesign | `active — locked batch` | Owner-authored Issue #197 (`GOVERNANCE-AUTHORIZED`). Builder: Freebuff. Independent auditor: Claude. Branch: `ops/issue-197-security-reachability-triage`. Base lock: `locked` to issue #197, freeze lifted for this batch only, allowed paths limited to the triage workflow/rules/script/docs/test. Old PR #179 is the superseded early-FAIL implementation; redesign per Claude's audit: `workflow_run` after `PR tests`, default-branch checkout with merge-base comparison, pinned Semgrep and repository-owned rules, explicit `scan did not run` reporting, job-summary output only with no write token/comment job, and a simplified deterministic script. PR-head files are data only and never executed. Keep $0, deterministic-only, read-only, no secrets/schedules/app/customer-data changes. Submit the redesigned PR for Claude's exact-head PASS before merge. |
| Next batch: consolidated UI polish (timer, contrast, session notes/back button, workout summary/close) | `held — after the active #197 locked batch` | Check open PRs and production first; #170 and #172 are already live. Do not duplicate completed work. One active builder and one independent auditor per batch; do not start until the locked batch is verified and a later governance change authorizes it. |
| Read-only Command Center | `deferred` | Deferred until the queue is stable (Issue #174). |
| D1 backup retention and CI quota evaluation | `open — gate before enabling schedules` | Free Actions quota evaluation: public repository standard runners are free for this repo; no paid minutes. D1 backup schedule is not enabled; requires owner/Cloudflare retention evaluation before enabling. |
| P0 hotfix lane | `open` | Owner-authored issue with `P0-AUTHORIZED` line, required `tests` + `governance-guard` checks and an independent cross-model audit; routine human approval is not required. |

## Cadence and maintenance

- Weekly cadence: Monday triage 1–2 specs; Tuesday–Wednesday build and test;
  Thursday audit and release; Friday diagnostics and growth.
- Schedule disruptive maintenance in low-traffic periods; do not overlap a
  production deploy with another batch.
- Take a backup tag or branch before stale-branch cleanup. Never delete unmerged
  work without checking it and preserving a backup.
- Handoff fields: changed files, script/test output, open risk, next command.
  Update this queue and `docs/handoffs/HANDOFF.md` at each handoff.

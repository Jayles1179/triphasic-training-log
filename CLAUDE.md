# CGA Athletics (triphasic-training-log) — standing rules for Claude Code

The canonical CGA Athletics task queue is `QUEUE.md` in this repository, together with GitHub Issues and Projects. The Options Desk/Bot keeps its own canonical `TASK_QUEUE.md` in Jayles1179/options-bot; CGA work must not edit that file or disrupt its verification worker or trading queue. The options-bot `PROJECT_RULES.txt` rules 11–14 still apply here.

## Definition of done — no exceptions (Jason, 2026-12-11; options-bot PROJECT_RULES.txt rule 14)

Implement → test the exact commit → merge → deploy → verify actual production functionality → close the issue → update the master queue and changelog.

- A passing test, a merge or a deploy alone never makes a task done.
- Production evidence for CGA is a successful **Deploy Triphasic Training Log** run on `main` for code that includes the change. Its "Verify deployed application assets" step checks the live site. Add any task-specific live check the task needs to that verification.
- Without that evidence the task stays `awaiting verification` in the master queue, with the exact reason and what will clear it. Move on to the next actionable task, and come back when the evidence exists. If verification fails, reopen the task for repair and retest.
- A CGA row in the master queue may read `done` only as `done — verified: https://github.com/Jayles1179/triphasic-training-log/actions/runs/<run id>`. The options-bot build rejects anything else, and its queue worker re-checks the cited run on every tick.
- Never close a tracking issue or mark a row done by hand without that evidence. Use "Refs #N" in pull requests, not "Closes"/"Fixes".
- Existing safety, security and $0-cost restrictions are unchanged. Already verified work is not rebuilt.

## Build before you run or test

The Worker bundle `production-source/dist/server/index.js` is build output and is not committed (a committed copy fell 376 lines behind the source). Run `node production-source/scripts/build.mjs` before `local-preview.mjs` or the test harness. `wrangler deploy` runs the same build itself (the `[build]` section in `wrangler.toml`), so the GitHub deploy always ships the current source.

## One deployer — GitHub only (2026-12-14)

Production deploys only through the GitHub **Deploy Triphasic Training Log** workflow: full tests, deploy, live asset check, authenticated readiness check. Cloudflare's Git builder (Workers Builds) is disconnected because it deployed untested code (2026-12-09, commit 2e18809 went live after the GitHub tests failed). Never reconnect Workers Builds or add another deploy path that skips the test gate. If a "Workers Builds" check ever appears on a commit again, treat it as a production-safety problem and tell Jason.

## Debug production through Cloudflare first — save credits (Jason, 2026-12-20)

Workers Logs is on for the `triphasic-training-log` Worker (`[observability]` in `wrangler.toml`, Workers Free plan, $0). When something breaks on cgaathletics.fit or app.cgaathletics.fit, read the Worker's logs, deployments and D1 state through the Cloudflare connector (or the Workers observability query API) before asking Jason for screenshots, pasted errors or step-by-step reproduction. Read-only: the connector is never a deploy path — production still deploys only through the GitHub workflow above.

## Exercise demonstrations — every exercise, every template (Jason, 2026-12-18)

Updated by Jason’s approval of the CGA original two-pose card. Every active set names the actual performed exercise. First-party exact-name visual guides take precedence over external videos and open enlarged in-app; no generic or mismatched movement substitutions. Keep the existing exact embedded demo as an optional quiet disclosure until that exercise has a reviewed original guide. Existing local MP4s remain available. The original-catalog migration is not complete until every exercise has its own individually reviewed media. Jason's standing instruction (2026-12-21): each new original exercise render must be individually reviewed against its source movement and exact exercise key, integrated into the shared catalog (including WebP, review/manifest integrity records and a regression test), and deployed through the GitHub workflow so it is used by every matching exercise in every template. Never remap a different exercise or report completion until production is verified. The same coverage, no search, no off-app redirect, no paid service, and live production checks apply.

## Development Operations 2.0 — governance, batches and ownership (Issue #174, 2026-12-22)

- One branch/PR/test cycle/audit/release per batch. Squash merge only after the independent cross-model audit and required checks pass. Use `Refs #N` in PRs; close the tracking issue only after production verification. No parallel module edits.
- One active builder per batch (the model named in `QUEUE.md` and the batch lock). The opposite model audits once per batch. Record builder, auditor, branch, issue and allowed paths in `QUEUE.md`, `docs/handoffs/HANDOFF.md` and the PR template.
- Batch lock and freeze state live in `docs/governance/batch-lock.json` on the protected base branch. `ops/governance-guard.mjs` reads that base-branch state, never the PR copy, and enforces the active batch lock and the feature freeze so a PR cannot override its own guard. Net-new features are frozen only while the lock says active; the P0 hotfix lane stays open.
- Governance changes (`.github/**`, `CLAUDE.md`, `QUEUE.md`, `docs/handoffs/**`, `docs/governance/**`, `ops/governance-*`, `test-harness/governance-*`) and P0 exceptions need a referenced owner-authored GitHub issue with the matching marker line (`GOVERNANCE-AUTHORIZED` or `P0-AUTHORIZED`). Markers in a PR body or a non-owner issue do not count.
- Autonomous, exception-based operation: the owner-configured `main safety` ruleset requires a pull request, `tests` and `governance-guard` checks, deletion and force-push protection, 0 required human approvals, and no bypass permissions. Routine human approval is not requested. Automatically diagnose, repair, test, merge, deploy and verify approved changes. Independent cross-model auditing is still required once per batch; record its evidence in the PR, `QUEUE.md` and `docs/handoffs/HANDOFF.md`. Never bypass failing tests or fabricate audit results. Escalate only for additional spending, destructive database changes, security permission changes or unrecoverable technical blockers.
- Never disable, weaken or bypass branch protection, required checks or CI checks to force a merge. Never reconnect Workers Builds or add another deploy path. Production still deploys only through the GitHub **Deploy Triphasic Training Log** workflow and is verified on the live site.
- `.github/CODEOWNERS`, `.github/pull_request_template.md`, `QUEUE.md` and `docs/handoffs/HANDOFF.md` are required governance records. CODEOWNERS does not by itself enforce agent exclusivity; the batch lock, required checks and independent cross-model audit enforce it.
- Handoff records include: changed files, script/test output, open risk, next command. Update `QUEUE.md` and `docs/handoffs/HANDOFF.md` at each handoff.
- Controls: $0 additional monthly budget; no new SaaS or paid subscriptions. Evaluate free GitHub Actions quota and secure D1 backup retention before enabling any new schedule. Lightweight read-only diagnostics live in `ops/` (`reliability-canary.mjs`, `reliability-diagnostic.mjs`, `governance-guard.mjs`); production debugging reads Workers Logs first.
- Cadence: Mon triage 1–2 specs, Tue–Wed build/test, Thu audit/release, Fri diagnostics/growth. Schedule disruptive maintenance in low-traffic periods. Take backup tags before stale-branch cleanup; never delete unmerged work without checking it and preserving a backup. Read-only Command Center stays deferred until the queue is stable.

Historical video rule (superseded only where a reviewed original photo guide exists):

Standing rule: tapping any exercise on any template opens a demonstration video. Render exercise names with `swapLink(exercise)` / `exerciseVideoLink(name)` (and `howToHTML` where the name sits inside a button) from `web/exercise-videos.js` — never as plain text. A new template must be added to the member station (`MEMBER_PROGRAMS`), which puts it under `test-harness/exercise-videos.check.mjs`; that suite must stay green. Every exercise is pinned to ONE specific demo in `pinnedExerciseVideos` (YouTube id, or `id@seconds`), and it plays in the in-app pop-up player — never YouTube search results, never a new tab (Jason, 2026-12-14). A new exercise name needs its own pinned demo, or `exercise-videos.check.mjs` fails; `exercise-videos-live.check.mjs` (needs the internet, runs in PR tests and the deploy) fails if a pinned video is deleted or stops allowing embedding — replace it with another specific demo of that exercise. $0: no paid video library or subscription.

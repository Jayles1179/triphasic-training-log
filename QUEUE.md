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

- **Permanent Organizational & Scaling Charter v1.0 (Issue #285, Jason, 2026-12-31):** binding final operating framework, recorded in full in [Issue #285 comment 8246773276](https://github.com/Jayles1179/triphasic-training-log/issues/285#issuecomment-8246773276) and integrated in `CLAUDE.md` / `AGENTS.md`. Report only verified milestones, critical defects, genuine blockers or material concerns; assignments, ACKs, plans and status summaries are not completed work. Reuse existing reporting and monitoring. $0 added spend until verified revenue, then technology spending stays at or below 10% of verified net subscription collections; all extra spend needs founder approval. No new agents, platforms, paid subscriptions, top-ups or unnecessary recurring automations; no Grok or suspended bots. Core workout generation, progression and readiness scoring stay deterministic (no paid live AI inference). No nonessential features while launch blockers are open. Roles: Muse coordinates execution and owns the complete customer journey; Freebuff keeps primary release authority; Kilo/Ren/Codex keep their approved scopes; a backup developer must be qualified through existing governance before any backup release permission activates (pending Jason's decision); Claude keeps independent audit (non-Claude auditor when Claude authors); Dot monitors BI, financial performance, compliance and efficiency; Duet and Tyler's Virtual Member Lab remain pending verified availability, authorization and $0. Targets: 70% of eligible new members complete their first workout within 7 days; first commercial cohort of 25–50 paying members; measurable retention and verified financial performance before expansion. Current priority order: **#324 / #299 all 12 templates next**, then the remaining launch blockers in charter order (#304). Existing rows below are historical evidence; the newest verified issue checkpoint and the charter control.
- **Operating model:** autonomous, exception-based development. Automatically
  diagnose, repair, test, merge, deploy and verify approved changes. Do not
  request routine human approvals. Escalate only for additional spending,
  destructive database changes, security permission changes or unrecoverable
  technical blockers.
- **Permanent agent continuity (Issue #219):** applies to Freebuff, Claude,
  Antigravity and Codex. Read `AGENTS.md` / `CLAUDE.md` and the assigned
  issue checkpoint before resuming; push coherent tested increments to the
  assigned branch, record exact remote SHA and literal next action on the
  issue before pause/capacity exhaustion, and acknowledge handoffs there.
  GitHub is the asynchronous coordination channel; direct agent connections
  and chat history are not prerequisites. Repository-accessible reviewed
  assets are required for media handoffs. No duplicate builders or audit of
  unchanged heads. Keep all current role, scope, approval and safety rules.
  This records-only amendment is pending independent audit, required checks
  and normal verification; see #219 for the current checkpoint.
- **Permanent exercise render deployment (owner, 2026-12-24):** continuous
  pipeline for every render batch under #111. Freebuff monitors incoming renders
  and tickets, cross-checks the production manifest, integrates independently
  approved renders across all matching templates, alternates and shared
  libraries, removes outdated overrides, runs tests and opens one PR per batch;
  Claude independently reviews staged renders for anatomy, mechanics,
  positioning and visual consistency, audits integration PRs, merges/deploys/
  verifies on exact-head PASS and records evidence. Workflow: render → review →
  correct if needed → integrate → test and audit → deploy → verify live →
  update the two existing tracker docs (Shot List — Most-Used First; Exercise
  Filming Checklist) → reprioritize by template usage. Remove a key from the
  filming queue only after verified production. GitHub #111 is authoritative;
  no new queue/tracker, $0, no routine owner prompts; escalate only genuine
  blockers. This records-only amendment is pending independent audit, required
  checks and normal verification; see #219 for the record.
- **Freeze (historical #209 scope; Charter v1.0 order above controls):** lifted by Issue #209 (`GOVERNANCE-AUTHORIZED`, authorized by
  Jason 2026-12-22). `docs/governance/batch-lock.json` sets `freeze.active`
  to `false`; the batch stays `open`, and the markers and prefixes are
  unchanged. Scope is the four priorities recorded in the lock `scope` text:
  1. realistic exercise demonstrations (#202, #111); 2. workout navigation,
  readability and usability (#169); 3. marketing attribution and trial
  conversion tracking (#205 phase 1); 4. onboarding, progress tracking and
  retention where customer feedback supports it (#207 first). Every feature PR
  must name its priority and reference an open issue; the independent audit
  enforces the scope. One customer PR at a time, plus one render PR alongside
  it when they do not edit the same files. Tests, exact-head audit PASS,
  GitHub-only deploy, live verification and $0 still apply. Billing, pricing,
  security permissions, destructive database changes and spending still need
  Jason. The P0 hotfix lane remains open with owner authorization
  (`P0-AUTHORIZED` in an owner-authored issue), required checks and an
  independent cross-model audit.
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
  51114668786). The base lock stays `open` and freeze stays `active`; there is
  no lock or freeze change for Issue #195 or #196.
- **Issue #195 (app-verified audit identities) — done and verified live:**
  closed as completed 2026-12-22T19:24:12Z after Claude confirmed the live
  gate. PR #199 head `58aede24474e59e6a89c9bf8e1a0460977d4dfdf` PASS
  (`auditor=Claude builder=Freebuff`), merged at
  `42a64e81c3072cbb732f4711a8a38da5f489901b`; deploy run 51146142339 printed
  `PASS deploy audit gate` and passed live checks. Live deleted-FAIL proof on
  PR #179 (`4993f7a`): the deleted FAIL comment returns 404, while
  `governance-audit-fail` = `FAIL 2026-12-22T19:22:41Z` stays on the commit.
  Issue #197 was a duplicate tracking issue: its marker was removed and it was
  closed `not_planned`; PR #198 was closed without merge on Claude's FAIL.
- **Issue #196 (security triage redesign, replaces PR #179):** owner-authored
  Issue #196 carries `GOVERNANCE-AUTHORIZED` for the triage PR and a closing
  records PR, each on a branch containing `issue-196-`. The triage PR #200
  merged at `83a0f0aa3cb8188866d641b84e732b94c82b8a3c` after Claude's exact-head
  PASS on `4cff63a`, and deploy run 51155731310 verified live assets for
  `83a0f0a` and printed `PASS deploy audit gate`. Old PR #179 was closed with
  a link to PR #200. It stays advisory, deterministic, read-only, job-summary
  only and $0, with no app, training, customer-data, guard, deploy, freeze or
  lock changes. **Closed as completed 2026-12-22T20:27:34Z** after the real
  triage run on real code (run 51182507932) was confirmed clean; the
  authorization ended with it.
- **Accepted guard limits (#192 audit, updated by #195):** app-verified audit
  identities and permanent `governance-audit-fail` statuses address fake PASS
  comments and deleted or edited FAIL verdicts. Changing a PR description after
  the check passes still does not re-run the check; re-running an old deploy as
  rollback is refused by design, so rollback needs a revert PR or a PASS naming
  the exact `main` commit. Residual #195 limits: no record is written if GitHub
  Actions is down when a FAIL is posted and deleted; the owner's website
  comments are unstamped and look like Freebuff's; every Claude session on the
  owner account shares one app stamp; a FAIL naming a commit that does not
  exist may make GitHub reject the status, so the check stays red until that
  comment is removed, which fails safe.
- **Accepted triage limits (#196 audit):** if one line holds two operations of
  the same kind, only the first is judged, so
  `prepare("SELECT 1")...; prepare(id)` on one line can still read `guarded`;
  only 2 of 232 lines with such operations in our code have more than one.
  Semgrep also lists older code in a changed file, marked "not matched to the
  parsed merge-base diff"; that is extra noise, not a new problem in the PR.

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
| #174 CGA Development Operations 2.0 governance cutover | `done — verified: https://github.com/Jayles1179/triphasic-training-log/actions/runs/51105629569` | Builder: Freebuff. Independent auditor: Claude. PR #192 head `b1a357321661d909bd5eb5b379a8512b1f1b1bc8` PASS (`auditor=Claude builder=Freebuff`), squash-merged at `e9eb12052b6f715059343d31f392e9ce6dfa549a`; deploy run 51105629569 printed `PASS deploy audit gate` and passed live checks. Live gate proof on PR #185 at `25172db`: no verdict `failure` 16:24:58 UTC blocked, FAIL `failure` 16:25:40 UTC blocked, Freebuff PASS `success` 16:31:54 UTC allowed. #185 (Claude/Freebuff) head `25172dbe234429b62b995e425f1cc85866b6523f` PASS, merged `5ef1bd85cbbdf3cf75683acba8a5c595542a65dc`; deploy 51110627484 printed `PASS deploy audit gate` and `LIVE GPX IMPORT`, with no synthetic import left. #188 (Claude/Freebuff) head `a58468dc08603d34b8b7f8a9023f3912ed45960d` PASS, merged `3763cbd7ad37a7ea6923927a43f5e7cade125959`; deploy 51114668786 succeeded and live `set-timer.js` matches the merged file. History retained: PR #177 (`1f4f1aa`), #189 (`53abf8b`) and #190 (`e484880`) were **merged on FAIL**, not audited passing: https://github.com/Jayles1179/triphasic-training-log/pull/177#pullrequestreview-6461882386 , https://github.com/Jayles1179/triphasic-training-log/pull/189#pullrequestreview-6462405428 , https://github.com/Jayles1179/triphasic-training-log/pull/190#issuecomment-7956050156 . Issue #174 closes after this records PR merges, deploys and is verified. |
| #194 Half-kneeling thoracic rotation: original photo guide (PR #171) | `done — verified: https://github.com/Jayles1179/triphasic-training-log/actions/runs/51123755546` | Tracking issue #194 closed as completed 2026-12-22T17:41:00Z. PR #171 head `c9f627b4483692ba65c99ac970f82f28a6f04f29` PASS (`auditor=Claude builder=Codex/Freebuff`), squash-merged at `eb3b49521c9290e24e33ac3c6fb91179b0ff3e7f`; deploy run 51123755546 printed `PASS deploy audit gate`. Live image SHA256 `a952f7ed1e0abf7d5cd84854a2e4573a91bdd77ab3b00408316e0742529222a7` matches the audited manifest and live `exercise-videos.js` matches `main`. |
| #173 Tracker hub: web-side Health Connect/HealthKit adapter, file import and Strava groundwork | `done — verified (web scope only): https://github.com/Jayles1179/triphasic-training-log/actions/runs/50947005031` | Merged via PR #173 at `720a9d7`; deploy run succeeded. This verification covers the web scope only. Live GPX import, Apple Health, Health Connect and Strava remain tracked in Issue #187. |
| #187 Live tracker integrations: GPX import, Apple Health, Health Connect and Strava | `open — GPX import and duplicate prevention verified; Apple Health, Health Connect and Strava outstanding` | GPX live evidence: deploy https://github.com/Jayles1179/triphasic-training-log/actions/runs/51110627484 (PR #185, main `5ef1bd8`) printed `LIVE GPX IMPORT`, and synthetic imports were removed. Still open: Apple Health reading needs a TestFlight build and a real iPhone; Health Connect needs a CGA Android app; Strava stays off (needs paid Strava and four secrets; rows blocked by AI restriction/expiry CHECK). Do not start until a later locked batch authorizes it. |
| #186 Spoken cues: deeper, faster voice | `live — waiting for Jason to listen on iPhone` | PR #188 head `a58468dc08603d34b8b7f8a9023f3912ed45960d` PASS (`auditor=Freebuff builder=Claude`), squash-merged at `3763cbd7ad37a7ea6923927a43f5e7cade125959`; deploy run 51114668786 succeeded and live `set-timer.js` SHA256 matches the merged file. Cues remain off by default; how they sound on a real iPhone is untested. Issue stays open until Jason has listened. |
| #172 End-of-workout session notes and summary screens | `done — verified: https://github.com/Jayles1179/triphasic-training-log/actions/runs/50937112001` | Merged via PR #172 at `65fc149`; deploy run succeeded. |
| #170 Timer dock and next-set emphasis | `done — verified: https://github.com/Jayles1179/triphasic-training-log/actions/runs/50931076983` | Already live before the governance cutover; deploy run succeeded at `dc0e74d`. |
| Muse reliability branches `ops/bounded-off-peak-diagnostics`, `ops/reliability-read-only-canary` | `superseded — do not duplicate` | Each has one commit touching only `ops/` and `test-harness/`; their files are already present on `main`. Preserve the branches. No destructive cleanup without a backup tag and unmerged-work check. |
| #195 App-verified audit identities and permanent FAIL statuses | `done — verified: https://github.com/Jayles1179/triphasic-training-log/actions/runs/51146142339` | Issue #195 closed as completed 2026-12-22T19:24:12Z after Claude confirmed the live gate. PR #199 head `58aede24474e59e6a89c9bf8e1a0460977d4dfdf` PASS (`auditor=Claude builder=Freebuff`), merged at `42a64e81c3072cbb732f4711a8a38da5f489901b`; deploy run 51146142339 printed `PASS deploy audit gate`, verified live assets for `42a64e8` and passed live checks. Live deleted-FAIL proof on PR #179 (`4993f7a`): deleted comment 404, `governance-audit-fail` = `FAIL 2026-12-22T19:22:41Z` stays. Numeric app-stamp verification, Claude-opened PR `BUILD-CONFIRM` (edited or undated does not count), permanent `governance-audit-fail` statuses, all-pages status reads; `deploy.yml` adds only `statuses: read`; lock and freeze unchanged. Tests: 41 guard unit tests, 25 updated acceptance cases, 11 #195 acceptance cases. |
| #196 Security triage redesign (replaces PR #179) | `done — verified: https://github.com/Jayles1179/triphasic-training-log/actions/runs/51155731310` | Closed as completed 2026-12-22T20:27:34Z. Owner-authored Issue #196 (`GOVERNANCE-AUTHORIZED`). Builder: Freebuff. Independent auditor: Claude. PR #200 head `4cff63a64a0281d603d95918d1dbfbe5d0ca9c36` PASS (`auditor=Claude builder=Freebuff`), squash-merged at `83a0f0aa3cb8188866d641b84e732b94c82b8a3c`; deploy run 51155731310 printed `PASS deploy audit gate`, verified live assets for `83a0f0a` and passed live checks. Old PR #179 closed 2026-12-22T19:27:13Z with a link to PR #200. Claude FAILs on `c2b6193` (ten diff/verdict/nosem fixes) and `b4967e1` (strict `guarded` rule; `unreachable` removed from counts) were fixed with regression tests. Live scan of real code (run 51182507932) confirmed clean. Governance infrastructure is frozen unless a new, reproducible defect or security vulnerability is found. |
| #209 Lift the feature freeze for the customer-facing backlog | `live — verified deploy: pending this PR's deploy run` | Owner-authored Issue #209 (`GOVERNANCE-AUTHORIZED`, authorized by Jason 2026-12-22). Builder: Freebuff. Independent auditor: Claude. Branch `ops/issue-209-lift-freeze`. Sets `freeze.active=false` with the four-priority scope in `docs/governance/batch-lock.json`; batch stays `open`, markers and prefixes unchanged; updates `QUEUE.md` and `docs/handoffs/HANDOFF.md`. No guard, workflow, ruleset, app or deploy-path change. #206 closed `not_planned` as a duplicate of #209. |
| #204 Workout polish (Issue #169 batch 1: first-visit start button, fixed summary close) | `merged, awaiting verification — deploy run 51190167747 needs a green re-run` | Builder: Freebuff. Auditor: Claude PASS on exact head `e26ad82f0117be08e13b2206c535f2dc8da14d95` (`auditor=Claude builder=Freebuff`), squash-merged at `ea42cedcb6034293e4a8a7abc4d1cc41b14eaaea`. Deploy run 51190167747 (`ea42ced`) passed the audit gate, build, tests, deploy, asset checks and printed `LIVE WORKOUT POLISH`; live `app.js` (278272 bytes) and `style.css` (213531 bytes) match `main`. It concluded failure only at the later recovery-mode live check (`Could not load script: program-rpe.js`, a transient download blip; live file returns 200). A re-run of the failed jobs is requested from Claude/Jason; the workspace token gets HTTP 403 on the rerun and dispatch endpoints. No verified row until a green deploy run exists. |
| Priority 1 — realistic exercise demonstrations (#202 Dead bug, #111 catalog batches) | `open — waiting for the Dead bug render from Codex` | Codex makes the render from `IMG_3451.mp4`; Freebuff integrates it in one PR (`Refs #202`, branch e.g. `cga/dead-bug-photo-guide`) and removes `Dead bug` from `cgaPhotorealDemos` so the new image shows; Claude audits the exact head. No render, branch or PR exists yet. Order after Dead bug: Barbell bench press, then batches of about 6 exercises (`Refs #111`) by template count, per #202. |
| Priority 2 — workout navigation, readability and usability (#169) | `open — #204 merged; next batch pending` | #170, #172 and #176 are live. #204 is merged at `ea42ced` (see row above). Next workout-screen batch includes Claude's non-blocking note: add a short line under the start button such as "Training with less equipment? Check your list below first". Keep #169 open for the tracking gate. |
| Priority 3 — marketing attribution and trial conversion tracking (#205) | `open — phase 1 (attribution) is the next batch after #209 is live` | Builds on the existing acquisition table and campaign list. Web checkout, billing, legal terms and anything that contacts members are not part of this approval. |
| Priority 4 — onboarding, progress tracking and retention (#207 first) | `open — starts with #207 one-tap feedback` | Customer feedback needed first; only build where feedback supports it. |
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

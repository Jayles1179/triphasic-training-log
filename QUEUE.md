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
| #174 CGA Development Operations 2.0 governance cutover | `open — remediation in progress (reopened by independent audit)` | Builder: Freebuff. Independent auditor Claude recorded FAIL on PR #177 (`1f4f1aa`), PR #189 (`53abf8b`) and PR #190 (`e484880`); they were **merged on FAIL**. Earlier records claiming they passed audit were incorrect. Findings from #177 were carried into #189/#190 and remained incomplete; #190 findings (sections A–D) are being fixed in the remediation PR on `ops/issue-174-guard-audit-gate`. Verdicts: https://github.com/Jayles1179/triphasic-training-log/pull/177#pullrequestreview-6461882386 , https://github.com/Jayles1179/triphasic-training-log/pull/189#pullrequestreview-6462405428 , https://github.com/Jayles1179/triphasic-training-log/pull/190#issuecomment-7956050156 . Follow-up auditor verdict on remediation head `c77aaf5` was FAIL (slow PASS race and deploy history); both plus FAIL same-name handling and #173 web-scope scope were fixed on the next head. Issue stays open until the remediation PR gets independent PASS on its exact head, deploys and is proven live. |
| #171 Half-kneeling thoracic rotation: original photo guide | `held — do not merge until Issue #174 remediation PASS` | Open PR #171 (`cga/half-kneeling-thoracic-photo-guide`) at `067f22d`. `main` merged and CHANGELOG conflict resolved earlier; do not merge or duplicate until Issue #174 remediation gets independent PASS, deploys and is proven live. |
| #173 Tracker hub: web-side Health Connect/HealthKit adapter, file import and Strava groundwork | `done — verified (web scope only): https://github.com/Jayles1179/triphasic-training-log/actions/runs/50947005031` | Merged via PR #173 at `720a9d7`; deploy run succeeded. This verification covers the web scope only. Live GPX import, Apple Health, Health Connect and Strava remain tracked in Issue #187. |
| #187 Live tracker integrations: GPX import, Apple Health, Health Connect and Strava | `open — queued` | Remaining live tracker scope after #173 web-side work; do not start until Issue #174 is verified and a later locked batch authorizes it. |
| #172 End-of-workout session notes and summary screens | `done — verified: https://github.com/Jayles1179/triphasic-training-log/actions/runs/50937112001` | Merged via PR #172 at `65fc149`; deploy run succeeded. |
| #170 Timer dock and next-set emphasis | `done — verified: https://github.com/Jayles1179/triphasic-training-log/actions/runs/50931076983` | Already live before the governance cutover; deploy run succeeded at `dc0e74d`. |
| Muse reliability branches `ops/bounded-off-peak-diagnostics`, `ops/reliability-read-only-canary` | `superseded — do not duplicate` | Each has one commit touching only `ops/` and `test-harness/`; their files are already present on `main`. Preserve the branches. No destructive cleanup without a backup tag and unmerged-work check. |
| Security triage deterministic-only batch (PR #179) | `held — do not start` | Builder: Freebuff. Branch: `feat/security-reachability-triage`. Auditor: independent cross-model reviewer. Owner-account auditor reopened Issue #174 and instructed not to start #179 or merge anything else until the remediation PR gets PASS. Keep at $0 and deterministic-only; authorize only later through a separate governance change. |
| Next batch: consolidated UI polish (timer, contrast, session notes/back button, workout summary/close) | `held — after Issue #174 closure and a new locked batch` | Check open PRs and production first; #170 and #172 are already live. Do not duplicate completed work. One active builder and one independent auditor per batch; do not start until Issue #174 is verified and a later governance change authorizes it. |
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

# CGA Athletics handoff

Canonical handoff record for Issues, batches and agent coordination (Issue #174).
Every handoff records: changed files, script/test output, open risk, next
command. Rules and definition of done are in `CLAUDE.md`; queue is `QUEUE.md`.

## Current handoff — Charter v1.0 documentation integration (Issue #285, owner 2026-12-31)

- **Batch / issue:** Issue #285, owner-authored charter adoption. Records-only
  integration of the final **CGA Athletics Permanent Organizational & Scaling
  Charter v1.0** (full text in #285 comment 8246773276) into existing operating
  documents. No new framework, issue, approval layer or management structure;
  no production, billing, workflow or permission change.
- **Branch / base:** `freebuff/issue-285-charter-integration`; base `main` at
  `77d7f13a0c6d95579776187142f3beea057b0e80`.
- **Active builder:** Freebuff. **Independent auditor:** Claude (not requested
  yet; Claude is unavailable until January 1, 15:00 ET). No PR opened while the
  existing charter lane PR #286 remains open; do not start a parallel charter
  PR without Jason/Muse reconciliation.
- **Changed files:** `AGENTS.md`, `CLAUDE.md`, `QUEUE.md`,
  `docs/handoffs/HANDOFF.md`. No new file, workflow, guard, lock or test change.
  `docs/APPLE-MEMBERSHIP-STATE-311.md` was not changed because it is an Apple
  billing runbook, not a charter home.
- **Integrated rules:** point to the charter; report only verified milestones,
  critical defects, genuine blockers or material concerns (no status summaries
  as work); reuse existing reporting/monitoring; $0 added spend until verified
  revenue, then a 10% technology spending ceiling on verified net subscription
  collections with founder approval for all extra spend; no new agents,
  platforms, paid subscriptions, top-ups or unnecessary recurring automations;
  no Grok; deterministic workout generation, progression and readiness scoring;
  no nonessential features while launch blockers are open; role ownership
  (Muse customer journey, Freebuff primary release authority, backup developer
  qualification before activation, Claude independent audit and non-Claude
  auditor for Claude-authored work, Dot BI/finance/compliance/efficiency,
  Duet and Tyler pending); measurable targets (70% first workout within 7 days,
  first cohort 25–50 paying members, measurable retention and verified
  financial performance before expansion). Existing security, safety, audit,
  protected-deployment and production-verification rules are unchanged.
- **Tests / output:** no code change; `git diff --check` clean; documents read
  back against the charter and current open lanes.
- **Open risks / next command:** governance paths (`CLAUDE.md`, `QUEUE.md`,
  `docs/handoffs/**`) require the owner marker, exact-head audit PASS and
  protected merge before main changes; an `issue-285-` branch plus PR cannot
  clear `governance-guard` until Jason/Muse resolve the #286 lane and marker.
  Next: Jason reviews wording and decides #286 vs this branch; then request
  Claude's exact-head audit after return and open/route the authorized PR.

## Previous handoff — permanent exercise render deployment directive (Issue #219, owner 2026-12-24)

- **Batch / issue:** Issue #219, owner-authored, carries `GOVERNANCE-AUTHORIZED`.
  Records-only amendment to persist the owner's permanent exercise render
  deployment directive in the existing operating framework. No new queue,
  workflow, schedule, permission or spending; the authorization ends when this
  PR is live and verified.
- **Branch:** `freebuff/issue-219-render-directive`; base `main` at
  `fad230d8f8febedc022488dc4307d0e9508be53f`.
- **Active builder:** Freebuff. **Independent auditor:** Claude (exact-head PASS
  required; routine human approval is not required).
- **Recorded directive:** Freebuff is development and integration lead
  (monitor renders/tickets, cross-check the production manifest, integrate
  independently approved renders across all matching templates, alternates and
  shared libraries, remove outdated overrides, run tests, open one PR per
  batch, complete protected merge/deploy/live verification on exact-head PASS,
  delegate or hand off stalled work). Claude is independent audit and release
  oversight (anatomical/mechanics/positioning/visual review of every staged
  render with specific corrections, integration PR audit, safeguard enforcement,
  production verification and GitHub evidence, no re-audit of unchanged heads).
  Continuous workflow: render → review → correct → integrate → test/audit →
  deploy → verify live → update the two existing tracker docs (Shot List —
  Most-Used First; Exercise Filming Checklist) → reprioritize by template
  usage. Completion requires verified production deploy; GitHub #111 is
  authoritative; approved renders continue while rejects are corrected in
  parallel; no routine owner prompts; escalate only genuine blockers; $0.
- **Changed files:** `CLAUDE.md` (standing render pipeline section), `QUEUE.md`
  (operating-state bullet), `docs/handoffs/HANDOFF.md` (this handoff). No
  workflow, guard, lock, permission, production-code or data change.
- **Tests / output:** no code change; `git diff --check` clean and the
existing governance guard tests remain the gate in CI.
- **Open risks / next command:** governance paths require Claude's exact-head
  `AUDIT-VERDICT: PASS ... auditor=Claude builder=Freebuff`, `tests` and
  `governance-guard`; then squash-merge, verify the Deploy run and close the
  records step. Separate render batch PRs (#239 and later) use their own exact
  heads and audits.

## Permanent continuity procedure — all four agents (Issue #219)

Use the latest assigned issue checkpoint for every active batch. Historical
handoffs below are evidence, not a claim about today's branch or status. On
pause, capacity warning, blocked connection, media delivery or transfer of
ownership, record the template below on the tracking issue. Push coherent
recoverable work only to the assigned branch. For approved media include the
repository branch/path, exact exercise key and SHA/checksum plus review
record. The receiver acknowledges on the issue; a direct app-to-app or desktop
connection is optional, not a required handoff channel. Never create a second
builder or self-audit. Update these canonical records only through the existing
protected governance process. See `CLAUDE.md` for the standing requirement.

## Current handoff — Issue #209 freeze lift

- **Batch / issue:** Issue #209, owner-authored, carries `GOVERNANCE-AUTHORIZED`
  (authorized by Jason 2026-12-22, recorded by Claude). Records and freeze
  state only. The authorization ends when this PR is live and verified.
- **Branch:** `ops/issue-209-lift-freeze`
- **Base:** `main` at `ea42cedcb6034293e4a8a7abc4d1cc41b14eaaea` (PR #204).
- **Active builder:** Freebuff. **Independent auditor:** Claude (owner account,
  separate model). Routine human approval is not required; the owner-account
  audit PASS on the exact head is required.
- **Base lock and freeze:** this PR sets `freeze.active` to `false` in
  `docs/governance/batch-lock.json` and puts the four-priority scope in
  `freeze.scope`. The batch stays `open`; `feature_branch_prefixes`,
  `p0_exception_marker` and `governance_marker` are unchanged. No guard,
  workflow, required-check, ruleset or deploy-path change.

### Issue #209 changes

- `docs/governance/batch-lock.json` — `freeze.active` = `false`; `scope` names
  the four priorities in order; `updated_at` = `2026-12-23`; batch `open`.
- `QUEUE.md` — freeze bullet updated to the lifted state, the four priorities
  and the audit-enforced scope; #196 recorded closed and verified with its live
  scan; #204 recorded as merged and awaiting a green deploy re-run; priority
  rows added for #202/#111, #169, #205 and #207; #206 recorded as closed
  `not_planned` duplicate of #209.
- `docs/handoffs/HANDOFF.md` — this handoff, the recorded evidence and the
  priorities.
- `CLAUDE.md` — not changed: the freeze line there is conditional ("frozen only
  while the lock says active") and does not contradict the lifted freeze.

### Priorities after the lift (in order)

1. **Realistic exercise demonstrations** (#202, #111) — Codex renders, Freebuff
   integrates, Claude audits. Dead bug (#202) is in progress; no render, branch
   or PR exists yet. Next: Barbell bench press, then batches of about 6
   exercises (`Refs #111`) by template count, per #202.
2. **Workout navigation, readability and usability** (#169) — #170, #172 and
   #176 are live; #204 is merged at `ea42ced`. Next batch includes Claude's
   non-blocking note: a short line under the start button such as "Training
   with less equipment? Check your list below first".
3. **Marketing attribution and trial conversion tracking** (#205) — phase 1
   (attribution) is the next locked batch after this PR is live; builds on the
   existing acquisition table and campaign list. Web checkout, billing, legal
   terms and member contact are not approved.
4. **Onboarding, progress tracking and retention** (#207 first) — starts with
   the one-tap feedback; build only where customer feedback supports it.

Rules for the work that follows: every feature PR names its priority and
references an open issue; one customer PR at a time, plus one render PR when
they do not edit the same files; tests, exact-head audit PASS, GitHub-only
deploy, live verification and $0 extra cost still apply; training logic,
customer data and safety checks are preserved; billing, pricing, security
permissions, destructive database changes and spending still go to Jason.

### Verified evidence recorded

- **Issue #196 (security triage redesign):** closed as completed
  2026-12-22T20:27:34Z. PR #200 head
  `4cff63a64a0281d603d95918d1dbfbe5d0ca9c36` PASS (`auditor=Claude
  builder=Freebuff`), squash-merged at
  `83a0f0aa3cb8188866d641b84e732b94c82b8a3c`; deploy run 51155731310 printed
  `PASS deploy audit gate`, verified live assets and passed live checks. Live
  scan of real code (run 51182507932) confirmed clean. Governance
  infrastructure (Semgrep triage, guard, freeze machinery) is now frozen
  unless a new, reproducible defect or security vulnerability is found; do not
  re-audit completed work without cause.
- **Issue #169 batch 1 / PR #204:** Claude PASS on exact head
  `e26ad82f0117be08e13b2206c535f2dc8da14d95` (`auditor=Claude
  builder=Freebuff`, 2026-12-22T22:46:40Z, app `1236702`), squash-merged at
  `ea42cedcb6034293e4a8a7abc4d1cc41b14eaaea`. Deploy run 51190167747 passed
  the audit gate, build, tests, deploy, live asset checks and printed
  `LIVE WORKOUT POLISH`; live `app.js` (278272 bytes) and `style.css`
  (213531 bytes) match `main`. The run concluded failure only at the later
  recovery-mode live check: one missed download of `program-rpe.js` left the
  test page on "Loading your saved log…" (live file returns 200). No change
  was made to that check; PR #208 was closed unmerged. **No green deploy run
  exists yet**, so #204 is not recorded as `done`. It clears when the failed
  jobs of run 51190167747 are re-run green (the workspace token gets HTTP 403
  on the rerun and dispatch endpoints; Claude/Jason asked to click **Re-run
  failed jobs**).
- **Issue #206:** closed `not_planned` as a duplicate of #209, with a link.
- **Kept history:** #195 closed as completed 2026-12-22T19:24:12Z (PR #199,
  deploy 51146142339; live deleted-FAIL proof on PR #179). #174 closed as
  completed 2026-12-22T17:19:05Z (PR #193, deploy 51119218463). #194 closed
  2026-12-22T17:41:00Z (PR #171, deploy 51123755546). FAIL history kept: PR
  #177 (`1f4f1aa`), #189 (`53abf8b`) and #190 (`e484880`) were merged on FAIL,
  not audited passing. Issue #197 was a duplicate tracking issue, closed
  `not_planned`; PR #198 was closed unmerged on Claude's FAIL.
- **Guard rules live on `main` (#195):** app-verified audit identities
  (Claude `1236702`, Freebuff `null`, Codex `1144995`); a non-Claude PR needs
  a Claude-app PASS with typed `auditor=Claude`; a Claude-opened PR needs a
  non-Claude PASS plus an owner-account Claude-app `BUILD-CONFIRM: <40-char
  SHA>` for the exact head; FAILs write a permanent `governance-audit-fail`
  status; a PASS counts only if newer than every recorded FAIL; recovery PASS
  naming the exact `main` commit comes through the Claude app; `deploy.yml`
  adds only `statuses: read`.
- **Accepted limits:** #192 (PR description edits do not re-run the check;
  old deploys cannot be re-run as rollback); #195 (no record if Actions is down
  when a FAIL is posted and deleted; owner website comments look unstamped;
  one app stamp per Claude session; a FAIL naming a missing commit fails safe);
  #196 (advisory, never required; merge-base diff only; repository-owned
  pinned rules; two same-kind operations on one line judge only the first;
  Semgrep lists older code in a changed file as "not matched to the parsed
  merge-base diff"; a reviewer must verify every `likely_reachable` and
  `needs_human_review` item).

### Changed files in this PR

- `docs/governance/batch-lock.json` — freeze lifted, scope updated.
- `QUEUE.md` — freeze state, priorities, #196/#204/#206 and priority rows.
- `docs/handoffs/HANDOFF.md` — this handoff.

### Script and test output (exact commit is canonical on the PR)

- `node --test test-harness/governance-guard.test.mjs`: 41 passed, 0 failed.
- `git diff --check` clean; `batch-lock.json` parses as valid JSON with
  `freeze.active=false` and batch `open`.
- Required PR checks (`tests`, trusted `governance-guard`) and Claude's
  exact-head `AUDIT-VERDICT: PASS` are pending; do not merge without them.

### Open risks

- This PR changes governance files, so it needs its own exact-head PASS.
- #204 stays `awaiting verification` until run 51190167747 is re-run green.
- Freeze is off repository-wide; scope discipline rests on the independent
  audit of each feature PR (priority named, open issue referenced).

### Next command

- Wait for `tests`, trusted `governance-guard` and Claude's exact-head
  `AUDIT-VERDICT: PASS` on this PR. If PASS, squash-merge this exact head, wait
  for **Deploy Triphasic Training Log** to print `PASS deploy audit gate` and
  verify production, then comment the evidence on Issue #209. After that: ask
  for the #204 deploy re-run and start Priority 3 (#205 phase 1 attribution)
  or Priority 1/2 work per #209 order and open issues.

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

## Handoff / session checkpoint template (post on the assigned issue)

- **UTC timestamp / batch / issue / charter priority or launch blocker:**
- **Outgoing / receiving agent; builder / independent auditor:**
- **Branch / base SHA / full last verified remote head SHA / PR and state:**
- **Completed verified milestone (or critical defect / genuine blocker / material concern) / changed files / asset path, exact key, checksum and review (if applicable):**
- **Exact script/test commands and output at that SHA (or not run):**
- **Reporting check:** only verified milestones, critical defects, genuine blockers or material concerns; no status summary as work; reuse existing reporting/monitoring; cohort size/period and `NOT VERIFIED` for unobserved KPIs.
- **Spend and targets check:** `$0` before verified revenue or within the 10% verified-net-collections ceiling with explicit founder approval; deterministic core unchanged; no nonessential feature while launch blockers are open.
- **Uncommitted or untested work / remaining task / blocker and open risk:**
- **Literal next command or action; one required resume step if unavailable:**
- **Receiver acknowledgment (on issue, when actually available):**

# CGA Athletics handoff

Canonical handoff record for Issues, batches and agent coordination (Issue #174).
Every handoff records: changed files, script/test output, open risk, next
command. Rules and definition of done are in `CLAUDE.md`; queue is `QUEUE.md`.

## Current handoff — Security triage deterministic-only batch (PR #179)

- **Authorization issue:** #174 (closed after verified cutover; owner-authored
  with `GOVERNANCE-AUTHORIZED`).
- **Branch:** `feat/security-reachability-triage` (existing PR #179).
- **Base:** `main` at `5046b1ff1029222cc75994c2828d85c45abc9a04` (PR #190,
  workflow_run-only governance guard).
- **Active builder:** Freebuff. **Independent auditor:** Independent reviewer
  (opposite model; cross-model audit required once per batch; routine human
  approval is not required under the owner-configured `main safety` ruleset).
- **Batch lock:** this governance-only PR lifts the freeze and locks the base
  branch to issue #174, branch `feat/security-reachability-triage`, builder
  Freebuff, auditor Independent reviewer, and the triage paths plus
  `ops/governance-`, `test-harness/governance-`, `docs/governance/`.
- **Agent-operations package:** install with the attached script after this
  lock PR merges and its `main` SHA is verified: `bash cga-agent-ops-build.sh
  --install <VERIFIED_MAIN_SHA> 174 Freebuff` on the authorized branch. Keep
  triage deterministic-only at $0; no paid LLM calls, new schedules or
  subscriptions.

### Verified Issue #174 completion

- PR #177 governance cutover merged at `14538a6` (deploy run 51082702816
  succeeded).
- PR #189 trusted `workflow_run` guard cleanup merged at `d89b3ea` (deploy run
  51090554360 succeeded).
- PR #190 removed the temporary bootstrap trigger and merged at `5046b1f`
  (deploy run 51093181878 succeeded). Independent cross-model audit passed on
  each final head; live cgaathletics.fit public pages, app auth/CORS, and
  tested asset hashes were verified. Issue #174 closed after verification.

### Changed files in this authorization PR

- `docs/governance/batch-lock.json` — freeze lifted, batch locked with builder,
  auditor and allowed paths.
- `QUEUE.md` — #174 marked done with verified deploy evidence; security triage
  batch marked active; later batches queued.
- `docs/handoffs/HANDOFF.md` — this handoff.

### Operating rules (reconciled 2026-12-22)

- Autonomous, exception-based development: automatically diagnose, repair,
  test, merge, deploy and verify approved changes.
- The owner configured the `main safety` ruleset: required pull request,
  required `tests` and `governance-guard` checks, deletion and force-push
  protection, 0 required human approvals and no bypass permissions.
- Do not request routine human approvals. Independent cross-model auditing
  remains required once per batch, with evidence in the PR, `QUEUE.md` and
  this handoff. Never bypass failing tests or fabricate audit results.
- Escalate only for additional spending, destructive database changes, security
  permission changes or unrecoverable technical blockers. Maintain $0 additional
  costs and preserve all training engine, customer-data and rollback safeguards.
- Trusted governance guard runs on `workflow_run` from protected default-branch
  code with read-only permissions plus `checks: write` for the posted check;
  `pull_request_target` is blocked by GitHub default in public repositories.

### Open risks

- Independent cross-model audit of the latest PR #179 head is required before
  merge; it must not be fabricated or skipped.
- `governance-guard` must pass on the exact PR head (it is posted by the
  trusted `workflow_run` after `PR tests` completes).
- D1 backup retention and free Actions quota remain owner-gated before any new
  schedule is enabled.
- Existing PR #171 remains outside this batch; do not merge or duplicate it
  without its own authorized batch.

### Next command

- Merge this lock PR, merge `main` into `feat/security-reachability-triage`,
  run the package installer on that branch with the verified locked-base SHA,
  run build/guard/budget/triage tests, push, wait for `tests` and trusted
  `governance-guard`, run the independent cross-model audit, merge PR #179,
  wait for **Deploy Triphasic Training Log**, verify cgaathletics.fit, update
  `QUEUE.md` and this handoff with the verified deploy run, then restore the
  lock state through an authorized governance change. Only one builder and one
  batch are active at a time.

## Handoff template

- **Batch / issue:**
- **Branch / base SHA:**
- **Builder / independent auditor:**
- **Changed files:**
- **Script/test output (exact commit):**
- **Open risk:**
- **Next command:**

# Security & Reachability Triage Agent

Advisory, $0-cost security triage for pull requests into `main` (Issue #196).
It is read-only: it never edits production code, merges or auto-dismisses a
finding. It is advisory, never a required check, and never blocks a merge.

## Trusted execution and least privilege

The workflow `.github/workflows/security-reachability-triage.yml` runs on
`workflow_run` after **PR tests** completes (`workflow_run` on pull requests).
It does **not** use `pull_request_target`, which GitHub blocks by default in
public repositories.

- The workflow and script always come from the protected default branch. The
  job checks out the default branch with `fetch-depth: 0`.
- It finds the open pull request for the head commit through the read-only
  GitHub API (`pull-requests: read`).
- It fetches `refs/pull/<number>/head` into a separate detached worktree as
  data only. It verifies the fetched head matches the head commit from the
  workflow event; if the head moved, the stale run is skipped.
- PR-head files are never imported, built, installed or executed. The trusted
  Node script reads them as text; Semgrep only parses changed files.
- The job has only `contents: read` and `pull-requests: read`. It has no write
  token, no comment job, no artifact upload and no secrets. The report is
  written to the job summary (`$GITHUB_STEP_SUMMARY`).
- No external AI API is called and no AI provider key is read, even if dummy
  keys exist in the environment. No schedule or paid service is added.

## What it checks

1. **Merge-base diff.** The workflow computes the merge base between the
   default branch and the verified PR head and scans only added/changed lines
   in changed files from the merge base, not a potentially stale
   `pull_request.base.sha`.
2. **Pinned Semgrep with repository rules.** It installs the exact pinned
   `semgrep==1.190.0` and runs it with the repository-owned
   `.github/security-triage/rules.yml`. It never downloads remote rule packs
   at run time.
3. **Explicit scan status.** If Semgrep fails to install, exits non-zero,
   produces unreadable JSON or reports errors, the report says plainly
   **`Semgrep scan did not run`** (or reports the scanner errors) and states
   that this is not a clean bill of health. Failures are never hidden by
   `continue-on-error` or `|| true`.
4. **Deterministic sink scan.** `scripts/reachability-triage.mjs` also scans
   changed lines for sensitive sinks: dynamic code execution, DOM HTML sinks,
   D1/SQL queries, state mutations, outbound fetch, webhook/signature handling
   and auth/OAuth token handling.
5. **Simple Entry -> Policy -> Sink trace.** For each finding it reports the
   enclosing route/handler or browser UI entry, concrete guards found in the
   changed context, and the exact `file:line` sink citation.
6. **Verdicts.** One of `likely_reachable`, `needs_human_review`, `guarded` or
   `unreachable`. When the trace is incomplete or a guard cannot be proven,
   it reports `needs_human_review` rather than claiming the code is safe.
7. **Job summary.** The report starts with `<!-- security-triage-agent -->`
   and is published only as the job summary. Later pushes do not create PR
   comments and need no write permission.

## Run locally

```bash
node scripts/reachability-triage.mjs --help
node scripts/reachability-triage.mjs --base origin/main --output /tmp/security-triage-report.md
```

Use a mock diff and Semgrep JSON without network access:

```bash
node scripts/reachability-triage.mjs \
  --diff-file /tmp/mock.diff \
  --semgrep /tmp/mock-semgrep.json \
  --output /tmp/security-triage-report.md
```

To check the explicit failure report, pass `--semgrep-error /tmp/semgrep-error.txt`
with `Semgrep scan did not run: <reason>` in it.

## Tests

`test-harness/security-triage-deterministic.test.mjs` checks:

- deterministic diff/sink parsing;
- dummy `ANTHROPIC_API_KEY`/`OPENAI_API_KEY` values do not trigger network or AI
  calls;
- a missing/failed scanner is reported plainly as `Semgrep scan did not run`;
- the workflow uses `workflow_run`, pinned Semgrep, repository-owned rules,
  least-privilege read-only permissions, merge-base comparison, PR head as
  data only, job-summary output and explicit failure reporting;
- the script has no paid AI endpoint, provider key read or comment-posting path.

## Limits

- This is not a SAST replacement or proof of exploitability.
- It scans changed files against the merge base only; unchanged code is out of
  scope.
- Semgrep rules are repository-owned and pinned; the deterministic sink scan
  also runs on its own.
- A static trace cannot prove every path is guarded. A reviewer should verify
  every `likely_reachable` and `needs_human_review` item.
- Deterministic-only: no paid AI service, no API-key secret injection, no
  extra subscription, no scheduled cloud cost. It uses the free GitHub Actions
  tier for this public repository.

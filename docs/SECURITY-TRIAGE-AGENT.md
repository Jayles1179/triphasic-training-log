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
   `pull_request.base.sha`. Git runs with `--text` and
   `-c core.quotePath=false`, so a PR's `.gitattributes` cannot hide a diff and
   non-ASCII paths stay readable. The parser decodes any path git still
   quotes, and tracks hunk line counts so added content that looks like a file
   header (`++ b/README`, shown as `+++ b/README`) is counted as content.
2. **Pinned Semgrep with repository rules.** It installs the exact pinned
   `semgrep==1.190.0` and runs it with the repository-owned
   `.github/security-triage/rules.yml` and `--disable-nosem`, so a
   `// nosemgrep` comment in a PR cannot switch Semgrep off. It never downloads
   remote rule packs at run time.
3. **Explicit scan status.** If Semgrep fails to install, exits non-zero,
   produces unreadable JSON or reports errors, the report says plainly
   **`Semgrep scan did not run`** (or reports the scanner errors) and states
   that this is not a clean bill of health. Failures are never hidden by
   `continue-on-error` or `|| true`. No Semgrep result is dropped silently: a
   finding whose file or line is not in the parsed diff is still listed and is
   always `needs_human_review`.
4. **Deterministic sink scan.** `scripts/reachability-triage.mjs` also scans
   every added line for sensitive sinks: dynamic code execution, DOM HTML
   sinks, D1/SQL queries, state mutations, outbound fetch, webhook/signature
   handling and auth/OAuth token handling. No line is skipped for a comment
   prefix (`//`, `/**/`) or for text such as `regex:` or `RegExp(`.
5. **Statement-local analysis.** Properties are judged only on the finding's
   own statement, never on neighbouring lines. Guards found nearby are listed
   as hints only.
6. **Strict `guarded` rule.** `guarded` is allowed only when the statement
   itself proves it:
   - **HTML:** the whole value is a fixed literal, or every `${...}` is
     exactly one `esc(...)`-type call whose closing bracket ends the slot.
   - **SQL:** the first argument of `prepare(` or `exec(` is itself a fixed
     literal. Other strings in the statement do not count.
   - **Fetch and eval:** the first argument is a fixed literal.
   - Everything else (webhook, token, state changes with no literal SQL,
     general findings) is never `guarded`.
7. **Simple Entry -> Policy -> Sink trace.** For each finding it reports the
   enclosing route/handler or browser UI entry, guards found in the changed
   context as hints, and the exact `file:line` sink citation.
8. **Verdicts.** `likely_reachable`, `needs_human_review` or `guarded`.
   `unreachable` is not used or counted. When no entry point is found, the
   trace is incomplete or a guard cannot be proven for the statement, the
   report says `needs_human_review`.
9. **Job summary.** The report starts with `<!-- security-triage-agent -->`
   and is published only as the job summary. Names and evidence have
   backticks replaced so they cannot break inline code, and the code fence
   grows to be longer than any backtick run in the code it shows. Later pushes
   do not create PR comments and need no write permission.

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

- deterministic diff/sink parsing, quoted-path decoding and hunk line counting;
- real git diffs with `.gitattributes` `-diff`, non-ASCII file names and added
  lines that look like file headers still produce findings;
- a Semgrep result outside the parsed diff is never dropped and is
  `needs_human_review`;
- `innerHTML` concatenation, neighbouring guard statements and helper files
  without an entry point are never labelled `guarded` or `unreachable`;
- the eight strict-rule cases are never `guarded`: mixed `esc()` template
  slots with `+` or `||`, dynamic or non-literal `prepare()` arguments
  (`q + id`, `makeSql(id)`, `sql`), unsigned webhooks near `.includes(...)` or
  `typeof`, and `new Response(refresh_token + hash)`; a fixed-literal HTML or
  SQL statement still reports `guarded`;
- comment-prefixed and `regex:`/`RegExp(` lines are still scanned;
- backticks in names and code cannot break the report's inline code or fence;
- dummy `ANTHROPIC_API_KEY`/`OPENAI_API_KEY` values do not trigger network or AI
  calls;
- a missing/failed scanner is reported plainly as `Semgrep scan did not run`;
- the workflow uses `workflow_run`, pinned Semgrep with `--disable-nosem`,
  repository-owned rules, least-privilege read-only permissions, merge-base
  comparison, PR head as data only, job-summary output and explicit failure
  reporting;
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

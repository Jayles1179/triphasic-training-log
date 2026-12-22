# Security & Reachability Triage Agent

Advisory, $0-cost security triage for pull requests into `main` (Issue #174).
It is read-only: it never edits production code, never merges, never
auto-dismisses a finding, and currently always exits 0 so it cannot block a
merge.

## Trusted-code and token split

The workflow uses `pull_request_target` so the workflow and scripts always come
from the trusted base branch, not the PR head. It has two jobs:

- **`analyze`** has only `contents: read` and `security-events: read`. It
  checks out the base commit, fetches the PR head into a separate worktree as
  data, and runs the base-branch script with `--root <PR worktree>`. No PR-head
  code is executed; Semgrep only parses changed files. Optional
  `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` secrets are passed only to this job and
  only for same-repository PRs; fork PRs stay deterministic-only. The report is
  uploaded as an artifact.
- **`comment`** has only `contents: read` and `pull-requests: write`. It checks
  out the base commit, downloads the report artifact, and runs the base-branch
  script with `--post-report`. It never receives the optional API keys and
  never runs PR-head code.

This workflow starts on PRs after this file exists on the base branch, because
`pull_request_target` reads the workflow from the base branch.

## What it checks

The workflow `.github/workflows/security-reachability-triage.yml` runs on pull
requests (`opened`, `synchronize`, `reopened`) targeting `main`:

1. **Deterministic static checks first.** Semgrep (open-source CLI, installed
   with `pip`) scans the changed files. The Node script also greps changed
   lines for sensitive sinks: D1/SQL queries, `fetch(`, `eval`/`Function`,
   `innerHTML`/`outerHTML`, webhook handlers, auth/OAuth token handling, and
   state mutations such as `client_submission_id`, `INSERT`, `UPDATE`, `DELETE`.
2. **Reachability trace.** `scripts/reachability-triage.mjs` builds a lightweight
   function/call-path index over the Worker and browser code and maps each
   finding as **Entry -> Service -> Policy -> Sink**:
   - **Entry:** Worker HTTP route, `fetch` handler, webhook, scheduled job, or
     browser UI input.
   - **Service / call path:** enclosing handler, helper, and caller citations.
   - **Policy / guard:** auth/session gate, signature/token verification, origin
     or content-type check, input validation/allow-list, parameterized SQL with
     `.bind()`, or HTML escaping (for example `esc()` / `escapeHTML()`).
   - **Sink:** the changed line and exact `file:line` citation.
3. **Verdict:** one of `likely_reachable`, `guarded`, `unreachable`, or
   `needs_human_review`.
4. **Optional LLM enrichment.** If `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` is
   present in the workflow environment, the script can add a trace/rationale
   with a strict JSON schema and validated citations. No key means
   deterministic-only mode, which is the default and costs $0. The LLM can
   never downgrade a deterministic verdict to a safer claim.
5. **Single PR comment.** The script posts or updates one comment containing
   `<!-- security-triage-agent -->`. Later pushes update the same comment
   instead of adding new ones. The comment is advisory and never auto-dismisses
   a finding.

## Local dry run

Run from the repository root after building or on a clean checkout:

```bash
node scripts/reachability-triage.mjs --help
node scripts/reachability-triage.mjs --base origin/main --output /tmp/security-triage-report.md
```

Use a mock diff and Semgrep JSON without network/API keys:

```bash
node scripts/reachability-triage.mjs \
  --diff-file /tmp/mock.diff \
  --semgrep /tmp/mock-semgrep.json \
  --output /tmp/security-triage-report.md
```

The report starts with the hidden marker and includes exact `file:line`
citations, Entry, Policy/guards, Sink, and a verdict. Posting is separate:
`node scripts/reachability-triage.mjs --post-report /tmp/security-triage-report.md`
needs `GITHUB_TOKEN`, `GITHUB_REPOSITORY`, and `PR_NUMBER`; without them it
skips safely.

## Switching from advisory to a required check later

The workflow is intentionally non-blocking while the heuristics settle:

- Semgrep failures are tolerated (`|| echo ...`) and the analysis/post steps use
  `|| true`; the script always exits 0 and writes a failure report if analysis
  cannot complete.
- To make it required later, after reviewing real PR output and tuning the
  rules:
  1. Remove the `|| true`/always-exit-0 handling for the analysis step and make
     the script return non-zero for chosen verdicts (for example
     `likely_reachable` only, or `likely_reachable` + `needs_human_review`).
  2. Keep the comment upsert advisory; do not make comment posting a gate.
  3. Add `security-reachability-triage` to the required status checks in the
     `main safety` ruleset (or classic branch protection), with no bypass
     actors and the existing required review rules unchanged.
  4. Keep the token split: the analysis job stays `contents: read` +
     `security-events: read`, and only the separate comment job has
     `pull-requests: write`. Never add merge or code edit permissions, and never
     check out PR-head code to run in either job.

## Why `needs_human_review` is preferred over false "safe" claims

A static scan cannot prove that every path to a sink is guarded, especially
across dynamic route strings, helper callbacks, runtime data, or configuration.
`guarded` only means a concrete guard was found in the scanned context.
`unreachable` only means no runtime entry was found by the static scan. When the
trace is incomplete or the guard cannot be proven, the agent reports
`needs_human_review` and keeps the finding open rather than claiming it is safe.
A reviewer should verify every `likely_reachable` and `needs_human_review` item.

## Limits

- This is not a SAST replacement or proof of exploitability.
- It scans changed lines in changed files only; unchanged code is out of scope.
- Semgrep rules are the public `p/javascript` and `p/typescript` rule packs.
- No paid service, no extra subscription, no scheduled cloud cost. It uses the
  free GitHub Actions tier for this public repository.

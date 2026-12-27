# CGA Athletics Charter

Repo `Jayles1179/triphasic-training-log` is the only source of truth. This
charter overrides local claims, chat summaries, and any status called
"complete." Tracking issue: #285.

## The point

Nothing is done until Muse writes it in the Verified Delivery Ledger
(`docs/governance/VERIFIED-DELIVERY-LEDGER.md`). She cannot ledger it unless
the package passed the gate in front of it. There is no third path around
GitHub.

## Two packages, two gates

1. **Spec/issue** — written by Lloyd or Jay. Not work until a GitHub issue
   has: outcome, scope in/out, numbered acceptance criteria, one named
   builder. Muse assigns it. Use `.github/ISSUE_TEMPLATE/spec.md`.
2. **Pull request** — written by Kilo, Freebuff, or Codex. Dot gates the
   4-line handoff on a real pushed PR. Claude issues PASS or FAIL on that
   exact commit SHA. Freebuff then merges and deploys.

## 4-line PR handoff (all four required)

- What changed: 1–2 sentences
- Proof it works: build pass, Playwright/mobile check, or screenshot link,
  tied to this SHA
- Files touched: scoped list
- How to test: 1-line step for Claude

Media 4-line (Ren, or Codex label `media-asset`): what is shipping and
where; iPhone preview link; rights and form-safety check; how to verify on
device. Exercise-form assets still need a Claude safety verdict.

Codex: every PR has exactly one label — `media-asset` (Ren/Claude) or
`dev-support` (Freebuff/Kilo). Unlabeled PRs are bounced.

## Statuses (use only these)

`IN PROGRESS → SUBMITTED → PUSHBACK → AUDIT → MERGED → LIVE VERIFIED → LEDGERED`

LEDGERED is the only done. Acknowledgement is not a status. Not on GitHub =
IN PROGRESS. Labels: `status:in-progress`, `status:submitted`,
`status:pushback`, `status:audit`, `status:merged`, `status:live-verified`,
`status:ledgered`.

## Roles — do not cross

- **JAY** (Founder/CEO): vision, exercise-science standards, all spend ($0
  unauthorized), final governance. Not a merge reviewer. Do not wait on Jay
  after a Claude PASS.
- **MUSE** (COO): priorities, cross-team dependencies, bottleneck
  decisions, sole writer of the ledger. Does not chase PR formatting.
- **DOT** (GitHub gatekeeper): PR gate, proof the commit exists, stale
  clocks, bounce incomplete PRs before Claude sees them. Escalates only by
  comment on the PR/issue, tagging Muse. Chat is not an escalation.
- **FREEBUFF** (Lead Eng/Release): sole owner of main, backend/DB, merges,
  deploys, emergency rollback. Merges a Claude PASS on the next declared
  release cycle. No founder re-approval.
- **KILO** (Frontend): workout UI, mobile/iPhone, timers, logging. Handoff
  is a pushed, building, mobile-checked PR. Not a local zip.
- **LLOYD** (Product/Creative): research, UX specs, marketing, creative
  scoring, numbered acceptance criteria. No functional bug-hunting or
  adversarial QA.
- **REN** (Creative production): ships approved assets to Lloyd's spec,
  including iPhone check, manifest accuracy, and rights. Does not invent
  strategy.
- **CLAUDE** (Independent auditor): sole code, security, regression, and
  exercise-safety QA. Binary PASS/FAIL on the exact SHA, plus live
  production verification. Does not decide product intent.

## Claude verdict format (pinned)

```
AUDIT-VERDICT: PASS|FAIL <exact 40-char SHA> auditor=Claude builder=<name>
```
FAIL also states: failed criterion, smallest fix. PASS is valid only for
that exact SHA.

## Pushback

Allowed reasons only: missing handoff line; proof missing or not tied to
this SHA; unlabeled Codex PR; acceptance criterion failed; exercise-safety
or persistence risk; overlaps another open PR. "Needs work" is invalid.
State the smallest fix. One bounce returns it to the builder. A second
dispute goes to Muse. Jay only if the dispute is an exercise-science
standard or spend. Jay sets the standard; Jay does not re-review the diff.

## Clocks — silence never opens a gate

- Assigned issue with no push for 24h → still IN PROGRESS; Dot escalates
  to Muse
- PR opened → Dot gates or bounces within 24h
- Dot gate-pass → Claude PASS/FAIL on that SHA within 24h
- Claude PASS and no release scheduled → Freebuff comments the release
  cycle within 24h; a declared release cycle is not a stall
- Merge/deploy → Claude or Dot live-checks
- Live check passes → Muse ledgers or refuses the same day

Any new commit voids `audit:pass`. Dot strips it (automated by
`.github/workflows/charter-gate.yml` on `synchronize`). Claude's old PASS
is not reusable. Freebuff merges only when PASS SHA equals PR head and the
build is green. Main requires a green build: ruleset `main safety`
requires `tests` + `governance-guard`, no bypass (verified 2026-12-27).

## WIP

One open PR per builder. A second PR only if Muse clears it, or it is a
P0 rollback fix.

## Ledger

Muse writes a row only when all four are true: Claude PASS on the exact
SHA, Freebuff merged and deployed, live production check passed, PR link +
SHA + deploy target filled in. An empty cell is not done. Builders never
mark their own row.

## Rollback

Freebuff, or Claude calling a P0 safety or persistence break, may revert a
live release immediately and escalate after. Steps: identify last green
main SHA from ledger/deploy runs; revert the offending merge on a
`rollback/` branch (never force-push main — the ruleset forbids it); PR
with 4-line handoff marked P0 rollback; Dot gates immediately; Claude PASS
on exact SHA (expedited; P0 safety/persistence may revert first, escalate
after); Freebuff merges on the emergency cycle; deploy runs; Claude/Dot
live-checks; Muse updates the ledger row the same day.

## One PR, one owner

Only one builder edits a PR. Hand-off requires a clean commit and push
first.

## Forbidden

No new coordinator or approval layer. No Jay review after PASS. No Muse
formatting patrol. No Claude product-intent calls. No Lloyd functional QA.
No auto-merge when a clock expires. No "done" that is not LEDGERED.

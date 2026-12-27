<!-- Charter (#285): Dot gates this 4-line handoff before Claude sees the PR.
     Incomplete handoff = PUSHBACK with the smallest fix. Statuses:
     IN PROGRESS → SUBMITTED → PUSHBACK → AUDIT → MERGED → LIVE VERIFIED → LEDGERED -->

## 4-line handoff (all four required)

- What changed:
- Proof it works: <!-- build pass / Playwright-mobile check / screenshot link, tied to this exact SHA -->
- Files touched:
- How to test: <!-- 1-line step for Claude -->

Builder: <!-- Kilo | Freebuff | Codex | Ren -->
Refs #

<!-- Codex PRs: exactly one label — media-asset (Ren/Claude) or dev-support
     (Freebuff/Kilo). Unlabeled Codex PRs are bounced. -->

## Media 4-line (Ren / Codex `media-asset` only; delete otherwise)

- What is shipping and where:
- iPhone preview link:
- Rights and form-safety check:
- How to verify on device:
<!-- Exercise-form assets still need a Claude safety verdict on the exact hash. -->

## Kilo pre-audit proof (Kilo PRs; delete otherwise)

- Build: Pass (date/commit)
- Playwright: Pass (exact flows tested, mobile viewport)
- Previously Failed Items: Fixed & verified (1-line note per item)

## Safety and $0 budget

- [ ] No secrets, tokens, customer data or PII in code, logs or screenshots.
- [ ] No paid service, subscription or new SaaS introduced ($0 unauthorized spend).
- [ ] Existing workout templates, screening safeguards, persistence and customer history preserved.
- [ ] One open PR for this builder (or Muse cleared a second / P0 rollback).
- [ ] Only the named builder edits this PR; hand-off = clean commit + push first.

## Audit and release

- Claude verdict: `AUDIT-VERDICT: PASS|FAIL <exact SHA> auditor=Claude builder=<name>`
- Any new commit voids `audit:pass`. Freebuff merges only when PASS SHA = PR head, build green, release cycle declared. No Jay review after PASS.
- Risks and rollback:

# Readiness Rubric v2

Source: *CGA Athletics Roundtable Packet v2 — Review & Open Questions* (Dec 9, 2026). Queue task 33 brought it into the build and settled its open safety-tier questions (Jason, Dec 14: respect each program's structure; never override primary lifts). All numbers live in `config.mjs` (`version: "readiness-v2"`).

## Score (0–100, four pillars)
- **Autonomic (25):** HRV vs. a 30-day same-source baseline (15: within 0.5 SD below or higher 15, 0.5–1.0 SD below 8, more than 1.0 SD below 0) plus resting HR (10: up to +2 bpm 10, +3 to +5 5, more than +5 0). Baselines are never mixed across devices or HRV types (SDNN vs. RMSSD).
- **Sleep (25):** % of the sleep target: 90%+ 25 · 80–89% 18 · 70–79% 10 · under 70% 0; efficiency under 80% costs 5.
- **Occupational (30):** job tier (desk / on-feet / heavy labor) × today's shift (off, light, normal, hard, brutal), the packet's table. Non-gym steps 1.5× the usual workday drop one row; a morning trainer answers for yesterday's shift too.
- **Subjective (20):** stress and soreness, 1–5 each (10 / 8 / 5 / 2 / 0).
- **Tiers:** 80+ Tier 1 · 60–79 Tier 2 · 40–59 Tier 3 · under 40 Tier 4.

## Missing data and new users
- No wearable: the autonomic pillar is skipped and the total rescaled (out of 75).
- Sleep not answered and no wearable night: the sleep pillar is skipped and rescaled. A missing pillar is never scored as zero.
- Days 1–14: self-report only. Days 15–30: the personal baseline blends in linearly. Day 30+: fully personal.

## Overrides, applied after the total (settled, task 33)
1. **Acute pain:** maximum Tier 3. Movements loading the painful area are swapped for the program's own pattern-matched alternative, or held for today when there is none. Pain does **not** cancel the workout. Pain 3+ days running adds "Consider checking with a qualified professional."
2. **Feeling sick:** Tier 4, and rest is offered.
3. **Zero pillars:** one pillar at 0 → maximum Tier 2; two → maximum Tier 3. *Prompt 1 settled:* an occupational 0 on its own does **not** force Tier 3 (`zeroForcesTier3: false`); it caps at Tier 2 like any other zero.
4. **Wearable vs. feel conflict** (40+ points apart): one tier lower, and the conflict on its own never sets a ceiling below **Tier 2** (`conflictMaxTier: 2`). *This settles the old contradiction:* v1 applied it down to Tier 3, which turned the packet's own worked example (tradesperson, brutal shift, 65) into Tier 3. The packet says Tier 2, so it is Tier 2. "Feels wrecked with great biometrics gets Tier 2, not Tier 1."
5. **RPE feedback loop:** when logged RPE beats the session's target by 1.5+ two sessions running, the next session starts one tier lower (never past Tier 3 on feedback alone).

## How a tier reaches the workout — program structure first (task 36)
- **The template's own level stands.** Each check-in template still picks HIGH / MID / LOW by its own rules, and that level alone decides which main lift the day has. The readiness score never swaps the day to another level's lifts.
- **The tier is an overlay on that day:**
  - RPE capped on every capped exercise: Tier 2 → 8, Tier 3 → 7, Tier 4 → 5.
  - At Tier 3 and 4, **non-primary** work is trimmed (sets ×0.725 / ×0.5, never below sets already logged).
  - **Primary lifts keep every set.** These are the template's main lifts (role `main`, the anchor entry, conjugate's main lifts). Benchmarks and tests are untouched.
- **Pain** still swaps or holds the painful slot through each template's own pain rules, and caps the score at Tier 3. **Illness** means rest (the check-in's neck check). **Tier 4** recommends rest and still offers the lightest version.
- **FURNACE** has no primary lifts: its level is the circuit clock. There the tier lowers the level, downgrade only (Tier 2 → MID, 3/4 → LOW), and the circuit stays the same.
- Time available is a separate dial from readiness. `prescribe()` trims optional work first, then accessories down to their floor, and never primary lifts or grouped work (contrast/circuit). It refuses a budget that would need more.

## Where it runs
- `scoring.mjs` is pure and shared: the Worker bundles it for `POST /api/occupational-readiness` (stored per account, with same-source biometrics building baselines), and the build serves the same code to the browser as `/readiness-v2.js`, so every daily check-in scores with it (task 35).
- Not built yet: automatic wearable import (biometrics come only through the endpoint) and a full tagged exercise library for every template. `rpe-library.mjs` is the curated RPE-template subset.

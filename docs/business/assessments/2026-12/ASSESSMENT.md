# CGA commercial assessment — December 2026

Assessed 2026-12-28 on `main` `43390afd3500f8af54e1d8ed22fad32eb3fee1d4` (Issue #292).
Assessor: Claude, who also built this framework. An authorized non-Claude agent must audit it.

**CGA is not ready to sell. The training product is well ahead of the business around it.** A visitor cannot buy, there is no proof from customers, and the public pages disagree about how to join. The fastest gains are truth, proof and a working purchase, not more programs.

<!-- BEGIN SCORE (generated) -->
| Category | Score | Out of |
|---|---:|---:|
| Product quality | 11 | 20 |
| Customer value | 10 | 20 |
| Competitive differentiation | 6 | 15 |
| Financial sustainability | 3 | 15 |
| Acquisition and retention | 4 | 10 |
| Operational readiness | 5 | 10 |
| Safety, privacy and reliability | 6 | 10 |
| **Total** | **45** | **100** |

**Verdict: NO-GO** (open critical gates: G1, G2, G3)
<!-- END SCORE -->

Evidence for every criterion is in [`scorecard.json`](scorecard.json). The score measures evidence, so untested work scores low even when it looks good.

## Critical gates

| Gate | Why it blocks | What clears it |
|---|---|---|
| **G1 Billing** (#205, #269) | No verified way to buy. Purchase, renewal, cancellation, restore and refund have no end-to-end evidence. | A recorded Apple Sandbox walk-through on an iPhone and a matching public listing |
| **G2 Safety** (#216) | The owner's mandatory risk acknowledgment is prepared but not approved or active. | Counsel review, owner approval, activation and a live check |
| **G3 Reliability** (#122) | No recorded physical-iPhone check, and a known offline cache defect is still on `main`. | The staged fix live, plus a dated device record |

Security (#236) stays on watch. The records reviewed show no unresolved critical vulnerability, but this was not a penetration test.

## Advisory board

One model applied eleven separate analytical roles. These are not real people, and nobody has endorsed CGA.

| Role | Finding | Challenge to CGA |
|---|---|---|
| 1. Business strategist | The strongest position is strength that adjusts to a hard day, for working adults and parents. | Four audiences, ten programs and an equipment hub dilute it. Choose one buyer. |
| 2. Customer value and offer | One price with everything included is easy to understand. | "Everything" is a feature list. State the result a member gets in week one. |
| 3. Competitive intelligence | CGA is cheaper than adaptive and coached apps. | Free program libraries make CGA's program count irrelevant. |
| 4. Chief financial officer | Cash break-even is low because hosting is free. | That hides founder time. Include it and the base case needs 125 members, not 9. |
| 5. Product experience | Logging is complete, and large controls lead the set screen. | Two orange buttons compete, and effort is asked for twice. |
| 6. Strength and conditioning | Screening, effort limits, unload weeks and alternatives are real strengths. | "Research-based" describes the inputs. No member outcome supports a results claim yet. |
| 7. Customer acquisition | Guides, campaign links and attribution are already live. | They lead to a page where nobody can start a trial. More content now adds work, not members. |
| 8. Customer retention | Streaks, records, check-ins and program switching exist. | None has been tested by a cohort. A new program each week may add choice, not loyalty. |
| 9. Consumer research | The simulated panel points to proof, price and platform. | It repeats our own assumptions. Ten real conversations are worth more. |
| 10. Risk and operations | Release control is unusually strong for this stage. | Legal approval, LLC details, insurance and Apple steps depend on one person. |
| 11. Adversarial auditor | See below. | See below. |

### The case against CGA

1. **It may be solving the founder's problem first.** Much of the recorded work is governance, media and new programs. The records reviewed cite founder direction, not customer requests.
2. **The price may signal the wrong thing.** $7.99 is too high for people happy with free apps and may look too low for a premium promise.
3. **The difference is easy to copy.** Readiness adjustment is already sold by a competitor with 5.7K ratings.
4. **At base assumptions, growth stalls near 53 members.** Holding 100 paid members needs about 57 trials every month.
5. **The process can hide the gap.** Many agents and audits can look like progress while nobody can subscribe.

**What would prove this wrong:** strangers finish week one, return in week two, and pay without a personal relationship with the founder.

## Competitors

Full evidence, copy dates and limits are in [`competitors.json`](competitors.json). Prices were read on 2026-12-28 from the linked pages; some were stored copies.

| Alternative | Price | Why people choose it | Opening for CGA |
|---|---|---|---|
| [Boostcamp](https://www.boostcamp.app/is-boostcamp-free) | Free; Pro $14.99/mo or $59.99/yr | Large free program library | Guidance and safety for people overwhelmed by choice |
| [Hevy](https://apps.apple.com/us/app/id1458862350) | Free; Pro $2.99/mo | Fast logging, Android, community | Being told what to do and why |
| [Nike Training Club](https://tomsguide.com/reviews/nike-training-club-app) | Free | Polished video | Progression and personal load guidance |
| [Fitbod](https://apps.apple.com/us/app/fitbod-gym-fitness-planner/id1041517543) | $12.99-$15.99/mo listed | Adaptive workouts and video | Coherent eight-week programs at a lower price |
| [Ladder](https://joinladder.com/pricing) | $29.99/mo or $179.99/yr | Coaches and community | Cost, and adjustment to the member's day |
| [JuggernautAI](https://apps.apple.com/us/app/-/id1515756471) | $34.99/mo | Deep readiness-based strength | Simplicity for people who are not competitive lifters |
| [TrainHeroic marketplace](https://marketplace.trainheroic.com/interest/tactical) | $30-$35/mo examples | A named coach | Price and guided start |

**Patterns in the few public reviews shown:** lost or unregistered workouts, bugs at the finish screen, light or odd load suggestions, and trouble reaching support. The sample is too small to rank them.

**Unmet need worth testing:** people with physical or unpredictable days who want a plan that adjusts without making them design it. This is a hypothesis.

**Do not compete on:** number of programs, logging speed or video volume.

## Financial stress test

Price ($7.99 a month) and trial (7 days, eligible new subscribers) match across the Worker, StoreKit test file, store listing and live subscription page. App Store Connect was not accessible, so the store's own setting is **unverified**.

<!-- BEGIN FINANCE (generated) -->
| Planning assumption, not actual | Conservative | Base | Optimistic |
|---|---:|---:|---:|
| Contribution per subscriber per month | $5.06 | $6.49 | $6.61 |
| Contribution margin | 63.4% | 81.2% | 82.7% |
| Operating expenses per month (cash) | $158.25 | $58.25 | $33.25 |
| Trial-to-paid | 15% | 25.6% | 35% |
| Monthly churn | 20% | 14.5% | 10% |
| New paid members per month | 1.5 | 7.7 | 35 |
| Subscribers at month 12 | 7 | 44.9 | 251.1 |
| MRR at month 12 | $55.81 | $358.61 | $2006.69 |
| Cash result in month 12 | -$122.88 | $232.94 | $1625.76 |
| Subscriber ceiling at this pace | 7.5 | 53 | 350 |
| Break-even subscribers (cash) | 32 | 9 | 6 |
| Break-even subscribers (paying for founder time) | 229 | 125 | 119 |
| Lifetime value | $25.32 | $44.74 | $66.06 |
| CAC (cash) | $0.00 | $0.00 | $0.00 |
| CAC (with founder time) | $333.33 | $48.83 | $10.71 |
| LTV to CAC (with founder time) | 0.08 | 0.92 | 6.17 |
| Trials per month needed to hold 100 paid | 134 | 57 | 29 |
<!-- END FINANCE -->

- **Unknown:** actual revenue, members, conversion, churn, AI tool costs, domain, insurance, legal cost, founder hours and Small Business Program approval.
- **Cash CAC is $0 only because no advertising is assumed.** Founder time is the real acquisition cost.
- **Benchmarks:** trial-to-paid of 25.6% overall and 35.0% in Health & Fitness ([Adapty 2026](https://adapty.io/state-of-in-app-subscriptions-2026)); base churn is derived from [14.2% monthly-plan retention at day 380](https://adapty.io/state-of-in-app-subscriptions/). They describe established apps, not a new one.
- Taxes, one-off legal fees and LLC costs are excluded.

## Simulated consumer panel

<!-- BEGIN PANEL (generated) -->
**SIMULATED HYPOTHESES — not real customer research, and not validated conversion rates.** Assumes: The iPhone app is available to buy. It is not today.

| Audience (10 profiles each) | Would consider a trial | Undecided | Unlikely | Blocked (Android) |
|---|---:|---:|---:|---:|
| Busy working adults | 3 | 3 | 0 | 4 |
| Parents and caregivers | 3 | 3 | 1 | 3 |
| Recreational athletes | 2 | 4 | 1 | 3 |
| Former competitive athletes | 3 | 1 | 4 | 2 |
| Adults over 40 | 3 | 4 | 0 | 3 |
| Home gym users | 1 | 3 | 4 | 2 |
| Strength enthusiasts | 1 | 1 | 6 | 2 |
| Beginners | 3 | 4 | 0 | 3 |
| Time-constrained professionals | 4 | 2 | 2 | 2 |
| Structured athletic development seekers | 1 | 1 | 6 | 2 |
| **All 100** | **24** | **26** | **24** | **26** |
<!-- END PANEL -->

All 100 profiles are in [`panel-profiles.csv`](../../panel-profiles.csv); each result is in [`panel-results.json`](panel-results.json).

- **Today, none of the 100 could start a trial.** The table assumes the app is on sale.
- Leading objections are Android, proof, injury worries and another subscription.
- Strength enthusiasts and structured-development seekers were the hardest to win. Busy adults, over-40s and beginners were the least resistant.
- Likely cancellation reasons are no visible result by week four, missed weeks and returning to a free app.
- **Limit:** audience sizes, the Android share and every scoring rule were chosen by the builder. The panel ranks questions to ask, not demand.

## Product experience audit

| Area | Finding | How it was checked |
|---|---|---|
| Visual identity | Consistent inside a workout. Sign-in still uses the old name. | Live page and emulation |
| iPhone-first use | No sideways scroll at 320, 390 or 430 px. 54-56 of 244 controls measure under 44 px in one direction. | Emulation |
| Workout navigation | Focused one-exercise view with progress. Finish competes with Complete set. | Emulation, 390 px |
| Exercise media | 394 named guides: 108 photo-style, 286 illustrated. 48 names also have photoreal video. | Source count |
| Timers | Workout and rest timers stay in the bottom dock. The dock's landscape and sync-notice fixes are live. | Emulation; #169 live record |
| Data entry | An empty set is refused and the missing field gets focus. Effort can be entered in two places. | Emulation |
| Program selection | Goal finder and switching exist. The homepage list does not match what members can get. | Source, tests, live page |
| Workout completion | Finish, summary and restart suites pass. A full session was not hand-run this month. | Repository tests |
| Safety controls | Screening, age hold, effort limits and alternatives exist. Risk acknowledgment is inactive. | Source, tests, #216 |
| Subscription | Terms are clear. The purchase itself is unverified. | Live page and source |

**Physical iPhone: not tested.** Emulation used Chromium, not Safari, against a local preview with a synthetic account. Emulated workout checks used the Forged program only.

## Next 90 days

The full items, with acceptance criteria and owners, are in [`BACKLOG.md`](BACKLOG.md).

- **By day 30 — become truthful and buyable:** fix the public catalog and sign-in, clear the risk acknowledgment, prove purchase on an iPhone, ship the offline fix, record real costs.
- **By day 60 — learn from people:** simplify the set screen, improve first-week demonstrations, interview ten people, measure the first week, test one promise.
- **By day 90 — decide with evidence:** yearly plan and trial terms, platform scope, honest customer stories.

**Stop or slow:** new weekly programs, new equipment integrations and extra governance until G1-G3 close. Changing the weekly program rule is Jason's decision.

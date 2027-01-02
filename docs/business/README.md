# CGA business validation

A monthly review that tries to prove CGA wrong before the market does. It started with Issue #292. `CLAUDE.md` and the #285 charter still govern everything here.

| File | Purpose |
|---|---|
| `.claude/skills/business-validation/SKILL.md` | How an agent runs the review |
| `rubric.json`, `RUBRIC.md` | 100-point rubric and NO-GO rule |
| `financial-assumptions.json` | Verified inputs, unknowns and three scenarios |
| `panel-profiles.csv` | 100 synthetic profiles |
| `templates/ASSESSMENT_TEMPLATE.md` | Assessment template |
| `assessments/<YYYY-MM>/` | One folder per month |
| `ops/business-validation.mjs` | Model, panel, scoring, rendering and checks |

## Monthly run

No new schedule or automation. Run it with the first Monday Growth Agent packet of the month and reuse that packet's numbers. If GitHub shows no assessment for the month by the second Monday, note it on #292.

1. **Assign.** Comment on #292 with one named runner and a different auditor. Branch: `<agent>/issue-292-<YYYY-MM>`.
2. **Copy** last month's `scorecard.json`, `competitors.json` and `backlog.json` into `assessments/<YYYY-MM>/`, and the template as `ASSESSMENT.md`.
3. **Read what changed:** open issues, pull requests, latest deploy, live public pages.
4. **Refresh evidence.** Re-read every competitor price and date it. Re-score every criterion from evidence, not from last month's number.
5. **Replace guesses.** Move real data into decisions first. Change a panel rule only when a real conversation or cohort supports it, and say so.
6. **Test the product.** Run the emulation probe. Record any physical-iPhone check separately.
7. **Generate and check:**
   ```
   node ops/business-validation.mjs render <YYYY-MM>
   node ops/business-validation.mjs check <YYYY-MM>
   node --test test-harness/business-validation.test.mjs
   ```
8. **Open one pull request** with `Refs #292` and the four-line handoff. The auditor reviews the exact commit.
9. **After release,** comment on #292 with the score change, gate changes and the one decision Jason needs to make.

Only the newest assessment is checked against current model inputs. Older folders are a record; do not rewrite them.

## Rules

- **This repository is public.** Never commit actual members, revenue, bills, support messages or anything about a real person. Give Jason actual figures privately.
- Unknown stays unknown. A scenario is not a forecast, and the panel is not research.
- Do not open an issue for a backlog item until the linked issues are checked. Comment there if one already covers it.
- No spending, paid tools, production writes, billing changes or launches come from this review.

# Commercial readiness rubric

`rubric.json` is the source. Twenty criteria score 0 to 5, which makes 100 points.

| Category | Points | Criteria |
|---|---:|---|
| Product quality | 20 | Workout flow · exercise media · iPhone usability · identity |
| Customer value | 20 | Programs · personalization · proven outcomes · validated price |
| Competitive differentiation | 15 | Distinct · defensible · clear and truthful |
| Financial sustainability | 15 | Unit economics · known costs · observed revenue |
| Acquisition and retention | 10 | Path to trial · retention system |
| Operational readiness | 10 | Release control · support, legal and launch |
| Safety, privacy and reliability | 10 | Safety and privacy controls · reliability on real devices |

| Score | Evidence needed |
|---:|---|
| 0 | Absent, or no evidence at all |
| 1 | Designed or documented only |
| 2 | Partly built, with known material gaps |
| 3 | Built and passing repository tests or browser emulation |
| 4 | Verified on the live service, with no known material gap |
| 5 | Verified live and confirmed by real customers or physical devices |

When two levels seem to fit, use the lower one. Every score needs written evidence.

## Verdict

- **Any open critical gate in safety, security, billing or reliability is NO-GO, whatever the score.**
- With no open critical gate: 80 or more is GO, 65-79 is CONDITIONAL, below 65 is NO-GO.
- GO is a recommendation. It never authorizes a launch, billing change or spending; those stay with Jason.
- A gate closes only with the evidence written in its `clears` field. The person who fixed it cannot be the one who closes it.

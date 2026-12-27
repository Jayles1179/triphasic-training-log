# Verified Delivery Ledger

Sole writer: **Muse (COO)**. A row exists only when all four are true:
Claude PASS on the exact SHA, Freebuff merged and deployed, live production
check passed, PR link + SHA + deploy target filled in. An empty cell is not
done. Builders never mark their own row. LEDGERED is the only done.
Charter: `docs/governance/CHARTER.md`, tracking issue #285.

| Date | Item | PR | Audited SHA (Claude PASS) | Merge SHA | Deploy run | Live check | Status |
|---|---|---|---|---|---|---|---|
| 2026-12-27 | Suitcase hold + Supported single-leg calf raise integration (#111) | [#283](https://github.com/Jayles1179/triphasic-training-log/pull/283) | `ac1d879c6a5b56be3297e1ad31dd0a80f1736bbe` ([PASS](https://github.com/Jayles1179/triphasic-training-log/pull/283#issuecomment-8129870745)) | `e6051345886c3ed56a2cdde6a9547f85c2a9e0e1` | [52168080297](https://github.com/Jayles1179/triphasic-training-log/actions/runs/52168080297) success | [verified live](https://github.com/Jayles1179/triphasic-training-log/pull/283#issuecomment-8130169249), both hosts exact hashes | LEDGERED |
| 2026-12-27 | Security Shield patches 01+02: headers, security.txt, signin CSRF, register rate limit (#236) | [#284](https://github.com/Jayles1179/triphasic-training-log/pull/284) | `6b64d44d5edd15b01f43eb44152aff4e13367173` ([PASS](https://github.com/Jayles1179/triphasic-training-log/pull/284#issuecomment-8130631937)) | `56c1f470584f9df1ced864a3554cf3d8400d88cb` | [52172530086](https://github.com/Jayles1179/triphasic-training-log/actions/runs/52172530086) success | [verified live](https://github.com/Jayles1179/triphasic-training-log/pull/284#issuecomment-8130875142) | LEDGERED |

Items not in this table are not done, whatever chat or local claims said.
See tracking issue #285 for the reclassified IN PROGRESS list.

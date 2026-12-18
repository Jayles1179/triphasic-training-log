# Coach's accessory rotation — 2026-12-18

Jason asked for accessories to change through the program so it never goes stale. Every accessory now rotates **every two weeks**: weeks 1–2 the original, weeks 3–4 the first pick, weeks 5–6 the second, weeks 7–8 the third. Each new 8-week cycle starts one step further on (cycle 2 opens on the first pick, cycle 3 on the second, …). Every pick trains the same muscle or movement pattern with the same sets, reps and rest.

Never rotated: main lifts (squat, bench, deadlift and each template's anchor lifts), jumps and power work, benchmarks/tests, and conditioning days. A pick that needs gear the member has not ticked in Settings is skipped. A day already started keeps the exercise it was started with. Every pick is also a manual swap choice for that slot, with its own log history, PRs and pinned demo video.

Source: `cgaCoachRotations` in `production-source/web/cycles.js`. Test: `test-harness/coach-rotation.check.mjs`.

**Foundry (Essentials)** is unchanged by design: a beginner program of four movement patterns, where repeating the same lifts builds skill and steady progress. **Tempered (Conjugate)** already changes its accessories every week from its own pools; only its two fixed core slots (cable crunch, Pallof press) were added here.

## Forged (Triphasic)

| Slot | Weeks 1–2 (original) → 3–4 → 5–6 → 7–8 |
|---|---|
| `ham-curl` | original → Lying leg curl → Single-leg dumbbell Romanian deadlift → Nordic curl negatives |
| `incline-db` | original → Neutral-grip dumbbell bench press → Dumbbell floor press → Landmine press |
| `ring-row` | original → Seated cable row → Chest-supported dumbbell row → Inverted row |
| `plank` | original → Elevated side plank → Suitcase hold → Side plank with rotation |
| `calf` | original → Seated dumbbell calf raise → Supported single-leg calf raise → Bent-knee calf raise |
| `lunge` | original → Dumbbell split squat → Rear-foot-elevated split squat → Dumbbell lateral lunge |
| `db-rdl` | original → Kettlebell Romanian deadlift → Dumbbell kickstand Romanian deadlift → Cable pull-through |
| `rotation-reach` | original → Quadruped reach-through → Half-kneeling thoracic rotation → Bent-knee side plank reach-through |
| `step-up` | original → Dumbbell lateral step-up → Goblet reverse lunge → Dumbbell step-up |
| `press` | original → Seated dumbbell overhead press → Landmine press → Standing single-arm dumbbell press |
| `pulldown` | original → Pull-up → Neutral-grip pulldown → Chin-up |
| `sandbag` | original → DB farmer carry → Double dumbbell front-rack carry → Dumbbell suitcase carry |
| `rotation-chop` | original → Half-kneeling cable chop → Standing medicine-ball lift → Cable wood chop |

## Megan

| Slot | Weeks 1–2 (original) → 3–4 → 5–6 → 7–8 |
|---|---|
| `db-rdl` | original → Kettlebell Romanian deadlift → Single-leg dumbbell Romanian deadlift → Dumbbell kickstand Romanian deadlift |
| `db-bench` | original → Neutral-grip dumbbell bench press → Dumbbell floor press → Cable chest press |
| `hip-thrust` | original → Cable pull-through → Single-leg glute bridge → Frog pump |
| `plank` | original → Elevated side plank → Suitcase hold → Side plank with rotation |
| `cable-chop` | original → Half-kneeling cable lift → Cable wood chop → Standing medicine-ball chop |
| `dead-bug` | original → Stability-ball dead bug → Bird dog → Heel tap dead bug |
| `press` | original → Seated dumbbell overhead press → Landmine press → Half-kneeling single-arm DB press |
| `split-squat` | original → Dumbbell reverse lunge → Rear-foot-elevated split squat → Low dumbbell step-up |
| `pulldown` | original → Single-arm cable pulldown → Neutral-grip pulldown → Assisted pull-up |
| `cable-kickback` | original → Cable pull-through → Cable hip abduction → Single-leg glute bridge |
| `cable-rotation` | original → Half-kneeling cable rotation → Cable wood chop → Standing medicine-ball chop |
| `pallof` | original → Half-kneeling pallof press → Band Pallof press → Stability-ball rollout |
| `push-up` | original → Hand-release push-up → Decline push-up → Close-grip push-up |
| `lunge` | original → Dumbbell split squat → Dumbbell lateral lunge → Low dumbbell step-up |
| `cable-row` | original → Single-arm cable row → Chest-supported dumbbell row → Band row |
| `farmer` | original → Dumbbell suitcase carry → Double dumbbell front-rack carry → Goblet carry |
| `cable-lift` | original → Half-kneeling cable chop → Standing medicine-ball lift → Cable wood chop |
| `rotation-reach` | original → Quadruped reach-through → Half-kneeling thoracic rotation → Bent-knee side plank reach-through |
| `glute-bridge` | original → Single-leg glute bridge → Frog pump → Staggered glute bridge |
| `calf` | original → Bent-knee calf raise → Supported single-leg calf raise → Seated dumbbell calf raise |

## RPE Strength

| Slot | Weeks 1–2 (original) → 3–4 → 5–6 → 7–8 |
|---|---|
| `rpe-db-rdl` | original → Dumbbell kickstand Romanian deadlift → Single-leg dumbbell Romanian deadlift → Cable pull-through *(needs cables)* |
| `rpe-db-row` | original → Chest-supported dumbbell row → Seated cable row *(needs cables)* → Bent-over dumbbell row |
| `rpe-farmer` | original → Dumbbell suitcase carry → Double dumbbell front-rack carry → Goblet carry |
| `rpe-goblet-squat` | original → Double dumbbell front squat → Dumbbell box squat → Goblet reverse lunge |
| `rpe-push-up` | original → Hand-release push-up → Decline push-up → Close-grip push-up |
| `rpe-cable-row` | original → Single-arm cable row *(needs cables)* → One-arm dumbbell row → Band row *(needs bands)* |
| `rpe-glute-bridge` | original → Single-leg glute bridge → Frog pump → Staggered glute bridge |

## Athlete

| Slot | Weeks 1–2 (original) → 3–4 → 5–6 → 7–8 |
|---|---|
| `ath-db-rdl` | original → Dumbbell kickstand Romanian deadlift → Single-leg dumbbell Romanian deadlift → Cable pull-through *(needs cables)* |
| `ath-db-row` | original → Chest-supported dumbbell row → Bent-over dumbbell row → Seated cable row *(needs cables)* |
| `ath-pallof` | original → Half-kneeling cable Pallof press *(needs cables)* → Cable wood chop *(needs cables)* → Band Pallof press *(needs bands)* |

## Tempered (Conjugate)

| Slot | Weeks 1–2 (original) → 3–4 → 5–6 → 7–8 |
|---|---|
| `conj-cable-crunch` | original → Hanging knee raise *(needs pullUp)* → Band crunch *(needs bands)* → Stability-ball rollout *(needs stabilityBall)* |
| `conj-pallof` | original → Half-kneeling cable Pallof press *(needs cables)* → Band Pallof press *(needs bands)* → Cable wood chop *(needs cables)* |

## Functional Performance

| Slot | Weeks 1–2 (original) → 3–4 → 5–6 → 7–8 |
|---|---|
| `fp-side` | original → Elevated side plank → Side plank with staggered feet → Suitcase hold |
| `fp-carry` | original → Single-arm front rack carry → Suitcase march → Goblet carry |
| `fp-deadbug` | original → Bird dog → Heel tap dead bug → Stability-ball dead bug *(needs stabilityBall)* |

## Furnace

| Slot | Weeks 1–2 (original) → 3–4 → 5–6 → 7–8 |
|---|---|
| `fur-thruster` | original → Kettlebell thruster *(needs kettlebells)* → Dumbbell push press → Double dumbbell front squat |
| `fur-burpee` | original → Step-back push-up burpee → Walk-out burpee → Mountain climbers |
| `fur-kb-swing` | original → Dumbbell swing → Kettlebell high pull *(needs kettlebells)* → Dumbbell hang high pull |
| `fur-push-up` | original → Hand-release push-up → Plyo push-up → Decline push-up |
| `fur-dead-bug` | original → Bird dog → Lying knee tuck → Heel tap dead bug |

## ALLOY

| Slot | Weeks 1–2 (original) → 3–4 → 5–6 → 7–8 |
|---|---|
| `al-revlunge` | original → Dumbbell split squat → Dumbbell lateral lunge → Dumbbell step-up |
| `al-row` | original → Single-arm cable row *(needs cables)* → Bench-supported dumbbell row → Chest-supported dumbbell row |
| `al-pallof` | original → Half-kneeling cable Pallof press *(needs cables)* → Dead bug → Bird dog |
| `al-rfess` | original → Dumbbell split squat → Dumbbell reverse lunge → Dumbbell lateral lunge |

## IGNITION

| Slot | Weeks 1–2 (original) → 3–4 → 5–6 → 7–8 |
|---|---|
| `ig-row` | original → Chest-supported dumbbell row → Bench-supported dumbbell row → Band row *(needs bands)* |
| `ig-floor` | original → Dumbbell bench press → Neutral-grip dumbbell bench press → Incline push-up |
| `ig-lunge` | original → Dumbbell split squat → Dumbbell step-up → Supported reverse lunge |
| `ig-deadbug` | original → Heel tap dead bug → Bird dog → Supine alternating march |

## Time Under Tension

| Slot | Weeks 1–2 (original) → 3–4 → 5–6 → 7–8 |
|---|---|
| `tut-revlunge` | original → Dumbbell lateral lunge → Dumbbell step-up → Goblet reverse lunge |
| `tut-kneelpress` | original → Seated dumbbell overhead press → Standing one-arm dumbbell press → Landmine press |
| `tut-calf` | original → Bent-knee calf raise → Supported single-leg calf raise → Seated dumbbell calf raise |
| `tut-deadbug` | original → Heel tap dead bug → Bird dog → Stability-ball dead bug *(needs stabilityBall)* |
| `tut-hipthrust` | original → Single-leg glute bridge → Frog pump → Cable pull-through *(needs cables)* |
| `tut-pulldown` | original → Neutral-grip pulldown *(needs cables)* → Single-arm cable pulldown *(needs cables)* → Band-assisted pull-up *(needs pullUp)* |
| `tut-slider` | original → Stability-ball hamstring curl *(needs stabilityBall)* → Hamstring walkout → Nordic curl negatives |
| `tut-carry` | original → Dumbbell suitcase carry → Double dumbbell front-rack carry → Goblet carry |
| `tut-row` | original → Seated cable row *(needs cables)* → Bench-supported dumbbell row → Bent-over dumbbell row |
| `tut-latraise` | original → Cable lateral raise *(needs cables)* → Cable reverse fly *(needs cables)* → Chest-supported dumbbell reverse fly |
| `tut-pushdown` | original → Dumbbell floor extension → Band pushdown *(needs bands)* → Close-grip push-up |
| `tut-pallof` | original → Half-kneeling cable Pallof press *(needs cables)* → Band Pallof press *(needs bands)* → Dead bug |

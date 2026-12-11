# Foundry Strength — research rationale, 2026-12-10

Purpose: accessible entry/re-entry strength training for screened adults with limited time. This is not a maximum-strength or rehabilitation protocol.

## Evidence
- ACSM, Resistance Training Prescription for Muscle Function, Hypertrophy, and Physical Performance in Healthy Adults: An Overview of Reviews (2026), DOI 10.1249/MSS.0000000000003897. The overview supports regular resistance training and reports that failure is not necessary; greater loading and volume may optimize particular outcomes. The lower-dose Foundry Strength design prioritizes access, not optimal maximal strength.
- Minimal-dose resistance training review (2024), https://pubmed.ncbi.nlm.nih.gov/38509414/ . Low-dose approaches can provide benefit; evidence does not establish equivalence to higher-volume training.
- Iversen et al., No Time to Lift? Designing Time-Efficient Training Programs for Strength and Hypertrophy (2021), DOI 10.1007/s40279-021-01490-1. Supports prioritizing multi-joint lower-body, pushing and pulling movements. Foundry Strength uses available supported unilateral variations; this exact program has not been tested.
- No directly applicable study published December 3–10 was identified in the limited search; established evidence was used instead.

## Implementation
Eight weeks; two nonconsecutive full-body sessions and optional third when recovered; optional easy conditioning. Four movements, one or two sets, 6–10 reps according to readiness and week; 60–90 seconds rest or up to two minutes. RPE caps 5/6/7 (low/mid/high), lower during weeks 4 and 8. Low readiness uses bodyweight exercises. No failure, intervals or jumps. Hold/reduce suggestions; manual smallest available load increase only after two comfortable sessions. Existing screening and entitlement rules remain unchanged.

Evidence confidence: high for general resistance-training benefit, moderate for the accessibility rationale of low-dose programming, low for the exact readiness thresholds and eight-week schedule, which are conservative product design decisions rather than experimentally validated prescriptions.

Release gates: full existing PR and production tests, existing exercise-media coverage expanded to this program, public and member routing, and live production verification.

## Exercise demo review, 2026-12-11

Reviewed the rendered frames for all 36 movement names used across Foundry Strength's readiness tiers, substitutions and conditioning choices. Compared each sequence with the program's setup, equipment, support, range and movement cues.

| Movements | Observed in the final frames | Result |
| --- | --- | --- |
| Supported split squat, Supported reverse lunge, Supported low step-up, Shallow supported split squat | Hand contacts the rail throughout. The split squat keeps the stance fixed, the lunge shows the backward step, the step-up uses a low platform, and the shallow squat shows a smaller dip. | Corrected and re-reviewed |
| Single-leg glute bridge, Staggered glute bridge, Single-leg bridge, shorter range, Supported hip extension | The bridge photo shows one planted foot. The staggered demo keeps both feet down at different distances. The short bridge keeps one knee raised from start to finish. The extension shows both hands contacting the rail as the free leg reaches back. | Photo retained. Three illustrations corrected and re-reviewed. |
| Incline push-up, Wall push-up, High-incline push-up, Counter push-up | The incline photos are labeled for the actual lowered and extended positions. Both hands contact the wall in the wall demo. The fixed high support and waist-height counter are distinct. | Wall demo retained. Labels and two illustrations corrected and re-reviewed. |
| Prone W raise, Prone T raise, Prone Y raise, Standing scapular retraction | Overhead views distinguish the three arm shapes and mark the arms that lift. The standing sequence moves the shoulder blades with the elbows straight. | Corrected and re-reviewed |
| Dumbbell split squat, Dumbbell reverse lunge, Low dumbbell step-up, Dumbbell kickstand Romanian deadlift | Both split-squat weights are visible and the stance stays fixed. The lunge photos show the step back. Foundry uses an exact low-platform illustration for the step-up. The kickstand hinge shows the rear toes close behind the working foot. | Lunge photo retained. Three illustrations corrected and re-reviewed. |
| Dumbbell kickstand RDL, shorter range, Supported single-leg dumbbell RDL, Dumbbell bench press, Dumbbell floor press | The short hinge stays higher. The supported hinge shows one weight and the other hand contacting a rail. The press photos show the specified bench or floor surface, with floor-press captions matching the arm positions. | Bench photo retained. Two illustrations and floor-press captions corrected and re-reviewed. |
| Neutral-grip dumbbell bench press, One-arm dumbbell row, Bench-supported dumbbell row, Single-arm cable row | The neutral press shows two weights moving above the bench. The row photos show stable bench support or a seated single-handle cable setup. The incline bench illustration shows chest support with a single weight. | Two row photos retained. Two illustrations corrected and re-reviewed. |
| Prone single-arm W raise, Easy walk, Steady brisk walk, Easy spin | The overhead W sequence marks only the bent arm. The walks show alternating strides. The bike shows a stationary frame, saddle, and alternating feet on opposite pedals. | Walks retained. Two illustrations corrected and re-reviewed. |
| Steady bike, Easy row, Steady row, Recovery walk | The bike shows opposed pedal positions. Both row sequences show the seat under the hips, feet against the plates, then catch, leg drive, finish and hands-away recovery. The recovery walk uses the same walking movement at lower effort. | Walk retained. Three illustrations corrected and re-reviewed. |

The reviewed Git blobs were `493e19d5ede3e9ab04feea48f70adb22b2bb8ef8` for the local illustrations, `a0b2286fd9dbbeaf9cb8bd51f7835de05c021691` for the photo mappings, `6395564aef5f1bc08d3d996173af30ff64ec4b19` for workout rendering, and `80caf97cf8047de87313fe29f193bd471c3abe34` for the Foundry prescriptions. The photos were downloaded and inspected alongside the rendered illustrations. Existing programs retain the shared step-up photo.

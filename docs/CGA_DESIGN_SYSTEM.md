# CGA Athletics visual standard — v1 (candidate)

Status: existing design standard; v6 palette below supersedes the older orange palette. Deploy only after the existing exact-commit test and production gate.

## Source audit (2026-12-16)
- Public gateway in production-source/worker/index.mjs: eight program descriptions, embedded original CGA logo, system font, one member PIN sign-in link. Previously, member access followed the long program catalog. Preserve the logo, all descriptions, one link, apex/app separation and no public signup.
- Training markup in production-source/web/index.html and app.js: progress hero, tabs, week/day selectors, dynamic session screens, set logging, timer, readiness, swaps, progress and trainer. CSS has accumulated overlapping layout rules and different panel treatments. Unify visual tokens without rewriting any app logic.
- Live visual capture was unavailable; these are source-based concepts with illustrative values, not authenticated production screenshots. The Figma homepage concept uses a text wordmark pending import of the original logo; the code retains the embedded logo.

## Permanent visual rules (once approved)
Use native system-ui/-apple-system/sans-serif (no remote font or paid asset). In Figma, Inter is the editable representation, not a new production dependency.
- Ground #0C1828; surface #14263B; raised #1E344B; border #45607A.
- Text #F5F7FA; secondary #B8CADB; action #65B8F4; interactive accent #7CC4FF with dark #0B1A2B text; Coach #B7A9FF; success #A3DFB8; danger #FF998A. Keep original logo pixels unchanged.
- Spacing scale 4,8,12,16,20,24,32,40,48px. Radius 8/12/16px. Use one main action per view; use borders and spacing, not excess gradients, badges or shadows.
- Type roles: display 38px, title 27px, heading 20px, body 15px or larger when appropriate, label 12px, button 15px. Never shrink text to fix layout.
- Touch targets >=44px where practical; use text in addition to color, focus-visible, accessible names, safe-area and keyboard support; respect reduced motion. Verify at widths 320/375/390/430/768/1440 with large text and keyboard.
- Reuse components: primary/secondary buttons, ready/completed/review labels, exercise and set cards, input fields, navigation, timer, progress. No copying third-party branding, illustrations, videos or designs. Only owned or permissioned content; keep existing pinned exercise demo behavior.
- No change to routes, auth/PIN, D1, subscriptions, training logic, readiness/scoring or safety caps, saved progress, timers, reset, exercise IDs, or video bindings in visual-only changes.

## Candidate implementation
Gateway: retain original logo, all eight program cards, existing descriptions and member route; relocate existing member entry before catalog; reduce logo footprint and improve visual hierarchy. App: token and selected CSS presentation overrides only, preserve all DOM and behavior. Figma concepts show additional proposed refinements (not all implemented): public gateway, member dashboard, active workout, exercise swaps, readiness.

## Acceptance gate
Run existing build and full harness on exact branch head, including journal smoke and exercise-videos checks. Review desktop and mobile renders (including authenticated fixture, active set, FURNACE, look-back, reset, pause, video popup, readiness and safety state). Compare against baseline, check no horizontal overflow or focus traps, validate contrast and large text, inspect navigation and keyboard/timer. Do not weaken gates or bypass deployment restrictions. Follow CLAUDE.md: merge only after passing tests; deploy only via authorized existing pipeline; verify live assets and authenticated behavior before calling complete. No new services or costs.

## All-template coverage (v1.1)
The shared shell and stylesheet serve Forged, Tone, Readiness, Athlete, FURNACE, Tempered, Functional Performance, Foundry Strength and ALLOY, including the owner's isolated control-room previews. Tone intentionally retains its established light palette; all templates share typography, spacing and component geometry. FURNACE retains its circuit timer and state styling. The standalone Custom Training library/builder uses matching visual tokens and mobile spacing. The control-room test checks shared stylesheet and correct program module for all nine previews. No training logic, exercise prescriptions, stored records or safety rules are modified.

## Approved compact branding (v1.2)
Use the exact existing CGA artwork, not an AI-generated substitute. In the normal shared shell, it replaces the existing small header mark; in active workouts (including circuits) the logo appears as a low-opacity 62px decorative watermark in the existing header, with no additional layout space or interaction. Use the compact CGA Athletics wordmark in the existing header, stronger exercise hierarchy, full-width primary set control and clearer rest-time numerals. Retain Tone's light theme and all existing exercise-video links, timer, reset, finish, review and logging behavior. The mockup is a visual reference, not a literal replacement for working UI. The regression suite verifies logo identity and the active header without weakening existing checks.


## Guided / Compact workout hierarchy (v2 — owner approved December 17, 2026)
Design for the beginner; engineer for the athlete. Less on the screen, more within reach.
Reference patterns only: Hevy and Strong (efficient logging), Fitbod (exercise-specific education and recommendations), Nike Training Club (guided training), Apple Fitness+ (focus and accessible controls). All layout, assets and styling remain original CGA; no competitor code, artwork or trademarks copied into the app.

- Guided is the default. Compact is a reversible device-local presentation preference, never a separate program or training-intensity tier.
- Pre-start: session title, purpose, Start, Personal Trainer, display preference, warm-up and concise exercise overview. Review all sets reveals the full logging surface before start. Logging instructions and load rationale open on request.
- Active: the existing focus controller presents the current set, progress, next movement, plan/review, timer and a prominent trainer link. Completed sets remain editable through Whole workout / Fix. Use existing exercise-specific in-app video links, including the explicit Watch how control on the active card.
- Ask "How hard did that feel?" in Guided, retain numeric RPE and optionality. Compact shows RPE and denser fields. Switching views must preserve the same active set, entries, timers, prescription, safety caps and all saved data.
- Load rationale belongs to the matching exercise, including paired and contrast sets. Do not show a squat load recommendation during unrelated jump practice. Required technique, safety, pain, readiness and fatigue warnings must remain visible in context, not removed as clutter.
- Keep original branding and Tone's established theme, avoid redundant borders, large decorative elements and duplicate exercise headings. Glacier blue is for actions and lavender is for coaching; state is conveyed with text as well as color (v6 supersedes the earlier orange palette).
- FURNACE retains its clock and circuit mechanics; shared trainer and display controls follow the same design system without altering the circuit.
- Acceptance: existing full test suite on exact head; validate all member programs and custom themes, pre-start and pause, resume, review/edit, demo and terminology controls, effort fields, trainer, load advice, tempo and circuit controls, safety warnings and rest timers. Review actual browser layout at 320/375/390/430 CSS pixels with large text and keyboard. Deploy only by the existing authorized pipeline; verify live assets and authenticated behaviors before closing #57.

## CGA Pulse consolidation (v3 — owner authorized December 17, 2026)
CGA ATHLETICS is the master brand. CGA PULSE is the unified intelligent
coaching and adaptive training experience, including the eight-week tempo
block formerly branded separately as Time Under Tension (internal program
id `tut`, entitlements, history and journal fields unchanged; no customer
data deleted; no truncated "TIME UNDER" branding anywhere customer-facing).
Tempo Line, tempo prescriptions, repetition tracking, vibration cues and
accumulated time-under-tension remain, and tempo tools render on any
template whose sets prescribe a tempo.

- Tokens: background #0A0C0F, primary surface #12161C, elevated #181E27,
  primary accent #FF5A1F, readiness #22C55E, fatigue #F59E0B,
  adaptation #38BDF8. Template-specific themes (incl. Tone light) preserved.
- Personal Trainer navigation text is removed. A floating orange chat
  bubble (~56x56 CSS px, chat icon + PT) opens CGA Pulse from every
  template without obstructing workout controls or losing workout state.
- Universal exercise card (every template, shared renderer): exercise
  name, sets/reps/rest, embedded exercise-specific demo with inline
  playback, expandable technique/education, current set number, compact
  Weight/Reps/RPE (appropriate fields for bodyweight/timed/distance),
  "How hard did that feel?" guidance, prominent COMPLETE SET, next
  exercise/set, vertical progress tracker in focus mode. Completed sets
  collapse to a summary with review/edit. No nested scrolling.
- Control Room reproduces the customer experience with temporary
  interactions only: preview journal/readiness/Pulse feedback/achievements
  never persist to production records or device storage; refresh clears
  preview-scoped state. Apple Health hand-off is disabled in preview.
- Acceptance: test every template, verify demo-exercise match, customer
  data accessible, mobile 320/375/390/430, exact-commit tests, merge and
  deploy via existing pipeline, inspect authenticated production and
  Control Room, capture production screenshots. Tests/merge/deploy alone
  are not completion.

## Elegant workout card (v4 — Jason, December 17, 2026 9:30 PM ET)
Three-dimensional elegance: layered ground/surface/elevated (#0A0C0F/#12161C/#181E27), gradients, soft shadows, 22px card radius, generous spacing — never congested or pushed together. Progress rail in a reserved gutter, never clipping text. One exercise title; card carries set context. Large full-width CGA demo area (no third-party thumbnails/logos/watermarks in CGA UI; trademark sweep 9:31 PM ET, branded demos removed to CGA placeholders). Elegant Weight/Reps/RPE three-box row, BW for bodyweight. Timer dock and PT bubble never cover COMPLETE SET.

## Guided education and contextual coaching (v5 — December 18, 2026)
- Three reversible display levels: Learn (movement instruction and on-demand assistance), Guided (default, plain language), Compact (experienced logging). Device-local presentation only; never a training tier. No automatic level advancement or altered prescriptions.
- Current set: a compact direct demonstration affordance expands the exact pinned inline player. Explicit provenance distinguishes original CGA video from external video; never claim external clips are original or fully cleared. Continue per-exercise visual clearance under the exercise visual standard.
- Each active set includes collapsed Ask CGA Coach help. Weight guidance reads the existing rendered plan (including fatigue adjustments), not an independently invented load. Movement help opens the exact video and existing technique details. Time, recovery, equipment and pain requests open the existing Coach with the current movement and relevant check-in context preselected; nothing is applied or persisted until the existing controls are used. Pain always returns stop guidance, never a swap suggestion.
- Coach quick choices use the existing trainerPlan engine, current program, goals and recent journal, with the full check-in and program switch retained. Preserve current set, saved journal, timer, control-room isolation, safety, entitlements and exercise keys. FURNACE retains its clock and circuit mechanics with the same Coach.
- Acceptance: regression check exercises mode changes, exact demo, informational weight help, pain STOP and unsaved quick guidance, return to same set. Deploy only the existing test-gated pipeline and verify exact assets plus authenticated live smoke. This release does not clear the remaining third-party demo licenses.

## CGA independent visual identity (v6 — Dec 18, 2026)
Jason identified visual proximity to SHRED's orange-on-black styling. CGA uses a visibly navy rather than black canvas and neutral, original component geometry: #0C1828 ground, #14263B surface, #1E344B raised, #45607A line; #F5F7FA and #B8CADB text; #65B8F4 solid action, #7CC4FF interactive accent, #0B1A2B action text. #B7A9FF Coach, #2C2F50 Coach surface, #897AC9 Coach line. Use a low-key shadow; avoid orange gradients, neon orange buttons, or branded competitor references. Keep the actual CGA logo and original exercise art unchanged. Preserve Tone's light/purple design. Semantic training feedback is invariant: RPE green #22C55E, yellow #FACC15, red #F87171; readiness green #22C55E, fatigue amber #F59E0B, adaptation #38BDF8, danger #FF998A. Colors never judge a set or replace a text status. Shared app, member sign-in, program picker/finder, public gateway, membership pages and custom tool share the palette. Validate solid button/text contrast, body/secondary and Coach text contrast, exact asset and shell versions, and original logo identity. Existing layout, program, journal, auth, billing and safety remain unchanged. Older orange tokens and screenshot descriptions in v1-v5 are historical.

# Modal and navigation acceptance standard (#255)
 
Every CGA feature that overlays, replaces, or temporarily obscures the normal workout needs an explicit safe exit. An issue, screenshot, green build, and synthetic viewport do not independently prove an iPhone layout or production behavior. Keep the parent issue open until exact-head audit, protected deployment, and actual production verification.

## Shared contract

- Use a native dialog for an actual modal when practical. Use one named modal root and content scroll owner. Do not implement a new trapping overlay merely to display an informational note. Keep the close control visible from first paint and while scrolling; label it for assistive technology, use a minimum 44 × 44 CSS-pixel target, and make its hit area unobscured. "Back to workout" is an appropriate explicit exit for draft session notes; it must remain visible.
- Bound the overlay by the visual viewport (`100dvh` with a `100vh` fallback), include all four safe-area insets, avoid external document overflow, and allow content to scroll independently. On short landscape screens, large text, keyboard appearance, initial launch, and after long content scrolling, close and primary action must be reachable. Sticky headers may not hide focused controls. Use existing theme tokens; check contrast in dark and light modes. Keep the workout/timer dock and coach from covering modal controls.
- Close, Escape/native cancel, and supported Back navigation must return to the invoking workout/route or other safe state. Restore focus to the invoker, or a sensible safe route control if rerender removed it. Trap focus only within actual modal interactions, release it after close, avoid duplicating event listeners, and prevent an unrelated backdrop tap from submitting anything. For a required safety gate, cancel returns to the non-started workout, sign-in, or enrollment state: no bypass, auto-start, clearance, or implicit acknowledgment.
- Dismissal is not confirmation: do not save a new set/record, finish or restart a workout, alter draft values, change the active slot, start an exercise, modify a running timer, or send a survey. If a focused activity intentionally pauses on exit (Tempo/PRIME), preserve its own elapsed time and resume state; do not pause/modify the main workout on unrelated informational dismissal. Closing microphone review aborts recognition; closing a demo stops that demo. Closing feedback during a request must not issue another send.
- Reuse existing component and tests; no extra services, paid APIs, data retention, or customer metrics. Privacy and existing deployment/independent-audit guard are unchanged.

## Inventory and evidence boundary (main e7e5f10c, Dec 24)

All ordinary workout templates share app.js renderSession, pre-flight, info-tip, exercise demo and finish/summary. The 12 actual active modules include Triphasic, Tone (Megan), RPE (Train by Feel), Athlete, Cobalt, Alloy, Conjugate, Essentials, Functional, Furnace, Ignition, and TUT (Pulse). The standalone Custom Training library/editor has its own native dialog and navigation.

| Surface | Current route and close | Findings/requirements |
|---|---|---|
| RPE/other info tips | Shared inline note; opener toggles | No close in the note; scrolling moves away from the opener. Require in-surface exit, keyboard/focus restoration, record/clock invariance across templates. |
| Demos/photos/technique | Native demo-player + inline expandable technique | Native close/cancel stops demo and focuses trigger; old clipping on short screens addressed by shared scroll/size CSS. Existing video/integration/media review stays with media lane. |
| Pre-flight/readiness | Native bottom sheet + detailed controls | X/cancel returns without starting. Header must remain reachable when detailed safety form is open; never turn cancel into Skip or Start. |
| Screening/onboarding/program chooser/profile/settings | Normal page/forms or details; no additional modal root in current code | Preserve route exit and mandatory screening. Verify settings disclosure fold and program routing without creating a second enrollment flow. |
| Voice review | Native dialog; previous Cancel was footer only | Top labeled close, persistent header, abort/idempotent disposal, focus restore. Confirm still required to write a set. |
| Coach/info help/alternatives | Expandable card / mobile fixed coach sheet | Coach close, outside click and normal route are existing paths; retain while verifying viewport, focus and keyboard; no auto-start. |
| Tempo Line full-screen | Separate focus overlay, Exit intentionally pauses tempo | Preserve own elapsed TUT and return to parent set; never finish workout. |
| Session notes/summary | Full-screen screen; Back to workout / summary X | Sticky/viewport-safe exit, no footer overlap; Back preserves notes and sets. Review #169 prior completion tests before modifying shared host. |
| One-tap/written feedback | Finished summary; explicit dismiss and native-like custom dialog | X/backdrop/Escape and focus restoration exist. Bound safe areas and scroll; keep optional, no duplicate send or completed-workout mutation. |
| Custom Training | Separate library/editor/execution, native dialog | Sticky header Close and safe-area scroll. Existing native close callback releases demo URLs and clears active detail, not workout progress. |
| PWA update banner | #122/#235 separate deferral lane | Never refresh across a live workout/draft; no competing banner rewrite here. |
| PRIME #253 | Disabled staged native dialog; separate primer timer | Recheck contract against exact integrated candidate; no gate activation without reviewed catalog and guarded audit. |
| REACT #252 | Disabled staged guided timer/cues | Recheck exit/cancel safe stop and independent timer when integrated; no current production surface. |
| PIVOT | Not found in current main | No claim of implementation; use this contract if approved and built later. |

## Regression gate

Before the protected merge, run deterministic tests for actual surface close/cancel transitions, focus, and unchanged synthetic journal/timer. Exercise every template using the shared shell and standalone routes, then real browser geometry at 320×568, 390×844, 430×932, short landscape and desktop; use zoom/large text and keyboard-open where supported, both themes. Confirm close/primary button bounds and hit-testing after scroll, no clipped or covered controls, no horizontal scrolling, and no background interaction while modal is active. A geometry test that is skipped because a browser executable is unavailable must remain explicitly unverified, not PASS. Complete actual iPhone/PWA and production smoke under existing release gates.

## Combined release verification

Use one navigation builder and one isolated candidate. Keep the exact current media provenance and any safety holds intact, including a held visual's authorized cue and pin. Media dismissal stops mounted playback, restores the actual visible invoking control (or matching recreated set), and never selects another set or steals Escape from a different open dialog. Settings and Coach have explicit X/Close, keyboard dismissal and invoker focus; a nested native/feedback modal owns its interactions. A journal-driven remount must dispose a stale child before a recreated Pre-Flight parent enters the top layer, preserving draft/detail/scroll and restoring focus. Test actual authored Tempered explanation buttons after the bounded prescription-detail sanitizer is integrated; no arbitrary markup. Re-run impacted existing tests on the exact combined branch after any shared app/media release changes. Preserve the independent audit, one guarded PR and serialized deployment; no claim of an actual iPhone check from a synthetic browser.

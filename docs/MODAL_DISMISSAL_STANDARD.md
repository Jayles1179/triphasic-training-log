# CGA Athletics — Modal & Dismissal Standard

Status: proposed permanent development standard for all CGA Athletics programs,
workout templates and interfaces (Issue #255). This document records the
system-wide audit, the shared implementation, and the acceptance rules that
apply to every current and future feature, including PRIME (#253), REACT (#252),
PIVOT and any new program or panel. Adoption into governed instruction files
(`CLAUDE.md`, `QUEUE.md`, `docs/governance/**`, `docs/handoffs/**`, `.github/**`)
must go through the existing governance process; this document does not edit
those paths or weaken any guard.

## 1. Why this exists

Members use CGA Athletics mid-workout, often on an iPhone with sweaty hands and
limited reach. Informational overlays that scroll away from their close control,
clip their buttons, ignore safe areas, or re-render the workout can cause a
navigation dead end or lose the set, weight, RPE or rest timer the member was
entering. Dismissal is a core interaction, not a per-template detail.

## 2. Mandatory requirements

Every modal, dialog, sheet, overlay, pop-up, shadow box, completion screen and
deterministic safety panel must satisfy all of the following.

1. **Persistent, clearly visible X close button.** A 44×44px minimum close
   control (`data-cga-modal-close`, class `cga-modal-x`) sits in a header that
   never scrolls or leaves the viewport. It has an explicit `aria-label`
   ("Close …") and stays above the content layer.
2. **Independently scrollable content.** The header and footer stay fixed in
   the dialog's flex column (`flex:0 0 auto`); only the body scrolls
   (`flex:1 1 auto; min-height:0; overflow-y:auto; overscroll-behavior:contain;
   -webkit-overflow-scrolling:touch`). The page behind is locked with
   `body.cga-modal-open` and its scroll position is saved and restored exactly.
3. **Accessible dismissal controls.** All of these must dismiss the dialog:
   the header X, the footer primary dismiss ("Got it", Cancel, Close, or the
   screen's explicit safety exit), Escape (native `cancel`), and a backdrop
   tap. Focus is trapped inside the dialog while open (Tab / Shift+Tab loop),
   moves into the dialog on open, and returns to the trigger on dismiss or
   close. Focus styles stay visible in both themes. Background content is inert
   by use of the native `<dialog>` top layer (`showModal()`); the existing
   feedback `div[role=dialog]` keeps its own focus trap and backdrop, and the
   standalone custom-training page uses native dialog containment with the
   shared CSS shell.
   *Swipe down (Issue #295)* is an extra way to close, never the only one. It
   applies to information panels, Workout settings, the exercise demo and the
   Coach sheet, starts from the header or from content already scrolled to the
   top, springs back below the threshold, and can be caught mid-movement.
   Panels that hold a safety decision or unsaved input (Pre-Flight, voice
   review, feedback) do not swipe away. *Back* closes the top panel first.
4. **Proper iPhone safe-area spacing.** Dialogs, headers, bodies and fixed
   footers include `env(safe-area-inset-top)`, `env(safe-area-inset-bottom)`,
   `env(safe-area-inset-left)` and `env(safe-area-inset-right)`. Phone layout
   (`max-width:600px`) is a full-width bottom sheet that cannot exceed
   `100dvh`; buttons are never clipped and keep ≥44px targets (primary
   footer actions are at least 48px in the shared shell; existing feedback
   Send/Cancel actions stay 52px).
5. **No clipped or inaccessible buttons.** Use responsive width limits,
   `min-width:0` on shrinkable grid/flex children, safe-area padding, and
   `100dvh` max heights. Test at 390×844 (iPhone 13/14 reference), 320px
   narrow phone, 768px tablet and desktop widths, with both the dark theme and
   the light theme (`html[data-program="megan"]`), using shared CSS variables
   (`--panel`, `--ink`, `--muted`, `--line`) instead of hard-coded colors.
6. **No navigation dead ends.** Every dialog has at least one visible dismissal
   path. Safety gates (Pre-Flight readiness, screening warning) may block
   starting a workout, but their exit must return to a safe, usable state, never
   a blank or locked screen. A dialog never opens another trapped layer without
   its own dismissal path.
7. **Preserve workout progress and state on dismissal.** Informational
   dialogs are mounted in `document.body` (never inside the phone takeover's
   hidden `#view` siblings). Opening or closing a
   panel must not call `render()`, reset the workout view, clear logged sets,
   change loaded weights/reps/RPE, stop or reset the rest timer, or move the
   member's scroll position. Prefer mounting the dialog outside the rendered
   view (`document.body` or `#view` with explicit cleanup) and restore the saved
   scroll offset. If a genuine re-render is unavoidable, save and restore all of
   the above before dismissing.
8. **One shared implementation.** Use the component in `production-source/web/app.js`:
   `cgaModalSetup(dialog, options)`, `cgaModalOpen(dialog, options)`,
   `cgaModalClose(dialog, options)`, `cgaModalRequestDismiss(dialog)`, plus the
   shared markup/CSS classes in `production-source/web/style.css` (`.cga-modal`,
   `.cga-modal-shell`, `.cga-modal-head`, `.cga-modal-x`, `.cga-modal-body`,
   `.cga-modal-foot`). Standalone pages that do not load `app.js` must copy the
   same CSS contract (currently `custom-training.html`). New features must not
   hand-roll a second overlay unless they wrap the shared contract.
9. **Automated coverage.** Every new or changed modal extends
   `test-harness/modal-dismissal.check.mjs` (static shell contract and runtime
   dismissal/state preservation) and relevant feature suites, and is listed in
   the inventory below before merge. Any feature that resets or re-renders the
   view must close its dialog through the shared component first, and the
   component must self-heal: a re-render or scroll unlock prunes disconnected
   dialogs from the open set and releases the body lock when none remain.

## 3. Shared contract (implementation reference)

- Component: `cgaModalState`, `cgaModalSetup`, `cgaModalOpen`, `cgaModalClose`,
  `cgaModalRequestDismiss`, `cgaModalFocusable`, scroll lock helpers (including
  `cgaModalPruneOpen()` for detached dialogs) in `production-source/web/app.js`.
- CSS: `production-source/web/style.css` — `.cga-modal` sizing/safe areas,
  `.cga-modal-head`, `.cga-modal-x`, `.cga-modal-body`, `.cga-modal-foot`,
  `.cga-modal-gotit`, phone bottom-sheet media query, and per-screen overrides
  (pre-flight, demo player, voice review, coach sheet, end notes/summary,
  feedback dialog).
- Standard markup:
  ```html
  <dialog class="… cga-modal" id="…" aria-modal="true" aria-labelledby="…">
    <div class="cga-modal-shell">
      <header class="cga-modal-head">
        <h2 id="…">Title</h2>
        <button type="button" class="cga-modal-x" data-cga-modal-close aria-label="Close …">✕</button>
      </header>
      <div class="cga-modal-body">…independently scrollable content…</div>
      <footer class="cga-modal-foot">
        <button type="button" class="button primary cga-modal-gotit" data-cga-modal-close>Got it</button>
      </footer>
    </div>
  </dialog>
  ```
- Safety gates that block starting a workout render their own Start/Skip/Cancel
  actions in `.cga-modal-foot` and use `onDismiss` to return to the pre-start
  view; they must keep that explicit exit and never rely only on the backdrop.

## 4. Inventory of audited interfaces

Legend: **Shared** = uses the shared modal component; **Native** = existing
control is an accessible disclosure/control and is not a modal; **Future** =
not implemented on `main`; standard applies when built.

| Interface / program | Where | Audit result |
| --- | --- | --- |
| RPE information panels (`data-info-tip="rpe"`, RPE scale rows) | `app.js` `cgaOpenInfoTip` / `#cga-info-modal` | **Shared.** Fixed header + X, scrollable `.rpe-row` scale, fixed Got it footer, safe areas, scroll/focus return, no `render()`. Covers every program/template that renders RPE tips (triphasic, RPE, FURNACE, Tempered/conjugate, Functional, Foundry/essentials, ALLOY, IGNITION, COBALT, PULSE/`tut`, custom training). |
| Readiness band / intensity explainers (`data-info-tip="band"`, conjugate ME/DE/etc. explainers) | `app.js` info tip handler | **Shared.** Same `#cga-info-modal` shell; verified band and conjugate Max Effort explainers render verbatim text inside the scroll body. |
| Workout help / RPE guide buttons | `app.js` `data-info-tip` handlers | **Shared.** All `data-info-tip` triggers toggle the same dialog; `aria-expanded` is updated and restored. |
| Exercise demonstration pop-up player | `exercise-videos.js` `#demo-player` | **Shared.** Converted to `<dialog class="demo-player cga-modal">` with fixed `.demo-player-head` X (`data-demo-close`), scrollable `.demo-player-body`, fixed Got it footer, media stop on close, focus return. Covers all templates with pinned demos. |
| Inline exercise instructions/demos | `exercise-videos.js` inline detail rows / `details` disclosures | **Native.** Existing inline disclosure stays openable/closable in place; does not trap navigation and requires no modal dismissal. |
| Pre-Flight readiness gate | `app.js` `#cga-preflight` | **Shared.** Fixed head + X/cancel, scrollable `.cga-preflight-body` (details and safety copy), fixed footer Start/Skip. Cancel returns to the pre-start screen; `onDismiss` closes safely. |
| Workout completion — session notes | `app.js` `.cga-end-notes` | **Shared screen.** Full-screen fixed layout with fixed header/X (`.cga-end-close[data-cga-end-back]`), only `.cga-end-scroll` scrolls, sticky Finish actions reserve safe-area space; Back returns to the workout with notes preserved. |
| Workout completion — summary | `app.js` `.cga-end-summary` | **Shared screen.** Fixed header and 52px X (`aria-label="Close summary and return to programs"`), `.cga-end-scroll` body, feedback prompt inside the scroll body, fixed safe-area layout. Escape closes only the feedback dialog when it is open; otherwise it closes the summary. |
| Feedback / review dialog | `app.js` `.cga-fb-modal` / `style.css` | **Existing dialog hardened.** Dimmed backdrop, fixed `.cga-fb-dialog-head` with X, scrollable `.cga-fb-dialog-body`, fixed `.cga-fb-actions` Cancel/Send with safe-area bottom; X/Cancel/Escape/backdrop close and restore focus; comment text preserved on failure. Escape closes only the feedback dialog, keeps the typed draft and never dismisses the workout summary underneath; the summary Escape handler ignores an open feedback dialog or shared modal. |
| Voice set review dialog | `voice-set.js` `.cga-voice-review` | **Shared.** `<dialog class="cga-voice-review cga-modal">` with fixed head/X (`data-voice-close`), scrollable body, fixed Cancel/Confirm footer; dismissal leaves journal unchanged. |
| Contextual CGA Coach sheet | `app.js` `details.cga-set-coach` | **Shared.** X button (`.cga-coach-x[data-cga-coach-close]`) sits outside `.cga-coach-body` in the pinned header; body scrolls independently with a viewport-safe max height. X and Escape close the sheet and return focus to the visible Coach button (`.cga-workout-coach`, with the floating bubble as fallback). |
| Custom training detail / editor | `custom-training.js`, `custom-training.html` | **Shared contract (inline CSS copy).** Detail uses shared shell/head/X/body/footer with Got it; editor uses shared shell with save footer; safe-area safe. |
| Workout settings (gear) | `app.js` `#cga-settings-modal` | **Shared.** Gear opens a `<dialog class="cga-modal cga-settings-dialog">` with a persistent visible 44px header X, sticky header, independently scrollable `.cga-modal-body.cga-settings-menu`, fixed Close settings footer, and safe-area padding. X, Close settings, Escape (native `cancel`) and backdrop dismiss it and return focus to the gear. Reset workout closes the dialog through the component before the reset re-renders, releases the body scroll lock, clears a running rest, returns the dock to idle and focuses the visible Start workout control; a re-render under any open modal also prunes detached dialogs and releases the lock. Geometry covered at 320×568 and 844×390; real-app scroll-lock/reset regression covered by `test-harness/settings-reset-scroll.test.mjs` in Chromium and `test-harness/restart-swap.check.mjs`. |
| Finish menu, lookback, "Back to my set" | `app.js` workout bar menus and lookback view | **Native.** Inline controls with explicit close/return controls; no overlay trap, no dead end. Reviewed with the shared test suites. |
| Tempo / focus workout overlay | `app.js` `.tb-focus` | **Native.** Full-screen focus mode keeps its visible **Exit** control and top/bottom safe-area padding; it is a workout mode, not an informational modal, and has no dead end. |
| During-workout info bar / shadow boxes / banners | `app.js` `cga-info-bar` and session banners | **Native.** Non-blocking inline status with dismiss/continue controls; does not cover the workout; no modal dismissal needed. |
| PWA update deferral banner | `pwa-update.js` (owned by open PR #235) | **Native / non-blocking.** Reviewed: it is a non-modal deferral banner with its own dismiss/update action; not patched here to avoid competing edits with #235. Must keep at least one visible dismissal path and safe-area spacing. |
| Screening / onboarding / about-you / plan setup | `index.html` auth flow and in-app setup screens | **Native screens.** Full-page forms with Back/Continue; onboarding on iOS is the native app flow. Not modal overlays; reviewed for no dead ends. |
| PRIME interface | #253 | **Future — not implemented on `main`.** No pre-existing PRIME UI exists to audit. When built it must use this standard and extend `modal-dismissal.check.mjs` before merge. |
| REACT interface | #252 | **Future — not implemented on `main`.** Same rule as PRIME. |
| PIVOT interface | Not yet implemented | **Future.** No PIVOT code exists on `main`; standard applies from first commit. |
| PULSE / `tut` program tabs, Tempered/conjugate check-in, FURNACE/ALLOY/IGNITION/COBALT/athlete/functional/essentials templates | Template modules + `app.js` | **Covered by shared info tips and pre-flight.** Audited by `template-audit.check.mjs` (all 12 templates, 392 days, 4,749 set cards) and program UI suites; all informational overlays use the shared modal. |

## 5. Verification evidence required for every change

- Run `node --check` on changed scripts and `node production-source/scripts/build.mjs`.
- Run focused suites plus `test-harness/modal-dismissal.check.mjs`,
  `test-harness/survey-fixes.check.mjs`, `test-harness/preflight.check.mjs`,
  `test-harness/exercise-videos.check.mjs`, `test-harness/card-takeover.check.mjs`,
  `test-harness/end-workout-flow.check.mjs`, `test-harness/feedback.check.mjs`,
  `test-harness/custom-training.check.mjs`, `test-harness/voice-set.check.mjs`,
  `test-harness/template-audit.check.mjs`, `test-harness/furnace-ui.check.mjs`,
  `test-harness/conjugate-ui.check.mjs`, `test-harness/legacy-safari.check.mjs`
  and the full `test-harness/run-all.mjs` suite on the exact head.
- Real browser/mobile geometry checks (`test-harness/modal-geometry.test.mjs`
  for the shared modal at 390×844 and 320×568 in dark and light themes, the
  Workout settings modal at 320×568 and 844×390, and the Coach sheet at
  320×568, 390×844 and 844×390 including X/Escape focus return to the Coach
  button; `test-harness/settings-reset-scroll.test.mjs` real-app reset/workout,
  running-rest, scroll and generic render/close lock checks at 320×568 and
  844×390; `test-harness/mobile-workout-dock.test.mjs`,
  `test-harness/session-notes-clearance.test.mjs`, plus the template route audit)
  run in CI on the ubuntu Chrome image; real iPhone/Safari device verification
  remains a Claude/Dot release gate before production.
- Verify at supported screen sizes (390×844, 320px, tablet, desktop) and both
  themes (dark and light). No new paid dependencies or services; all additions
  remain $0.

## 6. Release gate

Issue #255 is not complete until: exact-head tests pass, Claude independently
audits every affected interface/template, Dot coordinates protected merge,
GitHub-only deployment and live production verification, and the production
verification is recorded on #255. Freebuff does not merge, deploy, or claim
production/iPhone verification on its own.

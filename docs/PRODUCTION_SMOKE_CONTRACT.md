# Production verification contract (Refs #254 #255)

The same exported `runProductionReadinessSmoke` is invoked by the existing
production CLI and the pre-merge node test. The mirror serves the built Worker
through a synthetic SQLite database and loopback browser fixture; it never
uses production credentials or claims to verify live infrastructure. The
production entry retains the same origin, account guard, network requests,
status/identity/byte comparisons, and authenticated security probes. Both
contexts execute the same assertions, including every VM and browser block.

## Exact-marker review and rationale

All literal source, markup, CSS, wording and protocol probes were reviewed.
The former fixed dated shell references are replaced by the built asset map,
its version.json ID, and the exact built service worker/PWA-update script.
The guide count is now derived from the built source registry, matched by exact
name to the served registry and checked independently against the render
manifest. All media bytes/MIME/status and the single exact reviewed hold are
still verified. No missing guide is presumed to be an approved hold.

The following groups cover the remaining literal probes in
`production-readiness-smoke.mjs`; exact tokens retained because they are
policy, an owner-approved interface/format, a public route/identity,
a functional binding, or an explicit design/accessibility value. Behavioral
execution is used where it can be performed safely without writing genuine
records; the string checks remain a conservative companion, not a claim that
the marker alone proves behavior.

| Assertion group / marker purpose | Decision and rationale |
| --- | --- |
| Signed-in account/program meta; new heading and obsolete heading absence; cookie age; sign-in redirects | Retain exact identity/route and approved branding; wrong account fails before writes. |
| Finder question and glossary labels, expected program identities, profile-match action and named intake fields, PULSE/Coach terminology, gateway and member CTA | Retain exact member-facing names/accessible labels and form/API bindings; actual recommendation requests and adult-only response remain. |
| Shell references (trainer, finder, dashboard, style, app, exercise videos, timer, profile, unload, voice, PWA) | Refer to authoritative built shell asset names and exact query path, not hard-coded dated versions. Full shell inventory and build version comparisons check missing/stale artifacts. |
| Progress labels and old momentum absence, My progress navigation and details/summary | Retain owner-approved UI labels and actual rendered disclosure/open state; shared real progress function and weekly calculations run. |
| RPE zones, each numeric rating/label, confirmed strip and last-set meter hookup | Retain safety guidance exactly and functional JS/CSS hooks; actual meter rendered at each tested input, invalid ratings rejected. |
| Tracker page names and integration marker exports, connected source labels, refusal statuses | Retain exact product names/interface bindings and authorized route behavior. Real GPX/quick-log duplicate and cross-site/anonymous refusal checks remain. |
| Navy tokens, contrast/accent/lamp colors, hub scoped palette/grid | Retain concrete design/accessibility requirements and old-color ban; not general copy markers. |
| Rubric v2, conflictMaxTier, trainer bubble/route, learning density and quick answer UI, coaching stop/recovery text, no saved quick help | Retain safety limit and exact functionality/approved safety language; real served rubric, trainer record and coaching functions run. |
| Exact guide slug/dimensions, photoreal-primary class, no external player, active movement title and demo immediately before log row | Retain explicit asset provenance and interaction/ordering; full guide registry, reviewed null hold and all media comparisons run. |
| IGNITION name, pinned videos, 24 sessions, paired contrast sets/unload, native video MIME/range | Retain program identity and exact functional byte/range evidence; real program construction executes. |
| Journal reset function and pending tombstone, Finish menu pause/finish/continue labels, mandatory RPE label, anti-double-confirm interval, Coach sheet, prohibited legacy optional RPE/reset/trainer link | Retain functional endpoints/actions, explicit only-reset location and mandatory safety behavior. Workout settings marker replaced with actual rendered shared dialog, X, body, reset insertion, footer and shared open/close hooks. |
| End-screen/back/close/open controls, session notes/completion/start labels, equipment hint, fixed X and heading clearance | Retain exact owner-approved control labels and bindings. Move fixed X, hint style, and heading clearance to structural CSS selector/declaration checks. |
| Approved feedback/privacy wording, retention and campaign-cookie policy, old false attribution wording | Preserve exact mandated safety/legal phrases. Date stamp must equal the authored PRIVACY_UPDATED value in the Worker privacy template, not any date-shaped field or frozen Dec 24 literal. Signed-out and non-owner routes remain refused. |
| Feedback binding and submit/cancel/comment payload, 500-character limit, private dialog and thank-you wording | Retain functional and accessible labels, length constraint and endpoint identifiers; button geometry/dialog/backdrop/layout is now structural CSS, exact prescribed values remain. |
| Pair labels/timer binding/rest-start cue, B pair color, authored tempo instruction | Retain functional integration markers and prescribed tempo/color; actual timer and real tempo function assertions retained, CSS pair color structural. |
| Weekly report mounting, exact report asset and hand-computed values; every-program access migration/count; Apple Health opt-in/sync ID | Retain dynamic behavior and exact mounting/identity contract. Native plugin stub keeps actual writes isolated; production D1 access check unchanged. |
| Plan setup title/ARIA and folded state, old Template setup rejected; profile rule paths | Retain functional accessibility/owner wording and privacy restrictions; exact served assets and invalid/preview/signed-out rejections unchanged. |
| Weight prefill marker, calibration guidance, forbidden vague load, active coach/next-set binding, dark-card contrast and dock positioning | Retain explicit safety guidance, code bindings and design values; actual prefill functions, real restricted starting-load dependency, unknown/zero/authored and lowered-cap cases execute. Comment-only calibration assertion replaced with actual unknown-weight function result; unsafe legacy fallback remains forbidden. |
| Skip-set binding, skipped/done semantics, unfinished section, stat exclusion, guided practice logging/weight/bodyweight/skip markers | Retain safety/functional identifiers and no skipped-as-done rule; exact source and existing complete harness tests are both gates. |
| Shared info-modal setup/identifier/close/footer markers, modal layout, safe-area, future PRIME/PIVOT standard | Replace brittle static identifier check with real built function in disposable DOM: open actual dialog; prove accessible X, footer, focus restoration and scroll unlock. Structural CSS preserves fixed/scrolling dimensions and safe-area; retain policy document exact standard. |
| Voice/recovery/fatigue browser checks, connection/GPX/preflight, invalid readiness zone, hub mount and no external analytics, owner-only Business | Keep real fixture function calls, exact source bytes, route/status and functional mounting/security bindings without reducing post-deploy checks. |

The negative tests cover missing approved guides or bytes (including MIME and
wrong bytes), reintroduced withheld media, missing/incorrect version assets,
missing settings controls/accessibility, and synthetic undeclared dependency.
All previously known failure patterns fail in the mirror before release.
Atomic bundle publication uses a unique same-directory temporary file and
rename; the host prescription test consumes the already built bundle so it
cannot overwrite another preview during parallel node tests.

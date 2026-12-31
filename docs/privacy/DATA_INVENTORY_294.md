# Privacy data inventory and code-to-disclosure parity (Issue #294, Batch C)

Status: engineering evidence only, redacted. No member records, credentials, tokens,
contact details or production rows are included. No legal wording was approved or
activated by this change. Items marked **PENDING** need the owner or counsel.

Date: 2026-12-28. Sources: worker code, D1 schemas, public pages, iOS privacy
artifacts and the existing tests. GitHub is the source of truth for the issue.

## 1. Collection inventory (what the code stores)

| Category | Data elements (no values) | Where | Purpose | Public disclosure | Parity |
|---|---|---|---|---|---|
| Account (app) | Account id, first name, email, PBKDF2 password hash + salt, session hash, source, test flag, created time | `accounts`, `app_logins` (`worker/membership.mjs`) | Sign-in, membership, sync | Privacy: Account | Matches |
| Account (coach/fixed/legacy) | Account id, display name, PIN hash, session hash, program, disabled flag; screening fields; birth year if provided | `accounts` (`worker/index.mjs` `ensureAccounts`) | Sign-in, safety, program access | Privacy: Account, Assessment, Safety screening | Matches; legacy rows are not back-filled |
| Adult eligibility (Batch A) | Eligibility answer only: short-lived signed token (no name/email/DOB), and for app/legacy attestation `age_eligible` + `adult_attested_at` timestamp | Signed token (`SESSION_SECRET` HMAC, 15 min), `accounts.age_eligible`, `accounts.adult_attested_at` | Enforce adults-only onboarding before contact collection | Privacy: Children, Account | Matches; no ID/DOB added |
| Onboarding assessment | Birth year, experience, goals, equipment, schedule, workout length, limitations, work demands, sleep/stress, today's feel; computed program/result | `onboarding_assessments`, `member_profiles` | Recommend/adapt program | Privacy: Assessment | Matches |
| Safety screening | Cleared/pending outcome, date, attested time, coach clearance, underage hold flag; not individual answers | `accounts` screening columns | PAR-Q+ safety and effort caps | Privacy: Safety screening | Matches |
| Training records | Sets, loads, reps, RPE, notes, duration, finished state, readiness check-ins (sleep, soreness, stress, optional HRV/RHR), achievements, trainer check-ins, conditioning entries | `training_logs` JSON, `daily_readiness_results`, `daily_readiness_checkins`, `readiness_biometrics`, `readiness_profiles`, `achievements`, `trainer_checkins` | Training log, progress, coaching | Privacy: Training records | Matches |
| Feedback | CGA Coach survey answers; anonymous thumbs counts; private written feedback (max 500 chars, contact details redacted on submit, theme label after owner review) | `feedback`, `feedback_prompt_state`, `feedback_comments`, `feedback_answers` | Improve the product | Privacy: Feedback, How we use it | Matches; written text deleted at theme review or after 90 days |
| Support | Contact email, topic, message, created time, optional account id, done flag | `support_requests` (`worker/membership.mjs`, `worker/app-pages.mjs`) | Answer support/privacy requests | Privacy: Feedback/Your choices | Matches when linked to the account id or the app account email (account deletion removes those rows); public messages using another contact are unlinked and remain (gap 15) |
| Subscription | Apple original/latest transaction ids, product, environment, purchase/expiry dates, trial/paid periods, auto-renew, billing retry/grace, revocation, signed date; transaction ledger; notification log | `apple_subscriptions`, `apple_transactions`, `apple_notifications` | Verify membership, accounting/fraud | Privacy: Subscription, Retention | PENDING: notification log and transaction rows have no user id and are kept after deletion with the minimal transaction record; counsel to confirm wording covers them |
| Connected trackers (optional) | Source, enabled flag, status, priority, external athlete/account id, scopes, encrypted access/refresh tokens, token expiry, connected/last sync times; workout summaries: source, external id, dedupe key, origin app, sport, date, start, duration, distance, calories, avg/max HR, AI restriction, expiry | `connected_sources`, `tracker_connections`, `external_workouts`, `imported_workouts` (`worker/tracker-hub.mjs`, `worker/strava.mjs`) | Show a member's workouts in the log | Privacy: Connected trackers | PENDING: privacy text describes workout summaries but not encrypted OAuth tokens, external athlete id or webhook metadata; see gaps |
| Tracker webhooks | Source, athlete reference, object type/id, aspect, event time, received time, attempts, outcome | `tracker_webhook_events` | Process Strava events | Not described | PENDING: short-lived (technical cap 6 days) operational metadata; counsel to confirm disclosure |
| Strava deletion handoff (Batch B) | Random id, AES-GCM encrypted refresh token, created/expiry times (30 days), attempt count/time, last error category; no user id, athlete id or fitness data | `strava_revocations` (`worker/strava.mjs`) | Retry authorization revocation after account deletion until verified or expiry | Privacy says tracker workouts are deleted; does not mention revocation retry state | PENDING: counsel to add minimal revocation-retry disclosure if needed |
| Readiness extraction | Readiness profile and biometric entries (optional HRV/RHR) | `readiness_profiles`, `readiness_biometrics` | Readiness recommendation | Privacy: Training records | Matches |
| Campaign attribution | First-party `cga_attr` cookie (random 32-byte token, 30 days, HttpOnly/Secure/SameSite=Lax, domain cgaathletics.fit); SHA-256 token hash, campaign labels, content, slot, timestamps, optional account link; aggregate acquisition events and growth counts | `attribution_tokens`, `acquisition_events`, `growth_counts` (`worker/app-pages.mjs`) | Understand campaigns and conversions | Privacy: How we use it | Matches: GPC/DNT suppress cookie; EEA/UK/CH (plus IS/LI/NO and territories) suppress cookie; unbound tokens expire in 30 days, token deleted on sign-in after binding, bound row deleted on account deletion; conversion events hold campaign labels + conversion id (Apple transaction id), no account id |
| Legal/risk records (inactive) | Risk acknowledgment versions/timestamps; legal-acceptance document versions, text, hash, entity and acceptance timestamps | `risk_ack_documents`, `risk_acknowledgments`, `legal_documents`, `legal_acceptances` | Versioned acceptance when approved | Not applicable until approved wording is active | Infrastructure inactive by default; no wording/entity bundled |
| Rate limiting / security | Hashed client key, window start, failure count; sign-in attempt rows older than 24 h deleted | `signin_attempts` | Brute-force protection | Privacy: Security | Matches; no account id |
| Device-local storage | Preferences (session token in native Preferences, pending transactions, reminder prefs, density preference, workout draft/cursor, health sync toggle) and cached journal | Capacitor Preferences / browser localStorage | App functionality and sync | Privacy: Security/choices | PENDING: inventory statement for on-device caches; cleared on sign-out/delete where implemented |
| Owner operations | Private feedback review queue, control notes, business aggregates | `control_notes`, owner-only control-room queries | Operate the service | Not member-facing | Internal; no new member collection |

## 2. Third-party integrations and processors

| Provider | Role | Code evidence | Public disclosure | Parity |
|---|---|---|---|---|
| Cloudflare | Hosting, Workers, D1 storage | Worker deploy, D1 bindings | Privacy: "Cloudflare (Workers and D1 database)" | Matches |
| Apple | StoreKit payments, App Store Server API/notifications (`api.storekit.itunes.apple.com`, `api.storekit-sandbox.itunes.apple.com` — status check inactive unless owner sets the key secrets), App Store distribution, HealthKit on device | `worker/membership.mjs` server notification verification and status reconciliation, iOS app | Privacy: "Apple processes payments and subscriptions"; terms: Apple EULA | Matches; store labels PENDING owner check |
| Stripe | Web membership Checkout, customer portal and signed webhooks; test mode only, off by default | `worker/web-billing.mjs` (`api.stripe.com`); no card data reaches the Worker | Not yet disclosed: web membership is not live; privacy/terms wording PENDING counsel and owner before activation | PENDING: add Stripe as payment processor to privacy/terms before live activation; Stripe secrets stay in Worker secrets |
| Strava | Optional connected tracker: OAuth authorize/token/revoke, activity API, webhooks | `worker/strava.mjs`, `/integrations/` tracker routes | Privacy: Connected trackers (Strava paragraph) | PENDING: OAuth token storage, athlete id, webhook metadata and 30-day revocation retry state not yet in approved text |
| YouTube (nocookie embed) | Optional exercise-demo video playback in an iframe created only when a member opens a third-party demo | `web/exercise-videos.js` (`youtube-nocookie.com`, local poster images, CGA original videos served first-party) | Privacy says no third-party trackers; terms say demos are provided via YouTube embedded player | PENDING: privacy should note user-initiated YouTube embed request (IP/device data to YouTube); terms should distinguish original CGA videos/local guides from third-party embeds |
| Email (manual support replies) | Owner replies from support contact email outside the app; no automated email SDK in code | No email provider code found; `support_requests` stored in D1 | Privacy does not name an email processor | PENDING: confirm whether a business email provider processes support correspondence and add to processor list if so |
| Analytics/ad SDKs | None | No analytics/ad packages in `ios-app/package.json`; `PrivacyInfo.xcprivacy` `NSPrivacyTracking=false` | Privacy: no third-party tracking/advertising SDKs | Matches |
| PAR-Q+ external link (eparmedx.com) | Hyperlink to the PAR-Q+ reference page only; no app data is sent by opening it | `web/screening.js` (`PARQ_URL`); requires a user click | Privacy/Safety: PAR-Q+ screening description | External hyperlink, not a data processor; no automatic request |

## 3. Retention and deletion (code mapping)

- **Account deletion** (`worker/membership.mjs` `appDeleteAccount`): requires password for app accounts; sets `accounts.deletion_started_at`; moves Strava revoke handoff out; deletes in one D1 batch when available (atomic rollback on failure) or resumable serial statements; then attempts immediate Strava revocation. Deletes:
  - `training_logs`, `achievements`, `trainer_checkins`, `feedback`, `feedback_prompt_state`, `feedback_comments`, `daily_readiness_results`, `daily_readiness_checkins`, `readiness_biometrics`, `readiness_profiles`, `onboarding_assessments`, `member_profiles`, `app_handoffs`, `attribution_tokens`, `risk_acknowledgments`, `legal_acceptances`, `support_requests`, `entitlements`, `member_id_aliases`, `app_logins`, `accounts`.
  - Tracker deletion statements (`worker/tracker-hub.mjs` `trackerDeletionStatements`): `external_workouts`, `tracker_connections`, `connected_sources`, `imported_workouts`; Strava webhook events by athlete reference; inserts encrypted revoke job into `strava_revocations` (not user-linked) when a token exists.
  - `apple_subscriptions.user_id` set to NULL; `apple_transactions` and `apple_notifications` remain with no user id (minimal subscription record).
  - `acquisition_events` conversion rows and `growth_counts` remain as aggregate campaign counts with no account id; `legal_documents`/`risk_ack_documents` immutable approved versions remain without user ids.
- **Automatic retention**:
  - Strava activity summaries: technical cap 6 days (`STRAVA_CACHE_MS = 6 * 86400000` in `trackerCore.ts`), disclosed as "no more than 7 days"; hourly maintenance deletes expired rows and webhook events.
  - Strava deletion revocation job: expires 30 days after creation; hourly `retryStravaDeletionRevocations` retries until verified or expiry.
  - Optional written feedback: 90 days maximum (`FEEDBACK_RETENTION_MS`), deleted at owner theme review, deleted on account deletion.
  - Attribution tokens: unbound tokens expire after 30 days and are deleted in bounded batches; bound tokens are removed on account deletion.
  - Sign-in attempts: rows older than 24 hours deleted.
- **Backups**: D1 automated backups/time-travel retention is a Cloudflare setting, not defined in code. **PENDING owner**: confirm retention period and whether deletion/legal wording must mention backup copies.
- **Deletion UX**: in-app Profile → Delete account; `/delete-account` help page explains in-app deletion and support fallback; deletion does not cancel Apple subscription (disclosed).

## 4. Apple privacy reconciliation

- `ios-app/ios/App/App/PrivacyInfo.xcprivacy`: `NSPrivacyTracking=false`, no tracking domains; collected types: Name, Email Address, Fitness, Health, Purchase History, User ID, Customer Support, Other User Content; all linked, none used for tracking; purposes as listed; accessed API: UserDefaults (`CA92.1`).
- `ios-app/store/listing.md` App Privacy table matches the same eight data types and purposes. No analytics/ad packages in `ios-app/package.json` (`@capacitor/core`, `ios`, `local-notifications`, `preferences`, `@capgo/capacitor-health`).
- `Info.plist` has `NSHealthShareUsageDescription` and `NSHealthUpdateUsageDescription`; matching HealthKit read/write behavior through `@capgo/capacitor-health` and `worker` connected hub. No other permission usage strings beyond these; no location/contacts/camera/mic/ATT prompts in the manifest review.
- **PENDING owner verification in App Store Connect** (code cannot verify):
  - App Privacy answers: consider whether first-party campaign/product-interaction data (campaign clicks, survey/thumbs, aggregate usage) is collected in the app/webview and needs a Usage Data / Product Interaction declaration; check whether adult eligibility timestamp/assessment details are covered by existing Health/Other User Content answers; confirm "Diagnostics: none" (no crash SDK).
  - Age rating 18+ per listing instructions; confirm App Store Connect questionnaire matches.
  - Privacy Policy/Terms URLs point to live public pages; review notes reference demo account (not stored in repo).
  - HealthKit entitlement/provisioning and plugin inclusion in the actual App Store build; permissions unchanged by this batch.
  - Apple standard EULA vs custom terms selection in App Store Connect.

## 5. Disclosure-to-code parity gaps (no legal text activated)

The public `/privacy` and `/terms` pages were **not** edited in this batch. The
following gaps are recorded for owner/counsel review; proposed wording must be
approved and activated through the versioned process, not by engineering.

1. **Strava lifecycle (PENDING counsel)**: privacy text covers activity summary
   retention (≤7 days) and disconnect deletion. It does not yet mention encrypted
   OAuth tokens/athlete id, webhook metadata, or the 30-day minimal encrypted
   revocation retry state after account deletion. The public `/delete-account`
   deletion wording also does not yet mention that an encrypted Strava token may
   be kept for up to 30 days solely to finish revocation. Batch B implements the
   technical controls; approved disclosure wording is pending and was not
   activated in this batch (Claude Batch B audit non-blocking note).
2. **First-party vs third-party videos (PENDING counsel)**: `/terms` says
   demonstrations are provided through YouTube's embedded player. Code also
   serves original CGA videos and local photo guides first-party, and creates
   the YouTube nocookie iframe only on user action. Wording to distinguish these
   is pending legal review.
3. **Third-party recipients (PENDING counsel)**: privacy says data is shared
   only with Cloudflare and Apple. Strava is an optional connected integration
   and YouTube receives a request when a member opens an embedded demo. Add
   these to the processor/recipient list only with approved wording.
4. **Export scope (PENDING owner/counsel)**: the self-service "Export journal
   CSV" downloads the member's journal (sets, notes, conditioning) only. It is
   not a complete data export (no account, assessment, readiness, feedback or
   tracker rows). Privacy says a copy can be requested through Support. Ensure
   support fulfills complete copies and UI copy never labels CSV as a full
   export.
5. **Agreement mechanics (PENDING counsel)**: `/terms` says creating an account
   agrees to the terms, while versioned affirmative acceptance infrastructure is
   now prepared and inactive. Native signup requires per-kind affirmative
   acceptance only when approved documents are active; public wording and
   activation await owner/counsel approval (including exact legal entity name
   and operator/merchant roles).
6. **Privacy notice / optional consents (PENDING counsel)**: the framework
   distinguishes terms, privacy notice, optional tracker consent and optional
   marketing consent, with records per kind and version. No approved wording for
   any kind exists yet; tracker/marketing consents never gate training.
7. **Children/age (PENDING counsel)**: Batch A enforces adult eligibility before
   account creation/contact collection using a neutral yes/no check and no
   DOB/ID; legacy under-18 birth-year holds remain. Privacy text describes holds
   for under-18 birth years and no knowing collection under 13; reconcile with
   the new pre-account gate and child-data handling if a minor discloses data.
8. **Backups and retention (PENDING owner)**: deletion covers live D1 rows.
   D1 backup retention and any residual backup copies are not documented in the
   public policy or code.
9. **Apple labels (PENDING owner)**: see section 4; App Store Connect answers
   and age rating cannot be verified from the repository.
10. **Legal applicability matrix (PENDING counsel)**: jurisdiction analysis
    (e.g. NY SHIELD, auto-renewal laws, FTC HBNR, COPPA, WA MHMDA, CCPA/CPRA,
    GDPR/UK GDPR), breach notification deadlines, and controller/processor roles
    are not legal advice and remain open.
11. **Incident response (Batch D pending)**: confirm public-facing incident
    notification content against the Security Shield #236 runbook; privacy page
    currently has no breach-notification statement.
12. **Apple subscription ledger**: `apple_transactions` and
    `apple_notifications` are retained with no user id after deletion; counsel
    to confirm the existing "minimal record of Apple subscription transactions"
    sentence covers both.
13. **Session duration (PENDING counsel):** sign-in sessions/cookies last up to
    400 days (`SESSION_MAX_AGE = 34560000` seconds, `worker/index.mjs`) and
    slide/renew on every visit. The public privacy/security text does not state
    this session duration; reconcile with counsel without changing cookie
    lifetime in this batch.
14. **Coach-issued/PIN account deletion (PENDING owner):** coach-issued PIN
    members have no app password login row and cannot use self-service deletion
    in the app (`POST /api/app/delete` returns 401). Support-mediated deletion
    must be documented and operated, or a separate self-service flow approved in
    a future PR; Batch D records the same gap. No retroactive account flow was
    added by #294.
15. **Unlinked support messages (PENDING owner):** public `/support` messages
    have no account id. Account deletion removes messages whose normalized
    contact equals the deleted app-account email (case-insensitive, trimmed).
    Messages using a different contact cannot be linked to the account and
    remain in `support_requests` with no automated retention period; owner to set
    a retention/deletion procedure and counsel to confirm wording.

## 6. Verification (performed in this batch)

- `test-harness/legal-acceptance-294.test.mjs`: inactive defaults, fail-closed
  approval/hash/entity checks, distinct kinds, registration enforcement,
  prospective revisions, no retroactive acceptance, immutable version conflict,
  new-workout gate without blocking history/decline, deletion cleanup, client
  checkbox behavior.
- `test-harness/risk-ack.test.mjs`: #216 preparation integrated inactive with
  existing revision/context gate contract.
- `test-harness/privacy-inventory-294.test.mjs`: code-to-document parity of
  retention constants, processors, Apple artifacts, inactive legal framework and
  export scope.
- Existing synthetic suites covering properties/attribution/feedback/tracker
  retention and deletion remain the behavioral source of truth.

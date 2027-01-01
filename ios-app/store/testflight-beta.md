# CGA Athletics — TestFlight preparation and beta plan

Prepared 2026-12-31 (owner directive, Charter #285). Refs #307, #311, #304, #285.
Base: `main` `77d7f13a0c6d95579776187142f3beea057b0e80`. Nothing here uploads to
TestFlight, activates external testers, turns on billing, or changes production.

## 1. Build and release state

- Bundle ID: `fit.cgaathletics.app` (Xcode project both configurations,
  `ios-app/capacitor.config.json`; `Info.plist` uses `PRODUCT_BUNDLE_IDENTIFIER`).
- Product ID: `fit.cgaathletics.membership.monthly` ($7.99/month, 1-week free
  introductory offer).
- Signing: Automatic, `CODE_SIGN_ENTITLEMENTS = App/App.entitlements`
  (HealthKit), team supplied at archive time by `APPLE_TEAM_ID`.
- Export compliance: `ITSAppUsesNonExemptEncryption = false` in `Info.plist`.
- Permissions: `NSHealthUpdateUsageDescription` and
  `NSHealthShareUsageDescription` are present.
- Privacy manifest: `PrivacyInfo.xcprivacy` is in the app bundle; the build
  workflow asserts it, `CFBundleIdentifier`,
  `ITSAppUsesNonExemptEncryption` and the HealthKit entitlement.
- Icon: `AppIcon-512@2x.png`, 1024×1024 RGB (no alpha). Splash:
  `Splash.imageset` 2732×2732 with `LaunchScreen.storyboard`.
- App Store ID: `Info.plist` → `CGAAppStoreID` is empty until the App Store
  Connect app record exists. "Rate CGA Athletics" stays hidden until then.
- Simulator build evidence: GitHub Actions `iOS app build` run
  `52906583080` (PR #330 head `6f868d61a88e1115768d061696979a2545eb7692`,
  same `ios-app/` tree as main): Xcode build, simulator install, launch and
  screenshot upload all passed. This cloud workspace has no Xcode, so the
  build is run on the GitHub macOS runner through the pull request that adds
  this file.

## 2. App Store Connect metadata (draft)

Everything below is in `ios-app/store/listing.md`; enter it in App Store
Connect after Apple enrollment and the app record exist.

- **App name:** `CGA Athletics` (13 chars). `CGA Athletics: Strength for Life`
  is 32 chars and over Apple's 30-character limit. Fallbacks: `CGA: Strength for
  Life`, `CGA Athletics: Strength`.
- **Subtitle:** `Personalized Strength Training` (30/30).
- **Promotional text:** "Start with a 7-day free trial when eligible.
  Personalized strength and conditioning that adapts to your goals, schedule
  and readiness — then $7.99/month, cancel anytime."
- **Description:** full text in `listing.md` (HOW IT WORKS, WHAT'S INCLUDED,
  SAFETY FIRST, MEMBERSHIP, Terms and Privacy links, "Where Strength Finds
  Purpose.").
- **Keywords:** `strength,training,workout,lifting,fitness,program,RPE,readiness,conditioning,gym,personal trainer` (97 of 100 chars; "coach" removed on the dry-run check because the list was 103 chars)
- **Support URL:** https://cgaathletics.fit/support
- **Marketing URL:** https://cgaathletics.fit
- **Privacy Policy URL:** https://cgaathletics.fit/privacy
- **Terms of Use / EULA:** https://cgaathletics.fit/terms (also in the
  description and the standard Apple EULA)
- **Account deletion help:** https://cgaathletics.fit/delete-account
- **Category:** Health & Fitness (secondary optional: Lifestyle). Age rating:
  18+ (adults only).
- **Existing screenshots (confirmed present, 1290×2796):**
  `ios-app/store/screenshots/appstore/01-recommendation.png`,
  `02-workout.png`, `03-personal-trainer.png`, `04-exercise-tracking.png`,
  `05-readiness.png`, `06-progress.png`, `07-free-week.png`.
  Use `07-free-week.png` also as the subscription review screenshot. These
  are real app renders and can be used as-is; no new screenshots were made.

## 3. TestFlight beta materials (draft)

### Beta app description

CGA Athletics is a personalized strength-training app. Create an account,
answer an 11-question assessment, get one recommended program, and train with
clear sets, reps, effort targets and exercise demonstrations. Check in before
each session and your readiness sets the day's level. Log sets, use the rest
timer, swap exercises when needed, and track progress. Start with a 7-day free
trial when eligible, then $7.99/month.

### What to test (external testers)

1. Create an account and finish the assessment.
2. Start your first workout and complete the PAR-Q+ screening.
3. Log a set, use the rest timer and complete a workout.
4. Try the Personal Trainer (CGA Pulse) with one real training question.
5. Check your progress and next workout.
6. Find subscription and cancellation information (do not cancel a real
   subscription).
7. Complete the one-minute survey when the owner asks (see "TestFlight
   renewal and survey timing" below).

This build uses Apple's Sandbox for purchases. No real charge is made.
Production billing stays off.

#### TestFlight renewal and survey timing

- **TestFlight subscriptions renew fast.** Apple's TestFlight renewal rate
  renews a TestFlight subscription every day (up to 6 times a week),
  whatever its real length. See
  https://developer.apple.com/help/app-store-connect/test-a-beta-version/subscription-renewal-rate-in-testflight.
  A tester's paid access can therefore expire around Day 7, when the last
  survey is due. Tell testers this. Plan for it: ask for the last survey
  before Day 7 (for example Day 5–6), or restore the tester's access through
  the owner's Members station control if it expires first.
- **Survey timing is an owner decision.** The plan asks all eight survey
  questions three times. On Day 1 most testers cannot answer all questions
  yet (no workout done, no progress seen). The approved survey record
  (#307 comment `8262650531`) sets the questions but not the timing. The
  owner must confirm when testers answer (for example Day 1 after first
  sign-in, after the first workout, and on Day 5–6), and tell testers.

### Testing instructions for testers

1. Install TestFlight on your iPhone (iOS 16 or later).
2. Accept the CGA Founding Members invite and install CGA Athletics.
3. Sign in or create an account with the CGA email you gave the owner. The
   owner must designate this account before you test purchases. Only a
   designated account can buy in TestFlight; other accounts are refused.
4. When you tap START MY FREE WEEK, Apple's Sandbox sheet appears. Confirm with
   the Sandbox account. The subscription is a Sandbox test purchase and costs
   nothing. In TestFlight the subscription renews every day (up to 6 times a
   week), whatever its real length, so your test access may end around Day 7.
   This is normal for TestFlight and is not a fault.
5. After the assessment, tap Start my first workout. Answer the PAR-Q+ safety
   screening honestly.
6. Do the same tasks all testers do: join, choose a program, finish a first
   workout, log a set offline (turn on Airplane Mode for one set, then turn it
   off), and find cancellation without cancelling.
7. Complete the short survey when the owner asks. The owner will confirm the
   dates; do not wait until Day 7, because TestFlight access may end around
   then.
8. Report a problem in the app (Support) or to the owner. Do not share your
   password. Do not post personal or health details in a public place.

### App Review Information

- **Demo account:** `approot@cgaathletics.fit`. This account does not exist
  yet: a read-only production check on Dec 31 found no app login on
  `cgaathletics.fit`. The owner must create it and designate it by hand
  (`accounts.test_account = 1`) before App Review. The password is entered
  by the owner in App Store Connect only and is not stored in this
  repository.
- **Review notes:** use `ios-app/store/listing.md` → "Review notes". The
  reviewer must sign in with the demo account only. They do not create a new
  account: App Review purchases use Apple's Sandbox, and an account without
  `test_account = 1` gets HTTP 403 `SANDBOX_NOT_ALLOWED`. The owner
  designates the demo account by hand because the automatic
  `@cgaathletics.fit` shortcut is being removed in #311. After sign-in the
  reviewer sees the auto-renewable subscription "CGA Membership — Monthly"
  (`fit.cgaathletics.membership.monthly`) with a 1-week free introductory
  offer, buys through their Sandbox account, completes the assessment, and
  opens training after the PAR-Q+ screening. Profile contains Manage
  Subscription, Restore Purchases, Rate CGA Athletics, Support/Privacy/Terms,
  Sign out and Delete account. Purchases are verified server-side with
  StoreKit 2 signed transactions and App Store Server Notifications V2.
- **Contact information:** owner enters first/last name, phone and email in
  App Store Connect only.
- **External testing review note:** TestFlight external testing needs Beta App
  Review before testers outside the team can install the build. Submit the
  build with the beta description above, the demo account and the review
  notes, and state that all purchases in TestFlight are Sandbox purchases with
  no real charge. Internal App Store Connect users can test without Beta App
  Review, but the CGA Founding Members cohort is external, so Beta App Review
  is required. Do not add external testers until Apple approves the beta review
  and the legal, insurance, safety and reliability gates pass.

## 4. External testing group — CGA Founding Members

- **Group name:** `CGA Founding Members` (App Store Connect → TestFlight →
  External Testing).
- **Planned membership:** eight iPhone TestFlight users (private codes
  T01–T08) and two Android web users (T09–T10) in the web beta plan. The
  TestFlight group holds only the eight iPhone testers; the Android web testers
  are not TestFlight members.
- **Invite:** the owner sends the TestFlight public link or email invite to
  each iPhone tester privately. No names or contact details go in this
  repository.
- **Activation gate:** do not add testers until Apple enrollment and Beta App
  Review are approved and the #307 legal, insurance, safety and reliability
  gates pass.

## 5. Safe beta access, without charging testers

Consistent with #307 comment 8246792524 and #311 comment 8246792711.

### iPhone (TestFlight, Sandbox)

- Only designated accounts can buy. The owner marks each tester's CGA account
  by hand in D1: `UPDATE accounts SET test_account = 1 WHERE user_id = ...`
  (owner-only; no D1 credential in chat or GitHub).
- A designated account signs in on the iPhone, buys in TestFlight (Sandbox,
  `livemode=false`) and gets the membership. No real charge is made.
- An ordinary account that sends a Sandbox transaction gets HTTP 403
  `SANDBOX_NOT_ALLOWED` and no paid access; the Sandbox record is stored
  unlinked. Sandbox notifications for ordinary accounts are acknowledged and
  stored unlinked. Read-side gating ignores Sandbox rows for ordinary accounts.
- Production App Store purchases are unchanged and still work for ordinary
  accounts in production. Mixed batches apply the Production item and store
  the Sandbox item unlinked.
- Production billing stays off. No Apple In-App Purchase key is added and
  renewal reconciliation stays inactive unless the owner adds that key.

**Open blocker before Sandbox beta access:** on current `main`, registration
still marks every `@cgaathletics.fit` email as `test_account = 1`
(`isTestEmail` in `production-source/worker/membership.mjs`). An arbitrary
signup can claim that suffix and become Sandbox-eligible without owner
approval. The Dec 31 audit record (#311 comment 8246793670) requires this to
be reconciled before Sandbox beta access: remove the automatic suffix-based
designation and keep only explicit owner designation, with a synthetic test.
Because of this, the owner must designate the App Review demo account and
each iPhone tester account by hand.
Open PR #331 owns `membership.mjs` and
`test-harness/apple-sandbox-gating-311.test.mjs`, so this change must be made
in #311 after #331 lands (or by #331's builder). Do not activate Sandbox beta
purchases for testers until this is fixed and verified.

### Android web users (web beta plan)

- The two Android testers use the existing web app in a browser. The web
  site has no sign-up page (`/join`, `/signup` and `/register` return 404),
  so testers cannot create their own account. The owner creates each Android
  tester account in the Members station and gives the tester their PIN
  privately.
- The owner gives each designated web tester access through the existing
  Members station (the existing `all_access` / program entitlement control,
  owner-only). No checkout and no charge are involved.
- Web billing stays off: without `STRIPE_SECRET_KEY` (test key only),
  `STRIPE_WEBHOOK_SECRET` and `STRIPE_PRICE_ID` the routes refuse. Live keys
  and live-mode events are refused by design. Test mode, if ever turned on,
  uses Stripe test cards and records `environment = 'test'`.
- Web testers are not added to the TestFlight group.

## 6. Beta survey and measurement plan

### Survey location

- The finalized compact customer survey is recorded in GitHub issue #307,
  comment `8262650531` (founder-approved 2026-12-31T18:47:08Z). It is a
  one-minute, one-tap survey for a seven-day test. The record contains eight
  numbered questions plus a platform metadata line at the top (iPhone —
  TestFlight / Android — web app). No separate nine-question version is
  recorded in #307; if the owner counts the platform field as question 9, the
  same survey covers it. The longer buildout questionnaire is #307 comment
  `8262192501` (superseded for customers), and the Phase B protocol is #292
  comment `8261477903`.
- Hosting: the survey is a private form or private message to the owner; the
  survey is not embedded in the app. No new survey platform, automation or
  cost. Private answers stay with the owner; only anonymous aggregates go to
  GitHub.

### Survey timing (owner decision)

- The approved record (#307 comment `8262650531`) does not set when testers
  answer, and it asks all eight questions three times. Most questions cannot
  be answered on Day 1. The owner must confirm the three survey points before
  testers start. Suggestion: (a) Day 1 after first sign-in, (b) after the
  first workout, (c) Day 5–6, not Day 7, because TestFlight access can end
  around Day 7 from the daily renewal rate.
- Log any missed survey point as missing data with its count.

### Measurement rules

- Record observed behavior separately from survey answers. Never merge them
  into one score.
- Use private participant codes T01–T10. No names, contact details, health
  answers or raw notes in this public repository.
- Report n/N and percent for every item, plus the count of non-responders and
  missing data.
- Willingness to pay and return intent are stated intent, not paid conversion
  or verified retention.
- Any lost workout, wrong charge, unsafe instruction or account mix-up is a
  launch blocker until fixed and retested.

### Observed behavior (not survey answers)

| Measure | Source | How to record |
|---|---|---|
| Registration and first-workout completion | Server data for designated tester accounts and direct observation | Count of testers who completed registration; count and time to complete the first workout within 7 days. Tester accounts stay marked `test_account = 1` and are excluded from live business analytics. |
| Return engagement and workout frequency | Server workout records for tester accounts plus proctor notes | Count of testers who return for a second workout; workouts logged per tester over 7 days; sessions completed vs assigned. |
| Technical failures and workout data integrity | Observed errors, server logs, support messages, tester report | Count of failed saves, lost or wrong data, crashes, blocked screens; each with screen, build, reproducibility. |
| Task success (join, program choice, first workout, offline log, find cancellation) | Proctor notes during the 7-day test | Unaided success / needed help / abandoned, and elapsed time where recorded. |
| Personal Trainer use | Server feedback/usage records if present, otherwise proctor notes | Count of testers who used Personal Trainer for a real question and whether an answer was returned. |

### Survey answers (self-reported, kept separate)

| Measure | Survey question | Report |
|---|---|---|
| Registration / first workout experience | Q1 (started/completed first workout independently) | Count and percent per choice |
| Workouts easier | Q2 | Count and percent per choice |
| Reliability perception | Q3 (label as self-report; observed data above is the technical truth) | Count and percent per choice |
| Personal Trainer usefulness | Q4 | Count and percent per choice, including "Did not use" |
| Progress tracking clarity | Q5 | Count and percent per choice |
| Retention intent | Q6 (return next week) | Count and percent per choice |
| Willingness to pay $7.99/month | Q7 (state as intent only) | Count and percent per choice |
| Top improvement | Q8 (and optional one-line "Other", no health/personal/payment details) | Count and percent per choice; themes from "Other" without quotes that identify a person |

### Reporting cadence

After the 7-day test, post one anonymous aggregate summary in #307 with n/N
and percent, response and non-response counts, platform split (iPhone —
TestFlight vs Android — web), build number and all blockers. Do not post
interim raw data.

## 7. Owner-only Apple configuration steps

1. **Apple Developer Program** enrollment approved (organization; $99/year,
   owner payment).
2. **Agreements, Tax and Banking:** accept the Paid Apps Agreement, add bank
   account and tax forms.
3. **App Store Connect app record:** create the iOS app for bundle ID
   `fit.cgaathletics.app`, SKU `cga-athletics-ios`, name `CGA Athletics`.
4. **Subscription:** group `CGA Membership`; product
   `fit.cgaathletics.membership.monthly`, 1 month, $7.99 USD, 1-week free
   introductory offer for new subscribers; add localization and review
   screenshot.
5. **App Store Server Notifications V2:** Production and Sandbox URL both
   `https://app.cgaathletics.fit/api/apple/notifications`.
6. **CGAAppStoreID:** copy the numeric Apple ID into
   `ios-app/ios/App/App/Info.plist` in a reviewed PR.
7. **HealthKit capability:** confirm enabled on the App ID (entitlements file
   already requests it).
8. **App Store Connect API key:** Users and Access → Integrations → App Store
   Connect API → App Manager key. In GitHub: Environment `app-store` with
   secrets `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8`, `APPLE_TEAM_ID`.
9. **App Privacy, age rating, listing, screenshots:** from `listing.md` and
   section 2 above.
10. **App Review demo account:** create `approot@cgaathletics.fit` in the
    app (it does not exist yet), mark it `accounts.test_account = 1` by hand
    (the automatic `@cgaathletics.fit` shortcut is being removed in #311),
    confirm it can sign in and buy in Sandbox, and enter its password in
    App Store Connect only.
11. **TestFlight:** create external group `CGA Founding Members`; upload the
    build (workflow dispatch with `upload_to_testflight = true`); submit for
    Beta App Review; add the eight iPhone testers only after approval and the
    legal, insurance, safety and reliability gates pass.
12. **Survey timing:** confirm the three survey points and tell testers
    (Day 5–6 for the last one, because TestFlight access may end around
    Day 7). Write the choice into this file in a reviewed PR.
13. **Testers:** create each iPhone tester account if needed and designate
    it by hand (`accounts.test_account = 1`); create each Android web tester
    account in the Members station, give the tester the PIN privately, and
    grant access through the Members station before they start.
14. **Legal, insurance, safety:** attorney-approved risk documentation and
    liability insurance active before any external tester starts.

## 8. Open items / dependencies

- **Unmerged PRs, not included in this build:**
  - #324 `4da9adc5f217a7728d67704935f432b69a789f98` — Performance Graphite
    and Iron Blue across all 12 templates. Needed before external beta and
    TestFlight release so the approved design is what testers see (training
    runs from the live web app at `app.cgaathletics.fit`). Pending independent
    audit; do not merge without the audit.
  - #332 `b5a70bec01ed117dd2d1f6845c5baf31e70ad9ee` — three approved exercise
    photo guides. Not a build blocker; needed for the approved exercise
    demonstration experience before external beta. Pending audit.
  - #331 `cf3d334db6a544f909cbb6d0aeb2256d33722798` — six web billing fixes
    plus Apple reconciliation rotation. Not needed for the iOS simulator
    build; needed before web beta billing/renewal and any Apple renewal
    reconciliation. Pending audit.
- **Verified technical blocker:** automatic `@cgaathletics.fit` test-account
  designation in `membership.mjs` (section 5). Fix in #311 after #331 lands.
- **Not yet verified on a physical iPhone:** TestFlight Sandbox purchase,
  renewal, restore, refund, Apple Health save/import, offline workout and
  recovery (G3 physical-iPhone record).
- **Known limits:** password reset goes through Support (no outbound email);
  app icon is upscaled from a 512 px master; no crash SDK.
- **Not done:** no TestFlight upload, no external tester activation, no merge,
  no deploy, no production change, no billing activation.

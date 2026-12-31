# CGA Athletics iOS — release runbook

Everything that can be built, tested and deployed without Apple account access is done in this repository. This page lists what is built, how it was verified, and the steps that only the account owner can take (Apple enrollment, legal acceptance, banking, signing, submission).

## What is built

| Area | Where | Verified by |
|---|---|---|
| Native iOS app (Capacitor 9, SPM), bundle id `fit.cgaathletics.app`, iPhone, portrait | `ios-app/` | `iOS app build` workflow: Xcode build for the Simulator + install + launch on GitHub macOS |
| StoreKit 2 plugin: product + intro-offer eligibility, purchase with `appAccountToken`, entitlements, Restore, `Transaction.updates`, Apple's Manage Subscriptions sheet, paced review prompt, write-review link | `ios-app/ios/App/App/CapacitorView.swift` | compiled in the same workflow |
| Local screens: welcome, account, paywall, 11-question assessment, recommendation, Profile (membership, free-week journey, Manage, Restore, Rate, reminders, delete) | `ios-app/www/` | `test-harness/ios-app-flow.check.mjs` (25 checks, real worker) |
| Server: app accounts, Apple JWS verification (Apple Root CA - G3), App Store Server Notifications V2, membership states, gating, restore, deletion, business analytics, legal pages | `production-source/worker/membership.mjs`, `app-pages.mjs` | `test-harness/app-membership.check.mjs` (77 checks), `apple-root.test.mjs` (real Apple certificates), deploy-time live checks |
| Privacy manifest, StoreKit test configuration, shared scheme, icon, splash | `ios-app/ios/App/App/` | build workflow asserts the manifest is in the app bundle |
| App Store screenshots (real app, 1290×2796) | `ios-app/store/screenshots/appstore/` | regenerate: `node ios-app/store/capture-screenshots.mjs && python3 ios-app/store/compose-screenshots.py` |

### Product identifiers (enter exactly these in App Store Connect)

- Bundle ID: `fit.cgaathletics.app`
- Subscription group: **CGA Membership** (one group, one product)
- Auto-renewable subscription product ID: `fit.cgaathletics.membership.monthly`
- Duration 1 month, price **$7.99 (USD, tier for $7.99)**, introductory offer: **Free, 1 week, new subscribers**
- No other tiers, no annual plan, no add-ons, no ads.

## Owner-only steps, in order

1. **Apple Developer Program** — enroll at developer.apple.com/programs ($99/year, owner payment). Individual or organization (an organization needs a D-U-N-S number and shows the business name as seller).
2. **Agreements, Tax and Banking** — App Store Connect → Business: accept the **Paid Apps Agreement**, add bank account and tax forms. Subscriptions cannot be sold until this is active.
3. **Small Business Program** — apply at developer.apple.com/app-store/small-business-program (15% commission instead of 30%; the financial model assumes it).
4. **Register the bundle ID** `fit.cgaathletics.app` (Certificates, Identifiers & Profiles → Identifiers → App IDs). Capabilities: In-App Purchase (on by default).
5. **Create the app record** — App Store Connect → Apps → + New App: platform iOS, name (see listing.md — the proposed 32-character name is over Apple's 30-character limit), primary language English (U.S.), bundle ID above, SKU `cga-athletics-ios`.
6. **Create the subscription** with the identifiers above, its localization ("CGA Membership — Monthly"), the review screenshot (use `07-free-week.png`), and the 1-week free introductory offer.
7. **App Store Server Notifications** — App Information → App Store Server Notifications: Production URL and Sandbox URL both `https://app.cgaathletics.fit/api/apple/notifications`, **Version 2**. (The endpoint is live after this PR deploys and rejects anything not signed by Apple.)
8. **App ID in the app** — after the app record exists, copy its Apple ID (numeric) into `ios-app/ios/App/App/Info.plist` → `CGAAppStoreID` so Profile → "Rate CGA Athletics" opens the review page.
9. **TestFlight pipeline secrets** — App Store Connect → Users and Access → Integrations → App Store Connect API → generate a key with **App Manager** role. In GitHub (repo Settings → Environments → create `app-store`, then add secrets): `ASC_KEY_ID`, `ASC_ISSUER_ID`, `ASC_KEY_P8` (full contents of the .p8), `APPLE_TEAM_ID`. Then Actions → *iOS app build* → Run workflow → tick *upload_to_testflight*. The job signs with automatic signing and uploads; build number = run number.
9a. **HealthKit capability** — automatic signing adds HealthKit to the App ID from `App/App.entitlements`; if App Store Connect asks, enable HealthKit on `fit.cgaathletics.app`. App Privacy: CGA saves its own workouts to Health and, only after the member taps Connect on Connected equipment, reads workouts with distance, calories and heart rate. Those summaries are stored with the account, so Health and Fitness stay declared as collected and linked (listing.md).
10. **Device testing (TestFlight + Sandbox)** — Settings → App Store → Sandbox Account on the iPhone. Walk the checklist below.
11. **App Review demo account** — create `approot@cgaathletics.fit` in the app; it does not exist yet. The email domain alone does not mark it as a test account: after creating it, mark it by hand in the database (`UPDATE accounts SET test_account = 1 WHERE user_id = ...`) so it can use Sandbox purchases and never counts in business analytics (the automatic `@cgaathletics.fit` shortcut is removed in #311). Reviewers sign in with this demo account only and purchase with their own Sandbox account; the app refuses Sandbox purchases for accounts that are not test accounts. Enter its email and password in App Review Information; the password is not stored in this repository.
11a. **Android web testers** — the web site has no sign-up page (`/join`, `/signup`, `/register` return 404). Create each Android tester account in the Members station, give the tester their PIN privately, and grant access through the Members station.
12. **App Privacy, age rating, listing, screenshots** — from `ios-app/store/listing.md`; screenshots from `ios-app/store/screenshots/appstore/`.
13. **Submit** the version and the subscription together for review. After approval, release, then confirm the public App Store page and a real download.

## Device test checklist (TestFlight, Sandbox)

App Store Sandbox renews monthly subscriptions every 5 minutes, up to 12 times — lifecycle can be walked in an hour. In TestFlight, subscriptions renew every day, up to 6 times a week, whatever their real length, so tester access can end around Day 7. Plan the last survey before Day 7.

- [ ] Create account → paywall shows the price from the App Store and "7 days free"
- [ ] START MY FREE WEEK → Apple sheet → trial active (Profile: FREE TRIAL), assessment opens
- [ ] Assessment → one program with reasons → Start my first workout opens training; PAR-Q+ screening appears
- [ ] Finish 3 workouts → rating prompt may appear after the third (Apple decides; in TestFlight it never shows)
- [ ] Renewal: wait for the trial to convert → Profile: ACTIVE
- [ ] Manage Subscription → cancel → Profile: CANCELLED, access until the date shown
- [ ] Expiration → training closed with "membership isn't active", history kept; Reactivate works
- [ ] Delete the app, reinstall, sign in → Restore Purchases → active again, no second purchase
- [ ] Second device, same account → Restore → active
- [ ] Refund (Sandbox: App Store Connect → Users and Access → Sandbox → refund, or Xcode StoreKit Transaction Manager) → REFUNDED, training closed
- [ ] Apple Health: finish panel → tick "Save workouts to Apple Health" → Apple's sheet asks to *write* Workouts only → Allow → Finish → the workout appears in Health → Summary → Workouts with source CGA Athletics; reopen and finish it again → still one entry
- [ ] Apple Health import: Connected equipment → Apple Health → Connect → Apple’s sheet asks to *read* Workouts, Heart Rate, Active Energy and Distance → Allow → a watch or Peloton workout appears once; the workout CGA itself saved does not appear; Sync now again adds nothing; Manage access shows where the setting is
- [ ] Delete account → warning about Apple subscription shown → account gone
- [ ] Control Room → Business: Sandbox purchases listed separately, not in revenue

Local StoreKit testing without an Apple account: open `ios-app/ios/App/App.xcodeproj` in Xcode, scheme **App** already points at `CGAAthletics.storekit`; Debug → StoreKit → Manage Transactions lets you renew, expire, refund and fail billing instantly. (Locally signed transactions are not Apple-signed, so the CGA server will correctly refuse them; use Sandbox/TestFlight for end-to-end.)

## Financial model (validated)

Monthly price $7.99. Commission 15% under the Small Business Program (without it: 30% in a subscriber's first year, 15% after).

| Subscribers | Gross / month | After 15% | After 30% |
|---:|---:|---:|---:|
| 25 | $199.75 | $169.79 | $139.83 |
| 50 | $399.50 | $339.58 | $279.65 |
| 100 | $799.00 | $679.15 | $559.30 |
| 250 | $1,997.50 | $1,697.88 | $1,398.25 |
| 500 | $3,995.00 | $3,395.75 | $2,796.50 |
| 1,000 | $7,990.00 | $6,791.50 | $5,593.00 |
| 5,000 | $39,950.00 | $33,957.50 | $27,965.00 |

Before taxes, refunds and Apple's regional pricing. Operating costs added by this work: **$0** — Cloudflare Workers/D1 free tier, GitHub macOS runners free for this public repository, no paid SDKs or services. The only required spend is Apple's $99/year membership. Break-even on that fee: 2 subscribers for one month at 15%.

Control Room → Business shows registrations, assessments, first workouts, trials, conversion, active paid, cancellations, billing retry, refunds, MRR (gross and after 15%), workout completion and CGA Pulse feedback — live customers only. App Store Connect → Sales and Trends / Subscriptions is the authoritative source for revenue, downloads and ratings.

## Known limits

- **Password reset** is through Support (no outbound email service is configured, to stay at $0). The sign-in screen links to Support.
- **PAR-Q+ "yes" answers** keep an app member at bodyweight / RPE 5 until coach clearance in the Members station, and members 45+ at RPE 7 — the existing safety rule, unchanged. With paying customers, watch the Business → Support inbox for clearance requests.
- The app icon is upscaled from the 512 px original logo; a 1024 px master would be sharper.

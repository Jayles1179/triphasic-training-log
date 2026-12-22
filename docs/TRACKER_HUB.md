# Tracker hub

Where workouts from other apps and devices enter CGA, and how one session is counted once.

| Source | Status on merge | How it arrives |
|---|---|---|
| Quick log, File import (GPX, TCX, CSV) | Live | `/connected`, any browser |
| Apple Health | Works in the next CGA iPhone build | `src/integrations/healthHub.ts` |
| Health Connect | Code ready; there is no CGA Android app yet | same adapter |
| Strava | Built, off | `worker/strava.mjs`, needs the four secrets below |

## How a session is counted once

- Every record is stored in `external_workouts`, keyed by member, source and the source's own id. Importing it again updates it.
- `dedupe_key` is `v1|athlete|sport|5-minute start bucket|duration bucket` (5-minute steps up to 50 minutes, then 10% steps).
- Buckets have edges: 10:04 and 10:06 get different keys. So `sameSession()` decides, using the same tolerances without edges. Equal keys always match.
- Records one stream reported separately are never merged with each other.
- The member's order picks the winner on read. Default: quick log, file, Apple Health, Health Connect, Strava. Numbers are never blended between sources.

## AI and readiness

Nothing in CGA sends tracker data to a model today. Any future prompt or readiness input must call `modelWorkouts(env, userId)`, which drops Strava before doing anything else. A test fails if coach, trainer or readiness code reads the table directly.

## Turning Strava on

**This breaks the $0 budget.** Since June 2026 Strava requires a paid Strava subscription to create an API app. A new app serves only its owner, then 10 athletes after a self-service upgrade; more needs Strava's review.

1. Read the [API Policy](https://www.strava.com/legal/api_policy). Section 5.4 restricts combining Strava data with other customer data. CGA never blends numbers, but it does compare start times to avoid double counting. Get Strava's answer on that before launch.
2. Create the app at strava.com/settings/api with callback domain `app.cgaathletics.fit`.
3. Add these as Worker secrets in Cloudflare (never in the repo): `STRAVA_CLIENT_ID`, `STRAVA_CLIENT_SECRET`, and `STRAVA_VERIFY_TOKEN` (any long random text).
4. Create the webhook subscription. Its reply contains the id:

   ```sh
   curl -X POST https://www.strava.com/api/v3/push_subscriptions \
     -F client_id=... -F client_secret=... -F verify_token=... \
     -F callback_url=https://app.cgaathletics.fit/api/integrations/strava/webhook
   ```
5. Add that id as `STRAVA_SUBSCRIPTION_ID`. All four present turns Strava on; removing any one turns it off, and expired rows are still deleted.

Notes:

- Strava does not sign webhook posts. An event is treated as a hint and confirmed with Strava, using the member's token, before anything is stored or deleted.
- Rows expire after 6 days and are deleted hourly, inside the policy's 7-day limit.
- Tokens are encrypted under a key derived from `SESSION_SECRET`. Changing that secret means members reconnect.
- Members connect in a browser where they are signed in to CGA. The iPhone app opens Strava in Safari, which has its own sign-in; finishing inside the app needs further work.
- Strava's API moves to `api-v3.strava.com`, available from January 4, 2027. Change `STRAVA_API` in `worker/strava.mjs`.

## Android, when there is an app

1. In `ios-app/`: `npm i @capacitor/android@9.2.0 && npx cap add android` (Node 24, minSdk 26, compileSdk 37).
2. Merge `android-overlay/AndroidManifest.health-connect.xml` and copy `strings.health-connect.xml`.
3. Port the CGANative membership calls: Google Play needs its own billing.
4. Declare the five read permissions in Play Console.

The web code needs no change: it detects the Android shell and enables Health Connect.

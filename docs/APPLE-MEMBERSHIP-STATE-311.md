# Apple membership state (Issue #311)

This file records the state model changes, the missed-renewal decision, and the
Sandbox purchase recommendation. Nothing here activates a payment setting or
adds a credential. Billing stays as it is.

## What changed in code

- **Refunds are tracked per transaction.** `apple_transactions` now holds
  `revoked_at`, `revocation_reason` and `signed_date` for each period (added to
  the `CREATE TABLE` and by `ALTER TABLE` for existing databases). A refund
  notification carries `revocationDate` on the transaction Apple names, so only
  that transaction row is marked. An older signed copy never clears a newer
  refund or reversal (`signed_date` guard).
- **Access comes from the effective period.** Periods are ordered by
  `expires_at`. The newest period that is not refunded is the effective period
  and decides `expires_at`, trial/paid, and access. If the newest period is
  refunded and an older unrefunded period is still active, access continues to
  the older period's end. If the newest period is refunded and no older
  unrefunded period is active, the subscription reads `revoked`. The summary row
  in `apple_subscriptions` is materialized from this rule, and `membershipFor`
  applies the same rule to the transaction rows on read so time transitions are
  current.
- **`REFUND_REVERSED` restores only the period it names.** The unconditional
  `UPDATE apple_subscriptions SET revoked_at = NULL` is removed. The reversal
  clears the refund on the named transaction, then the effective-period rule
  decides the state.
- **Restore after account deletion.** Deleting an account keeps the subscription
  row and sets `user_id` to NULL (existing behavior). `POST /api/app/transactions`
  now accepts a transaction whose `appAccountToken` differs from the caller's
  token when the old token belongs to no live account and the stored
  subscription is unlinked (`user_id` NULL) or already linked to the calling
  account. The second case lets the same account restore again, send a renewal
  the server missed, or restore several periods in one request. A subscription
  still linked to another account, or a token owned by another live account,
  still returns 409. The new account links the still-active purchase to itself;
  a third account is then refused.
- **Later expiry on the same transaction.** A `RENEWAL_EXTENDED` (or any newer
  signed copy) with the same `transactionId` and a later `expiresDate` updates
  the stored period's `expires_at`. The update uses the same `signed_date` guard
  as the refund fields, so an older signed copy cannot shorten the period.
- **Legacy rows.** On first use, a subscription that was revoked under the old
  single-flag model has that flag copied onto the transaction recorded as
  `latest_transaction_id`. New writes always keep the per-transaction state.
- **Attribution summary refunds.** The Control Room attribution summary now
  counts distinct subscriptions with a refunded transaction (`apple_transactions.revoked_at`)
  instead of reading the subscription summary flag, so a refunded period is still
  reported when an older period remains active.

## Missed renewal: how it is caught

Today the Worker only learns about renewals from two sources: App Store Server
Notifications V2 at `/api/apple/notifications` (verified Apple JWS) and an
explicit restore from the app (`POST /api/app/transactions`). If a renewal
notification is lost, rejected, or the notification URL is not configured, no
server call happens and the member stays `expired` after `expires_at`.

Decision: the catch-up is a server-side status check, not a client promise.

1. **Notification delivery (no new secret).** Confirm the owner step already
   listed in `ios-app/RELEASE.md`: App Store Connect → App Information → App
   Store Server Notifications, Production URL and Sandbox URL both
   `https://app.cgaathletics.fit/api/apple/notifications`, **Version 2**. This
   endpoint exists and verifies Apple signatures. If notifications are being
   missed because the URL is unset, this fixes it. It is an owner dashboard
   step, not a code or secret change.
2. **Scheduled status reconciliation (needs an Apple key, not activated here).**
   The hourly Worker cron now calls `reconcileAppleMemberships` (in
   `membership.mjs`). It is **inactive** until all three In-App Purchase key
   secrets exist in the Worker environment. When active, it selects linked
   subscriptions with `auto_renew = 1` that are in billing retry or expire
   within 6 hours or expired within the last 3 days (Production, or Sandbox
   only for designated test accounts), calls App Store Server API
   `GET https://api.storekit.itunes.apple.com/inApps/v1/subscriptions/{transactionId}`
   (Sandbox host for Sandbox subscriptions), verifies the signed response with
   the same JWS verification, and applies the latest transaction through the
   same `applyVerifiedTransaction` path and Sandbox gating. A failed or
   invalid response changes nothing (fail closed). Synthetic-vector tests live
   in `test-harness/apple-sandbox-gating-311.test.mjs`.

Owner steps for step 2, only when the owner approves activating it:
create an In-App Purchase key in App Store Connect → Users and Access → Keys →
In-App Purchase, then save these secrets in the Worker environment (exact
names; none exist today):

- `APPLE_APP_STORE_SERVER_ISSUER_ID` — the Issuer ID shown above the keys list.
- `APPLE_APP_STORE_SERVER_KEY_ID` — the Key ID of the In-App Purchase key.
- `APPLE_APP_STORE_SERVER_PRIVATE_KEY` — the full `.p8` private key contents.

No key was created or added in this work. Without all three secrets the
reconciliation job does nothing. Billing and store settings are unchanged.

## Sandbox purchases: gated to designated test and App Review accounts

Implemented (owner directive, 2026-12-30 evening ET): Sandbox-derived
entitlement is granted only to accounts explicitly designated as test or App
Review accounts (`accounts.test_account = 1`). Every new app account starts
with `test_account = 0`. No email address or domain grants test status:
including `@cgaathletics.fit` and `*.test`. The owner designates each test or
App Review account by hand (`UPDATE accounts SET test_account = 1`); this is
the only way to allow Sandbox purchases. The earlier `@cgaathletics.fit`
registration shortcut is removed (Issue #311 audit correction). Existing
accounts already marked `test_account = 1` keep their flag; no data migration
changes member rows. Synthetic test fixtures mark their accounts explicitly.

- **Transactions route (`POST /api/app/transactions`):** a Sandbox item for an
  ordinary production account is recorded unlinked and skipped, so other items
  in the same request still apply. The route returns 403 `SANDBOX_NOT_ALLOWED`
  only when the request applied no Production transaction (for example a
  Sandbox-only list). The iOS app drops a refused Sandbox-only pending list so
  it cannot block a later Production purchase or retry forever.
- **Notifications (`POST /api/apple/notifications`):** a Sandbox notification
  for an ordinary account is recorded (Apple gets 200, no retries) but the
  subscription is unlinked and never grants access. An old Sandbox row linked
  to an ordinary account is unlinked when seen.
- **Read side (`membershipFor`):** Sandbox subscription rows are ignored for
  any account without `test_account = 1`, so pre-existing rows also fail
  closed. Production subscriptions, trials, refunds and restores are unchanged.
- **Reconciliation safety:** the status check passes `null` as the owner so
  an account deleted while the Apple request is open stays unlinked and a
  restore to a new account works (#311 criterion 4). The hourly batch is 4
  subscriptions and skips the attribution lookups (already recorded when the
  subscription was first stored). It rotates by `last_checked_at` so rows
  stuck in billing retry cannot starve other members; a test with more stuck
  rows than the batch size proves the next hourly run checks the rest.
  Cloudflare's limits pages (checked 2026-12-31) list 1,000 D1 queries and 50
  external fetch subrequests per Worker invocation on the Free plan; a full
  batch stays well under both and a test counts the D1 queries.
- **Tests:** `test-harness/apple-sandbox-gating-311.test.mjs` covers designated
  test and App Review access, self-registered `*.test` refusal, ordinary
  refusal by both routes, mixed Sandbox/Production batch orders and retries,
  legacy linked rows, unchanged Production flow, forged notifications, a
  deletion during an open status check, the reconciliation query cap, and the
  inactive/active reconciliation paths with synthetic Apple-signed vectors.
  `test-harness/ios-app-flow.check.mjs` covers the pending-list behavior.

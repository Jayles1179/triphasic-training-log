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
   For a subscription that is about to expire or is `expired`/`billing_retry`
   and has `auto_renew = 1`, a scheduled Worker job (Cron Trigger, for example
   every few hours and around `expires_at`) calls App Store Server API
   `GET https://api.storekit.itunes.apple.com/inApps/v1/subscriptions/{transactionId}`
   ("Get All Subscription Statuses"), verifies the signed response with the same
   JWS verification, and applies the latest transaction through the same
   `applyVerifiedTransaction` path. This is a separate change and is **not**
   active in this PR.

Owner steps for step 2, only when the owner approves that separate work:
create an In-App Purchase key in App Store Connect → Users and Access → Keys →
In-App Purchase, then save these secrets in the Worker environment (exact
names; none exist today and this PR does not read them):

- `APPLE_APP_STORE_SERVER_ISSUER_ID` — the Issuer ID shown above the keys list.
- `APPLE_APP_STORE_SERVER_KEY_ID` — the Key ID of the In-App Purchase key.
- `APPLE_APP_STORE_SERVER_PRIVATE_KEY` — the full `.p8` private key contents.

No key was created or added in this PR. No scheduled job was enabled. Billing
and store settings are unchanged.

## Sandbox purchases: written recommendation (no policy change made)

Current behavior: a Sandbox purchase (`environment = "Sandbox"`) is stored and
entitlement is computed the same way as Production, so any ordinary production
account that completes a Sandbox purchase gets access in production. The
business dashboard already counts Sandbox subscriptions apart and excludes them
from revenue, but access is not gated.

Recommendation for the owner (not implemented here):

- **Who may use Sandbox purchases:** only accounts explicitly marked as review
  or test accounts (`accounts.test_account = 1`, for example App Review reviewers
  and internal TestFlight testers using synthetic accounts). App Review and
  TestFlight need Sandbox purchases to complete, so those accounts must keep
  receiving access.
- **Why:** App Review cannot buy a real Production subscription and TestFlight
  builds run against Sandbox. Ordinary production accounts must not get access
  from a free Sandbox purchase, because Sandbox purchases cost nothing and would
  otherwise be a free-access path in production.
- **Suggested future rule:** treat Sandbox transactions as entitled only when the
  linked account has `test_account = 1`; for other accounts store the Sandbox
  transaction for records but report no entitlement (and do not link it as a
  live paid membership). This needs an owner decision and its own change with
  tests; this PR does not change production gating.

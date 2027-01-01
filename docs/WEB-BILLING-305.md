# Web billing corrections (Issue #305)

Scope: the six findings from Claude's review on #305 (comment 8245991367), plus
API version pinning, the deleted-account invoice path and reconciliation
rotation. Stripe sandbox only (`livemode=false`); production billing stays off
without the Worker secrets. No new service or cost.

## What changed

1. **Disputes and charge links.** `invoice.paid` links the invoice payment
   through Invoice Payments (`GET /v1/invoice_payments?invoice=...`), the
   invoice `payment_intent` field or the old `charge` field.
   `web_billing_charges` records each payment with its billing period. The
   subscription is read from `invoice.parent.subscription_details.subscription`
   as well as the older top-level field. A Dispute resolves the payment by
   charge or PaymentIntent (asking Stripe for a Charge's PaymentIntent if
   needed) and puts the member in `disputed`.
2. **Refunds per payment and period.** A refund is stored on the individual
   payment row. Access ends only when the most recent paid period is refunded;
   refunding an earlier month while a later month is paid keeps access.
3. **Authoritative event ordering.** Subscription, invoice, refund and dispute
   events fetch the current Stripe subscription with
   `GET /v1/subscriptions/{id}` and apply that state. Events are no longer
   ordered by `event.created`, so a late event with an equal second cannot lock
   out a paying member.
4. **Bounded missed-webhook reconciliation.** The existing hourly scheduled job
   calls `reconcileWebMemberships`: it checks up to 8 open linked subscriptions
   per run and rotates by `last_checked_at` (recorded in a `finally` block for
   every selected row, including 404 and error rows). Checked against
   Cloudflare's limits pages on 2026-12-31: Free plan 1,000 D1 queries and 50
   external fetch subrequests per invocation; a full batch uses 8 Stripe GETs
   and about 46 D1 queries in the budget test.
5. **Trial eligibility disclosure.** `/subscribe` uses `trialEligible`. A
   member who already used the trial sees "Your account is not eligible for a
   free trial", a first charge today, and no 7-day trial or day 8 text.
   Checkout sends no `trial_period_days` for that member. The retained
   confirmation for a non-trial member says "no free trial".
6. **Browser cancellation.** Signed-in members can cancel or open the billing
   portal from `/subscribe` with ordinary forms (`POST /subscribe/cancel`,
   `POST /subscribe/portal`). The posts require a same-origin Origin or Referer
   and the session cookie is HttpOnly and SameSite=Lax.

Also: all Stripe requests send `Stripe-Version: 2026-12-16.endive`; the webhook
refuses events with a different `api_version`; current-format fixtures use the
same version. `invoice.paid` for a deleted account now reads the subscription
from `parent.subscription_details.subscription` and cancels it. The Apple hourly
reconciliation rotates by `last_checked_at` so billing-retry rows cannot starve
other members (#330 review).

## Audit corrections on cf3d334d (2026-12-31)

The second #331 audit found retry, ordering and late-event gaps. Fixed on the
same branch with regression checks in `web-billing-findings-305.test.mjs`:

- An invoice outcome row is saved last, after all Stripe calls and local
  writes, so a failed attempt leaves no row and Stripe's retry runs again
  (including the deleted-account cancel).
- A failed Invoice Payments lookup returns 500 instead of an empty list.
- When Stripe's subscription fetch succeeds, its status and period end are
  authoritative; a late older `invoice.paid` cannot overwrite them.
- Subscription events, invoices and hourly reconciliation share one linking
  path with the same eligibility, conflict, duplicate and used-trial checks.
- A refund or dispute that arrives before its `invoice.paid` is kept on a
  placeholder payment row and applied when the payment links.
- Web reconciliation records `last_checked_at` in `finally` so 404 and error
  rows cannot starve other rows.

**Owner action before billing is enabled (N1):** pin the Stripe test-mode
webhook endpoint to API version `2026-12-16.endive`. The webhook refuses any
other `api_version`, so an unpinned endpoint would return 400 for every event.

## Audit corrections on ed15a441 (2026-12-31)

The third #331 audit found late-event and failed-lookup gaps in dispute and
failed-payment handling. Fixed on the same branch with regression checks F8a
to F8e in `web-billing-findings-305.test.mjs`:

- Dispute events apply the dispute's current Stripe status, not the event
  snapshot. A late `charge.dispute.created` cannot reopen a closed dispute;
  `won` and `warning_closed` both clear the hold.
- `resolveStripePayment` ignores only a 404 charge lookup. Other errors return
  500 so Stripe retries instead of losing a charge-only dispute.
- A late `invoice.payment_failed` for a different invoice keeps the fetched
  Stripe subscription status when that fetch succeeded.
- The dispute hold is recomputed from all of the subscription's payment rows,
  so winning one of two open disputes keeps the hold.
- `0006_web_billing_corrections.sql` now also adds
  `web_subscriptions.last_checked_at` (the Worker already adds it at runtime).

## Legal wording flagged for Matt

Trial copy (signed-in consent page `/subscribe`): "7-day free trial for eligible
new subscribers. The first charge is $7.99 (USD) on day 8 after you start the
trial (today is <date>; first charge <date>)." and the non-eligible copy: "Your
account is not eligible for a free trial. The trial was already used or is not
offered. Your first charge is $7.99 (USD) today, <date>, when you continue to
secure checkout."

Cancellation copy (same page and manage-membership card): "Cancel any time on
this page or in Profile in the app. Cancelling keeps access until the end of
the period you paid for. No cancellation fee." and "Cancel at the end of the
period you paid for. You keep access until then. No cancellation fee." or for a
past-due/unpaid failed payment: "Cancel now. Your membership stops and no
further payments are taken."

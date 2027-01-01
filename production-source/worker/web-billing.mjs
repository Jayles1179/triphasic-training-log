// --- CGA Athletics web memberships (Stripe hosted Checkout, test mode) ----
// Concatenated into the Worker bundle ahead of worker/membership.mjs.
//
// Scope: hosted Checkout, signed webhooks, entitlement and a pre-consent
// screen. $7.99/month and the 7-day trial are unchanged. Off by default:
// without STRIPE_SECRET_KEY (sk_test_ only), STRIPE_WEBHOOK_SECRET and
// STRIPE_PRICE_ID the routes refuse and no Checkout session is created.
// Card data never reaches this Worker; Stripe hosts checkout and sends
// signed events. Live keys and live-mode events are refused by design.
// Paid access is recorded ONLY from a verified Stripe webhook signature.

const WEB_PRICE_USD = 7.99;
const WEB_TRIAL_DAYS = 7;
// One Stripe API version for every server-to-server request and the webhook
// endpoint (Refs #305 finding on API version pinning).
const WEB_STRIPE_API_VERSION = "2026-12-16.endive";
// Bounded hourly reconciliation for missed Stripe webhooks. Checked against
// Cloudflare's limits pages (2026-12-31): D1 allows 1,000 queries per Worker
// invocation on the Free plan, and Workers Free allows 50 external fetch
// subrequests per invocation (D1 queries use a separate internal budget).
// One hourly scheduled run uses about 4 baseline D1 queries, 1 selection
// query, 1 external Stripe GET and about 6 D1 queries per subscription status
// check. A batch of 8 uses 8 external GETs and about 55 D1 queries, leaving
// room for tracker maintenance and the Apple reconciliation job under both
// caps ($0, no new schedule).
const WEB_RECONCILE_BATCH = 8;
const STRIPE_SIGNATURE_TOLERANCE_SECONDS = 300;
// A hosted Checkout Session cannot stay open longer than 24 hours.
const WEB_CHECKOUT_SESSION_MAX_AGE_MS = 24 * 60 * 60 * 1000;

function webBillingConfig(env) {
  const secretKey = typeof env.STRIPE_SECRET_KEY === "string" ? env.STRIPE_SECRET_KEY.trim() : "";
  const webhookSecret = typeof env.STRIPE_WEBHOOK_SECRET === "string" ? env.STRIPE_WEBHOOK_SECRET.trim() : "";
  const priceId = typeof env.STRIPE_PRICE_ID === "string" ? env.STRIPE_PRICE_ID.trim() : "";
  const testKey = secretKey.startsWith("sk_test_");
  const liveKey = secretKey.startsWith("sk_live_") || secretKey.startsWith("rk_live_");
  const enabled = testKey && !liveKey && webhookSecret.length > 0 && priceId.length > 0;
  return {
    enabled,
    mode: enabled ? "test" : null,
    secretKey: enabled ? secretKey : "",
    webhookSecret: enabled ? webhookSecret : "",
    priceId: enabled ? priceId : "",
    priceUsd: WEB_PRICE_USD,
    trialDays: WEB_TRIAL_DAYS
  };
}

let webBillingEnsured = false;
async function ensureWebBilling(env) {
  if (webBillingEnsured) return;
  await ensureAccounts(env);
  for (const sql of [
    `CREATE TABLE IF NOT EXISTS web_subscriptions (
      stripe_subscription_id TEXT PRIMARY KEY,
      stripe_customer_id TEXT,
      user_id TEXT,
      price_id TEXT NOT NULL,
      status TEXT NOT NULL,
      environment TEXT NOT NULL CHECK (environment IN ('test')),
      trial_start INTEGER,
      trial_end INTEGER,
      current_period_end INTEGER,
      cancel_at_period_end INTEGER NOT NULL DEFAULT 0,
      ever_trial INTEGER NOT NULL DEFAULT 0,
      paid_periods INTEGER NOT NULL DEFAULT 0,
      payment_failed_at INTEGER,
      refunded_at INTEGER,
      disputed_at INTEGER,
      canceled_at INTEGER,
      duplicate_of TEXT,
      last_event_created INTEGER NOT NULL DEFAULT 0,
      last_checked_at TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL)`,
    "CREATE INDEX IF NOT EXISTS web_subscriptions_user ON web_subscriptions (user_id)",
    "CREATE INDEX IF NOT EXISTS web_subscriptions_customer ON web_subscriptions (stripe_customer_id)",
    `CREATE TABLE IF NOT EXISTS web_trial_claims (
      user_id TEXT PRIMARY KEY,
      claimed_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS web_checkout_attempts (
      user_id TEXT PRIMARY KEY,
      attempt_key TEXT NOT NULL,
      session_id TEXT,
      session_url TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS web_billing_events (
      event_id TEXT PRIMARY KEY,
      event_type TEXT NOT NULL,
      created INTEGER NOT NULL,
      received_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS web_billing_invoices (
      invoice_id TEXT PRIMARY KEY,
      stripe_subscription_id TEXT,
      user_id TEXT,
      amount_paid INTEGER NOT NULL DEFAULT 0,
      paid_at INTEGER,
      outcome TEXT NOT NULL DEFAULT 'failed',
      created_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS web_billing_charges (
      charge_id TEXT PRIMARY KEY,
      payment_intent_id TEXT,
      stripe_subscription_id TEXT,
      user_id TEXT,
      invoice_id TEXT,
      amount INTEGER NOT NULL DEFAULT 0,
      paid_at INTEGER,
      period_start INTEGER,
      period_end INTEGER,
      refunded_at INTEGER,
      refunded_amount INTEGER NOT NULL DEFAULT 0,
      disputed_at INTEGER,
      created_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS web_billing_audit (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      action TEXT NOT NULL,
      user_id TEXT,
      stripe_subscription_id TEXT,
      detail TEXT,
      created_at TEXT NOT NULL)`
  ]) await env.DB.prepare(sql).run();
  // Additive columns for databases created before the #305 corrections
  // (per-payment and per-period refund/dispute tracking). One PRAGMA keeps
  // the cold-start query count low for the hourly scheduled budget.
  const existingColumns = new Set();
  try {
    const info = await env.DB.prepare("PRAGMA table_info(web_billing_charges)").all();
    for (const column of info?.results ?? []) existingColumns.add(String(column.name));
  } catch { /* fall through to ALTER attempts */ }
  for (const [column, definition] of [
    ["payment_intent_id", "TEXT"], ["invoice_id", "TEXT"], ["amount", "INTEGER NOT NULL DEFAULT 0"],
    ["paid_at", "INTEGER"], ["period_start", "INTEGER"], ["period_end", "INTEGER"],
    ["refunded_at", "INTEGER"], ["refunded_amount", "INTEGER NOT NULL DEFAULT 0"], ["disputed_at", "INTEGER"]
  ]) {
    if (existingColumns.has(column)) continue;
    try { await env.DB.prepare(`ALTER TABLE web_billing_charges ADD COLUMN ${column} ${definition}`).run(); } catch { /* race: column exists */ }
  }
  // Reconciliation rotates on last_checked_at (recorded for every selected
  // row, including 404 and error rows) so stuck rows cannot fill every batch.
  const subscriptionColumns = new Set();
  try {
    const info = await env.DB.prepare("PRAGMA table_info(web_subscriptions)").all();
    for (const column of info?.results ?? []) subscriptionColumns.add(String(column.name));
  } catch { /* fall through to ALTER attempt */ }
  if (!subscriptionColumns.has("last_checked_at")) {
    try { await env.DB.prepare("ALTER TABLE web_subscriptions ADD COLUMN last_checked_at TEXT").run(); } catch { /* race: column exists */ }
  }
  for (const sql of [
    "CREATE INDEX IF NOT EXISTS web_billing_charges_payment_intent ON web_billing_charges (payment_intent_id)",
    "CREATE INDEX IF NOT EXISTS web_billing_charges_subscription ON web_billing_charges (stripe_subscription_id)"
  ]) await env.DB.prepare(sql).run();
  webBillingEnsured = true;
}

async function webAudit(env, action, userId, subscriptionId, detail = null) {
  try {
    await env.DB.prepare(`INSERT INTO web_billing_audit
      (action, user_id, stripe_subscription_id, detail, created_at) VALUES (?, ?, ?, ?, ?)`)
      .bind(action, userId ?? null, subscriptionId ?? null, detail === null ? null : String(detail).slice(0, 200), new Date().toISOString()).run();
  } catch { /* audit must never break billing */ }
}

// Stripe timestamps are Unix seconds; local records use milliseconds.
const stripeMs = value => {
  const n = Number(value ?? 0);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n < 1e11 ? Math.round(n * 1000) : Math.round(n);
};
// Newer Stripe API versions move current_period_end from the subscription
// object onto each subscription item; read both shapes.
const stripePeriodEnd = object => stripeMs(object?.current_period_end) ??
  stripeMs(object?.items?.data?.[0]?.current_period_end);

// Status mapping. Entitled states match the Apple entitlement model.
const WEB_ENTITLED_STATES = new Set(["trial", "active", "cancelled_active"]);
// A web membership can be cancelled while Stripe still has it open. This
// includes refunded and disputed rows: Stripe keeps billing those until the
// subscription is actually stopped.
const WEB_CANCELLABLE_STATES = new Set(["trial", "active", "billing_retry", "refunded", "disputed"]);
function webStripeOpen(row) {
  return !!row && !["canceled", "incomplete_expired"].includes(String(row.status ?? ""));
}
function webCancelAvailable(row, state = webSubscriptionState(row)) {
  return webStripeOpen(row) && !row.duplicate_of && !row.cancel_at_period_end && WEB_CANCELLABLE_STATES.has(state);
}
function webSubscriptionState(row, now = Date.now()) {
  if (!row || row.duplicate_of) return "none";
  if (row.disputed_at) return "disputed";
  if (row.refunded_at) return "refunded";
  const status = String(row.status ?? "");
  const periodEnd = Number(row.current_period_end ?? 0);
  const trialEnd = Number(row.trial_end ?? 0);
  if (status === "past_due" || status === "unpaid") return "billing_retry";
  if (status === "canceled" || status === "incomplete_expired") {
    // A failed payment keeps training closed even if a cancellation event
    // still carries the old period end.
    if (status === "incomplete_expired" || row.payment_failed_at) return "expired";
    return periodEnd > now ? "cancelled_active" : "expired";
  }
  if (status === "incomplete") return "billing_retry";
  if (status === "trialing" && trialEnd > now) return "trial";
  if (status === "active" || status === "trialing") {
    if (row.cancel_at_period_end) return periodEnd > now ? "cancelled_active" : "expired";
    return periodEnd && periodEnd <= now ? "expired" : "active";
  }
  if (status === "paused") return "expired";
  return "expired";
}

async function webMembershipFor(env, userId, now = Date.now()) {
  const config = webBillingConfig(env);
  if (!config.enabled || !userId) return null;
  await ensureWebBilling(env);
  const {results} = await env.DB.prepare(
    "SELECT * FROM web_subscriptions WHERE user_id = ? AND environment = 'test' AND duplicate_of IS NULL ORDER BY current_period_end DESC")
    .bind(userId).all();
  if (!results.length) return null;
  let best = null, bestState = "none";
  for (const row of results) {
    const state = webSubscriptionState(row, now);
    if (!best || STATE_RANK[state] > STATE_RANK[bestState]) { best = row; bestState = state; }
  }
  return {
    state: bestState,
    entitled: WEB_ENTITLED_STATES.has(bestState),
    provider: "web",
    productId: best?.price_id ?? null,
    environment: "Test",
    expiresAt: best?.current_period_end ? new Date(Number(best.current_period_end)).toISOString() : null,
    graceExpiresAt: null,
    autoRenew: best ? !best.cancel_at_period_end : null,
    trial: bestState === "trial",
    cancelAtPeriodEnd: best ? !!best.cancel_at_period_end : false,
    stripeStatus: best?.status ?? null,
    canCancel: best ? webCancelAvailable(best, bestState) : false,
    stripeSubscriptionId: best?.stripe_subscription_id ?? null
  };
}

// A member can have one active web membership and cannot stack one on an
// active Apple subscription. Returns the blocking reason, or null.
async function webMembershipConflict(env, userId, now = Date.now()) {
  await ensureWebBilling(env);
  const apple = await env.DB.prepare(
    "SELECT * FROM apple_subscriptions WHERE user_id = ? ORDER BY expires_at DESC").bind(userId).all();
  for (const row of apple.results) {
    if (ENTITLED_STATES.has(subscriptionState(row, now))) return "APPLE_MEMBERSHIP_ACTIVE";
  }
  const {results} = await env.DB.prepare(
    "SELECT * FROM web_subscriptions WHERE user_id = ? AND duplicate_of IS NULL").bind(userId).all();
  for (const row of results) {
    const state = webSubscriptionState(row, now);
    if (["trial", "active", "cancelled_active", "billing_retry"].includes(state)) return "WEB_MEMBERSHIP_ACTIVE";
    // A refunded or disputed subscription is still an open Stripe
    // subscription: keep blocking a second checkout until Stripe stops
    // billing it (canceled or incomplete_expired).
    if (["refunded", "disputed"].includes(state) &&
        !["canceled", "incomplete_expired"].includes(String(row.status ?? ""))) return "WEB_MEMBERSHIP_ACTIVE";
  }
  return null;
}

async function webTrialEligible(env, userId) {
  await ensureWebBilling(env);
  const claimed = await env.DB.prepare("SELECT 1 AS used FROM web_trial_claims WHERE user_id = ?").bind(userId).first();
  return !claimed;
}

async function webBillingPublic(env, userId, options = {}) {
  const config = webBillingConfig(env);
  if (!config.enabled) return {enabled:false};
  const conflict = await webMembershipConflict(env, userId);
  const trialEligible = await webTrialEligible(env, userId);
  let blockedBy = conflict;
  if (!blockedBy && options.checkCheckout) {
    try {
      const inspection = await inspectRecentCheckoutSessions(env, userId);
      if (inspection.confirming) blockedBy = "PAYMENT_CONFIRMING";
    } catch {
      blockedBy = "CHECKOUT_UNAVAILABLE";
    }
  }
  const active = await env.DB.prepare(
    "SELECT * FROM web_subscriptions WHERE user_id = ? AND duplicate_of IS NULL ORDER BY current_period_end DESC")
    .bind(userId).all();
  const current = active.results[0] ?? null;
  const currentState = current ? webSubscriptionState(current) : "none";
  return {
    enabled:true, provider:"stripe", mode:"test",
    priceUsd:WEB_PRICE_USD, trialDays:WEB_TRIAL_DAYS,
    trialEligible, canStart:!blockedBy, blockedBy:blockedBy ?? null,
    hasSubscription:active.results.length > 0,
    canManage:active.results.length > 0,
    canCancel:current ? webCancelAvailable(current, currentState) : false,
    cancelAtPeriodEnd:current ? !!current.cancel_at_period_end : false,
    subscriptionId:current?.stripe_subscription_id ?? null,
    customerId:current?.stripe_customer_id ?? null,
    currentState
  };
}

// ---- Stripe API (server-to-server only; test key only) -------------------
async function stripeRequest(env, method, path, entries = [], idempotencyKey = null) {
  const config = webBillingConfig(env);
  if (!config.enabled) throw Object.assign(new Error("Web membership is not available yet."), {code:"BILLING_UNAVAILABLE", status:503});
  const fetcher = typeof env.STRIPE_FETCH === "function" ? env.STRIPE_FETCH : fetch;
  const base = String(env.STRIPE_API_BASE || "https://api.stripe.com").replace(/\/+$/, "");
  const headers = {Authorization: "Bearer " + config.secretKey, "Stripe-Version": WEB_STRIPE_API_VERSION};
  if (idempotencyKey) headers["Idempotency-Key"] = idempotencyKey;
  let body;
  if (method !== "GET" && method !== "DELETE") {
    const form = new URLSearchParams();
    for (const [key, value] of entries) {
      if (value === undefined || value === null) continue;
      form.append(key, String(value));
    }
    body = form.toString();
    headers["Content-Type"] = "application/x-www-form-urlencoded";
  }
  const response = await fetcher(base + path, {method, headers, body});
  const text = await response.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = {}; }
  if (!response.ok) {
    const message = data?.error?.message ? String(data.error.message).slice(0, 200) : "Payment provider error";
    throw Object.assign(new Error(message), {status:502, stripeStatus:response.status, code:data?.error?.code ?? "STRIPE_ERROR"});
  }
  return data;
}

async function stripeSignatureVerification(payload, header, secret, nowSeconds = Math.floor(Date.now() / 1000)) {
  if (typeof header !== "string" || !header || !secret) return {ok:false, reason:"missing"};
  let timestamp = null;
  const signatures = [];
  for (const part of header.split(",")) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const key = part.slice(0, eq).trim();
    const value = part.slice(eq + 1).trim();
    if (key === "t") timestamp = Number(value);
    else if (key === "v1") signatures.push(value);
  }
  if (!Number.isFinite(timestamp) || timestamp <= 0 || !signatures.length) return {ok:false, reason:"format"};
  if (Math.abs(nowSeconds - timestamp) > STRIPE_SIGNATURE_TOLERANCE_SECONDS) return {ok:false, reason:"stale"};
  const key = await crypto.subtle.importKey("raw", textEncoder.encode(secret), {name:"HMAC", hash:"SHA-256"}, false, ["sign"]);
  const digest = await crypto.subtle.sign("HMAC", key, textEncoder.encode(`${timestamp}.${payload}`));
  const expected = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
  const valid = signatures.some(signature => constantTimeEqual(signature, expected));
  return valid ? {ok:true} : {ok:false, reason:"signature"};
}

// ---- Webhook event processing --------------------------------------------
async function stripeWebhook(request, env) {
  if (request.method !== "POST") return json({error:"Method not allowed"}, 405);
  const config = webBillingConfig(env);
  if (!config.enabled) return json({error:"Web membership is not available yet."}, 503);
  const source = await request.text();
  if (source.length > 200000) return json({error:"Too large"}, 413);
  const verified = await stripeSignatureVerification(source, request.headers.get("Stripe-Signature"), config.webhookSecret);
  if (!verified.ok) {
    return json({error: verified.reason === "stale" ? "Webhook timestamp is stale" : "Invalid webhook signature"}, 401);
  }
  let event;
  try { event = JSON.parse(source); } catch { return json({error:"Invalid JSON"}, 400); }
  if (!event || typeof event.id !== "string" || typeof event.type !== "string") return json({error:"Invalid event"}, 400);
  // Pinned API version: the webhook endpoint is configured for this version.
  if (event.api_version && event.api_version !== WEB_STRIPE_API_VERSION) {
    return json({error:"Unsupported Stripe API version"}, 400);
  }
  // Test mode only. Live-mode events are refused outright.
  if (event.livemode !== false) return json({error:"Live-mode events are not accepted in test mode"}, 400);
  const created = Number.isFinite(Number(event.created)) ? Number(event.created) : 0;
  await ensureWebBilling(env);
  const seen = await env.DB.prepare("SELECT 1 AS seen FROM web_billing_events WHERE event_id = ?").bind(event.id).first();
  if (seen) return json({ok:true, duplicate:true});
  await processStripeEvent(env, event, created);
  await env.DB.prepare("INSERT OR IGNORE INTO web_billing_events (event_id, event_type, created, received_at) VALUES (?, ?, ?, ?)")
    .bind(event.id, event.type, created, new Date().toISOString()).run();
  return json({ok:true});
}

async function stripeSubscriptionRow(env, subscriptionId) {
  if (!subscriptionId) return null;
  return env.DB.prepare("SELECT * FROM web_subscriptions WHERE stripe_subscription_id = ?").bind(subscriptionId).first();
}
function stripeObjectId(value) {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && typeof value.id === "string") return value.id;
  return null;
}
// Current Stripe invoices carry the subscription at
// parent.subscription_details.subscription; older fixtures use subscription.
function stripeInvoiceSubscriptionId(object) {
  return stripeObjectId(object?.subscription)
    ?? stripeObjectId(object?.parent?.subscription_details?.subscription)
    ?? null;
}
function stripePaymentReference(object) {
  return {
    chargeId: stripeObjectId(object?.charge),
    paymentIntentId: stripeObjectId(object?.payment_intent)
  };
}
async function findStripePaymentRow(env, chargeId, paymentIntentId) {
  if (chargeId) {
    const row = await env.DB.prepare(
      "SELECT * FROM web_billing_charges WHERE charge_id = ? OR payment_intent_id = ? LIMIT 1")
      .bind(chargeId, chargeId).first();
    if (row) return row;
  }
  if (paymentIntentId) {
    const row = await env.DB.prepare(
      "SELECT * FROM web_billing_charges WHERE charge_id = ? OR payment_intent_id = ? LIMIT 1")
      .bind(paymentIntentId, paymentIntentId).first();
    if (row) return row;
  }
  return null;
}
// A Dispute or Charge can name a charge whose invoice payment only stored the
// PaymentIntent (or the other way around). Resolve the link in both
// directions, asking Stripe for the charge's PaymentIntent when needed.
async function resolveStripePayment(env, object) {
  const ref = stripePaymentReference(object);
  let row = await findStripePaymentRow(env, ref.chargeId, ref.paymentIntentId);
  let paymentIntentId = ref.paymentIntentId ?? row?.payment_intent_id ?? null;
  if (!row && ref.chargeId) {
    try {
      const charge = await stripeRequest(env, "GET", `/v1/charges/${encodeURIComponent(ref.chargeId)}`);
      const fromCharge = stripeObjectId(charge?.payment_intent);
      if (fromCharge) {
        paymentIntentId = fromCharge;
        row = await findStripePaymentRow(env, null, fromCharge);
      }
    } catch (error) {
      // Ignore only a 404 (charge not found). Any other error returns 500 so
      // Stripe retries instead of the dispute or refund being lost (#305).
      if (error?.stripeStatus !== 404) throw error;
      /* fall back to the subscription lookup below */
    }
  }
  return {row, chargeId: ref.chargeId, paymentIntentId};
}
async function stripeSubscriptionForObject(env, object) {
  if (!object) return null;
  const invoiceSubscriptionId = stripeInvoiceSubscriptionId(object);
  if (invoiceSubscriptionId) return stripeSubscriptionRow(env, invoiceSubscriptionId);
  if (object.object === "subscription" && object.id) return stripeSubscriptionRow(env, object.id);
  const invoiceId = stripeObjectId(object.invoice);
  if (invoiceId) {
    const invoice = await env.DB.prepare("SELECT stripe_subscription_id FROM web_billing_invoices WHERE invoice_id = ?").bind(invoiceId).first();
    if (invoice?.stripe_subscription_id) return stripeSubscriptionRow(env, invoice.stripe_subscription_id);
  }
  const ref = stripePaymentReference(object);
  if (ref.chargeId || ref.paymentIntentId) {
    const payment = await findStripePaymentRow(env, ref.chargeId, ref.paymentIntentId);
    if (payment?.stripe_subscription_id) return stripeSubscriptionRow(env, payment.stripe_subscription_id);
  }
  const customer = stripeObjectId(object.customer);
  if (customer) {
    return env.DB.prepare("SELECT * FROM web_subscriptions WHERE stripe_customer_id = ? AND duplicate_of IS NULL ORDER BY current_period_end DESC").bind(customer).first();
  }
  return null;
}
// Fetch the authoritative Stripe subscription state. Webhook processing and
// the hourly reconciliation both apply this instead of ordering events by
// event.created (Stripe says event.created is not an ordering guarantee).
async function fetchStripeSubscription(env, subscriptionId) {
  if (!subscriptionId) return null;
  try {
    const subscription = await stripeRequest(env, "GET", `/v1/subscriptions/${encodeURIComponent(subscriptionId)}`);
    if (!subscription || subscription.object === "subscription" && subscription.livemode === true) return null;
    if (subscription?.environment === "live") return null;
    return subscription;
  } catch (error) {
    if (error?.stripeStatus === 404) return null;
    throw error;
  }
}
// Fetch the dispute's current Stripe status. A late or replayed event snapshot
// must not reopen a closed dispute, and both won and warning_closed clear the
// hold (#305 audit findings 1 and 2).
async function fetchStripeDispute(env, disputeId) {
  if (!disputeId) return null;
  try {
    const dispute = await stripeRequest(env, "GET", `/v1/disputes/${encodeURIComponent(disputeId)}`);
    if (dispute?.livemode === true) return null;
    return dispute;
  } catch (error) {
    if (error?.stripeStatus === 404) return null;
    throw error;
  }
}
async function stripeInvoicePaymentsFor(env, invoiceId) {
  if (!invoiceId) return [];
  // Let a failed lookup throw so the webhook returns 500 and Stripe retries.
  // Hiding the error would acknowledge the event with no payment linked (#305).
  const list = await stripeRequest(env, "GET", `/v1/invoice_payments?invoice=${encodeURIComponent(invoiceId)}`);
  return Array.isArray(list?.data) ? list.data : [];
}
// Link an invoice to its payment (Charge or PaymentIntent) so refunds and
// disputes can be matched to the individual payment and billing period.
async function recordStripeInvoicePayment(env, {subscriptionId, userId, invoiceId, chargeId, paymentIntentId, amount, paidAt, periodStart, periodEnd, now}) {
  if (!subscriptionId || (!chargeId && !paymentIntentId)) return;
  const existing = await findStripePaymentRow(env, chargeId, paymentIntentId);
  if (existing) {
    await env.DB.prepare(`UPDATE web_billing_charges SET
        payment_intent_id = COALESCE(?, payment_intent_id),
        stripe_subscription_id = COALESCE(stripe_subscription_id, ?),
        user_id = COALESCE(user_id, ?), invoice_id = COALESCE(invoice_id, ?),
        amount = CASE WHEN ? > 0 THEN ? ELSE amount END,
        paid_at = COALESCE(paid_at, ?), period_start = COALESCE(period_start, ?),
        period_end = COALESCE(period_end, ?) WHERE charge_id = ?`)
      .bind(paymentIntentId ?? existing.payment_intent_id ?? null, subscriptionId, userId ?? null,
        invoiceId ?? null, Number(amount ?? 0), Number(amount ?? 0), paidAt ?? null,
        periodStart ?? null, periodEnd ?? null, existing.charge_id).run();
    return;
  }
  await env.DB.prepare(`INSERT OR IGNORE INTO web_billing_charges
      (charge_id, payment_intent_id, stripe_subscription_id, user_id, invoice_id, amount, paid_at, period_start, period_end, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
    .bind(chargeId || paymentIntentId, paymentIntentId ?? null, subscriptionId, userId ?? null,
      invoiceId ?? null, Number(amount ?? 0), paidAt ?? null, periodStart ?? null, periodEnd ?? null, now).run();
}
async function stripePaymentRowsFor(env, subscriptionId) {
  const {results} = await env.DB.prepare(
    "SELECT * FROM web_billing_charges WHERE stripe_subscription_id = ? ORDER BY COALESCE(period_end, 0) DESC, COALESCE(paid_at, 0) DESC, charge_id DESC")
    .bind(subscriptionId).all();
  return results ?? [];
}
// A refund only ends access when the most recent paid period is refunded.
// Refunding an earlier payment while a later payment covers access leaves the
// membership active (Refs #305 finding 2).
async function recomputeWebRefundHold(env, subscriptionId, now) {
  const rows = await stripePaymentRowsFor(env, subscriptionId);
  if (!rows.length) return null;
  const latest = rows[0];
  const hold = latest && latest.refunded_at !== null && latest.refunded_at !== undefined
    ? Number(latest.refunded_at) : null;
  await env.DB.prepare("UPDATE web_subscriptions SET refunded_at = ?, updated_at = ? WHERE stripe_subscription_id = ?")
    .bind(hold, now, subscriptionId).run();
  return hold;
}

async function stripeUserEligibleForWeb(env, userId) {
  if (!userId) return false;
  const row = await env.DB.prepare("SELECT user_id, source, underage, age_eligible, disabled FROM accounts WHERE user_id = ?").bind(userId).first();
  return !!(row && !row.disabled && !row.underage && row.age_eligible === 1 && row.source === "app");
}
async function stripeAccountExists(env, userId) {
  if (!userId) return false;
  const row = await env.DB.prepare("SELECT user_id FROM accounts WHERE user_id = ?").bind(userId).first();
  return !!row;
}
// A subscription event that names a deleted account must never leave Stripe
// billing a member with no account here. Cancel it and fail the webhook if
// Stripe cannot confirm, so Stripe retries.
async function cancelStripeSubscriptionForDeletedAccount(env, subscriptionId) {
  try {
    await stripeRequest(env, "DELETE", `/v1/subscriptions/${encodeURIComponent(subscriptionId)}`);
  } catch (error) {
    if (error?.stripeStatus === 404) return;
    await webAudit(env, "deleted-account subscription cancel failed", null, subscriptionId, error?.code ?? null);
    throw Object.assign(new Error("Deleted-account subscription cancellation failed"), {code:"DELETED_ACCOUNT_CANCEL_FAILED"});
  }
  await webAudit(env, "deleted-account subscription cancelled", null, subscriptionId, null);
}
async function recordCanceledStripeSubscription(env, subscriptionId, object, created, now) {
  const existing = await stripeSubscriptionRow(env, subscriptionId);
  const priceId = object?.items?.data?.[0]?.price?.id ?? existing?.price_id ?? webBillingConfig(env).priceId;
  const customer = typeof object?.customer === "string" ? object.customer : object?.customer?.id ?? existing?.stripe_customer_id ?? null;
  const periodEnd = stripePeriodEnd(object) ?? existing?.current_period_end ?? null;
  const canceledAt = Number(object?.canceled_at ?? Math.floor(Date.now() / 1000));
  if (existing) {
    await env.DB.prepare(`UPDATE web_subscriptions SET stripe_customer_id = ?, user_id = NULL, status = 'canceled',
        cancel_at_period_end = 1, current_period_end = COALESCE(?, current_period_end),
        canceled_at = COALESCE(canceled_at, ?), last_event_created = MAX(last_event_created, ?), updated_at = ?
        WHERE stripe_subscription_id = ?`)
      .bind(customer, periodEnd, canceledAt, created, now, subscriptionId).run();
  } else {
    await env.DB.prepare(`INSERT INTO web_subscriptions (stripe_subscription_id, stripe_customer_id, user_id, price_id, status,
        environment, current_period_end, cancel_at_period_end, canceled_at, duplicate_of, last_event_created, created_at, updated_at)
        VALUES (?, ?, NULL, ?, 'canceled', 'test', ?, 1, ?, NULL, ?, ?, ?)`)
      .bind(subscriptionId, customer, priceId, periodEnd, canceledAt, created, now, now).run();
  }
  await webAudit(env, "subscription.cancelled.deleted-account", null, subscriptionId, null);
}

async function stripeTrialClaimUsed(env, userId) {
  if (!userId) return false;
  const claimed = await env.DB.prepare("SELECT 1 AS used FROM web_trial_claims WHERE user_id = ?").bind(userId).first();
  return !!claimed;
}
// Keep a refund or dispute that arrives before its invoice payment link. The
// placeholder row is found and completed by recordStripeInvoicePayment when
// the paid invoice arrives (#305 finding 7).
async function ensureStripePaymentPlaceholder(env, {chargeId, paymentIntentId, subscriptionId = null, userId = null, now}) {
  if (!chargeId && !paymentIntentId) return null;
  const existing = await findStripePaymentRow(env, chargeId, paymentIntentId);
  if (existing) {
    if ((subscriptionId && !existing.stripe_subscription_id) || (userId && !existing.user_id)) {
      await env.DB.prepare(`UPDATE web_billing_charges SET
          payment_intent_id = COALESCE(payment_intent_id, ?),
          stripe_subscription_id = COALESCE(stripe_subscription_id, ?),
          user_id = COALESCE(user_id, ?) WHERE charge_id = ?`)
        .bind(paymentIntentId ?? null, subscriptionId, userId, existing.charge_id).run();
      return (await env.DB.prepare("SELECT * FROM web_billing_charges WHERE charge_id = ?").bind(existing.charge_id).first()) ?? existing;
    }
    return existing;
  }
  const key = chargeId || paymentIntentId;
  await env.DB.prepare(`INSERT OR IGNORE INTO web_billing_charges
      (charge_id, payment_intent_id, stripe_subscription_id, user_id, amount, created_at)
      VALUES (?, ?, ?, ?, 0, ?)`)
    .bind(key, paymentIntentId ?? null, subscriptionId, userId, now).run();
  return (await env.DB.prepare("SELECT * FROM web_billing_charges WHERE charge_id = ?").bind(key).first()) ?? null;
}
// One shared linking and state path for subscription events, invoices and
// hourly reconciliation: same eligibility, conflict, duplicate and used-trial
// checks everywhere (#305 findings 4 and 5). Returns handled=true when the
// caller must stop (deleted account or duplicate subscription).
async function applyStripeSubscriptionState(env, {subscriptionId, authoritative, eventType = "customer.subscription.updated", metadataUser = null, priceId = null, created, now}) {
  const existing = await stripeSubscriptionRow(env, subscriptionId);
  const eventDeleted = eventType === "customer.subscription.deleted";
  if (metadataUser && !(await stripeAccountExists(env, metadataUser))) {
    if (!eventDeleted && String(existing?.status ?? "") !== "canceled") {
      await cancelStripeSubscriptionForDeletedAccount(env, subscriptionId);
    }
    await recordCanceledStripeSubscription(env, subscriptionId, authoritative, created, now);
    return {handled:true, deletedAccount:true, userId:null, subscription: await stripeSubscriptionRow(env, subscriptionId)};
  }
  let userId = existing?.user_id ?? null;
  // Link from Stripe metadata only when the account passes the same checks as
  // checkout; a refused account stays unlinked.
  if (!userId && metadataUser && await stripeUserEligibleForWeb(env, metadataUser)) userId = metadataUser;
  const dupOf = existing?.duplicate_of ?? null;
  if (userId) {
    const others = await env.DB.prepare(
      "SELECT * FROM web_subscriptions WHERE user_id = ? AND stripe_subscription_id <> ? AND duplicate_of IS NULL")
      .bind(userId, subscriptionId).all();
    const activeOther = others.results.find(row => ["trial", "active", "cancelled_active", "billing_retry"].includes(webSubscriptionState(row)));
    const duplicateTarget = activeOther?.stripe_subscription_id ?? dupOf;
    if (duplicateTarget) {
      await upsertStripeSubscription(env, authoritative, subscriptionId, userId, priceId, created, now, duplicateTarget);
      if (!eventDeleted && existing?.status !== "canceled") {
        try { await stripeRequest(env, "DELETE", `/v1/subscriptions/${encodeURIComponent(subscriptionId)}`); }
        catch (error) {
          await webAudit(env, "duplicate subscription cancel failed", userId, subscriptionId, duplicateTarget);
          throw Object.assign(new Error("Duplicate subscription cancellation failed"), {code:"DUPLICATE_CANCEL_FAILED"});
        }
      }
      await webAudit(env, "duplicate subscription blocked", userId, subscriptionId, duplicateTarget);
      return {handled:true, duplicate:true, userId, subscription: await stripeSubscriptionRow(env, subscriptionId)};
    }
  }
  const status = eventDeleted ? "canceled" : String(authoritative.status ?? existing?.status ?? "incomplete");
  const trialStart = stripeMs(authoritative.trial_start) ?? existing?.trial_start ?? null;
  const trialEnd = stripeMs(authoritative.trial_end) ?? existing?.trial_end ?? null;
  const periodEnd = stripePeriodEnd(authoritative) ?? existing?.current_period_end ?? null;
  const cancelAtPeriodEnd = authoritative.cancel_at_period_end ?? existing?.cancel_at_period_end ?? false;
  const everTrial = (existing?.ever_trial ?? 0) || (trialStart || trialEnd || status === "trialing" ? 1 : 0);
  // One free trial per account. A trialing subscription after the account
  // already used its trial is recorded as incomplete without a trial state,
  // whichever event (subscription, invoice or reconciliation) sees it first.
  if (status === "trialing" && userId && !(existing?.ever_trial) && await stripeTrialClaimUsed(env, userId)) {
    await upsertStripeSubscription(env, {...authoritative, status:"incomplete", trial_start:null, trial_end:null}, subscriptionId, userId, priceId, created, now, null);
    await webAudit(env, "second trial refused", userId, subscriptionId, null);
    return {handled:false, trialRefused:true, userId, subscription: await stripeSubscriptionRow(env, subscriptionId)};
  }
  await upsertStripeSubscription(env, {status, trial_start:trialStart, trial_end:trialEnd,
    current_period_end:periodEnd, cancel_at_period_end:cancelAtPeriodEnd, customer:authoritative.customer,
    metadata:authoritative.metadata, trial_used:everTrial}, subscriptionId, userId, priceId, created, now, null);
  if (status === "active") {
    await env.DB.prepare("UPDATE web_subscriptions SET payment_failed_at = NULL WHERE stripe_subscription_id = ?")
      .bind(subscriptionId).run();
  }
  if (status === "past_due" || status === "unpaid") {
    await env.DB.prepare("UPDATE web_subscriptions SET payment_failed_at = COALESCE(payment_failed_at, ?) WHERE stripe_subscription_id = ?")
      .bind(created, subscriptionId).run();
  }
  if (userId && everTrial && status === "trialing") {
    await env.DB.prepare("INSERT OR IGNORE INTO web_trial_claims (user_id, claimed_at) VALUES (?, ?)").bind(userId, now).run();
  }
  if (eventDeleted) {
    await env.DB.prepare("UPDATE web_subscriptions SET canceled_at = COALESCE(canceled_at, ?) WHERE stripe_subscription_id = ?")
      .bind(Number(authoritative.canceled_at ?? Math.floor(Date.now() / 1000)), subscriptionId).run();
  }
  return {handled:false, userId, subscription: await stripeSubscriptionRow(env, subscriptionId)};
}

async function processStripeEvent(env, event, created) {
  const object = event.data?.object ?? {};
  const now = new Date().toISOString();
  if (event.type === "checkout.session.completed") {
    if (object.mode !== "subscription") return;
    const subscriptionId = typeof object.subscription === "string" ? object.subscription : object.subscription?.id;
    if (!subscriptionId) return;
    const userId = object.metadata?.user_id || object.client_reference_id || null;
    const existing = await stripeSubscriptionRow(env, subscriptionId);
    if (userId && !(await stripeAccountExists(env, userId))) {
      await cancelStripeSubscriptionForDeletedAccount(env, subscriptionId);
      await recordCanceledStripeSubscription(env, subscriptionId, object, created, now);
      return;
    }
    // Checkout only links the account. It never advances last_event_created:
    // the slightly older customer.subscription.created and invoice.paid events
    // that follow must still apply, or the paid member stays incomplete.
    const eligibleUser = await stripeUserEligibleForWeb(env, userId);
    const conflict = eligibleUser ? await webMembershipConflict(env, userId) : null;
    const linkUser = eligibleUser && (!conflict || (existing && existing.user_id === userId)) ? userId : null;
    if (existing) {
      if (linkUser && !existing.user_id) {
        await env.DB.prepare("UPDATE web_subscriptions SET user_id = ?, updated_at = ? WHERE stripe_subscription_id = ?")
          .bind(linkUser, now, subscriptionId).run();
      }
      return;
    }
    await env.DB.prepare(`INSERT INTO web_subscriptions (stripe_subscription_id, stripe_customer_id, user_id,
        price_id, status, environment, last_event_created, created_at, updated_at)
        VALUES (?, ?, ?, ?, 'incomplete', 'test', 0, ?, ?)`)
      .bind(subscriptionId, typeof object.customer === "string" ? object.customer : object.customer?.id ?? null,
        linkUser, object.metadata?.price_id || webBillingConfig(env).priceId, now, now).run();
    await webAudit(env, "checkout.session.completed", linkUser, subscriptionId, conflict ?? "linked");
    return;
  }
  if (event.type === "customer.subscription.created" || event.type === "customer.subscription.updated" || event.type === "customer.subscription.deleted") {
    if (!object.id) return;
    if (object.livemode === true || object.environment === "live") return;
    const subscriptionId = String(object.id);
    const existing = await stripeSubscriptionRow(env, subscriptionId);
    // Fetch Stripe's current subscription state instead of ordering events by
    // event.created: equal or old seconds can still arrive late (#305 finding 3).
    const fetched = await fetchStripeSubscription(env, subscriptionId);
    const authoritative = fetched ?? object;
    if (authoritative.livemode === true || authoritative.environment === "live") return;
    const priceId = authoritative.items?.data?.[0]?.price?.id ?? existing?.price_id ?? webBillingConfig(env).priceId;
    const metadataUser = authoritative.metadata?.user_id ?? object.metadata?.user_id ?? null;
    await applyStripeSubscriptionState(env, {subscriptionId, authoritative, eventType: event.type, metadataUser, priceId, created, now});
    return;
  }
  if (event.type === "invoice.paid" || event.type === "invoice.payment_failed") {
    const invoiceSubId = stripeInvoiceSubscriptionId(object);
    let subscription = invoiceSubId ? await stripeSubscriptionRow(env, invoiceSubId) : await stripeSubscriptionForObject(env, object);
    const resolvedSubId = invoiceSubId ?? subscription?.stripe_subscription_id ?? null;
    const invoiceId = object.id ? String(object.id) : null;
    const outcome = event.type === "invoice.paid" ? "paid" : "failed";
    const amountPaid = event.type === "invoice.paid" ? Number(object.amount_paid ?? 0) : 0;
    const paidAt = event.type === "invoice.paid" ? (Number(object.status_transitions?.paid_at ?? object.created ?? 0) || null) : null;
    // Save the invoice outcome last, after every Stripe call and local write
    // succeeds, so a failed attempt leaves no row and Stripe's retry runs the
    // whole handler again (#305 findings 1 and 1b).
    const saveInvoiceOutcome = async (userId = subscription?.user_id ?? null) => {
      if (!invoiceId) return;
      const prior = await env.DB.prepare("SELECT invoice_id, outcome FROM web_billing_invoices WHERE invoice_id = ?").bind(invoiceId).first();
      if (prior) {
        await env.DB.prepare(`UPDATE web_billing_invoices SET outcome = ?, amount_paid = ?, paid_at = ?,
            stripe_subscription_id = COALESCE(stripe_subscription_id, ?), user_id = COALESCE(user_id, ?) WHERE invoice_id = ?`)
          .bind(outcome, amountPaid, paidAt, resolvedSubId, userId ?? null, invoiceId).run();
      } else {
        await env.DB.prepare(`INSERT INTO web_billing_invoices
          (invoice_id, stripe_subscription_id, user_id, amount_paid, paid_at, outcome, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
          .bind(invoiceId, resolvedSubId, userId ?? null, amountPaid, paidAt, outcome, now).run();
      }
    };
    if (invoiceId) {
      const prior = await env.DB.prepare("SELECT invoice_id, outcome FROM web_billing_invoices WHERE invoice_id = ?").bind(invoiceId).first();
      if (prior) {
        // Skip only a repeat of the same outcome. A paid invoice never
        // downgrades, and a failed invoice can later become paid on retry.
        if (prior.outcome === outcome) return;
        if (prior.outcome === "paid" && outcome === "failed") return;
      }
    }
    const invoiceMetadataUser = object.subscription_details?.metadata?.user_id
      ?? object.parent?.subscription_details?.metadata?.user_id
      ?? object.metadata?.user_id ?? null;
    // Fetch the authoritative subscription state (also used below for the
    // deleted-account check when the invoice is the first event we see).
    const fetched = resolvedSubId ? await fetchStripeSubscription(env, resolvedSubId) : null;
    if (fetched && (fetched.livemode === true || fetched.environment === "live")) return;
    if (subscription && ["canceled", "incomplete_expired"].includes(String(subscription.status ?? ""))) {
      await webAudit(env, "invoice.ignored for cancelled subscription", subscription.user_id, subscription.stripe_subscription_id, invoiceId);
      await saveInvoiceOutcome(subscription.user_id);
      return;
    }
    let trialRefused = false;
    if (resolvedSubId && fetched) {
      const priceId = fetched.items?.data?.[0]?.price?.id ?? subscription?.price_id ?? webBillingConfig(env).priceId;
      const applied = await applyStripeSubscriptionState(env, {subscriptionId: resolvedSubId, authoritative: fetched,
        eventType: event.type, metadataUser: invoiceMetadataUser, priceId, created, now});
      subscription = applied.subscription ?? await stripeSubscriptionRow(env, resolvedSubId);
      if (applied.deletedAccount) { await saveInvoiceOutcome(null); return; }
      if (applied.duplicate) { await saveInvoiceOutcome(applied.userId); return; }
      trialRefused = !!applied.trialRefused;
    } else if (invoiceMetadataUser && !(await stripeAccountExists(env, invoiceMetadataUser))) {
      if (resolvedSubId && String(subscription?.status ?? "") !== "canceled") {
        await cancelStripeSubscriptionForDeletedAccount(env, resolvedSubId);
        await recordCanceledStripeSubscription(env, resolvedSubId,
          {...(subscription ?? {}), id: resolvedSubId, customer: object.customer, status:"canceled"}, created, now);
      }
      await saveInvoiceOutcome(null);
      return;
    }
    if (!resolvedSubId) { await saveInvoiceOutcome(subscription?.user_id ?? null); return; }
    if (subscription && ["canceled", "incomplete_expired"].includes(String(subscription.status ?? ""))) {
      await webAudit(env, "invoice.ignored for cancelled subscription", subscription.user_id, subscription.stripe_subscription_id, invoiceId);
      await saveInvoiceOutcome(subscription.user_id);
      return;
    }
    if (event.type === "invoice.paid") {
      // Link the invoice to its payment(s): current invoices have no charge
      // field, so read the PaymentIntent field or Invoice Payments (#305 finding 1).
      // A failed Invoice Payments lookup throws, so the webhook returns 500
      // and Stripe retries before any invoice row is saved.
      const refs = [];
      const chargeId = stripeObjectId(object.charge);
      const paymentIntentId = stripeObjectId(object.payment_intent);
      if (chargeId || paymentIntentId) refs.push({chargeId, paymentIntentId});
      if (!refs.length && invoiceId) {
        for (const payment of await stripeInvoicePaymentsFor(env, invoiceId)) {
          const pay = payment?.payment ?? {};
          const pi = stripeObjectId(pay.payment_intent);
          const ch = stripeObjectId(pay.charge);
          if (pi || ch) refs.push({chargeId: ch, paymentIntentId: pi});
        }
      }
      const period = object.lines?.data?.[0]?.period ?? {};
      const owner = subscription?.user_id ?? null;
      for (const ref of refs) {
        await recordStripeInvoicePayment(env, {
          subscriptionId: resolvedSubId, userId: owner,
          invoiceId, ...ref, amount: amountPaid, paidAt: stripeMs(paidAt),
          periodStart: stripeMs(period.start ?? object.period_start), periodEnd: stripeMs(period.end ?? object.period_end), now
        });
      }
      // A dispute kept on a payment before its invoice arrived now applies.
      const disputed = await env.DB.prepare(
        "SELECT MAX(disputed_at) AS at FROM web_billing_charges WHERE stripe_subscription_id = ?").bind(resolvedSubId).first();
      if (disputed?.at) {
        await env.DB.prepare("UPDATE web_subscriptions SET disputed_at = COALESCE(disputed_at, ?), updated_at = ? WHERE stripe_subscription_id = ?")
          .bind(Number(disputed.at), now, resolvedSubId).run();
        subscription = await stripeSubscriptionRow(env, resolvedSubId);
      }
    }
    if (!subscription) { await saveInvoiceOutcome(null); return; }
    if (["canceled", "incomplete_expired"].includes(String(subscription.status ?? ""))) {
      await webAudit(env, "invoice.ignored for cancelled subscription", subscription.user_id, subscription.stripe_subscription_id, invoiceId);
      await saveInvoiceOutcome(subscription.user_id);
      return;
    }
    if (event.type === "invoice.payment_failed") {
      // When the subscription fetch succeeded, its status is authoritative:
      // a late payment_failed for a different, older invoice must not
      // overwrite Stripe's current active state (#305 audit finding 4).
      if (!fetched) {
        await env.DB.prepare(`UPDATE web_subscriptions SET status = 'past_due', payment_failed_at = COALESCE(payment_failed_at, ?),
            last_event_created = MAX(last_event_created, ?), updated_at = ? WHERE stripe_subscription_id = ?`)
          .bind(created, created, now, subscription.stripe_subscription_id).run();
      }
      await webAudit(env, "invoice.payment_failed", subscription.user_id, subscription.stripe_subscription_id, invoiceId);
      await saveInvoiceOutcome(subscription.user_id);
      return;
    }
    const paid = amountPaid > 0 ? 1 : 0;
    let nextStatus, periodEnd;
    if (fetched) {
      // Stripe's fetched state and period end are authoritative. The event's
      // own status/period must not overwrite them when it arrives late
      // (#305 findings 3 and 3b).
      nextStatus = String(subscription.status ?? "incomplete");
      periodEnd = subscription.current_period_end ?? null;
      if (trialRefused && nextStatus === "trialing") nextStatus = "incomplete";
    } else {
      periodEnd = stripeMs(object.lines?.data?.[0]?.period?.end ?? object.period_end) ?? subscription.current_period_end;
      if (paid > 0) nextStatus = "active";
      else if (subscription.status === "trialing" && Number(subscription.ever_trial ?? 0) === 1) nextStatus = "trialing";
      else nextStatus = String(subscription.status ?? "incomplete");
    }
    // Only an active or valid trial state clears an older failed-payment
    // marker; a late invoice cannot reopen access while Stripe says past_due.
    const clearFailure = nextStatus === "active" || nextStatus === "trialing";
    await env.DB.prepare(`UPDATE web_subscriptions SET status = ?,
        current_period_end = COALESCE(?, current_period_end), paid_periods = paid_periods + ?,
        payment_failed_at = CASE WHEN ? = 1 THEN NULL ELSE payment_failed_at END,
        last_event_created = MAX(last_event_created, ?), updated_at = ? WHERE stripe_subscription_id = ?`)
      .bind(nextStatus, periodEnd ? Number(periodEnd) : null, paid, clearFailure ? 1 : 0, created, now, subscription.stripe_subscription_id).run();
    await recomputeWebRefundHold(env, subscription.stripe_subscription_id, now);
    await webAudit(env, "invoice.paid", subscription.user_id, subscription.stripe_subscription_id, invoiceId);
    await saveInvoiceOutcome(subscription.user_id);
    return;
  }
  if (event.type === "charge.refunded") {
    const {row: foundRow, chargeId, paymentIntentId} = await resolveStripePayment(env, object);
    let paymentRow = foundRow;
    const subscription = paymentRow?.stripe_subscription_id
      ? await stripeSubscriptionRow(env, paymentRow.stripe_subscription_id)
      : await stripeSubscriptionForObject(env, object);
    const subscriptionId = subscription?.stripe_subscription_id ?? null;
    // Only a full refund ends access. A partial refund leaves the
    // membership active and Stripe keeps billing the open subscription.
    const amount = Number(object.amount ?? 0);
    const amountRefunded = Number(object.amount_refunded ?? 0);
    const full = object.refunded === true || (amount > 0 && amountRefunded >= amount);
    const refundedAt = stripeMs(object.created) ?? Date.now();
    const hadPaymentRow = !!paymentRow;
    // A refund can arrive before its invoice.paid. Keep it on a placeholder
    // payment row so the later invoice link applies it (#305 finding 7).
    if (!paymentRow) {
      paymentRow = await ensureStripePaymentPlaceholder(env, {chargeId, paymentIntentId,
        subscriptionId, userId: subscription?.user_id ?? null, now});
    }
    if (!paymentRow && !subscription) return;
    if (paymentRow) {
      await env.DB.prepare(`UPDATE web_billing_charges SET
          refunded_at = CASE WHEN ? = 1 THEN COALESCE(refunded_at, ?) ELSE refunded_at END,
          refunded_amount = MAX(refunded_amount, ?) WHERE charge_id = ?`)
        .bind(full ? 1 : 0, refundedAt, amountRefunded, paymentRow.charge_id).run();
    }
    if (!subscription) return;
    if (!full) {
      await env.DB.prepare("UPDATE web_subscriptions SET last_event_created = MAX(last_event_created, ?), updated_at = ? WHERE stripe_subscription_id = ?")
        .bind(created, now, subscriptionId).run();
      await webAudit(env, "charge.partially refunded", subscription.user_id, subscriptionId, object.id);
      return;
    }
    if (paymentRow && hadPaymentRow) {
      // Refund is recorded against the individual payment and its period;
      // access ends only when the most recent paid period is refunded.
      await recomputeWebRefundHold(env, subscriptionId, now);
      await env.DB.prepare("UPDATE web_subscriptions SET last_event_created = MAX(last_event_created, ?), updated_at = ? WHERE stripe_subscription_id = ?")
        .bind(created, now, subscriptionId).run();
    } else {
      await env.DB.prepare("UPDATE web_subscriptions SET refunded_at = COALESCE(refunded_at, ?), last_event_created = MAX(last_event_created, ?), updated_at = ? WHERE stripe_subscription_id = ?")
        .bind(refundedAt, created, now, subscriptionId).run();
    }
    await webAudit(env, "charge.refunded", subscription.user_id, subscriptionId, object.id);
    return;
  }
  if (event.type === "charge.dispute.created" || event.type === "charge.dispute.closed") {
    const {row: foundRow, chargeId, paymentIntentId} = await resolveStripePayment(env, object);
    let paymentRow = foundRow;
    const subscription = paymentRow?.stripe_subscription_id
      ? await stripeSubscriptionRow(env, paymentRow.stripe_subscription_id)
      : await stripeSubscriptionForObject(env, object);
    // A dispute can arrive before its invoice.paid and with no customer.
    // Keep it on a placeholder payment row, then apply it when the payment
    // links to the subscription (#305 finding 7).
    if (!paymentRow) {
      paymentRow = await ensureStripePaymentPlaceholder(env, {chargeId, paymentIntentId,
        subscriptionId: subscription?.stripe_subscription_id ?? null, userId: subscription?.user_id ?? null, now});
    }
    if (!paymentRow && !subscription) return;
    // Apply the dispute's current Stripe status, not the event snapshot: a late
    // created event cannot reopen a closed dispute, and warning_closed (an
    // inquiry with no chargeback) clears the hold like won (#305 findings 1, 2).
    const disputeId = object.id ? String(object.id) : null;
    const fetchedDispute = await fetchStripeDispute(env, disputeId);
    const disputeStatus = String(fetchedDispute?.status ?? object.status ?? "");
    const cleared = disputeStatus === "won" || disputeStatus === "warning_closed";
    const disputedAt = cleared ? null : (stripeMs(fetchedDispute?.created ?? object.created) ?? Date.now());
    if (paymentRow) {
      await env.DB.prepare("UPDATE web_billing_charges SET disputed_at = ? WHERE charge_id = ?")
        .bind(disputedAt, paymentRow.charge_id).run();
    }
    if (!subscription) return;
    const subscriptionId = subscription.stripe_subscription_id;
    // The hold comes from all of the subscription's payment rows, so winning
    // one dispute keeps the hold while another dispute is still open.
    let hold = null;
    const linkedRows = await stripePaymentRowsFor(env, subscriptionId);
    for (const linked of linkedRows) {
      if (linked.disputed_at !== null && linked.disputed_at !== undefined) hold = Math.max(hold ?? 0, Number(linked.disputed_at));
    }
    const paymentLinked = paymentRow && linkedRows.some(linked => linked.charge_id === paymentRow.charge_id);
    if (disputedAt !== null && !paymentLinked) hold = Math.max(hold ?? 0, Number(disputedAt));
    await env.DB.prepare(`UPDATE web_subscriptions SET disputed_at = ?, last_event_created = MAX(last_event_created, ?), updated_at = ? WHERE stripe_subscription_id = ?`)
      .bind(hold, created, now, subscriptionId).run();
    await webAudit(env, event.type + (cleared ? " cleared" : ""), subscription.user_id, subscriptionId, object.id);
    return;
  }
  // Unhandled event types are acknowledged without changing entitlement.
}

// ---- Bounded hourly reconciliation for missed webhooks (#305 finding 4) ---
// Stripe is authoritative. Each hourly run checks at most WEB_RECONCILE_BATCH
// open, linked subscriptions with a bounded number of Stripe requests and D1
// queries, so it fits Cloudflare's Free-plan limits ($0, no new schedule).
async function reconcileWebMemberships(env, now = Date.now()) {
  const config = webBillingConfig(env);
  if (!config.enabled) return {enabled:false, checked:0, updated:0, errors:0};
  await ensureWebBilling(env);
  // last_checked_at is raised for every selected row in finally, including a
  // 404 or an error, so stuck rows rotate through the batch and cannot starve
  // the others (#305 finding 6).
  const {results} = await env.DB.prepare(`SELECT * FROM web_subscriptions
      WHERE user_id IS NOT NULL AND duplicate_of IS NULL
        AND status NOT IN ('canceled', 'incomplete_expired')
      ORDER BY COALESCE(last_checked_at, updated_at) ASC LIMIT ?`).bind(WEB_RECONCILE_BATCH).all();
  let checked = 0, updated = 0, errors = 0;
  const iso = new Date(now).toISOString();
  const created = Math.floor(now / 1000);
  for (const row of results ?? []) {
    checked++;
    try {
      const sub = await fetchStripeSubscription(env, row.stripe_subscription_id);
      if (!sub || sub.livemode === true || sub.environment === "live") continue;
      const existing = await stripeSubscriptionRow(env, row.stripe_subscription_id);
      if (!existing || !existing.user_id) continue;
      const priceId = sub.items?.data?.[0]?.price?.id ?? existing.price_id ?? config.priceId;
      const metadataUser = sub.metadata?.user_id ?? null;
      await applyStripeSubscriptionState(env, {subscriptionId: row.stripe_subscription_id, authoritative: sub,
        eventType: "customer.subscription.updated", metadataUser, priceId, created, now: iso});
      updated++;
    } catch { errors++; }
    finally {
      try {
        await env.DB.prepare("UPDATE web_subscriptions SET last_checked_at = ? WHERE stripe_subscription_id = ?")
          .bind(iso, row.stripe_subscription_id).run();
      } catch { /* keep the batch moving even if the rotation write fails */ }
    }
  }
  return {enabled:true, checked, updated, errors};
}

async function upsertStripeSubscription(env, object, subscriptionId, userId, priceId, created, now, duplicateOf = null, forceActive = false) {
  const existing = await stripeSubscriptionRow(env, subscriptionId);
  const status = forceActive ? "active" : String(object.status ?? existing?.status ?? "incomplete");
  const trialStart = forceActive ? null : (stripeMs(object.trial_start) ?? existing?.trial_start ?? null);
  const trialEnd = forceActive ? null : (stripeMs(object.trial_end) ?? existing?.trial_end ?? null);
  const periodEnd = stripePeriodEnd(object) ?? existing?.current_period_end ?? null;
  const cancelAtPeriodEnd = object.cancel_at_period_end === undefined ? (existing?.cancel_at_period_end ?? 0) : (object.cancel_at_period_end ? 1 : 0);
  // Once a row has used a trial, later events keep that record.
  const everTrial = ((existing?.ever_trial ?? 0) || (object.trial_used ? 1 : 0) || (trialStart || trialEnd || status === "trialing" ? 1 : 0)) ? 1 : 0;
  const customer = typeof object.customer === "string" ? object.customer : object.customer?.id ?? existing?.stripe_customer_id ?? null;
  const owner = userId ?? existing?.user_id ?? null;
  // A duplicate flag is permanent for that row: a later event never clears it.
  const duplicate = duplicateOf ?? existing?.duplicate_of ?? null;
  if (existing) {
    await env.DB.prepare(`UPDATE web_subscriptions SET stripe_customer_id = ?, user_id = ?, price_id = ?, status = ?,
        environment = 'test', trial_start = ?, trial_end = ?, current_period_end = ?, cancel_at_period_end = ?,
        ever_trial = ?, duplicate_of = ?, last_event_created = ?, updated_at = ? WHERE stripe_subscription_id = ?`)
      .bind(customer, owner, priceId, status, trialStart, trialEnd, periodEnd, cancelAtPeriodEnd,
        everTrial, duplicate, Math.max(created, Number(existing.last_event_created)), now, subscriptionId).run();
  } else {
    await env.DB.prepare(`INSERT INTO web_subscriptions (stripe_subscription_id, stripe_customer_id, user_id, price_id, status,
        environment, trial_start, trial_end, current_period_end, cancel_at_period_end, ever_trial, duplicate_of,
        last_event_created, created_at, updated_at) VALUES (?, ?, ?, ?, ?, 'test', ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .bind(subscriptionId, customer, owner, priceId, status, trialStart, trialEnd, periodEnd, cancelAtPeriodEnd,
        everTrial, duplicate, created, now, now).run();
  }
}

// ---- Checkout, consent screen, portal and cancellation -------------------
function webCheckoutSessionTooOld(createdAt, now = Date.now()) {
  const created = Date.parse(String(createdAt ?? ""));
  return Number.isFinite(created) && now - created >= WEB_CHECKOUT_SESSION_MAX_AGE_MS;
}
async function recentCheckoutSessionRows(env, userId) {
  const {results} = await env.DB.prepare(`SELECT detail, MAX(created_at) AS created_at FROM web_billing_audit
      WHERE user_id = ? AND action = 'checkout.session.created' AND detail IS NOT NULL
      GROUP BY detail ORDER BY MAX(id) DESC LIMIT 100`).bind(userId).all();
  return results.filter(row => String(row.detail ?? "").startsWith("cs_"));
}
// Read the recent Checkout sessions this account started. A still-open
// session is reused for a double submission; a completed session whose
// subscription has not reached our webhook yet means payment is confirming.
async function inspectRecentCheckoutSessions(env, userId, now = Date.now()) {
  const rows = await recentCheckoutSessionRows(env, userId);
  let openSession = null;
  let confirming = false;
  for (const row of rows) {
    if (webCheckoutSessionTooOld(row.created_at, now)) continue;
    let session;
    try {
      session = await stripeRequest(env, "GET", `/v1/checkout/sessions/${encodeURIComponent(String(row.detail))}`);
    } catch (error) {
      if (error?.stripeStatus === 404) continue;
      throw error;
    }
    if (session?.status === "open") {
      if (!openSession && session.id) openSession = session;
      continue;
    }
    if (session?.status === "complete") {
      const subscriptionId = typeof session.subscription === "string" ? session.subscription
        : session.subscription?.id ?? null;
      const recorded = subscriptionId ? await stripeSubscriptionRow(env, subscriptionId) : null;
      if (!recorded) confirming = true;
    }
  }
  return {openSession, confirming};
}
// The Checkout attempt lives in D1 so simultaneous requests (even on
// different Worker isolates) use the same Stripe Idempotency-Key. A new key is
// started only after a Stripe error, an expired session or a closed old one.
async function webCheckoutAttempt(env, userId) {
  const now = new Date().toISOString();
  await env.DB.prepare(`INSERT OR IGNORE INTO web_checkout_attempts
      (user_id, attempt_key, session_id, session_url, created_at, updated_at) VALUES (?, ?, NULL, NULL, ?, ?)`)
    .bind(userId, "checkout-" + crypto.randomUUID(), now, now).run();
  return env.DB.prepare("SELECT * FROM web_checkout_attempts WHERE user_id = ?").bind(userId).first();
}
async function rotateWebCheckoutAttempt(env, userId, expectedKey) {
  const now = new Date().toISOString();
  const currentKey = expectedKey || (await webCheckoutAttempt(env, userId))?.attempt_key || null;
  const newKey = "checkout-" + crypto.randomUUID();
  if (currentKey) {
    // Replace the old key only if it is still stored. A simultaneous request
    // that already rotated wins; read back and share its key so both use one
    // Stripe Idempotency-Key instead of creating two Checkout sessions.
    await env.DB.prepare(`UPDATE web_checkout_attempts
        SET attempt_key = ?, session_id = NULL, session_url = NULL, updated_at = ?
        WHERE user_id = ? AND attempt_key = ?`)
      .bind(newKey, now, userId, currentKey).run();
  }
  const stored = await env.DB.prepare("SELECT attempt_key FROM web_checkout_attempts WHERE user_id = ?")
    .bind(userId).first();
  return stored?.attempt_key ?? newKey;
}
async function recordWebCheckoutAttemptSession(env, userId, sessionId, sessionUrl) {
  await env.DB.prepare("UPDATE web_checkout_attempts SET session_id = ?, session_url = ?, updated_at = ? WHERE user_id = ?")
    .bind(sessionId, sessionUrl, new Date().toISOString(), userId).run();
}
async function appWebCheckout(request, env, row, url) {
  const config = webBillingConfig(env);
  if (!config.enabled) return json({error:"Web membership is not available yet.", code:"BILLING_UNAVAILABLE"}, 503);
  if (row.underage) return json({error:"Account held by the age gate", code:"AGE_GATE_HOLD"}, 403);
  if (row.age_eligible !== 1) return json({error:"Confirm you are 18 or older before starting a membership.", code:"AGE_ELIGIBILITY_REQUIRED"}, 403);
  const login = await env.DB.prepare("SELECT email FROM app_logins WHERE user_id = ?").bind(row.user_id).first();
  if (!login?.email) return json({error:"Use an email account to start a web membership."}, 400);
  const origin = typeof env.WEB_PUBLIC_ORIGIN === "string" && /^https:\/\//.test(env.WEB_PUBLIC_ORIGIN)
    ? env.WEB_PUBLIC_ORIGIN.replace(/\/+$/, "") : url.origin;
  const conflict = await webMembershipConflict(env, row.user_id);
  if (conflict === "APPLE_MEMBERSHIP_ACTIVE") return json({error:"Your Apple membership is already active.", code:"APPLE_MEMBERSHIP_ACTIVE"}, 409);
  if (conflict === "WEB_MEMBERSHIP_ACTIVE") return json({error:"You already have a web membership.", code:"WEB_MEMBERSHIP_ACTIVE"}, 409);
  const trialEligible = await webTrialEligible(env, row.user_id);
  const attempt = await webCheckoutAttempt(env, row.user_id);
  let inspection;
  try { inspection = await inspectRecentCheckoutSessions(env, row.user_id); }
  catch { return json({error:"Checkout is temporarily unavailable. Try again.", code:"CHECKOUT_FAILED"}, 502); }
  if (inspection.confirming) {
    return json({error:"Your payment is being confirmed. Refresh in a moment to see your membership.", code:"CHECKOUT_CONFIRMING"}, 409);
  }
  if (inspection.openSession) {
    const open = inspection.openSession;
    const openUrl = (typeof open.url === "string" && open.url) ? open.url
      : (attempt?.session_id === open.id ? attempt.session_url : null);
    if (!openUrl) return json({error:"Checkout is temporarily unavailable. Try again.", code:"CHECKOUT_FAILED"}, 502);
    return json({url:openUrl, sessionId:open.id, priceUsd:config.priceUsd, trialDays:trialEligible ? config.trialDays : 0, trialEligible});
  }
  let attemptKey = attempt?.attempt_key ?? null;
  if (attempt?.session_id) {
    let prior = null;
    try {
      prior = await stripeRequest(env, "GET", `/v1/checkout/sessions/${encodeURIComponent(attempt.session_id)}`);
    } catch (error) {
      if (error?.stripeStatus !== 404) return json({error:"Checkout is temporarily unavailable. Try again.", code:"CHECKOUT_FAILED"}, 502);
    }
    const priorUrl = (typeof prior?.url === "string" && prior.url) ? prior.url : attempt.session_url;
    if (prior?.status === "open" && prior?.id && typeof priorUrl === "string" && priorUrl) {
      return json({url:priorUrl, sessionId:prior.id, priceUsd:config.priceUsd, trialDays:trialEligible ? config.trialDays : 0, trialEligible});
    }
    if (prior?.status === "complete") {
      const subscriptionId = typeof prior.subscription === "string" ? prior.subscription : prior.subscription?.id ?? null;
      const recorded = subscriptionId ? await stripeSubscriptionRow(env, subscriptionId) : null;
      if (!recorded) {
        return json({error:"Your payment is being confirmed. Refresh in a moment to see your membership.", code:"CHECKOUT_CONFIRMING"}, 409);
      }
    }
    attemptKey = await rotateWebCheckoutAttempt(env, row.user_id, attemptKey);
  }
  if (!attemptKey) attemptKey = await rotateWebCheckoutAttempt(env, row.user_id, attempt?.attempt_key ?? null);
  const entries = [
    ["mode", "subscription"],
    ["success_url", `${origin}/subscribe?returned=1`],
    ["cancel_url", `${origin}/subscribe?canceled=1`],
    ["customer_email", login.email],
    ["client_reference_id", row.user_id],
    ["metadata[user_id]", row.user_id],
    ["subscription_data[metadata][user_id]", row.user_id],
    ["subscription_data[metadata][price_id]", config.priceId],
    ["line_items[0][price]", config.priceId],
    ["line_items[0][quantity]", "1"],
    ["allow_promotion_codes", "false"]
  ];
  if (trialEligible) entries.push(["subscription_data[trial_period_days]", String(config.trialDays)]);
  let session;
  try {
    session = await stripeRequest(env, "POST", "/v1/checkout/sessions", entries, attemptKey);
  } catch (error) {
    // Stripe refuses a second request with the same Idempotency-Key while the
    // first is still in flight (idempotency_key_in_use). Keep the key: rotating
    // it here would let a third overlapping request open a second Checkout
    // session for the same member intent. Ask the member to try again; the
    // next request reuses this key and Stripe's in-flight answer.
    if (error?.code === "idempotency_key_in_use") {
      return json({error:"Checkout is already starting. Try again in a moment.", code:"CHECKOUT_IN_PROGRESS"}, 409);
    }
    try { await rotateWebCheckoutAttempt(env, row.user_id, attemptKey); } catch { /* keep the key if D1 is unavailable */ }
    return json({error:"Checkout is temporarily unavailable. Try again.", code:"CHECKOUT_FAILED"}, 502);
  }
  if (!session?.url || !session?.id) {
    try { await rotateWebCheckoutAttempt(env, row.user_id, attemptKey); } catch { /* keep the key if D1 is unavailable */ }
    return json({error:"Checkout is temporarily unavailable. Try again.", code:"CHECKOUT_FAILED"}, 502);
  }
  await recordWebCheckoutAttemptSession(env, row.user_id, session.id, session.url);
  await webAudit(env, "checkout.session.created", row.user_id, session.subscription ?? null, session.id);
  return json({url:session.url, sessionId:session.id, priceUsd:config.priceUsd, trialDays:trialEligible ? config.trialDays : 0, trialEligible});
}

// ---- Customer portal, online cancellation and deletion handoff (FB-02) ----
async function currentWebSubscription(env, userId, now = Date.now()) {
  const {results} = await env.DB.prepare(
    "SELECT * FROM web_subscriptions WHERE user_id = ? AND duplicate_of IS NULL").bind(userId).all();
  let best = null, bestState = "none";
  for (const candidate of results) {
    const state = webSubscriptionState(candidate, now);
    if (!best || STATE_RANK[state] > STATE_RANK[bestState]) { best = candidate; bestState = state; }
  }
  return best;
}

async function appWebPortal(request, env, row, url) {
  const config = webBillingConfig(env);
  if (!config.enabled) return json({error:"Web membership is not available yet.", code:"BILLING_UNAVAILABLE"}, 503);
  await ensureWebBilling(env);
  const sub = await currentWebSubscription(env, row.user_id);
  if (!sub?.stripe_customer_id) return json({error:"No web membership was found for this account.", code:"NO_WEB_MEMBERSHIP"}, 404);
  const origin = typeof env.WEB_PUBLIC_ORIGIN === "string" && /^https:\/\//.test(env.WEB_PUBLIC_ORIGIN)
    ? env.WEB_PUBLIC_ORIGIN.replace(/\/+$/, "") : url.origin;
  const entries = [["customer", sub.stripe_customer_id], ["return_url", `${origin}/subscribe`]];
  if (env.STRIPE_PORTAL_CONFIGURATION_ID) entries.push(["configuration", env.STRIPE_PORTAL_CONFIGURATION_ID]);
  let session;
  try { session = await stripeRequest(env, "POST", "/v1/billing_portal/sessions", entries); }
  catch { return json({error:"The billing portal is temporarily unavailable. Try again.", code:"PORTAL_FAILED"}, 502); }
  if (!session?.url) return json({error:"The billing portal is temporarily unavailable. Try again.", code:"PORTAL_FAILED"}, 502);
  await webAudit(env, "portal.session.created", row.user_id, sub.stripe_subscription_id, null);
  return json({url:session.url});
}

async function appWebCancel(request, env, row, url) {
  const config = webBillingConfig(env);
  if (!config.enabled) return json({error:"Web membership is not available yet.", code:"BILLING_UNAVAILABLE"}, 503);
  await ensureWebBilling(env);
  const sub = await currentWebSubscription(env, row.user_id);
  if (!sub) return json({error:"No web membership was found for this account.", code:"NO_WEB_MEMBERSHIP"}, 404);
  const now = Date.now();
  const state = webSubscriptionState(sub, now);
  const failureState = state === "billing_retry" && ["past_due", "unpaid"].includes(String(sub.status ?? ""));
  if (state === "refunded" || state === "disputed" || failureState) {
    if (!webStripeOpen(sub)) {
      return json({cancelled:true, cancelAtPeriodEnd:true, state, accessUntil:null});
    }
    // Refunded and disputed subscriptions can still be open at Stripe and
    // renew. A past_due or unpaid subscription can still collect the overdue
    // amount at the period end. Stop all of them immediately, as deletion does.
    // An incomplete subscription (also shown as billing_retry) keeps the
    // cancel-at-period-end path because the member may just have paid.
    try {
      await stripeRequest(env, "DELETE", `/v1/subscriptions/${encodeURIComponent(sub.stripe_subscription_id)}`);
    } catch (error) {
      if (error?.stripeStatus !== 404) {
        return json({error:"Cancellation could not be confirmed. Try again or use Manage membership.", code:"CANCEL_FAILED"}, 502);
      }
    }
    if (failureState) {
      // Mark the failed-payment state here too: a past_due update can arrive
      // before the invoice.payment_failed event, or that event may not arrive.
      // Training stays paused after a later cancelled event with a future end.
      await env.DB.prepare(`UPDATE web_subscriptions SET status = 'canceled', cancel_at_period_end = 1,
          payment_failed_at = COALESCE(payment_failed_at, ?), canceled_at = COALESCE(canceled_at, ?), updated_at = ?,
          current_period_end = CASE WHEN current_period_end IS NULL OR current_period_end > ? THEN ? ELSE current_period_end END
          WHERE stripe_subscription_id = ?`)
        .bind(Math.floor(now / 1000), Math.floor(now / 1000), new Date(now).toISOString(), now, now, sub.stripe_subscription_id).run();
    } else {
      await env.DB.prepare(`UPDATE web_subscriptions SET status = 'canceled', cancel_at_period_end = 1,
          canceled_at = COALESCE(canceled_at, ?), updated_at = ? WHERE stripe_subscription_id = ?`)
        .bind(Math.floor(now / 1000), new Date(now).toISOString(), sub.stripe_subscription_id).run();
    }
    await webAudit(env, "membership.cancel.requested", row.user_id, sub.stripe_subscription_id, "immediate");
    const refreshed = await stripeSubscriptionRow(env, sub.stripe_subscription_id);
    return json({cancelled:true, cancelAtPeriodEnd:true, state:webSubscriptionState(refreshed, now), accessUntil:null});
  }
  if (state === "cancelled_active" || sub.cancel_at_period_end) {
    const accessUntil = !WEB_ENTITLED_STATES.has(state) || !sub.current_period_end
      ? null : new Date(Number(sub.current_period_end)).toISOString();
    return json({cancelled:true, cancelAtPeriodEnd:true, state, accessUntil});
  }
  if (!["trial", "active", "billing_retry"].includes(state)) {
    return json({error:"This web membership is already inactive.", code:"NOT_ACTIVE"}, 409);
  }
  let updated;
  try {
    // No shared Idempotency-Key: Stripe replays the first answer for a key
    // (even a 500), which would confirm a second cancel that never happened
    // after a portal resume. Setting cancel_at_period_end twice is harmless.
    updated = await stripeRequest(env, "POST", `/v1/subscriptions/${encodeURIComponent(sub.stripe_subscription_id)}`,
      [["cancel_at_period_end", "true"]]);
  } catch {
    return json({error:"Cancellation could not be confirmed. Try again or use Manage membership.", code:"CANCEL_FAILED"}, 502);
  }
  if (updated?.cancel_at_period_end === false) {
    return json({error:"Cancellation could not be confirmed. Try again or use Manage membership.", code:"CANCEL_FAILED"}, 502);
  }
  const periodEnd = stripePeriodEnd(updated) ?? sub.current_period_end;
  const status = String(updated?.status ?? sub.status);
  await env.DB.prepare(`UPDATE web_subscriptions SET status = ?, cancel_at_period_end = 1,
      current_period_end = COALESCE(?, current_period_end), updated_at = ? WHERE stripe_subscription_id = ?`)
    .bind(status, periodEnd, new Date().toISOString(), sub.stripe_subscription_id).run();
  await webAudit(env, "membership.cancel.requested", row.user_id, sub.stripe_subscription_id, "period_end");
  const refreshed = await stripeSubscriptionRow(env, sub.stripe_subscription_id);
  const nextState = webSubscriptionState(refreshed, now);
  const accessUntil = state === "billing_retry" || !WEB_ENTITLED_STATES.has(nextState) || !periodEnd
    ? null : new Date(periodEnd).toISOString();
  return json({cancelled:true, cancelAtPeriodEnd:true, state:nextState, accessUntil});
}

// Expire every open Checkout session recorded for this account before its
// deletion. Returns {ok:true} or {ok:false, response} when deletion must stop.
async function expireOpenCheckoutSessionsForDeletion(env, userId) {
  const config = webBillingConfig(env);
  await ensureWebBilling(env);
  const now = Date.now();
  const rows = await recentCheckoutSessionRows(env, userId);
  // Skip sessions too old to be open: with billing off, a Checkout Session
  // from weeks ago must never block account deletion for good.
  const ids = rows.map(row => String(row.detail ?? ""))
    .filter((id, index) => !webCheckoutSessionTooOld(rows[index].created_at, now));
  if (!ids.length) return {ok:true, expired:0};
  if (!config.enabled) {
    return {ok:false, response:json({error:"Your open checkout could not be expired automatically. Contact CGA Support before deleting your account.", code:"WEB_CANCEL_REQUIRED"}, 409)};
  }
  let expired = 0;
  for (const id of new Set(ids)) {
    let session;
    try { session = await stripeRequest(env, "GET", `/v1/checkout/sessions/${encodeURIComponent(id)}`); }
    catch (error) {
      // A 404 means Stripe no longer has this session (for example after a
      // key change): treat it as gone and continue deletion.
      if (error?.stripeStatus === 404) continue;
      return {ok:false, response:json({error:"Your open checkout could not be expired right now. Nothing was deleted — try again or contact CGA Support.", code:"WEB_CANCEL_FAILED"}, 409)};
    }
    if (session?.status !== "open") continue;
    try { await stripeRequest(env, "POST", `/v1/checkout/sessions/${encodeURIComponent(id)}/expire`); }
    catch (error) {
      if (error?.stripeStatus === 404) continue;
      return {ok:false, response:json({error:"Your open checkout could not be expired right now. Nothing was deleted — try again or contact CGA Support.", code:"WEB_CANCEL_FAILED"}, 409)};
    }
    expired++;
    await webAudit(env, "checkout.session.expired.deletion", userId, null, id);
  }
  return {ok:true, expired};
}

// Cancel immediately before account deletion. Returns {ok:true} or
// {ok:false, response} when the member must not lose their account yet.
// Decide from Stripe's status: every row still open at Stripe is cancelled,
// including disputed, refunded and duplicate rows. Only rows Stripe already
// reports as canceled or incomplete_expired are left alone.
async function cancelWebMembershipForDeletion(env, userId) {
  const config = webBillingConfig(env);
  await ensureWebBilling(env);
  const {results} = await env.DB.prepare(
    "SELECT * FROM web_subscriptions WHERE user_id = ?").bind(userId).all();
  const open = results.filter(row => !["canceled", "incomplete_expired"].includes(String(row.status ?? "")));
  if (!open.length) return {ok:true, cancelled:0};
  if (!config.enabled) {
    return {ok:false, response:json({error:"Your web membership could not be cancelled automatically. Contact CGA Support to cancel it before deleting your account.", code:"WEB_CANCEL_REQUIRED"}, 409)};
  }
  for (const row of open) {
    try {
      await stripeRequest(env, "DELETE", `/v1/subscriptions/${encodeURIComponent(row.stripe_subscription_id)}`);
    } catch (error) {
      // A 404 means Stripe already cancelled it (for example a late webhook).
      if (error?.stripeStatus !== 404) {
        return {ok:false, response:json({error:"Your web membership could not be cancelled right now. Nothing was deleted — try again or contact CGA Support.", code:"WEB_CANCEL_FAILED"}, 409)};
      }
    }
    await env.DB.prepare(`UPDATE web_subscriptions SET status = 'canceled', cancel_at_period_end = 1, canceled_at = ?, updated_at = ?
        WHERE stripe_subscription_id = ?`).bind(Math.floor(Date.now() / 1000), new Date().toISOString(), row.stripe_subscription_id).run();
    await webAudit(env, "membership.cancel.deletion", userId, row.stripe_subscription_id, "immediate");
  }
  return {ok:true, cancelled:open.length};
}

// ---- Consent screen (/subscribe) and webhook route -----------------------
// Browser form posts to /subscribe/cancel and /subscribe/portal must come from
// this site. The session cookie is HttpOnly and SameSite=Lax.
function webSameOriginBrowserPost(request, url) {
  const fetchSite = request.headers.get("Sec-Fetch-Site");
  if (fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") return false;
  const origin = request.headers.get("Origin");
  if (origin) return origin === url.origin;
  const referer = request.headers.get("Referer");
  if (!referer) return false;
  try { return new URL(referer).origin === url.origin; } catch { return false; }
}
function webConsentPage({ title, body }) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#0C1828"><title>${esc(title)} · CGA Athletics</title><style>${pageStyle}</style></head>
<body><main><header><p class="eyebrow">CGA ATHLETICS</p><h1>${esc(title)}</h1>
<nav><a href="https://cgaathletics.fit/">Home</a><a href="/">App</a><a href="https://cgaathletics.fit/support">Support</a></nav></header>
${body}<footer><p>CGA Athletics · Where Strength Finds Purpose · cgaathletics.fit</p></footer></main></body></html>`;
}

// Browser controls for an existing web membership (#305 finding 6). The same
// cancellation and billing-portal actions also exist in the iPhone app.
function webManageControls(publicInfo, membership) {
  if (!publicInfo?.hasSubscription) return "";
  const state = publicInfo.currentState ?? membership?.state ?? "none";
  const canCancel = publicInfo.canCancel === true;
  const cancelled = !!publicInfo.cancelAtPeriodEnd;
  const cancelNow = state === "billing_retry" && ["past_due", "unpaid"].includes(String(membership?.stripeStatus ?? ""));
  const cancelCopy = cancelNow
    ? "Cancel now. Your membership stops and no further payments are taken."
    : "Cancel at the end of the period you paid for. You keep access until then. No cancellation fee.";
  return `<div class="card" id="manage-membership"><h2>Manage your membership</h2>
    ${canCancel ? `<form method="post" action="/subscribe/cancel"><p>${esc(cancelCopy)}</p><button type="submit">Cancel membership</button></form>` : cancelled ? '<p role="status">Your membership is cancelled and will not renew. You keep access until the end of the period you paid for.</p>' : ""}
    <form method="post" action="/subscribe/portal"><p>Update your payment method, view invoices, or resume a cancelled membership in the secure Stripe billing portal.</p><button type="submit">Manage membership</button></form>
  </div>`;
}

function webConsentBody({ membership, publicInfo, returned = false, canceled = false, cancelled = false, error = "" }) {
  const m = membership;
  const active = m?.provider === "web" && m?.entitled;
  const trialEligible = publicInfo?.trialEligible === true;
  const today = new Date().toISOString().slice(0, 10);
  const trialFirstCharge = new Date(Date.now() + WEB_TRIAL_DAYS * 86400000).toISOString().slice(0, 10);
  const price = WEB_PRICE_USD.toFixed(2);
  const manage = webManageControls(publicInfo, m);
  const cancelledNotice = cancelled ? '<div class="card"><p role="status">Your membership is cancelled and will not renew. You keep access until the end of the period you paid for.</p></div>' : "";
  if (active) {
    const hasTrial = !!m.trial;
    const firstCharge = hasTrial && m.expiresAt ? new Date(m.expiresAt).toISOString().slice(0, 10) : null;
    const plan = hasTrial
      ? `7-day free trial on this subscription. The first charge is $${price} (USD) on ${esc(firstCharge ?? trialFirstCharge)}.`
      : `$${price} (USD) per month. No free trial on this subscription; the trial is for new subscribers who have not used it.`;
    const renewal = m.autoRenew === false
      ? "Automatic renewal is off. Your membership ends at the end of the period you paid for."
      : `Your membership renews automatically each month at $${price} (USD) unless you cancel before the renewal date.`;
    const confirmation = hasTrial
      ? `$${price} per month, 7-day free trial, first charge ${esc(firstCharge ?? trialFirstCharge)}, ${m.autoRenew === false ? "does not renew" : "renews monthly"}`
      : `$${price} per month, no free trial, ${m.autoRenew === false ? "does not renew" : "renews monthly"}`;
    return `${returned ? '<div class="card"><p><strong>Checkout complete.</strong> Your membership opens as soon as Stripe confirms payment by signed webhook. This page does not grant access by itself.</p></div>' : ""}${cancelledNotice}
      <div class="card"><p><strong>CGA Athletics Membership — $${price} (USD) per month</strong></p>
      <ul><li>${plan}</li>
      <li>${renewal}</li>
      <li>Cancel any time on this page or in Profile in the app. Cancelling keeps access until the end of the period you paid for. No cancellation fee.</li>
      <li>Your current status: <strong>${esc(m.state)}</strong>${m.expiresAt ? ` · current period ends ${esc(String(m.expiresAt).slice(0, 10))}` : ""}.</li></ul></div>
      <p>Your confirmation: ${confirmation}, cancel any time on this page or in Profile.</p>
      <p>Payment is handled by Stripe. CGA Athletics never receives your card details.</p>${manage}`;
  }
  return `${canceled ? '<div class="card"><p>Checkout was cancelled. No charge was made.</p></div>' : ""}${cancelledNotice}
    ${error ? `<div class="card"><p role="alert">${esc(error)}</p></div>` : ""}
    <div class="card"><p><strong>CGA Athletics Membership — $${price} (USD) per month</strong></p>
    <ul><li>${trialEligible ? `<strong>7-day free trial</strong> for eligible new subscribers. The first charge is $${price} (USD) on day 8 after you start the trial (today is ${today}; first charge ${trialFirstCharge}).` : `<strong>Your account is not eligible for a free trial.</strong> The trial was already used or is not offered. Your first charge is $${price} (USD) today, ${today}, when you continue to secure checkout.`}</li>
    <li>${trialEligible ? "After the trial, your" : "Your"} membership renews automatically every month at $${price} (USD) unless you cancel.</li>
    <li>Cancel any time online: Profile → Manage / Cancel membership in the app, or on this page. Cancelling is as easy as joining and keeps access until the end of the period you paid for. No cancellation fee.</li>
    <li>Payment is handled by Stripe hosted Checkout. CGA Athletics never sees or stores your card details.</li></ul></div>
    ${publicInfo?.blockedBy === "PAYMENT_CONFIRMING" ? '<div class="card"><p>Your payment is being confirmed. Refresh in a moment to see your membership.</p></div>' :
      publicInfo?.blockedBy === "CHECKOUT_UNAVAILABLE" ? '<div class="card"><p>Checkout is temporarily unavailable. Try again.</p></div>' :
      publicInfo?.blockedBy === "APPLE_MEMBERSHIP_ACTIVE" ? '<div class="card"><p>Your Apple membership is already active, so a second web membership is not offered.</p></div>' :
      publicInfo?.blockedBy === "WEB_MEMBERSHIP_ACTIVE" ? '<div class="card"><p>You already have a web membership. Manage or cancel it below.</p></div>' :
      '<form method="post" action="/subscribe"><button type="submit">Continue to secure checkout</button></form><p>By continuing you agree to the <a href="https://cgaathletics.fit/terms">Terms</a> and <a href="https://cgaathletics.fit/subscription">Subscription terms</a>.</p>'}${manage}`;
}

async function webBillingRoutes(request, env, url) {
  if (url.pathname === "/api/web/stripe/webhook") {
    try { return await stripeWebhook(request, env); }
    catch { return json({error:"Webhook processing failed"}, 500); }
  }
  if (url.pathname === "/subscribe/cancel" || url.pathname === "/subscribe/portal") {
    const config = webBillingConfig(env);
    if (!config.enabled) return new Response("Not found", {status:404, headers:responseHeaders});
    const account = await accountForRequest(request, env);
    if (!account) return Response.redirect(new URL("/signin", url), 303);
    if (!account.member) return new Response(webConsentPage({title:"Membership", body:"<p>Sign in with an app email account to manage a web membership.</p>"}), {status:403, headers:{...responseHeaders, "Content-Type":"text/html; charset=utf-8"}});
    if (request.method !== "POST") return json({error:"Method not allowed"}, 405);
    if (!webSameOriginBrowserPost(request, url)) return json({error:"Invalid request"}, 403);
    const row = await appAccountById(env, account.id);
    if (!row) return Response.redirect(new URL("/signin", url), 303);
    const isCancel = url.pathname === "/subscribe/cancel";
    const action = isCancel
      ? await appWebCancel(request, env, row, url)
      : await appWebPortal(request, env, row, url);
    if (action.status === 200) {
      if (isCancel) return new Response(null, {status:303, headers:{...responseHeaders, Location:"/subscribe?cancelled=1"}});
      let portalUrl = null;
      try { portalUrl = (await action.clone().json())?.url ?? null; } catch { /* handled below */ }
      if (typeof portalUrl === "string" && portalUrl) {
        return new Response(null, {status:303, headers:{...responseHeaders, Location:portalUrl}});
      }
    }
    let message = isCancel
      ? "Cancellation could not be confirmed. Try again or use Manage membership."
      : "The billing portal is temporarily unavailable. Try again.";
    try { message = (await action.clone().json())?.error ?? message; } catch {}
    const membership = await membershipFor(env, row.user_id);
    const publicInfo = await webBillingPublic(env, row.user_id, {checkCheckout:true});
    return new Response(webConsentPage({title:"Manage your membership", body:webConsentBody({membership, publicInfo, error:message})}), {status:action.status, headers:{...responseHeaders, "Content-Type":"text/html; charset=utf-8"}});
  }
  if (url.pathname === "/subscribe") {
    const config = webBillingConfig(env);
    if (!config.enabled) return new Response("Not found", {status:404, headers:responseHeaders});
    const account = await accountForRequest(request, env);
    if (!account) return Response.redirect(new URL("/signin", url), 303);
    if (!account.member) return new Response(webConsentPage({title:"Membership", body:"<p>Sign in with an app email account to manage a web membership.</p>"}), {status:403, headers:{...responseHeaders, "Content-Type":"text/html; charset=utf-8"}});
    const row = await appAccountById(env, account.id);
    if (!row) return Response.redirect(new URL("/signin", url), 303);
    if (request.method === "GET" || request.method === "HEAD") {
      const membership = await membershipFor(env, row.user_id);
      const publicInfo = await webBillingPublic(env, row.user_id, {checkCheckout:true});
      const body = webConsentBody({membership, publicInfo, returned:url.searchParams.get("returned") === "1", canceled:url.searchParams.get("canceled") === "1", cancelled:url.searchParams.get("cancelled") === "1"});
      return new Response(request.method === "HEAD" ? null : webConsentPage({title:"Manage your membership", body}), {headers:{...responseHeaders, "Content-Type":"text/html; charset=utf-8"}});
    }
    if (request.method !== "POST") return json({error:"Method not allowed"}, 405);
    const origin = request.headers.get("Origin");
    if (origin && origin !== url.origin) return json({error:"Invalid request"}, 403);
    const checkout = await appWebCheckout(request, env, row, url);
    if (checkout.status !== 200) {
      let message = "Checkout is temporarily unavailable. Try again.";
      try { message = (await checkout.clone().json())?.error ?? message; } catch {}
      const membership = await membershipFor(env, row.user_id);
      const publicInfo = await webBillingPublic(env, row.user_id, {checkCheckout:true});
      return new Response(webConsentPage({title:"Manage your membership", body:webConsentBody({membership, publicInfo, error:message})}), {status:checkout.status, headers:{...responseHeaders, "Content-Type":"text/html; charset=utf-8"}});
    }
    const data = await checkout.json();
    return new Response(null, {status:303, headers:{...responseHeaders, "Location":data.url}});
  }
  return null;
}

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
const STRIPE_SIGNATURE_TOLERANCE_SECONDS = 300;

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
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL)`,
    "CREATE INDEX IF NOT EXISTS web_subscriptions_user ON web_subscriptions (user_id)",
    "CREATE INDEX IF NOT EXISTS web_subscriptions_customer ON web_subscriptions (stripe_customer_id)",
    `CREATE TABLE IF NOT EXISTS web_trial_claims (
      user_id TEXT PRIMARY KEY,
      claimed_at TEXT NOT NULL)`,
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
      stripe_subscription_id TEXT,
      user_id TEXT,
      created_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS web_billing_audit (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      action TEXT NOT NULL,
      user_id TEXT,
      stripe_subscription_id TEXT,
      detail TEXT,
      created_at TEXT NOT NULL)`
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

async function webBillingPublic(env, userId) {
  const config = webBillingConfig(env);
  if (!config.enabled) return {enabled:false};
  const conflict = await webMembershipConflict(env, userId);
  const trialEligible = await webTrialEligible(env, userId);
  const active = await env.DB.prepare(
    "SELECT * FROM web_subscriptions WHERE user_id = ? AND duplicate_of IS NULL ORDER BY current_period_end DESC")
    .bind(userId).all();
  const current = active.results[0] ?? null;
  const currentState = current ? webSubscriptionState(current) : "none";
  return {
    enabled:true, provider:"stripe", mode:"test",
    priceUsd:WEB_PRICE_USD, trialDays:WEB_TRIAL_DAYS,
    trialEligible, canStart:!conflict, blockedBy:conflict ?? null,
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
  const headers = {Authorization: "Bearer " + config.secretKey};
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
async function stripeSubscriptionForObject(env, object) {
  if (!object) return null;
  let id = typeof object.subscription === "string" ? object.subscription
    : typeof object.subscription === "object" ? object.subscription?.id : null;
  if (id) return stripeSubscriptionRow(env, id);
  if (object.object === "subscription" && object.id) return stripeSubscriptionRow(env, object.id);
  const invoiceId = typeof object.invoice === "string" ? object.invoice : null;
  if (invoiceId) {
    const invoice = await env.DB.prepare("SELECT stripe_subscription_id FROM web_billing_invoices WHERE invoice_id = ?").bind(invoiceId).first();
    if (invoice?.stripe_subscription_id) return stripeSubscriptionRow(env, invoice.stripe_subscription_id);
  }
  const chargeId = typeof object.charge === "string" ? object.charge : null;
  if (chargeId) {
    const charge = await env.DB.prepare("SELECT stripe_subscription_id FROM web_billing_charges WHERE charge_id = ?").bind(chargeId).first();
    if (charge?.stripe_subscription_id) return stripeSubscriptionRow(env, charge.stripe_subscription_id);
  }
  const customer = typeof object.customer === "string" ? object.customer : object.customer?.id;
  if (customer) {
    return env.DB.prepare("SELECT * FROM web_subscriptions WHERE stripe_customer_id = ? AND duplicate_of IS NULL ORDER BY current_period_end DESC").bind(customer).first();
  }
  return null;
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
    let existing = await stripeSubscriptionRow(env, subscriptionId);
    if (existing && created < Number(existing.last_event_created)) return;
    const priceId = object.items?.data?.[0]?.price?.id ?? existing?.price_id ?? webBillingConfig(env).priceId;
    const metadataUser = object.metadata?.user_id ?? null;
    if (metadataUser && !(await stripeAccountExists(env, metadataUser))) {
      if (event.type !== "customer.subscription.deleted" && String(existing?.status ?? "") !== "canceled") {
        await cancelStripeSubscriptionForDeletedAccount(env, subscriptionId);
      }
      await recordCanceledStripeSubscription(env, subscriptionId, object, created, now);
      return;
    }
    let userId = existing?.user_id ?? null;
    // Link from Stripe metadata before applying conflict rules: the duplicate
    // check below needs the owner to find the subscription already billing.
    if (!userId && metadataUser && await stripeUserEligibleForWeb(env, metadataUser)) userId = metadataUser;
    // Duplicate-payment prevention: never let a second active web subscription
    // stack on the same account. Keep the earliest and cancel the newcomer.
    // A failed cancel returns an error so Stripe retries; the row keeps
    // duplicate_of so a later event can never clear the flag.
    const dupOf = existing?.duplicate_of ?? null;
    if (userId) {
      const others = await env.DB.prepare(
        "SELECT * FROM web_subscriptions WHERE user_id = ? AND stripe_subscription_id <> ? AND duplicate_of IS NULL")
        .bind(userId, subscriptionId).all();
      const activeOther = others.results.find(row => ["trial", "active", "cancelled_active", "billing_retry"].includes(webSubscriptionState(row)));
      const duplicateTarget = activeOther?.stripe_subscription_id ?? dupOf;
      if (duplicateTarget) {
        await upsertStripeSubscription(env, object, subscriptionId, userId, priceId, created, now, duplicateTarget);
        if (event.type !== "customer.subscription.deleted" && existing?.status !== "canceled") {
          try { await stripeRequest(env, "DELETE", `/v1/subscriptions/${encodeURIComponent(subscriptionId)}`); }
          catch (error) {
            await webAudit(env, "duplicate subscription cancel failed", userId, subscriptionId, duplicateTarget);
            throw Object.assign(new Error("Duplicate subscription cancellation failed"), {code:"DUPLICATE_CANCEL_FAILED"});
          }
        }
        await webAudit(env, "duplicate subscription blocked", userId, subscriptionId, duplicateTarget);
        return;
      }
    }
    const status = event.type === "customer.subscription.deleted" ? "canceled" : String(object.status ?? existing?.status ?? "incomplete");
    const trialStart = stripeMs(object.trial_start) ?? existing?.trial_start ?? null;
    const trialEnd = stripeMs(object.trial_end) ?? existing?.trial_end ?? null;
    const periodEnd = stripePeriodEnd(object) ?? existing?.current_period_end ?? null;
    const cancelAtPeriodEnd = object.cancel_at_period_end ?? existing?.cancel_at_period_end ?? false;
    const everTrial = (existing?.ever_trial ?? 0) || (trialStart || trialEnd || status === "trialing" ? 1 : 0);
    if (everTrial && userId && !existing?.user_id) {
      // One trial per account: a subscription that arrives with a trial after
      // the account already used its trial is recorded without a trial state.
      const claimed = await env.DB.prepare("SELECT 1 AS used FROM web_trial_claims WHERE user_id = ?").bind(userId).first();
      if (claimed && status === "trialing") {
        // Keep the row for financial history, but do not grant a second free trial.
        await upsertStripeSubscription(env, {...object, status:"incomplete", trial_start:null, trial_end:null}, subscriptionId, userId, priceId, created, now, null, false);
        return;
      }
    }
    await upsertStripeSubscription(env, {status, trial_start:trialStart, trial_end:trialEnd,
      current_period_end:periodEnd, cancel_at_period_end:cancelAtPeriodEnd, customer:object.customer,
      metadata:object.metadata, trial_used:everTrial}, subscriptionId, userId, priceId, created, now, null);
    if (userId && everTrial && status === "trialing") {
      await env.DB.prepare("INSERT OR IGNORE INTO web_trial_claims (user_id, claimed_at) VALUES (?, ?)").bind(userId, now).run();
    }
    if (event.type === "customer.subscription.deleted" && object.id) {
      await env.DB.prepare("UPDATE web_subscriptions SET canceled_at = COALESCE(canceled_at, ?) WHERE stripe_subscription_id = ?")
        .bind(Number(object.canceled_at ?? Math.floor(Date.now() / 1000)), subscriptionId).run();
    }
    return;
  }
  if (event.type === "invoice.paid" || event.type === "invoice.payment_failed") {
    const subscription = await stripeSubscriptionForObject(env, object);
    const invoiceId = object.id ? String(object.id) : null;
    const outcome = event.type === "invoice.paid" ? "paid" : "failed";
    const amountPaid = event.type === "invoice.paid" ? Number(object.amount_paid ?? 0) : 0;
    const paidAt = event.type === "invoice.paid" ? (Number(object.status_transitions?.paid_at ?? object.created ?? 0) || null) : null;
    if (invoiceId) {
      const prior = await env.DB.prepare("SELECT invoice_id, outcome FROM web_billing_invoices WHERE invoice_id = ?").bind(invoiceId).first();
      if (prior) {
        // Skip only a repeat of the same outcome. A paid invoice never
        // downgrades, and a failed invoice can later become paid on retry.
        if (prior.outcome === outcome) return;
        if (prior.outcome === "paid" && outcome === "failed") return;
        await env.DB.prepare("UPDATE web_billing_invoices SET outcome = ?, amount_paid = ?, paid_at = ? WHERE invoice_id = ?")
          .bind(outcome, amountPaid, paidAt, invoiceId).run();
      } else {
        await env.DB.prepare(`INSERT INTO web_billing_invoices
          (invoice_id, stripe_subscription_id, user_id, amount_paid, paid_at, outcome, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
          .bind(invoiceId, subscription?.stripe_subscription_id ?? (typeof object.subscription === "string" ? object.subscription : null),
            subscription?.user_id ?? null, amountPaid, paidAt, outcome, now).run();
      }
      if (object.charge && subscription) {
        await env.DB.prepare("INSERT OR IGNORE INTO web_billing_charges (charge_id, stripe_subscription_id, user_id, created_at) VALUES (?, ?, ?, ?)")
          .bind(String(object.charge), subscription.stripe_subscription_id, subscription.user_id, now).run();
      }
    }
    const invoiceMetadataUser = object.subscription_details?.metadata?.user_id
      ?? object.parent?.subscription_details?.metadata?.user_id
      ?? object.metadata?.user_id ?? null;
    if (invoiceMetadataUser && !(await stripeAccountExists(env, invoiceMetadataUser))) {
      const invoiceSubId = subscription?.stripe_subscription_id
        ?? (typeof object.subscription === "string" ? object.subscription : object.subscription?.id ?? null);
      if (invoiceSubId && String(subscription?.status ?? "") !== "canceled") {
        await cancelStripeSubscriptionForDeletedAccount(env, invoiceSubId);
        await recordCanceledStripeSubscription(env, invoiceSubId,
          {...(subscription ?? {}), id: invoiceSubId, customer: object.customer, status:"canceled"}, created, now);
      }
      return;
    }
    if (!subscription) return;
    if (created < Number(subscription.last_event_created)) return;
    if (["canceled", "incomplete_expired"].includes(String(subscription.status ?? ""))) {
      await webAudit(env, "invoice.ignored for cancelled subscription", subscription.user_id, subscription.stripe_subscription_id, invoiceId);
      return;
    }
    if (event.type === "invoice.payment_failed") {
      await env.DB.prepare(`UPDATE web_subscriptions SET status = 'past_due', payment_failed_at = ?, last_event_created = ?, updated_at = ?
        WHERE stripe_subscription_id = ?`).bind(created, created, now, subscription.stripe_subscription_id).run();
      await webAudit(env, "invoice.payment_failed", subscription.user_id, subscription.stripe_subscription_id, invoiceId);
      return;
    }
    const periodEnd = stripeMs(object.lines?.data?.[0]?.period?.end ?? object.period_end) ?? subscription.current_period_end;
    const paid = Number(object.amount_paid ?? 0) > 0 ? 1 : 0;
    // A $0 trial invoice keeps the trial state (and its first-charge date).
    await env.DB.prepare(`UPDATE web_subscriptions SET status = CASE WHEN ? = 0 AND status = 'trialing' THEN 'trialing'
        WHEN current_period_end IS NOT NULL AND ? < ? THEN status ELSE 'active' END,
        current_period_end = COALESCE(?, current_period_end), paid_periods = paid_periods + ?,
        payment_failed_at = NULL, refunded_at = NULL, last_event_created = ?, updated_at = ? WHERE stripe_subscription_id = ?`)
      .bind(paid, periodEnd ? Number(periodEnd) : 0, Date.now(), periodEnd ? Number(periodEnd) : null, paid, created, now, subscription.stripe_subscription_id).run();
    await webAudit(env, "invoice.paid", subscription.user_id, subscription.stripe_subscription_id, invoiceId);
    return;
  }
  if (event.type === "charge.refunded") {
    const subscription = await stripeSubscriptionForObject(env, object);
    if (!subscription || created < Number(subscription.last_event_created)) return;
    // Only a full refund ends access. A partial refund leaves the
    // membership active and Stripe keeps billing the open subscription.
    const amount = Number(object.amount ?? 0);
    const full = object.refunded === true || (amount > 0 && Number(object.amount_refunded ?? 0) >= amount);
    if (!full) {
      await env.DB.prepare("UPDATE web_subscriptions SET last_event_created = ?, updated_at = ? WHERE stripe_subscription_id = ?")
        .bind(created, now, subscription.stripe_subscription_id).run();
      await webAudit(env, "charge.partially refunded", subscription.user_id, subscription.stripe_subscription_id, object.id);
      return;
    }
    await env.DB.prepare("UPDATE web_subscriptions SET refunded_at = COALESCE(refunded_at, ?), last_event_created = ?, updated_at = ? WHERE stripe_subscription_id = ?")
      .bind(Number(object.created ?? Math.floor(Date.now() / 1000)), created, now, subscription.stripe_subscription_id).run();
    await webAudit(env, "charge.refunded", subscription.user_id, subscription.stripe_subscription_id, object.id);
    return;
  }
  if (event.type === "charge.dispute.created" || event.type === "charge.dispute.closed") {
    const subscription = await stripeSubscriptionForObject(env, object);
    if (!subscription || created < Number(subscription.last_event_created)) return;
    const won = event.type === "charge.dispute.closed" && object.status === "won";
    await env.DB.prepare(`UPDATE web_subscriptions SET disputed_at = ?, last_event_created = ?, updated_at = ? WHERE stripe_subscription_id = ?`)
      .bind(won ? null : Number(object.created ?? Math.floor(Date.now() / 1000)), created, now, subscription.stripe_subscription_id).run();
    await webAudit(env, event.type + (won ? " won" : ""), subscription.user_id, subscription.stripe_subscription_id, object.id);
    return;
  }
  // Unhandled event types are acknowledged without changing entitlement.
}

async function upsertStripeSubscription(env, object, subscriptionId, userId, priceId, created, now, duplicateOf = null, forceActive = false) {
  const existing = await stripeSubscriptionRow(env, subscriptionId);
  const status = forceActive ? "active" : String(object.status ?? existing?.status ?? "incomplete");
  const trialStart = forceActive ? null : (stripeMs(object.trial_start) ?? existing?.trial_start ?? null);
  const trialEnd = forceActive ? null : (stripeMs(object.trial_end) ?? existing?.trial_end ?? null);
  const periodEnd = stripePeriodEnd(object) ?? existing?.current_period_end ?? null;
  const cancelAtPeriodEnd = object.cancel_at_period_end === undefined ? (existing?.cancel_at_period_end ?? 0) : (object.cancel_at_period_end ? 1 : 0);
  const everTrial = existing?.ever_trial ?? (object.trial_used ? 1 : 0);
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
async function appWebCheckout(request, env, row, url) {
  const config = webBillingConfig(env);
  if (!config.enabled) return json({error:"Web membership is not available yet.", code:"BILLING_UNAVAILABLE"}, 503);
  if (row.underage) return json({error:"Account held by the age gate", code:"AGE_GATE_HOLD"}, 403);
  if (row.age_eligible !== 1) return json({error:"Confirm you are 18 or older before starting a membership.", code:"AGE_ELIGIBILITY_REQUIRED"}, 403);
  const login = await env.DB.prepare("SELECT email FROM app_logins WHERE user_id = ?").bind(row.user_id).first();
  if (!login?.email) return json({error:"Use an email account to start a web membership."}, 400);
  const conflict = await webMembershipConflict(env, row.user_id);
  if (conflict === "APPLE_MEMBERSHIP_ACTIVE") return json({error:"Your Apple membership is already active.", code:"APPLE_MEMBERSHIP_ACTIVE"}, 409);
  if (conflict === "WEB_MEMBERSHIP_ACTIVE") return json({error:"You already have a web membership.", code:"WEB_MEMBERSHIP_ACTIVE"}, 409);
  const trialEligible = await webTrialEligible(env, row.user_id);
  const origin = typeof env.WEB_PUBLIC_ORIGIN === "string" && /^https:\/\//.test(env.WEB_PUBLIC_ORIGIN)
    ? env.WEB_PUBLIC_ORIGIN.replace(/\/+$/, "") : url.origin;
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
  const idempotencyKey = "checkout-" + await sha256B64(`${row.user_id}:${trialEligible}:${config.priceId}`);
  let session;
  try {
    session = await stripeRequest(env, "POST", "/v1/checkout/sessions", entries, idempotencyKey);
  } catch (error) {
    return json({error:"Checkout is temporarily unavailable. Try again.", code:"CHECKOUT_FAILED"}, 502);
  }
  if (!session?.url || !session?.id) return json({error:"Checkout is temporarily unavailable. Try again.", code:"CHECKOUT_FAILED"}, 502);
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
  if (state === "refunded" || state === "disputed") {
    if (!webStripeOpen(sub)) {
      return json({cancelled:true, cancelAtPeriodEnd:true, state, accessUntil:null});
    }
    // Refunded and disputed subscriptions can still be open at Stripe and
    // renew. Stop them immediately, as deletion does.
    try {
      await stripeRequest(env, "DELETE", `/v1/subscriptions/${encodeURIComponent(sub.stripe_subscription_id)}`);
    } catch (error) {
      if (error?.stripeStatus !== 404) {
        return json({error:"Cancellation could not be confirmed. Try again or use Manage membership.", code:"CANCEL_FAILED"}, 502);
      }
    }
    await env.DB.prepare(`UPDATE web_subscriptions SET status = 'canceled', cancel_at_period_end = 1,
        canceled_at = COALESCE(canceled_at, ?), updated_at = ? WHERE stripe_subscription_id = ?`)
      .bind(Math.floor(Date.now() / 1000), new Date().toISOString(), sub.stripe_subscription_id).run();
    await webAudit(env, "membership.cancel.requested", row.user_id, sub.stripe_subscription_id, "immediate");
    const refreshed = await stripeSubscriptionRow(env, sub.stripe_subscription_id);
    return json({cancelled:true, cancelAtPeriodEnd:true, state:webSubscriptionState(refreshed, now), accessUntil:null});
  }
  if (state === "cancelled_active" || sub.cancel_at_period_end) {
    const accessUntil = state === "billing_retry" || !WEB_ENTITLED_STATES.has(state) || !sub.current_period_end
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
  const {results} = await env.DB.prepare(`SELECT detail FROM web_billing_audit
      WHERE user_id = ? AND action = 'checkout.session.created' AND detail IS NOT NULL
      GROUP BY detail ORDER BY MAX(id) DESC LIMIT 100`).bind(userId).all();
  const ids = results.map(row => String(row.detail ?? "")).filter(id => id.startsWith("cs_"));
  if (!ids.length) return {ok:true, expired:0};
  if (!config.enabled) {
    return {ok:false, response:json({error:"Your open checkout could not be expired automatically. Contact CGA Support before deleting your account.", code:"WEB_CANCEL_REQUIRED"}, 409)};
  }
  let expired = 0;
  for (const id of new Set(ids)) {
    let session;
    try { session = await stripeRequest(env, "GET", `/v1/checkout/sessions/${encodeURIComponent(id)}`); }
    catch {
      return {ok:false, response:json({error:"Your open checkout could not be expired right now. Nothing was deleted — try again or contact CGA Support.", code:"WEB_CANCEL_FAILED"}, 409)};
    }
    if (session?.status !== "open") continue;
    try { await stripeRequest(env, "POST", `/v1/checkout/sessions/${encodeURIComponent(id)}/expire`); }
    catch {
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
function webConsentPage({ title, body }) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#0C1828"><title>${esc(title)} · CGA Athletics</title><style>${pageStyle}</style></head>
<body><main><header><p class="eyebrow">CGA ATHLETICS</p><h1>${esc(title)}</h1>
<nav><a href="https://cgaathletics.fit/">Home</a><a href="/">App</a><a href="https://cgaathletics.fit/support">Support</a></nav></header>
${body}<footer><p>CGA Athletics · Where Strength Finds Purpose · cgaathletics.fit</p></footer></main></body></html>`;
}

function webConsentBody({ membership, publicInfo, returned = false, canceled = false, error = "" }) {
  const m = membership;
  const active = m?.provider === "web" && m?.entitled;
  const firstCharge = m?.trial && m?.expiresAt ? new Date(m.expiresAt).toISOString().slice(0, 10) : null;
  if (active) {
    return `${returned ? '<div class="card"><p><strong>Checkout complete.</strong> Your membership opens as soon as Stripe confirms payment by signed webhook. This page does not grant access by itself.</p></div>' : ""}
      <div class="card"><p><strong>CGA Athletics Membership — $${WEB_PRICE_USD.toFixed(2)} (USD) per month</strong></p>
      <ul><li>7-day free trial for eligible new subscribers, then $${WEB_PRICE_USD.toFixed(2)} per month.</li>
      <li>Your membership renews automatically each month unless you cancel before the renewal date.</li>
      <li>Cancel any time from Profile in the app, or on this page. Cancelling keeps access until the end of the period you paid for.</li>
      <li>Your current status: <strong>${esc(m.state)}</strong>${m.expiresAt ? ` · current period ends ${esc(String(m.expiresAt).slice(0, 10))}` : ""}.</li></ul></div>
      <p>Your confirmation: $${WEB_PRICE_USD.toFixed(2)} per month, ${WEB_TRIAL_DAYS}-day free trial if applicable${firstCharge ? `, first charge ${esc(firstCharge)}` : ""}, renews monthly, cancel any time in Profile or on this page.</p>
      <p>Payment is handled by Stripe. CGA Athletics never receives your card details.</p>`;
  }
  return `${canceled ? '<div class="card"><p>Checkout was cancelled. No charge was made.</p></div>' : ""}
    ${error ? `<div class="card"><p role="alert">${esc(error)}</p></div>` : ""}
    <div class="card"><p><strong>CGA Athletics Membership — $${WEB_PRICE_USD.toFixed(2)} (USD) per month</strong></p>
    <ul><li><strong>7-day free trial</strong> for eligible new subscribers. The first charge is $${WEB_PRICE_USD.toFixed(2)} on day 8 after you start the trial (today is ${new Date().toISOString().slice(0, 10)}).</li>
    <li>After the trial, your membership renews automatically every month at $${WEB_PRICE_USD.toFixed(2)} (USD) unless you cancel.</li>
    <li>Cancel any time online: Profile → Manage / Cancel membership in the app, or on this page. Cancelling is as easy as joining and keeps access until the end of the period you paid for. No cancellation fee.</li>
    <li>Payment is handled by Stripe hosted Checkout. CGA Athletics never sees or stores your card details.</li></ul></div>
    ${publicInfo?.blockedBy === "APPLE_MEMBERSHIP_ACTIVE" ? '<div class="card"><p>Your Apple membership is already active, so a second web membership is not offered.</p></div>' :
      publicInfo?.blockedBy === "WEB_MEMBERSHIP_ACTIVE" ? '<div class="card"><p>You already have a web membership. Manage or cancel it in Profile.</p></div>' :
      '<form method="post" action="/subscribe"><button type="submit">Continue to secure checkout</button></form><p>By continuing you agree to the <a href="https://cgaathletics.fit/terms">Terms</a> and <a href="https://cgaathletics.fit/subscription">Subscription terms</a>.</p>'}`;
}

async function webBillingRoutes(request, env, url) {
  if (url.pathname === "/api/web/stripe/webhook") {
    try { return await stripeWebhook(request, env); }
    catch { return json({error:"Webhook processing failed"}, 500); }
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
      const publicInfo = await webBillingPublic(env, row.user_id);
      const body = webConsentBody({membership, publicInfo, returned:url.searchParams.get("returned") === "1", canceled:url.searchParams.get("canceled") === "1"});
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
      const publicInfo = await webBillingPublic(env, row.user_id);
      return new Response(webConsentPage({title:"Manage your membership", body:webConsentBody({membership, publicInfo, error:message})}), {status:checkout.status, headers:{...responseHeaders, "Content-Type":"text/html; charset=utf-8"}});
    }
    const data = await checkout.json();
    return new Response(null, {status:303, headers:{...responseHeaders, "Location":data.url}});
  }
  return null;
}

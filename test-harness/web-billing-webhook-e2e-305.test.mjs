// #305 end-to-end synthetic webhook integration test (Refs #305 #331).
// Runs the real built Worker against in-memory D1 and a stubbed Stripe HTTP
// layer. No real Stripe key, no real secret and no production call is used:
// the webhook signing secret is generated in this process for this run only.
// Accounts are synthetic .test accounts; no real member row is touched.
//
// Covers: local signing secret, constant-time signature compare, unsigned and
// tampered payloads, stale timestamps, wrong-secret signatures, replay and
// duplicate event ids, nine event handlers, seven-day trial start, renewal,
// failed payment, recovery, cancellation, refund, dispute, duplicate checkout
// prevention and membership access changes.
// Run: node --test test-harness/web-billing-webhook-e2e-305.test.mjs
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";

const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
const workerSource = await readFile(SOURCE_DIR + "dist/server/index.js", "utf8");
const billingSource = await readFile(SOURCE_DIR + "worker/web-billing.mjs", "utf8");
const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"));

const results = [];
function check(name, condition, detail = "") {
  results.push({ name, pass: !!condition });
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}

const database = new DatabaseSync(":memory:");
database.exec(await readFile(SOURCE_DIR + "drizzle/0000_training_logs.sql", "utf8"));
const APP = "https://app.cgaathletics.fit";
const CAP = "capacitor://localhost";
const SESSION_SECRET = "e2e-synthetic-session-secret";
const PRICE = "price_e2e_synthetic_799";
const API_VERSION = "2026-12-16.endive";
const DAY = 86400;
const nowMs = Date.now();
const nowSec = Math.floor(nowMs / 1000);
// Locally generated test signing secret. It is never printed, stored or sent.
const WEBHOOK_SECRET = "whsec_" + randomBytes(24).toString("hex");
const WRONG_SECRET = "whsec_" + randomBytes(24).toString("hex");
let eventSeq = 0;

const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
const subscriptions = new Map();
const invoicePayments = new Map();
const checkoutSessions = new Map();
const disputes = new Map();
const charges = new Map();
const checkoutPosts = [];

function setSubscription(id, patch = {}) {
  const prior = subscriptions.get(id) ?? { id, object: "subscription", customer: "cus_" + id, cancel_at_period_end: false };
  const next = { ...prior, ...patch, id, object: "subscription" };
  subscriptions.set(id, next);
  return next;
}
function setInvoicePayment(invoiceId, { charge, paymentIntent }) {
  invoicePayments.set(invoiceId, [{ id: "inpay_" + invoiceId, object: "invoice_payment", payment: { type: "payment_intent", payment_intent: paymentIntent, charge } }]);
}
function setDispute(id, patch) {
  const next = { ...(disputes.get(id) ?? {}), ...patch, id, object: "dispute" };
  disputes.set(id, next);
  return next;
}

async function stripeFetch(url, init = {}) {
  const href = String(url);
  const u = new URL(href);
  const path = u.pathname;
  const method = init.method ?? "GET";
  if (path === "/v1/checkout/sessions" && method === "POST") {
    const form = new URLSearchParams(String(init.body ?? ""));
    checkoutPosts.push({ form, key: (init.headers ?? {})["Idempotency-Key"] ?? (init.headers ?? {})["idempotency-key"] ?? null });
    const id = "cs_e2e_" + checkoutPosts.length;
    const session = { id, object: "checkout.session", mode: form.get("mode"), status: "open", url: "https://checkout.stripe.test/c/pay/" + id, client_reference_id: form.get("client_reference_id") };
    checkoutSessions.set(id, session);
    return json(session);
  }
  if (path.startsWith("/v1/checkout/sessions/") && method === "GET") {
    const id = decodeURIComponent(path.slice("/v1/checkout/sessions/".length));
    const session = checkoutSessions.get(id);
    if (!session) return json({ error: { message: "No such checkout session", code: "resource_missing" } }, 404);
    return json(session);
  }
  if (path.startsWith("/v1/subscriptions/")) {
    const id = decodeURIComponent(path.slice("/v1/subscriptions/".length));
    if (method === "GET") {
      const sub = subscriptions.get(id);
      if (!sub) return json({ error: { message: "No such subscription", code: "resource_missing" } }, 404);
      return json(sub);
    }
    if (method === "DELETE") {
      const sub = subscriptions.get(id);
      if (!sub) return json({ error: { message: "No such subscription", code: "resource_missing" } }, 404);
      const canceled = setSubscription(id, { status: "canceled", canceled_at: nowSec });
      return json(canceled);
    }
  }
  if (path.startsWith("/v1/charges/") && method === "GET") {
    const id = decodeURIComponent(path.slice("/v1/charges/".length));
    const charge = charges.get(id);
    if (!charge) return json({ error: { message: "No such charge", code: "resource_missing" } }, 404);
    return json({ id, object: "charge", ...charge });
  }
  if (path.startsWith("/v1/disputes/") && method === "GET") {
    const id = decodeURIComponent(path.slice("/v1/disputes/".length));
    const dispute = disputes.get(id);
    if (!dispute) return json({ error: { message: "No such dispute", code: "resource_missing" } }, 404);
    return json(dispute);
  }
  if (path === "/v1/invoice_payments" && method === "GET") {
    const invoice = u.searchParams.get("invoice");
    return json({ object: "list", data: invoicePayments.get(invoice) ?? [] });
  }
  return json({ error: { message: "unexpected Stripe call " + method + " " + href } }, 500);
}

const env = {
  DB: { prepare(sql) {
    const statement = database.prepare(sql);
    const wrap = values => ({
      first: async () => statement.get(...values) ?? null,
      run: async () => statement.run(...values),
      all: async () => ({ results: statement.all(...values) })
    });
    return { bind: (...values) => wrap(values), ...wrap([]) };
  } },
  APP_PIN: "e2e-synthetic-pin",
  SESSION_SECRET,
  STRIPE_SECRET_KEY: "sk_test_e2e_synthetic_not_a_real_key",
  STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
  STRIPE_PRICE_ID: PRICE,
  STRIPE_FETCH: stripeFetch,
  WEB_PUBLIC_ORIGIN: APP
};

async function call(path, { method = "GET", token, cookie, body, origin, env: overrideEnv } = {}) {
  const headers = new Headers();
  if (token) headers.set("Authorization", "Bearer " + token);
  if (cookie) headers.set("Cookie", cookie);
  if (origin) headers.set("Origin", origin);
  let payload;
  if (body !== undefined) { payload = typeof body === "string" ? body : JSON.stringify(body); headers.set("Content-Type", "application/json"); }
  const response = await worker.fetch(new Request(APP + path, { method, headers, body: payload }), overrideEnv ?? env);
  const text = await response.text();
  let data = null; try { data = JSON.parse(text); } catch { /* html */ }
  return { status: response.status, text, data };
}
const answers = () => ({ birthYear: 1990, pathway: "strength", sport: "none", experience: "intermediate",
  goals: ["strength"], equipment: "full_gym", daysPerWeek: 3, minutes: 45, limitations: ["none"],
  jobTier: 2, sleepHours: 7, stress: "moderate", readiness: 7 });
async function register(email, name) {
  const age = await call("/api/app/age-eligibility", { method: "POST", body: { eligible: true } });
  const reg = await call("/api/app/register", { method: "POST", origin: CAP,
    body: { email, password: "strong-pass-305", name, ageEligibilityToken: age.data.token } });
  await call("/api/app/assessment", { method: "POST", token: reg.data.token, body: { answers: answers() } });
  return reg.data;
}
const membership = async token => (await call("/api/app/me", { token })).data?.membership;
const cookie = m => "triphasic_session=" + m.token;
const shellCanTrain = async m => {
  const home = await call("/", { cookie: cookie(m) });
  return home.status === 200 && !/isn’t active|isn't active/.test(home.text);
};

// ---- Webhook signing helpers ---------------------------------------------
function sign(payload, { secret = WEBHOOK_SECRET, t = Math.floor(Date.now() / 1000) } = {}) {
  const signature = createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex");
  return `t=${t},v1=${signature}`;
}
async function postWebhook(payload, { signature, headers = {} } = {}) {
  const finalHeaders = new Headers(headers);
  if (signature) finalHeaders.set("Stripe-Signature", signature);
  finalHeaders.set("Content-Type", "application/json");
  const response = await worker.fetch(new Request(APP + "/api/web/stripe/webhook",
    { method: "POST", headers: finalHeaders, body: payload }), env);
  const text = await response.text();
  let data = null; try { data = JSON.parse(text); } catch { /* text */ }
  return { status: response.status, data };
}
function eventPayload(type, object, { id = "evt_" + randomUUID(), created = nowSec + (++eventSeq), livemode = false, apiVersion = API_VERSION } = {}) {
  return JSON.stringify({ id, object: "event", api_version: apiVersion, type, created, livemode, data: { object } });
}
async function sendEvent(type, object, { signature, rawBody, ...options } = {}) {
  const payload = rawBody ?? eventPayload(type, object, options);
  const response = await postWebhook(payload, { signature: signature === undefined ? sign(payload) : signature });
  return { ...response, id: options.id, payload };
}

// ---- 1. Synthetic signing secret and signature verification --------------
check("the harness generates its own test signing secret (not a real secret)",
  WEBHOOK_SECRET.startsWith("whsec_") && WEBHOOK_SECRET.length === 54 && WEBHOOK_SECRET !== WRONG_SECRET);
check("webhook signature verification uses the shared constant-time comparator",
  /signatures\.some\(signature => constantTimeEqual\(signature, expected\)\)/.test(billingSource));

const unsignedPayload = eventPayload("customer.subscription.created", { id: "sub_none" });
const unsigned = await postWebhook(unsignedPayload);
check("an unsigned webhook payload is rejected", unsigned.status === 401);

const tamperedBase = eventPayload("customer.subscription.created", { id: "sub_tamper", status: "trialing" });
const tamperedSignature = sign(tamperedBase);
const tampered = await postWebhook(tamperedBase.replace('"trialing"', '"active"'), { signature: tamperedSignature });
check("a tampered payload with the original signature is rejected", tampered.status === 401);

const stalePayload = eventPayload("customer.subscription.created", { id: "sub_stale" });
const stale = await postWebhook(stalePayload, { signature: sign(stalePayload, { t: nowSec - 3600 }) });
check("a stale webhook timestamp is rejected", stale.status === 401);

const wrongSecretPayload = eventPayload("customer.subscription.created", { id: "sub_wrong" });
const wrongSecret = await postWebhook(wrongSecretPayload, { signature: sign(wrongSecretPayload, { secret: WRONG_SECRET }) });
check("a payload signed with a different secret is rejected", wrongSecret.status === 401);

const wrongVersionPayload = eventPayload("customer.subscription.created", { id: "sub_version" }, { apiVersion: "2025-01-01.acacia" });
const wrongVersion = await postWebhook(wrongVersionPayload, { signature: sign(wrongVersionPayload) });
check("a webhook event for a different Stripe API version is rejected", wrongVersion.status === 400);

const livePayload = eventPayload("customer.subscription.created", { id: "sub_live" }, { livemode: true });
const live = await postWebhook(livePayload, { signature: sign(livePayload) });
check("a live-mode webhook event is rejected in test mode", live.status === 400);

// ---- 2. Synthetic .test accounts -----------------------------------------
const A = await register("e2e-trial@example.test", "E2E Trial");
const B = await register("e2e-refund@example.test", "E2E Refund");
const C = await register("e2e-dispute@example.test", "E2E Dispute");
const testAccounts = database.prepare("SELECT l.email, a.test_account FROM accounts a JOIN app_logins l ON l.user_id = a.user_id WHERE a.user_id IN (?, ?, ?)")
  .all(A.account.id, B.account.id, C.account.id);
check("three synthetic .test accounts exist and are not marked as real test accounts",
  [A, B, C].every(m => m?.token && m.account?.id) && new Set([A, B, C].map(m => m.account.id)).size === 3 &&
  testAccounts.length === 3 && testAccounts.every(r => String(r.email).endsWith(".test")) && testAccounts.every(r => r.test_account === 0));

// ---- 3. Checkout + duplicate checkout prevention ------------------------
const checkout1 = await call("/api/app/web/checkout", { method: "POST", origin: CAP, token: A.token, body: {} });
check("first checkout starts a 7-day trial Checkout session",
  checkout1.status === 200 && checkout1.data?.trialEligible === true && checkout1.data?.trialDays === 7 &&
  typeof checkout1.data?.url === "string" && checkoutPosts.length === 1 &&
  checkoutPosts[0].form.get("subscription_data[trial_period_days]") === "7" &&
  checkoutPosts[0].form.get("client_reference_id") === A.account.id &&
  checkoutPosts[0].form.get("line_items[0][price]") === PRICE &&
  checkoutPosts[0].form.get("mode") === "subscription" &&
  /^checkout-/.test(String(checkoutPosts[0].key ?? "")));
const checkout2 = await call("/api/app/web/checkout", { method: "POST", origin: CAP, token: A.token, body: {} });
check("a repeated checkout reuses the one open session and does not create a second charge",
  checkout2.status === 200 && checkoutPosts.length === 1 &&
  checkout2.data?.sessionId === checkout1.data.sessionId && checkout2.data?.url === checkout1.data.url);

// ---- 4. Member A: trial start, renewal, failed payment, recovery, cancel --
const SUB_A = "sub_e2e_a";
const trialEnd = nowSec + 7 * DAY;
const periodEnd2 = nowSec + 37 * DAY;
const periodEnd3 = nowSec + 67 * DAY;
const checkoutEvent = await sendEvent("checkout.session.completed", {
  id: checkout1.data.sessionId, object: "checkout.session", mode: "subscription",
  subscription: SUB_A, customer: "cus_" + SUB_A, client_reference_id: A.account.id,
  metadata: { user_id: A.account.id }
}, { id: "evt_e2e_a_checkout" });
const afterCheckout = await membership(A.token);
const rowAfterCheckout = database.prepare("SELECT * FROM web_subscriptions WHERE stripe_subscription_id = ?").get(SUB_A);
check("checkout.session.completed links the incomplete subscription without granting access yet",
  checkoutEvent.status === 200 && afterCheckout?.entitled === false &&
  rowAfterCheckout?.user_id === A.account.id && rowAfterCheckout?.status === "incomplete" &&
  !(await shellCanTrain(A)));

setSubscription(SUB_A, { status: "trialing", trial_start: nowSec, trial_end: trialEnd, current_period_end: trialEnd,
  cancel_at_period_end: false, metadata: { user_id: A.account.id }, items: { data: [{ price: { id: PRICE }, current_period_end: trialEnd }] } });
const subCreated = await sendEvent("customer.subscription.created", subscriptions.get(SUB_A), { id: "evt_e2e_a_created" });
const trial = await membership(A.token);
const rowTrial = database.prepare("SELECT * FROM web_subscriptions WHERE stripe_subscription_id = ?").get(SUB_A);
const trialClaim = database.prepare("SELECT user_id FROM web_trial_claims WHERE user_id = ?").get(A.account.id);
check("customer.subscription.created starts the seven-day trial and grants training access",
  subCreated.status === 200 && trial?.state === "trial" && trial?.entitled === true && trial?.trial === true &&
  rowTrial?.ever_trial === 1 && !!trialClaim && await shellCanTrain(A),
  `state=${trial?.state} entitled=${trial?.entitled}`);

// Renewal: paid invoice converts the trial to active and records one paid period.
setInvoicePayment("in_e2e_a_renew_1", { charge: "ch_e2e_a_1", paymentIntent: "pi_e2e_a_1" });
charges.set("ch_e2e_a_1", { payment_intent: "pi_e2e_a_1" });
setSubscription(SUB_A, { status: "active", trial_start: nowSec, trial_end: trialEnd, current_period_end: periodEnd2 });
const renewEvent = await sendEvent("invoice.paid", {
  id: "in_e2e_a_renew_1", object: "invoice", customer: "cus_" + SUB_A, amount_paid: 799, created: nowSec + 8 * DAY,
  lines: { data: [{ period: { start: trialEnd, end: periodEnd2 } }] },
  parent: { type: "subscription_details", subscription_details: { subscription: SUB_A, metadata: { user_id: A.account.id } } }
}, { id: "evt_e2e_a_renew_1", created: nowSec + 8 * DAY });
const active = await membership(A.token);
const rowActive = database.prepare("SELECT * FROM web_subscriptions WHERE stripe_subscription_id = ?").get(SUB_A);
const chargeRow = database.prepare("SELECT * FROM web_billing_charges WHERE stripe_subscription_id = ?").get(SUB_A);
check("invoice.paid renewal moves the trial to active and records the paid period",
  renewEvent.status === 200 && active?.state === "active" && active?.entitled === true &&
  rowActive?.paid_periods === 1 && !!chargeRow && chargeRow?.charge_id === "ch_e2e_a_1" && await shellCanTrain(A),
  `state=${active?.state} paid_periods=${rowActive?.paid_periods}`);

// Replay protection keyed by event id.
const replay = await sendEvent("invoice.paid", {
  id: "in_e2e_a_renew_1", object: "invoice", customer: "cus_" + SUB_A, amount_paid: 799,
  lines: { data: [{ period: { start: trialEnd, end: periodEnd2 } }] },
  parent: { type: "subscription_details", subscription_details: { subscription: SUB_A, metadata: { user_id: A.account.id } } }
}, { id: "evt_e2e_a_renew_1", signature: sign(renewEvent.payload), rawBody: renewEvent.payload });
const rowReplay = database.prepare("SELECT paid_periods FROM web_subscriptions WHERE stripe_subscription_id = ?").get(SUB_A);
const eventRow = database.prepare("SELECT event_id FROM web_billing_events WHERE event_id = ?").get("evt_e2e_a_renew_1");
check("replaying the same event id is acknowledged as a duplicate and applies nothing twice",
  replay.status === 200 && replay.data?.duplicate === true && rowReplay?.paid_periods === 1 && !!eventRow);
const duplicateInvoiceEvent = await sendEvent("invoice.paid", {
  id: "in_e2e_a_renew_1", object: "invoice", customer: "cus_" + SUB_A, amount_paid: 799,
  lines: { data: [{ period: { start: trialEnd, end: periodEnd2 } }] },
  parent: { type: "subscription_details", subscription_details: { subscription: SUB_A, metadata: { user_id: A.account.id } } }
}, { id: "evt_e2e_a_renew_dup", created: nowSec + 8 * DAY + 5 });
const rowDupInvoice = database.prepare("SELECT paid_periods FROM web_subscriptions WHERE stripe_subscription_id = ?").get(SUB_A);
check("a different event id with the same invoice id does not count the payment twice",
  duplicateInvoiceEvent.status === 200 && rowDupInvoice?.paid_periods === 1);

// Failed payment pauses access; a later paid invoice recovers it.
setSubscription(SUB_A, { status: "past_due", current_period_end: periodEnd2 });
const failedInvoice = await sendEvent("invoice.payment_failed", {
  id: "in_e2e_a_fail", object: "invoice", customer: "cus_" + SUB_A, amount_paid: 0, created: nowSec + 30 * DAY,
  lines: { data: [{ period: { start: trialEnd, end: periodEnd2 } }] },
  parent: { type: "subscription_details", subscription_details: { subscription: SUB_A, metadata: { user_id: A.account.id } } }
}, { id: "evt_e2e_a_fail", created: nowSec + 30 * DAY });
const retry = await membership(A.token);
const rowRetry = database.prepare("SELECT * FROM web_subscriptions WHERE stripe_subscription_id = ?").get(SUB_A);
const journalClosed = await call("/api/journal", { cookie: cookie(A) });
check("invoice.payment_failed enters billing_retry, closes training and records the failed invoice",
  failedInvoice.status === 200 && retry?.state === "billing_retry" && retry?.entitled === false &&
  !!rowRetry?.payment_failed_at && journalClosed.status === 403 &&
  database.prepare("SELECT outcome FROM web_billing_invoices WHERE invoice_id = ?").get("in_e2e_a_fail")?.outcome === "failed",
  `state=${retry?.state} journal=${journalClosed.status}`);

setInvoicePayment("in_e2e_a_recover", { charge: "ch_e2e_a_2", paymentIntent: "pi_e2e_a_2" });
charges.set("ch_e2e_a_2", { payment_intent: "pi_e2e_a_2" });
setSubscription(SUB_A, { status: "active", current_period_end: periodEnd3 });
const recovery = await sendEvent("invoice.paid", {
  id: "in_e2e_a_recover", object: "invoice", customer: "cus_" + SUB_A, amount_paid: 799, created: nowSec + 31 * DAY,
  lines: { data: [{ period: { start: nowSec + 1 * DAY, end: periodEnd3 } }] },
  parent: { type: "subscription_details", subscription_details: { subscription: SUB_A, metadata: { user_id: A.account.id } } }
}, { id: "evt_e2e_a_recover", created: nowSec + 31 * DAY });
const recovered = await membership(A.token);
const rowRecovered = database.prepare("SELECT * FROM web_subscriptions WHERE stripe_subscription_id = ?").get(SUB_A);
check("a later paid invoice clears billing_retry and restores training access",
  recovery.status === 200 && recovered?.state === "active" && recovered?.entitled === true &&
  rowRecovered?.payment_failed_at === null && rowRecovered?.paid_periods === 2 && await shellCanTrain(A));

// Cancellation at period end, then the deleted subscription expires.
setSubscription(SUB_A, { status: "active", cancel_at_period_end: true, current_period_end: periodEnd3 });
const cancelUpdate = await sendEvent("customer.subscription.updated", subscriptions.get(SUB_A), {
  id: "evt_e2e_a_cancel_update", created: nowSec + 40 * DAY
});
const cancelling = await membership(A.token);
const rowCancelling = database.prepare("SELECT cancel_at_period_end FROM web_subscriptions WHERE stripe_subscription_id = ?").get(SUB_A);
check("customer.subscription.updated cancel-at-period-end keeps access through the paid period",
  cancelUpdate.status === 200 && cancelling?.state === "cancelled_active" && cancelling?.entitled === true &&
  cancelling?.autoRenew === false && rowCancelling?.cancel_at_period_end === 1);
setSubscription(SUB_A, { status: "canceled", cancel_at_period_end: true, current_period_end: nowSec - 60 });
const deleted = await sendEvent("customer.subscription.deleted", subscriptions.get(SUB_A), {
  id: "evt_e2e_a_deleted", created: nowSec + 70 * DAY
});
const expired = await membership(A.token);
check("customer.subscription.deleted after the paid period ends access",
  deleted.status === 200 && expired?.state === "expired" && expired?.entitled === false && !(await shellCanTrain(A)),
  `state=${expired?.state}`);

// ---- 5. Member B: active membership, refund, duplicate checkout prevention --
const SUB_B = "sub_e2e_b";
setSubscription(SUB_B, { status: "active", current_period_end: nowSec + 30 * DAY, metadata: { user_id: B.account.id },
  items: { data: [{ price: { id: PRICE }, current_period_end: nowSec + 30 * DAY }] } });
await sendEvent("checkout.session.completed", { id: "cs_e2e_b", object: "checkout.session", mode: "subscription",
  subscription: SUB_B, customer: "cus_" + SUB_B, client_reference_id: B.account.id, metadata: { user_id: B.account.id } },
{ id: "evt_e2e_b_checkout" });
await sendEvent("customer.subscription.created", subscriptions.get(SUB_B), { id: "evt_e2e_b_created" });
setInvoicePayment("in_e2e_b_1", { charge: "ch_e2e_b_1", paymentIntent: "pi_e2e_b_1" });
charges.set("ch_e2e_b_1", { payment_intent: "pi_e2e_b_1" });
await sendEvent("invoice.paid", {
  id: "in_e2e_b_1", object: "invoice", customer: "cus_" + SUB_B, amount_paid: 799, created: nowSec + 1 * DAY,
  lines: { data: [{ period: { start: nowSec, end: nowSec + 30 * DAY } }] },
  parent: { type: "subscription_details", subscription_details: { subscription: SUB_B, metadata: { user_id: B.account.id } } }
}, { id: "evt_e2e_b_paid", created: nowSec + 1 * DAY });
const bActive = await membership(B.token);
check("a second member's active web membership grants access", bActive?.state === "active" && bActive?.entitled === true);
const blockedCheckout = await call("/api/app/web/checkout", { method: "POST", origin: CAP, token: B.token, body: {} });
check("duplicate checkout prevention refuses a second checkout while the web membership is active",
  blockedCheckout.status === 409 && blockedCheckout.data?.code === "WEB_MEMBERSHIP_ACTIVE");
const refund = await sendEvent("charge.refunded", { id: "ch_e2e_b_1", object: "charge", charge: "ch_e2e_b_1",
  payment_intent: "pi_e2e_b_1", customer: "cus_" + SUB_B, amount: 799, amount_refunded: 799, refunded: true, created: nowSec + 2 * DAY },
{ id: "evt_e2e_b_refund", created: nowSec + 2 * DAY });
const bRefunded = await membership(B.token);
const bCharge = database.prepare("SELECT * FROM web_billing_charges WHERE stripe_subscription_id = ?").get(SUB_B);
const bJournal = await call("/api/journal", { cookie: cookie(B) });
check("charge.refunded records the refund on the payment and ends access",
  refund.status === 200 && bRefunded?.state === "refunded" && bRefunded?.entitled === false &&
  !!bCharge?.refunded_at && bJournal.status === 403 && !(await shellCanTrain(B)),
  `state=${bRefunded?.state} journal=${bJournal.status}`);

// ---- 6. Member C: active membership, dispute hold, won dispute ------------
const SUB_C = "sub_e2e_c";
setSubscription(SUB_C, { status: "active", current_period_end: nowSec + 30 * DAY, metadata: { user_id: C.account.id },
  items: { data: [{ price: { id: PRICE }, current_period_end: nowSec + 30 * DAY }] } });
await sendEvent("checkout.session.completed", { id: "cs_e2e_c", object: "checkout.session", mode: "subscription",
  subscription: SUB_C, customer: "cus_" + SUB_C, client_reference_id: C.account.id, metadata: { user_id: C.account.id } },
{ id: "evt_e2e_c_checkout" });
await sendEvent("customer.subscription.created", subscriptions.get(SUB_C), { id: "evt_e2e_c_created" });
setInvoicePayment("in_e2e_c_1", { charge: "ch_e2e_c_1", paymentIntent: "pi_e2e_c_1" });
charges.set("ch_e2e_c_1", { payment_intent: "pi_e2e_c_1" });
await sendEvent("invoice.paid", {
  id: "in_e2e_c_1", object: "invoice", customer: "cus_" + SUB_C, amount_paid: 799, created: nowSec + 1 * DAY,
  lines: { data: [{ period: { start: nowSec, end: nowSec + 30 * DAY } }] },
  parent: { type: "subscription_details", subscription_details: { subscription: SUB_C, metadata: { user_id: C.account.id } } }
}, { id: "evt_e2e_c_paid", created: nowSec + 1 * DAY });
const cActive = await membership(C.token);
check("a third member's active web membership grants access", cActive?.state === "active" && cActive?.entitled === true);
setDispute("dp_e2e_c", { charge: "ch_e2e_c_1", payment_intent: "pi_e2e_c_1", status: "needs_response", created: nowSec + 2 * DAY });
const disputeOpened = await sendEvent("charge.dispute.created", disputes.get("dp_e2e_c"), { id: "evt_e2e_c_dispute_open", created: nowSec + 2 * DAY });
const cDisputed = await membership(C.token);
const cDisputeJournal = await call("/api/journal", { cookie: cookie(C) });
check("charge.dispute.created puts a hold on access",
  disputeOpened.status === 200 && cDisputed?.state === "disputed" && cDisputed?.entitled === false &&
  cDisputeJournal.status === 403 && !(await shellCanTrain(C)),
  `state=${cDisputed?.state} journal=${cDisputeJournal.status}`);
setDispute("dp_e2e_c", { status: "won" });
const disputeClosed = await sendEvent("charge.dispute.closed", disputes.get("dp_e2e_c"), { id: "evt_e2e_c_dispute_won", created: nowSec + 2 * DAY + 3600 });
const cRestored = await membership(C.token);
check("charge.dispute.closed won lifts the dispute hold and restores access",
  disputeClosed.status === 200 && cRestored?.state === "active" && cRestored?.entitled === true && await shellCanTrain(C),
  `state=${cRestored?.state}`);

// ---- 7. All nine event types were handled and recorded -------------------
const handledTypes = new Set(database.prepare("SELECT event_type FROM web_billing_events").all().map(row => row.event_type));
const nine = ["checkout.session.completed", "customer.subscription.created", "customer.subscription.updated",
  "customer.subscription.deleted", "invoice.paid", "invoice.payment_failed", "charge.refunded",
  "charge.dispute.created", "charge.dispute.closed"];
const missingTypes = nine.filter(type => !handledTypes.has(type));
check("all nine webhook event types were signed, accepted and recorded by event id",
  missingTypes.length === 0, missingTypes.length ? "missing: " + missingTypes.join(", ") : `${handledTypes.size} types`);

const failed = results.filter(r => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} webhook end-to-end checks passed`);
process.exit(failed.length ? 1 : 0);

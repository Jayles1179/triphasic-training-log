// Web membership infrastructure checks (FB-01, Refs #305).
// Runs the REAL built Worker against an in-memory D1 with a stubbed Stripe
// HTTP layer. Proves:
//  (a) off by default: without test-mode Worker secrets no page is offered,
//      no route creates a Checkout session and no webhook is processed;
//  (b) Checkout session creation uses the $7.99 price and 7-day trial, sends
//      no card data, and is refused for underage/not-eligible and active
//      Apple accounts;
//  (c) webhook signatures: bad signature, missing header and stale timestamp
//      are refused; live-mode events are refused;
//  (d) verified events alone grant access: trial, active, cancelled but paid
//      through, payment retry, expired, refunded and disputed; replay and
//      out-of-order events keep the correct final state;
//  (e) one trial per account; a second checkout omits the trial;
//  (f) test-mode records never count in the Apple revenue figures;
//  (g) the pre-consent screen states price, trial, first charge, renewal and
//      cancellation, and a retained confirmation repeats them.
// Run: node web-billing.check.mjs
import { createHmac, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";

const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
execFileSync("node", ["scripts/build.mjs"], { cwd: SOURCE_DIR, stdio: "inherit" });
const workerSource = await readFile(SOURCE_DIR + "dist/server/index.js", "utf8");
const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"));

const results = [];
function check(name, condition, detail = "") {
  results.push({ name, pass: !!condition });
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}

const database = new DatabaseSync(":memory:");
database.exec(await readFile(SOURCE_DIR + "drizzle/0000_training_logs.sql", "utf8"));
const SECRET = "web-billing-test-secret";
const PRICE = "price_test_membership_monthly";
const WEBHOOK_SECRET = "whsec_test_web_billing_secret";
const APP = "https://app.cgaathletics.fit";
const APEX = "https://cgaathletics.fit";
const CAP = "capacitor://localhost";
const calls = [];
let failStripeDelete = false;
let failSubscriptionCancel = false;
let failCheckoutExpire = false;
let failCheckoutCreate = false;
let checkoutExpireGone = false;
let checkoutGetBarrier = null;
// Stateful Stripe stub: keeps subscription state, Checkout session state and
// replays the first answer for an Idempotency-Key (500 included), as Stripe
// does for at least 24 hours.
const stripeSubscriptions = new Map();
const stripeCharges = new Map();
const invoicePaymentsByInvoice = new Map();
const stripeCheckoutSessions = new Map();
const idempotentResponses = new Map();
// Issue #305 follow-up: while a Checkout create with an Idempotency-Key is
// still running, Stripe refuses another request with the same key using the
// error code idempotency_key_in_use. The refusal is not cached.
const checkoutCreateInFlight = new Set();
let checkoutCreateHold = null;
function holdNextCheckoutCreate() {
  let enteredResolve, releaseResolve;
  const entered = new Promise(resolve => { enteredResolve = resolve; });
  const gate = new Promise(resolve => { releaseResolve = resolve; });
  checkoutCreateHold = async () => { checkoutCreateHold = null; enteredResolve(); await gate; };
  return { entered, release: () => releaseResolve() };
}
function stripeSubscriptionState(id) {
  if (!stripeSubscriptions.has(id)) stripeSubscriptions.set(id, {
    id, object: "subscription", status: "active", cancel_at_period_end: false,
    current_period_end: Math.floor(Date.now() / 1000) + 30 * 86400
  });
  return stripeSubscriptions.get(id);
}
async function stripeFetch(url, init) {
  calls.push({ url: String(url), method: init?.method ?? "GET", headers: init?.headers ?? {}, body: init?.body ?? null });
  const path = new URL(String(url)).pathname;
  const key = init?.headers?.["Idempotency-Key"] ?? null;
  if (key && idempotentResponses.has(key)) {
    const cached = idempotentResponses.get(key);
    return new Response(cached.body, { status: cached.status, headers: { "Content-Type": "application/json" } });
  }
  const json = (value, status = 200) => {
    const body = JSON.stringify(value);
    if (key) idempotentResponses.set(key, { body, status });
    return new Response(body, { status, headers: { "Content-Type": "application/json" } });
  };
  if (path === "/v1/checkout/sessions" && init?.method === "POST") {
    if (key && checkoutCreateInFlight.has(key)) {
      return new Response(JSON.stringify({ error: { message: "This object cannot be accessed right now because another API request or Stripe process is currently accessing it. If you see this error, wait a moment and try again.", type: "invalid_request_error", code: "idempotency_key_in_use" } }), { status: 400, headers: { "Content-Type": "application/json" } });
    }
    if (key) checkoutCreateInFlight.add(key);
    try {
      if (checkoutCreateHold) { const hold = checkoutCreateHold; checkoutCreateHold = null; await hold(key); }
      if (failCheckoutCreate) return json({ error: { message: "Stripe is temporarily unavailable" } }, 500);
      const id = "cs_test_" + (calls.length);
      const url = "https://checkout.stripe.test/c/pay/" + id;
      stripeCheckoutSessions.set(id, { id, status: "open", url, subscription: "sub_test_1" });
      return json({ id, url, subscription: "sub_test_1" });
    } finally {
      if (key) checkoutCreateInFlight.delete(key);
    }
  }
  if (path === "/v1/billing_portal/sessions") {
    return json({ id: "bps_test_1", url: "https://billing.stripe.test/session/bps_test_1" });
  }
  if (path.startsWith("/v1/checkout/sessions/") && init?.method === "GET") {
    const id = decodeURIComponent(path.slice("/v1/checkout/sessions/".length));
    if (checkoutGetBarrier && id === checkoutGetBarrier.id) {
      const arrived = ++checkoutGetBarrier.arrived;
      if (arrived >= checkoutGetBarrier.target) checkoutGetBarrier.release();
      if (arrived <= checkoutGetBarrier.target) await checkoutGetBarrier.promise;
    }
    const session = stripeCheckoutSessions.get(id);
    if (!session) return json({ error: { message: "No such checkout session", code: "resource_missing" } }, 404);
    return json({ id, object: "checkout.session", status: session.status, url: session.url, subscription: session.subscription ?? null });
  }
  if (path.startsWith("/v1/checkout/sessions/") && path.endsWith("/expire") && init?.method === "POST") {
    const id = decodeURIComponent(path.slice("/v1/checkout/sessions/".length, - "/expire".length));
    if (failCheckoutExpire) return json({ error: { message: "Stripe is temporarily unavailable" } }, 503);
    if (checkoutExpireGone) return json({ error: { message: "No such checkout session", code: "resource_missing" } }, 404);
    const session = stripeCheckoutSessions.get(id);
    if (!session) return json({ error: { message: "No such checkout session", code: "resource_missing" } }, 404);
    if (session.status === "open") session.status = "expired";
    return json({ id, object: "checkout.session", status: session.status });
  }
  if (path.startsWith("/v1/subscriptions/") && init?.method === "POST") {
    const id = decodeURIComponent(path.slice("/v1/subscriptions/".length));
    if (failSubscriptionCancel) return json({ error: { message: "Stripe is temporarily unavailable" } }, 503);
    const state = stripeSubscriptionState(id);
    const form = new URLSearchParams(String(init?.body ?? ""));
    if (form.has("cancel_at_period_end")) state.cancel_at_period_end = form.get("cancel_at_period_end") === "true";
    return json({ ...state, object: "subscription" });
  }
  if (path.startsWith("/v1/subscriptions/") && init?.method === "DELETE") {
    if (failStripeDelete) return json({ error: { message: "Stripe is temporarily unavailable" } }, 503);
    const id = decodeURIComponent(path.slice("/v1/subscriptions/".length));
    const state = stripeSubscriptionState(id);
    state.status = "canceled";
    state.cancel_at_period_end = true;
    return json({ ...state, object: "subscription" });
  }
  if (path.startsWith("/v1/subscriptions/") && (init?.method ?? "GET") === "GET") {
    const id = decodeURIComponent(path.slice("/v1/subscriptions/".length));
    const state = stripeSubscriptions.get(id);
    if (!state) return json({ error: { message: "No such subscription", code: "resource_missing" } }, 404);
    const { _eventCreated, ...clean } = state;
    return json({ ...clean, object: "subscription" });
  }
  if (path.startsWith("/v1/charges/") && (init?.method ?? "GET") === "GET") {
    const id = decodeURIComponent(path.slice("/v1/charges/".length));
    const charge = stripeCharges.get(id);
    if (!charge) return json({ error: { message: "No such charge", code: "resource_missing" } }, 404);
    return json({ ...charge, object: "charge" });
  }
  if (path.startsWith("/v1/disputes/") && (init?.method ?? "GET") === "GET") {
    // No stored dispute state here: the worker falls back to the event object.
    return json({ error: { message: "No such dispute", code: "resource_missing" } }, 404);
  }
  if (path === "/v1/invoice_payments" && (init?.method ?? "GET") === "GET") {
    const invoice = new URL(String(url)).searchParams.get("invoice");
    return json({ object: "list", data: invoicePaymentsByInvoice.get(invoice) ?? [] });
  }
  return json({ error: { message: "unexpected Stripe call" } }, 500);
}
const baseEnv = {
  DB: {
    prepare(sql) {
      const statement = database.prepare(sql);
      const wrap = values => ({
        first: async () => statement.get(...values) ?? null,
        run: async () => statement.run(...values),
        all: async () => ({ results: statement.all(...values) })
      });
      return { bind: (...values) => wrap(values), ...wrap([]) };
    }
  },
  APP_PIN: "jason-web-billing-pin",
  SESSION_SECRET: SECRET,
  STRIPE_SECRET_KEY: "sk_test_web_billing_fake_key",
  STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
  STRIPE_PRICE_ID: PRICE,
  STRIPE_FETCH: stripeFetch,
  WEB_PUBLIC_ORIGIN: APP
};
async function call(path, { env = baseEnv, method = "GET", body, token, cookie, origin, host = APP, headers: extra = {} } = {}) {
  const headers = new Headers(extra);
  if (token) headers.set("Authorization", "Bearer " + token);
  if (cookie) headers.set("Cookie", cookie);
  if (origin) headers.set("Origin", origin);
  let payload;
  if (body !== undefined) { payload = typeof body === "string" ? body : JSON.stringify(body); headers.set("Content-Type", "application/json"); }
  const response = await worker.fetch(new Request(host + path, { method, headers, body: payload }), env);
  const text = await response.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* html */ }
  return { status: response.status, headers: response.headers, text, data };
}
const answers = () => ({ birthYear: 1990, pathway: "strength", sport: "none", experience: "intermediate",
  goals: ["strength"], equipment: "full_gym", daysPerWeek: 3, minutes: 45, limitations: ["none"],
  jobTier: 2, sleepHours: 7, stress: "moderate", readiness: 7 });
async function register(email, name) {
  const age = await call("/api/app/age-eligibility", { method: "POST", body: { eligible: true } });
  const reg = await call("/api/app/register", { method: "POST", origin: CAP,
    body: { email, password: "strong-pass-123", name, ageEligibilityToken: age.data.token } });
  return reg.data;
}
const A = await register("web-a@example.test", "Web A");
const B = await register("web-b@example.test", "Web B");
check("setup: two synthetic .test app accounts exist", A?.token && B?.token && A.account.id !== B.account.id);
await call("/api/app/assessment", { method: "POST", token: A.token, body: { answers: answers() } });
const cookieA = "triphasic_session=" + A.token;

// ---- (a) off by default ------------------------------------------------
{
  const offEnv = { ...baseEnv };
  delete offEnv.STRIPE_SECRET_KEY;
  delete offEnv.STRIPE_WEBHOOK_SECRET;
  delete offEnv.STRIPE_PRICE_ID;
  const before = calls.length;
  const checkout = await call("/api/app/web/checkout", { env: offEnv, method: "POST", token: A.token, body: {} });
  check("off by default: checkout route refuses and creates no Stripe session", checkout.status === 503 && checkout.data?.code === "BILLING_UNAVAILABLE" && calls.length === before);
  const page = await call("/subscribe", { env: offEnv, cookie: cookieA });
  check("off by default: /subscribe is not offered", page.status === 404);
  const hook = await call("/api/web/stripe/webhook", { env: offEnv, method: "POST", body: "{}", headers: { "Stripe-Signature": "t=1,v1=bad" } });
  check("off by default: webhook is not processed", hook.status === 503);
  const liveKeyEnv = { ...baseEnv, STRIPE_SECRET_KEY: "sk_live_never_used" };
  const live = await call("/api/app/web/checkout", { env: liveKeyEnv, method: "POST", token: A.token, body: {} });
  check("a live Stripe key keeps web billing off", live.status === 503 && live.data?.code === "BILLING_UNAVAILABLE");
  const meOff = await call("/api/app/me", { env: offEnv, token: A.token });
  check("off by default: the app reports web billing disabled", meOff.data?.webBilling?.enabled === false);
}

// ---- (b) checkout session + eligibility --------------------------------
const beforeCheckout = calls.length;
const checkout = await call("/api/app/web/checkout", { method: "POST", origin: CAP, token: A.token, body: {} });
check("checkout creates a hosted Stripe Checkout session and returns only its URL", checkout.status === 200 &&
  typeof checkout.data?.url === "string" && checkout.data.url.startsWith("https://checkout.stripe.test/") && calls.length === beforeCheckout + 1);
const stripeCall = calls.at(-1);
const form = new URLSearchParams(String(stripeCall.body));
check("checkout uses the $7.99 monthly price and a 7-day trial", stripeCall.method === "POST" &&
  stripeCall.url.endsWith("/v1/checkout/sessions") && form.get("mode") === "subscription" &&
  form.get("line_items[0][price]") === PRICE && form.get("subscription_data[trial_period_days]") === "7" &&
  form.get("subscription_data[metadata][user_id]") === A.account.id && form.get("client_reference_id") === A.account.id);
check("checkout sends no card data and uses the test secret", ![...form.keys()].some(key => /card|number|cvc/i.test(key)) &&
  stripeCall.headers.Authorization === "Bearer sk_test_web_billing_fake_key");
const underage = await call("/api/app/age-eligibility", { method: "POST", token: B.token, body: { eligible: false } });
const underCheckout = await call("/api/app/web/checkout", { method: "POST", token: B.token, body: {} });
check("underage/held account cannot start a web checkout", underage.status === 200 && underCheckout.status === 403 && underCheckout.data?.code === "AGE_GATE_HOLD");
database.prepare("UPDATE accounts SET age_eligible = 0, adult_attested_at = NULL, underage = 0 WHERE user_id = ?").run(B.account.id);
const noEligibility = await call("/api/app/web/checkout", { method: "POST", token: B.token, body: {} });
check("account without adult eligibility cannot start a web checkout", noEligibility.status === 403 && noEligibility.data?.code === "AGE_ELIGIBILITY_REQUIRED");
database.prepare("UPDATE accounts SET age_eligible = 1 WHERE user_id = ?").run(B.account.id);
const appleUntil = Date.now() + 10 * 86400000;
database.prepare(`INSERT INTO apple_subscriptions (original_transaction_id, user_id, product_id, environment,
  latest_transaction_id, purchase_date, expires_at, is_trial, ever_trial, paid_periods, auto_renew, billing_retry, updated_at)
  VALUES (?, ?, ?, 'Production', ?, ?, ?, 0, 0, 1, 1, 0, ?)`)
  .run("apple-web-conflict-1", B.account.id, "fit.cgaathletics.membership.monthly", "apple-web-conflict-1", Date.now() - 86400000, appleUntil, new Date().toISOString());
const appleConflict = await call("/api/app/web/checkout", { method: "POST", token: B.token, body: {} });
check("an account with active Apple access cannot buy a second web membership by accident", appleConflict.status === 409 && appleConflict.data?.code === "APPLE_MEMBERSHIP_ACTIVE");
database.prepare("DELETE FROM apple_subscriptions WHERE original_transaction_id = ?").run("apple-web-conflict-1");

// ---- (c)/-(d) signed webhooks -----------------------------------------
const sign = (payload, t = Math.floor(Date.now() / 1000), secret = WEBHOOK_SECRET) => {
  const signature = createHmac("sha256", secret).update(`${t}.${payload}`).digest("hex");
  return `t=${t},v1=${signature}`;
};
let eventCounter = 0;
const nowSec = Math.floor(Date.now() / 1000);
const eventCreated = () => nowSec + 1000 + (++eventCounter) * 10;
async function sendEvent(type, object, { id = "evt_" + randomUUID(), created = eventCreated(), livemode = false, signedAt, badSignature, omitSignature } = {}) {
  // Track the authoritative Stripe subscription state the way Stripe would:
  // a subscription event applies only when it is at least as new as the last
  // stored state, and a paid/failed invoice changes the subscription status.
  if (type.startsWith("customer.subscription.") && object?.id) {
    const current = stripeSubscriptions.get(object.id);
    if (!current || created >= Number(current._eventCreated ?? -Infinity)) {
      stripeSubscriptions.set(object.id, { ...object, object: "subscription", _eventCreated: created });
    }
  } else if ((type === "invoice.paid" || type === "invoice.payment_failed") && typeof object?.subscription === "string") {
    const current = stripeSubscriptions.get(object.subscription);
    if (current) {
      if (type === "invoice.paid" && Number(object.amount_paid ?? 0) > 0) current.status = "active";
      if (type === "invoice.payment_failed") current.status = "past_due";
      const periodEnd = object.lines?.data?.[0]?.period?.end;
      if (periodEnd) current.current_period_end = periodEnd;
    }
  }
  const payload = JSON.stringify({ id, object: "event", api_version: "2026-12-16.endive", type, created, livemode, data: { object } });
  const headers = {};
  if (!omitSignature) headers["Stripe-Signature"] = badSignature ? sign(payload, signedAt ?? Math.floor(Date.now() / 1000), "whsec_wrong") : sign(payload, signedAt ?? Math.floor(Date.now() / 1000));
  const response = await worker.fetch(new Request(APP + "/api/web/stripe/webhook", { method: "POST", headers, body: payload }), baseEnv);
  const text = await response.text();
  let data = null; try { data = JSON.parse(text); } catch {}
  return { status: response.status, data, id };
}
const FUTURE = nowSec + 30 * 86400;
const SUB = "sub_test_1";
const bad = await sendEvent("customer.subscription.created", { id: SUB }, { badSignature: true });
check("webhook: a bad signature is refused", bad.status === 401);
const missing = await sendEvent("customer.subscription.created", { id: SUB }, { omitSignature: true });
check("webhook: a missing signature is refused", missing.status === 401);
const stale = await sendEvent("customer.subscription.created", { id: SUB }, { signedAt: nowSec - 3600 });
check("webhook: a stale timestamp is refused", stale.status === 401);
const live = await sendEvent("customer.subscription.created", { id: SUB }, { livemode: true });
check("webhook: a live-mode event is refused in test mode", live.status === 400);
const subObject = (extra = {}) => ({ id: SUB, object: "subscription", customer: "cus_test_1", status: "trialing",
  trial_start: nowSec, trial_end: nowSec + 7 * 86400, current_period_end: nowSec + 7 * 86400,
  cancel_at_period_end: false, metadata: { user_id: A.account.id }, items: { data: [{ price: { id: PRICE } }] }, ...extra });
const checkoutCompleted = await sendEvent("checkout.session.completed", { id: "cs_test_1", mode: "subscription", subscription: SUB, customer: "cus_test_1", client_reference_id: A.account.id, metadata: { user_id: A.account.id, price_id: PRICE } });
const createdEvent = await sendEvent("customer.subscription.created", subObject());
let me = await call("/api/app/me", { token: A.token });
check("verified webhook events grant the trial; no browser return page is involved", checkoutCompleted.status === 200 && createdEvent.status === 200 &&
  me.data?.membership?.provider === "web" && me.data.membership.state === "trial" && me.data.membership.entitled === true);
check("the web subscription is recorded in test mode only", database.prepare("SELECT environment, status, ever_trial FROM web_subscriptions WHERE stripe_subscription_id = ?").get(SUB).environment === "test");
const replay = await sendEvent("customer.subscription.created", subObject(), { id: createdEvent.id });
check("replaying the same event id changes nothing", replay.data?.duplicate === true &&
  database.prepare("SELECT COUNT(*) AS n FROM web_billing_events").get().n === 2);
const homeTrial = await call("/", { cookie: cookieA });
check("trial membership opens the training shell", homeTrial.status === 200 && /program-[a-z]+\.js/.test(homeTrial.text) && !homeTrial.text.includes("isn’t active"), homeTrial.text.slice(0, 180));
const consent = await call("/subscribe", { cookie: cookieA });
check("retained confirmation repeats price, trial, first charge, renewal and cancellation", consent.status === 200 &&
  consent.text.includes("$7.99") && consent.text.includes("7-day free trial") &&
  consent.text.includes("renews automatically") && consent.text.includes("Cancel any time"));

// active + paid renewal
const paidEvent = await sendEvent("invoice.paid", { id: "in_test_1", subscription: SUB, customer: "cus_test_1", amount_paid: 799, charge: "ch_test_1", lines: { data: [{ period: { end: nowSec + 37 * 86400 } }] } });
const activeEvent = await sendEvent("customer.subscription.updated", subObject({ status: "active", current_period_end: nowSec + 37 * 86400 }));
me = await call("/api/app/me", { token: A.token });
check("paid invoice and subscription update → active", paidEvent.status === 200 && activeEvent.status === 200 &&
  me.data.membership.state === "active" && me.data.membership.entitled === true &&
  database.prepare("SELECT paid_periods FROM web_subscriptions WHERE stripe_subscription_id = ?").get(SUB).paid_periods === 1);
await sendEvent("invoice.paid", { id: "in_test_1", subscription: SUB, amount_paid: 799, charge: "ch_test_1", lines: { data: [{ period: { end: nowSec + 37 * 86400 } }] } });
check("a duplicate invoice id does not count twice", database.prepare("SELECT paid_periods FROM web_subscriptions WHERE stripe_subscription_id = ?").get(SUB).paid_periods === 1);

// cancelled but paid through
await sendEvent("customer.subscription.updated", subObject({ status: "active", current_period_end: nowSec + 37 * 86400, cancel_at_period_end: true }));
me = await call("/api/app/me", { token: A.token });
check("cancel-at-period-end → cancelled_active, still entitled", me.data.membership.state === "cancelled_active" && me.data.membership.entitled === true && me.data.membership.autoRenew === false);
const staleUpdate = await sendEvent("customer.subscription.updated", subObject({ status: "active", current_period_end: nowSec + 37 * 86400, cancel_at_period_end: false }), { created: 1 });
me = await call("/api/app/me", { token: A.token });
check("an older out-of-order event cannot roll the state back", staleUpdate.status === 200 && me.data.membership.state === "cancelled_active");

// failed payment / retry then recovery
await sendEvent("invoice.payment_failed", { id: "in_test_fail", subscription: SUB, customer: "cus_test_1", amount_paid: 0 });
me = await call("/api/app/me", { token: A.token });
check("failed payment → billing_retry, training closed", me.data.membership.state === "billing_retry" && me.data.membership.entitled === false &&
  (await call("/api/journal", { cookie: cookieA })).status === 403);
await sendEvent("invoice.paid", { id: "in_test_recover", subscription: SUB, customer: "cus_test_1", amount_paid: 799, charge: "ch_test_2", lines: { data: [{ period: { end: nowSec + 67 * 86400 } }] } });
me = await call("/api/app/me", { token: A.token });
check("a later paid invoice recovers access (still cancelling at period end)",
  me.data.membership.state === "cancelled_active" && me.data.membership.entitled === true);

// refund then refund reversal? (Stripe refunds are final here; dispute wins if open)
await sendEvent("charge.refunded", { id: "ch_test_2", customer: "cus_test_1", amount: 799, amount_refunded: 799, refunded: true });
me = await call("/api/app/me", { token: A.token });
check("refund → refunded, not entitled", me.data.membership.state === "refunded" && me.data.membership.entitled === false);
await sendEvent("charge.dispute.created", { id: "dp_test_1", charge: "ch_test_2", customer: "cus_test_1" });
me = await call("/api/app/me", { token: A.token });
check("disputed → disputed, not entitled", me.data.membership.state === "disputed" && me.data.membership.entitled === false);
await sendEvent("charge.dispute.closed", { id: "dp_test_1", charge: "ch_test_2", customer: "cus_test_1", status: "won" });
me = await call("/api/app/me", { token: A.token });
check("a won dispute lifts the dispute hold", me.data.membership.state === "refunded");

// expired: a separate member's subscription is deleted after the period ends
const SUB_B = "sub_test_b";
await sendEvent("checkout.session.completed", { id: "cs_test_b", mode: "subscription", subscription: SUB_B, customer: "cus_test_b", client_reference_id: B.account.id, metadata: { user_id: B.account.id, price_id: PRICE } });
await sendEvent("customer.subscription.created", { id: SUB_B, object: "subscription", customer: "cus_test_b", status: "active", current_period_end: nowSec + 30 * 86400, cancel_at_period_end: false, metadata: { user_id: B.account.id }, items: { data: [{ price: { id: PRICE } }] } }, { created: nowSec + 44 * 86400 });
me = await call("/api/app/me", { token: B.token });
check("a second member's web subscription is active", me.data.membership.state === "active" && me.data.membership.entitled === true);
await sendEvent("customer.subscription.deleted", { id: SUB_B, object: "subscription", customer: "cus_test_b", status: "canceled", current_period_end: nowSec - 10, cancel_at_period_end: true, metadata: { user_id: B.account.id }, items: { data: [{ price: { id: PRICE } }] } }, { created: nowSec + 45 * 86400 });
me = await call("/api/app/me", { token: B.token });
check("expired after period end → expired, not entitled", me.data.membership.state === "expired" && me.data.membership.entitled === false);

await sendEvent("customer.subscription.deleted", subObject({ status: "canceled", current_period_end: nowSec - 10 }));
me = await call("/api/app/me", { token: A.token });
check("a cancelled subscription after its period end is not entitled", me.data.membership.entitled === false);

// ---- (e) one trial per account ----------------------------------------
const secondCheckout = await call("/api/app/web/checkout", { method: "POST", origin: CAP, token: A.token, body: {} });
const secondForm = new URLSearchParams(String(calls.at(-1).body));
check("one trial per account: a second checkout omits the trial period", secondCheckout.status === 200 &&
  !secondForm.has("subscription_data[trial_period_days]") && secondCheckout.data?.trialEligible === false);
const secondSub = "sub_test_2";
await sendEvent("checkout.session.completed", { id: "cs_test_2", mode: "subscription", subscription: secondSub, customer: "cus_test_2", client_reference_id: A.account.id, metadata: { user_id: A.account.id, price_id: PRICE } });
// first subscription is expired, so the second can become active; a duplicate trial is refused.
await sendEvent("customer.subscription.created", { id: secondSub, object: "subscription", customer: "cus_test_2", status: "active", current_period_end: nowSec + 30 * 86400, cancel_at_period_end: false, metadata: { user_id: A.account.id }, items: { data: [{ price: { id: PRICE } }] } });
me = await call("/api/app/me", { token: A.token });
check("a paid web subscription starts active without a trial", me.data.membership.state === "active" && me.data.membership.entitled === true && me.data.membership.trial === false);
const duplicateCheckout = await call("/api/app/web/checkout", { method: "POST", token: A.token, body: {} });
check("duplicate checkout is refused while a web membership is active", duplicateCheckout.status === 409 && duplicateCheckout.data?.code === "WEB_MEMBERSHIP_ACTIVE");

// ---- (f) test-mode isolation from Apple revenue ------------------------
const jason = "triphasic_session=" + createHmac("sha256", SECRET).update("jason").digest("base64url");
const biz = await call("/control/business", { cookie: jason });
check("test-mode web subscriptions do not count in Apple revenue figures", biz.status === 200 &&
  /Monthly recurring revenue \(gross\)<\/th><td>\$0\.00</.test(biz.text) && !biz.text.includes("$7.99</td>"));
check("no web subscription is written to the Apple subscriptions table", database.prepare("SELECT COUNT(*) AS n FROM apple_subscriptions").get().n === 0);

// ---- (g) pre-consent screen --------------------------------------------
database.prepare("DELETE FROM web_subscriptions WHERE stripe_subscription_id = ?").run(SUB_B);
const consentPage = await call("/subscribe", { cookie: "triphasic_session=" + B.token });
check("before consent the screen states price, trial length, first charge date, renewal and cancellation", consentPage.status === 200 &&
  consentPage.text.includes("$7.99") && consentPage.text.includes("7-day free trial") &&
  consentPage.text.includes("first charge") && consentPage.text.includes("renews automatically") &&
  consentPage.text.includes("Cancel any time"));
check("the pre-consent screen does not point to a Manage membership control that is not on the page", !consentPage.text.includes("Manage membership below"));
const signedOut = await call("/subscribe");
check("/subscribe requires sign-in", signedOut.status === 303 && signedOut.headers.get("Location").endsWith("/signin"));

// ---- (h) FB-01 audit fixes --------------------------------------------
const C = await register("web-c@example.test", "Web C");
const D = await register("web-d@example.test", "Web D");
const E = await register("web-e@example.test", "Web E");
const F = await register("web-f@example.test", "Web F");
const G = await register("web-g@example.test", "Web G");
check("setup: five more synthetic .test app accounts exist", [C, D, E, F, G].every(x => x?.token && x?.account?.id));

// (1) out-of-order events: checkout arrived first, older subscription.created and invoice.paid follow
{
  const sub = "sub_test_out_of_order";
  const T = nowSec + 9000;
  const checkoutEvt = await sendEvent("checkout.session.completed", { id: "cs_ooo", mode: "subscription", subscription: sub, customer: "cus_ooo", client_reference_id: C.account.id, metadata: { user_id: C.account.id, price_id: PRICE } }, { created: T });
  const createdEvt = await sendEvent("customer.subscription.created", { id: sub, object: "subscription", customer: "cus_ooo", status: "trialing", trial_start: nowSec, trial_end: nowSec + 7 * 86400, cancel_at_period_end: false, metadata: { user_id: C.account.id }, items: { data: [{ price: { id: PRICE } }] } }, { created: T - 10 });
  const invoiceEvt = await sendEvent("invoice.paid", { id: "in_ooo_trial", subscription: sub, customer: "cus_ooo", amount_paid: 0, lines: { data: [{ period: { end: nowSec + 7 * 86400 } }] } }, { created: T - 5 });
  const row = database.prepare("SELECT status, user_id, last_event_created FROM web_subscriptions WHERE stripe_subscription_id = ?").get(sub);
  check("out-of-order events: checkout only links the account and does not set last_event_created",
    checkoutEvt.status === 200 && createdEvt.status === 200 && invoiceEvt.status === 200 && row.status === "trialing" && row.user_id === C.account.id && row.last_event_created === T - 5);
  const cMe = await call("/api/app/me", { token: C.token });
  check("out-of-order events: the paid member is not locked out", cMe.data?.membership?.state === "trial" && cMe.data.membership.entitled === true);
  const cPage = await call("/subscribe", { cookie: "triphasic_session=" + C.token });
  check("a $0 trial invoice keeps the trial label and first charge date", cPage.status === 200 && cPage.text.includes("Your current status: <strong>trial</strong>") && cPage.text.includes("first charge") && cPage.text.includes("7-day free trial"));
}

// (5) newer Stripe API shape: current_period_end sits on the subscription item
{
  const sub = "sub_test_item_period";
  await sendEvent("checkout.session.completed", { id: "cs_item", mode: "subscription", subscription: sub, customer: "cus_item", client_reference_id: D.account.id, metadata: { user_id: D.account.id, price_id: PRICE } });
  await sendEvent("customer.subscription.created", { id: sub, object: "subscription", customer: "cus_item", status: "active", cancel_at_period_end: true, metadata: { user_id: D.account.id }, items: { data: [{ price: { id: PRICE }, current_period_end: nowSec + 20 * 86400 }] } });
  const dMe = await call("/api/app/me", { token: D.token });
  check("item-level current_period_end: a cancelled-but-paid-through member keeps access", dMe.data?.membership?.state === "cancelled_active" && dMe.data.membership.entitled === true);
  const row = database.prepare("SELECT current_period_end FROM web_subscriptions WHERE stripe_subscription_id = ?").get(sub);
  check("item-level current_period_end is stored", row.current_period_end === (nowSec + 20 * 86400) * 1000);
}

// (2) duplicate subscriptions are detected and cancelled
{
  const first = "sub_test_dup_owner";
  const dup = "sub_test_dup_second";
  await sendEvent("checkout.session.completed", { id: "cs_dup_first", mode: "subscription", subscription: first, customer: "cus_dup", client_reference_id: E.account.id, metadata: { user_id: E.account.id, price_id: PRICE } });
  await sendEvent("customer.subscription.created", { id: first, object: "subscription", customer: "cus_dup", status: "active", current_period_end: nowSec + 30 * 86400, cancel_at_period_end: false, metadata: { user_id: E.account.id }, items: { data: [{ price: { id: PRICE } }] } });
  await sendEvent("checkout.session.completed", { id: "cs_dup_second", mode: "subscription", subscription: dup, customer: "cus_dup", client_reference_id: E.account.id, metadata: { user_id: E.account.id, price_id: PRICE } });
  const deletesBefore = calls.filter(c => c.method === "DELETE").length;
  const dupEvt = await sendEvent("customer.subscription.created", { id: dup, object: "subscription", customer: "cus_dup", status: "active", current_period_end: nowSec + 30 * 86400, cancel_at_period_end: false, metadata: { user_id: E.account.id }, items: { data: [{ price: { id: PRICE } }] } });
  const dupRow = database.prepare("SELECT user_id, duplicate_of FROM web_subscriptions WHERE stripe_subscription_id = ?").get(dup);
  const deletes = calls.filter(c => c.method === "DELETE" && c.url.endsWith("/v1/subscriptions/" + dup));
  check("duplicate subscription: owner kept, flagged duplicate_of and cancelled at Stripe",
    dupEvt.status === 200 && dupRow?.user_id === E.account.id && dupRow.duplicate_of === first && deletes.length === deletesBefore + 1);
  const eMe = await call("/api/app/me", { token: E.token });
  check("duplicate subscription: the first subscription stays active and the member stays entitled", eMe.data?.membership?.state === "active" && eMe.data.membership.entitled === true && eMe.data.membership.stripeSubscriptionId === first);
  const later = await sendEvent("customer.subscription.updated", { id: dup, object: "subscription", customer: "cus_dup", status: "active", current_period_end: nowSec + 31 * 86400, cancel_at_period_end: false, metadata: { user_id: E.account.id }, items: { data: [{ price: { id: PRICE } }] } });
  const dupRowAfter = database.prepare("SELECT duplicate_of FROM web_subscriptions WHERE stripe_subscription_id = ?").get(dup);
  check("duplicate subscription: a later event never clears duplicate_of", later.status === 200 && dupRowAfter.duplicate_of === first);
}

// (3) failed payment recovered by a retried paid invoice with the same id
{
  const sub = "sub_test_retry";
  await sendEvent("checkout.session.completed", { id: "cs_retry", mode: "subscription", subscription: sub, customer: "cus_retry", client_reference_id: F.account.id, metadata: { user_id: F.account.id, price_id: PRICE } });
  await sendEvent("customer.subscription.created", { id: sub, object: "subscription", customer: "cus_retry", status: "active", current_period_end: nowSec + 30 * 86400, cancel_at_period_end: false, metadata: { user_id: F.account.id }, items: { data: [{ price: { id: PRICE } }] } });
  await sendEvent("invoice.payment_failed", { id: "in_retry_same", subscription: sub, customer: "cus_retry", amount_paid: 0 });
  let fMe = await call("/api/app/me", { token: F.token });
  check("failed payment puts the member in billing_retry", fMe.data?.membership?.state === "billing_retry" && fMe.data.membership.entitled === false && database.prepare("SELECT paid_periods FROM web_subscriptions WHERE stripe_subscription_id = ?").get(sub).paid_periods === 0);
  const retryPaid = await sendEvent("invoice.paid", { id: "in_retry_same", subscription: sub, customer: "cus_retry", amount_paid: 799, charge: "ch_retry", lines: { data: [{ period: { end: nowSec + 60 * 86400 } }] } });
  fMe = await call("/api/app/me", { token: F.token });
  const fRow = database.prepare("SELECT status, paid_periods, payment_failed_at FROM web_subscriptions WHERE stripe_subscription_id = ?").get(sub);
  check("a retried payment for the same invoice restores access", retryPaid.status === 200 && fMe.data?.membership?.state === "active" && fMe.data.membership.entitled === true && fRow.status === "active" && fRow.paid_periods === 1 && fRow.payment_failed_at === null);
  const repeatPaid = await sendEvent("invoice.paid", { id: "in_retry_same", subscription: sub, customer: "cus_retry", amount_paid: 799, charge: "ch_retry", lines: { data: [{ period: { end: nowSec + 60 * 86400 } }] } });
  const fRow2 = database.prepare("SELECT paid_periods FROM web_subscriptions WHERE stripe_subscription_id = ?").get(sub);
  check("a repeat of the same paid invoice is ignored", repeatPaid.status === 200 && fRow2.paid_periods === 1);
  const lateFailed = await sendEvent("invoice.payment_failed", { id: "in_retry_same", subscription: sub, customer: "cus_retry", amount_paid: 0 });
  fMe = await call("/api/app/me", { token: F.token });
  check("a failed notice after the invoice is paid cannot downgrade access", lateFailed.status === 200 && fMe.data.membership.state === "active");
}

// (4) partial vs full refund, recovery by a later paid invoice, checkout blocked while billing continues
{
  const sub = "sub_test_refund";
  await sendEvent("checkout.session.completed", { id: "cs_refund", mode: "subscription", subscription: sub, customer: "cus_refund", client_reference_id: G.account.id, metadata: { user_id: G.account.id, price_id: PRICE } });
  await sendEvent("customer.subscription.created", { id: sub, object: "subscription", customer: "cus_refund", status: "active", current_period_end: nowSec + 30 * 86400, cancel_at_period_end: false, metadata: { user_id: G.account.id }, items: { data: [{ price: { id: PRICE } }] } });
  await sendEvent("invoice.paid", { id: "in_refund_1", subscription: sub, customer: "cus_refund", amount_paid: 799, charge: "ch_refund", lines: { data: [{ period: { end: nowSec + 30 * 86400 } }] } });
  const partial = await sendEvent("charge.refunded", { id: "ch_refund", customer: "cus_refund", amount: 799, amount_refunded: 100, refunded: false });
  let gMe = await call("/api/app/me", { token: G.token });
  const gRowPartial = database.prepare("SELECT refunded_at FROM web_subscriptions WHERE stripe_subscription_id = ?").get(sub);
  check("a partial refund does not end access", partial.status === 200 && gMe.data?.membership?.state === "active" && gMe.data.membership.entitled === true && gRowPartial.refunded_at === null);
  const full = await sendEvent("charge.refunded", { id: "ch_refund", customer: "cus_refund", amount: 799, amount_refunded: 799, refunded: true });
  gMe = await call("/api/app/me", { token: G.token });
  check("a full refund ends access", full.status === 200 && gMe.data?.membership?.state === "refunded" && gMe.data.membership.entitled === false);
  const blocked = await call("/api/app/web/checkout", { method: "POST", origin: CAP, token: G.token, body: {} });
  check("a second checkout is blocked while Stripe still bills the refunded subscription", blocked.status === 409 && blocked.data?.code === "WEB_MEMBERSHIP_ACTIVE");
  await sendEvent("invoice.paid", { id: "in_refund_2", subscription: sub, customer: "cus_refund", amount_paid: 799, charge: "ch_refund_2", lines: { data: [{ period: { end: nowSec + 60 * 86400 } }] } });
  gMe = await call("/api/app/me", { token: G.token });
  const gRowPaid = database.prepare("SELECT refunded_at, paid_periods FROM web_subscriptions WHERE stripe_subscription_id = ?").get(sub);
  check("a later paid invoice clears the refund hold and restores access", gMe.data?.membership?.state === "active" && gMe.data.membership.entitled === true && gRowPaid.refunded_at === null && gRowPaid.paid_periods === 2);
}

// ---- FB-02: portal, online cancellation, duplicate prevention, deletion --
const portal = await call("/api/app/web/portal", { method: "POST", origin: CAP, token: A.token, body: {} });
const portalCall = calls.at(-1);
const portalForm = new URLSearchParams(String(portalCall.body));
check("manage membership opens the Stripe customer portal for this account's customer", portal.status === 200 &&
  portal.data?.url === "https://billing.stripe.test/session/bps_test_1" &&
  String(portalCall.url).endsWith("/v1/billing_portal/sessions") && portalForm.get("customer") === "cus_test_2" &&
  portalForm.get("return_url") === APP + "/subscribe");
const cancelCallsBefore = calls.length;
const cancelOne = await call("/api/app/web/cancel", { method: "POST", origin: CAP, token: A.token, body: {} });
const cancelStripe = calls.at(-1);
check("cancel asks Stripe to cancel at period end and keeps access through the paid period", cancelOne.status === 200 &&
  cancelOne.data?.cancelled === true && cancelOne.data?.cancelAtPeriodEnd === true &&
  String(cancelStripe.url).endsWith("/v1/subscriptions/sub_test_2") && cancelStripe.method === "POST" &&
  new URLSearchParams(String(cancelStripe.body)).get("cancel_at_period_end") === "true");
me = await call("/api/app/me", { token: A.token });
check("after online cancellation the membership is cancelled_active and still entitled",
  me.data.membership.state === "cancelled_active" && me.data.membership.entitled === true && me.data.membership.autoRenew === false);
const cancelAgain = await call("/api/app/web/cancel", { method: "POST", token: A.token, body: {} });
check("a repeated cancel is idempotent and makes no second Stripe call", cancelAgain.status === 200 &&
  cancelAgain.data?.cancelled === true && calls.length === cancelCallsBefore + 1);
const portalNone = await call("/api/app/web/portal", { method: "POST", token: B.token, body: {} });
check("portal is refused when the account has no web membership", portalNone.status === 404 && portalNone.data?.code === "NO_WEB_MEMBERSHIP");

// FB-02 audit: a failed duplicate cancellation answers an error so Stripe retries;
// never clear duplicate_of on a later event.
const K = await register("web-k@example.test", "Web K");
const SUB_K1 = "sub_k1", SUB_K2 = "sub_k2";
await sendEvent("checkout.session.completed", { id: "cs_k1", mode: "subscription", subscription: SUB_K1, customer: "cus_k1", client_reference_id: K.account.id, metadata: { user_id: K.account.id, price_id: PRICE } });
await sendEvent("customer.subscription.created", { id: SUB_K1, object: "subscription", customer: "cus_k1", status: "active", current_period_end: nowSec + 30 * 86400, cancel_at_period_end: false, metadata: { user_id: K.account.id }, items: { data: [{ price: { id: PRICE } }] } });
const dupObj = { id: SUB_K2, object: "subscription", customer: "cus_k2", status: "active", current_period_end: nowSec + 30 * 86400, cancel_at_period_end: false, metadata: { user_id: K.account.id }, items: { data: [{ price: { id: PRICE } }] } };
const dupEventId = "evt_dup_fail_retry", dupCreated = eventCreated();
failStripeDelete = true;
const dupFail = await sendEvent("customer.subscription.created", dupObj, { id: dupEventId, created: dupCreated });
const kRowFail = database.prepare("SELECT user_id, duplicate_of FROM web_subscriptions WHERE stripe_subscription_id = ?").get(SUB_K2);
check("a failed duplicate cancellation answers an error so Stripe retries and keeps duplicate_of",
  dupFail.status === 500 && kRowFail?.user_id === K.account.id && kRowFail.duplicate_of === SUB_K1 &&
  !database.prepare("SELECT 1 FROM web_billing_events WHERE event_id = ?").get(dupEventId));
failStripeDelete = false;
const dupRetry = await sendEvent("customer.subscription.created", dupObj, { id: dupEventId, created: dupCreated });
const kRowRetry = database.prepare("SELECT user_id, duplicate_of FROM web_subscriptions WHERE stripe_subscription_id = ?").get(SUB_K2);
const kMe = await call("/api/app/me", { token: K.token });
check("the retried duplicate cancellation succeeds and the first subscription stays active",
  dupRetry.status === 200 && kRowRetry.user_id === K.account.id && kRowRetry.duplicate_of === SUB_K1 &&
  kMe.data?.membership?.state === "active" && kMe.data.membership.stripeSubscriptionId === SUB_K1 &&
  calls.some(c => c.method === "DELETE" && String(c.url).endsWith("/v1/subscriptions/" + SUB_K2)));
const dupLater = await sendEvent("customer.subscription.updated", dupObj, {});
const kRowLater = database.prepare("SELECT duplicate_of FROM web_subscriptions WHERE stripe_subscription_id = ?").get(SUB_K2);
check("a later event for the duplicate never clears duplicate_of", dupLater.status === 200 && kRowLater.duplicate_of === SUB_K1);

// account deletion cancels the web membership first, or stops with a clear message
const I = await register("web-i@example.test", "Web I");
const SUB_I = "sub_i1";
await sendEvent("checkout.session.completed", { id: "cs_i1", mode: "subscription", subscription: SUB_I, customer: "cus_i1", client_reference_id: I.account.id, metadata: { user_id: I.account.id, price_id: PRICE } });
await sendEvent("customer.subscription.created", { id: SUB_I, object: "subscription", customer: "cus_i1", status: "active", current_period_end: nowSec + 30 * 86400, cancel_at_period_end: false, metadata: { user_id: I.account.id }, items: { data: [{ price: { id: PRICE } }] } });
failStripeDelete = true;
const deleteFail = await call("/api/app/delete", { method: "POST", token: I.token, body: { password: "strong-pass-123" } });
check("when Stripe cannot cancel, deletion stops with a clear message and deletes nothing", deleteFail.status === 409 &&
  deleteFail.data?.code === "WEB_CANCEL_FAILED" &&
  database.prepare("SELECT 1 FROM accounts WHERE user_id = ?").get(I.account.id) &&
  database.prepare("SELECT user_id FROM web_subscriptions WHERE stripe_subscription_id = ?").get(SUB_I).user_id === I.account.id);
failStripeDelete = false;
const deleteOk = await call("/api/app/delete", { method: "POST", token: I.token, body: { password: "strong-pass-123" } });
const iRow = database.prepare("SELECT user_id, status FROM web_subscriptions WHERE stripe_subscription_id = ?").get(SUB_I);
check("deletion cancels the web membership at Stripe, deletes the account and keeps an unlinked record",
  deleteOk.status === 200 && deleteOk.data?.deleted === true && deleteOk.data.note.includes("web membership was cancelled") &&
  !database.prepare("SELECT 1 FROM accounts WHERE user_id = ?").get(I.account.id) && iRow.user_id === null && iRow.status === "canceled");
check("deletion clears the deleted account id from web billing audit rows",
  database.prepare("SELECT COUNT(*) AS n FROM web_billing_audit WHERE user_id = ?").get(I.account.id).n === 0);

// FB-02 audit: deletion decides from Stripe's status — refunded, duplicate and disputed rows are cancelled;
// already-canceled rows are left alone; audit, invoice and charge rows lose the account link.
const L = await register("web-l@example.test", "Web L");
const SUB_L1 = "sub_l1", SUB_L2 = "sub_l2", SUB_L3 = "sub_l3";
await sendEvent("customer.subscription.created", { id: SUB_L3, object: "subscription", customer: "cus_l3", status: "canceled", current_period_end: nowSec - 10, cancel_at_period_end: true, metadata: { user_id: L.account.id }, items: { data: [{ price: { id: PRICE } }] } });
await sendEvent("checkout.session.completed", { id: "cs_l1", mode: "subscription", subscription: SUB_L1, customer: "cus_l1", client_reference_id: L.account.id, metadata: { user_id: L.account.id, price_id: PRICE } });
await sendEvent("customer.subscription.created", { id: SUB_L1, object: "subscription", customer: "cus_l1", status: "active", current_period_end: nowSec + 30 * 86400, cancel_at_period_end: false, metadata: { user_id: L.account.id }, items: { data: [{ price: { id: PRICE } }] } });
await sendEvent("invoice.paid", { id: "in_l1", subscription: SUB_L1, customer: "cus_l1", amount_paid: 799, charge: "ch_l1", lines: { data: [{ period: { end: nowSec + 30 * 86400 } }] } });
await sendEvent("customer.subscription.created", { id: SUB_L2, object: "subscription", customer: "cus_l2", status: "active", current_period_end: nowSec + 30 * 86400, cancel_at_period_end: false, metadata: { user_id: L.account.id }, items: { data: [{ price: { id: PRICE } }] } });
await sendEvent("charge.refunded", { id: "ch_l1", customer: "cus_l1", amount: 799, amount_refunded: 799, refunded: true });
const lMe = await call("/api/app/me", { token: L.token });
check("setup: the refunded subscription is not entitled and the duplicate row stays flagged",
  lMe.data?.membership?.entitled === false &&
  database.prepare("SELECT refunded_at FROM web_subscriptions WHERE stripe_subscription_id = ?").get(SUB_L1)?.refunded_at !== null &&
  database.prepare("SELECT duplicate_of FROM web_subscriptions WHERE stripe_subscription_id = ?").get(SUB_L2)?.duplicate_of === SUB_L1);
const deletesBeforeL = calls.filter(c => c.method === "DELETE").length;
const deleteL = await call("/api/app/delete", { method: "POST", token: L.token, body: { password: "strong-pass-123" } });
const lDeleted = calls.slice(deletesBeforeL).filter(c => c.method === "DELETE").map(c => String(c.url));
const lRows = database.prepare("SELECT stripe_subscription_id, user_id, status FROM web_subscriptions WHERE stripe_subscription_id IN (?, ?, ?)").all(SUB_L1, SUB_L2, SUB_L3);
check("deletion cancels refunded and duplicate subscriptions by Stripe status and skips already-canceled rows",
  deleteL.status === 200 && deleteL.data?.deleted === true &&
  lRows.every(row => row.user_id === null && row.status === "canceled") &&
  lDeleted.some(u => u.endsWith("/v1/subscriptions/" + SUB_L1)) && lDeleted.some(u => u.endsWith("/v1/subscriptions/" + SUB_L2)) &&
  !lDeleted.some(u => u.endsWith("/v1/subscriptions/" + SUB_L3)));
check("deletion clears the deleted account id from web billing audit, invoice and charge rows",
  database.prepare("SELECT COUNT(*) AS n FROM web_billing_audit WHERE user_id = ?").get(L.account.id).n === 0 &&
  database.prepare("SELECT COUNT(*) AS n FROM web_billing_invoices WHERE user_id = ?").get(L.account.id).n === 0 &&
  database.prepare("SELECT COUNT(*) AS n FROM web_billing_charges WHERE user_id = ?").get(L.account.id).n === 0 &&
  !database.prepare("SELECT 1 FROM accounts WHERE user_id = ?").get(L.account.id));

const M = await register("web-m@example.test", "Web M");
const SUB_M1 = "sub_m1";
await sendEvent("checkout.session.completed", { id: "cs_m1", mode: "subscription", subscription: SUB_M1, customer: "cus_m1", client_reference_id: M.account.id, metadata: { user_id: M.account.id, price_id: PRICE } });
await sendEvent("customer.subscription.created", { id: SUB_M1, object: "subscription", customer: "cus_m1", status: "active", current_period_end: nowSec + 30 * 86400, cancel_at_period_end: false, metadata: { user_id: M.account.id }, items: { data: [{ price: { id: PRICE } }] } });
await sendEvent("invoice.paid", { id: "in_m1", subscription: SUB_M1, customer: "cus_m1", amount_paid: 799, charge: "ch_m1", lines: { data: [{ period: { end: nowSec + 30 * 86400 } }] } });
await sendEvent("charge.dispute.created", { id: "dp_m1", charge: "ch_m1", customer: "cus_m1" });
const mMe = await call("/api/app/me", { token: M.token });
check("setup: the disputed subscription is not entitled", mMe.data?.membership?.state === "disputed" && mMe.data.membership.entitled === false);
const deletesBeforeM = calls.filter(c => c.method === "DELETE").length;
const deleteM = await call("/api/app/delete", { method: "POST", token: M.token, body: { password: "strong-pass-123" } });
check("deletion cancels a disputed subscription that Stripe still bills",
  deleteM.status === 200 && deleteM.data?.deleted === true &&
  calls.slice(deletesBeforeM).some(c => c.method === "DELETE" && String(c.url).endsWith("/v1/subscriptions/" + SUB_M1)) &&
  database.prepare("SELECT user_id, status FROM web_subscriptions WHERE stripe_subscription_id = ?").get(SUB_M1)?.status === "canceled");

// with billing off, deletion refuses to leave a paying subscription behind
const offDeleteEnv = { ...baseEnv };
delete offDeleteEnv.STRIPE_SECRET_KEY; delete offDeleteEnv.STRIPE_WEBHOOK_SECRET; delete offDeleteEnv.STRIPE_PRICE_ID;
const J = await register("web-j@example.test", "Web J");
await sendEvent("checkout.session.completed", { id: "cs_j1", mode: "subscription", subscription: "sub_j1", customer: "cus_j1", client_reference_id: J.account.id, metadata: { user_id: J.account.id, price_id: PRICE } });
await sendEvent("customer.subscription.created", { id: "sub_j1", object: "subscription", customer: "cus_j1", status: "active", current_period_end: nowSec + 30 * 86400, cancel_at_period_end: false, metadata: { user_id: J.account.id }, items: { data: [{ price: { id: PRICE } }] } });
const deleteNoConfig = await call("/api/app/delete", { env: offDeleteEnv, method: "POST", token: J.token, body: { password: "strong-pass-123" } });
check("an active web membership with billing off stops deletion instead of leaving a paying deleted account",
  deleteNoConfig.status === 409 && deleteNoConfig.data?.code === "WEB_CANCEL_REQUIRED" &&
  !!database.prepare("SELECT 1 FROM accounts WHERE user_id = ?").get(J.account.id));

// ---- FB-02 audit fixes: replay-safe cancel, refunded cancel, deleted-account billing ----
// (1) cancel, resume in the Stripe portal, cancel again: no shared idempotency key
{
  const N = await register("web-n@example.test", "Web N");
  const sub = "sub_n1";
  await sendEvent("checkout.session.completed", { id: "cs_n1", mode: "subscription", subscription: sub, customer: "cus_n1", client_reference_id: N.account.id, metadata: { user_id: N.account.id, price_id: PRICE } });
  await sendEvent("customer.subscription.created", { id: sub, object: "subscription", customer: "cus_n1", status: "active", current_period_end: nowSec + 30 * 86400, cancel_at_period_end: false, metadata: { user_id: N.account.id }, items: { data: [{ price: { id: PRICE } }] } });
  const firstCancel = await call("/api/app/web/cancel", { method: "POST", origin: CAP, token: N.token, body: {} });
  const firstCancelCall = calls.at(-1);
  // Resume in the Stripe customer portal: Stripe clears the flag and its webhook updates our row.
  stripeSubscriptionState(sub).cancel_at_period_end = false;
  await sendEvent("customer.subscription.updated", { id: sub, object: "subscription", customer: "cus_n1", status: "active", current_period_end: nowSec + 30 * 86400, cancel_at_period_end: false, metadata: { user_id: N.account.id }, items: { data: [{ price: { id: PRICE } }] } });
  const secondCancel = await call("/api/app/web/cancel", { method: "POST", origin: CAP, token: N.token, body: {} });
  const nRow = database.prepare("SELECT cancel_at_period_end FROM web_subscriptions WHERE stripe_subscription_id = ?").get(sub);
  const cancelPosts = calls.filter(c => c.method === "POST" && String(c.url).endsWith("/v1/subscriptions/" + sub));
  check("cancel, portal resume, cancel again: each cancel reaches Stripe and actually sets cancel_at_period_end",
    firstCancel.status === 200 && secondCancel.status === 200 && firstCancelCall.headers?.["Idempotency-Key"] === undefined &&
    cancelPosts.length === 2 && cancelPosts.every(c => c.headers?.["Idempotency-Key"] === undefined) &&
    stripeSubscriptionState(sub).cancel_at_period_end === true && nRow.cancel_at_period_end === 1);
}

// (2) one Stripe 500 on the first cancel must not be replayed on retry
{
  const O = await register("web-o@example.test", "Web O");
  const sub = "sub_o1";
  await sendEvent("checkout.session.completed", { id: "cs_o1", mode: "subscription", subscription: sub, customer: "cus_o1", client_reference_id: O.account.id, metadata: { user_id: O.account.id, price_id: PRICE } });
  await sendEvent("customer.subscription.created", { id: sub, object: "subscription", customer: "cus_o1", status: "active", current_period_end: nowSec + 30 * 86400, cancel_at_period_end: false, metadata: { user_id: O.account.id }, items: { data: [{ price: { id: PRICE } }] } });
  failSubscriptionCancel = true;
  const failedCancel = await call("/api/app/web/cancel", { method: "POST", origin: CAP, token: O.token, body: {} });
  failSubscriptionCancel = false;
  const retryCancel = await call("/api/app/web/cancel", { method: "POST", origin: CAP, token: O.token, body: {} });
  const cancelPosts = calls.filter(c => c.method === "POST" && String(c.url).endsWith("/v1/subscriptions/" + sub));
  check("a Stripe 500 on cancel is not replayed: the retry reaches Stripe and cancels",
    failedCancel.status === 502 && failedCancel.data?.code === "CANCEL_FAILED" && retryCancel.status === 200 && retryCancel.data?.cancelled === true &&
    cancelPosts.length === 2 && stripeSubscriptionState(sub).cancel_at_period_end === true);
}

// (3) a refunded subscription still open at Stripe can be cancelled in the app
{
  const P = await register("web-p@example.test", "Web P");
  const sub = "sub_p1";
  await sendEvent("checkout.session.completed", { id: "cs_p1", mode: "subscription", subscription: sub, customer: "cus_p1", client_reference_id: P.account.id, metadata: { user_id: P.account.id, price_id: PRICE } });
  await sendEvent("customer.subscription.created", { id: sub, object: "subscription", customer: "cus_p1", status: "active", current_period_end: nowSec + 30 * 86400, cancel_at_period_end: false, metadata: { user_id: P.account.id }, items: { data: [{ price: { id: PRICE } }] } });
  await sendEvent("invoice.paid", { id: "in_p1", subscription: sub, customer: "cus_p1", amount_paid: 799, charge: "ch_p1", lines: { data: [{ period: { end: nowSec + 30 * 86400 } }] } });
  await sendEvent("charge.refunded", { id: "ch_p1", customer: "cus_p1", amount: 799, amount_refunded: 799, refunded: true });
  let pMe = await call("/api/app/me", { token: P.token });
  const canBefore = pMe.data?.membership?.state === "refunded" && pMe.data.membership.entitled === false &&
    pMe.data.membership.canCancel === true && pMe.data.webBilling?.canCancel === true;
  const deletesBeforeP = calls.filter(c => c.method === "DELETE").length;
  const refundCancel = await call("/api/app/web/cancel", { method: "POST", origin: CAP, token: P.token, body: {} });
  const pRow = database.prepare("SELECT status, cancel_at_period_end FROM web_subscriptions WHERE stripe_subscription_id = ?").get(sub);
  pMe = await call("/api/app/me", { token: P.token });
  check("a refunded subscription still open at Stripe can be cancelled in the app and then allows a new checkout",
    canBefore && refundCancel.status === 200 && refundCancel.data?.cancelled === true &&
    calls.slice(deletesBeforeP).some(c => c.method === "DELETE" && String(c.url).endsWith("/v1/subscriptions/" + sub)) &&
    pRow.status === "canceled" && pRow.cancel_at_period_end === 1 &&
    pMe.data?.membership?.entitled === false && pMe.data?.webBilling?.canStart === true);
}

// (4) deletion expires open Checkout sessions; a later payment cannot bill a deleted account
{
  const Q = await register("web-q@example.test", "Web Q");
  const qCheckout = await call("/api/app/web/checkout", { method: "POST", origin: CAP, token: Q.token, body: {} });
  const sessionId = qCheckout.data?.sessionId;
  const qDelete = await call("/api/app/delete", { method: "POST", token: Q.token, body: { password: "strong-pass-123" } });
  check("deletion expires an open Checkout session before the account is removed",
    qCheckout.status === 200 && qDelete.status === 200 && qDelete.data?.deleted === true &&
    stripeCheckoutSessions.get(sessionId)?.status === "expired");
  const sub = "sub_q1";
  const evtId = "evt_q_checkout", createdQ = eventCreated();
  const qCheckoutObj = { id: "cs_q1", mode: "subscription", subscription: sub, customer: "cus_q1", client_reference_id: Q.account.id, metadata: { user_id: Q.account.id, price_id: PRICE } };
  failStripeDelete = true;
  const qHookFail = await sendEvent("checkout.session.completed", qCheckoutObj, { id: evtId, created: createdQ });
  const qRowBefore = database.prepare("SELECT status FROM web_subscriptions WHERE stripe_subscription_id = ?").get(sub);
  failStripeDelete = false;
  const qHookRetry = await sendEvent("checkout.session.completed", qCheckoutObj, { id: evtId, created: createdQ });
  const qSubHook = await sendEvent("customer.subscription.created", { id: sub, object: "subscription", customer: "cus_q1", status: "active", current_period_end: nowSec + 30 * 86400, cancel_at_period_end: false, metadata: { user_id: Q.account.id }, items: { data: [{ price: { id: PRICE } }] } }, { created: createdQ + 10 });
  const qInvoice = await sendEvent("invoice.paid", { id: "in_q1", subscription: sub, customer: "cus_q1", amount_paid: 799, lines: { data: [{ period: { end: nowSec + 30 * 86400 } }] } }, { created: createdQ + 20 });
  const qRow = database.prepare("SELECT status, user_id, cancel_at_period_end FROM web_subscriptions WHERE stripe_subscription_id = ?").get(sub);
  check("a payment event after account deletion cancels at Stripe and fails until Stripe confirms; later events cannot reactivate it",
    qHookFail.status === 500 && !qRowBefore && qHookRetry.status === 200 && qSubHook.status === 200 && qInvoice.status === 200 &&
    qRow?.user_id === null && qRow.status === "canceled" && qRow.cancel_at_period_end === 1 &&
    calls.some(c => c.method === "DELETE" && String(c.url).endsWith("/v1/subscriptions/" + sub)));
}

// (5) deletion stops when an open Checkout session cannot be expired
{
  const R = await register("web-r@example.test", "Web R");
  const rCheckout = await call("/api/app/web/checkout", { method: "POST", origin: CAP, token: R.token, body: {} });
  failCheckoutExpire = true;
  const rDeleteFail = await call("/api/app/delete", { method: "POST", token: R.token, body: { password: "strong-pass-123" } });
  const rExistsAfterFail = !!database.prepare("SELECT 1 FROM accounts WHERE user_id = ?").get(R.account.id);
  failCheckoutExpire = false;
  const rDeleteOk = await call("/api/app/delete", { method: "POST", token: R.token, body: { password: "strong-pass-123" } });
  check("when an open Checkout session cannot be expired, deletion stops and deletes nothing; a retry succeeds",
    rCheckout.status === 200 && rDeleteFail.status === 409 && rDeleteFail.data?.code === "WEB_CANCEL_FAILED" &&
    rExistsAfterFail && rDeleteOk.status === 200 && rDeleteOk.data?.deleted === true &&
    stripeCheckoutSessions.get(rCheckout.data.sessionId)?.status === "expired");
}

// ---- #305 activation blockers: old checkouts at deletion, fresh checkout keys, failing-payment cancel ----
const offBlockEnv = { ...baseEnv };
delete offBlockEnv.STRIPE_SECRET_KEY; delete offBlockEnv.STRIPE_WEBHOOK_SECRET; delete offBlockEnv.STRIPE_PRICE_ID;
// (1a) an old Checkout session must not block deletion when billing is off
{
  const S1 = await register("web-block-old@example.test", "Web Block Old");
  const checkoutOld = await call("/api/app/web/checkout", { method: "POST", origin: CAP, token: S1.token, body: {} });
  const oldCreated = new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString();
  database.prepare("UPDATE web_billing_audit SET created_at = ? WHERE user_id = ? AND action = 'checkout.session.created'").run(oldCreated, S1.account.id);
  const delOld = await call("/api/app/delete", { env: offBlockEnv, method: "POST", token: S1.token, body: { password: "strong-pass-123" } });
  check("old Checkout session (older than 24 hours) does not block deletion when billing is off",
    checkoutOld.status === 200 && delOld.status === 200 && delOld.data?.deleted === true &&
    !database.prepare("SELECT 1 FROM accounts WHERE user_id = ?").get(S1.account.id) &&
    !database.prepare("SELECT 1 FROM web_checkout_attempts WHERE user_id = ?").get(S1.account.id));
}
// (1b) a recent Checkout session still stops deletion while billing is off
{
  const S2 = await register("web-block-recent@example.test", "Web Block Recent");
  const checkoutRecent = await call("/api/app/web/checkout", { method: "POST", origin: CAP, token: S2.token, body: {} });
  const delRecent = await call("/api/app/delete", { env: offBlockEnv, method: "POST", token: S2.token, body: { password: "strong-pass-123" } });
  check("recent Checkout session with billing off still stops deletion with WEB_CANCEL_REQUIRED",
    checkoutRecent.status === 200 && delRecent.status === 409 && delRecent.data?.code === "WEB_CANCEL_REQUIRED" &&
    !!database.prepare("SELECT 1 FROM accounts WHERE user_id = ?").get(S2.account.id));
}
// (1c) a 404 on the Checkout session is treated as gone
{
  const S3 = await register("web-block-404@example.test", "Web Block 404");
  const checkout404 = await call("/api/app/web/checkout", { method: "POST", origin: CAP, token: S3.token, body: {} });
  stripeCheckoutSessions.delete(checkout404.data?.sessionId);
  const del404 = await call("/api/app/delete", { method: "POST", token: S3.token, body: { password: "strong-pass-123" } });
  check("a Checkout session Stripe answers 404 for is treated as gone and does not block deletion",
    checkout404.status === 200 && del404.status === 200 && del404.data?.deleted === true &&
    !database.prepare("SELECT 1 FROM accounts WHERE user_id = ?").get(S3.account.id));
}
// (1d) a 404 on expiring a session is also treated as gone
{
  const S4 = await register("web-block-expire-404@example.test", "Web Block Expire 404");
  const checkoutExpire404 = await call("/api/app/web/checkout", { method: "POST", origin: CAP, token: S4.token, body: {} });
  checkoutExpireGone = true;
  const delExpire404 = await call("/api/app/delete", { method: "POST", token: S4.token, body: { password: "strong-pass-123" } });
  checkoutExpireGone = false;
  check("a 404 from expiring a Checkout session is treated as gone and deletion completes",
    checkoutExpire404.status === 200 && delExpire404.status === 200 && delExpire404.data?.deleted === true &&
    !database.prepare("SELECT 1 FROM accounts WHERE user_id = ?").get(S4.account.id));
}
// (2a) one Stripe 500 must not be replayed on the next checkout attempt
{
  const S5 = await register("web-key-500@example.test", "Web Key 500");
  const before500 = calls.length;
  failCheckoutCreate = true;
  const checkout500 = await call("/api/app/web/checkout", { method: "POST", origin: CAP, token: S5.token, body: {} });
  failCheckoutCreate = false;
  const checkoutRetry = await call("/api/app/web/checkout", { method: "POST", origin: CAP, token: S5.token, body: {} });
  const createCalls = calls.slice(before500).filter(c => c.method === "POST" && String(c.url).endsWith("/v1/checkout/sessions"));
  const key500 = createCalls[0]?.headers?.["Idempotency-Key"];
  const keyRetry = createCalls[1]?.headers?.["Idempotency-Key"];
  check("one Stripe 500 on checkout is not replayed: the next attempt uses a new Idempotency-Key and succeeds",
    checkout500.status === 502 && checkout500.data?.code === "CHECKOUT_FAILED" && checkoutRetry.status === 200 &&
    createCalls.length === 2 && typeof key500 === "string" && key500.length > 0 && typeof keyRetry === "string" &&
    keyRetry.length > 0 && key500 !== keyRetry);
}
// (2b) an expired Checkout session must not be replayed for 24 hours
{
  const S6 = await register("web-key-expired@example.test", "Web Key Expired");
  const firstExpired = await call("/api/app/web/checkout", { method: "POST", origin: CAP, token: S6.token, body: {} });
  const firstKey = calls.at(-1)?.headers?.["Idempotency-Key"];
  const expiredSessionId = firstExpired.data?.sessionId;
  stripeCheckoutSessions.get(expiredSessionId).status = "expired";
  const beforeExpired = calls.length;
  const secondFresh = await call("/api/app/web/checkout", { method: "POST", origin: CAP, token: S6.token, body: {} });
  const freshCreateCalls = calls.slice(beforeExpired).filter(c => c.method === "POST" && String(c.url).endsWith("/v1/checkout/sessions"));
  const secondKey = freshCreateCalls[0]?.headers?.["Idempotency-Key"];
  check("an expired Checkout session is replaced by a new session with a new Idempotency-Key",
    firstExpired.status === 200 && secondFresh.status === 200 && secondFresh.data?.sessionId !== expiredSessionId &&
    freshCreateCalls.length === 1 && typeof firstKey === "string" && firstKey.length > 0 &&
    typeof secondKey === "string" && secondKey.length > 0 && firstKey !== secondKey);
}
// (2c) double submission reuses the still-open Checkout session
{
  const S7 = await register("web-double@example.test", "Web Double");
  const beforeDouble = calls.length;
  const firstDouble = await call("/api/app/web/checkout", { method: "POST", origin: CAP, token: S7.token, body: {} });
  const secondDouble = await call("/api/app/web/checkout", { method: "POST", origin: CAP, token: S7.token, body: {} });
  const doubleCreates = calls.slice(beforeDouble).filter(c => c.method === "POST" && String(c.url).endsWith("/v1/checkout/sessions"));
  check("double submission reuses one open Checkout session instead of creating a second",
    firstDouble.status === 200 && secondDouble.status === 200 && firstDouble.data?.sessionId === secondDouble.data?.sessionId &&
    firstDouble.data?.url === secondDouble.data?.url && doubleCreates.length === 1);
}
// (2d) concurrent double submission also creates only one Checkout session
{
  const S8 = await register("web-double-concurrent@example.test", "Web Double Concurrent");
  const beforeConcurrent = calls.length;
  const [firstConcurrent, secondConcurrent] = await Promise.all([
    call("/api/app/web/checkout", { method: "POST", origin: CAP, token: S8.token, body: {} }),
    call("/api/app/web/checkout", { method: "POST", origin: CAP, token: S8.token, body: {} })
  ]);
  const concurrentCreates = calls.slice(beforeConcurrent).filter(c => c.method === "POST" && String(c.url).endsWith("/v1/checkout/sessions"));
  const concurrentKeys = concurrentCreates.map(c => c.headers?.["Idempotency-Key"]);
  check("concurrent double submission shares one D1 attempt key and one Checkout session",
    firstConcurrent.status === 200 && secondConcurrent.status === 200 &&
    firstConcurrent.data?.sessionId === secondConcurrent.data?.sessionId && concurrentCreates.length >= 1 &&
    concurrentKeys.every(key => typeof key === "string" && key.length > 0 && key === concurrentKeys[0]) &&
    database.prepare("SELECT attempt_key, session_id FROM web_checkout_attempts WHERE user_id = ?").get(S8.account.id)?.session_id === firstConcurrent.data?.sessionId);
}
// (3) cancelling while a payment is failing cancels immediately at Stripe
{
  const S9 = await register("web-fail-cancel@example.test", "Web Fail Cancel");
  const SUB9 = "sub_fail_cancel_1";
  await sendEvent("checkout.session.completed", { id: "cs_fail_cancel_1", mode: "subscription", subscription: SUB9, customer: "cus_f9", client_reference_id: S9.account.id, metadata: { user_id: S9.account.id, price_id: PRICE } });
  await sendEvent("customer.subscription.created", { id: SUB9, object: "subscription", customer: "cus_f9", status: "active", current_period_end: nowSec + 30 * 86400, cancel_at_period_end: false, metadata: { user_id: S9.account.id }, items: { data: [{ price: { id: PRICE } }] } });
  await sendEvent("invoice.payment_failed", { id: "in_fail_cancel_1", subscription: SUB9, customer: "cus_f9", amount_paid: 0 });
  let s9Me = await call("/api/app/me", { token: S9.token });
  const setupFail = s9Me.data?.membership?.state === "billing_retry" && s9Me.data.membership.entitled === false &&
    s9Me.data.membership.canCancel === true;
  // A previous cancel only set cancel_at_period_end; the immediate cancel must still happen.
  database.prepare("UPDATE web_subscriptions SET cancel_at_period_end = 1 WHERE stripe_subscription_id = ?").run(SUB9);
  const beforeFailCancel = calls.length;
  const failCancel = await call("/api/app/web/cancel", { method: "POST", origin: CAP, token: S9.token, body: {} });
  const failCancelCalls = calls.slice(beforeFailCancel);
  const s9Row = database.prepare("SELECT status, cancel_at_period_end, current_period_end, payment_failed_at FROM web_subscriptions WHERE stripe_subscription_id = ?").get(SUB9);
  s9Me = await call("/api/app/me", { token: S9.token });
  check("cancelling while a payment is failing cancels immediately at Stripe, not at period end",
    setupFail && failCancel.status === 200 && failCancel.data?.cancelled === true && failCancel.data?.state === "expired" &&
    failCancelCalls.some(c => c.method === "DELETE" && String(c.url).endsWith("/v1/subscriptions/" + SUB9)) &&
    !failCancelCalls.some(c => c.method === "POST" && String(c.url).endsWith("/v1/subscriptions/" + SUB9)) &&
    s9Row.status === "canceled" && s9Row.cancel_at_period_end === 1 && s9Row.current_period_end <= Date.now() &&
    s9Row.payment_failed_at !== null && s9Me.data?.membership?.state === "expired" &&
    s9Me.data.membership.entitled === false && s9Me.data.webBilling?.canCancel === false);
  await sendEvent("customer.subscription.deleted", { id: SUB9, object: "subscription", customer: "cus_f9", status: "canceled", current_period_end: nowSec + 30 * 86400, cancel_at_period_end: true, metadata: { user_id: S9.account.id }, items: { data: [{ price: { id: PRICE } }] } });
  s9Me = await call("/api/app/me", { token: S9.token });
  check("a later cancellation event with a future period end cannot restore access after failed-payment cancel",
    s9Me.data?.membership?.state === "expired" && s9Me.data.membership.entitled === false);
}
// (1) a completed Checkout session whose subscription is not recorded yet blocks a second payment
{
  const S10 = await register("web-confirm-pending@example.test", "Web Confirm Pending");
  const firstConfirm = await call("/api/app/web/checkout", { method: "POST", origin: CAP, token: S10.token, body: {} });
  const confirmSessionId = firstConfirm.data?.sessionId;
  const pendingSub = "sub_confirm_unrecorded_1";
  stripeCheckoutSessions.get(confirmSessionId).status = "complete";
  stripeCheckoutSessions.get(confirmSessionId).subscription = pendingSub;
  const confirmPage = await call("/subscribe?returned=1", { cookie: "triphasic_session=" + S10.token });
  const beforeConfirm = calls.length;
  const blockedConfirm = await call("/api/app/web/checkout", { method: "POST", origin: CAP, token: S10.token, body: {} });
  const confirmCreates = calls.slice(beforeConfirm).filter(c => c.method === "POST" && String(c.url).endsWith("/v1/checkout/sessions"));
  check("a completed Checkout session with an unrecorded subscription blocks a second payment and shows the message on /subscribe",
    firstConfirm.status === 200 && confirmPage.status === 200 && confirmPage.text.includes("Your payment is being confirmed") &&
    !confirmPage.text.includes("Continue to secure checkout") && blockedConfirm.status === 409 &&
    blockedConfirm.data?.code === "CHECKOUT_CONFIRMING" && String(blockedConfirm.data?.error ?? "").includes("Your payment is being confirmed") &&
    confirmCreates.length === 0);
  await sendEvent("customer.subscription.created", { id: pendingSub, object: "subscription", customer: "cus_s10", status: "canceled", current_period_end: nowSec - 10, cancel_at_period_end: true, metadata: { user_id: S10.account.id }, items: { data: [{ price: { id: PRICE } }] } });
  const beforeAllowed = calls.length;
  const allowedConfirm = await call("/api/app/web/checkout", { method: "POST", origin: CAP, token: S10.token, body: {} });
  const allowedCreates = calls.slice(beforeAllowed).filter(c => c.method === "POST" && String(c.url).endsWith("/v1/checkout/sessions"));
  check("once the completed checkout subscription is recorded and closed a new checkout is allowed",
    allowedConfirm.status === 200 && allowedConfirm.data?.sessionId !== confirmSessionId && allowedCreates.length === 1);
}
// (2) missing invoice.payment_failed: a past_due update arrives before the invoice event or it never arrives
{
  const S11 = await register("web-pastdue-only@example.test", "Web Pastdue Only");
  const SUB11 = "sub_pastdue_only_1";
  await sendEvent("checkout.session.completed", { id: "cs_pastdue_only_1", mode: "subscription", subscription: SUB11, customer: "cus_s11", client_reference_id: S11.account.id, metadata: { user_id: S11.account.id, price_id: PRICE } });
  await sendEvent("customer.subscription.created", { id: SUB11, object: "subscription", customer: "cus_s11", status: "active", current_period_end: nowSec + 30 * 86400, cancel_at_period_end: false, metadata: { user_id: S11.account.id }, items: { data: [{ price: { id: PRICE } }] } });
  await sendEvent("customer.subscription.updated", { id: SUB11, object: "subscription", customer: "cus_s11", status: "past_due", current_period_end: nowSec + 30 * 86400, cancel_at_period_end: false, metadata: { user_id: S11.account.id }, items: { data: [{ price: { id: PRICE } }] } });
  let s11Me = await call("/api/app/me", { token: S11.token });
  const s11Before = database.prepare("SELECT payment_failed_at FROM web_subscriptions WHERE stripe_subscription_id = ?").get(SUB11);
  const cancel11 = await call("/api/app/web/cancel", { method: "POST", origin: CAP, token: S11.token, body: {} });
  const s11Row = database.prepare("SELECT status, cancel_at_period_end, payment_failed_at FROM web_subscriptions WHERE stripe_subscription_id = ?").get(SUB11);
  check("a past_due subscription update sets the failed-payment marker without invoice.payment_failed and cancel keeps it closed",
    s11Me.data?.membership?.state === "billing_retry" && s11Before?.payment_failed_at !== null && cancel11.status === 200 &&
    cancel11.data?.state === "expired" && s11Row.status === "canceled" && s11Row.payment_failed_at !== null);
  await sendEvent("customer.subscription.deleted", { id: SUB11, object: "subscription", customer: "cus_s11", status: "canceled", current_period_end: nowSec + 30 * 86400, cancel_at_period_end: true, metadata: { user_id: S11.account.id }, items: { data: [{ price: { id: PRICE } }] } });
  s11Me = await call("/api/app/me", { token: S11.token });
  check("a later cancellation event with a future period end cannot reopen training after a past_due cancel",
    s11Me.data?.membership?.state === "expired" && s11Me.data.membership.entitled === false);
}
// (2b) a newer active update clears the failed-payment marker even when an older invoice.paid is ignored
{
  const S12 = await register("web-paid-after-active@example.test", "Web Paid After Active");
  const SUB12 = "sub_paid_after_active_1";
  const T12 = eventCreated();
  await sendEvent("checkout.session.completed", { id: "cs_paid_after_active_1", mode: "subscription", subscription: SUB12, customer: "cus_s12", client_reference_id: S12.account.id, metadata: { user_id: S12.account.id, price_id: PRICE } }, { created: T12 });
  await sendEvent("customer.subscription.created", { id: SUB12, object: "subscription", customer: "cus_s12", status: "active", current_period_end: nowSec + 30 * 86400, cancel_at_period_end: false, metadata: { user_id: S12.account.id }, items: { data: [{ price: { id: PRICE } }] } }, { created: T12 + 10 });
  await sendEvent("invoice.payment_failed", { id: "in_paid_after_active_fail", subscription: SUB12, customer: "cus_s12", amount_paid: 0 }, { created: T12 + 20 });
  await sendEvent("customer.subscription.updated", { id: SUB12, object: "subscription", customer: "cus_s12", status: "active", current_period_end: nowSec + 60 * 86400, cancel_at_period_end: false, metadata: { user_id: S12.account.id }, items: { data: [{ price: { id: PRICE } }] } }, { created: T12 + 30 });
  await sendEvent("invoice.paid", { id: "in_paid_after_active_fail", subscription: SUB12, customer: "cus_s12", amount_paid: 799, charge: "ch_paid_after_active", lines: { data: [{ period: { end: nowSec + 60 * 86400 } }] } }, { created: T12 + 25 });
  const s12AfterActive = database.prepare("SELECT status, payment_failed_at, last_event_created FROM web_subscriptions WHERE stripe_subscription_id = ?").get(SUB12);
  await sendEvent("customer.subscription.deleted", { id: SUB12, object: "subscription", customer: "cus_s12", status: "canceled", current_period_end: nowSec + 60 * 86400, cancel_at_period_end: true, metadata: { user_id: S12.account.id }, items: { data: [{ price: { id: PRICE } }] } }, { created: T12 + 40 });
  const s12Me = await call("/api/app/me", { token: S12.token });
  check("a newer active update clears the failed-payment flag and a later early end keeps paid-through access",
    s12AfterActive?.status === "active" && s12AfterActive.payment_failed_at === null &&
    s12Me.data?.membership?.state === "cancelled_active" && s12Me.data.membership.entitled === true);
}
// (3) incomplete is shown as billing_retry but keeps cancel-at-period-end (not immediate stop)
{
  const S13 = await register("web-incomplete-cancel@example.test", "Web Incomplete Cancel");
  const SUB13 = "sub_incomplete_cancel_1";
  await sendEvent("checkout.session.completed", { id: "cs_incomplete_cancel_1", mode: "subscription", subscription: SUB13, customer: "cus_s13", client_reference_id: S13.account.id, metadata: { user_id: S13.account.id, price_id: PRICE } });
  const s13Me = await call("/api/app/me", { token: S13.token });
  stripeSubscriptions.set(SUB13, { id: SUB13, object: "subscription", status: "incomplete", cancel_at_period_end: false, current_period_end: Math.floor(Date.now() / 1000) + 30 * 86400 });
  const before13 = calls.length;
  const cancel13 = await call("/api/app/web/cancel", { method: "POST", origin: CAP, token: S13.token, body: {} });
  const calls13 = calls.slice(before13);
  const s13Row = database.prepare("SELECT status, cancel_at_period_end FROM web_subscriptions WHERE stripe_subscription_id = ?").get(SUB13);
  check("cancelling an incomplete subscription keeps cancel-at-period-end instead of an immediate stop",
    s13Me.data?.membership?.state === "billing_retry" && s13Me.data.membership.canCancel === true &&
    cancel13.status === 200 && cancel13.data?.state === "billing_retry" &&
    calls13.some(c => c.method === "POST" && String(c.url).endsWith("/v1/subscriptions/" + SUB13) &&
      new URLSearchParams(String(c.body)).get("cancel_at_period_end") === "true") &&
    !calls13.some(c => c.method === "DELETE" && String(c.url).endsWith("/v1/subscriptions/" + SUB13)) &&
    s13Row.status === "incomplete" && s13Row.cancel_at_period_end === 1);
}
// (1) simultaneous requests after an expired Checkout conditionally rotate once and share one new key/session
{
  const S14 = await register("web-expired-concurrent@example.test", "Web Expired Concurrent");
  const beforeExpiredFirst = calls.length;
  const firstExpiredConcurrent = await call("/api/app/web/checkout", { method: "POST", origin: CAP, token: S14.token, body: {} });
  const oldExpiredSession = firstExpiredConcurrent.data?.sessionId;
  const oldExpiredKey = calls.slice(beforeExpiredFirst)
    .find(c => c.method === "POST" && String(c.url).endsWith("/v1/checkout/sessions"))?.headers?.["Idempotency-Key"];
  stripeCheckoutSessions.get(oldExpiredSession).status = "expired";
  let releaseGet;
  const barrier = {
    id: oldExpiredSession, target: 2, arrived: 0,
    promise: new Promise(resolve => { releaseGet = resolve; }),
    release: () => releaseGet()
  };
  const barrierTimer = setTimeout(() => barrier.release(), 1000);
  checkoutGetBarrier = barrier;
  const beforeExpiredConcurrent = calls.length;
  const [expiredA, expiredB] = await Promise.all([
    call("/api/app/web/checkout", { method: "POST", origin: CAP, token: S14.token, body: {} }),
    call("/api/app/web/checkout", { method: "POST", origin: CAP, token: S14.token, body: {} })
  ]);
  clearTimeout(barrierTimer);
  checkoutGetBarrier = null;
  const expiredConcurrentCreates = calls.slice(beforeExpiredConcurrent)
    .filter(c => c.method === "POST" && String(c.url).endsWith("/v1/checkout/sessions"));
  const expiredConcurrentKeys = expiredConcurrentCreates.map(c => c.headers?.["Idempotency-Key"]);
  const s14Row = database.prepare("SELECT attempt_key, session_id FROM web_checkout_attempts WHERE user_id = ?").get(S14.account.id);
  check("simultaneous requests after an expired Checkout conditionally rotate once and share one new key and session",
    firstExpiredConcurrent.status === 200 && barrier.arrived >= 2 && expiredA.status === 200 && expiredB.status === 200 &&
    expiredA.data?.sessionId === expiredB.data?.sessionId && expiredA.data?.sessionId !== oldExpiredSession &&
    expiredConcurrentCreates.length >= 1 && expiredConcurrentKeys.every(key => typeof key === "string" && key.length > 0 &&
      key !== oldExpiredKey && key === expiredConcurrentKeys[0]) &&
    s14Row?.attempt_key === expiredConcurrentKeys[0] && s14Row?.session_id === expiredA.data?.sessionId);
}
// (2) a past_due subscription update marks the failed payment before Stripe's own cancellation
{
  const S15 = await register("web-pastdue-stripe-cancel@example.test", "Web Pastdue Stripe Cancel");
  const SUB15 = "sub_pastdue_stripe_cancel_1";
  await sendEvent("checkout.session.completed", { id: "cs_pastdue_stripe_cancel_1", mode: "subscription", subscription: SUB15, customer: "cus_s15", client_reference_id: S15.account.id, metadata: { user_id: S15.account.id, price_id: PRICE } });
  await sendEvent("customer.subscription.created", { id: SUB15, object: "subscription", customer: "cus_s15", status: "active", current_period_end: nowSec + 30 * 86400, cancel_at_period_end: false, metadata: { user_id: S15.account.id }, items: { data: [{ price: { id: PRICE } }] } });
  await sendEvent("customer.subscription.updated", { id: SUB15, object: "subscription", customer: "cus_s15", status: "past_due", current_period_end: nowSec + 30 * 86400, cancel_at_period_end: false, metadata: { user_id: S15.account.id }, items: { data: [{ price: { id: PRICE } }] } });
  const s15BeforeDelete = database.prepare("SELECT status, payment_failed_at FROM web_subscriptions WHERE stripe_subscription_id = ?").get(SUB15);
  const s15MeBefore = await call("/api/app/me", { token: S15.token });
  await sendEvent("customer.subscription.deleted", { id: SUB15, object: "subscription", customer: "cus_s15", status: "canceled", current_period_end: nowSec + 30 * 86400, cancel_at_period_end: true, metadata: { user_id: S15.account.id }, items: { data: [{ price: { id: PRICE } }] } });
  const s15Me = await call("/api/app/me", { token: S15.token });
  check("a past_due subscription update sets payment_failed_at and Stripe's own cancellation cannot reopen access",
    s15MeBefore.data?.membership?.state === "billing_retry" && s15BeforeDelete?.status === "past_due" &&
    s15BeforeDelete.payment_failed_at !== null && s15Me.data?.membership?.state === "expired" &&
    s15Me.data.membership.entitled === false);
}
// (2b) an unpaid subscription update marks the failed payment before Stripe's own cancellation
{
  const S16 = await register("web-unpaid-stripe-cancel@example.test", "Web Unpaid Stripe Cancel");
  const SUB16 = "sub_unpaid_stripe_cancel_1";
  await sendEvent("checkout.session.completed", { id: "cs_unpaid_stripe_cancel_1", mode: "subscription", subscription: SUB16, customer: "cus_s16", client_reference_id: S16.account.id, metadata: { user_id: S16.account.id, price_id: PRICE } });
  await sendEvent("customer.subscription.created", { id: SUB16, object: "subscription", customer: "cus_s16", status: "active", current_period_end: nowSec + 30 * 86400, cancel_at_period_end: false, metadata: { user_id: S16.account.id }, items: { data: [{ price: { id: PRICE } }] } });
  await sendEvent("customer.subscription.updated", { id: SUB16, object: "subscription", customer: "cus_s16", status: "unpaid", current_period_end: nowSec + 30 * 86400, cancel_at_period_end: false, metadata: { user_id: S16.account.id }, items: { data: [{ price: { id: PRICE } }] } });
  const s16BeforeDelete = database.prepare("SELECT status, payment_failed_at FROM web_subscriptions WHERE stripe_subscription_id = ?").get(SUB16);
  const s16MeBefore = await call("/api/app/me", { token: S16.token });
  await sendEvent("customer.subscription.deleted", { id: SUB16, object: "subscription", customer: "cus_s16", status: "canceled", current_period_end: nowSec + 30 * 86400, cancel_at_period_end: true, metadata: { user_id: S16.account.id }, items: { data: [{ price: { id: PRICE } }] } });
  const s16Me = await call("/api/app/me", { token: S16.token });
  check("an unpaid subscription update sets payment_failed_at and Stripe's own cancellation cannot reopen access",
    s16MeBefore.data?.membership?.state === "billing_retry" && s16BeforeDelete?.status === "unpaid" &&
    s16BeforeDelete.payment_failed_at !== null && s16Me.data?.membership?.state === "expired" &&
    s16Me.data.membership.entitled === false);
}

// (1e) Issue #305 follow-up: three and four overlapping checkout requests must
// keep one Idempotency-Key and open at most one Checkout session. The first
// request stays in flight while the others arrive; Stripe refuses the same key
// with idempotency_key_in_use until the first one finishes.
async function overlappingCheckoutCheck(email, name, extraRequests) {
  const S = await register(email, name);
  const before = calls.length;
  const sessionsBefore = new Set(stripeCheckoutSessions.keys());
  const hold = holdNextCheckoutCreate();
  const firstPromise = call("/api/app/web/checkout", { method: "POST", origin: CAP, token: S.token, body: {} });
  await hold.entered;
  const second = await call("/api/app/web/checkout", { method: "POST", origin: CAP, token: S.token, body: {} });
  const later = await Promise.all(Array.from({ length: extraRequests }, () =>
    call("/api/app/web/checkout", { method: "POST", origin: CAP, token: S.token, body: {} })));
  hold.release();
  const first = await firstPromise;
  const after = await call("/api/app/web/checkout", { method: "POST", origin: CAP, token: S.token, body: {} });
  const creates = calls.slice(before).filter(c => c.method === "POST" && String(c.url).endsWith("/v1/checkout/sessions") && !c.url.includes("checkout.stripe.test"));
  const keys = creates.map(c => c.headers?.["Idempotency-Key"]);
  const newSessions = [...stripeCheckoutSessions.keys()].filter(id => !sessionsBefore.has(id));
  const row = database.prepare("SELECT attempt_key, session_id FROM web_checkout_attempts WHERE user_id = ?").get(S.account.id);
  return { S, requests: [first, second, ...later], after, creates, keys, newSessions, row };
}
{
  const r3 = await overlappingCheckoutCheck("web-overlap3@example.test", "Web Overlap 3", 1);
  const [first3, second3, third3] = r3.requests;
  const retries3 = [second3, third3];
  check("three overlapping checkout requests keep one key and open one Checkout session; the extra requests get a clear try-again response",
    r3.newSessions.length === 1 && first3.status === 200 && first3.data?.sessionId === r3.newSessions[0] &&
    retries3.every(r => r.status === 409 && r.data?.code === "CHECKOUT_IN_PROGRESS" && /try again/i.test(String(r.data?.error ?? ""))) &&
    r3.creates.length >= 1 && r3.keys.every(k => typeof k === "string" && k.length > 0 && k === r3.keys[0]) &&
    r3.row?.attempt_key === r3.keys[0] && r3.row?.session_id === first3.data?.sessionId &&
    r3.after.status === 200 && r3.after.data?.sessionId === first3.data?.sessionId &&
    [...stripeCheckoutSessions.keys()].filter(id => id === r3.after.data?.sessionId).length === 1);
}
{
  const r4 = await overlappingCheckoutCheck("web-overlap4@example.test", "Web Overlap 4", 2);
  const [first4, second4, third4, fourth4] = r4.requests;
  const retries4 = [second4, third4, fourth4];
  check("four overlapping checkout requests keep one key and open one Checkout session; the extra requests get a clear try-again response",
    r4.newSessions.length === 1 && first4.status === 200 && first4.data?.sessionId === r4.newSessions[0] &&
    retries4.every(r => r.status === 409 && r.data?.code === "CHECKOUT_IN_PROGRESS" && /try again/i.test(String(r.data?.error ?? ""))) &&
    r4.creates.length >= 1 && r4.keys.every(k => typeof k === "string" && k.length > 0 && k === r4.keys[0]) &&
    r4.row?.attempt_key === r4.keys[0] && r4.row?.session_id === first4.data?.sessionId &&
    r4.after.status === 200 && r4.after.data?.sessionId === first4.data?.sessionId);
}

// Profile UI hooks exist for web membership management and cancellation
const appShell = await readFile(new URL("../ios-app/www/app.js", import.meta.url), "utf8");
check("app Profile exposes web membership management and cancellation",
  appShell.includes("web-portal") && appShell.includes("web-cancel") && appShell.includes("web-subscribe") &&
  appShell.includes("Cancel web membership"));
check("app Profile shows cancel for open refunded/disputed rows and stops the misleading subscribe-again text",
  appShell.includes("m.canCancel") && appShell.includes("Cancel it to stop future billing"));
check("app Profile treats a failed-payment cancel as stopping billing now for past_due/unpaid only",
  appShell.includes("function webCancelStopsNow") && appShell.includes('["past_due", "unpaid"]') &&
  appShell.includes("webCancelStopsNow(S.me?.membership)") && appShell.includes("webCancelStopsNow(m)"));

const failed = results.filter(r => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} web billing checks passed`);
process.exit(failed.length ? 1 : 0);

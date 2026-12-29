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
async function stripeFetch(url, init) {
  calls.push({ url: String(url), method: init?.method ?? "GET", headers: init?.headers ?? {}, body: init?.body ?? null });
  const path = new URL(String(url)).pathname;
  if (path === "/v1/checkout/sessions") {
    return new Response(JSON.stringify({ id: "cs_test_" + calls.length, url: "https://checkout.stripe.test/c/pay/cs_test_" + calls.length, subscription: "sub_test_1" }), { status: 200, headers: { "Content-Type": "application/json" } });
  }
  if (path.startsWith("/v1/subscriptions/") && init?.method === "DELETE") {
    return new Response(JSON.stringify({ id: path.split("/").pop(), status: "canceled" }), { status: 200, headers: { "Content-Type": "application/json" } });
  }
  return new Response(JSON.stringify({ error: { message: "unexpected Stripe call" } }), { status: 500, headers: { "Content-Type": "application/json" } });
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
  const payload = JSON.stringify({ id, type, created, livemode, data: { object } });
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

const failed = results.filter(r => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} web billing checks passed`);
process.exit(failed.length ? 1 : 0);

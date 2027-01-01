// #305 web billing corrections: regression coverage for the six findings in
// #305 comment 8245991367, plus API version pinning, the deleted-account
// invoice path, reconciliation budget/rotation and the browser cancellation UI.
// Current Stripe format (2026-12-16.endive): invoices carry the subscription at
// parent.subscription_details.subscription and no top-level charge.
// Run: node web-billing-findings-305.test.mjs
import { createHmac, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";

const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
const workerSource = await readFile(SOURCE_DIR + "dist/server/index.js", "utf8");
const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"));
const database = new DatabaseSync(":memory:");
database.exec(await readFile(SOURCE_DIR + "drizzle/0000_training_logs.sql", "utf8"));
const results = [];
function check(name, condition, detail = "") {
  results.push({ name, pass: !!condition });
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}

const APP = "https://app.cgaathletics.fit";
const CAP = "capacitor://localhost";
const SECRET = "findings-305-session-secret";
const PRICE = "price_findings_305";
const WEBHOOK_SECRET = "whsec_findings_305";
const API_VERSION = "2026-12-16.endive";
const nowSec = Math.floor(Date.now() / 1000);
const now = Date.now();
const DAY = 86400;
const calls = [];
let dbQueries = 0;
let failNext = null;
const authSubs = new Map();
const charges = new Map();
const disputes = new Map();
const invoicePayments = new Map();
let portalSessionCount = 0;

const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { "Content-Type": "application/json" } });
async function stripeFetch(url, init = {}) {
  calls.push({ url: String(url), method: init.method ?? "GET", headers: init.headers ?? {}, body: init.body ?? null });
  if (failNext && failNext(String(url), init.method ?? "GET")) return json({ error: { message: "temporary", code: "api_error" } }, 500);
  const href = String(url);
  const u = new URL(href);
  const path = u.pathname;
  const method = init.method ?? "GET";
  const form = method !== "GET" && init.body ? new URLSearchParams(String(init.body)) : null;
  if (path === "/v1/checkout/sessions" && method === "POST") {
    const id = "cs_" + (calls.length);
    return json({ id, url: "https://checkout.stripe.test/c/pay/" + id, subscription: "sub_test_1" });
  }
  if (path === "/v1/billing_portal/sessions" && method === "POST") {
    portalSessionCount++;
    return json({ id: "bps_" + portalSessionCount, url: "https://billing.stripe.test/session/" + portalSessionCount });
  }
  if (path.startsWith("/v1/subscriptions/")) {
    const id = decodeURIComponent(path.slice("/v1/subscriptions/".length));
    if (method === "GET") {
      const sub = authSubs.get(id);
      if (!sub) return json({ error: { message: "No such subscription", code: "resource_missing" } }, 404);
      return json({ ...sub, object: "subscription" });
    }
    const sub = authSubs.get(id) ?? { id, object: "subscription", status: "active", cancel_at_period_end: false, current_period_end: nowSec + 30 * DAY };
    authSubs.set(id, sub);
    if (method === "POST" && form?.has("cancel_at_period_end")) sub.cancel_at_period_end = form.get("cancel_at_period_end") === "true";
    if (method === "DELETE") { sub.status = "canceled"; sub.cancel_at_period_end = true; sub.canceled_at = nowSec; }
    return json({ ...sub, object: "subscription" });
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
    return json({ ...dispute, object: "dispute" });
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
      first: async () => { dbQueries++; return statement.get(...values) ?? null; },
      run: async () => { dbQueries++; return statement.run(...values); },
      all: async () => { dbQueries++; return { results: statement.all(...values) }; }
    });
    return { bind: (...values) => wrap(values), ...wrap([]) };
  } },
  APP_PIN: "jason-findings-pin",
  SESSION_SECRET: SECRET,
  STRIPE_SECRET_KEY: "sk_test_findings_305",
  STRIPE_WEBHOOK_SECRET: WEBHOOK_SECRET,
  STRIPE_PRICE_ID: PRICE,
  STRIPE_FETCH: stripeFetch,
  WEB_PUBLIC_ORIGIN: APP
};
async function call(path, { method = "GET", token, cookie, body, origin, headers: extra = {} } = {}) {
  const headers = new Headers(extra);
  if (token) headers.set("Authorization", "Bearer " + token);
  if (cookie) headers.set("Cookie", cookie);
  if (origin) headers.set("Origin", origin);
  let payload;
  if (body !== undefined) { payload = typeof body === "string" ? body : JSON.stringify(body); headers.set("Content-Type", "application/json"); }
  const response = await worker.fetch(new Request(APP + path, { method, headers, body: payload }), env);
  const text = await response.text();
  let data = null; try { data = JSON.parse(text); } catch { /* html */ }
  return { status: response.status, headers: response.headers, text, data };
}
const answers = () => ({ birthYear: 1990, pathway: "strength", sport: "none", experience: "intermediate",
  goals: ["strength"], equipment: "full_gym", daysPerWeek: 3, minutes: 45, limitations: ["none"],
  jobTier: 2, sleepHours: 7, stress: "moderate", readiness: 7 });
async function register(email) {
  const age = await call("/api/app/age-eligibility", { method: "POST", body: { eligible: true } });
  const reg = await call("/api/app/register", { method: "POST", origin: CAP,
    body: { email, password: "strong-pass-305", name: "Findings 305", ageEligibilityToken: age.data.token } });
  await call("/api/app/assessment", { method: "POST", token: reg.data.token, body: { answers: answers() } });
  return reg.data;
}
const membership = async token => (await call("/api/app/me", { token })).data?.membership;
const cookie = m => "triphasic_session=" + m.token;

function sign(payload) {
  const t = nowSec;
  const sig = createHmac("sha256", WEBHOOK_SECRET).update(`${t}.${payload}`).digest("hex");
  return `t=${t},v1=${sig}`;
}
let eventSeq = 0;
async function sendEvent(type, object, { created = nowSec + 100 + (++eventSeq) * 10, apiVersion = API_VERSION, authoritative = true, id = "evt_" + randomUUID(), livemode = false } = {}) {
  if (authoritative) {
    if (type.startsWith("customer.subscription.") && object?.id) {
      authSubs.set(object.id, { ...object, id: object.id, object: "subscription" });
    } else if ((type === "invoice.paid" || type === "invoice.payment_failed")) {
      const subId = typeof object?.subscription === "string" ? object.subscription
        : typeof object?.parent?.subscription_details?.subscription === "string" ? object.parent.subscription_details.subscription : null;
      if (subId) {
        const sub = authSubs.get(subId) ?? { id: subId, object: "subscription", status: "active", cancel_at_period_end: false, current_period_end: nowSec + 30 * DAY };
        if (type === "invoice.paid" && Number(object.amount_paid ?? 0) > 0) sub.status = "active";
        if (type === "invoice.payment_failed") sub.status = "past_due";
        const periodEnd = object.lines?.data?.[0]?.period?.end;
        if (periodEnd) sub.current_period_end = periodEnd;
        authSubs.set(subId, sub);
      }
    } else if (type.startsWith("charge.dispute.") && object?.id) {
      // Live Stripe dispute state. A dispute that is already closed never
      // reopens, so a late created event cannot roll it back.
      const prior = disputes.get(object.id);
      const closed = prior && ["won", "warning_closed", "lost"].includes(String(prior.status ?? ""));
      if (!closed) disputes.set(object.id, { ...object });
    }
  }
  const payload = JSON.stringify({ id, object: "event", api_version: apiVersion, type, created, livemode, data: { object } });
  const response = await worker.fetch(new Request(APP + "/api/web/stripe/webhook",
    { method: "POST", headers: { "Stripe-Signature": sign(payload) }, body: payload }), env);
  return { status: response.status, data: await response.json().catch(() => null), id };
}
// New-format invoice: no top-level subscription, charge or payment_intent.
function invoice(id, sub, user, { amount = 799, periodEnd, periodStart, metadata = true } = {}) {
  return {
    id, object: "invoice", customer: "cus_" + sub, amount_paid: amount, created: nowSec,
    lines: { data: [{ period: { start: periodStart ?? (nowSec - 30 * DAY), end: periodEnd ?? (nowSec + 30 * DAY) } }] },
    ...(metadata ? { parent: { type: "subscription_details", subscription_details: {
      subscription: sub, metadata: { user_id: user } } } } : { parent: { type: "subscription_details", subscription_details: { subscription: sub, metadata: {} } } })
  };
}
async function startSubscription(m, sub, { status = "active", periodEnd = nowSec + 30 * DAY } = {}) {
  await sendEvent("checkout.session.completed", { id: "cs_" + sub, mode: "subscription", subscription: sub, customer: "cus_" + sub, client_reference_id: m.account.id, metadata: { user_id: m.account.id } });
  await sendEvent("customer.subscription.created", { id: sub, customer: "cus_" + sub, status, current_period_end: periodEnd, cancel_at_period_end: false, metadata: { user_id: m.account.id }, items: { data: [{ price: { id: PRICE }, current_period_end: periodEnd }] } });
}

const A = await register("findings-dispute@example.test");
const B = await register("findings-refund@example.test");
const C = await register("findings-order@example.test");
const D = await register("findings-disclosure@example.test");
const E = await register("findings-browser@example.test");

// ---- 1. Dispute handling with current-format invoices and Invoice Payments ----
{
  const sub = "sub_findings_dispute";
  await startSubscription(A, sub);
  invoicePayments.set("in_305_disp", [{ id: "inpay_1", object: "invoice_payment", payment: { type: "payment_intent", payment_intent: "pi_305_disp" } }]);
  const paid = await sendEvent("invoice.paid", invoice("in_305_disp", sub, A.account.id), { created: nowSec + 200 });
  const chargeRows = database.prepare("SELECT * FROM web_billing_charges WHERE stripe_subscription_id = ?").all(sub);
  check("1a current-format invoice.paid links the payment through Invoice Payments; web_billing_charges is not empty",
    paid.status === 200 && chargeRows.length === 1 && chargeRows[0].payment_intent_id === "pi_305_disp" && chargeRows[0].stripe_subscription_id === sub);
  // Old Dispute shape: only charge + payment_intent, no customer field.
  const dispute = await sendEvent("charge.dispute.created", { id: "dp_305", object: "dispute", charge: "ch_305_disp", payment_intent: "pi_305_disp" }, { created: nowSec + 210 });
  let m = await membership(A.token);
  check("1b a dispute with no customer and a current-format invoice puts the member in disputed",
    dispute.status === 200 && m?.state === "disputed" && m?.entitled === false);
  // Dispute with only a charge resolves the PaymentIntent via the Charge object.
  const sub2 = "sub_findings_dispute_charge";
  await startSubscription(A, sub2);
  invoicePayments.set("in_305_disp2", [{ id: "inpay_2", object: "invoice_payment", payment: { type: "payment_intent", payment_intent: "pi_305_disp2" } }]);
  charges.set("ch_305_disp2", { payment_intent: "pi_305_disp2" });
  await sendEvent("invoice.paid", invoice("in_305_disp2", sub2, A.account.id), { created: nowSec + 220 });
  await sendEvent("charge.dispute.created", { id: "dp_305_2", object: "dispute", charge: "ch_305_disp2" }, { created: nowSec + 230 });
  const row2 = database.prepare("SELECT * FROM web_billing_charges WHERE stripe_subscription_id = ?").get(sub2);
  check("1c a charge-only dispute resolves its PaymentIntent and records the dispute on the payment and subscription",
    !!row2?.disputed_at && !!database.prepare("SELECT disputed_at FROM web_subscriptions WHERE stripe_subscription_id = ?").get(sub2)?.disputed_at);
}

// ---- 2. Refunds per payment and period ----
{
  const sub = "sub_findings_refund";
  await startSubscription(B, sub);
  const month1End = nowSec + 30 * DAY;
  const month2End = nowSec + 60 * DAY;
  invoicePayments.set("in_305_m1", [{ id: "inpay_m1", payment: { type: "payment_intent", payment_intent: "pi_305_m1" } }]);
  invoicePayments.set("in_305_m2", [{ id: "inpay_m2", payment: { type: "payment_intent", payment_intent: "pi_305_m2" } }]);
  await sendEvent("invoice.paid", invoice("in_305_m1", sub, B.account.id, { periodStart: nowSec - 30 * DAY, periodEnd: month1End }), { created: nowSec + 300 });
  await sendEvent("customer.subscription.updated", { id: sub, customer: "cus_" + sub, status: "active", current_period_end: month2End, cancel_at_period_end: false, metadata: { user_id: B.account.id }, items: { data: [{ price: { id: PRICE }, current_period_end: month2End }] } }, { created: nowSec + 310 });
  await sendEvent("invoice.paid", invoice("in_305_m2", sub, B.account.id, { periodStart: nowSec, periodEnd: month2End }), { created: nowSec + 320 });
  let before = await membership(B.token);
  const refundMonth1 = await sendEvent("charge.refunded", { id: "ch_305_m1", object: "charge", payment_intent: "pi_305_m1", amount: 799, amount_refunded: 799, refunded: true, created: nowSec + 330 }, { created: nowSec + 330 });
  let afterOld = await membership(B.token);
  const paymentRows = database.prepare("SELECT * FROM web_billing_charges WHERE stripe_subscription_id = ?").all(sub)
    .sort((a, b) => Number(a.period_end ?? 0) - Number(b.period_end ?? 0));
  check("2a refunding month 1 while month 2 is paid keeps access and records the refund on month 1's payment",
    before?.state === "active" && refundMonth1.status === 200 && afterOld?.state === "active" && afterOld?.entitled === true &&
    paymentRows.length === 2 && !!paymentRows[0].refunded_at && !paymentRows[1].refunded_at);
  // Refunding the current period's payment ends access.
  await sendEvent("charge.refunded", { id: "ch_305_m2", object: "charge", payment_intent: "pi_305_m2", amount: 799, amount_refunded: 799, refunded: true, created: nowSec + 340 }, { created: nowSec + 340 });
  let after = await membership(B.token);
  check("2b refunding the current paid period ends access (refunded, not entitled)",
    after?.state === "refunded" && after?.entitled === false);
  // A later paid invoice restores access while older refunds stay on record.
  invoicePayments.set("in_305_m3", [{ id: "inpay_m3", payment: { type: "payment_intent", payment_intent: "pi_305_m3" } }]);
  const month3End = nowSec + 90 * DAY;
  authSubs.get(sub).status = "active";
  authSubs.get(sub).current_period_end = month3End;
  await sendEvent("invoice.paid", invoice("in_305_m3", sub, B.account.id, { periodStart: nowSec + 60 * DAY, periodEnd: month3End }), { created: nowSec + 350 });
  after = await membership(B.token);
  check("2c a newer paid period clears the refund hold and restores access",
    after?.state === "active" && after?.entitled === true);
}

// ---- 3. Event ordering uses the authoritative Stripe subscription ----
{
  const sub = "sub_findings_order";
  const T = nowSec + 400;
  await sendEvent("checkout.session.completed", { id: "cs_" + sub, mode: "subscription", subscription: sub, customer: "cus_" + sub, client_reference_id: C.account.id, metadata: { user_id: C.account.id } }, { created: T });
  authSubs.set(sub, { id: sub, object: "subscription", status: "active", current_period_end: nowSec + 30 * DAY, cancel_at_period_end: false, metadata: { user_id: C.account.id }, items: { data: [{ price: { id: PRICE } }] } });
  await sendEvent("customer.subscription.updated", { id: sub, customer: "cus_" + sub, status: "active", current_period_end: nowSec + 30 * DAY, cancel_at_period_end: false, metadata: { user_id: C.account.id }, items: { data: [{ price: { id: PRICE } }] } }, { created: T });
  invoicePayments.set("in_305_order", [{ id: "inpay_o", payment: { type: "payment_intent", payment_intent: "pi_305_order" } }]);
  await sendEvent("invoice.paid", invoice("in_305_order", sub, C.account.id), { created: T });
  let before = await membership(C.token);
  // Stripe still reports active; a late same-second "created" event says incomplete.
  await sendEvent("customer.subscription.created", { id: sub, customer: "cus_" + sub, status: "incomplete", current_period_end: nowSec + 30 * DAY, cancel_at_period_end: false, metadata: { user_id: C.account.id }, items: { data: [{ price: { id: PRICE } }] } }, { created: T, authoritative: false });
  const after = await membership(C.token);
  check("3 a late same-second incomplete event cannot lock out a paying member; authoritative Stripe state (active) is applied",
    before?.state === "active" && after?.state === "active" && after?.entitled === true);
}

// ---- 4. Bounded reconciliation for missed webhooks (hourly schedule) ----
{
  // Close earlier test subscriptions so only the ten reconciliation rows match.
  database.prepare("UPDATE web_subscriptions SET status = 'canceled' WHERE stripe_subscription_id NOT LIKE 'sub_findings_recon_%'").run();
  const rows = [];
  for (let i = 0; i < 10; i++) {
    const m = await register(`findings-recon-${i}@example.test`);
    const sub = `sub_findings_recon_${i}`;
    await startSubscription(m, sub, { status: "past_due", periodEnd: nowSec + 30 * DAY });
    // Simulate a missed "active" webhook: Stripe now says active.
    authSubs.set(sub, { id: sub, object: "subscription", status: "active", current_period_end: nowSec + 45 * DAY, cancel_at_period_end: false, metadata: { user_id: m.account.id }, items: { data: [{ price: { id: PRICE }, current_period_end: nowSec + 45 * DAY }] } });
    database.prepare("UPDATE web_subscriptions SET updated_at = ? WHERE stripe_subscription_id = ?").run(new Date(now - (100 - i) * 1000).toISOString(), sub);
    rows.push({ m, sub });
  }
  const beforeCalls = calls.length;
  dbQueries = 0;
  await worker.scheduled({}, env);
  const firstQueries = dbQueries;
  const firstChecks = calls.slice(beforeCalls).filter(c => c.method === "GET" && c.url.includes("/v1/subscriptions/sub_findings_recon_"));
  const checkedFirst = firstChecks.map(c => decodeURIComponent(c.url.split("/").pop()));
  const activeAfterFirst = rows.filter(r => database.prepare("SELECT status FROM web_subscriptions WHERE stripe_subscription_id = ?").get(r.sub)?.status === "active").length;
  const beforeCalls2 = calls.length;
  dbQueries = 0;
  await worker.scheduled({}, env);
  const secondChecks = calls.slice(beforeCalls2).filter(c => c.method === "GET" && c.url.includes("/v1/subscriptions/sub_findings_recon_"));
  const checkedSecond = secondChecks.map(c => decodeURIComponent(c.url.split("/").pop()));
  const allChecked = new Set([...checkedFirst, ...checkedSecond]);
  check("4a the hourly scheduled job reconciles missed webhooks in a bounded batch and rotates the rest on the next run",
    firstChecks.length === 8 && new Set(checkedFirst).size === 8 && secondChecks.length === 8 &&
    checkedSecond.includes("sub_findings_recon_8") && checkedSecond.includes("sub_findings_recon_9") &&
    allChecked.size === 10 && activeAfterFirst === 8 &&
    rows.every(r => database.prepare("SELECT status FROM web_subscriptions WHERE stripe_subscription_id = ?").get(r.sub)?.status === "active"),
    `first=${checkedFirst.length} second=${checkedSecond.length} covered=${allChecked.size} activeAfterFirst=${activeAfterFirst}`);
  check("4b a full reconciliation batch fits the documented Free-plan query and subrequest budgets",
    firstQueries <= 1000 && firstChecks.length <= 50 && firstQueries <= 200,
    `first batch ${firstChecks.length} Stripe GETs, ${firstQueries} D1 queries (Free cap: 1,000 D1 queries, 50 external subrequests)`);
}

// ---- 5. Trial eligibility disclosure on /subscribe ----
{
  await startSubscription(D, "sub_findings_disclosure");
  // Mark the trial as used and clear the subscription so the pre-consent page is shown.
  database.prepare("DELETE FROM web_subscriptions WHERE stripe_subscription_id = ?").run("sub_findings_disclosure");
  database.prepare("INSERT OR REPLACE INTO web_trial_claims (user_id, claimed_at) VALUES (?, ?)").run(D.account.id, new Date(now).toISOString());
  const page = await call("/subscribe", { cookie: cookie(D) });
  check("5a a member who already used the trial sees no 7-day trial or day 8 first charge",
    page.status === 200 && !page.text.includes("7-day free trial") && !page.text.includes("day 8") &&
    /not eligible for a free trial|already used/i.test(page.text) && /first charge/i.test(page.text) && page.text.includes("today"));
  const checkout = await call("/api/app/web/checkout", { method: "POST", origin: CAP, token: D.token, body: {} });
  const form = new URLSearchParams(String(calls.at(-1).body));
  check("5b checkout for that member sends no trial_period_days and reports trialEligible=false",
    checkout.status === 200 && !form.has("subscription_data[trial_period_days]") && checkout.data?.trialEligible === false);
  // A retained active non-trial confirmation must not claim a trial.
  await sendEvent("checkout.session.completed", { id: "cs_findings_retained", mode: "subscription", subscription: "sub_findings_retained", customer: "cus_findings_retained", client_reference_id: D.account.id, metadata: { user_id: D.account.id } });
  await sendEvent("customer.subscription.created", { id: "sub_findings_retained", customer: "cus_findings_retained", status: "active", current_period_end: nowSec + 30 * DAY, cancel_at_period_end: false, metadata: { user_id: D.account.id }, items: { data: [{ price: { id: PRICE } }] } });
  const retained = await call("/subscribe", { cookie: cookie(D) });
  check("5c the retained confirmation for a non-trial member does not claim a 7-day free trial",
    retained.status === 200 && !retained.text.includes("7-day free trial") && retained.text.includes("$7.99") && retained.text.includes("renews automatically"));
}

// ---- 6. Browser cancellation and portal controls on /subscribe ----
{
  const sub = "sub_findings_browser";
  await startSubscription(E, sub);
  invoicePayments.set("in_305_browser", [{ id: "inpay_b", payment: { type: "payment_intent", payment_intent: "pi_305_browser" } }]);
  await sendEvent("invoice.paid", invoice("in_305_browser", sub, E.account.id), { created: nowSec + 500 });
  const page = await call("/subscribe", { cookie: cookie(E) });
  check("6a the signed-in member page has accessible cancel and manage forms",
    page.status === 200 && page.text.includes('action="/subscribe/cancel"') && page.text.includes("Cancel membership") &&
    page.text.includes("Cancel membership</button>") && page.text.includes('action="/subscribe/portal"') &&
    page.text.includes("Manage membership</button>") && page.text.includes('id="manage-membership"'));
  // Cross-site or headerless posts are refused before any Stripe call.
  const callsBefore = calls.length;
  const noOrigin = await call("/subscribe/cancel", { method: "POST", cookie: cookie(E) });
  const badOrigin = await call("/subscribe/cancel", { method: "POST", cookie: cookie(E), headers: { Origin: "https://evil.example" } });
  check("6b browser cancel refuses posts without a same-origin Origin/Referer and makes no Stripe call",
    noOrigin.status === 403 && badOrigin.status === 403 && calls.length === callsBefore);
  const cancelled = await call("/subscribe/cancel", { method: "POST", cookie: cookie(E), origin: APP, headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "" });
  const after = await membership(E.token);
  const confirmPage = await call("/subscribe?cancelled=1", { cookie: cookie(E) });
  check("6c a same-origin browser cancel sets cancel_at_period_end, keeps paid access, and shows a status message",
    cancelled.status === 303 && cancelled.headers.get("Location") === "/subscribe?cancelled=1" &&
    after?.state === "cancelled_active" && after?.entitled === true && after?.autoRenew === false &&
    authSubs.get(sub)?.cancel_at_period_end === true && confirmPage.text.includes("will not renew"));
  const portal = await call("/subscribe/portal", { method: "POST", cookie: cookie(E), origin: APP, headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "" });
  check("6d the browser manage-membership form opens the Stripe customer portal",
    portal.status === 303 && String(portal.headers.get("Location") ?? "").startsWith("https://billing.stripe.test/session/") &&
    database.prepare("SELECT COUNT(*) AS n FROM web_billing_audit WHERE action = 'portal.session.created' AND user_id = ?").get(E.account.id).n >= 1);
}

// ---- API version pinning and deleted-account invoice path ----
{
  const missing = calls.filter(c => !c.headers || c.headers["Stripe-Version"] !== API_VERSION);
  check("API version: every Stripe request sends Stripe-Version 2026-12-16.endive", calls.length > 0 && missing.length === 0,
    missing.length ? `${missing.length} calls missing header` : `${calls.length} calls`);
  const badVersion = await sendEvent("customer.subscription.updated", { id: "sub_version_check" }, { apiVersion: "2025-03-31.basil" });
  check("API version: a webhook event with a different api_version is refused", badVersion.status === 400);
  const sub = "sub_findings_deleted";
  const deletesBefore = calls.filter(c => c.method === "DELETE" && c.url.endsWith("/v1/subscriptions/" + sub)).length;
  const paid = await sendEvent("invoice.paid", invoice("in_305_deleted", sub, "no-such-account-id"), { created: nowSec + 600 });
  const deletedCalls = calls.filter(c => c.method === "DELETE" && c.url.endsWith("/v1/subscriptions/" + sub)).length - deletesBefore;
  check("deleted-account invoice.paid in the current format cancels the subscription found at parent.subscription_details.subscription",
    paid.status === 200 && deletedCalls === 1);
}

// ---- 7. Audit findings on cf3d334d (late events, failures, retries, ordering) ----
const row = s => database.prepare("SELECT status,user_id,current_period_end,refunded_at,disputed_at,paid_periods,duplicate_of FROM web_subscriptions WHERE stripe_subscription_id=?").get(s);
const st = async m => { const x = await membership(m.token); return `${x?.state}/entitled=${x?.entitled}`; };
const pay = (i, p) => invoicePayments.set(i, [{ id: "ip" + i, payment: { type: "payment_intent", payment_intent: p } }]);
const mk = n => register(`findings-probe-${n}@example.test`);
const authActive = (s, m, end, status = "active") => authSubs.set(s, { id: s, object: "subscription", customer: "cus_" + s, status, cancel_at_period_end: false, current_period_end: end, metadata: { user_id: m.account.id }, items: { data: [{ price: { id: PRICE }, current_period_end: end }] } });
const E1 = nowSec + 1 * DAY, E2 = nowSec + 31 * DAY;

// Finding 1 / item 1: retry after a failed Stripe call must link the payment.
{
  const m = await mk("retry-b"), s = "sub_probe_b";
  await startSubscription(m, s);
  pay("in_probe_b", "pi_probe_b");
  const inv = invoice("in_probe_b", s, m.account.id);
  failNext = (u, me) => me === "GET" && u.includes("/v1/subscriptions/");
  const r1 = await sendEvent("invoice.paid", inv, { id: "evt_probe_b" });
  failNext = null;
  const r2 = await sendEvent("invoice.paid", inv, { id: "evt_probe_b" });
  const n = database.prepare("SELECT COUNT(*) n FROM web_billing_charges WHERE stripe_subscription_id=?").get(s).n;
  const paidPeriods = row(s)?.paid_periods;
  check("F1 a retry after a failed Stripe subscription fetch links the payment instead of stopping at the same-outcome check",
    r1.status === 500 && r2.status === 200 && n === 1 && paidPeriods === 1,
    `http ${r1.status}/${r2.status} payment rows ${n} paid_periods ${paidPeriods}`);
}

// Finding 2: a failed Invoice Payments lookup must return 500, not hide the error.
{
  const m = await mk("payments-c"), s = "sub_probe_c";
  await startSubscription(m, s);
  pay("in_probe_c", "pi_probe_c");
  const inv = invoice("in_probe_c", s, m.account.id);
  failNext = (u) => u.includes("/v1/invoice_payments");
  const r1 = await sendEvent("invoice.paid", inv, { id: "evt_probe_c" });
  failNext = null;
  const r2 = await sendEvent("invoice.paid", inv, { id: "evt_probe_c" });
  const n = database.prepare("SELECT COUNT(*) n FROM web_billing_charges WHERE stripe_subscription_id=?").get(s).n;
  check("F2 a failed Invoice Payments lookup returns 500, and the retry links the payment",
    r1.status === 500 && r2.status === 200 && n === 1, `http ${r1.status}/${r2.status} payment rows ${n}`);
}

// Finding 1b: a deleted-account cancel that fails once must run again on retry.
{
  const inv = invoice("in_probe_l", "sub_probe_lx", "no-such-user");
  failNext = (u, me) => me === "DELETE";
  const r1 = await sendEvent("invoice.paid", inv, { id: "evt_probe_l" });
  failNext = null;
  const n0 = calls.length;
  const r2 = await sendEvent("invoice.paid", inv, { id: "evt_probe_l" });
  const cancelCalls = calls.slice(n0).filter(c => c.method === "DELETE" && c.url.includes("/v1/subscriptions/sub_probe_lx")).length;
  check("F1b a failed deleted-account cancel returns 500, and the retry makes the cancel call",
    r1.status === 500 && r2.status === 200 && cancelCalls === 1, `http ${r1.status}/${r2.status} cancel calls on retry ${cancelCalls}`);
}

// Finding 3: a late older invoice.paid must not overwrite Stripe's fetched state.
{
  const m = await mk("late-d"), s = "sub_probe_d";
  const past = nowSec - DAY;
  await startSubscription(m, s, { periodEnd: E2 });
  pay("in_probe_d1", "pi_probe_d1");
  pay("in_probe_d2", "pi_probe_d2");
  await sendEvent("invoice.paid", invoice("in_probe_d2", s, m.account.id, { periodStart: past, periodEnd: E2 }), { created: nowSec + 100 });
  const before = await st(m);
  authActive(s, m, E2);
  await sendEvent("invoice.paid", invoice("in_probe_d1", s, m.account.id, { periodStart: past - 30 * DAY, periodEnd: past }), { created: nowSec - 30 * DAY, authoritative: false });
  const after = await st(m);
  const periodEnd = Number(row(s)?.current_period_end);
  check("F3 a late older invoice.paid keeps Stripe's fetched active state and period end",
    before === "active/entitled=true" && after === "active/entitled=true" && periodEnd === E2 * 1000,
    `${before} -> ${after} period_end ${periodEnd}`);
}

// Finding 3b: a late old paid invoice while Stripe says past_due must not reopen access.
{
  const m = await mk("late-e"), s = "sub_probe_e";
  await startSubscription(m, s, { periodEnd: E2 });
  await sendEvent("invoice.payment_failed", { ...invoice("in_probe_e2", s, m.account.id, { amount: 0, periodEnd: E2 }), amount_paid: 0 }, { created: nowSec + 100 });
  const before = await st(m);
  authActive(s, m, E2, "past_due");
  pay("in_probe_e1", "pi_probe_e1");
  await sendEvent("invoice.paid", invoice("in_probe_e1", s, m.account.id, { periodEnd: E1 }), { created: nowSec - DAY, authoritative: false });
  const after = await st(m);
  check("F3b a late old invoice.paid while Stripe says past_due leaves the member in billing_retry",
    before === "billing_retry/entitled=false" && after === "billing_retry/entitled=false" && row(s)?.status === "past_due",
    `${before} -> ${after} status ${row(s)?.status}`);
}

// Finding 4: invoice.paid must not link accounts that the eligibility checks refused.
{
  const details = [];
  let allRefused = true;
  for (const [k, sql] of [["age_eligible=0", "UPDATE accounts SET age_eligible=0 WHERE user_id=?"], ["underage=1", "UPDATE accounts SET underage=1 WHERE user_id=?"], ["disabled=1", "UPDATE accounts SET disabled=1 WHERE user_id=?"]] ) {
    const tag = k.replace(/[^a-z0-9]/g, "");
    const m = await mk("g-" + tag);
    const s = "sub_probe_g_" + tag;
    database.prepare(sql).run(m.account.id);
    await startSubscription(m, s);
    const linkedAfterCreated = !!row(s)?.user_id;
    pay("in_probe_g_" + tag, "pi_probe_g_" + tag);
    await sendEvent("invoice.paid", invoice("in_probe_g_" + tag, s, m.account.id));
    const linkedAfterInvoice = !!row(s)?.user_id;
    if (linkedAfterCreated || linkedAfterInvoice) allRefused = false;
    details.push(`${k}: created=${linkedAfterCreated} invoice=${linkedAfterInvoice}`);
  }
  check("F4 invoice.paid does not link accounts refused by the eligibility checks (age_eligible=0, underage=1, disabled=1)",
    allRefused, details.join("; "));
}

// Finding 5: a second free trial must stay refused on the $0 invoice too.
{
  const m = await mk("trial-h"), s = "sub_probe_h";
  database.prepare("INSERT INTO web_trial_claims VALUES (?, ?)").run(m.account.id, "x");
  const o = { id: s, customer: "c", status: "trialing", trial_start: nowSec, trial_end: nowSec + 7 * DAY, current_period_end: nowSec + 7 * DAY, metadata: { user_id: m.account.id }, items: { data: [{ price: { id: PRICE } }] } };
  await sendEvent("customer.subscription.created", o);
  const afterCreated = await st(m);
  await sendEvent("invoice.paid", invoice("in_probe_h", s, m.account.id, { amount: 0, periodEnd: nowSec + 7 * DAY }));
  const afterInvoice = await st(m);
  check("F5 a second free trial is refused on subscription.created and on the $0 invoice",
    afterCreated === "billing_retry/entitled=false" && afterInvoice === "billing_retry/entitled=false",
    `${afterCreated} -> ${afterInvoice}`);
}

// Finding 7: a refund or dispute that arrives before invoice.paid is kept and applied.
{
  const m = await mk("refund-i"), s = "sub_probe_i";
  await startSubscription(m, s);
  pay("in_probe_i", "pi_probe_i");
  const r = await sendEvent("charge.refunded", { id: "ch_probe_i", object: "charge", customer: "cus_" + s, payment_intent: "pi_probe_i", amount: 799, amount_refunded: 799, refunded: true, created: nowSec });
  const afterRefund = await st(m);
  await sendEvent("invoice.paid", invoice("in_probe_i", s, m.account.id));
  const afterInvoice = await st(m);
  const chargeRow = database.prepare("SELECT refunded_at FROM web_billing_charges WHERE stripe_subscription_id=?").get(s);
  check("F7 a refund before invoice.paid is kept and applied when the payment links",
    r.status === 200 && afterRefund === "refunded/entitled=false" && afterInvoice === "refunded/entitled=false" && !!chargeRow?.refunded_at,
    `${afterRefund} -> ${afterInvoice} payment_refunded=${!!chargeRow?.refunded_at}`);
}
{
  const m = await mk("dispute-k"), s = "sub_probe_k";
  await startSubscription(m, s);
  pay("in_probe_k", "pi_probe_k");
  const r = await sendEvent("charge.dispute.created", { id: "dp_probe_k", object: "dispute", charge: "ch_probe_k", payment_intent: "pi_probe_k" });
  await sendEvent("invoice.paid", invoice("in_probe_k", s, m.account.id));
  const afterInvoice = await st(m);
  check("F7 a dispute before invoice.paid is kept and applied when the payment links",
    r.status === 200 && afterInvoice === "disputed/entitled=false" && !!row(s)?.disputed_at,
    `after invoice ${afterInvoice} disputed_at=${!!row(s)?.disputed_at}`);
}

// Finding 6: reconciliation rotation on last_checked_at, including 404 and error rows.
{
  database.exec("UPDATE web_subscriptions SET status='canceled'");
  // 10 past_due rows: the 8 oldest return 404, the 2 newest are active in Stripe.
  for (let i = 0; i < 8; i++) {
    const m = await mk("starve-j" + i), s = "sub_probe_gone" + i;
    await startSubscription(m, s, { status: "past_due" });
    authSubs.delete(s);
    database.prepare("UPDATE web_subscriptions SET status='past_due', last_checked_at=NULL, updated_at=? WHERE stripe_subscription_id=?")
      .run(new Date(now - 9e6 + i * 1000).toISOString(), s);
  }
  const waiters = [];
  for (let i = 0; i < 2; i++) {
    const m = await mk("starve-jw" + i), s = "sub_probe_wait" + i;
    await startSubscription(m, s, { status: "past_due" });
    authActive(s, m, E2);
    database.prepare("UPDATE web_subscriptions SET status='past_due', last_checked_at=NULL, updated_at=? WHERE stripe_subscription_id=?")
      .run(new Date(now - 1e6 + i * 1000).toISOString(), s);
    waiters.push({ m, s });
  }
  for (let h = 0; h < 3; h++) await worker.scheduled({}, env);
  const states = [];
  for (const { m, s } of waiters) states.push(await st(m));
  check("F6 8 rows that 404 in Stripe do not starve the 2 newest rows: both reconcile within 3 hourly runs",
    states.every(x => x === "active/entitled=true") && waiters.every(w => row(w.s)?.status === "active"),
    states.join(", "));

  database.exec("UPDATE web_subscriptions SET status='canceled'");
  // 8 rows that error (HTTP 500), then a ninth row: 24 hourly runs must check it.
  for (let i = 0; i < 8; i++) {
    const m = await mk("err-j" + i), s = "sub_probe_err" + i;
    await startSubscription(m, s, { status: "past_due" });
    database.prepare("UPDATE web_subscriptions SET status='past_due', last_checked_at=NULL, updated_at=? WHERE stripe_subscription_id=?")
      .run(new Date(now - 8e6 + i * 1000).toISOString(), s);
  }
  const m9 = await mk("err-j9"), s9 = "sub_probe_wait9";
  await startSubscription(m9, s9, { status: "past_due" });
  authActive(s9, m9, E2);
  database.prepare("UPDATE web_subscriptions SET status='past_due', last_checked_at=NULL, updated_at=? WHERE stripe_subscription_id=?")
    .run(new Date(now - 1e6).toISOString(), s9);
  failNext = (u) => u.includes("/v1/subscriptions/sub_probe_err");
  const n0 = calls.length;
  for (let h = 0; h < 24; h++) await worker.scheduled({}, env);
  failNext = null;
  const ninthChecked = calls.slice(n0).some(c => c.method === "GET" && c.url.endsWith(s9));
  const ninthState = await st(m9);
  check("F6 8 rows that error in Stripe do not starve the ninth row: it is checked and reconciled within 24 hourly runs",
    ninthChecked && ninthState === "active/entitled=true" && row(s9)?.status === "active",
    `checked=${ninthChecked} state=${ninthState}`);
}

// ---- 8. Audit findings on ed15a441 (disputes, failed lookups, late failure) ----
// 8a: dispute won arrives before dispute created; reconciliation must not keep the hold.
{
  const m = await mk("late-won"), s = "sub_probe_8a";
  await startSubscription(m, s, { periodEnd: E2 });
  pay("in_probe_8a", "pi_probe_8a");
  await sendEvent("invoice.paid", invoice("in_probe_8a", s, m.account.id, { periodEnd: E2 }));
  const d = { id: "dp_probe_8a", object: "dispute", charge: "ch_probe_8a", payment_intent: "pi_probe_8a", created: nowSec - DAY };
  const closed = await sendEvent("charge.dispute.closed", { ...d, status: "won" });
  const created = await sendEvent("charge.dispute.created", { ...d, status: "needs_response" }, { created: nowSec - DAY });
  authActive(s, m, E2);
  for (let i = 0; i < 24; i++) await worker.scheduled({}, env);
  const after = await st(m);
  check("F8a a late dispute created event cannot reopen a won dispute; the member stays active after 24 hourly runs",
    closed.status === 200 && created.status === 200 && after === "active/entitled=true" && !row(s)?.disputed_at,
    `http ${closed.status}/${created.status} ${after} disputed_at=${!!row(s)?.disputed_at}`);
}
// 8b: an inquiry closed with no chargeback (warning_closed) clears the hold.
{
  const m = await mk("inquiry"), s = "sub_probe_8b";
  await startSubscription(m, s, { periodEnd: E2 });
  pay("in_probe_8b", "pi_probe_8b");
  await sendEvent("invoice.paid", invoice("in_probe_8b", s, m.account.id, { periodEnd: E2 }));
  const d = { id: "dp_probe_8b", object: "dispute", charge: "ch_probe_8b", payment_intent: "pi_probe_8b", created: nowSec - DAY };
  const open = await sendEvent("charge.dispute.created", { ...d, status: "warning_needs_response" });
  const before = await st(m);
  const closed = await sendEvent("charge.dispute.closed", { ...d, status: "warning_closed" });
  const after = await st(m);
  check("F8b a dispute inquiry closed with warning_closed lifts the hold like won",
    open.status === 200 && closed.status === 200 && before === "disputed/entitled=false" && after === "active/entitled=true" && !row(s)?.disputed_at,
    `${before} -> ${after}`);
}
// 8c: a failed charge lookup returns 500 so Stripe retries the dispute.
{
  const m = await mk("charge-fail"), s = "sub_probe_8c";
  await startSubscription(m, s, { periodEnd: E2 });
  pay("in_probe_8c", "pi_probe_8c");
  await sendEvent("invoice.paid", invoice("in_probe_8c", s, m.account.id, { periodEnd: E2 }));
  charges.set("ch_probe_8c", { payment_intent: "pi_probe_8c" });
  const c = { id: "dp_probe_8c", object: "dispute", charge: "ch_probe_8c", payment_intent: null, created: nowSec - DAY };
  failNext = u => u.includes("/v1/charges/");
  const first = await sendEvent("charge.dispute.created", c, { id: "evt_probe_8c" });
  failNext = null;
  const retry = await sendEvent("charge.dispute.created", c, { id: "evt_probe_8c" });
  const after = await st(m);
  check("F8c a failed charge lookup returns 500, and the retry records the charge-only dispute",
    first.status === 500 && retry.status === 200 && after === "disputed/entitled=false",
    `http ${first.status}/${retry.status} ${after}`);
}
// 8d: a late invoice.payment_failed for an older invoice keeps Stripe's active state.
{
  const m = await mk("late-failed"), s = "sub_probe_8d";
  await startSubscription(m, s, { periodEnd: E2 });
  pay("in_probe_8d", "pi_probe_8d");
  await sendEvent("invoice.paid", invoice("in_probe_8d", s, m.account.id, { periodEnd: E2 }));
  authActive(s, m, E2);
  const before = await st(m);
  const failed = await sendEvent("invoice.payment_failed",
    { ...invoice("in_probe_8d_old", s, m.account.id, { amount: 0, periodEnd: E1 }), amount_paid: 0 },
    { created: nowSec - DAY, authoritative: false });
  const after = await st(m);
  check("F8d a late invoice.payment_failed for a different older invoice keeps Stripe's fetched active state",
    before === "active/entitled=true" && failed.status === 200 && after === "active/entitled=true" && row(s)?.status === "active",
    `${before} -> ${after} status=${row(s)?.status}`);
}
// 8e: winning one of two open disputes keeps the hold; winning the second lifts it.
{
  const m = await mk("two-disputes"), s = "sub_probe_8e";
  await startSubscription(m, s, { periodEnd: E2 });
  pay("in_probe_8e_1", "pi_probe_8e_1");
  pay("in_probe_8e_2", "pi_probe_8e_2");
  await sendEvent("invoice.paid", invoice("in_probe_8e_1", s, m.account.id, { periodStart: nowSec - 60 * DAY, periodEnd: nowSec - 30 * DAY }));
  await sendEvent("invoice.paid", invoice("in_probe_8e_2", s, m.account.id, { periodStart: nowSec - 30 * DAY, periodEnd: E2 }));
  const d1 = { id: "dp_probe_8e_1", object: "dispute", charge: "ch_probe_8e_1", payment_intent: "pi_probe_8e_1", created: nowSec - 2 * DAY };
  const d2 = { id: "dp_probe_8e_2", object: "dispute", charge: "ch_probe_8e_2", payment_intent: "pi_probe_8e_2", created: nowSec - DAY };
  await sendEvent("charge.dispute.created", { ...d1, status: "needs_response" });
  await sendEvent("charge.dispute.created", { ...d2, status: "needs_response" });
  const both = await st(m);
  await sendEvent("charge.dispute.closed", { ...d1, status: "won" });
  const afterOne = await st(m);
  await sendEvent("charge.dispute.closed", { ...d2, status: "won" });
  const afterBoth = await st(m);
  check("F8e winning one of two open disputes keeps the hold, and winning the second lifts it",
    both === "disputed/entitled=false" && afterOne === "disputed/entitled=false" && afterBoth === "active/entitled=true",
    `${both} -> ${afterOne} -> ${afterBoth}`);
}

const failed = results.filter(r => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} findings checks passed`);
process.exit(failed.length ? 1 : 0);

// App Store membership checks (iOS subscription backend).
//
// Runs the REAL built worker against an in-memory D1 and proves, end to end:
//  (a) app accounts: register, duplicate email, wrong/right password,
//      lockout-free success, bearer auth, CORS for the app's origin;
//  (b) the assessment recommends one program with reasons, assigns it,
//      and the adults-only age gate still holds;
//  (c) Apple JWS verification: a chain to an untrusted root, a missing
//      Apple marker extension, a tampered signature, the wrong bundle and
//      the wrong product are all refused; paid access is never granted on
//      the app's word;
//  (d) every membership state through signed transactions and App Store
//      Server Notifications V2: trial, active (renewal), cancelled with
//      remaining access, grace period, billing retry, expired, refunded,
//      refund reversed; duplicate notifications are processed once and
//      out-of-order deliveries never roll the state back;
//  (e) gating: no membership → training closed but journal kept; entitled
//      → the program shell opens; expiry → closed again, history intact;
//  (f) restore on a new device / reinstall needs no second purchase, and a
//      second account can never claim someone else's subscription;
//  (g) the one-time handoff link; web sign-in with email; account deletion
//      (password-confirmed, removes records, keeps an unlinked financial
//      row, says it does not cancel the Apple subscription);
//  (h) public App Store pages, the support form and the Control Room
//      business dashboard (test accounts and Sandbox excluded).
//
// The production Worker trusts only Apple Root CA - G3. This suite signs
// with its own throwaway CA, passed as APPLE_TEST_ROOT_CA (never set in
// production). Run: node app-membership.check.mjs
import { createHmac, randomUUID } from "node:crypto";
import { makeChain, signJws } from "./apple-test-chain.mjs";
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

// ---- A throwaway certificate chain shaped like Apple's ----
const good = makeChain("good-");
const rogue = makeChain("rogue-");
const noLeafOid = makeChain("nooid-", { leafOid: false });
const jws = (payload, chain = good, options) => signJws(payload, chain, options);

// ---- Worker + D1 ----
const database = new DatabaseSync(":memory:");
database.exec(await readFile(SOURCE_DIR + "drizzle/0000_training_logs.sql", "utf8"));
const SECRET = "membership-test-secret";
const env = {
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
  APP_PIN: "jason-pin-123", SESSION_SECRET: SECRET,
  APPLE_TEST_ROOT_CA: good.x5c[2]
};
const APP = "https://app.cgaathletics.fit";
const APEX = "https://cgaathletics.fit";
const JASON = "triphasic_session=" + createHmac("sha256", SECRET).update("jason").digest("base64url");
async function call(path, { method = "GET", body, token, cookie, origin, host = APP, form } = {}) {
  const headers = new Headers();
  if (token) headers.set("Authorization", "Bearer " + token);
  if (cookie) headers.set("Cookie", cookie);
  if (origin) headers.set("Origin", origin);
  let payload;
  if (form) { payload = new URLSearchParams(form).toString(); headers.set("Content-Type", "application/x-www-form-urlencoded"); }
  else if (body !== undefined) { payload = typeof body === "string" ? body : JSON.stringify(body); headers.set("Content-Type", "application/json"); }
  const response = await worker.fetch(new Request(host + path, { method, headers, body: payload }), env);
  const text = await response.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* html */ }
  return { status: response.status, headers: response.headers, text, data };
}
const BUNDLE = "fit.cgaathletics.app";
const PRODUCT = "fit.cgaathletics.membership.monthly";
const DAY = 86400000;
let clock = Date.now();
let txCounter = 1000;
function tx({ original, token, offerType, purchase = clock, expires = clock + 30 * DAY, revocationDate, product = PRODUCT, bundle = BUNDLE, environment = "Production", signedDate = Date.now() }) {
  return {
    transactionId: String(txCounter++), originalTransactionId: original, bundleId: bundle, productId: product,
    purchaseDate: purchase, originalPurchaseDate: purchase, expiresDate: expires, type: "Auto-Renewable Subscription",
    appAccountToken: token, environment, signedDate, ...(offerType ? { offerType } : {}),
    ...(revocationDate ? { revocationDate, revocationReason: 0 } : {})
  };
}
function notification(type, transaction, renewal, { subtype, uuid = randomUUID(), signedDate = Date.now() } = {}) {
  return {
    signedPayload: jws({
      notificationType: type, subtype, notificationUUID: uuid, version: "2.0", signedDate,
      data: { bundleId: BUNDLE, environment: transaction.environment, status: 1,
        signedTransactionInfo: jws(transaction), signedRenewalInfo: jws({ autoRenewStatus: 1, ...renewal, signedDate }) }
    })
  };
}
const answers = (extra = {}) => ({ birthYear: 1990, experience: "intermediate", goals: ["everyday"], equipment: "full_gym",
  daysPerWeek: 3, minutes: 45, limitations: ["none"], jobTier: 2, sleepHours: 7, stress: "moderate", readiness: 7, ...extra });

// ---- (a) accounts ----
const CAP = "capacitor://localhost";
const pre = await call("/api/app/register", { method: "OPTIONS", origin: CAP });
check("CORS preflight allows the app's capacitor:// origin", pre.status === 204 && pre.headers.get("Access-Control-Allow-Origin") === CAP);
const evil = await call("/api/app/register", { method: "OPTIONS", origin: "https://evil.example" });
check("CORS preflight refuses other origins", evil.status === 403);
const reg = await call("/api/app/register", { method: "POST", origin: CAP, body: { email: "Alex@Example.com", password: "strong-pass-1", name: "Alex" } });
check("register creates an app account and returns a bearer token", reg.status === 201 && reg.data?.token && /^[0-9a-f-]{36}$/.test(reg.data?.appAccountToken), JSON.stringify(reg.data).slice(0, 120));
check("register response carries CORS for the app", reg.headers.get("Access-Control-Allow-Origin") === CAP);
const A = reg.data;
check("duplicate email is refused", (await call("/api/app/register", { method: "POST", body: { email: "alex@example.com", password: "another-pass", name: "Al" } })).status === 409);
check("short password is refused", (await call("/api/app/register", { method: "POST", body: { email: "b@example.com", password: "short", name: "B" } })).status === 400);
check("wrong password is refused", (await call("/api/app/login", { method: "POST", body: { email: "alex@example.com", password: "nope-nope" } })).status === 401);
const login = await call("/api/app/login", { method: "POST", body: { email: " ALEX@example.com ", password: "strong-pass-1" } });
check("right password signs in (email case-insensitive) with the same account", login.status === 200 && login.data.token === A.token && login.data.appAccountToken === A.appAccountToken);
check("API without a token is refused", (await call("/api/app/me")).status === 401);
let me = await call("/api/app/me", { token: A.token });
check("new account: membership none, not entitled", me.data?.membership?.state === "none" && me.data.membership.entitled === false);

// ---- (b) assessment ----
check("invalid assessment is refused", (await call("/api/app/assessment", { method: "POST", token: A.token, body: { answers: { birthYear: 1990 } } })).status === 400);
const beginner = await call("/api/app/assessment", { method: "POST", token: A.token, body: { answers: answers({ experience: "new", goals: ["strength"] }) } });
check("a beginner is matched to Foundry Strength", beginner.data?.program === "essentials");
const assess = await call("/api/app/assessment", { method: "POST", token: A.token, body: { answers: answers() } });
check("assessment recommends ONE program with reasons", assess.status === 200 && assess.data.program === "functional" && assess.data.reasons.length >= 2, JSON.stringify(assess.data).slice(0, 160));
check("not screened yet is named and shown as available after screening",
  assess.data.screeningRequired === true && assess.data.screeningStatus === "unscreened" && assess.data.reasons.some(reason => /screening/i.test(reason)));
check("a retaken assessment replaces the recommendation, and membership includes every program (Jason, 2026-12-18)",
  database.prepare("SELECT program FROM entitlements WHERE user_id = ? ORDER BY program").all(A.account.id).map(r => r.program).join() ===
    ["alloy", "athlete", "cobalt", "conjugate", "essentials", "functional", "furnace", "ignition", "rpe", "tut"].join() &&
  database.prepare("SELECT program FROM onboarding_assessments WHERE user_id = ?").get(A.account.id).program === "functional");
check("the assessment offers only eligible alternatives (fewer than two is allowed)",
  Array.isArray(assess.data.alternatives) && assess.data.alternatives.length <= 2 &&
  assess.data.alternatives.every(id => ["essentials", "functional", "tut", "furnace", "ignition", "athlete"].includes(id)) &&
  assess.data.alternatives.join() === "ignition,essentials");
const ent = database.prepare("SELECT program FROM entitlements WHERE user_id = ?").all(A.account.id).map(r => r.program);
check("assessment assigns the program (home program set once, entitlement current)", ent.includes("functional") &&
  database.prepare("SELECT program FROM accounts WHERE user_id = ?").get(A.account.id).program === "essentials");
const kid = (await call("/api/app/register", { method: "POST", body: { email: "kid@example.com", password: "kid-pass-123", name: "Kid" } })).data;
const kidAssess = await call("/api/app/assessment", { method: "POST", token: kid.token, body: { answers: answers({ birthYear: new Date().getFullYear() - 15 }) } });
check("youth restriction preserved: under-18 assessment → hold, no program", kidAssess.data?.underage === true && kidAssess.data.program === null &&
  database.prepare("SELECT underage FROM accounts WHERE user_id = ?").get(kid.account.id).underage === 1);
// A new app member is not screened yet: show the suitable program that is
// available after screening. Pending clearance stays restricted, and the
// recommendation updates once the member clears screening.
const footballAnswers = answers({pathway:"sport", sport:"football", goals:["sport"], experience:"intermediate",
  equipment:"full_gym", daysPerWeek:3, minutes:60, jobTier:1, limitations:["none"]});
const F = (await call("/api/app/register", { method:"POST", body:{ email:"football@example.test", password:"football-pass-1", name:"Foot" } })).data;
const footballPre = await call("/api/app/assessment", { method:"POST", token:F.token, body:{ answers:footballAnswers } });
check("not screened yet: a healthy intermediate football player sees Athlete as available after screening",
  footballPre.status === 200 && footballPre.data.program === "athlete" && footballPre.data.screeningRequired === true &&
  footballPre.data.screeningStatus === "unscreened", JSON.stringify(footballPre.data).slice(0, 180));
database.prepare("UPDATE accounts SET screen_status = 'pending_clearance' WHERE user_id = ?").run(F.account.id);
const footballPending = await call("/api/app/assessment", { method:"POST", token:F.token, body:{ answers:footballAnswers } });
check("pending clearance stays restricted to all-level programs",
  footballPending.data.program === "functional" && footballPending.data.screeningRequired !== true &&
  footballPending.data.alternatives.every(id => ["essentials", "functional", "tut", "furnace"].includes(id)));
const footballCookie = "triphasic_session=" + F.token;
const clearedScreen = await call("/api/screening", { method:"POST", cookie:footballCookie,
  body:{ birthYear:1990, answers:[false,false,false,false,false,false,false], attested:true } });
const footballMe = await call("/api/app/me", { token:F.token });
check("clearing screening updates the app recommendation to Athlete without a new assessment",
  clearedScreen.status === 200 && clearedScreen.data.status === "cleared" && footballMe.data.assessment.program === "athlete" &&
  footballMe.data.assessment.screeningRequired !== true, JSON.stringify(footballMe.data.assessment).slice(0, 160));

// ---- (e) gating before purchase ----
const cookieA = "triphasic_session=" + A.token;
let home = await call("/", { cookie: cookieA });
check("no membership: '/' shows the inactive page, not training", home.status === 200 && home.text.includes("membership isn’t active") && !home.text.includes("program-functional.js"));
check("no membership: journal API closed", (await call("/api/journal", { cookie: cookieA })).status === 403);
check("the app saying 'purchased' without an Apple signature grants nothing",
  (await call("/api/app/transactions", { method: "POST", token: A.token, body: { signedTransactions: ["eyJhbGciOiJub25lIn0.eyJ4IjoxfQ."] } })).status === 401);

// ---- (c) verification failures ----
const ORIG = "2000000000000001";
const trialTx = tx({ original: ORIG, token: A.appAccountToken, offerType: 1, expires: clock + 7 * DAY });
check("untrusted root is refused", (await call("/api/app/transactions", { method: "POST", token: A.token, body: { signedTransactions: [jws(trialTx, rogue)] } })).status === 401);
check("leaf without Apple's marker extension is refused", (await call("/api/app/transactions", { method: "POST", token: A.token, body: { signedTransactions: [jws(trialTx, noLeafOid)] } })).status === 401);
check("tampered signature is refused", (await call("/api/app/transactions", { method: "POST", token: A.token, body: { signedTransactions: [jws(trialTx, good, { tamper: true })] } })).status === 401);
check("wrong bundle id is refused", (await call("/api/app/transactions", { method: "POST", token: A.token, body: { signedTransactions: [jws({ ...trialTx, bundleId: "com.other.app" })] } })).status === 400);
check("unknown product is refused", (await call("/api/app/transactions", { method: "POST", token: A.token, body: { signedTransactions: [jws({ ...trialTx, productId: "fit.cgaathletics.annual" })] } })).status === 400);
me = await call("/api/app/me", { token: A.token });
check("after refused attempts: still no membership", me.data.membership.state === "none");

// ---- (d) lifecycle ----
const buy = await call("/api/app/transactions", { method: "POST", origin: CAP, token: A.token, body: { signedTransactions: [jws(trialTx)] } });
check("verified trial purchase → state trial, entitled", buy.status === 200 && buy.data.membership.state === "trial" && buy.data.membership.entitled, JSON.stringify(buy.data));
home = await call("/", { cookie: cookieA });
check("trial: '/' opens the recommended program shell", home.text.includes("program-functional.js"));
check("trial: 'My programs' is offered, since membership includes every program", home.text.includes('href="/programs"'));
const appPicker = await call("/programs", { cookie: cookieA });
check("trial: the program library lists every category with the latest recommendation first",
  appPicker.text.includes("RECOMMENDED FOR YOU") && appPicker.text.includes("Speed, Power &amp; Sport") &&
  appPicker.text.slice(appPicker.text.indexOf("RECOMMENDED FOR YOU") - 200, appPicker.text.indexOf("RECOMMENDED FOR YOU")).includes("p=functional"));
check("trial: journal API open", (await call("/api/journal", { cookie: cookieA })).status === 200);
// log a workout while entitled
const patch = await worker.fetch(new Request(APP + "/api/journal", { method: "PATCH", headers: { Cookie: cookieA, Origin: APP, "Content-Type": "application/json" },
  body: JSON.stringify({ sessions: { "0-0": { finished: new Date().toISOString(), note: "first" } } }) }), env);
check("trial: a workout is logged", patch.status === 200);
me = await call("/api/app/me", { token: A.token });
check("me reports completed workouts (for the review prompt)", me.data.completedWorkouts === 1);

const sub = () => database.prepare("SELECT * FROM apple_subscriptions WHERE original_transaction_id = ?").get(ORIG);
const state = async () => (await call("/api/app/me", { token: A.token })).data.membership;
let t0 = Date.now();
const renewTx = tx({ original: ORIG, token: A.appAccountToken, purchase: clock + 7 * DAY, expires: clock + 37 * DAY, signedDate: t0 + 10 });
const renewal = notification("DID_RENEW", renewTx, { autoRenewStatus: 1 }, { signedDate: t0 + 10 });
const n1 = await call("/api/apple/notifications", { method: "POST", body: renewal });
check("DID_RENEW notification verified and accepted", n1.status === 200 && n1.data.ok);
let ms = await state();
check("renewal → active paid (trial converted)", ms.state === "active" && ms.entitled && sub().paid_periods === 1 && sub().ever_trial === 1);
const dup = await call("/api/apple/notifications", { method: "POST", body: renewal });
check("duplicate notification is processed once", dup.data?.duplicate === true && database.prepare("SELECT COUNT(*) AS n FROM apple_notifications").get().n === 1);
check("forged notification is refused", (await call("/api/apple/notifications", { method: "POST", body: { signedPayload: jws({ notificationType: "REFUND", notificationUUID: randomUUID(), data: {} }, rogue) } })).status === 401);

await call("/api/apple/notifications", { method: "POST", body: notification("DID_CHANGE_RENEWAL_STATUS", renewTx, { autoRenewStatus: 0 }, { subtype: "AUTO_RENEW_DISABLED", signedDate: t0 + 20 }) });
ms = await state();
check("auto-renew off → cancelled with remaining access (still entitled)", ms.state === "cancelled_active" && ms.entitled && ms.autoRenew === false);
// out-of-order: an older notification arrives late and must not roll back
await call("/api/apple/notifications", { method: "POST", body: notification("DID_CHANGE_RENEWAL_STATUS", renewTx, { autoRenewStatus: 1 }, { signedDate: t0 + 15 }) });
check("an older, late notification does not roll the state back", (await state()).state === "cancelled_active");
await call("/api/apple/notifications", { method: "POST", body: notification("DID_CHANGE_RENEWAL_STATUS", renewTx, { autoRenewStatus: 1 }, { subtype: "AUTO_RENEW_ENABLED", signedDate: t0 + 30 }) });
check("auto-renew back on → active", (await state()).state === "active");

// expiry: the paid period ends in the past
const lapsed = tx({ original: ORIG, token: A.appAccountToken, purchase: clock - 40 * DAY, expires: clock - DAY, signedDate: t0 + 40 });
database.prepare("UPDATE apple_subscriptions SET expires_at = ? WHERE original_transaction_id = ?").run(clock - DAY, ORIG); // the period has run out
await call("/api/apple/notifications", { method: "POST", body: notification("DID_FAIL_TO_RENEW", lapsed, { autoRenewStatus: 1, isInBillingRetryPeriod: true }, { signedDate: t0 + 40 }) });
ms = await state();
check("failed payment, no grace → billing retry, not entitled", ms.state === "billing_retry" && !ms.entitled);
check("billing retry: training closed", (await call("/api/journal", { cookie: cookieA })).status === 403);
await call("/api/apple/notifications", { method: "POST", body: notification("DID_FAIL_TO_RENEW", lapsed, { autoRenewStatus: 1, isInBillingRetryPeriod: true, gracePeriodExpiresDate: clock + 6 * DAY }, { subtype: "GRACE_PERIOD", signedDate: t0 + 50 }) });
ms = await state();
check("failed payment inside a grace period → grace, still entitled", ms.state === "grace" && ms.entitled);
await call("/api/apple/notifications", { method: "POST", body: notification("EXPIRED", lapsed, { autoRenewStatus: 0, isInBillingRetryPeriod: false, gracePeriodExpiresDate: null }, { subtype: "BILLING_RETRY", signedDate: t0 + 60 }) });
ms = await state();
check("EXPIRED → expired, not entitled", ms.state === "expired" && !ms.entitled);
home = await call("/", { cookie: cookieA });
check("expired: training closed, inactive page offers restore in the app", home.text.includes("Restore purchases") && !home.text.includes("program-functional.js"));
check("expired: workout history preserved", JSON.parse(database.prepare("SELECT data FROM training_logs WHERE user_id = ?").get(A.account.id + ":functional").data).sessions["0-0"].note === "first");

// resubscribe, then refund and refund reversal
const back = tx({ original: ORIG, token: A.appAccountToken, purchase: clock, expires: clock + 30 * DAY, signedDate: t0 + 70 });
await call("/api/apple/notifications", { method: "POST", body: notification("SUBSCRIBED", back, { autoRenewStatus: 1, isInBillingRetryPeriod: false }, { subtype: "RESUBSCRIBE", signedDate: t0 + 70 }) });
check("resubscribe → active again", (await state()).state === "active");
const refunded = { ...back, revocationDate: Date.now(), revocationReason: 0, signedDate: t0 + 80 };
await call("/api/apple/notifications", { method: "POST", body: notification("REFUND", refunded, { autoRenewStatus: 0 }, { signedDate: t0 + 80 }) });
ms = await state();
check("REFUND → revoked, not entitled", ms.state === "revoked" && !ms.entitled);
check("refunded: training closed", (await call("/api/journal", { cookie: cookieA })).status === 403);
await call("/api/apple/notifications", { method: "POST", body: notification("REFUND_REVERSED", { ...back, signedDate: t0 + 90 }, { autoRenewStatus: 1 }, { signedDate: t0 + 90 }) });
check("REFUND_REVERSED → active again", (await state()).state === "active");

// ---- (f) restore / device change / conflicts ----
const newDevice = await call("/api/app/login", { method: "POST", body: { email: "alex@example.com", password: "strong-pass-1" } });
const restore = await call("/api/app/transactions", { method: "POST", token: newDevice.data.token, body: { signedTransactions: [jws({ ...back, signedDate: t0 + 95 })] } });
check("restore on a new device: no second purchase, still active", restore.status === 200 && restore.data.membership.state === "active" &&
  database.prepare("SELECT COUNT(*) AS n FROM apple_subscriptions").get().n === 1);
const B = (await call("/api/app/register", { method: "POST", body: { email: "bea@example.com", password: "bea-pass-123", name: "Bea" } })).data;
const steal = await call("/api/app/transactions", { method: "POST", token: B.token, body: { signedTransactions: [jws({ ...back, signedDate: t0 + 96 })] } });
check("another account cannot claim this subscription", steal.status === 409 && (await call("/api/app/me", { token: B.token })).data.membership.state === "none");
const tokenless = await call("/api/app/transactions", { method: "POST", token: B.token, body: { signedTransactions: [jws({ ...back, appAccountToken: undefined, signedDate: t0 + 97 })] } });
check("…even with the account token stripped", tokenless.status === 409);
// Sandbox purchase for B (App Review / TestFlight path) works but is not revenue
const sb = await call("/api/app/transactions", { method: "POST", token: B.token, body: { signedTransactions: [jws(tx({ original: "2000000000000999", token: B.appAccountToken, offerType: 1, expires: clock + 7 * DAY, environment: "Sandbox" }))] } });
check("Sandbox purchase (App Review/TestFlight) unlocks the account", sb.data?.membership?.state === "trial");

// ---- (g) handoff, web sign-in ----
const hand = await call("/api/app/handoff", { method: "POST", origin: CAP, token: A.token });
const handUrl = new URL(hand.data.url);
const redeem = await call(handUrl.pathname + handUrl.search);
check("handoff link sets the session cookie and opens training", redeem.status === 303 && redeem.headers.get("Location") === "/" && redeem.headers.get("Set-Cookie").includes(A.token));
check("handoff link is single-use", (await call(handUrl.pathname + handUrl.search)).headers.get("Location").endsWith("/signin"));
const web = await call("/signin", { method: "POST", form: { email: "alex@example.com", password: "strong-pass-1" } });
check("web /signin with app email + password works", web.status === 303 && web.headers.get("Set-Cookie").includes(A.token));
check("web /signin with a wrong password fails", (await call("/signin", { method: "POST", form: { email: "alex@example.com", password: "bad-bad-bad" } })).status === 401);
check("PIN sign-in unchanged", (await call("/signin", { method: "POST", form: { pin: "jason-pin-123" } })).status === 303);

// ---- (h) public pages, support, business ----
for (const path of ["/privacy", "/terms", "/subscription", "/support", "/delete-account"]) {
  const page = await call(path, { host: APEX });
  check(`apex ${path} serves`, page.status === 200 && page.text.includes("CGA ATHLETICS"));
}
const subPage = await call("/subscription", { host: APEX });
check("subscription terms state price, trial and auto-renewal", subPage.text.includes("$7.99") && subPage.text.includes("7-day free trial") && subPage.text.includes("renews automatically"));
check("terms say it is not medical care", (await call("/terms", { host: APEX })).text.includes("not medical care"));
const support = await call("/support", { host: APEX, method: "POST", form: { contact: "alex@example.com", topic: "subscription", message: "How do I restore?" } });
check("support form stores a request", support.status === 303 && database.prepare("SELECT COUNT(*) AS n FROM support_requests").get().n === 1);
check("gateway root still serves; other apex paths still 404", (await call("/", { host: APEX })).status === 200 && (await call("/journal", { host: APEX })).status === 404);
const reviewer = (await call("/api/app/register", { method: "POST", body: { email: "review@cgaathletics.fit", password: "review-pass-1", name: "Review" } })).data;
await call("/api/app/transactions", { method: "POST", token: reviewer.token, body: { signedTransactions: [jws(tx({ original: "2000000000000777", token: reviewer.appAccountToken, expires: clock + 30 * DAY }))] } });
const biz = await call("/control/business", { cookie: JASON });
const metric = label => (biz.text.match(new RegExp(label.replace(/[()]/g, "\\$&") + "</th><td>([^<]*)<")) ?? [])[1];
check("business dashboard: registrations exclude the review/test account", metric("App account registrations") === "3", metric("App account registrations"));
check("business dashboard: 1 active paid, Sandbox excluded", metric("Active paid subscribers") === "1" && biz.text.includes("1 Sandbox subscription"));
check("business dashboard: MRR $7.99 gross / $6.79 net", metric("Monthly recurring revenue (gross)") === "$7.99" && metric("MRR after 15% Apple commission") === "$6.79");
check("business dashboard: trial conversion and first workouts", metric("Trial-to-paid conversion (ended trials)") === "100.0%" && metric("Members with a first finished workout") === "1");
check("business dashboard: support request listed", biz.text.includes("How do I restore?"));
check("business dashboard is Jason-only", (await call("/control/business", { cookie: cookieA })).status === 404);

// ---- (g) deletion ----
check("delete with a wrong password is refused", (await call("/api/app/delete", { method: "POST", token: A.token, body: { password: "wrong-one" } })).status === 401);
const del = await call("/api/app/delete", { method: "POST", token: A.token, body: { password: "strong-pass-1" } });
check("account deletion succeeds and says Apple subscription is not cancelled", del.status === 200 && del.data.deleted && del.data.note.includes("does not cancel"));
check("deletion removes the account, login and training records",
  !database.prepare("SELECT 1 FROM accounts WHERE user_id = ?").get(A.account.id) &&
  !database.prepare("SELECT 1 FROM app_logins WHERE user_id = ?").get(A.account.id) &&
  !database.prepare("SELECT 1 FROM training_logs WHERE user_id LIKE ?").get(A.account.id + "%") &&
  !database.prepare("SELECT 1 FROM onboarding_assessments WHERE user_id = ?").get(A.account.id));
check("deletion keeps the verified subscription row, unlinked", sub() && sub().user_id === null);
check("deleted account can no longer sign in", (await call("/api/app/login", { method: "POST", body: { email: "alex@example.com", password: "strong-pass-1" } })).status === 401);
check("the old token is dead", (await call("/api/app/me", { token: A.token })).status === 401);

const failed = results.filter(r => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} app-membership checks passed`);
process.exit(failed.length ? 1 : 0);

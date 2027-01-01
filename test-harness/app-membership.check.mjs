import {memberFixture} from "./member-context-fixture.mjs";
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
const appFixture = memberFixture((path,init)=>worker.fetch(new Request(APP+path,init),env),APP);
async function accountCall(path, cookie, body) {
  const response = await appFixture.authorized(cookie,path,{method:"POST",headers:{Origin:APP,"Content-Type":"application/json"},body:JSON.stringify(body)},"account");
  const text = await response.text(); let data = null; try { data = JSON.parse(text); } catch { /* html */ }
  return {status:response.status, headers:response.headers, text, data};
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
const ageToken = async () => (await call("/api/app/age-eligibility", { method: "POST", body: { eligible: true } })).data?.token;
const registerWith = async (body, token) => call("/api/app/register", { method: "POST", origin: CAP,
  body: { ...body, ...(token === undefined ? {} : { ageEligibilityToken: token }) } });
const register = async (body, options = {}) => registerWith(body, options.token ?? await ageToken());

// ---- (a) accounts ----
const CAP = "capacitor://localhost";
const pre = await call("/api/app/register", { method: "OPTIONS", origin: CAP });
check("CORS preflight allows the app's capacitor:// origin", pre.status === 204 && pre.headers.get("Access-Control-Allow-Origin") === CAP);
const evil = await call("/api/app/register", { method: "OPTIONS", origin: "https://evil.example" });
check("CORS preflight refuses other origins", evil.status === 403);
// Adult-first entry (Issue #294): the neutral check runs before any
// registration field is accepted, and no account or email is stored without it.
const counts = table => database.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
const under = await call("/api/app/age-eligibility", { method: "POST", body: { eligible: false } });
check("age check: an under-18 answer gets no token and stores nothing", under.status === 200 && under.data?.eligible === false && !under.data?.token && counts("accounts") === 0 && counts("app_logins") === 0);
for (const body of [{}, { eligible: "yes" }, { eligible: null }]) {
  const unknown = await call("/api/app/age-eligibility", { method: "POST", body });
  check(`age check: unknown answer ${JSON.stringify(body.eligible)} is refused with no token`, unknown.status === 400 && unknown.data?.code === "AGE_UNKNOWN" && !unknown.data?.token);
}
const direct = await registerWith({ email: "direct@example.test", password: "strong-pass-1", name: "Direct" });
check("direct registration without eligibility is refused before anything is stored", direct.status === 403 && direct.data?.code === "AGE_ELIGIBILITY_REQUIRED" && counts("accounts") === 0 && counts("app_logins") === 0);
const forged = await registerWith({ email: "forged@example.test", password: "strong-pass-1", name: "Forged" }, "forged.signature");
check("a forged eligibility token is refused", forged.status === 403 && forged.data?.code === "AGE_ELIGIBILITY_REQUIRED" && counts("accounts") === 0);
const aged = async (iat, exp) => {
  const payload = Buffer.from(JSON.stringify({ kind: "age-eligible", iat, exp, n: "test" })).toString("base64url");
  return payload + "." + createHmac("sha256", SECRET).update("age-eligibility:" + payload).digest("base64url");
};
const expired = await registerWith({ email: "expired@example.test", password: "strong-pass-1", name: "Expired" }, await aged(Date.now() - 3600000, Date.now() - 3600000 + 900000));
check("an expired eligibility token is refused (retry needs a fresh check)", expired.status === 403 && expired.data?.code === "AGE_ELIGIBILITY_REQUIRED" && counts("accounts") === 0);
const reg = await register({ email: "Alex@Example.com", password: "strong-pass-1", name: "Alex" });
check("register with a valid eligibility token creates an app account and returns a bearer token", reg.status === 201 && reg.data?.token && /^[0-9a-f-]{36}$/.test(reg.data?.appAccountToken), JSON.stringify(reg.data).slice(0, 120));
check("register response carries CORS for the app", reg.headers.get("Access-Control-Allow-Origin") === CAP);
const A = reg.data;
check("registration records adult eligibility server-side with a timestamp",
  database.prepare("SELECT age_eligible, adult_attested_at FROM accounts WHERE user_id = ?").get(A.account.id).age_eligible === 1 &&
  !!database.prepare("SELECT adult_attested_at FROM accounts WHERE user_id = ?").get(A.account.id).adult_attested_at);
check("duplicate email is refused", (await register({ email: "alex@example.com", password: "another-pass", name: "Al" })).status === 409);
check("short password is refused", (await register({ email: "b@example.com", password: "short", name: "B" })).status === 400);
check("wrong password is refused", (await call("/api/app/login", { method: "POST", body: { email: "alex@example.com", password: "nope-nope" } })).status === 401);
const login = await call("/api/app/login", { method: "POST", body: { email: " ALEX@example.com ", password: "strong-pass-1" } });
check("right password signs in (email case-insensitive) with the same account", login.status === 200 && login.data.token === A.token && login.data.appAccountToken === A.appAccountToken);
check("API without a token is refused", (await call("/api/app/me")).status === 401);
let me = await call("/api/app/me", { token: A.token });
check("new account: membership none, not entitled", me.data?.membership?.state === "none" && me.data.membership.entitled === false);
check("new account reports ageEligible from the server", me.data?.account?.ageEligible === true && me.data?.account?.underage === false);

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
const kid = (await register({ email: "kid@example.com", password: "kid-pass-123", name: "Kid" })).data;
const kidAssess = await call("/api/app/assessment", { method: "POST", token: kid.token, body: { answers: answers({ birthYear: new Date().getFullYear() - 15 }) } });
check("youth restriction preserved: under-18 assessment → hold, no program", kidAssess.data?.underage === true && kidAssess.data.program === null &&
  database.prepare("SELECT underage FROM accounts WHERE user_id = ?").get(kid.account.id).underage === 1);
const kidBuy = await call("/api/app/transactions", { method: "POST", token: kid.token, body: { signedTransactions: [jws(tx({ original: "3000000000000001", token: kid.appAccountToken, offerType: 1, expires: clock + 7 * DAY, environment: "Sandbox" }))] } });
check("age-held account cannot start a membership or record a subscription", kidBuy.status === 403 && kidBuy.data?.code === "AGE_GATE_HOLD" &&
  !database.prepare("SELECT 1 FROM apple_subscriptions WHERE original_transaction_id = ?").get("3000000000000001"));
const kidSupport = await call("/api/app/support", { method: "POST", token: kid.token, body: { contact: "kid@example.com", topic: "account", message: "I need help with my account." } });
check("age-held account keeps support access", kidSupport.status === 200 && kidSupport.data?.ok === true);
const kidShell = await call("/", { cookie: "triphasic_session=" + kid.token });
check("age-held account on the web/PWA gets the adults-only page with a support link",
  kidShell.status === 200 && kidShell.text.includes("Adults only") && kidShell.text.includes("https://cgaathletics.fit/support"));
// A new app member is not screened yet: show the suitable program that is
// available after screening. Pending clearance stays restricted, and the
// recommendation updates once the member clears screening.
const footballAnswers = answers({pathway:"sport", sport:"football", goals:["sport"], experience:"intermediate",
  equipment:"full_gym", daysPerWeek:3, minutes:60, jobTier:1, limitations:["none"]});
const F = (await register({ email:"football@example.test", password:"football-pass-1", name:"Foot" })).data;
// Synthetic fixture: explicit owner-approved test designation (a *.test address is not automatic).
database.prepare("UPDATE accounts SET test_account = 1 WHERE user_id = ?").run(F.account.id);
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
// The web screening endpoint now requires account proof from the served shell.
// Give F a synthetic Sandbox trial to open that shell, then remove the row so
// the later business-dashboard fixtures keep their original counts.
const footballBuy = await call("/api/app/transactions", { method:"POST", token:F.token,
  body:{ signedTransactions:[jws(tx({ original:"2000000000000902", token:F.appAccountToken, offerType:1, expires:clock + 7 * DAY, environment:"Sandbox" }))] } });
check("football member can open the served shell for screening", footballBuy.data?.membership?.entitled === true);
const clearedScreen = await accountCall("/api/screening", footballCookie,
  { birthYear:1990, answers:[false,false,false,false,false,false,false], attested:true });
const footballMe = await call("/api/app/me", { token:F.token });
check("clearing screening updates the app recommendation to Athlete without a new assessment",
  clearedScreen.status === 200 && clearedScreen.data.status === "cleared" && footballMe.data.assessment.program === "athlete" &&
  footballMe.data.assessment.screeningRequired !== true, JSON.stringify(footballMe.data.assessment).slice(0, 160));
database.prepare("DELETE FROM apple_subscriptions WHERE original_transaction_id = ?").run("2000000000000902");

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
const boughtRow = () => JSON.stringify(database.prepare("SELECT * FROM apple_subscriptions WHERE original_transaction_id = ?").all(ORIG).map(({ updated_at, ...row }) => row));
const firstPurchase = boughtRow();
const buyAgain = await Promise.all([1, 2].map(() => call("/api/app/transactions", { method: "POST", origin: CAP, token: A.token, body: { signedTransactions: [jws(trialTx)] } })));
check("the same purchase sent again (twice at once) changes nothing", buyAgain.every(r => r.status === 200 && r.data.membership.state === "trial") &&
  boughtRow() === firstPurchase && database.prepare("SELECT COUNT(*) AS n FROM apple_subscriptions WHERE original_transaction_id = ?").get(ORIG).n === 1);
home = await call("/", { cookie: cookieA });
check("trial: '/' opens the member's home program shell, not a changed recommendation", home.text.includes("program-essentials.js") && !home.text.includes("program-functional.js"));
check("trial: 'My programs' is offered, since membership includes every program", home.text.includes('href="/programs"'));
const appPicker = await call("/programs", { cookie: cookieA });
check("trial: the program library lists every category with the latest recommendation first",
  appPicker.text.includes("RECOMMENDED FOR YOU") && appPicker.text.includes("Speed, Power &amp; Sport") &&
  appPicker.text.slice(appPicker.text.indexOf("RECOMMENDED FOR YOU") - 200, appPicker.text.indexOf("RECOMMENDED FOR YOU")).includes("p=functional"));
const fixture=memberFixture((path,init)=>worker.fetch(new Request(APP+path,init),env),APP);
check("trial: journal API open", (await fixture.journal(cookieA)).status===200);
// log a workout while entitled
const finishBody=JSON.stringify({sessions:{"0-0":{finished:new Date().toISOString(),note:"first"}}});
const patch=await fixture.journal(cookieA,{method:"PATCH",headers:{Origin:APP,"Content-Type":"application/json"},body:finishBody});
check("trial: a workout is logged", patch.status === 200);
const refinish=await Promise.all([1,2].map(()=>fixture.journal(cookieA,{method:"PATCH",headers:{Origin:APP,"Content-Type":"application/json"},body:finishBody})));
const storedLog=await (await fixture.journal(cookieA)).json();
check("finishing the same workout again (twice at once) stores one finish", refinish.every(r=>r.status===200||r.status===409) &&
  Object.keys(storedLog.sessions).length===1 && storedLog.sessions["0-0"].finished===JSON.parse(finishBody).sessions["0-0"].finished && storedLog.sessions["0-0"].note==="first",
  refinish.map(r=>r.status).join());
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
// the periods have run out: rewind the stored transactions (Issue #311 keeps
// one row per period) and the summary row the old checks read
database.prepare("UPDATE apple_transactions SET expires_at = ? WHERE original_transaction_id = ?").run(clock - DAY, ORIG);
database.prepare("UPDATE apple_subscriptions SET expires_at = ? WHERE original_transaction_id = ?").run(clock - DAY, ORIG);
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
check("expired: workout history preserved", JSON.parse(database.prepare("SELECT data FROM training_logs WHERE user_id = ?").get(A.account.id).data).sessions["0-0"].note === "first");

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
const B = (await register({ email: "bea@example.com", password: "bea-pass-123", name: "Bea" })).data;
const steal = await call("/api/app/transactions", { method: "POST", token: B.token, body: { signedTransactions: [jws({ ...back, signedDate: t0 + 96 })] } });
check("another account cannot claim this subscription", steal.status === 409 && (await call("/api/app/me", { token: B.token })).data.membership.state === "none");
const tokenless = await call("/api/app/transactions", { method: "POST", token: B.token, body: { signedTransactions: [jws({ ...back, appAccountToken: undefined, signedDate: t0 + 97 })] } });
check("…even with the account token stripped", tokenless.status === 409);
// Issue #311 owner policy: a Sandbox purchase unlocks designated test / App
// Review accounts only (test_account = 1). An ordinary production account is
// refused, the verified record is kept unlinked and grants no access.
const sb = await call("/api/app/transactions", { method: "POST", token: B.token, body: { signedTransactions: [jws(tx({ original: "2000000000000999", token: B.appAccountToken, offerType: 1, expires: clock + 7 * DAY, environment: "Sandbox" }))] } });
check("Sandbox purchase for an ordinary production account is refused and grants no access",
  sb.status === 403 && sb.data?.code === "SANDBOX_NOT_ALLOWED" && (await call("/api/app/me", { token: B.token })).data.membership.state === "none");
const sbRow = database.prepare("SELECT environment, user_id FROM apple_subscriptions WHERE original_transaction_id = ?").get("2000000000000999");
check("refused Sandbox transaction is recorded unlinked for audit and excluded from revenue",
  sbRow && sbRow.environment === "Sandbox" && sbRow.user_id === null);
const sandboxTester = (await register({ email: "sandbox-tester@cgaathletics.fit", password: "sandbox-pass-1", name: "Sandbox Tester" })).data;
// Issue #311: an @cgaathletics.fit address is not a test marker. The owner
// designates each test or App Review account by hand.
check("an @cgaathletics.fit signup is not marked as a test account",
  database.prepare("SELECT test_account FROM accounts WHERE user_id = ?").get(sandboxTester.account.id).test_account === 0);
database.prepare("UPDATE accounts SET test_account = 1 WHERE user_id = ?").run(sandboxTester.account.id);
const sbTest = await call("/api/app/transactions", { method: "POST", token: sandboxTester.token, body: { signedTransactions: [jws(tx({ original: "2000000000000998", token: sandboxTester.appAccountToken, offerType: 1, expires: clock + 7 * DAY, environment: "Sandbox" }))] } });
check("Sandbox purchase unlocks a designated test/App Review account",
  sbTest.status === 200 && sbTest.data?.membership?.state === "trial" && sbTest.data.membership.entitled === true);

// Legacy account created before eligibility existed: no retroactive
// attestation, new purchase refused until an explicit prospective check,
// existing verified purchase restore still works.
const L = (await register({ email: "legacy@example.test", password: "legacy-pass-1", name: "Legacy" })).data;
database.prepare("UPDATE accounts SET age_eligible = 0, adult_attested_at = NULL WHERE user_id = ?").run(L.account.id);
const legacyMe = await call("/api/app/me", { token: L.token });
check("legacy account: no retroactive attestation is invented", legacyMe.data?.account?.ageEligible === false &&
  database.prepare("SELECT age_eligible, adult_attested_at FROM accounts WHERE user_id = ?").get(L.account.id).age_eligible === 0);
const legacyNew = await call("/api/app/transactions", { method: "POST", token: L.token, body: { signedTransactions: [jws(tx({ original: "2000000000000800", token: L.appAccountToken, offerType: 1, expires: clock + 7 * DAY }))] } });
check("legacy account: a new purchase or trial is refused until eligibility is confirmed", legacyNew.status === 403 && legacyNew.data?.code === "AGE_ELIGIBILITY_REQUIRED" &&
  !database.prepare("SELECT 1 FROM apple_subscriptions WHERE original_transaction_id = ?").get("2000000000000800"));
const legacyConfirm = await call("/api/app/age-eligibility", { method: "POST", token: L.token, body: { eligible: true } });
check("legacy account: signed-in confirmation records eligibility at a current timestamp", legacyConfirm.status === 200 && legacyConfirm.data?.recorded === true &&
  database.prepare("SELECT age_eligible, adult_attested_at FROM accounts WHERE user_id = ?").get(L.account.id).age_eligible === 1 &&
  Date.now() - Date.parse(database.prepare("SELECT adult_attested_at FROM accounts WHERE user_id = ?").get(L.account.id).adult_attested_at) < 60000);
const legacyBuy = await call("/api/app/transactions", { method: "POST", token: L.token, body: { signedTransactions: [jws(tx({ original: "2000000000000800", token: L.appAccountToken, offerType: 1, expires: clock + 7 * DAY }))] } });
check("legacy account: purchase succeeds after the eligibility confirmation", legacyBuy.status === 200 && legacyBuy.data?.membership?.state === "trial");
database.prepare("UPDATE accounts SET age_eligible = 0, adult_attested_at = NULL WHERE user_id = ?").run(L.account.id);
const legacyRestore = await call("/api/app/transactions", { method: "POST", token: L.token, body: { signedTransactions: [jws(tx({ original: "2000000000000800", token: L.appAccountToken, offerType: 1, expires: clock + 8 * DAY, signedDate: Date.now() + 10 }))] } });
check("legacy subscriber: restoring an existing verified purchase still works", legacyRestore.status === 200 && legacyRestore.data?.membership?.entitled === true);
const legacyRestoreNew = await call("/api/app/transactions", { method: "POST", token: L.token, body: { signedTransactions: [jws(tx({ original: "2000000000000801", token: L.appAccountToken, expires: clock + 30 * DAY }))] } });
check("legacy subscriber: a different new subscription is still refused", legacyRestoreNew.status === 403 && legacyRestoreNew.data?.code === "AGE_ELIGIBILITY_REQUIRED");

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
check("support form stores a request", support.status === 303 && database.prepare("SELECT COUNT(*) AS n FROM support_requests WHERE contact = ?").get("alex@example.com").n === 1);
const supportForm = message => call("/support", { host: APEX, method: "POST", form: { contact: "alex@example.com", topic: "subscription", message } });
const supportAgain = await Promise.all([1, 2].map(() => supportForm("How do I restore?")));
check("the same support request sent again is stored once and still confirmed", supportAgain.every(r => r.status === 303) && database.prepare("SELECT COUNT(*) AS n FROM support_requests WHERE contact = ?").get("alex@example.com").n === 1);
await supportForm("A different question");
check("a different support request is still stored", database.prepare("SELECT COUNT(*) AS n FROM support_requests WHERE contact = ?").get("alex@example.com").n === 2);
check("gateway root still serves; other apex paths still 404", (await call("/", { host: APEX })).status === 200 && (await call("/journal", { host: APEX })).status === 404);
const reviewer = (await register({ email: "review@cgaathletics.fit", password: "review-pass-1", name: "Review" })).data;
check("an @cgaathletics.fit reviewer signup is not marked as a test account",
  database.prepare("SELECT test_account FROM accounts WHERE user_id = ?").get(reviewer.account.id).test_account === 0);
database.prepare("UPDATE accounts SET test_account = 1 WHERE user_id = ?").run(reviewer.account.id);
await call("/api/app/transactions", { method: "POST", token: reviewer.token, body: { signedTransactions: [jws(tx({ original: "2000000000000777", token: reviewer.appAccountToken, expires: clock + 30 * DAY }))] } });
const biz = await call("/control/business", { cookie: JASON });
const metric = label => (biz.text.match(new RegExp(label.replace(/[()]/g, "\\$&") + "</th><td>([^<]*)<")) ?? [])[1];
check("business dashboard: registrations exclude the review/test accounts", metric("App account registrations") === "4", metric("App account registrations"));
check("business dashboard: 1 active paid, Sandbox excluded", metric("Active paid subscribers") === "1" && biz.text.includes("2 Sandbox subscriptions"));
check("business dashboard: MRR $7.99 gross / $6.79 net", metric("Monthly recurring revenue (gross)") === "$7.99" && metric("MRR after 15% Apple commission") === "$6.79");
check("business dashboard: trial conversion and first workouts", metric("Trial-to-paid conversion (ended trials)") === "100.0%" && metric("Members with a first finished workout") === "1");
check("business dashboard: support request listed", biz.text.includes("How do I restore?"));
check("business dashboard is Jason-only", (await call("/control/business", { cookie: cookieA })).status === 404);

// ---- N1: reads, refreshes and screening never move the home program or its log ----
// The home program owns the bare account journal id. A changed recommendation
// must be surfaced only; the member confirms any switch in "My programs".
const accountProgram = id => database.prepare("SELECT program, birth_year, screen_status, coach_cleared, underage FROM accounts WHERE user_id = ?").get(id);
const journalRows = id => JSON.stringify(database.prepare("SELECT user_id, data FROM training_logs WHERE user_id = ? OR (user_id >= ? AND user_id < ?) ORDER BY user_id").all(id, id + ":", id + ";"));
const onboardingRows = id => JSON.stringify(database.prepare("SELECT answers, program, result FROM onboarding_assessments WHERE user_id = ?").get(id));
const n1Snapshot = id => [JSON.stringify(accountProgram(id)), onboardingRows(id), journalRows(id)].join("|");
const homeProgramAndLogs = id => JSON.stringify({ program:database.prepare("SELECT program FROM accounts WHERE user_id = ?").get(id)?.program, logs:journalRows(id) });
let n1Tx = 2000000000000800;
async function n1AppMember(email, name) {
  const reg = await register({ email, password:"n1-pass-123", name });
  const data = reg.data;
  // Synthetic fixture: explicit test designation so its Sandbox trial is accepted.
  database.prepare("UPDATE accounts SET test_account = 1 WHERE user_id = ?").run(data.account.id);
  const bought = await call("/api/app/transactions", { method:"POST", token:data.token,
    body:{ signedTransactions:[jws(tx({ original:String(++n1Tx), token:data.appAccountToken, offerType:1, expires:clock + 7 * DAY, environment:"Sandbox" }))] } });
  return reg.status === 201 && bought.data?.membership?.entitled ? data : null;
}
// Case 1: existing age-50 member, passed screening, home Tempered with one
// logged workout. Only opens the app (GET /api/app/me).
const C1 = await n1AppMember("n1-case1@example.test", "N1 Case One");
const c1Answers = { birthYear:new Date().getFullYear() - 50, pathway:"strength", sport:"none", experience:"advanced",
  goals:["strength"], jobTier:1, equipment:"full_gym", daysPerWeek:4, minutes:60, limitations:["none"] };
if (C1) {
  database.prepare("UPDATE accounts SET program = 'conjugate', birth_year = ?, screen_status = 'cleared', coach_cleared = 0, all_access = 1 WHERE user_id = ?")
    .run(c1Answers.birthYear, C1.account.id);
  database.prepare("INSERT INTO onboarding_assessments (user_id, answers, program, result, created_at) VALUES (?, ?, 'conjugate', ?, ?)")
    .run(C1.account.id, JSON.stringify(c1Answers), JSON.stringify({ program:"conjugate" }), new Date().toISOString());
  database.prepare("INSERT INTO training_logs (user_id, data) VALUES (?, ?)")
    .run(C1.account.id, JSON.stringify({ sessions:{ "0-0":{ finished:new Date().toISOString(), note:"Tempered only" } }, conditioning:{} }));
  for (const program of ["rpe","athlete","furnace","conjugate","functional","essentials","alloy","ignition","cobalt","tut"])
    database.prepare("INSERT OR IGNORE INTO entitlements (user_id, program, granted_at) VALUES (?, ?, ?)").run(C1.account.id, program, new Date().toISOString());
}
const c1Before = C1 ? n1Snapshot(C1.account.id) : "";
const c1Me = C1 ? await call("/api/app/me", { token:C1.token }) : { status:0, data:null };
check("N1 case 1: opening the app keeps home Tempered and its full log byte-identical",
  !!C1 && c1Me.status === 200 && c1Me.data.homeProgram === "conjugate" && c1Me.data.recommendedProgram === "rpe" &&
  c1Me.data.assessment?.program === "rpe" && accountProgram(C1.account.id)?.program === "conjugate" &&
  n1Snapshot(C1.account.id) === c1Before);
const c1Home = C1 ? await call("/", { cookie:"triphasic_session=" + C1.token }) : { text:"" };
check("N1 case 1: the app opens the home Tempered shell, not the changed recommendation",
  !!C1 && c1Home.text.includes("program-conjugate.js") && !c1Home.text.includes("program-rpe.js"));
// Cases 2 and 3: new member with home Tempered logs a workout, screening needs
// clearance, member explicitly switches to Foundry and logs there, then clears.
const C2 = await n1AppMember("n1-case2@example.test", "N1 Case Two");
const c2Answers = answers({ birthYear:new Date().getFullYear() - 30, pathway:"strength", sport:"none",
  experience:"advanced", goals:["strength"], equipment:"full_gym", daysPerWeek:4, minutes:60, limitations:["none"] });
const c2Cookie = C2 ? "triphasic_session=" + C2.token : "";
const c2Assess = C2 ? await call("/api/app/assessment", { method:"POST", token:C2.token, body:{ answers:c2Answers } }) : { data:null };
const c2Patch = C2 ? await appFixture.journal(c2Cookie, { method:"PATCH", headers:{ Origin:APP, "Content-Type":"application/json" },
  body:JSON.stringify({ sessions:{ "0-0":{ finished:new Date().toISOString(), note:"Tempered only" } } }) }) : { status:0 };
check("N1 setup: new member's first assessment sets home Tempered and logs a Tempered workout",
  !!C2 && c2Assess.data?.program === "conjugate" && accountProgram(C2.account.id)?.program === "conjugate" && c2Patch.status === 200);
const c2PendingBefore = C2 ? homeProgramAndLogs(C2.account.id) : "";
const c2Pending = C2 ? await accountCall("/api/screening", c2Cookie,
  { birthYear:c2Answers.birthYear, answers:[true,false,false,false,false,false,false], attested:true }) : { data:null };
const c2PendingMe = C2 ? await call("/api/app/me", { token:C2.token }) : { data:null };
check("N1 case 2: pending clearance changes only the recommendation; home Tempered log stays identical",
  !!C2 && c2Pending.data?.status === "pending_clearance" && accountProgram(C2.account.id)?.program === "conjugate" &&
  database.prepare("SELECT program FROM onboarding_assessments WHERE user_id = ?").get(C2.account.id).program === "essentials" &&
  c2PendingMe.data?.homeProgram === "conjugate" && c2PendingMe.data?.recommendedProgram === "essentials" &&
  homeProgramAndLogs(C2.account.id) === c2PendingBefore);
const c2PendingHome = C2 ? await call("/", { cookie:c2Cookie }) : { text:"" };
check("N1 case 2: pending clearance still opens home Tempered under existing effort caps",
  !!C2 && c2PendingHome.text.includes("program-conjugate.js") && !c2PendingHome.text.includes("program-essentials.js"));
const c2Choose = C2 ? await appFixture.select(c2Cookie, "essentials") : { headers:new Headers(), status:0 };
const c2ProgramCookie = c2Choose.headers.getSetCookie().map(value => value.split(";")[0]).find(value => value.startsWith("triphasic_program=essentials.")) ??
  (c2Choose.headers.get("Set-Cookie") ?? "").split(";")[0];
const c2FoundryCookie = c2ProgramCookie.startsWith("triphasic_program=essentials.") ? c2Cookie + "; " + c2ProgramCookie : "";
const c2FoundryPatch = C2 && c2FoundryCookie ? await appFixture.journal(c2FoundryCookie, { method:"PATCH", headers:{ Origin:APP, "Content-Type":"application/json" },
  body:JSON.stringify({ sessions:{ "0-0":{ finished:new Date().toISOString(), note:"Foundry only" } } }) }) : { status:0 };
const c2ClearBefore = C2 ? homeProgramAndLogs(C2.account.id) : "";
const c2Cleared = C2 ? await accountCall("/api/screening", c2Cookie,
  { birthYear:c2Answers.birthYear, answers:[false,false,false,false,false,false,false], attested:true }) : { data:null };
const c2AfterClear = C2 ? n1Snapshot(C2.account.id) : "";
const c2ClearedMe = C2 ? await call("/api/app/me", { token:C2.token }) : { data:null };
let c2Bare = {}, c2Foundry = {};
if (C2) {
  try { c2Bare = JSON.parse(database.prepare("SELECT data FROM training_logs WHERE user_id = ?").get(C2.account.id).data); } catch {}
  try { c2Foundry = JSON.parse(database.prepare("SELECT data FROM training_logs WHERE user_id = ?").get(C2.account.id + ":essentials").data); } catch {}
}
check("N1 case 3: explicit switch is signed, home stays Tempered, and clearance keeps both logs separate",
  !!C2 && c2Choose.status === 303 && accountProgram(C2.account.id)?.program === "conjugate" &&
  database.prepare("SELECT program FROM onboarding_assessments WHERE user_id = ?").get(C2.account.id).program === "conjugate" &&
  c2Cleared.data?.status === "cleared" && c2FoundryPatch.status === 200 &&
  c2Bare.sessions?.["0-0"]?.note === "Tempered only" && c2Foundry.sessions?.["0-0"]?.note === "Foundry only" &&
  !JSON.stringify(c2Bare).includes("Foundry") && !JSON.stringify(c2Foundry).includes("Tempered") &&
  homeProgramAndLogs(C2.account.id) === c2ClearBefore && n1Snapshot(C2.account.id) === c2AfterClear &&
  c2ClearedMe.data?.homeProgram === "conjugate" &&
  c2ClearedMe.data?.recommendedProgram === "conjugate" && c2ClearedMe.data?.assessment?.program === "conjugate");
// Ambiguous old records (bare journal with no home program) are never
// re-labelled by a new assessment.
const C3 = await n1AppMember("n1-ambiguous@example.test", "N1 Ambiguous");
const c3Log = JSON.stringify({ sessions:{ "0-0":{ finished:new Date().toISOString(), note:"Ambiguous old record" } }, conditioning:{} });
if (C3) database.prepare("INSERT INTO training_logs (user_id, data) VALUES (?, ?)").run(C3.account.id, c3Log);
const c3Assess = C3 ? await call("/api/app/assessment", { method:"POST", token:C3.token, body:{ answers:c2Answers } }) : { data:null };
check("N1 ambiguous records: an assessment never assigns a home program over an existing bare journal",
  !!C3 && c3Assess.data?.program === "conjugate" && accountProgram(C3.account.id)?.program === "" &&
  database.prepare("SELECT data FROM training_logs WHERE user_id = ?").get(C3.account.id).data === c3Log);
const c3SnapBefore = C3 ? n1Snapshot(C3.account.id) : "";
const c3Me = C3 ? await call("/api/app/me", { token:C3.token }) : { data:null };
check("N1 ambiguous records: opening the app leaves the bare journal and unset home untouched",
  !!C3 && c3Me.status === 200 && accountProgram(C3.account.id)?.program === "" && n1Snapshot(C3.account.id) === c3SnapBefore &&
  database.prepare("SELECT data FROM training_logs WHERE user_id = ?").get(C3.account.id).data === c3Log);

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
// An age-held account keeps every self-service right: support and deletion.
const heldAccount = (await register({ email: "held-minor@example.test", password: "held-pass-123", name: "Held" })).data;
await call("/api/app/assessment", { method: "POST", token: heldAccount.token, body: { answers: answers({ birthYear: new Date().getFullYear() - 15 }) } });
const heldSupport = await call("/api/app/support", { method: "POST", token: heldAccount.token, body: { contact: "held-minor@example.test", topic: "privacy", message: "Please help me delete my account." } });
const heldDelete = await call("/api/app/delete", { method: "POST", token: heldAccount.token, body: { password: "held-pass-123" } });
check("age-held account can still contact support and delete itself", heldSupport.status === 200 && heldDelete.status === 200 && heldDelete.data?.deleted === true &&
  !database.prepare("SELECT 1 FROM accounts WHERE user_id = ?").get(heldAccount.account.id) &&
  !database.prepare("SELECT 1 FROM app_logins WHERE user_id = ?").get(heldAccount.account.id) &&
  database.prepare("SELECT underage FROM accounts WHERE user_id = ?").get(kid.account.id).underage === 1);

// A signed-in "under 18" answer applies the existing #264 hold and clears
// any earlier adult attestation so a trial cannot be started.
const signedNo = (await register({ email: "signed-no@example.test", password: "strong-pass-1", name: "No" })).data;
const signedNoAnswer = await call("/api/app/age-eligibility", { method: "POST", token: signedNo.token, body: { eligible: false } });
const signedNoRow = database.prepare("SELECT underage, age_eligible, adult_attested_at FROM accounts WHERE user_id = ?").get(signedNo.account.id);
check("signed-in under-18 answer applies the age-gate hold and clears the attestation",
  signedNoAnswer.status === 200 && signedNoAnswer.data?.eligible === false && signedNoAnswer.data?.adultsOnly === true &&
  signedNoRow.underage === 1 && signedNoRow.age_eligible === 0 && signedNoRow.adult_attested_at === null);
const signedNoBuy = await call("/api/app/transactions", { method: "POST", token: signedNo.token,
  body: { signedTransactions: [jws(tx({ original: "SIGNED-NO-1", token: signedNo.appAccountToken, offerType: 1 }))] } });
check("signed-in under-18 hold blocks a new membership", signedNoBuy.status === 403 && signedNoBuy.data?.code === "AGE_GATE_HOLD");
const signedNoSupport = await call("/api/app/support", { method: "POST", token: signedNo.token,
  body: { contact: "signed-no@example.test", topic: "account", message: "Please help with my account." } });
check("signed-in under-18 hold keeps support access", signedNoSupport.status === 200 && signedNoSupport.data?.ok === true);

// A purchase notification that arrives while eligibility is unknown stays
// unlinked until the member confirms; the app's retry then links it.
const notifyReg = (await register({ email: "notify-first@example.test", password: "strong-pass-1", name: "Notify" })).data;
database.prepare("UPDATE accounts SET age_eligible = 0, adult_attested_at = NULL WHERE user_id = ?").run(notifyReg.account.id);
const notifyRaw = tx({ original: "NOTIFY-FIRST-1", token: notifyReg.appAccountToken, offerType: 1, signedDate: Date.now() });
const notifyRes = await call("/api/apple/notifications", { method: "POST",
  body: notification("SUBSCRIBED", notifyRaw, { autoRenewStatus: 1 }, { signedDate: notifyRaw.signedDate }) });
const unlinkedSub = database.prepare("SELECT * FROM apple_subscriptions WHERE original_transaction_id = ?").get("NOTIFY-FIRST-1");
const notifyMe = await call("/api/app/me", { token: notifyReg.token });
check("notification-first purchase with unknown eligibility is stored unlinked and grants no access",
  notifyRes.status === 200 && notifyRes.data?.ok === true && unlinkedSub && unlinkedSub.user_id === null &&
  notifyMe.data?.membership?.state === "none" && notifyMe.data?.membership?.entitled === false &&
  database.prepare("SELECT age_eligible FROM accounts WHERE user_id = ?").get(notifyReg.account.id).age_eligible === 0);
const notifyConfirm = await call("/api/app/age-eligibility", { method: "POST", token: notifyReg.token, body: { eligible: true } });
check("signed-in confirmation records eligibility after an unlinked notification",
  notifyConfirm.status === 200 && notifyConfirm.data?.recorded === true &&
  database.prepare("SELECT age_eligible, adult_attested_at FROM accounts WHERE user_id = ?").get(notifyReg.account.id).age_eligible === 1 &&
  !!database.prepare("SELECT adult_attested_at FROM accounts WHERE user_id = ?").get(notifyReg.account.id).adult_attested_at);
const notifyLink = await call("/api/app/transactions", { method: "POST", token: notifyReg.token,
  body: { signedTransactions: [jws(notifyRaw)] } });
const linkedSub = database.prepare("SELECT * FROM apple_subscriptions WHERE original_transaction_id = ?").get("NOTIFY-FIRST-1");
check("after confirmation the app links the pending purchase and grants the trial",
  notifyLink.status === 200 && linkedSub.user_id === notifyReg.account.id &&
  notifyLink.data?.membership?.state === "trial" && notifyLink.data?.membership?.entitled === true);
// An already-owned subscription keeps receiving updates even if eligibility is unknown.
database.prepare("UPDATE accounts SET age_eligible = 0, adult_attested_at = NULL WHERE user_id = ?").run(notifyReg.account.id);
const notifyRenew = tx({ original: "NOTIFY-FIRST-1", token: notifyReg.appAccountToken, offerType: 1,
  expires: clock + 60 * DAY, signedDate: notifyRaw.signedDate + 1000 });
const renewRes = await call("/api/apple/notifications", { method: "POST",
  body: notification("DID_RENEW", notifyRenew, { autoRenewStatus: 1 }, { signedDate: notifyRenew.signedDate }) });
const renewedSub = database.prepare("SELECT * FROM apple_subscriptions WHERE original_transaction_id = ?").get("NOTIFY-FIRST-1");
check("an already-owned subscription keeps updating when eligibility is unknown",
  renewRes.status === 200 && renewedSub.user_id === notifyReg.account.id && renewedSub.expires_at === clock + 60 * DAY);

const failed = results.filter(r => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} app-membership checks passed`);
process.exit(failed.length ? 1 : 0);

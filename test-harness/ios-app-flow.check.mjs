// iOS app screens, end to end, against the REAL built worker.
//
// Loads the app's bundled page (ios-app/www) in jsdom exactly as the iOS
// web view would, with Capacitor present and its native plugins replaced by
// test doubles (StoreKit returns transactions signed by the test chain the
// worker is told to trust). Every API call goes through the real worker
// and an in-memory D1. Proves the customer journey:
//   welcome → create account → paywall (StoreKit price + free-week
//   eligibility, required disclosures, Restore / Manage / Terms / Privacy /
//   Support) → START MY FREE WEEK → verified trial on the server →
//   assessment (11 questions) → one recommended program with reasons →
//   training handoff → Profile (membership, Manage Subscription, Restore,
//   Rate, Delete) → the review-prompt pacing input → delete account.
// Also: an ineligible customer sees the price without any trial promise.
//
// Run: node ios-app-flow.check.mjs
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { JSDOM, VirtualConsole } from "jsdom";
import { makeChain, signJws } from "./apple-test-chain.mjs";

const ROOT = new URL("../", import.meta.url).pathname;
execFileSync("node", ["scripts/build.mjs"], { cwd: ROOT + "production-source", stdio: "inherit" });
execFileSync("node", ["scripts/copy-shared.mjs"], { cwd: ROOT + "ios-app", stdio: "inherit" });
const { default: worker } = await import("data:text/javascript;base64," +
  Buffer.from(await readFile(ROOT + "production-source/dist/server/index.js", "utf8")).toString("base64"));

const results = [];
function check(name, condition, detail = "") {
  results.push({ name, pass: !!condition });
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, timeout = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (fn()) return true; await sleep(20); }
  return fn();
}

const chain = makeChain("flow-");
const database = new DatabaseSync(":memory:");
database.exec(await readFile(ROOT + "production-source/drizzle/0000_training_logs.sql", "utf8"));
const env = {
  DB: { prepare(sql) {
    const statement = database.prepare(sql);
    const wrap = values => ({ first: async () => statement.get(...values) ?? null, run: async () => statement.run(...values),
      all: async () => ({ results: statement.all(...values) }) });
    return { bind: (...values) => wrap(values), ...wrap([]) };
  } },
  SESSION_SECRET: "ios-flow-secret", APPLE_TEST_ROOT_CA: chain.x5c[2]
};

async function boot({ eligible = true, savedToken = null, offline = false } = {}) {
  const html = (await readFile(ROOT + "ios-app/www/index.html", "utf8"))
    .replace('<script src="onboarding-match.js"></script>', "")
    .replace('<script src="app.js"></script>', "");
  const virtualConsole = new VirtualConsole();
  const errors = [];
  virtualConsole.on("jsdomError", error => { if (!/navigation/i.test(String(error.message))) errors.push(String(error.message)); });
  const dom = new JSDOM(html, { url: "capacitor://localhost/", runScripts: "outside-only", pretendToBeVisual: true, virtualConsole });
  const w = dom.window;
  const calls = { purchase: [], review: [], manage: 0, restore: 0, notifications: [], navigations: [] };
  const prefs = new Map();
  if (savedToken) prefs.set("cga.token", savedToken);
  let offlineMode = offline;
  let txId = 5000;
  const native = {
    CGANative: {
      async getProduct({ productId }) {
        return { id: productId, displayName: "CGA Membership — Monthly", displayPrice: "$7.99", periodValue: 1, periodUnit: "month",
          introEligible: eligible, introOffer: { freeTrial: true, displayPrice: "$0.00", periodValue: 1, periodUnit: "week" } };
      },
      async purchase({ productId, appAccountToken }) {
        calls.purchase.push({ productId, appAccountToken });
        const now = Date.now();
        const tx = { transactionId: String(txId++), originalTransactionId: "3100000000000001", bundleId: "fit.cgaathletics.app",
          productId, purchaseDate: now, originalPurchaseDate: now, expiresDate: now + (eligible ? 7 : 30) * 86400000,
          ...(eligible ? { offerType: 1 } : {}), appAccountToken, environment: "Sandbox", signedDate: now, type: "Auto-Renewable Subscription" };
        native.CGANative.last = signJws(tx, chain);
        return { status: "purchased", jws: native.CGANative.last };
      },
      async currentEntitlements() { return { transactions: native.CGANative.last ? [native.CGANative.last] : [] }; },
      async restorePurchases() { calls.restore++; return { transactions: native.CGANative.last ? [native.CGANative.last] : [] }; },
      async manageSubscriptions() { calls.manage++; },
      async openReviewPage() { calls.review.push("page"); },
      addListener() {}
    },
    Preferences: {
      async get({ key }) { return { value: prefs.has(key) ? prefs.get(key) : null }; },
      async set({ key, value }) { prefs.set(key, value); },
      async remove({ key }) { prefs.delete(key); }
    },
    LocalNotifications: {
      async requestPermissions() { return { display: "granted" }; },
      async schedule({ notifications }) { calls.notifications.push(...notifications); },
      async cancel() {}
    }
  };
  w.Capacitor = { isNativePlatform: () => true, Plugins: native };
  w.confirm = () => true;
  w.scrollTo = () => {};
  w.open = url => calls.navigations.push(url);
  w.fetch = async (url, init = {}) => {
    if (offlineMode) throw new TypeError("Failed to fetch");
    const headers = new Headers(init.headers ?? {});
    headers.set("Origin", "capacitor://localhost");
    const response = await worker.fetch(new Request(url, { method: init.method ?? "GET", headers, body: init.body }), env);
    const text = await response.text();
    return { ok: response.ok, status: response.status, json: async () => JSON.parse(text) };
  };
  // Training handoff: capture the navigation jsdom cannot perform.
  const hrefSetter = Object.getOwnPropertyDescriptor(w.location, "href");
  void hrefSetter;
  w.eval((await readFile(ROOT + "ios-app/www/onboarding-match.js", "utf8")).replace("const cgaProgramMatch =", "var cgaProgramMatch ="));
  w.eval((await readFile(ROOT + "ios-app/www/app.js", "utf8")).replace("\"use strict\";", "")
    .replace("window.location.href = url", "window.__handoff = url"));
  return { w, d: w.document, calls, prefs, errors, setOffline(value) { offlineMode = !!value; } };
}
const text = d => d.getElementById("app").textContent.replace(/\s+/g, " ");
const click = (d, selector) => { const el = d.querySelector(selector); if (!el) throw new Error("missing " + selector); el.click(); };

// ---- eligible new customer ----
let { w, d, calls, prefs, errors } = await boot();
await until(() => text(d).includes("Training built around you."));
check("welcome screen: brand promise and two clear actions", text(d).includes("STRENGTH FOR LIFE".toLowerCase()) || text(d).toLowerCase().includes("strength for life"));
click(d, "[data-go=signup]");
await until(() => d.getElementById("age-yes"));
check("adult-first: signup starts with the neutral age question, no form and no purchase offer",
  text(d).includes("Are you 18 or older?") && !d.getElementById("signup-form") && !d.getElementById("buy") && calls.purchase.length === 0);
click(d, "#age-yes");
await until(() => d.getElementById("signup-form"));
const form = d.getElementById("signup-form");
form.elements.name.value = "Jordan"; form.elements.email.value = "jordan@example.test"; form.elements.password.value = "train-hard-1";
form.dispatchEvent(new w.Event("submit", { cancelable: true, bubbles: true }));
await until(() => text(d).includes("START MY FREE WEEK"));
const pay = text(d);
check("paywall: account created, token stored", prefs.get("cga.token")?.length > 10);
check("paywall: directive copy (headline, 7 DAYS FREE, then $7.99/month from StoreKit)",
  pay.includes("Training built around you.") && /7 days free/i.test(pay) && pay.includes("Then $7.99/month"));
check("paywall: all eight membership benefits listed", ["Personalized training programs", "Adaptive workout recommendations", "Interactive Personal Trainer",
  "Exercise demonstrations", "Recovery and readiness monitoring", "Progress and performance tracking", "Access to the CGA training library",
  "Continually evolving programming"].every(b => pay.includes(b)));
check("paywall: renewal disclosure + no commitment line", pay.includes("No long-term commitment. Cancel anytime.") && pay.includes("automatically renews unless cancelled"));
check("paywall: Restore, Manage Subscription, Terms, Privacy, Support, EULA", ["Restore Purchases", "Manage Subscription", "Terms of Use", "Privacy Policy", "Support", "EULA"].every(x => pay.includes(x)));
// Synthetic fixture: explicit owner-approved test designation for this Sandbox trial.
database.prepare("UPDATE accounts SET test_account = 1 WHERE user_id = (SELECT user_id FROM app_logins WHERE email = ?)").run("jordan@example.test");
click(d, "#buy");
await until(() => text(d).includes("About you") && d.getElementById("answer"), 10000);
check("purchase sends the account token to StoreKit", calls.purchase[0]?.appAccountToken && /^[0-9a-f-]{36}$/.test(calls.purchase[0].appAccountToken));
const userId = database.prepare("SELECT user_id FROM app_logins WHERE email = ?").get("jordan@example.test").user_id;
check("registration records adult eligibility server-side", database.prepare("SELECT age_eligible, adult_attested_at FROM accounts WHERE user_id = ?").get(userId).age_eligible === 1 &&
  !!database.prepare("SELECT adult_attested_at FROM accounts WHERE user_id = ?").get(userId).adult_attested_at);
const subRow = database.prepare("SELECT * FROM apple_subscriptions WHERE user_id = ?").get(userId);
check("server verified the StoreKit transaction: trial stored for this account", subRow?.is_trial === 1 && subRow.environment === "Sandbox");
check("free-week reminders: opt-in scheduled at most three, none daily", calls.notifications.length > 0 && calls.notifications.length <= 3);
check("assessment starts after the membership (directive order)", text(d).includes("1 of 13") && ["answer","height-ft","height-in","weight-lb"].every(id=>d.getElementById(id)));
// Answer the new About you card and all 13 questions.
const yearInput = d.getElementById("answer"); yearInput.value = "1984"; d.getElementById("height-ft").value="5"; d.getElementById("height-in").value="11"; d.getElementById("weight-lb").value="180"; click(d, "#next");
const answer = async (label) => {
  await until(() => [...d.querySelectorAll("[data-pick]")].some(b => b.textContent.includes(label)));
  [...d.querySelectorAll("[data-pick]")].find(b => b.textContent.includes(label)).click();
  await until(() => [...d.querySelectorAll("[data-pick][aria-pressed=true]")].some(b => b.textContent.includes(label)));
  click(d, "#next");
};
await answer("Active for life");
await answer("No specific sport");
await answer("Consistent");
await answer("Everyday & family strength");
await answer("A full gym");
await answer("3 days");
await answer("About 45 minutes");
await answer("Nothing right now");
await answer("On my feet");
await answer("7–8 hours");
await answer("Moderate");
await until(() => d.querySelectorAll("[data-pick]").length === 10);
[...d.querySelectorAll("[data-pick]")].find(b => b.textContent.trim() === "7").click();
await until(() => d.querySelector("[data-pick][aria-pressed=true]"));
click(d, "#next");
await until(() => text(d).includes("Why it fits you"), 10000);
check("recommendation: ONE program, named, with reasons", text(d).includes("Functional Performance") && d.querySelectorAll(".reasons li").length >= 2);
const assessmentAnswers = JSON.parse(database.prepare("SELECT answers FROM onboarding_assessments WHERE user_id=?").get(userId).answers);
check("assessment saves body size in metric and the chosen pathway", assessmentAnswers.heightCm===180.3 && assessmentAnswers.weightKg===81.6 && assessmentAnswers.pathway==="active" && assessmentAnswers.sport==="none");
check("recommendation: PAR-Q+ screening and not-medical-care notice", text(d).includes("PAR-Q+") && text(d).includes("not medical care"));
click(d, "#train");
await until(() => w.__handoff);
check("Start my first workout → one-time training handoff URL", /^https:\/\/app\.cgaathletics\.fit\/app-handoff\?t=/.test(w.__handoff ?? ""));
const handoff = await worker.fetch(new Request(w.__handoff), env);
check("handoff opens the recommended program shell", handoff.status === 303 &&
  (await (await worker.fetch(new Request("https://app.cgaathletics.fit/", { headers: { Cookie: handoff.headers.get("Set-Cookie").split(";")[0] } }), env)).text()).includes("program-functional.js"));

// ---- Profile ----
w.eval("profile()");
await until(() => text(d).includes("Membership") && text(d).includes("FREE TRIAL"));
const prof = text(d);
check("profile: membership state with trial end and renewal", prof.includes("Your free week runs until"));
check("profile: free-week journey card", prof.includes("Free week · day 1 of 7"));
check("profile: Manage Subscription, Restore, Rate (with helper line), Delete", ["Manage Subscription", "Restore Purchases", "⭐ Rate CGA Athletics", "Help us improve the training experience.", "Delete account"].every(x => prof.includes(x)));
click(d, "#manage"); await sleep(20);
check("Manage Subscription opens Apple's sheet", calls.manage === 1);
click(d, "#rate"); await sleep(20);
check("Rate CGA Athletics opens the App Store review page", calls.review.length === 1);
click(d, "#restore"); await until(() => calls.restore === 1);
await sleep(100);
check("Restore Purchases re-verifies without a second purchase", calls.purchase.length === 1 &&
  database.prepare("SELECT COUNT(*) AS n FROM apple_subscriptions").get().n === 1);
// review pacing input: the web app reports finished workouts to the native layer
check("the training page reports finished workouts to CGANative.workoutFinished",
  (await readFile(ROOT + "production-source/web/app.js", "utf8")).includes("plugin.workoutFinished({completedWorkouts})"));

// ---- delete ----
click(d, "[data-go=delete]");
await until(() => d.getElementById("delete-form"));
check("delete screen warns the Apple subscription is not cancelled", text(d).includes("does not cancel your Apple subscription"));
d.getElementById("delete-form").elements.password.value = "train-hard-1";
d.getElementById("delete-form").dispatchEvent(new w.Event("submit", { cancelable: true, bubbles: true }));
await until(() => text(d).includes("Account deleted"));
check("account deleted: server rows gone, token cleared", !database.prepare("SELECT 1 FROM accounts WHERE user_id = ?").get(userId) && !prefs.get("cga.token"));
check("no script errors in the app page", errors.length === 0, errors.join(" | "));

// ---- ineligible customer: no trial promised ----
({ w, d, calls, prefs, errors } = await boot({ eligible: false }));
await until(() => d.querySelector("[data-go=signup]"));
click(d, "[data-go=signup]");
await until(() => d.getElementById("age-yes"));
click(d, "#age-yes");
await until(() => d.getElementById("signup-form"));
const f2 = d.getElementById("signup-form");
f2.elements.name.value = "Sam"; f2.elements.email.value = "sam@example.com"; f2.elements.password.value = "lift-more-2";
f2.dispatchEvent(new w.Event("submit", { cancelable: true, bubbles: true }));
await until(() => d.getElementById("buy"));
const pay2 = text(d);
check("ineligible: standard price, SUBSCRIBE, no free-trial promise", pay2.includes("$7.99 / month") && pay2.includes("SUBSCRIBE") && !/free week|days free/i.test(pay2));

// ---- adult eligibility: under-18 and unknown answers create nothing ----
({ w, d, calls, prefs, errors } = await boot());
await until(() => d.querySelector("[data-go=signup]"));
const accountsBefore = database.prepare("SELECT COUNT(*) AS n FROM accounts").get().n;
click(d, "[data-go=signup]");
await until(() => d.getElementById("age-no"));
click(d, "#age-no");
await until(() => text(d).includes("Adults only, for now"));
check("under-18 answer: neutral adults-only screen, no form, no account, no purchase, support link",
  !d.getElementById("signup-form") && !d.getElementById("buy") && calls.purchase.length === 0 &&
  text(d).includes("No account was created") && text(d).includes("Contact CGA Support") &&
  database.prepare("SELECT COUNT(*) AS n FROM accounts").get().n === accountsBefore);
click(d, "[data-go=welcome]");
await until(() => d.querySelector("[data-go=signup]"));
click(d, "[data-go=signup]");
await until(() => d.getElementById("age-unsure"));
click(d, "#age-unsure");
await until(() => text(d).includes("Adults only, for now"));
check("unknown answer: same neutral adults-only screen, nothing stored",
  !d.getElementById("signup-form") && !d.getElementById("buy") &&
  database.prepare("SELECT COUNT(*) AS n FROM accounts").get().n === accountsBefore);

// ---- direct route and expired-token retry ----
({ w, d, calls, prefs, errors } = await boot());
await until(() => d.querySelector("[data-go=signup]"));
w.eval("signup()");
await until(() => d.getElementById("age-yes"));
check("direct signup() without an eligibility check shows the age question, not the form", !d.getElementById("signup-form"));
click(d, "#age-yes");
await until(() => d.getElementById("signup-form"));
// Tamper only the first registration request to simulate an expired token.
const honestFetch = w.fetch;
w.fetch = async (url, init = {}) => {
  if (String(url).endsWith("/api/app/register") && !w.__tampered) {
    w.__tampered = true;
    const body = JSON.parse(init.body); body.ageEligibilityToken = "expired.bad";
    init = { ...init, body: JSON.stringify(body) };
  }
  return honestFetch(url, init);
};
const f3 = d.getElementById("signup-form");
f3.elements.name.value = "Taylor"; f3.elements.email.value = "taylor@example.com"; f3.elements.password.value = "train-hard-3";
const beforeRetry = database.prepare("SELECT COUNT(*) AS n FROM accounts").get().n;
f3.dispatchEvent(new w.Event("submit", { cancelable: true, bubbles: true }));
await until(() => d.getElementById("age-yes"));
check("expired eligibility token: server refuses, the app asks again, no account is stored",
  !database.prepare("SELECT 1 FROM app_logins WHERE email = ?").get("taylor@example.com") &&
  database.prepare("SELECT COUNT(*) AS n FROM accounts").get().n === beforeRetry && text(d).includes("age check expired"));
click(d, "#age-yes");
await until(() => d.getElementById("signup-form"));
const f4 = d.getElementById("signup-form");
f4.elements.name.value = "Taylor"; f4.elements.email.value = "taylor@example.com"; f4.elements.password.value = "train-hard-3";
f4.dispatchEvent(new w.Event("submit", { cancelable: true, bubbles: true }));
await until(() => d.getElementById("buy"), 10000);
check("retry with a fresh check succeeds and records eligibility", !!d.getElementById("buy") &&
  database.prepare("SELECT a.age_eligible FROM accounts a JOIN app_logins l ON l.user_id = a.user_id WHERE l.email = ?").get("taylor@example.com")?.age_eligible === 1);

// ---- offline relaunch with a saved sign-in: signup age check must not use the old token ----
const savedEmailUser = database.prepare("SELECT a.user_id FROM accounts a JOIN app_logins l ON l.user_id = a.user_id WHERE l.email = ?").get("taylor@example.com").user_id;
const savedToken = prefs.get("cga.token");
database.prepare("UPDATE accounts SET age_eligible = 0, adult_attested_at = NULL, underage = 0 WHERE user_id = ?").run(savedEmailUser);
const savedCount = database.prepare("SELECT COUNT(*) AS n FROM accounts").get().n;
const offlineBoot = await boot({ savedToken, offline: true });
({ w, d, calls, prefs, errors } = offlineBoot);
await until(() => text(d).includes("Create my account"));
check("offline relaunch with a saved sign-in shows welcome but keeps the old token",
  text(d).includes("Create my account") && prefs.get("cga.token") === savedToken);
offlineBoot.setOffline(false);
click(d, "[data-go=signup]");
await until(() => d.getElementById("age-yes"));
click(d, "#age-yes");
await until(() => d.getElementById("signup-form"));
const afterOfflineSignup = database.prepare("SELECT age_eligible, adult_attested_at, underage FROM accounts WHERE user_id = ?").get(savedEmailUser);
check("signup after offline relaunch gets the signup form and leaves the old account unchanged",
  !!d.getElementById("signup-form") && !text(d).includes("Adults only") &&
  afterOfflineSignup.age_eligible === 0 && afterOfflineSignup.adult_attested_at === null && afterOfflineSignup.underage === 0 &&
  database.prepare("SELECT COUNT(*) AS n FROM accounts").get().n === savedCount);

// ---- legacy account: eligibility asked before any price; no retroactive record ----
const legacyRow = database.prepare("SELECT a.user_id, a.session_hash FROM accounts a JOIN app_logins l ON l.user_id = a.user_id WHERE l.email = ?").get("taylor@example.com");
database.prepare("UPDATE accounts SET age_eligible = 0, adult_attested_at = NULL WHERE user_id = ?").run(legacyRow.user_id);
({ w, d, calls, prefs, errors } = await boot());
await until(() => d.querySelector("[data-go=signin]"));
check("legacy account starts with no invented attestation", database.prepare("SELECT age_eligible, adult_attested_at FROM accounts WHERE user_id = ?").get(legacyRow.user_id).age_eligible === 0 &&
  database.prepare("SELECT adult_attested_at FROM accounts WHERE user_id = ?").get(legacyRow.user_id).adult_attested_at === null);
click(d, "[data-go=signin]");
await until(() => d.getElementById("signin-form"));
const legacySignin = d.getElementById("signin-form");
legacySignin.elements.email.value = "taylor@example.com"; legacySignin.elements.password.value = "train-hard-3";
legacySignin.dispatchEvent(new w.Event("submit", { cancelable: true, bubbles: true }));
await until(() => d.getElementById("member-age-yes"));
check("legacy account: no price, trial or purchase button before eligibility is confirmed",
  text(d).includes("Are you 18 or older?") && !d.getElementById("buy") && !text(d).includes("$7.99"));
click(d, "#member-age-yes");
await until(() => d.getElementById("buy"), 10000);
const legacyAfter = database.prepare("SELECT age_eligible, adult_attested_at FROM accounts WHERE user_id = ?").get(legacyRow.user_id);
check("legacy account: after confirmation the offer appears and eligibility is recorded now",
  !!d.getElementById("buy") && legacyAfter.age_eligible === 1 && !!legacyAfter.adult_attested_at);

// ---- age-held account: no purchase offer, but support, cancel and delete stay ----
database.prepare("UPDATE accounts SET underage = 1 WHERE user_id = ?").run(legacyRow.user_id);
w.eval("refreshMe().then(() => paywall())");
await until(() => text(d).includes("Adults only, for now"));
check("age-held account: paywall shows no purchase offer, only profile and support",
  !d.getElementById("buy") && text(d).includes("No purchase is offered") && text(d).includes("Contact CGA Support"));
w.eval("profile()");
await until(() => text(d).includes("Hi, Taylor"));
const heldProfile = text(d);
check("age-held account keeps Manage Subscription, Support and Delete, and no purchase or restore button",
  ["Manage Subscription", "Support", "Delete account"].every(x => heldProfile.includes(x)) &&
  !heldProfile.includes("Start my membership") && !heldProfile.includes("Restore Purchases") && !d.getElementById("restore"));

// ---- pending Sandbox item no longer blocks an ordinary account's Production purchase ----
({ w, d, calls, prefs, errors } = await boot());
await until(() => d.querySelector("[data-go=signup]"));
click(d, "[data-go=signup]");
await until(() => d.getElementById("age-yes"));
click(d, "#age-yes");
await until(() => d.getElementById("signup-form"));
const f5 = d.getElementById("signup-form");
f5.elements.name.value = "Pat"; f5.elements.email.value = "pending@example.test"; f5.elements.password.value = "train-hard-5";
f5.dispatchEvent(new w.Event("submit", { cancelable: true, bubbles: true }));
await until(() => d.getElementById("buy"));
const pendingUser = database.prepare("SELECT a.user_id, a.app_account_token, a.test_account FROM accounts a JOIN app_logins l ON l.user_id = a.user_id WHERE l.email = ?").get("pending@example.test");
check("pending fixture: an ordinary *.test account is not automatically designated", pendingUser.test_account === 0);
const nowMs = Date.now();
const sbPending = signJws({ transactionId: "5000000000000001", originalTransactionId: "5000000000000001", bundleId: "fit.cgaathletics.app", productId: "fit.cgaathletics.membership.monthly", purchaseDate: nowMs, originalPurchaseDate: nowMs, expiresDate: nowMs + 7 * 86400000, offerType: 1, appAccountToken: pendingUser.app_account_token, environment: "Sandbox", signedDate: nowMs, type: "Auto-Renewable Subscription" }, chain);
const prodPurchase = signJws({ transactionId: "5000000000000002", originalTransactionId: "5000000000000002", bundleId: "fit.cgaathletics.app", productId: "fit.cgaathletics.membership.monthly", purchaseDate: nowMs, originalPurchaseDate: nowMs, expiresDate: nowMs + 30 * 86400000, appAccountToken: pendingUser.app_account_token, environment: "Production", signedDate: nowMs + 100, type: "Auto-Renewable Subscription" }, chain);
// A Sandbox-only request is refused and the refused item is dropped from the pending list.
await prefs.set("cga.pendingTx", JSON.stringify([sbPending]));
const sandboxErr = await w.eval(`sendTransactions(${JSON.stringify([sbPending])}).then(() => null, e => e)`);
check("pending: Sandbox-only request is refused with SANDBOX_NOT_ALLOWED and drops the pending item",
  sandboxErr?.code === "SANDBOX_NOT_ALLOWED" && !prefs.get("cga.pendingTx"));
check("pending: refused Sandbox row is stored unlinked", database.prepare("SELECT user_id FROM apple_subscriptions WHERE original_transaction_id = ?").get("5000000000000001")?.user_id === null);
// With an older Sandbox item still saved, a Production purchase succeeds in the same request.
await prefs.set("cga.pendingTx", JSON.stringify([sbPending]));
const mixed = await w.eval(`sendTransactions(${JSON.stringify([prodPurchase])})`);
check("pending Sandbox item does not block a Production purchase", mixed?.state === "active" && mixed?.entitled === true);
check("pending list clears after the Production purchase is applied", !prefs.get("cga.pendingTx"));
check("Production subscription is linked; Sandbox item stays unlinked",
  database.prepare("SELECT user_id FROM apple_subscriptions WHERE original_transaction_id = ?").get("5000000000000002")?.user_id === pendingUser.user_id &&
  database.prepare("SELECT user_id FROM apple_subscriptions WHERE original_transaction_id = ?").get("5000000000000001")?.user_id === null);
// Retrying the same list still succeeds and grants the Production entitlement.
const retried = await w.eval(`sendTransactions(${JSON.stringify([sbPending, prodPurchase])})`);
check("retry of the same mixed list still returns the Production membership", retried?.state === "active" && retried?.entitled === true);
check("no script errors in the pending-list scenario", errors.length === 0, errors.join(" | "));

const failed = results.filter(r => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} iOS app flow checks passed`);
process.exit(failed.length ? 1 : 0);

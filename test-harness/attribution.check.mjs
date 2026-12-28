// Issue #205 phase 1 — first-party campaign attribution contract on the built
// Worker. Covers: registered campaign landing token, consent opt-out, single
// use binding to a signed-in account with cookie clearing, verified trial and
// first paid conversion only (Production, live account, bound before the
// subscription started), idempotency, promotional periods, Sandbox and
// unattributed handling, refund reporting, bound-token retention, expired
// token cleanup, account-deletion removal and the owner-only dashboard.
// Run: node attribution.check.mjs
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

const good = makeChain("good-");
const jws = (payload, chain = good, options) => signJws(payload, chain, options);

const database = new DatabaseSync(":memory:");
database.exec(await readFile(SOURCE_DIR + "drizzle/0000_training_logs.sql", "utf8"));
const SECRET = "attribution-test-secret";
function makeEnv(counter = null) {
  return {
    DB: {
      prepare(sql) {
        if (counter && /attribution_tokens/i.test(sql)) counter.queries++;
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
}
const env = makeEnv();
const APP = "https://app.cgaathletics.fit";
const APEX = "https://cgaathletics.fit";
const JASON = "triphasic_session=" + createHmac("sha256", SECRET).update("jason").digest("base64url");
async function call(path, { method = "GET", body, token, cookie, origin, host = APP, form, headers: extra, e = env, cf } = {}) {
  const headers = new Headers(extra || {});
  if (token) headers.set("Authorization", "Bearer " + token);
  if (cookie) headers.set("Cookie", cookie);
  if (origin) headers.set("Origin", origin);
  let payload;
  if (form) { payload = new URLSearchParams(form).toString(); headers.set("Content-Type", "application/x-www-form-urlencoded"); }
  else if (body !== undefined) { payload = typeof body === "string" ? body : JSON.stringify(body); headers.set("Content-Type", "application/json"); }
  const request = new Request(host + path, { method, headers, body: payload });
  if (cf) Object.defineProperty(request, "cf", { value: cf });
  const response = await worker.fetch(request, e);
  const text = await response.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* html */ }
  const cookies = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [response.headers.get("set-cookie")].filter(Boolean);
  return { status: response.status, headers: response.headers, cookies, text, data };
}
const clearedCookie = r => r.cookies.some(c => /^cga_attr=; .*Max-Age=0/.test(c) && c.includes("Domain=cgaathletics.fit") && c.includes("Path=/"));
const BUNDLE = "fit.cgaathletics.app";
const PRODUCT = "fit.cgaathletics.membership.monthly";
const DAY = 86400000;
let txCounter = 1000;
function tx({ original, token, offerType, price, purchase = Date.now(), originalPurchase = purchase, expires = purchase + 30 * DAY, revocationDate, environment = "Production", signedDate = Date.now() }) {
  return {
    transactionId: String(txCounter++), originalTransactionId: original, bundleId: BUNDLE, productId: PRODUCT,
    purchaseDate: purchase, originalPurchaseDate: originalPurchase, expiresDate: expires, type: "Auto-Renewable Subscription",
    appAccountToken: token, environment, signedDate, ...(offerType ? { offerType } : {}),
    ...(price !== undefined ? { price } : {}),
    ...(revocationDate ? { revocationDate, revocationReason: 0 } : {})
  };
}
function refundNotification(transaction, signedDate) {
  return {
    signedPayload: jws({
      notificationType: "REFUND", notificationUUID: randomUUID(), version: "2.0", signedDate,
      data: { bundleId: BUNDLE, environment: "Production", status: 1,
        signedTransactionInfo: jws(transaction), signedRenewalInfo: jws({ autoRenewStatus: 0, signedDate }) }
    })
  };
}
const navHeaders = {
  "sec-fetch-mode": "navigate", "sec-fetch-dest": "document", "sec-fetch-user": "?1",
  "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)"
};
const campaignPath = "/learn/relatable-training?utm_source=ig&utm_medium=organic&utm_campaign=relatable-training&utm_content=20261221-15-minute-slot-a";
const ageToken = async () => (await call("/api/app/age-eligibility", { method: "POST", body: { eligible: true } })).data.token;
const register = async (email, name) => (await call("/api/app/register", { method: "POST", origin: "capacitor://localhost", body: { email, password: "strong-pass-1", name, ageEligibilityToken: await ageToken() } })).data;
const tokens = () => database.prepare("SELECT * FROM attribution_tokens ORDER BY created_at, token_hash").all();
const conversions = () => database.prepare("SELECT event_type,campaign,content,slot,source,medium,conversion_id,occurred_at FROM acquisition_events WHERE event_type IN ('trial_start','paid_conversion') ORDER BY event_type, conversion_id").all();
const postTx = (account, transaction) => call("/api/app/transactions", { method: "POST", token: account.token, body: { signedTransactions: [jws(transaction)] } });
const landingToken = async () => ((await call(campaignPath, { host: APEX, headers: navHeaders })).cookies[0] ?? "").match(/^cga_attr=([A-Za-z0-9_-]{43});/)?.[1];
const signInWithToken = (email, token) => call("/signin", { method: "POST", cookie: "cga_attr=" + token, form: { email, password: "strong-pass-1" } });

// ---- Landing token ----
const landing = await call(campaignPath, { host: APEX, headers: navHeaders });
const landingCookie = landing.cookies[0] ?? "";
const tokenA = landingCookie.match(/^cga_attr=([A-Za-z0-9_-]{43}); HttpOnly; Secure; SameSite=Lax; Path=\/; Domain=cgaathletics\.fit; Max-Age=2592000$/)?.[1];
check("registered campaign landing sets an opaque 30-day first-party token", landing.status === 200 && !!tokenA && !landing.text.includes("cga_attr"), landingCookie.slice(0, 60));
const rowsAfterLanding = tokens();
check("one hashed token row is stored with allowlisted campaign fields and no member",
  rowsAfterLanding.length === 1 && rowsAfterLanding[0].token_hash !== tokenA && rowsAfterLanding[0].user_id === null &&
  rowsAfterLanding[0].source === "ig" && rowsAfterLanding[0].medium === "organic" &&
  rowsAfterLanding[0].campaign === "relatable-training" && rowsAfterLanding[0].content === "20261221-15-minute-slot-a" && rowsAfterLanding[0].slot === "A" &&
  Math.round((new Date(rowsAfterLanding[0].expires_at) - new Date(rowsAfterLanding[0].created_at)) / DAY) === 30);
for (const [label, path, headers] of [
  ["Sec-GPC opt-out", campaignPath, { ...navHeaders, "sec-gpc": "1" }],
  ["DNT opt-out", campaignPath, { ...navHeaders, dnt: "1" }],
  ["deployment check", campaignPath + "&cga_deployment_check=1", navHeaders],
  ["bot user agent", campaignPath, { ...navHeaders, "user-agent": "ExampleBot/1.0" }],
  ["unregistered content", campaignPath.replace("20261221-15-minute-slot-a", "unknown@example.com"), navHeaders],
  ["wrong pillar", campaignPath.replace("/relatable-training", "/exercise-education"), navHeaders]
]) {
  const res = await call(path, { host: APEX, headers });
  check(`${label}: no attribution cookie and no new token`, !res.cookies.some(c => c.includes("cga_attr=")));
}
for (const country of ["DE", "FR", "IE", "ES", "IT", "PL", "SE", "GR", "IS", "LI", "NO", "GB", "CH", "AX", "RE"]) {
  const res = await call(campaignPath, { host: APEX, headers: navHeaders, cf: { country } });
  check(`${country} landing: no attribution cookie and no new token`, !res.cookies.some(c => c.includes("cga_attr=")) && tokens().length === 1);
}
check("refused cases did not mint extra tokens", tokens().length === 1, String(tokens().length));
const usLanding = await call(campaignPath, { host: APEX, headers: navHeaders, cf: { country: "US" } });
const usToken = (usLanding.cookies[0] ?? "").match(/^cga_attr=([A-Za-z0-9_-]{43});/)?.[1];
check("US landing still mints an opaque token and hashed row", !!usToken && tokens().length === 2 && tokens().some(r => r.token_hash !== usToken && r.user_id === null));
const privacy = await call("/privacy", { host: APEX, headers: navHeaders });
check("privacy page shows the approved campaign-cookie wording and date", privacy.status === 200 &&
  privacy.text.includes("Last updated December 24, 2026") &&
  privacy.text.includes("CGA Athletics uses a first-party campaign cookie for up to 30 days to understand which marketing campaigns lead to trial memberships and paid subscriptions.") &&
  privacy.text.includes("not set if your browser sends a Global Privacy Control or Do Not Track signal, or if you are in the European Economic Area, the United Kingdom or Switzerland.") &&
  privacy.text.includes("Campaign information may be associated with your account until account deletion; when you sign in, the campaign is linked to your account once and the cookie is removed.") &&
  privacy.text.includes("Trial and paid conversions are counted only from Apple's verified subscription records.") &&
  privacy.text.includes("This attribution system does not use health information or third-party advertising trackers.") &&
  privacy.text.includes("Campaign conversion counts kept with that record are no longer linked to your account.") &&
  !privacy.text.includes("do not establish a trial or paid conversion") &&
  !privacy.text.includes("do not collect a unique visitor identifier") &&
  !privacy.text.includes("tracking cookies, personal health data"), "privacy wording");
// Remove the extra US token so the later binding/conversion counts start from the same baseline.
database.prepare("DELETE FROM attribution_tokens WHERE rowid = (SELECT MAX(rowid) FROM attribution_tokens)").run();
check("baseline token count restored after the US check", tokens().length === 1, String(tokens().length));

// ---- Binding at sign-in (real enrollment) ----
const A = await register("alex@example.com", "Alex");
const B = await register("bri@example.com", "Bri");
check("native app registration returns an account id", /^app-/.test(A.account.id) && /^app-/.test(B.account.id));
const signinA = await signInWithToken("alex@example.com", tokenA);
const boundA = tokens().find(r => r.user_id === A.account.id);
check("web sign-in binds the token once to the signed-in account", signinA.status === 303 && tokens().filter(r => r.user_id === A.account.id).length === 1 && boundA && typeof boundA.bound_at === "string");
check("sign-in clears the first-party attribution cookie", clearedCookie(signinA));
const replayB = await signInWithToken("bri@example.com", tokenA);
check("replaying a used token to another account does not move or duplicate the attribution",
  replayB.status === 303 && clearedCookie(replayB) && tokens().filter(r => r.user_id === B.account.id).length === 0 && tokens().find(r => r.token_hash === boundA.token_hash).user_id === A.account.id);
const forged = await signInWithToken("bri@example.com", "a".repeat(43));
check("a forged token binds nothing and is cleared", forged.status === 303 && clearedCookie(forged) && tokens().filter(r => r.user_id === B.account.id).length === 0);
const C = await register("cam@example.com", "Cam");
// Obtain account proof from the real served finder form before the campaign cookie is attached.
const finderC = await call("/programs/find", { cookie: "triphasic_session=" + C.token });
const proofC = finderC.text.match(/name="accountContext" value="([A-Za-z0-9_-]{43})"/)?.[1];
check("already-signed-in fixture obtains real account proof", finderC.status === 200 && !!proofC);
const tokenC = await landingToken();
const signedInC = await call("/api/profile", { cookie: "triphasic_session=" + C.token + "; cga_attr=" + tokenC, headers:{"X-CGA-Account-Context":proofC} });
check("an already signed-in account binds its token on the next web request and clears the cookie", signedInC.status === 200 && tokens().filter(r => r.user_id === C.account.id).length === 1 && clearedCookie(signedInC));
const counter = { queries: 0 };
const countedEnv = makeEnv(counter);
const secondC = await call("/api/profile", { cookie: "triphasic_session=" + C.token, headers:{"X-CGA-Account-Context":proofC}, e: countedEnv });
check("a later signed-in request with no attribution cookie makes no attribution database queries", secondC.status === 200 && counter.queries === 0, String(counter.queries));

// ---- Verified conversions only ----
const origA = "2000000000000901";
const sandboxTrial = tx({ original: "2000000000000900", token: A.appAccountToken, offerType: 1, expires: Date.now() + 7 * DAY, environment: "Sandbox" });
await postTx(A, sandboxTrial);
check("Sandbox purchases never count as conversions", conversions().length === 0);
const trialTx = tx({ original: origA, token: A.appAccountToken, offerType: 1 });
check("verified Production trial posts accepted", (await postTx(A, trialTx)).status === 200);
await postTx(A, trialTx);
const trialRows = conversions().filter(r => r.event_type === "trial_start");
check("trial start recorded once with the bound campaign, purchase time and idempotent conversion id",
  trialRows.length === 1 && trialRows[0].conversion_id === "trial:" + origA && trialRows[0].campaign === "relatable-training" &&
  trialRows[0].content === "20261221-15-minute-slot-a" && trialRows[0].slot === "A" && trialRows[0].source === "ig" && trialRows[0].medium === "organic" &&
  trialRows[0].occurred_at === new Date(trialTx.purchaseDate).toISOString());
const paidTx = tx({ original: origA, token: A.appAccountToken, originalPurchase: trialTx.purchaseDate });
await postTx(A, paidTx);
await postTx(A, paidTx);
const paidRows = conversions().filter(r => r.event_type === "paid_conversion");
check("first verified paid period recorded once per subscription and uses the purchase time",
  paidRows.length === 1 && paidRows[0].conversion_id === "paid:" + origA && paidRows[0].occurred_at === new Date(paidTx.purchaseDate).toISOString());
// Out-of-order: the paid period arrives before the trial transaction.
const origA2 = "2000000000000902";
const paidFirst = tx({ original: origA2, token: A.appAccountToken });
await postTx(A, paidFirst);
await postTx(A, tx({ original: origA2, token: A.appAccountToken, offerType: 1, originalPurchase: paidFirst.purchaseDate }));
check("a second subscription records its paid and trial facts once each",
  conversions().filter(r => r.event_type === "trial_start").length === 2 && conversions().filter(r => r.event_type === "paid_conversion").length === 2);
// Promotional periods: a zero-price offer counts as a trial start, never paid.
const origA3 = "2000000000000911", origA4 = "2000000000000912";
await postTx(A, tx({ original: origA3, token: A.appAccountToken, offerType: 2 }));
check("a zero-price promotional period is a trial start, not a paid conversion", conversions().some(r => r.conversion_id === "trial:" + origA3) && !conversions().some(r => r.conversion_id === "paid:" + origA3));
await postTx(A, tx({ original: origA4, token: A.appAccountToken, offerType: 3, price: 4990 }));
check("a paid offer-code period counts as a paid conversion", conversions().some(r => r.conversion_id === "paid:" + origA4));
// Unattributed member: verified trial, no conversion row, visible as unknown.
const origB = "2000000000000903";
await postTx(B, tx({ original: origB, token: B.appAccountToken, offerType: 1 }));
check("a member with no bound token gets no campaign conversion row", !conversions().some(r => r.conversion_id === "trial:" + origB));

// ---- Existing trialist and existing subscriber stay Unknown ----
const E = await register("eve@example.com", "Eve");
const origE = "2000000000000904";
const eTrial = tx({ original: origE, token: E.appAccountToken, offerType: 1, purchase: Date.now() - 1000 });
await postTx(E, eTrial);
const eToken = await landingToken();
const eSignin = await signInWithToken("eve@example.com", eToken);
check("an existing trialist can still bind a campaign token at sign-in", eSignin.status === 303 && tokens().some(r => r.user_id === E.account.id && r.bound_at));
await postTx(E, tx({ original: origE, token: E.appAccountToken, originalPurchase: eTrial.purchaseDate }));
check("a subscription that started before the binding is never credited to the campaign",
  !conversions().some(r => r.conversion_id === "trial:" + origE) && !conversions().some(r => r.conversion_id === "paid:" + origE));
const F = await register("fay@example.com", "Fay");
const origF = "2000000000000906";
const fPaid = tx({ original: origF, token: F.appAccountToken, purchase: Date.now() - 1000 });
await postTx(F, fPaid);
const fToken = await landingToken();
await signInWithToken("fay@example.com", fToken);
await postTx(F, tx({ original: origF, token: F.appAccountToken, originalPurchase: fPaid.purchaseDate }));
check("an existing subscriber's renewal after binding is never credited to the campaign",
  !conversions().some(r => r.conversion_id === "paid:" + origF));

// ---- A bound token never expires, so a later payment still counts ----
const origA5 = "2000000000000913";
database.prepare("UPDATE attribution_tokens SET expires_at = ? WHERE token_hash = ?").run(new Date(Date.now() - DAY).toISOString(), boundA.token_hash);
database.prepare("INSERT INTO attribution_tokens(token_hash,source,medium,campaign,content,slot,created_at,expires_at) VALUES (?,?,?,?,?,?,?,?)")
  .run("expired".padEnd(43, "x"), "ig", "organic", "relatable-training", "20261221-15-minute-slot-a", "A", new Date(Date.now() - 40 * DAY).toISOString(), new Date(Date.now() - 10 * DAY).toISOString());
await landingToken();
check("an expired unbound token is removed while a bound token beyond 30 days is kept",
  tokens().every(r => r.token_hash !== "expired".padEnd(43, "x")) && tokens().some(r => r.token_hash === boundA.token_hash && r.user_id === A.account.id));
const lateTrial = tx({ original: origA5, token: A.appAccountToken, offerType: 1 });
await postTx(A, lateTrial);
await postTx(A, tx({ original: origA5, token: A.appAccountToken, originalPurchase: lateTrial.purchaseDate }));
check("trial and first payment after the token's 30-day lifetime still count for the bound member",
  conversions().some(r => r.conversion_id === "trial:" + origA5) && conversions().some(r => r.conversion_id === "paid:" + origA5));

// Refund: reported separately, never netted out of the conversion fact.
const refund = await call("/api/apple/notifications", { method: "POST", body: refundNotification({ ...paidTx, revocationDate: Date.now() }, Date.now() + 5000) });
check("verified refund notification accepted", refund.status === 200);
check("a revoked transaction keeps its first paid conversion fact", conversions().some(r => r.conversion_id === "paid:" + origA));

// ---- Owner-only dashboard ----
const unauth = await call("/control/business");
check("business dashboard requires sign-in", [302, 303].includes(unauth.status) && (unauth.headers.get("location") ?? "").endsWith("/signin"));
const memberView = await call("/control/business", { cookie: "triphasic_session=" + A.token });
check("business dashboard refuses a member account", memberView.status === 404);
const owner = await call("/control/business", { cookie: JASON });
check("owner sees the campaign attribution summary", owner.status === 200 && owner.text.includes("Campaign attribution") &&
  owner.text.includes("20261221-15-minute-slot-a") && owner.text.includes("Unknown / unattributed"));
const summaryRow = owner.text.match(/<tr><td>relatable-training<\/td><td>20261221-15-minute-slot-a<\/td><td>(\d+)<\/td><td>(\d+)<\/td><td>(\d+)<\/td><td>(\d+)<\/td><\/tr>/);
check("summary shows attributed members, trials, paid conversions and refunds",
  summaryRow && summaryRow[1] === "4" && summaryRow[2] === "4" && summaryRow[3] === "4" && summaryRow[4] === "1", summaryRow ? summaryRow.slice(1).join("/") : "row missing");
check("summary keeps unknown/unattributed visible and shows cohort totals",
  /<td>Unknown \/ unattributed<\/td><td>—<\/td><td>1<\/td><td>3<\/td>/.test(owner.text) &&
  /<td>All live App Store subscriptions<\/td><td>8<\/td><td>5<\/td><td>7<\/td>/.test(owner.text), "cohort totals");
check("dashboard shows no member email, account id or raw token",
  !owner.text.includes("alex@example.com") && !owner.text.includes("bri@example.com") && !owner.text.includes("cam@example.com") &&
  !owner.text.includes("eve@example.com") && !owner.text.includes("fay@example.com") &&
  !owner.text.includes(A.account.id) && !owner.text.includes(tokenA) && !owner.text.includes(tokenC) && !owner.text.includes(eToken) && !owner.text.includes(fToken));

// ---- Deletion ----
const del = await call("/api/app/delete", { method: "POST", token: A.token, body: { password: "strong-pass-1" } });
check("account deletion removes the member's attribution link", del.status === 200 && tokens().every(r => r.user_id !== A.account.id));
check("aggregate conversion facts stay after account deletion (no personal data)", conversions().filter(r => r.event_type === "trial_start").length === 4 && conversions().filter(r => r.event_type === "paid_conversion").length === 4);

const failed = results.filter(r => !r.pass);
if (failed.length) { console.error("FAILED: " + failed.map(f => f.name).join("; ")); process.exit(1); }
console.log(`PASS attribution phase 1: ${results.length} checks — landing token, consent opt-out, EEA/UK/CH geo skip, approved privacy wording, one-time binding with cookie clearing, verified trial/first paid conversion after binding only, idempotency, promotional periods, Sandbox/existing-member/unattributed handling, refund reporting, bound-token retention, expired-token cleanup, deletion and owner-only aggregate dashboard`);

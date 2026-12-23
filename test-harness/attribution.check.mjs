// Issue #205 phase 1 — first-party campaign attribution contract on the built
// Worker. Covers: registered campaign landing token, consent opt-out, single
// use binding to a signed-in account, verified trial and first paid conversion
// only (Production, live account), idempotency, Sandbox/unattributed handling,
// refund reporting, retention cleanup, account-deletion removal and the
// owner-only aggregate dashboard. Run: node attribution.check.mjs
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
async function call(path, { method = "GET", body, token, cookie, origin, host = APP, form, headers: extra } = {}) {
  const headers = new Headers(extra || {});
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
const clock = Date.now();
let txCounter = 1000;
function tx({ original, token, offerType, purchase = clock, expires = clock + 30 * DAY, revocationDate, environment = "Production", signedDate = Date.now() }) {
  return {
    transactionId: String(txCounter++), originalTransactionId: original, bundleId: BUNDLE, productId: PRODUCT,
    purchaseDate: purchase, originalPurchaseDate: purchase, expiresDate: expires, type: "Auto-Renewable Subscription",
    appAccountToken: token, environment, signedDate, ...(offerType ? { offerType } : {}),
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
const register = async (email, name) => (await call("/api/app/register", { method: "POST", origin: "capacitor://localhost", body: { email, password: "strong-pass-1", name } })).data;
const tokens = () => database.prepare("SELECT * FROM attribution_tokens ORDER BY created_at, token_hash").all();
const conversions = () => database.prepare("SELECT event_type,campaign,content,slot,source,medium,conversion_id FROM acquisition_events WHERE event_type IN ('trial_start','paid_conversion') ORDER BY event_type, conversion_id").all();

// ---- Landing token ----
const landing = await call(campaignPath, { host: APEX, headers: navHeaders });
const landingCookie = landing.headers.get("set-cookie") ?? "";
const tokenA = landingCookie.match(/^cga_attr=([A-Za-z0-9_-]{43}); HttpOnly; Secure; SameSite=Lax; Path=\/; Domain=cgaathletics\.fit; Max-Age=2592000$/)?.[1];
check("registered campaign landing sets an opaque 30-day first-party token", landing.status === 200 && !!tokenA, landingCookie.slice(0, 60));
const rowsAfterLanding = tokens();
check("one hashed token row is stored with allowlisted campaign fields and no member",
  rowsAfterLanding.length === 1 && rowsAfterLanding[0].token_hash !== tokenA && rowsAfterLanding[0].user_id === null &&
  rowsAfterLanding[0].source === "ig" && rowsAfterLanding[0].medium === "organic" &&
  rowsAfterLanding[0].campaign === "relatable-training" && rowsAfterLanding[0].content === "20261221-15-minute-slot-a" && rowsAfterLanding[0].slot === "A" &&
  Math.round((new Date(rowsAfterLanding[0].expires_at) - new Date(rowsAfterLanding[0].created_at)) / DAY) === 30);
check("landing HTML never reflects the token", !(await call(campaignPath, { host: APEX, headers: navHeaders })).text.includes("cga_attr"));

for (const [label, path, headers] of [
  ["Sec-GPC opt-out", campaignPath, { ...navHeaders, "sec-gpc": "1" }],
  ["DNT opt-out", campaignPath, { ...navHeaders, dnt: "1" }],
  ["deployment check", campaignPath + "&cga_deployment_check=1", navHeaders],
  ["bot user agent", campaignPath, { ...navHeaders, "user-agent": "ExampleBot/1.0" }],
  ["unregistered content", campaignPath.replace("20261221-15-minute-slot-a", "unknown@example.com"), navHeaders],
  ["wrong pillar", campaignPath.replace("/relatable-training", "/exercise-education"), navHeaders]
]) {
  const res = await call(path, { host: APEX, headers });
  check(`${label}: no attribution cookie and no new token`, !(res.headers.get("set-cookie") ?? "").includes("cga_attr"));
}
check("refused cases did not mint extra tokens", tokens().length === 2, String(tokens().length));

// ---- Binding at sign-in (real enrollment) ----
const A = await register("alex@example.com", "Alex");
const B = await register("bri@example.com", "Bri");
check("native app registration returns an account id", /^app-/.test(A.account.id) && /^app-/.test(B.account.id));
const signinA = await call("/signin", { method: "POST", cookie: "cga_attr=" + tokenA, form: { email: "alex@example.com", password: "strong-pass-1" } });
check("web sign-in binds the token once to the signed-in account", signinA.status === 303 && tokens().filter(r => r.user_id === A.account.id).length === 1 && tokens().some(r => r.user_id === A.account.id && r.bound_at));
const boundA = tokens().find(r => r.user_id === A.account.id);
check("bound token records the bind time", boundA && typeof boundA.bound_at === "string");
const replayB = await call("/signin", { method: "POST", cookie: "cga_attr=" + tokenA, form: { email: "bri@example.com", password: "strong-pass-1" } });
check("replaying a used token to another account does not move or duplicate the attribution",
  replayB.status === 303 && tokens().filter(r => r.user_id === B.account.id).length === 0 && tokens().find(r => r.token_hash === boundA.token_hash).user_id === A.account.id);
const forged = await call("/signin", { method: "POST", cookie: "cga_attr=" + "a".repeat(43), form: { email: "bri@example.com", password: "strong-pass-1" } });
check("a forged token binds nothing", forged.status === 303 && tokens().filter(r => r.user_id === B.account.id).length === 0);
const cookieFrom = await call(campaignPath, { host: APEX, headers: navHeaders });
const tokenC = (cookieFrom.headers.get("set-cookie") ?? "").match(/cga_attr=([A-Za-z0-9_-]{43})/)?.[1];
const C = await register("cam@example.com", "Cam");
const signedInD = await call("/api/profile", { cookie: "triphasic_session=" + C.token + "; cga_attr=" + tokenC });
check("an already signed-in account binds its token on the next web request", signedInD.status === 200 && tokens().filter(r => r.user_id === C.account.id).length === 1);

// ---- Verified conversions only ----
const origA = "2000000000000901";
const sandboxTrial = tx({ original: "2000000000000900", token: A.appAccountToken, offerType: 1, expires: clock + 7 * DAY, environment: "Sandbox" });
await call("/api/app/transactions", { method: "POST", token: A.token, body: { signedTransactions: [jws(sandboxTrial)] } });
check("Sandbox purchases never count as conversions", conversions().length === 0);
const trialTx = tx({ original: origA, token: A.appAccountToken, offerType: 1, expires: clock + 7 * DAY });
const postTrial = () => call("/api/app/transactions", { method: "POST", token: A.token, body: { signedTransactions: [jws(trialTx)] } });
check("verified Production trial posts accepted", (await postTrial()).status === 200);
await postTrial();
const trialRows = conversions().filter(r => r.event_type === "trial_start");
check("trial start recorded once with the bound campaign and an idempotent conversion id",
  trialRows.length === 1 && trialRows[0].conversion_id === "trial:" + origA && trialRows[0].campaign === "relatable-training" &&
  trialRows[0].content === "20261221-15-minute-slot-a" && trialRows[0].slot === "A" && trialRows[0].source === "ig" && trialRows[0].medium === "organic");
const paidTx = tx({ original: origA, token: A.appAccountToken, expires: clock + 37 * DAY, signedDate: Date.now() + 1000 });
const postPaid = () => call("/api/app/transactions", { method: "POST", token: A.token, body: { signedTransactions: [jws(paidTx)] } });
await postPaid();
await postPaid();
const paidRows = conversions().filter(r => r.event_type === "paid_conversion");
check("first verified paid period recorded once per subscription", paidRows.length === 1 && paidRows[0].conversion_id === "paid:" + origA);
// Out-of-order delivery: a paid period for a new subscription arrives before its
// trial transaction; each verified fact is recorded once, in its own right.
const origA2 = "2000000000000902";
const paidFirst = tx({ original: origA2, token: A.appAccountToken, expires: clock + 37 * DAY });
await call("/api/app/transactions", { method: "POST", token: A.token, body: { signedTransactions: [jws(paidFirst)] } });
const trialSecond = tx({ original: origA2, token: A.appAccountToken, offerType: 1, expires: clock + 7 * DAY, signedDate: Date.now() + 2000 });
await call("/api/app/transactions", { method: "POST", token: A.token, body: { signedTransactions: [jws(trialSecond)] } });
check("a second subscription for the same member records its paid and trial facts once each",
  conversions().filter(r => r.event_type === "trial_start").length === 2 && conversions().filter(r => r.event_type === "paid_conversion").length === 2);
// Unattributed member: verified trial, no conversion row, visible as unknown.
const unattributedTx = tx({ original: "2000000000000903", token: B.appAccountToken, offerType: 1, expires: clock + 7 * DAY });
await call("/api/app/transactions", { method: "POST", token: B.token, body: { signedTransactions: [jws(unattributedTx)] } });
check("a member with no bound token gets no campaign conversion row", conversions().every(r => r.conversion_id !== "trial:2000000000000903"));
// Refund: reported separately, never netted out of the conversion fact.
const refund = await call("/api/apple/notifications", { method: "POST", body: refundNotification({ ...paidTx, revocationDate: clock + 1000 }, Date.now() + 5000) });
check("verified refund notification accepted", refund.status === 200);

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
  summaryRow && summaryRow[1] === "2" && summaryRow[2] === "2" && summaryRow[3] === "2" && summaryRow[4] === "1", summaryRow ? summaryRow.slice(1).join("/") : "row missing");
check("summary keeps unknown/unattributed visible and shows cohort totals",
  /<td>Unknown \/ unattributed<\/td><td>—<\/td><td>1<\/td>/.test(owner.text) && owner.text.includes("All live App Store subscriptions"));
check("dashboard shows no member email, account id or raw token",
  !owner.text.includes("alex@example.com") && !owner.text.includes("bri@example.com") && !owner.text.includes("cam@example.com") &&
  !owner.text.includes(A.account.id) && !owner.text.includes(tokenA));

// ---- Retention and deletion ----
database.prepare("INSERT INTO attribution_tokens(token_hash,source,medium,campaign,content,slot,created_at,expires_at) VALUES (?,?,?,?,?,?,?,?)")
  .run("expired".padEnd(43, "x"), "ig", "organic", "relatable-training", "20261221-15-minute-slot-a", "A", new Date(clock - 40 * DAY).toISOString(), new Date(clock - 10 * DAY).toISOString());
await call(campaignPath, { host: APEX, headers: navHeaders });
check("expired tokens are removed on the next campaign visit", tokens().every(r => r.token_hash !== "expired".padEnd(43, "x")));
const del = await call("/api/app/delete", { method: "POST", token: A.token, body: { password: "strong-pass-1" } });
check("account deletion removes the member's attribution link", del.status === 200 && tokens().every(r => r.user_id !== A.account.id));
check("aggregate conversion facts stay after account deletion (no personal data)", conversions().filter(r => r.event_type === "trial_start").length === 2);

const failed = results.filter(r => !r.pass);
if (failed.length) { console.error("FAILED: " + failed.map(f => f.name).join("; ")); process.exit(1); }
console.log(`PASS attribution phase 1: ${results.length} checks — landing token, consent opt-out, one-time binding, verified trial/first paid conversion, idempotency, Sandbox/unattributed handling, refund reporting, retention, deletion and owner-only aggregate dashboard`);

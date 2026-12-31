// Issue #311: Sandbox entitlement gating and missed-renewal reconciliation.
// Runs the REAL built Worker against an in-memory D1 with the suite's
// throwaway test CA and synthetic accounts. No real Apple key or account is
// used: the App Store Server API response is a synthetic Apple-signed vector.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID, generateKeyPairSync, verify as cryptoVerify } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";
import { makeChain, signJws } from "./apple-test-chain.mjs";

const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
// node --test runs files in parallel: never rebuild here. The workflows build first.
const workerSource = await readFile(SOURCE_DIR + "dist/server/index.js", "utf8");
const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"));
const schema = await readFile(SOURCE_DIR + "drizzle/0000_training_logs.sql", "utf8");

const database = new DatabaseSync(":memory:");
database.exec(schema);
const good = makeChain("good-");
const rogue = makeChain("rogue-");
const BUNDLE = "fit.cgaathletics.app";
const PRODUCT = "fit.cgaathletics.membership.monthly";
const SECRET = "issue-311-sandbox-secret";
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
  APP_PIN: "jason-311-sandbox-pin",
  SESSION_SECRET: SECRET,
  APPLE_TEST_ROOT_CA: good.x5c[2]
};
const APP = "https://app.cgaathletics.fit";
const DAY = 86400000;
const now = Date.now();
const jws = payload => signJws(payload, good);

async function call(path, { method = "GET", token, body } = {}) {
  const headers = new Headers();
  if (token) headers.set("Authorization", "Bearer " + token);
  let payload;
  if (body !== undefined) { payload = JSON.stringify(body); headers.set("Content-Type", "application/json"); }
  const response = await worker.fetch(new Request(APP + path, { method, headers, body: payload }), env);
  const text = await response.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* html */ }
  return { status: response.status, text, data };
}
async function ageToken() {
  return (await call("/api/app/age-eligibility", { method: "POST", body: { eligible: true } })).data.token;
}
async function newAccount(email) {
  const reg = await call("/api/app/register", { method: "POST",
    body: { email, password: "strong-pass-311", name: "Synthetic 311", ageEligibilityToken: await ageToken() } });
  assert.equal(reg.status, 201, "synthetic registration failed: " + reg.text.slice(0, 120));
  return reg.data;
}
function makeTx({ id, original, token, offer, purchase = now, expires = now + 30 * DAY, revocationDate, environment = "Production", signedDate = now + 1000 }) {
  return {
    transactionId: id, originalTransactionId: original, bundleId: BUNDLE, productId: PRODUCT,
    purchaseDate: purchase, originalPurchaseDate: purchase, expiresDate: expires, type: "Auto-Renewable Subscription",
    appAccountToken: token, environment, signedDate,
    ...(offer === undefined ? {} : { offerType: offer }),
    ...(revocationDate ? { revocationDate, revocationReason: 0 } : {})
  };
}
function notification(type, transaction, renewal = { autoRenewStatus: 1 }, { uuid = randomUUID(), signedDate = Date.now() } = {}) {
  return { signedPayload: jws({
    notificationType: type, notificationUUID: uuid, version: "2.0", signedDate,
    data: { bundleId: BUNDLE, environment: transaction.environment, status: 1,
      signedTransactionInfo: jws(transaction), signedRenewalInfo: jws({ ...renewal, signedDate }) }
  }) };
}
const sendNotification = (type, tx, renewal, options) =>
  call("/api/apple/notifications", { method: "POST", body: notification(type, tx, renewal, options) });
const membership = async token => (await call("/api/app/me", { token })).data.membership;
const testFlag = id => database.prepare("SELECT test_account FROM accounts WHERE user_id = ?").get(id).test_account;

test("designated test and App Review accounts get Sandbox access", async () => {
  const tester = await newAccount("sandbox-311-test@example.test");
  assert.equal(testFlag(tester.account.id), 1);
  const trial = await call("/api/app/transactions", { method: "POST", token: tester.token, body: { signedTransactions: [jws(makeTx({ id: "SB-TEST-1", original: "SB-TEST-ORIG-1", token: tester.appAccountToken, offer: 1, expires: now + 7 * DAY, environment: "Sandbox" }))] } });
  assert.equal(trial.status, 200);
  assert.equal(trial.data.membership.state, "trial");
  assert.equal(trial.data.membership.entitled, true);

  const reviewer = await newAccount("appreview-311@cgaathletics.fit");
  assert.equal(testFlag(reviewer.account.id), 1);
  const paid = await call("/api/app/transactions", { method: "POST", token: reviewer.token, body: { signedTransactions: [jws(makeTx({ id: "SB-REVIEW-1", original: "SB-REVIEW-ORIG-1", token: reviewer.appAccountToken, expires: now + 30 * DAY, environment: "Sandbox" }))] } });
  assert.equal(paid.status, 200);
  assert.equal(paid.data.membership.state, "active");
  assert.equal(paid.data.membership.entitled, true);
});

test("ordinary production account does not get access from a Sandbox transaction", async () => {
  const ordinary = await newAccount("sandbox-311-ordinary@example.com");
  assert.equal(testFlag(ordinary.account.id), 0);
  const refused = await call("/api/app/transactions", { method: "POST", token: ordinary.token, body: { signedTransactions: [jws(makeTx({ id: "SB-ORD-1", original: "SB-ORD-ORIG-1", token: ordinary.appAccountToken, offer: 1, expires: now + 7 * DAY, environment: "Sandbox" }))] } });
  assert.equal(refused.status, 403);
  assert.equal(refused.data.code, "SANDBOX_NOT_ALLOWED");
  const m = await membership(ordinary.token);
  assert.equal(m.state, "none");
  assert.equal(m.entitled, false);
  // Training stays closed on the web session too.
  const cookieCall = await worker.fetch(new Request(APP + "/api/journal", { headers: { Cookie: "triphasic_session=" + ordinary.token } }), env);
  assert.equal(cookieCall.status, 403);
  // The verified record is kept unlinked for audit and cannot be claimed.
  const row = database.prepare("SELECT environment, user_id FROM apple_subscriptions WHERE original_transaction_id = ?").get("SB-ORD-ORIG-1");
  assert.equal(row.environment, "Sandbox");
  assert.equal(row.user_id, null);
  assert.equal(database.prepare("SELECT COUNT(*) AS n FROM apple_transactions WHERE transaction_id = ?").get("SB-ORD-1").n, 1);
});

test("ordinary production account does not get access from a Sandbox notification", async () => {
  const ordinary = await newAccount("sandbox-311-notify@example.com");
  const tx = makeTx({ id: "SB-NOTIFY-1", original: "SB-NOTIFY-ORIG-1", token: ordinary.appAccountToken, offer: 1, expires: now + 7 * DAY, environment: "Sandbox" });
  const sent = await sendNotification("SUBSCRIBED", tx, { autoRenewStatus: 1 }, { signedDate: now + 2000 });
  assert.equal(sent.status, 200);
  assert.equal(sent.data.ok, true);
  const m = await membership(ordinary.token);
  assert.equal(m.state, "none");
  assert.equal(m.entitled, false);
  const row = database.prepare("SELECT environment, user_id FROM apple_subscriptions WHERE original_transaction_id = ?").get("SB-NOTIFY-ORIG-1");
  assert.equal(row.environment, "Sandbox");
  assert.equal(row.user_id, null);
  assert.equal(database.prepare("SELECT COUNT(*) AS n FROM apple_notifications WHERE notification_type = 'SUBSCRIBED' AND original_transaction_id = ?").get("SB-NOTIFY-ORIG-1").n, 1);
});

test("a Sandbox row linked to an ordinary account fails closed on read and is unlinked when seen", async () => {
  const tester = await newAccount("sandbox-311-legacy-tester@example.test");
  const ordinary = await newAccount("sandbox-311-legacy-ordinary@example.com");
  const tx = makeTx({ id: "SB-LEGACY-1", original: "SB-LEGACY-ORIG-1", token: tester.appAccountToken, offer: 1, expires: now + 7 * DAY, environment: "Sandbox" });
  const bought = await call("/api/app/transactions", { method: "POST", token: tester.token, body: { signedTransactions: [jws(tx)] } });
  assert.equal(bought.status, 200);
  // Simulate a pre-policy Sandbox row linked to the ordinary account.
  database.prepare("UPDATE apple_subscriptions SET user_id = ? WHERE original_transaction_id = ?").run(ordinary.account.id, "SB-LEGACY-ORIG-1");
  let m = await membership(ordinary.token);
  assert.equal(m.state, "none");
  assert.equal(m.entitled, false);
  // A later Sandbox notification with the ordinary account's token unlinks it.
  const renewal = makeTx({ id: "SB-LEGACY-2", original: "SB-LEGACY-ORIG-1", token: ordinary.appAccountToken, offer: 1, purchase: now, expires: now + 7 * DAY, environment: "Sandbox", signedDate: now + 3000 });
  assert.equal((await sendNotification("DID_RENEW", renewal, { autoRenewStatus: 1 }, { signedDate: now + 3000 })).status, 200);
  assert.equal(database.prepare("SELECT user_id FROM apple_subscriptions WHERE original_transaction_id = ?").get("SB-LEGACY-ORIG-1").user_id, null);
  m = await membership(ordinary.token);
  assert.equal(m.state, "none");
  assert.equal(m.entitled, false);
});

test("Production (non-Sandbox) flow is unchanged for an ordinary account", async () => {
  const trialAcct = await newAccount("sandbox-311-prod-trial@example.com");
  const trialOrig = "PROD-311-TRIAL";
  const trial = makeTx({ id: "PROD-311-T1", original: trialOrig, token: trialAcct.appAccountToken, offer: 1, expires: now + 7 * DAY });
  const boughtTrial = await call("/api/app/transactions", { method: "POST", token: trialAcct.token, body: { signedTransactions: [jws(trial)] } });
  assert.equal(boughtTrial.status, 200);
  assert.equal(boughtTrial.data.membership.state, "trial");
  assert.equal(boughtTrial.data.membership.entitled, true);
  const renew = makeTx({ id: "PROD-311-T2", original: trialOrig, token: trialAcct.appAccountToken, purchase: now + 7 * DAY, expires: now + 37 * DAY, signedDate: now + 4000 });
  assert.equal((await sendNotification("DID_RENEW", renew, { autoRenewStatus: 1 }, { signedDate: now + 4000 })).status, 200);
  let m = await membership(trialAcct.token);
  assert.equal(m.state, "active");
  assert.equal(m.entitled, true);
  assert.equal(new Date(m.expiresAt).getTime(), now + 37 * DAY);

  const paidAcct = await newAccount("sandbox-311-prod-paid@example.com");
  const paid = makeTx({ id: "PROD-311-P1", original: "PROD-311-PAID", token: paidAcct.appAccountToken, expires: now + 30 * DAY });
  const boughtPaid = await call("/api/app/transactions", { method: "POST", token: paidAcct.token, body: { signedTransactions: [jws(paid)] } });
  assert.equal(boughtPaid.status, 200);
  assert.equal(boughtPaid.data.membership.state, "active");
  assert.equal(boughtPaid.data.membership.entitled, true);
  const refund = { ...paid, revocationDate: now + 5000, signedDate: now + 5000 };
  assert.equal((await sendNotification("REFUND", refund, { autoRenewStatus: 0 }, { signedDate: now + 5000 })).status, 200);
  m = await membership(paidAcct.token);
  assert.equal(m.state, "revoked");
  assert.equal(m.entitled, false);
  assert.equal((await sendNotification("REFUND_REVERSED", { ...paid, signedDate: now + 6000 }, { autoRenewStatus: 1 }, { signedDate: now + 6000 })).status, 200);
  m = await membership(paidAcct.token);
  assert.equal(m.state, "active");
  assert.equal(m.entitled, true);
});

test("forged or invalid Sandbox notifications and transactions are still refused", async () => {
  const tester = await newAccount("sandbox-311-forged@example.test");
  const tx = makeTx({ id: "SB-FORGED-1", original: "SB-FORGED-ORIG-1", token: tester.appAccountToken, offer: 1, expires: now + 7 * DAY, environment: "Sandbox" });
  const roguePayload = { notificationType: "SUBSCRIBED", notificationUUID: randomUUID(), version: "2.0", signedDate: now,
    data: { bundleId: BUNDLE, environment: "Sandbox", signedTransactionInfo: jws(tx), signedRenewalInfo: jws({ autoRenewStatus: 1 }) } };
  assert.equal((await call("/api/apple/notifications", { method: "POST", body: { signedPayload: signJws(roguePayload, rogue) } })).status, 401);
  assert.equal((await call("/api/apple/notifications", { method: "POST", body: { signedPayload: signJws(roguePayload, good, { tamper: true }) } })).status, 401);
  assert.equal((await call("/api/apple/notifications", { method: "POST", body: { signedPayload: "not.a.jws" } })).status, 401);
  const forgedTx = await call("/api/app/transactions", { method: "POST", token: tester.token, body: { signedTransactions: [signJws(tx, rogue)] } });
  assert.equal(forgedTx.status, 401);
  const tamperedTx = await call("/api/app/transactions", { method: "POST", token: tester.token, body: { signedTransactions: [signJws(tx, good, { tamper: true })] } });
  assert.equal(tamperedTx.status, 401);
  const m = await membership(tester.token);
  assert.equal(m.state, "none");
  assert.equal(m.entitled, false);
});

// ---- Missed-renewal reconciliation (inactive until owner secrets exist) ----
const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const TEST_KEY_PEM = privateKey.export({ type: "pkcs8", format: "pem" });
const realFetch = globalThis.fetch;
function withStorekitFetch(responder) {
  const calls = [];
  globalThis.fetch = async (url, init = {}) => {
    const href = String(url);
    if (!href.includes("/inApps/v1/subscriptions/")) throw new Error("unexpected fetch " + href);
    calls.push({ url: href, headers: init.headers ?? {} });
    return responder(href, init);
  };
  return calls;
}
function verifyApiToken(init, { issuer, keyId }) {
  const auth = init.headers?.Authorization ?? "";
  assert.match(auth, /^Bearer \S+\.\S+\.\S+$/);
  const [head, body, sig] = auth.slice(7).split(".");
  const header = JSON.parse(Buffer.from(head, "base64url").toString());
  const claims = JSON.parse(Buffer.from(body, "base64url").toString());
  assert.equal(header.alg, "ES256");
  assert.equal(header.kid, keyId);
  assert.equal(header.typ, "JWT");
  assert.equal(claims.iss, issuer);
  assert.equal(claims.aud, "appstoreconnect-v1");
  assert.equal(claims.bid, BUNDLE);
  assert.ok(claims.exp > claims.iat);
  const ok = cryptoVerify("sha256", Buffer.from(head + "." + body),
    { key: publicKey, dsaEncoding: "ieee-p1363" }, Buffer.from(sig, "base64url"));
  assert.equal(ok, true, "App Store Server API token signature");
}
async function expiredSubscription(email, environment, id) {
  const account = await newAccount(email);
  const tx = makeTx({ id: id + "-tx1", original: id + "-orig", token: account.appAccountToken,
    offer: 1, purchase: now - 40 * DAY, expires: now - DAY, environment, signedDate: now + 500 });
  const bought = await call("/api/app/transactions", { method: "POST", token: account.token, body: { signedTransactions: [jws(tx)] } });
  assert.equal(bought.status, 200, "seed purchase failed: " + bought.text.slice(0, 120));
  return { account, orig: id + "-orig", tx };
}

test("renewal reconciliation is inactive without the owner secrets", async () => {
  const { account, orig } = await expiredSubscription("recon-311-inactive@example.com", "Production", "RECON-INACTIVE");
  let fetched = 0;
  globalThis.fetch = async () => { fetched++; throw new Error("must not fetch without secrets"); };
  try {
    await worker.scheduled({}, env);
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(fetched, 0);
  const m = await membership(account.token);
  assert.equal(m.state, "expired");
  assert.equal(m.entitled, false);
  assert.ok(database.prepare("SELECT 1 FROM apple_subscriptions WHERE original_transaction_id = ?").get(orig));
  // Remove it from later reconciliation selections.
  database.prepare("UPDATE apple_subscriptions SET auto_renew = 0 WHERE original_transaction_id = ?").run(orig);
});

test("renewal reconciliation applies a synthetic Apple-signed renewal when the key secrets exist", async () => {
  const { account, orig } = await expiredSubscription("recon-311-prod@example.com", "Production", "RECON-PROD");
  const sub = database.prepare("SELECT * FROM apple_subscriptions WHERE original_transaction_id = ?").get(orig);
  const renewed = makeTx({ id: "RECON-PROD-tx2", original: orig, token: account.appAccountToken,
    purchase: now - DAY, expires: now + 30 * DAY, signedDate: now + 2000 });
  const renewalInfo = { autoRenewStatus: 1, isInBillingRetryPeriod: false, gracePeriodExpiresDate: null, signedDate: now + 2000 };
  const calls = withStorekitFetch(async href => {
    return new Response(JSON.stringify({
      environment: "Production", bundleId: BUNDLE,
      data: [{ subscriptionGroupIdentifier: "group-1", lastTransactions: [{
        originalTransactionId: orig, status: 1,
        signedTransactionInfo: jws(renewed), signedRenewalInfo: jws(renewalInfo)
      }] }]
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  });
  try {
    await worker.scheduled({}, { ...env,
      APPLE_APP_STORE_SERVER_ISSUER_ID: "issuer-311",
      APPLE_APP_STORE_SERVER_KEY_ID: "KEY311",
      APPLE_APP_STORE_SERVER_PRIVATE_KEY: TEST_KEY_PEM });
  } finally {
    globalThis.fetch = realFetch;
  }
  const mine = calls.filter(call => call.url.endsWith("/" + encodeURIComponent(sub.latest_transaction_id)));
  assert.equal(mine.length, 1);
  assert.equal(mine[0].url, `https://api.storekit.itunes.apple.com/inApps/v1/subscriptions/${encodeURIComponent(sub.latest_transaction_id)}`);
  verifyApiToken({ headers: mine[0].headers }, { issuer: "issuer-311", keyId: "KEY311" });
  const m = await membership(account.token);
  assert.equal(m.state, "active");
  assert.equal(m.entitled, true);
  assert.equal(new Date(m.expiresAt).getTime(), now + 30 * DAY);
});

test("a Sandbox status response unlocks a designated test account only", async () => {
  const { account, orig } = await expiredSubscription("recon-311-sandbox@example.test", "Sandbox", "RECON-SB");
  const renewed = makeTx({ id: "RECON-SB-tx2", original: orig, token: account.appAccountToken,
    offer: 1, purchase: now - DAY, expires: now + 7 * DAY, environment: "Sandbox", signedDate: now + 2000 });
  const calls = withStorekitFetch(async href => {
    assert.ok(href.startsWith("https://api.storekit-sandbox.itunes.apple.com/inApps/v1/subscriptions/"));
    return new Response(JSON.stringify({
      environment: "Sandbox", bundleId: BUNDLE,
      data: [{ subscriptionGroupIdentifier: "group-1", lastTransactions: [{
        originalTransactionId: orig, status: 1,
        signedTransactionInfo: jws(renewed), signedRenewalInfo: jws({ autoRenewStatus: 1, signedDate: now + 2000 })
      }] }]
    }), { status: 200, headers: { "Content-Type": "application/json" } });
  });
  try {
    await worker.scheduled({}, { ...env,
      APPLE_APP_STORE_SERVER_ISSUER_ID: "issuer-311",
      APPLE_APP_STORE_SERVER_KEY_ID: "KEY311",
      APPLE_APP_STORE_SERVER_PRIVATE_KEY: TEST_KEY_PEM });
  } finally {
    globalThis.fetch = realFetch;
  }
  const mine = calls.filter(call => call.url.endsWith("/" + encodeURIComponent("RECON-SB-tx1")));
  assert.equal(mine.length, 1);
  assert.ok(mine[0].url.startsWith("https://api.storekit-sandbox.itunes.apple.com/inApps/v1/subscriptions/"));
  const m = await membership(account.token);
  assert.equal(m.state, "trial");
  assert.equal(m.entitled, true);
  assert.equal(new Date(m.expiresAt).getTime(), now + 7 * DAY);

  // An old Sandbox row linked to an ordinary account is never reconciled or entitled.
  const ordinary = await newAccount("recon-311-sandbox-ordinary@example.com");
  const ordinaryTx = makeTx({ id: "RECON-ORD-tx1", original: "RECON-ORD-orig", token: ordinary.appAccountToken,
    offer: 1, purchase: now - 40 * DAY, expires: now - DAY, environment: "Sandbox", signedDate: now + 500 });
  const refused = await call("/api/app/transactions", { method: "POST", token: ordinary.token, body: { signedTransactions: [jws(ordinaryTx)] } });
  assert.equal(refused.status, 403);
  database.prepare("UPDATE apple_subscriptions SET user_id = ? WHERE original_transaction_id = ?").run(ordinary.account.id, "RECON-ORD-orig");
  const calls2 = withStorekitFetch(async () => new Response("{}", { status: 200 }));
  try {
    await worker.scheduled({}, { ...env,
      APPLE_APP_STORE_SERVER_ISSUER_ID: "issuer-311",
      APPLE_APP_STORE_SERVER_KEY_ID: "KEY311",
      APPLE_APP_STORE_SERVER_PRIVATE_KEY: TEST_KEY_PEM });
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(calls2.filter(call => call.url.includes("RECON-ORD")).length, 0, "an ordinary account's Sandbox subscription must not be queried");
  const om = await membership(ordinary.token);
  assert.equal(om.state, "none");
  assert.equal(om.entitled, false);
});

test("renewal reconciliation fails closed on invalid signatures and API errors", async () => {
  const { account, orig } = await expiredSubscription("recon-311-bad@example.com", "Production", "RECON-BAD");
  const forgedRenewal = makeTx({ id: "RECON-BAD-tx2", original: orig, token: account.appAccountToken,
    purchase: now - DAY, expires: now + 30 * DAY, signedDate: now + 2000 });
  const badCalls = withStorekitFetch(async () => new Response(JSON.stringify({
    environment: "Production", bundleId: BUNDLE,
    data: [{ subscriptionGroupIdentifier: "group-1", lastTransactions: [{
      originalTransactionId: orig, status: 1,
      signedTransactionInfo: signJws(forgedRenewal, rogue),
      signedRenewalInfo: signJws({ autoRenewStatus: 1, signedDate: now + 2000 })
    }] }]
  }), { status: 200, headers: { "Content-Type": "application/json" } }));
  try {
    await worker.scheduled({}, { ...env,
      APPLE_APP_STORE_SERVER_ISSUER_ID: "issuer-311",
      APPLE_APP_STORE_SERVER_KEY_ID: "KEY311",
      APPLE_APP_STORE_SERVER_PRIVATE_KEY: TEST_KEY_PEM });
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(badCalls.filter(call => call.url.includes("RECON-BAD")).length, 1);
  let m = await membership(account.token);
  assert.equal(m.state, "expired");
  assert.equal(m.entitled, false);

  // Network/API error also changes nothing and does not throw out of scheduled().
  const errCalls = withStorekitFetch(async () => new Response("upstream error", { status: 500 }));
  try {
    await worker.scheduled({}, { ...env,
      APPLE_APP_STORE_SERVER_ISSUER_ID: "issuer-311",
      APPLE_APP_STORE_SERVER_KEY_ID: "KEY311",
      APPLE_APP_STORE_SERVER_PRIVATE_KEY: TEST_KEY_PEM });
  } finally {
    globalThis.fetch = realFetch;
  }
  assert.equal(errCalls.filter(call => call.url.includes("RECON-BAD")).length, 1);
  m = await membership(account.token);
  assert.equal(m.state, "expired");
  assert.equal(m.entitled, false);
});

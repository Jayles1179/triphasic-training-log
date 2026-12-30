// Issue #311: Apple membership state — refunds per transaction, REFUND_REVERSED
// scope, and restore after account deletion. Runs the REAL built Worker against
// an in-memory D1 with the suite's throwaway test CA and synthetic accounts.
// Each case runs in both arrival orders and fails on main 485c31f0.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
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
const BUNDLE = "fit.cgaathletics.app";
const PRODUCT = "fit.cgaathletics.membership.monthly";
const SECRET = "issue-311-test-secret";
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
  APP_PIN: "jason-311-pin",
  SESSION_SECRET: SECRET,
  APPLE_TEST_ROOT_CA: good.x5c[2]
};
const APP = "https://app.cgaathletics.fit";
const CAP = "capacitor://localhost";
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
function makeTx({ id, original, token, offer, purchase = now - 40 * DAY, expires = now - 10 * DAY, revocationDate, environment = "Production", signedDate = now + 1000 }) {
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

test("older-month refund does not end the paid current month (both arrival orders)", async () => {
  for (const order of ["current-then-refund", "refund-then-current"]) {
    const acct = await newAccount(`d1-${order}@example.test`);
    const orig = `311-D1-${order}`;
    const older = makeTx({ id: `${orig}-tx1`, original: orig, token: acct.appAccountToken, purchase: now - 40 * DAY, expires: now - 10 * DAY, signedDate: now + 100 });
    const current = makeTx({ id: `${orig}-tx2`, original: orig, token: acct.appAccountToken, purchase: now - 10 * DAY, expires: now + 20 * DAY, signedDate: now + 200 });
    const refundOlder = makeTx({ id: older.transactionId, original: orig, token: acct.appAccountToken, purchase: older.purchaseDate, expires: older.expiresDate, signedDate: now + 1000, revocationDate: now });
    if (order === "current-then-refund") {
      assert.equal((await sendNotification("SUBSCRIBED", current, { autoRenewStatus: 1 }, { signedDate: now + 500 })).status, 200);
      assert.equal((await membership(acct.token)).state, "active");
      assert.equal((await sendNotification("REFUND", refundOlder, { autoRenewStatus: 1 }, { signedDate: now + 1000 })).status, 200);
    } else {
      assert.equal((await sendNotification("REFUND", refundOlder, { autoRenewStatus: 1 }, { signedDate: now + 1000 })).status, 200);
      assert.equal((await sendNotification("SUBSCRIBED", current, { autoRenewStatus: 1 }, { signedDate: now + 1500 })).status, 200);
    }
    const m = await membership(acct.token);
    assert.equal(m.state, "active", `${order}: an older-month refund must not end the paid current month`);
    assert.equal(m.entitled, true, `${order}: the paid current month stays entitled`);
    assert.equal(new Date(m.expiresAt).getTime(), now + 20 * DAY, `${order}: access runs to the current period end`);
  }
});

test("an older unrefunded purchase never restores a refunded current month (both arrival orders)", async () => {
  for (const order of ["refund-then-older", "older-then-refund"]) {
    const acct = await newAccount(`d2-${order}@example.test`);
    const orig = `311-D2-${order}`;
    const older = makeTx({ id: `${orig}-tx1`, original: orig, token: acct.appAccountToken, purchase: now - 40 * DAY, expires: now - 10 * DAY, signedDate: now + 100 });
    const current = makeTx({ id: `${orig}-tx2`, original: orig, token: acct.appAccountToken, purchase: now - 10 * DAY, expires: now + 20 * DAY, signedDate: now + 200 });
    const refundCurrent = makeTx({ id: current.transactionId, original: orig, token: acct.appAccountToken, purchase: current.purchaseDate, expires: current.expiresDate, signedDate: now + 1000, revocationDate: now });
    const olderResigned = makeTx({ id: older.transactionId, original: orig, token: acct.appAccountToken, purchase: older.purchaseDate, expires: older.expiresDate, signedDate: now + 5000 });
    if (order === "refund-then-older") {
      assert.equal((await sendNotification("SUBSCRIBED", current, { autoRenewStatus: 1 }, { signedDate: now + 500 })).status, 200);
      assert.equal((await sendNotification("REFUND", refundCurrent, { autoRenewStatus: 1 }, { signedDate: now + 1000 })).status, 200);
      assert.equal((await membership(acct.token)).state, "revoked");
      // A newly signed copy of the older, unrefunded month arrives.
      const restore = await call("/api/app/transactions", { method: "POST", token: acct.token, body: { signedTransactions: [jws(olderResigned)] } });
      assert.equal(restore.status, 200);
    } else {
      // The older copy arrives first, then the current month is bought and refunded.
      const restore = await call("/api/app/transactions", { method: "POST", token: acct.token, body: { signedTransactions: [jws(older)] } });
      assert.equal(restore.status, 200);
      assert.equal((await sendNotification("SUBSCRIBED", current, { autoRenewStatus: 1 }, { signedDate: now + 500 })).status, 200);
      assert.equal((await sendNotification("REFUND", refundCurrent, { autoRenewStatus: 1 }, { signedDate: now + 1000 })).status, 200);
    }
    const m = await membership(acct.token);
    assert.equal(m.state, "revoked", `${order}: an older unrefunded purchase must not restore a refunded month`);
    assert.equal(m.entitled, false, `${order}: no access from the older period`);
  }
});

test("REFUND_REVERSED restores only the period it names (both arrival orders)", async () => {
  for (const order of ["refund-older-then-current", "refund-current-then-older"]) {
    const acct = await newAccount(`d3-${order}@example.test`);
    const orig = `311-D3-${order}`;
    const older = makeTx({ id: `${orig}-tx1`, original: orig, token: acct.appAccountToken, purchase: now - 40 * DAY, expires: now - 10 * DAY, signedDate: now + 100 });
    const current = makeTx({ id: `${orig}-tx2`, original: orig, token: acct.appAccountToken, purchase: now - 10 * DAY, expires: now + 20 * DAY, signedDate: now + 200 });
    const refundOlder = makeTx({ id: older.transactionId, original: orig, token: acct.appAccountToken, purchase: older.purchaseDate, expires: older.expiresDate, signedDate: now + 1000, revocationDate: now });
    const refundCurrent = makeTx({ id: current.transactionId, original: orig, token: acct.appAccountToken, purchase: current.purchaseDate, expires: current.expiresDate, signedDate: now + 1000, revocationDate: now });
    assert.equal((await sendNotification("SUBSCRIBED", current, { autoRenewStatus: 1 }, { signedDate: now + 500 })).status, 200);
    if (order === "refund-older-then-current") {
      assert.equal((await sendNotification("REFUND", refundOlder, { autoRenewStatus: 1 }, { signedDate: now + 1000 })).status, 200);
      assert.equal((await sendNotification("REFUND", refundCurrent, { autoRenewStatus: 1 }, { signedDate: now + 1500 })).status, 200);
    } else {
      assert.equal((await sendNotification("REFUND", refundCurrent, { autoRenewStatus: 1 }, { signedDate: now + 1000 })).status, 200);
      assert.equal((await sendNotification("REFUND", refundOlder, { autoRenewStatus: 1 }, { signedDate: now + 1500 })).status, 200);
    }
    assert.equal((await membership(acct.token)).state, "revoked");
    // Reverse only the older period: the current month is still refunded.
    const reverseOlder = makeTx({ id: older.transactionId, original: orig, token: acct.appAccountToken, purchase: older.purchaseDate, expires: older.expiresDate, signedDate: now + 2000 });
    assert.equal((await sendNotification("REFUND_REVERSED", reverseOlder, { autoRenewStatus: 1 }, { signedDate: now + 2000 })).status, 200);
    let m = await membership(acct.token);
    assert.equal(m.state, "revoked", `${order}: reversing the older period must not restore the refunded current month`);
    assert.equal(m.entitled, false);
    // Reverse the current period too: now the named period comes back.
    const reverseCurrent = makeTx({ id: current.transactionId, original: orig, token: acct.appAccountToken, purchase: current.purchaseDate, expires: current.expiresDate, signedDate: now + 3000 });
    assert.equal((await sendNotification("REFUND_REVERSED", reverseCurrent, { autoRenewStatus: 1 }, { signedDate: now + 3000 })).status, 200);
    m = await membership(acct.token);
    assert.equal(m.state, "active", `${order}: reversing the current period restores it`);
    assert.equal(m.entitled, true);
  }
});

async function deletedAccountPurchase(label, { purchase = now - 5 * DAY, expires = now + 25 * DAY } = {}) {
  const a = await newAccount(`r-${label}-a@example.test`);
  const b = await newAccount(`r-${label}-b@example.test`);
  const orig = `311-R-${label}`;
  const purchaseTx = makeTx({ id: `${orig}-tx1`, original: orig, token: a.appAccountToken, purchase, expires, signedDate: now + 100 });
  const bought = await call("/api/app/transactions", { method: "POST", token: a.token, body: { signedTransactions: [jws(purchaseTx)] } });
  assert.equal(bought.status, 200, `${label}: synthetic purchase failed: ` + bought.text.slice(0, 120));
  const del = await call("/api/app/delete", { method: "POST", token: a.token, body: { password: "strong-pass-311" } });
  assert.equal(del.status, 200, `${label}: synthetic account deletion failed`);
  assert.equal(database.prepare("SELECT user_id FROM apple_subscriptions WHERE original_transaction_id = ?").get(orig).user_id, null);
  return { a, b, orig, purchaseTx };
}

test("restore after deletion: the first restore succeeds for the new account", async () => {
  const { b, orig, purchaseTx } = await deletedAccountPurchase("first");
  const restoreTx = { ...purchaseTx, signedDate: now + 2000 };
  const restored = await call("/api/app/transactions", { method: "POST", token: b.token, body: { signedTransactions: [jws(restoreTx)] } });
  assert.equal(restored.status, 200, "the deleted subscriber's new account must be able to restore");
  assert.equal(restored.data.membership.entitled, true);
  assert.equal(database.prepare("SELECT user_id FROM apple_subscriptions WHERE original_transaction_id = ?").get(orig).user_id, b.account.id);
});

test("restore after deletion: the same account can send the same purchase again", async () => {
  const { b, orig, purchaseTx } = await deletedAccountPurchase("repeat");
  const first = await call("/api/app/transactions", { method: "POST", token: b.token, body: { signedTransactions: [jws({ ...purchaseTx, signedDate: now + 2000 })] } });
  assert.equal(first.status, 200);
  const again = await call("/api/app/transactions", { method: "POST", token: b.token, body: { signedTransactions: [jws({ ...purchaseTx, signedDate: now + 2500 })] } });
  assert.equal(again.status, 200, "sending the same restored purchase again must not return 409");
  assert.equal(again.data.membership.entitled, true);
  assert.equal(new Date(again.data.membership.expiresAt).getTime(), purchaseTx.expiresDate);
  assert.equal(database.prepare("SELECT user_id FROM apple_subscriptions WHERE original_transaction_id = ?").get(orig).user_id, b.account.id);
});

test("restore after deletion: the same account's app can send a renewal the server missed", async () => {
  const { a, b, orig, purchaseTx } = await deletedAccountPurchase("renewal");
  const first = await call("/api/app/transactions", { method: "POST", token: b.token, body: { signedTransactions: [jws({ ...purchaseTx, signedDate: now + 2000 })] } });
  assert.equal(first.status, 200);
  const renewalTx = makeTx({ id: `${orig}-tx2`, original: orig, token: a.appAccountToken,
    purchase: now - 5 * DAY, expires: now + 55 * DAY, signedDate: now + 3000 });
  const renewed = await call("/api/app/transactions", { method: "POST", token: b.token, body: { signedTransactions: [jws(renewalTx)] } });
  assert.equal(renewed.status, 200, "the app's restore route must accept a missed renewal with the old token");
  assert.equal(renewed.data.membership.entitled, true);
  assert.equal(new Date(renewed.data.membership.expiresAt).getTime(), now + 55 * DAY, "access must run to the renewed date");
});

test("restore after deletion: a first restore with two periods succeeds in either order", async () => {
  for (const order of ["older-first", "newer-first"]) {
    const { a, b, orig } = await deletedAccountPurchase(`two-${order}`, { purchase: now - 40 * DAY, expires: now - 10 * DAY });
    const older = makeTx({ id: `${orig}-tx1`, original: orig, token: a.appAccountToken, purchase: now - 40 * DAY, expires: now - 10 * DAY, signedDate: now + 2500 });
    const newer = makeTx({ id: `${orig}-tx2`, original: orig, token: a.appAccountToken, purchase: now - 10 * DAY, expires: now + 20 * DAY, signedDate: now + 2600 });
    const list = order === "older-first" ? [older, newer] : [newer, older];
    const restored = await call("/api/app/transactions", { method: "POST", token: b.token, body: { signedTransactions: list.map(jws) } });
    assert.equal(restored.status, 200, `${order}: a first restore with two periods must not return 409`);
    assert.equal(restored.data.membership.entitled, true);
    assert.equal(new Date(restored.data.membership.expiresAt).getTime(), now + 20 * DAY, `${order}: access runs to the newest period end`);
  }
});

test("a later expiry on the same transaction extends access (both arrival orders)", async () => {
  for (const order of ["original-then-extended", "extended-then-original"]) {
    const acct = await newAccount(`ext-${order}@example.test`);
    const orig = `311-EXT-${order}`;
    const original = makeTx({ id: `${orig}-tx1`, original: orig, token: acct.appAccountToken, purchase: now - 5 * DAY, expires: now + 10 * DAY, signedDate: now + 100 });
    const extended = makeTx({ id: `${orig}-tx1`, original: orig, token: acct.appAccountToken, purchase: original.purchaseDate, expires: now + 40 * DAY, signedDate: now + 2000 });
    if (order === "original-then-extended") {
      assert.equal((await sendNotification("SUBSCRIBED", original, { autoRenewStatus: 1 }, { signedDate: now + 100 })).status, 200);
      assert.equal(new Date((await membership(acct.token)).expiresAt).getTime(), now + 10 * DAY);
      assert.equal((await sendNotification("RENEWAL_EXTENDED", extended, { autoRenewStatus: 1 }, { signedDate: now + 2000 })).status, 200);
    } else {
      assert.equal((await sendNotification("RENEWAL_EXTENDED", extended, { autoRenewStatus: 1 }, { signedDate: now + 2000 })).status, 200);
      assert.equal((await sendNotification("SUBSCRIBED", original, { autoRenewStatus: 1 }, { signedDate: now + 100 })).status, 200);
    }
    const m = await membership(acct.token);
    assert.equal(m.state, "active", order);
    assert.equal(m.entitled, true, order);
    assert.equal(new Date(m.expiresAt).getTime(), now + 40 * DAY, `${order}: the later expiry on the same transaction must be kept`);
  }
});

test("after account deletion the subscriber can restore to a new account; another account still cannot claim it", async () => {
  for (const order of ["delete-then-restore", "delete-notify-then-restore"]) {
    const a = await newAccount(`d4a-${order}@example.test`);
    const b = await newAccount(`d4b-${order}@example.test`);
    const c = await newAccount(`d4c-${order}@example.test`);
    const orig = `311-D4-${order}`;
    const purchase = makeTx({ id: `${orig}-tx1`, original: orig, token: a.appAccountToken, offer: 1, purchase: now - 2 * DAY, expires: now + 28 * DAY, signedDate: now + 100 });
    const bought = await call("/api/app/transactions", { method: "POST", token: a.token, body: { signedTransactions: [jws(purchase)] } });
    assert.equal(bought.status, 200);
    assert.equal(bought.data.membership.state, "trial");
    // Someone else cannot claim it while A is linked and active.
    const steal = await call("/api/app/transactions", { method: "POST", token: b.token, body: { signedTransactions: [jws({ ...purchase, signedDate: now + 300 })] } });
    assert.equal(steal.status, 409);
    assert.equal((await membership(b.token)).state, "none");
    // A deletes the account; the subscription row is kept unlinked.
    const del = await call("/api/app/delete", { method: "POST", token: a.token, body: { password: "strong-pass-311" } });
    assert.equal(del.status, 200);
    assert.equal(del.data.deleted, true);
    assert.equal(database.prepare("SELECT user_id FROM apple_subscriptions WHERE original_transaction_id = ?").get(orig).user_id, null);
    if (order === "delete-notify-then-restore") {
      // Apple's renewal message for the old token arrives after deletion.
      const renewed = makeTx({ id: `${orig}-tx2`, original: orig, token: a.appAccountToken, offer: 1, purchase: now - 2 * DAY, expires: now + 58 * DAY, signedDate: now + 1000 });
      assert.equal((await sendNotification("DID_RENEW", renewed, { autoRenewStatus: 1 }, { signedDate: now + 1000 })).status, 200);
      assert.equal(database.prepare("SELECT user_id FROM apple_subscriptions WHERE original_transaction_id = ?").get(orig).user_id, null);
    }
    // The new account restores the still-active purchase, which carries the old account token.
    const restoreTx = order === "delete-notify-then-restore"
      ? makeTx({ id: `${orig}-tx2`, original: orig, token: a.appAccountToken, offer: 1, purchase: now - 2 * DAY, expires: now + 58 * DAY, signedDate: now + 2000 })
      : makeTx({ id: `${orig}-tx1`, original: orig, token: a.appAccountToken, offer: 1, purchase: now - 2 * DAY, expires: now + 28 * DAY, signedDate: now + 2000 });
    const restored = await call("/api/app/transactions", { method: "POST", token: b.token, body: { signedTransactions: [jws(restoreTx)] } });
    assert.equal(restored.status, 200, `${order}: the deleted subscriber's new account must be able to restore`);
    assert.equal(restored.data.membership.entitled, true);
    assert.equal(database.prepare("SELECT user_id FROM apple_subscriptions WHERE original_transaction_id = ?").get(orig).user_id, b.account.id);
    // Someone else still cannot claim it now that it is linked to B.
    const stealAgain = await call("/api/app/transactions", { method: "POST", token: c.token, body: { signedTransactions: [jws({ ...restoreTx, signedDate: now + 3000 })] } });
    assert.equal(stealAgain.status, 409);
    assert.equal((await membership(c.token)).state, "none");
  }
});

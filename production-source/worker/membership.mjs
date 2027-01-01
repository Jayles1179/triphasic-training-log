// --- CGA Athletics iOS membership (App Store subscriptions) ----------------
// Concatenated into the Worker bundle by scripts/build.mjs, ahead of
// worker/index.mjs (no import/export lines: this file shares the bundle's
// scope). It adds, without changing how coach-issued PIN members work:
//
//  * App accounts: customers who sign up in the iOS app with an email and
//    password. They are ordinary member accounts (same accounts row, same
//    journals, same PAR-Q+ screening, same age gate) marked source = 'app'.
//  * Apple subscriptions: StoreKit 2 signed transactions (sent by the app
//    after a purchase or restore) and App Store Server Notifications V2
//    (sent by Apple) are verified here — JWS signature, the x5c chain up
//    to Apple Root CA - G3 (embedded below), Apple's marker extensions,
//    the bundle id and the product id — before anything is stored. Paid
//    access is NEVER granted on the app's word: only on a verified,
//    Apple-signed transaction.
//  * Membership state for an app account is derived from the stored
//    verified records: none, trial, active, cancelled_active, grace,
//    billing_retry, expired, revoked. Trial, active, cancelled_active
//    and grace are entitled; the rest are not. An app account without an
//    entitled membership keeps its journal, history and account controls
//    but cannot open training (see membershipGate in worker/index.mjs).
//  * Account deletion: removes the account and every training record;
//    the verified subscription row is kept without its account link
//    (financial record, no personal data). Deleting a CGA account does not
//    cancel an Apple subscription — the app and the API say so.

const APP_BUNDLE_ID = "fit.cgaathletics.app";
const MEMBERSHIP_PRODUCT_ID = "fit.cgaathletics.membership.monthly";
const MEMBERSHIP_PRICE_USD = 7.99;
const APPLE_COMMISSION = 0.15; // App Store Small Business Program rate
// Apple Root CA - G3, DER, from https://www.apple.com/certificateauthority/
// SHA-256 fingerprint 63343ABFB89A6A03EBB57E9B3F5FA7BE7C4F5C756F3017B3A8C488C3653E9179
const APPLE_ROOT_CA_G3_B64 =
  "MIICQzCCAcmgAwIBAgIILcX8iNLFS5UwCgYIKoZIzj0EAwMwZzEbMBkGA1UEAwwSQXBwbGUgUm9vdCBDQSAtIEczMSYwJAYDVQQLDB1BcHBsZSBDZXJ0aWZpY2F0aW9uIEF1dGhvcml0eTETMBEGA1UECgwKQXBwbGUgSW5jLjELMAkGA1UEBhMCVVMwHhcNMTQwNDMwMTgxOTA2WhcNMzkwNDMwMTgxOTA2WjBnMRswGQYDVQQDDBJBcHBsZSBSb290IENBIC0gRzMxJjAkBgNVBAsMHUFwcGxlIENlcnRpZmljYXRpb24gQXV0aG9yaXR5MRMwEQYDVQQKDApBcHBsZSBJbmMuMQswCQYDVQQGEwJVUzB2MBAGByqGSM49AgEGBSuBBAAiA2IABJjpLz1AcqTtkyJygRMc3RCV8cWjTnHcFBbZDuWmBSp3ZHtfTjjTuxxEtX/1H7YyYl3J6YRbTzBPEVoA/VhYDKX1DyxNB0cTddqXl5dvMVztK517IDvYuVTZXpmkOlEKMaNCMEAwHQYDVR0OBBYEFLuw3qFYM4iapIqZ3r6966/ayySrMA8GA1UdEwEB/wQFMAMBAf8wDgYDVR0PAQH/BAQDAgEGMAoGCCqGSM49BAMDA2gAMGUCMQCD6cHEFl4aXTQY2e3v9GwOAEZLuN+yRhHFD/3meoyhpmvOwgPUnPWTxnS4at+qIxUCMG1mihDK1A3UT82NQz60imOlM27jbdoXt2QfyFMm+YhidDkLF1vLUagM6BgD56KyKA==";
// OIDs used below.
const OID = {
  ecPublicKey:"1.2.840.10045.2.1", p256:"1.2.840.10045.3.1.7", p384:"1.3.132.0.34",
  ecdsaSha256:"1.2.840.10045.4.3.2", ecdsaSha384:"1.2.840.10045.4.3.3",
  appleLeaf:"1.2.840.113635.100.6.11.1", appleIntermediate:"1.2.840.113635.100.6.2.1"
};

// ---- Minimal DER reader (only what X.509 chain checks need) ----
function derRead(bytes, offset = 0) {
  const tag = bytes[offset];
  let length = bytes[offset + 1];
  let header = 2;
  if (length & 0x80) {
    const count = length & 0x7f;
    if (count < 1 || count > 4) throw new Error("DER length");
    length = 0;
    for (let i = 0; i < count; i++) length = length * 256 + bytes[offset + 2 + i];
    header += count;
  }
  const start = offset + header;
  const end = start + length;
  if (end > bytes.length) throw new Error("DER overrun");
  return {tag, start, end, header, offset, raw:bytes.subarray(offset, end), body:bytes.subarray(start, end)};
}
function derChildren(bytes, node) {
  const out = [];
  let at = node.start;
  while (at < node.end) {
    const child = derRead(bytes, at);
    out.push(child);
    at = child.end;
  }
  return out;
}
function oidString(body) {
  const parts = [Math.floor(body[0] / 40), body[0] % 40];
  let value = 0;
  for (let i = 1; i < body.length; i++) {
    value = value * 128 + (body[i] & 0x7f);
    if (!(body[i] & 0x80)) { parts.push(value); value = 0; }
  }
  return parts.join(".");
}
function derTime(node, bytes) {
  const text = new TextDecoder().decode(bytes.subarray(node.start, node.end));
  // UTCTime YYMMDDHHMMSSZ or GeneralizedTime YYYYMMDDHHMMSSZ
  const full = node.tag === 0x17 ? (Number(text.slice(0, 2)) >= 50 ? "19" : "20") + text : text;
  return Date.UTC(+full.slice(0, 4), +full.slice(4, 6) - 1, +full.slice(6, 8),
    +full.slice(8, 10), +full.slice(10, 12), +full.slice(12, 14));
}
function parseCertificate(der) {
  const root = derRead(der, 0);
  const [tbs, sigAlg, sigValue] = derChildren(der, root);
  const tbsParts = derChildren(der, tbs);
  let i = 0;
  if (tbsParts[0].tag === 0xa0) i++; // explicit version
  i++; // serial
  i++; // signature algorithm (inner)
  i++; // issuer
  const validity = derChildren(der, tbsParts[i++]);
  i++; // subject
  const spki = tbsParts[i++];
  const spkiAlg = derChildren(der, derChildren(der, spki)[0]);
  const curveOid = spkiAlg[1] && spkiAlg[1].tag === 0x06 ? oidString(spkiAlg[1].body) : "";
  const extensionOids = [];
  for (; i < tbsParts.length; i++) {
    if (tbsParts[i].tag !== 0xa3) continue;
    const extSeq = derChildren(der, tbsParts[i])[0];
    for (const ext of derChildren(der, extSeq)) {
      const first = derChildren(der, ext)[0];
      if (first.tag === 0x06) extensionOids.push(oidString(first.body));
    }
  }
  return {
    der, tbs:tbs.raw, spki:spki.raw, curveOid,
    signatureAlg:oidString(derChildren(der, sigAlg)[0].body),
    // BIT STRING: first content byte is the unused-bit count.
    signature:sigValue.body.subarray(1),
    notBefore:derTime(validity[0], der), notAfter:derTime(validity[1], der),
    extensionOids
  };
}
// DER ECDSA-Sig-Value (SEQUENCE {r INTEGER, s INTEGER}) -> raw r||s.
function ecdsaDerToRaw(sig, size) {
  const seq = derRead(sig, 0);
  const [r, s] = derChildren(sig, seq);
  const fit = value => {
    let v = value.body;
    while (v.length > size && v[0] === 0) v = v.subarray(1);
    if (v.length > size) throw new Error("ECDSA integer too long");
    const out = new Uint8Array(size);
    out.set(v, size - v.length);
    return out;
  };
  const raw = new Uint8Array(size * 2);
  raw.set(fit(r), 0);
  raw.set(fit(s), size);
  return raw;
}
const curveFor = oid => oid === OID.p256 ? {name:"P-256", size:32} : oid === OID.p384 ? {name:"P-384", size:48} : null;
async function importEcKey(cert) {
  const curve = curveFor(cert.curveOid);
  if (!curve) throw new Error("Unsupported certificate key");
  return {curve, key:await crypto.subtle.importKey("spki", cert.spki, {name:"ECDSA", namedCurve:curve.name}, false, ["verify"])};
}
async function certSignedBy(child, issuer) {
  const hash = child.signatureAlg === OID.ecdsaSha256 ? "SHA-256" : child.signatureAlg === OID.ecdsaSha384 ? "SHA-384" : null;
  if (!hash) return false;
  const {curve, key} = await importEcKey(issuer);
  return crypto.subtle.verify({name:"ECDSA", hash}, key, ecdsaDerToRaw(child.signature, curve.size), child.tbs);
}
const b64ToBytes = value => Uint8Array.from(atob(value), ch => ch.charCodeAt(0));
const b64urlToBytes = value => b64ToBytes(value.replaceAll("-", "+").replaceAll("_", "/") + "===".slice((value.length + 3) % 4));
const bytesEqual = (a, b) => a.length === b.length && a.every((byte, index) => byte === b[index]);

// Verify an Apple-signed JWS (StoreKit 2 transaction, renewal info, or a
// V2 notification payload). Returns the decoded payload, or throws.
// trustedRoots: DER Uint8Arrays; production uses only Apple Root CA - G3.
async function verifyAppleJws(jws, trustedRoots, now = Date.now()) {
  if (typeof jws !== "string" || jws.length > 65536) throw new Error("JWS missing");
  const parts = jws.split(".");
  if (parts.length !== 3) throw new Error("JWS format");
  const header = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[0])));
  if (header.alg !== "ES256") throw new Error("JWS algorithm");
  if (!Array.isArray(header.x5c) || header.x5c.length !== 3) throw new Error("JWS chain");
  const ders = header.x5c.map(b64ToBytes);
  if (!trustedRoots.some(root => bytesEqual(root, ders[2]))) throw new Error("Untrusted root");
  const [leaf, intermediate, root] = ders.map(parseCertificate);
  const payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[1])));
  // Chain validity is judged at the payload's signing time when present
  // (Apple's own libraries do the same), otherwise now.
  const at = Number.isFinite(payload.signedDate) ? payload.signedDate : now;
  for (const cert of [leaf, intermediate, root]) {
    if (at < cert.notBefore || at > cert.notAfter) throw new Error("Certificate expired");
  }
  if (!leaf.extensionOids.includes(OID.appleLeaf)) throw new Error("Leaf is not an App Store signing certificate");
  if (!intermediate.extensionOids.includes(OID.appleIntermediate)) throw new Error("Intermediate is not Apple WWDR");
  if (!await certSignedBy(intermediate, root)) throw new Error("Intermediate signature");
  if (!await certSignedBy(leaf, intermediate)) throw new Error("Leaf signature");
  const {key} = await importEcKey(leaf);
  const signature = b64urlToBytes(parts[2]);
  if (signature.length !== 64) throw new Error("JWS signature size");
  const ok = await crypto.subtle.verify({name:"ECDSA", hash:"SHA-256"}, key, signature,
    textEncoder.encode(parts[0] + "." + parts[1]));
  if (!ok) throw new Error("JWS signature");
  return payload;
}
// Production trusts Apple Root CA - G3 only. APPLE_TEST_ROOT_CA (base64
// DER) exists for the local test harness, which signs with its own CA; it
// is never set on the production Worker.
const trustedAppleRoots = env => [b64ToBytes(APPLE_ROOT_CA_G3_B64),
  ...(env.APPLE_TEST_ROOT_CA ? [b64ToBytes(env.APPLE_TEST_ROOT_CA)] : [])];

// ---- Schema (additive; created on first use like the other tables) ----
let membershipEnsured = false;
async function ensureMembership(env) {
  if (membershipEnsured) return;
  await ensureAccounts(env);
  const columns = (await env.DB.prepare("PRAGMA table_info(accounts)").all()).results.map(row => row.name);
  if (!columns.includes("source")) await env.DB.prepare("ALTER TABLE accounts ADD COLUMN source TEXT NOT NULL DEFAULT 'coach'").run();
  if (!columns.includes("app_account_token")) await env.DB.prepare("ALTER TABLE accounts ADD COLUMN app_account_token TEXT").run();
  if (!columns.includes("test_account")) await env.DB.prepare("ALTER TABLE accounts ADD COLUMN test_account INTEGER NOT NULL DEFAULT 0").run();
  for (const sql of [
    `CREATE TABLE IF NOT EXISTS app_logins (
      user_id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, password_hash TEXT NOT NULL,
      salt TEXT NOT NULL, created_at TEXT NOT NULL, failed_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until INTEGER NOT NULL DEFAULT 0)`,
    `CREATE TABLE IF NOT EXISTS apple_subscriptions (
      original_transaction_id TEXT PRIMARY KEY, user_id TEXT, product_id TEXT NOT NULL,
      environment TEXT NOT NULL, latest_transaction_id TEXT NOT NULL, purchase_date INTEGER,
      expires_at INTEGER, is_trial INTEGER NOT NULL DEFAULT 0, ever_trial INTEGER NOT NULL DEFAULT 0,
      paid_periods INTEGER NOT NULL DEFAULT 0, auto_renew INTEGER NOT NULL DEFAULT 1,
      billing_retry INTEGER NOT NULL DEFAULT 0, grace_expires_at INTEGER, revoked_at INTEGER,
      revocation_reason INTEGER, signed_date INTEGER NOT NULL DEFAULT 0, last_checked_at INTEGER,
      updated_at TEXT NOT NULL)`,
    "CREATE INDEX IF NOT EXISTS apple_subscriptions_user ON apple_subscriptions (user_id)",
    `CREATE TABLE IF NOT EXISTS apple_transactions (
      transaction_id TEXT PRIMARY KEY, original_transaction_id TEXT NOT NULL, offer_type INTEGER,
      purchase_date INTEGER, expires_at INTEGER, environment TEXT NOT NULL, recorded_at TEXT NOT NULL,
      revoked_at INTEGER, revocation_reason INTEGER, signed_date INTEGER NOT NULL DEFAULT 0)`,
    `CREATE TABLE IF NOT EXISTS apple_notifications (
      notification_uuid TEXT PRIMARY KEY, notification_type TEXT NOT NULL, subtype TEXT,
      original_transaction_id TEXT, environment TEXT, received_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS onboarding_assessments (
      user_id TEXT PRIMARY KEY, answers TEXT NOT NULL CHECK (json_valid(answers)),
      program TEXT, result TEXT NOT NULL CHECK (json_valid(result)), created_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS app_handoffs (
      token_hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires_at INTEGER NOT NULL)`,
    // "About you" (master mandate §1): one private row per account, metric.
    `CREATE TABLE IF NOT EXISTS member_profiles (
      user_id TEXT PRIMARY KEY, profile TEXT NOT NULL CHECK (json_valid(profile)), updated_at TEXT NOT NULL)`,
    `CREATE TABLE IF NOT EXISTS support_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT, created_at TEXT NOT NULL, user_id TEXT,
      contact TEXT NOT NULL, topic TEXT NOT NULL, message TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0)`
  ]) await env.DB.prepare(sql).run();
  // Issue #311: refunds are tracked per transaction. Add the columns to a
  // pre-existing table and carry a legacy subscription refund flag over to the
  // transaction it recorded as latest.
  const subColumns = (await env.DB.prepare("PRAGMA table_info(apple_subscriptions)").all()).results.map(row => row.name);
  if (!subColumns.includes("last_checked_at")) await env.DB.prepare("ALTER TABLE apple_subscriptions ADD COLUMN last_checked_at INTEGER").run();
  const txColumns = (await env.DB.prepare("PRAGMA table_info(apple_transactions)").all()).results.map(row => row.name);
  if (!txColumns.includes("revoked_at")) await env.DB.prepare("ALTER TABLE apple_transactions ADD COLUMN revoked_at INTEGER").run();
  if (!txColumns.includes("revocation_reason")) await env.DB.prepare("ALTER TABLE apple_transactions ADD COLUMN revocation_reason INTEGER").run();
  if (!txColumns.includes("signed_date")) await env.DB.prepare("ALTER TABLE apple_transactions ADD COLUMN signed_date INTEGER NOT NULL DEFAULT 0").run();
  await env.DB.prepare(`UPDATE apple_transactions
      SET revoked_at = (SELECT s.revoked_at FROM apple_subscriptions s WHERE s.latest_transaction_id = apple_transactions.transaction_id),
          revocation_reason = (SELECT s.revocation_reason FROM apple_subscriptions s WHERE s.latest_transaction_id = apple_transactions.transaction_id)
      WHERE revoked_at IS NULL
        AND transaction_id IN (SELECT latest_transaction_id FROM apple_subscriptions WHERE revoked_at IS NOT NULL)`).run();
  membershipEnsured = true;
}

// ---- Membership state ----
const ENTITLED_STATES = new Set(["trial", "active", "cancelled_active", "grace"]);
function subscriptionState(row, now = Date.now()) {
  if (!row) return "none";
  if (row.revoked_at) return "revoked";
  if (row.expires_at && row.expires_at > now) return row.is_trial ? "trial" : row.auto_renew ? "active" : "cancelled_active";
  if (row.grace_expires_at && row.grace_expires_at > now) return "grace";
  if (row.billing_retry) return "billing_retry";
  return "expired";
}
const STATE_RANK = {trial:6, active:6, grace:5, cancelled_active:5, billing_retry:3, expired:2, revoked:1, refunded:1, disputed:1, none:0};
// Effective Apple period from per-transaction rows (Issue #311). Each
// transaction is one period. A refund belongs only to the transaction Apple
// names. Access comes from the newest period (highest expires_at) that is not
// refunded; when the newest period is refunded and no older unrefunded period
// is still active, the subscription reads as revoked.
function effectiveApplePeriod(row, periods, now = Date.now()) {
  if (!Array.isArray(periods) || !periods.length) return row;
  const ordered = [...periods].sort((a, b) => Number(b.expires_at ?? 0) - Number(a.expires_at ?? 0));
  const newest = ordered[0];
  const activeUnrefunded = ordered.find(period => !period.revoked_at && Number(period.expires_at ?? 0) > now);
  let effective = null;
  if (!newest.revoked_at) effective = newest;
  else if (activeUnrefunded) effective = activeUnrefunded;
  if (!effective) {
    return {...row, revoked_at:newest.revoked_at, revocation_reason:newest.revocation_reason ?? null,
      latest_transaction_id:newest.transaction_id,
      expires_at:Number(newest.expires_at ?? 0) || row.expires_at,
      is_trial:newest.offer_type === 1 ? 1 : 0};
  }
  return {...row, revoked_at:null, revocation_reason:null,
    latest_transaction_id:effective.transaction_id,
    expires_at:Number(effective.expires_at ?? 0) || row.expires_at,
    is_trial:effective.offer_type === 1 ? 1 : 0};
}
// Sandbox gating (Issue #311 owner policy): a Sandbox purchase grants paid
// access only to an account explicitly designated as a test or App Review
// account (accounts.test_account = 1). Ordinary production accounts never
// get paid access from a Sandbox transaction, even if an old row is linked.
async function sandboxAllowedFor(env, userId) {
  if (!userId) return false;
  const row = await env.DB.prepare("SELECT test_account FROM accounts WHERE user_id = ?").bind(userId).first();
  return Number(row?.test_account) === 1;
}
async function membershipFor(env, userId, now = Date.now()) {
  await ensureMembership(env);
  const account = await env.DB.prepare("SELECT test_account FROM accounts WHERE user_id = ?").bind(userId).first();
  const allowSandbox = Number(account?.test_account) === 1;
  const {results} = await env.DB.prepare(
    "SELECT * FROM apple_subscriptions WHERE user_id = ? ORDER BY expires_at DESC").bind(userId).all();
  let best = null, bestState = "none";
  for (const stored of results) {
    // Fail closed: a Sandbox subscription row linked to an ordinary account
    // is ignored on read and can never grant access.
    if (stored.environment !== "Production" && !allowSandbox) continue;
    let row = stored;
    try {
      const {results:periods} = await env.DB.prepare(
        "SELECT * FROM apple_transactions WHERE original_transaction_id = ? ORDER BY expires_at DESC").bind(stored.original_transaction_id).all();
      row = effectiveApplePeriod(stored, periods, now);
    } catch { row = stored; }
    const state = subscriptionState(row, now);
    if (!best || STATE_RANK[state] > STATE_RANK[bestState]) { best = row; bestState = state; }
  }
  const web = await webMembershipFor(env, userId, now);
  if (web && web.state !== "none" && (!best || STATE_RANK[web.state] > STATE_RANK[bestState])) {
    return {...web, entitled:ENTITLED_STATES.has(web.state) || WEB_ENTITLED_STATES.has(web.state)};
  }
  return {
    state:bestState, entitled:ENTITLED_STATES.has(bestState),
    provider:best ? "apple" : null,
    productId:best?.product_id ?? null, environment:best?.environment ?? null,
    expiresAt:best?.expires_at ? new Date(best.expires_at).toISOString() : null,
    graceExpiresAt:best?.grace_expires_at ? new Date(best.grace_expires_at).toISOString() : null,
    autoRenew:best ? !!best.auto_renew : null,
    trial:bestState === "trial"
  };
}

// Apply one verified transaction (and, when Apple sent it, the verified
// renewal info) to the stored subscription. Periods are kept per transaction
// (Issue #311): a refund applies only to the transaction it names, and
// access comes from the newest period that is not refunded. Out-of-order
// deliveries are harmless: older signed data never overwrites newer.
async function applyVerifiedTransaction(env, tx, renewal, userId, signedDate, options = {}) {
  if (tx.bundleId !== APP_BUNDLE_ID) throw Object.assign(new Error("Wrong app"), {status:400});
  if (tx.productId !== MEMBERSHIP_PRODUCT_ID) throw Object.assign(new Error("Unknown product"), {status:400});
  const original = String(tx.originalTransactionId);
  const txId = String(tx.transactionId);
  const environment = tx.environment === "Production" ? "Production" : "Sandbox";
  const now = new Date().toISOString();
  const stamp = Number(signedDate ?? tx.signedDate ?? 0);
  const existing = await env.DB.prepare("SELECT * FROM apple_subscriptions WHERE original_transaction_id = ?").bind(original).first();
  // Sandbox gating (Issue #311 owner policy): a Sandbox transaction grants
  // access only to an account marked as a test or App Review account
  // (test_account = 1). For any other account the verified record is kept,
  // but left unlinked, so it can never unlock paid access (fail closed).
  if (environment !== "Production") {
    const candidate = userId ?? existing?.user_id ?? null;
    if (!candidate || !(await sandboxAllowedFor(env, candidate))) {
      if (existing?.user_id) {
        await env.DB.prepare("UPDATE apple_subscriptions SET user_id = NULL WHERE original_transaction_id = ?").bind(original).run();
        existing.user_id = null;
      }
      userId = null;
    }
  }
  if (existing && existing.user_id && userId && existing.user_id !== userId) {
    throw Object.assign(new Error("This Apple subscription is already linked to a different CGA account."), {status:409});
  }
  const owner = userId ?? existing?.user_id ?? null;
  // Keep one row per period. Refund state lives on the transaction Apple names
  // (a refund notification carries revocationDate on that transaction); an
  // older signed copy never clears a newer refund or reversal.
  await env.DB.prepare(`INSERT INTO apple_transactions
      (transaction_id, original_transaction_id, offer_type, purchase_date, expires_at, environment, recorded_at, revoked_at, revocation_reason, signed_date)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(transaction_id) DO UPDATE SET
      expires_at = CASE WHEN excluded.signed_date >= apple_transactions.signed_date THEN excluded.expires_at ELSE apple_transactions.expires_at END,
      revoked_at = CASE WHEN excluded.signed_date >= apple_transactions.signed_date THEN excluded.revoked_at ELSE apple_transactions.revoked_at END,
      revocation_reason = CASE WHEN excluded.signed_date >= apple_transactions.signed_date THEN excluded.revocation_reason ELSE apple_transactions.revocation_reason END,
      signed_date = MAX(apple_transactions.signed_date, excluded.signed_date)`).bind(txId, original,
    tx.offerType ?? null, tx.purchaseDate ?? null, tx.expiresDate ?? null, environment, now,
    tx.revocationDate ?? null, tx.revocationReason ?? null, stamp).run();
  const counts = await env.DB.prepare(`SELECT
      SUM(CASE WHEN offer_type = 1 THEN 1 ELSE 0 END) AS trials,
      SUM(CASE WHEN offer_type IS NULL OR offer_type <> 1 THEN 1 ELSE 0 END) AS paid
    FROM apple_transactions WHERE original_transaction_id = ?`).bind(original).first();
  const isNewer = !existing || stamp >= Number(existing.signed_date) ||
    Number(tx.expiresDate ?? 0) > Number(existing.expires_at ?? 0);
  const {results:periods} = await env.DB.prepare(
    "SELECT * FROM apple_transactions WHERE original_transaction_id = ? ORDER BY expires_at DESC, purchase_date DESC").bind(original).all();
  const meta = existing && !isNewer ? {
    user_id:owner, product_id:existing.product_id, environment:existing.environment,
    latest_transaction_id:existing.latest_transaction_id, purchase_date:existing.purchase_date,
    expires_at:existing.expires_at, is_trial:existing.is_trial,
    ever_trial:Number(counts?.trials ?? 0) > 0 ? 1 : (existing.ever_trial ?? 0),
    paid_periods:Number(counts?.paid ?? 0),
    auto_renew:existing.auto_renew, billing_retry:existing.billing_retry,
    grace_expires_at:existing.grace_expires_at, revoked_at:existing.revoked_at,
    revocation_reason:existing.revocation_reason, signed_date:existing.signed_date
  } : {
    user_id:owner, product_id:tx.productId, environment,
    latest_transaction_id:existing?.latest_transaction_id ?? txId,
    purchase_date:existing?.purchase_date ?? tx.originalPurchaseDate ?? tx.purchaseDate ?? null,
    expires_at:existing?.expires_at ?? null,
    is_trial:existing?.is_trial ?? 0,
    ever_trial:Number(counts?.trials ?? 0) > 0 ? 1 : (existing?.ever_trial ?? 0),
    paid_periods:Number(counts?.paid ?? 0),
    auto_renew:renewal ? (renewal.autoRenewStatus === 1 ? 1 : 0) : (existing?.auto_renew ?? 1),
    billing_retry:renewal ? (renewal.isInBillingRetryPeriod ? 1 : 0) : (existing?.billing_retry ?? 0),
    grace_expires_at:renewal ? (renewal.gracePeriodExpiresDate ?? null) : (existing?.grace_expires_at ?? null),
    revoked_at:existing?.revoked_at ?? null, revocation_reason:existing?.revocation_reason ?? null,
    signed_date:Math.max(stamp, Number(existing?.signed_date ?? 0))
  };
  const row = effectiveApplePeriod(meta, periods, Date.now());
  await env.DB.prepare(`INSERT INTO apple_subscriptions (original_transaction_id, user_id, product_id,
      environment, latest_transaction_id, purchase_date, expires_at, is_trial, ever_trial, paid_periods,
      auto_renew, billing_retry, grace_expires_at, revoked_at, revocation_reason, signed_date, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(original_transaction_id) DO UPDATE SET user_id = excluded.user_id,
      product_id = excluded.product_id, environment = excluded.environment,
      latest_transaction_id = excluded.latest_transaction_id, purchase_date = excluded.purchase_date,
      expires_at = excluded.expires_at, is_trial = excluded.is_trial, ever_trial = excluded.ever_trial,
      paid_periods = excluded.paid_periods, auto_renew = excluded.auto_renew,
      billing_retry = excluded.billing_retry, grace_expires_at = excluded.grace_expires_at,
      revoked_at = excluded.revoked_at, revocation_reason = excluded.revocation_reason,
      signed_date = excluded.signed_date, updated_at = excluded.updated_at`)
    .bind(original, row.user_id, row.product_id, row.environment, row.latest_transaction_id,
      row.purchase_date, row.expires_at, row.is_trial, row.ever_trial, row.paid_periods, row.auto_renew,
      row.billing_retry, row.grace_expires_at, row.revoked_at, row.revocation_reason, row.signed_date,
      now).run();
  // Reconciliation only updates an existing stored subscription, whose
  // conversion was recorded when it was first stored; skipping the
  // attribution lookups keeps the hourly run inside the D1 query budget.
  if (!options.skipAttribution) await attributionConversion(env, original, tx, row.user_id);
}
async function userForAppAccountToken(env, token) {
  if (typeof token !== "string" || !/^[0-9a-f-]{36}$/i.test(token)) return null;
  const row = await env.DB.prepare("SELECT user_id FROM accounts WHERE app_account_token = ?")
    .bind(token.toLowerCase()).first();
  return row?.user_id ?? null;
}

// ---- Missed-renewal catch-up: App Store Server API status check ----------
// Inactive until the owner provides an In-App Purchase key in the Worker
// environment (never in the repo or a request):
//   APPLE_APP_STORE_SERVER_ISSUER_ID
//   APPLE_APP_STORE_SERVER_KEY_ID
//   APPLE_APP_STORE_SERVER_PRIVATE_KEY (the .p8 contents)
// Without all three, reconcileAppleMemberships does nothing. When they are
// present it asks Apple for the current subscription status and applies only
// Apple-signed transactions through the same verification, per-period and
// Sandbox-gating path as notifications (Issue #311).
const APP_STORE_SERVER_API = "https://api.storekit.itunes.apple.com";
const APP_STORE_SERVER_API_SANDBOX = "https://api.storekit-sandbox.itunes.apple.com";
const RECONCILE_WINDOW_MS = 6 * 60 * 60 * 1000;
const RECONCILE_LOOKBACK_MS = 3 * 24 * 60 * 60 * 1000;
// Cloudflare's D1 limits page lists 50 D1 queries per Worker invocation on
// the Free plan (queries count per statement; only db.batch() counts as one).
// One hourly scheduled run uses about 4 baseline queries, 1 selection query,
// and about 5 queries per status check (applyVerifiedTransaction with the
// attribution lookups skipped). A batch of 4 uses about 25 queries, leaving
// room for the cold-start schema checks and staying under 50 even on the
// stricter documented cap (measured reports say 1,000, but do not rely on it).
const RECONCILE_BATCH = 4;
function appleServerApiConfigured(env) {
  return typeof env?.APPLE_APP_STORE_SERVER_ISSUER_ID === "string" && env.APPLE_APP_STORE_SERVER_ISSUER_ID.trim() !== "" &&
    typeof env?.APPLE_APP_STORE_SERVER_KEY_ID === "string" && env.APPLE_APP_STORE_SERVER_KEY_ID.trim() !== "" &&
    typeof env?.APPLE_APP_STORE_SERVER_PRIVATE_KEY === "string" && env.APPLE_APP_STORE_SERVER_PRIVATE_KEY.trim() !== "";
}
async function appleServerApiToken(env, now = Date.now()) {
  if (!appleServerApiConfigured(env)) return null;
  const pem = env.APPLE_APP_STORE_SERVER_PRIVATE_KEY.trim();
  const der = b64ToBytes(pem.replace(/-----(BEGIN|END) PRIVATE KEY-----/g, "").replace(/\s+/g, ""));
  const key = await crypto.subtle.importKey("pkcs8", der, {name:"ECDSA", namedCurve:"P-256"}, false, ["sign"]);
  const iat = Math.floor(now / 1000);
  const head = base64url(textEncoder.encode(JSON.stringify({alg:"ES256", kid:env.APPLE_APP_STORE_SERVER_KEY_ID.trim(), typ:"JWT"})));
  const claims = base64url(textEncoder.encode(JSON.stringify({
    iss:env.APPLE_APP_STORE_SERVER_ISSUER_ID.trim(), iat, exp:iat + 300,
    aud:"appstoreconnect-v1", bid:APP_BUNDLE_ID
  })));
  const signature = await crypto.subtle.sign({name:"ECDSA", hash:"SHA-256"}, key,
    textEncoder.encode(head + "." + claims));
  return head + "." + claims + "." + base64url(signature);
}
async function reconcileAppleSubscription(env, sub, token, roots, now = Date.now()) {
  const base = sub.environment === "Sandbox" ? APP_STORE_SERVER_API_SANDBOX : APP_STORE_SERVER_API;
  const response = await fetch(`${base}/inApps/v1/subscriptions/${encodeURIComponent(sub.latest_transaction_id)}`, {
    headers:{Authorization:"Bearer " + token, Accept:"application/json"}
  });
  if (!response.ok) return 0;
  let body;
  try { body = await response.json(); } catch { return 0; }
  if (body?.bundleId && body.bundleId !== APP_BUNDLE_ID) return 0;
  let applied = 0;
  for (const group of Array.isArray(body?.data) ? body.data : []) {
    for (const entry of Array.isArray(group?.lastTransactions) ? group.lastTransactions : []) {
      if (typeof entry?.signedTransactionInfo !== "string") continue;
      let tx, renewal = null;
      try {
        tx = await verifyAppleJws(entry.signedTransactionInfo, roots, now);
        if (typeof entry.signedRenewalInfo === "string") renewal = await verifyAppleJws(entry.signedRenewalInfo, roots, now);
      } catch { continue; }
      if (String(tx.originalTransactionId) !== String(sub.original_transaction_id)) continue;
      // Pass null, not the sub.user_id read before the Apple request: if the
      // account was deleted while the request was open, its stored link is
      // already NULL and must stay NULL (not be relinked to a deleted
      // account); a restore to a new account can then claim it (#311).
      await applyVerifiedTransaction(env, tx, renewal, null, tx.signedDate ?? now, {skipAttribution:true});
      applied++;
    }
  }
  return applied;
}
async function reconcileAppleMemberships(env, now = Date.now()) {
  if (!appleServerApiConfigured(env)) return {enabled:false, checked:0, applied:0, errors:0};
  await ensureMembership(env);
  let token;
  try { token = await appleServerApiToken(env, now); } catch { token = null; }
  if (!token) return {enabled:false, checked:0, applied:0, errors:0};
  const roots = trustedAppleRoots(env);
  // About to expire, recently expired, or in billing retry; auto-renew on;
  // linked; Production, or Sandbox only for designated test accounts.
  // Rotate by last-checked time so billing-retry rows never starve other
  // subscriptions when more than RECONCILE_BATCH rows match (Refs #311, #305).
  const {results} = await env.DB.prepare(`SELECT s.* FROM apple_subscriptions s
      LEFT JOIN accounts a ON a.user_id = s.user_id
      WHERE s.user_id IS NOT NULL AND s.auto_renew = 1
        AND (s.environment = 'Production' OR a.test_account = 1)
        AND (s.billing_retry = 1 OR (s.expires_at IS NOT NULL AND s.expires_at BETWEEN ? AND ?))
      ORDER BY COALESCE(s.last_checked_at, 0) ASC, s.expires_at ASC LIMIT ?`)
    .bind(now - RECONCILE_LOOKBACK_MS, now + RECONCILE_WINDOW_MS, RECONCILE_BATCH).all();
  let checked = 0, applied = 0, errors = 0;
  for (const sub of results) {
    checked++;
    try { applied += await reconcileAppleSubscription(env, sub, token, roots, now); }
    catch { errors++; }
    finally {
      // Record the check attempt even on failure so one failing row cannot
      // take a batch slot on every hourly run.
      try {
        await env.DB.prepare("UPDATE apple_subscriptions SET last_checked_at = ? WHERE original_transaction_id = ?")
          .bind(now, sub.original_transaction_id).run();
      } catch { /* never break the maintenance job */ }
    }
  }
  return {enabled:true, checked, applied, errors};
}

// POST /api/apple/notifications — App Store Server Notifications V2.
async function appleNotification(request, env) {
  if (request.method !== "POST") return json({error:"Method not allowed"}, 405);
  const source = await request.text();
  if (source.length > 200000) return json({error:"Too large"}, 413);
  let body;
  try { body = JSON.parse(source); } catch { return json({error:"Invalid JSON"}, 400); }
  await ensureMembership(env);
  const roots = trustedAppleRoots(env);
  let payload;
  try { payload = await verifyAppleJws(body?.signedPayload, roots); }
  catch { return json({error:"Signature verification failed"}, 401); }
  const uuid = String(payload.notificationUUID ?? "");
  if (!uuid) return json({error:"Missing notification id"}, 400);
  const seen = await env.DB.prepare("SELECT 1 AS seen FROM apple_notifications WHERE notification_uuid = ?").bind(uuid).first();
  if (seen) return json({ok:true, duplicate:true});
  const data = payload.data ?? {};
  if (data.bundleId && data.bundleId !== APP_BUNDLE_ID) return json({error:"Wrong app"}, 400);
  let original = null;
  if (data.signedTransactionInfo) {
    let tx, renewal = null;
    try {
      tx = await verifyAppleJws(data.signedTransactionInfo, roots);
      if (data.signedRenewalInfo) renewal = await verifyAppleJws(data.signedRenewalInfo, roots);
    } catch { return json({error:"Signature verification failed"}, 401); }
    original = String(tx.originalTransactionId);
    // A refund reversal restores access: clear the revocation Apple lifted.
    if (payload.notificationType === "REFUND_REVERSED") { delete tx.revocationDate; delete tx.revocationReason; }
    let userId = await userForAppAccountToken(env, tx.appAccountToken);
    if (userId) {
      const owner = await env.DB.prepare("SELECT underage, age_eligible FROM accounts WHERE user_id = ?").bind(userId).first();
      const linked = await env.DB.prepare("SELECT user_id FROM apple_subscriptions WHERE original_transaction_id = ?").bind(original).first();
      if (owner?.underage) userId = null; // never link a membership to an age-held account
      else if (!linked?.user_id && owner?.age_eligible !== 1) userId = null; // unknown eligibility: store unlinked until confirmed
    }
    try {
      await applyVerifiedTransaction(env, tx, renewal, userId, payload.signedDate);
    } catch (error) {
      // A token/owner conflict leaves the stored owner in place; the
      // notification is still recorded so Apple stops retrying.
      if (error.status !== 409) return json({error:error.status ? error.message : "Request could not be completed."}, error.status ?? 500);
      await applyVerifiedTransaction(env, tx, renewal, null, payload.signedDate);
    }
  }
  await env.DB.prepare(`INSERT OR IGNORE INTO apple_notifications
    (notification_uuid, notification_type, subtype, original_transaction_id, environment, received_at)
    VALUES (?, ?, ?, ?, ?, ?)`).bind(uuid, String(payload.notificationType ?? ""), payload.subtype ?? null,
    original, data.environment ?? null, new Date().toISOString()).run();
  return json({ok:true});
}

// ---- App accounts: passwords, sessions, handoff ----
const normalEmail = value => typeof value === "string" ? value.trim().toLowerCase() : "";
const validEmail = value => value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
async function passwordHash(password, saltB64) {
  const key = await crypto.subtle.importKey("raw", textEncoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({name:"PBKDF2", hash:"SHA-256", salt:b64ToBytes(saltB64), iterations:100000}, key, 256);
  return base64url(bits);
}
const randomB64 = size => btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(size))));
async function appAccountById(env, userId) {
  const row = await env.DB.prepare(
    "SELECT user_id, program, display_name, birth_year, screen_status, screened_at, coach_cleared, underage, age_eligible, adult_attested_at, session_hash, source, app_account_token, test_account FROM accounts WHERE user_id = ? AND disabled = 0")
    .bind(userId).first();
  return row;
}
// Bearer auth for the native app's API calls: the bearer value is the
// account's session value (the same secret the session cookie carries).
async function appAccountForRequest(request, env) {
  await ensureMembership(env);
  const auth = request.headers.get("Authorization") ?? "";
  const bearer = auth.startsWith("Bearer ") ? auth.slice(7).trim() : null;
  const value = bearer || cookieValue(request, SESSION_COOKIE);
  if (!value || !env.SESSION_SECRET) return null;
  const row = await env.DB.prepare(
    "SELECT user_id FROM accounts WHERE session_hash = ? AND disabled = 0").bind(value).first();
  return row ? appAccountById(env, row.user_id) : null;
}
// Owner-approved designation: only accounts on the owner-controlled
// @cgaathletics.fit domain are marked at registration. An arbitrary *.test
// address is self-selected and gets no automatic test status; synthetic test
// or App Review accounts elsewhere are designated explicitly by the owner
// (UPDATE accounts SET test_account = 1).
const isTestEmail = email => /@(?:[a-z0-9-]+\.)*cgaathletics\.fit$/.test(email);
async function sessionPayload(env, row) {
  return {
    token:row.session_hash,
    appAccountToken:row.app_account_token,
    account:{id:row.user_id, name:row.display_name}
  };
}
const REGISTER_WINDOW_MS = 60 * 60 * 1000;
const REGISTER_MAX_PER_WINDOW = 10;
// Adult-first entry (Issue #294): a neutral yes/no age-eligibility check runs
// before any registration field is collected and before any trial or
// purchase offer. A passing anonymous check returns a short-lived signed
// token (no date of birth, no ID, no stored personal data); registration
// refuses a missing, forged, expired or negative answer. Signed-in legacy
// accounts confirm eligibility prospectively (recorded now, never backdated)
// before a new membership offer. Existing members keep access, support,
// cancellation and deletion.
const AGE_ELIGIBILITY_TTL_MS = 15 * 60 * 1000;
async function ageEligibilityToken(env, now = Date.now()) {
  const payload = base64url(textEncoder.encode(JSON.stringify({kind:"age-eligible", iat:now,
    exp:now + AGE_ELIGIBILITY_TTL_MS, n:base64url(crypto.getRandomValues(new Uint8Array(12)))})));
  return payload + "." + await sessionCookieValue(env.SESSION_SECRET, "age-eligibility:" + payload);
}
async function validAgeEligibilityToken(env, token, now = Date.now()) {
  if (typeof token !== "string" || token.length > 1024 || !env.SESSION_SECRET) return false;
  const dot = token.lastIndexOf(".");
  if (dot <= 0 || dot === token.length - 1) return false;
  const payload = token.slice(0, dot), signature = token.slice(dot + 1);
  if (!constantTimeEqual(signature, await sessionCookieValue(env.SESSION_SECRET, "age-eligibility:" + payload))) return false;
  try {
    const data = JSON.parse(new TextDecoder().decode(b64urlToBytes(payload)));
    return data?.kind === "age-eligible" && Number.isFinite(data.iat) && Number.isFinite(data.exp) &&
      data.exp - data.iat === AGE_ELIGIBILITY_TTL_MS && data.exp > now;
  } catch { return false; }
}
// POST /api/app/age-eligibility — neutral question: are you 18 or older?
// Anonymous call (before registration): {eligible:true} -> signed token.
// Signed-in call (legacy account before a new purchase): {eligible:true}
// records age_eligible and adult_attested_at now; a signed-in "under 18"
// answer applies the existing #264 age-gate hold and clears any attestation.
// No date of birth or ID.
async function appAgeEligibility(request, env, body) {
  if (request.headers.has("Authorization")) {
    const row = await appAccountForRequest(request, env);
    if (!row) return json({error:"Sign-in required"}, 401);
    if (row.underage) return json({error:"Account held by the age gate", code:"AGE_GATE_HOLD"}, 403);
    if (body?.eligible === false) {
      await env.DB.prepare("UPDATE accounts SET underage = 1, age_eligible = 0, adult_attested_at = NULL WHERE user_id = ?")
        .bind(row.user_id).run();
      return json({eligible:false, adultsOnly:true});
    }
    if (body?.eligible !== true) return json({error:"Answer the age question to continue.", code:"AGE_UNKNOWN"}, 400);
    await env.DB.prepare("UPDATE accounts SET age_eligible = 1, adult_attested_at = ? WHERE user_id = ? AND underage = 0")
      .bind(new Date().toISOString(), row.user_id).run();
    return json({eligible:true, recorded:true});
  }
  if (body?.eligible === false) return json({eligible:false, adultsOnly:true});
  if (body?.eligible !== true) return json({error:"Answer the age question to continue.", code:"AGE_UNKNOWN"}, 400);
  const now = Date.now();
  return json({eligible:true, token:await ageEligibilityToken(env, now),
    expiresAt:new Date(now + AGE_ELIGIBILITY_TTL_MS).toISOString()});
}
async function registerRateLimited(request, env, now = Date.now()) {
  const ip = request.headers.get("CF-Connecting-IP");
  if (!ip || !env.SESSION_SECRET) return false;
  const key = "reg:" + await sha256B64(env.SESSION_SECRET + ":register-ip:" + ip);
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS signin_attempts (
    client_key TEXT PRIMARY KEY, window_start INTEGER NOT NULL, failures INTEGER NOT NULL)`).run();
  const row = await env.DB.prepare("SELECT window_start, failures FROM signin_attempts WHERE client_key = ?").bind(key).first();
  if (row && now - row.window_start < REGISTER_WINDOW_MS && row.failures >= REGISTER_MAX_PER_WINDOW) return true;
  await env.DB.prepare(`INSERT INTO signin_attempts (client_key, window_start, failures) VALUES (?1, ?2, 1)
    ON CONFLICT(client_key) DO UPDATE SET
      failures = CASE WHEN ?2 - window_start >= ?3 THEN 1 ELSE failures + 1 END,
      window_start = CASE WHEN ?2 - window_start >= ?3 THEN ?2 ELSE window_start END`)
    .bind(key, now, REGISTER_WINDOW_MS).run();
  return false;
}
async function appRegister(env, body, request) {
  if (request) {
    let limited = false;
    try { limited = await registerRateLimited(request, env); } catch { limited = false; }
    if (limited) return new Response(JSON.stringify({error:"Too many registration attempts. Try again later."}), {status:429, headers:{"Cache-Control":"private, no-store", "Content-Type":"application/json", "Retry-After":String(REGISTER_WINDOW_MS / 1000)}});
  }
  // Adult eligibility first: no email, name or password is processed or
  // stored before the eligibility token is verified, and a direct route
  // without one is refused the same way as an under-18 or unknown answer.
  if (!await validAgeEligibilityToken(env, body?.ageEligibilityToken)) {
    return json({error:"Confirm you are 18 or older to create an account.", code:"AGE_ELIGIBILITY_REQUIRED"}, 403);
  }
  // Versioned legal acceptance (#294): inactive by default. When counsel and
  // owner-approved documents are active, required terms/privacy documents
  // must be affirmatively accepted in this request before the account exists;
  // optional tracker/marketing consents are never bundled here.
  const legal = await legalAcceptanceRegistrationRequirement(env, body?.legalAcceptances);
  if (!legal.ok) {
    return json({error:"Accept the current Terms of Use and Privacy notice to create an account.",
      code:"LEGAL_ACCEPTANCE_REQUIRED", missing:legal.missing}, 400);
  }
  const email = normalEmail(body?.email);
  const password = typeof body?.password === "string" ? body.password : "";
  const name = typeof body?.name === "string" ? body.name.trim().slice(0, 60) : "";
  if (!validEmail(email)) return json({error:"Enter a valid email address."}, 400);
  if (password.length < 8 || password.length > 200) return json({error:"Use a password of at least 8 characters."}, 400);
  if (!name) return json({error:"Enter your first name."}, 400);
  const taken = await env.DB.prepare("SELECT 1 AS taken FROM app_logins WHERE email = ?").bind(email).first();
  if (taken) return json({error:"An account already uses that email. Sign in instead."}, 409);
  const id = "app-" + crypto.randomUUID().slice(0, 12);
  const salt = randomB64(16);
  const now = new Date().toISOString();
  const token = crypto.randomUUID();
  // pin_hash must be unique and never match a real PIN: app accounts sign
  // in with email + password, so the stored value is an unusable HMAC.
  await env.DB.prepare(`INSERT INTO accounts (user_id, pin_hash, session_hash, program, display_name,
      created_at, disabled, source, app_account_token, test_account, age_eligible, adult_attested_at) VALUES (?, ?, ?, '', ?, ?, 0, 'app', ?, ?, 1, ?)`)
    .bind(id, await sessionCookieValue(env.SESSION_SECRET, "nopin:" + crypto.randomUUID()),
      await sessionCookieValue(env.SESSION_SECRET, `session:${id}:${crypto.randomUUID()}`),
      name, now, token, isTestEmail(email) ? 1 : 0, now).run();
  await env.DB.prepare("INSERT INTO app_logins (user_id, email, password_hash, salt, created_at) VALUES (?, ?, ?, ?, ?)")
    .bind(id, email, await passwordHash(password, salt), salt, now).run();
  if (legal.active) {
    try { await legalAcceptanceRecordAccepted(env, id, legal.accepted); }
    catch (error) {
      try { await env.DB.prepare("DELETE FROM legal_acceptances WHERE user_id = ?").bind(id).run(); } catch {}
      try { await env.DB.prepare("DELETE FROM app_logins WHERE user_id = ?").bind(id).run(); } catch {}
      try { await env.DB.prepare("DELETE FROM accounts WHERE user_id = ?").bind(id).run(); } catch {}
      throw error;
    }
  }
  return json(await sessionPayload(env, await appAccountById(env, id)), 201);
}
async function appLogin(env, body, request = null) {
  const email = normalEmail(body?.email);
  const password = typeof body?.password === "string" ? body.password : "";
  // Same per-source limit as web sign-in (Issue #310): one hashed client key
  // and one counter in signin_attempts, so misses on either route count
  // together. A limiter database error fails open so a correct password works.
  let sourceKey = null;
  try { sourceKey = request ? await signinClientKey(request, env) : null; } catch { sourceKey = null; }
  let sourceLocked = false;
  try { sourceLocked = await signinLocked(env, sourceKey); } catch { sourceLocked = false; }
  if (sourceLocked) return new Response(JSON.stringify({error:"Too many attempts. Try again in 15 minutes."}),
    {status:429, headers:{"Cache-Control":"private, no-store", "Content-Type":"application/json", "Retry-After":String(SIGNIN_WINDOW_MS / 1000)}});
  const login = await env.DB.prepare("SELECT * FROM app_logins WHERE email = ?").bind(email).first();
  const fail = async () => {
    try { await recordSigninFailure(env, sourceKey); } catch {}
    return json({error:"That email and password don’t match."}, 401);
  };
  if (!login) { await passwordHash(password || "x", randomB64(16)); return fail(); }
  // No account-wide lockout: wrong passwords for a victim's email must not
  // block the member, and a 429 must not reveal that an email has an account.
  // Guessing is bounded by the per-source limit checked above.
  if (!constantTimeEqual(await passwordHash(password, login.salt), login.password_hash)) return fail();
  const row = await appAccountById(env, login.user_id);
  if (!row) return fail();
  return json(await sessionPayload(env, row));
}
// Web sign-in for app accounts (the /signin page's email form).
async function appWebLogin(env, email, password) {
  await ensureMembership(env);
  const login = await env.DB.prepare("SELECT * FROM app_logins WHERE email = ?").bind(normalEmail(email)).first();
  if (!login) { await passwordHash(String(password) || "x", randomB64(16)); return null; }
  // No account-wide lockout: the web sign-in route applies the shared
  // per-source limit and records the miss under the same client key.
  if (!constantTimeEqual(await passwordHash(String(password), login.salt), login.password_hash)) return null;
  const row = await appAccountById(env, login.user_id);
  return row ? {sessionHash:row.session_hash, userId:row.user_id} : null;
}
async function sha256B64(value) {
  return base64url(await crypto.subtle.digest("SHA-256", textEncoder.encode(value)));
}
// The app opens training in its web view through a one-time, two-minute
// handoff link, which sets the ordinary session cookie first-party.
async function appHandoffCreate(env, row, origin) {
  const token = randomB64(32).replace(/[+/=]/g, "");
  await env.DB.prepare("DELETE FROM app_handoffs WHERE expires_at < ?").bind(Date.now()).run();
  await env.DB.prepare("INSERT INTO app_handoffs (token_hash, user_id, expires_at) VALUES (?, ?, ?)")
    .bind(await sha256B64(token), row.user_id, Date.now() + 120000).run();
  return json({url:`${origin}/app-handoff?t=${encodeURIComponent(token)}`});
}
async function appHandoffRedeem(request, env, url) {
  await ensureMembership(env);
  const hash = await sha256B64(url.searchParams.get("t") ?? "");
  const row = await env.DB.prepare("DELETE FROM app_handoffs WHERE token_hash = ? RETURNING user_id, expires_at").bind(hash).first();
  if (!row || row.expires_at < Date.now()) return Response.redirect(new URL("/signin", url), 303);
  const account = await appAccountById(env, row.user_id);
  if (!account) return Response.redirect(new URL("/signin", url), 303);
  const next = url.searchParams.get("next") === "record" ? "/trainer-record" : "/";
  const headers = new Headers({...responseHeaders, "Location":next,
    "Set-Cookie":SESSION_COOKIE + "=" + account.session_hash + "; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=" + SESSION_MAX_AGE});
  const clear = await attributionClaim(env, request, row.user_id);
  if (clear) headers.append("Set-Cookie", clear);
  return new Response(null, {status:303, headers});
}

// ---- Assessment → program recommendation (shared engine) ----
function appScreeningContext(row, answers) {
  const year = new Date().getFullYear();
  const status = row.screen_status ?? "unscreened";
  const birthYear = row.birth_year ?? answers.birthYear ?? null;
  return {status, coachCleared:!!row.coach_cleared, birthYear,
    over45:birthYear ? year - birthYear >= 45 : null, underage:!!row.underage};
}
// "Not screened yet" is different from "clearance pending": a new app member
// sees the program that fits their answers and that becomes available after
// screening. Pending clearance stays restricted to all-level programs.
function appRecommendation(answers, row) {
  const year = new Date().getFullYear();
  const screening = appScreeningContext(row, answers);
  if (screening.status === "unscreened") {
    const result = cgaProgramMatch.recommend(answers, year, {screening:{...screening, status:"cleared", coachCleared:false}});
    if (!result.underage) {
      result.screeningStatus = "unscreened";
      result.screeningRequired = true;
      result.reasons = [...(result.reasons ?? []),
        "Not screened yet: complete the safety screening before you start. This program fits your answers once you are cleared; effort stays capped until then."];
    }
    return result;
  }
  const result = cgaProgramMatch.recommend(answers, year, {screening});
  if (!result.underage) result.screeningStatus = screening.status;
  return result;
}
// Refresh only the stored recommendation after an explicit screening update.
// The account's home program is set once by the first assessment and is never
// rewritten here: the home program owns the bare journal id, so changing it
// would relabel the member's existing workout history. A member switches
// programs only through the confirmed picker flow, which keeps every journal.
async function appRefreshAssessment(env, userId) {
  const row = await appAccountById(env, userId);
  if (!row || row.source !== "app") return;
  const stored = await env.DB.prepare("SELECT answers FROM onboarding_assessments WHERE user_id = ?").bind(userId).first();
  if (!stored) return;
  let answers;
  try { answers = JSON.parse(stored.answers); } catch { return; }
  const result = appRecommendation(answers, row);
  const program = result.underage ? null : result.program ?? null;
  await env.DB.prepare("UPDATE onboarding_assessments SET program = ?, result = ? WHERE user_id = ?")
    .bind(program, JSON.stringify(result), userId).run();
}
// Read-only: compute the live recommendation from saved answers and the
// current screening state. A GET must never write to the account or journal.
async function appCurrentAssessment(env, row) {
  const stored = await env.DB.prepare("SELECT answers, result FROM onboarding_assessments WHERE user_id = ?").bind(row.user_id).first();
  if (!stored) return null;
  let answers;
  try { answers = JSON.parse(stored.answers); } catch { answers = null; }
  if (answers) return appRecommendation(answers, row);
  try { return stored.result ? JSON.parse(stored.result) : null; } catch { return null; }
}
async function appAssessment(env, row, body) {
  // Only the existing authorized coach correction may release an age hold.
  if(row.underage)return json({error:"Account held by the age gate"},403);
  const answers = body?.answers;
  const checked = cgaProgramMatch.validate(answers);
  if (!checked.ok) return json({error:checked.error}, 400);
  const result = appRecommendation(answers, row);
  const now = new Date().toISOString();
  await env.DB.prepare(`INSERT INTO onboarding_assessments (user_id, answers, program, result, created_at)
    VALUES (?, ?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET answers = excluded.answers,
    program = excluded.program, result = excluded.result, created_at = excluded.created_at`)
    .bind(row.user_id, JSON.stringify(answers), result.program, JSON.stringify(result), now).run();
  if (result.underage) {
    // Youth restriction (unchanged rule): CGA programs are adults-only.
    await env.DB.prepare("UPDATE accounts SET birth_year = ?, underage = 1 WHERE user_id = ?")
      .bind(answers.birthYear, row.user_id).run();
    return json(result);
  }
  const adult=await env.DB.prepare("UPDATE accounts SET birth_year = ? WHERE user_id = ? AND underage = 0 RETURNING user_id").bind(answers.birthYear,row.user_id).first();
  if(!adult)return json({error:"Account held by the age gate"},403);
  // The occupational readiness profile uses the same job tier.
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS readiness_profiles (user_id TEXT PRIMARY KEY NOT NULL,
    job_tier INTEGER CHECK(job_tier IN (1,2,3)), sleep_target_hrs REAL NOT NULL DEFAULT 8 CHECK(sleep_target_hrs>0),
    updated_at TEXT NOT NULL)`).run();
  await env.DB.prepare(`INSERT INTO readiness_profiles (user_id, job_tier, sleep_target_hrs, updated_at) VALUES (?, ?, 8, ?)
    ON CONFLICT(user_id) DO UPDATE SET job_tier = excluded.job_tier, updated_at = excluded.updated_at`)
    .bind(row.user_id, answers.jobTier, now).run();
  // The first assessment sets the account's home program only when none is
  // set and no record already uses the bare home journal id. It is never
  // changed automatically after that: the member confirms a switch in "My
  // programs", and each program keeps its own journal. Ambiguous old records
  // are left untouched rather than re-labelled.
  let hasBareRecord = false;
  for (const table of ["training_logs", "achievements"]) {
    try { if (await env.DB.prepare(`SELECT 1 FROM ${table} WHERE user_id = ? LIMIT 1`).bind(row.user_id).first()) { hasBareRecord = true; break; } } catch {}
  }
  if (!row.program && result.program && !hasBareRecord) await env.DB.prepare("UPDATE accounts SET program = ? WHERE user_id = ?").bind(result.program, row.user_id).run();
  for (const program of MEMBER_PROGRAMS) {
    await env.DB.prepare("INSERT OR IGNORE INTO entitlements (user_id, program, granted_at) VALUES (?, ?, ?)")
      .bind(row.user_id, program.id, now).run();
  }
  // Every current and future program (the all_access sync in index.mjs).
  await env.DB.prepare("UPDATE accounts SET all_access = 1 WHERE user_id = ?").bind(row.user_id).run();
  return json(result);
}
async function completedWorkouts(env, userId) {
  const {results} = await env.DB.prepare(
    "SELECT data FROM training_logs WHERE user_id = ? OR (user_id >= ? AND user_id < ?)")
    .bind(userId, userId + ":", userId + ";").all();
  let count = 0;
  for (const row of results) {
    try {
      for (const session of Object.values(JSON.parse(row.data).sessions ?? {})) if (session?.finished) count++;
    } catch { /* unreadable row: not counted */ }
  }
  return count;
}
async function appMe(env, row) {
  const assessment = await appCurrentAssessment(env, row);
  const recommended = assessment && !assessment.underage && assessment.program && memberProgram(assessment.program)
    ? assessment.program : (memberProgram(row.program) ? row.program : null);
  const login = await env.DB.prepare("SELECT email FROM app_logins WHERE user_id = ?").bind(row.user_id).first();
  return json({
    account:{id:row.user_id, name:row.display_name, email:login?.email ?? null, source:row.source,
      underage:!!row.underage, ageEligible:row.age_eligible === 1, screening:row.screen_status ?? "unscreened"},
    appAccountToken:row.app_account_token,
    membership:await membershipFor(env, row.user_id),
    webBilling:await webBillingPublic(env, row.user_id),
    recovery:await recoveryStatus(env, row.user_id),
    homeProgram:memberProgram(row.program) ? row.program : null,
    recommendedProgram:recommended,
    assessment,
    completedWorkouts:await completedWorkouts(env, row.user_id)
  });
}
async function appTransactions(env, row, body) {
  // Membership entry: an account on the age-gate hold is never offered or
  // granted a membership. A legacy account with unknown eligibility may still
  // restore an existing verified purchase, but a new purchase or trial needs
  // the explicit prospective eligibility confirmation first.
  if (row.underage) return json({error:"Account held by the age gate", code:"AGE_GATE_HOLD"}, 403);
  const list = Array.isArray(body?.signedTransactions) ? body.signedTransactions.slice(0, 20) : [];
  if (!list.length) return json({error:"No transactions"}, 400);
  const roots = trustedAppleRoots(env);
  let productionApplied = false;
  let sandboxRefused = false;
  for (const jws of list) {
    let tx;
    try { tx = await verifyAppleJws(jws, roots); }
    catch { return json({error:"Apple could not verify this purchase."}, 401); }
    // The purchase must carry this account's token — or, for a restore of
    // a purchase made before the token existed, no token at all. A token
    // belonging to someone else is never accepted.
    const existing = await env.DB.prepare("SELECT user_id FROM apple_subscriptions WHERE original_transaction_id = ?")
      .bind(String(tx.originalTransactionId)).first();
    if (tx.appAccountToken && tx.appAccountToken.toLowerCase() !== row.app_account_token) {
      // Restore after account deletion (Issue #311): the stored subscription is
      // unlinked (user_id NULL), or it is already linked to this same account
      // after a first restore, and the purchase token belongs to no other live
      // account. A subscription linked to another account, or a token owned by
      // another live account, stays refused.
      const tokenOwner = await userForAppAccountToken(env, tx.appAccountToken);
      const unlinked = existing && !existing.user_id;
      const linkedToCaller = existing && existing.user_id === row.user_id;
      if (!(unlinked || linkedToCaller) || (tokenOwner && tokenOwner !== row.user_id)) {
        return json({error:"This Apple subscription is already linked to a different CGA account."}, 409);
      }
    }
    if (!row.age_eligible && !existing?.user_id) {
      return json({error:"Confirm you are 18 or older before starting a membership.", code:"AGE_ELIGIBILITY_REQUIRED"}, 403);
    }
    // Sandbox purchases unlock designated test / App Review accounts only
    // (test_account = 1). Any other account's Sandbox item is recorded
    // unlinked and skipped, so it cannot stop a Production item later in the
    // same request (Issue #311). SANDBOX_NOT_ALLOWED is returned only when
    // the request applied no Production transaction.
    if (tx.environment !== "Production" && Number(row.test_account) !== 1) {
      try { await applyVerifiedTransaction(env, tx, null, null, tx.signedDate); } catch { /* fail closed: still refused */ }
      sandboxRefused = true;
      continue;
    }
    try { await applyVerifiedTransaction(env, tx, null, row.user_id, tx.signedDate); }
    catch (error) { return json({error:error.status ? error.message : "Request could not be completed."}, error.status ?? 500); }
    if (tx.environment === "Production") productionApplied = true;
  }
  if (sandboxRefused && !productionApplied) {
    return json({error:"Sandbox purchases are only available to designated test accounts.", code:"SANDBOX_NOT_ALLOWED"}, 403);
  }
  return json({membership:await membershipFor(env, row.user_id), ...(sandboxRefused ? {sandboxRefused:true} : {})});
}
async function appDeleteAccount(env, row, body) {
  const id = row.user_id;
  const login = await env.DB.prepare("SELECT * FROM app_logins WHERE user_id = ?").bind(id).first();
  const account = await env.DB.prepare("SELECT user_id, deletion_started_at, strava_revoke_id FROM accounts WHERE user_id = ?").bind(id).first();
  if (!account) return json({error:"Sign-in required"}, 401);
  if (login) {
    if (!constantTimeEqual(await passwordHash(String(body?.password ?? ""), login.salt), login.password_hash)) {
      return json({error:"Enter your password to confirm."}, 401);
    }
  } else if (!account.deletion_started_at) {
    // No login row and no deletion in progress: a normal refusal.
    return json({error:"Enter your password to confirm."}, 401);
  }
  // Expire any open Checkout session before anything is deleted, so a later
  // payment cannot create a subscription for a gone account.
  const webExpire = await expireOpenCheckoutSessionsForDeletion(env, id);
  if (!webExpire.ok) return webExpire.response;
  // A web membership is cancelled with Stripe before anything is deleted.
  // If Stripe cannot confirm, nothing is deleted and the member is told.
  const webCancel = await cancelWebMembershipForDeletion(env, id);
  if (!webCancel.ok) return webCancel.response;
  // Resume-safe deletion (Issue #294): a retry after a DB failure keeps the
  // same session and finishes the remaining deletes; the account row stays
  // until the last statement so the session remains verifiable.
  const now = new Date().toISOString();
  await env.DB.prepare("UPDATE accounts SET deletion_started_at = COALESCE(deletion_started_at, ?) WHERE user_id = ?").bind(now, id).run();
  // Move the minimal encrypted Strava revoke state out of the user rows
  // BEFORE they are deleted. No fitness history or user/athlete id is kept.
  const handoff = await stravaDeletionHandoff(env, id);
  let revokeId = account.strava_revoke_id ?? null;
  if (handoff.tokenEnc) {
    revokeId = await stravaRevokeId(handoff.tokenEnc);
    await env.DB.prepare(STRAVA_REVOCATIONS_TABLE).run();
    await env.DB.prepare("UPDATE accounts SET strava_revoke_id = ? WHERE user_id = ?").bind(revokeId, id).run();
  }
  const existing = new Set((await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()).results.map(r => r.name));
  const has = name => existing.has(name);
  const loginEmail = typeof login?.email === "string" ? login.email.trim().toLowerCase() : "";
  const range = [id, id + ":", id + ";"];
  const statements = await trackerDeletionStatements(env, id, handoff, revokeId, now);
  const specs = [
    ["training_logs", "DELETE FROM training_logs WHERE user_id = ? OR (user_id >= ? AND user_id < ?)", range],
    ["achievements", "DELETE FROM achievements WHERE user_id = ? OR (user_id >= ? AND user_id < ?)", range],
    ["trainer_checkins", "DELETE FROM trainer_checkins WHERE user_id = ? OR (user_id >= ? AND user_id < ?)", range],
    ["feedback", "DELETE FROM feedback WHERE user_id = ?", [id]],
    ["feedback_prompt_state", "DELETE FROM feedback_prompt_state WHERE user_id = ?", [id]],
    ["feedback_comments", "DELETE FROM feedback_comments WHERE user_id = ?", [id]],
    ["daily_readiness_results", "DELETE FROM daily_readiness_results WHERE user_id = ?", [id]],
    ["daily_readiness_checkins", "DELETE FROM daily_readiness_checkins WHERE user_id = ?", [id]],
    ["readiness_biometrics", "DELETE FROM readiness_biometrics WHERE user_id = ?", [id]],
    ["readiness_profiles", "DELETE FROM readiness_profiles WHERE user_id = ?", [id]],
    ["onboarding_assessments", "DELETE FROM onboarding_assessments WHERE user_id = ?", [id]],
    ["member_profiles", "DELETE FROM member_profiles WHERE user_id = ?", [id]],
    ["app_handoffs", "DELETE FROM app_handoffs WHERE user_id = ?", [id]],
    ["attribution_tokens", "DELETE FROM attribution_tokens WHERE user_id = ?", [id]],
    ["risk_acknowledgments", "DELETE FROM risk_acknowledgments WHERE user_id = ?", [id]],
    ["legal_acceptances", "DELETE FROM legal_acceptances WHERE user_id = ?", [id]],
    ["recovery_codes", "DELETE FROM recovery_codes WHERE user_id = ?", [id]],
    ["owner_password_resets", "DELETE FROM owner_password_resets WHERE user_id = ?", [id]],
    ["support_requests", loginEmail
      ? "DELETE FROM support_requests WHERE user_id = ? OR lower(trim(contact)) = ?"
      : "DELETE FROM support_requests WHERE user_id = ?", loginEmail ? [id, loginEmail] : [id]],
    ["entitlements", "DELETE FROM entitlements WHERE user_id = ?", [id]],
    ["member_id_aliases", "DELETE FROM member_id_aliases WHERE new_id = ? OR old_id = ?", [id, id]],
    ["apple_subscriptions", "UPDATE apple_subscriptions SET user_id = NULL WHERE user_id = ?", [id]],
    ["web_subscriptions", "UPDATE web_subscriptions SET user_id = NULL WHERE user_id = ?", [id]],
    // Audit and financial web-billing rows keep their records but lose the
    // deleted account link (no personal identifier retained).
    ["web_billing_audit", "UPDATE web_billing_audit SET user_id = NULL WHERE user_id = ?", [id]],
    ["web_billing_invoices", "UPDATE web_billing_invoices SET user_id = NULL WHERE user_id = ?", [id]],
    ["web_billing_charges", "UPDATE web_billing_charges SET user_id = NULL WHERE user_id = ?", [id]],
    ["web_trial_claims", "DELETE FROM web_trial_claims WHERE user_id = ?", [id]],
    ["web_checkout_attempts", "DELETE FROM web_checkout_attempts WHERE user_id = ?", [id]],
    ["app_logins", "DELETE FROM app_logins WHERE user_id = ?", [id]],
    ["accounts", "DELETE FROM accounts WHERE user_id = ?", [id]]
  ];
  for (const [table, sql, values] of specs) {
    if (!has(table)) continue;
    statements.push(env.DB.prepare(sql).bind(...values));
  }
  // D1 batch is one transaction: an injected failure rolls the whole
  // deletion back and a retry starts clean. Without batch (local mock) the
  // statements run in order with identity last, and the resume marker + the
  // saved session let a retry finish after any partial failure.
  if (typeof env.DB.batch === "function") await env.DB.batch(statements);
  else for (const statement of statements) await statement.run();
  // The account is already deleted: a failure in the post-commit Strava
  // revoke attempt must not report the deletion as failed. The queued row
  // stays for the hourly retry job.
  let stravaRevocation = "pending";
  try { stravaRevocation = await attemptStravaRevocation(env, revokeId); }
  catch { stravaRevocation = "pending"; }
  const note = webCancel.cancelled > 0
    ? "Your CGA account and training records are deleted. Your web membership was cancelled. Deleting your account does not cancel an Apple subscription — manage or cancel it in Settings › Apple ID › Subscriptions."
    : "Your CGA account and training records are deleted. Deleting your account does not cancel an Apple subscription — manage or cancel it in Settings › Apple ID › Subscriptions.";
  return json({deleted:true, stravaRevocation, note});
}
// Public support form: per-source limit (hashed client key, fixed window, no
// raw IP) and same-origin enforcement (Issue #310). Uses the shared
// signin_attempts table under its own "support-ip:" key so support messages
// can never affect sign-in limits. A limiter database error fails open.
const SUPPORT_WINDOW_MS = 15 * 60 * 1000;
const SUPPORT_MAX_PER_WINDOW = 10;
async function supportSourceKey(request, env) {
  const ip = request.headers.get("CF-Connecting-IP");
  if (!ip || !env.SESSION_SECRET) return null;
  return sessionCookieValue(env.SESSION_SECRET, "support-ip:" + (rateLimitAddress(ip) ?? ip.trim().toLowerCase()));
}
async function supportSourceLimited(env, key, now = Date.now()) {
  if (!key) return {limited:false, retryAfter:0};
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS signin_attempts (
    client_key TEXT PRIMARY KEY, window_start INTEGER NOT NULL, failures INTEGER NOT NULL)`).run();
  const row = await env.DB.prepare("SELECT window_start, failures FROM signin_attempts WHERE client_key = ?").bind(key).first();
  if (row && now - row.window_start < SUPPORT_WINDOW_MS && row.failures >= SUPPORT_MAX_PER_WINDOW)
    return {limited:true, retryAfter:Math.max(1, Math.ceil((row.window_start + SUPPORT_WINDOW_MS - now) / 1000))};
  return {limited:false, retryAfter:0};
}
async function recordSupportMessage(env, key, now = Date.now()) {
  if (!key) return;
  await env.DB.prepare(`INSERT INTO signin_attempts (client_key, window_start, failures) VALUES (?1, ?2, 1)
    ON CONFLICT(client_key) DO UPDATE SET
      failures = CASE WHEN ?2 - window_start >= ?3 THEN 1 ELSE failures + 1 END,
      window_start = CASE WHEN ?2 - window_start >= ?3 THEN ?2 ELSE window_start END`)
    .bind(key, now, SUPPORT_WINDOW_MS).run();
  await env.DB.prepare("DELETE FROM signin_attempts WHERE window_start < ?").bind(now - 24 * 60 * 60 * 1000).run();
}
function supportCrossSite(request, url) {
  const origin = request.headers.get("Origin");
  const appOrigin = url.pathname.startsWith("/api/app/") && !!origin && APP_ORIGINS.has(origin);
  if (origin && origin !== url.origin && !appOrigin) return true;
  const fetchSite = request.headers.get("Sec-Fetch-Site");
  if (!appOrigin && fetchSite && fetchSite !== "same-origin" && fetchSite !== "none") return true;
  return false;
}
async function supportRequest(request, env, accountId = null) {
  if (supportCrossSite(request, new URL(request.url))) return json({error:"Invalid request"}, 403);
  let sourceKey = null;
  try { sourceKey = await supportSourceKey(request, env); } catch { sourceKey = null; }
  let sourceLimit = {limited:false, retryAfter:0};
  try { sourceLimit = await supportSourceLimited(env, sourceKey); } catch { sourceLimit = {limited:false, retryAfter:0}; }
  if (sourceLimit.limited) return new Response(JSON.stringify({error:"Too many messages. Try again later."}),
    {status:429, headers:{"Content-Type":"application/json", "Cache-Control":"private, no-store", "Retry-After":String(sourceLimit.retryAfter)}});
  const source = await request.text();
  if (source.length > 8000) return json({error:"Message is too long."}, 413);
  let body = {};
  try { body = JSON.parse(source); } catch {
    body = Object.fromEntries(new URLSearchParams(source));
  }
  const contact = String(body.contact ?? "").trim().slice(0, 200);
  const topic = ["account", "subscription", "training", "privacy", "other"].includes(body.topic) ? body.topic : "other";
  const message = String(body.message ?? "").trim().slice(0, 4000);
  if (!contact || !message) return json({error:"Add a way to reach you and a message."}, 400);
  await ensureMembership(env);
  // A double tap or a retry after a lost reply is one request (#295).
  const inserted = await env.DB.prepare(`INSERT INTO support_requests (created_at, user_id, contact, topic, message) SELECT ?, ?, ?, ?, ?
    WHERE NOT EXISTS (SELECT 1 FROM support_requests WHERE user_id IS ? AND contact = ? AND topic = ? AND message = ? AND created_at > ?)`)
    .bind(new Date().toISOString(), accountId, contact, topic, message, accountId, contact, topic, message, new Date(Date.now() - 600000).toISOString()).run();
  if ((inserted?.meta?.changes ?? inserted?.changes ?? 1) > 0) {
    try { await recordSupportMessage(env, sourceKey); } catch {}
  }
  return json({ok:true});
}

// CORS for the native app: its bundled pages run at capacitor://localhost.
const APP_ORIGINS = new Set(["capacitor://localhost", "ionic://localhost"]);
function withAppCors(request, response) {
  const origin = request.headers.get("Origin");
  if (!origin || !APP_ORIGINS.has(origin)) return response;
  const headers = new Headers(response.headers);
  headers.set("Access-Control-Allow-Origin", origin);
  headers.set("Vary", "Origin");
  return new Response(response.body, {status:response.status, headers});
}
// Router for /api/app/* (native app API), /api/apple/notifications and
// /app-handoff. Returns null for any other path.
async function membershipRoutes(request, env, url) {
  if (url.pathname === "/api/apple/notifications") {
    try { return await appleNotification(request, env); }
    catch { return json({error:"Notification processing failed"}, 500); }
  }
  if (url.pathname === "/app-handoff") return appHandoffRedeem(request, env, url);
  if (!url.pathname.startsWith("/api/app/")) return null;
  if (request.method === "OPTIONS") {
    const origin = request.headers.get("Origin");
    if (!APP_ORIGINS.has(origin)) return new Response(null, {status:403});
    return new Response(null, {status:204, headers:{"Access-Control-Allow-Origin":origin,
      "Access-Control-Allow-Methods":"GET, POST", "Access-Control-Allow-Headers":"Authorization, Content-Type",
      "Access-Control-Max-Age":"600", "Vary":"Origin"}});
  }
  const origin = request.headers.get("Origin");
  if (request.method === "POST" && origin && origin !== url.origin && !APP_ORIGINS.has(origin)) {
    return json({error:"Invalid request"}, 403);
  }
  if (!env.SESSION_SECRET) return json({error:"Sign-in is not configured"}, 503);
  const route = url.pathname.slice("/api/app/".length);
  try {
    await ensureMembership(env);
    let body = null;
    if (request.method === "POST") {
      const source = await request.text();
      if (source.length > 100000) return withAppCors(request, json({error:"Too large"}, 413));
      try { body = source ? JSON.parse(source) : {}; } catch { return withAppCors(request, json({error:"Invalid JSON"}, 400)); }
    }
    let response;
    if (route === "register" && request.method === "POST") response = await appRegister(env, body, request);
    else if (route === "age-eligibility" && request.method === "POST") response = await appAgeEligibility(request, env, body);
    else if (route === "legal-acceptance" && (request.method === "GET" || request.method === "POST")) {
      const legalAccount = await appAccountForRequest(request, env);
      response = request.method === "GET"
        ? json(await legalAcceptanceStateFor(env, legalAccount ? {id:legalAccount.user_id, member:true} : null))
        : legalAccount
          ? await legalAcceptanceRecord(env, {id:legalAccount.user_id, member:true, underage:!!legalAccount.underage}, body)
          : json({error:"Sign-in required"}, 401);
    }
    else if (route === "login" && request.method === "POST") response = await appLogin(env, body, request);
    else if (route === "recover" && request.method === "POST") response = await appRecover(env, body, request);
    else if (route === "support" && request.method === "POST") {
      const supportHeaders = new Headers(request.headers);
      supportHeaders.delete("content-length");
      response = await supportRequest(new Request(url, {method:"POST", body:JSON.stringify(body), headers:supportHeaders}), env,
        (await appAccountForRequest(request, env))?.user_id ?? null);
    } else {
      const row = await appAccountForRequest(request, env);
      if (!row) response = json({error:"Sign-in required"}, 401);
      else if (route === "me" && request.method === "GET") response = await appMe(env, row);
      else if (route === "assessment" && request.method === "POST") response = await appAssessment(env, row, body);
      else if (route === "recovery-codes" && request.method === "POST") response = await appCreateRecoveryCodes(request, env, row, body);
      else if (route === "transactions" && request.method === "POST") response = await appTransactions(env, row, body);
      else if (route === "web/checkout" && request.method === "POST") response = await appWebCheckout(request, env, row, url);
      else if (route === "web/portal" && request.method === "POST") response = await appWebPortal(request, env, row, url);
      else if (route === "web/cancel" && request.method === "POST") response = await appWebCancel(request, env, row, url);
      else if (route === "handoff" && request.method === "POST") response = await appHandoffCreate(env, row, url.origin);
      else if (route === "delete" && request.method === "POST") response = await appDeleteAccount(env, row, body);
      else response = json({error:"Not found"}, 404);
    }
    return withAppCors(request, response);
  } catch {
    return withAppCors(request, json({error:"Service temporarily unavailable"}, 503));
  }
}

// ---- Business analytics for the Control Room (live customers only) ----
// Test and review accounts (test_account = 1) and Sandbox purchases are
// counted apart and never in revenue. App Store Connect remains the
// authoritative source for sales, proceeds, downloads and ratings.
async function businessMetrics(env, now = Date.now()) {
  await ensureMembership(env);
  const one = async (sql, ...values) => (await env.DB.prepare(sql).bind(...values).first()) ?? {};
  const live = "SELECT user_id FROM accounts WHERE source = 'app' AND test_account = 0";
  const registrations = (await one(`SELECT COUNT(*) AS n FROM accounts WHERE source = 'app' AND test_account = 0`)).n ?? 0;
  const assessments = (await one(`SELECT COUNT(*) AS n FROM onboarding_assessments WHERE user_id IN (${live})`)).n ?? 0;
  const {results:subs} = await env.DB.prepare(`SELECT * FROM apple_subscriptions WHERE environment = 'Production'
    AND (user_id IS NULL OR user_id IN (${live}))`).all();
  const sandbox = (await one("SELECT COUNT(*) AS n FROM apple_subscriptions WHERE environment <> 'Production'")).n ?? 0;
  const counts = {trial:0, active:0, cancelled_active:0, grace:0, billing_retry:0, expired:0, revoked:0};
  let trialsStarted = 0, converted = 0, trialsEnded = 0, cancelling = 0;
  for (const row of subs) {
    const state = subscriptionState(row, now);
    counts[state] = (counts[state] ?? 0) + 1;
    if (row.ever_trial) {
      trialsStarted++;
      if (row.paid_periods > 0) converted++;
      if (row.paid_periods > 0 || state !== "trial") trialsEnded++;
    }
    if (state === "cancelled_active") cancelling++;
  }
  const paidActive = counts.active + counts.cancelled_active + counts.grace;
  const {results:journals} = await env.DB.prepare(`SELECT user_id, data FROM training_logs`).all();
  const liveIds = new Set((await env.DB.prepare(live).all()).results.map(row => row.user_id));
  const firstWorkout = new Set();
  let finished = 0, started = 0;
  for (const row of journals) {
    const owner = row.user_id.split(":")[0];
    if (!liveIds.has(owner)) continue;
    try {
      for (const session of Object.values(JSON.parse(row.data).sessions ?? {})) {
        started++;
        if (session?.finished) { finished++; firstWorkout.add(owner); }
      }
    } catch { /* skip */ }
  }
  const notifications = (await env.DB.prepare(`SELECT notification_type AS type, COUNT(*) AS n FROM apple_notifications
    WHERE environment = 'Production' GROUP BY notification_type ORDER BY n DESC`).all()).results;
  const gross = paidActive * MEMBERSHIP_PRICE_USD;
  return {
    registrations, assessments, firstWorkouts:firstWorkout.size,
    trialsStarted, trialToPaid:trialsEnded ? converted / trialsEnded : null,
    activeTrials:counts.trial, activePaid:paidActive, cancellingAtPeriodEnd:cancelling,
    billingRetry:counts.billing_retry, expired:counts.expired, refunded:counts.revoked,
    mrrGross:gross, mrrAfterCommission:gross * (1 - APPLE_COMMISSION),
    workoutCompletionRate:started ? finished / started : null,
    retention:trialsStarted ? (paidActive + counts.trial) / trialsStarted : null,
    notifications, sandboxSubscriptions:sandbox
  };
}

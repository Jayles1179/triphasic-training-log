// Account recovery checks (FB-03, Refs #306).
// Runs the REAL built Worker against an in-memory D1. Proves:
//  (a) a signed-in member creates one-time recovery codes, shown once and
//      stored only as salted hashes; existing accounts are prompted;
//  (b) a valid code sets a new password, works once, and signs out every
//      older session; old passwords fail and new passwords work;
//  (c) unknown email, wrong code, expired code and reused code give the same
//      generic answer (no account enumeration);
//  (d) attempts are rate limited per account and per source, and a window
//      expiry (or reset) clears the limit instead of locking forever;
//  (e) the owner tool issues a single-use, short-lived reset after a
//      documented identity check and records it without the secret;
//  (f) journals, membership, screening and age holds are unchanged;
//  (g) the sign-in page links to recovery, support and home.
// Run: node account-recovery.check.mjs
import { createHash, createHmac } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";

const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
execFileSync("node", ["scripts/build.mjs"], { cwd: SOURCE_DIR, stdio: "inherit" });
const workerSource = await readFile(SOURCE_DIR + "dist/server/index.js", "utf8");
const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"));
// Count PBKDF2 derivations so every recover attempt can be proven to run
// exactly one hash.
const realDeriveBits = crypto.subtle.deriveBits.bind(crypto.subtle);
let deriveBitsCount = 0;
Object.defineProperty(crypto.subtle, "deriveBits", { value: async (...args) => { deriveBitsCount++; return realDeriveBits(...args); }, configurable: true });

const results = [];
function check(name, condition, detail = "") {
  results.push({ name, pass: !!condition });
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}

const database = new DatabaseSync(":memory:");
database.exec(await readFile(SOURCE_DIR + "drizzle/0000_training_logs.sql", "utf8"));
const SECRET = "account-recovery-test-secret";
const APP = "https://app.cgaathletics.fit";
const CAP = "capacitor://localhost";
let failRecoveryInsertAt = 0;
const env = {
  DB: {
    prepare(sql) {
      const statement = database.prepare(sql);
      const wrap = values => ({
        first: async () => statement.get(...values) ?? null,
        run: async () => statement.run(...values),
        all: async () => ({ results: statement.all(...values) }),
        _exec: () => {
          if (/^INSERT INTO recovery_codes/i.test(sql.trim()) && failRecoveryInsertAt > 0) {
            failRecoveryInsertAt--;
            if (failRecoveryInsertAt === 0) throw new Error("injected recovery insert failure");
          }
          return statement.run(...values);
        }
      });
      return { bind: (...values) => wrap(values), ...wrap([]) };
    },
    batch(statements) {
      database.exec("BEGIN");
      try {
        const output = statements.map(statement => statement._exec ? statement._exec() : statement.run());
        database.exec("COMMIT");
        return output;
      } catch (error) {
        database.exec("ROLLBACK");
        throw error;
      }
    }
  },
  APP_PIN: "jason-recovery-pin",
  SESSION_SECRET: SECRET,
  WEB_PUBLIC_ORIGIN: APP
};
async function call(path, { method = "GET", body, token, cookie, origin, host = APP, ip, form, headers: extra = {} } = {}) {
  const headers = new Headers(extra);
  if (token) headers.set("Authorization", "Bearer " + token);
  if (cookie) headers.set("Cookie", cookie);
  if (origin) headers.set("Origin", origin);
  if (ip) headers.set("CF-Connecting-IP", ip);
  let payload;
  if (form) { payload = new URLSearchParams(form).toString(); headers.set("Content-Type", "application/x-www-form-urlencoded"); }
  else if (body !== undefined) { payload = JSON.stringify(body); headers.set("Content-Type", "application/json"); }
  const response = await worker.fetch(new Request(host + path, { method, headers, body: payload }), env);
  const text = await response.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* html */ }
  return { status: response.status, headers: response.headers, text, data };
}
async function register(email, name, password = "old-pass-123") {
  const age = await call("/api/app/age-eligibility", { method: "POST", body: { eligible: true } });
  const reg = await call("/api/app/register", { method: "POST", origin: CAP,
    body: { email, password, name, ageEligibilityToken: age.data.token } });
  return reg.data;
}
const loginWith = (email, password) => call("/api/app/login", { method: "POST", body: { email, password } });
const A = await register("recovery-a@example.test", "Recovery A");
const B = await register("recovery-b@example.test", "Recovery B");
check("setup: two synthetic .test email accounts exist", A?.token && B?.token && A.account.id !== B.account.id);
const ownerPageCold = await call("/recover/owner?token=missing");
check("the owner reset page opens (invalid link) before any recovery table exists", ownerPageCold.status === 400 && ownerPageCold.text.includes("invalid or has expired"));

// Rich account state that a reset must not change.
const journalDoc = JSON.stringify({ sessions: { "0-0": { finished: new Date().toISOString(), note: "keep me" } }, conditioning: {} });
database.prepare("INSERT INTO training_logs (user_id, data) VALUES (?, ?)").run(A.account.id, journalDoc);
database.prepare("INSERT INTO entitlements (user_id, program, granted_at) VALUES (?, 'functional', ?)").run(A.account.id, new Date().toISOString());
database.prepare("UPDATE accounts SET screen_status = 'cleared', screened_at = ?, birth_year = 1990 WHERE user_id = ?").run(new Date().toISOString(), A.account.id);
const appleExpires = Date.now() + 10 * 86400000;
database.prepare(`INSERT INTO apple_subscriptions (original_transaction_id, user_id, product_id, environment,
  latest_transaction_id, purchase_date, expires_at, is_trial, ever_trial, paid_periods, auto_renew, billing_retry, updated_at)
  VALUES ('recovery-apple-1', ?, 'fit.cgaathletics.membership.monthly', 'Production', 'recovery-apple-1', ?, ?, 0, 0, 1, 1, 0, ?)`)
  .run(A.account.id, Date.now() - 86400000, appleExpires, new Date().toISOString());
const accountSnapshot = () => JSON.stringify(database.prepare(
  "SELECT program, display_name, birth_year, screen_status, screened_at, coach_cleared, underage, age_eligible, adult_attested_at, source, test_account, disabled, all_access FROM accounts WHERE user_id = ?").get(A.account.id));
const before = accountSnapshot();

// ---- (a)/(g) prompt, sign-in links, create codes -----------------------
let meA = await call("/api/app/me", { token: A.token });
check("an existing account without codes is prompted (me.recovery.hasCodes false)", meA.data?.recovery?.hasCodes === false && meA.data.recovery.count === 0);
const appShell = await readFile(new URL("../ios-app/www/app.js", import.meta.url), "utf8");
check("the app Profile prompts existing accounts to create recovery codes", appShell.includes("Create recovery codes") && appShell.includes("recovery-codes"));
check("Profile asks for confirmation and password, and uses distinct element ids", appShell.includes('id="recovery-create"') && appShell.includes("window.confirm") && appShell.includes("body: { password }") && (appShell.match(/id="recovery-codes"/g) ?? []).length === 1);
const signinPage = await call("/signin");
check("the sign-in page links to recovery, support and home", signinPage.status === 200 &&
  signinPage.text.includes('href="/recover"') && signinPage.text.includes("https://cgaathletics.fit/support") &&
  signinPage.text.includes("https://cgaathletics.fit/"));
check("the public /recover page serves a form", (await call("/recover")).status === 200 &&
  (await call("/recover")).text.includes('action="/recover"'));
const noPasswordCodes = await call("/api/app/recovery-codes", { method: "POST", token: A.token, body: {} });
const wrongPasswordCodes = await call("/api/app/recovery-codes", { method: "POST", token: A.token, body: { password: "wrong-password" } });
check("creating recovery codes requires the account password", noPasswordCodes.status === 401 && wrongPasswordCodes.status === 401 &&
  database.prepare("SELECT COUNT(*) AS n FROM recovery_codes WHERE user_id = ?").get(A.account.id).n === 0);
const created = await call("/api/app/recovery-codes", { method: "POST", origin: CAP, token: A.token, body: { password: "old-pass-123" } });
check("creating recovery codes returns ten one-time 16-character codes and an expiry", created.status === 200 &&
  Array.isArray(created.data?.codes) && created.data.codes.length === 10 &&
  created.data.codes.every(code => /^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/.test(code)) && !!created.data.expiresAt);
const codeRows = database.prepare("SELECT code_hash, salt FROM recovery_codes WHERE user_id = ?").all(A.account.id);
const plainCodes = created.data.codes;
const codeHashFor = (code, salt) => createHash("sha256").update(salt + ":" + code.replace(/-/g, "")).digest("base64url");
check("recovery codes are stored only as salted SHA-256 hashes with one salt per code set", codeRows.length === 10 &&
  codeRows.every(row => !plainCodes.some(code => row.code_hash.includes(code) || row.code_hash.includes(code.replace("-", "")) || row.salt === code)) &&
  codeRows.every(row => plainCodes.some(code => codeHashFor(code, row.salt) === row.code_hash)) &&
  new Set(codeRows.map(row => row.code_hash)).size === 10 && new Set(codeRows.map(row => row.salt)).size === 1);
meA = await call("/api/app/me", { token: A.token });
check("the status only reports that codes exist, never the codes", meA.data?.recovery?.hasCodes === true && meA.data.recovery.count === 10 &&
  !JSON.stringify(meA.data).includes(plainCodes[0]) && !JSON.stringify(meA.data).includes(plainCodes[0].replace("-", "")));
const secondCreate = await call("/api/app/recovery-codes", { method: "POST", token: A.token, body: { password: "old-pass-123" } });
check("creating new codes replaces older unused codes", secondCreate.status === 200 &&
  database.prepare("SELECT COUNT(*) AS n FROM recovery_codes WHERE user_id = ?").get(A.account.id).n === 10);
plainCodes.splice(0, plainCodes.length, ...secondCreate.data.codes);

// ---- (c) enumeration: same generic answer ------------------------------
deriveBitsCount = 0;
const unknown = await call("/api/app/recover", { method: "POST", ip: "203.0.113.10", body: { email: "nobody@example.test", code: "AAAA-BBBB", newPassword: "new-pass-456" } });
const unknownHashes = deriveBitsCount;
deriveBitsCount = 0;
const wrong = await call("/api/app/recover", { method: "POST", ip: "203.0.113.11", body: { email: "recovery-a@example.test", code: "AAAA-BBBB", newPassword: "new-pass-456" } });
const wrongHashes = deriveBitsCount;
check("unknown email and wrong code return the same generic refusal", unknown.status === 400 && wrong.status === 400 &&
  unknown.data?.error === wrong.data?.error && unknown.data.error === "That recovery code is not valid.");
check("unknown email and an account with ten codes run no PBKDF2 hash (salted SHA-256 only)", unknownHashes === 0 && wrongHashes === 0);
const bCreate = await call("/api/app/recovery-codes", { method: "POST", token: B.token, body: { password: "old-pass-123" } });
deriveBitsCount = 0;
const crossAccount = await call("/api/app/recover", { method: "POST", ip: "203.0.113.13", body: { email: "recovery-b@example.test", code: plainCodes[1], newPassword: "new-pass-456" } });
const crossHashes = deriveBitsCount;
check("a code from another account is refused with the same generic answer", bCreate.status === 200 && crossAccount.status === 400 &&
  crossAccount.data?.error === unknown.data.error);
check("an account with ten codes still runs no PBKDF2 hash", bCreate.data?.codes?.length === 10 && crossHashes === 0);
const N = await register("recovery-nocodes@example.test", "Recovery NoCodes");
deriveBitsCount = 0;
const noCodes = await call("/api/app/recover", { method: "POST", ip: "203.0.113.15", body: { email: "recovery-nocodes@example.test", code: plainCodes[2], newPassword: "new-pass-456" } });
check("an account with no recovery codes runs no PBKDF2 hash and the same generic refusal",
  noCodes.status === 400 && noCodes.data?.error === unknown.data.error && deriveBitsCount === 0);
deriveBitsCount = 0;
const shortPw = await call("/api/app/recover", { method: "POST", ip: "203.0.113.16", body: { email: "recovery-b@example.test", code: bCreate.data.codes[0], newPassword: "short" } });
check("a valid code with a too-short new password says the password is too short, not the code",
  shortPw.status === 400 && shortPw.data?.error === "Use a password of at least 8 characters." && deriveBitsCount === 0 &&
  database.prepare("SELECT COUNT(*) AS n FROM recovery_codes WHERE user_id = ?").get(B.account.id).n === 10);

// expired code
const expiredEmail = "recovery-exp@example.test";
const X = await register(expiredEmail, "Recovery Exp", "old-pass-123");
const xCodes = await call("/api/app/recovery-codes", { method: "POST", token: X.token, body: { password: "old-pass-123" } });
database.prepare("UPDATE recovery_codes SET expires_at = ? WHERE user_id = ?").run(Date.now() - 1000, X.account.id);
const expired = await call("/api/app/recover", { method: "POST", ip: "203.0.113.14", body: { email: expiredEmail, code: xCodes.data.codes[0], newPassword: "new-pass-456" } });
check("an expired recovery code is refused like a wrong code", expired.status === 400 && expired.data?.error === unknown.data.error);

// ---- (d) rate limits: per account and per source, not permanent --------
const R = await register("recovery-rate@example.test", "Recovery Rate", "old-pass-123");
const rCodes = await call("/api/app/recovery-codes", { method: "POST", token: R.token, body: { password: "old-pass-123" } });
for (let i = 0; i < 10; i++) {
  await call("/api/app/recover", { method: "POST", ip: `198.51.100.${i + 1}`, body: { email: "recovery-rate@example.test", code: "ZZZZ-ZZZZ", newPassword: "new-pass-456" } });
}
const accountLocked = await call("/api/app/recover", { method: "POST", ip: "198.51.100.99", body: { email: "recovery-rate@example.test", code: rCodes.data.codes[0], newPassword: "new-pass-456" } });
check("rate limit per account: after 10 failures a correct code is refused with 429", accountLocked.status === 429 && accountLocked.headers.get("retry-after"));
database.prepare("UPDATE signin_attempts SET window_start = window_start - 16 * 60 * 1000 WHERE client_key LIKE 'rec-acct:%'").run();
for (let i = 0; i < 30; i++) {
  await call("/api/app/recover", { method: "POST", ip: "192.0.2.50", body: { email: `spray-${i}@example.test`, code: "AAAA-AAAA", newPassword: "new-pass-456" } });
}
const sourceLocked = await call("/api/app/recover", { method: "POST", ip: "192.0.2.50", body: { email: "recovery-rate@example.test", code: rCodes.data.codes[0], newPassword: "new-pass-456" } });
check("rate limit per source: after 30 failures from one IP, a request is refused with 429", sourceLocked.status === 429);
check("no raw email or IP is stored in the rate-limit keys", database.prepare("SELECT client_key FROM signin_attempts WHERE client_key LIKE 'rec-%'").all()
  .every(row => !row.client_key.includes("@") && !/\d+\.\d+\.\d+\.\d+/.test(row.client_key)));

// ---- (b)/(f) valid code: new password, single use, sessions revoked -----
const recover = await call("/api/app/recover", { method: "POST", ip: "203.0.113.20",
  body: { email: "recovery-a@example.test", code: plainCodes[0], newPassword: "new-pass-456" } });
check("a valid recovery code sets the new password", recover.status === 200 && recover.data?.ok === true);
check("older sessions are signed out (old bearer token and cookie are dead)", (await call("/api/app/me", { token: A.token })).status === 401 &&
  (await call("/", { cookie: "triphasic_session=" + A.token })).headers.get("Location")?.endsWith("/signin"));
check("old password no longer works and the new password signs in", (await loginWith("recovery-a@example.test", "old-pass-123")).status === 401);
const newLogin = await loginWith("recovery-a@example.test", "new-pass-456");
check("new password login succeeds", newLogin.status === 200 && newLogin.data?.token && newLogin.data.token !== A.token);
const reuse = await call("/api/app/recover", { method: "POST", ip: "203.0.113.21",
  body: { email: "recovery-a@example.test", code: plainCodes[0], newPassword: "another-pass-789" } });
check("the same code cannot be reused", reuse.status === 400 && reuse.data?.error === unknown.data.error);
check("other unused codes are invalidated after a reset", database.prepare("SELECT COUNT(*) AS n FROM recovery_codes WHERE user_id = ?").get(A.account.id).n === 0);
check("journals, membership, screening and age holds are unchanged by a reset",
  accountSnapshot() === before &&
  database.prepare("SELECT data FROM training_logs WHERE user_id = ?").get(A.account.id).data === journalDoc &&
  database.prepare("SELECT program FROM entitlements WHERE user_id = ?").get(A.account.id).program === "functional" &&
  database.prepare("SELECT expires_at FROM apple_subscriptions WHERE original_transaction_id = ?").get("recovery-apple-1").expires_at === appleExpires);
const meNew = await call("/api/app/me", { token: newLogin.data.token });
check("membership still reads as active after the reset", meNew.data?.membership?.state === "active" && meNew.data.membership.entitled === true);

// ---- Issue #310: no account-wide lockout; guessing is limited per source --
// A legacy failed_attempts/locked_until row (written by the old code) must no
// longer block the member's correct password, and a recovery reset still works.
database.prepare("UPDATE app_logins SET failed_attempts = 10, locked_until = ? WHERE user_id = ?").run(Date.now() + 15 * 60000, R.account.id);
check("a legacy account lock row no longer blocks the member's correct password", (await loginWith("recovery-rate@example.test", "old-pass-123")).status === 200);
const rRecover = await call("/api/app/recover", { method: "POST", ip: "203.0.113.22",
  body: { email: "recovery-rate@example.test", code: rCodes.data.codes[0], newPassword: "new-pass-456" } });
check("a valid recovery code still resets the password after a legacy lock row", rRecover.status === 200 &&
  (await loginWith("recovery-rate@example.test", "new-pass-456")).status === 200);

// ---- (e) owner tool reset ----------------------------------------------
const jason = "triphasic_session=" + createHmac("sha256", SECRET).update("jason").digest("base64url");
const membersPage = await call("/members", { cookie: jason });
check("the owner tool shows the password-reset form", membersPage.status === 200 &&
  membersPage.text.includes("Password reset (email accounts)") && membersPage.text.includes('value="passwordreset"'));
const nonOwner = await call("/members", { cookie: "triphasic_session=" + newLogin.data.token });
check("the password-reset tool is owner-only", nonOwner.status === 404);
const noIdentity = await call("/members", { cookie: jason, method: "POST", form: { action: "passwordreset", email: "recovery-b@example.test", identity: "" } });
check("an owner reset needs a documented identity check", noIdentity.status === 200 && noIdentity.text.includes("Record how you checked") &&
  database.prepare("SELECT COUNT(*) AS n FROM owner_password_resets").get().n === 0);
const issued = await call("/members", { cookie: jason, method: "POST", form: { action: "passwordreset", email: "recovery-b@example.test", identity: "Photo ID on video call, ticket 42" } });
const linkMatch = issued.text.match(/\/recover\/owner\?token=([A-Za-z0-9_-]+)/);
const ownerToken = linkMatch?.[1];
const resetRow = database.prepare("SELECT * FROM owner_password_resets WHERE user_id = ?").get(B.account.id);
check("the owner tool issues a single-use reset link and records it without the secret", issued.status === 200 && !!ownerToken &&
  !!resetRow && resetRow.token_hash !== ownerToken && !resetRow.token_hash.includes(ownerToken) &&
  resetRow.reason.includes("Photo ID on video call") && resetRow.issued_by === "jason" &&
  Number(resetRow.expires_at) - Date.now() <= 30 * 60 * 1000 && Number(resetRow.expires_at) > Date.now());
const resetPage = await call(`/recover/owner?token=${encodeURIComponent(ownerToken)}`);
check("the owner reset page opens for the member", resetPage.status === 200 && resetPage.text.includes('action="/recover/owner"'));
const ownerReset = await call("/recover/owner", { method: "POST", form: { token: ownerToken, newPassword: "owner-new-pass-1" } });
check("a valid owner reset link sets a new password", ownerReset.status === 200 && ownerReset.text.includes("password has been changed"));
check("the owner reset signs out older sessions and works with the new password", (await call("/api/app/me", { token: B.token })).status === 401 &&
  (await loginWith("recovery-b@example.test", "old-pass-123")).status === 401 &&
  (await loginWith("recovery-b@example.test", "owner-new-pass-1")).status === 200);
const ownerReuse = await call("/recover/owner", { method: "POST", form: { token: ownerToken, newPassword: "owner-new-pass-2" } });
check("the owner reset link cannot be reused", ownerReuse.status === 400 && ownerReuse.text.includes("invalid or has expired") &&
  database.prepare("SELECT used_at FROM owner_password_resets WHERE user_id = ?").get(B.account.id).used_at);
const issued2 = await call("/members", { cookie: jason, method: "POST", form: { action: "passwordreset", email: "recovery-b@example.test", identity: "In-person ID check" } });
const token2 = issued2.text.match(/\/recover\/owner\?token=([A-Za-z0-9_-]+)/)?.[1];
database.prepare("UPDATE owner_password_resets SET expires_at = ? WHERE used_at IS NULL").run(Date.now() - 1000);
const expiredOwner = await call("/recover/owner", { method: "POST", form: { token: token2, newPassword: "owner-new-pass-3" } });
check("an expired owner reset token is refused", expiredOwner.status === 400 && expiredOwner.text.includes("invalid or has expired"));

// ---- FB-03 audit: newer owner link cancels older; any successful reset cancels unused links --
const W = await register("recovery-links@example.test", "Recovery Links", "old-pass-123");
const wIssue1 = await call("/members", { cookie: jason, method: "POST", form: { action: "passwordreset", email: "recovery-links@example.test", identity: "ID check 1" } });
const wToken1 = wIssue1.text.match(/\/recover\/owner\?token=([A-Za-z0-9_-]+)/)?.[1];
const wIssue2 = await call("/members", { cookie: jason, method: "POST", form: { action: "passwordreset", email: "recovery-links@example.test", identity: "ID check 2" } });
const wToken2 = wIssue2.text.match(/\/recover\/owner\?token=([A-Za-z0-9_-]+)/)?.[1];
const wOldPage = await call(`/recover/owner?token=${encodeURIComponent(wToken1)}`);
const wOldUse = await call("/recover/owner", { method: "POST", form: { token: wToken1, newPassword: "hijack-pass-1" } });
check("issuing a newer owner reset link cancels the older unused link", !!wToken1 && !!wToken2 && wOldPage.status === 400 && wOldUse.status === 400 &&
  database.prepare("SELECT COUNT(*) AS n FROM owner_password_resets WHERE user_id = ? AND used_at IS NULL").get(W.account.id).n === 1);
const wNewUse = await call("/recover/owner", { method: "POST", form: { token: wToken2, newPassword: "newer-pass-222" } });
const wOldAfter = await call("/recover/owner", { method: "POST", form: { token: wToken1, newPassword: "hijack-pass-2" } });
check("using the newer link works once and the older link stays dead", wNewUse.status === 200 && wOldAfter.status === 400 &&
  (await loginWith("recovery-links@example.test", "newer-pass-222")).status === 200 &&
  database.prepare("SELECT COUNT(*) AS n FROM owner_password_resets WHERE user_id = ? AND used_at IS NULL").get(W.account.id).n === 0);

const V = await register("recovery-crosscancel@example.test", "Recovery Cross", "old-pass-123");
const vCodes = await call("/api/app/recovery-codes", { method: "POST", token: V.token, body: { password: "old-pass-123" } });
const vIssue = await call("/members", { cookie: jason, method: "POST", form: { action: "passwordreset", email: "recovery-crosscancel@example.test", identity: "ID check cross" } });
const vToken = vIssue.text.match(/\/recover\/owner\?token=([A-Za-z0-9_-]+)/)?.[1];
const vRecover = await call("/api/app/recover", { method: "POST", ip: "203.0.113.30", body: { email: "recovery-crosscancel@example.test", code: vCodes.data.codes[0], newPassword: "cross-new-pass-1" } });
const vOldLink = await call("/recover/owner", { method: "POST", form: { token: vToken, newPassword: "cross-owner-pass-2" } });
check("a successful recovery-code reset cancels unused owner reset links", vRecover.status === 200 && vOldLink.status === 400 &&
  database.prepare("SELECT COUNT(*) AS n FROM owner_password_resets WHERE user_id = ? AND used_at IS NULL").get(V.account.id).n === 0);

// ---- FB-03 audit: account deletion removes recovery codes and owner reset records --
const Z = await register("recovery-delete@example.test", "Recovery Delete", "delete-pass-123");
const zCodes = await call("/api/app/recovery-codes", { method: "POST", token: Z.token, body: { password: "delete-pass-123" } });
const zIssue = await call("/members", { cookie: jason, method: "POST", form: { action: "passwordreset", email: "recovery-delete@example.test", identity: "Photo ID, ticket 77" } });
const zCountsBefore = {
  codes: database.prepare("SELECT COUNT(*) AS n FROM recovery_codes WHERE user_id = ?").get(Z.account.id).n,
  resets: database.prepare("SELECT COUNT(*) AS n FROM owner_password_resets WHERE user_id = ?").get(Z.account.id).n
};
const zDelete = await call("/api/app/delete", { method: "POST", token: Z.token, body: { password: "delete-pass-123" } });
check("account deletion removes recovery codes and owner reset records", zCodes.status === 200 && zIssue.status === 200 &&
  zCountsBefore.codes === 10 && zCountsBefore.resets === 1 && zDelete.status === 200 && zDelete.data?.deleted === true &&
  database.prepare("SELECT COUNT(*) AS n FROM recovery_codes WHERE user_id = ?").get(Z.account.id).n === 0 &&
  database.prepare("SELECT COUNT(*) AS n FROM owner_password_resets WHERE user_id = ?").get(Z.account.id).n === 0);

// ---- FB-03 audit: atomic code replacement, no PBKDF2 loop, reset kills handoffs ----
{
  const Y = await register("recovery-atomic@example.test", "Recovery Atomic");
  const yFirst = await call("/api/app/recovery-codes", { method: "POST", token: Y.token, body: { password: "old-pass-123" } });
  const oldHashes = database.prepare("SELECT code_hash FROM recovery_codes WHERE user_id = ? ORDER BY code_hash").all(Y.account.id).map(row => row.code_hash);
  failRecoveryInsertAt = 4;
  const yFail = await call("/api/app/recovery-codes", { method: "POST", token: Y.token, body: { password: "old-pass-123" } });
  failRecoveryInsertAt = 0;
  const afterFail = database.prepare("SELECT code_hash FROM recovery_codes WHERE user_id = ? ORDER BY code_hash").all(Y.account.id).map(row => row.code_hash);
  const yMe = await call("/api/app/me", { token: Y.token });
  const yRetry = await call("/api/app/recovery-codes", { method: "POST", token: Y.token, body: { password: "old-pass-123" } });
  check("a failed code replacement keeps the old set intact and returns no new codes",
    yFirst.status === 200 && yFail.status >= 500 && !yFail.data?.codes &&
    afterFail.length === 10 && JSON.stringify(afterFail) === JSON.stringify(oldHashes) &&
    yMe.data?.recovery?.hasCodes === true && yMe.data.recovery.count === 10 &&
    yRetry.status === 200 && yRetry.data?.codes?.length === 10);
}
{
  const T = await register("recovery-race@example.test", "Recovery Race");
  const [t1, t2] = await Promise.all([
    call("/api/app/recovery-codes", { method: "POST", token: T.token, body: { password: "old-pass-123" } }),
    call("/api/app/recovery-codes", { method: "POST", token: T.token, body: { password: "old-pass-123" } })
  ]);
  const raceRows = database.prepare("SELECT code_hash, salt FROM recovery_codes WHERE user_id = ?").all(T.account.id);
  const matchesSet = codes => Array.isArray(codes) && raceRows.length === 10 &&
    raceRows.every(row => codes.some(code => codeHashFor(code, row.salt) === row.code_hash));
  check("two simultaneous code replacements leave exactly one working set of ten codes",
    t1.status === 200 && t2.status === 200 && raceRows.length === 10 &&
    ((matchesSet(t1.data?.codes) && !matchesSet(t2.data?.codes)) || (matchesSet(t2.data?.codes) && !matchesSet(t1.data?.codes))));
}
{
  const H = await register("recovery-handoff@example.test", "Recovery Handoff");
  const hHandoff = await call("/api/app/handoff", { method: "POST", token: H.token, body: {} });
  const hCodes = await call("/api/app/recovery-codes", { method: "POST", token: H.token, body: { password: "old-pass-123" } });
  const hRecover = await call("/api/app/recover", { method: "POST", ip: "203.0.113.40", body: { email: "recovery-handoff@example.test", code: hCodes.data.codes[0], newPassword: "handoff-new-pass-1" } });
  const hUrl = new URL(hHandoff.data.url);
  const hRedeem = await call(hUrl.pathname + hUrl.search);
  check("a handoff link made before a recovery-code reset cannot sign in after it",
    hHandoff.status === 200 && hRecover.status === 200 && hRedeem.status === 303 &&
    (hRedeem.headers.get("Location") ?? "").endsWith("/signin") && !hRedeem.headers.get("Set-Cookie"));
}
{
  const HH = await register("recovery-handoff-owner@example.test", "Recovery Handoff Owner");
  const hhHandoff = await call("/api/app/handoff", { method: "POST", token: HH.token, body: {} });
  const hhIssue = await call("/members", { cookie: jason, method: "POST", form: { action: "passwordreset", email: "recovery-handoff-owner@example.test", identity: "ID check handoff" } });
  const hhToken = hhIssue.text.match(/\/recover\/owner\?token=([A-Za-z0-9_-]+)/)?.[1];
  const hhReset = await call("/recover/owner", { method: "POST", form: { token: hhToken, newPassword: "owner-handoff-pass-1" } });
  const hhUrl = new URL(hhHandoff.data.url);
  const hhRedeem = await call(hhUrl.pathname + hhUrl.search);
  check("a handoff link made before an owner reset cannot sign in after it",
    hhHandoff.status === 200 && !!hhToken && hhReset.status === 200 && hhRedeem.status === 303 &&
    (hhRedeem.headers.get("Location") ?? "").endsWith("/signin") && !hhRedeem.headers.get("Set-Cookie"));
}

const failed = results.filter(r => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} account recovery checks passed`);
process.exit(failed.length ? 1 : 0);

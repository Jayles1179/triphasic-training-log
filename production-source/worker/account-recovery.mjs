// --- Account recovery for email accounts (Issue #306, LAUNCH 90) ----------
// Concatenated into the Worker bundle ahead of worker/membership.mjs.
//
// A signed-in member creates one-time recovery codes (shown once, 16 random
// characters, stored only as salted SHA-256 hashes). A valid code sets a new password, works
// once, clears sign-in lockouts and rotates the session secret so every
// older session is signed out. Journals, membership, screening and age
// holds are not touched. A member with no code can contact support; the
// owner tool at /members issues a single-use, 30-minute reset link after a
// documented identity check, and records the issue without the secret.
// Public responses never reveal whether an email has an account, and
// attempts are rate limited per account and per source.

const RECOVERY_CODE_COUNT = 10;
const RECOVERY_CODE_TTL_MS = 365 * 24 * 60 * 60 * 1000;
const OWNER_RESET_TTL_MS = 30 * 60 * 1000;
const RECOVERY_WINDOW_MS = 15 * 60 * 1000;
const RECOVERY_ACCOUNT_MAX = 10;
const RECOVERY_SOURCE_MAX = 30;
const RECOVERY_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

let recoveryEnsured = false;
async function ensureRecovery(env) {
  if (recoveryEnsured) return;
  await ensureMembership(env);
  for (const sql of [
    `CREATE TABLE IF NOT EXISTS recovery_codes (
      code_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      salt TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      used_at TEXT,
      created_at TEXT NOT NULL)`,
    "CREATE INDEX IF NOT EXISTS recovery_codes_user ON recovery_codes (user_id)",
    `CREATE TABLE IF NOT EXISTS owner_password_resets (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      issued_by TEXT NOT NULL,
      reason TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      used_at TEXT)`,
    "CREATE INDEX IF NOT EXISTS owner_password_resets_user ON owner_password_resets (user_id)"
  ]) await env.DB.prepare(sql).run();
  recoveryEnsured = true;
}

function recoveryCodeRandom() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  let out = "";
  for (const byte of bytes) out += RECOVERY_ALPHABET[byte % RECOVERY_ALPHABET.length];
  return out.slice(0, 4) + "-" + out.slice(4, 8) + "-" + out.slice(8, 12) + "-" + out.slice(12);
}
const normalRecoveryCode = value => typeof value === "string"
  ? value.toUpperCase().replace(/[^A-Z0-9]/g, "") : "";
// 16 random characters (80 bits) have enough entropy for a fast salted
// SHA-256 hash; PBKDF2 is kept for passwords only.
async function recoveryCodeHash(code, salt) {
  return sha256B64(salt + ":" + normalRecoveryCode(code));
}
async function recoveryStatus(env, userId) {
  await ensureRecovery(env);
  const now = Date.now();
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS n, MAX(expires_at) AS expires_at FROM recovery_codes WHERE user_id = ? AND used_at IS NULL AND expires_at > ?")
    .bind(userId, now).first();
  return {hasCodes: Number(row?.n ?? 0) > 0, count: Number(row?.n ?? 0),
    expiresAt: row?.n ? new Date(Number(row.expires_at)).toISOString() : null};
}

// POST /api/app/recovery-codes (signed in, password confirmed). Shows new
// codes once; any older unused codes are replaced. All codes are built
// before the old set is touched, and the delete plus ten inserts run in one
// DB.batch, so a failure or a second request cannot destroy the old set or
// leave more than ten codes. One salt per code set: a recover attempt runs
// exactly one salted SHA-256 hash and compares it to the stored hashes.
async function appCreateRecoveryCodes(request, env, row, body) {
  if (request.method !== "POST") return json({error:"Method not allowed"}, 405);
  await ensureRecovery(env);
  const login = await env.DB.prepare("SELECT * FROM app_logins WHERE user_id = ?").bind(row.user_id).first();
  if (!login) return json({error:"Recovery codes are only for email sign-in accounts."}, 400);
  if (!constantTimeEqual(await passwordHash(String(body?.password ?? ""), login.salt), login.password_hash)) {
    return json({error:"Enter your password to confirm."}, 401);
  }
  const now = Date.now();
  const createdAt = new Date(now).toISOString();
  const expiresAt = now + RECOVERY_CODE_TTL_MS;
  const salt = randomB64(16);
  const codes = [];
  const statements = [env.DB.prepare("DELETE FROM recovery_codes WHERE user_id = ?").bind(row.user_id)];
  for (let i = 0; i < RECOVERY_CODE_COUNT; i++) {
    const code = recoveryCodeRandom();
    const hash = await recoveryCodeHash(code, salt);
    statements.push(env.DB.prepare("INSERT INTO recovery_codes (code_hash, user_id, salt, expires_at, created_at) VALUES (?, ?, ?, ?, ?)")
      .bind(hash, row.user_id, salt, expiresAt, createdAt));
    codes.push(code);
  }
  if (typeof env.DB.batch === "function") await env.DB.batch(statements);
  else for (const statement of statements) await statement.run();
  return json({codes, expiresAt:new Date(expiresAt).toISOString(),
    note:"Save these codes now. They are shown once and each works once."});
}

// Rate limit bookkeeping (hashed keys in the existing signin_attempts table).
async function recoveryRateKey(env, kind, value) {
  if (!env.SESSION_SECRET) return null;
  const digest = await sha256B64(env.SESSION_SECRET + ":recovery-" + kind + ":" + value);
  return "rec-" + kind + ":" + digest;
}
async function ensureRecoveryAttempts(env) {
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS signin_attempts (
    client_key TEXT PRIMARY KEY, window_start INTEGER NOT NULL, failures INTEGER NOT NULL)`).run();
}
async function recoveryRateState(env, keys, now = Date.now()) {
  await ensureRecoveryAttempts(env);
  for (const {key, max} of keys) {
    if (!key) continue;
    const row = await env.DB.prepare("SELECT window_start, failures FROM signin_attempts WHERE client_key = ?").bind(key).first();
    if (row && now - row.window_start < RECOVERY_WINDOW_MS && row.failures >= max) {
      return {blocked:true, retryAfter:Math.ceil((row.window_start + RECOVERY_WINDOW_MS - now) / 1000)};
    }
  }
  return {blocked:false, retryAfter:0};
}
async function recordRecoveryFailure(env, keys, now = Date.now()) {
  await ensureRecoveryAttempts(env);
  for (const {key} of keys) {
    if (!key) continue;
    await env.DB.prepare(`INSERT INTO signin_attempts (client_key, window_start, failures) VALUES (?1, ?2, 1)
      ON CONFLICT(client_key) DO UPDATE SET
        failures = CASE WHEN ?2 - window_start >= ?3 THEN 1 ELSE failures + 1 END,
        window_start = CASE WHEN ?2 - window_start >= ?3 THEN ?2 ELSE window_start END`)
      .bind(key, now, RECOVERY_WINDOW_MS).run();
  }
  await env.DB.prepare("DELETE FROM signin_attempts WHERE window_start < ?").bind(now - 24 * 60 * 60 * 1000).run();
}
async function clearRecoveryAccountLimit(env, accountKey, now = Date.now()) {
  if (!accountKey) return;
  try { await env.DB.prepare("DELETE FROM signin_attempts WHERE client_key = ?").bind(accountKey).run(); } catch {}
}
const recoverySourceKey = (request, env) => recoveryRateKey(env, "ip", request.headers.get("CF-Connecting-IP") ?? "");

// Shared password change for a recovery code or an owner-issued reset.
// Only the login password, lockout counters, handoff links, recovery codes
// and the session secret change, all in one DB.batch. Journals, membership,
// screening and age holds are kept.
async function applyPasswordReset(env, userId, newPassword) {
  const salt = randomB64(16);
  const hash = await passwordHash(newPassword, salt);
  const now = new Date().toISOString();
  const sessionHash = await sessionCookieValue(env.SESSION_SECRET, `session:${userId}:${crypto.randomUUID()}`);
  const statements = [
    env.DB.prepare("UPDATE app_logins SET password_hash = ?, salt = ?, failed_attempts = 0, locked_until = 0 WHERE user_id = ?")
      .bind(hash, salt, userId),
    // Rotate the session secret value: every older cookie and bearer token is
    // now dead. Nothing else on the account changes.
    env.DB.prepare("UPDATE accounts SET session_hash = ? WHERE user_id = ?").bind(sessionHash, userId),
    // A handoff link made before the reset must not sign in after it.
    env.DB.prepare("DELETE FROM app_handoffs WHERE user_id = ?").bind(userId),
    // A used password invalidates all recovery codes until the member makes
    // a fresh set.
    env.DB.prepare("DELETE FROM recovery_codes WHERE user_id = ?").bind(userId),
    // Any other unused owner-issued reset links are cancelled after a reset.
    env.DB.prepare("UPDATE owner_password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL")
      .bind(now, userId)
  ];
  if (typeof env.DB.batch === "function") await env.DB.batch(statements);
  else for (const statement of statements) await statement.run();
}

const recoveryBadCode = () => json({error:"That recovery code is not valid."}, 400);

// POST /api/app/recover — public. Same generic answer for unknown email,
// wrong code, expired code and reused code.
async function appRecover(env, body, request) {
  await ensureRecovery(env);
  const email = normalEmail(body?.email);
  const code = normalRecoveryCode(body?.code);
  const newPassword = typeof body?.newPassword === "string" ? body.newPassword : "";
  const sourceKey = await recoverySourceKey(request, env);
  const accountKey = email ? await recoveryRateKey(env, "acct", email) : null;
  const limitKeys = [{key:accountKey, max:RECOVERY_ACCOUNT_MAX}, {key:sourceKey, max:RECOVERY_SOURCE_MAX}];
  const limited = await recoveryRateState(env, limitKeys);
  if (limited.blocked) {
    return new Response(JSON.stringify({error:"Too many attempts. Try again later."}), {status:429,
      headers:{...responseHeaders, "Content-Type":"application/json", "Retry-After":String(Math.max(1, limited.retryAfter))}});
  }
  const fail = async () => {
    await recordRecoveryFailure(env, limitKeys);
    return recoveryBadCode();
  };
  if (!validEmail(email)) {
    // One hash in every case, so response time never says whether the email
    // exists or how many codes the account has.
    await recoveryCodeHash(code || "x", randomB64(16));
    return fail();
  }
  const login = await env.DB.prepare("SELECT * FROM app_logins WHERE email = ?").bind(email).first();
  const now = Date.now();
  const codes = login
    ? (await env.DB.prepare("SELECT * FROM recovery_codes WHERE user_id = ? AND used_at IS NULL").bind(login.user_id).all()).results
    : [];
  // One salt per code set: exactly one salted SHA-256 hash per attempt
  // (including unknown emails and accounts with no codes), then compare
  // that single hash against the stored hashes.
  const salt = codes[0]?.salt ?? randomB64(16);
  const hash = await recoveryCodeHash(code || "x", salt);
  let matched = null;
  if (login && code && codes.length) {
    for (const row of codes) {
      if (constantTimeEqual(hash, row.code_hash)) { matched = row; break; }
    }
  }
  if (!matched || Number(matched.expires_at) <= now) return fail();
  if (newPassword.length < 8 || newPassword.length > 200) {
    return json({error:"Use a password of at least 8 characters."}, 400);
  }
  // Claim the code atomically so two concurrent requests cannot both use it.
  const claimed = await env.DB.prepare("UPDATE recovery_codes SET used_at = ? WHERE code_hash = ? AND used_at IS NULL RETURNING code_hash")
    .bind(new Date(now).toISOString(), matched.code_hash).first();
  if (!claimed) return fail();
  await applyPasswordReset(env, login.user_id, newPassword);
  await clearRecoveryAccountLimit(env, accountKey, now);
  return json({ok:true, message:"Your password has been changed. Sign in with your new password."});
}

// ---- Owner tool: single-use short-lived reset after identity check ------
async function ownerIssuePasswordReset(env, form) {
  await ensureRecovery(env);
  const email = normalEmail(form?.get("email") ?? "");
  const identity = String(form?.get("identity") ?? "").trim().slice(0, 300);
  if (!validEmail(email)) return "Enter a valid account email.";
  if (identity.length < 3) return "Record how you checked the member's identity first (for example, photo ID on a video call).";
  const login = await env.DB.prepare("SELECT user_id FROM app_logins WHERE email = ?").bind(email).first();
  if (!login) return "No email account matches that address.";
  const token = randomB64(32).replace(/[+/=]/g, "");
  const tokenHash = await sha256B64(token);
  const now = Date.now();
  const createdAt = new Date(now).toISOString();
  // A newly issued link cancels every older unused link for this member.
  await env.DB.prepare("UPDATE owner_password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL")
    .bind(createdAt, login.user_id).run();
  await env.DB.prepare(`INSERT INTO owner_password_resets
    (token_hash, user_id, issued_by, reason, created_at, expires_at) VALUES (?, ?, 'jason', ?, ?, ?)`)
    .bind(tokenHash, login.user_id, identity, createdAt, now + OWNER_RESET_TTL_MS).run();
  const origin = typeof env.WEB_PUBLIC_ORIGIN === "string" && /^https:\/\//.test(env.WEB_PUBLIC_ORIGIN)
    ? env.WEB_PUBLIC_ORIGIN.replace(/\/+$/, "") : "https://app.cgaathletics.fit";
  return `Single-use reset link for ${esc(email)} — <a href="${origin}/recover/owner?token=${encodeURIComponent(token)}">${origin}/recover/owner?token=${encodeURIComponent(token)}</a>. It expires in 30 minutes and works once. Only the hash and the identity-check note are stored.`;
}

async function ownerResetTokenRecord(env, token) {
  // The GET page can be the first recovery request in a fresh Worker.
  await ensureRecovery(env);
  if (typeof token !== "string" || !token || token.length > 200) return null;
  const hash = await sha256B64(token);
  const row = await env.DB.prepare("SELECT * FROM owner_password_resets WHERE token_hash = ?").bind(hash).first();
  return row ? {row, hash} : null;
}

function recoveryPage(title, body) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#0C1828"><title>${esc(title)} · CGA Athletics</title><style>${pageStyle}</style></head>
<body><main><header><p class="eyebrow">CGA ATHLETICS</p><h1>${esc(title)}</h1>
<nav><a href="https://cgaathletics.fit/">Home</a><a href="/signin">Sign in</a><a href="https://cgaathletics.fit/support">Support</a></nav></header>
${body}<footer><p>CGA Athletics · Where Strength Finds Purpose · cgaathletics.fit</p></footer></main></body></html>`;
}
function recoveryFormPage({ error = "", message = "" } = {}) {
  return recoveryPage("Account recovery", `
    ${message ? `<div class="card"><p>${esc(message)}</p></div>` : ""}
    ${error ? `<div class="card"><p role="alert">${esc(error)}</p></div>` : ""}
    <p>Use one of the recovery codes you saved from Profile. Each code works once and signs out your older sessions. Your training history, membership and screening stay as they are.</p>
    <form method="post" action="/recover" class="card">
      <label>Email<input name="email" type="email" autocomplete="username" required></label>
      <label>Recovery code<input name="code" type="text" autocomplete="one-time-code" required placeholder="XXXX-XXXX-XXXX-XXXX"></label>
      <label>New password<input name="newPassword" type="password" autocomplete="new-password" minlength="8" required><small>At least 8 characters.</small></label>
      <button type="submit">Set new password</button>
    </form>
    <p>No recovery code? <a href="https://cgaathletics.fit/support">Contact CGA Support</a> for a verified reset. <a href="https://cgaathletics.fit/">Return home</a>.</p>`);
}
function ownerResetFormPage({ error = "", message = "" } = {}) {
  return recoveryPage("Reset your password", `
    ${message ? `<div class="card"><p>${esc(message)}</p></div>` : ""}
    ${error ? `<div class="card"><p role="alert">${esc(error)}</p></div>` : ""}
    <p>This single-use link came from CGA Support after an identity check. It expires in 30 minutes and works once. Your training history, membership and screening stay as they are.</p>
    <form method="post" action="/recover/owner" class="card">
      <input type="hidden" name="token" value="${esc(error ? "" : "")}">
      <label>New password<input name="newPassword" type="password" autocomplete="new-password" minlength="8" required><small>At least 8 characters.</small></label>
      <button type="submit">Set new password</button>
    </form>
    <p><a href="/signin">Back to sign in</a> · <a href="https://cgaathletics.fit/support">Support</a> · <a href="https://cgaathletics.fit/">Home</a></p>`);
}
function ownerResetFormWithToken(token, options = {}) {
  return recoveryPage("Reset your password", `
    ${options.message ? `<div class="card"><p>${esc(options.message)}</p></div>` : ""}
    ${options.error ? `<div class="card"><p role="alert">${esc(options.error)}</p></div>` : ""}
    <p>This single-use link came from CGA Support after an identity check. It expires in 30 minutes and works once. Your training history, membership and screening stay as they are.</p>
    <form method="post" action="/recover/owner" class="card">
      <input type="hidden" name="token" value="${esc(token)}">
      <label>New password<input name="newPassword" type="password" autocomplete="new-password" minlength="8" required><small>At least 8 characters.</small></label>
      <button type="submit">Set new password</button>
    </form>
    <p><a href="/signin">Back to sign in</a> · <a href="https://cgaathletics.fit/support">Support</a> · <a href="https://cgaathletics.fit/">Home</a></p>`);
}

async function ownerResetRedeem(env, token, newPassword) {
  await ensureRecovery(env);
  const found = await ownerResetTokenRecord(env, token);
  if (!found) return {withToken:false, status:400, error:"This reset link is invalid or has expired."};
  const now = Date.now();
  if (found.row.used_at || Number(found.row.expires_at) <= now) {
    return {withToken:false, status:400, error:"This reset link is invalid or has expired."};
  }
  if (typeof newPassword !== "string" || newPassword.length < 8 || newPassword.length > 200) {
    return {withToken:true, status:400, error:"Use a password of at least 8 characters."};
  }
  const claimed = await env.DB.prepare("UPDATE owner_password_resets SET used_at = ? WHERE token_hash = ? AND used_at IS NULL RETURNING token_hash")
    .bind(new Date(now).toISOString(), found.hash).first();
  if (!claimed) return {withToken:false, status:400, error:"This reset link is invalid or has expired."};
  await applyPasswordReset(env, found.row.user_id, newPassword);
  return {withToken:false, status:200, message:"Your password has been changed. Sign in with your new password."};
}

// Routes: /recover and /recover/owner (web pages on the app host).
async function accountRecoveryRoutes(request, env, url) {
  if (url.pathname === "/recover") {
    if (request.method === "GET" || request.method === "HEAD") {
      return new Response(request.method === "HEAD" ? null : recoveryFormPage(), {headers:{...responseHeaders, "Content-Type":"text/html; charset=utf-8"}});
    }
    if (request.method !== "POST") return json({error:"Method not allowed"}, 405);
    const origin = request.headers.get("Origin");
    if (origin && origin !== url.origin) return new Response("Invalid request", {status:403, headers:responseHeaders});
    let form;
    try { form = await request.formData(); } catch { form = new FormData(); }
    const response = await appRecover(env, {email:form.get("email") ?? "", code:form.get("code") ?? "",
      newPassword:form.get("newPassword") ?? ""}, request);
    const data = await response.json().catch(() => ({}));
    const status = response.status === 429 ? 429 : response.status === 200 ? 200 : 400;
    const page = recoveryFormPage({error: status === 200 ? "" : (data.error ?? "That recovery code is not valid."),
      message: status === 200 ? (data.message ?? "Your password has been changed.") : ""});
    return new Response(page, {status, headers:{...responseHeaders, "Content-Type":"text/html; charset=utf-8"}});
  }
  if (url.pathname === "/recover/owner") {
    if (request.method === "GET" || request.method === "HEAD") {
      const token = url.searchParams.get("token") ?? "";
      const found = await ownerResetTokenRecord(env, token);
      const now = Date.now();
      const valid = found && !found.row.used_at && Number(found.row.expires_at) > now;
      const page = valid ? ownerResetFormWithToken(token)
        : ownerResetFormPage({error:"This reset link is invalid or has expired."});
      return new Response(request.method === "HEAD" ? null : page, {status:valid ? 200 : 400, headers:{...responseHeaders, "Content-Type":"text/html; charset=utf-8"}});
    }
    if (request.method !== "POST") return json({error:"Method not allowed"}, 405);
    const origin = request.headers.get("Origin");
    if (origin && origin !== url.origin) return new Response("Invalid request", {status:403, headers:responseHeaders});
    let form;
    try { form = await request.formData(); } catch { form = new FormData(); }
    const token = String(form.get("token") ?? "");
    const result = await ownerResetRedeem(env, token, form.get("newPassword") ?? "");
    const page = result.status === 200 ? ownerResetFormPage({message:result.message})
      : result.withToken ? ownerResetFormWithToken(token, {error:result.error}) : ownerResetFormPage({error:result.error});
    return new Response(page, {status:result.status, headers:{...responseHeaders, "Content-Type":"text/html; charset=utf-8"}});
  }
  return null;
}

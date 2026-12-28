// Issue #294 Batch D — self-service rights and incident readiness verification.
// Synthetic accounts only, in-memory D1. No production data or destructive tests.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createHmac } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { Readable } from "node:stream";

const ROOT = new URL("../", import.meta.url).pathname;
const SOURCE_DIR = ROOT + "production-source/";
const report = readFileSync(ROOT + "docs/privacy/RIGHTS_INCIDENT_READINESS_294.md", "utf8");
const inventory = readFileSync(ROOT + "docs/privacy/DATA_INVENTORY_294.md", "utf8");
const appPages = readFileSync(SOURCE_DIR + "worker/app-pages.mjs", "utf8");
const index = readFileSync(SOURCE_DIR + "worker/index.mjs", "utf8");
const membership = readFileSync(SOURCE_DIR + "worker/membership.mjs", "utf8");
const nativeApp = readFileSync(ROOT + "ios-app/www/app.js", "utf8");

test("rights report covers account types, gaps and pending owner/counsel decisions", () => {
  assert.doesNotMatch(report, /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/, "redacted report has no email addresses");
  assert.doesNotMatch(report, /Bearer\s+[A-Za-z0-9._-]{10,}/, "no credentials");
  for (const kind of ["App account", "Coach-issued member", "Legacy member account", "Owner/fixed account"]) {
    assert.ok(report.includes(kind), `account type covered: ${kind}`);
  }
  for (const right of ["Access", "Correct", "Copy / export", "Delete", "Appeal / support", "Choices / opt-out", "Account isolation"]) {
    assert.ok(report.includes(`| ${right} |`), `rights row covered: ${right}`);
  }
  for (const gap of ["GAP-1", "GAP-2", "GAP-3", "GAP-4"]) assert.ok(report.includes(gap));
  assert.match(report, /PENDING owner/);
  assert.match(report, /PENDING counsel/);
  for (const pending of ["GAP-1", "backups", "credentials/MFA", "notification", "privacy\/terms updates", "applicability", "child data"]) {
    assert.ok(report.match(new RegExp(pending.replace("/", "\\/"))), `pending item listed: ${pending}`);
  }
  assert.match(report, /does not grant any permission to change secrets, permissions or\s+production data/);
  assert.match(report.replace(/\s+/g, " "), /No legal deadline or notification conclusion is asserted here/);
  // Integration with #236/#205/#269 and #216 is explicit.
  for (const ref of ["#236", "#205", "#269", "#216"]) assert.ok(report.includes(ref), `lane referenced: ${ref}`);
});

test("incident checklist integrates #236 stages with code evidence and honest gaps", () => {
  for (const stage of ["Detect and classify", "Contain", "Revoke and rotate credentials", "Preserve redacted evidence",
    "Roll back known-good release", "Restore tested backups", "Assess notification obligations", "Eradicate and recover", "Post-incident", "Coordination"]) {
    assert.ok(report.includes(stage), `incident stage present: ${stage}`);
  }
  assert.match(report, /D1 backup\/Time Travel retention/);
  assert.match(report, /not been tested/);
  assert.match(report, /No production restore was run here/);
  assert.match(report, /SESSION_SECRET/);
  assert.match(report, /APP_PIN/);
  assert.match(report, /STRAVA_CLIENT_SECRET/);
  assert.match(report, /Never put\s+secrets/i);
  assert.match(report, /Privacy page has no incident-notification statement|no incident-notification statement/);
  // The code facts the checklist relies on are real.
  assert.match(index, /const SECURITY_HEADERS = \{/);
  assert.match(index, /"Content-Security-Policy"/);
  assert.match(index, /"Permissions-Policy"/);
  assert.match(index, /Origin/);
  assert.match(membership, /registerRateLimited/);
  assert.match(membership, /PBKDF2|passwordHash/);
  assert.match(readFileSync(SOURCE_DIR + "worker/strava.mjs", "utf8"), /"AES-GCM"/);
  assert.match(readFileSync(SOURCE_DIR + "worker/strava.mjs", "utf8"), /STRAVA_REVOKE_RETENTION_MS = 30/);
  assert.match(readFileSync(ROOT + "ops/verify-security-shield-236.mjs", "utf8"), /security\.txt/);
  assert.match(report, /docs\/privacy\/DATA_INVENTORY_294\.md/);
  assert.match(report, /attribution\.check\.mjs/);
  assert.match(report, /two-account isolation/i);
  // #205 attribution stays first-party and unlinked at deletion; #269 surface has support/legal links.
  assert.match(appPages, /Global Privacy Control or Do Not Track/);
  assert.match(appPages, /attribution_tokens/);
  assert.match(report, /opaque random, hashed, opt-out\/region-aware, deleted with the account/);
  assert.match(appPages, /"\/support"/);
  assert.match(appPages, /"\/delete-account"/);
  assert.match(appPages, /Can’t open the app\? Send a deletion request through/);
  assert.match(report, /No overlapping implementation was added/);
});

test("synthetic accounts: app self-service deletion, coach-issued support path, anonymous support gap", async () => {
  execFileSync("node", ["scripts/build.mjs"], { cwd: SOURCE_DIR, stdio: "inherit" });
  const workerSource = await readFile(SOURCE_DIR + "dist/server/index.js", "utf8");
  const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"));
  const database = new DatabaseSync(":memory:");
  database.exec(await readFile(SOURCE_DIR + "drizzle/0000_training_logs.sql", "utf8"));
  const SECRET = "rights-incident-test-secret";
  const hmac = value => createHmac("sha256", SECRET).update(value).digest("base64url");
  const env = {
    DB: { prepare(sql) {
      const statement = database.prepare(sql);
      const wrap = values => ({ first: async () => statement.get(...values), run: async () => statement.run(...values), all: async () => ({ results: statement.all(...values) }) });
      return { bind: (...values) => wrap(values), ...wrap([]) };
    } },
    APP_PIN: "jason-test-pin", SESSION_SECRET: SECRET
  };
  const origin = "http://127.0.0.1:8800";
  const server = createServer(async (incoming, outgoing) => {
    try {
      const method = incoming.method;
      const body = method === "GET" || method === "HEAD" ? undefined : Readable.toWeb(incoming);
      const response = await worker.fetch(new Request(new URL(incoming.url, origin), { method, headers: new Headers(incoming.headers), body, duplex: "half" }), env);
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) { outgoing.writeHead(500); outgoing.end(String(error)); }
  });
  await new Promise(resolve => server.listen(8800, "127.0.0.1", resolve));
  const call = async (path, { method = "GET", cookie, form, jsonBody, originHeader = origin, token, headers: extraHeaders = {} } = {}) => {
    const headers = { ...extraHeaders };
    if (cookie) headers.cookie = cookie;
    if (token) headers.authorization = "Bearer " + token;
    let body;
    if (form) { headers["content-type"] = "application/x-www-form-urlencoded"; body = new URLSearchParams(form).toString(); }
    if (jsonBody !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(jsonBody); }
    if (method !== "GET") headers.origin = originHeader;
    const response = await fetch(origin + path, { method, headers, body, redirect: "manual" });
    return { status: response.status, text: await response.text(), headers: response.headers };
  };
  const jasonCookie = "triphasic_session=" + hmac("jason");
  // Public privacy/terms/support/delete pages are served on the apex host.
  const apexCall = async (path, { method = "GET", form } = {}) => {
    const headers = {};
    let body;
    if (form) { headers["content-type"] = "application/x-www-form-urlencoded"; body = new URLSearchParams(form).toString(); }
    const response = await worker.fetch(new Request("https://cgaathletics.fit" + path, { method, headers, body }), env);
    return { status: response.status, text: await response.text(), headers: response.headers };
  };
  try {
    // App account: link support, verify wrong-password refusal, delete, verify cleanup.
    const age = JSON.parse((await call("/api/app/age-eligibility", { method: "POST", jsonBody: { eligible: true } })).text);
    assert.ok(age.token);
    const registered = await call("/api/app/register", { method: "POST", jsonBody: {
      name: "Synthetic Rights", email: "rights@example.test", password: "password123", ageEligibilityToken: age.token } });
    assert.equal(registered.status, 201);
    const app = JSON.parse(registered.text);
    const token = app.token;
    assert.ok(token);
    const me = await call("/api/app/me", { token });
    assert.equal(me.status, 200);
    assert.equal(JSON.parse(me.text).account.name, "Synthetic Rights");
    const support = await call("/api/app/support", { method: "POST", token, jsonBody: {
      contact: "rights@example.test", topic: "privacy", message: "Synthetic copy request" } });
    assert.equal(support.status, 200);
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM support_requests WHERE user_id = ?").get(app.account.id).n, 1);
    const publicSupport = await apexCall("/support", { method: "POST", form: {
      contact: "  Rights@Example.TEST  ", topic: "privacy", message: "Synthetic public support" } });
    assert.equal(publicSupport.status, 303);
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM support_requests WHERE user_id IS NULL AND lower(trim(contact)) = 'rights@example.test'").get().n, 1);
    const wrong = await call("/api/app/delete", { method: "POST", token, jsonBody: { password: "wrong-password" } });
    assert.equal(wrong.status, 401, "app deletion requires the correct password");
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM accounts WHERE user_id = ?").get(app.account.id).n, 1);
    const deleted = await call("/api/app/delete", { method: "POST", token, jsonBody: { password: "password123" } });
    assert.equal(deleted.status, 200);
    const deletedBody = JSON.parse(deleted.text);
    assert.equal(deletedBody.deleted, true);
    assert.equal(deletedBody.stravaRevocation, "none");
    assert.match(deletedBody.note, /does not cancel an Apple subscription/);
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM accounts WHERE user_id = ?").get(app.account.id).n, 0);
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM app_logins WHERE user_id = ?").get(app.account.id).n, 0);
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM support_requests WHERE user_id = ? OR lower(trim(contact)) = 'rights@example.test'").get(app.account.id).n, 0, "linked and matching public support messages are deleted");
    assert.equal((await call("/api/app/me", { token })).status, 401, "old app token is dead after deletion");
    assert.ok(!(await call("/api/app/login", { method: "POST", jsonBody: { email: "rights@example.test", password: "password123" } })).text.includes('"token"'));

    // Coach-issued PIN member: shell/journal access works; no in-app delete route (support-mediated gap).
    const created = await call("/members", { method: "POST", cookie: jasonCookie, form: { action: "create", name: "Synthetic Coach", program: "rpe", adult: "1" } });
    assert.equal(created.status, 200);
    const pin = created.text.match(/their PIN is <strong>(\d{6})<\/strong>/)?.[1];
    assert.ok(pin);
    const signed = await call("/signin", { method: "POST", form: { pin } });
    const memberCookie = "triphasic_session=" + (signed.headers.get("set-cookie") ?? "").match(/triphasic_session=([^;]+)/)?.[1];
    const shell = await call("/", { cookie: memberCookie });
    assert.equal(shell.status, 200);
    const memberMe = await call("/api/app/me", { cookie: memberCookie });
    assert.equal(memberMe.status, 200, "coach-issued member can access their account data with the session cookie");
    const coachDelete = await call("/api/app/delete", { method: "POST", cookie: memberCookie, jsonBody: { password: pin } });
    assert.equal(coachDelete.status, 401, "coach-issued member has no in-app self-service delete; support path documented");
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM accounts WHERE display_name = 'Synthetic Coach'").get().n, 1);
    const deleteHelp = await apexCall("/delete-account");
    assert.equal(deleteHelp.status, 200);
    assert.match(deleteHelp.text, /Send a deletion request through/);
    const supportPage = await apexCall("/support");
    assert.equal(supportPage.status, 200);
    assert.match(supportPage.text, /action="\/support"/);

    // Anonymous public support request is stored without an account link.
    const anon = await apexCall("/support", { method: "POST", form: {
      contact: "anon@example.test", topic: "privacy", message: "Synthetic anonymous deletion request" } });
    assert.equal(anon.status, 303);
    assert.equal(anon.headers.get("location"), "/support?sent=1");
    const anonRow = database.prepare("SELECT user_id, topic FROM support_requests WHERE contact = 'anon@example.test'").get();
    assert.equal(anonRow.user_id, null, "anonymous support request is not linked to an account");
    assert.equal(anonRow.topic, "privacy");

    // Owner/fixed account is outside member self-delete.
    const ownerDelete = await call("/api/app/delete", { method: "POST", cookie: jasonCookie, jsonBody: { password: "anything" } });
    assert.equal(ownerDelete.status, 401);
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM accounts WHERE display_name = 'Synthetic Coach'").get().n, 1, "failed self-delete attempts change no account");

    // Native app self-service delete UI remains wired for app accounts.
    assert.match(nativeApp, /data-go="delete">Delete account/);
    assert.match(nativeApp, /\/api\/app\/delete/);
    assert.match(nativeApp, /Deleting your account does not cancel/);
    // Report matches observed behavior.
    assert.match(report, /no `app_logins` password/);
    assert.match(report, /anonymous requests have `user_id = NULL`/);
    assert.match(inventory, /Export journal/);
  } finally {
    server.close();
  }
});

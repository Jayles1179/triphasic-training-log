// Issue #294 Batch C — versioned legal acceptance infrastructure tests.
// The framework is inactive by default and carries no approved legal wording.
// Tests use explicit fixtures only and assert no false retroactive acceptance.
import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { createHmac, createHash } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { Readable } from "node:stream";
import { JSDOM } from "jsdom";

const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
const hash = text => createHash("sha256").update(text.join("\n")).digest("hex");
const termsText = ["TEST ONLY: terms line one.", "TEST ONLY: terms line two."];
const privacyText = ["TEST ONLY: privacy notice line."];
const trackerText = ["TEST ONLY: optional tracker consent line."];
const marketingText = ["TEST ONLY: optional marketing consent line."];
const termsV2Text = ["TEST ONLY: revised terms line."];
const doc = (kind, version, text, extra = {}) => ({
  kind, version, text, contentSha256: hash(text), required: true,
  legalCounselReview: "TEST ONLY — not legal approval", ownerApproval: "TEST ONLY — owner fixture",
  approvedAt: "2026-12-28", ...extra
});
const terms = doc("terms", "terms-1", termsText, { legalEntity: "TEST ONLY LLC" });
const privacy = doc("privacy_notice", "privacy-1", privacyText);
const tracker = doc("tracker_consent", "tracker-1", trackerText, { required: true });
const marketing = doc("marketing_consent", "marketing-1", marketingText, { required: true });
const termsV2 = doc("terms", "terms-2", termsV2Text, { legalEntity: "TEST ONLY LLC" });
const activeConfig = { active: true, documents: [terms, privacy, tracker, marketing] };

test("default module stays inactive with no bundled legal wording, approval or entity", async () => {
  const source = await readFile(SOURCE_DIR + "worker/legal-acceptance.mjs", "utf8");
  assert.match(source, /LEGAL_ACCEPTANCE_DEFAULT_CONFIG = Object\.freeze\(\{active: false, documents: \[\]\}\)/);
  assert.doesNotMatch(source, /TEST ONLY/);
  assert.doesNotMatch(source, /Terms of Use and acknowledge/);
  const membership = readFileSync(SOURCE_DIR + "worker/membership.mjs", "utf8");
  assert.match(membership, /DELETE FROM legal_acceptances WHERE user_id = \?/);
  assert.match(membership, /DELETE FROM risk_acknowledgments WHERE user_id = \?/);
  const html = readFileSync(SOURCE_DIR + "web/index.html", "utf8");
  assert.match(html, /<meta name="legal-acceptance" content="__LEGAL_ACCEPTANCE__">/);
  assert.match(html, /legal-acceptance\.js\?v=/);
  const native = readFileSync(new URL("../ios-app/www/app.js", import.meta.url), "utf8");
  assert.match(native, /\/api\/app\/legal-acceptance/);
  assert.match(native, /legalAcceptances/);
  assert.match(native, /error\.code === "LEGAL_ACCEPTANCE_REQUIRED"/);
  assert.match(native, /S\.legal = await api\("\/api\/app\/legal-acceptance"\)/);
});

test("server enforces versioned acceptance, distinct consents, registration and deletion", async () => {
  execFileSync("node", ["scripts/build.mjs"], { cwd: SOURCE_DIR, stdio: "inherit" });
  const workerSource = await readFile(SOURCE_DIR + "dist/server/index.js", "utf8");
  const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"));
  const database = new DatabaseSync(":memory:");
  database.exec(await readFile(SOURCE_DIR + "drizzle/0000_training_logs.sql", "utf8"));
  const SECRET = "legal-acceptance-test-secret";
  const hmac = value => createHmac("sha256", SECRET).update(value).digest("base64url");
  const env = {
    DB: { prepare(sql) {
      const statement = database.prepare(sql);
      const wrap = values => ({ first: async () => statement.get(...values), run: async () => statement.run(...values), all: async () => ({ results: statement.all(...values) }) });
      return { bind: (...values) => wrap(values), ...wrap([]) };
    } },
    APP_PIN: "jason-test-pin", SESSION_SECRET: SECRET
  };
  const origin = "http://127.0.0.1:8799";
  const server = createServer(async (incoming, outgoing) => {
    try {
      const method = incoming.method;
      const body = method === "GET" || method === "HEAD" ? undefined : Readable.toWeb(incoming);
      const response = await worker.fetch(new Request(new URL(incoming.url, origin), { method, headers: new Headers(incoming.headers), body, duplex: "half" }), env);
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) { outgoing.writeHead(500); outgoing.end(String(error)); }
  });
  await new Promise(resolve => server.listen(8799, "127.0.0.1", resolve));
  const call = async (path, { method = "GET", cookie, form, jsonBody, originHeader = origin, referer, headers: extraHeaders = {}, token } = {}) => {
    const headers = { ...extraHeaders };
    if (cookie) headers.cookie = cookie;
    if (token) headers.authorization = "Bearer " + token;
    if (referer) headers.referer = origin + referer;
    let body;
    if (form) { headers["content-type"] = "application/x-www-form-urlencoded"; body = new URLSearchParams(form).toString(); }
    if (jsonBody !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(jsonBody); }
    if (method !== "GET") headers.origin = originHeader;
    const response = await fetch(origin + path, { method, headers, body, redirect: "manual" });
    return { status: response.status, text: await response.text(), headers: response.headers };
  };
  const jasonCookie = "triphasic_session=" + hmac("jason");
  const createMember = async (name, program) => {
    const { text } = await call("/members", { method: "POST", cookie: jasonCookie, form: { action: "create", name, program, adult: "1" } });
    const pin = text.match(/their PIN is <strong>(\d{6})<\/strong>/)?.[1];
    const response = await call("/signin", { method: "POST", form: { pin } });
    const value = (response.headers.get("set-cookie") ?? "").match(/triphasic_session=([^;]+)/)?.[1];
    return value ? "triphasic_session=" + value : null;
  };
  const proof = async (cookie, name) => {
    const page = await call("/", { cookie });
    return page.text.match(new RegExp(`<meta name="${name}" content="([^"]+)">`))?.[1] ?? null;
  };
  const journalProof = async cookie => {
    const context = await proof(cookie, "journal-context");
    const before = context ? await call("/api/journal", { cookie, headers: { "X-CGA-Journal-Context": context } }) : null;
    return { context, revision: before?.headers.get("x-cga-journal-revision") ?? null };
  };
  const journalRead = async cookie => {
    const { context } = await journalProof(cookie);
    const response = context ? await call("/api/journal", { cookie, headers: { "X-CGA-Journal-Context": context } }) : await call("/api/journal", { cookie });
    return { status: response.status, body: JSON.parse(response.text) };
  };
  const journalPatch = async (cookie, jsonBody) => {
    const { context, revision } = await journalProof(cookie);
    return call("/api/journal", { method: "PATCH", cookie, jsonBody,
      headers: { ...(context ? { "X-CGA-Journal-Context": context } : {}), ...(revision ? { "X-CGA-Journal-Revision": revision } : {}) } });
  };
  const meta = async cookie => {
    const raw = (await call("/", { cookie })).text.match(/<meta name="legal-acceptance" content="([^"]*)">/)?.[1] ?? "";
    return JSON.parse(raw.replaceAll("&quot;", '"').replaceAll("&amp;", "&"));
  };
  const ageToken = async () => JSON.parse((await call("/api/app/age-eligibility", { method: "POST", jsonBody: { eligible: true } })).text).token;
  const registerApp = async (email, password, extra = {}) => {
    const response = await call("/api/app/register", { method: "POST", jsonBody: { name: "Synthetic", email, password,
      ageEligibilityToken: await ageToken(), ...extra } });
    return { status: response.status, body: JSON.parse(response.text) };
  };
  try {
    // Inactive defaults.
    assert.deepEqual(JSON.parse((await call("/api/legal-acceptance")).text), { active: false });
    assert.deepEqual(JSON.parse((await call("/api/app/legal-acceptance")).text), { active: false });
    assert.equal((await call("/api/legal-acceptance", { method: "POST", cookie: jasonCookie,
      jsonBody: { kind: "terms", version: "terms-1", contentSha256: terms.contentSha256, accepted: true } })).status, 403);
    const casey = await createMember("Casey Legal", "rpe");
    const drew = await createMember("Drew Legal", "athlete");
    assert.ok(casey && drew);
    assert.deepEqual(await meta(casey), { active: false });
    const inactiveStart = await journalPatch(casey, { sessions: { "1-1": { sets: {}, workoutStartedAt: Date.now() } } });
    assert.equal(inactiveStart.status, 200, "inactive legal acceptance leaves journal starts unchanged");
    const inactiveApp = await registerApp("inactive@example.test", "password123");
    assert.equal(inactiveApp.status, 201, "inactive legal acceptance leaves registration unchanged");

    // Fail closed on any missing approval, entity or hash.
    env.LEGAL_ACCEPTANCE_TEST_MODE = "1";
    for (const bad of [
      { ...activeConfig, documents: [{ ...terms, legalCounselReview: "" }] },
      { ...activeConfig, documents: [{ ...terms, ownerApproval: "" }] },
      { ...activeConfig, documents: [{ ...terms, approvedAt: "" }] },
      { ...activeConfig, documents: [{ ...terms, legalEntity: "" }] },
      { ...activeConfig, documents: [{ ...terms, contentSha256: "0".repeat(64) }] },
      { ...activeConfig, documents: [terms, { ...terms }] },
      { ...activeConfig, documents: [{ ...terms, kind: "other" }] },
      { ...activeConfig, documents: [{ ...terms, text: [] }] },
      { ...activeConfig, documents: [{ ...privacy, legalCounselReview: "" }] }
    ]) {
      env.LEGAL_ACCEPTANCE_TEST_CONFIG = bad;
      assert.deepEqual(JSON.parse((await call("/api/legal-acceptance")).text), { active: false });
      assert.deepEqual(await meta(casey), { active: false });
    }
    env.LEGAL_ACCEPTANCE_TEST_CONFIG = activeConfig;

    // Public read gives approved wording before affirmative acceptance; optional
    // tracker/marketing consents are never required to train.
    const publicState = JSON.parse((await call("/api/legal-acceptance")).text);
    assert.equal(publicState.active, true);
    assert.deepEqual(publicState.documents.find(d => d.kind === "terms").text, termsText);
    assert.equal(publicState.documents.find(d => d.kind === "terms").legalEntity, "TEST ONLY LLC");
    assert.equal(publicState.documents.find(d => d.kind === "tracker_consent").required, false);
    assert.equal(publicState.documents.find(d => d.kind === "marketing_consent").required, false);
    assert.deepEqual(JSON.parse((await call("/api/app/legal-acceptance")).text).active, true);
    assert.equal((await meta(casey)).active, true, "signed-in shell carries the approved document set");
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM legal_acceptances").get().n, 0, "existing accounts get no retroactive acceptance");

    // Validation refusals write nothing.
    const validBody = { kind: "terms", version: terms.version, contentSha256: terms.contentSha256, accepted: true };
    assert.equal((await call("/api/legal-acceptance", { method: "POST", jsonBody: validBody })).status, 401);
    assert.equal((await call("/api/legal-acceptance", { method: "POST", cookie: jasonCookie, jsonBody: validBody })).status, 403);
    assert.equal((await call("/api/legal-acceptance", { method: "POST", cookie: casey, jsonBody: validBody, originHeader: "https://evil.example" })).status, 403);
    assert.equal((await call("/api/legal-acceptance", { method: "POST", cookie: casey, jsonBody: validBody, referer: "/control/preview/rpe" })).status, 403);
    assert.equal((await call("/api/legal-acceptance", { method: "POST", cookie: casey, jsonBody: { ...validBody, accepted: false } })).status, 400);
    assert.equal((await call("/api/legal-acceptance", { method: "POST", cookie: casey, jsonBody: { ...validBody, version: "wrong" } })).status, 400);
    assert.equal((await call("/api/legal-acceptance", { method: "POST", cookie: casey, jsonBody: { ...validBody, contentSha256: "f".repeat(64) } })).status, 400);
    assert.equal((await call("/api/legal-acceptance", { method: "POST", cookie: casey, jsonBody: { ...validBody, kind: "unknown" } })).status, 400);
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM legal_acceptances").get().n, 0);

    // Distinct kinds: terms acceptance never records privacy or optional consents.
    assert.equal((await call("/api/legal-acceptance", { method: "POST", cookie: casey, jsonBody: validBody })).status, 200);
    const rowsFor = id => database.prepare("SELECT kind, document_version, accepted_at FROM legal_acceptances WHERE user_id = ? ORDER BY kind").all(id);
    let rows = rowsFor(casey ? database.prepare("SELECT user_id FROM accounts WHERE display_name = 'Casey Legal'").get().user_id : "");
    assert.deepEqual(rows.map(r => r.kind), ["terms"]);
    assert.ok(rows[0].accepted_at > "2026-12-27", "recorded with server timestamp, not approval date");

    const privacyAccept = await call("/api/legal-acceptance", { method: "POST", cookie: casey,
      jsonBody: { kind: "privacy_notice", version: privacy.version, contentSha256: privacy.contentSha256, accepted: true } });
    assert.equal(privacyAccept.status, 200);
    const trackerAccept = await call("/api/legal-acceptance", { method: "POST", cookie: casey,
      jsonBody: { kind: "tracker_consent", version: tracker.version, contentSha256: tracker.contentSha256, accepted: true } });
    assert.equal(trackerAccept.status, 200);
    rows = rowsFor(database.prepare("SELECT user_id FROM accounts WHERE display_name = 'Casey Legal'").get().user_id);
    assert.deepEqual(rows.map(r => r.kind), ["privacy_notice", "terms", "tracker_consent"]);
    assert.equal(rows.some(r => r.kind === "marketing_consent"), false, "acceptance never bundles marketing consent");

    // New-workout gate: accepted account may start; existing history is never blocked;
    // unaccepted account remains able to read history and use account endpoints.
    const startedAt = Date.now();
    const allowedStart = await journalPatch(casey, { sessions: { "1-1": { sets: {}, workoutStartedAt: startedAt } } });
    assert.equal(allowedStart.status, 200);
    const existingEdit = await journalPatch(casey, { sessions: { "1-1": { sets: { squat: { "0": { load: 20, value: 5, done: true } } }, note: "edit existing session without a start stamp" } } });
    assert.equal(existingEdit.status, 200, "editing an existing session is allowed without a new acceptance");
    const blockedDrew = await journalPatch(drew, { sessions: { "1-1": { sets: {}, workoutStartedAt: Date.now() } } });
    assert.equal(blockedDrew.status, 403);
    assert.equal(JSON.parse(blockedDrew.text).code, "LEGAL_ACCEPTANCE_REQUIRED");
    assert.deepEqual(JSON.parse(blockedDrew.text).missing.map(d => d.kind).sort(), ["privacy_notice", "terms"]);
    const drewHistory = await journalRead(drew);
    assert.equal(drewHistory.status, 200, "declining acceptance keeps existing history readable");
    assert.equal(Object.keys(drewHistory.body.sessions ?? {}).length, 0, "blocked start writes nothing");
    const blockedSetOnly = await journalPatch(drew, { sessions: { "1-1": { sets: { squat: { "0": { load: 20, value: 5, done: true } } }, note: "completed set without start", finished: "2026-12-28T12:00:00.000Z" } } });
    assert.equal(blockedSetOnly.status, 403, "new training record without a start time is refused");
    assert.equal(JSON.parse(blockedSetOnly.text).code, "LEGAL_ACCEPTANCE_REQUIRED");
    const setOnlyHistory = await journalRead(drew);
    assert.equal(Object.keys(setOnlyHistory.body.sessions ?? {}).length, 0, "blocked set-only record writes nothing");
    const blockedConditioning = await journalPatch(drew, { conditioning: { "2026-12-28": { activity: "Run", minutes: 20 } } });
    assert.equal(blockedConditioning.status, 403, "new conditioning record is refused");
    assert.equal(JSON.parse(blockedConditioning.text).code, "LEGAL_ACCEPTANCE_REQUIRED");
    const conditioningHistory = await journalRead(drew);
    assert.equal(Object.keys(conditioningHistory.body.conditioning ?? {}).length, 0, "blocked conditioning writes nothing");

    // Registration with active documents requires affirmative terms + privacy.
    const before = database.prepare("SELECT COUNT(*) AS n FROM accounts WHERE source = 'app'").get().n;
    const missing = await registerApp("missing@example.test", "password123");
    assert.equal(missing.status, 400);
    assert.equal(missing.body.code, "LEGAL_ACCEPTANCE_REQUIRED");
    const partial = await registerApp("partial@example.test", "password123", { legalAcceptances: [
      { kind: "terms", version: terms.version, contentSha256: terms.contentSha256, accepted: true }] });
    assert.equal(partial.status, 400);
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM accounts WHERE source = 'app'").get().n, before, "refused registrations create no account");
    const acceptedRegistration = await registerApp("accepted@example.test", "password123", { legalAcceptances: [
      { kind: "terms", version: terms.version, contentSha256: terms.contentSha256, accepted: true },
      { kind: "privacy_notice", version: privacy.version, contentSha256: privacy.contentSha256, accepted: true },
      { kind: "tracker_consent", version: tracker.version, contentSha256: tracker.contentSha256, accepted: true }] });
    assert.equal(acceptedRegistration.status, 201);
    const appId = acceptedRegistration.body.account.id;
    assert.deepEqual(rowsFor(appId).map(r => r.kind), ["privacy_notice", "terms"], "registration records required accepted kinds only, never optional tracker");
    const appToken = acceptedRegistration.body.token;

    // Idempotent repeat keeps the first server timestamp.
    const firstAt = rowsFor(appId).find(r => r.kind === "terms").accepted_at;
    const repeat = JSON.parse((await call("/api/app/legal-acceptance", { method: "POST", token: appToken,
      jsonBody: { kind: "terms", version: terms.version, contentSha256: terms.contentSha256, accepted: true } })).text);
    assert.equal(repeat.acceptedAt, firstAt);
    assert.equal(rowsFor(appId).filter(r => r.kind === "terms").length, 1);

    // A stored version that conflicts with the approved hash aborts registration
    // and rolls back the account, login and any acceptances.
    const storedPrivacy = database.prepare("SELECT content_sha256 FROM legal_documents WHERE kind = 'privacy_notice' AND version = ?").get(privacy.version).content_sha256;
    database.prepare("UPDATE legal_documents SET content_sha256 = ? WHERE kind = 'privacy_notice' AND version = ?").run("0".repeat(64), privacy.version);
    const accountsBeforeConflict = database.prepare("SELECT COUNT(*) AS n FROM accounts WHERE source = 'app'").get().n;
    const conflictedRegistration = await registerApp("conflict-294@example.test", "password123", { legalAcceptances: [
      { kind: "terms", version: terms.version, contentSha256: terms.contentSha256, accepted: true },
      { kind: "privacy_notice", version: privacy.version, contentSha256: privacy.contentSha256, accepted: true }] });
    assert.notEqual(conflictedRegistration.status, 201, "conflicting approved version refuses registration");
    assert.ok(conflictedRegistration.status >= 500, `registration fails closed (got ${conflictedRegistration.status})`);
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM accounts WHERE source = 'app'").get().n, accountsBeforeConflict, "failed registration rolls back the account");
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM app_logins WHERE email = 'conflict-294@example.test'").get().n, 0, "failed registration rolls back the login");
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM legal_acceptances WHERE user_id NOT IN (SELECT user_id FROM accounts)").get().n, 0, "failed registration leaves no orphan acceptance records");
    database.prepare("UPDATE legal_documents SET content_sha256 = ? WHERE kind = 'privacy_notice' AND version = ?").run(storedPrivacy, privacy.version);

    // Underage holds deny new acceptance; fixed accounts are outside the member gate.
    const young = await createMember("Young Legal", "rpe");
    const accountProof = await proof(young, "account-context");
    const screened = await call("/api/screening", { method: "POST", cookie: young,
      jsonBody: { birthYear: new Date().getFullYear() - 15, underage: true, answers: Array(7).fill(false), attested: true },
      headers: accountProof ? { "X-CGA-Account-Context": accountProof } : {} });
    assert.equal(screened.status, 200);
    assert.equal((await call("/api/legal-acceptance", { method: "POST", cookie: young, jsonBody: validBody })).status, 403);
    const jasonStart = await journalPatch(jasonCookie, { sessions: { "1-1": { sets: {}, workoutStartedAt: Date.now() } } });
    assert.equal(jasonStart.status, 200, "fixed accounts stay outside the member gate");

    // Two-account isolation and prospective revised terms (no false retroactive acceptance).
    env.LEGAL_ACCEPTANCE_TEST_CONFIG = { active: true, documents: [termsV2, privacy, tracker, marketing] };
    const drewState = JSON.parse((await call("/api/legal-acceptance", { cookie: drew })).text);
    assert.equal(drewState.documents.find(d => d.kind === "terms").accepted, false);
    assert.deepEqual(drewState.records, [], "another account's acceptance never carries over");
    const caseyState = JSON.parse((await call("/api/legal-acceptance", { cookie: casey })).text);
    assert.equal(caseyState.documents.find(d => d.kind === "terms").accepted, false);
    assert.deepEqual(caseyState.records.filter(r => r.kind === "terms").map(r => r.version), ["terms-1"]);
    assert.deepEqual(caseyState.records.find(r => r.kind === "terms").text, termsText);
    assert.equal((await call("/api/legal-acceptance", { method: "POST", cookie: casey,
      jsonBody: { kind: "terms", version: terms.version, contentSha256: terms.contentSha256, accepted: true } })).status, 400);
    const existingHistory = await journalPatch(casey, { sessions: { "1-1": { sets: {}, note: "edit", workoutStartedAt: startedAt } } });
    assert.equal(existingHistory.status, 200, "a revised version never blocks an already started workout");
    const blockedV2 = await journalPatch(casey, { sessions: { "1-2": { sets: {}, workoutStartedAt: Date.now() } } });
    assert.equal(blockedV2.status, 403);
    assert.equal(JSON.parse(blockedV2.text).code, "LEGAL_ACCEPTANCE_REQUIRED");
    assert.deepEqual(JSON.parse(blockedV2.text).missing.map(d => d.kind), ["terms"]);
    const v2Accept = await call("/api/legal-acceptance", { method: "POST", cookie: casey,
      jsonBody: { kind: "terms", version: termsV2.version, contentSha256: termsV2.contentSha256, accepted: true } });
    assert.equal(v2Accept.status, 200);
    const afterV2 = JSON.parse((await call("/api/legal-acceptance", { cookie: casey })).text);
    assert.equal(afterV2.documents.find(d => d.kind === "terms").accepted, true);
    assert.deepEqual(afterV2.records.filter(r => r.kind === "terms").map(r => r.version).sort(), ["terms-1", "terms-2"]);
    const revisedStart = await journalPatch(casey, { sessions: { "1-2": { sets: {}, workoutStartedAt: Date.now() } } });
    assert.equal(revisedStart.status, 200);

    // Immutable version conflict fails closed.
    database.prepare("UPDATE legal_documents SET content_sha256 = ? WHERE kind = 'terms' AND version = 'terms-2'").run("a".repeat(64));
    const conflict = await call("/api/app/legal-acceptance", { method: "POST", token: appToken,
      jsonBody: { kind: "terms", version: termsV2.version, contentSha256: termsV2.contentSha256, accepted: true } });
    assert.equal(conflict.status, 409, "changing a stored approved version's content is refused");
    database.prepare("UPDATE legal_documents SET content_sha256 = ? WHERE kind = 'terms' AND version = 'terms-2'").run(termsV2.contentSha256);

    // Account deletion removes legal acceptance rows with the rest of the account.
    const deleted = await call("/api/app/delete", { method: "POST", token: appToken, jsonBody: { password: "password123" } });
    assert.equal(deleted.status, 200);
    assert.equal(rowsFor(appId).length, 0, "deletion removes the account's acceptance records");
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM legal_documents").get().n >= 2, true, "approved immutable document versions stay for the record join");
  } finally {
    server.close();
  }
});

test("client gate requires each required document separately and allows decline", async () => {
  const script = readFileSync(SOURCE_DIR + "web/legal-acceptance.js", "utf8");
  const stateFor = (overrides = {}) => ({
    active: true,
    documents: [
      { kind: "terms", version: terms.version, contentSha256: terms.contentSha256, text: termsText, required: true, accepted: false },
      { kind: "privacy_notice", version: privacy.version, contentSha256: privacy.contentSha256, text: privacyText, required: true, accepted: false },
      { kind: "tracker_consent", version: tracker.version, contentSha256: tracker.contentSha256, text: trackerText, required: false, accepted: false }
    ],
    ...overrides
  });
  const boot = async (metaContent, options = {}) => {
    const dom = new JSDOM(`<!doctype html><html><head></head><body><button id="start-workout">Start workout</button><div id="view"></div></body></html>`, {
      url: "https://app.example/", runScripts: "outside-only", pretendToBeVisual: true
    });
    const meta = dom.window.document.createElement("meta");
    meta.name = "legal-acceptance"; meta.content = JSON.stringify(metaContent);
    dom.window.document.head.append(meta);
    let posts = [], starts = 0, failPosts = options.failPosts ?? 0;
    dom.window.fetch = async (url, init) => {
      if (init?.method === "POST") {
        const body = JSON.parse(init.body);
        posts.push(body);
        if (failPosts > 0) { failPosts -= 1; throw new Error("offline"); }
        return { ok: true, json: async () => ({ ok: true, accepted: true, kind: body.kind, version: body.version, acceptedAt: "2026-12-28T00:00:00.000Z" }) };
      }
      return { ok: true, json: async () => ({ records: [] }) };
    };
    dom.window.document.querySelector("#start-workout").addEventListener("click", () => { starts += 1; });
    dom.window.eval(script);
    return { dom, get posts() { return posts; }, get starts() { return starts; } };
  };
  {
    const app = await boot(stateFor());
    const doc = app.dom.window.document;
    doc.getElementById("start-workout").click();
    assert.equal(app.starts, 0, "active unaccepted documents block a new workout");
    assert.equal(doc.querySelector(".risk-ack-backdrop").hidden, false);
    const termsBox = doc.querySelector("#legal-terms-checkbox");
    const privacyBox = doc.querySelector("#legal-privacy_notice-checkbox");
    assert.ok(termsBox && privacyBox, "terms and privacy have separate checkboxes");
    assert.equal(doc.querySelector("#legal-tracker_consent-checkbox"), null, "optional tracker consent is not bundled into the gate");
    assert.equal(termsBox.checked, false);
    assert.equal(privacyBox.checked, false);
    assert.equal(doc.querySelector("#legal-acceptance-continue").disabled, true);
    termsBox.checked = true;
    termsBox.dispatchEvent(new app.dom.window.Event("change", { bubbles: true }));
    assert.equal(doc.querySelector("#legal-acceptance-continue").disabled, true, "one checkbox is not enough");
    privacyBox.checked = true;
    privacyBox.dispatchEvent(new app.dom.window.Event("change", { bubbles: true }));
    assert.equal(doc.querySelector("#legal-acceptance-continue").disabled, false);
    doc.querySelector("#legal-acceptance-continue").click();
    for (let i = 0; i < 20 && app.starts === 0; i++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.deepEqual(app.posts.map(p => p.kind), ["terms", "privacy_notice"]);
    assert.equal(app.posts.every(p => p.accepted === true), true);
    assert.equal(app.starts, 1, "start runs after both affirmations save");
    app.dom.window.close();
  }
  {
    const app = await boot(stateFor());
    const doc = app.dom.window.document;
    doc.getElementById("start-workout").click();
    doc.querySelector("#legal-acceptance-back").click();
    assert.equal(doc.querySelector(".risk-ack-backdrop").hidden, true);
    assert.equal(app.posts.length, 0);
    assert.equal(app.starts, 0, "declining does not start a workout and records nothing");
    app.dom.window.close();
  }
  {
    const app = await boot(stateFor());
    const doc = app.dom.window.document;
    doc.getElementById("start-workout").click();
    for (const id of ["#legal-terms-checkbox", "#legal-privacy_notice-checkbox"]) {
      const box = doc.querySelector(id);
      box.checked = true;
      box.dispatchEvent(new app.dom.window.Event("change", { bubbles: true }));
    }
    let failed = false;
    app.dom.window.fetch = async (url, init) => {
      if (!failed) { failed = true; throw new Error("offline"); }
      return { ok: true, json: async () => ({ ok: true, accepted: true }) };
    };
    doc.querySelector("#legal-acceptance-continue").click();
    for (let i = 0; i < 20 && doc.querySelector(".risk-ack-error").hidden; i++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(app.starts, 0);
    assert.equal(doc.querySelector(".risk-ack-backdrop").hidden, false);
    assert.equal(doc.querySelector(".risk-ack-error").hidden, false);
    app.dom.window.close();
  }
  {
    const app = await boot(stateFor({ documents: stateFor().documents.map(d => d.kind === "tracker_consent" ? d : { ...d, accepted: true }) }));
    app.dom.window.document.getElementById("start-workout").click();
    assert.equal(app.starts, 1, "accepted required documents do not prompt");
    assert.equal(app.posts.length, 0);
    app.dom.window.close();
  }
  {
    const app = await boot({ active: false });
    app.dom.window.document.getElementById("start-workout").click();
    assert.equal(app.starts, 1);
    assert.equal(app.dom.window.cgaLegalAcceptance.active, false);
    app.dom.window.close();
  }
});

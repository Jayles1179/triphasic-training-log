// Health & Exercise Risk Acknowledgment (Issue #216) — preparation tests.
// The feature is inactive by default; these tests exercise the versioned,
// idempotent member API and the unchecked client gate only through the
// explicit test mode. No legal wording is asserted or shipped here.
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
const configFor = (version, text) => ({
  active: true, version, text, contentSha256: hash(text),
  legalCounselReview: "TEST ONLY — not legal approval", ownerApproval: "TEST ONLY — owner fixture",
  approvedAt: "2026-12-23"
});
const firstText = ["TEST ONLY: first acknowledgment line.", "TEST ONLY: second acknowledgment line."];
const secondText = ["TEST ONLY: revised acknowledgment line."];
const firstConfig = configFor("test-v1", firstText);
const secondConfig = configFor("test-v2", secondText);

test("default configuration stays inactive and carries no legal wording", async () => {
  const source = await readFile(SOURCE_DIR + "worker/risk-ack.mjs", "utf8");
  assert.match(source, /active: false/);
  assert.doesNotMatch(source, /Exercise and physical activity involve risks/);
  assert.match(readFileSync(SOURCE_DIR + "worker/membership.mjs", "utf8"),
    /DELETE FROM risk_acknowledgments WHERE user_id = \?/);
  const html = readFileSync(SOURCE_DIR + "web/index.html", "utf8");
  assert.match(html, /<meta name="risk-ack" content="__RISK_ACK__">/);
  assert.match(html, /risk-ack\.js\?v=/);
  assert.match(html, /risk-ack\.css\?v=/);
});

test("worker API records exact versioned acceptance, refuses bypasses and keeps records private", async () => {
  execFileSync("node", ["scripts/build.mjs"], { cwd: SOURCE_DIR, stdio: "inherit" });
  const workerSource = await readFile(SOURCE_DIR + "dist/server/index.js", "utf8");
  const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"));
  const database = new DatabaseSync(":memory:");
  database.exec(await readFile(SOURCE_DIR + "drizzle/0000_training_logs.sql", "utf8"));
  const SECRET = "risk-ack-test-secret";
  const hmac = value => createHmac("sha256", SECRET).update(value).digest("base64url");
  const env = {
    DB: { prepare(sql) {
      const statement = database.prepare(sql);
      const wrap = values => ({ first: async () => statement.get(...values), run: async () => statement.run(...values), all: async () => ({ results: statement.all(...values) }) });
      return { bind: (...values) => wrap(values), ...wrap([]) };
    } },
    APP_PIN: "jason-test-pin", SESSION_SECRET: SECRET
  };
  const origin = "http://127.0.0.1:8798";
  const server = createServer(async (incoming, outgoing) => {
    try {
      const method = incoming.method;
      const body = method === "GET" || method === "HEAD" ? undefined : Readable.toWeb(incoming);
      const response = await worker.fetch(new Request(new URL(incoming.url, origin), { method, headers: new Headers(incoming.headers), body, duplex: "half" }), env);
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) { outgoing.writeHead(500); outgoing.end(String(error)); }
  });
  await new Promise(resolve => server.listen(8798, "127.0.0.1", resolve));
  const call = async (path, { method = "GET", cookie, form, jsonBody, originHeader = origin, referer, headers: extraHeaders = {} } = {}) => {
    const headers = { ...extraHeaders };
    if (cookie) headers.cookie = cookie;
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
    const setCookie = response.headers.get("set-cookie") ?? "";
    const value = setCookie.match(/triphasic_session=([^;]+)/)?.[1];
    return value ? "triphasic_session=" + value : null;
  };
  // Main's journal API requires the served page context proof and the exact
  // server-issued revision, so exercise the real contract rather than bypassing it.
  const journalProof = async cookie => {
    const page = await call("/", { cookie });
    const context = page.text.match(/<meta name="journal-context" content="([^"]+)">/)?.[1];
    const before = context ? await call("/api/journal", { cookie, headers: { "X-CGA-Journal-Context": context } }) : null;
    return { context, revision: before?.headers.get("x-cga-journal-revision") ?? null };
  };
  const journalBody = async cookie => {
    const { context } = await journalProof(cookie);
    const response = context ? await call("/api/journal", { cookie, headers: { "X-CGA-Journal-Context": context } }) : await call("/api/journal", { cookie });
    return JSON.parse(response.text);
  };
  const journalPatch = async (cookie, jsonBody) => {
    const { context, revision } = await journalProof(cookie);
    return call("/api/journal", { method: "PATCH", cookie, jsonBody,
      headers: { ...(context ? { "X-CGA-Journal-Context": context } : {}), ...(revision ? { "X-CGA-Journal-Revision": revision } : {}) } });
  };
  const accountCall = async (cookie, path, jsonBody) => {
    const page = await call("/", { cookie });
    const proof = page.text.match(/<meta name="account-context" content="([^"]+)">/)?.[1];
    return call(path, { method: "POST", cookie, jsonBody, headers: proof ? { "X-CGA-Account-Context": proof } : {} });
  };
  const meta = async cookie => {
    const { text } = await call("/", { cookie });
    const raw = text.match(/<meta name="risk-ack" content="([^"]*)">/)?.[1] ?? "";
    const decoded = raw.replaceAll("&quot;", '"').replaceAll("&amp;", "&");
    return JSON.parse(decoded);
  };
  try {
    assert.equal((await call("/api/risk-ack")).status, 401);
    assert.equal((await call("/api/risk-ack", { cookie: jasonCookie })).status, 403);
    const casey = await createMember("Casey Risk", "rpe");
    const drew = await createMember("Drew Risk", "athlete");
    const inactiveMember = await createMember("Inactive Start", "rpe");
    assert.ok(casey && drew && inactiveMember);
    assert.deepEqual(await meta(casey), { active: false });
    assert.deepEqual(JSON.parse((await call("/api/risk-ack", { cookie: casey })).text), { active: false });
    assert.equal((await call("/api/risk-ack", { method: "POST", cookie: casey, jsonBody: { acknowledged: true, version: "test-v1", contentSha256: firstConfig.contentSha256 } })).status, 403);
    const inactiveStart = await journalPatch(inactiveMember, { sessions: { "1-1": { sets: {}, workoutStartedAt: Date.now() } } });
    assert.equal(inactiveStart.status, 200, "inactive configuration leaves journal starts unchanged");

    env.RISK_ACK_TEST_MODE = "1";
    env.RISK_ACK_TEST_CONFIG = { ...firstConfig, legalCounselReview: "" };
    assert.deepEqual(await meta(casey), { active: false }, "missing approval fails closed");
    env.RISK_ACK_TEST_CONFIG = { ...firstConfig, contentSha256: "0".repeat(64) };
    assert.deepEqual(await meta(casey), { active: false }, "hash mismatch fails closed");
    env.RISK_ACK_TEST_CONFIG = firstConfig;

    const blockedStart = await journalPatch(casey, { sessions: { "1-1": { sets: {}, note: "direct bypass", workoutStartedAt: Date.now(), workoutLastActiveAt: Date.now() } } });
    assert.equal(blockedStart.status, 403, "server refuses a new workout before acknowledgment");
    assert.equal(JSON.parse(blockedStart.text).code, "RISK_ACK_REQUIRED");
    assert.equal(JSON.parse(blockedStart.text).version, "test-v1");
    const afterBlocked = await journalBody(casey);
    assert.equal(Object.keys(afterBlocked.sessions ?? {}).length, 0, "blocked start writes nothing to the journal");
    const blockedSetOnly = await journalPatch(casey, { sessions: { "1-1": { sets: { squat: { "0": { load: 20, value: 5, done: true } } }, note: "completed set without start", finished: "2026-12-28T12:00:00.000Z" } } });
    assert.equal(blockedSetOnly.status, 403, "server refuses a new training record without a start time before acknowledgment");
    assert.equal(JSON.parse(blockedSetOnly.text).code, "RISK_ACK_REQUIRED");
    const afterSetOnly = await journalBody(casey);
    assert.equal(Object.keys(afterSetOnly.sessions ?? {}).length, 0, "blocked set-only record writes nothing to the journal");
    const blockedConditioning = await journalPatch(casey, { conditioning: { "2026-12-28": { activity: "Run", minutes: 20 } } });
    assert.equal(blockedConditioning.status, 403, "server refuses a new conditioning record before acknowledgment");
    assert.equal(JSON.parse(blockedConditioning.text).code, "RISK_ACK_REQUIRED");
    const afterConditioningBlock = await journalBody(casey);
    assert.equal(Object.keys(afterConditioningBlock.conditioning ?? {}).length, 0, "blocked conditioning writes nothing to the journal");
    const jasonStart = await journalPatch(jasonCookie, { sessions: { "1-1": { sets: {}, workoutStartedAt: Date.now() } } });
    assert.equal(jasonStart.status, 200, "fixed accounts are outside the member gate");

    const initial = JSON.parse((await call("/api/risk-ack", { cookie: casey })).text);
    assert.equal(initial.active, true);
    assert.equal(initial.required, true);
    assert.equal(initial.accepted, false);
    assert.deepEqual(initial.text, firstText);
    assert.equal(initial.version, "test-v1");
    const shellMeta = await meta(casey);
    assert.equal(shellMeta.active, true);
    assert.equal(shellMeta.required, true);
    assert.equal(shellMeta.version, "test-v1");
    assert.deepEqual(shellMeta.text, firstText);

    const preview = await call("/api/risk-ack", { method: "POST", cookie: casey, referer: "/control/preview/rpe",
      jsonBody: { acknowledged: true, version: "test-v1", contentSha256: firstConfig.contentSha256 } });
    assert.equal(preview.status, 403);
    assert.equal((await call("/api/risk-ack", { cookie: casey, referer: "/control/preview/rpe" })).status, 403);
    assert.equal((await call("/api/risk-ack", { method: "POST", cookie: casey, originHeader: "https://evil.example",
      jsonBody: { acknowledged: true, version: "test-v1", contentSha256: firstConfig.contentSha256 } })).status, 403);
    assert.equal((await call("/api/risk-ack", { method: "POST", cookie: casey,
      jsonBody: { acknowledged: false, version: "test-v1", contentSha256: firstConfig.contentSha256 } })).status, 400);
    assert.equal((await call("/api/risk-ack", { method: "POST", cookie: casey,
      jsonBody: { acknowledged: true, version: "wrong", contentSha256: firstConfig.contentSha256 } })).status, 400);
    assert.equal((await call("/api/risk-ack", { method: "POST", cookie: casey,
      jsonBody: { acknowledged: true, version: "test-v1", contentSha256: "f".repeat(64) } })).status, 400);
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM risk_acknowledgments").get().n, 0);

    const accepted = await call("/api/risk-ack", { method: "POST", cookie: casey,
      jsonBody: { acknowledged: true, version: "test-v1", contentSha256: firstConfig.contentSha256 } });
    assert.equal(accepted.status, 200);
    const acceptedBody = JSON.parse(accepted.text);
    assert.equal(acceptedBody.ok, true);
    assert.equal(acceptedBody.version, "test-v1");
    const firstAcceptedAt = acceptedBody.acceptedAt;
    const row = database.prepare("SELECT user_id, document_version, accepted_at FROM risk_acknowledgments").get();
    assert.equal(row.document_version, "test-v1");
    assert.ok(firstAcceptedAt);
    const columns = database.prepare("PRAGMA table_info(risk_acknowledgments)").all().map(column => column.name).sort();
    assert.deepEqual(columns, ["accepted_at", "content_sha256", "document_version", "user_id"]);
    const repeat = JSON.parse((await call("/api/risk-ack", { method: "POST", cookie: casey,
      jsonBody: { acknowledged: true, version: "test-v1", contentSha256: firstConfig.contentSha256 } })).text);
    assert.equal(repeat.acceptedAt, firstAcceptedAt, "retries are idempotent");
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM risk_acknowledgments").get().n, 1);
    assert.equal((await meta(casey)).required, false);
    const startedAt = Date.now();
    const allowedStart = await journalPatch(casey, { sessions: { "1-1": { sets: {}, note: "first start", workoutStartedAt: startedAt } } });
    assert.equal(allowedStart.status, 200, "acknowledged member can start a new workout");
    assert.equal(JSON.parse(allowedStart.text).sessions["1-1"].workoutStartedAt, startedAt);
    const resumed = await journalPatch(casey, { sessions: { "1-1": { sets: {}, note: "resume", workoutStartedAt: startedAt } } });
    assert.equal(resumed.status, 200, "resuming a started workout is allowed without another prompt");

    const drewView = JSON.parse((await call("/api/risk-ack", { cookie: drew })).text);
    assert.deepEqual(drewView.records, []);
    assert.equal(drewView.required, true);
    const drewAccepted = await call("/api/risk-ack", { method: "POST", cookie: drew,
      jsonBody: { acknowledged: true, version: "test-v1", contentSha256: firstConfig.contentSha256 } });
    assert.equal(drewAccepted.status, 200);
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM risk_acknowledgments WHERE user_id = ?").get(row.user_id).n, 1);
    assert.equal(database.prepare("SELECT COUNT(*) AS n FROM risk_acknowledgments").get().n, 2);

    env.RISK_ACK_TEST_CONFIG = secondConfig;
    const revised = JSON.parse((await call("/api/risk-ack", { cookie: casey })).text);
    assert.equal(revised.version, "test-v2");
    assert.equal(revised.required, true);
    assert.equal(revised.accepted, false);
    assert.equal(revised.records.length, 1);
    assert.equal(revised.records[0].version, "test-v1");
    assert.deepEqual(revised.records[0].text, firstText);
    assert.equal((await call("/api/risk-ack", { method: "POST", cookie: casey,
      jsonBody: { acknowledged: true, version: "test-v1", contentSha256: firstConfig.contentSha256 } })).status, 400);
    const existingHistory = await journalPatch(casey, { sessions: { "1-1": { sets: {}, note: "history edit", workoutStartedAt: startedAt } } });
    assert.equal(existingHistory.status, 200, "existing started history is not blocked by a new version");
    const blockedV2 = await journalPatch(casey, { sessions: { "1-2": { sets: {}, note: "new after revision", workoutStartedAt: Date.now() } } });
    assert.equal(blockedV2.status, 403, "new version blocks a new workout until accepted");
    assert.equal(JSON.parse(blockedV2.text).code, "RISK_ACK_REQUIRED");
    assert.equal(JSON.parse(blockedV2.text).version, "test-v2");
    const afterV2Block = await journalBody(casey);
    assert.equal(afterV2Block.sessions["1-2"], undefined, "blocked revised start writes nothing");
    assert.equal((await call("/api/risk-ack", { method: "POST", cookie: casey,
      jsonBody: { acknowledged: true, version: "test-v2", contentSha256: secondConfig.contentSha256 } })).status, 200);
    const revisedRead = JSON.parse((await call("/api/risk-ack", { cookie: casey })).text);
    assert.equal(revisedRead.accepted, true);
    assert.equal(revisedRead.records.length, 2);
    assert.equal(revisedRead.records[0].version, "test-v2");
    const revisedStart = await journalPatch(casey, { sessions: { "1-2": { sets: {}, note: "new after accept", workoutStartedAt: Date.now() } } });
    assert.equal(revisedStart.status, 200, "accepted revised version allows a new workout");

    const young = await createMember("Young Risk", "rpe");
    const youngScreen = await accountCall(young, "/api/screening",
      { birthYear: new Date().getFullYear() - 15, underage: true, answers: Array(7).fill(false), attested: true });
    assert.equal(youngScreen.status, 200, "underage screening recorded with account context");
    assert.equal((await call("/api/risk-ack", { cookie: young })).status, 403);
  } finally {
    server.close();
  }
});

test("client gate requires an unchecked checkbox before starting and starts only after save", async () => {
  const script = readFileSync(SOURCE_DIR + "web/risk-ack.js", "utf8");
  const metaConfig = {active: true, required: true, version: "test-v1", contentSha256: firstConfig.contentSha256,
    text: firstText, acceptedVersion: null, acceptedAt: null};
  const boot = async (content, fetchImpl, options = {}) => {
    const startMarkup = options.markup ?? '<button id="start-workout">Start workout</button>';
    const dom = new JSDOM(`<!doctype html><html><head></head><body>${startMarkup}<div id="view"></div></body></html>`, {
      url: "https://app.example/", runScripts: "outside-only", pretendToBeVisual: true
    });
    const meta = dom.window.document.createElement("meta");
    meta.name = "risk-ack"; meta.content = JSON.stringify(content);
    dom.window.document.head.append(meta);
    let posts = 0, starts = 0, saved = null, failPosts = options.failPosts ?? 0;
    dom.window.fetch = async (url, init) => {
      if (init?.method === "POST") {
        posts += 1; saved = JSON.parse(init.body);
        if (failPosts > 0) { failPosts -= 1; throw new Error("offline"); }
        return { ok: true, json: async () => ({ ok: true, accepted: true, version: content.version, acceptedAt: "2026-12-23T00:00:00.000Z" }) };
      }
      if (fetchImpl) return fetchImpl(url, init);
      return { ok: true, json: async () => ({ records: [] }) };
    };
    dom.window.document.querySelector("#start-workout, [data-rpe-start-now]").addEventListener("click", () => { starts += 1; });
    dom.window.eval(script);
    return { dom, get posts() { return posts; }, get starts() { return starts; }, get saved() { return saved; } };
  };
  {
    const app = await boot(metaConfig);
    const doc = app.dom.window.document;
    doc.getElementById("start-workout").click();
    assert.equal(app.starts, 0, "active unaccepted version blocks start");
    const dialog = doc.querySelector(".risk-ack-backdrop");
    assert.ok(dialog && !dialog.hidden);
    assert.equal(doc.querySelector("#risk-ack-title").textContent, "Before You Begin");
    const checkbox = doc.querySelector("#risk-ack-checkbox");
    assert.equal(checkbox.checked, false, "checkbox starts unchecked");
    assert.equal(doc.querySelector("#risk-ack-continue").disabled, true);
    checkbox.checked = true;
    checkbox.dispatchEvent(new app.dom.window.Event("change", { bubbles: true }));
    assert.equal(doc.querySelector("#risk-ack-continue").disabled, false);
    doc.querySelector("#risk-ack-continue").click();
    for (let i = 0; i < 20 && app.starts === 0; i++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(app.posts, 1);
    assert.deepEqual(app.saved, { acknowledged: true, version: "test-v1", contentSha256: firstConfig.contentSha256 });
    assert.equal(app.starts, 1, "start runs after successful save");
    app.dom.window.close();
  }
  {
    const app = await boot(metaConfig);
    const doc = app.dom.window.document;
    doc.getElementById("start-workout").click();
    doc.querySelector("#risk-ack-back").click();
    assert.equal(doc.querySelector(".risk-ack-backdrop").hidden, true);
    assert.equal(app.starts, 0);
    assert.equal(app.posts, 0);
    app.dom.window.close();
  }
  {
    const app = await boot({ ...metaConfig, required: false, acceptedVersion: "test-v1", acceptedAt: "2026-12-23T00:00:00.000Z" });
    app.dom.window.document.getElementById("start-workout").click();
    assert.equal(app.starts, 1);
    assert.equal(app.dom.window.document.querySelector(".risk-ack-backdrop").hidden, true);
    app.dom.window.close();
  }
  {
    const app = await boot({ active: false });
    app.dom.window.document.getElementById("start-workout").click();
    assert.equal(app.starts, 1);
    assert.equal(app.dom.window.cgaRiskAck.active, false);
    app.dom.window.close();
  }
  {
    const app = await boot(metaConfig, null, { failPosts: 1 });
    const doc = app.dom.window.document;
    doc.getElementById("start-workout").click();
    const checkbox = doc.querySelector("#risk-ack-checkbox");
    checkbox.checked = true;
    checkbox.dispatchEvent(new app.dom.window.Event("change", { bubbles: true }));
    doc.querySelector("#risk-ack-continue").click();
    for (let i = 0; i < 20 && doc.querySelector(".risk-ack-error").hidden; i++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(app.starts, 0, "a failed save does not start the workout");
    assert.equal(doc.querySelector(".risk-ack-backdrop").hidden, false, "the unapproved dialog stays open");
    assert.equal(doc.querySelector(".risk-ack-error").hidden, false, "a retry message is shown");
    doc.querySelector("#risk-ack-continue").click();
    for (let i = 0; i < 20 && app.starts === 0; i++) await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(app.posts, 2, "retry saves again");
    assert.equal(app.starts, 1, "start runs after the retry saves");
    app.dom.window.close();
  }
  {
    const app = await boot(metaConfig, null, { markup: '<button type="button" class="button primary rpe-start-now" data-rpe-start-now>Start today\'s workout</button>' });
    const doc = app.dom.window.document;
    doc.querySelector("[data-rpe-start-now]").click();
    assert.equal(app.starts, 0, "the RPE start-now shortcut is also gated");
    assert.equal(doc.querySelector(".risk-ack-backdrop").hidden, false);
    app.dom.window.close();
  }
});

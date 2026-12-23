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
  const call = async (path, { method = "GET", cookie, form, jsonBody, originHeader = origin, referer } = {}) => {
    const headers = {};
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
    const { text } = await call("/members", { method: "POST", cookie: jasonCookie, form: { action: "create", name, program } });
    const pin = text.match(/their PIN is <strong>(\d{6})<\/strong>/)?.[1];
    const response = await call("/signin", { method: "POST", form: { pin } });
    const setCookie = response.headers.get("set-cookie") ?? "";
    const value = setCookie.match(/triphasic_session=([^;]+)/)?.[1];
    return value ? "triphasic_session=" + value : null;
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
    assert.ok(casey && drew);
    assert.deepEqual(await meta(casey), { active: false });
    assert.deepEqual(JSON.parse((await call("/api/risk-ack", { cookie: casey })).text), { active: false });
    assert.equal((await call("/api/risk-ack", { method: "POST", cookie: casey, jsonBody: { acknowledged: true, version: "test-v1", contentSha256: firstConfig.contentSha256 } })).status, 403);

    env.RISK_ACK_TEST_MODE = "1";
    env.RISK_ACK_TEST_CONFIG = { ...firstConfig, legalCounselReview: "" };
    assert.deepEqual(await meta(casey), { active: false }, "missing approval fails closed");
    env.RISK_ACK_TEST_CONFIG = { ...firstConfig, contentSha256: "0".repeat(64) };
    assert.deepEqual(await meta(casey), { active: false }, "hash mismatch fails closed");
    env.RISK_ACK_TEST_CONFIG = firstConfig;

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
    assert.equal((await call("/api/risk-ack", { method: "POST", cookie: casey,
      jsonBody: { acknowledged: true, version: "test-v2", contentSha256: secondConfig.contentSha256 } })).status, 200);
    const revisedRead = JSON.parse((await call("/api/risk-ack", { cookie: casey })).text);
    assert.equal(revisedRead.accepted, true);
    assert.equal(revisedRead.records.length, 2);
    assert.equal(revisedRead.records[0].version, "test-v2");

    const young = await createMember("Young Risk", "rpe");
    await call("/api/screening", { method: "POST", cookie: young,
      jsonBody: { birthYear: new Date().getFullYear() - 15, underage: true, answers: Array(7).fill(false), attested: true } });
    assert.equal((await call("/api/risk-ack", { cookie: young })).status, 403);
  } finally {
    server.close();
  }
});

test("client gate requires an unchecked checkbox before starting and starts only after save", async () => {
  const script = readFileSync(SOURCE_DIR + "web/risk-ack.js", "utf8");
  const metaConfig = {active: true, required: true, version: "test-v1", contentSha256: firstConfig.contentSha256,
    text: firstText, acceptedVersion: null, acceptedAt: null};
  const boot = async (content, fetchImpl) => {
    const dom = new JSDOM("<!doctype html><html><head></head><body><button id=\"start-workout\">Start workout</button><div id=\"view\"></div></body></html>", {
      url: "https://app.example/", runScripts: "outside-only", pretendToBeVisual: true
    });
    const meta = dom.window.document.createElement("meta");
    meta.name = "risk-ack"; meta.content = JSON.stringify(content);
    dom.window.document.head.append(meta);
    let posts = 0, starts = 0, saved = null;
    dom.window.fetch = async (url, init) => {
      if (init?.method === "POST") {
        posts += 1; saved = JSON.parse(init.body);
        return { ok: true, json: async () => ({ ok: true, accepted: true, version: content.version, acceptedAt: "2026-12-23T00:00:00.000Z" }) };
      }
      if (fetchImpl) return fetchImpl(url, init);
      return { ok: true, json: async () => ({ records: [] }) };
    };
    dom.window.document.getElementById("start-workout").addEventListener("click", () => { starts += 1; });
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
});

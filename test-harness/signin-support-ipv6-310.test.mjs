// Issue #310 FAIL 8212967664: sign-in and support sources must group IPv6
// addresses by /64 before hashing. One ordinary IPv6 connection can use a
// whole /64; hashing the full address gave each address its own 10 tries.
// IPv4 stays per address, and IPv4-mapped IPv6 (::ffff:a.b.c.d) is per address.
// Runs the REAL built Worker against an in-memory D1 with synthetic .test
// accounts. Fails on d7cee272 (0/5 pass): old code allowed 60 tries from one /64.
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";

const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
// node --test runs files in parallel: never rebuild here. The workflows build first.
const workerSource = await readFile(SOURCE_DIR + "dist/server/index.js", "utf8");
const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"));
const schema = await readFile(SOURCE_DIR + "drizzle/0000_training_logs.sql", "utf8");

const database = new DatabaseSync(":memory:");
database.exec(schema);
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
  APP_PIN: "jason-310-ipv6-pin",
  SESSION_SECRET: "issue-310-ipv6-test-secret"
};
const APP = "https://app.cgaathletics.fit";
const APEX = "https://cgaathletics.fit";
const CAP = "capacitor://localhost";

async function call(path, { host = APP, method = "POST", token, ip, origin, headers = {}, form, body } = {}) {
  const h = new Headers(headers);
  if (ip) h.set("CF-Connecting-IP", ip);
  if (origin) h.set("Origin", origin);
  if (token) h.set("Authorization", "Bearer " + token);
  let payload;
  if (form) { payload = new URLSearchParams(form).toString(); h.set("Content-Type", "application/x-www-form-urlencoded"); }
  else if (body !== undefined) { payload = JSON.stringify(body); h.set("Content-Type", "application/json"); }
  const response = await worker.fetch(new Request(host + path, { method, headers: h, body: payload }), env);
  const text = await response.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* html */ }
  return { status: response.status, headers: response.headers, text, data };
}
async function register(email, password) {
  const age = await call("/api/app/age-eligibility", { body: { eligible: true } });
  assert.equal(age.status, 200);
  const reg = await call("/api/app/register", { body: { email, password, name: "Synthetic 310 IPv6", ageEligibilityToken: age.data.token } });
  assert.equal(reg.status, 201, "synthetic registration failed: " + reg.text.slice(0, 120));
  return reg.data;
}
const appLogin = (email, password, ip) => call("/api/app/login", { ip, origin: CAP, body: { email, password } });
const webEmailSignin = (email, password, ip) => call("/signin", { ip, form: { email, password } });
const supportCount = contact => database.prepare("SELECT COUNT(*) AS n FROM support_requests WHERE contact = ?").get(contact).n;
const supportPost = (ip, contact, message) => call("/support", { host: APEX, ip, form: { contact, topic: "other", message } });

// Eleven distinct textual forms in one /64 (compressed, ::, mixed case, padded).
const blockA1 = [
  "2001:db8:310:a1::1", "2001:0db8:0310:00a1:0:0:0:2", "2001:DB8:310:A1::3",
  "2001:db8:0310:a1:0::4", "2001:db8:310:a1::5", "2001:db8:310:a1:0:0:0:6",
  "2001:0DB8:310:A1:0000::7", "2001:db8:310:a1::8", "2001:db8:310:a1:0:0:0:9",
  "2001:db8:310:a1::a", "2001:db8:310:a1::b"
];

const member = await register("member310ipv6@example.test", "correct-pass-310");

test("app sign-in limits one IPv6 /64 across compressed and mixed-case forms", async () => {
  for (let i = 0; i < 10; i++) {
    const res = await appLogin(`stranger${i}@example.test`, "wrong-pass-310", blockA1[i]);
    assert.equal(res.status, 401, `app miss ${i + 1} from one /64 should be 401`);
  }
  const eleventh = await appLogin("stranger10@example.test", "wrong-pass-310", blockA1[10]);
  assert.equal(eleventh.status, 429, "the 11th app attempt from one IPv6 /64 must be 429");
  assert.equal(eleventh.headers.get("retry-after"), "900");
  assert.equal((await appLogin("member310ipv6@example.test", "correct-pass-310", "2001:db8:310:a1::c")).status, 429,
    "a fresh address in the limited /64 must also be 429");
});

test("web /signin limits one IPv6 /64 across compressed and mixed-case forms", async () => {
  const block = [
    "2001:db8:310:b1::1", "2001:DB8:310:B1::2", "2001:0db8:0310:00b1:0:0:0:3",
    "2001:db8:0310:b1::4", "2001:db8:310:b1:0:0:0:5", "2001:db8:310:b1::6",
    "2001:0DB8:310:B1:0000::7", "2001:db8:310:b1::8", "2001:db8:310:b1:0::9",
    "2001:db8:310:b1::a", "2001:db8:310:b1::b"
  ];
  for (let i = 0; i < 10; i++) {
    const res = await webEmailSignin(`webstranger${i}@example.test`, "wrong-pass-310", block[i]);
    assert.equal(res.status, 401, `web miss ${i + 1} from one /64 should be 401`);
  }
  const eleventh = await webEmailSignin("webstranger10@example.test", "wrong-pass-310", block[10]);
  assert.equal(eleventh.status, 429, "the 11th web attempt from one IPv6 /64 must be 429");
  assert.equal((await webEmailSignin("member310ipv6@example.test", "correct-pass-310", "2001:db8:310:b1::c")).status, 429);
});

test("support limits one IPv6 /64 to 10 stored messages", async () => {
  const block = [
    "2001:db8:310:c1::1", "2001:DB8:310:C1::2", "2001:0db8:0310:00c1:0:0:0:3",
    "2001:db8:0310:c1::4", "2001:db8:310:c1:0:0:0:5", "2001:db8:310:c1::6",
    "2001:0DB8:310:C1:0000::7", "2001:db8:310:c1::8", "2001:db8:310:c1:0::9",
    "2001:db8:310:c1::a", "2001:db8:310:c1::b"
  ];
  for (let i = 0; i < 10; i++) {
    const res = await supportPost(block[i], "ipv6support310@example.test", `IPv6 message ${i}`);
    assert.equal(res.status, 303, `support message ${i + 1} from one /64 should be accepted`);
  }
  const eleventh = await supportPost(block[10], "ipv6support310@example.test", "IPv6 message 11");
  assert.equal(eleventh.status, 429, "the 11th support message from one IPv6 /64 must be 429");
  assert.equal(supportCount("ipv6support310@example.test"), 10, "the refused message must not be stored");
});

test("a different IPv6 /64 is not affected by another block's limit", async () => {
  for (let i = 0; i < 10; i++) {
    assert.equal((await appLogin(`blocka${i}@example.test`, "wrong-pass-310", `2001:db8:310:d1::${i + 1}`)).status, 401);
  }
  assert.equal((await appLogin("blocka10@example.test", "wrong-pass-310", "2001:db8:310:d1::ff")).status, 429);
  for (let i = 0; i < 10; i++) {
    assert.equal((await supportPost(`2001:db8:310:d1::${i + 1}`, "blockd1310@example.test", `block d1 ${i}`)).status, 303);
  }
  assert.equal((await supportPost("2001:db8:310:d1::ff", "blockd1310@example.test", "block d1 11")).status, 429,
    "the d1 /64 support limit is reached");
  // A neighbouring /64 is untouched for app, web and support.
  const appOk = await appLogin("member310ipv6@example.test", "correct-pass-310", "2001:db8:310:d2::1");
  assert.equal(appOk.status, 200);
  assert.ok(appOk.data?.token);
  assert.equal((await webEmailSignin("member310ipv6@example.test", "correct-pass-310", "2001:db8:310:d2::2")).status, 303);
  const supportOk = await supportPost("2001:db8:310:d2::1", "blockd2310@example.test", "block d2");
  assert.equal(supportOk.status, 303);
  assert.equal(supportCount("blockd2310@example.test"), 1);
});

test("IPv4-mapped IPv6 addresses stay per address, not grouped by /64", async () => {
  // Eleven distinct mapped IPv4 addresses: each has its own counter.
  for (let i = 1; i <= 11; i++) {
    const res = await appLogin(`mapped${i}@example.test`, "wrong-pass-310", `::ffff:203.0.113.${i}`);
    assert.equal(res.status, 401, `mapped address ${i} must have its own 10 tries`);
  }
  // One mapped address has 10 tries, across mixed case; the 11th is limited.
  for (let i = 0; i < 10; i++) {
    const ip = i % 2 ? `::FFFF:203.0.113.20` : `::ffff:203.0.113.20`;
    assert.equal((await appLogin(`mappedone${i}@example.test`, "wrong-pass-310", ip)).status, 401);
  }
  assert.equal((await appLogin("mappedone10@example.test", "wrong-pass-310", "::ffff:203.0.113.20")).status, 429,
    "one IPv4-mapped address must stop at 10");
  // Support: distinct mapped addresses are not grouped (11 accepted), while
  // one mapped address stops at 10 stored messages.
  for (let i = 1; i <= 11; i++) {
    const res = await supportPost(`::ffff:198.51.100.${i}`, "mappedsupport310@example.test", `mapped ${i}`);
    assert.equal(res.status, 303, `mapped support message ${i} must have its own allowance`);
  }
  assert.equal(supportCount("mappedsupport310@example.test"), 11);
  for (let i = 0; i < 10; i++) {
    const ip = i % 2 ? `::FFFF:198.51.100.50` : `::ffff:198.51.100.50`;
    assert.equal((await supportPost(ip, "mappedone310@example.test", `mapped one ${i}`)).status, 303);
  }
  assert.equal((await supportPost("::ffff:198.51.100.50", "mappedone310@example.test", "mapped one 11")).status, 429);
  assert.equal(supportCount("mappedone310@example.test"), 10);
});

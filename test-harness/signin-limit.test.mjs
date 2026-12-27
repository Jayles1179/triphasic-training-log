// Batch 1 (2026-12-21): the sign-in attempt limit and security headers.
// Runs the REAL built worker against an in-memory D1.
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";

const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
// node --test runs files in parallel: never rebuild here (a rewrite of the
// bundle races other suites importing it). The workflows build first.
const workerSource = await readFile(SOURCE_DIR + "dist/server/index.js", "utf8");
const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"));
const schema = await readFile(SOURCE_DIR + "drizzle/0000_training_logs.sql", "utf8");

const database = new DatabaseSync(":memory:");
database.exec(schema);
const env = {
  DB: { prepare(sql) {
    const statement = database.prepare(sql);
    const wrap = values => ({
      first: async () => statement.get(...values),
      run: async () => statement.run(...values),
      all: async () => ({ results: statement.all(...values) })
    });
    return { bind: (...values) => wrap(values), ...wrap([]) };
  } },
  APP_PIN: "jason-limit-pin", SESSION_SECRET: "limit-test-secret"
};
const signin = (pin, ip) => worker.fetch(new Request("https://app.cgaathletics.fit/signin", {
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded", ...(ip ? { "CF-Connecting-IP": ip } : {}) },
  body: new URLSearchParams({ pin })
}), env);

test("ten wrong PINs are answered 401, the eleventh 429, and the right PIN is then refused too", async () => {
  for (let i = 0; i < 10; i++) assert.equal((await signin("000000", "203.0.113.7")).status, 401);
  const locked = await signin("000000", "203.0.113.7");
  assert.equal(locked.status, 429);
  assert.equal(locked.headers.get("retry-after"), "900");
  assert.match(await locked.text(), /Too many attempts/);
  assert.equal((await signin("jason-limit-pin", "203.0.113.7")).status, 429);
});

test("another client is not affected, and a correct PIN signs in", async () => {
  assert.equal((await signin("jason-limit-pin", "198.51.100.4")).status, 303);
});

test("no raw IP is stored", () => {
  const rows = database.prepare("SELECT client_key FROM signin_attempts").all();
  assert.ok(rows.length >= 1);
  for (const row of rows) assert.ok(!row.client_key.includes("203.0.113.7"));
});

test("a request without CF-Connecting-IP (local preview) is not limited", async () => {
  for (let i = 0; i < 12; i++) assert.equal((await signin("111111")).status, 401);
});

test("an expired window starts over", async () => {
  database.prepare("UPDATE signin_attempts SET window_start = window_start - 16 * 60 * 1000").run();
  assert.equal((await signin("000000", "203.0.113.7")).status, 401);
  assert.equal(database.prepare("SELECT failures FROM signin_attempts ORDER BY failures DESC LIMIT 1").get().failures, 1);
});

test("security headers are on app and gateway responses", async () => {
  for (const url of ["https://app.cgaathletics.fit/signin", "https://cgaathletics.fit/"]) {
    const response = await worker.fetch(new Request(url), env);
    assert.equal(response.headers.get("strict-transport-security"), "max-age=31536000; includeSubDomains");
    assert.equal(response.headers.get("x-frame-options"), "SAMEORIGIN");
    assert.equal(response.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
    assert.equal(response.headers.get("x-content-type-options"), "nosniff");
    assert.match(response.headers.get("content-security-policy") ?? "", /default-src 'self'/);
    assert.match(response.headers.get("content-security-policy") ?? "", /object-src 'none'/);
    assert.match(response.headers.get("content-security-policy") ?? "", /frame-ancestors 'self'/);
    assert.match(response.headers.get("content-security-policy") ?? "", /frame-src 'self' https:\/\/www\.youtube-nocookie\.com/);
    assert.match(response.headers.get("content-security-policy") ?? "", /img-src 'self' data: blob: https:/);
    assert.match(response.headers.get("content-security-policy") ?? "", /media-src 'self' blob: https:/);
    assert.match(response.headers.get("content-security-policy") ?? "", /form-action 'self' https:\/\/www\.strava\.com/);
    assert.match(response.headers.get("permissions-policy") ?? "", /camera=\(\)/);
    assert.doesNotMatch(response.headers.get("permissions-policy") ?? "", /browsing-topics/);
    assert.equal(response.headers.get("cross-origin-opener-policy"), "same-origin");
    assert.equal(response.headers.get("cross-origin-resource-policy"), "same-origin");
  }
});

test("security.txt, app robots.txt, and apex HEAD probe answer 200", async () => {
  for (const url of ["https://cgaathletics.fit/.well-known/security.txt", "https://app.cgaathletics.fit/.well-known/security.txt"]) {
    const res = await worker.fetch(new Request(url), env);
    assert.equal(res.status, 200);
    assert.match(await res.text(), /Contact: https:\/\/cgaathletics\.fit\/support/);
  }
  const appRobots = await worker.fetch(new Request("https://app.cgaathletics.fit/robots.txt"), env);
  assert.equal(appRobots.status, 200);
  assert.match(await appRobots.text(), /Disallow: \//);
  assert.equal((await worker.fetch(new Request("https://cgaathletics.fit/", { method: "HEAD" }), env)).status, 200);
});

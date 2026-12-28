// CGA Security Shield #236: auth CSRF, HEAD /signin, and registration rate-limit tests.
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";

const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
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
  APP_PIN: "jason-shield-pin", SESSION_SECRET: "shield-236-test-secret"
};

test("HEAD /signin answers 200 without a body", async () => {
  const res = await worker.fetch(new Request("https://app.cgaathletics.fit/signin", { method: "HEAD" }), env);
  assert.equal(res.status, 200);
  assert.equal(await res.text(), "");
});

test("cross-origin POST /signin is rejected 403 without burning IP lockout", async () => {
  const res = await worker.fetch(new Request("https://app.cgaathletics.fit/signin", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "Origin": "https://evil.example",
      "CF-Connecting-IP": "203.0.113.55"
    },
    body: new URLSearchParams({ pin: "000000" })
  }), env);
  assert.equal(res.status, 403);
  const crossSite = await worker.fetch(new Request("https://app.cgaathletics.fit/signin", {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      "Sec-Fetch-Site": "cross-site",
      "CF-Connecting-IP": "203.0.113.55"
    },
    body: new URLSearchParams({ pin: "000000" })
  }), env);
  assert.equal(crossSite.status, 403);
  const tbl = database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'signin_attempts'").get();
  assert.equal(tbl, undefined);
});

test("POST /api/app/register enforces per-IP rate limit (11th gets 429)", async () => {
  const eligible = await worker.fetch(new Request("https://app.cgaathletics.fit/api/app/age-eligibility", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ eligible: true })
  }), env);
  const ageEligibilityToken = (await eligible.json()).token;
  assert.ok(ageEligibilityToken, "eligibility token issued");
  for (let i = 0; i < 10; i++) {
    const res = await worker.fetch(new Request("https://app.cgaathletics.fit/api/app/register", {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.77" },
      body: JSON.stringify({ email: `user${i}@example.test`, password: "Password123!", name: "Test", ageEligibilityToken })
    }), env);
    assert.equal(res.status, 201);
  }
  const blocked = await worker.fetch(new Request("https://app.cgaathletics.fit/api/app/register", {
    method: "POST",
    headers: { "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.77" },
    body: JSON.stringify({ email: "user11@example.test", password: "Password123!", name: "Test", ageEligibilityToken })
  }), env);
  assert.equal(blocked.status, 429);
  assert.equal(blocked.headers.get("retry-after"), "3600");
});

// Batch 2 (2026-12-21): static scripts/styles are cacheable with a strong
// ETag, answer 304 when unchanged, and never touch D1; the member shell
// stays no-store.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";

const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
// node --test runs files in parallel: never rebuild here (a rewrite of the
// bundle races other suites importing it). The workflows build first.
const workerSource = await readFile(SOURCE_DIR + "dist/server/index.js", "utf8");
const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"));
let dbCalls = 0;
const env = { DB: { prepare() { dbCalls++; throw new Error("D1 must not be touched for a static asset"); } },
  SESSION_SECRET: "asset-test-secret" };
const get = (path, headers = {}) => worker.fetch(new Request("https://app.cgaathletics.fit" + path, { headers }), env);

test("app.js is served with no-cache and a content-hash ETag, without D1, even with a session cookie", async () => {
  const response = await get("/app.js?v=whatever", { Cookie: "triphasic_session=abc" });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "public, no-cache");
  const source = await readFile(SOURCE_DIR + "web/app.js", "utf8");
  assert.equal(response.headers.get("etag"), '"' + createHash("sha256").update(source).digest("hex").slice(0, 32) + '"');
  assert.equal(await response.text(), source);
  assert.equal(response.headers.get("set-cookie"), null);
  assert.equal(response.headers.get("strict-transport-security"), "max-age=31536000; includeSubDomains");
  assert.equal(dbCalls, 0);
});

test("a matching If-None-Match gets an empty 304", async () => {
  const etag = (await get("/style.css")).headers.get("etag");
  const again = await get("/style.css", { "If-None-Match": etag });
  assert.equal(again.status, 304);
  assert.equal(await again.text(), "");
  assert.equal((await get("/style.css", { "If-None-Match": '"stale"' })).status, 200);
  assert.equal(dbCalls, 0);
});

test("the generated readiness script and every program script are covered", async () => {
  for (const path of ["/readiness-v2.js", "/program-rpe.js", "/program-cobalt.js", "/exercise-videos.js"]) {
    const response = await get(path);
    assert.equal(response.status, 200, path);
    assert.ok(response.headers.get("etag"), path);
  }
});

test("the member shell is not treated as a static asset", async () => {
  dbCalls = 0;
  await get("/", { Cookie: "triphasic_session=abc" }).catch(() => {});
  assert.ok(dbCalls > 0, "the shell resolves the account");
});

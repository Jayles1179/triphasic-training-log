// P0 regression (Refs #169, #280): a workout set saved from "Couldn't do
// this set" carries skipped:true. The real /api/journal route must accept a
// boolean skipped, round-trip it, and keep rejecting non-boolean values and
// unknown set keys. Synthetic in-memory account and worker only.
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { memberFixture } from "./member-context-fixture.mjs";

test("journal sync round-trips a skipped set and keeps closed validation", async () => {
  const source = new URL("../production-source/", import.meta.url);
  const bundle = await readFile(new URL("dist/server/index.js", source), "utf8");
  const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(bundle).toString("base64"));
  const db = new DatabaseSync(":memory:");
  db.exec(await readFile(new URL("drizzle/0000_training_logs.sql", source), "utf8"));
  const wrap = (sql, values = []) => {
    const statement = db.prepare(sql);
    return {
      first: async () => statement.get(...values), run: async () => statement.run(...values),
      all: async () => ({ results: statement.all(...values) }),
      bind: (...next) => wrap(sql, next)
    };
  };
  const env = {
    APP_PIN: randomUUID(), SESSION_SECRET: randomUUID(),
    DB: { prepare: sql => wrap(sql), async batch(statements) {
      db.exec("BEGIN");
      try { const out = []; for (const statement of statements) out.push(await statement.run()); db.exec("COMMIT"); return out; }
      catch (error) { db.exec("ROLLBACK"); throw error; }
    } }
  };
  const origin = "https://fixture.invalid";
  const send = (path, init = {}) => worker.fetch(new Request(origin + path, { redirect: "manual", ...init }), env);
  const signIn = async pin => {
    const response = await send("/signin", { method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ pin }) });
    assert.equal(response.status, 303, "fixture sign-in");
    return response.headers.get("set-cookie")?.split(";")[0];
  };
  try {
    const owner = await signIn(env.APP_PIN);
    const created = await send("/members", { method: "POST",
      headers: { Cookie: owner, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ action: "create", adult: "1", name: "P0 Skip Test", program: "rpe" }) });
    const createdHtml = await created.text();
    const pin = createdHtml.match(/<strong>(\d{6})<\/strong>/)?.[1];
    assert.ok(pin, "synthetic member created");
    const cookie = await signIn(pin);
    const fixture = memberFixture(send, origin);
    const patch = body => fixture.journal(cookie, { method: "PATCH",
      headers: { Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify(body) });

    const saved = await patch({ sessions: { "0-0": { sets: { "back-squat": {
      "0": { load: "135", value: "5", done: true, skipped: true }
    } } } } });
    assert.equal(saved.status, 200, "skipped set saves through /api/journal");
    const journal = await fixture.journal(cookie);
    assert.equal(journal.status, 200);
    const stored = (await journal.json()).sessions["0-0"].sets["back-squat"]["0"];
    assert.equal(stored.skipped, true, "skipped round-trips as true");
    assert.equal(stored.done, true, "done round-trips as true");
    assert.equal(stored.load, "135");
    assert.equal(stored.value, "5");

    // The live contract is a boolean: an explicit false must keep saving too (Refs #295).
    const cleared = await patch({ sessions: { "0-0": { sets: { "back-squat": {
      "0": { load: "135", value: "5", done: true, skipped: false }
    } } } } });
    assert.equal(cleared.status, 200, "skipped:false saves through /api/journal");

    for (const skipped of ["yes", 1]) {
      const invalid = await patch({ sessions: { "0-0": { sets: { "back-squat": {
        "1": { load: "135", value: "5", done: true, skipped }
      } } } } });
      assert.equal(invalid.status, 400, `non-boolean skipped ${JSON.stringify(skipped)} is rejected`);
    }
    const unknown = await patch({ sessions: { "0-0": { sets: { "back-squat": {
      "1": { load: "135", value: "5", done: true, skipped: true, unknownKey: true }
    } } } } });
    assert.equal(unknown.status, 400, "unknown set key stays rejected");
    const after = await (await fixture.journal(cookie)).json();
    assert.equal(after.sessions["0-0"].sets["back-squat"]["1"], undefined, "rejected writes did not alter the journal");
  } finally { db.close(); }
});

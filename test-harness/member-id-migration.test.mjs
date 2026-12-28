import {memberFixture} from "./member-context-fixture.mjs";
// Batch 4 (2026-12-21): name-based member IDs move to random m- IDs in
// every table, sessions keep working, and the device cache follows.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";
import { createHmac } from "node:crypto";

const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
// node --test runs files in parallel: never rebuild here (a rewrite of the
// bundle races other suites importing it). The workflows build first.
const workerSource = await readFile(SOURCE_DIR + "dist/server/index.js", "utf8");
const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"));
const schema = await readFile(SOURCE_DIR + "drizzle/0000_training_logs.sql", "utf8");
const SECRET = "migration-test-secret";
const hmac = value => createHmac("sha256", SECRET).update(value).digest("base64url");

const database = new DatabaseSync(":memory:");
database.exec(schema);
// Production D1 enforces foreign keys, and the readiness tables carry one.
database.exec("PRAGMA foreign_keys = ON");
database.exec(await readFile(SOURCE_DIR + "drizzle/0001_occupational_readiness.sql", "utf8"));
let batches = 0;
let queries = 0;
const wrapStatement = (sql, values = []) => {
  const statement = database.prepare(sql);
  return { sql, values,
    first: async () => statement.get(...values),
    run: async () => statement.run(...values),
    all: async () => ({ results: statement.all(...values) }) };
};
const env = {
  DB: {
    prepare(sql) { queries++; const base = wrapStatement(sql); return { ...base, bind: (...values) => wrapStatement(sql, values) }; },
    async batch(statements) {
      batches++;
      database.exec("BEGIN");
      try { for (const s of statements) await s.run(); database.exec("COMMIT"); }
      catch (error) { database.exec("ROLLBACK"); throw error; }
    }
  },
  APP_PIN: "owner-migration-pin", SESSION_SECRET: SECRET, MIGRATE_MEMBER_IDS: "1"
};

// A member issued before Batch 3, with records in several tables.
const OLD = "pat-legacy", PIN = "246810";
database.exec(`CREATE TABLE accounts (user_id TEXT PRIMARY KEY, pin_hash TEXT NOT NULL, session_hash TEXT NOT NULL,
  program TEXT NOT NULL, display_name TEXT NOT NULL, created_at TEXT NOT NULL, disabled INTEGER NOT NULL DEFAULT 0, all_access INTEGER NOT NULL DEFAULT 0)`);
database.exec(`CREATE TABLE entitlements (user_id TEXT NOT NULL, program TEXT NOT NULL, granted_at TEXT NOT NULL, PRIMARY KEY (user_id, program))`);
database.exec(`CREATE TABLE feedback (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, created_at TEXT NOT NULL, answers TEXT NOT NULL, opinion TEXT NOT NULL DEFAULT '')`);
database.prepare("INSERT INTO accounts VALUES (?, ?, ?, 'rpe', 'Pat Legacy', '2026-12-01T00:00:00.000Z', 0, 0)")
  .run(OLD, hmac("pin:" + PIN), hmac(OLD));
database.prepare("INSERT INTO entitlements VALUES (?, 'rpe', '2026-12-01T00:00:00.000Z')").run(OLD);
database.prepare("INSERT INTO feedback (user_id, created_at, answers) VALUES (?, '2026-12-02T00:00:00.000Z', '{}')").run(OLD);
const readinessColumns = table => database.prepare(`PRAGMA table_info(${table})`).all();
const fillRow = (table, values) => {
  const columns = readinessColumns(table);
  const row = columns.map(c => c.name in values ? values[c.name] : /inputs|outputs|json/i.test(c.name) || c.type === "TEXT" && /json_valid/.test("") ? "{}" : c.type === "INTEGER" || c.type === "REAL" ? 1 : "{}");
  database.prepare(`INSERT INTO ${table} (${columns.map(c => c.name).join(",")}) VALUES (${columns.map(() => "?").join(",")})`).run(...row);
};
fillRow("daily_readiness_checkins", { user_id: OLD, checkin_id: "c1", local_date: "2026-12-02", created_at: "2026-12-02T00:00:00.000Z" });
fillRow("daily_readiness_results", { user_id: OLD, checkin_id: "c1", config_version: "v1", tier: 2, created_at: "2026-12-02T00:00:00.000Z" });
const HOME = JSON.stringify({ sessions: { "0-0": { note: "kept" } }, conditioning: {} });
database.prepare("INSERT INTO training_logs VALUES (?, ?)").run(OLD, HOME);
database.prepare("INSERT INTO training_logs VALUES (?, ?)").run(OLD + ":athlete", JSON.stringify({ sessions: {}, conditioning: {} }));
// Another member whose ID merely starts with the same letters must not move.
database.prepare("INSERT INTO training_logs VALUES (?, ?)").run("pat-legacy-2", "{}");

const app = (path, init = {}) => worker.fetch(new Request("https://app.cgaathletics.fit" + path, init), env);
let cookie;

test("the member signs in with the same PIN, and the first request migrates them", async () => {
  const response = await app("/signin", { method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ pin: PIN }) });
  assert.equal(response.status, 303);
  cookie = response.headers.get("set-cookie").split(";")[0];
  // The sign-in route itself does not run account setup; the next request does.
  queries = 0;
  const fixture=memberFixture(app,"https://app.cgaathletics.fit");
  const context=await fixture.context(cookie);
  assert.ok(context,"first rendered page supplies member context");
  // The served first request now performs migration; measure it separately from the journal GET.
  assert.ok(queries < 40,`first request used ${queries} D1 queries`);
  const journal=await (await app("/api/journal",{headers:{Cookie:cookie,"X-CGA-Journal-Context":context}})).json();
  assert.equal(journal.sessions["0-0"].note,"kept");
});

test("every table now carries the random ID and none carries the name", () => {
  const { new_id: newId } = database.prepare("SELECT new_id FROM member_id_aliases WHERE old_id = ?").get(OLD);
  assert.match(newId, /^m-[0-9a-f]{12}$/);
  assert.equal(database.prepare("SELECT display_name FROM accounts WHERE user_id = ?").get(newId).display_name, "Pat Legacy");
  assert.ok(database.prepare("SELECT 1 FROM entitlements WHERE user_id = ? AND program = 'rpe'").get(newId));
  assert.ok(database.prepare("SELECT 1 FROM feedback WHERE user_id = ?").get(newId));
  assert.ok(database.prepare("SELECT 1 FROM daily_readiness_results WHERE user_id = ? AND checkin_id = 'c1'").get(newId),
    "rows joined by a foreign key move together");
  assert.equal(database.prepare("SELECT data FROM training_logs WHERE user_id = ?").get(newId).data, HOME);
  assert.ok(database.prepare("SELECT 1 FROM training_logs WHERE user_id = ?").get(newId + ":athlete"));
  assert.ok(database.prepare("SELECT 1 FROM training_logs WHERE user_id = 'pat-legacy-2'").get(), "a lookalike ID is untouched");
  for (const { name } of database.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name != 'member_id_aliases'").all()) {
    for (const column of database.prepare(`PRAGMA table_info(${name})`).all().filter(c => c.name === "user_id")) {
      const left = database.prepare(`SELECT count(*) n FROM ${name} WHERE ${column.name} = ? OR ${column.name} LIKE ?`).get(OLD, OLD + ":%").n;
      assert.equal(left, 0, name);
    }
  }
  assert.ok(batches >= 1, "the move ran as one atomic batch");
});

test("the existing session still works and the shell carries the device-cache move", async () => {
  const { new_id: newId } = database.prepare("SELECT new_id FROM member_id_aliases WHERE old_id = ?").get(OLD);
  const shell = await (await app("/", { headers: { Cookie: cookie } })).text();
  assert.match(shell, new RegExp(`<meta name="journal-account" content="${newId}">`));
  assert.match(shell, new RegExp(`<meta name="account-moved" content="${OLD}>${newId}">`));
  const script = shell.match(/<script>(\(function\(\)\{try\{var o=[\s\S]*?)<\/script>/)[1];
  const store = new Map([
    ["triphasic-training-journal-v2:" + OLD, "home"],
    ["triphasic-training-journal-v2:" + OLD + ":athlete", "athlete"],
    ["cga-workout-cursor:" + OLD + ":rpe:0-0", "cursor"],
    ["triphasic-achievements-v1:" + newId, "already-new"],
    ["triphasic-achievements-v1:" + OLD, "stale-old"],
    ["triphasic-training-journal-v2:someone-else", "other"]
  ]);
  const localStorage = { get length() { return store.size; }, key: i => [...store.keys()][i],
    getItem: k => store.has(k) ? store.get(k) : null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
  vm.runInNewContext(script, { localStorage });
  assert.equal(store.get("triphasic-training-journal-v2:" + newId), "home");
  assert.equal(store.get("triphasic-training-journal-v2:" + newId + ":athlete"), "athlete");
  assert.equal(store.get("cga-workout-cursor:" + newId + ":rpe:0-0"), "cursor");
  assert.equal(store.get("triphasic-achievements-v1:" + newId), "already-new", "an existing new key is never overwritten");
  assert.equal(store.get("triphasic-training-journal-v2:someone-else"), "other");
  assert.ok(![...store.keys()].some(k => k.split(":").includes(OLD)));
});

test("a member issued after Batch 3 gets no move script", async () => {
  const response = await app("/signin", { method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ pin: "owner-migration-pin" }) });
  const owner = response.headers.get("set-cookie").split(";")[0];
  const created = await (await app("/members", { method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: owner, Origin: "https://app.cgaathletics.fit" },
    body: new URLSearchParams({ action: "create", adult: "1", name: "New Nat", program: "rpe" }) })).text();
  const pin = created.match(/<strong>(\d{6})<\/strong>/)[1];
  const nat = (await app("/signin", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ pin }) })).headers.get("set-cookie").split(";")[0];
  const shell = await (await app("/", { headers: { Cookie: nat } })).text();
  assert.doesNotMatch(shell, /account-moved/);
});

test("a failing migration never breaks the request", async () => {
  const source = workerSource.replace("export default", "const __w =") + "\nexport default __w;";
  const { default: fresh } = await import("data:text/javascript;base64," + Buffer.from(source + "\n//fresh").toString("base64"));
  const broken = { ...env, DB: { ...env.DB, prepare(sql) {
    if (/member_id_aliases \(/.test(sql)) throw new Error("simulated D1 limit");
    return env.DB.prepare(sql);
  } } };
  database.prepare("INSERT INTO accounts (user_id, pin_hash, session_hash, program, display_name, created_at) VALUES ('lee-later', ?, ?, 'rpe', 'Lee Later', '2026-12-01T00:00:00.000Z')")
    .run(hmac("pin:135799"), hmac("lee-later"));
  database.prepare("INSERT INTO entitlements VALUES ('lee-later', 'rpe', '2026-12-01T00:00:00.000Z')").run();
  const response = await fresh.fetch(new Request("https://app.cgaathletics.fit/signin", { method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ pin: "135799" }) }), broken);
  assert.equal(response.status, 303);
  const lee = response.headers.get("set-cookie").split(";")[0];
  const fixture=memberFixture((path,init)=>fresh.fetch(new Request("https://app.cgaathletics.fit"+path,init),broken),"https://app.cgaathletics.fit");
  const journal=await fixture.journal(lee);
  assert.equal(journal.status, 200);
});

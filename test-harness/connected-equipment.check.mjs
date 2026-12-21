// Connected equipment, Phase 1 (2026-12-20): page, per-source flags, quick
// log, de-duplication (same key and cross-provider fingerprint), member
// isolation, write guards, and the Strava webhook staying off until
// configured. Runs the built Worker against an in-memory SQLite D1.
// Run from the repo root:  node test-harness/connected-equipment.check.mjs
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import vm from "node:vm";

let failed = 0;
function check(name, condition, detail = "") {
  if (!condition) failed++;
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}
const source = new URL("../production-source/", import.meta.url);
execFileSync("node", ["scripts/build.mjs"], { cwd: source });
const bundle = await readFile(new URL("dist/server/index.js", source));
const { default: worker } = await import("data:text/javascript;base64," + bundle.toString("base64"));
const database = new DatabaseSync(":memory:");

// Member IDs are random (Batch 3): look a created member up by display name.
const idOf = name => database.prepare("SELECT user_id FROM accounts WHERE display_name = ? ORDER BY created_at DESC LIMIT 1").get(name)?.user_id;
database.exec(await readFile(new URL("drizzle/0000_training_logs.sql", source), "utf8"));
const d1 = { prepare(sql) { const st = database.prepare(sql); const b = (...v) => ({ first: async () => st.get(...v), run: async () => st.run(...v), all: async () => ({ results: st.all(...v) }) }); return { ...b(), bind: b }; } };
const env = { APP_PIN: "owner-pin", SESSION_SECRET: "connected-secret", DB: d1 };
const origin = "https://app.example";
const send = (path, options = {}, e = env) => worker.fetch(new Request(origin + path, { redirect: "manual", ...options }), e);
const cookieOf = response => response.headers.getSetCookie().map(v => v.split(";")[0]).join("; ");
const form = (path, fields, Cookie = "", extra = {}) => send(path, { method: "POST",
  headers: { Cookie, Origin: origin, "Content-Type": "application/x-www-form-urlencoded", ...extra }, body: new URLSearchParams(fields) });
const owner = cookieOf(await form("/signin", { pin: "owner-pin" }));
const newMember = async name => {
  const made = await (await form("/members", { action: "create", name, program: "rpe", all: "1" }, owner)).text();
  return cookieOf(await form("/signin", { pin: made.match(/<strong>(\d{6})<\/strong>/)[1] }));
};
const alex = await newMember("Alex Rider"), blair = await newMember("Blair Row");
const today = new Date().toISOString().slice(0, 10);
const rows = id => database.prepare("SELECT * FROM imported_workouts WHERE user_id = ? ORDER BY imported_at").all(id);

// Signed out.
check("signed out: the page sends you to sign in", (r => r.status === 302 && r.headers.get("location").endsWith("/signin"))(await send("/connected")));
check("signed out: the API refuses (401)", (await send("/api/connected")).status === 401);

// The page.
const page = await (await send("/connected", { headers: { Cookie: alex } })).text();
check("the page lists Echelon, Peloton, NordicTrack/iFIT and other equipment",
  ["Connected equipment", "Echelon", "Stride treadmills", "Peloton", "NordicTrack · ProForm (iFIT)", "Other equipment or outdoors"].every(t => page.includes(t)));
check("Apple Health and Strava say 'Coming soon'; quick log is ready", page.includes("Apple Health") && page.includes("Strava") &&
  (page.match(/Coming soon/g) ?? []).length === 6 && page.includes("Quick log") && !page.includes("undefined"));
check("the conditioning tab links to the page", (await readFile(new URL("web/conditioning.js", source), "utf8")).includes('href="/connected"'));

// Flags.
let r = await form("/connected", { action: "flag", source: "echelon", enabled: "1" }, alex);
check("'I use this' saves (303 back to the page)", r.status === 303 && r.headers.get("location") === "/connected?done=flag");
let api = await (await send("/api/connected", { headers: { Cookie: alex } })).json();
check("the API reports the flag and each method's status", api.sources.find(s => s.id === "echelon").enabled === true &&
  api.sources.find(s => s.id === "peloton").enabled === false &&
  JSON.stringify(api.sources[0].methods) === '[{"id":"healthkit","status":"soon"},{"id":"strava","status":"soon"},{"id":"manual","status":"ready"}]');
check("unknown equipment is refused (400)", (await form("/connected", { action: "flag", source: "bowflexx", enabled: "1" }, alex)).status === 400);

// Quick log + de-duplication.
const ride = { action: "log", nonce: "nonce-ride-0001", source: "echelon", activity: "ride", date: today, minutes: "45", miles: "12.5", calories: "520" };
r = await form("/connected", ride, alex);
check("a quick log saves", r.status === 303 && r.headers.get("location") === "/connected?done=saved" && rows(idOf("Alex Rider")).length === 1);
const saved = rows(idOf("Alex Rider"))[0];
check("it is stored with key manual:<nonce>, seconds and meters", saved.dedupe_key === "manual:nonce-ride-0001" && saved.duration_s === 2700 &&
  saved.distance_m === 20117 && saved.calories === 520 && saved.provider === "manual" && saved.source === "echelon");
r = await form("/connected", ride, alex);
check("the same form submitted twice is stored once", r.headers.get("location") === "/connected?done=duplicate" && rows(idOf("Alex Rider")).length === 1);
r = await form("/connected", { ...ride, nonce: "nonce-ride-0002", minutes: "50" }, alex);
check("a second, different session the same day is stored", r.headers.get("location") === "/connected?done=saved" && rows(idOf("Alex Rider")).length === 2);
check("recent workouts show on the page", (await (await send("/connected", { headers: { Cookie: alex } })).text()).includes("Ride (bike)</strong> · Echelon"));

// Cross-provider fingerprint (the import path Strava / Apple Health will use).
const fakeImport = async (userCookie, body) => send("/api/connected/import", { method: "POST",
  headers: { Cookie: userCookie, Origin: origin, "Content-Type": "application/json" }, body: JSON.stringify(body) });
const j = await (await fakeImport(alex, { externalId: "json-run-000001", source: "peloton", activity: "run", date: today, minutes: 30 })).json();
check("the JSON import path stores a workout", j.status === "imported" && rows(idOf("Alex Rider")).length === 3);
// Simulate the same Peloton run arriving from Apple Health / Strava through the
// shared import function (worker/connected.mjs, loaded on its own).
const sandbox = vm.createContext({ crypto });
vm.runInContext(await readFile(new URL("worker/connected.mjs", source), "utf8") +
  ";globalThis.__c = { normalizeImport, importWorkout };", sandbox);
const { normalizeImport, importWorkout } = sandbox.__c;
Object.assign(sandbox, { normalizeImport, importWorkout });
const hk = sandbox.normalizeImport({ provider: "healthkit", externalId: "4F3C2A10-AAAA-BBBB-CCCC-1234567890AB".replace(/[^A-Za-z0-9-]/g, ""), source: "peloton", activity: "run", date: today, minutes: 31 });
check("normalize: Apple Health workout key is healthkit:<uuid>", hk.ok && hk.workout.dedupeKey.startsWith("healthkit:"));
check("the same run from another provider (±2 min) is a duplicate, not stored", (await sandbox.importWorkout(env, idOf("Alex Rider"), hk.workout)).status === "duplicate" && rows(idOf("Alex Rider")).length === 3);
const other = sandbox.normalizeImport({ provider: "strava", externalId: "123456789", source: "peloton", activity: "run", date: today, minutes: 55 });
check("a genuinely different run from another provider is stored", (await sandbox.importWorkout(env, idOf("Alex Rider"), other.workout)).status === "imported" && rows(idOf("Alex Rider")).length === 4);
check("normalize refuses future dates, bad minutes and unknown sources",
  !sandbox.normalizeImport({ provider: "manual", externalId: "abcdef", source: "echelon", activity: "ride", date: "2999-01-01", minutes: 10 }).ok &&
  !sandbox.normalizeImport({ provider: "manual", externalId: "abcdef", source: "echelon", activity: "ride", date: today, minutes: 0 }).ok &&
  !sandbox.normalizeImport({ provider: "manual", externalId: "abcdef", source: "nope", activity: "ride", date: today, minutes: 10 }).ok);
check("an invalid quick log is refused with a message (400)", (await form("/connected", { ...ride, nonce: "nonce-bad-0001", minutes: "0" }, alex)).status === 400);

// Isolation and guards.
api = await (await send("/api/connected", { headers: { Cookie: blair } })).json();
check("members never see each other's workouts or flags", api.recent.length === 0 && api.sources.every(s => s.enabled === false));
check("a cross-site form post is refused (403)", (await form("/connected", { ...ride, nonce: "nonce-csrf-0001" }, alex, { Origin: "https://evil.example" })).status === 403 && rows(idOf("Alex Rider")).length === 4);
check("a control-room preview cannot write (403)", (await form("/connected", { ...ride, nonce: "nonce-prev-0001" }, owner, { Referer: origin + "/control/preview/rpe" })).status === 403);
check("the JSON import needs JSON from the same origin", (await send("/api/connected/import", { method: "POST", headers: { Cookie: alex, Origin: origin, "Content-Type": "text/plain" }, body: "{}" })).status === 403);
check("the JSON path cannot claim to be Strava or Apple Health", (await (await fakeImport(alex, { provider: "strava", externalId: "999999999", source: "peloton", activity: "run", date: today, minutes: 70 })).json()).status === "imported" &&
  database.prepare("SELECT provider FROM imported_workouts WHERE external_id = '999999999'").get().provider === "manual");

// Strava webhook: off until configured, then strict.
check("Strava webhook is off until configured (503)", (await send("/api/strava/webhook?hub.mode=subscribe&hub.verify_token=x&hub.challenge=abc")).status === 503 &&
  (await send("/api/strava/webhook", { method: "POST", body: "{}" })).status === 503);
const strava = { ...env, STRAVA_CLIENT_ID: "1", STRAVA_VERIFY_TOKEN: "verify-me", STRAVA_SUBSCRIPTION_ID: "4242" };
const challenge = await send("/api/strava/webhook?hub.mode=subscribe&hub.verify_token=verify-me&hub.challenge=c7f0", {}, strava);
check("configured: Strava's subscription challenge is answered", challenge.status === 200 && (await challenge.json())["hub.challenge"] === "c7f0");
check("configured: a wrong verify token is refused (403)", (await send("/api/strava/webhook?hub.mode=subscribe&hub.verify_token=nope&hub.challenge=c7f0", {}, strava)).status === 403);
const event = { object_type: "activity", object_id: 987654321, aspect_type: "create", owner_id: 13579, subscription_id: 4242, event_time: 1766000000 };
const post = e => send("/api/strava/webhook", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(e) }, strava);
check("configured: an event for another subscription is refused (403)", (await post({ ...event, subscription_id: 1 })).status === 403);
check("configured: an activity event is recorded once", (await post(event)).status === 200 && (await post(event)).status === 200 &&
  database.prepare("SELECT COUNT(*) AS n FROM strava_webhook_events").get().n === 1);
check("Phase 1: page shows Strava as ready only when configured", (await (await send("/connected", { headers: { Cookie: alex } }, strava)).text()).includes("Connect your Strava account") === false &&
  (await (await send("/api/connected", { headers: { Cookie: alex } }, strava)).json()).sources[0].methods[1].status === "ready");

if (failed) { console.log(`${failed} check(s) failed`); process.exit(1); }
console.log("PASS connected equipment: all checks");

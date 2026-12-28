// Tracker hub (2026-12-21): dedupe key, source priority, GPX/TCX/CSV parsing,
// the phone health adapter, imports, the AI/readiness isolation guard and
// Strava OAuth, webhook, expiry and revocation against the built Worker.
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFile, readdir } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHealthHub } from "../production-source/src/integrations/healthHub.ts";
import { parseWorkoutFile } from "../production-source/src/integrations/fileImport.ts";
import { DEFAULT_PRIORITY, dedupeKey, durationBucket, normalizePriority, normalizeSport, normalizeWorkout, resolveWorkouts, sameSession,
  workoutsForModel } from "../production-source/src/integrations/trackerCore.ts";

const SOURCE = new URL("../production-source/", import.meta.url);
const NOW = new Date("2026-12-21T20:00:00Z");
const make = (source, externalId, fields = {}) => {
  const checked = normalizeWorkout({ externalId, sport: "run", startedAt: "2026-12-20T15:02:00Z", durationS: 1800, ...fields }, source, "m-1", NOW);
  assert.ok(checked.ok, checked.error);
  return checked.workout;
};
const at = (minute, second = 0) => new Date(Date.UTC(2026, 11, 20, 15, minute, second)).toISOString();

// ---- dedupe key ----
test("dedupe key: deterministic, and changes with athlete, sport, start bucket and duration bucket", () => {
  const base = { athleteId: "m-1", sport: "run", startedAt: at(2), date: "2026-12-20", durationS: 1800 };
  assert.equal(dedupeKey(base), dedupeKey({ ...base }));
  assert.equal(dedupeKey(base), dedupeKey({ ...base, startedAt: at(4, 59), durationS: 2099 }), "same 5-minute start and duration buckets");
  for (const change of [{ athleteId: "m-2" }, { sport: "ride" }, { startedAt: at(5) }, { durationS: 2100 }])
    assert.notEqual(dedupeKey(base), dedupeKey({ ...base, ...change }), JSON.stringify(change));
});
test("duration buckets: 5 minutes up to 50 minutes, then 10%", () => {
  assert.deepEqual([60, 299, 300, 2999, 3000, 3299, 3301].map(durationBucket), [0, 0, 1, 9, 10, 10, 11]);
  let last = 0;
  for (let s = 60; s <= 86400; s += 30) { const b = durationBucket(s); assert.ok(b - last <= 1 && b >= last); last = b; }
});
test("equal keys always match, and a bucket edge never splits one session in two", () => {
  const watch = make("apple_health", "a", { startedAt: at(4, 50), durationS: 2090 }), strava = make("strava", "1", { startedAt: at(5, 10), durationS: 2110 });
  assert.notEqual(watch.dedupe_key, strava.dedupe_key, "the edge really does split the keys");
  assert.ok(sameSession(watch, strava));
  assert.equal(resolveWorkouts([watch, strava]).length, 1);
  for (let i = 0; i < 500; i++) {
    const a = make("apple_health", "a", { startedAt: at(i % 60, i % 59), durationS: 60 + i * 37 }), b = make("file_import", "f-1-0", { startedAt: at((i * 7) % 60), durationS: 60 + (i * 53) % 18000 });
    if (a.dedupe_key === b.dedupe_key) assert.ok(sameSession(a, b));
    assert.equal(sameSession(a, b), sameSession(b, a));
  }
});
test("sport names from every source land on one vocabulary", () => {
  for (const [raw, sport] of [["Biking", "ride"], ["VirtualRide", "ride"], ["bikingStationary", "ride"], ["runningTreadmill", "run"], ["TrailRun", "run"], ["Stride treadmill", "run"], ["Hiking", "walk"],
    ["rowingMachine", "row"], ["Rowing", "row"], ["traditionalStrengthTraining", "strength"], ["WeightTraining", "strength"], ["crunch", "strength"], ["highIntensityIntervalTraining", "hiit"], ["swimmingPool", "swim"], ["", "other"], ["curling", "other"]])
    assert.equal(normalizeSport(raw), sport, raw);
});

// ---- priority ----
test("priority: typed or imported entries win, then the phone, then Strava; one entry per session", () => {
  const all = [make("strava", "1", { distanceM: 5100 }), make("health_connect", "h", { distanceM: 5050 }), make("apple_health", "a", { distanceM: 5000 }), make("file_import", "f-1-0", { distanceM: 4990 })];
  const [only, ...rest] = resolveWorkouts(all);
  assert.equal(rest.length, 0);
  assert.equal(only.workout.source, "file_import");
  assert.deepEqual([...only.sources].sort(), ["apple_health", "file_import", "health_connect", "strava"]);
});
test("priority: each athlete's order decides, whatever order the rows arrive in", () => {
  const rows = [make("apple_health", "a", { calories: 300 }), make("strava", "1", { calories: null }), make("file_import", "f-1-0")];
  for (const order of [rows, [...rows].reverse()]) {
    const [r] = resolveWorkouts(order, ["strava"]);
    assert.equal(r.workout.source, "strava");
    assert.equal(r.workout.calories, null, "a missing number is not borrowed from another source");
  }
});
test("priority: junk is ignored and missing sources are filled in", () => {
  assert.deepEqual(normalizePriority(["strava", "garmin", "strava"]), ["strava", "manual", "file_import", "apple_health", "health_connect"]);
  assert.deepEqual(normalizePriority(null), DEFAULT_PRIORITY);
});
test("genuinely separate sessions are never merged", () => {
  assert.equal(resolveWorkouts([make("manual", "aaaaaa"), make("manual", "bbbbbb")]).length, 2, "two typed entries");
  assert.equal(resolveWorkouts([make("apple_health", "a", { originApp: "Watch" }), make("apple_health", "b", { originApp: "Watch", startedAt: at(5) })]).length, 2, "one app, two records");
  assert.equal(resolveWorkouts([make("apple_health", "a", { originApp: "Watch" }), make("apple_health", "b", { originApp: "Peloton" })]).length, 1, "two apps, one session");
  // One day-only entry can absorb one of two runs that day, not both.
  const typed = make("manual", "aaaaaa", { startedAt: null, date: "2026-12-20" });
  assert.equal(resolveWorkouts([typed, make("apple_health", "a", { originApp: "Watch" }), make("apple_health", "b", { originApp: "Peloton", startedAt: "2026-12-20T22:00:00Z" })]).length, 2);
});

// ---- isolation from any model ----
test("Strava is always restricted and always expires within 7 days, whatever the caller says", () => {
  const row = make("strava", "1", { is_ai_restricted: 0, retention_expires_at: null });
  assert.equal(row.is_ai_restricted, 1);
  const kept = Date.parse(row.retention_expires_at) - NOW.getTime();
  assert.ok(kept > 0 && kept <= 7 * 86400000);
  assert.equal(make("apple_health", "a").retention_expires_at, null);
});
test("model input: no Strava value or trace, even when Strava is first in the athlete's list", () => {
  const rows = [make("strava", "1", { distanceM: 7777 }), make("apple_health", "a", { distanceM: 5000 }), make("strava", "2", { startedAt: "2026-12-19T10:00:00Z", distanceM: 8888 })];
  const text = JSON.stringify(workoutsForModel(rows, ["strava"]));
  assert.deepEqual(JSON.parse(text), [{ sport: "run", date: "2026-12-20", durationS: 1800, distanceM: 5000, calories: null, avgHr: null }]);
  assert.doesNotMatch(text, /strava|7777|8888/i);
  assert.deepEqual(workoutsForModel([{ ...make("apple_health", "a"), is_ai_restricted: 1 }]), [], "the flag alone is enough");
});
test("coach, trainer and readiness code never touches tracker storage directly", async () => {
  const files = [...["trainer.mjs", "index.mjs", "membership.mjs"].map(f => "worker/" + f), ...(await readdir(new URL("readiness/", SOURCE))).map(f => "readiness/" + f),
    ...(await readdir(new URL("web/", SOURCE))).filter(f => f.endsWith(".js")).map(f => "web/" + f)];
  for (const file of files) {
    const text = (await readFile(new URL(file, SOURCE), "utf8")).replace("DELETE FROM external_workouts WHERE user_id = ?", "");
    assert.doesNotMatch(text, /external_workouts|loadWorkouts|resolveWorkouts/, file + " must use modelWorkouts()");
  }
});

// ---- files ----
const buffer = text => new TextEncoder().encode(text).buffer;
const parse = (name, text) => parseWorkoutFile(name, buffer(text));
const GPX = `<?xml version="1.0"?><gpx creator="Garmin Connect" xmlns:ns3="x"><trk><name>Secret &amp; private</name><type>running</type><trkseg>
<trkpt lat="43.1000" lon="-77.6000"><time>2026-12-20T15:00:00Z</time><extensions><ns3:TrackPointExtension><ns3:hr>120</ns3:hr></ns3:TrackPointExtension></extensions></trkpt>
<trkpt lat="43.1100" lon="-77.6000"><time>2026-12-20T15:10:00.000Z</time><extensions><ns3:TrackPointExtension><ns3:hr>160</ns3:hr></ns3:TrackPointExtension></extensions></trkpt></trkseg></trk></gpx>`;
const TCX = `<TrainingCenterDatabase><Activities><Activity Sport="Biking"><Id>2026-12-20T15:00:00Z</Id>
<Lap StartTime="2026-12-20T15:00:00Z"><TotalTimeSeconds>600</TotalTimeSeconds><DistanceMeters>5000</DistanceMeters><Calories>100</Calories><AverageHeartRateBpm><Value>120</Value></AverageHeartRateBpm><MaximumHeartRateBpm><Value>150</Value></MaximumHeartRateBpm>
<Track><Trackpoint><DistanceMeters>99999</DistanceMeters></Trackpoint></Track></Lap>
<Lap StartTime="2026-12-20T15:10:00Z"><TotalTimeSeconds>1800</TotalTimeSeconds><DistanceMeters>15000</DistanceMeters><Calories>300</Calories><AverageHeartRateBpm><Value>160</Value></AverageHeartRateBpm></Lap>
<Creator><Name>Edge 540</Name></Creator></Activity></Activities></TrainingCenterDatabase>`;
test("GPX: time, distance, heart rate and type, and no title", async () => {
  const r = await parse("run.gpx", GPX), [w] = r.workouts;
  assert.equal(r.format, "gpx");
  assert.deepEqual([w.sport, w.startedAt, w.durationS, w.avgHr, w.maxHr, w.originApp], ["running", "2026-12-20T15:00:00.000Z", 600, 140, 160, "Garmin Connect"]);
  assert.ok(Math.abs(w.distanceM - 1112) < 3, String(w.distanceM));
  assert.doesNotMatch(JSON.stringify(r), /Secret/);
});
test("TCX: laps add up, track points don't, heart rate is time-weighted", async () => {
  const [w] = (await parse("ride.tcx", TCX)).workouts;
  assert.deepEqual([w.sport, w.durationS, w.distanceM, w.calories, w.avgHr, w.maxHr, w.originApp], ["Biking", 2400, 20000, 400, 150, 150, "Edge 540"]);
});
test("CSV: units, clock times, quotes, separators, day-only dates and bad rows", async () => {
  const r = await parse("log.csv", '\uFEFFDate,Activity Type,Minutes,Distance (mi),Avg HR\r\n2026-12-20,"Run, easy",30,3.1,140\r\n12/19/2026 6:30 PM,Ride,45,,\r\n21/12/2026,Run,30,,\r\n2026-12-18,Run,,,\r\n');
  assert.equal(r.workouts.length, 2);
  assert.deepEqual([r.workouts[0].date, r.workouts[0].startedAt, r.workouts[0].durationS, r.workouts[0].distanceM, r.workouts[0].avgHr], ["2026-12-20", null, 1800, 4989, 140]);
  assert.equal(r.workouts[1].startedAt, new Date(2026, 11, 19, 18, 30).toISOString());
  assert.match(r.skipped.join(" "), /Row 4: date.*Row 5/);
  assert.equal((await parse("log.csv", "date;duration\n2026-12-20T10:00:00Z;1:02:03\n")).workouts[0].durationS, 3723);
  const vague = await parse("log.csv", "date,duration,distance\n2026-12-20,30,5\n2026-12-20,30:00,5\n");
  assert.equal(vague.workouts.length, 1);
  assert.equal(vague.workouts[0].distanceM, null);
  assert.match(vague.skipped.join(" "), /no unit/);
  const bulk = (await parse("activities.csv", 'Activity ID,Activity Date,Activity Type,Elapsed Time\n1,"Dec 20, 2026, 3:00:00 PM",Run,1800\n')).workouts[0];
  assert.deepEqual([bulk.startedAt, bulk.durationS], ["2026-12-20T15:00:00.000Z", 1800]);
});
test("files that can't be read say why", async () => {
  const error = async (name, data) => { const r = await parseWorkoutFile(name, data); assert.equal(r.ok, false); return r.error; };
  const fit = new Uint8Array([14, 32, 0, 0, 0, 0, 0, 0, 46, 70, 73, 84, 0, 0]).buffer;
  assert.match(await error("a.fit", fit), /TCX or GPX/);
  assert.match(await error("renamed.gpx", fit), /FIT files/);
  assert.match(await error("a.gpx.gz", new Uint8Array([0x1f, 0x8b, 0, 0]).buffer), /Unzip/);
  assert.match(await error("a.csv", new ArrayBuffer(0)), /empty/);
  assert.match(await error("a.gpx", buffer("<html>sign in</html>")), /doesn’t look like/);
  assert.match(await error("a.gpx", buffer("<gpx><trk><trkseg><trkpt lat='1' lon='1'></trkpt></trkseg></trk></gpx>")), /planned route/);
  assert.match(await error("a.csv", buffer("foo,bar\n1,2\n")), /Date column/);
});
test("the same file gives the same ids; the same session from two files counts once", async () => {
  const [a, b] = [await parse("one.gpx", GPX), await parse("two.gpx", GPX)];
  assert.equal(a.workouts[0].externalId, b.workouts[0].externalId);
  const tcx = (await parse("x.tcx", TCX.replace("Biking", "Running").replace(">1800<", ">0<"))).workouts[0];
  const rows = [a.workouts[0], tcx].map(w => normalizeWorkout(w, "file_import", "m-1", NOW).workout);
  assert.equal(resolveWorkouts(rows).length, 1);
});

// ---- phone health adapter ----
const phone = (platform, health) => ({ Capacitor: { isNativePlatform: () => true, getPlatform: () => platform, Plugins: health ? { Health: health } : {} } });
const day = n => new Date(Date.now() - n * 86400000).toISOString();
const healthPlugin = (overrides = {}) => ({
  isAvailable: async () => ({ available: true }), requestAuthorization: async () => ({ readAuthorized: ["workouts"] }),
  queryAggregated: async () => ({ samples: [{ values: { average: 141.6, max: 170.2 } }] }), queryWorkouts: async () => ({ workouts: [] }), ...overrides
});
test("adapter: a browser or an app without the plugin is a quiet no", async () => {
  for (const [host, reason] of [[{}, "web"], [phone("ios"), "update_app"], [phone("android", healthPlugin({ isAvailable: async () => { throw new Error("x"); } })), "unavailable"]]) {
    const hub = createHealthHub(host);
    assert.equal((await hub.isAvailable()).reason, reason);
    assert.deepEqual(await hub.requestPermissions(), { granted: false });
    assert.deepEqual(await hub.syncWorkouts(), { workouts: [], skippedOwn: 0 });
    assert.equal((await hub.openSettings()).opened, false);
    assert.equal(await hub.showRationale(), false);
  }
});
test("adapter: reads only, pages through, adds heart rate and leaves out CGA's own workouts", async () => {
  const asked = [], pages = [];
  const w = (platformId, sourceId) => ({ platformId, sourceId, sourceName: sourceId, workoutType: "cycling", duration: 1800, startDate: day(2), endDate: day(1.98), totalEnergyBurned: 300 });
  const hub = createHealthHub(phone("ios", healthPlugin({
    requestAuthorization: async o => { asked.push(o); return {}; },
    queryWorkouts: async o => { pages.push(o.anchor); return o.anchor ? { workouts: [w("C", "com.onepeloton"), w("A", "com.apple.health")] } : { workouts: [w("A", "com.apple.health"), w("B", "fit.cgaathletics.app")], anchor: "next" }; }
  })));
  assert.deepEqual(await hub.requestPermissions(), { granted: true });
  assert.deepEqual(asked[0], { read: ["workouts", "calories", "distance", "heartRate"], write: [] });
  const { workouts, skippedOwn } = await hub.syncWorkouts();
  assert.deepEqual(pages, [undefined, "next"]);
  assert.equal(skippedOwn, 1, "a workout CGA saved to Apple Health must not come back as a second session");
  assert.deepEqual(workouts.map(x => x.externalId), ["A", "C"]);
  assert.deepEqual([workouts[0].avgHr, workouts[0].maxHr, workouts[0].calories], [142, 170, 300]);
});
test("adapter: Health Connect refusal, settings and rationale", async () => {
  const opened = [];
  const hub = createHealthHub(phone("android", healthPlugin({ requestAuthorization: async () => ({ readAuthorized: [] }),
    openHealthConnectSettings: async () => { opened.push("settings"); }, showPrivacyPolicy: async () => { opened.push("why"); } })));
  assert.equal((await hub.isAvailable()).source, "health_connect");
  assert.deepEqual(await hub.requestPermissions(), { granted: false });
  assert.equal((await hub.openSettings()).opened, true);
  assert.equal(await hub.showRationale(), true);
  assert.deepEqual(opened, ["settings", "why"]);
});

// ---- the built Worker ----
const bundle = await readFile(new URL("dist/server/index.js", SOURCE));
const origin = "https://app.example";
const STRAVA = { STRAVA_CLIENT_ID: "77", STRAVA_CLIENT_SECRET: "client-secret", STRAVA_VERIFY_TOKEN: "verify-me", STRAVA_SUBSCRIPTION_ID: "4242" };
const moduleDir = await mkdtemp(join(tmpdir(), "tracker-hub-"));
let copies = 0, realFetch = globalThis.fetch;
// A fresh Worker isolate each time, since "schema ready" is remembered per isolate.
async function start({ secrets = {}, before = () => {}, batch = true } = {}) {
  const file = join(moduleDir, `worker-${++copies}.mjs`);
  await writeFile(file, bundle);
  const { default: worker } = await import(pathToFileURL(file));
  const db = new DatabaseSync(":memory:");
  db.exec(await readFile(new URL("drizzle/0000_training_logs.sql", SOURCE), "utf8"));
  before(db);
  const counter = { queries: 0 }, waiting = [];
  const env = { APP_PIN: "owner-pin", SESSION_SECRET: "tracker-secret", ...secrets, DB: { prepare(sql) {
    const st = db.prepare(sql), on = (...v) => ({ __sql: sql, __values: v,
      first: async () => { counter.queries++; return st.get(...v) ?? null; }, run: async () => { counter.queries++; return st.run(...v); }, all: async () => { counter.queries++; return { results: st.all(...v) }; } });
    return { ...on(), bind: on };
  } } };
  if (batch) env.DB.batch = async statements => {
    db.exec("BEGIN");
    try { for (const s of statements) db.prepare(s.__sql).run(...s.__values); db.exec("COMMIT"); }
    catch (error) { db.exec("ROLLBACK"); throw error; }
  };
  const send = async (path, options = {}) => {
    const response = await worker.fetch(new Request(origin + path, { redirect: "manual", ...options }), env, { waitUntil: p => waiting.push(p) });
    await Promise.all(waiting.splice(0));
    return response;
  };
  const cookieOf = r => r.headers.getSetCookie().map(v => v.split(";")[0]).join("; ");
  const form = (path, fields, Cookie, headers = {}) => send(path, { method: "POST", headers: { Cookie, Origin: origin, "Content-Type": "application/x-www-form-urlencoded", ...headers }, body: new URLSearchParams(fields) });
  const owner = cookieOf(await form("/signin", { pin: "owner-pin" }, ""));
  const member = async name => {
    const page = await (await form("/members", { action: "create", adult: "1", name, program: "rpe", all: "1" }, owner)).text();
    const cookie = cookieOf(await form("/signin", { pin: page.match(/<strong>(\d{6})<\/strong>/)[1] }, ""));
    return { cookie, id: db.prepare("SELECT user_id FROM accounts WHERE display_name = ?").get(name).user_id };
  };
  const post = (path, body, cookie, headers = {}) => send(path, { method: "POST", headers: { Cookie: cookie, Origin: origin, "Content-Type": "application/json", ...headers }, body: JSON.stringify(body) });
  const state = async cookie => (await send("/api/connected", { headers: { Cookie: cookie } })).json();
  return { worker, db, env, send, form, member, post, state, counter, owner };
}
beforeEach(() => { globalThis.fetch = async target => { throw new Error("unexpected network call: " + target); }; });
const hoursAgo = h => new Date(Date.now() - h * 3600000).toISOString();
const input = (externalId, fields = {}) => ({ externalId, sport: "run", startedAt: hoursAgo(5), durationS: 1800, ...fields });

test("import: preview saves nothing, commit is idempotent, sessions count once and priority can be changed", async () => {
  const app = await start(), alex = await app.member("Alex"), blair = await app.member("Blair");
  const count = () => app.db.prepare("SELECT COUNT(*) AS n FROM external_workouts").get().n;
  const send = (source, mode, workouts, who = alex) => app.post("/api/integrations/import", { source, mode, workouts }, who.cookie).then(r => r.json());
  await app.state(alex.cookie);
  assert.equal((await send("apple_health", "preview", [input("HK-1")])).new, 1);
  assert.equal(count(), 0);
  assert.equal((await send("apple_health", "commit", [input("HK-1", { distanceM: 5000 })])).new, 1);
  assert.equal((await send("apple_health", "commit", [input("HK-1", { distanceM: 5010 })])).updated, 1);
  assert.equal(count(), 1);
  assert.equal(app.db.prepare("SELECT distance_m FROM external_workouts").get().distance_m, 5010);
  const file = await send("file_import", "commit", [input("f-ab-0", { distanceM: 4900 }), input("f-ab-1", { durationS: 5 })]);
  assert.deepEqual([file.matched, file.rejected], [1, 1]);
  let s = await app.state(alex.cookie);
  assert.deepEqual([s.recent.length, s.recent[0].provider, s.recent[0].distance_m], [1, "file_import", 4900]);
  await app.form("/connected", { action: "priority", source: "apple_health", direction: "up" }, alex.cookie);
  s = await app.state(alex.cookie);
  assert.deepEqual(s.trackers.map(t => t.source), ["manual", "apple_health", "file_import", "health_connect", "strava"]);
  assert.deepEqual([s.recent.length, s.recent[0].provider], [1, "apple_health"]);
  assert.equal((await app.state(blair.cookie)).recent.length, 0, "another member sees nothing");
  assert.deepEqual((await app.state(blair.cookie)).trackers.map(t => t.source), DEFAULT_PRIORITY);
  await app.form("/connected", { action: "disconnect", source: "apple_health" }, alex.cookie);
  assert.equal((await app.state(alex.cookie)).recent[0].provider, "file_import");
});
test("import: refuses strangers, other sites, previews, Strava claims and bad shapes", async () => {
  const app = await start(), alex = await app.member("Alex");
  const good = { source: "file_import", mode: "commit", workouts: [input("f-ab-0")] };
  const code = async (body, cookie = alex.cookie, headers = {}) => (await app.post("/api/integrations/import", body, cookie, headers)).status;
  assert.equal(await code(good, ""), 401);
  assert.equal(await code(good, alex.cookie, { Origin: "https://evil.example" }), 403);
  assert.equal(await code(good, alex.cookie, { Authorization: "Bearer wrong" }), 401, "a bad Bearer never falls back to the cookie");
  assert.equal(await code(good, alex.cookie, { Authorization: "Basic abc" }), 401);
  assert.equal(await code(good, app.owner, { Referer: origin + "/control/preview/rpe" }), 403);
  assert.equal(await code({ ...good, source: "strava" }), 400);
  assert.equal(await code({ ...good, workouts: Array(51).fill(input("x")) }), 400);
  assert.equal(await code(null), 400);
  const bearer = alex.cookie.match(/triphasic_session=([^;]+)/)[1];
  assert.equal(await code(good, "", { Authorization: "Bearer " + bearer, Origin: "capacitor://localhost" }), 200, "the native app's Bearer session works");
});
test("page: five trackers with status, file import, and nothing claimed that isn't live", async () => {
  const app = await start(), alex = await app.member("Alex");
  const page = await (await app.send("/connected", { headers: { Cookie: alex.cookie } })).text();
  for (const text of ["Connected trackers &amp; priority", "Apple Health", "Health Connect", "Strava", "File import", "Quick log", "Not available yet", 'src="/integrations/trackersPage.js"']) assert.ok(page.includes(text), text);
  assert.doesNotMatch(page, /Connect with Strava|undefined|\[object/);
  for (const name of ["healthHub", "fileImport", "trackersPage"]) {
    const r = await app.send(`/integrations/${name}.js`);
    assert.equal(r.status, 200);
    assert.match(r.headers.get("Content-Type"), /javascript/);
    assert.doesNotMatch(await r.text(), /\.ts"|interface /);
  }
});
test("upgrade: Phase 1 quick logs carry over once, and a cold request stays under D1's 50-query limit", async () => {
  const today = new Date().toISOString().slice(0, 10);
  const app = await start({ before: db => {
    db.exec(`CREATE TABLE imported_workouts (user_id TEXT NOT NULL, dedupe_key TEXT NOT NULL, provider TEXT NOT NULL, source TEXT NOT NULL, external_id TEXT NOT NULL, activity TEXT NOT NULL,
      workout_date TEXT NOT NULL, started_at TEXT, duration_s INTEGER NOT NULL, distance_m REAL, calories INTEGER, imported_at TEXT NOT NULL, PRIMARY KEY (user_id, dedupe_key))`);
    db.prepare("INSERT INTO imported_workouts VALUES ('jason','manual:nonce-1','manual','echelon','nonce-1','ride',?,NULL,2700,20117,520,?)").run(today, new Date().toISOString());
  } });
  app.counter.queries = 0;
  const s = await app.state(app.owner);
  assert.ok(app.counter.queries < 45, `first request used ${app.counter.queries} queries`);
  assert.deepEqual([s.recent.length, s.recent[0].source, s.recent[0].distance_m], [1, "echelon", 20117]);
  app.counter.queries = 0;
  await app.state(app.owner);
  assert.ok(app.counter.queries <= 8, `later requests used ${app.counter.queries}`);
});

// ---- Strava ----
// A stand-in for Strava that records calls and answers from `strava`.
function fakeStrava(strava) {
  const calls = [];
  globalThis.fetch = async (target, options = {}) => {
    const url = new URL(target), headers = new Headers(options.headers), body = options.body ? Object.fromEntries(new URLSearchParams(options.body)) : {};
    calls.push({ path: url.pathname, auth: headers.get("Authorization"), body });
    if (url.pathname === "/oauth/token") return strava.token ? strava.token(body) : Response.json({ access_token: "access-1", refresh_token: "refresh-1", expires_at: Math.floor(Date.now() / 1000) + 21600, athlete: { id: strava.athlete ?? 13579 }, scope: strava.scope ?? "read activity:read" });
    if (url.pathname === "/oauth/revoke") return new Response(null, { status: strava.revoke ?? 200 });
    if (url.pathname === "/api/v3/athlete") return strava.revoked ? new Response("{}", { status: 401 }) : Response.json({ id: 13579 });
    const activity = strava.activities?.[url.pathname.split("/").pop()];
    return strava.revoked ? new Response("{}", { status: 401 }) : activity ? Response.json(activity) : new Response("{}", { status: 404 });
  };
  return calls;
}
const connect = async (app, who) => {
  const go = await app.send("/api/integrations/strava/auth", { headers: { Cookie: who.cookie } });
  const target = new URL(go.headers.get("Location"));
  const state = target.searchParams.get("state");
  const back = await app.send(`/api/integrations/strava/callback?code=abc&scope=read,activity:read&state=${encodeURIComponent(state)}`, { headers: { Cookie: who.cookie } });
  return { target, state, done: new URL(back.headers.get("Location")).searchParams.get("done") };
};
const event = (fields = {}) => ({ object_type: "activity", object_id: 555, aspect_type: "create", owner_id: 13579, subscription_id: 4242, event_time: 1766000000, ...fields });
const hook = (app, body, path = "/api/integrations/strava/webhook") => app.send(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const activity = (fields = {}) => ({ id: 555, athlete: { id: 13579 }, name: "Private title", sport_type: "Run", start_date: hoursAgo(5), start_date_local: hoursAgo(5), moving_time: 1800, elapsed_time: 1900, distance: 5001.2, average_heartrate: 150.4, ...fields });
const stored = app => app.db.prepare("SELECT * FROM external_workouts WHERE source = 'strava'").all();
const link = app => app.db.prepare("SELECT * FROM tracker_connections WHERE source = 'strava'").get();

test("Strava: everything is off without all four secrets; the challenge needs only the verify token", async () => {
  const app = await start({ secrets: { ...STRAVA, STRAVA_CLIENT_SECRET: "" } }), alex = await app.member("Alex");
  for (const path of ["auth", "callback"]) assert.equal((await app.send("/api/integrations/strava/" + path, { headers: { Cookie: alex.cookie } })).status, 503);
  assert.equal((await hook(app, event())).status, 503);
  // Strava calls this before a subscription id exists.
  const early = await start({ secrets: { STRAVA_VERIFY_TOKEN: "verify-me" } });
  const ask = token => early.send(`/api/integrations/strava/webhook?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=c7f0`);
  assert.deepEqual(await (await ask("verify-me")).json(), { "hub.challenge": "c7f0" });
  assert.equal((await ask("nope")).status, 403);
});
test("Strava OAuth: tied to the member who started, tokens encrypted, one member per athlete", async () => {
  const app = await start({ secrets: STRAVA }), alex = await app.member("Alex"), blair = await app.member("Blair");
  fakeStrava({});
  assert.match((await app.send("/api/integrations/strava/auth")).headers.get("Location"), /\/signin$/);
  const { target, state, done } = await connect(app, alex);
  assert.equal(done, "strava-connected");
  assert.deepEqual([target.origin + target.pathname, target.searchParams.get("scope"), target.searchParams.get("redirect_uri")], ["https://www.strava.com/oauth/authorize", "activity:read", origin + "/api/integrations/strava/callback"]);
  const row = link(app);
  assert.equal(row.user_id, alex.id);
  assert.doesNotMatch(JSON.stringify(row), /access-1|refresh-1/, "no token in the clear");
  const callback = async (who, s) => new URL((await app.send(`/api/integrations/strava/callback?code=abc&state=${encodeURIComponent(s)}`, { headers: { Cookie: who.cookie } })).headers.get("Location")).searchParams.get("done");
  assert.equal(await callback(blair, state), "strava-expired", "someone else's link is refused");
  assert.equal(await callback(alex, state.slice(0, -3) + "abc"), "strava-expired", "a forged link is refused");
  assert.equal((await connect(app, blair)).done, "strava-taken");
  assert.equal(link(app).user_id, alex.id);
  const bearer = await app.send("/api/integrations/strava/auth", { headers: { Authorization: "Bearer " + alex.cookie.match(/triphasic_session=([^;]+)/)[1] } });
  assert.match((await bearer.json()).url, /^https:\/\/www\.strava\.com\/oauth\/authorize/);
});
test("Strava OAuth: without activity permission nothing is kept", async () => {
  const app = await start({ secrets: STRAVA }), alex = await app.member("Alex");
  const calls = fakeStrava({ scope: "read" });
  assert.equal((await connect(app, alex)).done, "strava-scope");
  assert.equal(link(app), undefined);
  assert.equal(calls.at(-1).path, "/oauth/revoke");
});
test("Strava webhook: stores only what Strava itself confirms, once, restricted and expiring", async () => {
  const app = await start({ secrets: STRAVA }), alex = await app.member("Alex");
  const strava = { activities: { 555: activity() } }, calls = fakeStrava(strava);
  await connect(app, alex);
  assert.equal((await hook(app, event({ subscription_id: 1 }))).status, 403);
  assert.equal(stored(app).length, 0);
  assert.equal((await hook(app, event())).status, 200);
  const fetched = calls.filter(c => c.path.endsWith("/activities/555"));
  assert.equal(fetched.length, 1);
  assert.equal(fetched[0].auth, "Bearer access-1");
  assert.equal((await hook(app, event())).status, 200, "Strava resends");
  assert.equal(calls.filter(c => c.path.endsWith("/activities/555")).length, 1, "a repeat does no work");
  const [row] = stored(app);
  assert.deepEqual([row.user_id, row.is_ai_restricted, row.distance_m, row.avg_hr], [alex.id, 1, 5001, 150]);
  assert.ok(Date.parse(row.retention_expires_at) - Date.now() <= 7 * 86400000);
  assert.doesNotMatch(JSON.stringify(row), /Private title/);
  strava.activities[555] = activity({ distance: 6000 });
  await hook(app, event({ aspect_type: "update", event_time: 1766000100 }));
  strava.activities[555] = activity({ distance: 7000 });
  await hook(app, event({ aspect_type: "update", event_time: 1766000200 }));
  assert.deepEqual(stored(app).map(r => r.distance_m), [7000], "a second edit is not mistaken for a repeat");
});
test("Strava webhook: forged events can't delete data, disconnect a member or plant a workout", async () => {
  const app = await start({ secrets: STRAVA }), alex = await app.member("Alex");
  const strava = { activities: { 555: activity(), 666: activity({ id: 666, athlete: { id: 999 } }) } };
  fakeStrava(strava);
  await connect(app, alex);
  await hook(app, event());
  await hook(app, event({ aspect_type: "delete", event_time: 2 }));
  assert.equal(stored(app).length, 1, "still on Strava, so still here");
  await hook(app, event({ object_type: "athlete", object_id: 13579, aspect_type: "update", updates: { authorized: "false" }, event_time: 3 }));
  assert.equal(link(app).status, "connected");
  await hook(app, event({ object_id: 666, event_time: 4 }));
  assert.equal(stored(app).length, 1, "someone else's activity");
  await hook(app, event({ owner_id: 999, event_time: 5 }));
  assert.equal(stored(app).length, 1, "an athlete who never connected");
  delete strava.activities[555];
  await app.worker.scheduled({}, app.env);
  assert.equal(stored(app).length, 0, "a real delete goes through on the hourly retry");
});
test("Strava: a real deauthorization deletes the data and the tokens", async () => {
  const app = await start({ secrets: STRAVA }), alex = await app.member("Alex");
  const strava = { activities: { 555: activity() } };
  fakeStrava(strava);
  await connect(app, alex);
  await hook(app, event());
  strava.revoked = true;
  await hook(app, event({ object_type: "athlete", object_id: 13579, aspect_type: "update", updates: { authorized: "false" }, event_time: 3 }));
  assert.equal(stored(app).length, 0);
  assert.deepEqual([link(app).status, link(app).refresh_token_enc, link(app).external_athlete_id], ["none", null, null]);
});
test("Strava: expired rows are hidden at once and deleted by the hourly job, even with Strava off", async () => {
  const app = await start({ secrets: STRAVA }), alex = await app.member("Alex");
  fakeStrava({ activities: { 555: activity() } });
  await connect(app, alex);
  await hook(app, event());
  await app.post("/api/integrations/import", { source: "apple_health", mode: "commit", workouts: [input("HK-1", { startedAt: hoursAgo(5) })] }, alex.cookie);
  await app.form("/connected", { action: "priority", source: "strava", direction: "up" }, alex.cookie);
  app.db.exec("UPDATE external_workouts SET retention_expires_at = '2026-01-01T00:00:00.000Z' WHERE source = 'strava'");
  const s = await app.state(alex.cookie);
  assert.deepEqual(s.recent.map(r => r.provider), ["apple_health"]);
  for (const key of Object.keys(STRAVA)) delete app.env[key];
  await app.worker.scheduled({}, app.env);
  assert.equal(stored(app).length, 0);
  assert.equal(app.db.prepare("SELECT COUNT(*) AS n FROM external_workouts").get().n, 1);
});
test("Strava revoke: data goes immediately; if Strava is down the hourly job finishes", async () => {
  const app = await start({ secrets: STRAVA }), alex = await app.member("Alex");
  const strava = { activities: { 555: activity() }, revoke: 503 }, calls = fakeStrava(strava);
  await connect(app, alex);
  await hook(app, event());
  assert.equal((await app.send("/api/integrations/strava/revoke", { headers: { Cookie: alex.cookie } })).status, 405);
  assert.equal((await app.post("/api/integrations/strava/revoke", {}, alex.cookie, { Origin: "https://evil.example" })).status, 403);
  assert.deepEqual(await (await app.post("/api/integrations/strava/revoke", {}, alex.cookie)).json(), { ok: true, dataDeleted: true, stravaConfirmed: false });
  assert.equal(stored(app).length, 0);
  assert.equal(link(app).status, "revoking");
  strava.revoke = 200;
  await app.worker.scheduled({}, app.env);
  assert.deepEqual([link(app).status, link(app).refresh_token_enc], ["none", null]);
  assert.equal(calls.at(-1).auth, "Basic " + btoa("77:client-secret"));
  assert.equal(calls.at(-1).body.token, "refresh-1");
});
test("Strava tokens: refreshed and rotated when old", async () => {
  const app = await start({ secrets: STRAVA }), alex = await app.member("Alex");
  let refreshes = 0;
  const calls = fakeStrava({ activities: { 555: activity() }, token: body => {
    const n = body.grant_type === "refresh_token" ? ++refreshes + 1 : 1;
    return Response.json({ access_token: "access-" + n, refresh_token: "refresh-" + n, expires_at: Math.floor(Date.now() / 1000) + (n === 1 ? -10 : 21600), athlete: { id: 13579 }, scope: "activity:read" });
  } });
  await connect(app, alex);
  await hook(app, event());
  assert.equal(calls.at(-1).auth, "Bearer access-2");
  await hook(app, event({ aspect_type: "update", event_time: 9 }));
  assert.equal(refreshes, 1);
});
test("the database itself refuses Strava rows without the restriction or an expiry", async () => {
  const app = await start(), alex = await app.member("Alex");
  await app.state(alex.cookie);
  const insert = (ai, expiry) => app.db.prepare(`INSERT INTO external_workouts (user_id, source, external_id, dedupe_key, sport, workout_date, duration_s, is_ai_restricted, retention_expires_at, imported_at, updated_at)
    VALUES ('x','strava','1','k','run','2026-12-20',600,?,?,'n','n')`).run(ai, expiry);
  assert.throws(() => insert(0, "2026-12-22T00:00:00Z"), /CHECK/);
  assert.throws(() => insert(1, null), /CHECK/);
});
test("deleting an app account removes every tracker record", async () => {
  const app = await start({ secrets: STRAVA });
  fakeStrava({ activities: { 555: activity() } });
  const app1 = (path, body, token) => app.send("/api/app/" + path, { method: "POST", headers: { "Content-Type": "application/json", Origin: "capacitor://localhost", ...(token ? { Authorization: "Bearer " + token } : {}) }, body: JSON.stringify(body) }).then(r => r.json());
  const eligible = await app1("age-eligibility", { eligible: true });
  const made = await app1("register", { name: "Casey", email: "casey@example.com", password: "long-password-1", ageEligibilityToken: eligible.token });
  assert.ok(made.token, JSON.stringify(made));
  const casey = { cookie: "triphasic_session=" + made.token };
  assert.equal((await connect(app, casey)).done, "strava-connected");
  await hook(app, event());
  assert.equal(stored(app).length, 1);
  assert.equal((await app1("delete", { password: "long-password-1" }, made.token)).deleted, true);
  for (const table of ["external_workouts", "tracker_connections", "tracker_webhook_events"]) assert.equal(app.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n, 0, table);
});
// ---- account deletion and Strava revocation failure handling (Issue #294) ----
const appCall = async (app, path, body, token) => {
  const response = await app.send("/api/app/" + path, { method: "POST", headers: { "Content-Type": "application/json", Origin: "capacitor://localhost", ...(token ? { Authorization: "Bearer " + token } : {}) }, body: JSON.stringify(body) });
  return { status: response.status, data: await response.json() };
};
async function registeredAppAccount(app, email, name = "Casey") {
  const eligible = await appCall(app, "age-eligibility", { eligible: true });
  const made = await appCall(app, "register", { name, email, password: "long-password-1", ageEligibilityToken: eligible.data.token });
  assert.equal(made.status, 201, JSON.stringify(made.data));
  return made.data;
}
const deletionTables = ["accounts", "app_logins", "external_workouts", "tracker_connections", "tracker_webhook_events", "app_handoffs", "onboarding_assessments"];
const revokeRows = app => app.db.prepare("SELECT * FROM strava_revocations").all();
test("account deletion: Strava outage keeps only minimal encrypted revoke state; hourly retry revokes and keeps no fitness history", async () => {
  const app = await start({ secrets: STRAVA });
  const strava = { activities: { 555: activity() }, revoke: 503 };
  const calls = fakeStrava(strava);
  const made = await registeredAppAccount(app, "delete-outage@example.test");
  const who = { cookie: "triphasic_session=" + made.token };
  assert.equal((await connect(app, who)).done, "strava-connected");
  await hook(app, event());
  assert.equal(stored(app).length, 1);
  const del = await appCall(app, "delete", { password: "long-password-1" }, made.token);
  assert.equal(del.status, 200);
  assert.equal(del.data.deleted, true);
  assert.equal(del.data.stravaRevocation, "pending");
  for (const table of deletionTables) assert.equal(app.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n, 0, table);
  const queued = revokeRows(app);
  assert.equal(queued.length, 1);
  assert.deepEqual(Object.keys(queued[0]).sort(), ["attempts", "created_at", "expires_at", "id", "last_attempt_at", "last_error", "token_enc"]);
  assert.doesNotMatch(JSON.stringify(queued[0]), /refresh-1|access-1|13579|casey|Private title/i);
  assert.ok(Date.parse(queued[0].expires_at) > Date.now() && Date.parse(queued[0].expires_at) - Date.now() <= 30 * 86400000);
  // Repeat requests: the old token and login are dead and nothing comes back.
  assert.equal((await appCall(app, "delete", { password: "long-password-1" }, made.token)).status, 401);
  assert.equal((await appCall(app, "login", { email: "delete-outage@example.test", password: "long-password-1" })).status, 401);
  assert.equal(revokeRows(app).length, 1);
  assert.equal(app.db.prepare("SELECT COUNT(*) AS n FROM external_workouts").get().n, 0);
  // Provider recovers: the existing hourly job finishes the revocation once.
  strava.revoke = 200;
  const before = calls.length;
  await app.worker.scheduled({}, app.env);
  assert.equal(revokeRows(app).length, 0);
  const retry = calls.slice(before).filter(c => c.path === "/oauth/revoke");
  assert.equal(retry.length, 1);
  assert.equal(retry[0].body.token, "refresh-1");
  assert.equal(retry[0].auth, "Basic " + btoa("77:client-secret"));
  for (const table of deletionTables) assert.equal(app.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n, 0, table);
});
test("account deletion: removes public support messages whose contact matches the app email, leaving other contacts", async () => {
  const app = await start();
  const made = await registeredAppAccount(app, "delete-support@example.test");
  const submitSupport = async contact => app.worker.fetch(new Request("https://cgaathletics.fit/support", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Origin: "https://cgaathletics.fit" },
    body: new URLSearchParams({ contact, topic: "privacy", message: "Synthetic deletion check" })
  }), app.env, { waitUntil() {} });
  assert.equal((await submitSupport("  Delete-Support@Example.TEST  ")).status, 303);
  assert.equal((await submitSupport("someone-else@example.test")).status, 303);
  assert.equal(app.db.prepare("SELECT COUNT(*) AS n FROM support_requests WHERE user_id IS NULL").get().n, 2);
  const deleted = await appCall(app, "delete", { password: "long-password-1" }, made.token);
  assert.equal(deleted.status, 200);
  assert.equal(deleted.data.deleted, true);
  assert.equal(app.db.prepare("SELECT COUNT(*) AS n FROM support_requests WHERE lower(trim(contact)) = 'delete-support@example.test'").get().n, 0, "matching public support messages are deleted");
  assert.equal(app.db.prepare("SELECT COUNT(*) AS n FROM support_requests WHERE contact = 'someone-else@example.test'").get().n, 1, "other contact support messages remain");
});
test("account deletion: expired and stale revoke state is discarded by the existing hourly cleanup", async () => {
  // Expired retry row: dropped without a provider call.
  const app = await start({ secrets: STRAVA });
  const strava = { activities: { 555: activity() }, revoke: 500 };
  const calls = fakeStrava(strava);
  const made = await registeredAppAccount(app, "delete-expired@example.test");
  const who = { cookie: "triphasic_session=" + made.token };
  await connect(app, who);
  assert.equal((await appCall(app, "delete", { password: "long-password-1" }, made.token)).data.stravaRevocation, "pending");
  app.db.prepare("UPDATE strava_revocations SET expires_at = ?").run(hoursAgo(1));
  const beforeExpired = calls.length;
  strava.revoke = 200;
  await app.worker.scheduled({}, app.env);
  assert.equal(revokeRows(app).length, 0);
  assert.equal(calls.slice(beforeExpired).filter(c => c.path === "/oauth/revoke").length, 0);
  // Stale credentials (SESSION_SECRET rotated): encrypted row cannot be read, so it is dropped, not kept.
  const app2 = await start({ secrets: STRAVA });
  const strava2 = { activities: { 555: activity() }, revoke: 500 };
  const calls2 = fakeStrava(strava2);
  const made2 = await registeredAppAccount(app2, "delete-stale@example.test");
  await connect(app2, { cookie: "triphasic_session=" + made2.token });
  assert.equal((await appCall(app2, "delete", { password: "long-password-1" }, made2.token)).data.stravaRevocation, "pending");
  assert.equal(revokeRows(app2).length, 1);
  app2.env.SESSION_SECRET = "rotated-new-secret";
  strava2.revoke = 200;
  const beforeStale = calls2.length;
  await app2.worker.scheduled({}, app2.env);
  assert.equal(revokeRows(app2).length, 0);
  assert.equal(calls2.slice(beforeStale).filter(c => c.path === "/oauth/revoke").length, 0);
  for (const table of ["external_workouts", "tracker_connections", "tracker_webhook_events", "accounts", "app_logins"]) assert.equal(app2.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n, 0, table);
});
test("account deletion: injected DB failure rolls back atomically and a retry completes", async () => {
  const app = await start({ secrets: STRAVA });
  const strava = { activities: { 555: activity() } };
  fakeStrava(strava);
  const made = await registeredAppAccount(app, "delete-dbfail@example.test");
  const who = { cookie: "triphasic_session=" + made.token };
  await connect(app, who);
  await hook(app, event());
  assert.equal(stored(app).length, 1);
  const realBatch = app.env.DB.batch;
  app.env.DB.batch = async () => { app.env.DB.batch = realBatch; throw new Error("simulated D1 failure"); };
  const failed = await appCall(app, "delete", { password: "long-password-1" }, made.token);
  assert.equal(failed.status, 503);
  // Atomic rollback: nothing deleted, no queued revocation row, account still usable.
  assert.ok(app.db.prepare("SELECT 1 FROM accounts WHERE user_id = ?").get(made.account.id));
  assert.ok(app.db.prepare("SELECT 1 FROM app_logins WHERE user_id = ?").get(made.account.id));
  assert.equal(stored(app).length, 1);
  assert.equal(link(app).status, "connected");
  assert.equal(revokeRows(app).length, 0);
  const alive = await app.send("/api/app/me", { headers: { Authorization: "Bearer " + made.token } });
  assert.equal(alive.status, 200);
  const retry = await appCall(app, "delete", { password: "long-password-1" }, made.token);
  assert.equal(retry.status, 200);
  assert.equal(retry.data.deleted, true);
  assert.equal(retry.data.stravaRevocation, "confirmed");
  for (const table of deletionTables) assert.equal(app.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n, 0, table);
  assert.equal(revokeRows(app).length, 0);
});
test("account deletion: a failed tracker read refuses before any delete and keeps the token retryable", async () => {
  const app = await start({ secrets: STRAVA });
  const strava = { activities: { 555: activity() }, revoke: 503 };
  const calls = fakeStrava(strava);
  const made = await registeredAppAccount(app, "delete-readfail@example.test");
  const who = { cookie: "triphasic_session=" + made.token };
  assert.equal((await connect(app, who)).done, "strava-connected");
  await hook(app, event());
  assert.equal(stored(app).length, 1);
  const realPrepare = app.env.DB.prepare;
  let injected = false;
  app.env.DB.prepare = function(sql) {
    const statement = realPrepare.call(this, sql);
    if (!injected && /^SELECT \* FROM tracker_connections\b/.test(sql)) {
      const bound = statement.bind.bind(statement);
      statement.bind = (...values) => {
        const b = bound(...values);
        b.first = async () => { injected = true; throw new Error("simulated tracker connection read failure"); };
        return b;
      };
    }
    return statement;
  };
  const failed = await appCall(app, "delete", { password: "long-password-1" }, made.token);
  assert.equal(injected, true, "tracker connection read was attempted and failed");
  assert.equal(failed.status, 503, "read failure refuses before anything is deleted");
  assert.ok(app.db.prepare("SELECT 1 FROM accounts WHERE user_id = ?").get(made.account.id), "account remains for retry");
  assert.ok(link(app), "tracker connection remains");
  assert.equal(stored(app).length, 1, "fitness history remains");
  assert.equal(calls.filter(c => c.path === "/oauth/revoke").length, 0, "no revoke call on a failed handoff");
  assert.equal(revokeRows(app).length, 0, "no queued row before deletion commits");
  app.env.DB.prepare = realPrepare;
  const retry = await appCall(app, "delete", { password: "long-password-1" }, made.token);
  assert.equal(retry.status, 200);
  assert.equal(retry.data.deleted, true);
  assert.equal(retry.data.stravaRevocation, "pending");
  assert.equal(revokeRows(app).length, 1, "encrypted revoke state preserved for retry after the read recovers");
  strava.revoke = 200;
  const before = calls.length;
  await app.worker.scheduled({}, app.env);
  assert.equal(revokeRows(app).length, 0);
  const revoke = calls.slice(before).find(c => c.path === "/oauth/revoke");
  assert.equal(revoke?.body.token, "refresh-1");
});
test("account deletion: a post-commit revoke-state DB failure still reports deleted and stays queued", async () => {
  const app = await start({ secrets: STRAVA });
  const strava = { activities: { 555: activity() }, revoke: 503 };
  const calls = fakeStrava(strava);
  const made = await registeredAppAccount(app, "delete-postfail@example.test");
  assert.equal((await connect(app, { cookie: "triphasic_session=" + made.token })).done, "strava-connected");
  const realPrepare = app.env.DB.prepare;
  let injected = false;
  app.env.DB.prepare = function(sql) {
    const statement = realPrepare.call(this, sql);
    if (!injected && /^UPDATE strava_revocations\b/.test(sql)) {
      const bound = statement.bind.bind(statement);
      statement.bind = (...values) => {
        const b = bound(...values);
        b.run = async () => { injected = true; throw new Error("simulated revocation state update failure"); };
        return b;
      };
    }
    return statement;
  };
  const deleted = await appCall(app, "delete", { password: "long-password-1" }, made.token);
  assert.equal(injected, true, "post-commit revocation state update failed");
  assert.equal(deleted.status, 200, "completed deletion is reported as success");
  assert.equal(deleted.data.deleted, true);
  assert.equal(deleted.data.stravaRevocation, "pending");
  for (const table of deletionTables) assert.equal(app.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n, 0, table);
  assert.equal(revokeRows(app).length, 1, "queued retry row survives the post-commit failure");
  app.env.DB.prepare = realPrepare;
  strava.revoke = 200;
  await app.worker.scheduled({}, app.env);
  assert.equal(revokeRows(app).length, 0);
  const revoke = calls.filter(c => c.path === "/oauth/revoke").at(-1);
  assert.equal(revoke?.body.token, "refresh-1");
});
test("account deletion: serial-statement failure (no batch) is resumable with the same session and finishes", async () => {
  const app = await start({ secrets: STRAVA, batch: false });
  const strava = { activities: { 555: activity() } };
  fakeStrava(strava);
  const made = await registeredAppAccount(app, "delete-serial@example.test");
  const who = { cookie: "triphasic_session=" + made.token };
  await connect(app, who);
  await hook(app, event());
  assert.equal(stored(app).length, 1);
  const realPrepare = app.env.DB.prepare;
  let injected = false;
  app.env.DB.prepare = function(sql) {
    const statement = realPrepare.call(this, sql);
    if (!injected && /^DELETE FROM training_logs\b/.test(sql)) {
      const bound = statement.bind.bind(statement);
      statement.bind = (...values) => {
        const b = bound(...values);
        const realRun = b.run;
        b.run = async () => { injected = true; throw new Error("simulated statement failure"); };
        return b;
      };
    }
    return statement;
  };
  const failed = await appCall(app, "delete", { password: "long-password-1" }, made.token);
  assert.equal(failed.status, 503);
  assert.ok(app.db.prepare("SELECT 1 FROM accounts WHERE user_id = ?").get(made.account.id));
  assert.ok(app.db.prepare("SELECT 1 FROM app_logins WHERE user_id = ?").get(made.account.id));
  app.env.DB.prepare = realPrepare;
  const retry = await appCall(app, "delete", { password: "long-password-1" }, made.token);
  assert.equal(retry.status, 200);
  assert.equal(retry.data.deleted, true);
  for (const table of deletionTables) assert.equal(app.db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n, 0, table);
  assert.equal(revokeRows(app).length, 0);
});
test("account deletion: a retry can finish after the login row is already gone (saved session + resume marker)", async () => {
  const app = await start();
  const made = await registeredAppAccount(app, "delete-resume@example.test");
  const now = new Date().toISOString();
  app.db.prepare("UPDATE accounts SET deletion_started_at = ? WHERE user_id = ?").run(now, made.account.id);
  app.db.prepare("DELETE FROM app_logins WHERE user_id = ?").run(made.account.id);
  const resumed = await appCall(app, "delete", { password: "" }, made.token);
  assert.equal(resumed.status, 200);
  assert.equal(resumed.data.deleted, true);
  assert.equal(app.db.prepare("SELECT COUNT(*) AS n FROM accounts").get().n, 0);
  // A fresh account without the resume marker cannot skip the password.
  const other = await registeredAppAccount(app, "delete-confirm@example.test", "Robin");
  app.db.prepare("DELETE FROM app_logins WHERE user_id = ?").run(other.account.id);
  const refused = await appCall(app, "delete", { password: "" }, other.token);
  assert.equal(refused.status, 401);
  assert.ok(app.db.prepare("SELECT 1 FROM accounts WHERE user_id = ?").get(other.account.id));
});
test.after(() => { globalThis.fetch = realFetch; });

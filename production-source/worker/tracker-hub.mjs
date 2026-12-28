// Tracker hub storage and imports (2026-12-21). Every source is stored in
// external_workouts, one row per source record; which record represents a
// session is decided on read by the member's priority, so nothing is counted
// twice and changing the priority also changes past workouts.
//
// Plain script in the Worker bundle after connected.mjs. trackerCore is
// src/integrations/trackerCore.ts and trackerHubSchema is
// drizzle/0002_tracker_hub.sql, both inlined by scripts/build.mjs.
//
// MODEL AND READINESS CODE MUST NOT QUERY external_workouts. The one allowed
// path is modelWorkouts() below, which drops Strava before anything else.

const TRACKER_LABELS = {apple_health:"Apple Health", health_connect:"Health Connect", strava:"Strava", file_import:"File import", manual:"Quick log"};
const IMPORT_SOURCES = ["apple_health", "health_connect", "file_import", "manual"]; // Strava only arrives through its own verified path
const TRACKER_HISTORY_DAYS = 366;
const isoDay = ms => new Date(ms).toISOString().slice(0, 10);

let connectedEnsured = false;
async function ensureConnected(env) {
  if (connectedEnsured) return;
  // One query once the schema exists (Workers Free allows 50 per request).
  const have = (await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('tracker_webhook_events','imported_workouts')").all())
    .results.map(row => row.name);
  if (!have.includes("tracker_webhook_events")) {
    const statements = trackerHubSchema.replace(/^\s*--[^\n]*$/gm, "").split(";").map(sql => sql.trim()).filter(Boolean);
    for (const sql of statements.slice(0, -1)) await env.DB.prepare(sql).run();
    if (have.includes("imported_workouts")) await backfillPhaseOne(env);
    await env.DB.prepare(statements.at(-1)).run();
  }
  // Additive: minimal encrypted Strava revocation retry state (Issue #294).
  await env.DB.prepare(STRAVA_REVOCATIONS_TABLE).run();
  connectedEnsured = true;
}
// Phase 1 quick logs move into the canonical table once. The old table is
// left as it was, so reverting this release loses nothing already logged.
async function backfillPhaseOne(env) {
  const rows = (await env.DB.prepare("SELECT * FROM imported_workouts WHERE provider = 'manual'").all()).results;
  const moved = rows.map(row => {
    const checked = trackerCore.normalizeWorkout({externalId:row.external_id, sport:row.activity, startedAt:row.started_at, date:row.workout_date,
      durationS:row.duration_s, distanceM:row.distance_m, calories:row.calories, originApp:row.source}, "manual", row.user_id, new Date(row.imported_at));
    return checked.ok ? checked.workout : null;
  }).filter(Boolean);
  await storeWorkouts(env, moved);
}

// One statement whatever the count; storing the same record again updates it.
async function storeWorkouts(env, workouts, now = new Date()) {
  if (!workouts.length) return;
  const columns = ["user_id", "source", "external_id", "dedupe_key", "origin_app", "sport", "workout_date", "started_at", "duration_s",
    "distance_m", "calories", "avg_hr", "max_hr", "is_ai_restricted", "retention_expires_at"];
  await env.DB.prepare(`INSERT INTO external_workouts (${columns.join(", ")}, imported_at, updated_at)
    SELECT ${columns.map(c => `json_extract(value, '$.${c}')`).join(", ")}, ?2, ?2 FROM json_each(?1) WHERE true
    ON CONFLICT(user_id, source, external_id) DO UPDATE SET ${columns.slice(3).map(c => `${c} = excluded.${c}`).join(", ")}, updated_at = excluded.updated_at`)
    .bind(JSON.stringify(workouts), now.toISOString()).run();
}
async function loadWorkouts(env, userId, {from, to = "9999-12-31", now = new Date()} = {}) {
  return (await env.DB.prepare(`SELECT * FROM external_workouts WHERE user_id = ? AND workout_date BETWEEN ? AND ?
    AND (retention_expires_at IS NULL OR retention_expires_at > ?) ORDER BY workout_date DESC LIMIT 2000`)
    .bind(userId, from ?? isoDay(now.getTime() - TRACKER_HISTORY_DAYS * 86400000), to, now.toISOString()).all()).results;
}
async function trackerConnections(env, userId) {
  const rows = (await env.DB.prepare("SELECT source, status, priority, connected_at, last_sync_at FROM tracker_connections WHERE user_id = ?").bind(userId).all()).results;
  const ranked = rows.filter(row => row.priority !== null).sort((a, b) => a.priority - b.priority).map(row => row.source);
  return {rows, priority:trackerCore.normalizePriority(ranked)};
}
// For any future prompt builder or readiness input. Never Strava.
async function modelWorkouts(env, userId) {
  await ensureConnected(env);
  return trackerCore.workoutsForModel(await loadWorkouts(env, userId), (await trackerConnections(env, userId)).priority);
}

// Preview and commit share this, so what the member confirms is what is saved.
async function importWorkouts(env, userId, source, inputs, {commit, now = new Date()}) {
  await ensureConnected(env);
  const checked = inputs.map(input => trackerCore.normalizeWorkout(input, source, userId, now));
  const valid = checked.filter(c => c.ok).map(c => c.workout);
  const days = valid.map(w => Date.parse(w.workout_date + "T00:00:00Z"));
  const known = valid.length ? await loadWorkouts(env, userId, {from:isoDay(Math.min(...days) - 86400000), to:isoDay(Math.max(...days) + 86400000), now}) : [];
  const counts = {new:0, updated:0, matched:0, rejected:0};
  const results = checked.map(c => {
    if (!c.ok) { counts.rejected++; return {status:"rejected", error:c.error}; }
    const w = c.workout;
    const status = known.some(row => row.source === w.source && row.external_id === w.external_id) ? "updated"
      : known.some(row => trackerCore.sameSession(row, w)) ? "matched" : "new";
    if (status !== "updated") known.push(w);
    counts[status]++;
    return {status, dedupeKey:w.dedupe_key, sport:w.sport, date:w.workout_date, durationS:w.duration_s};
  });
  if (commit) {
    await storeWorkouts(env, valid, now);
    const at = now.toISOString();
    await env.DB.prepare(`INSERT INTO tracker_connections (user_id, source, status, connected_at, last_sync_at, updated_at) VALUES (?1, ?2, 'connected', ?3, ?3, ?3)
      ON CONFLICT(user_id, source) DO UPDATE SET status = 'connected', connected_at = COALESCE(connected_at, ?3), last_sync_at = ?3, updated_at = ?3`)
      .bind(userId, source, at).run();
  }
  return {...counts, results};
}

async function moveTrackerPriority(env, userId, source, direction) {
  const {priority} = await trackerConnections(env, userId);
  const from = priority.indexOf(source), to = from + (direction === "up" ? -1 : 1);
  if (from < 0 || to < 0 || to >= priority.length) return;
  [priority[from], priority[to]] = [priority[to], priority[from]];
  await env.DB.prepare(`INSERT INTO tracker_connections (user_id, source, priority, updated_at)
    SELECT ?1, value, key, ?3 FROM json_each(?2) WHERE true
    ON CONFLICT(user_id, source) DO UPDATE SET priority = excluded.priority, updated_at = excluded.updated_at`)
    .bind(userId, JSON.stringify(priority), new Date().toISOString()).run();
}
// Disconnecting removes what that source brought in; its place in the
// priority list is kept. The records stay in the health app itself.
async function removeTracker(env, userId, source) {
  await env.DB.prepare("DELETE FROM external_workouts WHERE user_id = ? AND source = ?").bind(userId, source).run();
  await env.DB.prepare(`UPDATE tracker_connections SET status = 'none', connected_at = NULL, last_sync_at = NULL, external_athlete_id = NULL,
    scope = NULL, access_token_enc = NULL, refresh_token_enc = NULL, token_expires_at = NULL, updated_at = ? WHERE user_id = ? AND source = ?`)
    .bind(new Date().toISOString(), userId, source).run();
}

// Prepared tracker-side deletion statements for an account deletion batch
// (Issue #294). Kept in the tracker module so membership code never queries
// tracker storage directly; includes the minimal encrypted Strava revocation
// row and removal of webhook events keyed by the athlete reference.
async function trackerDeletionStatements(env, userId, handoff = {}, revokeId = null, now = new Date().toISOString()) {
  const existing = new Set((await env.DB.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all()).results.map(r => r.name));
  const has = name => existing.has(name);
  const statements = [];
  if (revokeId && handoff.tokenEnc && has("strava_revocations")) {
    statements.push(env.DB.prepare(`INSERT OR IGNORE INTO strava_revocations (id, token_enc, created_at, expires_at)
      VALUES (?, ?, ?, ?)`).bind(revokeId, handoff.tokenEnc, now,
      new Date(Date.parse(now) + STRAVA_REVOKE_RETENTION_MS).toISOString()));
  }
  if (handoff.athleteRef && has("tracker_webhook_events")) {
    statements.push(env.DB.prepare("DELETE FROM tracker_webhook_events WHERE source = 'strava' AND athlete_ref = ?").bind(handoff.athleteRef));
  }
  if (has("external_workouts")) statements.push(env.DB.prepare("DELETE FROM external_workouts WHERE user_id = ?").bind(userId));
  if (has("tracker_connections")) statements.push(env.DB.prepare("DELETE FROM tracker_connections WHERE user_id = ?").bind(userId));
  if (has("connected_sources")) statements.push(env.DB.prepare("DELETE FROM connected_sources WHERE user_id = ?").bind(userId));
  if (has("imported_workouts")) statements.push(env.DB.prepare("DELETE FROM imported_workouts WHERE user_id = ?").bind(userId));
  return statements;
}

// Hourly (wrangler.toml [triggers]): delete expired rows, then finish any
// Strava work a request could not.
async function trackerMaintenance(env, now = new Date()) {
  await ensureConnected(env);
  await env.DB.prepare("DELETE FROM external_workouts WHERE retention_expires_at <= ?").bind(now.toISOString()).run();
  await env.DB.prepare("DELETE FROM tracker_webhook_events WHERE received_at <= ?").bind(new Date(now.getTime() - trackerCore.STRAVA_CACHE_MS).toISOString()).run();
  if (stravaReady(env)) {
    await retryStravaRevocations(env);
    await processStravaEvents(env, {limit:5, now});
  }
  await retryStravaDeletionRevocations(env, now);
}

// The web session, or the native app's Authorization: Bearer session value.
// A Bearer header is never paired with a cookie: a bad one is just refused.
async function integrationAccount(request, env, account) {
  if (!request.headers.has("Authorization")) return {account, bearer:false};
  if (!/^Bearer \S+$/.test(request.headers.get("Authorization"))) return {account:null, bearer:true};
  const row = await appAccountForRequest(request, env);
  return {account:row ? memberFromRow(row) : null, bearer:true};
}
// Shared gate for the writing and OAuth routes. Returns {account} or {response}.
async function integrationGate(request, env, account, url) {
  const auth = await integrationAccount(request, env, account);
  if (!auth.account) return {response:json({error:"Sign-in required"}, 401)};
  if (auth.account.member && auth.account.underage) return {response:json({error:"Account held by the age gate"}, 403)};
  if (previewReferer(request)) return {response:json({error:"Control-room previews are read-only"}, 403)};
  if (request.method === "POST" && !auth.bearer && request.headers.get("Origin") !== url.origin) return {response:json({error:"Invalid request"}, 403)};
  return auth;
}
async function importRoute(request, env, account, url) {
  if (request.method !== "POST") return json({error:"Method not allowed"}, 405);
  const gate = await integrationGate(request, env, account, url);
  if (gate.response) return gate.response;
  if (request.headers.get("Content-Type")?.split(";")[0] !== "application/json") return json({error:"Invalid request"}, 403);
  const text = await request.text();
  if (text.length > 100000) return json({error:"Too many workouts at once."}, 413);
  let body = null;
  try { body = JSON.parse(text); } catch { body = null; }
  if (!IMPORT_SOURCES.includes(body?.source)) return json({error:"That source can’t be imported here."}, 400);
  if (!["preview", "commit"].includes(body.mode) || !Array.isArray(body.workouts) || body.workouts.length > 50) return json({error:"Invalid import."}, 400);
  return json(await importWorkouts(env, gate.account.id, body.source, body.workouts, {commit:body.mode === "commit"}));
}

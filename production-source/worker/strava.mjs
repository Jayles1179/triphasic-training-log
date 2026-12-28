// Strava for Cloudflare Workers (2026-12-21). Off until all four secrets are
// set: STRAVA_CLIENT_ID, STRAVA_CLIENT_SECRET, STRAVA_VERIFY_TOKEN and
// STRAVA_SUBSCRIPTION_ID. See docs/TRACKER_HUB.md for cost and policy limits.
//
// Strava does not sign webhook posts, so an event is only a hint that
// something changed. Nothing in it is trusted: the change is confirmed with
// Strava using the member's own token before a row is written or deleted.
//
// Policy, enforced here and by CHECK constraints in the schema: kept at most
// 7 days, shown only to its owner, never given to any model, deleted when
// access is revoked. Only numbers are kept: no titles, notes, maps or photos.

const STRAVA_OAUTH = "https://www.strava.com/oauth";
const STRAVA_API = "https://www.strava.com/api/v3";
const STRAVA_SCOPE = "activity:read";
const stravaReady = env => !!(env.STRAVA_CLIENT_ID && env.STRAVA_CLIENT_SECRET && env.STRAVA_VERIFY_TOKEN && env.STRAVA_SUBSCRIPTION_ID && env.SESSION_SECRET);
const stravaFetch = (target, options = {}) => fetch(target, {...options, signal:AbortSignal.timeout(8000)});

// Tokens are AES-GCM encrypted at rest under a key derived from SESSION_SECRET.
async function stravaKey(env) {
  const material = await crypto.subtle.digest("SHA-256", textEncoder.encode(await sessionCookieValue(env.SESSION_SECRET, "strava-token-key:v1")));
  return crypto.subtle.importKey("raw", material, "AES-GCM", false, ["encrypt", "decrypt"]);
}
async function sealToken(env, token) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({name:"AES-GCM", iv}, await stravaKey(env), textEncoder.encode(token)));
  return btoa(String.fromCharCode(...iv, ...sealed));
}
async function openToken(env, sealed) {
  const bytes = Uint8Array.from(atob(sealed), c => c.charCodeAt(0));
  return new TextDecoder().decode(await crypto.subtle.decrypt({name:"AES-GCM", iv:bytes.slice(0, 12)}, await stravaKey(env), bytes.slice(12)));
}

// OAuth state: signed, ten minutes, and tied to the member who started.
async function stravaState(env, userId, now = Date.now()) {
  const payload = base64url(textEncoder.encode(JSON.stringify({u:userId, e:now + 600000, n:base64url(crypto.getRandomValues(new Uint8Array(12)))})));
  return payload + "." + await sessionCookieValue(env.SESSION_SECRET, "strava-state:" + payload);
}
async function validStravaState(env, state, userId, now = Date.now()) {
  const [payload, signature] = String(state ?? "").split(".");
  if (!payload || !signature || !constantTimeEqual(signature, await sessionCookieValue(env.SESSION_SECRET, "strava-state:" + payload))) return false;
  try {
    const {u, e} = JSON.parse(atob(payload.replaceAll("-", "+").replaceAll("_", "/")));
    return u === userId && e > now;
  } catch { return false; }
}
const stravaToken = (env, fields) => stravaFetch(STRAVA_OAUTH + "/token", {method:"POST",
  body:new URLSearchParams({client_id:env.STRAVA_CLIENT_ID, client_secret:env.STRAVA_CLIENT_SECRET, ...fields})});
// True once Strava confirms. Strava answers 200 for a token it no longer knows.
async function revokeStravaToken(env, token) {
  try {
    const response = await stravaFetch(STRAVA_OAUTH + "/revoke", {method:"POST", body:new URLSearchParams({token, token_type_hint:"refresh_token"}),
      headers:{Authorization:"Basic " + btoa(env.STRAVA_CLIENT_ID + ":" + env.STRAVA_CLIENT_SECRET)}});
    return response.ok;
  } catch { return false; }
}

const stravaConnection = (env, column, value) => env.DB.prepare(
  `SELECT * FROM tracker_connections WHERE source = 'strava' AND ${column} = ?`).bind(value).first();
// {token} | {revoked:true} | {retry:true}
async function stravaAccess(env, connection, now = Date.now()) {
  if (connection.token_expires_at * 1000 > now + 60000) return {token:await openToken(env, connection.access_token_enc)};
  const response = await stravaToken(env, {grant_type:"refresh_token", refresh_token:await openToken(env, connection.refresh_token_enc)});
  if (response.ok) {
    const fresh = await response.json();
    await env.DB.prepare(`UPDATE tracker_connections SET access_token_enc = ?, refresh_token_enc = ?, token_expires_at = ?, updated_at = ?
      WHERE user_id = ? AND source = 'strava' AND refresh_token_enc = ?`).bind(await sealToken(env, fresh.access_token), await sealToken(env, fresh.refresh_token),
      fresh.expires_at, new Date(now).toISOString(), connection.user_id, connection.refresh_token_enc).run();
    return {token:fresh.access_token};
  }
  if (response.status !== 400 && response.status !== 401) return {retry:true};
  // Refused: either access was revoked, or another request just rotated it.
  const current = await stravaConnection(env, "user_id", connection.user_id);
  return current?.refresh_token_enc === connection.refresh_token_enc ? {revoked:true} : {retry:true};
}

async function handleStravaEvent(env, event, now) {
  const connection = await stravaConnection(env, "external_athlete_id", event.athlete_ref);
  if (connection?.status !== "connected") return "no member";
  const access = await stravaAccess(env, connection, now.getTime());
  if (access.retry) return null;
  const target = event.object_type === "athlete" ? "/athlete" : "/activities/" + event.object_id;
  const response = access.revoked ? {status:401} : await stravaFetch(STRAVA_API + target, {headers:{Authorization:"Bearer " + access.token}});
  if (response.status === 401) { await removeTracker(env, connection.user_id, "strava"); return "access revoked, data deleted"; }
  if (event.object_type === "athlete") return response.ok ? "ignored: access is still valid" : null;
  if (response.status === 404 || response.status === 403) {
    await env.DB.prepare("DELETE FROM external_workouts WHERE user_id = ? AND source = 'strava' AND external_id = ?").bind(connection.user_id, event.object_id).run();
    return "deleted";
  }
  if (!response.ok || event.aspect === "delete") return null; // try again: Strava is busy, or still serving a deleted activity
  const activity = await response.json();
  if (String(activity.id) !== event.object_id || String(activity.athlete?.id) !== event.athlete_ref) return "refused: not this member’s activity";
  const checked = trackerCore.normalizeWorkout({externalId:event.object_id, sport:activity.sport_type ?? activity.type, startedAt:activity.start_date,
    date:String(activity.start_date_local ?? activity.start_date).slice(0, 10), durationS:activity.moving_time || activity.elapsed_time, distanceM:activity.distance,
    calories:activity.calories, avgHr:activity.average_heartrate, maxHr:activity.max_heartrate, originApp:activity.device_name}, "strava", connection.user_id, now);
  if (!checked.ok) return "skipped: " + checked.error;
  await storeWorkouts(env, [checked.workout], now);
  await env.DB.prepare("UPDATE tracker_connections SET last_sync_at = ? WHERE user_id = ? AND source = 'strava'").bind(now.toISOString(), connection.user_id).run();
  return "stored";
}
// tracker_webhook_events is the queue: D1 rather than a paid product. A null
// outcome means still to do; five failed tries closes the event.
async function processStravaEvents(env, {limit = 3, now = new Date()} = {}) {
  const events = (await env.DB.prepare(`SELECT * FROM tracker_webhook_events WHERE source = 'strava' AND outcome IS NULL
    ORDER BY event_time, received_at LIMIT ?`).bind(limit).all()).results;
  for (const event of events) {
    let outcome = null;
    try { outcome = await handleStravaEvent(env, event, now); }
    catch (error) { console.error("strava event deferred", String(error?.message ?? error).slice(0, 200)); }
    const attempts = event.attempts + 1;
    await env.DB.prepare(`UPDATE tracker_webhook_events SET attempts = ?, outcome = ? WHERE source = 'strava' AND athlete_ref = ? AND object_type = ?
      AND object_id = ? AND aspect = ? AND event_time = ?`).bind(attempts, outcome ?? (attempts >= 5 ? "gave up" : null),
      event.athlete_ref, event.object_type, event.object_id, event.aspect, event.event_time).run();
  }
}

// GET answers Strava's subscription challenge and needs only the verify
// token: the subscription id does not exist until this has succeeded. POST
// queues the event and answers at once (Strava allows two seconds).
async function stravaWebhook(request, env, url, ctx) {
  if (request.method === "GET") {
    if (!env.STRAVA_VERIFY_TOKEN) return json({error:"Strava is not connected yet"}, 503);
    const challenge = url.searchParams.get("hub.challenge") ?? "";
    if (url.searchParams.get("hub.mode") !== "subscribe" || !constantTimeEqual(url.searchParams.get("hub.verify_token") ?? "", env.STRAVA_VERIFY_TOKEN) ||
        !/^[A-Za-z0-9_-]{1,200}$/.test(challenge)) return json({error:"Forbidden"}, 403);
    return json({"hub.challenge":challenge});
  }
  if (!stravaReady(env)) return json({error:"Strava is not connected yet"}, 503);
  if (request.method !== "POST") return json({error:"Method not allowed"}, 405);
  const text = await request.text();
  if (text.length > 8192) return json({error:"Too large"}, 413);
  let event = null;
  try { event = JSON.parse(text); } catch { event = null; }
  if (String(event?.subscription_id ?? "") !== String(env.STRAVA_SUBSCRIPTION_ID)) return json({error:"Forbidden"}, 403);
  const id = value => /^\d{1,20}$/.test(String(value ?? ""));
  const activity = event.object_type === "activity" && ["create", "update", "delete"].includes(event.aspect_type);
  const goodbye = event.object_type === "athlete" && String(event.updates?.authorized) === "false";
  if ((!activity && !goodbye) || !id(event.object_id) || !id(event.owner_id)) return json({ok:true, ignored:true});
  await ensureConnected(env);
  await env.DB.prepare(`INSERT OR IGNORE INTO tracker_webhook_events (source, athlete_ref, object_type, object_id, aspect, event_time, received_at)
    VALUES ('strava', ?, ?, ?, ?, ?, ?)`).bind(String(event.owner_id), event.object_type, String(event.object_id), event.aspect_type,
    Number.isSafeInteger(event.event_time) ? event.event_time : 0, new Date().toISOString()).run();
  ctx?.waitUntil(processStravaEvents(env).catch(error => console.error("strava queue", String(error?.message ?? error).slice(0, 200))));
  return json({ok:true});
}

// Data goes first and always. If Strava can't be reached, the tokens are kept
// only so the hourly job can finish telling Strava.
async function disconnectStrava(env, userId) {
  const connection = await stravaConnection(env, "user_id", userId);
  if (!connection?.refresh_token_enc) { await removeTracker(env, userId, "strava"); return true; }
  await env.DB.prepare("DELETE FROM external_workouts WHERE user_id = ? AND source = 'strava'").bind(userId).run();
  await env.DB.prepare("DELETE FROM tracker_webhook_events WHERE source = 'strava' AND athlete_ref = ?").bind(connection.external_athlete_id).run();
  await env.DB.prepare("UPDATE tracker_connections SET status = 'revoking', updated_at = ? WHERE user_id = ? AND source = 'strava'")
    .bind(new Date().toISOString(), userId).run();
  let token = null;
  try { token = await openToken(env, connection.refresh_token_enc); } catch { token = null; } // SESSION_SECRET changed: nothing left to revoke with
  if (token && !await revokeStravaToken(env, token)) return false;
  await removeTracker(env, userId, "strava");
  return true;
}
async function retryStravaRevocations(env) {
  const rows = (await env.DB.prepare("SELECT user_id FROM tracker_connections WHERE source = 'strava' AND status = 'revoking' LIMIT 1").all()).results;
  for (const row of rows) await disconnectStrava(env, row.user_id);
}
// Minimal encrypted state kept ONLY to finish a Strava revocation after an
// account is deleted (Issue #294). It is isolated from the deleted user: no
// user id, athlete id, workout, health or history column. The token is the
// same AES-GCM ciphertext already stored in tracker_connections; the row
// expires and is discarded by the existing hourly job if Strava cannot be
// reached, and it is deleted as soon as Strava confirms revocation.
const STRAVA_REVOKE_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;
const STRAVA_REVOCATIONS_TABLE = `CREATE TABLE IF NOT EXISTS strava_revocations (
  id TEXT PRIMARY KEY, token_enc TEXT NOT NULL, created_at TEXT NOT NULL, expires_at TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0, last_attempt_at TEXT, last_error TEXT)`;
async function stravaRevokeId(tokenEnc) {
  const digest = await crypto.subtle.digest("SHA-256", textEncoder.encode("strava-revoke:" + tokenEnc));
  return base64url(digest);
}
// Read the minimal handoff BEFORE the deletion transaction: the encrypted
// refresh token and (for event cleanup only) the athlete reference. Only a
// missing tracker table means "no token"; any other read failure is rethrown
// before anything is deleted so the member can retry without losing it.
async function stravaDeletionHandoff(env, userId) {
  try {
    const connection = await stravaConnection(env, "user_id", userId);
    return {tokenEnc:connection?.refresh_token_enc ?? null, athleteRef:connection?.external_athlete_id ?? null};
  } catch (error) {
    if (/no such table/i.test(String(error?.message ?? ""))) return {tokenEnc:null, athleteRef:null};
    throw error;
  }
}
// Try to revoke one queued deletion token. Returns "confirmed" (Strava
// answered OK and the retry row is gone), "pending" (row kept for the hourly
// retry), "unavailable" (stale/unreadable credential or expired row: the
// encrypted state is dropped, nothing else is kept) or "none".
async function attemptStravaRevocation(env, id, now = new Date()) {
  if (!id) return "none";
  let row = null;
  try { row = await env.DB.prepare("SELECT * FROM strava_revocations WHERE id = ?").bind(id).first(); }
  catch { return "pending"; } // keep the queued retry possible on a read failure
  if (!row) return "none";
  if (row.expires_at <= now.toISOString()) {
    await env.DB.prepare("DELETE FROM strava_revocations WHERE id = ?").bind(id).run();
    return "unavailable";
  }
  if (!stravaReady(env)) return "pending";
  let token = null;
  try { token = await openToken(env, row.token_enc); } catch { token = null; } // SESSION_SECRET changed: stale, unusable
  if (!token) {
    await env.DB.prepare("DELETE FROM strava_revocations WHERE id = ?").bind(id).run();
    return "unavailable";
  }
  if (await revokeStravaToken(env, token)) {
    await env.DB.prepare("DELETE FROM strava_revocations WHERE id = ?").bind(id).run();
    return "confirmed";
  }
  await env.DB.prepare("UPDATE strava_revocations SET attempts = attempts + 1, last_attempt_at = ?, last_error = ? WHERE id = ?")
    .bind(now.toISOString(), "provider unavailable", id).run();
  return "pending";
}
// Hourly (existing trackerMaintenance schedule): finish queued deletion
// revocations, and discard expired or stale encrypted rows even when Strava
// is off. No new job, no retry of deleted fitness data.
async function retryStravaDeletionRevocations(env, now = new Date()) {
  try { await env.DB.prepare(STRAVA_REVOCATIONS_TABLE).run(); } catch { return; }
  const {results} = await env.DB.prepare("SELECT id FROM strava_revocations ORDER BY created_at LIMIT 20").all();
  for (const row of results) {
    try { await attemptStravaRevocation(env, row.id, now); }
    catch (error) { console.error("strava revocation retry", String(error?.message ?? error).slice(0, 200)); }
  }
}

async function stravaCallback(env, account, url) {
  const back = done => Response.redirect(new URL("/connected?done=" + done, url), 303);
  if (!await validStravaState(env, url.searchParams.get("state"), account.id)) return back("strava-expired");
  if (url.searchParams.get("error")) return back("strava-denied");
  const response = await stravaToken(env, {grant_type:"authorization_code", code:url.searchParams.get("code") ?? ""});
  if (!response.ok) return back("strava-failed");
  const grant = await response.json();
  const athlete = String(grant.athlete?.id ?? ""), scope = String(grant.scope ?? url.searchParams.get("scope") ?? "");
  if (!athlete || !grant.refresh_token) return back("strava-failed");
  await ensureConnected(env);
  const linked = await stravaConnection(env, "external_athlete_id", athlete);
  // Revoking here would also cut off the member who already holds the link.
  if (linked && linked.user_id !== account.id) return back("strava-taken");
  if (!/(^|[\s,])activity:read(_all)?($|[\s,])/.test(scope)) { await revokeStravaToken(env, grant.refresh_token); return back("strava-scope"); }
  const mine = await stravaConnection(env, "user_id", account.id);
  if (mine?.external_athlete_id && mine.external_athlete_id !== athlete) await disconnectStrava(env, account.id);
  const at = new Date().toISOString();
  await env.DB.prepare(`INSERT INTO tracker_connections (user_id, source, status, external_athlete_id, scope, access_token_enc, refresh_token_enc,
      token_expires_at, connected_at, updated_at) VALUES (?1, 'strava', 'connected', ?2, ?3, ?4, ?5, ?6, ?7, ?7)
    ON CONFLICT(user_id, source) DO UPDATE SET status = 'connected', external_athlete_id = ?2, scope = ?3, access_token_enc = ?4,
      refresh_token_enc = ?5, token_expires_at = ?6, connected_at = ?7, updated_at = ?7`)
    .bind(account.id, athlete, scope, await sealToken(env, grant.access_token), await sealToken(env, grant.refresh_token), grant.expires_at, at).run();
  return back("strava-connected");
}

async function stravaRoutes(request, env, account, url, ctx) {
  // /api/strava/webhook is the Phase 1 address, kept as an alias.
  if (url.pathname === "/api/integrations/strava/webhook" || url.pathname === "/api/strava/webhook") return stravaWebhook(request, env, url, ctx);
  const action = url.pathname.match(/^\/api\/integrations\/strava\/(auth|callback|revoke)$/)?.[1];
  if (!action) return null;
  if (!stravaReady(env)) return json({error:"Strava is not connected yet"}, 503);
  if (request.method !== (action === "revoke" ? "POST" : "GET")) return json({error:"Method not allowed"}, 405);
  const gate = await integrationGate(request, env, account, url);
  if (gate.response) return gate.response.status === 401 && action !== "revoke" && !request.headers.has("Authorization")
    ? Response.redirect(new URL("/signin", url), 302) : gate.response;
  if (action === "callback") return stravaCallback(env, gate.account, url);
  if (action === "revoke") {
    await ensureConnected(env);
    const confirmed = await disconnectStrava(env, gate.account.id);
    return request.headers.get("Content-Type")?.startsWith("application/x-www-form-urlencoded")
      ? Response.redirect(new URL("/connected?done=disconnected", url), 303) : json({ok:true, dataDeleted:true, stravaConfirmed:confirmed});
  }
  const target = STRAVA_OAUTH + "/authorize?" + new URLSearchParams({client_id:env.STRAVA_CLIENT_ID, response_type:"code", approval_prompt:"auto",
    redirect_uri:url.origin + "/api/integrations/strava/callback", scope:STRAVA_SCOPE, state:await stravaState(env, gate.account.id)});
  return gate.bearer ? json({url:target}) : Response.redirect(target, 302);
}

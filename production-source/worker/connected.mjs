// Connected equipment, Phase 1 (2026-12-20). One place to log workouts done
// on home equipment — Echelon (bikes, rowers, Stride treadmills), Peloton,
// NordicTrack/ProForm (iFIT) and anything else.
//
// None of these brands offers an open API for outside apps, so CGA connects
// through the hubs they already write to: Apple Health (iPhone app, needs a
// new app build with HealthKit read access — not in this phase) and Strava
// (free OAuth API — the webhook plumbing is here and stays off until the
// STRAVA_* secrets are set). What works today: the Connected equipment page,
// per-source "I use this" flags, a manual quick log, and one import path that
// every future source (Strava, Apple Health) will share, with its
// de-duplication.
//
// De-duplication keys (unique per member):
//   manual:<form nonce>      one submitted quick-log form (a double tap
//                            stores once; a new form logs a new session)
//   strava:<activity id>     a Strava activity
//   healthkit:<workout uuid> an Apple Health workout (the same stable UUID
//                            the iPhone app already uses when it writes)
// Cross-source: the same session arriving from two providers (an Echelon
// ride synced to both Apple Health and Strava) is caught by its fingerprint —
// same activity, same day, start within 10 minutes when both times are known,
// duration within 2 minutes — and is reported as a duplicate, not stored.
//
// Plain script, concatenated into the Worker bundle ahead of index.mjs by
// scripts/build.mjs; it uses index.mjs helpers (esc, json, responseHeaders,
// previewReferer, pickerStyle) at request time.

const CONNECTED_SOURCES = [
  {id:"echelon", name:"Echelon", products:"Connect bikes, rowers and Stride treadmills"},
  {id:"peloton", name:"Peloton", products:"Bike, Tread and Row"},
  {id:"ifit", name:"NordicTrack · ProForm (iFIT)", products:"Treadmills, bikes, ellipticals and rowers"},
  {id:"other", name:"Other equipment or outdoors", products:"Any other machine, class or outdoor session"}
];
const CONNECTED_ACTIVITIES = [
  ["ride", "Ride (bike)"], ["run", "Run"], ["walk", "Walk or hike"], ["row", "Row"],
  ["elliptical", "Elliptical"], ["strength", "Strength class"], ["other", "Other cardio"]
];
const CONNECTED_PROVIDERS = ["manual", "strava", "healthkit"];
const connectedSource = id => CONNECTED_SOURCES.find(source => source.id === id) ?? null;
const stravaConfigured = env => !!(env.STRAVA_CLIENT_ID && env.STRAVA_VERIFY_TOKEN && env.STRAVA_SUBSCRIPTION_ID);

// How each source reaches CGA, and whether that path is live. Shown on the
// page so members know exactly what works today.
function connectedMethods(env, sourceId) {
  const hubs = sourceId === "other" ? [] : [
    {id:"healthkit", name:"Apple Health", status:"soon", note:"Coming with the next CGA iPhone app update."},
    {id:"strava", name:"Strava", status:stravaConfigured(env) ? "ready" : "soon",
      note:stravaConfigured(env) ? "Connect your Strava account." : "Coming soon."}
  ];
  return [...hubs, {id:"manual", name:"Quick log", status:"ready", note:"Log a session by hand below."}];
}

let connectedEnsured = false;
async function ensureConnected(env) {
  if (connectedEnsured) return;
  for (const sql of [
    `CREATE TABLE IF NOT EXISTS connected_sources (
      user_id TEXT NOT NULL, source TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL, PRIMARY KEY (user_id, source))`,
    `CREATE TABLE IF NOT EXISTS imported_workouts (
      user_id TEXT NOT NULL, dedupe_key TEXT NOT NULL, provider TEXT NOT NULL, source TEXT NOT NULL,
      external_id TEXT NOT NULL, activity TEXT NOT NULL, workout_date TEXT NOT NULL,
      started_at TEXT, duration_s INTEGER NOT NULL, distance_m REAL, calories INTEGER,
      imported_at TEXT NOT NULL, PRIMARY KEY (user_id, dedupe_key))`,
    `CREATE INDEX IF NOT EXISTS imported_workouts_day ON imported_workouts (user_id, workout_date, activity)`,
    `CREATE TABLE IF NOT EXISTS strava_webhook_events (
      owner_id TEXT NOT NULL, object_id TEXT NOT NULL, aspect TEXT NOT NULL, event_time INTEGER NOT NULL,
      received_at TEXT NOT NULL, processed INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (owner_id, object_id, aspect))`
  ]) await env.DB.prepare(sql).run();
  connectedEnsured = true;
}

// Validate and normalize one workout from any provider. Returns
// {ok:true, workout} or {ok:false, error}. Dates are calendar days
// (YYYY-MM-DD), never in the future (one day of time-zone slack) and at
// most a year old; durations 1 minute to 6 hours.
function normalizeImport(input, now = new Date()) {
  const provider = String(input?.provider ?? "");
  if (!CONNECTED_PROVIDERS.includes(provider)) return {ok:false, error:"Unknown provider."};
  const source = String(input?.source ?? "");
  if (!connectedSource(source)) return {ok:false, error:"Choose where the workout came from."};
  const externalId = String(input?.externalId ?? "").trim();
  if (!/^[A-Za-z0-9_-]{6,80}$/.test(externalId)) return {ok:false, error:"Missing workout id."};
  const activity = String(input?.activity ?? "");
  if (!CONNECTED_ACTIVITIES.some(([id]) => id === activity)) return {ok:false, error:"Choose the activity."};
  const date = String(input?.date ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date + "T00:00:00Z"))) return {ok:false, error:"Enter the date."};
  const day = Date.parse(date + "T00:00:00Z"), today = Date.parse(now.toISOString().slice(0, 10) + "T00:00:00Z");
  if (day > today + 86400000) return {ok:false, error:"The date can’t be in the future."};
  if (day < today - 366 * 86400000) return {ok:false, error:"Only workouts from the last year can be logged."};
  const minutes = Number(input?.minutes);
  if (!Number.isFinite(minutes) || minutes < 1 || minutes > 360) return {ok:false, error:"Minutes must be between 1 and 360."};
  let startedAt = null;
  if (input?.startedAt !== undefined && input?.startedAt !== null && input?.startedAt !== "") {
    const started = Date.parse(String(input.startedAt));
    if (Number.isNaN(started) || new Date(started).toISOString().slice(0, 10) !== date) return {ok:false, error:"The start time doesn’t match the date."};
    startedAt = new Date(started).toISOString();
  }
  const optional = (value, max) => {
    if (value === undefined || value === null || value === "") return null;
    const n = Number(value);
    return Number.isFinite(n) && n >= 0 && n <= max ? n : NaN;
  };
  const miles = optional(input?.miles, 200), calories = optional(input?.calories, 5000);
  if (Number.isNaN(miles)) return {ok:false, error:"Distance must be between 0 and 200 miles."};
  if (Number.isNaN(calories)) return {ok:false, error:"Calories must be between 0 and 5000."};
  return {ok:true, workout:{provider, source, externalId, dedupeKey:`${provider}:${externalId}`, activity, date, startedAt,
    durationS:Math.round(minutes * 60), distanceM:miles === null ? null : Math.round(miles * 1609.344), calories:calories === null ? null : Math.round(calories)}};
}

// Store one normalized workout for one member. "duplicate" when the same
// key was already stored, or when the fingerprint matches a session from
// another provider (see the header).
async function importWorkout(env, userId, workout, now = new Date()) {
  await ensureConnected(env);
  const same = await env.DB.prepare("SELECT 1 FROM imported_workouts WHERE user_id = ? AND dedupe_key = ?")
    .bind(userId, workout.dedupeKey).first();
  if (same) return {status:"duplicate", reason:"already logged"};
  const candidates = (await env.DB.prepare(`SELECT provider, started_at, duration_s FROM imported_workouts
    WHERE user_id = ? AND workout_date = ? AND activity = ? AND provider != ?`)
    .bind(userId, workout.date, workout.activity, workout.provider).all()).results;
  const match = candidates.find(row => Math.abs(row.duration_s - workout.durationS) <= 120 &&
    (!row.started_at || !workout.startedAt || Math.abs(Date.parse(row.started_at) - Date.parse(workout.startedAt)) <= 600000));
  if (match) return {status:"duplicate", reason:`already logged from ${match.provider}`};
  await env.DB.prepare(`INSERT OR IGNORE INTO imported_workouts (user_id, dedupe_key, provider, source, external_id,
    activity, workout_date, started_at, duration_s, distance_m, calories, imported_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
    .bind(userId, workout.dedupeKey, workout.provider, workout.source, workout.externalId, workout.activity, workout.date,
      workout.startedAt, workout.durationS, workout.distanceM, workout.calories, now.toISOString()).run();
  return {status:"imported"};
}

async function connectedState(env, userId) {
  await ensureConnected(env);
  const flags = Object.fromEntries((await env.DB.prepare("SELECT source, enabled FROM connected_sources WHERE user_id = ?")
    .bind(userId).all()).results.map(row => [row.source, row.enabled === 1]));
  const recent = (await env.DB.prepare(`SELECT provider, source, activity, workout_date, duration_s, distance_m, calories
    FROM imported_workouts WHERE user_id = ? ORDER BY workout_date DESC, imported_at DESC LIMIT 20`).bind(userId).all()).results;
  return {flags, recent};
}

const connectedNonce = () => [...crypto.getRandomValues(new Uint8Array(12))].map(b => b.toString(16).padStart(2, "0")).join("");
const connectedStyle = `
.source{background:#14263B;border:1px solid #45607A;border-radius:10px;padding:14px 16px;margin:0 0 12px}
.source strong{display:block;color:var(--brand);font-size:1.02rem}
.source .products{color:#B8CADB;font-size:.88rem;margin:2px 0 8px}
.methods{list-style:none;margin:0 0 8px;padding:0;font-size:.86rem}
.methods li{display:flex;justify-content:space-between;gap:8px;padding:3px 0;color:#B8CADB}
.methods .ready{color:#7EE2A8;font-weight:700}.methods .soon{color:#8fa0b8}
.source form{margin:0}
.source button,.log button{min-height:44px;border:0;border-radius:10px;background:var(--brand);color:#0B1A2B;font:inherit;font-weight:800;padding:0 16px;cursor:pointer}
.source button.off{background:transparent;color:#f5f7fa;border:1px solid #45607A}
.log{background:#14263B;border:1px solid #45607A;border-radius:10px;padding:14px 16px;margin:18px 0}
.log label{display:block;margin:0 0 10px;font-size:.9rem;color:#B8CADB}
.log input,.log select{display:block;width:100%;min-height:44px;margin-top:4px;border-radius:8px;border:1px solid #45607A;background:#0C1828;color:#f5f7fa;font:inherit;padding:0 10px}
.log button{width:100%}
.notice{border-radius:10px;padding:10px 14px;margin:0 0 14px;background:#14263B;border:1px solid var(--brand);color:#f5f7fa}
.recent{list-style:none;padding:0;margin:0}
.recent li{display:flex;justify-content:space-between;gap:8px;border-bottom:1px solid #26405A;padding:8px 0;font-size:.9rem;color:#B8CADB}
.recent strong{color:#f5f7fa}
`;
const connectedNotices = {
  saved:"Saved. That workout is in your log.", duplicate:"Already logged — that workout was not added twice.",
  flag:"Updated your equipment list.", preview:"Control-room previews are read-only — nothing was saved."
};
function connectedPage(env, account, state, {notice = null, error = null, today = new Date().toISOString().slice(0, 10)} = {}) {
  const sourceName = id => connectedSource(id)?.name ?? id;
  const activityName = id => CONNECTED_ACTIVITIES.find(([key]) => key === id)?.[1] ?? id;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#0C1828">
<title>Connected equipment · CGA Athletics</title>
<style>${pickerStyle}${connectedStyle}</style>
</head>
<body>
<main>
<h1>Connected equipment</h1>
<p>Log the workouts you do on your home equipment, all in one place. Automatic syncing through Apple Health and Strava is on the way; until then, a quick log takes about ten seconds.</p>
${notice ? `<p class="notice" role="status">${esc(connectedNotices[notice] ?? "")}</p>` : ""}
${error ? `<p class="notice" role="alert"><strong>${esc(error)}</strong></p>` : ""}
${CONNECTED_SOURCES.map(source => {
  const on = state.flags[source.id] === true;
  return `<section class="source" aria-label="${esc(source.name)}">
<strong>${esc(source.name)}</strong><div class="products">${esc(source.products)}</div>
<ul class="methods">${connectedMethods(env, source.id).map(method =>
  `<li><span>${esc(method.name)}</span><span class="${method.status}">${method.status === "ready" ? "Ready" : "Coming soon"}</span></li>`).join("")}</ul>
<form method="post" action="/connected"><input type="hidden" name="action" value="flag"><input type="hidden" name="source" value="${esc(source.id)}">
<input type="hidden" name="enabled" value="${on ? "0" : "1"}">
<button type="submit" class="${on ? "off" : ""}" aria-pressed="${on}">${on ? "✓ I use this — remove" : "I use this"}</button></form>
</section>`;
}).join("\n")}
<form class="log" method="post" action="/connected">
<h2>Quick log</h2>
<input type="hidden" name="action" value="log"><input type="hidden" name="nonce" value="${connectedNonce()}">
<label>Equipment<select name="source" required>${CONNECTED_SOURCES.map(source => `<option value="${esc(source.id)}"${state.flags[source.id] ? " selected" : ""}>${esc(source.name)}</option>`).join("")}</select></label>
<label>Activity<select name="activity" required>${CONNECTED_ACTIVITIES.map(([id, label]) => `<option value="${id}">${esc(label)}</option>`).join("")}</select></label>
<label>Date<input type="date" name="date" value="${today}" max="${today}" required></label>
<label>Minutes<input type="number" name="minutes" min="1" max="360" step="1" inputmode="numeric" required></label>
<label>Distance in miles (optional)<input type="number" name="miles" min="0" max="200" step="0.01" inputmode="decimal"></label>
<label>Calories (optional)<input type="number" name="calories" min="0" max="5000" step="1" inputmode="numeric"></label>
<button type="submit">Log workout</button>
</form>
<h2>Recent equipment workouts</h2>
${state.recent.length ? `<ul class="recent">${state.recent.map(row => `<li><span><strong>${esc(activityName(row.activity))}</strong> · ${esc(sourceName(row.source))}</span><span>${esc(row.workout_date)} · ${Math.round(row.duration_s / 60)} min${row.distance_m ? ` · ${(row.distance_m / 1609.344).toFixed(1)} mi` : ""}</span></li>`).join("")}</ul>`
  : `<p>No equipment workouts logged yet.</p>`}
<p><a href="/">Back to my training</a></p>
</main>
</body>
</html>`;
}

const connectedHtml = (body, status = 200) => new Response(body, {status, headers:{...responseHeaders, "Content-Type":"text/html; charset=utf-8"}});

// Routes. Returns a Response, or null when the path is not ours.
async function connectedRoutes(request, env, account, url) {
  if (url.pathname === "/api/strava/webhook") return stravaWebhook(request, env, url);
  if (url.pathname !== "/connected" && url.pathname !== "/api/connected" && url.pathname !== "/api/connected/import") return null;
  const api = url.pathname.startsWith("/api/");
  if (!account) return api ? json({error:"Sign-in required"}, 401) : Response.redirect(new URL("/signin", url), 302);
  if (account.member && account.underage) return api ? json({error:"Account held by the age gate"}, 403) : connectedHtml(underagePage(account), 403);
  try {
    if (request.method === "GET") {
      if (url.pathname === "/api/connected/import") return json({error:"Method not allowed"}, 405);
      const state = await connectedState(env, account.id);
      if (api) return json({sources:CONNECTED_SOURCES.map(source => ({...source, enabled:state.flags[source.id] === true,
        methods:connectedMethods(env, source.id).map(({id, status}) => ({id, status}))})), recent:state.recent});
      const notice = url.searchParams.get("done");
      return connectedHtml(connectedPage(env, account, state, {notice:connectedNotices[notice] ? notice : null}));
    }
    if (request.method !== "POST") return api ? json({error:"Method not allowed"}, 405) : new Response("Method not allowed", {status:405, headers:responseHeaders});
    if (previewReferer(request)) return api ? json({error:"Control-room previews are read-only"}, 403)
      : connectedHtml(connectedPage(env, account, await connectedState(env, account.id), {notice:"preview"}), 403);
    // Same-origin writes only (the journal's rule).
    if (request.headers.get("Origin") !== url.origin) return api ? json({error:"Invalid request"}, 403) : new Response("Invalid request", {status:403, headers:responseHeaders});
    if (api) {
      if (url.pathname !== "/api/connected/import" || request.headers.get("Content-Type")?.split(";")[0] !== "application/json") return json({error:"Invalid request"}, 403);
      let body = null;
      try { body = await request.json(); } catch { body = null; }
      // Phase 1: the JSON path takes the manual provider only; Strava and
      // Apple Health imports arrive through their own verified paths.
      const checked = normalizeImport({...body, provider:"manual"});
      if (!checked.ok) return json({error:checked.error}, 400);
      return json(await importWorkout(env, account.id, checked.workout));
    }
    const form = await request.formData();
    const action = form.get("action");
    if (action === "flag") {
      const source = String(form.get("source") ?? "");
      if (!connectedSource(source)) return connectedHtml(connectedPage(env, account, await connectedState(env, account.id), {error:"Unknown equipment."}), 400);
      await ensureConnected(env);
      await env.DB.prepare(`INSERT INTO connected_sources (user_id, source, enabled, updated_at) VALUES (?, ?, ?, ?)
        ON CONFLICT(user_id, source) DO UPDATE SET enabled = excluded.enabled, updated_at = excluded.updated_at`)
        .bind(account.id, source, form.get("enabled") === "1" ? 1 : 0, new Date().toISOString()).run();
      return new Response(null, {status:303, headers:{...responseHeaders, "Location":"/connected?done=flag"}});
    }
    if (action === "log") {
      const checked = normalizeImport({provider:"manual", externalId:form.get("nonce"), source:form.get("source"),
        activity:form.get("activity"), date:form.get("date"), minutes:form.get("minutes"), miles:form.get("miles"), calories:form.get("calories")});
      if (!checked.ok) return connectedHtml(connectedPage(env, account, await connectedState(env, account.id), {error:checked.error}), 400);
      const result = await importWorkout(env, account.id, checked.workout);
      return new Response(null, {status:303, headers:{...responseHeaders, "Location":`/connected?done=${result.status === "imported" ? "saved" : "duplicate"}`}});
    }
    return connectedHtml(connectedPage(env, account, await connectedState(env, account.id), {error:"Unknown action."}), 400);
  } catch {
    return api ? json({error:"Connected equipment temporarily unavailable"}, 503) : new Response("Connected equipment temporarily unavailable", {status:503, headers:responseHeaders});
  }
}

// Strava webhook (https://developers.strava.com/docs/webhooks/). Off until
// STRAVA_CLIENT_ID, STRAVA_VERIFY_TOKEN and STRAVA_SUBSCRIPTION_ID are set.
// GET answers Strava's subscription challenge; POST records activity events
// for the matching subscription only (fetching the activity needs the
// member's OAuth token — Phase 2). Strava expects a 200 within 2 seconds.
async function stravaWebhook(request, env, url) {
  if (!stravaConfigured(env)) return json({error:"Strava is not connected yet"}, 503);
  if (request.method === "GET") {
    const token = url.searchParams.get("hub.verify_token") ?? "";
    const challenge = url.searchParams.get("hub.challenge") ?? "";
    if (url.searchParams.get("hub.mode") !== "subscribe" || !constantTimeEqual(token, env.STRAVA_VERIFY_TOKEN) || !/^[A-Za-z0-9_-]{1,200}$/.test(challenge)) {
      return json({error:"Forbidden"}, 403);
    }
    return json({"hub.challenge":challenge});
  }
  if (request.method !== "POST") return json({error:"Method not allowed"}, 405);
  let event = null;
  try { event = await request.json(); } catch { event = null; }
  if (String(event?.subscription_id ?? "") !== String(env.STRAVA_SUBSCRIPTION_ID)) return json({error:"Forbidden"}, 403);
  if (event.object_type !== "activity" || !["create", "update", "delete"].includes(event.aspect_type) ||
      !/^\d{1,20}$/.test(String(event.object_id ?? "")) || !/^\d{1,20}$/.test(String(event.owner_id ?? ""))) return json({ok:true, ignored:true});
  await ensureConnected(env);
  await env.DB.prepare(`INSERT OR IGNORE INTO strava_webhook_events (owner_id, object_id, aspect, event_time, received_at)
    VALUES (?, ?, ?, ?, ?)`).bind(String(event.owner_id), String(event.object_id), event.aspect_type,
    Number(event.event_time) || 0, new Date().toISOString()).run();
  return json({ok:true});
}

// Connected equipment and trackers. One place to log workouts done on home
// equipment — Echelon (bikes, rowers, Stride treadmills), Peloton,
// NordicTrack/ProForm (iFIT) and anything else — and to manage the trackers
// that bring them in.
//
// None of these brands offers an open API for outside apps, so CGA connects
// through the hubs they already write to: Apple Health and Health Connect
// (src/integrations/healthHub.ts, inside the CGA phone app) and Strava
// (worker/strava.mjs, off until its secrets are set). Workout files and the
// quick log work everywhere. Every source is stored by worker/tracker-hub.mjs,
// which also decides which record counts when two describe one session.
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
const connectedSource = id => CONNECTED_SOURCES.find(source => source.id === id) ?? null;

// How each source reaches CGA, and whether that path is live. Shown on the
// page so members know exactly what works today.
function connectedMethods(env, sourceId) {
  const hubs = sourceId === "other" ? [] : [
    {id:"healthkit", name:"Apple Health", status:"soon", note:"Coming with the CGA phone app."},
    {id:"strava", name:"Strava", status:stravaReady(env) ? "ready" : "soon",
      note:stravaReady(env) ? "Connect your Strava account." : "Coming soon."}
  ];
  return [...hubs, {id:"manual", name:"Quick log", status:"ready", note:"Log a session by hand below."}];
}

// One quick-log entry -> canonical input. {ok:true, input} or {ok:false, error}.
// The id is the form's nonce, so a double tap stores once and a new form logs
// a new session.
function quickLogInput(fields) {
  if (!connectedSource(String(fields?.source ?? ""))) return {ok:false, error:"Choose where the workout came from."};
  if (!/^[A-Za-z0-9_-]{6,80}$/.test(String(fields.externalId ?? "").trim())) return {ok:false, error:"Missing workout id."};
  if (!CONNECTED_ACTIVITIES.some(([id]) => id === fields.activity)) return {ok:false, error:"Choose the activity."};
  const number = (value, min, max) => value === undefined || value === null || value === "" ? null :
    Number(value) >= min && Number(value) <= max ? Number(value) : NaN;
  const minutes = number(fields.minutes, 1, 360), miles = number(fields.miles, 0, 200), calories = number(fields.calories, 0, 5000);
  if (!minutes) return {ok:false, error:"Minutes must be between 1 and 360."};
  if (Number.isNaN(miles)) return {ok:false, error:"Distance must be between 0 and 200 miles."};
  if (Number.isNaN(calories)) return {ok:false, error:"Calories must be between 0 and 5000."};
  return {ok:true, input:{externalId:String(fields.externalId).trim(), sport:fields.activity, date:String(fields.date ?? ""), startedAt:fields.startedAt || null,
    durationS:minutes * 60, distanceM:miles === null ? null : miles * 1609.344, calories, originApp:fields.source}};
}
async function saveQuickLog(env, userId, fields) {
  const checked = quickLogInput(fields);
  if (!checked.ok) return checked;
  const {results:[result]} = await importWorkouts(env, userId, "manual", [checked.input], {commit:true});
  return result.status === "rejected" ? {ok:false, error:result.error} : {ok:true, status:result.status === "updated" ? "duplicate" : "imported"};
}

async function connectedState(env, userId) {
  await ensureConnected(env);
  const flags = Object.fromEntries((await env.DB.prepare("SELECT source, enabled FROM connected_sources WHERE user_id = ?")
    .bind(userId).all()).results.map(row => [row.source, row.enabled === 1]));
  const {rows, priority} = await trackerConnections(env, userId);
  const recent = trackerCore.resolveWorkouts(await loadWorkouts(env, userId), priority).slice(0, 20).map(({workout:w, sources}) => ({
    provider:w.source, source:w.origin_app, activity:w.sport, workout_date:w.workout_date, duration_s:w.duration_s,
    distance_m:w.distance_m, calories:w.calories, sources}));
  const trackers = priority.map(source => {
    const row = rows.find(r => r.source === source);
    const status = source === "strava" && !stravaReady(env) ? "unavailable" : ["file_import", "manual"].includes(source) ? "ready" : row?.status ?? "none";
    return {source, name:TRACKER_LABELS[source], status, lastSyncAt:row?.last_sync_at ?? null};
  });
  return {flags, recent, trackers};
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
.trackers{list-style:none;margin:0 0 18px;padding:0}
.trackers>li{background:#14263B;border:1px solid #45607A;border-radius:10px;padding:14px 16px;margin:0 0 10px}
.trackers .top{display:flex;align-items:center;justify-content:space-between;gap:8px}
.trackers strong{color:var(--brand)}
.trackers small,.log small{display:block;color:#B8CADB;font-size:.88rem;line-height:1.4}
.trackers form,.trackers .top div{display:flex;gap:6px;margin:0}
.trackers button{min-height:44px;min-width:44px;border:1px solid #45607A;border-radius:10px;background:transparent;color:#f5f7fa;font:inherit;padding:0 14px;cursor:pointer}
.trackers button:disabled{opacity:.35;cursor:default}
.trackers .actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:10px}
.trackers .actions button.primary{background:var(--brand);border-color:var(--brand);color:#0B1A2B;font-weight:800}
.trackers [hidden],.log [hidden]{display:none}
.log input[type=file]{padding:10px}
`;
const connectedNotices = {
  saved:"Saved. That workout is in your log.", duplicate:"Already logged — that workout was not added twice.",
  flag:"Updated your equipment list.", priority:"Priority updated.", disconnected:"Disconnected. The workouts it brought in were removed from CGA.",
  import:"Imported. Sessions you had already logged are counted once.", sync:"Synced. Sessions you had already logged are counted once.",
  "strava-connected":"Strava is connected. New activities will appear here.", "strava-denied":"Strava wasn’t connected.",
  "strava-expired":"That Strava link expired. Try connecting again.", "strava-failed":"Strava didn’t finish connecting. Try again in a moment.",
  "strava-scope":"CGA needs permission to view your activities. Try again and leave that box ticked.",
  "strava-taken":"That Strava account is already connected to another CGA account.", preview:"Control-room previews are read-only — nothing was saved."
};
const trackerNotes = {
  apple_health:"Workouts from your iPhone and Apple Watch, including apps that save to Apple Health. Connect from the CGA iPhone app.",
  health_connect:"Workouts from Android phones and watches. Needs the CGA Android app, which isn’t out yet.",
  strava:"New Strava activities. Strava lets CGA keep them for up to 7 days.",
  file_import:"GPX, TCX or CSV files. Add one below.",
  manual:"Sessions you type in below."
};
const connectedProofField=context=>`<input type="hidden" name="accountContext" value="${esc(context)}">`;
function trackerRow(tracker, index, count, context) {
  const {source, name, status, lastSyncAt} = tracker, phone = source === "apple_health" || source === "health_connect";
  const label = {unavailable:"Not available yet", ready:"Ready", none:"Not connected", connected:"Connected", revoking:"Disconnecting"}[status];
  const move = (direction, arrow, off) => `<button type="submit" name="direction" value="${direction}" aria-label="Move ${esc(name)} ${direction}"${off ? " disabled" : ""}>${arrow}</button>`;
  return `<li>
<div class="top"><div><span>${index + 1}.</span><strong>${esc(name)}</strong></div>
<form method="post" action="/connected">${connectedProofField(context)}<input type="hidden" name="action" value="priority"><input type="hidden" name="source" value="${source}">${move("up", "↑", index === 0)}${move("down", "↓", index === count - 1)}</form></div>
<small><b>${label}</b>${lastSyncAt ? ` · last update <time datetime="${esc(lastSyncAt)}">${esc(lastSyncAt.slice(0, 10))}</time>` : ""}<br>${trackerNotes[source]}</small>
${phone ? `<div id="hub-${source}" hidden><small data-status role="status"></small><div class="actions"><button type="button" class="primary" data-sync hidden>${status === "connected" ? "Sync now" : "Connect"}</button><button type="button" data-settings hidden>Manage access</button><button type="button" data-why hidden>Why CGA asks</button></div></div>` : ""}
${source === "strava" && status === "none" ? `<div class="actions"><form method="get" action="/api/integrations/strava/auth"><button type="submit" class="primary">Connect with Strava</button></form></div>` : ""}
${status === "connected" ? `<div class="actions"><form method="post" action="${source === "strava" ? "/api/integrations/strava/revoke" : "/connected"}">${connectedProofField(context)}<input type="hidden" name="action" value="disconnect"><input type="hidden" name="source" value="${source}"><button type="submit">Disconnect and remove its workouts</button></form></div>` : ""}
</li>`;
}
function connectedPage(env, account, state, {context = "", notice = null, error = null, today = new Date().toISOString().slice(0, 10)} = {}) {
  const sourceName = id => connectedSource(id)?.name ?? id;
  const activityName = id => CONNECTED_ACTIVITIES.find(([key]) => key === id)?.[1] ?? {swim:"Swim", hiit:"HIIT", yoga:"Yoga or stretch"}[id] ?? id;
  const cameFrom = row => row.provider === "manual" ? sourceName(row.source) : TRACKER_LABELS[row.provider] + (row.source ? ` (${row.source})` : "");
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#0C1828">
<meta name="account-context" content="${esc(context)}">
<title>Connected equipment and trackers · CGA Athletics</title>
<style>${pickerStyle}${connectedStyle}</style>
</head>
<body>
<main>
<h1>Connected equipment</h1>
<p>Log the workouts you do on your home equipment, all in one place. A quick log takes about ten seconds, or add a workout file.</p>
${notice ? `<p class="notice" role="status">${esc(connectedNotices[notice] ?? "")}</p>` : ""}
${error ? `<p class="notice" role="alert"><strong>${esc(error)}</strong></p>` : ""}
<h2 id="trackers">Connected trackers &amp; priority</h2>
<p>If two trackers record the same session, CGA counts it once and uses the one higher on this list.</p>
<ol class="trackers">${state.trackers.map((tracker, i) => trackerRow(tracker, i, state.trackers.length, context)).join("")}</ol>
<section class="log" aria-labelledby="file-heading">
<h2 id="file-heading">Import a workout file</h2>
<label>GPX, TCX or CSV<input type="file" id="tracker-file" accept=".gpx,.tcx,.csv,.fit,text/csv"></label>
<small id="tracker-file-status" role="status">You’ll see what’s inside before anything is saved.</small>
<ul class="recent" id="tracker-preview"></ul>
<button type="button" id="tracker-save" hidden>Save these workouts</button>
</section>
<h2>Your equipment</h2>
${CONNECTED_SOURCES.map(source => {
  const on = state.flags[source.id] === true;
  return `<section class="source" aria-label="${esc(source.name)}">
<strong>${esc(source.name)}</strong><div class="products">${esc(source.products)}</div>
<ul class="methods">${connectedMethods(env, source.id).map(method =>
  `<li><span>${esc(method.name)}</span><span class="${method.status}">${method.status === "ready" ? "Ready" : "Coming soon"}</span></li>`).join("")}</ul>
<form method="post" action="/connected">${connectedProofField(context)}<input type="hidden" name="action" value="flag"><input type="hidden" name="source" value="${esc(source.id)}">
<input type="hidden" name="enabled" value="${on ? "0" : "1"}">
<button type="submit" class="${on ? "off" : ""}" aria-pressed="${on}">${on ? "✓ I use this — remove" : "I use this"}</button></form>
</section>`;
}).join("\n")}
<form class="log" method="post" action="/connected">${connectedProofField(context)}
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
<h2>Recent workouts from your trackers</h2>
${state.recent.length ? `<ul class="recent">${state.recent.map(row => `<li><span><strong>${esc(activityName(row.activity))}</strong> · ${esc(cameFrom(row))}</span><span>${esc(row.workout_date)} · ${Math.round(row.duration_s / 60)} min${row.distance_m ? ` · ${(row.distance_m / 1609.344).toFixed(1)} mi` : ""}</span></li>`).join("")}</ul>`
  : `<p>Nothing here yet.</p>`}
<p><a href="/">Back to my training</a></p>
</main>
<script type="module" src="/integrations/trackersPage.js"></script>
</body>
</html>`;
}

const connectedHtml = (body, status = 200) => new Response(body, {status, headers:{...responseHeaders, "Content-Type":"text/html; charset=utf-8"}});

// Routes. Returns a Response, or null when the path is not ours.
async function connectedRoutes(request, env, account, url, ctx) {
  if (url.pathname.startsWith("/api/integrations/") || url.pathname === "/api/strava/webhook") {
    try {
      const response = url.pathname === "/api/integrations/import" ? await importRoute(request, env, account, url)
        : await stravaRoutes(request, env, account, url, ctx);
      return response ?? json({error:"Not found"}, 404);
    } catch (error) {
      console.error("integration route", url.pathname, String(error?.message ?? error).slice(0, 200));
      return json({error:"Tracker connections are temporarily unavailable"}, 503);
    }
  }
  if (url.pathname !== "/connected" && url.pathname !== "/api/connected" && url.pathname !== "/api/connected/import") return null;
  const api = url.pathname.startsWith("/api/");
  if (!account) return api ? json({error:"Sign-in required"}, 401) : Response.redirect(new URL("/signin", url), 302);
  if (account.member && account.underage) return api ? json({error:"Account held by the age gate"}, 403) : connectedHtml(underagePage(account), 403);
  try {
    if (request.method === "GET") {
      if (url.pathname === "/api/connected/import") return json({error:"Method not allowed"}, 405);
      if(api&&previewReferer(request))return json({error:"Control-room previews are read-only"},403);
      if(api&&!await checkedAccountContext(request,env,account))return accountContextError();
      const state = await connectedState(env, account.id);
      if (api) return json({sources:CONNECTED_SOURCES.map(source => ({...source, enabled:state.flags[source.id] === true,
        methods:connectedMethods(env, source.id).map(({id, status}) => ({id, status}))})), trackers:state.trackers, recent:state.recent});
      const notice = url.searchParams.get("done");
      return connectedHtml(connectedPage(env, account, state, {context:await accountContextFor(request,env,account),notice:connectedNotices[notice] ? notice : null}));
    }
    if (request.method !== "POST") return api ? json({error:"Method not allowed"}, 405) : new Response("Method not allowed", {status:405, headers:responseHeaders});
    if (previewReferer(request)) return json({error:"Control-room previews are read-only"}, 403);
    // Same-origin writes only (the journal's rule).
    if (request.headers.get("Origin") !== url.origin) return api ? json({error:"Invalid request"}, 403) : new Response("Invalid request", {status:403, headers:responseHeaders});
    if (api) {
      if (url.pathname !== "/api/connected/import" || request.headers.get("Content-Type")?.split(";")[0] !== "application/json") return json({error:"Invalid request"}, 403);
      if(!await checkedAccountContext(request,env,account))return accountContextError();
      let body = null;
      try { body = await request.json(); } catch { body = null; }
      // This path is the quick log only, whatever provider the body claims.
      const saved = await saveQuickLog(env, account.id, body);
      return saved.ok ? json({status:saved.status}) : json({error:saved.error}, 400);
    }
    if(request.headers.get("Content-Type")?.split(";")[0]!=="application/x-www-form-urlencoded")return new Response("Invalid request",{status:403,headers:responseHeaders});
    const form = await request.formData();
    if(!await checkedAccountContext(request,env,account,form.get("accountContext")))return connectedHtml(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Account changed · CGA Athletics</title><style>${pickerStyle}</style></head><body><main><h1>Account changed</h1><p>Nothing was saved or removed. Return to the same signed-in account to continue.</p><a class="finder-link" href="/">Return to training</a><a class="finder-link" href="/connected">Open connected equipment</a><a class="finder-link" href="https://cgaathletics.fit/support">Contact CGA Support</a></main></body></html>`,409);
    const context=await accountContextFor(request,env,account);
    const action = form.get("action");
    if (action === "flag") {
      const source = String(form.get("source") ?? "");
      if (!connectedSource(source)) return connectedHtml(connectedPage(env, account, await connectedState(env, account.id), {context,error:"Unknown equipment."}), 400);
      await ensureConnected(env);
      await env.DB.prepare(`INSERT INTO connected_sources (user_id, source, enabled, updated_at) VALUES (?, ?, ?, ?)
        ON CONFLICT(user_id, source) DO UPDATE SET enabled = excluded.enabled, updated_at = excluded.updated_at`)
        .bind(account.id, source, form.get("enabled") === "1" ? 1 : 0, new Date().toISOString()).run();
      return new Response(null, {status:303, headers:{...responseHeaders, "Location":"/connected?done=flag"}});
    }
    if (action === "log") {
      const saved = await saveQuickLog(env, account.id, {externalId:form.get("nonce"), source:form.get("source"),
        activity:form.get("activity"), date:form.get("date"), minutes:form.get("minutes"), miles:form.get("miles"), calories:form.get("calories")});
      if (!saved.ok) return connectedHtml(connectedPage(env, account, await connectedState(env, account.id), {context,error:saved.error}), 400);
      return new Response(null, {status:303, headers:{...responseHeaders, "Location":`/connected?done=${saved.status === "imported" ? "saved" : "duplicate"}`}});
    }
    if (action === "priority" || action === "disconnect") {
      const source = String(form.get("source") ?? "");
      await ensureConnected(env);
      if (action === "priority") await moveTrackerPriority(env, account.id, source, form.get("direction") === "up" ? "up" : "down");
      else if (source !== "strava") await removeTracker(env, account.id, source);
      return new Response(null, {status:303, headers:{...responseHeaders, "Location":`/connected?done=${action === "priority" ? "priority" : "disconnected"}`}});
    }
    return connectedHtml(connectedPage(env, account, await connectedState(env, account.id), {context,error:"Unknown action."}), 400);
  } catch {
    return api ? json({error:"Connected equipment temporarily unavailable"}, 503) : new Response("Connected equipment temporarily unavailable", {status:503, headers:responseHeaders});
  }
}

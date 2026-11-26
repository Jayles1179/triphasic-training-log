const mediaTypes = {
  ".js":"text/javascript; charset=utf-8",
  ".css":"text/css; charset=utf-8",
  "/":"text/html; charset=utf-8"
};
const sessionKeys = /^(?:[0-9]|1[0-6])-[0-3]$/;
const dateKeys = /^\d{4}-\d{2}-\d{2}$/;
const exerciseKeys = /^[a-z][a-z0-9:-]{0,110}$/;
const setKeys = /^\d{1,2}$/;
const text = value => typeof value === "string" && value.length <= 12000;
const numeric = value => (typeof value === "number" || (typeof value === "string" &&
  /^(?:\d+(?:\.\d+)?|\.\d+)$/.test(value))) && Number.isFinite(Number(value));
const metric = value => value === "" || numeric(value);
const date = value => typeof value === "string" && /^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(value);
const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
const members = (value, accepts) => object(value) && Object.entries(value)
  .every(([key, entry]) => accepts(key, entry));
const dictionary = (value, keys, check) => members(value, (key, entry) => keys.test(key) && (entry === null || check(entry)));
const safeRecord = (value, fields) => members(value, (key, entry) =>
  Object.hasOwn(fields, key) && (entry === null || fields[key](entry)));
const set = value => safeRecord(value, {load:metric, value:metric, rpe:metric, done:value=>typeof value==="boolean"});
const exercise = value => dictionary(value, setKeys, set);
const session = value => safeRecord(value, {
  sets:value => dictionary(value, exerciseKeys, exercise),
  swaps:value => dictionary(value, exerciseKeys, entry => typeof entry === "string" && exerciseKeys.test(entry)),
  note:text, duration:metric, finished:date, workoutStartedAt:numeric, workoutElapsedMs:numeric, volumeVersion:numeric
});
const conditioning = value => safeRecord(value, {
  plan:text, activity:text, minutes:metric, miles:metric, rpe:metric, note:text, finished:date,
  week:value => metric(value) && Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) < 17
});
const validPatch = value => members(value, (key, entry) =>
  key === "sessions" ? dictionary(entry, sessionKeys, session) :
  key === "conditioning" && dictionary(entry, dateKeys, conditioning));

const responseHeaders = {"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
const json = (body, status = 200) => Response.json(body, {status, headers:responseHeaders});
const maxPatchBytes = 512 * 1024;

// --- PIN gate (Cloudflare hosting) ---------------------------------------
// Identity no longer comes from ChatGPT Sites. The journal belongs to one
// fixed account; a PIN (env.APP_PIN, a Worker secret) signs in once and the
// worker sets a long-lived session cookie whose value is an HMAC of the
// account id under env.SESSION_SECRET (also a secret). Neither secret ever
// appears in source. If either secret is unset the gate fails closed.
const ACCOUNT_ID = "jason";
const SESSION_COOKIE = "triphasic_session";
const SESSION_MAX_AGE = 15552000; // 180 days
const textEncoder = new TextEncoder();

function constantTimeEqual(a, b) {
  const left = textEncoder.encode(String(a ?? ""));
  const right = textEncoder.encode(String(b ?? ""));
  let diff = left.length ^ right.length;
  const length = Math.max(left.length, right.length);
  for (let i = 0; i < length; i++) diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  return diff === 0;
}
const base64url = bytes => btoa(String.fromCharCode(...new Uint8Array(bytes)))
  .replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
async function sessionCookieValue(secret) {
  const key = await crypto.subtle.importKey("raw", textEncoder.encode(secret),
    {name:"HMAC", hash:"SHA-256"}, false, ["sign"]);
  return base64url(await crypto.subtle.sign("HMAC", key, textEncoder.encode(ACCOUNT_ID)));
}
function cookieValue(request, name) {
  for (const part of (request.headers.get("Cookie") ?? "").split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}
async function signedIn(request, env) {
  if (!env.APP_PIN || !env.SESSION_SECRET) return false;
  const value = cookieValue(request, SESSION_COOKIE);
  return value !== null && constantTimeEqual(value, await sessionCookieValue(env.SESSION_SECRET));
}
const signinPage = failed => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#101318">
<title>Sign in · Triphasic Training Log</title>
<style>
:root{color-scheme:dark;font:16px/1.48 system-ui,-apple-system,sans-serif}
*{box-sizing:border-box}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#101318;color:#f5f7fa;padding:20px}
main{width:min(340px,100%);background:#1a2029;border:1px solid #445064;border-radius:10px;padding:24px 22px}
h1{font-size:1.25rem;margin:0 0 6px;letter-spacing:-.02em}
p{color:#c0c9d6;margin:0 0 16px;font-size:.94rem}
.error{color:#ff998a}
label{display:grid;gap:6px;color:#c0c9d6;font-size:.9rem;margin-bottom:14px}
input{color:#f5f7fa;background:#121720;border:1px solid #718097;border-radius:5px;padding:10px;min-height:47px;font-size:1.05rem;width:100%}
button{width:100%;min-height:47px;border-radius:6px;border:1px solid #ff956c;background:#ff956c;color:#151922;font:inherit;font-weight:750;cursor:pointer}
</style>
</head>
<body>
<main>
<h1>Triphasic Training Log</h1>
<p>Enter your PIN to open your training log.</p>
${failed ? '<p class="error" role="alert">That PIN didn\'t match. Try again.</p>' : ""}
<form method="post" action="/signin">
<label>PIN<input name="pin" type="password" autocomplete="current-password" required autofocus></label>
<button type="submit">Sign in</button>
</form>
</main>
</body>
</html>`;
async function signin(request, env, url) {
  if (request.method === "GET") {
    return new Response(signinPage(false), {headers:{...responseHeaders, "Content-Type":"text/html; charset=utf-8"}});
  }
  if (request.method !== "POST") return json({error:"Method not allowed"}, 405);
  if (!env.APP_PIN || !env.SESSION_SECRET) return json({error:"Sign-in is not configured"}, 503);
  let pin = "";
  try {
    pin = (await request.formData()).get("pin") ?? "";
  } catch {
    pin = "";
  }
  if (!constantTimeEqual(pin, env.APP_PIN)) {
    return new Response(signinPage(true), {status:401, headers:{...responseHeaders, "Content-Type":"text/html; charset=utf-8"}});
  }
  const cookie = SESSION_COOKIE + "=" + await sessionCookieValue(env.SESSION_SECRET) +
    "; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=" + SESSION_MAX_AGE;
  return new Response(null, {status:303, headers:{...responseHeaders, "Location":"/", "Set-Cookie":cookie}});
}

async function journal(request, env, userId, url) {
  if (request.method === "GET") {
    const row = await env.DB.prepare("SELECT data FROM training_logs WHERE user_id = ?").bind(userId).first();
    return json(row ? JSON.parse(row.data) : {sessions:{}, conditioning:{}});
  }
  if (request.method !== "PATCH") return json({error:"Method not allowed"}, 405);
  if (request.headers.get("Origin") !== url.origin ||
      request.headers.get("Content-Type")?.split(";")[0] !== "application/json") {
    return json({error:"Invalid request"}, 403);
  }
  const reader = request.body?.getReader();
  if (!reader) return json({error:"Missing request body"}, 400);
  const decoder = new TextDecoder();
  let source = "";
  let bytes = 0;
  while (true) {
    const {done, value} = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > maxPatchBytes) {
      await reader.cancel();
      return json({error:"Journal update is too large"}, 413);
    }
    source += decoder.decode(value, {stream:true});
  }
  let patch;
  try {
    patch = JSON.parse(source + decoder.decode());
  } catch {
    return json({error:"Invalid JSON"}, 400);
  }
  if (!validPatch(patch)) return json({error:"Invalid journal fields"}, 400);
  const row = await env.DB.prepare(`
    INSERT INTO training_logs (user_id, data) VALUES (?, json_patch('{}', ?))
    ON CONFLICT(user_id) DO UPDATE SET data = json_patch(training_logs.data, ?)
    RETURNING data
  `).bind(userId, JSON.stringify(patch), JSON.stringify(patch)).first();
  return json(JSON.parse(row.data));
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/signin") return signin(request, env, url);
    const authed = await signedIn(request, env);
    if (url.pathname === "/api/journal") {
      if (!authed) return json({error:"Sign-in required"}, 401);
      try {
        return await journal(request, env, ACCOUNT_ID, url);
      } catch {
        return json({error:"Journal temporarily unavailable"}, 503);
      }
    }
    if (!Object.hasOwn(assets, url.pathname)) return new Response("Not found", {status:404});
    if (url.pathname === "/" && !authed) {
      return Response.redirect(new URL("/signin", url));
    }
    const content = url.pathname === "/" ?
      assets["/"].replace("__JOURNAL_ACCOUNT__", encodeURIComponent(ACCOUNT_ID)) : assets[url.pathname];
    const type = url.pathname === "/" ? "/" : url.pathname.slice(url.pathname.lastIndexOf("."));
    return new Response(content, {headers:{...responseHeaders, "Content-Type":mediaTypes[type]}});
  }
};

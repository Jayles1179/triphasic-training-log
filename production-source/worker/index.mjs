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
  note:text, duration:metric, finished:date, workoutStartedAt:numeric, workoutElapsedMs:numeric, volumeVersion:numeric,
  // RPE-template session stamps (optional; only the rpe program writes
  // them). The field set stays closed for everyone: unknown fields are
  // still rejected.
  readiness:value => metric(value) && Number(value) >= 1 && Number(value) <= 10,
  band:value => ["high", "mid", "low"].includes(value),
  anchor:value => ["squat", "press", "hinge", "conditioning"].includes(value),
  downgrade:value => typeof value === "string" && /^(high|mid|low)(>(high|mid|low))+$/.test(value),
  // Conditioning modality (v2): only rpe conditioning records carry it —
  // the modality the Day 4 mini-day was trained on.
  modality:value => ["treadmill", "bike", "rower"].includes(value),
  block:value => metric(value) && Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= 99,
  blockWeek:value => metric(value) && Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= 4,
  // Session average RPE: the finish flow stamps the mean of the session's
  // logged set RPEs beside the duration, on every program's records. A
  // plain metric in RPE range; records finished before the stamp existed
  // simply don't carry it.
  avgRpe:value => metric(value) && Number(value) >= 1 && Number(value) <= 10,
  // Adaptive Readiness stamps (RPE v5; only the rpe program writes them).
  // The check-in's three measurements stay distinct fields; sleepHours is
  // optional (absent or null when not entered); fatigue is a bounded list
  // of flagged areas, each sore or pain. computedScore is the formula's
  // 3-30 output after the sleep adjustment; computedBand is the band the
  // check-in produced, stamped once and never overwritten. adaptations
  // lists every fatigue easing applied at deploy; whyLine is the sentence
  // shown with it. The field set stays closed for everyone.
  checkin:value => safeRecord(value, {
    workdayRpe:value => metric(value) && Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= 10,
    energy:value => metric(value) && Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= 10,
    soreness:value => metric(value) && Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= 10,
    sleepHours:value => metric(value) && Number(value) >= 0 && Number(value) <= 12,
    fatigue:value => Array.isArray(value) && value.length <= 9 && value.every(flag => safeRecord(flag, {
      area:value => ["quads", "hamstrings", "lowback", "chest", "shoulders", "upperback", "grip", "calves", "fullbody"].includes(value),
      kind:value => ["sore", "pain"].includes(value)
    }))
  }),
  computedScore:value => metric(value) && Number(value) >= 3 && Number(value) <= 30,
  computedBand:value => ["high", "mid", "low"].includes(value),
  adaptations:value => Array.isArray(value) && value.length <= 6 && value.every(entry => safeRecord(entry, {
    slot:value => ["squat", "hinge", "press", "pull", "carry", "finisher"].includes(value),
    step:value => metric(value) && Number.isInteger(Number(value)) && Number(value) >= 1 && Number(value) <= 4,
    kind:value => ["sore", "pain"].includes(value),
    reason:value => typeof value === "string" && value.length > 0 && value.length <= 80
  })),
  whyLine:value => typeof value === "string" && value.length > 0 && value.length <= 400
});
const conditioning = value => safeRecord(value, {
  plan:text, activity:text, minutes:metric, miles:metric, rpe:metric, note:text, finished:date,
  week:value => metric(value) && Number.isInteger(Number(value)) && Number(value) >= 0 && Number(value) < 17
});
const validPatch = value => members(value, (key, entry) =>
  key === "sessions" ? dictionary(entry, sessionKeys, session) :
  key === "conditioning" ? dictionary(entry, dateKeys, conditioning) :
  // Optional program stamps (v23): journal.js stamps the saved document
  // with the loaded program module's name and version so the backend
  // record says which program produced it. Strings only, still closed
  // to every other root field.
  (key === "program" || key === "programVersion") &&
    typeof entry === "string" && entry.length > 0 && entry.length <= 64);

const responseHeaders = {"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"};
const json = (body, status = 200) => Response.json(body, {status, headers:responseHeaders});
const maxPatchBytes = 512 * 1024;

// --- PIN gate (Cloudflare hosting) ---------------------------------------
// Identity no longer comes from ChatGPT Sites. The app has a small fixed
// set of accounts, each with its own PIN (a Worker secret), its own row in
// training_logs, and its own program. A correct PIN signs in once and the
// worker sets a long-lived session cookie whose value is an HMAC of the
// account id under env.SESSION_SECRET (also a secret); the cookie therefore
// names the account on every later request, and /api/journal only ever
// touches that account's row. Neither secret ever appears in source. An
// account whose PIN secret is unset is skipped entirely — it cannot sign
// in and its cookies do not validate — so the gate fails closed per
// account, and if SESSION_SECRET is unset nothing validates at all.
// Jason's account id stays "jason" and his PIN stays APP_PIN, so his
// existing cookie (HMAC of "jason") keeps working unchanged.
const ACCOUNTS = [
  {id:"jason", pinEnv:"APP_PIN", program:"triphasic"},
  {id:"megan", pinEnv:"MEGAN_PIN", program:"megan"},
  {id:"rpe", pinEnv:"RPE_PIN", program:"rpe"}
];
// Per-program shell text: the served page loads the account's program
// module and carries its titles. The triphasic values reproduce the
// pre-multi-account page byte for byte.
const PROGRAM_PAGES = {
  triphasic:{script:"program.js", title:"Triphasic Training Log",
    description:"Log and progress your 17-week strength and power program.",
    eyebrow:"17-WEEK TRAINING PLAN", heading:"Strength &amp; Power",
    blurb:"Triphasic, unload, then hypertrophy, strength and power.",
    brand:'TRIPHASIC<span class="brand-light"> / TRAINING LOG</span>', brandLabel:"Triphasic workouts",
    themeColor:"#101318", attrs:""},
  megan:{script:"program-megan.js", title:"Megan's Training Log",
    description:"Log and progress your 8-week toning and strength program.",
    eyebrow:"8-WEEK TRAINING PLAN", heading:"Tone & Strength",
    blurb:"Foundation, build and peak, then unload — three lifting days plus treadmill work.",
    brand:'TRIPHASIC<span class="brand-light"> / TRAINING LOG</span>', brandLabel:"Triphasic workouts",
    themeColor:"#9333ea", attrs:' data-program="megan"'},
  rpe:{script:"program-rpe.js", title:"RPE Training Log",
    description:"A readiness-based full-body training template: score the day, train the tier it deploys.",
    eyebrow:"RPE TRAINING TEMPLATE", heading:"Train by Feel",
    blurb:"Full-body sessions built around one rotating anchor lift. Every day starts with a readiness score — the score deploys the tier, and every working set is capped by RPE.",
    brand:'RPE<span class="brand-light"> TRAINING</span>', brandLabel:"RPE Training workouts",
    themeColor:"#101318", attrs:""}
};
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
async function sessionCookieValue(secret, accountId) {
  const key = await crypto.subtle.importKey("raw", textEncoder.encode(secret),
    {name:"HMAC", hash:"SHA-256"}, false, ["sign"]);
  return base64url(await crypto.subtle.sign("HMAC", key, textEncoder.encode(accountId)));
}
function cookieValue(request, name) {
  for (const part of (request.headers.get("Cookie") ?? "").split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}
// The account a request belongs to, from its session cookie — or null.
// Only accounts whose PIN secret is set can match.
async function accountForRequest(request, env) {
  if (!env.SESSION_SECRET) return null;
  const value = cookieValue(request, SESSION_COOKIE);
  if (value === null) return null;
  for (const account of ACCOUNTS) {
    if (!env[account.pinEnv]) continue;
    if (constantTimeEqual(value, await sessionCookieValue(env.SESSION_SECRET, account.id))) return account;
  }
  return null;
}
// The app shell for one account: its id and program are injected (the
// front end reads them from the meta tags), and the program script tag
// and page text point at the account's program. The theme hook is part
// of the same fill: each program names its browser theme-color, and
// Megan's shell alone carries data-program="megan" on <html>, which is
// what her light theme in style.css scopes to. The header brand is part
// of the fill too (RPE v3): the RPE shell's brand reads "RPE TRAINING";
// the triphasic and megan fills carry the original brand markup, so
// their shells stay byte for byte what they were. The triphasic values
// (empty attrs, #101318) reproduce the pre-theme shell byte for byte.
function shellFor(account) {
  const page = PROGRAM_PAGES[account.program] ?? PROGRAM_PAGES.triphasic;
  return assets["/"]
    .replace("__JOURNAL_ACCOUNT__", encodeURIComponent(account.id))
    .replace("__PROGRAM_ID__", account.program)
    .replace("__PROGRAM_SCRIPT__", page.script)
    .replace("__THEME_COLOR__", page.themeColor)
    .replace("__HTML_ATTRS__", page.attrs)
    .replace("__BRAND_LABEL__", page.brandLabel)
    .replace("__BRAND__", page.brand)
    .replace("__APP_TITLE__", page.title)
    .replace("__APP_DESCRIPTION__", page.description)
    .replace("__HERO_EYEBROW__", page.eyebrow)
    .replace("__HERO_HEADING__", page.heading)
    .replace("__HERO_BLURB__", page.blurb);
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
  const candidates = ACCOUNTS.filter(account => env[account.pinEnv]);
  if (!env.SESSION_SECRET || !candidates.length) return json({error:"Sign-in is not configured"}, 503);
  let pin = "";
  try {
    pin = (await request.formData()).get("pin") ?? "";
  } catch {
    pin = "";
  }
  // Compare against every configured account's PIN (no early exit, so the
  // timing does not say which account a near-miss belonged to).
  let matched = null;
  for (const account of candidates) {
    if (constantTimeEqual(pin, env[account.pinEnv])) matched ??= account;
  }
  if (!matched) {
    return new Response(signinPage(true), {status:401, headers:{...responseHeaders, "Content-Type":"text/html; charset=utf-8"}});
  }
  const cookie = SESSION_COOKIE + "=" + await sessionCookieValue(env.SESSION_SECRET, matched.id) +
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

// --- Client survey (feedback) --------------------------------------------
// POST /api/feedback stores one survey submission per call under the
// signed-in account: the five tap answers (closed sets — the same lists
// the front end offers in app.js; keep them in step) and one brief
// opinion line for recommendations and error reports. The table is
// created on first use, so no console step is needed. Nothing here reads
// submissions back; the owner reads them from the database.
const FEEDBACK_OPTIONS = {
  feel:["Smooth","About right","Too much tapping"],
  match:["Yes","Mostly","No"],
  goal:["Clearly","Somewhat","Not yet"],
  length:["Too long","About right","Too short"],
  rest:["Too long","About right","Too short"]
};
const validFeedback = value => {
  if (!object(value)) return false;
  const {answers, opinion} = value;
  if (!object(answers)) return false;
  if (!Object.entries(answers).every(([key, entry]) =>
    Object.hasOwn(FEEDBACK_OPTIONS, key) && FEEDBACK_OPTIONS[key].includes(entry))) return false;
  if (opinion !== undefined && (typeof opinion !== "string" || opinion.length > 500)) return false;
  return Object.keys(answers).length > 0 || (opinion ?? "").trim().length > 0;
};
async function feedback(request, env, userId, url) {
  if (request.method !== "POST") return json({error:"Method not allowed"}, 405);
  if (request.headers.get("Origin") !== url.origin ||
      request.headers.get("Content-Type")?.split(";")[0] !== "application/json") {
    return json({error:"Invalid request"}, 403);
  }
  const source = await request.text();
  if (textEncoder.encode(source).length > 8192) return json({error:"Feedback is too large"}, 413);
  let body;
  try {
    body = JSON.parse(source);
  } catch {
    return json({error:"Invalid JSON"}, 400);
  }
  if (!validFeedback(body)) return json({error:"Invalid feedback fields"}, 400);
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS feedback (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id TEXT NOT NULL, created_at TEXT NOT NULL,
    answers TEXT NOT NULL, opinion TEXT NOT NULL DEFAULT '')`).run();
  await env.DB.prepare("INSERT INTO feedback (user_id, created_at, answers, opinion) VALUES (?, ?, ?, ?)")
    .bind(userId, new Date().toISOString(), JSON.stringify(body.answers), (body.opinion ?? "").trim()).run();
  return json({ok:true});
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/signin") return signin(request, env, url);
    const account = await accountForRequest(request, env);
    if (url.pathname === "/api/journal") {
      if (!account) return json({error:"Sign-in required"}, 401);
      try {
        return await journal(request, env, account.id, url);
      } catch {
        return json({error:"Journal temporarily unavailable"}, 503);
      }
    }
    if (url.pathname === "/api/feedback") {
      if (!account) return json({error:"Sign-in required"}, 401);
      try {
        return await feedback(request, env, account.id, url);
      } catch {
        return json({error:"Feedback temporarily unavailable"}, 503);
      }
    }
    if (!Object.hasOwn(assets, url.pathname)) return new Response("Not found", {status:404});
    if (url.pathname === "/" && !account) {
      return Response.redirect(new URL("/signin", url));
    }
    const content = url.pathname === "/" ? shellFor(account) : assets[url.pathname];
    const type = url.pathname === "/" ? "/" : url.pathname.slice(url.pathname.lastIndexOf("."));
    return new Response(content, {headers:{...responseHeaders, "Content-Type":mediaTypes[type]}});
  }
};

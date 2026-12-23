// --- Public App Store pages + membership pages + business dashboard --------
// Concatenated into the Worker bundle by scripts/build.mjs (shares scope).
// The public pages live on the apex host (https://cgaathletics.fit/privacy
// etc.) so the App Store listing can link to them; they use the gateway's
// visual tokens and carry no personal data.

const pageStyle = `
:root{color-scheme:dark;--paper:#0C1828;--surface:#14263B;--line:#45607A;--ink:#f5f7fa;--muted:#B8CADB;--brand:#65B8F4;--accent:#7CC4FF;font:16px/1.55 system-ui,-apple-system,sans-serif}
*{box-sizing:border-box}body{margin:0;background:var(--paper);color:var(--ink);padding:24px 20px 48px}
main{width:min(760px,100%);margin:0 auto}
header{border-top:2px solid var(--brand);padding-top:20px;margin-bottom:8px}
.eyebrow{color:var(--accent);font-weight:750;letter-spacing:.1em;font-size:.78rem;margin:0 0 6px}
h1{font-size:clamp(1.8rem,6vw,2.4rem);letter-spacing:-.04em;line-height:1.1;margin:0 0 8px}
h2{font-size:1.15rem;margin:28px 0 8px}
p,li{color:var(--muted)}a{color:var(--accent)}
.card{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:18px;margin:16px 0}
label{display:grid;gap:6px;margin:0 0 14px;color:var(--muted);font-size:.92rem}
input,select,textarea{font:inherit;color:var(--ink);background:#102236;border:1px solid #7993AC;border-radius:8px;padding:10px;width:100%}
textarea{min-height:140px}
button{min-height:48px;border-radius:8px;border:1px solid var(--accent);background:var(--accent);color:#0B1A2B;font:inherit;font-weight:750;padding:0 20px;cursor:pointer}
nav{display:flex;flex-wrap:wrap;gap:14px;margin:8px 0 0;font-size:.92rem}
footer{margin-top:40px;padding-top:16px;border-top:1px solid var(--line);color:var(--muted);font-size:.85rem}
table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}td,th{text-align:left;padding:8px 6px;border-bottom:1px solid var(--line)}th{color:var(--muted);font-weight:600}
`;
const PUBLIC_NAV = `<nav><a href="https://cgaathletics.fit/">CGA Athletics</a><a href="/privacy">Privacy</a><a href="/terms">Terms of Use</a><a href="/subscription">Subscription</a><a href="/support">Support</a></nav>`;
const publicShell = (title, body) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#0C1828"><title>${title} · CGA Athletics</title><style>${pageStyle}</style></head>
<body><main><header><p class="eyebrow">CGA ATHLETICS</p><h1>${title}</h1>${PUBLIC_NAV}</header>
${body}
<footer><p>CGA Athletics · Where Strength Finds Purpose · cgaathletics.fit</p></footer></main></body></html>`;

/* Public growth portal: no identifiers, cookies, health records, ads, or billing changes. */
const GROWTH_PILLARS = [
  {
    "slug": "exercise-education",
    "label": "Exercise Education",
    "title": "Strength training exercise technique for beginners",
    "headline": "Understand the movement. Then build strength.",
    "description": "Learn exercise technique and effort with structured strength training and movement-specific guidance.",
    "audience": "Adults learning lifting technique or returning to strength training.",
    "guide": "Start with the exact exercise demonstration, practice the setup with manageable resistance, then record how hard each set feels.",
    "program": "Foundry Strength or PULSE are starting points to explore depending on your experience.",
    "details": [
      [
        "Why use an effort score?",
        "An effort rating helps distinguish a challenging set from one that was comfortable. A number by itself does not diagnose fatigue; it is a training note that helps the next decision."
      ],
      [
        "What if the exercise is unfamiliar?",
        "Start by viewing the exact demonstration and use a listed alternative if equipment or movement is unsuitable. Ask a qualified coach when you are unsure."
      ],
      [
        "How do I know I am progressing?",
        "Compare repeat sessions, consistent technique, completed repetitions and effort. Make gradual changes instead of treating every set as a test."
      ]
    ]
  },
  {
    "slug": "relatable-training",
    "label": "Relatable Training",
    "title": "Time-efficient strength workouts for busy adults",
    "headline": "Training that fits your real life.",
    "description": "Explore practical short strength sessions for busy parents and adults with physically demanding jobs.",
    "audience": "Adults balancing work, family and limited training time.",
    "guide": "Choose a manageable session, use readiness feedback after demanding workdays, and build consistency instead of cramming missed workouts into one day.",
    "program": "Foundry Strength or FURNACE may suit different experience levels and schedules.",
    "details": [
      [
        "What if I only have 15 minutes?",
        "Select a shorter planned session rather than rushing a longer one. Set up equipment beforehand and preserve the rest periods the training calls for."
      ],
      [
        "Can I strength train in 15 minutes after a busy workday?",
        "Choose a short planned session matched to your readiness. Set out your equipment first, work through a manageable set of movements, rest as planned and record how hard the session felt. On a demanding day, reduce the workload or choose recovery rather than trying to make up missed training."
      ],
      [
        "What if work leaves me exhausted?",
        "Use the readiness check before exercise. A lighter session or recovery day may be more appropriate than forcing a hard session. Consistency does not mean ignoring how you feel."
      ],
      [
        "How should I restart after a busy week?",
        "Return to the scheduled plan and choose a manageable effort level. Avoid doubling the volume to compensate for missed time."
      ]
    ]
  },
  {
    "slug": "athletic-performance",
    "label": "Athletic Performance",
    "title": "Strength and power training for adult athletes",
    "headline": "Train for the demands of your sport.",
    "description": "Explore structured strength, power and readiness-based programming for adult athletes.",
    "audience": "Adult college athletes and experienced recreational competitors.",
    "guide": "Plan lifting around sport practice and recovery. Keep explosive work purposeful, prioritize movement quality, and use readiness and effort to guide adjustments.",
    "program": "ATHLETE, Forged Strength and IGNITION offer different approaches to strength and power.",
    "details": [
      [
        "What makes training sport-focused?",
        "An adult athlete's plan should consider their practice schedule, competition demands, current training experience and recovery rather than judging success by gym fatigue alone."
      ],
      [
        "Why combine strength and power?",
        "These are separate training qualities. A strength-focused set and a fast, controlled power movement can have different loading, rest and intent."
      ],
      [
        "How do I handle a competition week?",
        "Coordinate changes with your sport coach. A scaled session should retain its purpose without competing with practice or recovery."
      ]
    ]
  },
  {
    "slug": "strength-for-life",
    "label": "Strength for Life",
    "title": "Functional strength training for beginners and older adults",
    "headline": "Build strength for everyday life.",
    "description": "Begin functional strength training with accessible instruction and realistic progression.",
    "audience": "Adults starting or returning to resistance training and those prioritizing everyday capability.",
    "guide": "Complete safety screening, learn movements at a manageable effort, use suitable alternatives and progress at your own pace.",
    "program": "Explore Foundry Strength or Functional Performance when your experience and clearance support it.",
    "details": [
      [
        "What if I have never lifted before?",
        "Start with an appropriate beginner plan and manageable effort. Learn setup, technique and alternatives before moving to more complex exercises."
      ],
      [
        "Do I need advanced equipment?",
        "Choose a program matched to what you have. CGA's education and listed exercise alternatives help you understand movements before selecting a variation."
      ],
      [
        "What does progress look like?",
        "Completing planned sessions, feeling more confident with movements, and recording your own effort can help you notice progress without comparing yourself to someone else."
      ]
    ]
  }
];
const GROWTH_ORIGIN = "https://cgaathletics.fit";
const GROWTH_CHANNELS = new Set(["direct","instagram","facebook","youtube","tiktok","google","partner","newsletter","referral","cga-site"]);
const GROWTH_SCHEMA = "CREATE TABLE IF NOT EXISTS growth_counts (day TEXT NOT NULL,pillar TEXT NOT NULL,channel TEXT NOT NULL,event TEXT NOT NULL,n INTEGER NOT NULL,PRIMARY KEY(day,pillar,channel,event))";
function growthSource(url) {
  const src=url.searchParams.get("utm_source");
  return src==="deployment-check"||url.searchParams.get("cga_deployment_check")==="1"?null:src==="ig"?"instagram":GROWTH_CHANNELS.has(src)?src:"direct";
}
function growthPillar(slug){return GROWTH_PILLARS.find(p=>p.slug===slug);}
function growthURL(slug){return "/learn/"+slug;}
function growthShare(slug){return GROWTH_ORIGIN+growthURL(slug)+"?utm_source=referral&utm_medium=share";}
function growthTag(src){return "?utm_source="+(src??"deployment-check");}
async function growthCount(env,pillar,channel,event){
  if(!channel||!env?.DB||(!growthPillar(pillar)&&!["hub","refer"].includes(pillar))||!GROWTH_CHANNELS.has(channel)||!["page_request","membership_click"].includes(event))return;
  try{
    await env.DB.prepare(GROWTH_SCHEMA).run();
    await env.DB.prepare("INSERT INTO growth_counts(day,pillar,channel,event,n) VALUES(?,?,?,?,1) ON CONFLICT(day,pillar,channel,event) DO UPDATE SET n=n+1").bind(new Date().toISOString().slice(0,10),pillar,channel,event).run();
  }catch{/* Best-effort aggregate counters never interrupt public pages. */}
}

/* Registered campaign-only attribution. No visitor identifier, IP, cookie,
   referrer, user-supplied referral code or arbitrary query values are stored.
   Update the registry before publishing each new asset. */
const ACQUISITION_CAMPAIGNS = Object.freeze({
  "20261221-15-minute-slot-a":["ig","organic","relatable-training","A"],
  "20261221-after-work-slot-b":["ig","organic","relatable-training","B"],
  "20261221-rpe-slot-a":["ig","organic","exercise-education","A"],
  "20261221-forged-slot-b":["ig","organic","athletic-performance","B"],
  "20261221-15-minute-strength-faq":["cga-site","owned","relatable-training","evergreen"],
  "20261221-share-strength":["referral","share","relatable-training","referral"]
});
const ACQUISITION_SCHEMA = "CREATE TABLE IF NOT EXISTS acquisition_events (id INTEGER PRIMARY KEY,event_type TEXT NOT NULL CHECK(event_type IN ('link_click','membership_click','web_signup','trial_start','paid_conversion')),occurred_at TEXT NOT NULL,source TEXT NOT NULL,medium TEXT NOT NULL,campaign TEXT NOT NULL,content TEXT NOT NULL,slot TEXT NOT NULL,ref_code TEXT,conversion_id TEXT UNIQUE)";
const ACQUISITION_INDEX = "CREATE INDEX IF NOT EXISTS acquisition_events_time_idx ON acquisition_events(occurred_at,content,event_type)";
function acquisitionTag(url,pillar) {
  const keys=["utm_source","utm_medium","utm_campaign","utm_content"];
  if(!keys.every(k=>url.searchParams.getAll(k).length===1))return null;
  const [source,medium,campaign,content]=keys.map(k=>url.searchParams.get(k));
  const match=Object.hasOwn(ACQUISITION_CAMPAIGNS,content)?ACQUISITION_CAMPAIGNS[content]:null;
  if(!match||campaign!==pillar||source!==match[0]||medium!==match[1]||campaign!==match[2])return null;
  const query="?"+new URLSearchParams({utm_source:source,utm_medium:medium,utm_campaign:campaign,utm_content:content}).toString();
  return {source,medium,campaign,content,slot:match[3],query};
}
function acquisitionUserNavigation(request) {
  const h=request.headers;
  return request.method==="GET"&&h.get("sec-fetch-mode")==="navigate"&&h.get("sec-fetch-dest")==="document"&&h.get("sec-fetch-user")==="?1"&&
    !/prefetch|prerender/i.test((h.get("purpose")??"")+" "+(h.get("sec-purpose")??""))&&
    !/bot|crawler|spider|facebookexternalhit|preview/i.test(h.get("user-agent")??"");
}
async function acquisitionInit(env) {
  await env.DB.prepare(ACQUISITION_SCHEMA).run();
  await env.DB.prepare(ACQUISITION_INDEX).run();
}
async function acquisitionRecord(request,env,tag,event) {
  if(!tag||!env?.DB||!["link_click","membership_click"].includes(event)||!acquisitionUserNavigation(request)||new URL(request.url).searchParams.get("cga_deployment_check")==="1")return;
  try {
    await acquisitionInit(env);
    const now=new Date(), minute=new Date(now.getTime()-60000).toISOString(), day=now.toISOString().slice(0,10)+"T00:00:00.000Z";
    // Per-campaign burst guard and global daily cap, atomically checked on write.
    await env.DB.prepare("INSERT INTO acquisition_events(event_type,occurred_at,source,medium,campaign,content,slot) SELECT ?,?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM acquisition_events WHERE occurred_at>=? AND content=? AND event_type=?)<20 AND (SELECT COUNT(*) FROM acquisition_events WHERE occurred_at>=? AND event_type IN ('link_click','membership_click'))<2000")
      .bind(event,now.toISOString(),tag.source,tag.medium,tag.campaign,tag.content,tag.slot,minute,tag.content,event,day).run();
  }catch{/* Telemetry must never interrupt public pages. */}
}
async function acquisitionSummary(env) {
  if(!env?.DB)return null;
  try {
    await acquisitionInit(env);
    const now=Date.now(), seven=new Date(now-7*86400000).toISOString(), thirty=new Date(now-30*86400000).toISOString();
    return (await env.DB.prepare("SELECT campaign,content,slot,source,medium,event_type,COUNT(*) AS n30,SUM(CASE WHEN occurred_at>=? THEN 1 ELSE 0 END) AS n7 FROM acquisition_events WHERE occurred_at>=? GROUP BY campaign,content,slot,source,medium,event_type ORDER BY campaign,content,event_type").bind(seven,thirty).all()).results;
  }catch{return null;}
}
function acquisitionSummaryHTML(rows) {
  const intro='<h2>Tagged acquisition · rolling 7 / 30 days</h2><p>Filtered landing and membership-detail navigations, not unique people or conversions. Browser metadata and rate limits may undercount; repeat visits may count. Web signup, confirmed trial, paid attribution, retention and individual referrals are not yet measurable here. No visitor identifiers.</p>';
  if(rows===null)return intro+'<p>Tagged acquisition ledger unavailable.</p>';
  if(!rows.length)return intro+'<p>No qualifying tagged events recorded in these windows.</p>';
  return intro+'<table><thead><tr><th>Campaign</th><th>Content / slot</th><th>Source / medium</th><th>Event</th><th>7d</th><th>30d</th></tr></thead><tbody>'+rows.map(r=>'<tr><td>'+esc(r.campaign)+'</td><td>'+esc(r.content)+' / '+esc(r.slot)+'</td><td>'+esc(r.source)+' / '+esc(r.medium)+'</td><td>'+esc(r.event_type)+'</td><td>'+esc(r.n7)+'</td><td>'+esc(r.n30)+'</td></tr>').join("")+'</tbody></table>';
}

/* Phase 1 first-party campaign attribution (Issue #205). A registered campaign
   landing navigation mints an opaque random token (no personal data, 30-day
   limit) in a first-party cookie and a hashed row. The token binds once to a
   signed-in CGA account on this site. A verified trial start or first paid
   conversion is recorded only from an Apple-signed Production transaction for
   a live account, once per subscription. Sandbox, test accounts and clicks
   never count as conversions. Opt-out signals (Sec-GPC / DNT) stop the token. */
const ATTRIBUTION_COOKIE = "cga_attr";
const ATTRIBUTION_RETENTION_DAYS = 30;
const ATTRIBUTION_MAX_AGE = ATTRIBUTION_RETENTION_DAYS * 86400;
const ATTRIBUTION_SCHEMA = "CREATE TABLE IF NOT EXISTS attribution_tokens (token_hash TEXT PRIMARY KEY,source TEXT NOT NULL,medium TEXT NOT NULL,campaign TEXT NOT NULL,content TEXT NOT NULL,slot TEXT NOT NULL,created_at TEXT NOT NULL,expires_at TEXT NOT NULL,user_id TEXT,bound_at TEXT)";
const ATTRIBUTION_USER_INDEX = "CREATE INDEX IF NOT EXISTS attribution_tokens_user_idx ON attribution_tokens(user_id)";
const ATTRIBUTION_EXPIRY_INDEX = "CREATE INDEX IF NOT EXISTS attribution_tokens_expiry_idx ON attribution_tokens(expires_at)";
const ATTRIBUTION_CREATED_INDEX = "CREATE INDEX IF NOT EXISTS attribution_tokens_created_idx ON attribution_tokens(created_at)";
const ATTRIBUTION_CLEAR = ATTRIBUTION_COOKIE + "=; HttpOnly; Secure; SameSite=Lax; Path=/; Domain=cgaathletics.fit; Max-Age=0";
let attributionSchemaReady = false;
function attributionB64url(bytes){return btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll("+","-").replaceAll("/","_").replace(/=+$/,"");}
function attributionOptOut(request){const h=request.headers;return h.get("sec-gpc")==="1"||h.get("dnt")==="1";}
// Prior consent is needed for a non-essential cookie in the EEA, UK and
// Switzerland. Without a consent banner, the site does not set the campaign
// cookie there at all; those visits stay Unknown. Missing request.cf (local
// tests) keeps the default behaviour.
const ATTRIBUTION_NO_COOKIE_COUNTRIES=new Set(["AT","BE","BG","HR","CY","CZ","DK","EE","FI","FR","DE","GR","EL","HU","IE","IT","LV","LT","LU","MT","NL","PL","PT","RO","SK","SI","ES","SE","IS","LI","NO","GB","CH","AX","GF","GP","MQ","YT","RE","MF"]);
function attributionRegionBlocked(request){return ATTRIBUTION_NO_COOKIE_COUNTRIES.has(String(request.cf?.country??"").toUpperCase());}
function attributionCookie(request){
  for(const part of (request.headers.get("Cookie")??"").split(";")){
    const eq=part.indexOf("=");
    if(eq>0&&part.slice(0,eq).trim()===ATTRIBUTION_COOKIE)return part.slice(eq+1).trim();
  }
  return null;
}
async function attributionDigest(value){
  return attributionB64url(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(value)));
}
// Schema setup runs once per isolate, like the other ensure* helpers.
async function attributionEnsure(env){
  if(attributionSchemaReady)return;
  await env.DB.prepare(ATTRIBUTION_SCHEMA).run();
  await env.DB.prepare(ATTRIBUTION_USER_INDEX).run();
  await env.DB.prepare(ATTRIBUTION_EXPIRY_INDEX).run();
  await env.DB.prepare(ATTRIBUTION_CREATED_INDEX).run();
  attributionSchemaReady = true;
}
async function attributionMint(request,env,tag){
  if(!tag||!env?.DB||!acquisitionUserNavigation(request)||attributionOptOut(request)||attributionRegionBlocked(request))return null;
  if(new URL(request.url).searchParams.get("cga_deployment_check")==="1")return null;
  try{
    await acquisitionInit(env);
    await attributionEnsure(env);
    const now=new Date(),iso=now.toISOString(),day=iso.slice(0,10)+"T00:00:00.000Z";
    // Only unbound tokens expire: a bound row is the member's attribution
    // history until account deletion, so later renewals still count.
    await env.DB.prepare("DELETE FROM attribution_tokens WHERE token_hash IN (SELECT token_hash FROM attribution_tokens WHERE expires_at < ? AND user_id IS NULL LIMIT 100)").bind(iso).run();
    const counts=await env.DB.prepare("SELECT (SELECT COUNT(*) FROM attribution_tokens WHERE created_at >= ? AND content = ?) AS campaign_tokens,(SELECT COUNT(*) FROM attribution_tokens WHERE created_at >= ?) AS day_tokens").bind(day,tag.content,day).first();
    if(Number(counts?.campaign_tokens??0)>=200||Number(counts?.day_tokens??0)>=2000)return null;
    const random=new Uint8Array(32);
    crypto.getRandomValues(random);
    const token=attributionB64url(random);
    const expires=new Date(now.getTime()+ATTRIBUTION_RETENTION_DAYS*86400000).toISOString();
    await env.DB.prepare("INSERT INTO attribution_tokens(token_hash,source,medium,campaign,content,slot,created_at,expires_at) VALUES (?,?,?,?,?,?,?,?)").bind(await attributionDigest(token),tag.source,tag.medium,tag.campaign,tag.content,tag.slot,iso,expires).run();
    return ATTRIBUTION_COOKIE+"="+token+"; HttpOnly; Secure; SameSite=Lax; Path=/; Domain=cgaathletics.fit; Max-Age="+ATTRIBUTION_MAX_AGE;
  }catch{return null;}
}
// Bind a visitor's unexpired, unused token to the signed-in account once.
// A member keeps the first campaign token that reached their account. Returns
// the Set-Cookie clearing the first-party cookie (bound, expired, used or
// unknown) so later signed-in requests cost no attribution database work.
async function attributionClaim(env,request,userId){
  const token=attributionCookie(request);
  if(!token)return null;
  if(userId&&env?.DB&&/^[A-Za-z0-9_-]{43}$/.test(token)){
    try{
      await attributionEnsure(env);
      const hash=await attributionDigest(token),iso=new Date().toISOString();
      const open=await env.DB.prepare("SELECT 1 AS open FROM attribution_tokens WHERE token_hash = ? AND expires_at > ? AND user_id IS NULL").bind(hash,iso).first();
      if(open){
        const held=await env.DB.prepare("SELECT 1 AS held FROM attribution_tokens WHERE user_id = ? LIMIT 1").bind(userId).first();
        if(!held)await env.DB.prepare("UPDATE attribution_tokens SET user_id = ?, bound_at = ? WHERE token_hash = ? AND user_id IS NULL").bind(userId,iso,hash).run();
      }
    }catch{/* Never block a signed-in response on attribution. */}
  }
  return ATTRIBUTION_CLEAR;
}
// Record a verified conversion for the member's bound campaign. Idempotent per
// subscription through acquisition_events.conversion_id; Sandbox, test and
// non-live accounts never produce a conversion row. A conversion counts only
// when the binding happened before the subscription started (original
// purchase), so an existing subscriber or trialist is not credited to a
// campaign they met later. Free promotional periods (offerType 2/3 at zero
// price) count as trial starts, never as paid conversions.
async function attributionConversion(env,original,tx,userId){
  if(!env?.DB||!userId||tx?.environment!=="Production")return;
  try{
    await acquisitionInit(env);
    await attributionEnsure(env);
    const account=await env.DB.prepare("SELECT source,test_account,disabled FROM accounts WHERE user_id = ?").bind(userId).first();
    if(!account||account.source!=="app"||Number(account.test_account)!==0||Number(account.disabled)!==0)return;
    const link=await env.DB.prepare("SELECT source,medium,campaign,content,slot,bound_at FROM attribution_tokens WHERE user_id = ? AND bound_at IS NOT NULL ORDER BY bound_at ASC LIMIT 1").bind(userId).first();
    if(!link)return;
    const sub=await env.DB.prepare("SELECT purchase_date FROM apple_subscriptions WHERE original_transaction_id = ?").bind(String(original)).first();
    const start=Number(tx.originalPurchaseDate ?? tx.purchaseDate ?? sub?.purchase_date ?? 0);
    const bound=Date.parse(link.bound_at);
    if(!Number.isFinite(bound)||!Number.isFinite(start)||!(bound<start))return;
    const offer=Number(tx.offerType??0);
    const price=Number(tx.price);
    const freePromo=(offer===2||offer===3)&&!(Number.isFinite(price)&&price>0);
    const isTrial=offer===1||freePromo;
    const kind=isTrial?"trial_start":"paid_conversion";
    const conversionId=(isTrial?"trial:":"paid:")+String(original);
    const at=Number(tx.purchaseDate);
    const occurred=Number.isFinite(at)&&at>0?new Date(at).toISOString():new Date().toISOString();
    await env.DB.prepare("INSERT INTO acquisition_events(event_type,occurred_at,source,medium,campaign,content,slot,ref_code,conversion_id) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(conversion_id) DO NOTHING")
      .bind(kind,occurred,link.source,link.medium,link.campaign,link.content,link.slot,null,conversionId).run();
  }catch{/* Attribution never interrupts a purchase or notification. */}
}
// ---- One-tap product feedback (Issue #207) ----
// One optional thumbs up/down on the finished-workout summary. Two tables,
// kept apart on purpose:
//  - quick_feedback_invites: per-member invitation and dedup state (cadence: at most
//    2 invitations per rolling 7 days, 48 h apart; one answer per finished
//    session across devices). Pruned after 30 days, deleted with the account.
//  - quick_feedback_counts: anonymous weekly totals (invited / up / down) per question
//    version. No member id, session or comment is ever stored there.
// Training effort is never asked here; the question is about app ease.
const QF_QUESTION = {id:"ease", version:1, text:"Did CGA make training easy today?"};
const QF_INVITES = "CREATE TABLE IF NOT EXISTS quick_feedback_invites (user_id TEXT NOT NULL,session_hash TEXT NOT NULL,invited_at TEXT NOT NULL,answered INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(user_id,session_hash))";
const QF_INVITES_INDEX = "CREATE INDEX IF NOT EXISTS quick_feedback_invites_time_idx ON quick_feedback_invites(invited_at)";
const QF_COUNTS = "CREATE TABLE IF NOT EXISTS quick_feedback_counts (week TEXT NOT NULL,question TEXT NOT NULL,version INTEGER NOT NULL,outcome TEXT NOT NULL CHECK(outcome IN ('invited','up','down')),n INTEGER NOT NULL DEFAULT 0,PRIMARY KEY(week,question,version,outcome))";
const QF_WEEKLY_MAX = 2, QF_GAP_MS = 48*3600*1000, QF_KEEP_MS = 30*86400*1000, QF_MIN_COHORT = 5;
let qfSchemaReady = false;
async function qfEnsure(env){
  if(qfSchemaReady)return;
  await env.DB.prepare(QF_INVITES).run();
  await env.DB.prepare(QF_INVITES_INDEX).run();
  await env.DB.prepare(QF_COUNTS).run();
  qfSchemaReady = true;
}
function qfWeek(ms){
  const d=new Date(ms); const day=(d.getUTCDay()+6)%7;
  return new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate()-day)).toISOString().slice(0,10);
}
async function qfCount(env,week,outcome){
  await env.DB.prepare("INSERT INTO quick_feedback_counts(week,question,version,outcome,n) VALUES (?,?,?,?,1) ON CONFLICT(week,question,version,outcome) DO UPDATE SET n = n + 1")
    .bind(week,QF_QUESTION.id,QF_QUESTION.version,outcome).run();
}
// POST /api/quick-feedback {action:"invite"|"answer", session, answer?}. The session
// string is the client's finished-session identity; only its SHA-256 is kept.
async function qfRoute(request, env, userId, url){
  if(request.method!=="POST")return json({error:"Method not allowed"},405);
  if(request.headers.get("Origin")!==url.origin||request.headers.get("Content-Type")?.split(";")[0]!=="application/json")
    return json({error:"Invalid request"},403);
  const source=await request.text();
  if(source.length>1024)return json({error:"Too large"},413);
  let body; try{body=JSON.parse(source);}catch{return json({error:"Invalid JSON"},400);}
  const action=body?.action, session=body?.session;
  if(typeof session!=="string"||!session.length||session.length>200)return json({error:"Invalid session"},400);
  if(action!=="invite"&&action!=="answer")return json({error:"Invalid action"},400);
  if(action==="answer"&&body.answer!=="up"&&body.answer!=="down")return json({error:"Invalid answer"},400);
  await qfEnsure(env);
  const hash=await attributionDigest(userId+"\n"+session);
  const now=Date.now(), iso=new Date(now).toISOString();
  if(action==="answer"){
    const updated=await env.DB.prepare("UPDATE quick_feedback_invites SET answered = 1 WHERE user_id = ? AND session_hash = ? AND answered = 0").bind(userId,hash).run();
    const changed=Number(updated?.meta?.changes ?? updated?.changes ?? 0);
    if(changed===1)await qfCount(env,qfWeek(now),body.answer);
    return json({ok:true, recorded:changed===1});
  }
  const existing=await env.DB.prepare("SELECT answered FROM quick_feedback_invites WHERE user_id = ? AND session_hash = ?").bind(userId,hash).first();
  if(existing)return json({show:Number(existing.answered)===0, question:QF_QUESTION});
  await env.DB.prepare("DELETE FROM quick_feedback_invites WHERE rowid IN (SELECT rowid FROM quick_feedback_invites WHERE invited_at < ? LIMIT 100)").bind(new Date(now-QF_KEEP_MS).toISOString()).run();
  const recent=await env.DB.prepare("SELECT COUNT(*) AS n, MAX(invited_at) AS last FROM quick_feedback_invites WHERE user_id = ? AND invited_at >= ?").bind(userId,new Date(now-7*86400000).toISOString()).first();
  const last=recent?.last?Date.parse(recent.last):NaN;
  if(Number(recent?.n??0)>=QF_WEEKLY_MAX||(Number.isFinite(last)&&now-last<QF_GAP_MS))return json({show:false});
  const inserted=await env.DB.prepare("INSERT INTO quick_feedback_invites(user_id,session_hash,invited_at,answered) VALUES (?,?,?,0) ON CONFLICT(user_id,session_hash) DO NOTHING").bind(userId,hash,iso).run();
  if(Number(inserted?.meta?.changes ?? inserted?.changes ?? 0)===1)await qfCount(env,qfWeek(now),"invited");
  return json({show:true, question:QF_QUESTION});
}
// Owner-only anonymous weekly totals for the Business dashboard. Up/down
// splits under QF_MIN_COHORT answers are suppressed; missing weeks read "—".
async function qfSummary(env){
  try{
    await qfEnsure(env);
    const {results}=await env.DB.prepare("SELECT week,outcome,SUM(n) AS n FROM quick_feedback_counts WHERE question = ? GROUP BY week,outcome ORDER BY week DESC LIMIT 48").bind(QF_QUESTION.id).all();
    const weeks=new Map();
    for(const r of results??[]){if(!weeks.has(r.week))weeks.set(r.week,{invited:0,up:0,down:0});weeks.get(r.week)[r.outcome]=Number(r.n)||0;}
    return [...weeks.entries()].slice(0,8).map(([week,v])=>({week,...v}));
  }catch{return null;}
}
function qfSummaryHTML(rows){
  const head="<h2>One-tap feedback (anonymous)</h2><p>“"+esc(QF_QUESTION.text)+"” Weekly totals only: no member, comment or session is stored with these counts. Splits under "+QF_MIN_COHORT+" answers are hidden.</p>";
  if(rows===null)return head+"<p>Unavailable.</p>";
  if(!rows.length)return head+"<p>None yet.</p>";
  return head+"<table><thead><tr><th scope=\"col\">Week of</th><th scope=\"col\">Invited</th><th scope=\"col\">Answered</th><th scope=\"col\">Easy (👍)</th><th scope=\"col\">Not easy (👎)</th></tr></thead><tbody>"+rows.map(r=>{
    const answered=r.up+r.down, show=answered>=QF_MIN_COHORT;
    const pct=n=>show?n+" ("+Math.round(100*n/answered)+"%)":"hidden (<"+QF_MIN_COHORT+")";
    return "<tr><th scope=\"row\">"+esc(r.week)+"</th><td>"+r.invited+"</td><td>"+answered+"</td><td>"+pct(r.up)+"</td><td>"+pct(r.down)+"</td></tr>";
  }).join("")+"</tbody></table>";
}
// Owner-only aggregates for the Business dashboard. No member identifiers.
async function attributionSummary(env){
  if(!env?.DB)return null;
  try{
    await acquisitionInit(env);
    await attributionEnsure(env);
    const {results:links}=await env.DB.prepare("SELECT campaign,content,SUM(CASE WHEN user_id IS NOT NULL THEN 1 ELSE 0 END) AS attributed FROM attribution_tokens GROUP BY campaign,content ORDER BY campaign,content").all();
    const {results:conversions}=await env.DB.prepare("SELECT campaign,content,event_type,COUNT(*) AS n FROM acquisition_events WHERE event_type IN ('trial_start','paid_conversion') GROUP BY campaign,content,event_type").all();
    const {results:refunds}=await env.DB.prepare("SELECT t.campaign AS campaign,t.content AS content,COUNT(DISTINCT s.original_transaction_id) AS n FROM attribution_tokens t JOIN apple_subscriptions s ON s.user_id = t.user_id AND s.revoked_at IS NOT NULL WHERE t.user_id IS NOT NULL GROUP BY t.campaign,t.content").all();
    const totals=(await env.DB.prepare("SELECT COUNT(*) AS members,COALESCE(SUM(CASE WHEN ever_trial = 1 THEN 1 ELSE 0 END),0) AS trials,COALESCE(SUM(CASE WHEN paid_periods > 0 THEN 1 ELSE 0 END),0) AS paid FROM apple_subscriptions WHERE environment = 'Production' AND user_id IN (SELECT user_id FROM accounts WHERE source = 'app' AND test_account = 0 AND disabled = 0)").all()).results[0]??{};
    const map=new Map();
    const rowFor=(campaign,content)=>{const key=campaign+"\u0000"+content;if(!map.has(key))map.set(key,{campaign,content,attributed:0,trials:0,paid:0,refunds:0});return map.get(key);};
    for(const l of links)rowFor(l.campaign,l.content).attributed+=Number(l.attributed??0);
    for(const c of conversions){const row=rowFor(c.campaign,c.content);if(c.event_type==="trial_start")row.trials+=Number(c.n??0);else row.paid+=Number(c.n??0);}
    for(const r of refunds)rowFor(r.campaign,r.content).refunds+=Number(r.n??0);
    const rows=[...map.values()].sort((a,b)=>a.campaign.localeCompare(b.campaign)||a.content.localeCompare(b.content));
    const lives={members:Number(totals.members??0),trials:Number(totals.trials??0),paid:Number(totals.paid??0)};
    const attributedTrials=rows.reduce((sum,r)=>sum+r.trials,0),attributedPaid=rows.reduce((sum,r)=>sum+r.paid,0);
    return {rows,liveMembers:lives.members,verifiedTrials:lives.trials,verifiedPaidSubscriptions:lives.paid,
      attributedTrials,attributedPaid,unknownTrials:Math.max(0,lives.trials-attributedTrials),unknownPaid:Math.max(0,lives.paid-attributedPaid)};
  }catch{return null;}
}
function attributionSummaryHTML(summary){
  const intro='<h2>Campaign attribution · verified trials and first paid conversions</h2><p>First-party campaign links only. A registered campaign landing visit sets an opaque random token (no personal data, 30-day limit, no third-party tracker) in a first-party cookie. The token binds once to a signed-in CGA account on this site. A trial start or first paid conversion is recorded only from an Apple-signed, verified Production transaction for a live account, once per subscription. Sandbox, test accounts and clicks never count as conversions. Members with no bound token are shown under Unknown / unattributed. Refunds and revocations are reported separately and are not netted out of the first paid conversion count.</p>';
  if(summary===null)return intro+'<p>Attribution summary unavailable.</p>';
  const body=summary.rows.length?'<table><thead><tr><th>Campaign</th><th>Content / slot</th><th>Attributed members</th><th>Verified trial starts</th><th>First paid conversions</th><th>Refunds / revocations</th></tr></thead><tbody>'+summary.rows.map(r=>'<tr><td>'+esc(r.campaign)+'</td><td>'+esc(r.content)+'</td><td>'+esc(r.attributed)+'</td><td>'+esc(r.trials)+'</td><td>'+esc(r.paid)+'</td><td>'+esc(r.refunds)+'</td></tr>').join("")+'</tbody></table>':'<p>No linked campaign tokens or verified conversions yet.</p>';
  return intro+body+'<table><thead><tr><th>Cohort</th><th>Members</th><th>Verified trial starts</th><th>Verified subscriptions with a paid period</th></tr></thead><tbody><tr><td>Attributed to a campaign</td><td>'+esc(summary.rows.reduce((sum,r)=>sum+r.attributed,0))+'</td><td>'+esc(summary.attributedTrials)+'</td><td>'+esc(summary.attributedPaid)+'</td></tr><tr><td>Unknown / unattributed</td><td>—</td><td>'+esc(summary.unknownTrials)+'</td><td>'+esc(summary.unknownPaid)+'</td></tr><tr><td>All live App Store subscriptions</td><td>'+esc(summary.liveMembers)+'</td><td>'+esc(summary.verifiedTrials)+'</td><td>'+esc(summary.verifiedPaidSubscriptions)+'</td></tr></tbody></table>';
}

const growthStyle=pageStyle+".growth{width:min(900px,100%)}.growth h1{font-size:clamp(2rem,6vw,3.5rem);max-width:760px}.growth-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,250px),1fr));gap:12px}.growth-grid .card{margin:0}.growth .lead{font-size:1.14rem;max-width:70ch}.growth .cta{display:inline-flex;min-height:48px;align-items:center;padding:12px 20px;background:var(--accent);color:#0B1A2B;font-weight:750;border-radius:10px;text-decoration:none;margin:8px 12px 8px 0}.growth a:focus-visible,.growth button:focus-visible{outline:3px solid white;outline-offset:4px}.growth input{font-size:.85rem}.growth .card p{overflow-wrap:anywhere}";
function growthShell(title,description,path,heading,body,noindex=false){
  const canonical=GROWTH_ORIGIN+path;
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#0C1828"><title>'+esc(title)+' · CGA Athletics</title><meta name="description" content="'+esc(description)+'"><link rel="canonical" href="'+canonical+'"><meta property="og:title" content="'+esc(title)+'"><meta property="og:description" content="'+esc(description)+'"><meta property="og:url" content="'+canonical+'">'+(noindex?'<meta name="robots" content="noindex,follow">':'')+'<style>'+growthStyle+'</style></head><body><main class="growth"><header><p class="eyebrow">CGA ATHLETICS · WHERE STRENGTH FINDS PURPOSE</p><nav aria-label="Main navigation"><a href="/">Home</a><a href="/learn">Training guides</a><a href="/refer">Share CGA</a><a href="/subscription">Membership</a></nav></header><h1>'+esc(heading)+'</h1>'+body+'<footer><p>CGA Athletics · Adults 18 and over · Fitness education, not medical care.</p><nav><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/support">Support</a><a href="https://app.cgaathletics.fit/signin">Existing members</a></nav></footer></main></body></html>';
}
function growthCards(src){
  return '<div class="growth-grid">'+GROWTH_PILLARS.map(p=>'<article class="card"><h2>'+esc(p.label)+'</h2><p>'+esc(p.audience)+'</p><a href="'+growthURL(p.slug)+growthTag(src)+'">Read the guide</a></article>').join("")+'</div>';
}
function growthMembership(slug,src,tag=null){
  return '<section class="card"><h2>Explore CGA Athletics membership</h2><p>Structured programs, exercise guidance and readiness-based training. Eligible new app subscribers get a 7-day trial and then $7.99 per month in the US through Apple. Availability and eligibility are confirmed in the app.</p><a class="cta" href="/go/'+slug+esc(tag?.query??growthTag(src))+'">View membership details</a><a href="/support">Ask about joining</a></section>';
}
function growthReferralBody(){
  return '<p class="lead">Know someone who wants to get stronger? Share a useful training guide. No referral fees, discounts or rewards are promised.</p><div class="growth-grid">'+GROWTH_PILLARS.map(p=>'<article class="card"><h2>'+esc(p.label)+'</h2><p>'+esc(p.audience)+'</p><a href="'+growthShare(p.slug)+'">Open shareable guide</a><label>Share link<input readonly value="'+growthShare(p.slug)+'" aria-label="Share link for '+esc(p.label)+'"></label><button type="button" class="share-guide" data-share="'+growthShare(p.slug)+'">Share or copy link</button><p role="status"></p></article>').join("")+'</div><p>Only aggregate referral page and membership-link requests are counted; no individual referral reward or customer identity is tracked.</p><script>document.querySelectorAll(".share-guide").forEach(b=>b.addEventListener("click",async()=>{const u=b.dataset.share,s=b.nextElementSibling;try{if(navigator.share){await navigator.share({title:"CGA Athletics training guide",url:u});s.textContent="Share completed."}else if(navigator.clipboard){await navigator.clipboard.writeText(u);s.textContent="Link copied."}else{s.textContent="Select and copy the link above."}}catch{s.textContent="Select and copy the link above."}}));</script>';
}
function growthPageResponse(request,env,url){
  if(!["GET","HEAD"].includes(request.method))return null;
  const reply=(body,type="text/html; charset=utf-8")=>new Response(request.method==="HEAD"?null:body,{headers:{...responseHeaders,"Content-Type":type}});
  if(url.pathname==="/robots.txt")return reply("User-agent: *\nAllow: /\nDisallow: /go/\nSitemap: "+GROWTH_ORIGIN+"/sitemap.xml\n","text/plain; charset=utf-8");
  if(url.pathname==="/sitemap.xml")return reply('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+["/","/learn",...GROWTH_PILLARS.map(p=>growthURL(p.slug)),"/subscription"].map(p=>'<url><loc>'+GROWTH_ORIGIN+p+'</loc></url>').join("")+'</urlset>',"application/xml; charset=utf-8");
  const src=growthSource(url), p=url.pathname.startsWith("/learn/")?growthPillar(url.pathname.slice(7)):null;
  if(p||url.pathname==="/learn"||url.pathname==="/refer")return(async()=>{
    const slug=p?.slug??(url.pathname==="/refer"?"refer":"hub");
    const tag=acquisitionTag(url,slug);
    if(request.method==="GET")await growthCount(env,slug,src,"page_request");
    await acquisitionRecord(request,env,tag,"link_click");
    const attributionCookie=await attributionMint(request,env,tag);
    let response;
    if(p)response=reply(growthShell(p.title,p.description,growthURL(p.slug),p.headline,'<p class="lead">'+esc(p.description)+'</p><section><h2>Who this is for</h2><p>'+esc(p.audience)+'</p><h2>Getting started</h2><p>'+esc(p.guide)+'</p><h2>Explore a CGA program</h2><p>'+esc(p.program)+'</p><h2>Common questions</h2>'+p.details.map(([q,a])=>'<h3>'+esc(q)+'</h3><p>'+esc(a)+'</p>').join('')+'</section>'+growthMembership(slug,src,tag)+'<p><a href="/refer">Share a guide with a friend</a></p><h2>More training guides</h2>'+growthCards(src)));
    else if(slug==="refer")response=reply(growthShell("Share CGA Athletics","Share a CGA training guide with a friend.","/refer","Strength is better shared.",growthReferralBody(),true));
    else response=reply(growthShell("Strength training guides for adults","Find a practical CGA training path matched to your goals and schedule.","/learn","Find strength that fits you.",'<p class="lead">Start with your goals, experience and schedule. These four free guides help you discover the type of training that fits your life.</p>'+growthCards(src)+growthMembership(slug,src)));
    if(attributionCookie)response.headers.append("Set-Cookie",attributionCookie);
    return response;
  })();
  if(url.pathname.startsWith("/go/")){
    const slug=url.pathname.slice(4);
    if(slug!=="hub"&&!growthPillar(slug))return null;
    return(async()=>{if(request.method==="GET")await growthCount(env,slug,src,"membership_click");await acquisitionRecord(request,env,acquisitionTag(url,slug),"membership_click");return new Response(null,{status:303,headers:{...responseHeaders,"Location":"/subscription","X-Robots-Tag":"noindex"}});})();
  }
  return null;
}
async function growthSummary(env){
  try{await env.DB.prepare(GROWTH_SCHEMA).run();const start=new Date(Date.now()-29*86400000).toISOString().slice(0,10);return (await env.DB.prepare("SELECT pillar,channel,event,SUM(n) AS n FROM growth_counts WHERE day >= ? GROUP BY pillar,channel,event ORDER BY pillar,channel,event").bind(start).all()).results;}catch{return null;}
}
function growthSummaryHTML(rows){
  const intro='<h2>Organic acquisition · last 30 days</h2><p>Aggregate guide and membership-link requests by channel. These are not unique visitors, trial starts, or verified subscriber attribution; repeated requests and bots may inflate counts.</p>';
  if(rows===null)return intro+'<p>Acquisition counters temporarily unavailable.</p>';
  if(!rows.length)return intro+'<p>No aggregate requests recorded yet.</p>';
  return intro+'<table><thead><tr><th>Guide</th><th>Channel</th><th>Event</th><th>Requests</th></tr></thead><tbody>'+rows.map(r=>'<tr><td>'+esc(growthPillar(r.pillar)?.label??r.pillar)+'</td><td>'+esc(r.channel)+'</td><td>'+esc(r.event==="membership_click"?"Membership link":"Page request")+'</td><td>'+esc(r.n)+'</td></tr>').join("")+'</tbody></table>';
}

const LEGAL_UPDATED = "December 20, 2026";
const PRIVACY_UPDATED = "December 23, 2026";

const privacyBody = `
<p>Last updated ${PRIVACY_UPDATED}. This policy explains what the CGA Athletics app and website (“CGA Athletics”, “we”) collect, why, and the choices you have. We collect only what the training service needs. We do not sell your information, show advertising, or use third-party tracking or advertising SDKs.</p>
<h2>What we collect</h2>
<ul>
<li><strong>Account:</strong> your first name, email address and a salted, hashed password (we never store the password itself).</li>
<li><strong>Assessment:</strong> your birth year, training experience, goals, equipment, schedule, workout length, any physical limitations you choose to tell us about, how physical your work is, usual sleep and stress, and how you feel today. We use these answers only to recommend and adapt your program.</li>
<li><strong>Safety screening:</strong> the outcome of the PAR-Q+ screening (cleared or pending clearance) and the date. Your individual answers are not stored.</li>
<li><strong>Training records:</strong> the workouts you log (exercises, loads, reps, effort ratings, notes, durations), readiness check-ins (for example sleep, soreness, stress and, only if you enter them, heart-rate variability and resting heart rate), achievements and Personal Trainer check-ins.</li>
<li><strong>Connected trackers (only if you connect one or import a file):</strong> for each workout, its type, date, start time, duration, distance, calories, average and highest heart rate, and the app or device that recorded it. We do not import routes, locations, titles or notes. Workout files are read on your device; only these summaries are sent to us.</li>
<li><strong>Feedback:</strong> CGA Coach survey answers and messages you send to support.</li>
<li><strong>Subscription:</strong> Apple handles all payments. We receive and verify Apple’s signed subscription records (transaction identifiers, product, purchase and expiry dates, renewal and refund status). We never see your payment card or Apple ID.</li>
</ul>
<h2>How we use it</h2>
<p>To provide your account, recommend and adapt your training, keep your workout history, verify your membership, answer support requests, keep the service secure, and understand in aggregate how the service is used so we can improve it. Business reporting uses counts and totals, not individual profiles. Public training guides count aggregate page and membership-link requests by date, guide and campaign channel, including referral links. Registered campaign links can also record the content label, posting slot and time of filtered landing and membership-link navigation events. These counters do not identify an individual. CGA Athletics uses a first-party campaign cookie for up to 30 days to understand which marketing campaigns lead to trial memberships and paid subscriptions. The cookie is set only when you arrive through a CGA campaign link, holds a random code rather than personal information, and is not set if your browser sends a Global Privacy Control or Do Not Track signal, or if you are in the European Economic Area, the United Kingdom or Switzerland. Campaign information may be associated with your account until account deletion; when you sign in, the campaign is linked to your account once and the cookie is removed. Trial and paid conversions are counted only from Apple's verified subscription records. This attribution system does not use health information or third-party advertising trackers.</p>
<h2>Health and fitness information</h2>
<p>Training and readiness information is used only to provide and improve your training. It is never used for advertising, never sold, and never shared with data brokers. CGA Athletics reads workouts from Apple Health or Health Connect only after you tap Connect and allow it, and only the details listed above. That information is used only to show your workouts in your training log. If you choose to save a finished workout to Apple Health, that happens on your device through Apple’s own tools.</p>
<p>If you connect Strava, we keep each activity’s summary for no more than 7 days, show it only to you, and never use it with artificial intelligence. Disconnecting any tracker on the Connected equipment page removes the workouts it brought in.</p>
<h2>Where it is stored and who processes it</h2>
<p>Your data is stored with Cloudflare (Workers and D1 database), our hosting provider, which processes it on our behalf. Apple processes payments and subscriptions under Apple’s privacy policy. We share information only with these providers, or when the law requires it.</p>
<h2>Retention and deletion</h2>
<p>We keep your account and training history while your account exists — including after a subscription ends, so you can pick up where you left off. You can delete your account at any time in the app: <em>Profile → Delete account</em>. Deleting removes your account, assessment, training records, connected-tracker workouts, readiness check-ins, feedback and support messages. A minimal record of Apple subscription transactions (with no name, email or training data) is kept for accounting and fraud prevention. Campaign conversion counts kept with that record are no longer linked to your account. <strong>Deleting your account does not cancel an Apple subscription</strong> — cancel it in Settings → your name → Subscriptions.</p>
<h2>Your choices and rights</h2>
<p>You can view and correct your information in the app, request a copy, or ask us to delete it, through <a href="/support">Support</a>. Depending on where you live you may have additional rights (for example under the GDPR or US state privacy laws); we honor them for every customer.</p>
<h2>Children</h2>
<p>CGA Athletics programs are for adults 18 and over. Accounts whose birth year shows a person under 18 are placed on hold and cannot open training. We do not knowingly collect information from children under 13; if you believe a child has given us information, contact Support and we will delete it.</p>
<h2>Security</h2>
<p>Connections are encrypted (HTTPS), passwords are hashed with PBKDF2, sessions use signed, HttpOnly cookies or tokens, and Apple subscription data is accepted only after its Apple signature is verified.</p>
<h2>Changes and contact</h2>
<p>We will post any change to this policy here and update the date above. Questions: <a href="/support">cgaathletics.fit/support</a>.</p>`;

const termsBody = `
<p>Last updated ${LEGAL_UPDATED}. These terms apply to the CGA Athletics app and website. By creating an account you agree to them. Apple’s Licensed Application End User License Agreement (<a href="https://www.apple.com/legal/internet-services/itunes/dev/stdeula/">Apple standard EULA</a>) also applies to the iOS app; where these terms and Apple’s EULA differ about the app itself, Apple’s EULA applies.</p>
<h2>The service</h2>
<p>CGA Athletics provides strength and conditioning programs, exercise education, readiness-based recommendations and workout tracking. It is fitness programming and education. <strong>It is not medical care</strong>: CGA Athletics does not diagnose, treat, cure or prevent any disease or condition, and nothing in it is medical advice.</p>
<h2>Your safety</h2>
<p>Exercise carries a risk of injury. Complete the PAR-Q+ safety screening honestly, and talk to a doctor or qualified health professional before you start if the screening, a health condition, an injury, pregnancy or medication gives you any reason to. Stop and seek help if you feel pain, dizziness, chest discomfort or shortness of breath beyond normal exertion. Use equipment safely, train within the effort limits the app gives you, and choose an exercise’s listed alternative whenever an exercise doesn’t suit you. Programs are for adults 18 and over.</p>
<h2>Accounts</h2>
<p>Keep your password private; you are responsible for activity on your account. Give accurate information — the recommendations and safety limits depend on it. You can delete your account in the app at any time.</p>
<h2>Subscription</h2>
<p>Training access requires an active CGA Athletics membership purchased through Apple. See <a href="/subscription">Subscription terms</a>. Prices, the free trial and renewal are as shown at purchase and handled by Apple.</p>
<h2>Acceptable use</h2>
<p>Don’t misuse the service: no attempts to access other accounts, interfere with the service, copy or resell the programs, or use it unlawfully. We may suspend accounts that do.</p>
<h2>Content</h2>
<p>Programs, text, the CGA Athletics name and logo belong to CGA Athletics. Exercise demonstration videos are provided by their creators through YouTube’s embedded player and remain theirs. Your training records are yours.</p>
<h2>Disclaimers and liability</h2>
<p>The service is provided “as is”. To the extent the law allows, CGA Athletics is not liable for indirect or consequential losses, or for injury arising from exercise performed contrary to these terms or the app’s safety guidance. Nothing here limits rights you have under consumer law that cannot be limited.</p>
<h2>Changes</h2>
<p>We may update these terms; we’ll post the new version here and, for material changes, tell you in the app. Questions: <a href="/support">Support</a>.</p>`;

const subscriptionBody = `
<div class="card"><p><strong>CGA Athletics Membership — $7.99 (USD) per month</strong>, or the equivalent price Apple shows in your country.</p>
<p>Eligible new subscribers get a <strong>7-day free trial</strong>. When the trial ends, the monthly price is charged to your Apple ID unless you cancel at least 24 hours before the trial ends.</p></div>
<ul>
<li>Payment is charged to your Apple ID account at confirmation of purchase (or at the end of the free trial).</li>
<li>The subscription renews automatically each month unless auto-renew is turned off at least 24 hours before the end of the current period. Your account is charged for renewal within 24 hours before the end of the current period.</li>
<li>Manage or cancel any time: in the app, <em>Profile → Manage subscription</em>, or iPhone Settings → your name → Subscriptions. There is no long-term commitment and no cancellation fee.</li>
<li>If you cancel, you keep access until the end of the period you paid for (or the end of the trial). Your workout history is kept, so you can come back any time.</li>
<li>The free trial is for eligible new subscribers only; Apple decides eligibility. If you are not eligible, the app shows the monthly price without a trial.</li>
<li>Refunds are handled by Apple: <a href="https://reportaproblem.apple.com">reportaproblem.apple.com</a>.</li>
<li>Already subscribed on another device, or reinstalled the app? Sign in and tap <em>Restore purchases</em> — you never need to buy a second subscription.</li>
<li>One membership, everything included: personalized programs, adaptive recommendations, the Personal Trainer, exercise demonstrations, readiness tracking, progress tracking and the CGA training library. No ads and no add-ons.</li>
</ul>
<p>See also <a href="/terms">Terms of Use</a> and <a href="/privacy">Privacy Policy</a>.</p>`;

const supportBody = sent => `
${sent ? '<div class="card" role="status"><p><strong>Thanks — your message is in.</strong> We read every message and reply to the contact you gave, usually within two business days.</p></div>' : ""}
<h2>Common questions</h2>
<p><strong>Restore my membership on a new phone.</strong> Sign in with your CGA email and password, then tap <em>Restore purchases</em> on the membership screen.</p>
<p><strong>Cancel or change my subscription.</strong> In the app: <em>Profile → Manage subscription</em>, or iPhone Settings → your name → Subscriptions.</p>
<p><strong>Refunds.</strong> Apple handles refunds at <a href="https://reportaproblem.apple.com">reportaproblem.apple.com</a>.</p>
<p><strong>Delete my account.</strong> In the app: <em>Profile → Delete account</em>. This deletes your training records. It does not cancel an Apple subscription — cancel that in Subscriptions first.</p>
<p><strong>My workouts are capped at a low effort.</strong> That is the safety screening: until a coach clears a “yes” answer, sessions stay bodyweight-only at RPE 5 or below; members 45 and over stay at RPE 7 or below until cleared. Send us a message to arrange clearance.</p>
<h2>Contact us</h2>
<form method="post" action="/support" class="card">
<label>Your email (so we can reply)<input name="contact" type="email" required autocomplete="email"></label>
<label>Topic<select name="topic"><option value="subscription">Subscription or billing</option><option value="account">Account or sign-in</option><option value="training">Training or program</option><option value="privacy">Privacy or data request</option><option value="other">Something else</option></select></label>
<label>Message<textarea name="message" required maxlength="4000"></textarea></label>
<button type="submit">Send message</button>
</form>`;

const deleteHelpBody = `
<p>You can delete your CGA Athletics account and its data at any time, from inside the app:</p>
<ol><li>Open the CGA Athletics app and sign in.</li><li>Go to <strong>Profile</strong>.</li><li>Tap <strong>Delete account</strong>, confirm with your password.</li></ol>
<p>Deleting removes your account, assessment, training records, connected-tracker workouts, readiness check-ins, achievements, feedback and support messages. A minimal record of Apple subscription transactions (no name, email or training data) is kept for accounting.</p>
<p><strong>Deleting your account does not cancel your Apple subscription.</strong> Cancel it in iPhone Settings → your name → Subscriptions.</p>
<p>Can’t open the app? Send a deletion request through <a href="/support">Support</a> from the email on your account.</p>`;

function publicPageResponse(request, env, url) {
  const growth = growthPageResponse(request, env, url);
  if (growth) return growth;
  const html = body => new Response(body, {headers:{...responseHeaders, "Content-Type":"text/html; charset=utf-8"}});
  const pages = {
    "/privacy":["Privacy Policy", privacyBody],
    "/terms":["Terms of Use", termsBody],
    "/subscription":["Subscription terms", subscriptionBody],
    "/delete-account":["Delete your account", deleteHelpBody]
  };
  if (request.method === "GET" && Object.hasOwn(pages, url.pathname)) {
    return html(publicShell(...pages[url.pathname]));
  }
  if (url.pathname === "/support") {
    if (request.method === "GET") return html(publicShell("Support", supportBody(url.searchParams.has("sent"))));
    if (request.method === "POST") {
      return (async () => {
        const response = await supportRequest(request, env, null);
        if (response.status !== 200) return response;
        return new Response(null, {status:303, headers:{...responseHeaders, "Location":"/support?sent=1"}});
      })();
    }
  }
  return null;
}

// Shown at "/" to an App Store member whose membership is not active.
// Their training history is kept; reactivation happens in the iOS app
// (Apple in-app purchase) — this page links to nothing that sells.
const membershipInactivePage = account => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="theme-color" content="#0C1828"><title>Membership inactive · CGA Athletics</title><style>${pageStyle}</style></head>
<body><main><header><p class="eyebrow">CGA ATHLETICS</p><h1>Your membership isn’t active</h1></header>
<p>${account.name ? esc(account.name) + ", your" : "Your"} training history, progress and achievements are saved. Training opens again as soon as your membership is active.</p>
<div class="card"><p>To reactivate or restore your membership, open the <strong>CGA Athletics</strong> app on your iPhone and go to <em>Profile → Membership</em>. If you already subscribed, tap <em>Restore purchases</em>.</p></div>
<p><a href="/trainer-record">Your training record</a> · <a href="https://cgaathletics.fit/support">Support</a></p>
</main></body></html>`;

async function businessPageResponse(request, env, url) {
  const m = await businessMetrics(env);
  const growthRows = await growthSummary(env);
  const acquisitionRows = await acquisitionSummary(env);
  const attributionRows = await attributionSummary(env);
  const qfRows = await qfSummary(env);
  const pct = value => value === null ? "—" : (value * 100).toFixed(1) + "%";
  const usd = value => "$" + value.toFixed(2);
  const rows = [
    ["App account registrations", m.registrations],
    ["Assessments completed", m.assessments],
    ["Members with a first finished workout", m.firstWorkouts],
    ["Free trials started", m.trialsStarted],
    ["Active free trials", m.activeTrials],
    ["Trial-to-paid conversion (ended trials)", pct(m.trialToPaid)],
    ["Active paid subscribers", m.activePaid],
    ["Cancelling at period end", m.cancellingAtPeriodEnd],
    ["Billing retry", m.billingRetry],
    ["Expired", m.expired],
    ["Refunded / revoked", m.refunded],
    ["Retention (active ÷ trials started)", pct(m.retention)],
    ["Monthly recurring revenue (gross)", usd(m.mrrGross)],
    ["MRR after 15% Apple commission", usd(m.mrrAfterCommission)],
    ["Workout completion rate (app members)", pct(m.workoutCompletionRate)]
  ];
  const {results:support} = await env.DB.prepare(
    "SELECT id, created_at, topic, contact, message, done FROM support_requests ORDER BY id DESC LIMIT 25").all();
  await env.DB.prepare(FEEDBACK_TABLE).run();
  const {results:feedbackTrend} = await env.DB.prepare(`SELECT substr(created_at, 1, 7) AS month, COUNT(*) AS n
    FROM feedback GROUP BY month ORDER BY month DESC LIMIT 6`).all();
  return new Response(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Business · Control Room</title><style>${pageStyle}</style></head>
<body><main><header><p class="eyebrow">CONTROL ROOM</p><h1>Business</h1>
<nav><a href="/control">Control Room</a><a href="/members">Members</a><a href="/">App</a></nav></header>
<p>Live App Store customers only: test and App Review accounts and Sandbox purchases are excluded (${m.sandboxSubscriptions} Sandbox subscription${m.sandboxSubscriptions === 1 ? "" : "s"} on record). Revenue here is an estimate from verified Apple records at $7.99/month; <strong>App Store Connect is the authoritative source</strong> for sales, proceeds, downloads, ratings and reviews.</p>
<table><tbody>${rows.map(([label, value]) => `<tr><th scope="row">${label}</th><td>${value}</td></tr>`).join("")}</tbody></table>
${growthSummaryHTML(growthRows)}
${acquisitionSummaryHTML(acquisitionRows)}
${attributionSummaryHTML(attributionRows)}
${qfSummaryHTML(qfRows)}
<h2>Apple notifications (production)</h2>
<table><tbody>${m.notifications.length ? m.notifications.map(n => `<tr><th scope="row">${esc(n.type)}</th><td>${n.n}</td></tr>`).join("") : "<tr><td>None yet</td></tr>"}</tbody></table>
<h2>CGA Coach feedback by month</h2>
<table><tbody>${feedbackTrend.length ? feedbackTrend.map(f => `<tr><th scope="row">${esc(f.month)}</th><td>${f.n}</td></tr>`).join("") : "<tr><td>None yet</td></tr>"}</tbody></table>
<h2>Support requests</h2>
${support.length ? support.map(s => `<div class="card"><p><strong>${esc(s.topic)}</strong> · ${esc(s.created_at.slice(0, 16).replace("T", " "))} · ${esc(s.contact)}</p><p>${esc(s.message)}</p></div>`).join("") : "<p>None yet.</p>"}
</main></body></html>`, {headers:{...responseHeaders, "Content-Type":"text/html; charset=utf-8"}});
}

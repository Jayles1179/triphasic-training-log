// Health & Exercise Risk Acknowledgment (Issue #216) — technical preparation.
// This module is inactive by default. Activation requires a versioned,
// counsel-reviewed and owner-approved text with a matching SHA-256. The
// default config deliberately carries no wording, so unreviewed legal text
// cannot be shown or recorded. Only the dedicated test mode may inject a
// test config; production activation is a reviewed source change.
const RISK_ACK_DEFAULT_CONFIG = Object.freeze({
  active: false,
  version: "",
  text: [],
  contentSha256: "",
  legalCounselReview: "",
  ownerApproval: "",
  approvedAt: ""
});
let riskAckEnsured = false;

async function riskAckSha256(value) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

// Fail closed: active config is used only when every approval field is present
// and the declared content hash matches the exact text lines. No legal copy
// is embedded here.
async function riskAckApprovedConfig(env) {
  const raw = env?.RISK_ACK_TEST_MODE === "1" && env.RISK_ACK_TEST_CONFIG
    ? env.RISK_ACK_TEST_CONFIG : RISK_ACK_DEFAULT_CONFIG;
  if (!raw || raw.active !== true) return null;
  const version = String(raw.version ?? "").trim();
  const text = Array.isArray(raw.text) ? raw.text.map(line => String(line)) : [];
  const legalCounselReview = String(raw.legalCounselReview ?? "").trim();
  const ownerApproval = String(raw.ownerApproval ?? "").trim();
  const approvedAt = String(raw.approvedAt ?? "").trim();
  const contentSha256 = String(raw.contentSha256 ?? "").trim().toLowerCase();
  if (!version || version.length > 64 || !text.length || text.some(line => !line.trim())) return null;
  if (!legalCounselReview || !ownerApproval || !/^\d{4}-\d{2}-\d{2}/.test(approvedAt)) return null;
  if (!/^[0-9a-f]{64}$/.test(contentSha256)) return null;
  const actual = await riskAckSha256(text.join("\n"));
  if (actual !== contentSha256) return null;
  return {active: true, version, text, contentSha256, approvedAt};
}

async function ensureRiskAck(env) {
  if (riskAckEnsured) return;
  const statements = RISK_ACK_SCHEMA.split(";").map(part => part.trim()).filter(Boolean);
  for (const sql of statements) await env.DB.prepare(sql).run();
  riskAckEnsured = true;
}

async function riskAckRecordRows(env, userId) {
  return env.DB.prepare(`SELECT a.document_version, a.content_sha256, a.accepted_at, d.text
    FROM risk_acknowledgments a
    JOIN risk_ack_documents d ON d.version = a.document_version AND d.content_sha256 = a.content_sha256
    WHERE a.user_id = ?
    ORDER BY a.accepted_at DESC, a.document_version DESC`).bind(userId).all();
}

// Shell meta for the client gate. Fixed accounts and inactive deployments get
// only {"active":false}; no unapproved wording is ever sent to the browser.
async function riskAckMetaFor(env, account) {
  if (!account?.member) return {active: false};
  const config = await riskAckApprovedConfig(env);
  if (!config) return {active: false};
  await ensureRiskAck(env);
  const rows = (await riskAckRecordRows(env, account.id)).results;
  const current = rows.find(row => row.document_version === config.version) ?? null;
  return {
    active: true,
    required: !current,
    version: config.version,
    contentSha256: config.contentSha256,
    text: config.text,
    acceptedVersion: current?.document_version ?? null,
    acceptedAt: current?.accepted_at ?? null
  };
}

// Server-side gate for a member creating a NEW training record (Issue #216).
// Any new session or conditioning entry is refused until the current approved
// version is acknowledged, regardless of which fields it contains (a completed
// set saved without workoutStartedAt must not bypass the gate). Editing a
// non-empty session/conditioning record already in the stored journal, and
// inactive configurations, are untouched. Returns the refusal body or null.
async function riskAckJournalStartGate(env, account, userId, patch) {
  if (!account?.member) return null;
  const config = await riskAckApprovedConfig(env);
  if (!config) return null;
  const sessions = patch?.sessions;
  const conditioning = patch?.conditioning;
  const records = value => value && typeof value === "object" && !Array.isArray(value)
    ? Object.entries(value).filter(([, record]) => record && typeof record === "object" && !Array.isArray(record)) : [];
  const newSessions = records(sessions), newConditioning = records(conditioning);
  if (!newSessions.length && !newConditioning.length) return null;
  const row = await env.DB.prepare("SELECT data FROM training_logs WHERE user_id = ?").bind(userId).first();
  let prior = {};
  try { prior = row ? JSON.parse(row.data) : {}; } catch { prior = {}; }
  const priorSessions = prior && typeof prior.sessions === "object" && !Array.isArray(prior.sessions) ? prior.sessions : {};
  const priorConditioning = prior && typeof prior.conditioning === "object" && !Array.isArray(prior.conditioning) ? prior.conditioning : {};
  const existingRecord = record => record && typeof record === "object" && !Array.isArray(record) && Object.keys(record).length > 0;
  const needsCurrent = newSessions.some(([key]) => !existingRecord(priorSessions[key])) ||
    newConditioning.some(([key]) => !existingRecord(priorConditioning[key]));
  if (!needsCurrent) return null;
  await ensureRiskAck(env);
  const accepted = await env.DB.prepare(
    "SELECT 1 AS ok FROM risk_acknowledgments WHERE user_id = ? AND document_version = ? AND content_sha256 = ?")
    .bind(account.id, config.version, config.contentSha256).first();
  if (accepted) return null;
  return {
    error: "Health & Exercise Risk Acknowledgment required before starting a workout",
    code: "RISK_ACK_REQUIRED", version: config.version, contentSha256: config.contentSha256
  };
}

async function riskAckRoute(request, env, account, url) {
  if (!account) return json({error: "Sign-in required"}, 401);
  if (!account.member) return json({error: "Risk acknowledgment is for member accounts"}, 403);
  if (previewReferer(request)) return json({error: "Control-room previews are read-only"}, 403);
  if (account.underage) return json({error: "Account held by the age gate"}, 403);
  const config = await riskAckApprovedConfig(env);
  if (!config) {
    if (request.method === "GET") return json({active: false});
    return json({error: "Acknowledgment is not active"}, 403);
  }
  await ensureRiskAck(env);
  if (request.method === "GET") {
    const rows = (await riskAckRecordRows(env, account.id)).results;
    const current = rows.find(row => row.document_version === config.version) ?? null;
    return json({
      active: true, version: config.version, contentSha256: config.contentSha256,
      text: config.text, required: !current, accepted: !!current,
      acceptedAt: current?.accepted_at ?? null,
      records: rows.map(row => ({
        version: row.document_version, contentSha256: row.content_sha256,
        acceptedAt: row.accepted_at, text: JSON.parse(row.text)
      }))
    });
  }
  if (request.method !== "POST") return json({error: "Method not allowed"}, 405);
  if (request.headers.get("Origin") !== url.origin) return json({error: "Invalid request origin"}, 403);
  let body = null;
  try { body = await request.json(); } catch { body = null; }
  if (!body || body.acknowledged !== true || body.version !== config.version ||
      body.contentSha256 !== config.contentSha256) {
    return json({error: "Acknowledgment does not match the current approved version"}, 400);
  }
  const now = new Date().toISOString();
  await env.DB.prepare(`INSERT OR IGNORE INTO risk_ack_documents
    (version, content_sha256, text, approved_at, created_at) VALUES (?, ?, ?, ?, ?)`)
    .bind(config.version, config.contentSha256, JSON.stringify(config.text), config.approvedAt, now).run();
  await env.DB.prepare(`INSERT OR IGNORE INTO risk_acknowledgments
    (user_id, document_version, content_sha256, accepted_at) VALUES (?, ?, ?, ?)`)
    .bind(account.id, config.version, config.contentSha256, now).run();
  const row = await env.DB.prepare(
    "SELECT document_version, accepted_at FROM risk_acknowledgments WHERE user_id = ? AND document_version = ?")
    .bind(account.id, config.version).first();
  return json({ok: true, accepted: true, version: row.document_version,
    contentSha256: config.contentSha256, acceptedAt: row.accepted_at});
}

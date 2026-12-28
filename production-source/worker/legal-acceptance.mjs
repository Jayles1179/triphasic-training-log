// Versioned legal acceptance infrastructure (Issue #294), reusing the #216
// versioned-acceptance pattern. This module is INACTIVE by default and
// carries NO legal wording: activation requires a versioned document with
// counsel review, owner approval, the exact owner-verified legal entity name
// (for the terms), a matching SHA-256 of the exact text lines, and a unique
// kind. Any missing approval or hash mismatch fails closed.
//
// Documents are distinguished by kind:
//   terms            — contract terms (required before a new workout when active)
//   privacy_notice   — privacy notice acknowledgement (required when active)
//   tracker_consent  — optional consent for connected trackers (never required to train)
//   marketing_consent— optional consent for marketing (never required to train)
// Accepting one kind never records another. Every acceptance is stored with
// the server timestamp against the immutable document version/hash; existing
// records are never rewritten or backfilled ("no false retroactive acceptance").
// Decline never blocks subscription management, cancellation, support,
// deletion or access to existing history; the only prepared gate is a NEW
// workout start, mirroring the #216 risk acknowledgment gate.
const LEGAL_ACCEPTANCE_DEFAULT_CONFIG = Object.freeze({active: false, documents: []});
const LEGAL_ACCEPTANCE_KINDS = Object.freeze(["terms", "privacy_notice", "tracker_consent", "marketing_consent"]);
const LEGAL_ACCEPTANCE_OPTIONAL_KINDS = Object.freeze(["tracker_consent", "marketing_consent"]);
let legalAcceptanceEnsured = false;

async function legalAcceptanceSha256(value) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("");
}

// Fail closed: every document must have all approval fields, a matching hash,
// and the terms document must name the exact legal entity verified by the
// owner. No legal copy is embedded here.
async function legalAcceptanceApprovedConfig(env) {
  const raw = env?.LEGAL_ACCEPTANCE_TEST_MODE === "1" && env.LEGAL_ACCEPTANCE_TEST_CONFIG
    ? env.LEGAL_ACCEPTANCE_TEST_CONFIG : LEGAL_ACCEPTANCE_DEFAULT_CONFIG;
  if (!raw || raw.active !== true || !Array.isArray(raw.documents) || !raw.documents.length) return null;
  const documents = [];
  for (const item of raw.documents) {
    const kind = String(item?.kind ?? "").trim();
    if (!LEGAL_ACCEPTANCE_KINDS.includes(kind)) return null;
    const version = String(item?.version ?? "").trim();
    const text = Array.isArray(item?.text) ? item.text.map(line => String(line)) : [];
    const contentSha256 = String(item?.contentSha256 ?? "").trim().toLowerCase();
    const legalCounselReview = String(item?.legalCounselReview ?? "").trim();
    const ownerApproval = String(item?.ownerApproval ?? "").trim();
    const approvedAt = String(item?.approvedAt ?? "").trim();
    const legalEntity = String(item?.legalEntity ?? "").trim();
    if (!version || version.length > 64 || !text.length || text.some(line => !line.trim())) return null;
    if (!legalCounselReview || !ownerApproval || !/^\d{4}-\d{2}-\d{2}/.test(approvedAt)) return null;
    if (kind === "terms" && (!legalEntity || legalEntity.length > 200)) return null;
    if (legalEntity.length > 200) return null;
    if (!/^[0-9a-f]{64}$/.test(contentSha256)) return null;
    if (await legalAcceptanceSha256(text.join("\n")) !== contentSha256) return null;
    const required = LEGAL_ACCEPTANCE_OPTIONAL_KINDS.includes(kind) ? false : item.required !== false;
    documents.push({kind, version, text, contentSha256, legalEntity, approvedAt, required});
  }
  const seen = new Set();
  for (const doc of documents) {
    if (seen.has(doc.kind)) return null;
    seen.add(doc.kind);
  }
  return {active: true, documents};
}

async function ensureLegalAcceptance(env) {
  if (legalAcceptanceEnsured) return;
  for (const sql of LEGAL_ACCEPTANCE_SCHEMA.split(";").map(part => part.trim()).filter(Boolean)) {
    await env.DB.prepare(sql).run();
  }
  legalAcceptanceEnsured = true;
}

async function legalAcceptanceRecordRows(env, userId) {
  if (!userId) return {results: []};
  return env.DB.prepare(`SELECT a.kind, a.document_version, a.content_sha256, a.accepted_at, d.text
    FROM legal_acceptances a
    JOIN legal_documents d ON d.kind = a.kind AND d.version = a.document_version AND d.content_sha256 = a.content_sha256
    WHERE a.user_id = ?
    ORDER BY a.accepted_at DESC, a.kind`).bind(userId).all();
}

// Inactive deployments send only {"active":false}. Active deployments send
// the approved documents and this account's own acceptance state/records.
async function legalAcceptanceStateFor(env, account = null) {
  const config = await legalAcceptanceApprovedConfig(env);
  if (!config) return {active: false};
  await ensureLegalAcceptance(env);
  const rows = account?.member ? (await legalAcceptanceRecordRows(env, account.id)).results : [];
  const documents = config.documents.map(doc => {
    const current = rows.find(row => row.kind === doc.kind && row.document_version === doc.version &&
      row.content_sha256 === doc.contentSha256) ?? null;
    return {
      kind: doc.kind, version: doc.version, contentSha256: doc.contentSha256, text: doc.text,
      legalEntity: doc.legalEntity || null, approvedAt: doc.approvedAt, required: doc.required,
      accepted: !!current, acceptedAt: current?.accepted_at ?? null
    };
  });
  return {
    active: true,
    documents,
    records: rows.map(row => ({
      kind: row.kind, version: row.document_version, contentSha256: row.content_sha256,
      acceptedAt: row.accepted_at, text: JSON.parse(row.text)
    }))
  };
}

async function legalAcceptanceMetaFor(env, account) {
  if (!account?.member) return {active: false};
  return legalAcceptanceStateFor(env, account);
}

// Store the immutable approved document once. A stored version with different
// content is a conflict and fails closed (an approved version cannot change).
async function legalAcceptanceStoreDocument(env, doc, now) {
  const existing = await env.DB.prepare(
    "SELECT content_sha256 FROM legal_documents WHERE kind = ? AND version = ?").bind(doc.kind, doc.version).first();
  if (existing && existing.content_sha256 !== doc.contentSha256) return false;
  if (!existing) {
    await env.DB.prepare(`INSERT OR IGNORE INTO legal_documents
      (kind, version, content_sha256, text, legal_entity, approved_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)`).bind(doc.kind, doc.version, doc.contentSha256,
      JSON.stringify(doc.text), doc.legalEntity || null, doc.approvedAt, now).run();
  }
  return true;
}

// Record one kind exactly as approved, with a server timestamp. Repeat
// acceptance is idempotent (keeps the first timestamp). Accepting terms never
// records tracker_consent or marketing_consent.
async function legalAcceptanceRecord(env, account, body) {
  if (!account) return json({error: "Sign-in required"}, 401);
  if (!account.member) return json({error: "Legal acceptance is for member accounts"}, 403);
  if (account.underage) return json({error: "Account held by the age gate"}, 403);
  const config = await legalAcceptanceApprovedConfig(env);
  if (!config) return json({error: "Legal acceptance is not active"}, 403);
  const kind = String(body?.kind ?? "").trim();
  const doc = config.documents.find(item => item.kind === kind);
  if (!doc) return json({error: "Unknown document"}, 400);
  if (body?.accepted !== true || body?.version !== doc.version || body?.contentSha256 !== doc.contentSha256) {
    return json({error: "Acceptance does not match the current approved version"}, 400);
  }
  await ensureLegalAcceptance(env);
  const now = new Date().toISOString();
  if (!await legalAcceptanceStoreDocument(env, doc, now)) {
    return json({error: "This approved document version conflicts with the stored immutable version"}, 409);
  }
  await env.DB.prepare(`INSERT OR IGNORE INTO legal_acceptances
    (user_id, kind, document_version, content_sha256, accepted_at) VALUES (?, ?, ?, ?, ?)`)
    .bind(account.id, doc.kind, doc.version, doc.contentSha256, now).run();
  const row = await env.DB.prepare(`SELECT accepted_at FROM legal_acceptances
    WHERE user_id = ? AND kind = ? AND document_version = ?`).bind(account.id, doc.kind, doc.version).first();
  return json({ok: true, accepted: true, kind: doc.kind, version: doc.version,
    contentSha256: doc.contentSha256, acceptedAt: row?.accepted_at ?? now});
}

// Registration: when an approved configuration is active, required
// terms/privacy documents must be affirmatively accepted in the same request.
// Inactive configuration returns {ok:true, active:false} and changes nothing.
async function legalAcceptanceRegistrationRequirement(env, acceptances) {
  const config = await legalAcceptanceApprovedConfig(env);
  if (!config) return {ok: true, active: false, accepted: []};
  const required = config.documents.filter(doc => doc.required && !LEGAL_ACCEPTANCE_OPTIONAL_KINDS.includes(doc.kind));
  if (!required.length) return {ok: true, active: true, accepted: []};
  const list = Array.isArray(acceptances) ? acceptances : [];
  const accepted = [];
  const missing = [];
  for (const doc of required) {
    const match = list.find(item => item && item.kind === doc.kind && item.version === doc.version &&
      item.contentSha256 === doc.contentSha256 && item.accepted === true);
    if (match) accepted.push(doc); else missing.push({kind: doc.kind, version: doc.version, contentSha256: doc.contentSha256});
  }
  return missing.length ? {ok: false, active: true, accepted: [], missing} : {ok: true, active: true, accepted};
}

async function legalAcceptanceRecordAccepted(env, userId, accepted) {
  if (!accepted?.length) return;
  await ensureLegalAcceptance(env);
  const now = new Date().toISOString();
  const conflict = "Approved legal document version conflicts with the stored immutable version";
  // Refuse before inserting any acceptance when an approved version conflicts
  // with the stored immutable document; registration then rolls back.
  for (const doc of accepted) {
    const existing = await env.DB.prepare(
      "SELECT content_sha256 FROM legal_documents WHERE kind = ? AND version = ?").bind(doc.kind, doc.version).first();
    if (existing && existing.content_sha256 !== doc.contentSha256) throw new Error(conflict);
  }
  for (const doc of accepted) {
    if (!await legalAcceptanceStoreDocument(env, doc, now)) throw new Error(conflict);
    await env.DB.prepare(`INSERT OR IGNORE INTO legal_acceptances
      (user_id, kind, document_version, content_sha256, accepted_at) VALUES (?, ?, ?, ?, ?)`)
      .bind(userId, doc.kind, doc.version, doc.contentSha256, now).run();
  }
}

// Prepared gate for a member creating a NEW training record (same rule as
// #216): any new session or conditioning entry is refused regardless of which
// fields it contains. Editing existing history and inactive configurations are
// untouched. Optional tracker/marketing consents are never required here.
async function legalAcceptanceJournalStartGate(env, account, userId, patch) {
  if (!account?.member) return null;
  const config = await legalAcceptanceApprovedConfig(env);
  if (!config) return null;
  const required = config.documents.filter(doc => doc.required);
  if (!required.length) return null;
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
  await ensureLegalAcceptance(env);
  const rows = (await legalAcceptanceRecordRows(env, account.id)).results;
  const missing = required.filter(doc => !rows.some(row => row.kind === doc.kind &&
    row.document_version === doc.version && row.content_sha256 === doc.contentSha256));
  if (!missing.length) return null;
  return {
    error: "Accept the current Terms and Privacy notice to start a new workout",
    code: "LEGAL_ACCEPTANCE_REQUIRED",
    missing: missing.map(doc => ({kind: doc.kind, version: doc.version, contentSha256: doc.contentSha256}))
  };
}

// GET is public (approved legal documents, inactive returns {active:false});
// POST records one signed-in member's exact-version acceptance.
async function legalAcceptanceRoute(request, env, account, url) {
  if (request.method === "GET" || request.method === "HEAD") {
    return json(await legalAcceptanceStateFor(env, account));
  }
  if (request.method !== "POST") return json({error: "Method not allowed"}, 405);
  if (!account) return json({error: "Sign-in required"}, 401);
  if (!account.member) return json({error: "Legal acceptance is for member accounts"}, 403);
  if (previewReferer(request)) return json({error: "Control-room previews are read-only"}, 403);
  if (request.headers.get("Origin") !== url.origin) return json({error: "Invalid request origin"}, 403);
  const source = await request.text();
  if (source.length > 20000) return json({error: "Request is too large"}, 413);
  let body = null;
  try { body = JSON.parse(source); } catch { body = null; }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({error: "Invalid JSON"}, 400);
  return legalAcceptanceRecord(env, account, body);
}

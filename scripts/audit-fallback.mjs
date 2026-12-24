// Deterministic fallback for failed Claude audit jobs (Refs #148 #111).
// Pure classifier + durable queue: no network, no credentials, never triggers workflows.
// Circuit breaker: >=3 consecutive infra failures -> OPEN, stop re-triggers,
// queue verdict requests durably, route to genuinely independent alternate
// reviewer (never the builder), auto-resume on health probe success.
// Approval binds to exact commit/artifact hash; unavailable alternate retains gate.
import { readFileSync, renameSync, mkdirSync, lstatSync, openSync, writeSync, fsyncSync, closeSync, chmodSync, unlinkSync } from 'node:fs';
import { dirname, basename, join } from 'node:path';
import { randomBytes } from 'node:crypto';
export const INFRA_FAILURE = 'infra_failure';
export const CLAIM_LEASE_MS = 12 * 60 * 60 * 1000;
const HASH_RE = /^[0-9a-f]{8,64}$/i;
const STATUSES = new Set(['queued_checkpoint', 'in_review', 'approved_exact_hash', 'rejected']);
export const normalizeIdentity = v => typeof v === 'string' ? v.trim().replace(/\s+/g, ' ').toLowerCase() : '';
export function normalizeHash(v) {
  if (typeof v !== 'string' || !HASH_RE.test(v.trim())) return null;
  return v.trim().toLowerCase();
}
function validTime(v) { const t = Date.parse(v); return Number.isFinite(t) ? t : null; }
export function classifyRun(run) {
  if (!run || typeof run !== 'object') return 'ignored';
  if (run.conclusion === 'skipped' || run.conclusion === 'cancelled') return 'ignored';
  if (run.conclusion === 'success') return 'healthy';
  if (run.conclusion === 'failure' && run.verdict_posted) return 'verdict_fail';
  if (run.conclusion === 'failure') {
    const start = validTime(run.started_at), end = validTime(run.completed_at);
    // Missing/invalid timestamps or clock skew (end<start) cannot prove an
    // infra failure, and must not reset the streak either (fail-closed).
    if (start === null || end === null || end < start) return 'unknown_failure';
    return (end - start) / 1000 <= 120 ? INFRA_FAILURE : 'other_failure';
  }
  return 'other_failure';
}
export function auditFallbackState({ runs = [], pending = [], now = Date.now(), builder = null, alternateAvailable = true } = {}) {
  if (!Array.isArray(runs) || !Array.isArray(pending)) throw new TypeError('runs and pending must be arrays');
  if (!Number.isFinite(now)) throw new TypeError('now must be a finite timestamp');
  if (typeof alternateAvailable !== 'boolean') throw new TypeError('alternateAvailable must be boolean');
  // Order newest-first by completion/start time (input order is not trusted)
  // and dedupe the same run reported twice so it cannot open the breaker alone.
  const seen = new Set(); const ordered = [];
  for (const run of runs) {
    const id = run && (run.id ?? run.run_id ?? run.runId);
    if (id != null) { if (seen.has(String(id))) continue; seen.add(String(id)); }
    ordered.push(run);
  }
  ordered.sort((a, b) => (validTime(b?.completed_at) ?? validTime(b?.started_at) ?? -Infinity)
    - (validTime(a?.completed_at) ?? validTime(a?.started_at) ?? -Infinity));
  const classified = ordered.map(classifyRun).filter(c => c !== 'ignored');
  let consecutiveInfra = 0;
  for (const c of classified) {
    if (c === INFRA_FAILURE) consecutiveInfra++;
    else if (c === 'unknown_failure') continue; // neither counts nor resets
    else break;
  }
  const breakerOpen = consecutiveInfra >= 3;
  const alternateFor = b => (alternateAvailable && normalizeIdentity(b) !== 'chatgpt') ? 'ChatGPT' : null;
  const alternate = alternateFor(builder);
  const queuedRequests = breakerOpen
    ? pending.map(p => ({ ...p, status: 'queued_checkpoint', alternateReviewer: alternateFor(p?.builder ?? builder) }))
    : pending.map(p => ({ ...p }));
  const gateRetained = breakerOpen && (!alternate || queuedRequests.some(p => !p.alternateReviewer));
  return {
    state: breakerOpen ? 'DOWN' : consecutiveInfra > 0 ? 'DEGRADED' : 'HEALTHY',
    consecutiveInfraFailures: consecutiveInfra,
    circuitBreakerOpen: breakerOpen,
    retriggerAllowed: !breakerOpen,
    backoffHours: breakerOpen ? 12 : consecutiveInfra * 2,
    queuedRequests,
    alternateReviewer: breakerOpen ? alternate : null,
    gateRetained,
    autoApprove: false,
    selfAuditForbidden: true,
    healthProbe: breakerOpen ? 'watch_next_organic_claude_run_success_then_close_breaker_and_replay_queue_once' : 'none',
    autoResume: breakerOpen ? 'on_first_successful_claude_run' : 'immediate',
    evidence: { classifiedRuns: classified, evaluatedAt: new Date(now).toISOString() },
  };
}
// Durable queue: JSON file, atomic replace, survives restarts/deployments.
function validateQueue(q) {
  if (!q || typeof q !== 'object' || !Array.isArray(q.requests)) throw new Error('corrupt queue: requests array missing');
  const ids = new Set();
  for (const r of q.requests) {
    if (!r || typeof r !== 'object' || typeof r.id !== 'string' || !r.id) throw new Error('corrupt queue: bad request entry');
    if (ids.has(r.id)) throw new Error(`corrupt queue: duplicate request id ${r.id}`);
    ids.add(r.id);
    if (!normalizeIdentity(r.builder)) throw new Error('corrupt queue: builder missing');
    if (!normalizeHash(r.artifactHash || r.commitSha)) throw new Error('corrupt queue: bad exact hash');
    if (r.status !== undefined && !STATUSES.has(r.status)) throw new Error('corrupt queue: bad status');
    if (r.verdict != null && !['PASS', 'FAIL'].includes(r.verdict)) throw new Error('corrupt queue: bad verdict');
    if (r.verdict != null && (r.verdict === 'PASS') !== (r.status === 'approved_exact_hash')) throw new Error('corrupt queue: verdict/status mismatch');
  }
  return q;
}
export function readQueue(path) {
  let raw;
  try {
    if (lstatSync(path).isSymbolicLink()) throw new Error('refusing symlinked queue file');
    raw = readFileSync(path, 'utf8');
  } catch (e) { if (e.code === 'ENOENT') return { requests: [] }; throw e; }
  // Corruption is loud, never silently reset to empty (which would lose
  // queued verdicts and let the next write overwrite the evidence).
  let parsed; try { parsed = JSON.parse(raw); } catch { throw new Error(`corrupt queue: invalid JSON at ${path} (preserved, not overwritten)`); }
  return validateQueue(parsed);
}
export function writeQueue(path, queue) {
  validateQueue(queue);
  const dir = dirname(path); mkdirSync(dir, { recursive: true });
  try { if (lstatSync(path).isSymbolicLink()) throw new Error('refusing symlinked queue file'); }
  catch (e) { if (e.code !== 'ENOENT') throw e; }
  // Unique O_EXCL temp (no fixed-name race / pre-planted symlink), 0600,
  // fsync file + directory so the rename is durable across crashes.
  const tmp = join(dir, `.${basename(path)}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`);
  const fd = openSync(tmp, 'wx', 0o600);
  try { writeSync(fd, JSON.stringify(queue, null, 2)); fsyncSync(fd); } finally { closeSync(fd); }
  try { renameSync(tmp, path); } catch (e) { try { unlinkSync(tmp); } catch {} throw e; }
  chmodSync(path, 0o600);
  const dfd = openSync(dir, 'r'); try { fsyncSync(dfd); } finally { closeSync(dfd); }
  return queue;
}
function validateKey(key) {
  if (typeof key !== 'string' || !key.trim() || key.length > 200 || /[@\u0000-\u001f\u007f]/.test(key)) throw new Error('invalid key');
  return key.trim();
}
function validateBranchPath(branch, path) {
  for (const [name, v] of [['branch', branch], ['path', path]]) {
    if (v == null) continue;
    if (typeof v !== 'string' || !v || v.length > 512 || /[\u0000-\u001f\u007f\\?#\s]/.test(v)
      || v.startsWith('/') || v.startsWith('-') || v.split('/').includes('..') || v.split('/').includes('.'))
      throw new Error(`invalid ${name}`);
  }
}
const reqId = r => `${r.key}@${r.artifactHash || r.commitSha}`;
export function enqueue(queue, request) {
  validateQueue(queue);
  if (!request || typeof request !== 'object') throw new Error('request required');
  const key = validateKey(request.key);
  if (!normalizeIdentity(request.builder)) throw new Error('builder required');
  if (request.artifactHash && request.commitSha) throw new Error('ambiguous exact hash: give artifactHash or commitSha, not both');
  const hash = normalizeHash(request.artifactHash || request.commitSha);
  if (!hash) throw new Error('exact hash must be 8-64 hex characters');
  validateBranchPath(request.branch, request.path);
  // Allowlist fields only: caller-supplied status/verdict/claimedBy/reviewer
  // or credential-like extras never enter the durable queue.
  const clean = { key, builder: request.builder.trim(), ...(request.artifactHash ? { artifactHash: hash } : { commitSha: hash }) };
  for (const f of ['branch', 'path', 'criteria']) if (request[f] != null) clean[f] = request[f];
  const id = reqId(clean);
  const existing = queue.requests.find(r => r.id === id);
  if (existing && existing.status !== 'rejected') return { queue, deduped: true, id };
  if (existing) queue.requests.splice(queue.requests.indexOf(existing), 1); // requeue after rejection replaces, never duplicates the id
  queue.requests.push({ ...clean, id, status: 'queued_checkpoint', claimedBy: null, claimedAt: null, claimExpiresAt: null, verdict: null, reviewer: null });
  return { queue, deduped: false, id };
}
const claimExpired = (r, now) => r.claimedBy && r.claimExpiresAt && Date.parse(r.claimExpiresAt) <= now;
export function claim(queue, id, reviewer, { now = Date.now(), leaseMs = CLAIM_LEASE_MS } = {}) {
  const r = queue.requests.find(x => x.id === id);
  if (!r) return { ok: false, reason: 'not_found' };
  if (!normalizeIdentity(reviewer)) return { ok: false, reason: 'reviewer_required' };
  if (normalizeIdentity(reviewer) === normalizeIdentity(r.builder)) return { ok: false, reason: 'self_audit_forbidden' };
  if (r.verdict || r.status === 'approved_exact_hash' || r.status === 'rejected') return { ok: false, reason: 'already_decided' };
  if (r.claimedBy && normalizeIdentity(r.claimedBy) !== normalizeIdentity(reviewer) && !claimExpired(r, now))
    return { ok: false, reason: 'already_claimed', claimedBy: r.claimedBy };
  r.claimedBy = reviewer.trim(); r.status = 'in_review';
  r.claimedAt = new Date(now).toISOString(); r.claimExpiresAt = new Date(now + leaseMs).toISOString();
  return { ok: true, request: r };
}
export function decide(queue, id, { reviewer, verdict, reviewedHash, now = Date.now() } = {}) {
  const r = queue.requests.find(x => x.id === id);
  if (!r) return { ok: false, reason: 'not_found' };
  if (!['PASS', 'FAIL'].includes(verdict)) return { ok: false, reason: 'bad_verdict' };
  if (!normalizeIdentity(reviewer)) return { ok: false, reason: 'reviewer_required' };
  if (normalizeIdentity(reviewer) === normalizeIdentity(r.builder)) return { ok: false, reason: 'self_audit_forbidden' };
  if (r.verdict) return { ok: false, reason: 'already_decided', verdict: r.verdict };
  if (!r.claimedBy || normalizeIdentity(r.claimedBy) !== normalizeIdentity(reviewer)) return { ok: false, reason: 'not_claimant' };
  if (claimExpired(r, now)) return { ok: false, reason: 'claim_expired' };
  const exact = normalizeHash(r.artifactHash || r.commitSha);
  if (normalizeHash(reviewedHash) !== exact) return { ok: false, reason: 'stale_or_mismatched_hash', exact };
  r.verdict = verdict; r.reviewer = reviewer.trim(); r.status = verdict === 'PASS' ? 'approved_exact_hash' : 'rejected';
  return { ok: true, request: r };
}
// Recovery: replay queued/undecided once; live claims and decided never duplicate.
// Expired claims are replayable so a dead reviewer cannot wedge the queue.
export function replayable(queue, now = Date.now()) {
  return queue.requests.filter(r => !r.verdict && r.status !== 'rejected' && r.status !== 'approved_exact_hash'
    && (!r.claimedBy || claimExpired(r, now)));
}
export function evidencePack(request, repo = 'Jayles1179/triphasic-training-log') {
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('invalid repo');
  validateBranchPath(request.branch, request.path);
  const enc = v => v.split('/').map(encodeURIComponent).join('/');
  return {
    key: request.key, builder: request.builder,
    exactHash: normalizeHash(request.artifactHash || request.commitSha),
    branch: request.branch, path: request.path, criteria: request.criteria || null,
    github: request.branch && request.path ? `https://github.com/${repo}/blob/${enc(request.branch)}/${enc(request.path)}` : null,
    issue: `https://github.com/${repo}/issues/111`,
  };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const input = JSON.parse(process.argv[2] || '{}');
  console.log(JSON.stringify(auditFallbackState(input), null, 2));
}

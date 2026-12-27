#!/usr/bin/env node
// CGA #219 deterministic capacity decision helper. No credentials, network,
// agent dispatch, or write permissions. Input is a bounded, normalized record
// from a trusted coordinator, not authentication or audit authority. The
// protected governance guard remains the only merge/deploy authorization.
// Status is advisory; unknown/missing evidence fails closed.
import { pathToFileURL } from 'node:url';
import { createHash } from 'node:crypto';

const key = (...parts) => JSON.stringify(parts);
const actors = Object.freeze({Claude:['Claude'],Freebuff:['Freebuff'],Ren:['Ren'],Kilo:['Kilo'],'Ren+Kilo':['Ren','Kilo'],Codex:['Codex'],Antigravity:['Antigravity'],ChatGPT:['ChatGPT'],Muse:['ChatGPT'],'ChatGPT/Muse':['ChatGPT']});
const actorParts = a => typeof a === 'string' && Object.hasOwn(actors,a) ? actors[a] : null;
const sameActor = (a,b) => !!actorParts(a) && !!actorParts(b) && actorParts(a).some(x=>actorParts(b).includes(x));
const coversActor = (recovery,failure) => !!actorParts(recovery) && !!actorParts(failure) && actorParts(failure).every(x=>actorParts(recovery).includes(x));
const distinct = (a,b) => !!actorParts(a) && !!actorParts(b) && !sameActor(a,b);
const date = s => typeof s === 'string' ? Date.parse(s) : NaN;
const present = s => typeof s === 'string' && s.trim().length > 0;
// Treat path prefixes conservatively. A single trailing slash denotes a directory;
// existing wildcard prefixes remain supported, but alternate path spellings do not.
export const validPath = p => present(p) && p === p.trim() && !p.startsWith('/')
  && !p.includes('..') && !p.includes('\\') && !/[?\[\]{}!\x00-\x1f\x7f]/.test(p)
  && !/^[A-Za-z]:/.test(p) && p.replace(/\/$/,'').split('/').every(part=>part!=='' && part!=='.');
export const validPaths = p => Array.isArray(p) && p.length > 0 && Array.from(p).every(validPath);
const validScope = s => !!s && Number.isInteger(s.issue) && s.issue > 0 && present(s.branch) && /^[a-f0-9]{40}$/.test(s.head ?? '') && validPaths(s.paths);
const scopeKey = s => validScope(s) ? key(s.issue,s.branch,s.head,[...new Set(s.paths)].sort()) : null;
const prefix = p => p.split('*')[0].replace(/\/$/,'');
const overlaps = (a,b) => a === b || prefix(a) === '' || prefix(b) === ''
  || prefix(a).startsWith(prefix(b)) || prefix(b).startsWith(prefix(a));
export const pathsOverlap = (a,b) => !validPaths(a) || !validPaths(b) || a.some(p=>b.some(q=>overlaps(p,q)));
export const classifyStartup = code => code === 401 ? 'auth_blocked' : code === 429 ? 'quota_limited' : 'unknown';

export function triage({now, claim, pr, failures=[], recoveries=[], reviews=[], release, candidate, checkpoint, otherClaims} = {}) {
  const scope = scopeKey(claim), agent = claim?.agent, reviewer = claim?.reviewer;
  const result = (status, recommendation) => ({status, key:createHash('sha256').update(key(scope,actorParts(agent)??null,status)).digest('hex'), recommendation});
  const hold = result;
  const validRecords = rows => Array.isArray(rows) && Array.from(rows).every(r => r !== null && typeof r === 'object' && !Array.isArray(r));
  const fresh = (value, maxAge=24*3600_000) => Number.isFinite(date(now)) && date(value) <= date(now) && date(now)-date(value) <= maxAge;
  const sinceAck = value => fresh(value) && date(value) >= date(claim.ackAt);
  if (!scope || !distinct(agent,reviewer) || claim.active !== true || claim.ack !== true || !fresh(claim.ackAt)
      || !Array.isArray(otherClaims) || ![failures,recoveries,reviews].every(validRecords) || pr?.open !== true || scopeKey(pr) !== scope)
    return hold('unknown','hold_for_verified_claim_and_exact_head');
  if (Array.from(otherClaims).some(c => c?.active !== false && (!Number.isInteger(c?.issue) || c.issue<=0 || c.issue === claim.issue || pathsOverlap(c?.paths,claim.paths))))
    return hold('conflicting_claim','hold_for_one_confirmed_nonoverlapping_owner');
  const verdicts = reviews.filter(r=>scopeKey(r)===scope && r.reviewer===reviewer && r.independent===true
      && r.verified===true && r.permitted===true && sinceAck(r.at) && ['PASS','FAIL'].includes(r.verdict));
  const latest = Math.max(...verdicts.map(r=>date(r.at)));
  const latestReviews = verdicts.filter(r=>date(r.at)===latest);
  if (latestReviews.some(r=>r.verdict==='FAIL')) return hold('audit_failed','return_findings_to_current_owner');
  // The trusted guard counts exact-head FAILs even if the claimed reviewer
  // is unverified. A later ambiguous FAIL cannot turn into a ready decision.
  if (reviews.some(r=>r.verdict==='FAIL' && r.head===claim.head &&
      (!Number.isFinite(date(r.at)) || date(r.at)>=latest)))
    return hold('audit_failed','hold_for_newer_verified_independent_review');
  if (latestReviews.some(r=>r.verdict==='PASS')) return result('independently_reviewed','record_exact_pass_leave_protected_gates_and_channel_blockers_in_place');
  // Authentication is channel-wide: exact issue/head and a recent claim ACK
  // are not prerequisites for a known outage. Only newer, verified observed
  // recovery on that same channel clears it; a manual exact PASS above records
  // audit evidence, not credential repair.
  const auditorEvidence = failures.filter(f=>(f.role==='auditor' && (sameActor(f.agent,reviewer) || !actorParts(f.agent))) || (sameActor(f.agent,reviewer) && !['auditor','builder'].includes(f.role)));
  if (auditorEvidence.some(f=>f.role!=='auditor' || !sameActor(f.agent,reviewer) || !present(f.source) || !Number.isFinite(date(f.at)) || date(f.at)>date(now) || !Number.isInteger(f.code)))
    return hold('unknown','hold_for_verified_audit_channel');
  const unrecoveredAuth = auditorEvidence.some(f=>[401,403].includes(f.code) && !recoveries.some(r=>
    r.role==='auditor' && sameActor(r.agent,reviewer) && coversActor(r.agent,f.agent) && r.source===f.source && r.confirmed===true && r.observed===true && r.verified===true && fresh(r.at) && date(r.at)>date(f.at)));
  if (unrecoveredAuth) return hold('audit_channel_auth_blocked','hold_for_credential_restore_or_verified_existing_permitted_review_path');
  const channelAuth = f => f.role==='auditor' && [401,403].includes(f.code);
  const evidenced = f => !channelAuth(f) && ['builder','auditor'].includes(f?.role) && sameActor(f.agent,(f.role === 'builder' ? agent : reviewer)) && scopeKey(f) === scope && present(f.source) && sinceAck(f.at);
  const uncertainEvidence = failures.some(f => !channelAuth(f) && sameActor(f?.agent,(f.role==='builder' ? agent : reviewer))
    && (f?.issue === claim.issue || !Number.isInteger(f?.issue) || f.issue<=0) && !evidenced(f));
  if (uncertainEvidence) return hold('unknown','hold_for_fresh_exact_failure_evidence');
  const stillBlocked = failures.filter(evidenced).filter(f=>!recoveries.some(r=>
    coversActor(r.agent,f.agent) && r.role===f.role && scopeKey(r)===scope && r.source===f.source && r.confirmed===true
    && r.observed===true && (f.role!=='auditor' || r.verified===true) && fresh(r.at) && date(r.at)>date(f.at)));
  const problems = role => stillBlocked.filter(f=>f.role===role).map(f=>classifyStartup(f.code));
  const auditor = problems('auditor'), builder = problems('builder');
  if (auditor.includes('auth_blocked')) return hold('audit_channel_auth_blocked','hold_for_credential_restore_or_verified_existing_permitted_review_path');
  if (auditor.includes('quota_limited')) return hold('audit_channel_quota_limited','hold_until_observed_recovery_or_verified_existing_permitted_review_path');
  if (auditor.length) return hold('unknown','hold_for_verified_audit_channel');
  if (builder.includes('auth_blocked')) return hold('auth_blocked','hold_for_credential_restore');
  if (builder.includes('unknown')) return hold('unknown','hold_current_owner_no_dispatch');
  const verified = scopeKey(checkpoint) === scope && checkpoint?.verified === true && sinceAck(checkpoint.at) && present(checkpoint.ref);
  const explicitlyReleased = verified && scopeKey(release) === scope && release?.by === agent && release.explicit === true
    && release.checkpointRef === checkpoint.ref && sinceAck(release.at) && date(release.at) >= date(checkpoint.at);
  // Provider/account allowance identity is normalized by the trusted evidence
  // adapter. Different agent labels or a recent ACK do not prove a distinct
  // usable quota pool. Both opaque pool IDs must be independently verified.
  const cap = candidate?.capacityEvidence;
  const independentCapacity = claim.capacityPoolVerified===true && /^[a-f0-9]{64}$/.test(claim.capacityPoolId??'')
    && cap?.verified===true && cap.available===true && /^[a-f0-9]{64}$/.test(cap.poolId??'')
    && cap.poolId!==claim.capacityPoolId && fresh(cap.at,15*60_000);
  const canHandoff = independentCapacity && explicitlyReleased && scopeKey(candidate) === scope && distinct(candidate.agent,agent)
    && distinct(candidate.agent,reviewer) && !otherClaims.some(o=>o.active!==false && !distinct(o?.agent,candidate.agent)) && candidate.eligible === true && candidate.idle === true && candidate.ack === true
    && fresh(candidate.ackAt) && date(candidate.ackAt) >= date(release.at) && candidate.independentReviewer===reviewer;
  if (canHandoff) return result('handoff_ready','record_explicit_handoff_for_queue_review_only');
  if (builder.includes('quota_limited')) return hold('quota_limited','hold_until_observed_recovery_or_explicit_verified_handoff');
  return hold('unknown','hold_current_owner_no_dispatch');
}

// Optional deterministic CLI: node ops/capacity-triage.mjs < evidence.json
// Deliberately never print the input or exceptions that could echo it.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const chunks = [];
    let bytes = 0;
    for await (const chunk of process.stdin) {
      bytes += chunk.length;
      if (bytes > 32768) throw new Error('size');
      chunks.push(chunk);
    }
    const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('shape');
    process.stdout.write(JSON.stringify(triage(input)) + '\n');
  } catch {
    process.stderr.write('capacity-triage: invalid or oversized input\n');
    process.exitCode = 1;
  }
}

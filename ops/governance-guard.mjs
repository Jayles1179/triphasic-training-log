#!/usr/bin/env node
// CGA Athletics governance guard (Issue #174, Development Operations 2.0).
//
// Deterministic, read-only policy check for pull requests into main. It reads
// the batch lock and freeze state from the current tip of main, never from the
// PR branch, so a pull request cannot rewrite its own lock or exemption.
// Authorization markers count only in owner-authored, open GitHub issues whose
// number appears in the branch name (`issue-<N>-`). The trusted workflow runs
// from the protected default branch with read-only permissions plus
// `statuses: write` and reads pull-request files, bodies and comments as data
// through the GitHub API.
//
// A merge is permitted only when every open PR into main that carries the head
// commit passes policy AND a valid independent owner-account audit PASS exists for
// the exact head commit with no unresolved FAIL. The deploy workflow runs the same
// audit-verdict check against the merged PR for the commit on main.
//
// Usage in CI:
//   GITHUB_TOKEN=... GITHUB_REPOSITORY=owner/repo WORKFLOW_RUN_HEAD_SHA=<sha> \
//     node ops/governance-guard.mjs --post-check
//   GITHUB_TOKEN=... GITHUB_REPOSITORY=owner/repo PR_NUMBER=123 \
//     node ops/governance-guard.mjs --post-check
//   GITHUB_TOKEN=... GITHUB_REPOSITORY=owner/repo MAIN_SHA=<sha> \
//     node ops/governance-guard.mjs --verify-main
//   GITHUB_TOKEN=... GITHUB_REPOSITORY=owner/repo PR_NUMBER=123 \
//     node ops/governance-guard.mjs
//
// The policy and verdict functions are exported so tests can exercise them
// without network access.

import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const LOCK_PATH = "docs/governance/batch-lock.json";
export const GOVERNANCE_MARKER = "GOVERNANCE-AUTHORIZED";
export const P0_MARKER = "P0-AUTHORIZED";
export const CLAUDE_APP_ID = 1236702;
export const CODEX_APP_ID = 1144995;
export const AUDIT_FAIL_CONTEXT = "governance-audit-fail";

const EXACT_GOVERNANCE_PATHS = new Set(["CLAUDE.md", "QUEUE.md"]);
const GOVERNANCE_PREFIXES = [
  "docs/handoffs/",
  "docs/governance/",
  ".github/",
  "ops/governance-",
  "test-harness/governance-",
];

const VERDICT_PATTERN = /^AUDIT-VERDICT:\s+(PASS|FAIL)\s+([0-9a-fA-F]{40})\s+auditor=(\S+)\s+builder=(\S+)\s*$/;
const SHA_PATTERN = /^[0-9a-f]{40}$/i;

export function isGovernancePath(file) {
  return EXACT_GOVERNANCE_PATHS.has(file) ||
    GOVERNANCE_PREFIXES.some((prefix) => file.startsWith(prefix));
}

export function parseRefs(body) {
  const refs = [];
  const text = String(body || "");
  const pattern = /\bRefs\s*:?\s*#(\d+)\b/gi;
  let match;
  while ((match = pattern.exec(text)) !== null) {
    const number = Number(match[1]);
    if (Number.isInteger(number) && !refs.includes(number)) refs.push(number);
  }
  return refs;
}

export function hasForbiddenCloser(body) {
  return /\b(?:clos(?:e|es|ed)|fix(?:es|ed)?|resolv(?:e|es|ed))\s*:?\s*(?:[\w.-]+\/[\w.-]+#|https?:\/\/(?:www\.)?github\.com\/[\w.-]+\/[\w.-]+\/issues\/|#)\d+\b/i.test(String(body || ""));
}

export function hasMarkerLine(body, marker) {
  return String(body || "").split(/\r?\n/).some((line) => line.trim() === marker);
}

function isOwnerIssue(issue, owner) {
  return Boolean(issue) && issue.author === owner && issue.pullRequest !== true && issue.isPullRequest !== true;
}

// A marker counts only while its issue is open, and only for a branch that
// names that issue (issue-<N>-...), so citing an old issue authorizes nothing.
function hasOwnerMarker(issues, owner, marker, branch) {
  return issues.some((issue) => isOwnerIssue(issue, owner) && issue.state === "open" &&
    new RegExp(`(?:^|[/-])issue-${Number(issue.number)}-`).test(String(branch || "")) &&
    hasMarkerLine(issue.body, marker));
}

function labelNames(pr) {
  const labels = Array.isArray(pr.labels) ? pr.labels : [];
  return labels.map((label) => {
    if (typeof label === "string") return label.toLowerCase();
    return String(label?.name || "").toLowerCase();
  });
}

function pathAllowed(file, allowedPaths) {
  return allowedPaths.some((entry) => {
    if (typeof entry !== "string" || entry.length === 0) return false;
    if (entry.endsWith("/")) return file.startsWith(entry);
    if (entry.endsWith("-") || entry.endsWith("*")) return file.startsWith(entry.replace(/\*$/, ""));
    return file === entry;
  });
}

function validLock(lock) {
  if (!lock || typeof lock !== "object") return false;
  if (lock.schema !== 1) return false;
  if (!lock.freeze || typeof lock.freeze !== "object") return false;
  if (typeof lock.freeze.active !== "boolean") return false;
  if (!lock.batch || typeof lock.batch !== "object") return false;
  if (!["open", "locked"].includes(lock.batch.state)) return false;
  if (lock.batch.state === "locked") {
    if (!Number.isInteger(lock.batch.issue) || lock.batch.issue <= 0) return false;
    if (typeof lock.batch.branch !== "string" || lock.batch.branch.length === 0) return false;
    if (typeof lock.batch.builder !== "string" || lock.batch.builder.trim().length === 0) return false;
    if (typeof lock.batch.auditor !== "string" || lock.batch.auditor.trim().length === 0) return false;
    if (lock.batch.builder.trim().toLowerCase() === lock.batch.auditor.trim().toLowerCase()) return false;
    if (!Array.isArray(lock.batch.allowed_paths) || lock.batch.allowed_paths.length === 0) return false;
  }
  return true;
}

// Pure policy evaluation. All arguments are plain data, so tests can call it
// without network access.
//   owner             repository owner login (e.g. "Jayles1179")
//   pr                { headRef, body, labels }
//   files             changed file paths (both sides of a rename)
//   referencedIssues  [{ number, author, body, state }] for Refs issues
//   baseLock          parsed docs/governance/batch-lock.json from main, or null
export function evaluatePolicy({ owner, pr, files, referencedIssues, baseLock }) {
  const reasons = [];
  const changedFiles = Array.isArray(files) ? files : [];
  const issues = Array.isArray(referencedIssues) ? referencedIssues : [];
  const body = String(pr?.body || "");
  const branch = String(pr?.headRef || "");
  const refs = parseRefs(body);

  if (changedFiles.length === 0) {
    reasons.push("Pull request has no changed files; governance policy fails closed.");
  }
  if (refs.length === 0) {
    reasons.push("PR body must reference its tracking issue with 'Refs #<number>'.");
  }
  if (refs.length > 0 && !refs.every((number) => issues.some((issue) => issue.number === number))) {
    reasons.push("Every issue in 'Refs #<number>' must exist and be readable.");
  }
  if (hasForbiddenCloser(body)) {
    reasons.push("PR body must use 'Refs #N', not Closes/Fixes/Resolves; close an issue only after verified production.");
  }

  const governanceChange = changedFiles.some(isGovernancePath);
  const allGovernance = changedFiles.length > 0 && changedFiles.every(isGovernancePath);
  const addsLock = changedFiles.includes(LOCK_PATH);
  const governanceAuthorized = hasOwnerMarker(issues, owner, GOVERNANCE_MARKER, branch);
  const p0Authorized = hasOwnerMarker(issues, owner, P0_MARKER, branch);

  if (governanceChange && !governanceAuthorized) {
    reasons.push(`Governance path changes require '${GOVERNANCE_MARKER}' on its own line in a referenced open owner-authored issue named by the branch (issue-<N>-).`);
  }

  if (!baseLock) {
    // Initial bootstrap: the protected base has no lock yet. Only the single
    // governance PR that creates the lock may proceed, and it must carry the
    // owner-issued governance marker.
    if (!addsLock) {
      reasons.push(`Protected base branch has no ${LOCK_PATH}; only the initial bootstrap PR that adds it may proceed.`);
    }
    if (!allGovernance) {
      reasons.push("Initial bootstrap PR may change governance paths only.");
    }
    if (!governanceAuthorized) {
      reasons.push(`Initial bootstrap requires '${GOVERNANCE_MARKER}' in a referenced open owner-authored issue named by the branch.`);
    }
    return { ok: reasons.length === 0, reasons, details: { bootstrap: true, governanceChange, allGovernance, governanceAuthorized, p0Authorized } };
  }

  if (!validLock(baseLock)) {
    reasons.push(`Protected base ${LOCK_PATH} is invalid; refusing to guess a batch or freeze state.`);
    return { ok: false, reasons, details: { bootstrap: false, governanceChange, allGovernance, governanceAuthorized, p0Authorized } };
  }

  if (baseLock.freeze.active === true) {
    const prefixes = Array.isArray(baseLock.freeze.feature_branch_prefixes) &&
      baseLock.freeze.feature_branch_prefixes.length > 0
      ? baseLock.freeze.feature_branch_prefixes
      : ["feat/", "feature/"];
    const labels = labelNames(pr);
    const featureWork = prefixes.some((prefix) => branch.startsWith(prefix)) ||
      labels.includes("feature") || labels.includes("enhancement");
    if (featureWork && !p0Authorized) {
      reasons.push(`Feature freeze is active: net-new feature work needs '${P0_MARKER}' in a referenced open owner-authored issue named by the branch or must wait for the next batch.`);
    }
  }

  if (baseLock.batch.state === "locked") {
    const batch = baseLock.batch;
    const branchMatches = branch === batch.branch;
    const issueMatches = refs.includes(Number(batch.issue));
    const pathsAllowed = changedFiles.every((file) => pathAllowed(file, batch.allowed_paths));
    const batchMatches = branchMatches && issueMatches && pathsAllowed;
    const governanceException = governanceChange && allGovernance && governanceAuthorized;
    if (!batchMatches && !governanceException && !p0Authorized) {
      reasons.push(
        `Batch lock is held by issue #${batch.issue} on branch '${batch.branch}'. ` +
        `Only that branch, paths allowed by the base-branch lock, a governance-only change authorized by '${GOVERNANCE_MARKER}', ` +
        `or a P0 exception authorized by '${P0_MARKER}' may proceed.`
      );
    }
  }

  return {
    ok: reasons.length === 0,
    reasons,
    details: {
      bootstrap: false,
      governanceChange,
      allGovernance,
      governanceAuthorized,
      p0Authorized,
      freezeActive: baseLock.freeze.active === true,
      batchState: baseLock.batch.state,
    },
  };
}

// GitHub records the app that made an issue/PR/comment in the API object's
// performed_via_github_app field. No caller can set it. Missing or unreadable
// app data is not treated as "no app"; it blocks pass verification.
export function appStamp(obj) {
  if (!obj || typeof obj !== "object" || !Object.hasOwn(obj, "performed_via_github_app")) {
    return { known: false, id: null };
  }
  const app = obj.performed_via_github_app;
  if (app === null) return { known: true, id: null };
  if (Number.isInteger(app?.id) && app.id > 0) return { known: true, id: app.id };
  return { known: false, id: null };
}

function expectedAuditorName(stamp) {
  if (!stamp?.known) return null;
  if (stamp.id === CLAUDE_APP_ID) return "claude";
  if (stamp.id === CODEX_APP_ID) return "codex";
  if (stamp.id === null) return "freebuff";
  return null;
}

// Audit-fail status records are append-only. Older records lack a comment ID
// and cannot safely be matched to a revocation (two comments can share a
// timestamp). A new, independently audited head is required in that case.
const REVOKE_PATTERN = /^AUDIT-REVOKE:\s+([1-9]\d*)\s+([0-9a-fA-F]{40})\s+auditor=(\S+)\s+reason=(\S.*)$/;
const RECORDED_FAIL_PATTERN = /^FAIL\s+(\S+)(?:\s+id=([1-9]\d*)\s+auditor=(\S+)\s+app=(direct|unknown|[1-9]\d*))?\s*$/;
function commentId(value) {
  const id = String(value ?? "");
  return /^[1-9]\d*$/.test(id) ? id : null;
}
function stampKey(stamp) {
  if (!stamp?.known) return "unknown";
  return stamp.id === null ? "direct" : String(stamp.id);
}
function recordDescription(record) {
  const basic = "FAIL " + record.createdAt;
  if (!record.id || !record.auditor) return basic;
  const extended = basic + " id=" + record.id + " auditor=" + record.auditor + " app=" + record.app;
  // GitHub caps commit status descriptions at 140 characters. Never
  // silently truncate an identity into an apparently revocable record.
  return extended.length <= 140 ? extended : basic;
}
export function parseAuditFailStatuses(statuses) {
  const out = [];
  for (const status of Array.isArray(statuses) ? statuses : []) {
    if (!status || String(status.context || "") !== AUDIT_FAIL_CONTEXT) continue;
    const description = String(status.description || "");
    const match = description.match(RECORDED_FAIL_PATTERN);
    const time = match ? Date.parse(match[1]) : NaN;
    const record = { description, time: Number.isFinite(time) ? time : Infinity, malformed: !Number.isFinite(time) };
    if (match?.[2]) Object.assign(record, { id: match[2], auditor: match[3], app: match[4] });
    out.push(record);
  }
  return out;
}

function failRecords(comments, owner) {
  const records = [];
  const seen = new Set();
  for (const comment of Array.isArray(comments) ? comments : []) {
    if ((comment?.user?.login || "") !== owner) continue;
    const createdAt = String(comment?.created_at || "unknown");
    for (const line of String(comment?.body || "").split(/\r?\n/)) {
      const match = line.trim().match(VERDICT_PATTERN);
      if (!match || match[1] !== "FAIL" || !SHA_PATTERN.test(match[2])) continue;
      const record = { sha: match[2].toLowerCase(), createdAt };
      const id = commentId(comment.id);
      if (id && Number.isFinite(Date.parse(createdAt)) && comment.updated_at === comment.created_at) {
        Object.assign(record, { id, auditor: match[3], app: stampKey(appStamp(comment)) });
      }
      const key = record.sha + "|" + recordDescription(record);
      if (seen.has(key)) continue;
      seen.add(key);
      records.push(record);
    }
  }
  return records;
}
export function auditFailRecordsFromComments(comments, owner) {
  return failRecords(comments, owner);
}
export function auditFailRecordsFromEvent(event, owner) {
  const comment = event?.comment;
  if (!comment || (comment.user?.login || "") !== owner) return [];
  if (!["created", "edited", "deleted"].includes(String(event?.action || ""))) return [];
  const prior = event?.changes?.body?.from;
  const oldBody = typeof prior === "string" ? prior : prior?.body;
  return failRecords([
    comment,
    ...(typeof oldBody === "string" ? [{ ...comment, body: oldBody }] : []),
  ], owner);
}

function auditorMatches(auditor, expected) {
  if (!expected) return false;
  const label = auditor.toLowerCase();
  return expected === "claude" ? /^claude(?:\.[a-z0-9_-]+)?$/.test(label) : label === expected;
}
function actorFamily(name) {
  return /^claude(?:\.[a-z0-9_-]+)?$/i.test(name) ? "claude" : name.toLowerCase();
}
function afterVerdict(revoke, verdict) {
  if (!revoke.id || !verdict.id || !Number.isFinite(revoke.time) || !Number.isFinite(verdict.time)) return false;
  // Require both nondecreasing valid timestamp and strictly increasing
  // unique numeric comment ID (GitHub time is second-resolution).
  return revoke.time >= verdict.time && BigInt(revoke.id) > BigInt(verdict.id);
}

// Any valid FAIL, including a status-only historical record, remains
// blocking until explicitly revoked. PASS never clears a FAIL. A revocation
// must itself be a current, unedited, owner-account, exact-head comment.
// A null app stamp is also used by Freebuff and cannot establish direct
// human-owner provenance. It cannot revoke another label/app\'s FAIL.
export function evaluateAuditVerdict({ comments, owner, headSha, prApp = { known: true, id: null }, auditFailStatuses = [], recovery = false }) {
  const target = String(headSha || "").toLowerCase();
  if (!SHA_PATTERN.test(target) || !owner) {
    return { ok: false, reason: "Audit verdict cannot be evaluated without a valid head commit and repository owner.", verdict: null };
  }
  if (!recovery && (!prApp || prApp.known !== true)) {
    return { ok: false, reason: "PR app identity for head " + target.slice(0, 7) + " is missing or unreadable; refusing the audit verdict.", verdict: null };
  }
  const prIsClaude = !recovery && prApp.id === CLAUDE_APP_ID;
  const list = Array.isArray(comments) ? comments : [];
  const verdicts = [];
  const revokes = [];
  const ignoredRevokes = [];
  const buildConfirms = new Set();
  let missingAppPass = false;
  let sequence = 0;
  for (const comment of list) {
    if ((comment?.user?.login || "") !== owner) continue;
    const body = String(comment?.body || "");
    const stamp = appStamp(comment);
    const time = Date.parse(comment?.created_at || "");
    const id = commentId(comment?.id);
    const edited = !comment?.created_at || !comment?.updated_at || comment.updated_at !== comment.created_at || !Number.isFinite(time);
    for (const line of body.split(/\r?\n/)) {
      const confirm = line.trim().match(/^BUILD-CONFIRM:\s*([0-9a-fA-F]{40})\s*$/);
      if (confirm && !edited && stamp.known && stamp.id === CLAUDE_APP_ID && confirm[1].toLowerCase() === target) buildConfirms.add(target);
      const revoke = line.trim().match(REVOKE_PATTERN);
      if (revoke && revoke[2].toLowerCase() === target) {
        if (id && !edited && stamp.known) revokes.push({ id, targetId: revoke[1], auditor: revoke[3], time, app: stampKey(stamp) });
        else ignoredRevokes.push({ id, targetId: revoke[1], auditor: revoke[3], accepted: false });
      }
      const match = line.trim().match(VERDICT_PATTERN);
      if (!match) continue;
      const [, verdict, shaRaw, auditor, builder] = match;
      const sha = shaRaw.toLowerCase();
      if (sha !== target) continue;
      const entry = { verdict, sha, auditor, builder, time: edited ? Infinity : time, sequence: sequence++, app: stamp, id, stamp: stampKey(stamp) };
      // A FAIL from any owner-account stamp blocks, including edited or
      // missing stamp data. It cannot establish a PASS.
      if (verdict === "FAIL") {
        verdicts.push(entry);
        continue;
      }
      if (actorFamily(auditor) === actorFamily(builder) || edited) continue;
      if (!stamp.known) {
        missingAppPass = true;
        continue;
      }
      let eligible = false;
      if (recovery) {
        eligible = stamp.id === CLAUDE_APP_ID && auditorMatches(auditor, "claude");
      } else if (prIsClaude) {
        if (stamp.id === CLAUDE_APP_ID) continue;
        const expected = expectedAuditorName(stamp);
        if (!expected) {
          missingAppPass = true;
          continue;
        }
        eligible = auditorMatches(auditor, expected);
      } else {
        eligible = stamp.id === CLAUDE_APP_ID && auditorMatches(auditor, "claude");
      }
      if (eligible) verdicts.push(entry);
    }
  }
  // The status history cannot authorize a PASS. It can only supply additional
  // immutable FAIL evidence, including FAILs deleted or edited out of a PR.
  for (const failure of Array.isArray(auditFailStatuses) ? auditFailStatuses : []) {
    const time = Number(failure?.time);
    if (!Number.isFinite(time)) {
      verdicts.push({ verdict: "FAIL", id: null, time: Infinity, auditor: "unknown", stamp: "unknown", recorded: true, malformed: true, sequence: sequence++ });
      continue;
    }
    verdicts.push({ verdict: "FAIL", id: commentId(failure?.id), time, auditor: failure?.auditor || "unknown", stamp: failure?.app || "unknown", recorded: true, sequence: sequence++ });
  }
  verdicts.sort((a, b) => a.time - b.time || a.sequence - b.sequence);
  const evidence = { verdicts: [], revocations: [] };
  const active = verdicts.filter((entry) => {
    const applicable = revokes.filter((revoke) =>
      revoke.targetId === entry.id && afterVerdict(revoke, entry) &&
      (revoke.auditor === entry.auditor && revoke.app === entry.stamp && entry.stamp !== "unknown" &&
       (entry.verdict === "PASS" || entry.stamp !== "direct")));
    evidence.verdicts.push({ id: entry.id, verdict: entry.verdict, auditor: entry.auditor, recorded: Boolean(entry.recorded), revokedBy: applicable.map((item) => item.id) });
    return applicable.length === 0;
  });
  evidence.revocations = [...ignoredRevokes, ...revokes.map((item) => ({
    id: item.id, targetId: item.targetId, auditor: item.auditor,
    accepted: evidence.verdicts.some((entry) => entry.revokedBy.includes(item.id)),
  }))];
  const failures = active.filter((entry) => entry.verdict === "FAIL");
  const passes = active.filter((entry) => entry.verdict === "PASS");
  const summary = (entries) => [...new Set(entries.map((entry) => entry.id || (entry.recorded ? "legacy-status" : "missing-id")))].join(",");
  if (failures.length) {
    return { ok: false, reason: (passes.length ? "Conflicting audit verdicts" : "Unresolved audit FAIL") +
      " for " + target.slice(0, 7) + ": FAIL IDs " + summary(failures) +
      (passes.length ? "; PASS IDs " + summary(passes) : "") +
      (failures.some((entry) => entry.malformed) ? "; unreadable permanent status" : "") +
      (failures.some((entry) => entry.recorded && !entry.id) ? "; legacy status requires new head" : ""),
      verdict: failures.at(-1), evidence };
  }
  if (missingAppPass) {
    return { ok: false, reason: "App identity for a PASS on head " + target.slice(0, 7) + " is missing, unreadable or an unrecognized stamp; refusing PASS.", verdict: null, evidence };
  }
  if (!passes.length) {
    return { ok: false, reason: "No audit verdict for head " + target.slice(0, 7) + "; an owner-account PR conversation comment line 'AUDIT-VERDICT: PASS <40-character-sha> auditor=<name> builder=<name>' is required.", verdict: null, evidence };
  }
  const latest = passes.at(-1);
  if (!recovery && prIsClaude && !buildConfirms.has(target)) {
    return { ok: false, reason: "Claude-opened PR head " + target.slice(0, 7) + " requires an owner-account Claude-app line 'BUILD-CONFIRM: " + target + "' before a PASS counts.", verdict: latest, evidence };
  }
  return { ok: true, reason: "", verdict: latest, evidence };
}

function logAuditEvidence(prNumber, headSha, audit) {
  if (audit.evidence) console.log("Audit evidence PR #" + prNumber + " head " + headSha + ": " + JSON.stringify(audit.evidence));
}

async function github(path, token) {
  const response = await fetch(`https://api.github.com${path}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "cga-governance-guard",
    },
  });
  if (response.status === 404) return { status: 404, data: null };
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`GitHub API ${path} returned HTTP ${response.status}: ${text.slice(0, 300)}`);
  }
  return { status: response.status, data: await response.json() };
}

async function fetchPull(repo, prNumber, token) {
  const { status, data } = await github(`/repos/${repo}/pulls/${prNumber}`, token);
  if (status === 404 || !data) throw new Error(`Pull request #${prNumber} not found in ${repo}.`);
  return data;
}

async function fetchAllFiles(repo, prNumber, token) {
  const entries = [];
  for (let page = 1; page <= 50; page += 1) {
    const path = `/repos/${repo}/pulls/${prNumber}/files?per_page=100&page=${page}`;
    const { status, data } = await github(path, token);
    if (status === 404 || !Array.isArray(data)) {
      throw new Error(`Changed files for PR #${prNumber} could not be read.`);
    }
    entries.push(...data);
    if (data.length < 100) return entries;
  }
  throw new Error(`Too many changed files on PR #${prNumber} to read safely.`);
}

async function fetchComments(repo, prNumber, token) {
  const comments = [];
  for (let page = 1; page <= 100; page += 1) {
    const path = `/repos/${repo}/issues/${prNumber}/comments?per_page=100&page=${page}`;
    const { status, data } = await github(path, token);
    if (status === 404 || !Array.isArray(data)) {
      throw new Error(`Comments for PR #${prNumber} could not be read.`);
    }
    comments.push(...data);
    if (data.length < 100) return comments;
  }
  throw new Error(`Too many comments on PR #${prNumber} to read safely.`);
}

async function fetchCommitStatuses(repo, sha, token) {
  if (!SHA_PATTERN.test(sha || "")) throw new Error("Invalid commit SHA for status history.");
  const statuses = [];
  for (let page = 1; page <= 100; page += 1) {
    const path = `/repos/${repo}/commits/${sha}/statuses?per_page=100&page=${page}`;
    let response;
    try {
      response = await github(path, token);
    } catch (error) {
      throw new Error(`Status history for commit ${sha} could not be read: ${error.message}`);
    }
    const { status, data } = response;
    if (status === 404 || !Array.isArray(data)) {
      throw new Error(`Status history for commit ${sha} could not be read.`);
    }
    statuses.push(...data);
    if (data.length < 100) return statuses;
  }
  throw new Error(`Too many statuses on commit ${sha} to read safely.`);
}

async function fetchPrApp(repo, prNumber, token) {
  const { status, data } = await github(`/repos/${repo}/issues/${prNumber}`, token);
  if (status === 404 || !data) return { known: false, id: null };
  return appStamp(data);
}

async function recordAuditFailStatuses({ token, repo, records }) {
  const seen = new Set();
  const existingBySha = new Map();
  for (const record of Array.isArray(records) ? records : []) {
    if (!record || !SHA_PATTERN.test(record.sha || "") || !record.createdAt) continue;
    const description = recordDescription(record);
    const key = `${record.sha}|${description}`;
    if (seen.has(key)) continue;
    seen.add(key);
    let existing = existingBySha.get(record.sha);
    if (!existing) {
      try {
        const statuses = await fetchCommitStatuses(repo, record.sha, token);
        existing = new Set(parseAuditFailStatuses(statuses).map((entry) => entry.description));
      } catch {
        // If history cannot be read, do not skip recording: the evaluation will fail closed.
        existing = new Set();
      }
      existingBySha.set(record.sha, existing);
    }
    if (existing.has(description)) continue;
    await postStatus({
      token,
      repo,
      headSha: record.sha,
      state: "failure",
      description,
      context: AUDIT_FAIL_CONTEXT,
    });
    existing.add(description);
  }
}

export function issueFromApi(data) {
  if (!data || data.pull_request) return null;
  return {
    number: data.number,
    author: data.user?.login || "",
    body: data.body || "",
    title: data.title || "",
    state: data.state || "",
    pullRequest: false,
  };
}

async function fetchIssue(repo, number, token) {
  const { status, data } = await github(`/repos/${repo}/issues/${number}`, token);
  if (status === 404 || !data) return null;
  return issueFromApi(data);
}

async function fetchBaseLock(repo, ref, token) {
  const encoded = encodeURIComponent(ref);
  const { status, data } = await github(`/repos/${repo}/contents/${LOCK_PATH}?ref=${encoded}`, token);
  if (status === 404 || !data) return null;
  if (Array.isArray(data) || data.type !== "file" || typeof data.content !== "string") {
    throw new Error(`${LOCK_PATH} on the base branch is not a readable file.`);
  }
  const text = Buffer.from(data.content, "base64").toString("utf8");
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${LOCK_PATH} on the base branch is not valid JSON: ${error.message}`);
  }
}

async function evaluatePullRequest({ token, repo, prNumber, recordFailStatuses = false }) {
  const [owner] = repo.split("/");
  const pr = await fetchPull(repo, prNumber, token);
  const prApp = await fetchPrApp(repo, prNumber, token);
  const entries = await fetchAllFiles(repo, prNumber, token);
  const expected = Number(pr.changed_files);
  if (!Number.isInteger(expected) || entries.length !== expected) {
    throw new Error(`Read ${entries.length} of ${pr.changed_files} changed files; refusing a partial list.`);
  }
  const files = [...new Set(entries.flatMap((entry) => [entry?.filename, entry?.previous_filename].filter(Boolean)))];
  const refs = parseRefs(pr.body || "");
  const referencedIssues = [];
  for (const number of refs) {
    const issue = await fetchIssue(repo, number, token);
    if (issue) referencedIssues.push(issue);
  }
  const baseLock = await fetchBaseLock(repo, "main", token);
  const result = evaluatePolicy({
    owner,
    pr: {
      headRef: pr.head?.ref || "",
      body: pr.body || "",
      labels: pr.labels || [],
    },
    files,
    referencedIssues,
    baseLock,
  });
  const headSha = pr.head?.sha || "";
  const comments = await fetchComments(repo, prNumber, token);
  if (recordFailStatuses) {
    await recordAuditFailStatuses({ token, repo, records: auditFailRecordsFromComments(comments, owner) });
  }
  const statuses = await fetchCommitStatuses(repo, headSha, token);
  const audit = evaluateAuditVerdict({ comments, owner, headSha, prApp, auditFailStatuses: parseAuditFailStatuses(statuses) });
  logAuditEvidence(prNumber, headSha, audit);
  const reasons = [...result.reasons];
  if (!audit.ok) reasons.push(audit.reason);
  const combined = {
    ...result,
    ok: result.ok && audit.ok,
    reasons,
    details: { ...result.details, audit, headSha },
  };
  return { owner, pr, refs, files, result: combined, audit, comments, prApp };
}

export async function runCli({ token, repo, prNumber }) {
  const { owner, pr, refs, files, result } = await evaluatePullRequest({ token, repo, prNumber });
  console.log(`PR #${prNumber}: ${pr.head?.ref || "?"} -> ${pr.base?.ref || "?"} (base ${String(pr.base?.sha || "").slice(0, 7)})`);
  console.log(`Owner: ${owner} · refs: ${refs.length ? refs.map((n) => `#${n}`).join(", ") : "none"} · files: ${files.length}`);
  console.log(`Governance change: ${result.details.governanceChange ? "yes" : "no"} · bootstrap: ${result.details.bootstrap ? "yes" : "no"} · freeze: ${result.details.freezeActive === true ? "active" : "not active"} · batch: ${result.details.batchState || "bootstrap"}`);
  if (result.ok) {
    console.log("PASS governance-guard: PR satisfies Issue #174 policy and has a PASS audit verdict.");
    return 0;
  }
  for (const reason of result.reasons) console.log(`FAIL governance-guard: ${reason}`);
  return 1;
}

// Every open PR into main that carries this head commit. The status lands on
// the commit, so a harmless PR sharing it must not earn a pass for another.
async function openPullNumbers({ token, repo, headSha }) {
  const numbers = [];
  for (let page = 1; page <= 50; page += 1) {
    const { status, data } = await github(`/repos/${repo}/pulls?state=open&base=main&per_page=100&page=${page}`, token);
    if (status === 404 || !Array.isArray(data)) {
      throw new Error("Could not list open pull requests into main.");
    }
    numbers.push(...data
      .filter((p) => p?.head?.sha === headSha && p?.base?.ref === "main" && p?.state !== "closed")
      .map((p) => p.number));
    if (data.length < 100) return [...new Set(numbers)];
  }
  throw new Error("Too many open pull requests to check safely.");
}

async function postStatus({ token, repo, headSha, state, description, context = "governance-guard" }) {
  const response = await fetch(`https://api.github.com/repos/${repo}/statuses/${headSha}`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "cga-governance-guard",
    },
    body: JSON.stringify({
      state,
      context,
      description: String(description || "").slice(0, 140),
    }),
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`GitHub API /repos/${repo}/statuses/${headSha} returned HTTP ${response.status}: ${text.slice(0, 300)}`);
  }
  return response.json();
}

async function evaluateHead({ token, repo, headSha }) {
  const numbers = await openPullNumbers({ token, repo, headSha });
  if (numbers.length === 0) return { numbers, state: null, reasons: [], stale: false };
  const reasons = [];
  const auditIds = new Set();
  for (const number of numbers) {
    const { pr, result, audit } = await evaluatePullRequest({ token, repo, prNumber: number, recordFailStatuses: true });
    if ((pr.head?.sha || "") !== headSha) {
      return { numbers, state: null, reasons: [], stale: true };
    }
    if (pr.base?.ref !== "main") {
      reasons.push(`PR #${number}: base branch is not main.`);
      continue;
    }
    if (!result.ok) reasons.push(...result.reasons.map((reason) => `PR #${number}: ${reason}`));
    for (const item of audit.evidence?.verdicts || []) auditIds.add((item.verdict === "PASS" ? "P" : "F") + ":" + (item.id || "?"));
    for (const item of audit.evidence?.revocations || []) auditIds.add("R:" + (item.id || "?"));
  }
  return {
    numbers,
    auditIds: [...auditIds],
    state: reasons.length === 0 ? "success" : "failure",
    reasons,
    stale: false,
  };
}

export async function runPostCheck({ token, repo, headSha, event = null }) {
  if (!SHA_PATTERN.test(headSha ?? "")) throw new Error("Invalid head SHA.");
  const [owner] = repo.split("/");
  if (event) {
    await recordAuditFailStatuses({ token, repo, records: auditFailRecordsFromEvent(event, owner) });
  }
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const evaluated = await evaluateHead({ token, repo, headSha });
    if (evaluated.stale) {
      console.log(`Head moved; no status posted for stale ${headSha.slice(0, 7)}.`);
      return 0;
    }
    if (evaluated.numbers.length === 0) {
      console.log("No open pull request into main has this head commit; no status posted.");
      return 0;
    }
    const auditIds = evaluated.auditIds || [];
    const shortIds = auditIds.slice(0, 4).join(",");
    // GitHub limits a status description to 140 characters. Keep the
    // decision and first IDs visible; the full evidence log lists all IDs.
    const description = evaluated.state === "success"
      ? "PASS governance-guard: " + (shortIds || "valid independent audit") + (auditIds.length > 4 ? " +" + (auditIds.length - 4) + " (see log)" : "")
      : `FAIL governance-guard: ${evaluated.reasons[0] || "policy or audit verdict failed."}`;
    await postStatus({ token, repo, headSha, state: evaluated.state, description });
    console.log(`Posted governance-guard ${evaluated.state} commit status on ${headSha.slice(0, 7)} for PR ${evaluated.numbers.map((n) => `#${n}`).join(", ")}.`);
    for (const reason of evaluated.reasons) console.log(`FAIL governance-guard: ${reason}`);
    // Parallel comment events can finish out of order. After posting a result,
    // read everything again and repost until the status matches the newest state.
    const verified = await evaluateHead({ token, repo, headSha });
    if (verified.stale || verified.numbers.length === 0) return 0;
    if (verified.state === evaluated.state) return evaluated.state === "success" ? 0 : 1;
    console.log(`Governance state changed after posting ${evaluated.state}; now ${verified.state}. Reposting.`);
  }
  throw new Error("Governance status did not converge after repeated re-checks.");
}

// Deploy gate: every first-parent commit on main since the last successful
// Deploy run needs a merged PR with an audit PASS on its final head. Recovery:
// a PASS naming the exact main commit being deployed, posted on that commit's
// merged PR, means the auditor audited main as a whole at that point.
async function findMergedPulls({ token, repo, sha }) {
  const merged = [];
  for (let page = 1; page <= 20; page += 1) {
    const { status, data } = await github(`/repos/${repo}/commits/${sha}/pulls?per_page=100&page=${page}`, token);
    if (status === 404 || !Array.isArray(data)) {
      throw new Error(`Could not list pull requests associated with commit ${sha}.`);
    }
    merged.push(...data.filter((pr) => pr && pr.base?.ref === "main" && pr.merged_at));
    if (data.length < 100) return merged;
  }
  throw new Error(`Too many pull requests associated with commit ${sha} to read in full.`);
}

async function fetchLastSuccessfulDeploy({ token, repo }) {
  const { status, data } = await github(`/repos/${repo}/actions/workflows/deploy.yml/runs?branch=main&status=success&per_page=1`, token);
  if (status === 404 || !data || !Array.isArray(data.workflow_runs) || data.workflow_runs.length === 0) {
    return null;
  }
  const headSha = data.workflow_runs[0]?.head_sha || "";
  return SHA_PATTERN.test(headSha) ? headSha : null;
}

async function firstParentCommitsSince({ token, repo, sha, lastGoodSha }) {
  if (sha === lastGoodSha) return [];
  const commits = [];
  const seen = new Set();
  let current = sha;
  while (current !== lastGoodSha) {
    if (seen.has(current) || commits.length >= 100) {
      throw new Error("First-parent history on main could not be read in full.");
    }
    seen.add(current);
    const { status, data } = await github(`/repos/${repo}/commits/${current}`, token);
    if (status === 404 || !data || !Array.isArray(data.parents) || data.parents.length === 0) {
      throw new Error(`Could not read first-parent history for commit ${current}.`);
    }
    const parent = data.parents[0]?.sha || "";
    if (!SHA_PATTERN.test(parent)) {
      throw new Error(`First-parent history for commit ${current} has no valid parent.`);
    }
    commits.push(current);
    current = parent;
  }
  return commits;
}

export async function verifyMainAudit({ token, repo, sha }) {
  if (!SHA_PATTERN.test(sha ?? "")) throw new Error("Invalid main commit SHA.");
  const [owner] = repo.split("/");
  try {
    const currentMerged = await findMergedPulls({ token, repo, sha });
    if (currentMerged.length === 0) {
      return {
        ok: false,
        reasons: [`No merged pull request into main was found for commit ${sha}; refusing to deploy without an independent audit PASS.`],
        pulls: [],
      };
    }
    const pulls = currentMerged.map((entry) => ({ number: entry.number, head: entry.head?.sha || "" }));
    let recoveryPass = null;
    const recoveryFailures = [];
    for (const pr of currentMerged) {
      const prApp = await fetchPrApp(repo, pr.number, token);
      const comments = await fetchComments(repo, pr.number, token);
      const statuses = await fetchCommitStatuses(repo, sha, token);
      const recovery = evaluateAuditVerdict({ comments, owner, headSha: sha, recovery: true, auditFailStatuses: parseAuditFailStatuses(statuses) });
      logAuditEvidence(pr.number, sha, recovery);
      // A direct-main recovery verdict is optional, but a FAIL on that
      // exact commit is never optional, even if the PR-head chain passed.
      if (recovery.evidence?.verdicts.some((entry) => entry.verdict === "FAIL" && entry.revokedBy.length === 0)) {
        recoveryFailures.push("Main commit " + sha.slice(0, 7) + " PR #" + pr.number + ": " + recovery.reason);
      }
      if (prApp.known && recovery.ok) recoveryPass = { number: pr.number, verdict: recovery.verdict };
    }
    if (recoveryFailures.length) return { ok: false, reasons: recoveryFailures, pulls };
    const lastGoodSha = await fetchLastSuccessfulDeploy({ token, repo });
    if (!lastGoodSha) {
      return {
        ok: false,
        reasons: ["Could not read the last successful Deploy Triphasic Training Log run on main; refusing to deploy."],
        pulls,
      };
    }
    // The last successfully deployed ancestor remains the trust boundary.
    // Even an authenticated whole-main PASS cannot erase a constituent-head
    // FAIL since that boundary. Re-deploying the same main SHA also checks
    // its associated current PR heads for newly discovered FAILs.
    const commits = lastGoodSha === sha ? [sha] : await firstParentCommitsSince({ token, repo, sha, lastGoodSha });
    const reasons = [];
    const recoveryBlocks = [];
    for (const commitSha of commits) {
      const merged = commitSha === sha ? currentMerged : await findMergedPulls({ token, repo, sha: commitSha });
      if (merged.length === 0) {
        const reason = `Commit ${commitSha.slice(0, 7)} on main has no merged pull request with an independent audit PASS.`;
        reasons.push(reason);
        recoveryBlocks.push(reason);
        continue;
      }
      for (const pr of merged) {
        const headSha = pr.head?.sha || "";
        const comments = await fetchComments(repo, pr.number, token);
        const prApp = await fetchPrApp(repo, pr.number, token);
        if (commitSha !== sha && commitSha !== headSha) {
          const mainStatuses = await fetchCommitStatuses(repo, commitSha, token);
          const intermediate = evaluateAuditVerdict({ comments, owner, headSha: commitSha, recovery: true, auditFailStatuses: parseAuditFailStatuses(mainStatuses) });
          logAuditEvidence(pr.number, commitSha, intermediate);
          if (intermediate.evidence?.verdicts.some((entry) => entry.verdict === "FAIL" && entry.revokedBy.length === 0)) {
            const reason = "Unresolved constituent main commit " + commitSha.slice(0, 7) + " PR #" + pr.number + ": " + intermediate.reason;
            reasons.push(reason);
            recoveryBlocks.push(reason);
          }
        }
        const statuses = await fetchCommitStatuses(repo, headSha, token);
        const audit = evaluateAuditVerdict({ comments, owner, headSha, prApp, auditFailStatuses: parseAuditFailStatuses(statuses) });
        logAuditEvidence(pr.number, headSha, audit);
        if (!audit.ok) {
          const reason = `Commit ${commitSha.slice(0, 7)} PR #${pr.number} head ${String(headSha).slice(0, 7)}: ${audit.reason}`;
          reasons.push(reason);
          // Whole-main recovery may supply an absent PASS for readable
          // history, but never supersede a FAIL or missing identity.
          if (!audit.reason.startsWith("No audit verdict for head ")) recoveryBlocks.push(reason);
        }
      }
    }
    if (recoveryPass && recoveryBlocks.length === 0) return { ok: true, reasons: [], pulls, recovery: recoveryPass };
    return { ok: reasons.length === 0, reasons, pulls };
  } catch (error) {
    return {
      ok: false,
      reasons: [`Deploy audit gate could not read the full history safely: ${error.message}`],
      pulls: [],
    };
  }
}

async function resolvePullHeadSha({ token, repo, prNumber }) {
  const pr = await fetchPull(repo, prNumber, token);
  const sha = pr?.head?.sha || "";
  if (!SHA_PATTERN.test(sha)) throw new Error(`Pull request #${prNumber} has no valid head SHA.`);
  return sha;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  const repo = process.env.GITHUB_REPOSITORY;
  if (process.argv.includes("--verify-main")) {
    const sha = process.env.MAIN_SHA || process.env.GITHUB_SHA || "";
    if (!token || !repo || !sha) {
      console.error("governance-guard: GITHUB_TOKEN, GITHUB_REPOSITORY and MAIN_SHA are required.");
      process.exit(2);
    }
    verifyMainAudit({ token, repo, sha })
      .then((result) => {
        if (result.ok) {
          console.log(`PASS deploy audit gate: merged PR for ${sha.slice(0, 7)} has an independent audit PASS.`);
          process.exit(0);
        }
        for (const reason of result.reasons) console.log(`FAIL deploy audit gate: ${reason}`);
        process.exit(1);
      })
      .catch((error) => {
        console.error(`governance-guard: ${error.message}`);
        process.exit(2);
      });
  } else if (process.argv.includes("--post-check")) {
    if (!token || !repo) {
      console.error("governance-guard: GITHUB_TOKEN and GITHUB_REPOSITORY are required.");
      process.exit(2);
    }
    const eventName = process.env.EVENT_NAME || process.env.GITHUB_EVENT_NAME || "workflow_run";
    const prNumber = Number(process.env.PR_NUMBER || 0);
    let headSha = process.env.WORKFLOW_RUN_HEAD_SHA || "";
    const run = async () => {
      let event = null;
      try {
        const eventPath = process.env.GITHUB_EVENT_PATH || "";
        if (eventPath) {
          try {
            event = JSON.parse(readFileSync(eventPath, "utf8"));
          } catch (error) {
            throw new Error(`Could not read GitHub event payload safely: ${error.message}`);
          }
        }
        if (!SHA_PATTERN.test(headSha)) {
          if (eventName === "issue_comment" || (Number.isInteger(prNumber) && prNumber > 0)) {
            headSha = await resolvePullHeadSha({ token, repo, prNumber });
          } else {
            throw new Error("WORKFLOW_RUN_HEAD_SHA or PR_NUMBER is required.");
          }
        }
        return await runPostCheck({ token, repo, headSha, event });
      } catch (error) {
        try {
          await postStatus({
            token,
            repo,
            headSha,
            state: "failure",
            description: `Governance guard errored before evaluation: ${error.message}`,
          });
        } catch (postError) {
          console.error(`governance-guard: could not post failure status: ${postError.message}`);
        }
        throw error;
      }
    };
    run()
      .then((code) => process.exit(code))
      .catch((error) => {
        console.error(`governance-guard: ${error.message}`);
        process.exit(2);
      });
  } else {
    const prNumber = process.env.PR_NUMBER || process.env.GITHUB_EVENT_PULL_REQUEST_NUMBER;
    if (!token || !repo || !prNumber) {
      console.error("governance-guard: GITHUB_TOKEN, GITHUB_REPOSITORY and PR_NUMBER are required.");
      process.exit(2);
    }
    runCli({ token, repo, prNumber: Number(prNumber) })
      .then((code) => process.exit(code))
      .catch((error) => {
        console.error(`governance-guard: ${error.message}`);
        process.exit(2);
      });
  }
}

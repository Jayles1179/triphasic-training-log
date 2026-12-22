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
// commit passes policy AND the newest owner-account audit verdict comment for
// the exact head commit is a valid PASS. The deploy workflow runs the same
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

import { pathToFileURL } from "node:url";

export const LOCK_PATH = "docs/governance/batch-lock.json";
export const GOVERNANCE_MARKER = "GOVERNANCE-AUTHORIZED";
export const P0_MARKER = "P0-AUTHORIZED";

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

// Evaluate owner-account PR comments for the audit verdict on the exact head.
// The newest verdict for the head must be PASS. A PASS edited after posting
// does not count. Comments must come from the repository owner account, and
// auditor and builder must differ (case-insensitive).
export function evaluateAuditVerdict({ comments, owner, headSha }) {
  const target = String(headSha || "").toLowerCase();
  if (!SHA_PATTERN.test(target) || !owner) {
    return { ok: false, reason: "Audit verdict cannot be evaluated without a valid head commit and repository owner.", verdict: null };
  }
  const list = Array.isArray(comments) ? comments : [];
  const verdicts = [];
  let sequence = 0;
  for (const comment of list) {
    if ((comment?.user?.login || "") !== owner) continue;
    const body = String(comment?.body || "");
    const createdMs = Date.parse(comment?.created_at || "");
    const edited = Boolean(comment?.updated_at && comment?.created_at && comment.updated_at !== comment.created_at);
    for (const line of body.split(/\r?\n/)) {
      const match = line.trim().match(VERDICT_PATTERN);
      if (!match) continue;
      const [, verdict, sha, auditor, builder] = match;
      if (sha.toLowerCase() !== target) continue;
      if (!auditor || !builder) continue;
      const sameNames = auditor.toLowerCase() === builder.toLowerCase();
      if (verdict === "PASS" && (sameNames || edited)) continue;
      // A FAIL counts even when auditor and builder names are the same;
      // only a PASS needs two distinct names.
      verdicts.push({
        verdict,
        sha: sha.toLowerCase(),
        auditor,
        builder,
        time: Number.isFinite(createdMs) ? createdMs : 0,
        sequence: sequence++,
      });
    }
  }
  if (verdicts.length === 0) {
    return {
      ok: false,
      reason: `No audit verdict for head ${target.slice(0, 7)}; an owner-account PR conversation comment line 'AUDIT-VERDICT: PASS <40-character-sha> auditor=<name> builder=<name>' is required.`,
      verdict: null,
    };
  }
  verdicts.sort((a, b) => a.time - b.time || a.sequence - b.sequence);
  const latest = verdicts[verdicts.length - 1];
  if (latest.verdict === "PASS") return { ok: true, reason: "", verdict: latest };
  return {
    ok: false,
    reason: `Newest audit verdict for head ${target.slice(0, 7)} is FAIL (auditor=${latest.auditor} builder=${latest.builder}).`,
    verdict: latest,
  };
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

async function evaluatePullRequest({ token, repo, prNumber }) {
  const [owner] = repo.split("/");
  const pr = await fetchPull(repo, prNumber, token);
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
  const audit = evaluateAuditVerdict({ comments, owner, headSha });
  const reasons = [...result.reasons];
  if (!audit.ok) reasons.push(audit.reason);
  const combined = {
    ...result,
    ok: result.ok && audit.ok,
    reasons,
    details: { ...result.details, audit, headSha },
  };
  return { owner, pr, refs, files, result: combined, audit, comments };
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

async function postStatus({ token, repo, headSha, state, description }) {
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
      context: "governance-guard",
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
  for (const number of numbers) {
    const { pr, result } = await evaluatePullRequest({ token, repo, prNumber: number });
    if ((pr.head?.sha || "") !== headSha) {
      return { numbers, state: null, reasons: [], stale: true };
    }
    if (pr.base?.ref !== "main") {
      reasons.push(`PR #${number}: base branch is not main.`);
      continue;
    }
    if (!result.ok) reasons.push(...result.reasons.map((reason) => `PR #${number}: ${reason}`));
  }
  return {
    numbers,
    state: reasons.length === 0 ? "success" : "failure",
    reasons,
    stale: false,
  };
}

export async function runPostCheck({ token, repo, headSha }) {
  if (!SHA_PATTERN.test(headSha ?? "")) throw new Error("Invalid head SHA.");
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
    const description = evaluated.state === "success"
      ? "PASS governance-guard: policy and independent audit verdict satisfy Issue #174."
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
    for (const pr of currentMerged) {
      const comments = await fetchComments(repo, pr.number, token);
      const recovery = evaluateAuditVerdict({ comments, owner, headSha: sha });
      if (recovery.ok) {
        return { ok: true, reasons: [], pulls, recovery: { number: pr.number, verdict: recovery.verdict } };
      }
    }
    const lastGoodSha = await fetchLastSuccessfulDeploy({ token, repo });
    if (!lastGoodSha) {
      return {
        ok: false,
        reasons: ["Could not read the last successful Deploy Triphasic Training Log run on main; refusing to deploy."],
        pulls,
      };
    }
    if (lastGoodSha === sha) {
      return { ok: true, reasons: [], pulls };
    }
    const commits = await firstParentCommitsSince({ token, repo, sha, lastGoodSha });
    const reasons = [];
    for (const commitSha of commits) {
      const merged = commitSha === sha ? currentMerged : await findMergedPulls({ token, repo, sha: commitSha });
      if (merged.length === 0) {
        reasons.push(`Commit ${commitSha.slice(0, 7)} on main has no merged pull request with an independent audit PASS.`);
        continue;
      }
      for (const pr of merged) {
        const headSha = pr.head?.sha || "";
        const comments = await fetchComments(repo, pr.number, token);
        const audit = evaluateAuditVerdict({ comments, owner, headSha });
        if (!audit.ok) {
          reasons.push(`Commit ${commitSha.slice(0, 7)} PR #${pr.number} head ${String(headSha).slice(0, 7)}: ${audit.reason}`);
        }
      }
    }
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
      if (!SHA_PATTERN.test(headSha)) {
        if (eventName === "issue_comment" || (Number.isInteger(prNumber) && prNumber > 0)) {
          headSha = await resolvePullHeadSha({ token, repo, prNumber });
        } else {
          throw new Error("WORKFLOW_RUN_HEAD_SHA or PR_NUMBER is required.");
        }
      }
      try {
        return await runPostCheck({ token, repo, headSha });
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

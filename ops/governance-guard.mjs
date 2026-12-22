#!/usr/bin/env node
// CGA Athletics governance guard (Issue #174, Development Operations 2.0).
//
// Deterministic, read-only policy check for pull requests into main. It reads
// the batch lock and freeze state from the protected base branch, never from
// the PR branch, so a pull request cannot rewrite its own lock or exemption.
// Authorization markers count only in owner-authored GitHub issues, never in a
// PR body. The trusted workflow runs from the protected default branch with
// read-only permissions and checks out the base SHA; it reads pull-request
// files and body as data through the GitHub API. The main safety ruleset
// enforces this check, tests, pull requests and branch protections with
// 0 human approvals and no bypass; independent cross-model audit evidence is
// recorded in the PR and handoff records.
//
// Usage in CI (pull_request event):
//   GITHUB_TOKEN=... GITHUB_REPOSITORY=owner/repo PR_NUMBER=123 \
//     node ops/governance-guard.mjs
//
// The policy function is exported so test-harness/governance-guard.test.mjs can
// exercise permitted, prohibited, bootstrap, freeze and override cases without
// the network.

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
  return /\b(?:clos(?:e|es|ed)|fix(?:es|ed)?|resolv(?:e|es|ed))\s*:?\s*#\d+\b/i.test(String(body || ""));
}

export function hasMarkerLine(body, marker) {
  return String(body || "").split(/\r?\n/).some((line) => line.trim() === marker);
}

function isOwnerIssue(issue, owner) {
  return Boolean(issue) && issue.author === owner && issue.pullRequest !== true && issue.isPullRequest !== true;
}

function hasOwnerMarker(issues, owner, marker) {
  return issues.some((issue) => isOwnerIssue(issue, owner) && hasMarkerLine(issue.body, marker));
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
//   files             changed file paths
//   referencedIssues  [{ number, author, body }] for Refs issues in the PR body
//   baseLock          parsed docs/governance/batch-lock.json from the protected
//                     base branch, or null when the base branch has none yet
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
  if (hasForbiddenCloser(body)) {
    reasons.push("PR body must use 'Refs #N', not Closes/Fixes/Resolves; close an issue only after verified production.");
  }

  const governanceChange = changedFiles.some(isGovernancePath);
  const allGovernance = changedFiles.length > 0 && changedFiles.every(isGovernancePath);
  const addsLock = changedFiles.includes(LOCK_PATH);
  const governanceAuthorized = hasOwnerMarker(issues, owner, GOVERNANCE_MARKER);
  const p0Authorized = hasOwnerMarker(issues, owner, P0_MARKER);

  if (governanceChange && !governanceAuthorized) {
    reasons.push(`Governance path changes require '${GOVERNANCE_MARKER}' on its own line in a referenced owner-authored issue.`);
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
      reasons.push(`Initial bootstrap requires '${GOVERNANCE_MARKER}' in a referenced owner-authored issue.`);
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
      reasons.push(`Feature freeze is active: net-new feature work needs '${P0_MARKER}' in a referenced owner-authored issue or must wait for the next batch.`);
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

async function fetchAllFiles(repo, prNumber, token) {
  const files = [];
  for (let page = 1; page <= 50; page += 1) {
    const path = `/repos/${repo}/pulls/${prNumber}/files?per_page=100&page=${page}`;
    const { data } = await github(path, token);
    if (!Array.isArray(data)) break;
    files.push(...data.map((entry) => entry.filename));
    if (data.length < 100) break;
  }
  return files;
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
  const prResult = await github(`/repos/${repo}/pulls/${prNumber}`, token);
  if (prResult.status === 404 || !prResult.data) {
    throw new Error(`Pull request #${prNumber} not found in ${repo}.`);
  }
  const pr = prResult.data;
  const files = await fetchAllFiles(repo, prNumber, token);
  const refs = parseRefs(pr.body || "");
  const referencedIssues = [];
  for (const number of refs) {
    const issue = await fetchIssue(repo, number, token);
    if (issue) referencedIssues.push(issue);
  }
  const baseLock = await fetchBaseLock(repo, pr.base.sha, token);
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
  return { owner, pr, refs, files, result };
}

export async function runCli({ token, repo, prNumber }) {
  const { owner, pr, refs, files, result } = await evaluatePullRequest({ token, repo, prNumber });
  console.log(`PR #${prNumber}: ${pr.head?.ref || "?"} -> ${pr.base?.ref || "?"} (base ${String(pr.base?.sha || "").slice(0, 7)})`);
  console.log(`Owner: ${owner} · refs: ${refs.length ? refs.map((n) => `#${n}`).join(", ") : "none"} · files: ${files.length}`);
  console.log(`Governance change: ${result.details.governanceChange ? "yes" : "no"} · bootstrap: ${result.details.bootstrap ? "yes" : "no"} · freeze: ${result.details.freezeActive === true ? "active" : "not active"} · batch: ${result.details.batchState || "bootstrap"}`);
  if (result.ok) {
    console.log("PASS governance-guard: PR satisfies Issue #174 policy.");
    return 0;
  }
  for (const reason of result.reasons) console.log(`FAIL governance-guard: ${reason}`);
  return 1;
}

async function resolvePrNumber({ token, repo, headSha }) {
  for (let page = 1; page <= 10; page += 1) {
    const { data } = await github(`/repos/${repo}/pulls?state=open&per_page=100&page=${page}`, token);
    if (!Array.isArray(data)) break;
    const match = data.find((p) => p?.head?.sha === headSha);
    if (match) return match.number;
    if (data.length < 100) break;
  }
  return null;
}

async function postCheckRun({ token, repo, headSha, conclusion, summary }) {
  const response = await fetch(`https://api.github.com/repos/${repo}/check-runs`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "Content-Type": "application/json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "cga-governance-guard",
    },
    body: JSON.stringify({
      name: "governance-guard",
      head_sha: headSha,
      status: "completed",
      conclusion,
      output: {
        title: conclusion === "success" ? "Governance guard passed" : "Governance guard failed",
        summary: String(summary || "").slice(0, 60000),
      },
    }),
  });
  if (!response.ok) {
    const text = await response.text();
    throw new Error(`GitHub API /repos/${repo}/check-runs returned HTTP ${response.status}: ${text.slice(0, 300)}`);
  }
  return response.json();
}

export async function runPostCheck({ token, repo, headSha, prNumber }) {
  if (!/^[a-f0-9]{40}$/i.test(headSha ?? "")) throw new Error("Invalid workflow_run head SHA.");
  let number = Number(prNumber);
  if (!Number.isInteger(number) || number <= 0) {
    number = await resolvePrNumber({ token, repo, headSha });
  }
  if (!number) {
    console.log("No open pull request matches the workflow_run head; no check posted.");
    return 0;
  }
  const { pr, result } = await evaluatePullRequest({ token, repo, prNumber: number });
  if (pr.head?.sha !== headSha) {
    console.log(`PR #${number} head moved to ${String(pr.head?.sha || "").slice(0, 7)}; skipping stale workflow_run ${headSha.slice(0, 7)}.`);
    return 0;
  }
  const conclusion = result.ok ? "success" : "failure";
  const summary = result.ok
    ? "PASS governance-guard: PR satisfies Issue #174 policy."
    : result.reasons.join("\n");
  await postCheckRun({ token, repo, headSha, conclusion, summary });
  console.log(`Posted governance-guard ${conclusion} on PR #${number} head ${headSha.slice(0, 7)}.`);
  if (result.ok) return 0;
  for (const reason of result.reasons) console.log(`FAIL governance-guard: ${reason}`);
  return 1;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN;
  const repo = process.env.GITHUB_REPOSITORY;
  if (process.argv.includes("--post-check")) {
    const headSha = process.env.WORKFLOW_RUN_HEAD_SHA || "";
    const prNumber = process.env.WORKFLOW_RUN_PR_NUMBER;
    if (!token || !repo || !headSha) {
      console.error("governance-guard: GITHUB_TOKEN, GITHUB_REPOSITORY and WORKFLOW_RUN_HEAD_SHA are required.");
      process.exit(2);
    }
    runPostCheck({ token, repo, headSha, prNumber })
      .then((code) => process.exit(code))
      .catch(async (error) => {
        console.error(`governance-guard: ${error.message}`);
        try {
          if (/^[a-f0-9]{40}$/i.test(headSha)) {
            await postCheckRun({
              token,
              repo,
              headSha,
              conclusion: "failure",
              summary: `Governance guard errored before evaluation: ${error.message}`,
            });
          }
        } catch (postError) {
          console.error(`governance-guard: could not post failure check: ${postError.message}`);
        }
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

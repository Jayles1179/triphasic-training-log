#!/usr/bin/env node
// CGA Athletics deterministic workflow metrics (Issue #219, owner directive
// 2026-12-24). Read-only, $0, no schedules, no new services and no writes.
//
// Fetches paginated GitHub metadata and prints ONE compact aggregate JSON
// summary for rolling 7 and 30 day windows. It never emits PR/issue titles,
// bodies, comments, raw events, tokens or full history; only aggregate counts,
// small candidate issue-number lists and a fixed attribution map. Identity
// counts are verified-identity counts, not token quotas.
//
// Metrics:
// - ciAttempts: duplicate/failed PR tests attempts per merged PR. A workflow
//   run contributes max(0, run_attempt - 1) duplicate attempts plus one when
//   its completed conclusion is failure/timed_out/startup_failure. Target is
//   <= 1 per merged PR.
// - mergeToVerifiedProduction: minutes from merged_at to the earliest
//   successful Deploy Triphasic Training Log run on main for the PR's exact
//   merge commit SHA (median/p90); merged PRs without one are unverified.
// - hotfixes: merged PRs marked hotfix/P0 by label, branch or title.
// - openIssueEvidence: currently open issues whose body/comments contain an
//   exact "done — verified: <repo>/actions/runs/<id>" link. Candidate issue
//   numbers are listed and split into full verified (confirmed zombies: every
//   cited run is a successful Deploy Triphasic Training Log run on main),
//   partial (some cited links verified, some not) and failed/unverified (no
//   cited link verified). Target is zero confirmed zombies. Closure stays
//   explicit; this script never closes or edits anything.
// - attribution: merged PRs and main commits in the window by verified tool
//   identity (GitHub bot login/app, or an allowlisted co-author trailer); every
//   other case is counted as Unknown.

import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const SCHEMA = 1;
export const DEFAULT_REPO = "Jayles1179/triphasic-training-log";
export const WINDOWS = Object.freeze([7, 30]);
export const CI_WORKFLOW_NAME = "PR tests";
export const CI_WORKFLOW_PATH = ".github/workflows/pr-tests.yml";
export const DEPLOY_WORKFLOW_NAME = "Deploy Triphasic Training Log";
export const DEPLOY_WORKFLOW_PATH = ".github/workflows/deploy.yml";
export const CI_FAILED_CONCLUSIONS = Object.freeze(new Set(["failure", "timed_out", "startup_failure"]));
export const CI_ATTEMPT_TARGET = 1;
export const ZOMBIE_TARGET = 0;
export const DAY_MS = 86400000;
export const UNKNOWN_IDENTITY = "Unknown";
export const TOOL_IDENTITY_RULES = Object.freeze([
  Object.freeze({
    id: "Claude",
    appIds: Object.freeze([1236702]),
    logins: Object.freeze(["claude[bot]"]),
    trailerNames: Object.freeze([/^claude\b/i]),
    trailerEmails: Object.freeze([/^noreply@anthropic\.com$/i, /^claude@anthropic\.com$/i]),
  }),
  Object.freeze({
    id: "Codex",
    appIds: Object.freeze([1144995]),
    logins: Object.freeze(["codex[bot]"]),
    trailerNames: Object.freeze([/^codex\b/i]),
    trailerEmails: Object.freeze([/^codex@openai\.com$/i]),
  }),
  Object.freeze({
    id: "Freebuff",
    appIds: Object.freeze([]),
    logins: Object.freeze(["freebuff[bot]"]),
    trailerNames: Object.freeze([/^freebuff\b/i]),
    trailerEmails: Object.freeze([
      /^freebuff@users\.noreply\.github\.com$/i,
      /^freebuff@freebuff\.com$/i,
      /^noreply@freebuff\.com$/i,
    ]),
  }),
]);
export const ATTRIBUTION_IDS = Object.freeze([...TOOL_IDENTITY_RULES.map(rule => rule.id), UNKNOWN_IDENTITY]);

export class GitHubApiError extends Error {
  constructor(status, pathname) {
    super(`GitHub API ${status} for ${pathname}`);
    this.name = "GitHubApiError";
    this.status = status;
    this.pathname = pathname;
  }
}

function assertRepo(repo) {
  if (typeof repo !== "string" || !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo)) {
    throw new Error("Invalid repository (expected owner/name)");
  }
  return repo;
}

function round(value, places = 2) {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

function parseTime(value) {
  if (!value) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

function percentile(sortedValues, percent) {
  if (!sortedValues.length) return null;
  const rank = Math.max(1, Math.ceil((percent / 100) * sortedValues.length));
  const value = sortedValues[Math.min(sortedValues.length - 1, rank - 1)];
  return round(value, 1);
}

export function createGitHubClient({
  repo = DEFAULT_REPO,
  token = process.env.GITHUB_TOKEN,
  apiBase = "https://api.github.com",
  fetchImpl = globalThis.fetch,
  perPage = 100,
  maxPages = 100,
} = {}) {
  const safeRepo = assertRepo(repo);
  if (typeof fetchImpl !== "function") throw new Error("A fetch implementation is required");
  if (!Number.isInteger(perPage) || perPage < 1 || perPage > 100) throw new Error("perPage must be 1..100");
  if (!Number.isInteger(maxPages) || maxPages < 1) throw new Error("maxPages must be a positive integer");
  const base = String(apiBase).replace(/\/+$/, "");

  async function getJson(apiPath, params = {}) {
    const url = new URL(base + apiPath);
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
    }
    const headers = {
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "cga-workflow-metrics",
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    const response = await fetchImpl(url, { method: "GET", headers });
    if (!response || !response.ok) throw new GitHubApiError(response?.status ?? 0, url.pathname);
    return response.json();
  }

  async function getAll(apiPath, params = {}, { extract = data => data, stopWhen = null } = {}) {
    const items = [];
    for (let page = 1; page <= maxPages; page += 1) {
      const payload = await getJson(apiPath, { ...params, per_page: perPage, page });
      const batch = extract(payload);
      if (!Array.isArray(batch)) throw new Error(`Expected an array for ${apiPath}`);
      items.push(...batch);
      if (batch.length < perPage) return items;
      if (stopWhen && stopWhen(items, batch)) return items;
    }
    throw new Error(`Pagination limit ${maxPages} exceeded for ${apiPath}`);
  }

  return { repo: safeRepo, perPage, get: getJson, getAll };
}

export function parseCoAuthors(message) {
  const trailers = [];
  for (const line of String(message ?? "").split(/\r?\n/)) {
    const match = /^\s*co-authored-by:\s*(.+?)\s*<([^>]+)>\s*$/i.exec(line);
    if (match) trailers.push({ name: match[1].trim(), email: match[2].trim().toLowerCase() });
  }
  return trailers;
}

export function identityFromTrailer(trailer) {
  return TOOL_IDENTITY_RULES
    .filter(rule => rule.trailerNames.some(pattern => pattern.test(trailer.name)) &&
      rule.trailerEmails.some(pattern => pattern.test(trailer.email)))
    .map(rule => rule.id);
}

export function identityFromGitHub({ login = null, type = null, appId = null } = {}) {
  if (appId !== null && appId !== undefined) {
    const byApp = TOOL_IDENTITY_RULES.find(rule => rule.appIds.includes(Number(appId)));
    if (byApp) return byApp.id;
  }
  const normalized = String(login ?? "").toLowerCase();
  if (normalized) {
    const byLogin = TOOL_IDENTITY_RULES.find(rule => rule.logins.includes(normalized));
    if (byLogin && (type === null || type === undefined || String(type).toLowerCase() === "bot")) return byLogin.id;
  }
  return UNKNOWN_IDENTITY;
}

export function commitIdentity(commit) {
  const trailers = parseCoAuthors(commit?.commit?.message);
  const matched = [...new Set(trailers.flatMap(identityFromTrailer))];
  if (matched.length === 1) return matched[0];
  if (matched.length > 1) return UNKNOWN_IDENTITY;
  const author = commit?.author;
  if (author?.type && String(author.type).toLowerCase() === "bot") {
    return identityFromGitHub({ login: author.login, type: author.type });
  }
  return UNKNOWN_IDENTITY;
}

export function pullIdentity(pr, mergeCommit = null) {
  const appId = pr?.performed_via_github_app?.id ?? pr?.user?.performed_via_github_app?.id ?? null;
  if (appId !== null && appId !== undefined) {
    const byApp = identityFromGitHub({ appId });
    if (byApp !== UNKNOWN_IDENTITY) return byApp;
  }
  if (pr?.user?.type && String(pr.user.type).toLowerCase() === "bot") {
    const byLogin = identityFromGitHub({ login: pr.user.login, type: pr.user.type });
    if (byLogin !== UNKNOWN_IDENTITY) return byLogin;
  }
  if (mergeCommit) {
    const fromCommit = commitIdentity(mergeCommit);
    if (fromCommit !== UNKNOWN_IDENTITY) return fromCommit;
  }
  return UNKNOWN_IDENTITY;
}

function isCiRun(run) {
  return run?.name === CI_WORKFLOW_NAME || String(run?.path ?? "").endsWith("pr-tests.yml") ||
    run?.path === CI_WORKFLOW_PATH;
}

function isDeployRun(run) {
  return run?.name === DEPLOY_WORKFLOW_NAME || String(run?.path ?? "").endsWith("deploy.yml") ||
    run?.path === DEPLOY_WORKFLOW_PATH;
}

function runBelongsToPull(run, pr) {
  const linked = (run?.pull_requests ?? [])
    .map(entry => Number(entry?.number))
    .filter(number => Number.isInteger(number));
  if (linked.length) return linked.includes(Number(pr.number));
  return run?.event === "pull_request" && !!run?.head_sha && run.head_sha === pr?.head?.sha;
}

function isSuccessfulDeployForMain(run) {
  return !!run && isDeployRun(run) && run.status === "completed" && run.conclusion === "success" &&
    (!run.head_branch || run.head_branch === "main");
}

export function isHotfixPull(pr) {
  const labels = (pr?.labels ?? []).map(label => String(typeof label === "string" ? label : label?.name ?? "").toLowerCase());
  const branch = String(pr?.head?.ref ?? "").toLowerCase();
  const title = String(pr?.title ?? "").toLowerCase();
  if (labels.some(label => label === "hotfix" || label === "p0" || label === "p0-hotfix")) return true;
  if (branch.startsWith("hotfix/") || branch.startsWith("p0/")) return true;
  return /(^|\[|\b)(p0|hotfix)(\]|\b|:)/i.test(title);
}

export function extractVerifiedEvidenceIds(text, repo = DEFAULT_REPO) {
  const escapedRepo = assertRepo(repo).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`done\\s*[—–-]\\s*verified:\\s*https://github\\.com/${escapedRepo}/actions/runs/(\\d+)`, "gi");
  const ids = [];
  let match;
  while ((match = pattern.exec(String(text ?? ""))) !== null) ids.push(match[1]);
  return [...new Set(ids)];
}

function emptyAttribution() {
  return Object.fromEntries(ATTRIBUTION_IDS.map(id => [id, 0]));
}

function commitDateMs(commit) {
  return parseTime(commit?.commit?.committer?.date) ?? parseTime(commit?.commit?.author?.date);
}

export async function collectWorkflowMetrics({
  client,
  repo = client?.repo ?? DEFAULT_REPO,
  now = new Date(),
  windows = WINDOWS,
} = {}) {
  if (!client || typeof client.getAll !== "function" || typeof client.get !== "function") {
    throw new Error("A GitHub client from createGitHubClient is required");
  }
  const safeRepo = assertRepo(repo);
  const nowMs = now instanceof Date ? now.getTime() : Date.parse(String(now));
  if (!Number.isFinite(nowMs)) throw new Error("Invalid --now timestamp");
  const windowDays = [...new Set(windows.map(Number))].filter(days => Number.isInteger(days) && days > 0).sort((a, b) => a - b);
  if (!windowDays.length) throw new Error("At least one positive window is required");
  const maxDays = Math.max(...windowDays);
  const earliestWindowStart = nowMs - maxDays * DAY_MS;
  const pullStopCutoff = nowMs - (maxDays + 1) * DAY_MS;
  const runCutoff = nowMs - (maxDays + 60) * DAY_MS;
  const commitCutoff = nowMs - (maxDays + 2) * DAY_MS;

  // 1. Merged pull requests (descending updated_at; stop when older than any
  // possible merge inside the largest window).
  const pulls = await client.getAll(`/repos/${safeRepo}/pulls`, {
    state: "closed", sort: "updated", direction: "desc",
  }, {
    stopWhen: (_items, batch) => {
      const last = batch[batch.length - 1];
      const updated = parseTime(last?.updated_at);
      return updated !== null && updated < pullStopCutoff;
    },
  });
  const mergedPulls = pulls
    .map(pr => ({ pr, mergedMs: parseTime(pr?.merged_at) }))
    .filter(({ pr, mergedMs }) => !!pr?.merged_at && mergedMs !== null && mergedMs >= earliestWindowStart && mergedMs <= nowMs);

  // 2. Workflow runs: scope CI to PR tests and Deploy to the live deployment.
  const allRuns = await client.getAll(`/repos/${safeRepo}/actions/runs`, {}, {
    extract: payload => Array.isArray(payload) ? payload : payload?.workflow_runs,
    stopWhen: (_items, batch) => {
      const last = batch[batch.length - 1];
      const created = parseTime(last?.created_at);
      return created !== null && created < runCutoff;
    },
  });

  // 3. Main commits for verified attribution (trailers + bot identities).
  const commits = await client.getAll(`/repos/${safeRepo}/commits`, {
    sha: "main", since: new Date(commitCutoff).toISOString(),
  }, {
    stopWhen: (_items, batch) => {
      const last = batch[batch.length - 1];
      const date = commitDateMs(last);
      return date !== null && date < commitCutoff;
    },
  });
  const commitBySha = new Map(commits.map(commit => [commit.sha, commit]));

  // 4. Open issues + their comments: verified/deployed evidence candidates.
  const openIssues = (await client.getAll(`/repos/${safeRepo}/issues`, { state: "open" }, {}))
    .filter(issue => !issue?.pull_request);
  const runCache = new Map(allRuns.filter(run => run?.id !== undefined).map(run => [String(run.id), run]));
  const verifiedRun = async id => {
    const key = String(id);
    if (runCache.has(key)) return runCache.get(key);
    let run = null;
    try {
      run = await client.get(`/repos/${safeRepo}/actions/runs/${key}`);
    } catch (error) {
      if (!(error instanceof GitHubApiError)) throw error;
      run = null;
    }
    runCache.set(key, run);
    return run;
  };
  const candidateIssues = [];
  const confirmedZombieIssues = [];
  const partialVerificationIssues = [];
  const failedVerificationIssues = [];
  let unverifiedEvidenceLinks = 0;
  let verifiedEvidenceLinks = 0;
  for (const issue of openIssues) {
    const comments = await client.getAll(`/repos/${safeRepo}/issues/${issue.number}/comments`, {}, {});
    const texts = [issue.body ?? "", ...comments.map(comment => comment?.body ?? "")];
    const ids = [...new Set(texts.flatMap(text => extractVerifiedEvidenceIds(text, safeRepo)))];
    if (!ids.length) continue;
    const issueNumber = Number(issue.number);
    candidateIssues.push(issueNumber);
    let verifiedForIssue = 0;
    let unverifiedForIssue = 0;
    for (const id of ids) {
      const run = await verifiedRun(id);
      if (isSuccessfulDeployForMain(run)) {
        verifiedEvidenceLinks += 1;
        verifiedForIssue += 1;
      } else {
        unverifiedEvidenceLinks += 1;
        unverifiedForIssue += 1;
      }
    }
    if (verifiedForIssue > 0 && unverifiedForIssue === 0) confirmedZombieIssues.push(issueNumber);
    else if (verifiedForIssue > 0) partialVerificationIssues.push(issueNumber);
    else failedVerificationIssues.push(issueNumber);
  }
  const numericSort = (a, b) => a - b;
  candidateIssues.sort(numericSort);
  confirmedZombieIssues.sort(numericSort);
  partialVerificationIssues.sort(numericSort);
  failedVerificationIssues.sort(numericSort);

  const ciRuns = allRuns.filter(isCiRun);
  const deployRuns = allRuns.filter(isDeployRun);
  const openIssueEvidence = {
    openIssues: openIssues.length,
    candidateCount: candidateIssues.length,
    candidateIssues,
    confirmedZombieCount: confirmedZombieIssues.length,
    confirmedZombieIssues,
    confirmedZombieTarget: ZOMBIE_TARGET,
    partialVerificationCount: partialVerificationIssues.length,
    partialVerificationIssues,
    failedVerificationCount: failedVerificationIssues.length,
    failedVerificationIssues,
    verifiedEvidenceLinks,
    failedOrUnverifiedEvidenceLinks: unverifiedEvidenceLinks,
  };

  const resultWindows = {};
  for (const days of windowDays) {
    const startMs = nowMs - days * DAY_MS;
    const windowPulls = mergedPulls.filter(({ mergedMs }) => mergedMs >= startMs && mergedMs <= nowMs);

    // CI duplicate/failed attempts per merged PR.
    let totalDuplicate = 0;
    let totalFailed = 0;
    let maxPerPull = 0;
    let prsOverTarget = 0;
    for (const { pr } of windowPulls) {
      let duplicate = 0;
      let failed = 0;
      for (const run of ciRuns) {
        if (!runBelongsToPull(run, pr)) continue;
        const attempts = Math.max(1, Number(run.run_attempt) || 1);
        duplicate += attempts - 1;
        if (run.status === "completed" && CI_FAILED_CONCLUSIONS.has(String(run.conclusion ?? "").toLowerCase())) failed += 1;
      }
      const wasted = duplicate + failed;
      totalDuplicate += duplicate;
      totalFailed += failed;
      maxPerPull = Math.max(maxPerPull, wasted);
      if (wasted > CI_ATTEMPT_TARGET) prsOverTarget += 1;
    }
    const totalCiWasted = totalDuplicate + totalFailed;
    const ciAttempts = {
      targetPerMergedPr: CI_ATTEMPT_TARGET,
      mergedPrs: windowPulls.length,
      total: totalCiWasted,
      duplicate: totalDuplicate,
      failed: totalFailed,
      perMergedPr: windowPulls.length ? round(totalCiWasted / windowPulls.length, 2) : 0,
      maxPerMergedPr: maxPerPull,
      prsOverTarget,
    };

    // Merge -> verified production latency (successful Deploy run on main for
    // the exact merge commit SHA).
    const latencyMinutes = [];
    let unverifiedMergedPrs = 0;
    for (const { pr, mergedMs } of windowPulls) {
      const sha = pr.merge_commit_sha;
      const matches = deployRuns
        .filter(run => run.head_sha === sha && isSuccessfulDeployForMain(run))
        .map(run => parseTime(run.updated_at) ?? parseTime(run.run_started_at) ?? parseTime(run.created_at))
        .filter(ms => ms !== null);
      if (!matches.length) {
        unverifiedMergedPrs += 1;
        continue;
      }
      const completedMs = Math.min(...matches);
      latencyMinutes.push(Math.max(0, (completedMs - mergedMs) / 60000));
    }
    latencyMinutes.sort((a, b) => a - b);
    const mergeToVerifiedLatency = {
      unit: "minutes",
      mergedPrs: windowPulls.length,
      verifiedPairs: latencyMinutes.length,
      unverifiedMergedPrs,
      medianMinutes: percentile(latencyMinutes, 50),
      p90Minutes: percentile(latencyMinutes, 90),
    };

    // Hotfix count and verified tool attribution.
    const hotfixes = { count: windowPulls.filter(({ pr }) => isHotfixPull(pr)).length };
    const prAttribution = emptyAttribution();
    for (const { pr } of windowPulls) {
      const mergeCommit = commitBySha.get(pr.merge_commit_sha) ?? null;
      const identity = pullIdentity(pr, mergeCommit);
      prAttribution[identity] = (prAttribution[identity] ?? 0) + 1;
    }
    const commitAttribution = emptyAttribution();
    for (const commit of commits) {
      const dateMs = commitDateMs(commit);
      if (dateMs === null || dateMs < startMs || dateMs > nowMs) continue;
      const identity = commitIdentity(commit);
      commitAttribution[identity] = (commitAttribution[identity] ?? 0) + 1;
    }

    resultWindows[String(days)] = {
      days,
      mergedPrs: windowPulls.length,
      ciAttempts,
      mergeToVerifiedLatency,
      hotfixes,
      openIssueEvidence: {
        ...openIssueEvidence,
        candidateIssues: [...candidateIssues],
        confirmedZombieIssues: [...confirmedZombieIssues],
        partialVerificationIssues: [...partialVerificationIssues],
        failedVerificationIssues: [...failedVerificationIssues],
      },
      attribution: {
        prs: prAttribution,
        commits: commitAttribution,
        note: "Verified-identity counts only; not token quotas; unidentified authors are Unknown.",
      },
    };
  }

  return {
    schema: SCHEMA,
    repo: safeRepo,
    generatedAt: new Date(nowMs).toISOString(),
    windows: resultWindows,
  };
}

export const USAGE = `Usage: node scripts/workflow-metrics.mjs [--repo owner/name] [--now ISO_TIMESTAMP]
Environment: GITHUB_TOKEN (optional read-only token; never printed or stored)
Prints one compact JSON aggregate summary for rolling 7 and 30 day windows.`;

export function parseArgs(argv = []) {
  const args = { repo: null, now: null, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      args.help = true;
    } else if (arg === "--repo") {
      i += 1;
      if (i >= argv.length) throw new Error("Missing value for --repo");
      args.repo = assertRepo(argv[i]);
    } else if (arg === "--now") {
      i += 1;
      if (i >= argv.length) throw new Error("Missing value for --now");
      if (!Number.isFinite(Date.parse(argv[i]))) throw new Error("Invalid --now timestamp");
      args.now = argv[i];
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return args;
}

export async function main(argv = process.argv.slice(2), {
  env = process.env,
  fetchImpl = globalThis.fetch,
  stdout = process.stdout,
} = {}) {
  const args = parseArgs(argv);
  if (args.help) {
    stdout.write(`${USAGE}\n`);
    return 0;
  }
  const repo = args.repo ?? env.GITHUB_REPOSITORY ?? DEFAULT_REPO;
  const client = createGitHubClient({ repo, token: env.GITHUB_TOKEN, fetchImpl });
  const summary = await collectWorkflowMetrics({
    client,
    repo,
    now: args.now ?? new Date(),
    windows: WINDOWS,
  });
  stdout.write(`${JSON.stringify(summary, null, 2)}\n`);
  return 0;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  main().then(code => { process.exitCode = code; }).catch(error => {
    console.error(`workflow-metrics: ${error?.message ?? "failed"}`);
    process.exitCode = 1;
  });
}

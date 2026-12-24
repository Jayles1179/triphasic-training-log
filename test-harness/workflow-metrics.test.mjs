import test from "node:test";
import assert from "node:assert/strict";
import {
  collectWorkflowMetrics,
  createGitHubClient,
  parseArgs,
  main,
  commitIdentity,
  identityFromGitHub,
  extractVerifiedEvidenceIds,
  isHotfixPull,
  USAGE,
} from "../scripts/workflow-metrics.mjs";

const NOW = "2026-12-24T12:00:00.000Z";
const REPO = "o/r";
const TOKEN = "super-secret-token";

function fixture() {
  const pulls = [
    {
      number: 101, title: "Normal change #101", merged_at: "2026-12-20T10:00:00Z",
      updated_at: "2026-12-20T10:05:00Z", merge_commit_sha: "m101",
      head: { sha: "h101", ref: "feature/feedback" }, labels: [],
      user: { login: "Jayles1179", type: "User" },
    },
    {
      number: 102, title: "Urgent fix", merged_at: "2026-12-22T08:00:00Z",
      updated_at: "2026-12-22T08:05:00Z", merge_commit_sha: "m102",
      head: { sha: "h102", ref: "hotfix/urgent" }, labels: [{ name: "hotfix" }],
      user: { login: "Jayles1179", type: "User" },
    },
    {
      number: 103, title: "[P0] Hotfix login", merged_at: "2026-12-10T12:00:00Z",
      updated_at: "2026-12-10T12:05:00Z", merge_commit_sha: "m103",
      head: { sha: "h103", ref: "fix/login" }, labels: [],
      user: { login: "Jayles1179", type: "User" },
    },
    {
      number: 104, title: "Codex automation", merged_at: "2026-11-26T12:00:00Z",
      updated_at: "2026-11-26T12:05:00Z", merge_commit_sha: "m104",
      head: { sha: "h104", ref: "codex/work" }, labels: [],
      user: { login: "codex[bot]", type: "Bot" },
    },
    {
      number: 105, title: "Old merged PR", merged_at: "2026-11-01T12:00:00Z",
      updated_at: "2026-11-01T12:05:00Z", merge_commit_sha: "m105",
      head: { sha: "h105", ref: "old" }, labels: [],
      user: { login: "Jayles1179", type: "User" },
    },
  ].sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at));

  const commit = (sha, date, message, author = { login: "Jayles1179", type: "User" }) => ({
    sha,
    author,
    commit: {
      message,
      author: { date },
      committer: { date },
    },
  });
  const commits = [
    commit("m101", "2026-12-20T10:00:00Z", "Normal change (#101)\n\nCo-authored-by: Freebuff <noreply@freebuff.com>"),
    commit("m102", "2026-12-22T08:00:00Z", "Urgent fix (#102)"),
    commit("m103", "2026-12-10T12:00:00Z", "P0 hotfix (#103)\n\nCo-authored-by: Claude Opus 5.5 <noreply@anthropic.com>"),
    commit("m104", "2026-11-26T12:00:00Z", "Codex automation (#104)", { login: "codex[bot]", type: "Bot" }),
    commit("m105", "2026-11-01T12:00:00Z", "Old merged PR (#105)"),
    commit("direct-freebuff", "2026-12-15T09:00:00Z", "Direct Freebuff change\n\nCo-authored-by: Freebuff <freebuff@users.noreply.github.com>"),
    commit("direct-conflict", "2026-12-18T09:00:00Z", "Ambiguous change\n\nCo-authored-by: Freebuff <noreply@freebuff.com>\nCo-authored-by: Claude Opus 5.5 <noreply@anthropic.com>"),
  ].sort((a, b) => Date.parse(b.commit.committer.date) - Date.parse(a.commit.committer.date));

  const runs = [
    {
      id: 11, name: "PR tests", path: ".github/workflows/pr-tests.yml", event: "pull_request",
      head_sha: "h101", head_branch: "feature/feedback", status: "completed", conclusion: "success",
      run_attempt: 2, created_at: "2026-12-20T09:00:00Z", updated_at: "2026-12-20T09:10:00Z",
      pull_requests: [{ number: 101 }],
    },
    {
      id: 12, name: "PR tests", path: ".github/workflows/pr-tests.yml", event: "pull_request",
      head_sha: "h102", head_branch: "hotfix/urgent", status: "completed", conclusion: "success",
      run_attempt: 1, created_at: "2026-12-22T07:00:00Z", updated_at: "2026-12-22T07:10:00Z",
      pull_requests: [],
    },
    {
      id: 13, name: "PR tests", path: ".github/workflows/pr-tests.yml", event: "pull_request",
      head_sha: "h103", head_branch: "fix/login", status: "completed", conclusion: "success",
      run_attempt: 3, created_at: "2026-12-10T11:00:00Z", updated_at: "2026-12-10T11:20:00Z",
      pull_requests: [{ number: 103 }],
    },
    {
      id: 19, name: "PR tests", path: ".github/workflows/pr-tests.yml", event: "pull_request",
      head_sha: "h104", head_branch: "codex/work", status: "completed", conclusion: "success",
      run_attempt: 1, created_at: "2026-11-26T11:50:00Z", updated_at: "2026-11-26T11:55:00Z",
      pull_requests: [{ number: 104 }],
    },
    {
      id: 20, name: "PR tests", path: ".github/workflows/pr-tests.yml", event: "pull_request",
      head_sha: "h104", head_branch: "codex/work", status: "completed", conclusion: "failure",
      run_attempt: 1, created_at: "2026-11-26T11:40:00Z", updated_at: "2026-11-26T11:45:00Z",
      pull_requests: [{ number: 104 }],
    },
    {
      id: 15, name: "PR tests", path: ".github/workflows/pr-tests.yml", event: "pull_request",
      head_sha: "h105", head_branch: "old", status: "completed", conclusion: "failure",
      run_attempt: 1, created_at: "2026-11-01T11:00:00Z", updated_at: "2026-11-01T11:05:00Z",
      pull_requests: [{ number: 105 }],
    },
    {
      id: 16, name: "Governance guard", path: ".github/workflows/governance-guard.yml",
      event: "issue_comment", head_branch: "main", status: "completed", conclusion: "failure",
      run_attempt: 1, created_at: "2026-12-20T11:00:00Z", updated_at: "2026-12-20T11:01:00Z",
      pull_requests: [],
    },
    {
      id: 501, name: "Deploy Triphasic Training Log", path: ".github/workflows/deploy.yml",
      event: "push", head_sha: "m101", head_branch: "main", status: "completed", conclusion: "success",
      run_attempt: 1, created_at: "2026-12-20T10:15:00Z", updated_at: "2026-12-20T10:30:00Z",
      pull_requests: [],
    },
    {
      id: 502, name: "Deploy Triphasic Training Log", path: ".github/workflows/deploy.yml",
      event: "push", head_sha: "m101", head_branch: "main", status: "completed", conclusion: "failure",
      run_attempt: 1, created_at: "2026-12-20T10:35:00Z", updated_at: "2026-12-20T10:45:00Z",
      pull_requests: [],
    },
    {
      id: 506, name: "Deploy Triphasic Training Log", path: ".github/workflows/deploy.yml",
      event: "workflow_dispatch", head_sha: "m101", head_branch: "feature/feedback",
      status: "completed", conclusion: "success", run_attempt: 1,
      created_at: "2026-12-20T10:05:00Z", updated_at: "2026-12-20T10:10:00Z", pull_requests: [],
    },
    {
      id: 702, name: "Deploy Triphasic Training Log", path: ".github/workflows/deploy.yml",
      event: "push", head_sha: "m102", head_branch: "main", status: "completed", conclusion: "failure",
      run_attempt: 1, created_at: "2026-12-22T08:10:00Z", updated_at: "2026-12-22T08:30:00Z",
      pull_requests: [],
    },
    {
      id: 504, name: "Deploy Triphasic Training Log", path: ".github/workflows/deploy.yml",
      event: "push", head_sha: "m103", head_branch: "main", status: "completed", conclusion: "success",
      run_attempt: 1, created_at: "2026-12-10T12:40:00Z", updated_at: "2026-12-10T13:00:00Z",
      pull_requests: [],
    },
    {
      id: 505, name: "Deploy Triphasic Training Log", path: ".github/workflows/deploy.yml",
      event: "push", head_sha: "m104", head_branch: "main", status: "completed", conclusion: "success",
      run_attempt: 1, created_at: "2026-11-26T12:10:00Z", updated_at: "2026-11-26T12:20:00Z",
      pull_requests: [],
    },
    {
      id: 900, name: "PR tests", path: ".github/workflows/pr-tests.yml", event: "pull_request",
      head_sha: "old", head_branch: "old", status: "completed", conclusion: "failure",
      run_attempt: 1, created_at: "2026-08-01T00:00:00Z", updated_at: "2026-08-01T00:05:00Z",
      pull_requests: [],
    },
  ].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));

  const run701 = {
    id: 701, name: "Deploy Triphasic Training Log", path: ".github/workflows/deploy.yml",
    event: "push", head_sha: "m105", head_branch: "main", status: "completed", conclusion: "success",
    run_attempt: 1, created_at: "2026-11-01T12:10:00Z", updated_at: "2026-11-01T12:30:00Z",
    pull_requests: [],
  };

  const issues = [
    { number: 201, state: "open", title: "Issue 201", body: "Tracking issue 201" },
    { number: 202, state: "open", title: "Issue 202", body: "Tracking issue 202" },
    { number: 203, state: "open", title: "PR 203", body: "PR body", pull_request: { url: "x" } },
    { number: 204, state: "open", title: "Issue 204", body: "" },
    { number: 205, state: "open", title: "Issue 205", body: "" },
    { number: 206, state: "open", title: "Issue 206", body: "done — verified: https://github.com/o/r/actions/runs/504\ndone — verified: https://github.com/o/r/actions/runs/702" },
    { number: 207, state: "open", title: "Issue 207", body: "done — verified: https://github.com/o/r/actions/runs/999" },
  ];
  const comments = {
    201: [{ body: "done — verified: https://github.com/o/r/actions/runs/701" }],
    202: [{ body: "done — verified: https://github.com/o/r/actions/runs/702" }],
    203: [],
    204: [
      { body: "first comment" },
      { body: "second comment" },
      { body: "done - verified: https://github.com/o/r/actions/runs/504" },
    ],
    205: [{ body: "This is not verified: https://github.com/o/r/actions/runs/504" }],
    206: [],
    207: [],
  };

  return { pulls, commits, runs, run701, issues, comments };
}

function fixtureFetch(data, calls = []) {
  const fetchImpl = async (url, options = {}) => {
    const parsed = new URL(String(url));
    const page = Number(parsed.searchParams.get("page") ?? "1");
    const perPage = Number(parsed.searchParams.get("per_page") ?? "30");
    calls.push({
      path: parsed.pathname,
      search: parsed.search,
      page,
      perPage,
      method: options.method,
      authorization: options.headers?.Authorization,
    });
    const json = payload => new Response(JSON.stringify(payload), {
      status: 200, headers: { "content-type": "application/json" },
    });
    if (parsed.pathname === `/repos/${REPO}/pulls`) {
      const list = data.pulls;
      return json(list.slice((page - 1) * perPage, page * perPage));
    }
    if (parsed.pathname === `/repos/${REPO}/commits`) {
      const list = data.commits;
      return json(list.slice((page - 1) * perPage, page * perPage));
    }
    if (parsed.pathname === `/repos/${REPO}/issues`) {
      const list = data.issues;
      return json(list.slice((page - 1) * perPage, page * perPage));
    }
    if (parsed.pathname === `/repos/${REPO}/actions/runs`) {
      const list = data.runs.slice((page - 1) * perPage, page * perPage);
      return json({ total_count: data.runs.length, workflow_runs: list });
    }
    if (parsed.pathname === `/repos/${REPO}/actions/runs/701`) return json(data.run701);
    const commentsMatch = new RegExp(`^/repos/${REPO}/issues/(\\d+)/comments$`).exec(parsed.pathname);
    if (commentsMatch) {
      const list = data.comments[Number(commentsMatch[1])] ?? [];
      return json(list.slice((page - 1) * perPage, page * perPage));
    }
    return new Response(JSON.stringify({ message: "Not Found" }), {
      status: 404, headers: { "content-type": "application/json" },
    });
  };
  return { fetchImpl, calls };
}

async function collectWith(perPage = 2) {
  const data = fixture();
  const { fetchImpl, calls } = fixtureFetch(data);
  const client = createGitHubClient({ repo: REPO, token: TOKEN, fetchImpl, perPage });
  const summary = await collectWorkflowMetrics({ client, repo: REPO, now: new Date(NOW), windows: [7, 30] });
  return { summary, calls, data };
}

test("paginated metadata produces deterministic rolling 7/30 day aggregates", async () => {
  const { summary, calls } = await collectWith(2);
  assert.equal(summary.schema, 1);
  assert.equal(summary.repo, REPO);
  assert.equal(summary.generatedAt, NOW);
  assert.deepEqual(Object.keys(summary.windows), ["7", "30"]);

  const w7 = summary.windows["7"];
  assert.equal(w7.days, 7);
  assert.equal(w7.mergedPrs, 2);
  assert.deepEqual(w7.ciAttempts, {
    targetPerMergedPr: 1,
    mergedPrs: 2,
    total: 1,
    duplicate: 1,
    failed: 0,
    perMergedPr: 0.5,
    maxPerMergedPr: 1,
    prsOverTarget: 0,
  });
  assert.deepEqual(w7.mergeToVerifiedLatency, {
    unit: "minutes",
    mergedPrs: 2,
    verifiedPairs: 1,
    unverifiedMergedPrs: 1,
    medianMinutes: 30,
    p90Minutes: 30,
  });
  assert.deepEqual(w7.hotfixes, { count: 1 });
  assert.deepEqual(w7.openIssueEvidence, {
    openIssues: 6,
    candidateCount: 5,
    candidateIssues: [201, 202, 204, 206, 207],
    confirmedZombieCount: 2,
    confirmedZombieIssues: [201, 204],
    confirmedZombieTarget: 0,
    partialVerificationCount: 1,
    partialVerificationIssues: [206],
    failedVerificationCount: 2,
    failedVerificationIssues: [202, 207],
    verifiedEvidenceLinks: 3,
    failedOrUnverifiedEvidenceLinks: 3,
  });
  assert.deepEqual(w7.attribution.prs, { Claude: 0, Codex: 0, Freebuff: 1, Unknown: 1 });
  assert.deepEqual(w7.attribution.commits, { Claude: 0, Codex: 0, Freebuff: 1, Unknown: 2 });
  assert.match(w7.attribution.note, /not token quotas/i);

  const w30 = summary.windows["30"];
  assert.equal(w30.days, 30);
  assert.equal(w30.mergedPrs, 4);
  assert.deepEqual(w30.ciAttempts, {
    targetPerMergedPr: 1,
    mergedPrs: 4,
    total: 4,
    duplicate: 3,
    failed: 1,
    perMergedPr: 1,
    maxPerMergedPr: 2,
    prsOverTarget: 1,
  });
  assert.deepEqual(w30.mergeToVerifiedLatency, {
    unit: "minutes",
    mergedPrs: 4,
    verifiedPairs: 3,
    unverifiedMergedPrs: 1,
    medianMinutes: 30,
    p90Minutes: 60,
  });
  assert.deepEqual(w30.hotfixes, { count: 2 });
  assert.deepEqual(w30.openIssueEvidence.candidateIssues, [201, 202, 204, 206, 207]);
  assert.deepEqual(w30.openIssueEvidence.confirmedZombieIssues, [201, 204]);
  assert.deepEqual(w30.openIssueEvidence.partialVerificationIssues, [206]);
  assert.deepEqual(w30.openIssueEvidence.failedVerificationIssues, [202, 207]);
  assert.deepEqual(w30.attribution.prs, { Claude: 1, Codex: 1, Freebuff: 1, Unknown: 1 });
  assert.deepEqual(w30.attribution.commits, { Claude: 1, Codex: 1, Freebuff: 2, Unknown: 2 });

  // Pagination actually crossed page boundaries for every list, plus the
  // direct run lookup for older issue evidence.
  for (const path of [
    `/repos/${REPO}/pulls`,
    `/repos/${REPO}/commits`,
    `/repos/${REPO}/issues`,
    `/repos/${REPO}/actions/runs`,
  ]) {
    const pages = calls.filter(call => call.path === path).map(call => call.page);
    assert.ok(pages.includes(2), `${path} should fetch page 2`);
  }
  assert.ok(calls.some(call => call.path === `/repos/${REPO}/issues/204/comments` && call.page === 2));
  assert.ok(calls.some(call => call.path === `/repos/${REPO}/actions/runs/701`));
  assert.ok(calls.some(call => call.path === `/repos/${REPO}/actions/runs/999`));
  assert.ok(calls.every(call => call.authorization === `Bearer ${TOKEN}`));
  assert.ok(calls.every(call => call.method === "GET"));

  // Compact aggregate only: no PR/issue text, comments, URLs or full history.
  const text = JSON.stringify(summary);
  assert.ok(!text.includes(TOKEN));
  for (const forbidden of [
    "Normal change", "Urgent fix", "Tracking issue", "first comment", "second comment",
    "https://github.com", "pull_requests", "workflow_runs", "Co-authored-by", "Co-Authored-By", "\"message\""
  ]) {
    assert.ok(!text.includes(forbidden), `summary must not contain ${forbidden}`);
  }
  assert.deepEqual(Object.keys(summary).sort(), ["generatedAt", "repo", "schema", "windows"]);
});

test("pagination page size does not change aggregate output", async () => {
  const small = await collectWith(1);
  const medium = await collectWith(2);
  const large = await collectWith(100);
  assert.deepEqual(small.summary, medium.summary);
  assert.deepEqual(medium.summary, large.summary);
  assert.ok(small.calls.filter(call => call.path === `/repos/${REPO}/pulls`).length > 2);
});

test("evidence extraction requires the exact done — verified marker and repository", () => {
  assert.deepEqual(
    extractVerifiedEvidenceIds("done — verified: https://github.com/o/r/actions/runs/12", REPO),
    ["12"],
  );
  assert.deepEqual(
    extractVerifiedEvidenceIds("DONE - verified: https://github.com/o/r/actions/runs/7\nmore\nVerified: https://github.com/o/r/actions/runs/8\ndone — verified: https://github.com/o/r/actions/runs/7", REPO),
    ["7"],
  );
  assert.deepEqual(
    extractVerifiedEvidenceIds("done — verified: https://github.com/other/repo/actions/runs/9", REPO),
    [],
  );
  assert.deepEqual(extractVerifiedEvidenceIds("verified: https://github.com/o/r/actions/runs/9", REPO), []);
});

test("identity attribution only recognizes verified GitHub/trailer evidence", () => {
  assert.equal(commitIdentity({ commit: { message: "x\n\nCo-authored-by: Freebuff <freebuff@freebuff.com>" } }), "Freebuff");
  assert.equal(commitIdentity({ commit: { message: "x\n\nCo-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>" } }), "Claude");
  assert.equal(commitIdentity({ commit: { message: "x\n\nCo-authored-by: Freebuff <freebuff@freebuff.com>\nCo-authored-by: Claude <noreply@anthropic.com>" } }), "Unknown");
  assert.equal(commitIdentity({ commit: { message: "x\n\nCo-authored-by: Freebuff <someone@example.com>" } }), "Unknown");
  assert.equal(commitIdentity({ commit: { message: "x" }, author: { login: "codex[bot]", type: "Bot" } }), "Codex");
  assert.equal(commitIdentity({ commit: { message: "x" }, author: { login: "claude[bot]", type: "User" } }), "Unknown");
  assert.equal(identityFromGitHub({ login: "claude[bot]", type: "Bot" }), "Claude");
  assert.equal(identityFromGitHub({ appId: 1236702 }), "Claude");
  assert.equal(identityFromGitHub({ appId: 1144995 }), "Codex");
  assert.equal(identityFromGitHub({ login: "Jayles1179", type: "User" }), "Unknown");
  assert.equal(isHotfixPull({ title: "normal" }), false);
  assert.equal(isHotfixPull({ title: "fix", head: { ref: "hotfix/now" } }), true);
  assert.equal(isHotfixPull({ title: "fix", labels: [{ name: "P0" }] }), true);
  assert.equal(isHotfixPull({ title: "[P0] urgent" }), true);
});

test("argument parsing and CLI fail cleanly without leaking tokens", async () => {
  assert.deepEqual(parseArgs([]), { repo: null, now: null, help: false });
  assert.equal(parseArgs(["--repo", REPO, "--now", NOW]).repo, REPO);
  assert.equal(parseArgs(["--help"]).help, true);
  assert.throws(() => parseArgs(["--repo", "bad"]), /Invalid repository/);
  assert.throws(() => parseArgs(["--now", "not-a-date"]), /Invalid --now/);
  assert.throws(() => parseArgs(["--bogus"]), /Unknown argument/);
  assert.match(USAGE, /never printed or stored/);

  const { fetchImpl } = fixtureFetch(fixture());
  const chunks = [];
  const code = await main(["--repo", REPO, "--now", NOW], {
    env: { GITHUB_TOKEN: TOKEN },
    fetchImpl,
    stdout: { write: chunk => { chunks.push(String(chunk)); } },
  });
  assert.equal(code, 0);
  const parsed = JSON.parse(chunks.join(""));
  assert.equal(parsed.windows["7"].ciAttempts.prsOverTarget, 0);
  assert.equal(parsed.windows["30"].openIssueEvidence.confirmedZombieCount, 2);
  assert.equal(parsed.windows["30"].openIssueEvidence.partialVerificationCount, 1);
  assert.ok(!chunks.join("").includes(TOKEN));

  const helpChunks = [];
  assert.equal(await main(["--help"], { stdout: { write: chunk => { helpChunks.push(String(chunk)); } } }), 0);
  assert.match(helpChunks.join(""), /Usage: node scripts\/workflow-metrics\.mjs/);

  const failingFetch = async () => new Response(JSON.stringify({ message: "boom" }), { status: 500 });
  const failingClient = createGitHubClient({ repo: REPO, token: TOKEN, fetchImpl: failingFetch, perPage: 2 });
  await assert.rejects(
    () => collectWorkflowMetrics({ client: failingClient, repo: REPO, now: new Date(NOW) }),
    error => {
      assert.match(error.message, /GitHub API 500/);
      assert.ok(!error.message.includes(TOKEN));
      return true;
    },
  );
});

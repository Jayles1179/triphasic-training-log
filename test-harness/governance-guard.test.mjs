import test from "node:test";
import assert from "node:assert/strict";
import {
  evaluatePolicy,
  isGovernancePath,
  parseRefs,
  hasForbiddenCloser,
  hasMarkerLine,
  issueFromApi,
  evaluateAuditVerdict,
  verifyMainAudit,
  runPostCheck,
  GOVERNANCE_MARKER,
  P0_MARKER,
  LOCK_PATH,
} from "../ops/governance-guard.mjs";

const OWNER = "Jayles1179";

function issue(number, body, author = OWNER, state = "open") {
  return { number, author, body, state };
}

function policy(overrides = {}) {
  return evaluatePolicy({
    owner: OWNER,
    pr: { headRef: "ops/issue-174-governance-cutover", body: "Refs #174", labels: [], ...(overrides.pr || {}) },
    files: overrides.files || [LOCK_PATH, "CLAUDE.md", "QUEUE.md"],
    referencedIssues: overrides.referencedIssues || [issue(174, `${GOVERNANCE_MARKER}`)],
    baseLock: overrides.baseLock === undefined ? null : overrides.baseLock,
  });
}

const openLock = {
  schema: 1,
  freeze: { active: true, feature_branch_prefixes: ["feat/", "feature/"] },
  batch: { state: "open", issue: null, branch: null, allowed_paths: [] },
};

const lockedLock = {
  schema: 1,
  freeze: { active: true, feature_branch_prefixes: ["feat/", "feature/"] },
  batch: {
    state: "locked",
    issue: 175,
    branch: "ui/consolidated-polish",
    builder: "Freebuff",
    auditor: "Independent reviewer",
    allowed_paths: ["production-source/web/", "test-harness/"],
  },
};

test("path helpers and marker parsing are strict", () => {
  assert.equal(isGovernancePath("CLAUDE.md"), true);
  assert.equal(isGovernancePath("QUEUE.md"), true);
  assert.equal(isGovernancePath(".github/workflows/governance-guard.yml"), true);
  assert.equal(isGovernancePath("docs/handoffs/HANDOFF.md"), true);
  assert.equal(isGovernancePath("docs/governance/batch-lock.json"), true);
  assert.equal(isGovernancePath("production-source/web/style.css"), false);
  assert.deepEqual(parseRefs("Refs #174 and Refs: #175, refs #174"), [174, 175]);
  assert.equal(hasForbiddenCloser("Refs #174\nCloses #174"), true);
  assert.equal(hasForbiddenCloser("Refs #174"), false);
  assert.equal(hasMarkerLine("text\nP0-AUTHORIZED\nmore", P0_MARKER), true);
  assert.equal(hasMarkerLine("P0-AUTHORIZED in a sentence", P0_MARKER), false);
});

test("initial bootstrap is allowed only for the governance PR that adds the lock", () => {
  const allowed = policy({ baseLock: null });
  assert.equal(allowed.ok, true, allowed.reasons.join("; "));
  assert.equal(allowed.details.bootstrap, true);
});

test("initial bootstrap is blocked without owner issue marker", () => {
  const missing = policy({ baseLock: null, referencedIssues: [issue(174, "no marker")] });
  assert.equal(missing.ok, false);
  assert.match(missing.reasons.join(" "), /GOVERNANCE-AUTHORIZED/);

  const nonOwner = policy({ baseLock: null, referencedIssues: [issue(174, GOVERNANCE_MARKER, "someone-else")] });
  assert.equal(nonOwner.ok, false);
});

test("initial bootstrap is blocked when it touches non-governance paths or does not add the lock", () => {
  const production = policy({
    baseLock: null,
    files: [LOCK_PATH, "production-source/web/style.css"],
  });
  assert.equal(production.ok, false);
  assert.match(production.reasons.join(" "), /governance paths only/);

  const noLock = policy({ baseLock: null, files: ["CLAUDE.md"] });
  assert.equal(noLock.ok, false);
  assert.match(noLock.reasons.join(" "), /bootstrap/);
});

test("permitted active-batch change passes when branch, issue and allowed paths match the base lock", () => {
  const result = policy({
    baseLock: lockedLock,
    pr: { headRef: "ui/consolidated-polish", body: "Refs #175" },
    files: ["production-source/web/style.css", "test-harness/end-workout-flow.check.mjs"],
    referencedIssues: [issue(175, "UI polish batch")],
  });
  assert.equal(result.ok, true, result.reasons.join("; "));
});

test("prohibited change outside the active batch is blocked", () => {
  const result = policy({
    baseLock: lockedLock,
    pr: { headRef: "ui/consolidated-polish", body: "Refs #175" },
    files: ["production-source/worker/index.mjs"],
    referencedIssues: [issue(175, "UI polish batch")],
  });
  assert.equal(result.ok, false);
  assert.match(result.reasons.join(" "), /Batch lock is held/);
});

test("prohibited branch mismatch is blocked while the base lock is held", () => {
  const result = policy({
    baseLock: lockedLock,
    pr: { headRef: "cga/other-work", body: "Refs #175" },
    files: ["production-source/web/style.css"],
    referencedIssues: [issue(175, "UI polish batch")],
  });
  assert.equal(result.ok, false);
});

test("a PR cannot change its own lock on the base branch", () => {
  const result = policy({
    baseLock: lockedLock,
    pr: { headRef: "cga/override", body: "Refs #175" },
    files: [LOCK_PATH, "production-source/worker/index.mjs"],
    referencedIssues: [issue(175, `${GOVERNANCE_MARKER}`)],
  });
  assert.equal(result.ok, false, "base lock stays locked even when the PR edits the lock file");
});

test("freeze blocks a net-new feature branch without P0 authorization", () => {
  const result = policy({
    baseLock: openLock,
    pr: { headRef: "feat/new-program", body: "Refs #176" },
    files: ["production-source/web/program-new.js"],
    referencedIssues: [issue(176, "new feature")],
  });
  assert.equal(result.ok, false);
  assert.match(result.reasons.join(" "), /Feature freeze is active/);
});

test("freeze permits non-feature polish work on an existing path", () => {
  const result = policy({
    baseLock: openLock,
    pr: { headRef: "ui/polish", body: "Refs #177" },
    files: ["production-source/web/style.css"],
    referencedIssues: [issue(177, "contrast polish")],
  });
  assert.equal(result.ok, true, result.reasons.join("; "));
});

test("P0 exception works only from an owner-authored issue line", () => {
  const allowed = policy({
    baseLock: lockedLock,
    pr: { headRef: "feat/issue-178-p0-hotfix", body: "Refs #178" },
    files: ["production-source/worker/index.mjs"],
    referencedIssues: [issue(178, `${P0_MARKER}`)],
  });
  assert.equal(allowed.ok, true, allowed.reasons.join("; "));

  const prBodyOnly = policy({
    baseLock: lockedLock,
    pr: { headRef: "feat/issue-178-p0-hotfix", body: `Refs #178\n${P0_MARKER}` },
    files: ["production-source/worker/index.mjs"],
    referencedIssues: [issue(178, "no owner marker")],
  });
  assert.equal(prBodyOnly.ok, false, "a marker in the PR body must not authorize itself");

  const nonOwnerIssue = policy({
    baseLock: lockedLock,
    pr: { headRef: "feat/issue-178-p0-hotfix", body: "Refs #178" },
    files: ["production-source/worker/index.mjs"],
    referencedIssues: [issue(178, P0_MARKER, "contributor")],
  });
  assert.equal(nonOwnerIssue.ok, false);
});

test("governance-only changes need an owner marker and may proceed during a batch lock", () => {
  const allowed = policy({
    baseLock: lockedLock,
    pr: { headRef: "ops/issue-174-governance-update", body: "Refs #174" },
    files: ["CLAUDE.md", "QUEUE.md"],
    referencedIssues: [issue(174, GOVERNANCE_MARKER)],
  });
  assert.equal(allowed.ok, true, allowed.reasons.join("; "));

  const unauthorized = policy({
    baseLock: lockedLock,
    pr: { headRef: "ops/issue-174-governance-update", body: "Refs #174" },
    files: ["CLAUDE.md"],
    referencedIssues: [issue(174, "no governance marker")],
  });
  assert.equal(unauthorized.ok, false);
});

test("missing Refs or a closing keyword is blocked", () => {
  const noRefs = policy({ baseLock: openLock, pr: { headRef: "ops/docs", body: "update" }, files: ["README.md"], referencedIssues: [] });
  assert.equal(noRefs.ok, false);
  assert.match(noRefs.reasons.join(" "), /Refs #/);

  const closer = policy({ baseLock: openLock, pr: { headRef: "ops/docs", body: "Refs #174\nCloses #174" }, files: ["README.md"], referencedIssues: [issue(174, "task")] });
  assert.equal(closer.ok, false);
  assert.match(closer.reasons.join(" "), /Closes\/Fixes\/Resolves/);
});

test("invalid base lock fails closed", () => {
  const result = policy({ baseLock: { schema: 1, freeze: {}, batch: { state: "weird" } } });
  assert.equal(result.ok, false);
  assert.match(result.reasons.join(" "), /invalid/);
});

test("malformed freeze or locked batch metadata fails closed", () => {
  const malformedFreeze = policy({
    baseLock: { schema: 1, freeze: {}, batch: { state: "open", issue: null, branch: null, allowed_paths: [] } },
    files: ["production-source/web/style.css"],
    referencedIssues: [issue(177, "contrast polish")],
  });
  assert.equal(malformedFreeze.ok, false);
  assert.match(malformedFreeze.reasons.join(" "), /invalid/);

  for (const batch of [
    { ...lockedLock.batch, builder: "" },
    { ...lockedLock.batch, auditor: "   " },
    { ...lockedLock.batch, auditor: "Freebuff" },
  ]) {
    const result = policy({
      baseLock: { ...lockedLock, batch },
      pr: { headRef: "ui/consolidated-polish", body: "Refs #175" },
      files: ["production-source/web/style.css"],
      referencedIssues: [issue(175, "UI polish batch")],
    });
    assert.equal(result.ok, false, "malformed batch metadata must fail closed");
    assert.match(result.reasons.join(" "), /invalid/);
  }
});

test("a pull request cannot authorize itself as an issue marker", () => {
  const apiPull = issueFromApi({
    number: 177,
    user: { login: OWNER },
    body: GOVERNANCE_MARKER,
    pull_request: { url: "https://api.github.com/repos/Jayles1179/triphasic-training-log/pulls/177" },
  });
  assert.equal(apiPull, null, "issueFromApi must reject pull request objects");

  const apiIssue = issueFromApi({ number: 174, user: { login: OWNER }, body: GOVERNANCE_MARKER });
  assert.equal(apiIssue.author, OWNER);
  assert.equal(apiIssue.pullRequest, false);

  const result = policy({
    baseLock: lockedLock,
    pr: { headRef: "ops/issue-174-governance-update", body: "Refs #177" },
    files: ["CLAUDE.md"],
    referencedIssues: [{ number: 177, author: OWNER, body: GOVERNANCE_MARKER, pullRequest: true }],
  });
  assert.equal(result.ok, false);
  assert.match(result.reasons.join(" "), /GOVERNANCE-AUTHORIZED/);
});

test("empty changed-file list fails closed", () => {
  const result = policy({
    baseLock: openLock,
    pr: { headRef: "ui/polish", body: "Refs #177" },
    files: [],
    referencedIssues: [issue(177, "contrast polish")],
  });
  assert.equal(result.ok, false);
  assert.match(result.reasons.join(" "), /no changed files/);
});

const baseLockReadme = {
  schema: 1,
  freeze: { active: false, feature_branch_prefixes: ["feat/", "feature/"] },
  batch: {
    state: "locked",
    issue: 174,
    branch: "ops/issue-174-authorized-batch",
    builder: "Freebuff",
    auditor: "Independent reviewer",
    allowed_paths: ["ops/governance-", "test-harness/governance-", "docs/governance/"],
  },
};

test("locked batch with freeze lifted and distinct builder/auditor permits only allowed paths", () => {
  const allowed = policy({
    baseLock: baseLockReadme,
    pr: { headRef: "ops/issue-174-authorized-batch", body: "Refs #174" },
    files: ["ops/governance-agent-budget.mjs", "docs/governance/AGENT_BUDGET.md"],
    referencedIssues: [issue(174, GOVERNANCE_MARKER)],
  });
  assert.equal(allowed.ok, true, allowed.reasons.join("; "));

  const outside = policy({
    baseLock: baseLockReadme,
    pr: { headRef: "ops/issue-174-authorized-batch", body: "Refs #174" },
    files: ["production-source/web/app.js"],
    referencedIssues: [issue(174, GOVERNANCE_MARKER)],
  });
  assert.equal(outside.ok, false);
});


test("authorization markers need an open issue named by the branch", () => {
  const edit = (headRef, state) => policy({
    baseLock: openLock,
    pr: { headRef, body: "Refs #174" },
    files: ["ops/governance-guard.mjs"],
    referencedIssues: [issue(174, GOVERNANCE_MARKER, OWNER, state)],
  }).ok;
  assert.equal(edit("ops/issue-174-fix", "open"), true);
  assert.equal(edit("ops/issue-174-fix", "closed"), false);
  assert.equal(edit("ops/other-work", "open"), false);
  assert.equal(edit("ops/issue-1740-fix", "open"), false);
});

test("renamed-from governance paths, missing Refs and repository-qualified closers are blocked", () => {
  const renamed = policy({
    baseLock: openLock,
    pr: { headRef: "ui/issue-174-rename", body: "Refs #174" },
    files: ["ops/old.mjs", "ops/governance-guard.mjs"],
    referencedIssues: [issue(174, "plain")],
  });
  assert.equal(renamed.ok, false);
  assert.match(renamed.reasons.join(" "), /GOVERNANCE-AUTHORIZED/);

  const missingRef = policy({
    baseLock: openLock,
    files: ["production-source/web/style.css"],
    pr: { headRef: "ui/issue-174-x", body: "Refs #99999" },
    referencedIssues: [],
  });
  assert.equal(missingRef.ok, false);
  assert.match(missingRef.reasons.join(" "), /must exist/);

  assert.equal(hasForbiddenCloser("Closes Jayles1179/triphasic-training-log#5"), true);
  assert.equal(hasForbiddenCloser("Fixes https://github.com/Jayles1179/triphasic-training-log/issues/5"), true);
});

const HEAD = "a".repeat(40);
const OTHER_HEAD = "b".repeat(40);
const verdict = (v, sha = HEAD, auditor = "Claude", builder = "Freebuff") =>
  `AUDIT-VERDICT: ${v} ${sha} auditor=${auditor} builder=${builder}`;
const comment = (body, login = OWNER, created = "2026-12-22T10:00:00Z", updated = created) => ({
  user: { login },
  body,
  created_at: created,
  updated_at: updated,
});

test("audit verdict requires the newest owner PASS for the exact head", () => {
  const ok = evaluateAuditVerdict({ comments: [comment(verdict("PASS"))], owner: OWNER, headSha: HEAD });
  assert.equal(ok.ok, true, ok.reason);

  const noVerdict = evaluateAuditVerdict({ comments: [], owner: OWNER, headSha: HEAD });
  assert.equal(noVerdict.ok, false);
  assert.match(noVerdict.reason, /No audit verdict/);

  const fail = evaluateAuditVerdict({ comments: [comment(verdict("FAIL"))], owner: OWNER, headSha: HEAD });
  assert.equal(fail.ok, false);

  const failAfterPass = evaluateAuditVerdict({
    comments: [
      comment(verdict("PASS"), OWNER, "2026-12-22T10:00:00Z"),
      comment(verdict("FAIL"), OWNER, "2026-12-22T10:01:00Z"),
    ],
    owner: OWNER,
    headSha: HEAD,
  });
  assert.equal(failAfterPass.ok, false);

  const passAfterFail = evaluateAuditVerdict({
    comments: [
      comment(verdict("FAIL"), OWNER, "2026-12-22T10:00:00Z"),
      comment(verdict("PASS"), OWNER, "2026-12-22T10:01:00Z"),
    ],
    owner: OWNER,
    headSha: HEAD,
  });
  assert.equal(passAfterFail.ok, true, passAfterFail.reason);

  for (const bad of [
    [comment(verdict("PASS", OTHER_HEAD))],
    [comment(verdict("PASS"), "stranger")],
    [comment(verdict("PASS", HEAD, "Freebuff", "freebuff"))],
    [comment(verdict("PASS"), OWNER, "2026-12-22T10:00:00Z", "2026-12-22T11:00:00Z")],
    [comment(`I would write ${verdict("PASS")} later`)],
  ]) {
    assert.equal(evaluateAuditVerdict({ comments: bad, owner: OWNER, headSha: HEAD }).ok, false);
  }
});

test("FAIL counts even when auditor and builder names are the same", () => {
  const comments = [
    comment(verdict("PASS"), OWNER, "2026-12-22T10:00:00Z"),
    comment(verdict("FAIL", HEAD, "Freebuff", "freebuff"), OWNER, "2026-12-22T10:01:00Z"),
  ];
  assert.equal(evaluateAuditVerdict({ comments, owner: OWNER, headSha: HEAD }).ok, false);
});

function deployMock(t, { lastGood, commits, pulls, comments }) {
  t.mock.method(globalThis, "fetch", async (url) => {
    const path = url.replace("https://api.github.com/repos/o/r", "").split("?")[0];
    if (path === "/actions/workflows/deploy.yml/runs") {
      return Response.json(lastGood === null ? [] : { workflow_runs: [{ head_sha: lastGood, conclusion: "success" }] });
    }
    let match = path.match(/^\/commits\/([0-9a-f]{40})\/pulls$/);
    if (match) return Response.json(pulls[match[1]] || []);
    match = path.match(/^\/commits\/([0-9a-f]{40})$/);
    if (match) {
      const parent = commits[match[1]];
      return Response.json(parent === undefined ? [] : { sha: match[1], parents: parent ? [{ sha: parent }] : [] });
    }
    match = path.match(/^\/issues\/(\d+)\/comments$/);
    if (match) return Response.json(comments[match[1]] || []);
    return Response.json({}, 404);
  });
}

test("deploy gate requires every first-parent commit since the last good deploy to have PASS", async (t) => {
  const GOOD = "0".repeat(40);
  const BAD_MAIN = "1".repeat(40);
  const AFTER_MAIN = "2".repeat(40);
  const CLEAN_MAIN = "3".repeat(40);
  const PASS_HEAD = "b".repeat(40);
  const FAIL_HEAD = "c".repeat(40);
  const basePulls = {
    [BAD_MAIN]: [{ number: 1, state: "closed", merged_at: "x", base: { ref: "main" }, head: { sha: FAIL_HEAD } }],
    [AFTER_MAIN]: [{ number: 2, state: "closed", merged_at: "x", base: { ref: "main" }, head: { sha: PASS_HEAD } }],
    [CLEAN_MAIN]: [{ number: 3, state: "closed", merged_at: "x", base: { ref: "main" }, head: { sha: PASS_HEAD } }],
  };
  const baseComments = {
    1: [comment(`AUDIT-VERDICT: FAIL ${FAIL_HEAD} auditor=Claude builder=Freebuff`, "o")],
    2: [comment(`AUDIT-VERDICT: PASS ${PASS_HEAD} auditor=Claude builder=Freebuff`, "o")],
    3: [comment(`AUDIT-VERDICT: PASS ${PASS_HEAD} auditor=Claude builder=Freebuff`, "o")],
  };
  deployMock(t, {
    lastGood: GOOD,
    commits: { [BAD_MAIN]: GOOD, [AFTER_MAIN]: BAD_MAIN, [CLEAN_MAIN]: GOOD },
    pulls: basePulls,
    comments: baseComments,
  });
  try {
    assert.equal((await verifyMainAudit({ token: "t", repo: "o/r", sha: BAD_MAIN })).ok, false);
    assert.equal((await verifyMainAudit({ token: "t", repo: "o/r", sha: AFTER_MAIN })).ok, false, "a PASS on the newest PR cannot ship an earlier FAIL commit");
    assert.equal((await verifyMainAudit({ token: "t", repo: "o/r", sha: CLEAN_MAIN })).ok, true);
  } finally {
    t.mock.restoreAll();
  }
});

test("deploy gate accepts recovery PASS naming the exact main commit and refuses unreadable history", async (t) => {
  const GOOD = "0".repeat(40);
  const BAD_MAIN = "1".repeat(40);
  const AFTER_MAIN = "2".repeat(40);
  const PASS_HEAD = "b".repeat(40);
  const FAIL_HEAD = "c".repeat(40);
  const pulls = {
    [BAD_MAIN]: [{ number: 1, state: "closed", merged_at: "x", base: { ref: "main" }, head: { sha: FAIL_HEAD } }],
    [AFTER_MAIN]: [{ number: 2, state: "closed", merged_at: "x", base: { ref: "main" }, head: { sha: PASS_HEAD } }],
  };
  deployMock(t, {
    lastGood: GOOD,
    commits: { [BAD_MAIN]: GOOD, [AFTER_MAIN]: BAD_MAIN },
    pulls,
    comments: {
      1: [comment(`AUDIT-VERDICT: FAIL ${FAIL_HEAD} auditor=Claude builder=Freebuff`, "o")],
      2: [comment(`AUDIT-VERDICT: PASS ${AFTER_MAIN} auditor=Claude builder=Freebuff`, "o")],
    },
  });
  try {
    const recovery = await verifyMainAudit({ token: "t", repo: "o/r", sha: AFTER_MAIN });
    assert.equal(recovery.ok, true, recovery.reasons.join("; "));
    assert.ok(recovery.recovery, "the exact main-commit PASS is recorded as recovery");
  } finally {
    t.mock.restoreAll();
  }

  deployMock(t, { lastGood: null, commits: {}, pulls, comments: {} });
  try {
    assert.equal((await verifyMainAudit({ token: "t", repo: "o/r", sha: AFTER_MAIN })).ok, false);
  } finally {
    t.mock.restoreAll();
  }

  deployMock(t, { lastGood: GOOD, commits: {}, pulls, comments: {} });
  try {
    assert.equal((await verifyMainAudit({ token: "t", repo: "o/r", sha: AFTER_MAIN })).ok, false);
  } finally {
    t.mock.restoreAll();
  }
});

test("a slow PASS run cannot overwrite a newer FAIL status", async (t) => {
  const A = "a".repeat(40);
  const pr = { number: 1, state: "open", body: "Refs #5", labels: [], changed_files: 1, head: { ref: "x", sha: A }, base: { ref: "main" } };
  const comments = [comment(`AUDIT-VERDICT: PASS ${A} auditor=Claude builder=Freebuff`, "o")];
  const statuses = [];
  let hold = null;
  let release = () => {};
  t.mock.method(globalThis, "fetch", async (url, options = {}) => {
    const path = new URL(url).pathname.replace("/repos/o/r", "");
    if (path.startsWith("/statuses/")) {
      const state = JSON.parse(options.body).state;
      if (hold && state === "success") {
        const pending = hold;
        hold = null;
        await pending;
      }
      statuses.push(state);
      return Response.json({});
    }
    if (path === "/pulls") return Response.json([pr]);
    if (path === "/pulls/1") return Response.json(pr);
    if (path.endsWith("/files")) return Response.json([{ filename: "a.js" }]);
    if (path.startsWith("/issues/1/comments")) return Response.json([...comments]);
    if (path === "/issues/5") return Response.json({ number: 5, user: { login: "o" }, body: "x", state: "open" });
    return Response.json({
      type: "file",
      content: Buffer.from(JSON.stringify({ schema: 1, freeze: { active: true }, batch: { state: "open" } })).toString("base64"),
    });
  });
  try {
    hold = new Promise((resolve) => { release = resolve; });
    const slow = runPostCheck({ token: "t", repo: "o/r", headSha: A });
    for (let i = 0; i < 100 && hold; i += 1) await new Promise((resolve) => setTimeout(resolve, 5));
    assert.equal(hold, null, "the PASS status post should be paused");
    comments.push(comment(`AUDIT-VERDICT: FAIL ${A} auditor=Claude builder=Freebuff`, "o", "2026-12-22T10:05:00Z"));
    await runPostCheck({ token: "t", repo: "o/r", headSha: A });
    release();
    await slow;
    assert.equal(statuses[statuses.length - 1], "failure");
    assert.ok(statuses.includes("success"), "the slow run did post its stale success first");
  } finally {
    release();
    t.mock.restoreAll();
  }
});

test("deploy gate deals with PASS, FAIL and no verdict for a single merged PR", async (t) => {
  const GOOD = "0".repeat(40);
  const MAIN = "4".repeat(40);
  const PR_HEAD = "b".repeat(40);
  const pulls = { [MAIN]: [{ number: 7, state: "closed", merged_at: "x", base: { ref: "main" }, head: { sha: PR_HEAD } }] };
  for (const [label, commentBody, expected] of [
    ["PASS", `AUDIT-VERDICT: PASS ${PR_HEAD} auditor=Claude builder=Freebuff`, true],
    ["FAIL", `AUDIT-VERDICT: FAIL ${PR_HEAD} auditor=Claude builder=Freebuff`, false],
    ["no verdict", "", false],
  ]) {
    const comments = commentBody ? { 7: [comment(commentBody, "o")] } : {};
    deployMock(t, { lastGood: GOOD, commits: { [MAIN]: GOOD }, pulls, comments });
    try {
      const result = await verifyMainAudit({ token: "t", repo: "o/r", sha: MAIN });
      assert.equal(result.ok, expected, `${label}: ${result.reasons.join("; ")}`);
    } finally {
      t.mock.restoreAll();
    }
  }
});

test("workflow guard uses workflow_run and issue_comment, posts commit statuses, and deploy fails closed", async () => {
  const { readFile } = await import("node:fs/promises");
  const guard = await readFile(new URL("../.github/workflows/governance-guard.yml", import.meta.url), "utf8");
  assert.match(guard, /workflow_run:/);
  assert.match(guard, /issue_comment:/);
  assert.match(guard, /types: \[created, edited, deleted\]/);
  assert.match(guard, /statuses: write/);
  assert.match(guard, /node ops\/governance-guard\.mjs --post-check/);
  assert.doesNotMatch(guard, /pull_requests\[0\]/);
  assert.doesNotMatch(guard, /checks: write/);
  assert.match(guard, /group: governance-guard-\$\{\{ github\.event_name \}\}-/);
  const deploy = await readFile(new URL("../.github/workflows/deploy.yml", import.meta.url), "utf8");
  assert.match(deploy, /node ops\/governance-guard\.mjs --verify-main/);
  const autoMerge = await readFile(new URL("../.github/workflows/auto-merge-bot-prs.yml", import.meta.url), "utf8");
  assert.match(autoMerge, /\.previous_filename/);
});

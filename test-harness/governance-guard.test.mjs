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
  appStamp,
  parseAuditFailStatuses,
  auditFailRecordsFromComments,
  auditFailRecordsFromEvent,
  verifyMainAudit,
  runPostCheck,
  GOVERNANCE_MARKER,
  P0_MARKER,
  LOCK_PATH,
  CLAUDE_APP_ID,
  CODEX_APP_ID,
  AUDIT_FAIL_CONTEXT,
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
const appObject = (id) => (id === null ? null : { id, slug: id === CLAUDE_APP_ID ? "claude" : id === CODEX_APP_ID ? "chatgpt-codex-connector" : `app-${id}` });
const comment = (body, login = OWNER, created = "2026-12-22T10:00:00Z", updated = created, appId = CLAUDE_APP_ID) => ({
  user: { login },
  body,
  created_at: created,
  updated_at: updated,
  performed_via_github_app: appObject(appId),
});
const T0 = "2026-12-22T10:00:00Z";
const T1 = "2026-12-22T10:05:00Z";
const T2 = "2026-12-22T10:10:00Z";
const PR_NOT_CLAUDE = { known: true, id: null };
const PR_CLAUDE = { known: true, id: CLAUDE_APP_ID };

test("audit verdict requires an independent owner PASS without unresolved FAIL for the exact head", () => {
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
  assert.equal(passAfterFail.ok, false, passAfterFail.reason);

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

test("app stamps are required for PASS and Freebuff cannot impersonate Claude", () => {
  assert.equal(appStamp({}).known, false, "missing app data must not read as no app");
  assert.deepEqual(appStamp({ performed_via_github_app: null }), { known: true, id: null });
  assert.deepEqual(appStamp({ performed_via_github_app: { id: CLAUDE_APP_ID } }), { known: true, id: CLAUDE_APP_ID });
  assert.equal(appStamp({ performed_via_github_app: { id: "1236702" } }).known, false);

  const valid = evaluateAuditVerdict({
    comments: [comment(verdict("PASS"))],
    owner: OWNER,
    headSha: HEAD,
    prApp: PR_NOT_CLAUDE,
  });
  assert.equal(valid.ok, true, valid.reason);

  const impersonation = evaluateAuditVerdict({
    comments: [comment(verdict("PASS", HEAD, "Claude", "Freebuff"), OWNER, T0, T0, null)],
    owner: OWNER,
    headSha: HEAD,
    prApp: PR_NOT_CLAUDE,
  });
  assert.equal(impersonation.ok, false, "a comment posted through Freebuff cannot claim auditor=Claude");

  const rawNoStamp = { user: { login: OWNER }, body: verdict("PASS"), created_at: T0, updated_at: T0 };
  const missing = evaluateAuditVerdict({ comments: [rawNoStamp], owner: OWNER, headSha: HEAD, prApp: PR_NOT_CLAUDE });
  assert.equal(missing.ok, false);
  assert.match(missing.reason, /App identity/);

  const malformed = evaluateAuditVerdict({
    comments: [{ ...rawNoStamp, performed_via_github_app: { id: "1236702" } }],
    owner: OWNER,
    headSha: HEAD,
    prApp: PR_NOT_CLAUDE,
  });
  assert.equal(malformed.ok, false);

  const unknownApp = evaluateAuditVerdict({
    comments: [{ ...rawNoStamp, performed_via_github_app: { id: 999999 } }],
    owner: OWNER,
    headSha: HEAD,
    prApp: PR_NOT_CLAUDE,
  });
  assert.equal(unknownApp.ok, false);

  const missingPrApp = evaluateAuditVerdict({
    comments: [comment(verdict("PASS"))],
    owner: OWNER,
    headSha: HEAD,
    prApp: appStamp({}),
  });
  assert.equal(missingPrApp.ok, false);
  assert.match(missingPrApp.reason, /PR app identity/);
});

test("Claude-opened PR PASS needs a non-Claude stamp and a Claude-app BUILD-CONFIRM on the exact head", () => {
  const confirm = (sha = HEAD, appId = CLAUDE_APP_ID, login = OWNER) => comment(`BUILD-CONFIRM: ${sha}`, login, T0, T0, appId);
  const freebuffPass = comment(verdict("PASS", HEAD, "Freebuff", "Claude"), OWNER, T1, T1, null);
  const audit = (comments, headSha = HEAD) => evaluateAuditVerdict({ comments, owner: OWNER, headSha, prApp: PR_CLAUDE });

  const noConfirm = audit([freebuffPass]);
  assert.equal(noConfirm.ok, false);
  assert.match(noConfirm.reason, /BUILD-CONFIRM/);

  assert.equal(audit([confirm(HEAD, null), freebuffPass]).ok, false, "Freebuff cannot post the owner's Claude-app BUILD-CONFIRM");
  assert.equal(audit([confirm(HEAD, CLAUDE_APP_ID, "stranger"), freebuffPass]).ok, false, "BUILD-CONFIRM must come from the owner account");
  assert.equal(audit([confirm(OTHER_HEAD), freebuffPass]).ok, false, "BUILD-CONFIRM must name the exact head");
  assert.equal(audit([comment(`BUILD-CONFIRM: ${HEAD} please`, OWNER, T0, T0, CLAUDE_APP_ID), freebuffPass]).ok, false, "BUILD-CONFIRM must be its own exact line");

  const valid = audit([confirm(), freebuffPass]);
  assert.equal(valid.ok, true, valid.reason);

  const claudeOwnPass = comment(verdict("PASS", HEAD, "Claude", "Freebuff"), OWNER, T1, T1, CLAUDE_APP_ID);
  const own = audit([confirm(), claudeOwnPass]);
  assert.equal(own.ok, false, "Claude cannot pass a PR it opened through the Claude app");
  assert.match(own.reason, /No audit verdict/);

  const pushedAfterConfirm = audit([confirm(HEAD), comment(verdict("PASS", OTHER_HEAD, "Freebuff", "Claude"), OWNER, T1, T1, null)], OTHER_HEAD);
  assert.equal(pushedAfterConfirm.ok, false, "a commit pushed after BUILD-CONFIRM needs its own BUILD-CONFIRM and PASS");
  assert.match(pushedAfterConfirm.reason, /BUILD-CONFIRM/);

  const editedIntoConfirm = audit([comment(`BUILD-CONFIRM: ${HEAD}`, OWNER, T0, T1, CLAUDE_APP_ID), freebuffPass]);
  assert.equal(editedIntoConfirm.ok, false, "a Claude comment edited into a BUILD-CONFIRM does not count");
  assert.match(editedIntoConfirm.reason, /BUILD-CONFIRM/);
  const undatedConfirm = { user: { login: OWNER }, body: `BUILD-CONFIRM: ${HEAD}`, created_at: T0, performed_via_github_app: appObject(CLAUDE_APP_ID) };
  assert.equal(audit([undatedConfirm, freebuffPass]).ok, false, "a BUILD-CONFIRM without updated_at does not count");
  const noDatesConfirm = { user: { login: OWNER }, body: `BUILD-CONFIRM: ${HEAD}`, performed_via_github_app: appObject(CLAUDE_APP_ID) };
  assert.equal(audit([noDatesConfirm, freebuffPass]).ok, false, "a BUILD-CONFIRM without dates does not count");
});

test("typed auditor name must agree with the app stamp", () => {
  const confirm = comment(`BUILD-CONFIRM: ${HEAD}`, OWNER, T0, T0, CLAUDE_APP_ID);
  const audit = (prApp, comments) => evaluateAuditVerdict({ comments, owner: OWNER, headSha: HEAD, prApp });

  assert.equal(audit(PR_NOT_CLAUDE, [comment(verdict("PASS", HEAD, "Freebuff", "Claude"), OWNER, T1, T1, CLAUDE_APP_ID)]).ok, false, "Claude app with typed auditor=Freebuff must not count");
  assert.equal(audit(PR_NOT_CLAUDE, [comment(verdict("PASS", HEAD, "claude", "Freebuff"), OWNER, T1, T1, CLAUDE_APP_ID)]).ok, true, "names compare case-insensitively");
  assert.equal(audit(PR_NOT_CLAUDE, [comment(verdict("PASS", HEAD, "Freebuff", "Claude"), OWNER, T1, T1, null)]).ok, false, "a non-Claude PR PASS must come through Claude");
  assert.equal(audit(PR_NOT_CLAUDE, [comment(verdict("PASS", HEAD, "Codex", "Freebuff"), OWNER, T1, T1, CODEX_APP_ID)]).ok, false, "a non-Claude PR PASS must come through Claude");

  assert.equal(audit(PR_CLAUDE, [confirm, comment(verdict("PASS", HEAD, "Claude", "Freebuff"), OWNER, T1, T1, null)]).ok, false, "Freebuff app with typed auditor=Claude must not count");
  const freebuffTyped = audit(PR_CLAUDE, [confirm, comment(verdict("PASS", HEAD, "Freebuff", "Claude"), OWNER, T1, T1, null)]);
  assert.equal(freebuffTyped.ok, true, freebuffTyped.reason);
  assert.equal(audit(PR_CLAUDE, [confirm, comment(verdict("PASS", HEAD, "Codex", "Freebuff"), OWNER, T1, T1, CODEX_APP_ID)]).ok, true, "a Codex-app PASS typed auditor=Codex can audit a Claude-opened PR");
  assert.equal(audit(PR_CLAUDE, [confirm, comment(verdict("PASS", HEAD, "Claude", "Freebuff"), OWNER, T1, T1, CODEX_APP_ID)]).ok, false, "Codex app with typed auditor=Claude must not count");
  assert.equal(audit(PR_CLAUDE, [confirm, comment(verdict("PASS", HEAD, "Claude", "Freebuff"), OWNER, T1, T1, CLAUDE_APP_ID)]).ok, false, "Claude app cannot audit its own PR");
});

test("FAIL counts from any owner-account stamp, including comments without app data", () => {
  const pass = comment(verdict("PASS"), OWNER, T0, T0, CLAUDE_APP_ID);
  const freebuffFail = comment(verdict("FAIL", HEAD, "Freebuff", "Freebuff"), OWNER, T1, T1, null);
  const failFirst = comment(verdict("FAIL", HEAD, "Freebuff", "Freebuff"), OWNER, T0, T0, null);
  const passLater = comment(verdict("PASS"), OWNER, T1, T1, CLAUDE_APP_ID);
  const rawNoStampFail = { user: { login: OWNER }, body: verdict("FAIL"), created_at: T1, updated_at: T1 };
  const audit = (comments) => evaluateAuditVerdict({ comments, owner: OWNER, headSha: HEAD, prApp: PR_NOT_CLAUDE });

  assert.equal(audit([pass, freebuffFail]).ok, false, "a later FAIL from Freebuff counts");
  assert.equal(audit([failFirst, passLater]).ok, false, "a properly stamped newer PASS does not revoke FAIL");
  assert.equal(audit([pass, rawNoStampFail]).ok, false, "an owner FAIL without app data still blocks");
  assert.equal(audit([pass, comment(verdict("FAIL"), "stranger", T1, T1, null)]).ok, true, "non-owner FAILs are ignored");
});

test("permanent audit-fail statuses block any PASS and malformed records block", () => {
  const failStatus = (description, overrides = {}) => ({ context: AUDIT_FAIL_CONTEXT, description, state: "failure", ...overrides });
  const parsed = parseAuditFailStatuses([failStatus(`FAIL ${T1}`), { context: "governance-guard", description: `FAIL ${T1}` }]);
  assert.equal(parsed.length, 1);
  assert.equal(parsed[0].time, Date.parse(T1));
  assert.equal(parsed[0].malformed, false);
  const malformedParsed = parseAuditFailStatuses([failStatus("FAIL garbage")]);
  assert.equal(malformedParsed[0].malformed, true);
  assert.equal(malformedParsed[0].time, Infinity);

  const auditStatuses = (comments, statuses, prApp = PR_NOT_CLAUDE) => evaluateAuditVerdict({
    comments,
    owner: OWNER,
    headSha: HEAD,
    prApp,
    auditFailStatuses: parseAuditFailStatuses(statuses),
  });
  const passAt = (at) => comment(verdict("PASS"), OWNER, at, at, CLAUDE_APP_ID);

  const older = auditStatuses([passAt(T0)], [failStatus(`FAIL ${T1}`)]);
  assert.equal(older.ok, false);
  assert.match(older.reason, /legacy status requires new head/);
  assert.equal(auditStatuses([passAt(T1)], [failStatus(`FAIL ${T1}`)]).ok, false, "the PASS cannot revoke the FAIL record");
  assert.equal(auditStatuses([passAt(T2)], [failStatus(`FAIL ${T1}`)]).ok, false, "a newer PASS cannot clear an identity-less legacy record");
  assert.equal(auditStatuses([passAt(T2)], [failStatus("FAIL garbage")]).ok, false, "a malformed permanent FAIL record blocks");
  assert.equal(auditStatuses([passAt(T2)], [failStatus(`FAIL ${T2}`, { state: "success" })]).ok, false, "any state with the audit-fail context counts");
  assert.equal(auditStatuses([passAt(T2)], [{ context: "governance-guard", description: `FAIL ${T2}`, state: "failure" }]).ok, true, "other status contexts do not count");
});

test("FAIL is extracted from created, edited and deleted comment events and comment pages", () => {
  const event = (action, body, from, login = OWNER, created = T1) => ({
    action,
    comment: { user: { login }, body, created_at: created },
    changes: from === undefined ? {} : { body: { from } },
  });
  for (const [label, item] of [
    ["created", event("created", verdict("FAIL"))],
    ["deleted", event("deleted", verdict("FAIL"))],
    ["edited to remove FAIL", event("edited", "verdict removed", verdict("FAIL"))],
  ]) {
    assert.deepEqual(auditFailRecordsFromEvent(item, OWNER), [{ sha: HEAD, createdAt: T1 }], label);
  }
  assert.deepEqual(
    auditFailRecordsFromEvent(event("edited", verdict("FAIL"), verdict("FAIL", OTHER_HEAD)), OWNER),
    [{ sha: HEAD, createdAt: T1 }, { sha: OTHER_HEAD, createdAt: T1 }],
    "both the old and new FAIL verdicts in an edit are recorded",
  );
  assert.deepEqual(auditFailRecordsFromEvent(event("created", verdict("FAIL"), undefined, "stranger"), OWNER), []);
  assert.deepEqual(auditFailRecordsFromEvent(event("created", verdict("PASS")), OWNER), []);

  const comments = [
    comment(verdict("FAIL"), OWNER, T1),
    comment(verdict("FAIL"), OWNER, T1),
    comment(verdict("FAIL"), "stranger", T1),
    comment(verdict("PASS"), OWNER, T1),
    { user: { login: OWNER }, body: verdict("FAIL"), created_at: T1 },
  ];
  assert.deepEqual(auditFailRecordsFromComments(comments, OWNER), [{ sha: HEAD, createdAt: T1 }], "owner FAILs are deduplicated even without app data");
});

test("runPostCheck records a deleted FAIL comment as a permanent status and blocks", async (t) => {
  const pr = openPr(1);
  const pass = comment(verdict("PASS"), OWNER, T0, T0, CLAUDE_APP_ID);
  const posts = guardMock(t, { pr, comments: [pass], issues: { 5: plainIssue() } });
  const code = await runPostCheck({
    token: "t",
    repo: `${OWNER}/r`,
    headSha: HEAD,
    event: { action: "deleted", comment: { user: { login: OWNER }, body: verdict("FAIL"), created_at: T1 } },
  });
  assert.equal(code, 1);
  const auditPosts = posts.filter((post) => post.context === AUDIT_FAIL_CONTEXT);
  assert.equal(auditPosts.length, 1);
  assert.equal(auditPosts[0].path, `/statuses/${HEAD}`);
  assert.equal(auditPosts[0].state, "failure");
  assert.equal(auditPosts[0].description, `FAIL ${T1}`);
  const guardPosts = posts.filter((post) => post.context === "governance-guard");
  assert.equal(guardPosts.at(-1).state, "failure");
});

test("runPostCheck records a FAIL read from comments and a newer PASS cannot override it", async (t) => {
  const pr = openPr(1);
  const comments = [
    comment(verdict("FAIL", HEAD, "Freebuff", "Freebuff"), OWNER, T0, T0, null),
    comment(verdict("PASS"), OWNER, T2, T2, CLAUDE_APP_ID),
  ];
  const posts = guardMock(t, { pr, comments, issues: { 5: plainIssue() } });
  const code = await runPostCheck({ token: "t", repo: `${OWNER}/r`, headSha: HEAD });
  assert.equal(code, 1);
  const auditPosts = posts.filter((post) => post.context === AUDIT_FAIL_CONTEXT);
  assert.equal(auditPosts.length, 1, "the FAIL comment is recorded once as a permanent status");
  assert.equal(auditPosts[0].description, `FAIL ${T0}`);
  assert.equal(posts.filter((post) => post.context === "governance-guard").at(-1).state, "failure");
});

test("runPostCheck refuses a Claude-opened PR whose BUILD-CONFIRM was edited into place", async (t) => {
  const pr = openPr(1);
  const comments = [
    comment(`BUILD-CONFIRM: ${HEAD}`, OWNER, T0, T1, CLAUDE_APP_ID),
    comment(verdict("PASS", HEAD, "Freebuff", "Claude"), OWNER, T1, T1, null),
  ];
  const posts = guardMock(t, { pr, comments, issues: { 5: plainIssue() }, prIssueApp: CLAUDE_APP_ID });
  const code = await runPostCheck({ token: "t", repo: `${OWNER}/r`, headSha: HEAD });
  assert.equal(code, 1);
  const guardPosts = posts.filter((post) => post.context === "governance-guard");
  assert.equal(guardPosts.at(-1).state, "failure");
  assert.match(guardPosts.at(-1).description, /BUILD-CONFIRM/);
});

test("deploy gate refuses an edited BUILD-CONFIRM on a Claude-opened merged PR", async (t) => {
  const GOOD = "0".repeat(40);
  const MAIN = "4".repeat(40);
  const PR_HEAD = "b".repeat(40);
  const pulls = { [MAIN]: [{ number: 7, state: "closed", merged_at: "x", base: { ref: "main" }, head: { sha: PR_HEAD } }] };
  const freebuffPass = comment(`AUDIT-VERDICT: PASS ${PR_HEAD} auditor=Freebuff builder=Claude`, "o", T1, T1, null);

  deployMock(t, {
    lastGood: GOOD,
    commits: { [MAIN]: GOOD },
    pulls,
    comments: { 7: [comment(`BUILD-CONFIRM: ${PR_HEAD}`, "o", T0, T1, CLAUDE_APP_ID), freebuffPass] },
    prApps: { 7: CLAUDE_APP_ID },
  });
  try {
    const result = await verifyMainAudit({ token: "t", repo: "o/r", sha: MAIN });
    assert.equal(result.ok, false, "an edited BUILD-CONFIRM must not satisfy the deploy gate");
    assert.match(result.reasons.join(" "), /BUILD-CONFIRM/);
  } finally {
    t.mock.restoreAll();
  }

  deployMock(t, {
    lastGood: GOOD,
    commits: { [MAIN]: GOOD },
    pulls,
    comments: { 7: [comment(`BUILD-CONFIRM: ${PR_HEAD}`, "o", T0, T0, CLAUDE_APP_ID), freebuffPass] },
    prApps: { 7: CLAUDE_APP_ID },
  });
  try {
    const result = await verifyMainAudit({ token: "t", repo: "o/r", sha: MAIN });
    assert.equal(result.ok, true, result.reasons.join("; "));
  } finally {
    t.mock.restoreAll();
  }
});

test("runPostCheck reads every status page and blocks a recorded FAIL newer than PASS", async (t) => {
  const pr = openPr(1);
  const pass = comment(verdict("PASS"), OWNER, T0, T0, CLAUDE_APP_ID);
  const fillers = Array.from({ length: 100 }, (_, i) => ({ context: `filler-${i}`, description: "x", state: "success" }));
  const fail = { context: AUDIT_FAIL_CONTEXT, description: `FAIL ${T1}`, state: "failure" };
  const posts = guardMock(t, { pr, comments: [pass], issues: { 5: plainIssue() }, extraStatuses: [...fillers, fail] });
  const code = await runPostCheck({ token: "t", repo: `${OWNER}/r`, headSha: HEAD });
  assert.equal(code, 1);
  assert.equal(posts.filter((post) => post.context === "governance-guard").at(-1).state, "failure");
});

test("runPostCheck fails closed when status history is unreadable or malformed", async (t) => {
  const pr = openPr(1);
  const pass = comment(verdict("PASS"), OWNER, T0, T0, CLAUDE_APP_ID);
  for (const failure of [500, "nonarray"]) {
    guardMock(t, { pr, comments: [pass], issues: { 5: plainIssue() }, statusReadFailure: failure });
    try {
      await assert.rejects(runPostCheck({ token: "t", repo: `${OWNER}/r`, headSha: HEAD }), /Status history/);
    } finally {
      t.mock.restoreAll();
    }
  }
});

test("deploy gate reads every status page, blocks permanent FAIL statuses and fails closed on unreadable history", async (t) => {
  const GOOD = "0".repeat(40);
  const MAIN = "4".repeat(40);
  const PR_HEAD = "b".repeat(40);
  const pulls = { [MAIN]: [{ number: 7, state: "closed", merged_at: "x", base: { ref: "main" }, head: { sha: PR_HEAD } }] };
  const passAt = (at) => comment(`AUDIT-VERDICT: PASS ${PR_HEAD} auditor=Claude builder=Freebuff`, "o", at, at, CLAUDE_APP_ID);
  const fillers = Array.from({ length: 100 }, (_, i) => ({ context: `filler-${i}`, description: "x", state: "success" }));
  const failStatus = { context: AUDIT_FAIL_CONTEXT, description: `FAIL ${T1}`, state: "failure" };

  deployMock(t, { lastGood: GOOD, commits: { [MAIN]: GOOD }, pulls, comments: { 7: [passAt(T0)] }, statuses: { [PR_HEAD]: [...fillers, failStatus] } });
  try {
    const result = await verifyMainAudit({ token: "t", repo: "o/r", sha: MAIN });
    assert.equal(result.ok, false);
    assert.match(result.reasons.join(" "), /legacy status requires new head/);
  } finally {
    t.mock.restoreAll();
  }

  deployMock(t, { lastGood: GOOD, commits: { [MAIN]: GOOD }, pulls, comments: { 7: [passAt(T2)] }, statuses: { [PR_HEAD]: [...fillers, failStatus] } });
  try {
    const result = await verifyMainAudit({ token: "t", repo: "o/r", sha: MAIN });
    assert.equal(result.ok, false, result.reasons.join("; "));
  } finally {
    t.mock.restoreAll();
  }

  deployMock(t, { lastGood: GOOD, commits: { [MAIN]: GOOD }, pulls, comments: { 7: [passAt(T2)] }, statusFailures: { [PR_HEAD]: 500 } });
  try {
    const result = await verifyMainAudit({ token: "t", repo: "o/r", sha: MAIN });
    assert.equal(result.ok, false);
    assert.match(result.reasons.join(" "), /full history safely/);
  } finally {
    t.mock.restoreAll();
  }

  deployMock(t, { lastGood: GOOD, commits: { [MAIN]: GOOD }, pulls, comments: { 7: [passAt(T2)] }, prApps: { 7: "missing" } });
  try {
    const result = await verifyMainAudit({ token: "t", repo: "o/r", sha: MAIN });
    assert.equal(result.ok, false, "missing PR app data blocks the deploy gate");
    assert.match(result.reasons.join(" "), /PR app identity/);
  } finally {
    t.mock.restoreAll();
  }
});

test("recovery PASS must come through Claude app and cannot override a permanent FAIL status", async (t) => {
  const GOOD = "0".repeat(40);
  const BAD_MAIN = "1".repeat(40);
  const AFTER_MAIN = "2".repeat(40);
  const PASS_HEAD = "b".repeat(40);
  const FAIL_HEAD = "c".repeat(40);
  const pulls = {
    [BAD_MAIN]: [{ number: 1, state: "closed", merged_at: "x", base: { ref: "main" }, head: { sha: FAIL_HEAD } }],
    [AFTER_MAIN]: [{ number: 2, state: "closed", merged_at: "x", base: { ref: "main" }, head: { sha: PASS_HEAD } }],
  };
  const recoveryText = `AUDIT-VERDICT: PASS ${AFTER_MAIN} auditor=Claude builder=Freebuff`;
  const failComment = comment(`AUDIT-VERDICT: FAIL ${FAIL_HEAD} auditor=Claude builder=Freebuff`, "o");
  const base = { lastGood: GOOD, commits: { [BAD_MAIN]: GOOD, [AFTER_MAIN]: BAD_MAIN }, pulls };

  deployMock(t, { ...base, comments: { 1: [failComment], 2: [comment(recoveryText, "o", T0, T0, null)] } });
  try {
    const result = await verifyMainAudit({ token: "t", repo: "o/r", sha: AFTER_MAIN });
    assert.equal(result.ok, false, "a Freebuff-app recovery PASS is refused");
    assert.equal(result.recovery, undefined);
  } finally {
    t.mock.restoreAll();
  }

  const failStatus = { context: AUDIT_FAIL_CONTEXT, description: `FAIL ${T1}`, state: "failure" };
  deployMock(t, {
    ...base,
    comments: { 1: [failComment], 2: [comment(recoveryText, "o", T0, T0, CLAUDE_APP_ID)] },
    statuses: { [AFTER_MAIN]: [failStatus] },
  });
  try {
    assert.equal((await verifyMainAudit({ token: "t", repo: "o/r", sha: AFTER_MAIN })).ok, false, "recovery PASS older than a permanent FAIL is blocked");
  } finally {
    t.mock.restoreAll();
  }

  deployMock(t, {
    ...base,
    comments: { 1: [failComment], 2: [comment(recoveryText, "o", T2, T2, CLAUDE_APP_ID)] },
    statuses: { [AFTER_MAIN]: [failStatus] },
  });
  try {
    const result = await verifyMainAudit({ token: "t", repo: "o/r", sha: AFTER_MAIN });
    assert.equal(result.ok, false, result.reasons.join("; "));
    assert.equal(result.recovery, undefined);
  } finally {
    t.mock.restoreAll();
  }

  deployMock(t, {
    ...base,
    comments: { 1: [failComment], 2: [comment(recoveryText, "o", T2, T2, CLAUDE_APP_ID)] },
    statuses: { [AFTER_MAIN]: [failStatus] },
    prApps: { 2: "missing" },
  });
  try {
    assert.equal((await verifyMainAudit({ token: "t", repo: "o/r", sha: AFTER_MAIN })).ok, false, "missing app data blocks the recovery path too");
  } finally {
    t.mock.restoreAll();
  }
});

function deployMock(t, { lastGood, commits, pulls, comments, statuses = {}, prApps = {}, statusFailures = {} }) {
  t.mock.method(globalThis, "fetch", async (url) => {
    const full = String(url);
    const path = full.replace("https://api.github.com/repos/o/r", "").split("?")[0];
    if (path === "/actions/workflows/deploy.yml/runs") {
      return Response.json(lastGood === null ? [] : { workflow_runs: [{ head_sha: lastGood, conclusion: "success" }] });
    }
    let match = path.match(/^\/commits\/([0-9a-f]{40})\/pulls$/);
    if (match) return Response.json(pulls[match[1]] || []);
    match = path.match(/^\/commits\/([0-9a-f]{40})\/statuses$/);
    if (match) {
      const failure = statusFailures[match[1]];
      if (failure === "nonarray") return Response.json({ message: "not an array" });
      if (failure) return new Response(JSON.stringify({ message: "error" }), { status: failure, headers: { "content-type": "application/json" } });
      const page = Number(new URL(full).searchParams.get("page") || 1);
      const list = statuses[match[1]] || [];
      return Response.json(list.slice((page - 1) * 100, page * 100));
    }
    match = path.match(/^\/commits\/([0-9a-f]{40})$/);
    if (match) {
      const parent = commits[match[1]];
      return Response.json(parent === undefined ? [] : { sha: match[1], parents: parent ? [{ sha: parent }] : [] });
    }
    match = path.match(/^\/issues\/(\d+)$/);
    if (match) {
      const appId = prApps[match[1]] === undefined ? null : prApps[match[1]];
      const issue = {
        number: Number(match[1]),
        user: { login: "o" },
        body: "x",
        state: "open",
      };
      if (appId !== "missing") issue.performed_via_github_app = appObject(appId);
      return Response.json(issue);
    }
    match = path.match(/^\/issues\/(\d+)\/comments$/);
    if (match) return Response.json(comments[match[1]] || []);
    return new Response(JSON.stringify({}), { status: 404, headers: { "content-type": "application/json" } });
  });
}

function guardMock(t, { pr, comments, issues = {}, extraStatuses = [], statusReadFailure = null, prIssueApp = null }) {
  const posts = [];
  const statusStore = [];
  t.mock.method(globalThis, "fetch", async (url, options = {}) => {
    const full = String(url);
    const path = new URL(full).pathname.replace(`/repos/${OWNER}/r`, "");
    if ((options.method ?? "GET") !== "GET") {
      const body = JSON.parse(options.body);
      posts.push({ path, ...body });
      if (path.startsWith("/statuses/")) {
        statusStore.push({ context: body.context, description: body.description, state: body.state });
      }
      return new Response(JSON.stringify({ id: 1 }), { status: 201, headers: { "content-type": "application/json" } });
    }
    if (path === "/pulls") return Response.json([pr]);
    if (path === `/pulls/${pr.number}`) return Response.json(pr);
    if (path === `/pulls/${pr.number}/files`) return Response.json([{ filename: "a.js" }]);
    if (path.startsWith(`/issues/${pr.number}/comments`)) return Response.json(comments);
    if (path === `/issues/${pr.number}`) {
      return Response.json({ number: pr.number, user: { login: "o" }, body: "x", state: "open", performed_via_github_app: appObject(prIssueApp) });
    }
    const issueMatch = path.match(/^\/issues\/(\d+)$/);
    if (issueMatch) {
      const issue = issues[issueMatch[1]];
      return issue ? Response.json(issue) : new Response(JSON.stringify({}), { status: 404, headers: { "content-type": "application/json" } });
    }
    if (path === `/commits/${pr.head.sha}/statuses`) {
      if (statusReadFailure === "nonarray") return Response.json({ message: "not an array" });
      if (statusReadFailure) return new Response(JSON.stringify({ message: "error" }), { status: statusReadFailure, headers: { "content-type": "application/json" } });
      const page = Number(new URL(full).searchParams.get("page") || 1);
      const all = [...statusStore, ...extraStatuses];
      return Response.json(all.slice((page - 1) * 100, page * 100));
    }
    if (path.startsWith("/contents/docs/governance/batch-lock.json")) {
      return Response.json({
        type: "file",
        content: Buffer.from(JSON.stringify({ schema: 1, freeze: { active: true }, batch: { state: "open" } })).toString("base64"),
      });
    }
    return new Response(JSON.stringify({}), { status: 404, headers: { "content-type": "application/json" } });
  });
  return posts;
}

const openPr = (number, sha = HEAD) => ({
  number,
  state: "open",
  body: "Refs #5",
  labels: [],
  changed_files: 1,
  head: { ref: "ops/issue-195-test", sha },
  base: { ref: "main" },
});
const plainIssue = (number = 5) => ({ number, user: { login: "o" }, body: "x", state: "open" });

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

test("deploy gate recovery PASS cannot supersede constituent FAIL and refuses unreadable history", async (t) => {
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
    assert.equal(recovery.ok, false, recovery.reasons.join("; "));
    assert.equal(recovery.recovery, undefined, "the exact main-commit PASS cannot supersede unresolved constituent FAIL");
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
    if (path === "/issues/1") return Response.json({ number: 1, user: { login: "o" }, body: "x", state: "open", performed_via_github_app: null });
    if (path === "/issues/5") return Response.json({ number: 5, user: { login: "o" }, body: "x", state: "open" });
    if (path === `/commits/${A}/statuses`) return Response.json([]);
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


test("#268 exact-head conflicts require explicit identity-bound revocation", () => {
  const at = (id, body, created = T0, app = CLAUDE_APP_ID, updated = created, login = OWNER) =>
    ({ id, ...comment(body, login, created, updated, app) });
  const fail = at(101, verdict("FAIL", HEAD, "Claude.primary"));
  const pass = at(103, verdict("PASS", HEAD, "Claude.regression"), T2);
  const revokeLine = (id = 101, sha = HEAD, label = "Claude.primary") =>
    "AUDIT-REVOKE: " + id + " " + sha + " auditor=" + label + " reason=Verified withdrawn finding";
  const revoke = (id = 102, line = revokeLine(), app = CLAUDE_APP_ID, updated = T1, login = OWNER) =>
    at(id, line, T1, app, updated, login);
  const audit = (comments, statuses = [], headSha = HEAD, prApp = PR_NOT_CLAUDE) =>
    evaluateAuditVerdict({ comments, owner: OWNER, headSha, prApp, auditFailStatuses: parseAuditFailStatuses(statuses) });
  for (const pair of [[fail, pass], [pass, fail]]) {
    const result = audit(pair);
    assert.equal(result.ok, false);
    assert.match(result.reason, /FAIL IDs 101; PASS IDs 103/);
  }
  const earlierPass = at(100, verdict("PASS", HEAD, "Claude.regression"));
  assert.equal(audit([earlierPass, fail]).ok, false);
  assert.equal(audit([pass, earlierPass]).ok, true);
  const accepted = audit([fail, revoke(), pass]);
  assert.equal(accepted.ok, true, accepted.reason);
  assert.deepEqual(accepted.evidence.revocations, [{ id: "102", targetId: "101", auditor: "Claude.primary", accepted: true }]);
  for (const invalid of [
    revoke(102, revokeLine(101, HEAD, "Claude.regression")),
    revoke(102, revokeLine(101, HEAD, "Claude")),
    revoke(102, revokeLine(101, HEAD, "claude.primary")),
    revoke(102, revokeLine(101, OTHER_HEAD)),
    revoke(102, revokeLine(101, HEAD), CODEX_APP_ID),
    revoke(102, revokeLine(), CLAUDE_APP_ID, T2),
    revoke(102, revokeLine(), CLAUDE_APP_ID, T1, "stranger"),
    revoke(102, "AUDIT-REVOKE: 101 " + HEAD + " auditor=Claude.primary reason= "),
    at(99, revokeLine(), T0),
    { ...revoke(), performed_via_github_app: undefined },
  ]) {
    assert.equal(audit([fail, invalid, pass]).ok, false);
  }
  assert.equal(audit([fail, revoke(102, revokeLine(101, HEAD, "Owner"), null), pass]).ok, false, "null app stamp cannot prove direct human ownership");
  assert.equal(audit([at(101, verdict("FAIL", OTHER_HEAD, "Claude.primary")), pass]).ok, true, "past head does not block");
  assert.equal(audit([at(104, verdict("PASS", HEAD, "Claude.primary", "Claude"))]).ok, false, "same app actor family cannot self-approve");
  assert.equal(audit([at(104, verdict("PASS", HEAD, "Claude.primary", "Claude.regression"))]).ok, false, "lane labels do not enable self-approval");
  assert.equal(audit([pass, at(104, revokeLine(103, HEAD, "Claude.regression"), "2026-12-22T10:15:00Z")]).ok, false, "PASS's own revocation removes it");
  assert.equal(audit([pass, at(104, revokeLine(103, HEAD, "Owner"), "2026-12-22T10:15:00Z", null)]).ok, true, "different app cannot revoke a PASS");
  const confirm = at(90, "BUILD-CONFIRM: " + HEAD);
  const alternatePass = at(104, verdict("PASS", HEAD, "Codex", "Claude"), T2, CODEX_APP_ID);
  assert.equal(audit([confirm, alternatePass], [], HEAD, PR_CLAUDE).ok, true, "existing independent alternate route intact");
  assert.equal(audit([confirm, fail, alternatePass], [], HEAD, PR_CLAUDE).ok, false, "alternate reviewer cannot override FAIL");
});

test("#268 immutable status retains every FAIL identity even after edit or deletion", async (t) => {
  const failA = { id: 101, ...comment(verdict("FAIL", HEAD, "Claude.primary"), OWNER, T0) };
  const failB = { id: 102, ...comment(verdict("FAIL", HEAD, "Claude.regression"), OWNER, T0) };
  const pass = { id: 105, ...comment(verdict("PASS", HEAD, "Claude.third"), OWNER, T2) };
  const revokeA = { id: 103, ...comment("AUDIT-REVOKE: 101 " + HEAD + " auditor=Claude.primary reason=Resolved", OWNER, T1) };
  const revokeB = { id: 104, ...comment("AUDIT-REVOKE: 102 " + HEAD + " auditor=Claude.regression reason=Resolved", OWNER, T1) };
  assert.equal(auditFailRecordsFromComments([failA, failB], OWNER).length, 2, "same-second independent FAILs must never deduplicate");
  assert.deepEqual(auditFailRecordsFromEvent({ action:"edited", comment:{ ...failA, body:"removed", updated_at:T1 }, changes:{ body:{ from:failA.body } } }, OWNER), [{sha:HEAD,createdAt:T0}], "edited FAIL provenance is conservative; no timestamp-only override");
  const statuses = [failA, failB].map((entry) => ({ context: AUDIT_FAIL_CONTEXT, description: "FAIL " + T0 + " id=" + entry.id + " auditor=" + (entry.id===101 ? "Claude.primary" : "Claude.regression") + " app=" + CLAUDE_APP_ID }));
  const audit = (comments, extra = statuses) => evaluateAuditVerdict({ comments, owner:OWNER, headSha:HEAD, auditFailStatuses:parseAuditFailStatuses(extra) });
  assert.equal(audit([pass]).ok, false, "deletion cannot remove FAIL");
  const partial = audit([revokeA, pass]);
  assert.equal(partial.ok, false);
  assert.match(partial.reason, /FAIL IDs 102/);
  assert.equal(audit([revokeA, revokeB, pass]).ok, true);
  assert.equal(audit([revokeA, {...revokeB, updated_at:T2}, pass]).ok, false, "edited revocation cannot release permanent status");
  assert.equal(audit([revokeA, revokeB, pass], [...statuses, {context:AUDIT_FAIL_CONTEXT, description:"FAIL " + T0}]).ok, false, "legacy ambiguous record requires new head");
  const pr = openPr(1);
  const posts = guardMock(t,{pr,comments:[failA,failB,revokeA,revokeB,pass],issues:{5:plainIssue()}});
  const code = await runPostCheck({token:"t",repo:OWNER+"/r",headSha:HEAD});
  assert.equal(code,0);
  assert.deepEqual(posts.filter(p=>p.context===AUDIT_FAIL_CONTEXT).map(p=>p.description),statuses.map(s=>s.description));
});


test("#268 deleted or invalid revocation cannot release, and one FAIL cannot revoke another", () => {
  const fail = {id:101,...comment(verdict("FAIL",HEAD,"Claude.primary"),OWNER,T0)};
  const pass = {id:104,...comment(verdict("PASS",HEAD,"Claude.regression"),OWNER,T2)};
  const revoke = {id:102,...comment("AUDIT-REVOKE: 101 " + HEAD + " auditor=Claude.primary reason=Resolved",OWNER,T1)};
  const permanent = parseAuditFailStatuses([{context:AUDIT_FAIL_CONTEXT,description:"FAIL " + T0 + " id=101 auditor=Claude.primary app=" + CLAUDE_APP_ID}]);
  const audit = (comments, auditFailStatuses=[])=>evaluateAuditVerdict({comments,owner:OWNER,headSha:HEAD,auditFailStatuses});
  assert.equal(audit([fail,revoke,pass],permanent).ok,true);
  assert.equal(audit([fail,pass],permanent).ok,false,"deleted revocation is absent from current comment history");
  const edited = audit([fail,{...revoke,updated_at:T2},pass],permanent);
  assert.equal(edited.ok,false);
  assert.deepEqual(edited.evidence.revocations,[{id:"102",targetId:"101",auditor:"Claude.primary",accepted:false}]);
  assert.equal(audit([fail,{...revoke,created_at:undefined},pass]).ok,false);
  assert.equal(audit([{...fail,created_at:undefined},revoke,pass]).ok,false,"unknown target chronology cannot be revoked");
  assert.equal(audit([fail,{...revoke,body:verdict("FAIL",HEAD,"Claude.primary")},pass]).ok,false,"another verdict cannot revoke");
});

test("#268 deploy gate refuses unresolved exact-main FAIL even when PR head passes", async (t) => {
  const GOOD="0".repeat(40), MAIN="4".repeat(40), PR_HEAD="b".repeat(40);
  const pulls={[MAIN]:[{number:7,state:"closed",merged_at:"x",base:{ref:"main"},head:{sha:PR_HEAD}}]};
  const mainFail={id:201,...comment(verdict("FAIL",MAIN,"Claude.primary"),"o",T0)};
  const headPass={id:202,...comment(verdict("PASS",PR_HEAD),"o",T1)};
  const newerMainPass={id:203,...comment(verdict("PASS",MAIN,"Claude.regression"),"o",T2)};
  for (const list of [[mainFail,headPass],[mainFail,headPass,newerMainPass]]) {
    deployMock(t,{lastGood:GOOD,commits:{[MAIN]:GOOD},pulls,comments:{7:list}});
    try {
      const result=await verifyMainAudit({token:"t",repo:"o/r",sha:MAIN});
      assert.equal(result.ok,false);
      assert.match(result.reasons.join(" "),/FAIL IDs 201/);
    } finally { t.mock.restoreAll(); }
  }
});


test("#268 null-app provenance and invalid FAIL records cannot authorize revocation", () => {
  const fail = {id:101,...comment(verdict("FAIL",HEAD,"Claude.primary"),OWNER,T0)};
  const pass = {id:104,...comment(verdict("PASS",HEAD,"Claude.regression"),OWNER,T2)};
  const revoke = {id:102,...comment("AUDIT-REVOKE: 101 " + HEAD + " auditor=Claude.primary reason=Resolved",OWNER,T1)};
  const forgedOwner = {id:103,...comment("AUDIT-REVOKE: 101 " + HEAD + " auditor=Owner reason=Claimed owner",OWNER,T1,T1,null)};
  const durable = [{context:AUDIT_FAIL_CONTEXT,description:"FAIL " + T0 + " id=101 auditor=Claude.primary app="+CLAUDE_APP_ID}];
  const audit = (comments, statuses=[])=>evaluateAuditVerdict({comments,owner:OWNER,headSha:HEAD,auditFailStatuses:parseAuditFailStatuses(statuses)});
  assert.equal(audit([fail,forgedOwner,pass]).ok,false);
  assert.equal(audit([forgedOwner,pass],durable).ok,false,"null stamp cannot revoke a deleted FAIL");
  assert.equal(audit([{...fail,created_at:undefined,updated_at:undefined},revoke,pass]).ok,false);
  assert.equal(audit([{...fail,updated_at:undefined},revoke,pass]).ok,false);
  assert.equal(audit([{...fail,performed_via_github_app:undefined},forgedOwner,pass]).ok,false);
  assert.equal(audit([forgedOwner,pass],[{context:AUDIT_FAIL_CONTEXT,description:"FAIL "+T0+" id=101 auditor=Claude.primary app=unknown"}]).ok,false);
  const nullFail={...fail,performed_via_github_app:null};
  assert.equal(audit([nullFail,{...revoke,performed_via_github_app:null},pass]).ok,false,"null stamp is not an identifiable originating app for FAIL");
  assert.equal(audit([fail,{...revoke,id:99},pass]).ok,false,"later date but earlier ID is invalid");
  assert.deepEqual(auditFailRecordsFromComments([{...fail,created_at:undefined,updated_at:undefined}],OWNER),[{sha:HEAD,createdAt:"unknown"}]);
});

test("#268 whole-main recovery with readable history but absent PASS remains distinct from FAIL", async (t) => {
  const GOOD="0".repeat(40), PRIOR="1".repeat(40), MAIN="2".repeat(40), PRIOR_HEAD="c".repeat(40), HEAD_NOW="b".repeat(40);
  const pulls={
    [PRIOR]:[{number:1,state:"closed",merged_at:"x",base:{ref:"main"},head:{sha:PRIOR_HEAD}}],
    [MAIN]:[{number:2,state:"closed",merged_at:"x",base:{ref:"main"},head:{sha:HEAD_NOW}}]
  };
  const base={lastGood:GOOD,commits:{[PRIOR]:GOOD,[MAIN]:PRIOR},pulls};
  const mainPass={id:205,...comment(verdict("PASS",MAIN),"o",T2)};
  const priorFail={id:201,...comment(verdict("FAIL",PRIOR_HEAD,"Claude.primary"),"o",T0)};
  const priorMainFail={id:202,...comment(verdict("FAIL",PRIOR,"Claude.primary"),"o",T0)};
  const currentHeadFail={id:203,...comment(verdict("FAIL",HEAD_NOW,"Claude.primary"),"o",T0)};
  const recordedFail={context:AUDIT_FAIL_CONTEXT,description:"FAIL "+T0+" id=201 auditor=Claude.primary app="+CLAUDE_APP_ID};
  const cases=[
    [{2:[mainPass]}, {},true],
    [{1:[priorFail],2:[mainPass]}, {},false],
    [{1:[priorMainFail],2:[mainPass]}, {},false],
    [{2:[currentHeadFail,mainPass]}, {},false],
    [{2:[mainPass]}, {[HEAD_NOW]:[recordedFail]},false],
    [{2:[mainPass]}, {[PRIOR_HEAD]:[recordedFail]},false],
    [{2:[mainPass]}, {[PRIOR]:[recordedFail]},false],
  ];
  for (const [comments,statuses,ok] of cases) {
    deployMock(t,{...base,comments,statuses});
    try { const result=await verifyMainAudit({token:"t",repo:"o/r",sha:MAIN});assert.equal(result.ok,ok,result.reasons.join("; ")); }
    finally { t.mock.restoreAll(); }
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
  assert.match(guard, /GITHUB_EVENT_PATH: \$\{\{ github\.event_path \}\}/);
  const deploy = await readFile(new URL("../.github/workflows/deploy.yml", import.meta.url), "utf8");
  assert.match(deploy, /node ops\/governance-guard\.mjs --verify-main/);
  assert.match(deploy, /statuses: read/);
  const autoMerge = await readFile(new URL("../.github/workflows/auto-merge-bot-prs.yml", import.meta.url), "utf8");
  assert.match(autoMerge, /\.previous_filename/);
});

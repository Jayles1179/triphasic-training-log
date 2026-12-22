import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { detectSink, parseDiff } from "../scripts/reachability-triage.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = path.join(ROOT, "scripts", "reachability-triage.mjs");
const WORKFLOW = path.join(ROOT, ".github", "workflows", "security-reachability-triage.yml");
const RULES = path.join(ROOT, ".github", "security-triage", "rules.yml");

function fixture() {
  const temp = mkdtempSync(path.join(os.tmpdir(), "cga-security-triage-"));
  mkdirSync(path.join(temp, "web"), { recursive: true });
  writeFileSync(path.join(temp, "web", "ui.js"), "el.innerHTML = location.search;\n");
  const diffPath = path.join(temp, "mock.diff");
  writeFileSync(diffPath, [
    "diff --git a/web/ui.js b/web/ui.js",
    "--- a/web/ui.js",
    "+++ b/web/ui.js",
    "@@ -0,0 +1,1 @@",
    "+el.innerHTML = location.search;",
    "",
  ].join("\n"));
  return { temp, diffPath };
}

test("security triage parses diffs and detects sinks deterministically", () => {
  const parsed = parseDiff("diff --git a/web/ui.js b/web/ui.js\n--- a/web/ui.js\n+++ b/web/ui.js\n@@ -0,0 +1,1 @@\n+el.innerHTML = location.search;\n");
  assert.deepEqual([...parsed.added.get("web/ui.js")], [1]);
  assert.equal(detectSink("el.innerHTML = location.search;")[0].category, "dom_xss");
  assert.equal(detectSink("db.prepare('SELECT 1').bind();")[0].category, "sql");
  assert.equal(detectSink("const safe = 1 + 1;").length, 0);
});

test("security triage is deterministic-only, ignores dummy provider keys and needs no network", () => {
  const { temp, diffPath } = fixture();
  try {
    const semgrepPath = path.join(temp, "semgrep.json");
    writeFileSync(semgrepPath, JSON.stringify({ results: [], errors: [] }));
    const outputPath = path.join(temp, "report.md");
    const preloadPath = path.join(temp, "no-network.mjs");
    writeFileSync(preloadPath, "globalThis.fetch = () => { throw new Error('unexpected network call'); };\n");

    const result = spawnSync(process.execPath, [
      "--import", pathToFileURL(preloadPath).href,
      SCRIPT,
      "--root", temp,
      "--diff-file", diffPath,
      "--semgrep", semgrepPath,
      "--output", outputPath,
    ], {
      cwd: ROOT,
      encoding: "utf8",
      env: { ...process.env, ANTHROPIC_API_KEY: "sk-ant-dummy", OPENAI_API_KEY: "sk-openai-dummy" },
    });

    assert.equal(result.status, 0, result.stderr);
    const report = readFileSync(outputPath, "utf8");
    assert.match(report, /^<!-- security-triage-agent -->/);
    assert.match(report, /Deterministic-only/);
    assert.match(report, /no external AI API calls/i);
    assert.match(report, /Semgrep scan ran: 0 result\(s\)/);
    assert.match(report, /likely_reachable|needs_human_review|guarded/);
    assert.doesNotMatch(report, /unexpected network call/);
    assert.doesNotMatch(result.stderr, /unexpected network call/);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("security triage reports plainly when Semgrep did not run", () => {
  const { temp, diffPath } = fixture();
  try {
    const errorPath = path.join(temp, "semgrep-error.txt");
    writeFileSync(errorPath, "Semgrep scan did not run: semgrep exited with status 2: invalid rule file\n");
    const outputPath = path.join(temp, "report.md");
    const result = spawnSync(process.execPath, [
      SCRIPT,
      "--root", temp,
      "--diff-file", diffPath,
      "--semgrep", path.join(temp, "missing-semgrep.json"),
      "--semgrep-error", errorPath,
      "--output", outputPath,
    ], { cwd: ROOT, encoding: "utf8" });

    assert.equal(result.status, 0, result.stderr);
    const report = readFileSync(outputPath, "utf8");
    assert.match(report, /Semgrep scan did not run: semgrep exited with status 2/);
    assert.match(report, /not a clean bill of health/);
    assert.match(report, /### 1\. DOM HTML sink/);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("security triage workflow is trusted, least-privilege and never runs PR code", () => {
  const workflow = readFileSync(WORKFLOW, "utf8");
  assert.match(workflow, /workflow_run:/);
  assert.match(workflow, /workflows: \["PR tests"\]/);
  assert.match(workflow, /types: \[completed\]/);
  assert.doesNotMatch(workflow, /pull_request_target/);
  assert.doesNotMatch(workflow, /pull-requests:\s*write|contents:\s*write|security-events:\s*write|statuses:\s*write/);
  assert.doesNotMatch(workflow, /^\s+comment:/m);
  assert.match(workflow, /permissions:\n\s+contents: read\n\s+pull-requests: read/);
  assert.match(workflow, /ref: \$\{\{ github\.event\.repository\.default_branch \}\}/);
  assert.match(workflow, /git worktree add --detach "\$RUNNER_TEMP\/pr-head"/);
  assert.match(workflow, /git merge-base HEAD "\$HEAD_SHA"/);
  assert.match(workflow, /semgrep==1\.190\.0/);
  assert.match(workflow, /--disable-nosem/);
  assert.match(workflow, /--config/);
  assert.match(workflow, /--config "\$GITHUB_WORKSPACE\/\.github\/security-triage\/rules\.yml"/);
  assert.doesNotMatch(workflow, /--config p\/|p\/javascript|p\/typescript/);
  assert.doesNotMatch(workflow, /pip install[^\n]*permissive|continue-on-error/);
  assert.doesNotMatch(workflow, /\|\|\s*true/);
  assert.match(workflow, /semgrep-error\.txt/);
  assert.match(workflow, /GITHUB_STEP_SUMMARY/);
  assert.match(workflow, /Triage scan did not run/);
  assert.doesNotMatch(workflow, /PR_HEAD_DIR[^\n]*node\s|node\s+"?\$PR_HEAD_DIR|npm[^\n]*PR_HEAD_DIR/);
  assert.doesNotMatch(workflow, /ANTHROPIC_API_KEY|OPENAI_API_KEY|secrets\./);
  assert.doesNotMatch(workflow, /\bschedule\s*:/);
});

test("security triage rules are repository-owned and script has no paid AI calls or key reads", () => {
  const script = readFileSync(SCRIPT, "utf8");
  const rules = readFileSync(RULES, "utf8");
  assert.match(rules, /^rules:/m);
  assert.match(rules, /id: cga-js-innerhtml-assignment/);
  assert.match(rules, /id: cga-js-eval-call/);
  assert.doesNotMatch(rules, /p\/javascript|p\/typescript/);
  assert.doesNotMatch(script, /api\.anthropic\.com|api\.openai\.com/);
  assert.doesNotMatch(script, /ANTHROPIC_API_KEY|OPENAI_API_KEY/);
  assert.doesNotMatch(script, /--post-report|upsertComment|githubApi/);
});

function git(args, cwd) {
  const result = spawnSync("git", args, { cwd, encoding: "utf8" });
  assert.equal(result.status, 0, `git ${args.join(" ")} failed: ${result.stderr}`);
  return result.stdout.trim();
}

function gitChange(baseFiles, changedFiles) {
  const temp = mkdtempSync(path.join(os.tmpdir(), "cga-triage-git-"));
  git(["init", "-q"], temp);
  git(["config", "user.email", "triage@example.com"], temp);
  git(["config", "user.name", "Triage Test"], temp);
  for (const [name, content] of Object.entries(baseFiles)) {
    const target = path.join(temp, name);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  if (!Object.keys(baseFiles).length) writeFileSync(path.join(temp, "README.md"), "base\n");
  git(["add", "-A"], temp);
  git(["commit", "-q", "-m", "base"], temp);
  const base = git(["rev-parse", "HEAD"], temp);
  for (const [name, content] of Object.entries(changedFiles)) {
    const target = path.join(temp, name);
    mkdirSync(path.dirname(target), { recursive: true });
    writeFileSync(target, content);
  }
  git(["add", "-A"], temp);
  git(["commit", "-q", "-m", "change"], temp);
  return { temp, base };
}

function triageReport({ baseFiles = {}, changedFiles, semgrep = null }) {
  const { temp, base } = gitChange(baseFiles, changedFiles);
  const semgrepPath = path.join(temp, "semgrep.json");
  writeFileSync(semgrepPath, JSON.stringify(semgrep ?? { results: [], errors: [] }));
  const outputPath = path.join(temp, "report.md");
  const result = spawnSync(process.execPath, [SCRIPT, "--root", temp, "--base", base, "--semgrep", semgrepPath, "--output", outputPath], { cwd: ROOT, encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  return readFileSync(outputPath, "utf8");
}

test("triage scans ignored-diff, non-ASCII and header-like content in real git diffs", () => {
  const ignored = triageReport({
    changedFiles: {
      ".gitattributes": "*.js -diff\n",
      "web/evil.js": "el.innerHTML = x;\neval(y);\n",
    },
  });
  assert.match(ignored, /web\/evil\.js:1/);
  assert.match(ignored, /web\/evil\.js:2/);
  assert.match(ignored, /Findings: 2/);

  const nonAscii = triageReport({ changedFiles: { "web/é.js": "el.innerHTML = x;\n" } });
  assert.match(nonAscii, /web\/é\.js:1/);
  assert.doesNotMatch(nonAscii, /Findings: 0/);

  const quoted = parseDiff('diff --git "a/web/\\303\\251.js" "b/web/\\303\\251.js"\n--- "a/web/\\303\\251.js"\n+++ "b/web/\\303\\251.js"\n@@ -0,0 +1,1 @@\n+el.innerHTML = x;\n');
  assert.deepEqual([...quoted.added.get("web/é.js")], [1]);

  const headerLike = triageReport({ changedFiles: { "web/tricky.js": "++ b/README\neval(x);\n" } });
  assert.match(headerLike, /web\/tricky\.js:2/);
  assert.doesNotMatch(headerLike, /README:2/);

  const parsedTricky = parseDiff([
    "diff --git a/web/ui.js b/web/ui.js",
    "--- a/web/ui.js",
    "+++ b/web/ui.js",
    "@@ -0,0 +1,2 @@",
    "+el.innerHTML = x;",
    "+++ b/README",
    "",
  ].join("\n"));
  assert.deepEqual([...parsedTricky.added.get("web/ui.js")], [1, 2]);
  assert.equal(parsedTricky.added.has("README"), false);
});

test("triage never drops a Semgrep result outside the parsed diff", () => {
  const report = triageReport({
    changedFiles: { "web/ui.js": "const safe = 1;\n" },
    semgrep: {
      results: [{
        check_id: "cga-js-eval-call",
        path: "web/other.js",
        start: { line: 42 },
        extra: { message: "Avoid dynamic code execution with eval().", severity: "ERROR", lines: "eval(x);" },
      }],
      errors: [],
    },
  });
  assert.match(report, /web\/other\.js:42/);
  assert.match(report, /needs_human_review/);
  assert.match(report, /not matched to the parsed merge-base diff/);
});

test("triage judges only the finding statement and never labels unproven code guarded", () => {
  const concat = triageReport({ changedFiles: { "production-source/web/ui.js": 'el.innerHTML = "<b>" + user + "</b>";\n' } });
  assert.match(concat, /### 1\. DOM HTML sink/);
  assert.doesNotMatch(concat, /DOM HTML sink — `guarded`/);
  assert.match(concat, /DOM HTML sink — `likely_reachable`/);

  const neighbour = triageReport({
    baseFiles: { "web/ui.js": 'other.innerHTML = "";\n' },
    changedFiles: { "web/ui.js": 'other.innerHTML = "";\nel.innerHTML = location.search;\n' },
  });
  assert.match(neighbour, /DOM HTML sink/);
  assert.doesNotMatch(neighbour, /DOM HTML sink — `guarded`/);

  const handler = [
    "export default {",
    "  async fetch(request) {",
    "    const account = await accountForRequest(request);",
    '    if (!account) return new Response("Sign-in required", { status: 401 });',
    '    if (!Number.isInteger(Number(id))) return new Response("bad", { status: 400 });',
    '    db.prepare("SELECT 1").run();',
    "  }",
    "};",
    "",
  ];
  const changedHandler = [...handler];
  changedHandler.splice(6, 0, "    db.prepare(`DELETE FROM t WHERE id = ${id}`).run();");
  const sqlNeighbour = triageReport({
    baseFiles: { "production-source/src/handler.js": handler.join("\n") },
    changedFiles: { "production-source/src/handler.js": changedHandler.join("\n") },
  });
  assert.match(sqlNeighbour, /D1\/SQL query — `likely_reachable`/);
  assert.doesNotMatch(sqlNeighbour, /D1\/SQL query — `guarded`/);

  const helper = triageReport({
    changedFiles: {
      "production-source/src/helper.js": "export function remove(id) {\n  db.prepare(`DELETE FROM t WHERE id = ${id}`).run();\n}\n",
    },
  });
  assert.match(helper, /needs_human_review/);
  assert.doesNotMatch(helper, /— `unreachable`/);
});

test("triage sink scan does not skip comment-prefixed or regex-like lines", () => {
  const report = triageReport({
    changedFiles: {
      "web/ui.js": "/**/ el.innerHTML = location.search;\neval(userInput); // regex: test\n",
    },
  });
  assert.match(report, /web\/ui\.js:1/);
  assert.match(report, /web\/ui\.js:2/);
  assert.match(report, /Findings: 2/);
});

test("triage report replaces backticks in names and grows code fences", () => {
  const report = triageReport({
    changedFiles: {
      "web/we`ird.js": "el.innerHTML = x;\n",
      "web/tick.js": 'eval("```");\n',
    },
  });
  assert.doesNotMatch(report, /we`ird\.js/);
  assert.match(report, /we'ird\.js/);
  assert.match(report, /````text/);
});

test("triage guarded label needs proof on the finding statement itself", () => {
  for (const line of [
    "el.innerHTML = `<b>${esc(a) + raw(b)}</b>`;",
    "el.innerHTML = `<b>${esc(a) || (b)}</b>`;",
  ]) {
    const report = triageReport({ changedFiles: { "production-source/web/ui.js": `${line}\n` } });
    assert.match(report, /DOM HTML sink/);
    assert.doesNotMatch(report, /DOM HTML sink — `guarded`/);
  }
  const safeHtml = triageReport({ changedFiles: { "production-source/web/ui.js": "el.innerHTML = `<b>${esc(a)}</b>`;\n" } });
  assert.match(safeHtml, /DOM HTML sink — `guarded`/);

  const sqlHandler = (added) => {
    const base = [
      "export default {",
      "  async fetch(request) {",
      "    const account = await accountForRequest(request);",
      '    if (!account) return new Response("Sign-in required", { status: 401 });',
      '    if (!Number.isInteger(Number(id))) return new Response("bad", { status: 400 });',
      "  }",
      "};",
      "",
    ];
    const changed = [...base];
    changed.splice(5, 0, `    ${added}`);
    return triageReport({
      baseFiles: { "production-source/src/handler.js": base.join("\n") },
      changedFiles: { "production-source/src/handler.js": changed.join("\n") },
    });
  };
  for (const line of [
    'env.DB.prepare(q + id).first("count");',
    'env.DB.prepare(makeSql(id)).bind("x").run();',
    'env.DB.prepare(sql).bind("x").run();',
  ]) {
    const report = sqlHandler(line);
    assert.match(report, /D1\/SQL query/);
    assert.doesNotMatch(report, /D1\/SQL query — `guarded`/);
  }
  const safeSql = sqlHandler('env.DB.prepare("SELECT 1").first();');
  assert.match(safeSql, /D1\/SQL query — `guarded`/);

  for (const guardLine of [
    '    if (!allowedOrigins.includes(origin)) return new Response("Forbidden", { status: 403 });',
    '    if (typeof payload === "string") return new Response("bad", { status: 400 });',
  ]) {
    const report = triageReport({
      changedFiles: {
        "production-source/src/webhook.js": [
          "export default {",
          "  async fetch(request) {",
          guardLine,
          "    handleWebhook(payload);",
          '    return new Response("ok");',
          "  }",
          "};",
          "",
        ].join("\n"),
      },
    });
    assert.match(report, /Webhook \/ signed notification handler/);
    assert.doesNotMatch(report, /Webhook \/ signed notification handler — `guarded`/);
    assert.match(report, /Webhook \/ signed notification handler — `needs_human_review`/);
  }

  const token = triageReport({
    changedFiles: {
      "production-source/src/token.js": [
        "export default {",
        "  async fetch(request) {",
        "    const account = await accountForRequest(request);",
        '    if (!account) return new Response("Sign-in required", { status: 401 });',
        "    return new Response(refresh_token + hash);",
        "  }",
        "};",
        "",
      ].join("\n"),
    },
  });
  assert.match(token, /Auth \/ OAuth token handling/);
  assert.doesNotMatch(token, /Auth \/ OAuth token handling — `guarded`/);
  assert.match(token, /Auth \/ OAuth token handling — `needs_human_review`/);
});

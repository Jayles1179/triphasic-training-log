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

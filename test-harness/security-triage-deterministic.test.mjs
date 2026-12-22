import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SCRIPT = path.join(ROOT, "scripts", "reachability-triage.mjs");
const WORKFLOW = path.join(ROOT, ".github", "workflows", "security-reachability-triage.yml");

test("security triage is deterministic-only and ignores dummy provider keys", () => {
  const temp = mkdtempSync(path.join(os.tmpdir(), "cga-security-triage-"));
  try {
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
      env: {
        ...process.env,
        ANTHROPIC_API_KEY: "sk-ant-dummy",
        OPENAI_API_KEY: "sk-openai-dummy",
      },
    });

    assert.equal(result.status, 0, result.stderr);
    const report = readFileSync(outputPath, "utf8");
    assert.match(report, /^<!-- security-triage-agent -->/);
    assert.match(report, /deterministic-only/);
    assert.match(report, /no external AI API calls/);
    assert.doesNotMatch(report, /LLM-assisted|LLM enrichment|unexpected network call/);
    assert.doesNotMatch(result.stderr, /unexpected network call/);
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("security triage script and workflow contain no paid AI API calls or key injection", () => {
  const script = readFileSync(SCRIPT, "utf8");
  const workflow = readFileSync(WORKFLOW, "utf8");
  assert.doesNotMatch(script, /api\.anthropic\.com|api\.openai\.com/);
  assert.doesNotMatch(script, /ANTHROPIC_API_KEY|OPENAI_API_KEY/);
  assert.doesNotMatch(workflow, /ANTHROPIC_API_KEY|OPENAI_API_KEY/);
  assert.doesNotMatch(workflow, /secrets\.[A-Z_]*API_KEY/);
  assert.doesNotMatch(workflow, /\bschedule\s*:/);
});

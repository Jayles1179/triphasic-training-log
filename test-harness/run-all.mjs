// Runs the whole slate: the local preview as a child process for the journal
// smoke, every *.check.mjs suite with `node`, every *.test.mjs suite with
// `node --test`, then journal-smoke.mjs. Exits non-zero if anything fails.
//
// Run from the repo root after building:
//   node production-source/scripts/build.mjs
//   node test-harness/run-all.mjs [filter]      (filter = substring of a suite name)
import { spawn, spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";

const root = new URL("../", import.meta.url).pathname;
const harness = root + "test-harness/";
const source = root + "production-source/";
const filter = process.argv[2] ?? "";
const PORT = 8765;

function startPreview() {
  return new Promise((resolve, reject) => {
    const child = spawn("node", ["../local-preview.mjs", String(PORT)], { cwd: source });
    let out = "";
    child.stdout.on("data", chunk => {
      out += chunk;
      if (out.includes(`http://127.0.0.1:${PORT}`)) resolve(child);
    });
    child.stderr.on("data", chunk => process.stderr.write(`[preview] ${chunk}`));
    child.on("exit", code => reject(new Error(`preview exited early (${code})`)));
    setTimeout(() => reject(new Error("preview did not start in time")), 10000);
  });
}

function run(label, args, cwd) {
  const started = Date.now();
  const result = spawnSync("node", args, { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  const ok = result.status === 0;
  const seconds = ((Date.now() - started) / 1000).toFixed(1);
  const passes = (result.stdout.match(/^PASS/gm) ?? []).length;
  const fails = (result.stdout.match(/^FAIL/gm) ?? []).length;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}  (${seconds}s${passes || fails ? `, ${passes} pass / ${fails} fail lines` : ""})`);
  if (!ok) console.log((result.stdout + result.stderr).split("\n").slice(-30).join("\n"));
  return ok;
}

const names = readdirSync(harness).filter(name => /\.(check|test)\.mjs$/.test(name)).sort()
  .filter(name => name.includes(filter));
const preview = filter && !"journal-smoke".includes(filter) ? null : await startPreview();
const results = [];
for (const name of names) {
  results.push([name, name.endsWith(".test.mjs") ?
    run(name, ["--test", name], harness) : run(name, [name], harness)]);
}
if (preview) {
  results.push(["journal-smoke.mjs", run("journal-smoke.mjs", ["journal-smoke.mjs"], root)]);
  preview.kill();
}
const failed = results.filter(([, ok]) => !ok);
console.log(`\n${results.length - failed.length}/${results.length} passed` +
  (failed.length ? ` — FAILED: ${failed.map(([name]) => name).join(", ")}` : ""));
process.exit(failed.length ? 1 : 0);

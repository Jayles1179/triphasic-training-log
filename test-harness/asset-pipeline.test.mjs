// Approved render integration pipeline (Barbell bench press and later assets).
// Runs only against a temporary copy of the catalog records so the real media
// and registries are never changed by this test.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = new URL("../", import.meta.url).pathname;
const SCRIPT = join(ROOT, "renderer/integrate-approved-render.py");
const fixtureBytes = readFileSync(join(ROOT, "production-source/media/cga-photo-dead-bug-9dbe1775.webp"));
const fixtureSha = createHash("sha256").update(fixtureBytes).digest("hex");
const target = "Bodyweight box squat";

function tempRepo() {
  const dir = mkdtempSync(join(tmpdir(), "cga-render-pipeline-"));
  mkdirSync(join(dir, "artifacts/render-intake"), { recursive: true });
  mkdirSync(join(dir, "production-source/web"), { recursive: true });
  writeFileSync(join(dir, "artifacts/missing-demos.json"),
    readFileSync(join(ROOT, "artifacts/missing-demos.json")));
  writeFileSync(join(dir, "artifacts/photo-quality-review.json"),
    readFileSync(join(ROOT, "artifacts/photo-quality-review.json")));
  writeFileSync(join(dir, "production-source/web/exercise-videos.js"),
    readFileSync(join(ROOT, "production-source/web/exercise-videos.js")));
  writeFileSync(join(dir, "artifacts/render-intake/test-approved.webp.b64"),
    fixtureBytes.toString("base64") + "\n");
  return dir;
}
function snapshot(dir) {
  return ["artifacts/missing-demos.json", "artifacts/photo-quality-review.json", "production-source/web/exercise-videos.js"]
    .map(path => readFileSync(join(dir, path), "utf8"));
}
function reviewRecord(manifest, overrides = {}) {
  const entry = manifest.entries.find(item => item.exercise === target);
  return {
    status: "PASS", reviewer: "Claude", review_date: "2026-12-23",
    review_note: "TEST FIXTURE ONLY: exact-key review record.",
    candidate: "artifacts/render-intake/test-approved.webp.b64",
    expected_sha256: fixtureSha, expected_bytes: fixtureBytes.length,
    exercise: entry.exercise, slug: entry.slug, cue: entry.cue,
    left: "Test left pose", right: "Test right pose", ...overrides,
  };
}
function run(dir, record, extra = []) {
  const input = join(dir, "review.json");
  writeFileSync(input, JSON.stringify({ assets: [record] }, null, 2));
  return execFileSync("python3", [SCRIPT, "--root", dir, "--input", input, ...extra], { encoding: "utf8" });
}

test("approved render updates only the exact key, keeps variants intact, and validates integrity", () => {
  const dir = tempRepo();
  try {
    const manifestBefore = JSON.parse(readFileSync(join(dir, "artifacts/missing-demos.json"), "utf8"));
    const entryBefore = manifestBefore.entries.find(item => item.exercise === target);
    const videosBefore = readFileSync(join(dir, "production-source/web/exercise-videos.js"), "utf8");
    const deadBugBefore = videosBefore.match(/^  "Dead bug": .*$/m)[0];
    const variantBefore = videosBefore.match(/^  "Heel tap dead bug": .*$/m)[0];

    const output = run(dir, reviewRecord(manifestBefore), ["--check"]);
    assert.match(output, new RegExp("CHECK " + target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    assert.equal(existsSync(join(dir, "production-source/media/cga-photo-" + entryBefore.slug + ".webp")), false);
    assert.deepEqual(snapshot(dir), [
      readFileSync(join(ROOT, "artifacts/missing-demos.json"), "utf8"),
      readFileSync(join(ROOT, "artifacts/photo-quality-review.json"), "utf8"),
      videosBefore,
    ]);

    const applied = run(dir, reviewRecord(manifestBefore));
    assert.match(applied, /Integrated 1 approved render/);
    const integratedBytes = readFileSync(join(dir, "production-source/media/cga-photo-" + entryBefore.slug + ".webp"));
    assert.deepEqual(integratedBytes, fixtureBytes);
    const manifestAfter = JSON.parse(readFileSync(join(dir, "artifacts/missing-demos.json"), "utf8"));
    const entryAfter = manifestAfter.entries.find(item => item.exercise === target);
    assert.equal(entryAfter.source, "original AI-generated photorealistic two-phase exercise demonstration");
    assert.equal(entryAfter.sha256, fixtureSha);
    assert.equal(entryAfter.bytes, fixtureBytes.length);
    assert.equal(entryAfter.width, 1200);
    assert.equal(entryAfter.height, 600);
    assert.equal(entryAfter.left, "Test left pose");
    assert.equal(entryAfter.right, "Test right pose");
    assert.match(entryAfter.photo_review.note, /TEST FIXTURE ONLY/);
    assert.equal(manifestAfter.entries.filter(item => item.exercise === target).length, 1);
    const quality = JSON.parse(readFileSync(join(dir, "artifacts/photo-quality-review.json"), "utf8"));
    assert.equal(quality.approved_for_staging.filter(item => item.exercise === target).length, 1);
    assert.equal(quality.approved_for_staging.find(item => item.exercise === target).sha256, fixtureSha);
    assert.equal(quality.remaining_procedural.some(item => item.exercise === target), false);
    assert.equal(quality.approved_for_staging.length + quality.remaining_procedural.length, manifestAfter.entries.length);
    const videosAfter = readFileSync(join(dir, "production-source/web/exercise-videos.js"), "utf8");
    const line = videosAfter.match(/^  "Bodyweight box squat": \{"slug":.*$/m)[0];
    const value = JSON.parse(line.replace(/^  "Bodyweight box squat": /, "").replace(/,$/, ""));
    assert.equal(value.slug, entryBefore.slug);
    assert.equal(value.left, "Test left pose");
    assert.equal(value.right, "Test right pose");
    assert.equal(value.width, 1200);
    assert.equal(value.height, 600);
    assert.match(value.alt, /Original CGA AI-generated photo guide: Bodyweight box squat/);
    assert.equal(videosAfter.match(/^  "Dead bug": .*$/m)[0], deadBugBefore);
    assert.equal(videosAfter.match(/^  "Heel tap dead bug": .*$/m)[0], variantBefore);
    assert.equal(videosAfter.includes("const cgaPhotorealDemos"), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("non-PASS, missing approval, wrong hash and wrong key fail closed without writing", () => {
  const dir = tempRepo();
  try {
    const manifest = JSON.parse(readFileSync(join(dir, "artifacts/missing-demos.json"), "utf8"));
    const before = snapshot(dir);
    for (const bad of [
      { status: "FAIL" },
      { reviewer: "" },
      { review_note: "" },
      { expected_sha256: "0".repeat(64) },
      { slug: "wrong-slug" },
      { exercise: "Dead bug" },
      { candidate: "artifacts/render-intake/missing.webp.b64" },
    ]) {
      assert.throws(() => run(dir, reviewRecord(manifest, bad)), /ERROR:/);
      assert.deepEqual(snapshot(dir), before, JSON.stringify(bad));
      assert.equal(existsSync(join(dir, "production-source/media")), false);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

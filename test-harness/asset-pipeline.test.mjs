// Approved render integration pipeline (Barbell bench press and later assets).
// Runs only against temporary copies so real media and registries are never changed.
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
function reviewRecord(manifest, overrides = {}, name = target) {
  const entry = manifest.entries.find(item => item.exercise === name);
  return {
    status: "PASS", reviewer: "Claude", review_date: "2026-12-23",
    review_note: "TEST FIXTURE ONLY: exact-key review record.",
    review_ref: "https://example.invalid/issues/111#issuecomment-test-fixture",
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
function headerOnlyWebp() {
  const payload = Buffer.concat([
    Buffer.from("VP8X"),
    Buffer.from([10, 0, 0, 0]),
    Buffer.alloc(4),
    Buffer.from([1199 & 255, (1199 >> 8) & 255, (1199 >> 16) & 255]),
    Buffer.from([599 & 255, (599 >> 8) & 255, (599 >> 16) & 255]),
  ]);
  const junk = Buffer.concat([Buffer.from("JUNK"), Buffer.from([1000, 0, 0, 0]), Buffer.alloc(1000)]);
  const body = Buffer.concat([Buffer.from("WEBP"), payload, junk]);
  const riff = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), body]);
  riff.writeUInt32LE(body.length, 4);
  return riff;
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
    assert.match(entryAfter.photo_review.review_ref, /issuecomment-test-fixture/);
    assert.equal(manifestAfter.entries.filter(item => item.exercise === target).length, 1);
    const quality = JSON.parse(readFileSync(join(dir, "artifacts/photo-quality-review.json"), "utf8"));
    assert.equal(quality.approved_for_staging.filter(item => item.exercise === target).length, 1);
    const approvedTarget = quality.approved_for_staging.find(item => item.exercise === target);
    assert.equal(approvedTarget.sha256, fixtureSha);
    assert.match(approvedTarget.review_ref, /issuecomment-test-fixture/);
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

test("non-PASS, missing approval/binding, wrong hash/key and header-only WebP fail closed without writing", () => {
  const dir = tempRepo();
  try {
    const manifest = JSON.parse(readFileSync(join(dir, "artifacts/missing-demos.json"), "utf8"));
    const badBytes = headerOnlyWebp();
    writeFileSync(join(dir, "artifacts/render-intake/header-only.webp.b64"),
      badBytes.toString("base64") + "\n");
    const before = snapshot(dir);
    for (const bad of [
      { status: "FAIL" },
      { reviewer: "" },
      { review_note: "" },
      { review_ref: "" },
      { expected_sha256: "" },
      { expected_sha256: undefined },
      { expected_bytes: null },
      { expected_bytes: undefined },
      { expected_sha256: "0".repeat(64) },
      { slug: "wrong-slug" },
      { exercise: "Dead bug" },
      { candidate: "artifacts/render-intake/missing.webp.b64" },
      {
        candidate: "artifacts/render-intake/header-only.webp.b64",
        expected_sha256: createHash("sha256").update(badBytes).digest("hex"),
        expected_bytes: badBytes.length,
      },
    ]) {
      assert.throws(() => run(dir, reviewRecord(manifest, bad)), /ERROR:/, JSON.stringify(bad));
      assert.deepEqual(snapshot(dir), before, JSON.stringify(bad));
      assert.equal(existsSync(join(dir, "production-source/media")), false);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("exact-name photoreal override is removed with the approved photo guide", () => {
  const dir = tempRepo();
  try {
    const manifest = JSON.parse(readFileSync(join(dir, "artifacts/missing-demos.json"), "utf8"));
    const videosBefore = readFileSync(join(dir, "production-source/web/exercise-videos.js"), "utf8");
    const blockBefore = videosBefore.match(/const cgaPhotorealDemos = Object\.freeze\(\{[\s\S]*?\}\);/)[0];
    assert.match(blockBefore, /^  "Hip thrust": "hip-thrust",$/m);
    const otherLine = blockBefore.split("\n").find(line => /^  "/.test(line) && !line.includes('"Hip thrust"'));
    assert.ok(otherLine);
    const output = run(dir, reviewRecord(manifest, {}, "Hip thrust"));
    assert.match(output, /removed photoreal override/);
    const videosAfter = readFileSync(join(dir, "production-source/web/exercise-videos.js"), "utf8");
    const blockAfter = videosAfter.match(/const cgaPhotorealDemos = Object\.freeze\(\{[\s\S]*?\}\);/)[0];
    assert.equal(blockAfter.includes('"Hip thrust": "hip-thrust"'), false);
    assert.equal(blockAfter.includes(otherLine), true);
    assert.match(videosAfter, /^  "Hip thrust": \{"slug":"hip-thrust-f8b4300d"/m);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("atomic_write stages all writes and restores originals when a later replace fails", () => {
  const dir = tempRepo();
  try {
    const manifestPath = join(dir, "artifacts/missing-demos.json");
    const qualityPath = join(dir, "artifacts/photo-quality-review.json");
    const originalManifest = readFileSync(manifestPath);
    const mediaPath = join(dir, "production-source/media/new.webp");
    const badPath = join(dir, "production-source/web/bad-target");
    mkdirSync(badPath);
    mkdirSync(join(dir, "production-source/media"));
    const script = `
import importlib.util
from pathlib import Path
from importlib.machinery import SourceFileLoader
mod = SourceFileLoader("integrate_render", ${JSON.stringify(SCRIPT)}).load_module()
try:
    mod.atomic_write([
        (Path(${JSON.stringify(mediaPath)}), b"new-media"),
        (Path(${JSON.stringify(manifestPath)}), b"changed-manifest"),
        (Path(${JSON.stringify(badPath)}), b"cannot-replace-directory"),
    ])
    raise AssertionError("expected failure")
except SystemExit as error:
    print(str(error))
`;
    const out = execFileSync("python3", ["-c", script], { encoding: "utf8" });
    assert.match(out, /rolled back/);
    assert.equal(readFileSync(manifestPath).equals(originalManifest), true);
    assert.equal(existsSync(mediaPath), false);
    assert.equal(existsSync(badPath), true);
    assert.equal(readFileSync(qualityPath, "utf8"), readFileSync(join(ROOT, "artifacts/photo-quality-review.json"), "utf8"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

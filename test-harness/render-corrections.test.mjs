// Approved corrected realistic renders (#111): Neutral-grip pulldown and
// Stability-ball hamstring curl, Claude intake PASS comment 8016464446.
// Prone Y raise later took its own approved photo guide (8302236925);
// Prone W raise and nearby variants stay out or unchanged.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import vm from "node:vm";
const root = new URL("../", import.meta.url);
const read = (p) => readFileSync(new URL(p, root), "utf8");
const manifest = JSON.parse(read("artifacts/missing-demos.json"));
const review = JSON.parse(read("artifacts/photo-quality-review.json"));
const ctx = vm.createContext({ console, URLSearchParams });
vm.runInContext(read("production-source/web/exercise-videos.js") + ";globalThis.api={exercisePhotorealFor,exerciseVideoURL,exerciseVideoEmbedURL,exerciseInlineDemoHTML,exercisePhotoFor};", ctx);
const api = ctx.api;
const integrated = [
  ["Neutral-grip pulldown", "neutral-grip-pulldown-927648ed", 19164, "b86ddf43456c5d32fa565889eaea7d75f6a6c50071c01541421cb86272edf8c2", "Reach up", "Pull to upper chest", "8016464446"],
  ["Stability-ball hamstring curl", "stability-ball-hamstring-curl-f5b24146", 17814, "309f97347c331174f89511316b5dc35aa46d46008d0073d9cd8e5dc83bcf1177", "Bridge, legs straight", "Curl ball in", "8016464446"],
];
test("corrected renders: exact keys, hashes and photo precedence", () => {
  for (const [name, slug, bytes, sha, left, right, ref] of integrated) {
    const entries = manifest.entries.filter((e) => e.exercise === name);
    assert.equal(entries.length, 1, name);
    const entry = entries[0];
    assert.equal(entry.slug, slug, name);
    assert.equal(entry.bytes, bytes, name);
    assert.equal(entry.sha256, sha, name);
    assert.equal(entry.source, "original AI-generated photorealistic two-phase exercise demonstration", name);
    assert.deepEqual([entry.width, entry.height], [1200, 600], name);
    assert.match(entry.photo_review.review_ref, new RegExp("issues/111#issuecomment-" + ref), name);
    const guide = api.exercisePhotoFor(name);
    assert.equal(guide.slug, slug, name);
    assert.equal(guide.left, left, name);
    assert.equal(guide.right, right, name);
    const path = `/cga-photo-${slug}.webp`;
    assert.equal(api.exerciseVideoURL(name), path, name);
    assert.equal(api.exerciseVideoEmbedURL(name), null, name);
    assert.equal(api.exercisePhotorealFor(name), null, name);
    const html = api.exerciseInlineDemoHTML(name);
    assert.ok(html.includes(path), name);
    assert.match(html, /Original CGA AI-generated photo guide/, name);
    assert.doesNotMatch(html, /youtube|<iframe|inline-demo--photoreal/i, name);
    const asset = readFileSync(new URL(entry.asset, root));
    assert.equal(asset.length, bytes, name);
    assert.equal(createHash("sha256").update(asset).digest("hex"), sha, name);
    const approved = review.approved_for_staging.find((r) => r.exercise === name);
    assert.ok(approved, name);
    assert.equal(approved.sha256, sha, name);
    assert.ok(!review.remaining_procedural.some((r) => r.exercise === name), name);
  }
});
test("Prone Y raise keeps later approved photo (8302236925) and nearby keys are not remapped", () => {
  const prone = manifest.entries.find((e) => e.exercise === "Prone Y raise");
  assert.equal(prone.sha256, "eef418d3cfa9b6f4a8c77ff71107c0d9288a6b1f43cbf332d41efbd2c486e1c8");
  assert.match(prone.photo_review?.review_ref || "", /8302236925/);
  assert.ok(!/8016464446/.test(prone.photo_review?.review_ref || ""));
  assert.equal(review.approved_for_staging.some((r) => r.exercise === "Prone Y raise" && /8016464446/.test(r.review_ref || "")), false);
  assert.notEqual(api.exerciseVideoURL("Cable lat pulldown"), api.exerciseVideoURL("Neutral-grip pulldown"));
  assert.notEqual(api.exerciseVideoURL("Lat pulldown"), api.exerciseVideoURL("Neutral-grip pulldown"));
  assert.notEqual(api.exerciseVideoURL("Stability-ball rollout"), api.exerciseVideoURL("Stability-ball hamstring curl"));
  assert.notEqual(api.exerciseVideoURL("Stability-ball back extension"), api.exerciseVideoURL("Stability-ball hamstring curl"));
  assert.notEqual(api.exerciseVideoURL("Prone W raise"), api.exerciseVideoURL("Prone Y raise"));
});

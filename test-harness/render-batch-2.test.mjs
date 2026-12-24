// Approved realistic render batch 2 (#111): 12 exact keys, Claude intake PASS
// comments 8015367443 (9 keys) and 8007888615 (3 keys). Rejected Prone Y raise,
// Neutral-grip pulldown, Stability-ball hamstring curl stay out.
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
const integrated = [["Chin-up", "chin-up-6eb2d1ea", 28430, "5041b399edbd935bf996a9601da1e6028f98629041b9dbf7dfc91efd4d0e13f8", "Hang", "Pull chin above bar", "8015367443"], ["DB overhead press", "db-overhead-press-b4109852", 25346, "dacaf46869d08956ea09c0c9a5b71afa97bf209372ce2bd01c76c668dc937e27", "Load at shoulder", "Press overhead", "8015367443"], ["Dumbbell overhead press", "dumbbell-overhead-press-1b3b23d2", 25346, "dacaf46869d08956ea09c0c9a5b71afa97bf209372ce2bd01c76c668dc937e27", "Load at shoulder", "Press overhead", "8015367443"], ["Dumbbell floor press", "dumbbell-floor-press-99504ce2", 36240, "69e454dd909481f812a27adc242bf126aa835082e88ed5ceffb395a7508f8299", "Lower to chest", "Press up", "8015367443"], ["Half-kneeling single-arm DB press", "half-kneeling-single-arm-db-press-0f44dab1", 36766, "c6907aecda18f76adfb088616bb9f336b5f8c19a80d7ad22d07d4568341d6f45", "Load at shoulder", "Press overhead", "8015367443"], ["Half-kneeling single-arm dumbbell press", "half-kneeling-single-arm-dumbbell-press-f3ae1c9e", 36766, "c6907aecda18f76adfb088616bb9f336b5f8c19a80d7ad22d07d4568341d6f45", "Load at shoulder", "Press overhead", "8015367443"], ["Med-ball chest throw", "med-ball-chest-throw-c5288546", 31736, "94b31540d2921b7ae39695fdd11fe11c1b388459fffdbcb9cd70c07d1937aa8c", "Ball at chest", "Pass forward", "8015367443"], ["Medicine-ball chest pass", "medicine-ball-chest-pass-6b3fd74c", 31736, "94b31540d2921b7ae39695fdd11fe11c1b388459fffdbcb9cd70c07d1937aa8c", "Ball at chest", "Pass forward", "8015367443"], ["Wall push-up", "wall-push-up-a00f0ec1", 19660, "4b1d902a54d87014e8223f3bea69ab95c7a52e91d243683f820880113d4605fa", "Arms straight", "Lower chest", "8015367443"], ["Double dumbbell front-rack carry", "double-dumbbell-front-rack-carry-ecd110c6", 31400, "4d1826d27d08fdd44caa258da2df1b7cb0e562e20e809c35068bd3ead84df3eb", "Set posture", "Walk tall", "8007888615"], ["Heel-dig bridge", "heel-dig-bridge-3f9fe043", 17556, "e5d8e0bbbf575b4c811a337e106abc5af7bba075fbb15ea68d235219f6e5020f", "Hips down", "Lift hips", "8007888615"], ["Landmine press", "landmine-press-addf8fd2", 16932, "b7d0be7a735fc73ca5e00285d3d0f601d0cd937544427b805832cfc4b4d52697", "Load at shoulder", "Press overhead", "8007888615"]];
test("batch 2 exact keys, hashes, photo precedence over pinned video", () => {
  for (const [name, slug, bytes, sha, left, right, ref] of integrated) {
    const entries = manifest.entries.filter((e) => e.exercise === name);
    assert.equal(entries.length, 1, name);
    const entry = entries[0];
    assert.equal(entry.slug, slug, name);
    assert.equal(entry.bytes, bytes, name);
    assert.equal(entry.sha256, sha, name);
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
    assert.doesNotMatch(html, /youtube|<iframe|inline-demo--photoreal/i, name);
    const asset = readFileSync(new URL(entry.asset, root));
    assert.equal(asset.length, bytes, name);
    assert.equal(createHash("sha256").update(asset).digest("hex"), sha, name);
    const approved = review.approved_for_staging.find((r) => r.exercise === name);
    assert.ok(approved, name);
    assert.equal(approved.sha256, sha, name);
  }
});
test("rejected renders stay out of batch 2", () => {
  for (const name of ["Prone Y raise", "Neutral-grip pulldown", "Stability-ball hamstring curl"]) {
    const entry = manifest.entries.find((e) => e.exercise === name);
    assert.ok(!entry || !/8015367443|8007888615/.test(entry.photo_review?.review_ref || ""), name);
    assert.equal(review.approved_for_staging.some((r) => r.exercise === name && /8015367443|8007888615/.test(r.review_ref || "")), false, name);
  }
});

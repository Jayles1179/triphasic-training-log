// Approved corrected realistic renders (#111): Suitcase hold and
// Supported single-leg calf raise, Claude intake PASS comment 8111996146 at
// candidate commit 258557ffcf2e3dcc3459a6c818e90264c282dc3c.
// The two rejected candidates from the same review (Band-assisted vertical
// jump or pogos, Slider hamstring curl) stay out, and nearby keys keep their
// own guides.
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
const REF = "8111996146";
const integrated = [
  ["Suitcase hold", "suitcase-hold-528d1076", 20596, "83d9daa0630e1cadbfbd4fed15e71f8ef4563962c3cf2076561d8be30cb12d55", "Right-hand hold", "Left-hand hold", "Keep your trunk tall and level and avoid leaning toward the load."],
  ["Supported single-leg calf raise", "supported-single-leg-calf-raise-2679f7a4", 27906, "9f258ab9eef33d24fa76ef3cc74ee51b0b1643425d37a44200b50fc9290ab85d", "Heel down", "Raise heel", "Rise through the ball of your foot and lower your heel with control."],
];
test("approved renders 8111996146: exact keys, hashes, labels and alt text", () => {
  for (const [name, slug, bytes, sha, left, right, cue] of integrated) {
    const entries = manifest.entries.filter((e) => e.exercise === name);
    assert.equal(entries.length, 1, name);
    const entry = entries[0];
    assert.equal(entry.slug, slug, name);
    assert.equal(entry.bytes, bytes, name);
    assert.equal(entry.sha256, sha, name);
    assert.equal(entry.source, "original AI-generated photorealistic two-phase exercise demonstration", name);
    assert.deepEqual([entry.width, entry.height], [1200, 600], name);
    assert.equal(entry.left, left, name);
    assert.equal(entry.right, right, name);
    assert.equal(entry.cue, cue, name);
    assert.match(entry.photo_review.review_ref, new RegExp("issues/111#issuecomment-" + REF), name);
    const guide = api.exercisePhotoFor(name);
    assert.deepEqual(guide, api.exercisePhotoFor(name), name);
    assert.equal(guide.slug, slug, name);
    assert.equal(guide.left, left, name);
    assert.equal(guide.right, right, name);
    assert.equal(guide.cue, cue, name);
    assert.equal(guide.alt, `Original CGA AI-generated photo guide: ${name}. Left: ${left}. Right: ${right}.`, name);
    assert.deepEqual([guide.width, guide.height], [1200, 600], name);
    const path = `/cga-photo-${slug}.webp`;
    assert.equal(api.exerciseVideoURL(name), path, name);
    assert.equal(api.exerciseVideoEmbedURL(name), null, name);
    assert.equal(api.exercisePhotorealFor(name), null, name);
    const html = api.exerciseInlineDemoHTML(name);
    assert.ok(html.includes(path), name);
    assert.ok(html.includes(`alt="Original CGA AI-generated photo guide: ${name}. Left: ${left}. Right: ${right}."`), name);
    assert.match(html, /Original CGA AI-generated photo guide/, name);
    assert.doesNotMatch(html, /youtube|<iframe|inline-demo--photoreal/i, name);
    const asset = readFileSync(new URL(entry.asset, root));
    assert.equal(asset.length, bytes, name);
    assert.equal(createHash("sha256").update(asset).digest("hex"), sha, name);
    const approved = review.approved_for_staging.find((r) => r.exercise === name);
    assert.ok(approved, name);
    assert.equal(approved.sha256, sha, name);
    assert.equal(approved.bytes, bytes, name);
    assert.match(approved.review_ref, new RegExp("issues/111#issuecomment-" + REF), name);
    assert.ok(!review.remaining_procedural.some((r) => r.exercise === name), name);
  }
});
test("templates and alternatives use the shared exact-name guide", () => {
  const sources = ["cycles.js", "swaps.js", "program-cobalt.js"].map((f) => read("production-source/web/" + f)).join("\n");
  for (const [name, slug, , , left, right] of integrated) {
    assert.ok(sources.includes(JSON.stringify(name)), name + " must stay in templates/alternatives");
    const guide = api.exercisePhotoFor(name);
    assert.equal(guide.slug, slug, name);
    assert.deepEqual([guide.left, guide.right], [left, right], name);
    assert.equal(api.exerciseVideoURL(name), `/cga-photo-${slug}.webp`, name);
  }
});
test("rejected 8111996146 candidates stay out and nearby keys are not remapped", () => {
  const rejected = [
    ["Band-assisted vertical jump or pogos", "band-assisted-vertical-jump-or-pogos-f968d70b", "ee9c3b89524da37097f375d5686796b386256fac8ea316481dba49e342c63e88"],
    ["Slider hamstring curl", "slider-hamstring-curl-5541de86", "4cfd925d35bc5eb1e5ed66151daf49321985a12e559d274c29e1d5be160b0b08"],
  ];
  for (const [name, slug, sha] of rejected) {
    const entry = manifest.entries.find((e) => e.exercise === name);
    assert.ok(entry, name);
    assert.equal(entry.slug, slug, name);
    assert.notEqual(entry.sha256, sha, name);
    assert.ok(!new RegExp(REF).test(entry.photo_review?.review_ref || ""), name);
    assert.equal(review.approved_for_staging.some((r) => r.exercise === name && new RegExp(REF).test(r.review_ref || "")), false, name);
    const asset = readFileSync(new URL(entry.asset, root));
    assert.equal(createHash("sha256").update(asset).digest("hex"), entry.sha256, name);
  }
  for (const neighbor of ["Suitcase carry", "Suitcase march", "Light suitcase carry", "Dumbbell suitcase carry", "Run + suitcase carry", "Standing calf raise", "Seated dumbbell calf raise", "Bent-knee calf raise", "Squat to calf raise", "Fast squat to calf raise"]) {
    const guide = api.exercisePhotoFor(neighbor);
    assert.ok(guide, neighbor);
    assert.notEqual(guide.slug, "suitcase-hold-528d1076", neighbor);
    assert.notEqual(guide.slug, "supported-single-leg-calf-raise-2679f7a4", neighbor);
  }
  assert.notEqual(api.exerciseVideoURL("Suitcase carry"), api.exerciseVideoURL("Suitcase hold"));
  assert.notEqual(api.exerciseVideoURL("Standing calf raise"), api.exerciseVideoURL("Supported single-leg calf raise"));
});

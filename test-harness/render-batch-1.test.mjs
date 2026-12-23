// First approved realistic render batch: Inverted row, Incline push-up, the shared
// walking guide for its 3 exact names, and Cable pull-through.
// Also guards the cleared-but-deferred face renders and rejected bench/hip thrust.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import vm from "node:vm";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const manifest = JSON.parse(read("artifacts/missing-demos.json"));
const review = JSON.parse(read("artifacts/photo-quality-review.json"));
const ctx = vm.createContext({ console, URLSearchParams });
vm.runInContext(
  read("production-source/web/exercise-videos.js") +
    ";globalThis.api={cgaPhotorealDemos,exercisePhotorealFor,exerciseVideoURL,exerciseVideoEmbedURL,exerciseInlineDemoHTML,exercisePhotoFor};",
  ctx,
);
const api = ctx.api;

function webp(data, name) {
  assert.equal(data.subarray(0, 4).toString(), "RIFF", name);
  assert.equal(data.subarray(8, 12).toString(), "WEBP", name);
  assert.equal(data.readUInt32LE(4) + 8, data.length, name);
  let position = 12;
  let image = null;
  let canvas = null;
  let staticChunk = false;
  while (position + 8 <= data.length) {
    const tag = data.subarray(position, position + 4).toString();
    const size = data.readUInt32LE(position + 4);
    const start = position + 8;
    assert.ok(start + size <= data.length, name + " truncated chunk");
    if (tag === "VP8X") {
      canvas = [1 + data.readUIntLE(start + 4, 3), 1 + data.readUIntLE(start + 7, 3)];
    } else if (tag === "ANIM" || tag === "ANMF") {
      assert.fail(name + " must be a static WebP, not animated");
    } else if (tag === "VP8 ") {
      assert.equal(data.subarray(start + 3, start + 6).toString("hex"), "9d012a", name);
      image = [data.readUInt16LE(start + 6) & 0x3fff, data.readUInt16LE(start + 8) & 0x3fff];
      staticChunk = true;
    } else if (tag === "VP8L") {
      assert.equal(data[start], 0x2f, name);
      const bits = data.readUInt32LE(start + 1);
      image = [(bits & 0x3fff) + 1, ((bits >>> 14) & 0x3fff) + 1];
      staticChunk = true;
    }
    position = start + size + (size % 2);
  }
  assert.ok(staticChunk, name + " needs a VP8 or VP8L raster chunk");
  if (canvas) assert.deepEqual(canvas, image, name);
  return image;
}

const integrated = [
  ["Inverted row", "inverted-row-d43b218a", 95730, "91bc1a66e583fbe07af3f8d80e74fc725abb12937b072ec69fb24f4303769e00", "Arms extended", "Pull chest up"],
  ["Incline push-up", "incline-push-up-ccc9948b", 65328, "407e7c89fafdedb4f75a145932fd7d30bdb6ecb0dbdb3b6dcdefbfbff4b2af1f", "Arms straight", "Lower chest"],
  ["Easy walk", "easy-walk-b3fcd89e", 58400, "47fbebfb36b500121927a5dbd133a7ef73e9a72515ede18c730e4b27f86242c3", "First stride", "Next stride"],
  ["Steady brisk walk", "steady-brisk-walk-618d327b", 58400, "47fbebfb36b500121927a5dbd133a7ef73e9a72515ede18c730e4b27f86242c3", "First stride", "Next stride"],
  ["Recovery walk", "recovery-walk-25f22f40", 58400, "47fbebfb36b500121927a5dbd133a7ef73e9a72515ede18c730e4b27f86242c3", "First stride", "Next stride"],
  ["Cable pull-through", "cable-pull-through-19646e03", 62148, "1fcfbe2cf0d43c187aa6e11879ffee90532894a59790670932457f09f6c09260", "Hinge at hips", "Stand tall"],
];
const reviewRef = "issues/111#issuecomment-7981231580";

test("approved batch uses exact keys, files, dimensions, hashes and photo-guide precedence", () => {
  for (const [name, slug, bytes, sha, left, right] of integrated) {
    const entries = manifest.entries.filter((entry) => entry.exercise === name);
    assert.equal(entries.length, 1, name);
    const entry = entries[0];
    assert.equal(entry.slug, slug, name);
    assert.equal(entry.source, "original AI-generated photorealistic two-phase exercise demonstration", name);
    assert.equal(entry.bytes, bytes, name);
    assert.equal(entry.sha256, sha, name);
    assert.deepEqual([entry.width, entry.height], [1200, 600], name);
    assert.equal(entry.left, left, name);
    assert.equal(entry.right, right, name);
    assert.match(entry.photo_review.review_ref, new RegExp(reviewRef), name);

    const guide = api.exercisePhotoFor(name);
    assert.equal(guide.slug, slug, name);
    assert.equal(guide.left, left, name);
    assert.equal(guide.right, right, name);
    assert.equal(guide.width, 1200, name);
    assert.equal(guide.height, 600, name);
    assert.match(guide.alt, /Original CGA AI-generated photo guide/, name);

    const path = `/cga-photo-${slug}.webp`;
    assert.equal(api.exerciseVideoURL(name), path, name);
    assert.equal(api.exerciseVideoEmbedURL(name), null, name);
    assert.equal(api.exercisePhotorealFor(name), null, name);
    const html = api.exerciseInlineDemoHTML(name);
    assert.ok(html.includes(path), name);
    assert.match(html, /width="1200" height="600"/, name);
    assert.doesNotMatch(html, /youtube|<iframe|inline-demo--photoreal/i, name);

    const asset = readFileSync(new URL(entry.asset, root));
    assert.equal(asset.length, bytes, name);
    assert.equal(createHash("sha256").update(asset).digest("hex"), sha, name);
    assert.deepEqual(webp(asset, name), [1200, 600], name);

    const approved = review.approved_for_staging.find((row) => row.exercise === name);
    assert.ok(approved, name);
    assert.equal(approved.slug, slug, name);
    assert.equal(approved.sha256, sha, name);
    assert.equal(approved.bytes, bytes, name);
    assert.match(approved.review_ref, new RegExp(reviewRef), name);
    assert.equal(review.remaining_procedural.some((row) => row.exercise === name), false, name);
  }
});

test("nearby variants and other walking entries are not remapped", () => {
  const untouched = [
    ["Easy walk outdoors", "easy-walk-outdoors-a25ff349"],
    ["Easy treadmill walk", "easy-treadmill-walk-88d783b0"],
    ["Treadmill walk", "treadmill-walk-47fa31df"],
    ["Brisk treadmill walk", "brisk-treadmill-walk-5537459c"],
    ["Tempo inverted row", "tempo-inverted-row-da763830"],
    ["Fast incline push-up", "fast-incline-push-up-9485f10a"],
    ["Tempo incline push-up", "tempo-incline-push-up-27383948"],
    ["Band pull-through", "band-pull-through-ac308d37"],
  ];
  const integratedUrls = new Set(integrated.map(([, slug]) => `/cga-photo-${slug}.webp`));
  for (const [name, slug] of untouched) {
    const url = api.exerciseVideoURL(name);
    assert.equal(integratedUrls.has(url), false, name);
    if (!api.exercisePhotorealFor(name)) {
      assert.equal(url, `/cga-photo-${slug}.webp`, name);
    }
  }
});

test("deferred face renders and rejected bench/hip thrust stay out of this batch", () => {
  const deferred = [
    ["Bodyweight box squat", "bodyweight-box-squat-c85efe7f", "10de1131f304d99d4ca5fd6441304dbf9e06c1712acc6a15123422b4b2b5ad91"],
    ["Bodyweight squat", "bodyweight-squat-52021c0b", "df59b9deccc24a8c0bfcd4bb6824a3d5cefa0eb375c684a1d049bca87d22833f"],
    ["Lat pulldown", "lat-pulldown-8a9f60a3", "9b8ccb1f4e06163ce75f8b0cfdb3e4bf21b3b98e1fc9270c0072f5e7fd857525"],
    ["Pallof press", "pallof-press-76481480", "f4fb5b5836ba58dc37078bb37f38139dba05833572dc61ffcbdecd245006dc0f"],
    ["Prone W raise", "prone-w-raise-fd498ff2", "efc562e9ab7561bdea8aadb2148454e674373735913c9b7722604d75bcc54756"],
  ];
  for (const [name, slug, stagedSha] of deferred) {
    const entry = manifest.entries.find((row) => row.exercise === name);
    assert.equal(entry.slug, slug, name);
    assert.notEqual(entry.source, "original AI-generated photorealistic two-phase exercise demonstration", name);
    assert.notEqual(entry.sha256, stagedSha, name);
    assert.equal(review.remaining_procedural.some((row) => row.exercise === name), true, name);
    assert.equal(review.approved_for_staging.some((row) => row.exercise === name), false, name);
  }
  const deadliftChecks = [
    ["Kettlebell deadlift", "efdf97451a25f28251dc80ac58f0663495e03b5279e18d7007774a4bf107769f", "b3b19a656e9e2aa1ae2c1e862a6ae3a43c86a1e49c0b240d7b2336c0c74db84f"],
    ["Dumbbell deadlift", "89ee14e427fe4f6ca51fd72b8b45be1d1dcf5f6973fb6ba35ae55bbda0960d54", "6e8574f2ce20c835c5fdc3e5c610220790789851bfb36b0e7a09c95e1a44a761"],
  ];
  for (const [name, currentSha, stagedSha] of deadliftChecks) {
    const entry = manifest.entries.find((row) => row.exercise === name);
    assert.equal(entry.sha256, currentSha, name);
    assert.notEqual(entry.sha256, stagedSha, name);
  }
  assert.equal(api.exercisePhotorealFor("Hip thrust"), "hip-thrust");
  assert.equal(api.exerciseVideoURL("Hip thrust"), "/cga-photoreal-hip-thrust.mp4");
  assert.equal(api.exercisePhotorealFor("Barbell bench press"), null);
  for (const name of ["Hip thrust", "Barbell bench press"]) {
    const entry = manifest.entries.find((row) => row.exercise === name);
    assert.notEqual(entry.sha256, "fa8a97d54d36ff9eb51f89b0171eee4a4282d28036cc752e21733835884f5b4d", name);
    assert.notEqual(entry.sha256, "deac2c669bec8659c0ef53f9d92bca95ca70dd33d65e332ac31580429cf007e8", name);
  }
});

// Approved #111 batch of three realistic photo guides integrated on top of
// main 77d7f13a0c6d95579776187142f3beea057b0e80. Exact approved bytes only;
// nearby keys are never remapped and superseded hashes stay on hold.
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
vm.runInContext(
  read("production-source/web/exercise-videos.js") +
    ";globalThis.api={exerciseDemoHolds,exerciseDemoHeld,exercisePhotorealFor,cgaPhotorealDemos,exerciseVideoURL,exerciseVideoEmbedURL,exercisePhotoFor,exerciseInlineDemoHTML,exerciseVideoLink,exerciseVideoButtonHTML};",
  ctx,
);
const api = ctx.api;
const REF = (id) => `https://github.com/Jayles1179/triphasic-training-log/issues/111#issuecomment-${id}`;
const SOURCE = "original AI-generated photorealistic two-phase exercise demonstration";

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
  ["Half-kneeling cable Pallof press", "half-kneeling-cable-pallof-press-9e256638", 29656, "becaef0b905147a1a7c498dc807cd164e8f5f903fb07d3cb6786d098e0d0a2b9", "Handle close", "Press straight out", "Do not let the cable or band rotate your trunk."],
  ["Dumbbell pullover", "dumbbell-pullover-ba471250", 23254, "4ea0f9057d8e3048f0692715db351bd061113fb279853a969748ef3cb57880df", "Load over chest", "Lower behind head", "Keep ribs down and elbows slightly bent; return the weight over your chest."],
  ["Decline push-up", "decline-push-up-4aeb8698", 20942, "6c3bc84ab8c28d2cb6b9928c575536593077ccd47b77255073f3c4c97d569454", "Arms straight", "Lower chest", "Keep your trunk braced as a unit and lower with control."],
];
const SUPERSEDED = [
  "966d6556aefc50e931257f6f9a98ed5dce82b9c4b04f83c70ab2115f40a09ae9",
  "3e94dee9dcba3046e3c4583f23588cc0912afc77ba91204d7236215f490406e0",
  "019cf0fc6ba092ddb8ac173b8324e7290fb24b8babea0972dc47bebf19611466",
];

test("3 approved photo guides: exact keys, hashes, labels, cues, review records and alt text", () => {
  for (const [name, slug, bytes, sha, left, right, cue] of integrated) {
    const entries = manifest.entries.filter((e) => e.exercise === name);
    assert.equal(entries.length, 1, name);
    const entry = entries[0];
    assert.equal(entry.slug, slug, name);
    assert.equal(entry.bytes, bytes, name);
    assert.equal(entry.sha256, sha, name);
    assert.equal(entry.source, SOURCE, name);
    assert.deepEqual([entry.width, entry.height], [1200, 600], name);
    assert.equal(entry.left, left, name);
    assert.equal(entry.right, right, name);
    assert.equal(entry.cue, cue, name);
    assert.equal(entry.photo_review.review_ref, REF("8234459031"), name);
    assert.equal(entry.photo_review.date, "2026-12-31", name);
    assert.equal(entry.photo_review.method, "individual visual inspection and independent review by Claude", name);
    assert.match(entry.photo_review.note, /Claude exact-hash PASS/, name);
    assert.equal(entry.asset, `production-source/media/cga-photo-${slug}.webp`, name);

    const guide = api.exercisePhotoFor(name);
    assert.ok(guide, name);
    assert.equal(guide.slug, slug, name);
    assert.equal(guide.left, left, name);
    assert.equal(guide.right, right, name);
    assert.equal(guide.cue, cue, name);
    assert.equal(guide.alt, `Original CGA AI-generated photo guide: ${name}. Left: ${left}. Right: ${right}.`, name);
    assert.match(guide.alt, /AI-generated photo guide/, name);
    assert.doesNotMatch(guide.alt, /illustration/i, name);
    assert.deepEqual([guide.width, guide.height], [1200, 600], name);

    const path = `/cga-photo-${slug}.webp`;
    assert.equal(api.exerciseVideoURL(name), path, name);
    assert.equal(api.exerciseVideoEmbedURL(name), null, name);
    assert.equal(api.exercisePhotorealFor(name), null, name);
    const html = api.exerciseInlineDemoHTML(name);
    assert.ok(html.includes(path), name);
    assert.ok(html.includes(`alt="Original CGA AI-generated photo guide: ${name}. Left: ${left}. Right: ${right}."`), name);
    assert.match(html, /width="1200" height="600"/, name);
    assert.match(html, /AI-generated photo guide/, name);
    assert.doesNotMatch(html, /illustration|youtube|<iframe|inline-demo--photoreal|Visual guide under review/i, name);

    const asset = readFileSync(new URL(entry.asset, root));
    assert.equal(asset.length, bytes, name);
    assert.equal(createHash("sha256").update(asset).digest("hex"), sha, name);
    assert.deepEqual(webp(asset, name), [1200, 600], name);

    const approved = review.approved_for_staging.find((r) => r.exercise === name);
    assert.ok(approved, name);
    assert.equal(approved.slug, slug, name);
    assert.equal(approved.sha256, sha, name);
    assert.equal(approved.bytes, bytes, name);
    assert.equal(approved.review_ref, REF("8234459031"), name);
    assert.match(approved.note, /Claude exact-hash PASS/, name);
    assert.ok(!review.remaining_procedural.some((r) => r.exercise === name), name);
  }
  for (const sha of SUPERSEDED) {
    assert.ok(!manifest.entries.some((e) => e.sha256 === sha), "superseded bytes stay out");
    assert.ok(!review.approved_for_staging.some((r) => r.sha256 === sha), "superseded approval stays out");
  }
});

test("nearby movement keys stay on their own media and photoreal reels stay unchanged", () => {
  const pairs = [
    ["Half-kneeling cable Pallof press", "Cable Pallof press"],
    ["Half-kneeling cable Pallof press", "Band Pallof press"],
    ["Half-kneeling cable Pallof press", "Pallof press"],
    ["Dumbbell pullover", "Band pull-apart"],
    ["Decline push-up", "Incline push-up"],
    ["Decline push-up", "Hand-release push-up"],
    ["Decline push-up", "Push-up"],
  ];
  for (const [name, neighbor] of pairs) {
    assert.notEqual(api.exerciseVideoURL(name), api.exerciseVideoURL(neighbor), `${name} / ${neighbor}`);
  }
  for (const [name] of integrated) {
    assert.equal(api.exerciseDemoHeld(name), false, name);
    assert.equal(api.exercisePhotorealFor(name), null, name);
    assert.match(api.exerciseVideoButtonHTML(name), /View poses/, name);
  }
});

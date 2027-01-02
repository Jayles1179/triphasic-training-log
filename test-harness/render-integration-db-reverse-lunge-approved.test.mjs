// Approved #111 media batch of one realistic photo guide integrated on top of
// main 14293f01. Exact approved bytes only; FAILed, superseded and old
// illustration bytes stay out and nearby keys are never remapped. Claude
// exact-hash PASS is issue #111 comment 8310727308; the FAILed side plank
// bytes d1154252 stay out.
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
const REF = "https://github.com/Jayles1179/triphasic-training-log/issues/111#issuecomment-8310727308";
const SOURCE = "original AI-generated photorealistic two-phase exercise demonstration";
const NAME = "DB reverse lunge";
const SLUG = "db-reverse-lunge-69d273b2";
const BYTES = 24110;
const SHA = "a6d76ebbfcb204fd912de71e6632decae30b2f5a7de8325bc09de9c74fbce9bc";
const LEFT = "Stand";
const RIGHT = "Lower";
const CUE = "Keep stable foot contact on the front leg; lower with the front knee tracking over the foot.";
const ALT = `AI-generated photo guide: ${NAME}. Left: ${LEFT}. Right: ${RIGHT}.`;
const OLD_ILLUSTRATION_SHA = "39f8b7504c277cc77129608d61b8e0be5dbdf282d457e4ee31290280105c7f60";
const EXCLUDED = [
  "d1154252",
  "d860123b",
  "d232d3cb",
  "cafd2ab5",
  "c06e0328",
  "d9d4e4ff",
  "d34f5aff",
  "e3e8ee6a",
  "b465df13",
  "3fbec033",
  "09913a5b",
];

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

test("DB reverse lunge approved photo guide: exact key, hash, labels, cue, review record and alt text", () => {
  const entries = manifest.entries.filter((e) => e.exercise === NAME);
  assert.equal(entries.length, 1);
  const entry = entries[0];
  assert.equal(entry.slug, SLUG);
  assert.equal(entry.bytes, BYTES);
  assert.equal(entry.sha256, SHA);
  assert.equal(entry.source, SOURCE);
  assert.deepEqual([entry.width, entry.height], [1200, 600]);
  assert.equal(entry.left, LEFT);
  assert.equal(entry.right, RIGHT);
  assert.equal(entry.cue, CUE);
  assert.equal(entry.asset, `production-source/media/cga-photo-${SLUG}.webp`);
  assert.equal(entry.photo_review.review_ref, REF);
  assert.equal(entry.photo_review.date, "2027-01-02");
  assert.equal(entry.photo_review.method, "individual visual inspection and independent review by Claude");
  assert.match(entry.photo_review.note, /Claude exact-hash PASS/);

  const guide = api.exercisePhotoFor(NAME);
  assert.ok(guide);
  assert.equal(guide.slug, SLUG);
  assert.equal(guide.left, LEFT);
  assert.equal(guide.right, RIGHT);
  assert.equal(guide.cue, CUE);
  assert.equal(guide.alt, ALT);
  assert.match(guide.alt, /^AI-generated photo guide: DB reverse lunge\. Left: Stand\. Right: Lower\.$/);
  assert.doesNotMatch(guide.alt, /illustration/i);
  assert.deepEqual([guide.width, guide.height], [1200, 600]);

  const path = `/cga-photo-${SLUG}.webp`;
  assert.equal(api.exerciseVideoURL(NAME), path);
  assert.equal(api.exerciseVideoEmbedURL(NAME), null);
  assert.equal(api.exercisePhotorealFor(NAME), null);
  assert.equal(api.exerciseDemoHeld(NAME), false);
  const html = api.exerciseInlineDemoHTML(NAME);
  assert.ok(html.includes(path));
  assert.ok(html.includes(`alt="${ALT}"`));
  assert.match(html, /width="1200" height="600"/);
  assert.match(html, /AI-generated photo guide/);
  assert.ok(html.includes(`<span>${LEFT}</span><span>${RIGHT}</span>`));
  assert.ok(html.includes(`<figcaption>${CUE}</figcaption>`));
  assert.doesNotMatch(html, /illustration|youtube|<iframe|inline-demo--photoreal|Visual guide under review/i);
  assert.match(api.exerciseVideoButtonHTML(NAME), /View poses/);

  const asset = readFileSync(new URL(entry.asset, root));
  assert.equal(asset.length, BYTES);
  assert.equal(createHash("sha256").update(asset).digest("hex"), SHA);
  assert.deepEqual(webp(asset, NAME), [1200, 600]);

  const approved = review.approved_for_staging.find((r) => r.exercise === NAME);
  assert.ok(approved);
  assert.equal(approved.slug, SLUG);
  assert.equal(approved.sha256, SHA);
  assert.equal(approved.bytes, BYTES);
  assert.equal(approved.review_ref, REF);
  assert.match(approved.note, /Claude exact-hash PASS/);
  assert.ok(!review.remaining_procedural.some((r) => r.exercise === NAME));
});

test("failed, superseded and old illustration bytes stay out and nearby keys are not remapped", () => {
  for (const sha of EXCLUDED) {
    assert.ok(!manifest.entries.some((e) => (e.sha256 || "").startsWith(sha)), sha);
    assert.ok(!review.approved_for_staging.some((r) => (r.sha256 || "").startsWith(sha)), sha);
  }
  assert.ok(!manifest.entries.some((e) => e.exercise === NAME && e.sha256 === OLD_ILLUSTRATION_SHA), "old DB reverse lunge illustration hash stays out");
  assert.ok(!review.approved_for_staging.some((r) => r.exercise === NAME && r.sha256 === OLD_ILLUSTRATION_SHA));
  for (const neighbor of ["Dumbbell reverse lunge", "Bodyweight reverse lunge", "Goblet reverse lunge", "Supported reverse lunge", "Reverse lunges + engine"]) {
    assert.notEqual(api.exerciseVideoURL(neighbor), api.exerciseVideoURL(NAME), neighbor);
  }
  const dumbbell = manifest.entries.find((e) => e.exercise === "Dumbbell reverse lunge");
  assert.equal(dumbbell.sha256, OLD_ILLUSTRATION_SHA);
  assert.notEqual(manifest.entries.find((e) => e.exercise === NAME).slug, dumbbell.slug);
});

test("FORGED and TONE prescribe DB reverse lunge with the approved photo guide", () => {
  const forged = read("production-source/web/program.js");
  const tone = read("production-source/web/program-megan.js");
  assert.ok(forged.includes('"DB reverse lunge"'), "FORGED (triphasic, program.js) prescribes DB reverse lunge");
  assert.ok(tone.includes('"DB reverse lunge"'), "TONE (megan, program-megan.js) prescribes DB reverse lunge");
  for (const [label, source] of [["FORGED", forged], ["TONE", tone]]) {
    const card = api.exerciseInlineDemoHTML(NAME);
    assert.ok(card.includes(`/cga-photo-${SLUG}.webp`), `${label} card uses the approved photo`);
    assert.ok(card.includes(`alt="${ALT}"`), `${label} card uses the approved alt text`);
    assert.ok(card.includes(`<span>${LEFT}</span><span>${RIGHT}</span>`), `${label} card shows the labels`);
    assert.ok(card.includes(`<figcaption>${CUE}</figcaption>`), `${label} card shows the cue`);
    assert.match(source, /"lunge"\s*,\s*"DB reverse lunge"|"DB reverse lunge"/, label);
  }
});

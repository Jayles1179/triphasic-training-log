// Approved #111 batch of four realistic photo guides integrated on top of
// main cabb7445. Exact approved bytes only; FAILed and superseded hashes stay
// out and nearby keys are never remapped. The Nordic curl negatives rights
// hold was cleared in issue #111 comment 8297316790.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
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
const OLD_ILLUSTRATION_SOURCE = "authored original 3D exercise pose pair";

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
  ["Barbell bench press", "barbell-bench-press-1e520ed3", 73534, "8c18152ac77faab5b88af69be8d128ce91042b31345f9cd61590b22d24bf9b81", "Lower to chest", "Press up", "Lower the load with control and press above your chest without bouncing."],
  ["Bodyweight box squat", "bodyweight-box-squat-c85efe7f", 112444, "33fca191e149e2f9580203b04a291d1154358756072cd5042b7f06cdeb52964c", "Stand tall", "Lower under control", "Keep your feet planted, brace, and sit between your hips; stand tall again."],
  ["Box squat", "box-squat-3bbb3606", 58836, "fa4af5cd8e82917366aea659475f28c2f82eab070994984cee2740a295b433b4", "Stand tall", "Lower under control", "Keep your feet planted, brace, and sit between your hips; stand tall again."],
  ["Nordic curl negatives", "nordic-curl-negatives-8e10e596", 30602, "5c647c8862471662699e8560d3546251922ef716c4da32cf251421098ba42b98", "Kneel upright", "Lower slowly", "Keep your hips steady and move from the knee with control."],
];
const REJECTED = [
  "d860123b061f5be6c195fcd8288666cf68dfa9ebb7dbe94fff7d49e573a83899",
  "09913a5bc9c35cf5e5a0c16cadea9dbb0e47e4e53fc1f4aabfac2e8cc5e986ca",
  "e3e8ee6acf37e93f279fb1d602b0773038c2649672672c33ef883f0b8467751a",
  "b465df13",
];
const OLD_ILLUSTRATION_HASHES = [
  "e0bc93f8b4bdb809cd53853dcdd49b99784ff9fbc580f37d9bd060a4a391838f",
  "586fc711b35776d4e9d8167ebad1f5cd6859e7d8abd53c8dde5008d0fcbb182d",
  "d896092978d28aae5255ddaaaa701e2079d4585c7d7077cb2ccc1195a654cc46",
];

test("4 approved photo guides: exact keys, hashes, labels, cues, review records and alt text", () => {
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
    assert.equal(entry.photo_review.review_ref, REF("8297316790"), name);
    assert.equal(entry.photo_review.date, "2027-01-02", name);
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
    assert.equal(approved.review_ref, REF("8297316790"), name);
    assert.match(approved.note, /Claude exact-hash PASS/, name);
    assert.ok(!review.remaining_procedural.some((r) => r.exercise === name), name);
  }
  const nordic = manifest.entries.find((e) => e.exercise === "Nordic curl negatives");
  assert.match(nordic.photo_review.note, /8295742249/, "rights statement recorded");
  assert.equal(api.exerciseDemoHeld("Nordic curl negatives"), false, "rights hold is cleared");
});

test("failed, superseded and old illustration bytes stay out", () => {
  for (const sha of REJECTED) {
    assert.ok(!manifest.entries.some((e) => (e.sha256 || "").startsWith(sha)), sha);
    assert.ok(!review.approved_for_staging.some((r) => (r.sha256 || "").startsWith(sha)), sha);
  }
  for (const sha of OLD_ILLUSTRATION_HASHES) {
    assert.ok(!manifest.entries.some((e) => e.sha256 === sha), sha);
    assert.ok(!review.approved_for_staging.some((r) => r.sha256 === sha), sha);
  }
  for (const name of ["Box squat", "Nordic curl negatives"]) {
    const entry = manifest.entries.find((e) => e.exercise === name);
    assert.notEqual(entry.source, OLD_ILLUSTRATION_SOURCE, name);
    assert.match(api.exercisePhotoFor(name).alt, /AI-generated photo guide/, name);
  }
  const boxSquat = manifest.entries.find((e) => e.exercise === "Box squat");
  assert.notEqual(boxSquat.sha256, "ec741b9bba4b674ff4232057c2fa2218cc3fef3b8d8c7ed4a4a8cecd335963f2", "old Box squat illustration replaced");
  const speedBoxSquat = manifest.entries.find((e) => e.exercise === "Speed box squat");
  assert.equal(speedBoxSquat.slug, "speed-box-squat-9aa08fc9", "nearby Speed box squat is untouched");
  assert.equal(speedBoxSquat.source, OLD_ILLUSTRATION_SOURCE);
  assert.equal(speedBoxSquat.sha256, "ec741b9bba4b674ff4232057c2fa2218cc3fef3b8d8c7ed4a4a8cecd335963f2");
});

test("bench press and box squat templates resolve to the approved photo guides", () => {
  const webDir = new URL("../production-source/web/", import.meta.url);
  const templates = readdirSync(webDir).filter((f) => /^program.*\.js$/.test(f));
  const benchTemplates = templates.filter((f) => readFileSync(new URL(f, webDir), "utf8").includes('"Barbell bench press"'));
  for (const expected of ["program-alloy.js", "program-athlete.js", "program-conjugate.js", "program-ignition.js", "program-rpe.js"]) {
    assert.ok(benchTemplates.includes(expected), "expected template naming Barbell bench press: " + expected);
  }
  for (const f of benchTemplates) {
    assert.equal(api.exerciseVideoURL("Barbell bench press"), "/cga-photo-barbell-bench-press-1e520ed3.webp", f);
    assert.match(api.exerciseInlineDemoHTML("Barbell bench press"), /cga-photo-barbell-bench-press-1e520ed3\.webp/, f);
  }
  const conjugate = read("production-source/web/program-conjugate.js");
  assert.ok(conjugate.includes('"Box squat"'), "Conjugate prescribes Box squat");
  assert.equal(api.exerciseVideoURL("Box squat"), "/cga-photo-box-squat-3bbb3606.webp");
  assert.match(api.exerciseInlineDemoHTML("Box squat"), /width="1200" height="600"/);
  const pairs = [
    ["Barbell bench press", "Dumbbell bench press"],
    ["Barbell bench press", "Close-grip bench press"],
    ["Bodyweight box squat", "Box squat"],
    ["Bodyweight box squat", "Bodyweight squat"],
    ["Box squat", "Speed box squat"],
    ["Box squat", "Paused dumbbell box squat"],
    ["Nordic curl negatives", "Stability-ball hamstring curl"],
    ["Nordic curl negatives", "Lying leg curl"],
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

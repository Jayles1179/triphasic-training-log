// Approved #111 media batch of one realistic photo guide integrated on top of
// main e5816dbe. Exact approved bytes only; FAILed and superseded hashes stay
// out and nearby keys are never remapped. Claude exact-hash PASS is issue #111
// comment 8302236925; DB reverse lunge d9d4e4ff stays out.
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
const REF = "https://github.com/Jayles1179/triphasic-training-log/issues/111#issuecomment-8302236925";
const SOURCE = "original AI-generated photorealistic two-phase exercise demonstration";
const NAME = "Prone Y raise";
const SLUG = "prone-y-raise-6d791b9c";
const BYTES = 139514;
const SHA = "eef418d3cfa9b6f4a8c77ff71107c0d9288a6b1f43cbf332d41efbd2c486e1c8";
const LEFT = "Arms in position";
const RIGHT = "Raise or sweep arms";
const CUE = "Lift gently from the shoulder blades without arching your back.";
const ALT = `Original CGA AI-generated photo guide: ${NAME}. Left: ${LEFT}. Right: ${RIGHT}.`;
const OLD_ILLUSTRATION_SHA = "a9e07b2d36afd8a5769c1209c3cd7d21cd4c841651bae57e453e3125b2ae2126";
const EXCLUDED = [
  "d860123b",
  "09913a5b",
  "e3e8ee6a",
  "b465df13",
  "3fbec033",
  "d34f5aff",
  "d9d4e4ff",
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

test("Prone Y raise approved photo guide: exact key, hash, labels, cue, review record and alt text", () => {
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
  assert.match(guide.alt, /AI-generated photo guide: Prone Y raise\. Left: Arms in position\. Right: Raise or sweep arms\./);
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

test("failed and superseded bytes stay out and nearby keys are not remapped", () => {
  for (const sha of EXCLUDED) {
    assert.ok(!manifest.entries.some((e) => (e.sha256 || "").startsWith(sha)), sha);
    assert.ok(!review.approved_for_staging.some((r) => (r.sha256 || "").startsWith(sha)), sha);
  }
  assert.ok(!manifest.entries.some((e) => e.sha256 === OLD_ILLUSTRATION_SHA), "old illustration hash stays out");
  assert.ok(!review.approved_for_staging.some((r) => r.sha256 === OLD_ILLUSTRATION_SHA), "old illustration approval stays out");
  for (const neighbor of ["Prone W raise", "Prone T raise", "Prone single-arm W raise", "Prone snow angel", "Standing scapular retraction"]) {
    assert.notEqual(api.exerciseVideoURL(neighbor), api.exerciseVideoURL(NAME), neighbor);
  }
  const proneW = manifest.entries.find((e) => e.exercise === "Prone W raise");
  assert.equal(proneW.sha256, "ff3efd1fc7aa792b510be3677274cb9a185dd0eafd3685f8cc35c2fc0b7670eb");
});

test("COBALT prescribes Prone Y raise with the approved photo and the swap templates offer it", () => {
  const cobalt = read("production-source/web/program-cobalt.js");
  assert.ok(cobalt.includes('body("co-proney","Prone Y raise"'));
  const web = new URL("../production-source/web/", import.meta.url);
  const files = ["program-cobalt.js", "engine.js", "conditioning.js", "swaps.js", "progression.js", "cycles.js", "unload.js"];
  const store = new Map();
  const cobaltCtx = vm.createContext({
    console,
    localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) },
  });
  vm.runInContext(
    files.map((f) => readFileSync(new URL(f, web), "utf8")).join("\n;\n") +
      "\n;globalThis.__a={getSession,weeks,days,swapChoices};",
    cobaltCtx,
  );
  const a = cobaltCtx.__a;
  let found = 0;
  for (let w = 0; w < 8; w++) {
    for (let d = 0; d < 3; d++) {
      const session = a.getSession(w, d, { anchor: "squat", band: "low" });
      if ((session.exercises || []).some((e) => e.name === NAME)) found += 1;
    }
  }
  assert.ok(found > 0, "COBALT generates sessions that prescribe Prone Y raise");
  const low = a.getSession(0, 0, { anchor: "squat", band: "low" });
  const ex = low.exercises.find((e) => e.name === NAME);
  assert.ok(ex, "COBALT low session carries Prone Y raise");
  const card = api.exerciseInlineDemoHTML(ex.name);
  assert.ok(card.includes(`/cga-photo-${SLUG}.webp`));
  assert.ok(card.includes(`alt="${ALT}"`));

  const swapsByTemplate = {
    "program-alloy.js": ["al-prone", "al-pulldown", "al-pullup"],
    "program-athlete.js": ["ath-inverted-row"],
    "program-cobalt.js": ["co-pullover", "co-pulldown", "co-latpull", "co-chinup", "co-pronew", "co-pronet"],
    "program-essentials.js": ["fp-prone", "fp-pulldown", "fp-pullup"],
    "program-functional.js": ["fp-prone", "fp-pulldown", "fp-pullup"],
    "program-ignition.js": ["ig-prone"],
    "program-rpe.js": ["rpe-inverted-row"],
    "program-tut.js": ["tut-pulldown"],
  };
  for (const [file, ids] of Object.entries(swapsByTemplate)) {
    const source = read("production-source/web/" + file);
    for (const id of ids) {
      assert.ok(source.includes(`"${id}"`), `${file} uses ${id}`);
      const choices = a.swapChoices({ id, name: id, detail: "Rest 60 sec.", sets: 2, target: 8, unit: "reps", weighted: false }) || [];
      assert.ok(choices.some((o) => o.name === NAME), `${id} offers Prone Y raise`);
    }
  }
  const conjugate = read("production-source/web/program-conjugate.js");
  assert.equal(/Prone Y raise|ig-prone|al-prone|fp-prone|tut-pulldown|rpe-inverted-row|ath-inverted-row/.test(conjugate), false);
});

// REC-VIS-002 Tranche 1: photoreal demo map, precedence, poster-first lazy
// inline demo, asset integrity manifest, and the two inspection FAILs staying
// out. Runs under node --test with no preview server.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync, existsSync} from "node:fs";
import {createHash} from "node:crypto";
import vm from "node:vm";

const root = new URL("../", import.meta.url).pathname;
const read = p => readFileSync(root + p, "utf8");
const ctx = vm.createContext({console, URLSearchParams});
vm.runInContext(read("production-source/web/exercise-videos.js") +
  ";globalThis.api={cgaPhotorealDemos,exercisePhotorealFor,exercisePhotorealPosterURL,exerciseVideoPin,exerciseVideoURL,exerciseVideoEmbedURL,exerciseVideoAttrs,exerciseInlineDemoHTML,exerciseVideoButtonHTML,brandedDemoBlocklist,pinnedExerciseVideos};", ctx);
const api = ctx.api;
const manifest = JSON.parse(read("production-source/media-src/manifest.json"));

test("44 assets cover 46 exact names", () => {
  assert.equal(Object.keys(api.cgaPhotorealDemos).length, 46);
  assert.equal(new Set(Object.values(api.cgaPhotorealDemos)).size, 44);
  assert.equal(api.cgaPhotorealDemos["Broad jump"], "standing-broad-jump");
  assert.equal(api.cgaPhotorealDemos["Benchmark — broad jump"], "standing-broad-jump");
});

test("inspection FAILs are not integrated", () => {
  assert.equal(api.exercisePhotorealFor("Barbell bench press"), null);
  assert.equal(api.exercisePhotorealFor("Kettlebell swing"), null);
  assert.ok(!existsSync(root + "production-source/media-src/cga-photoreal-barbell-bench-press.mp4.b64"));
  assert.ok(!existsSync(root + "production-source/media-src/cga-photoreal-kettlebell-swing.mp4.b64"));
});

test("Dead bug uses its reviewed photo card, not the photoreal reel", () => {
  assert.equal(api.exercisePhotorealFor("Dead bug"), null);
  assert.equal(api.exerciseVideoURL("Dead bug"), "/cga-photo-dead-bug-9dbe1775.webp");
  assert.equal(api.exerciseVideoPin("Dead bug").kind, "photo");
});

test("Box jump uses its reviewed photo card, not the photoreal reel", () => {
  assert.equal(api.exercisePhotorealFor("Box jump"), null);
  assert.equal(api.exerciseVideoURL("Box jump"), "/cga-photo-box-jump-3c303660.webp");
  assert.equal(api.exerciseVideoPin("Box jump").kind, "photo");
  assert.equal(api.exercisePhotorealFor("Low box jump"), "low-box-jump");
});

test("photoreal takes precedence and never routes external", () => {
  for (const [name, slug] of Object.entries(api.cgaPhotorealDemos)) {
    assert.deepEqual({...api.exerciseVideoPin(name)}, {id: slug, start: 0, kind: "photoreal"}, name);
    assert.equal(api.exerciseVideoURL(name), `/cga-photoreal-${slug}.mp4`, name);
    assert.equal(api.exercisePhotorealPosterURL(name), `/cga-photoreal-${slug}-poster.webp`, name);
    assert.equal(api.exerciseVideoEmbedURL(name), null, name);
    assert.match(api.exerciseVideoAttrs(name), new RegExp(`data-video-photoreal="${slug}"`), name);
    assert.doesNotMatch(api.exerciseVideoAttrs(name), /youtube|data-video-id/, name);
  }
});

test("inline demo is poster-first and lazy (no video element until opened)", () => {
  for (const [name, slug] of Object.entries(api.cgaPhotorealDemos)) {
    const html = api.exerciseInlineDemoHTML(name);
    assert.match(html, /inline-demo--photoreal/, name);
    assert.ok(html.includes(`src="/cga-photoreal-${slug}-poster.webp"`), name);
    assert.ok(html.includes('loading="lazy"'), name);
    assert.doesNotMatch(html, /<video|<iframe|youtube|External video/i, name);
    assert.match(html, /Original CGA video/, name);
  }
});

test("every mapped asset is in the manifest with matching hash and size", () => {
  for (const slug of new Set(Object.values(api.cgaPhotorealDemos))) {
    for (const file of [`cga-photoreal-${slug}.mp4`, `cga-photoreal-${slug}-poster.webp`]) {
      const meta = manifest[file];
      assert.ok(meta, file);
      const bytes = Buffer.from(read("production-source/media-src/" + file + ".b64").replace(/\s+/g, ""), "base64");
      assert.equal(bytes.length, meta.bytes, file);
      assert.equal(createHash("sha256").update(bytes).digest("hex"), meta.sha256, file);
    }
  }
  assert.equal(Object.keys(manifest).length, 92);
});

test("unknown and similarly named exercises never borrow a photoreal reel", () => {
  assert.equal(api.exercisePhotorealFor("Goblet squat to box"), null);
  assert.equal(api.exercisePhotorealFor("Trap-bar deadlift"), null);
  assert.equal(api.exercisePhotorealFor(""), null);
});

test("trademark blocklist stays enforced", () => {
  for (const pin of Object.values(api.pinnedExerciseVideos))
    assert.ok(!api.brandedDemoBlocklist.includes(String(pin).split("@")[0]));
});

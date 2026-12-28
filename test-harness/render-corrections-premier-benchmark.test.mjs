// Approved Premier Benchmark renders (#111), Batch 1 and Batch 2:
// Medicine-ball scoop toss, Box jump, High-bar back squat, Lying leg curl,
// Dumbbell hang clean, Vertical jump and stick, Band-assisted vertical jump or
// pogos, Dumbbell box squat and Slider hamstring curl.
// Scoop toss loads beside the hip, then drives and tosses forward.
// Nearby keys keep their own guides. Box jump uses the photo card, not the reel.
// Back squat and Back squat primer stay on their existing live media.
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
  ["Medicine-ball scoop toss", "medicine-ball-scoop-toss-43c8e051", 35600, "66bb666ab2d77767c2f7a32a61b7a8693896cc56ec79efbb7e6c716b12210f42", "Load beside hip", "Drive and toss", "Load the ball beside your hip, then drive and toss it forward into a safe, clear space."],
  ["Box jump", "box-jump-3c303660", 20670, "2712da2ea7a6131e09316dccc7026d2047979a2b85339e025a1450a6fee1bdd3", "Load", "Land on box", "Use a controlled loading position, land softly, and regain balance between efforts."],
  ["High-bar back squat", "high-bar-back-squat-7e007312", 34274, "438942854c17c81db5fb8e47eac18b885a6f1c8339ed5e82a651f6f4e5f9e22b", "Stand tall", "Lower under control", "Keep your feet planted, brace, and sit between your hips; stand tall again."],
  ["Lying leg curl", "lying-leg-curl-e4cf63f7", 40102, "d18d6e2f6674cbeeb97698f07e900eeef8ad711d7f04666ecdc35fd1c80b3a42", "Legs straight", "Curl heels up", "Keep your hips steady and move from the knee with control."],
  ["Dumbbell hang clean", "dumbbell-hang-clean-8f82f701", 31898, "c12b1448d2720022ae3bfd18805ffe0a2506cadbda372863b5682dc5285d21fc", "Hang with dumbbells", "Receive in front rack", "Stand explosively, guide the load close and receive it on the shoulders."],
  ["Vertical jump and stick", "vertical-jump-and-stick-86f9e52e", 22968, "0676f2bd922464edb55c50a5a5b056155ed819413bf22a545c2b8b987432ad24", "Jump", "Land and stick", "Use a controlled loading position, land softly, and regain balance between efforts."],
  ["Band-assisted vertical jump or pogos", "band-assisted-vertical-jump-or-pogos-f968d70b", 21242, "6589be1158b43b6f3c453e63f7fa0fc7b67514ed0e44706e46a695521c9302d8", "Load", "Jump tall", "Use a controlled loading position, land softly, and regain balance between efforts."],
  ["Dumbbell box squat", "dumbbell-box-squat-063d98e7", 20442, "ed572b22c3c2d03660a1679e9681179eebd262470deabed0b64aaa0ef80c3929", "Stand tall", "Sit to box", "Keep your feet planted, brace, and sit between your hips; stand tall again."],
  ["Slider hamstring curl", "slider-hamstring-curl-5541de86", 26880, "a93f00d1f9c8cc3a1498664db2f42384921c1a9cf01f596de8da23e386f08732", "Bridge with knees bent", "Extend legs", "Keep your hips steady and move from the knee with control."],
];
const reviewRefs = {
  "High-bar back squat": "https://github.com/Jayles1179/triphasic-training-log/issues/111#issuecomment-8137495661",
  "Medicine-ball scoop toss": "https://github.com/Jayles1179/triphasic-training-log/issues/111#issuecomment-8137495661",
  "Box jump": "https://github.com/Jayles1179/triphasic-training-log/issues/111#issuecomment-8137495661",
  "Lying leg curl": "https://github.com/Jayles1179/triphasic-training-log/issues/111#issuecomment-8137495661",
  "Dumbbell hang clean": "https://github.com/Jayles1179/triphasic-training-log/issues/111#issuecomment-8137495661",
  "Vertical jump and stick": "https://github.com/Jayles1179/triphasic-training-log/issues/111#issuecomment-8137495661",
  "Band-assisted vertical jump or pogos": "https://github.com/Jayles1179/triphasic-training-log/issues/111#issuecomment-8134474388",
  "Dumbbell box squat": "https://github.com/Jayles1179/triphasic-training-log/issues/111#issuecomment-8134474388",
  "Slider hamstring curl": "https://github.com/Jayles1179/triphasic-training-log/issues/111#issuecomment-8132049016"
};
const superseded = [
  "9bfa1635a8f847792c9c68575cf65e8c79b53a873adf29457a3e99eb3f3b83cc",
  "e96c1ba430d90eb18c5e8c593d13c0e566611265e66c4d0085a2a30f6a4b82bb",
  "e4b5fe86c311ede7d69efdf20854dc223967732d566cd7d577f88ae2a5a13d76",
  "426d6f4bed18b0d87d82bcd18806fad8646d23152792c22713c56a0a38719683",
];
test("approved Premier Benchmark renders: exact keys, hashes, labels and alt text", () => {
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
    assert.equal(entry.photo_review.review_ref, reviewRefs[name], name); assert.doesNotMatch(entry.photo_review.note, /Lloyd\/Auditor|\d+\/100|sagittal|Hinge with the ball low/, name);
    const guide = api.exercisePhotoFor(name);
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
    assert.match(html, /width="1200" height="600"/, name);
    assert.match(html, /Original CGA AI-generated photo guide/, name);
    assert.doesNotMatch(html, /youtube|<iframe|inline-demo--photoreal/i, name);
    const asset = readFileSync(new URL(entry.asset, root));
    assert.equal(asset.length, bytes, name);
    assert.equal(createHash("sha256").update(asset).digest("hex"), sha, name);
    assert.ok(!superseded.includes(sha), name);
    const approved = review.approved_for_staging.find((r) => r.exercise === name);
    assert.ok(approved, name);
    assert.equal(approved.sha256, sha, name);
    assert.equal(approved.bytes, bytes, name); assert.equal(approved.review_ref, reviewRefs[name], name); assert.deepEqual([approved.width, approved.height], [1200, 600], name); assert.doesNotMatch(approved.note, /Lloyd\/Auditor|\d+\/100|sagittal|Hinge with the ball low/, name);
    assert.ok(!review.remaining_procedural.some((r) => r.exercise === name), name);
  }
});
test("templates and alternatives use the shared exact-name guide", () => {
  const sources = ["cycles.js", "swaps.js", "program.js", "program-athlete.js", "program-furnace.js", "program-alloy.js", "program-cobalt.js", "program-functional.js", "program-rpe.js"].map((f) => read("production-source/web/" + f)).join("\n");
  for (const [name, slug, , , left, right] of integrated) {
    assert.ok(sources.includes(JSON.stringify(name)), name + " must stay in templates/alternatives");
    const guide = api.exercisePhotoFor(name);
    assert.equal(guide.slug, slug, name);
    assert.deepEqual([guide.left, guide.right], [left, right], name);
    assert.equal(api.exerciseVideoURL(name), `/cga-photo-${slug}.webp`, name);
  }
});
test("nearby keys stay on their own media, including live Back squat cards", () => {
  for (const neighbor of ["Standing medicine-ball scoop toss", "Rotational med-ball throw", "Medicine-ball chest pass", "Medicine-ball overhead throw", "Medicine-ball slam", "Medicine-ball wall throw", "Low box jump", "Broad jump", "Countermovement jump", "Back squat", "Back squat primer", "Box squat", "Bodyweight squat", "Goblet squat", "Dumbbell hang high pull", "Hang power clean", "Power clean", "Stability-ball hamstring curl", "Nordic curl negatives", "Prone band hamstring curl", "Low vertical jump and stick", "Benchmark — vertical jump", "Bodyweight box squat", "Paused dumbbell box squat"]) {
    const guide = api.exercisePhotoFor(neighbor);
    assert.ok(guide, neighbor);
    assert.notEqual(guide.slug, "medicine-ball-scoop-toss-43c8e051", neighbor);
    assert.notEqual(guide.slug, "box-jump-3c303660", neighbor);
    assert.notEqual(guide.slug, "high-bar-back-squat-7e007312", neighbor);
    assert.notEqual(guide.slug, "lying-leg-curl-e4cf63f7", neighbor);
    assert.notEqual(guide.slug, "dumbbell-hang-clean-8f82f701", neighbor);
    assert.notEqual(guide.slug, "vertical-jump-and-stick-86f9e52e", neighbor);
    assert.notEqual(guide.slug, "band-assisted-vertical-jump-or-pogos-f968d70b", neighbor);
    assert.notEqual(guide.slug, "dumbbell-box-squat-063d98e7", neighbor);
    assert.notEqual(guide.slug, "slider-hamstring-curl-5541de86", neighbor);
  }
  assert.equal(api.exercisePhotoFor("Back squat").slug, "back-squat-2c449a9f");
  assert.equal(api.exercisePhotoFor("Back squat primer").slug, "back-squat-primer-2bc3a4d6");
  assert.equal(api.exercisePhotorealFor("Back squat"), "back-squat");
  assert.equal(api.exerciseVideoURL("Back squat"), "/cga-photoreal-back-squat.mp4");
  assert.notEqual(api.exerciseVideoURL("Back squat"), api.exerciseVideoURL("High-bar back squat"));
  assert.notEqual(api.exerciseVideoURL("Back squat primer"), api.exerciseVideoURL("High-bar back squat"));
  assert.notEqual(api.exerciseVideoURL("Dumbbell hang high pull"), api.exerciseVideoURL("Dumbbell hang clean"));
  assert.equal(api.exercisePhotorealFor("Hang power clean"), "hang-power-clean");
  assert.notEqual(api.exerciseVideoURL("Standing medicine-ball scoop toss"), api.exerciseVideoURL("Medicine-ball scoop toss"));
  assert.notEqual(api.exerciseVideoURL("Rotational med-ball throw"), api.exerciseVideoURL("Medicine-ball scoop toss"));
  assert.equal(api.exercisePhotorealFor("Low box jump"), "low-box-jump");
  assert.equal(api.exerciseVideoURL("Low box jump"), "/cga-photoreal-low-box-jump.mp4");
  assert.notEqual(api.exerciseVideoURL("Low box jump"), api.exerciseVideoURL("Box jump"));
  assert.notEqual(api.exerciseVideoURL("Stability-ball hamstring curl"), api.exerciseVideoURL("Lying leg curl"));
  assert.notEqual(api.exerciseVideoURL("Low vertical jump and stick"), api.exerciseVideoURL("Vertical jump and stick"));
  assert.notEqual(api.exerciseVideoURL("Bodyweight box squat"), api.exerciseVideoURL("Dumbbell box squat"));
  assert.notEqual(api.exerciseVideoURL("Slider hamstring curl"), api.exerciseVideoURL("Lying leg curl"));
});


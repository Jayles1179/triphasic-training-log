// Approved realistic render batch (#111): 11 exact keys with Claude intake PASS
// comments 8019881345, 8020095165, 8020262596, 8020271444 and 8020586635.
// Rejected and superseded hashes stay out; nearby keys are never remapped.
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
    ";globalThis.api={exercisePhotorealFor,exerciseVideoURL,exerciseVideoEmbedURL,exerciseInlineDemoHTML,exercisePhotoFor};",
  ctx,
);
const api = ctx.api;

const integrated = [
  ["Barbell bench press", "barbell-bench-press-1e520ed3", 73534, "8c18152ac77faab5b88af69be8d128ce91042b31345f9cd61590b22d24bf9b81", "Lower to chest", "Press up", "8297316790"],
  ["Band row", "band-row-ecdcae26", 96328, "83589f62741cb9f4d8523f603db32efe6f27ba7f14d2bf1f6bfc7ac5449dae6c", "Reach forward or down", "Pull elbow back", "8020262596"],
  ["Easy spin", "easy-spin-69a1038f", 125238, "f465aaf403dde6d3983d6928c5425b8b18f87f500678bf5bb573f4a9c9b59f85", "Pedal down", "Alternate legs", "8020262596"],
  ["Steady incline walk", "steady-incline-walk-150caec7", 88240, "eaa0e9648859cccc956c7ec2d55a993c2aa428ebab87068204bf461cd9a412b7", "First stride", "Next stride", "8020262596"],
  ["Light treadmill walk", "light-treadmill-walk-5ffa4854", 81412, "5a0736eee4b2470449bea597703c8addbdc4c326ddd1f35e329ea669dc495352", "First stride", "Next stride", "8020262596"],
  ["Bodyweight squat", "bodyweight-squat-52021c0b", 56660, "40f5b0e555760efbfefc042b598b0877207611757a6514f9f96106d3e92ffbc3", "Stand tall", "Lower under control", "8020271444"],
  ["Bodyweight box squat", "bodyweight-box-squat-c85efe7f", 112444, "33fca191e149e2f9580203b04a291d1154358756072cd5042b7f06cdeb52964c", "Stand tall", "Lower under control", "8297316790"],
  ["Prone W raise", "prone-w-raise-fd498ff2", 58384, "ff3efd1fc7aa792b510be3677274cb9a185dd0eafd3685f8cc35c2fc0b7670eb", "Arms in position", "Raise or sweep arms", "8020095165"],
  ["Alactic rowing sprints", "alactic-rowing-sprints-7d3479da", 66194, "d9867eccff843fc22d2582715e675444b24bbef3021b32b1f80a58c81fb69a14", "Catch", "Finish", "8020586635"],
  ["Pallof press", "pallof-press-76481480", 62938, "d7a056bd10f584b05c68453064ba5e0ad462b048c9870edd8dd7ccde55efd236", "Handle close", "Press straight out", "8020586635"],
  ["Band Pallof press", "band-pallof-press-f13e1c32", 63588, "b963ab08bd678440c6969cf51bd2ffa493f5f0b1b21d503a2a5db5a58abd732a", "Handle close", "Press straight out", "8020586635"],
];

const rejectedHashes = [
  "af3da41204e0f42714bc78cd9870b150c0697e1a42c25c4c81f02e59ef586ce1",
  "bd6341981b89327b71fff7f6290d7c2cda93d5fb1ee0a5f26f5c5a443c866bdb",
  "4c20188383a1a67fafb1e8fadbf5c4b466de365426d0bf041a5f163cf28ba07a",
  "7af4f507c1948d82677010382ab7fdc7d9a99343b6b40e8db9241e25e45a5ba2",
  "83576cbc1cfd308ad2cf80348a70da0953b7fb910ef9b9a7c77faa8b285daf29",
  "22d96f9e995d7f41e97b3d33adef2dbcdafcd4e5781c3b037357523060cf5a5e",
  "4fd016ab8c43f13e6c8573681d9f104e7d878bb5ef459c023a02e9cf269da027",
  "32c63a979c7eabbfecb157efbb3cb711129a27af0c83e79f3723ab64f0ae0742",
  "920a04393f742ec4e323d5b52e07b2262fa1786a5706520fafb024e3cef69e3d",
  "ad207e02875aa3c929b352c6448a0bc92fe82e63f63844655d4a67b1107472d5",
  "240de823f73134933268325d110912a94e3a55dba8b35d609c7420245a7644cb",
  "3c40e9a2c64111b2489d34b6035ae772f08b04bfbb4dd67df4b80be405251c0c",
  "1654811290bfb95c7b50268ed935c69ebd77000e14b39a630dce430c255b3303",
  "50f63489c03f7230edec46fb2616f00b1f4f4464fb706b6156c22a810c08de20",
  "c841b435c4d9a80026b18acbe3cb061096a1012f76e10473165a7a7721647e41",
  "bdfede398d5b47848afba2994b89d76a0291fa05160c0ccfb2b38ee953a26650",
];

test("11 approved renders: exact keys, hashes, review refs and photo precedence", () => {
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
    assert.match(approved.review_ref, new RegExp("issues/111#issuecomment-" + ref), name);
    assert.ok(!review.remaining_procedural.some((r) => r.exercise === name), name);
  }
});

test("rejected and superseded hashes stay out; nearby keys are not remapped", () => {
  for (const sha of rejectedHashes) {
    assert.equal(manifest.entries.some((e) => e.sha256 === sha), false, sha);
    assert.equal(review.approved_for_staging.some((r) => r.sha256 === sha), false, sha);
  }
  for (const name of ["Easy row", "Steady row", "Alactic bike sprints", "Alactic treadmill sprints", "Prone T raise", "Slider hamstring curl", "Prone Y raise"]) {
    assert.equal(
      review.approved_for_staging.some(
        (r) => r.exercise === name && /8019881345|8020095165|8020262596|8020271444|8020586635/.test(r.review_ref || ""),
      ),
      false,
      name,
    );
  }
  const proneY = manifest.entries.find((e) => e.exercise === "Prone Y raise");
  assert.equal(proneY.sha256, "eef418d3cfa9b6f4a8c77ff71107c0d9288a6b1f43cbf332d41efbd2c486e1c8");
  assert.match(proneY.photo_review.review_ref, /issues\/111#issuecomment-8302236925/);
  assert.notEqual(api.exerciseVideoURL("Prone W raise"), api.exerciseVideoURL("Prone Y raise"));
  assert.notEqual(api.exerciseVideoURL("Pallof press"), api.exerciseVideoURL("Band Pallof press"));
  assert.notEqual(api.exerciseVideoURL("Bodyweight squat"), api.exerciseVideoURL("Bodyweight box squat"));
  assert.notEqual(api.exerciseVideoURL("Bodyweight box squat"), api.exerciseVideoURL("Box squat"));
  assert.notEqual(api.exerciseVideoURL("Band row"), api.exerciseVideoURL("Chest-supported dumbbell row"));
  assert.notEqual(api.exerciseVideoURL("Barbell bench press"), api.exerciseVideoURL("Dumbbell bench press"));
  assert.notEqual(api.exerciseVideoURL("Easy spin"), api.exerciseVideoURL("Alactic bike sprints"));
  assert.notEqual(api.exerciseVideoURL("Steady incline walk"), api.exerciseVideoURL("Light treadmill walk"));
  assert.notEqual(api.exerciseVideoURL("Alactic rowing sprints"), api.exerciseVideoURL("Easy row"));
  assert.notEqual(api.exerciseVideoURL("Alactic rowing sprints"), api.exerciseVideoURL("Steady row"));
});

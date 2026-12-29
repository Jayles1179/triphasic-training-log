// Approved #111/#304 batch of 15 realistic photo guides integrated on top of
// main 7735c7f8c656002b4eb4c2a2747a451271092c95. Exact approved bytes only;
// nearby keys are never remapped. Bench-supported dumbbell row lifts the #256
// technique-only safety hold only here, with its independently approved image.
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
  ["Acceleration wall drive", "acceleration-wall-drive-913ebb21", 70632, "88dc6a942a1da61a2592cd3c97434e843af25b774845473daec3f786fc0cdbcc", "Set against wall", "Drive knee", "Brace your trunk and keep your standing foot stable.", "8137495661", "2026-12-28"],
  ["Heel tap dead bug", "heel-tap-dead-bug-122f77ee", 62294, "220f876753334740bae89ffa82a7e97fde6366d03658eed72bfd09e886658d72", "Knees over hips", "Tap one heel", "Keep your lower back gently supported; move only as far as you can control.", "8137495661", "2026-12-28"],
  ["Bench-supported dumbbell row", "bench-supported-dumbbell-row-878fe61a", 63908, "1951a6e93bca7727463b6741eecbdea279bc1cc516fb5d143eae2c245d548f17", "Arm long, chest on pad", "Row to ribs", "Chest on an incline bench, feet planted. Hold one dumbbell, row your elbow toward your ribs with chest on the pad, then lower slowly.", "8137495661", "2026-12-28"],
  ["Goblet carry", "goblet-carry-a1cf1199", 53042, "58f29a185961ed413e8908f3098ddeed5fac8a3215c8e4eaf2904233b9f5fb48", "Set posture", "Walk tall", "Keep your trunk tall and level and avoid leaning toward the load.", "8137495661", "2026-12-28"],
  ["Band-resisted push-up", "band-resisted-push-up-294c1d1a", 21474, "5e00194045d2caea26a46743de2d5b40985e54f7bdefd171eba1156b1474bd88", "Arms straight", "Lower chest", "Keep the band flat across your upper back, brace your trunk as a unit, and lower with control.", "8139359871", "2026-12-28"],
  ["Fast standing march", "fast-standing-march-9b31eeaf", 24850, "a24f85dbc16d5658393847de70b3a061ce638f59db376a6e45e65a1e0a47b54d", "Raise one knee", "Alternate", "Stay tall and move within a steady, comfortable range; drive the opposite arm forward.", "8137396498", "2026-12-28"],
  ["Cable pushdown", "cable-pushdown-ff0b2cd7", 26850, "11eafd0e78d371c05cca1dfc5d42006f923c4c5a1a60829b7f2fd6338ff6e655", "Elbows bent", "Straighten elbows", "Keep your elbows near your ribs; straighten without swinging.", "8137396498", "2026-12-28"],
  ["Dumbbell lateral lunge", "dumbbell-lateral-lunge-20021567", 37322, "1eabf5bb269ab834cc1fb023a080ca36c9bcb3c4d5ec84ca94adb2ec567514ea", "Stand", "Sit into side lunge", "Hold one dumbbell in each hand and log the weight of one. Shift your hips over the bending leg and keep the opposite leg long.", "8167345868", "2026-12-28"],
  ["Suitcase carry", "suitcase-carry-c4240900", 24530, "70a5b45678766b0589929e859aea61b6e9dcae8f09f046b27344646e021223fc", "Set posture", "Walk tall", "Hold one dumbbell in one hand; keep your trunk tall and level and avoid leaning toward the load.", "8167345868", "2026-12-28"],
  ["Walk-out burpee", "walk-out-burpee-c4392282", 22716, "af6c898a3d90c7581478caf81bd0373dec3bd90807c892027851fb3842ba5f2e", "Hinge and plant hands", "Walk out to plank", "Move from a supported squat into the plank and return to standing; use the named step-back or walk-out variation when prescribed.", "8167345868", "2026-12-28"],
  ["Mobility flow", "mobility-flow-eeae4491", 22296, "7c0219f09fea8923d21fe2c504e614173884a6fb1ac859bd9d160b2c42c79b11", "Half-kneeling hip-flexor reach", "Reach up gently", "Move slowly through a half-kneeling hip-flexor reach; keep the ribs down and do not force a backbend.", "8167345868", "2026-12-28"],
  ["Supported single-leg balance reach", "supported-single-leg-balance-reach-7884b8fe", 23764, "42ba439a70e73cdef2d8397d0be9ac57d2d8bd35d452658204d1e8f2c6d459b1", "Balance on one leg", "Reach", "Use support if needed and keep your standing knee soft.", "8167345868", "2026-12-28"],
  ["Alactic treadmill sprints", "alactic-treadmill-sprints-382bd4e3", 29254, "6c6cbc132fb63208b077fef5bdd0dfc06b81fab5afb42cd80decf173bf554c38", "First stride", "Next stride", "Set the treadmill grade to 12–15%. Move smoothly at the prescribed effort; use the workout timer for the prescribed intervals.", "8167345868", "2026-12-28"],
  ["Brisk walking intervals", "brisk-walking-intervals-dc05d5dd", 23288, "5d747f88db6139a874930239ed7f5f34ebc45846dc45354fabeda595294532e4", "First stride", "Next stride", "Move smoothly at the prescribed effort; use the workout timer for the prescribed intervals.", "8167345868", "2026-12-28"],
  ["Lateral two-foot hop and stick", "lateral-two-foot-hop-and-stick-e33a7189", 41422, "c91dc88059ced053ea17485827f21db0e764b03f5b024756a50a071d527383c5", "Load on one side", "Land on other side", "Use a controlled loading position, land softly, and regain balance between efforts.", "8174811019", "2026-12-29"],
];
const FAILED_HOP = "7d865abee53015338de5f92cbe88a8aaaca6f0fa2f687607c929677de5912df2";

test("15 approved photo guides: exact keys, hashes, labels, cues, review records and alt text", () => {
  for (const [name, slug, bytes, sha, left, right, cue, ref, date] of integrated) {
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
    assert.equal(entry.photo_review.review_ref, REF(ref), name);
    assert.equal(entry.photo_review.date, date, name);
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
    assert.equal(approved.review_ref, REF(ref), name);
    assert.match(approved.note, /Claude exact-hash PASS/, name);
    assert.ok(!review.remaining_procedural.some((r) => r.exercise === name), name);
  }
  assert.ok(!manifest.entries.some((e) => e.sha256 === FAILED_HOP), "failed hop bytes stay out");
  assert.ok(!review.approved_for_staging.some((r) => r.sha256 === FAILED_HOP), "failed hop approval stays out");
});

test("Bench-supported dumbbell row lifts the #256 hold here with the approved replacement guide", () => {
  const row = "Bench-supported dumbbell row";
  assert.deepEqual(Object.keys(api.exerciseDemoHolds), []);
  assert.equal(api.exerciseDemoHeld(row), false);
  assert.equal(api.exerciseVideoURL(row), "/cga-photo-bench-supported-dumbbell-row-878fe61a.webp");
  const html = api.exerciseInlineDemoHTML(row);
  assert.match(html, /data-photo-exercise="Bench-supported dumbbell row"/);
  assert.match(html, /width="1200" height="600"/);
  assert.match(html, /AI-generated photo guide/);
  assert.match(html, /Chest on an incline bench.*one dumbbell/);
  assert.doesNotMatch(html, /Visual guide under review|data-demo-placeholder/i);
  assert.match(api.exerciseVideoButtonHTML(row), /View poses/);
});

test("Mobility flow names the half-kneeling hip-flexor reach and only the sprint card carries the grade cue", () => {
  const mobility = api.exercisePhotoFor("Mobility flow");
  assert.match(mobility.alt, /half-kneeling hip-flexor reach/i);
  assert.match(mobility.cue, /half-kneeling hip-flexor reach/i);
  const sprint = api.exercisePhotoFor("Alactic treadmill sprints");
  assert.match(sprint.cue, /grade/i);
  assert.match(sprint.cue, /12–15%/);
  const brisk = api.exercisePhotoFor("Brisk walking intervals");
  assert.equal(brisk.cue, "Move smoothly at the prescribed effort; use the workout timer for the prescribed intervals.");
  assert.doesNotMatch(brisk.cue, /sprint/i);
  assert.doesNotMatch(brisk.cue, /12–15%/);
  assert.match(read("production-source/web/engine.js"), /Set the grade to 12–15%/);
});

test("Dumbbell lateral lunge logs per hand and tells the member to log the weight of one dumbbell", () => {
  const lunge = api.exercisePhotoFor("Dumbbell lateral lunge");
  assert.match(lunge.cue, /Hold one dumbbell in each hand and log the weight of one\./);
  const lungeHtml = api.exerciseInlineDemoHTML("Dumbbell lateral lunge");
  assert.match(lungeHtml, /Hold one dumbbell in each hand and log the weight of one\./);
  const support = ["engine.js", "conditioning.js", "swaps.js", "progression.js", "cycles.js", "unload.js"];
  const functionalCtx = vm.createContext({ console, structuredClone, Date, Math, JSON, Intl, URLSearchParams });
  vm.runInContext([read("production-source/web/program-functional.js"), ...support.map((f) => read("production-source/web/" + f))].join("\n;\n"), functionalCtx);
  for (let week = 0; week < 8; week++) {
    for (const band of ["high", "mid"]) {
      const exercises = vm.runInContext(`getSession(${week},0,{anchor:"press",band:"${band}"}).exercises`, functionalCtx);
      const row = exercises.find((e) => e.id === "fp-lateral");
      assert.ok(row, `week ${week + 1} ${band}`);
      assert.equal(row.name, "Dumbbell lateral lunge");
      assert.equal(row.weighted, true);
      assert.equal(row.perSide, true);
      assert.equal(row.perHand, true, "Functional fp-lateral must log load per hand");
      assert.equal(row.unit, "reps/side");
    }
  }
  const rotations = JSON.parse(vm.runInContext("JSON.stringify(cgaCoachRotations)", functionalCtx));
  const lungeOptions = Object.values(rotations)
    .flatMap((template) => Object.values(template))
    .flat()
    .filter(([name]) => name === "Dumbbell lateral lunge")
    .map(([, options]) => options);
  assert.ok(lungeOptions.length >= 4);
  assert.ok(lungeOptions.every((o) => o.weighted === true && o.perHand === true), JSON.stringify(lungeOptions));
});

test("nearby movement keys stay on their own media and photoreal reels stay unchanged", () => {
  const pairs = [
    ["Dumbbell lateral lunge", "Goblet lateral lunge"],
    ["Suitcase carry", "Dumbbell suitcase carry"],
    ["Cable pushdown", "Band pushdown"],
    ["Fast standing march", "March in place"],
    ["Supported single-leg balance reach", "Single-leg balance reach"],
    ["Alactic treadmill sprints", "Alactic treadmill sprints + steady walk"],
    ["Brisk walking intervals", "Brisk treadmill walk"],
    ["Lateral two-foot hop and stick", "Lateral bound and stick"],
    ["Walk-out burpee", "Step-back push-up burpee"],
    ["Heel tap dead bug", "Dead bug"],
    ["Acceleration wall drive", "Wall push-up"],
    ["Band-resisted push-up", "Tempo band-resisted push-up"],
  ];
  for (const [name, neighbor] of pairs) {
    assert.notEqual(api.exerciseVideoURL(name), api.exerciseVideoURL(neighbor), `${name} / ${neighbor}`);
  }
  assert.equal(api.exercisePhotorealFor("Burpee"), "burpee");
  assert.equal(api.exerciseVideoURL("Burpee"), "/cga-photoreal-burpee.mp4");
  assert.notEqual(api.exerciseVideoURL("Walk-out burpee"), api.exerciseVideoURL("Burpee"));
  for (const [name] of integrated) assert.equal(api.exercisePhotorealFor(name), null, name);
});

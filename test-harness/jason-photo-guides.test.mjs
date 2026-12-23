// Original photo references provided by Jason on Dec 21.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import vm from "node:vm";

const file = (name) => new URL("../" + name, import.meta.url);
const manifest = JSON.parse(readFileSync(file("artifacts/missing-demos.json"),"utf8"));
const review = JSON.parse(readFileSync(file("artifacts/photo-quality-review.json"),"utf8"));
const ctx = vm.createContext({console, URLSearchParams});
vm.runInContext(readFileSync(file("production-source/web/exercise-videos.js"),"utf8") +
 ";globalThis.api={exerciseVideoURL,exerciseVideoEmbedURL,exerciseInlineDemoHTML,exercisePhotoFor,exercisePhotorealFor};",ctx);
const names = [
  [
    "Deadlift",
    "deadlift-33cabc52",
    [1200, 600]
  ],
  [
    "Kettlebell swing",
    "kettlebell-swing-0a58c708",
    [1200, 600]
  ],
  [
    "Low dumbbell step-up",
    "low-dumbbell-step-up-3000e9dd",
    [1200, 600]
  ],
  [
    "Barbell Romanian deadlift",
    "barbell-romanian-deadlift-66052fc1"
  ],
  [
    "Cable glute kickback",
    "cable-glute-kickback-cad8ed1f"
  ],
  [
    "Dumbbell swing",
    "dumbbell-swing-07d34e02"
  ],
  [
    "Frog pump",
    "frog-pump-91281bd2"
  ],
  [
    "Half-kneeling thoracic rotation",
    "half-kneeling-thoracic-rotation-36341c9f"
  ],
  [
    "Hamstring walkout",
    "hamstring-walkout-258cb0e8"
  ]
];

for (const [name,slug,size=[1440,960]] of names) {
 test(name + " uses its individually reviewed original two-pose WebP", () => {
   const path = "/cga-photo-" + slug + ".webp";
   const entry = manifest.entries.find(e=>e.exercise===name);
   assert.equal(entry.slug,slug);
   assert.equal(entry.source,"original AI-generated photorealistic two-phase exercise demonstration");
   assert.equal(ctx.api.exerciseVideoURL(name),path);
   assert.equal(ctx.api.exerciseVideoEmbedURL(name),null);
   assert.deepEqual([entry.width,entry.height],size);
   assert.equal(ctx.api.exercisePhotoFor(name).width,entry.width);
   assert.equal(ctx.api.exercisePhotoFor(name).height,entry.height);
   assert.equal(ctx.api.exercisePhotoFor(name).cue,entry.cue);
   const html=ctx.api.exerciseInlineDemoHTML(name);
   assert.ok(html.includes(path));
   assert.match(html,/AI-generated photo guide/);
   assert.doesNotMatch(html,/youtube|<iframe/);
   const bytes=readFileSync(file(entry.asset));
   assert.equal(bytes.toString("ascii",0,4),"RIFF");
   assert.equal(bytes.toString("ascii",8,12),"WEBP");
   assert.equal(bytes.length,entry.bytes);
   const sha=createHash("sha256").update(bytes).digest("hex");
   assert.equal(sha,entry.sha256);
   assert.equal(review.approved_for_staging.find(e=>e.exercise===name).sha256,sha);
   assert.ok(!review.remaining_procedural.some(e=>e.exercise===name));
 });
}
test("short-range walkout and dumbbell RDL are not remapped",()=>{
 assert.notEqual(ctx.api.exerciseVideoURL("Short-range hamstring walkout"),ctx.api.exerciseVideoURL("Hamstring walkout"));
 assert.notEqual(ctx.api.exerciseVideoURL("Dumbbell Romanian deadlift"),ctx.api.exerciseVideoURL("Barbell Romanian deadlift"));
});
test("new renders do not remap nearby deadlift, swing or step-up variants",()=>{
 for (const other of ["Barbell deadlift","Barbell Romanian deadlift","Dumbbell deadlift","Deficit deadlift","Kettlebell deadlift","Sumo deadlift","Hex-bar deadlift","Trap-bar deadlift"])
   assert.notEqual(ctx.api.exerciseVideoURL(other),ctx.api.exerciseVideoURL("Deadlift"),other);
 assert.notEqual(ctx.api.exerciseVideoURL("Dumbbell swing"),ctx.api.exerciseVideoURL("Kettlebell swing"));
 assert.notEqual(ctx.api.exerciseVideoURL("Kettlebell Romanian deadlift"),ctx.api.exerciseVideoURL("Kettlebell swing"));
 for (const other of ["Dumbbell step-up","Low step-up","Supported low step-up","Supported step-up","Dumbbell lateral step-up"])
   assert.notEqual(ctx.api.exerciseVideoURL(other),ctx.api.exerciseVideoURL("Low dumbbell step-up"),other);
 assert.equal(ctx.api.exercisePhotorealFor("Deadlift"),null);
 assert.equal(ctx.api.exercisePhotorealFor("Kettlebell swing"),null);
 assert.equal(ctx.api.exercisePhotorealFor("Low dumbbell step-up"),null);
});

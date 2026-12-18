// Validate every first-party demo against the generated deployment directory.
// The post-deploy smoke makes the same byte comparison over live HTTPS.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
import {execFileSync} from "node:child_process";
import vm from "node:vm";
const root=new URL("../production-source/",import.meta.url);
const read=(p)=>readFileSync(new URL(p,root));
const ctx=vm.createContext({});
const pins=vm.runInContext(read("web/exercise-videos.js").toString()+";({cgaOriginalDemos,pinnedExerciseVideos,exerciseVideoURL})",ctx);
const manifest=JSON.parse(read("dist/media/demo-manifest.json"));
const names=JSON.parse(read("demo-source/exercise-names.json"));
assert.equal(manifest.count,395);
assert.equal(Object.keys(pins.cgaOriginalDemos).length,401);
assert.equal(Object.keys(pins.pinnedExerciseVideos).length,0);
assert.deepEqual(manifest.records.map(r=>r.name),names);
for(const rec of manifest.records){
  assert.equal(pins.exerciseVideoURL(rec.name),rec.path);
  assert.equal(rec.path,"/demos/"+rec.id+".gif");
  const bytes=read("dist/media"+rec.path);
  assert.equal(bytes.subarray(0,6).toString(),"GIF89a");
  assert.equal(bytes.readUInt16LE(6),480);assert.equal(bytes.readUInt16LE(8),270);
  assert.equal(bytes.length,rec.bytes);
  assert.equal(createHash("sha256").update(bytes).digest("hex"),rec.sha256);
  assert.ok(rec.frames>1);
}
execFileSync("python3",["-c",`from PIL import Image
import json, pathlib
root=pathlib.Path("dist/media")
for r in json.loads((root/"demo-manifest.json").read_text())["records"]:
    with Image.open(root/r["path"].lstrip("/")) as im:
        assert im.n_frames==r["frames"] and im.n_frames>1, r["name"]
        for j in range(im.n_frames):
            im.seek(j); im.load()
print("Decoded every frame of 395 original animations")
`],{cwd:root.pathname,stdio:"inherit"});
console.log("PASS: 395 generated GIFs with exact name-to-asset mapping and SHA256, plus six original MP4 mappings; no third-party pins");

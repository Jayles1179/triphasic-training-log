// Exact cache preflight checks. All mutations are synthetic temporary Git
// fixtures; real media, catalog, review records and deployment stay untouched.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, copyFileSync,
  appendFileSync, unlinkSync, symlinkSync, rmSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync, spawnSync } from "node:child_process";

const ROOT = fileURLToPath(new URL("../", import.meta.url));
const SCRIPT = join(ROOT, "renderer/preflight-approved-render.py");
const KEYS = ["Chin-up", "Dumbbell floor press", "Heel-dig bridge", "Landmine press", "Wall push-up"];
const MANIFEST = "artifacts/missing-demos.json", QUALITY = "artifacts/photo-quality-review.json";
const env = {...process.env, GIT_CONFIG_NOSYSTEM:"1", GIT_CONFIG_GLOBAL:"/dev/null", GIT_TERMINAL_PROMPT:"0"};
function git(root,...args) {
  return execFileSync("git",["-C",root,...args],{encoding:"utf8",env}).trim();
}
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(),"cga-cache-fixture-"));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const root = join(dir,"repo");
  mkdirSync(root);
  const manifest = JSON.parse(readFileSync(join(ROOT,MANIFEST),"utf8"));
  const quality = JSON.parse(readFileSync(join(ROOT,QUALITY),"utf8"));
  const entries = new Map(manifest.entries.filter(e=>KEYS.includes(e.exercise)).map(e=>[e.exercise,e]));
  const approvals = new Map(quality.approved_for_staging.filter(e=>KEYS.includes(e.exercise)).map(e=>[e.exercise,e]));
  assert.equal(entries.size,KEYS.length);
  assert.equal(approvals.size,KEYS.length);
  const e=entries.get("Chin-up"), a=approvals.get("Chin-up");
  for(const file of [MANIFEST,QUALITY,"renderer/integrate-approved-render.py",
      "production-source/web/exercise-videos.js", ...[...entries.values()].map(e=>e.asset)]) {
    mkdirSync(dirname(join(root,file)),{recursive:true});
    copyFileSync(join(ROOT,file),join(root,file));
  }
  git(root,"init","-q","--template=");
  function commitFixture() {
    writeFileSync(join(root,MANIFEST),JSON.stringify(manifest));
    writeFileSync(join(root,QUALITY),JSON.stringify(quality));
    git(root,"add",".");
    git(root,"-c","user.name=Fixture","-c","user.email=fixture@example.invalid",
        "-c","commit.gpgsign=false","commit","--allow-empty","-qm","Synthetic fixture");
    return git(root,"rev-parse","HEAD");
  }
  const initial = commitFixture();
  function invoke(keys, commit=initial) {
    const before=git(root,"status","--porcelain");
    const result=spawnSync("python3",["-B",SCRIPT,"--root",root,"--verified-commit",commit,...keys],
        {encoding:"utf8",timeout:30000,env});
    assert.ifError(result.error);
    assert.equal(git(root,"status","--porcelain"),before);
    return {status:result.status,output:JSON.parse(result.stdout)};
  }
  function hold(keys=["Chin-up"],commit=initial) {
    const {status,output}=invoke(keys,commit);
    assert.equal(status,2,JSON.stringify(output));
    assert.equal(output.status,"HOLD");
    assert.deepEqual(output.cache_hits,[]);
  }
  return {dir,root,manifest,quality,entries,e,a,initial,commitFixture,invoke,hold};
}

test("five exact independently-reviewed fixture hits",t=>{
  const f=fixture(t), {status,output}=f.invoke(KEYS);
  assert.equal(status,0,JSON.stringify(output));
  assert.deepEqual(output.cache_hits.map(e=>e.exercise),KEYS);
  assert.equal(output.source_commit,f.initial);
  assert.equal(output.live_status,"not_checked");
  for(const hit of output.cache_hits) assert.equal(hit.sha256,f.entries.get(hit.exercise).sha256);
});
test("unknown fuzzy duplicate and mixed batch hold",t=>{
  const f=fixture(t);
  for(const keys of [["chin-up"],["Chin-up "],["not a movement"],["Chin-up","Chin-up"],["Chin-up","unknown"]]) f.hold(keys);
});
test("duplicate catalog key and slug",t=>{
  const f=fixture(t);
  f.manifest.entries.push({...f.e}); f.hold(undefined,f.commitFixture());
  f.manifest.entries.pop(); f.manifest.entries.push({...f.e,exercise:"fake alias"});
  f.hold(undefined,f.commitFixture());
});
test("duplicate approval",t=>{
  const f=fixture(t);f.quality.approved_for_staging.push({...f.a});f.hold(undefined,f.commitFixture());
});
test("changed asset bytes dirty and committed",t=>{
  const f=fixture(t);appendFileSync(join(f.root,f.e.asset),"changed");
  f.hold();f.hold(undefined,f.commitFixture());
});
test("mismatched review hash and byte count",t=>{
  const f=fixture(t);f.a.sha256="a".repeat(64);f.hold(undefined,f.commitFixture());
  f.a.sha256=f.e.sha256;f.a.bytes++;f.hold(undefined,f.commitFixture());
});
test("mismatched slug and noncanonical path",t=>{
  const f=fixture(t);f.a.slug="wrong-key-deadbeef";f.hold(undefined,f.commitFixture());
  f.a.slug=f.e.slug;f.e.asset="../escaped.webp";f.hold(undefined,f.commitFixture());
});
test("symlink asset hold",t=>{
  const f=fixture(t),asset=join(f.root,f.e.asset),outside=join(f.dir,"outside.webp");
  copyFileSync(asset,outside);unlinkSync(asset);symlinkSync(outside,asset);
  f.hold(undefined,f.commitFixture());
});
test("missing and mismatched review",t=>{
  const f=fixture(t),review=f.e.photo_review,ref=review.review_ref;
  delete review.review_ref;f.hold(undefined,f.commitFixture());
  review.review_ref=ref;f.a.review_ref=ref+"0";f.hold(undefined,f.commitFixture());
  f.a.review_ref=ref;review.method="individual visual inspection";f.hold(undefined,f.commitFixture());
});
test("dirty manifest and wrong source commit",t=>{
  const f=fixture(t);f.hold(undefined,"0".repeat(40));f.hold(undefined,f.initial.slice(0,7));
  appendFileSync(join(f.root,MANIFEST),"\n");f.hold();
});
test("pending procedural conflict",t=>{
  const f=fixture(t);f.quality.remaining_procedural.push({exercise:f.e.exercise,slug:f.e.slug});f.hold(undefined,f.commitFixture());
});
test("importer rejects invalid WebP even matching hash",t=>{
  const f=fixture(t),data=Buffer.alloc(1200,120),digest=createHash("sha256").update(data).digest("hex");
  writeFileSync(join(f.root,f.e.asset),data);
  for(const row of [f.e,f.a]) {row.sha256=digest;row.bytes=data.length;}
  f.hold(undefined,f.commitFixture());
});
test("dimension metadata mismatch",t=>{
  const f=fixture(t);f.e.width=960;f.hold(undefined,f.commitFixture());
});

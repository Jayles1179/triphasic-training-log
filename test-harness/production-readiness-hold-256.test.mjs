import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {verifyGuideCatalog} from '../production-smoke-contract.mjs';

const videoSource=readFileSync(new URL('../production-source/web/exercise-videos.js',import.meta.url),'utf8');
const guideManifest=JSON.parse(readFileSync(new URL('../artifacts/missing-demos.json',import.meta.url),'utf8'));
// Execute the real shared verifier - the same exported verifyGuideCatalog the
// production smoke CLI and the pre-merge mirror run - without authenticated
// production requests. The built-asset inventory is the pristine authored
// source the build embeds as /exercise-videos.js, so each mutated served
// context below is still checked against the unmutated inventory and the
// real guide manifest, exactly as the production call binds them.
const builtAssets={'/exercise-videos.js':videoSource};
const verify=context=>verifyGuideCatalog(context,builtAssets,guideManifest.entries);
const row='Bench-supported dumbbell row';
const other='Broad jump';
function liveContext(code=videoSource,delta='') {
  const context=vm.createContext({URLSearchParams});
  vm.runInContext(code+'\n;'+delta,context);
  return context;
}
const clearedSource=videoSource.replace(/const exerciseDemoHolds = Object\.freeze\(\{[\s\S]*?\n\}\);/,'const exerciseDemoHolds = Object.freeze({});');
assert.notEqual(clearedSource,videoSource);
test('actual catalog reproduces the old null path failure; corrected smoke verifies only exact technique-only hold',()=>{
  const context=liveContext();
  const path=vm.runInContext('exerciseVideoURL('+JSON.stringify(row)+')',context);
  assert.throws(()=>path.startsWith('/cga-photoreal-'),TypeError);
  const verified=verify(context);
  assert.equal(verified.originalGuideNames.length,402);
  assert.deepEqual([...verified.verifiedHolds],[row]);
  assert.ok(verified.guidePaths.includes('/cga-photoreal-'+vm.runInContext('exerciseVideoPin("Broad jump").id',context)+'.mp4'));
  assert.ok(!verified.guidePaths.some(path=>path.includes('bench-supported-dumbbell-row-878fe61a')));
  assert.ok(verified.guidePaths.every(path=>/^\/cga-(?:photo|photoreal)-/.test(path)));
});
test('clearing the reviewed hold with known-wrong image still present must fail',()=>{
  const context=liveContext(clearedSource);
  assert.equal(vm.runInContext('exerciseVideoURL('+JSON.stringify(row)+')',context),'/cga-photo-bench-supported-dumbbell-row-878fe61a.webp');
  assert.throws(()=>verify(context),/reviewed safety hold removed before approved replacement/);
});
test('a synthetic new slug alone is not approval to clear the hold',()=>{
  const context=liveContext(clearedSource.replaceAll('bench-supported-dumbbell-row-878fe61a','synthetic-new-row-unapproved'));
  assert.equal(vm.runInContext('exerciseVideoURL('+JSON.stringify(row)+')',context),'/cga-photo-synthetic-new-row-unapproved.webp');
  assert.throws(()=>verify(context),/reviewed safety hold removed before approved replacement/);
});
test('missing non-held guide never passes',()=>{
  assert.throws(()=>verify(liveContext(videoSource,'const oldURL=exerciseVideoURL; exerciseVideoURL=name=>name==="Broad jump"?null:oldURL(name);')),/Broad jump: missing demonstration path/);
});
test('null path without explicit reviewed registry hold never passes',()=>{
  assert.throws(()=>verify(liveContext(clearedSource,'const oldURL=exerciseVideoURL; exerciseVideoURL=name=>name=== '+JSON.stringify(row)+'?null:oldURL(name);')),/reviewed safety hold removed before approved replacement/);
});
test('unapproved or extra hold key never passes',()=>{
  const extra=videoSource.replace('const exerciseDemoHolds = Object.freeze({','const exerciseDemoHolds = Object.freeze({"Broad jump":"unreviewed",');
  assert.throws(()=>verify(liveContext(extra)),/Unreviewed demonstration hold/);
});
test('held key exposing photo or external link fails even if the hold registry remains',()=>{
  assert.throws(()=>verify(liveContext(videoSource,'const oldURL=exerciseVideoURL; exerciseVideoURL=name=>name=== '+JSON.stringify(row)+'?"/cga-photo-bench-supported-dumbbell-row-878fe61a.webp":oldURL(name);')),/held demonstration still exposes media/);
  assert.throws(()=>verify(liveContext(videoSource,'const oldHTML=exerciseInlineDemoHTML; exerciseInlineDemoHTML=name=>name=== '+JSON.stringify(row)+'?oldHTML(name)+"<a href=\\"https://example.invalid\\">Video</a>":oldHTML(name);')),/expected to not match/);
});
test('held key with invalid technique cue or pin never passes',()=>{
  assert.throws(()=>verify(liveContext(videoSource,'const oldCue=exerciseTechniqueCue; exerciseTechniqueCue=name=>name=== '+JSON.stringify(row)+'?"bad cue":oldCue(name);')),/did not match/);
  assert.throws(()=>verify(liveContext(videoSource,'const oldPin=exerciseVideoPin; exerciseVideoPin=name=>name=== '+JSON.stringify(row)+'?{id:"wrong",kind:"photo"}:oldPin(name);')),/held demonstration still exposes media/);
});
test('non-held undefined, external, malformed or incorrect local path never passes',()=>{
  for(const broken of ['undefined','"https://example.invalid/foo"','"/cga-photoreal-../bad.mp4"','"/cga-photo-wrong.webp"']){
    assert.throws(()=>verify(liveContext(videoSource,'const oldURL=exerciseVideoURL; exerciseVideoURL=name=>name=== '+JSON.stringify(other)+'?'+broken+':oldURL(name);')));
  }
});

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
test('approved #111 replacement lifts the #256 safety hold; verifier reports zero holds and the exact photo path',()=>{
  const context=liveContext();
  assert.equal(vm.runInContext('JSON.stringify(Object.keys(exerciseDemoHolds))',context),'[]');
  assert.equal(vm.runInContext('exerciseDemoHeld('+JSON.stringify(row)+')',context),false);
  assert.equal(vm.runInContext('exerciseVideoURL('+JSON.stringify(row)+')',context),'/cga-photo-bench-supported-dumbbell-row-878fe61a.webp');
  const verified=verify(context);
  assert.equal(verified.originalGuideNames.length,402);
  assert.equal(verified.verifiedHolds.size,0);
  assert.ok(verified.guidePaths.includes('/cga-photo-bench-supported-dumbbell-row-878fe61a.webp'));
  assert.ok(verified.guidePaths.includes('/cga-photoreal-'+vm.runInContext('exerciseVideoPin("Broad jump").id',context)+'.mp4'));
  assert.ok(verified.guidePaths.every(path=>/^\/cga-(?:photo|photoreal)-/.test(path)));
});
test('missing non-held guide never passes',()=>{
  assert.throws(()=>verify(liveContext(videoSource,'const oldURL=exerciseVideoURL; exerciseVideoURL=name=>name==="Broad jump"?null:oldURL(name);')),/Broad jump: missing demonstration path/);
});
test('null path without an explicit reviewed registry hold never passes',()=>{
  assert.throws(()=>verify(liveContext(videoSource,'const oldURL=exerciseVideoURL; exerciseVideoURL=name=>name=== '+JSON.stringify(row)+'?null:oldURL(name);')),/missing demonstration path/);
});
test('unapproved or extra hold key never passes',()=>{
  const extra=videoSource.replace('const exerciseDemoHolds = Object.freeze({});','const exerciseDemoHolds = Object.freeze({"Broad jump":"unreviewed"});');
  assert.notEqual(extra,videoSource);
  assert.throws(()=>verify(liveContext(extra)),/Unreviewed demonstration hold/);
  const heldRow=videoSource.replace('const exerciseDemoHolds = Object.freeze({});','const exerciseDemoHolds = Object.freeze({"Bench-supported dumbbell row":"unreviewed"});');
  assert.notEqual(heldRow,videoSource);
  assert.throws(()=>verify(liveContext(heldRow)),/Unreviewed demonstration hold/);
});
test('external video text never passes even for a valid guide',()=>{
  assert.throws(()=>verify(liveContext(videoSource,'const oldHTML=exerciseInlineDemoHTML; exerciseInlineDemoHTML=name=>name=== '+JSON.stringify(row)+'?oldHTML(name)+"External video":oldHTML(name);')),/expected to not match/);
});
test('non-held undefined, external, malformed or incorrect local path never passes',()=>{
  for(const broken of ['undefined','"https://example.invalid/foo"','"/cga-photoreal-../bad.mp4"','"/cga-photo-wrong.webp"']){
    assert.throws(()=>verify(liveContext(videoSource,'const oldURL=exerciseVideoURL; exerciseVideoURL=name=>name=== '+JSON.stringify(other)+'?'+broken+':oldURL(name);')));
  }
});

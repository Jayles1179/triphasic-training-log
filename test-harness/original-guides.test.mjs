import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
const root=new URL('../',import.meta.url);
const path=p=>new URL(p,root);
const manifest=JSON.parse(readFileSync(path('artifacts/missing-demos.json'),'utf8'));
const ctx=vm.createContext({URLSearchParams});
vm.runInContext(readFileSync(path('production-source/web/exercise-videos.js'),'utf8')+
  ';globalThis.catalog={pinnedExerciseVideos,cgaOriginalDemos,cgaPhotoDemonstrations,cgaPhotorealDemos,exerciseVideoURL,exerciseInlineDemoHTML,exerciseVideoEmbedURL,exerciseDemoHeld};',ctx);
const {pinnedExerciseVideos:pins,cgaOriginalDemos:native,cgaPhotoDemonstrations:guides,cgaPhotorealDemos:photoreal,exerciseVideoURL,exerciseInlineDemoHTML,exerciseVideoEmbedURL,exerciseDemoHeld}=ctx.catalog;
const uniqueNames=new Set([...Object.keys(pins),...Object.keys(native),...Object.keys(guides)]);
function dimensions(b){
  assert.equal(b.subarray(0,4).toString(),'RIFF');assert.equal(b.subarray(8,12).toString(),'WEBP');
  assert.equal(b.readUInt32LE(4)+8,b.length);
  for(let p=12;p+8<=b.length;){
    const tag=b.subarray(p,p+4).toString(),size=b.readUInt32LE(p+4),i=p+8;
    assert.ok(i+size<=b.length,'truncated WebP chunk');
    if(tag==='VP8X')return [1+b.readUIntLE(i+4,3),1+b.readUIntLE(i+7,3)];
    if(tag==='VP8 '){assert.equal(b.subarray(i+3,i+6).toString('hex'),'9d012a');return [b.readUInt16LE(i+6)&0x3fff,b.readUInt16LE(i+8)&0x3fff];}
    if(tag==='VP8L'){assert.equal(b[i],0x2f);const v=b.readUInt32LE(i+1);return [(v&0x3fff)+1,((v>>>14)&0x3fff)+1];}
    p=i+size+(size%2);
  }
  assert.fail('missing WebP image payload');
}
test('394 exact new original guides, all 402 catalog names, 16 complete batches',()=>{
  assert.equal(manifest.missing_at_start,394);assert.equal(manifest.entries.length,394);
  assert.equal(manifest.rendered_count,394);assert.equal(manifest.missing_after_render,0);
  assert.equal(manifest.batches.length,16);assert.equal(manifest.batches.reduce((n,b)=>n+b.count,0),394);
  assert.equal(manifest.unresolved_render_errors.length,0);
  assert.equal(new Set(manifest.entries.map(e=>e.exercise)).size,394);
  assert.equal(new Set(manifest.entries.map(e=>e.slug)).size,394);
  assert.equal(uniqueNames.size,402);
  assert.equal(Object.keys(guides).length,402);
  for(const n of uniqueNames){assert.ok(Object.hasOwn(guides,n),n);assert.equal(exerciseVideoEmbedURL(n),null,n);assert.match(exerciseInlineDemoHTML(n),exerciseDemoHeld(n)?/data-demo-placeholder=/:Object.hasOwn(photoreal,n)?/inline-demo--photoreal/:/data-photo-exercise=/,n);assert.doesNotMatch(exerciseInlineDemoHTML(n),/youtube|External video/,n);}
});
test('original generated guide bytes, dimensions, exact registry and no orphan assets',()=>{
  const files=readdirSync(path('production-source/media')).filter(f=>f.startsWith('cga-photo-')).sort();
  assert.deepEqual(files,manifest.entries.map(e=>'cga-photo-'+e.slug+'.webp').sort());
  for(const e of manifest.entries){
    assert.equal(e.status,'rendered-integrity-checked',e.exercise);
    const g=guides[e.exercise];assert.ok(g,e.exercise);assert.equal(g.slug,e.slug,e.exercise);
    assert.equal(g.left,e.left);assert.equal(g.right,e.right);assert.equal(g.cue,e.cue);
    assert.ok(g.alt.includes(e.exercise));assert.equal(exerciseVideoURL(e.exercise),exerciseDemoHeld(e.exercise)?null:Object.hasOwn(photoreal,e.exercise)?'/cga-photoreal-'+photoreal[e.exercise]+'.mp4':'/cga-photo-'+e.slug+'.webp',e.exercise);
    const b=readFileSync(path(e.asset));assert.ok(b.length>1000&&b.length<150000,e.exercise);
    assert.equal(b.length,e.bytes);assert.equal(createHash('sha256').update(b).digest('hex'),e.sha256,e.exercise);
    const realistic=e.source==="original AI-generated photorealistic two-phase exercise demonstration";
    const expected=realistic?[e.width,e.height]:[960,640];
    if (realistic) assert.ok(expected[0]===1440&&expected[1]===960 || expected[0]===960&&expected[1]===640 || expected[0]===1200&&expected[1]===600,e.exercise);
    assert.deepEqual(dimensions(b),expected,e.exercise);
    assert.deepEqual([e.width,e.height],expected,e.exercise);
    if(!exerciseDemoHeld(e.exercise)&&!Object.hasOwn(photoreal,e.exercise))assert.match(exerciseInlineDemoHTML(e.exercise),new RegExp(`width="${expected[0]}" height="${expected[1]}"`),e.exercise);
    if (realistic) assert.match(g.alt,/AI-generated photo guide/,e.exercise);
  }
});
test('all eight existing guide names still map to the original five photo files',()=>{
  const existing={'Dumbbell split squat':'db-split-squat','Bodyweight squat jump':'squat-jump','Countermovement jump':'countermovement-jump','Practice countermovement jump':'countermovement-jump','Low pogos':'low-pogos','Practice low pogos':'low-pogos','Practice DB squat jump':'db-squat-jump','Light DB squat jump':'db-squat-jump'};
  for(const [name,slug] of Object.entries(existing)){
    assert.equal(guides[name]?.slug,slug);assert.deepEqual(dimensions(readFileSync(path('production-source/web/cga-photo-'+slug+'.webp'))),[960,slug==="squat-jump"?641:640],name);
  }
  for(const [a,b] of [['Back squat','Goblet squat'],['Dumbbell reverse lunge','Bodyweight reverse lunge'],['Band-assisted vertical jump or pogos','Low pogos'],['Barbell front squat','Double dumbbell front squat']])assert.notEqual(exerciseVideoURL(a),exerciseVideoURL(b),a+' / '+b);
});


test('photorealistic replacement review tracks exact names and byte integrity separately from structural coverage',()=>{
  const review=JSON.parse(readFileSync(path('artifacts/photo-quality-review.json'),'utf8'));
  const approved=new Map(review.approved_for_staging.map(x=>[x.exercise,x]));
  const pending=new Set(review.remaining_procedural.map(x=>x.exercise));
  assert.equal(approved.size+pending.size,manifest.entries.length);
  for(const e of manifest.entries){
    assert.ok(approved.has(e.exercise)!==pending.has(e.exercise),e.exercise);
    if(approved.has(e.exercise)){
      const a=approved.get(e.exercise);assert.equal(e.slug,a.slug);assert.equal(e.sha256,a.sha256);assert.equal(e.bytes,a.bytes);assert.ok(e.photo_review?.note);assert.match(e.source,/photorealistic/);assert.match(guides[e.exercise].alt,/AI-generated photo guide/);
    }else{assert.doesNotMatch(e.source,/photorealistic/);}
  }
});

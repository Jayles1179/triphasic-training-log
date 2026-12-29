import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import jsdom from 'jsdom';
const {JSDOM, requestInterceptor}=jsdom;
const src = file => readFileSync(new URL('../production-source/web/'+file,import.meta.url),'utf8');
const row='Bench-supported dumbbell row';

test('approved #111 replacement lifts the #256 safety hold; exact guide resolves to the reviewed photo',()=>{
  const c=vm.createContext({URLSearchParams});
  vm.runInContext(src('exercise-videos.js')+';globalThis.api={exerciseDemoHolds,exerciseDemoHeld,exercisePhotoFor,exercisePhotoGuideHTML,exerciseVideoURL,exerciseVideoEmbedURL,exerciseInlineDemoHTML,exerciseVideoLink,exerciseVideoButtonHTML,cgaPhotoDemonstrations,cgaPhotorealDemos}',c);
  const a=c.api;
  assert.deepEqual(Object.keys(a.exerciseDemoHolds),[]);
  assert.equal(a.exerciseDemoHeld(row),false);
  const guide=a.exercisePhotoFor(row);
  assert.equal(guide.slug,'bench-supported-dumbbell-row-878fe61a');
  assert.deepEqual([guide.left,guide.right],['Arm long, chest on pad','Row to ribs']);
  assert.equal(guide.cue,'Chest on an incline bench, feet planted. Hold one dumbbell, row your elbow toward your ribs with chest on the pad, then lower slowly.');
  assert.equal(guide.alt,'Original CGA AI-generated photo guide: Bench-supported dumbbell row. Left: Arm long, chest on pad. Right: Row to ribs.');
  assert.match(guide.alt,/AI-generated photo guide/);
  assert.doesNotMatch(guide.alt,/illustration/i);
  assert.deepEqual([guide.width,guide.height],[1200,600]);
  assert.equal(a.exerciseVideoURL(row),'/cga-photo-bench-supported-dumbbell-row-878fe61a.webp');
  assert.equal(a.exerciseVideoEmbedURL(row),null);
  const inline=JSDOM.fragment(a.exerciseInlineDemoHTML(row));
  const figure=inline.querySelector('.cga-photo-guide');
  assert.ok(figure);
  assert.equal(figure.dataset.photoExercise,row);
  const img=figure.querySelector('img.cga-photo-image');
  assert.equal(img.getAttribute('src'),'/cga-photo-bench-supported-dumbbell-row-878fe61a.webp');
  assert.equal(img.getAttribute('alt'),guide.alt);
  assert.equal(img.getAttribute('width'),'1200');
  assert.equal(img.getAttribute('height'),'600');
  assert.match(figure.querySelector('figcaption').textContent,/Chest on an incline bench.*one dumbbell/);
  assert.doesNotMatch(a.exerciseInlineDemoHTML(row),/Visual guide under review|data-demo-placeholder/);
  for(const markup of [a.exerciseVideoLink(row),a.exerciseVideoButtonHTML(row)]){
    const link=JSDOM.fragment(markup).querySelector('a');
    assert.equal(link.getAttribute('href'),'/cga-photo-bench-supported-dumbbell-row-878fe61a.webp');
    assert.equal(link.dataset.demoPhoto,'bench-supported-dumbbell-row-878fe61a');
    assert.ok(!link.dataset.demoUnavailable && !link.dataset.videoPhotoreal && !link.dataset.videoLocal && !link.dataset.videoId);
  }
  assert.match(a.exerciseVideoButtonHTML(row),/View poses/);
  for(const [key,g] of Object.entries(a.cgaPhotoDemonstrations)){
    assert.equal(a.exerciseDemoHeld(key),false,key);
    assert.equal(a.exerciseVideoURL(key),Object.hasOwn(a.cgaPhotorealDemos,key)?'/cga-photoreal-'+a.cgaPhotorealDemos[key]+'.mp4':'/cga-photo-'+g.slug+'.webp',key);
    assert.ok(a.exercisePhotoGuideHTML(key).includes(g.slug),key);
  }
});

test('PULSE Day B still prescribes chest-supported one-dumbbell row; the in-app modal shows the approved photo guide',()=>{
  const c=vm.createContext({});
  vm.runInContext(src('program-tut.js')+';globalThis.get=getSession;',c);
  for(let week=0;week<8;week++)for(const band of ['high','mid','low']){
    const exercise=c.get(week,1,{band}).exercises.find(x=>x.name===row);
    assert.ok(exercise);
    assert.match(exercise.detail,/Chest on pad.*Equipment: dumbbell \+ incline bench/);
    assert.equal(exercise.perSide,true);
    assert.equal(exercise.perHand,false);
  }
  const requests=[];
  const dom=new JSDOM('<body><div id="root"></div></body>',{url:'https://test.invalid/',runScripts:'outside-only',resources:{interceptors:[requestInterceptor(request=>{requests.push(request.url);return new Response('',{status:404});})]}});
  try{
    dom.window.eval(src('exercise-videos.js')+';globalThis.api={exerciseVideoButtonHTML};');
    const doc=dom.window.document;
    const mount=doc.getElementById('root');
    mount.innerHTML=dom.window.api.exerciseVideoButtonHTML(row);
    const link=mount.querySelector('a');
    const event=new dom.window.MouseEvent('click',{bubbles:true,cancelable:true,button:0});
    link.dispatchEvent(event);
    assert.equal(event.defaultPrevented,true);
    const modal=doc.getElementById('demo-player');
    assert.ok(modal.hasAttribute('open'));
    const frame=modal.querySelector('.demo-player-frame');
    assert.match(frame.querySelector('figcaption').textContent,/Chest on an incline bench.*one dumbbell/);
    assert.equal(frame.querySelector('img')?.getAttribute('src'),'/cga-photo-bench-supported-dumbbell-row-878fe61a.webp');
    assert.equal(frame.querySelector('img')?.getAttribute('width'),'1200');
    assert.equal(frame.querySelector('img')?.getAttribute('height'),'600');
    assert.match(frame.innerHTML,/data-photo-exercise="Bench-supported dumbbell row"/);
    assert.doesNotMatch(frame.textContent,/verified demonstration is not available/);
    assert.equal(modal.querySelector('video,iframe'),null);
    modal.querySelector('[data-demo-close]').click();
    assert.ok(!modal.hasAttribute('open'));
    assert.deepEqual(requests,[]);
  }finally{dom.window.close();}
});

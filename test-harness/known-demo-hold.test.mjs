import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import jsdom from 'jsdom';
const {JSDOM, requestInterceptor}=jsdom;
const src = file => readFileSync(new URL('../production-source/web/'+file,import.meta.url),'utf8');
const row='Bench-supported dumbbell row';

test('exact known-wrong demo gets local technique instead of any media; remaining registry unchanged',()=>{
  const c=vm.createContext({URLSearchParams});
  vm.runInContext(src('exercise-videos.js')+';globalThis.api={exerciseDemoHolds,exercisePhotoFor,exercisePhotoGuideHTML,exerciseVideoURL,exerciseVideoEmbedURL,exerciseInlineDemoHTML,exerciseVideoLink,exerciseVideoButtonHTML,cgaPhotoDemonstrations,cgaPhotorealDemos}',c);
  const a=c.api;
  assert.deepEqual(Object.keys(a.exerciseDemoHolds),[row]);
  assert.equal(a.exercisePhotoFor(row),null);
  assert.equal(a.exercisePhotoGuideHTML(row),'');
  assert.equal(a.exerciseVideoURL(row),null);
  assert.equal(a.exerciseVideoEmbedURL(row),null);
  const inline=JSDOM.fragment(a.exerciseInlineDemoHTML(row));
  assert.match(inline.textContent,/Visual guide under review/);
  assert.match(inline.textContent,/Chest on an incline bench.*one dumbbell.*familiar alternative or skip/);
  assert.equal(inline.querySelector('img,iframe,video,a'),null);
  for(const markup of [a.exerciseVideoLink(row),a.exerciseVideoButtonHTML(row)]){
    const link=JSDOM.fragment(markup).querySelector('a');
    assert.equal(link.getAttribute('href'),'#demo-unavailable');
    assert.equal(link.dataset.demoUnavailable,'true');
    assert.ok(!link.dataset.demoPhoto && !link.dataset.videoPhotoreal && !link.dataset.videoLocal && !link.dataset.videoId);
  }
  for(const [key,guide] of Object.entries(a.cgaPhotoDemonstrations)){
    if(key===row)continue;
    assert.equal(a.exerciseVideoURL(key),Object.hasOwn(a.cgaPhotorealDemos,key)?'/cga-photoreal-'+a.cgaPhotorealDemos[key]+'.mp4':'/cga-photo-'+guide.slug+'.webp',key);
    assert.ok(a.exercisePhotoGuideHTML(key).includes(guide.slug),key);
    assert.ok(!a.exerciseInlineDemoHTML(key).includes('Visual guide under review'),key);
  }
});

test('PULSE Day B always prescribes chest-supported one-dumbbell row; held modal never loads media',()=>{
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
    assert.match(modal.querySelector('.demo-player-cue').textContent,/incline bench.*one dumbbell/);
    assert.match(modal.querySelector('.demo-player-frame').textContent,/verified demonstration is not available/);
    assert.equal(modal.querySelector('img,video,iframe'),null);
    modal.querySelector('[data-demo-close]').click();
    assert.ok(!modal.hasAttribute('open'));
    assert.deepEqual(requests,[]);
  }finally{dom.window.close();}
});

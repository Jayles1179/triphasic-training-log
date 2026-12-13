import assert from 'node:assert/strict';
import {JSDOM,VirtualConsole} from 'jsdom';
const base='http://127.0.0.1:8765';
for(const path of ['/library','/builder','/workouts','/workout/power']){
 const res=await fetch(base+path);assert.equal(res.status,200);assert.match(await res.text(),/Custom Training/);
 const no=await fetch(base+path,{headers:{'x-preview-no-auth':'1'},redirect:'manual'});assert.equal(no.status,302);assert.match(no.headers.get('location'),/signin/);
}
const main=await (await fetch(base+'/')).text();assert.doesNotMatch(main,/href="\/library"/); // link removed 2026-12-13 (Jason): builder kept for a later release, reachable at /library only
const html=await(await fetch(base+'/library')).text(), script=await(await fetch(base+'/custom-training.js')).text();
const cache=new Map();const errors=[];const vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
function open(path){const dom=new JSDOM(html,{url:base+path,runScripts:'outside-only',virtualConsole:vc,pretendToBeVisual:true});const w=dom.window;
 w.structuredClone=structuredClone;w.confirm=()=>true;w.HTMLDialogElement.prototype.showModal=function(){this.open=true};w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event('close'))};
 w.indexedDB={open(){const req={result:{transaction(){const tx={objectStore(){return {get(key){const r={};queueMicrotask(()=>{r.result=cache.get(key);r.onsuccess()});return r},put(value,key){cache.set(key,structuredClone(value));queueMicrotask(()=>tx.oncomplete())}}}};return tx}}};queueMicrotask(()=>req.onsuccess());return req}};
 w.eval(script);return dom}
const wait=async(fn)=>{for(let i=0;i<100;i++){if(fn())return;await new Promise(r=>setTimeout(r,10))}throw Error('Timed out')};
const click=(d,s)=>{const el=d.window.document.querySelector(s);assert.ok(el,s);el.click()};
const input=(d,s,v)=>{const el=d.window.document.querySelector(s);assert.ok(el,s);el.value=v;el.dispatchEvent(new d.window.Event('input',{bubbles:true}))};
let d=open('/library');await wait(()=>d.window.document.querySelectorAll('.tile').length===6);
assert.equal(d.window.document.querySelectorAll('.tile svg').length,6);assert.ok(d.window.document.querySelectorAll('animate').length>30);
input(d,'#search','hamstrings');assert.equal(d.window.document.querySelectorAll('.tile').length,2);input(d,'#search','');
click(d,'[data-edit="clean"]');input(d,'[name="name"]','Dumbbell Hang Clean (updated)');d.window.document.querySelector('#exercise-form').dispatchEvent(new d.window.Event('submit',{bubbles:true,cancelable:true}));await wait(()=>!d.window.document.querySelector('dialog').open);
click(d,'nav a[data-tab="builder"]');input(d,'#title','Integration test workout');click(d,'[data-add="clean"]');click(d,'[data-add="squat"]');input(d,'[data-index="0"][data-field="sets"]','5');click(d,'[data-move="1"][data-delta="-1"]');click(d,'[data-save-workout]');await wait(()=>d.window.document.querySelector('#status').textContent==='Workout saved');assert.equal(cache.get('jason').workouts.at(-1).items[1].sets,5);assert.equal(cache.get('jason').exercises[0].defaultSets,4);
const id=cache.get('jason').workouts.at(-1).id;d.window.close();
d=open('/workout/'+id);await wait(()=>d.window.document.querySelectorAll('.exercise-row').length===2);assert.match(d.window.document.body.textContent,/Dumbbell Hang Clean \(updated\)/);click(d,'.exercise-row');assert.ok(d.window.document.querySelector('dialog svg animate'));click(d,'[data-set="0"]');await wait(()=>d.window.document.querySelector('#status').textContent==='Set progress saved');assert.match(d.window.document.querySelector('#timer').textContent,/1:30|1:29/);d.window.close();
d=open('/workout/'+id);await wait(()=>d.window.document.querySelectorAll('.exercise-row').length===2);assert.match(d.window.document.body.textContent,/1 \/ 9 sets complete/);d.window.close();assert.deepEqual(errors,[]);console.log('Custom training integration: auth, routes, seeded motion, search, master edit, independent prescriptions, ordering, persisted workout, set checklist and rest timer passed.');

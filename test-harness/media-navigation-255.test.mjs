import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {JSDOM} from "jsdom";
const source=readFileSync(new URL("../production-source/web/exercise-videos.js",import.meta.url),"utf8");
const markup=`<main id="view">
  <section class="exercise"><a class="exercise-video-link" href="/asset" data-exercise-video="Goblet squat">Goblet squat</a></section>
  <div class="set-card up-next" data-row-log-key="dead-bug" data-row-set="0"><a class="cga-photo-enlarge" href="/asset" data-exercise-video="Dead bug">Dead bug</a><button data-next-set>Complete set</button></div>
  <div class="set-card" data-row-log-key="dead-bug" data-row-set="1"><a class="cga-photo-enlarge" href="/asset" data-exercise-video="Dead bug">Second set</a></div>
  <button data-cga-full>Full workout</button>
</main>`;
function fixture(html=markup){
 const dom=new JSDOM(html,{runScripts:"outside-only",pretendToBeVisual:true});
 dom.window.eval(source);
 return dom;
}
const clickOpen=(d,a)=>{
 a.focus();assert.equal(d.activeElement,a);
 a.click();const dialog=d.getElementById("demo-player");
 assert.ok(dialog.open&&!dialog.hidden);
 assert.equal(d.activeElement,dialog.querySelector("[data-demo-close]"));
 return dialog;
};
const assertClosed=dialog=>{
 assert.ok(dialog.hidden&&!dialog.open);
 assert.equal(dialog.querySelector("img,iframe,video"),null);
};
test("media Close restores genuinely visible opener and stops mounted playback",()=>{
 const dom=fixture(), d=dom.window.document;
 try{
  const opener=d.querySelector(".exercise-video-link"), dialog=clickOpen(d,opener);
  assert.ok(dialog.querySelector("video"));
  dialog.querySelector("[data-demo-close]").click();
  assertClosed(dialog);assert.equal(d.activeElement,opener);
 }finally{dom.window.close();}
});
test("redrawn workout restores exact recreated set opener, never another set",()=>{
 const dom=fixture(),d=dom.window.document;
 try{
  const row=d.querySelector(".set-card.up-next"),opener=row.querySelector("a"),dialog=clickOpen(d,opener);
  assert.ok(dialog.querySelector("img"));
  const replacement=row.cloneNode(true);row.replaceWith(replacement);
  const next=replacement.querySelector("a");
  assert.equal(opener.isConnected,false);
  dialog.querySelector("[data-demo-close]").click();
  assertClosed(dialog);assert.equal(d.activeElement,next);
 }finally{dom.window.close();}
});
test("collapsed opener falls back to visible exact exercise or workout control",()=>{
 const dom=fixture(),d=dom.window.document;
 try{
  const row=d.querySelector(".set-card.up-next"),opener=row.querySelector("a"),dialog=clickOpen(d,opener);
  opener.style.display="none";
  d.querySelector('.set-card[data-row-set="1"]').hidden=true;
  dialog.querySelector("[data-demo-close]").click();
  assertClosed(dialog);assert.equal(d.activeElement,row.querySelector("[data-next-set]"));
 }finally{dom.window.close();}
});
test("Escape belongs to focused demo only, leaving the parent or another modal open",()=>{
 const dom=fixture('<dialog open id="parent"><a href="/asset" data-exercise-video="Dead bug">Exercise</a><button>Parent</button></dialog><dialog id="other"><button>Other</button></dialog>'),d=dom.window.document,w=dom.window;
 try{
  const parent=d.querySelector("#parent"),opener=parent.querySelector("a"),dialog=clickOpen(d,opener);
  let globalEscapes=0;d.addEventListener("keydown",e=>{if(e.key==="Escape")globalEscapes++;});
  const nestedEscape=new w.KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true});
  dialog.querySelector("[data-demo-close]").dispatchEvent(nestedEscape);
  assert.ok(nestedEscape.defaultPrevented);assert.equal(globalEscapes,0);
  assertClosed(dialog);assert.ok(parent.open);assert.equal(d.activeElement,opener);
  clickOpen(d,opener);
  const other=d.querySelector("#other");other.open=true;other.querySelector("button").focus();
  const otherEscape=new w.KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true});
  other.querySelector("button").dispatchEvent(otherEscape);
  assert.ok(dialog.open&&!dialog.hidden);assert.equal(globalEscapes,1);
  w.eval("exerciseVideoClose()");
  assertClosed(dialog);assert.equal(d.activeElement,other.querySelector("button"));assert.ok(other.open&&parent.open);
 }finally{dom.window.close();}
});

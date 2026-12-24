import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {JSDOM} from "jsdom";
const web=new URL("../production-source/web/",import.meta.url);
const css=await readFile(new URL("style.css",web),"utf8");
const standalone=await readFile(new URL("custom-training.html",web),"utf8");
const voice=await readFile(new URL("voice-set.js",web),"utf8");
test("shared native modal CSS contract is explicit, viewport-bounded and scrollable",()=>{
 const contract=css.split("/* #255 modal dismissal contract:").at(-1);
 assert.notEqual(contract,css);
 for(const edge of ["top","bottom","left","right"]) assert.match(contract,new RegExp("safe-area-inset-"+edge));
 assert.match(contract,/\.demo-player,\.cga-preflight,\.cga-voice-review,\.cga-info-dialog\s*\{[^}]*100vh[^}]*100dvh[^}]*overflow:auto[^}]*overscroll-behavior:contain/);
 assert.match(contract,/\.demo-player-head,\.cga-preflight-head,\.cga-voice-head,\.cga-fb-dialog-head,\.cga-info-head\s*\{[^}]*position:sticky/);
 assert.match(contract,/\.demo-player-close,\.cga-preflight-close,\.cga-fb-x,\.cga-voice-x,\.cga-info-close\s*\{[^}]*min-width:44px;min-height:44px/);
 assert.match(standalone,/dialog>\.heading\{position:sticky;top:0/);
 assert.match(standalone,/dialog \[data-close\]\{[^}]*min-width:44px;min-height:44px/);
 assert.match(contract,/\.cga-end-notes \.cga-end-back\{\s*position:fixed/);
});
test("actual voice review top X and Escape abort recognition, no confirm, restore focus",()=>{
 let attempt=null,confirmed=0;
 const dom=new JSDOM('<div class="set-card" data-row-set="0"><div class="cga-active-exercise-title">Bench</div><input data-field="value" aria-label="Result, Reps" type="number" min="0" max="100" step="1" inputmode="numeric"><input data-field="rpe" type="number" min="1" max="10" step=".5" inputmode="decimal"><button id="open">Voice</button></div>',{runScripts:"dangerously",pretendToBeVisual:true,beforeParse(w){
   w.HTMLDialogElement.prototype.showModal=function(){this.open=true};
   w.HTMLDialogElement.prototype.close=function(){this.open=false;this.dispatchEvent(new w.Event("close"))};
   w.SpeechRecognition=class{start(){attempt=this}abort(){this.aborted=true}};
 }});
 const w=dom.window,d=w.document,btn=d.querySelector("#open"),card=d.querySelector(".set-card");
 try{
  w.eval(voice+"\nwindow.__openVoice=cgaOpenVoiceReview");
  for(const mode of ["X","Escape"]){
   btn.focus();w.__openVoice(card,()=>confirmed++);
   const dialog=d.querySelector(".cga-voice-review"),close=dialog.querySelector(".cga-voice-x");
   assert.equal(d.activeElement,close);assert.equal(close.getAttribute("aria-label"),"Close voice log");
   assert.equal(close.type,"button");assert.equal(dialog.querySelectorAll("[data-voice-cancel]").length,2);
   dialog.querySelector("[data-voice-listen]").click();assert.ok(attempt);
   if(mode==="X")close.click();else dialog.dispatchEvent(new w.Event("cancel",{cancelable:true}));
   assert.equal(attempt.aborted,true);assert.equal(d.querySelector("dialog"),null);assert.equal(d.activeElement,btn);
   assert.equal(confirmed,0);assert.equal(card.querySelector('[data-field="value"]').value,"");
  }
 }finally{dom.window.close()}
});

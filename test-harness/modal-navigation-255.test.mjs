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

import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";


import { execFileSync } from "node:child_process";
import { Readable } from "node:stream";


const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
const WEB = SOURCE_DIR + "web/";
const results = [];
function check(name, condition, detail = "") {
  results.push({ name, pass: !!condition });
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, timeout = 8000, step = 25) {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (fn()) return true; await sleep(step); }
  return fn();
}

// ---------- Parts B + C ----------
execFileSync("node", ["scripts/build.mjs"], { cwd: SOURCE_DIR, stdio: "inherit" });
const workerSource = await readFile(SOURCE_DIR + "dist/server/index.js", "utf8");
const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"));
const schema = await readFile(SOURCE_DIR + "drizzle/0000_training_logs.sql", "utf8");
const JASON_PIN = "jason-test-pin", MEGAN_PIN = "megan-test-pin", RPE_PIN = "rpe-test-pin";

const database = new DatabaseSync(":memory:");
database.exec(schema);
const env = {
  DB: { prepare(sql) {
    const statement = database.prepare(sql);
    const wrap = values => ({
      first: async () => statement.get(...values),
      run: async () => statement.run(...values),
      all: async () => ({ results: statement.all(...values) })
    });
    return { bind: (...values) => wrap(values), ...wrap([]) };
  }, async batch(statements) { database.exec("BEGIN"); try { const out = []; for (const statement of statements) out.push(await statement.run()); database.exec("COMMIT"); return out; } catch (error) { database.exec("ROLLBACK"); throw error; } } },
  APP_PIN: JASON_PIN, MEGAN_PIN, RPE_PIN, SESSION_SECRET: "video-test-secret"
};
let origin;
const server = createServer(async (incoming, outgoing) => {
  try {
    const method = incoming.method;
    const body = method === "GET" || method === "HEAD" ? undefined : Readable.toWeb(incoming);
    const request = new Request(new URL(incoming.url, origin),
      { method, headers: new Headers(incoming.headers), body, duplex: "half" });
    const response = await worker.fetch(request, env);
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) { outgoing.writeHead(500); outgoing.end(String(error)); }
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
origin="http://127.0.0.1:"+server.address().port;

async function signin(pin) {
  const response = await fetch(origin + "/signin", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ pin }), redirect: "manual"
  });
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
}
async function loadApp(cookie) {
  const nodeFetch = globalThis.fetch, nodeClone = globalThis.structuredClone;
  const html = await (await nodeFetch(origin + "/", { headers: { Cookie: cookie } })).text();
  const dom = new JSDOM(html, {
    url: origin + "/", resources: "usable", runScripts: "dangerously", pretendToBeVisual: true,
    beforeParse(window) {
      window.innerWidth=390;window.innerHeight=844;window.scrollTo=()=>{};window.HTMLDialogElement.prototype.showModal??=function(){this.open=true};window.HTMLDialogElement.prototype.close??=function(){this.open=false};window.structuredClone = value => nodeClone(value);
      window.CSS = window.CSS || {};
      window.CSS.escape = window.CSS.escape || (value => String(value).replace(/[^a-zA-Z0-9_-]/g, c => "\\" + c));
      if (!window.Element.prototype.scrollIntoView) window.Element.prototype.scrollIntoView = () => {};
      window.open = () => null;
      window.fetch = async (input, init = {}) => {
        const url = new URL(typeof input === "string" ? input : input.url, origin + "/");
        const headers = new Headers(init.headers || {});
        if (!headers.has("Origin")) headers.set("Origin", origin);
        headers.set("Cookie", cookie);
        return nodeFetch(url, { ...init, headers });
      };
    }
  });
  assert.ok(await until(()=>dom.window.document.querySelector("#start-workout"),10000));assert.ok(await until(()=>{try{return dom.window.eval("journalReady")}catch{return false}},10000));
  return dom;
}


async function newMember(jason, program, name) {
  const created = await (await fetch(origin + "/members", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: jason, Origin: origin },
    body: new URLSearchParams({ action: "create", name, program }), redirect: "manual"
  })).text();
  const pin = created.match(/<strong>(\d{6})<\/strong>/)?.[1];
  if (!pin) return null;
  const cookie = await signin(pin);
  await fetch(origin + "/api/screening", {
    method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie, Origin: origin },
    body: JSON.stringify({ birthYear: 1990, underage: false, answers: [false, false, false, false, false, false, false], attested: true })
  });
  return cookie;
}

test("actual twelve authenticated shared program shells, native info exit, nested preflight/summary and active rest invariant",async()=>{
 const jason=await signin(JASON_PIN),programs=["triphasic","megan","rpe","athlete","cobalt","alloy","conjugate","essentials","functional","furnace","ignition","tut"];
 let passed=0;
 try{
  for(const program of programs){
   const cookie=program==="triphasic"?jason:program==="megan"?await signin(MEGAN_PIN):program==="rpe"?await signin(RPE_PIN):await newMember(jason,program,"Modal fixture "+program);
   assert.ok(cookie,program+" synthetic auth");
   const dom=await loadApp(cookie),w=dom.window,d=w.document;
   try{
    assert.equal(w.eval("programMeta.program"),program);
    w.eval('state.week=0;state.day=0;state.sessions[keyFor(0,0)]={sets:{},band:"mid"};renderWorkoutView()');
    if(program==="triphasic")w.eval('state.sessions[keyFor(0,0)].workoutStartedAt=Date.now();renderWorkoutView();startSetRest(view.querySelector(".set-card[data-rest-seconds]"))');
    const opener=d.querySelector(".set-card.up-next [data-info-tip],.set-card [data-info-tip], [data-info-tip]");
    assert.ok(opener,program+" info opener");assert.equal(opener.getAttribute("aria-haspopup"),"dialog");
    const before=w.eval("JSON.stringify(state.sessions)"),clock=w.eval("activeRest?.end??null"),viewBefore=d.querySelector("#view").firstElementChild;
    if(program==="triphasic")assert.ok(clock>Date.now(),"active rest actually started");
    opener.click();
    let dialog=d.querySelector("#cga-info-dialog"),close=dialog?.querySelector("[data-info-close]");
    assert.ok(dialog?.open&&close,program+" native explanation close");
    assert.equal(d.activeElement,close);assert.equal(opener.getAttribute("aria-expanded"),"true");
    assert.equal(w.eval("cgaPwaSafetyState().endFlow"),true);
    close.click();assert.equal(d.querySelector("#cga-info-dialog"),null);assert.equal(d.activeElement,opener);
    assert.equal(opener.getAttribute("aria-expanded"),"false");assert.equal(d.querySelector("#view").firstElementChild,viewBefore,"no rerender");
    assert.equal(w.eval("JSON.stringify(state.sessions)"),before);assert.equal(w.eval("activeRest?.end??null"),clock);
    opener.click();dialog=d.querySelector("#cga-info-dialog");dialog.dispatchEvent(new w.Event("cancel",{cancelable:true}));
    assert.equal(d.querySelector("#cga-info-dialog"),null);assert.equal(d.activeElement,opener);
    if(program==="triphasic"){
     const card=opener.closest(".set-card");
     const rowKey=card?.dataset.rowLogKey,rowSet=card?.dataset.rowSet;
     opener.click();w.eval("render()");
     assert.equal(d.querySelector("#cga-info-dialog"),null);
     assert.equal(d.activeElement.closest(".set-card")?.dataset.rowLogKey,rowKey);
     assert.equal(d.activeElement.closest(".set-card")?.dataset.rowSet,rowSet);
     assert.equal(w.eval("activeRest?.end??null"),clock);
     assert.equal(w.eval("JSON.stringify(state.sessions)"),before);
     assert.equal(w.eval("cgaPwaSafetyState().endFlow"),false);
     w.eval("stopRest()");
    }
    if(program==="conjugate"){
     // Explicitly exercise the authentic authored Tempered info buttons:
     // they remain real controls after the #254 bounded detail sanitizer
     // is integrated, not escaped text or a generic RPE substitute.
     for(const [tip,title] of [["conj-me","Max Effort"],["conj-topset","Top set"]]){
      const info=Array.from(d.querySelectorAll('[data-info-tip="'+tip+'"]')).find(button=>!button.closest("[hidden]"));
      assert.ok(info,"Tempered actual "+tip+" control");
      assert.equal(info.getAttribute("aria-haspopup"),"dialog");
      info.focus();info.click();
      const ownDialog=d.querySelector("#cga-info-dialog");
      assert.ok(ownDialog?.open);assert.match(ownDialog.querySelector("#cga-info-title").textContent,new RegExp(title,"i"));
      ownDialog.querySelector("[data-info-close]").click();
      assert.equal(d.querySelector("#cga-info-dialog"),null);assert.equal(d.activeElement,info);
      assert.equal(w.eval("JSON.stringify(state.sessions)"),before);
     }
    }
    if(program==="rpe"){
     w.eval('state.sessions[keyFor(0,0)]={sets:{}};renderWorkoutView()');
     d.querySelector("#start-workout").click();
     const preflight=d.querySelector("#cga-preflight");assert.ok(preflight?.open);
     const details=preflight.querySelector("details");if(details){details.open=true;assert.ok(await until(()=>w.eval("cgaPreflightDraft.detailed===true")),"detailed disclosure state settled");}
     const inner=preflight.querySelector("[data-info-tip]");assert.ok(inner,"actual detailed preflight info");
     const safeBefore=w.eval("JSON.stringify(state.sessions)");
     inner.click();assert.ok(d.querySelector("#cga-info-dialog")?.open);assert.ok(preflight.open);
     d.querySelector("[data-info-close]").click();assert.ok(preflight.open);assert.equal(d.activeElement,inner);
     assert.equal(w.eval("JSON.stringify(state.sessions)"),safeBefore);
     // A normal journal-driven view remount must dispose the child
     // before the new native parent can enter the top layer.
     preflight.scrollTop=73;const draftBefore=w.eval("JSON.stringify(cgaPreflightDraft)");inner.click();
     assert.ok(d.querySelector("#cga-info-dialog")?.open);
     w.eval("render()");
     const remounted=d.querySelector("#cga-preflight");
     assert.ok(remounted?.open&&remounted!==preflight,"parent remounted");
     assert.equal(d.querySelector("#cga-info-dialog"),null,"no stale top-layer child");
     assert.equal(remounted.scrollTop,73,"parent scroll retained");
     assert.ok(remounted.querySelector("details").open,"expanded safety details retained");
     assert.equal(d.activeElement,remounted.querySelector("[data-info-tip]"),"focus returned to recreated opener");
     assert.equal(w.eval("JSON.stringify(state.sessions)"),safeBefore);
     assert.equal(w.eval("JSON.stringify(cgaPreflightDraft)"),draftBefore);
     assert.equal(w.eval("cgaPwaSafetyState().endFlow"),false);assert.equal(w.eval("cgaPwaSafetyState().readinessDraft"),true);
     remounted.querySelector("[data-preflight-cancel]").click();assert.equal(d.querySelector("#cga-preflight"),null);
     assert.equal(w.eval("JSON.stringify(state.sessions)"),safeBefore);
     w.eval('cgaEndStage="notes"');
     const feedback=d.createElement("div");feedback.setAttribute("data-cga-fb-modal","");feedback.innerHTML="<button>Cancel</button>";d.body.append(feedback);
     const cancel=feedback.querySelector("button");cancel.focus();
     cancel.dispatchEvent(new w.KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true}));
     assert.equal(w.eval("cgaEndStage"),"notes");feedback.remove();w.eval("cgaEndStage=null");
    }
    passed++;
   }finally{dom.window.close()}
  }
  assert.equal(passed,12);
 }finally{await new Promise(resolve=>server.close(resolve));database.close()}
});

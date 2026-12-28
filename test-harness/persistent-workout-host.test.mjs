import {test,after} from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {DatabaseSync} from "node:sqlite";
import {readFile} from "node:fs/promises";
import {execFileSync} from "node:child_process";
import {Readable} from "node:stream";
import {JSDOM,VirtualConsole} from "jsdom";
const SOURCE=new URL("../production-source/",import.meta.url).pathname;
execFileSync("node",["scripts/build.mjs"],{cwd:SOURCE,stdio:"inherit"});
const {default:worker}=await import("data:text/javascript;base64,"+Buffer.from(await readFile(SOURCE+"dist/server/index.js","utf8")).toString("base64"));
const db=new DatabaseSync(":memory:");db.exec(await readFile(SOURCE+"drizzle/0000_training_logs.sql","utf8"));
const env={DB:{prepare(sql){const st=db.prepare(sql);const bind=v=>({first:async()=>st.get(...v),run:async()=>st.run(...v),all:async()=>({results:st.all(...v)})});return {bind:(...v)=>bind(v),...bind([])};},
  async batch(statements){db.exec("BEGIN");try{const out=[];for(const s of statements)out.push(await s.run());db.exec("COMMIT");return out;}catch(e){db.exec("ROLLBACK");throw e;}}},
  APP_PIN:"jason-test-pin",MEGAN_PIN:"megan-test-pin",RPE_PIN:"rpe-test-pin",SESSION_SECRET:"isolated-timer-host-fixture"};
let origin;const server=createServer(async(req,res)=>{try{
 const body=req.method==="GET"||req.method==="HEAD"?undefined:Readable.toWeb(req);
 const r=await worker.fetch(new Request(new URL(req.url,origin),{method:req.method,headers:new Headers(req.headers),body,duplex:"half"}),env);
 res.writeHead(r.status,Object.fromEntries(r.headers));res.end(Buffer.from(await r.arrayBuffer()));
}catch(e){res.writeHead(500);res.end(String(e));}});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));origin="http://127.0.0.1:"+server.address().port;
after(async()=>{await new Promise(r=>server.close(r));db.close();});
const until=async(fn,limit=8000)=>{const start=Date.now();while(Date.now()-start<limit){if(await fn())return true;await new Promise(r=>setTimeout(r,40));}return false;};
const signin=async pin=>(await fetch(origin+"/signin",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({pin}),redirect:"manual"})).headers.get("set-cookie")?.split(";")[0];
// #264 account/journal context proofs: take them from the real served
// page for this synthetic account, never mint or guess a token.
const pageProof=async(cookie,name)=>{
 const html=await(await fetch(origin+"/",{headers:{Cookie:cookie}})).text();
 const proof=html.match(new RegExp('<meta name="'+name+'" content="([A-Za-z0-9_-]{43})"'))?.[1];
 assert.ok(proof,"served "+name+" proof");return proof;
};
const createMember=async(owner,program,name="Synthetic "+program)=>{
 const html=await(await fetch(origin+"/members",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded",Cookie:owner},body:new URLSearchParams({action:"create", adult: "1",name,program}),redirect:"manual"})).text();
 const pin=html.match(/<strong>(\d{6})<\/strong>/)?.[1];assert.ok(pin,program);
 const cookie=await signin(pin);
 const screen=await(await fetch(origin+"/api/screening",{method:"POST",headers:{"Content-Type":"application/json",Cookie:cookie,Origin:origin,"X-CGA-Account-Context":await pageProof(cookie,"account-context")},body:JSON.stringify({birthYear:1990,underage:false,answers:[false,false,false,false,false,false,false],attested:true})})).json();
 assert.equal(screen.status,"cleared");return cookie;
};
async function load(cookie,cache={},clock=null,path="/",observeStorage=false){
 const html=await(await fetch(origin+path,{headers:{Cookie:cookie}})).text();
 const virtualConsole=new VirtualConsole();const errors=[];virtualConsole.on("jsdomError",e=>{if(!String(e.message).includes("Could not load img"))errors.push(String(e.message));});
 const dom=new JSDOM(html,{url:origin+path,resources:"usable",runScripts:"dangerously",pretendToBeVisual:true,virtualConsole,beforeParse(w){
  w.structuredClone=structuredClone;w.CSS=w.CSS||{};w.CSS.escape=w.CSS.escape||((v)=>String(v).replace(/[^a-zA-Z0-9_-]/g,c=>"\\"+c));w.scrollTo=()=>{};w.Element.prototype.scrollIntoView=()=>{};
  if(clock)w.Date.now=()=>clock.value;
  for(const [k,v] of Object.entries(cache))w.localStorage.setItem(k,v);
  if(observeStorage){
    w.__restStorageCalls=0;
    for(const method of ["getItem","setItem","removeItem"]){
      const original=w.Storage.prototype[method];
      w.Storage.prototype[method]=function(key,...args){
        if(String(key).startsWith("cga-rest-clock-v1:"))w.__restStorageCalls++;
        return original.call(this,key,...args);
      };
    }
  }
  w.fetch=(input,init={})=>{const h=new Headers(init.headers||{});h.set("Cookie",cookie);h.set("Origin",origin);return fetch(new URL(typeof input==="string"?input:input.url,origin),{...init,headers:h});};
 }});
 assert.ok(await until(()=>/Log synced|Control-room preview/.test(dom.window.document.querySelector("#journal-status")?.textContent??"")),"journal loaded: "+errors.join("; "));
 return dom;
}
const cacheOf=w=>Object.fromEntries(Array.from({length:w.localStorage.length},(_,i)=>{const k=w.localStorage.key(i);return [k,w.localStorage.getItem(k)];}));
const readRest=w=>JSON.parse(w.localStorage.getItem(w.eval("cgaRestCacheKey()"))||"null");
const setCard=(w,card)=>{
 for(const input of card.querySelectorAll("input[data-field]")){
   input.value=input.dataset.field==="load"?"20":input.dataset.field==="rpe"?"5":"3";
   input.dispatchEvent(new w.Event("input",{bubbles:true}));
 }
 card.querySelector("[data-next-set]").click();
};
function day(w,d=0){w.__day=d;w.eval('state.week=0;state.day=window.__day;state.sessions[keyFor(0,state.day)]={sets:{},note:"",band:"high",cycleVersion:1,...(programMeta.program==="furnace"?{}:{workoutStartedAt:Date.now()})};cgaFullWorkout=true;render()');}
test("actual authenticated shared dock, rest lifecycle, session isolation and all programs",async()=>{
 let dom;const owner=await signin("jason-test-pin");
 try{
  const clock={value:Date.now()};
  dom=await load(owner,{},clock);let w=dom.window;day(w,1);
  let d=w.document;
  const card=d.querySelector('.set-card[data-row-exercise="bench"][data-rest-key]');
  assert.ok(card,"Forged bench");setCard(w,card);
  assert.equal(w.eval("activeRest.status"),"running");
  const prescribed=readRest(w).prescribedMs;assert.equal(prescribed,90000);
  const exactKey=w.eval("activeRest.key"),sid=w.eval("timerTick");
  for(let i=0;i<25;i++)w.eval("render()");
  assert.equal(w.eval("timerTick"),sid,"redraws retain only one ticker");
  assert.equal(d.querySelectorAll(".workout-clock").length,1);
  const initial=JSON.stringify(w.eval("currentRecord().sets"));
  // Dismissing an in-app panel and switching the focused exercise re-render
  // the workout; neither may clear, restart or shift the running rest.
  const restEnd=readRest(w).end;
  const tip=d.querySelector(".info-tip-button");assert.ok(tip,"RPE info panel trigger");
  tip.click();assert.ok(d.querySelector("#cga-info-modal.cga-modal"),"info opens in the shared #263 modal, not inline");
  assert.equal(d.querySelectorAll(".workout-clock").length,1,"dock stays mounted with the modal open");
  d.querySelector("#cga-info-modal .cga-modal-gotit").click();
  assert.equal(d.querySelector("#cga-info-modal"),null,"Got it dismisses the shared modal");
  const flow=d.querySelector("#cga-workout-flow");
  if(flow){flow.click();flow.click();}
  assert.equal(w.eval("activeRest.key"),exactKey,"panel dismissal keeps the same rest");
  assert.equal(w.eval("activeRest.end"),restEnd,"panel dismissal does not shift the rest end");
  assert.equal(readRest(w).end,restEnd,"saved rest survives panel dismissal");
  assert.equal(d.querySelectorAll(".workout-clock").length,1,"one dock after panel dismissal");
  assert.ok(w.eval("timerTick")!==undefined,"rest ticker keeps running after panel dismissal");
  clock.value+=40000;w.eval("updateTimer()");assert.equal(readRest(w).end-clock.value,50000);
  d.querySelector('[data-rest-action="adjust"][data-rest-delta="30000"]').click();
  assert.equal(readRest(w).end-clock.value,80000);
  d.querySelector('[data-rest-action="adjust"][data-rest-delta="-30000"]').click();
  assert.equal(readRest(w).end-clock.value,50000);
  d.querySelector("[data-workout-pause]").click();
  assert.equal(readRest(w).pauseReason,"workout");clock.value+=60000;w.eval("updateTimer()");
  assert.equal(readRest(w).remainingMs,50000);
  d.querySelector("[data-workout-pause]").click();
  assert.equal(readRest(w).status,"running");assert.equal(readRest(w).end-clock.value,50000);
  d.querySelector('[data-rest-action="pause"]').click();assert.equal(readRest(w).pauseReason,"manual");
  d.querySelector("[data-workout-pause]").click();d.querySelector("[data-workout-pause]").click();
  assert.equal(readRest(w).pauseReason,"manual");
  d.querySelector('[data-rest-action="reset"]').click();assert.equal(readRest(w).remainingMs,prescribed);
  d.querySelector('[data-rest-action="resume"]').click();assert.equal(readRest(w).end-clock.value,prescribed);
  assert.equal(JSON.stringify(w.eval("currentRecord().sets")),initial,"rest actions never edit completed set");
  await w.eval("synchronizeJournal()");const cache=cacheOf(w);dom.window.close();
  clock.value+=10000;dom=await load(owner,cache,clock);w=dom.window;d=w.document;
  // Select the exact day if landing restored a different view.
  w.eval("state.week=0;state.day=1;render()");
  assert.equal(readRest(w).key,exactKey);assert.equal(w.eval("activeRest.key"),exactKey);
  assert.equal(readRest(w).end-clock.value,80000);
  assert.equal(JSON.stringify(w.eval("currentRecord().sets")),initial);
  // Input focus cannot remove the semantic dock; browser geometry is a separate gate.
  d.querySelector(".set-card.up-next input")?.focus();
  assert.equal(d.querySelectorAll(".workout-clock").length,1);
  assert.equal(d.querySelector(".workout-clock").hidden,false);
  clock.value+=80000;w.eval("updateTimer()");
  assert.equal(readRest(w).status,"finished");assert.ok(d.querySelector(".workout-clock").classList.contains("rest-expired"));
  assert.equal(w.eval("timerTick"),undefined,"finished stops ticker");
  d.querySelector("[data-rest-action='reset']").click();assert.equal(readRest(w).remainingMs,prescribed);
  d.querySelector("[data-rest-ready]").click();assert.equal(readRest(w),null);dom.window.close();dom=null;
  // Every other existing program uses the same dock. Real synthetic member
  // accounts and built Worker shell; one actionable representative session.
  for(const program of ["megan","rpe","athlete","conjugate","functional","essentials","furnace","alloy","ignition","cobalt","tut"]){
   const cookie=program==="megan"?await signin("megan-test-pin"):program==="rpe"?await signin("rpe-test-pin"):await createMember(owner,program);
   dom=await load(cookie);const v=dom.window;day(v);
   const doc=v.document;
   assert.equal(doc.querySelectorAll(".workout-clock").length,1,program);
   if(program==="furnace"){
     const dock=doc.querySelector(".workout-clock");assert.ok(dock.classList.contains("circuit-timer"));
     assert.equal(doc.querySelectorAll("#circuit-clock").length,1);
     dock.querySelector("[data-circuit-timer='start']").click();assert.ok(v.eval("currentRecord().circuitStartedAt"));
     doc.querySelector("[data-circuit-timer='pause']").click();assert.equal(v.eval("!!currentRecord().circuitStartedAt"),false);
     assert.ok(v.eval("currentRecord().circuitElapsedMs")>=0);
     assert.ok(v.eval("currentRecord().workoutLastActiveAt")>0);
     await v.eval("synchronizeJournal()");
     assert.ok(await until(()=>v.eval('!globalThis.cgaJournalSyncState().dirty')),"paused circuit writes synced");
     const pausedCache=cacheOf(v);
     dom.window.close();dom=await load(cookie,pausedCache);
     const reloaded=dom.window, doc2=reloaded.document;
     reloaded.eval("state.week=0;state.day=0;render()");
     assert.ok(!reloaded.eval("globalThis.cgaJournalSyncState().dirty"));
     assert.ok(!reloaded.eval("globalThis.cgaJournalSyncState().syncing"));
     assert.equal(reloaded.eval("globalThis.cgaPwaSafetyState().activeWorkout"),true,"paused Furnace with clean journal defers PWA update");
     assert.ok(reloaded.eval('globalThis.cgaPwaUpdate.blockers(globalThis.cgaPwaSafetyState()).includes("active-workout")'));
     const pausedRecord=reloaded.eval("currentRecord()"), stamp=pausedRecord.workoutLastActiveAt;
     pausedRecord.workoutLastActiveAt=Date.now()-13*60*60*1000;
     assert.equal(reloaded.eval("globalThis.cgaPwaSafetyState().activeWorkout"),false,"old abandoned circuit is not indefinitely blocked");
     delete pausedRecord.workoutLastActiveAt;
     assert.equal(reloaded.eval("globalThis.cgaPwaSafetyState().activeWorkout"),true,"current legacy paused circuit fails closed");
     pausedRecord.finished="done";
     assert.equal(reloaded.eval("globalThis.cgaPwaSafetyState().activeWorkout"),false,"finished circuit is not active");
     delete pausedRecord.finished;pausedRecord.workoutLastActiveAt=stamp;
     doc2.querySelector("[data-circuit-timer='start']").click();assert.ok(reloaded.eval("currentRecord().circuitStartedAt"));
     doc2.querySelector("[data-circuit-timer='reset']").click();assert.equal(reloaded.eval("!!currentRecord().circuitStartedAt"),false);
   }else{
     const row=doc.querySelector(".set-card[data-rest-key]");assert.ok(row,program+" authored rest");
     const expected=Number(row.dataset.restSeconds)*1000;setCard(v,row);
     assert.equal(readRest(v)?.prescribedMs,expected,program+" authored rest preserved");
     assert.equal(v.eval("activeRest.status"),"running",program);
     assert.ok(v.eval("currentRecord().sets")[row.dataset.rowLogKey][row.dataset.rowSet].done,program+" actual set saved");
     doc.querySelector("[data-rest-ready]").click();assert.equal(readRest(v),null,program+" Ready clears its own rest");
   }
   dom.window.close();dom=null;
   console.log(program+" signed-in dock PASS");
  }
  // Actual Control Room preview isolation; spy on only the new rest cache
  // namespace because pre-existing UI preferences have their own storage.
  const fakeRealKey="cga-rest-clock-v1:jason:triphasic";
  dom=await load(owner,{[fakeRealKey]:"synthetic retained real value"},null,"/control/preview/triphasic?band=high",true);
  const preview=dom.window;day(preview,1);
  const previewCard=preview.document.querySelector(".set-card[data-row-exercise='bench'][data-rest-key]");
  assert.ok(previewCard);setCard(preview,previewCard);
  assert.equal(preview.eval("activeRest.status"),"running");
  assert.equal(preview.eval("cgaRestCacheKey()"),null);
  preview.document.querySelector("[data-rest-action='pause']").click();
  preview.document.querySelector("[data-rest-ready]").click();
  assert.equal(preview.__restStorageCalls,0,"preview never reads, writes or clears persistent rest storage");
 }finally{dom?.window.close();}
});

test("re-completing a set after rest expiry starts a new prescribed rest with no duplicate workout record",async()=>{
 let dom;const owner=await signin("jason-test-pin");
 try{
  const cookie=await createMember(owner,"triphasic","Synthetic Expired Rest");
  const clock={value:Date.now()};
  dom=await load(cookie,{},clock);const w=dom.window,d=w.document;
  day(w,0);
  const card=d.querySelector(".set-card[data-rest-key]");assert.ok(card,"authored rest card");
  const restKey=card.dataset.restKey,logKey=card.dataset.rowLogKey,setIndex=card.dataset.rowSet;
  const prescribed=Number(card.dataset.restSeconds)*1000;assert.ok(prescribed>0);
  setCard(w,card);
  assert.equal(w.eval("activeRest.status"),"running");
  assert.equal(readRest(w).prescribedMs,prescribed);
  clock.value+=prescribed+1000;w.eval("updateTimer()");
  assert.equal(w.eval("activeRest.status"),"finished");
  assert.equal(readRest(w).status,"finished");
  assert.match(d.querySelector("#rest-label").textContent,/Rest complete/);
  assert.equal(d.querySelector("#timer").textContent,"0:00");
  const sessionKeysBefore=Object.keys(w.eval("state.sessions")).sort();
  const rowKeysBefore=Object.keys(w.eval(`currentRecord().sets[${JSON.stringify(logKey)}]`)).sort();
  const prev=d.querySelector(".cga-prev-set");assert.ok(prev,"Previous set control");
  prev.click();
  const again=d.querySelector(`.set-card[data-row-log-key="${logKey}"][data-row-set="${setIndex}"] .complete-set`);
  assert.ok(again&&!again.disabled,"re-complete control on the previous set");
  again.click();
  assert.equal(w.eval("activeRest.status"),"running","a new rest starts after expiry");
  assert.equal(readRest(w).status,"running");
  assert.equal(readRest(w).key,restKey);
  assert.equal(readRest(w).prescribedMs,prescribed,"new rest uses the prescribed duration");
  assert.equal(readRest(w).end-clock.value,prescribed,"new rest is full length");
  assert.match(d.querySelector("#rest-label").textContent,/^Rest · /);
  assert.equal(d.querySelector("#timer").textContent,`${Math.floor(prescribed/60000)}:${String(Math.round(prescribed/1000)%60).padStart(2,"0")}`);
  assert.deepEqual(Object.keys(w.eval("state.sessions")).sort(),sessionKeysBefore,"no duplicate workout session");
  assert.deepEqual(Object.keys(w.eval(`currentRecord().sets[${JSON.stringify(logKey)}]`)).sort(),rowKeysBefore,"no duplicate set row");
  await w.eval("synchronizeJournal()");
  assert.ok(await until(()=>w.eval("!globalThis.cgaJournalSyncState().dirty")),"journal synced");
  const stored=await(await fetch(origin+"/api/journal",{headers:{Cookie:cookie,"X-CGA-Journal-Context":await pageProof(cookie,"journal-context")}})).json();
  assert.deepEqual(Object.keys(stored.sessions),sessionKeysBefore,"stored journal keeps one workout record");
  assert.deepEqual(Object.keys(stored.sessions["0-0"].sets[logKey]).sort(),rowKeysBefore,"stored journal keeps one set row");
  assert.equal(stored.sessions["0-0"].sets[logKey][setIndex].done,true);
 }finally{dom?.window.close();}
});

test("More panel has a visible close control, Escape and outside-tap dismissal, and Complete Set works with it open",async()=>{
 let dom;const owner=await signin("jason-test-pin");
 try{
  const cookie=await createMember(owner,"megan","Synthetic More Panel");
  const clock={value:Date.now()};
  dom=await load(cookie,{},clock);const w=dom.window,d=w.document;
  day(w,0);
  const first=d.querySelector(".set-card[data-rest-key]");assert.ok(first,"authored rest card");
  setCard(w,first);
  const more=d.querySelector(".cga-dock-more");assert.ok(more,"More disclosure");
  const summary=more.querySelector(":scope > summary");assert.ok(summary,"More summary");
  const close=more.querySelector("[data-cga-dock-more-close]");assert.ok(close,"visible Close control");
  assert.match(close.textContent,/Close/);
  more.open=true;
  close.click();
  assert.equal(more.open,false,"Close control dismisses More");
  assert.equal(d.activeElement,summary,"Close returns focus to More");
  more.open=true;
  d.dispatchEvent(new w.KeyboardEvent("keydown",{key:"Escape",bubbles:true}));
  assert.equal(more.open,false,"Escape dismisses More");
  assert.equal(d.activeElement,summary,"Escape returns focus to More");
  more.open=true;
  more.querySelector(".cga-dock-more-head strong").click();
  assert.equal(more.open,true,"inside tap keeps More open");
  d.body.click();
  assert.equal(more.open,false,"outside tap dismisses More");
  const next=d.querySelector(".set-card.up-next");assert.ok(next,"next set card");
  for(const input of next.querySelectorAll("input[data-field]")){
    input.value=input.dataset.field==="load"?"20":input.dataset.field==="rpe"?"5":"3";
    input.dispatchEvent(new w.Event("input",{bubbles:true}));
  }
  more.open=true;
  next.querySelector(".complete-set").click();
  assert.equal(d.querySelector(".cga-dock-more")?.open,false,"Complete Set tap also dismisses More");
  assert.equal(w.eval(`currentRecord().sets[${JSON.stringify(next.dataset.rowLogKey)}]?.[${JSON.stringify(next.dataset.rowSet)}]?.done`),true,"Complete Set still logs with More open");
 }finally{dom?.window.close();}
});

test("saved rest is scoped to account+program across switch and reload; Training-context hold loses or moves no data",async()=>{
 let dom;const owner=await signin("jason-test-pin");
 try{
  const cookieA=await createMember(owner,"triphasic","Synthetic Scope A");
  const clock={value:Date.now()};
  dom=await load(cookieA,{},clock);let w=dom.window;day(w,0);
  const card=w.document.querySelector(".set-card[data-rest-key]");assert.ok(card,"authored rest card");
  setCard(w,card);
  assert.equal(w.eval("activeRest.status"),"running");
  const scopeA=w.eval("cgaRestCacheKey()"),restA=readRest(w),setsA=JSON.stringify(w.eval("currentRecord().sets"));
  assert.ok(scopeA.startsWith("cga-rest-clock-v1:")&&scopeA.endsWith(":"+w.eval("programMeta.program")),"rest key carries account and program: "+scopeA);
  await w.eval("synchronizeJournal()");
  assert.ok(await until(()=>w.eval("!globalThis.cgaJournalSyncState().dirty")),"A journal synced");
  const cacheA=cacheOf(w),rawA=cacheA[scopeA];assert.ok(rawA);
  dom.window.close();dom=null;
  // Switch account AND program on the same device storage, then reload.
  clock.value+=10000;
  const megan=await signin("megan-test-pin");
  dom=await load(megan,cacheA,clock);w=dom.window;day(w,0);
  assert.notEqual(w.eval("cgaRestCacheKey()"),scopeA,"different account+program, different rest scope");
  assert.equal(w.localStorage.getItem(scopeA),rawA,"A's saved rest is byte-identical after the switch");
  assert.equal(readRest(w),null,"B does not inherit A's rest");
  assert.equal(w.eval("typeof activeRest"),"undefined","B starts with no active rest");
  const cardB=w.document.querySelector(".set-card[data-rest-key]");assert.ok(cardB,"B authored rest card");
  setCard(w,cardB);
  assert.equal(w.eval("activeRest.status"),"running","B can run its own rest");
  assert.equal(w.localStorage.getItem(scopeA),rawA,"B's rest never overwrites or moves A's saved rest");
  const cacheB=cacheOf(w);
  assert.ok(Object.keys(cacheB).filter(k=>k.startsWith("cga-rest-clock-v1:")).length>=2,"both scoped rests coexist");
  dom.window.close();dom=null;
  // Return to A and reload: the original rest resumes from its end stamp.
  dom=await load(cookieA,cacheB,clock);w=dom.window;
  w.eval("state.week=0;state.day=0;render()");
  assert.equal(w.eval("cgaRestCacheKey()"),scopeA);
  assert.equal(readRest(w).key,restA.key,"A's rest restored after switch back + reload");
  assert.equal(readRest(w).end,restA.end,"rest end stamp unchanged by the switch");
  assert.equal(readRest(w).end-clock.value,restA.prescribedMs-10000,"countdown continued while away");
  assert.equal(JSON.stringify(w.eval("currentRecord().sets")),setsA,"logged sets unchanged by the switch");
  // Training-context changed hold with the rest running: simulate the
  // wrong-context journal (record absent) under the hold. Reconcile and
  // hydrate must neither delete nor move the saved rest.
  const restKeysBefore=Object.keys(cacheOf(w)).filter(k=>k.startsWith("cga-rest-clock-v1:")).sort();
  w.eval('journalHold("Training context changed. Return to the same account and program; local edits are retained on this device.")');
  assert.match(w.document.querySelector("#journal-status").textContent,/Training context changed/);
  w.eval("delete state.sessions[keyFor(0,0)];updateTimer()");
  assert.equal(w.eval("activeRest.status"),"running","hold does not stop the running rest");
  assert.equal(readRest(w)?.key,restA.key,"hold does not delete the saved rest");
  assert.equal(readRest(w)?.end,restA.end,"hold does not shift the saved rest");
  assert.deepEqual(Object.keys(cacheOf(w)).filter(k=>k.startsWith("cga-rest-clock-v1:")).sort(),restKeysBefore,"hold creates no rest record in another scope");
  // Pre-hydrate hold: a fresh scope must not restore (and thereby delete)
  // against a wrong-context journal either.
  const rawBeforeHold=cacheOf(w)[scopeA];
  w.eval("activeRest=undefined;cgaRestHydrated=false;cgaEnsureRestScope()");
  assert.equal(w.eval("typeof activeRest"),"undefined","no restore while the context hold is in force");
  assert.equal(cacheOf(w)[scopeA],rawBeforeHold,"saved rest untouched while held pre-hydrate");
  w.eval("journalContextHeld=false");
  const cacheHeld=cacheOf(w);dom.window.close();dom=null;
  // Back in the correct context after reload, everything is still there.
  dom=await load(cookieA,cacheHeld,clock);w=dom.window;
  w.eval("state.week=0;state.day=0;render()");
  assert.equal(readRest(w)?.key,restA.key,"rest survives the hold and reload");
  assert.equal(readRest(w)?.end,restA.end);
  assert.equal(JSON.stringify(w.eval("currentRecord().sets")),setsA,"sets survive the hold and reload");
 }finally{dom?.window.close();}
});

// #259: defensive isolation acceptance; ONLY synthetic accounts in ephemeral
// SQLite and an in-process Worker. No network, no real member or secrets.
// Build once before node --test (like member-id-migration.test.mjs).
// #260 continuation: page context and revision are obtained from genuine
// served synthetic member shell and GET response. No token minting or mocks.
import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFile} from "node:fs/promises";
import {randomUUID} from "node:crypto";
import {JSDOM} from "jsdom";

const source=new URL("../production-source/",import.meta.url);
const bundle=await readFile(new URL("dist/server/index.js",source));
const {default:worker}=await import("data:text/javascript;base64,"+bundle.toString("base64"));
const db=new DatabaseSync(":memory:");
db.exec(await readFile(new URL("drizzle/0000_training_logs.sql",source),"utf8"));
const wrap=(sql,values=[])=>{
 const st=db.prepare(sql);
 return {first:async()=>st.get(...values),run:async()=>st.run(...values),all:async()=>({results:st.all(...values)}),bind:(...v)=>wrap(sql,v)};
};
const env={
 APP_PIN:randomUUID(),SESSION_SECRET:randomUUID(),
 DB:{prepare:sql=>wrap(sql),async batch(statements){
   db.exec("BEGIN");try{const out=[];for(const s of statements)out.push(await s.run());db.exec("COMMIT");return out;}
   catch(error){db.exec("ROLLBACK");throw error;}
 }}
};
const origin="https://fixture.invalid";
const cookieMap=cookie=>new Map(String(cookie||"").split(/;\s*/).filter(Boolean).map(pair=>{
 const i=pair.indexOf("=");return [pair.slice(0,i),pair.slice(i+1)];
}));
function updateCookie(cookie,response){
 const map=cookieMap(cookie);
 for(const entry of response.headers.getSetCookie()){
  const pair=entry.split(";")[0],i=pair.indexOf("=");
  const name=pair.slice(0,i),value=pair.slice(i+1);
  if(value==="")map.delete(name);else map.set(name,value);
 }
 return [...map].map(([k,v])=>k+"="+v).join("; ");
}
const send=(path,{cookie="",method="GET",body,form,requestOrigin=origin,context,revision}={})=>{
 const headers=new Headers({Cookie:cookie});
 if(requestOrigin!==null)headers.set("Origin",requestOrigin);
 if(context!==undefined)headers.set("X-CGA-Journal-Context",context);
 if(revision!==undefined)headers.set("X-CGA-Journal-Revision",revision);
 if(body!==undefined)headers.set("Content-Type","application/json");
 if(form!==undefined)headers.set("Content-Type","application/x-www-form-urlencoded");
 return worker.fetch(new Request(new URL(path,origin),{method,headers,redirect:"manual",
  ...(body!==undefined?{body:JSON.stringify(body)}:form!==undefined?{body:new URLSearchParams(form)}:{})}),env);
};
const signIn=async pin=>{
 const response=await send("/signin",{method:"POST",form:{pin}});
 assert.equal(response.status,303,"fixture sign-in");
 return updateCookie("",response);
};
const owner=await signIn(env.APP_PIN);
async function member(name,all=true){
 const response=await send("/members",{method:"POST",cookie:owner,form:{action:"create", adult: "1",name,program:"rpe",all:all?"1":"0"}});
 const html=await response.text(),pin=html.match(/<strong>(\d{6})<\/strong>/)?.[1];
 assert.ok(pin,"synthetic account created");
 const id=db.prepare("SELECT user_id FROM accounts WHERE display_name=?").get(name)?.user_id;
 assert.ok(id);
 return {id,pin,cookie:await signIn(pin)};
}
function field(html,name){
 const dom=new JSDOM(html);
 try{return dom.window.document.querySelector('meta[name="'+name+'"]')?.content??null;}finally{dom.window.close();}
}
async function selected(cookie){
 return field(await (await send("/",{cookie})).text(),"program-id");
}
// Discover a real confirmation form from the served picker or confirmation
// page; no guessed POST fields. Fallback to the old GET selection ONLY to
// set up a failing baseline fixture, never accepted as secure behavior.
function matchingForm(html,target,path){
 const dom=new JSDOM(html,{url:origin+path});
 try{
  for(const f of dom.window.document.querySelectorAll("form")){
   if(f.method.toLowerCase()!=="post" || new URL(f.action).origin!==origin)continue;
   for(const button of [null,...f.querySelectorAll('button[type="submit"],button:not([type]),input[type="submit"]')]){
    const fields=[...new dom.window.FormData(f,button??undefined).entries()];
    const action=new URL(f.action);
    if(!fields.some(([,v])=>v===target)&&![...action.searchParams.values()].includes(target))continue;
    return {path:action.pathname+action.search,form:fields};
   }
  }
  return null;
 }finally{dom.window.close();}
}
async function confirmedForm(cookie,target){
 const picker=await send("/programs",{cookie});
 let form=matchingForm(await picker.text(),target,"/programs");
 if(form)return form;
 const path="/programs?p="+encodeURIComponent(target);
 const confirmation=await send(path,{cookie});
 form=matchingForm(await confirmation.text(),target,path);
 return form;
}
async function setupSelection(cookie,target){
 const form=await confirmedForm(cookie,target);
 const response=form?await send(form.path,{method:"POST",cookie,form:form.form}):await send("/programs?p="+encodeURIComponent(target),{cookie});
 const next=updateCookie(cookie,response);
 assert.equal(await selected(next),target,"fixture selection");
 return next;
}

const A=await member("Synthetic client A"),B=await member("Synthetic client B",false);
const first=await setupSelection(A.cookie,"rpe"),second=await setupSelection(A.cookie,"ignition");
const dbData=id=>JSON.parse(db.prepare("SELECT data FROM training_logs WHERE user_id=?").get(id)?.data??'{}');
const journalSource=await readFile(new URL("web/journal.js",source),"utf8");
async function page(cookie,cache){
 const response=await send("/",{cookie}),html=await response.text();
 const namespace=field(html,"journal-account"),program=field(html,"program-id");
 assert.ok(namespace&&program&&field(html,"journal-context"),"actual member shell context");
 const dom=new JSDOM(html,{url:origin+"/",runScripts:"outside-only"}),w=dom.window;
 const key="triphasic-training-journal-v2:"+namespace;
 if(cache)w.localStorage.setItem(key,JSON.stringify(cache));
 let currentCookie=cookie,offline=false,loseACK=false,readGate=null,requests=[];
 w.fetch=async(path,init={})=>{
  const url=new URL(path,origin);const headers=new Headers(init.headers??{});
  headers.set("Cookie",currentCookie);headers.set("Origin",origin);
  const method=init.method??"GET";requests.push({method,path:url.pathname,context:headers.has("X-CGA-Journal-Context"),revision:headers.has("X-CGA-Journal-Revision")});
  if(offline)throw Error("Synthetic network unavailable");
  if(method==="GET"&&readGate){const gate=readGate;readGate=null;await gate;}
  const res=await worker.fetch(new Request(url,{method,headers,...(init.body===undefined?{}:{body:init.body})}),env);
  if(loseACK&&method==="PATCH"){loseACK=false;throw Error("Synthetic lost acknowledgement");}
  return res;
 };
 w.structuredClone=structuredClone;
 w.eval(journalSource+`
  let state={...emptyJournal(),...journalCache.state};
  let storageAvailable=true;
  const programMeta={program:${JSON.stringify(program)},version:"fixture"};
  const view=document.querySelector("#view")??document.body;
  const settleLanding=()=>{};
  const renderWorkoutView=()=>true;
  const activeTab=()=>"workout";
  window.test={
   sync:synchronizeJournal,
   note:(note,key="0-0")=>{state.sessions[key]={...state.sessions[key],note,finished:"2026-01-01T00:00:00Z"};saveJournalCache();},
   set:(index)=>{const session=state.sessions["0-0"]??={sets:{}};session.sets??={};session.sets.squat??={};session.sets.squat[index]={load:20,value:5,rpe:4,done:true};saveJournalCache();},
   pause:()=>{state.sessions["0-1"]={workoutStartedAt:Date.now()};saveJournalCache();},
   reset:()=>{delete state.sessions["0-0"];queueJournalReset("0-0");saveJournalCache();},
   status:()=>journalStatus.textContent,
   held:()=>journalContextHeld,
   cache:()=>JSON.parse(localStorage.getItem(journalKey)??"null"),
   pending:()=>({...cgaJournalSyncState()}),
   revision:()=>journalRevisionToken,
   legacy:()=>readLegacyJournal(),
   schedule:scheduleJournalSync
  };
 `);
 return {w,t:w.test,requests,key,setCookie:c=>{currentCookie=c;},offline:v=>offline=v,loseACK:()=>loseACK=true,holdNextRead:()=>{let release;readGate=new Promise(r=>release=r);return release;},close:()=>w.close()};
}
const settle=async p=>{await p.t.sync();await p.t.sync();};
const nextTick=()=>new Promise(r=>setTimeout(r,15));
async function awaitAutomatic(predicate){const deadline=Date.now()+2500;while(Date.now()<deadline){if(predicate())return;await nextTick();}assert.ok(predicate(),"automatic sync did not reach expected state");}
test("actual journal client transmits page context plus revision, preserves offline edits and duplicate lost ACK",async()=>{
 const p=await page(first);
 try{
  await settle(p);assert.ok(p.t.revision());assert.equal(p.t.pending().syncing,false);
  p.t.note("offline exact scope");p.offline(true);await p.t.sync();
  assert.match(p.t.status(),/Sync paused/);assert.equal(p.t.cache().state.sessions["0-0"].note,"offline exact scope");
  p.offline(false);p.loseACK();await p.t.sync();assert.equal(dbData(A.id).sessions["0-0"].note,"offline exact scope");
  await p.t.sync();assert.equal(p.t.pending().dirty,false);assert.equal(p.t.pending().syncing,false);
  assert.ok(p.requests.filter(r=>r.method==="PATCH").every(r=>r.context&&r.revision));
 }finally{p.close();}
});
test("actual stale tab preserves queued old-program/account edit, holds retries, and fresh same scope can sync",async()=>{
 const p=await page(first);let retained;
 try{
  await settle(p);p.t.note("retained local");
  p.setCookie(second);await p.t.sync();assert.equal(p.t.held(),true);
  assert.equal(dbData(A.id+':ignition').sessions?.["0-0"],undefined);
  retained=p.t.cache();assert.equal(retained.state.sessions["0-0"].note,"retained local");
  const count=p.requests.length;p.t.schedule(0);await nextTick();assert.equal(p.requests.length,count);
 }finally{p.close();}
 const retry=await page(first,retained);
 try{await settle(retry);assert.equal(dbData(A.id).sessions["0-0"].note,"retained local");assert.equal(retry.t.pending().dirty,false);
  retry.t.note("must not enter other account");retry.setCookie(B.cookie);await retry.t.sync();
  assert.equal(retry.t.held(),true);assert.equal(dbData(B.id).sessions?.["0-0"],undefined);
 }finally{retry.close();}
});
test("stale reset retains draft and conflict across reload, never auto-deletes newer saved workout",async()=>{
 const stale=await page(first),fresh=await page(first);let retained;
 try{await settle(stale);await settle(fresh);fresh.t.note("new authoritative");await fresh.t.sync();
  stale.t.reset();await stale.t.sync();await awaitAutomatic(()=>stale.t.held());assert.equal(stale.t.held(),true);
  assert.match(stale.t.status(),/saved log changed/i);assert.equal(stale.t.cache().conflict,true);assert.ok(stale.t.cache().pendingJournalResets["0-0"]);
  assert.equal(dbData(A.id).sessions["0-0"].note,"new authoritative");retained=stale.t.cache();
 }finally{stale.close();fresh.close();}
 const reload=await page(first,retained);try{await reload.t.sync();assert.equal(reload.t.held(),true);assert.equal(reload.requests.filter(r=>r.method==="PATCH").length,0);assert.equal(dbData(A.id).sessions["0-0"].note,"new authoritative");}finally{reload.close();}
});
test("legacy unversioned same-scope cache only resumes when its exact base still agrees",async()=>{
 const p=await page(first);let saved;
 try{await settle(p);p.t.note("legacy queued");saved=p.t.cache();delete saved.revision;}finally{p.close();}
 const resumed=await page(first,saved);try{await settle(resumed);assert.equal(dbData(A.id).sessions["0-0"].note,"legacy queued");assert.equal(resumed.t.pending().dirty,false);resumed.w.localStorage.setItem("triphasic-training-log-v1",JSON.stringify({sessions:{"0-0":{note:"unscoped"}}}));assert.equal(resumed.t.legacy(),null);}finally{resumed.close();}
 const conflict=await page(first,saved);try{await conflict.t.sync();assert.equal(conflict.t.held(),true);assert.equal(conflict.requests.filter(r=>r.method==="PATCH").length,0);}finally{conflict.close();}
});
test("context holds old tab on expiry, session rotation reconnects same scoped cached revision",async()=>{
 const p=await page(first);let retained;
 try{await settle(p);p.t.note("rotation queued");retained=p.t.cache();
  // A grant to an already entitled program may be idempotent; use the
  // existing explicit session reset action via coach's new PIN.
  const renewed=await send("/members",{method:"POST",cookie:owner,form:{action:"newpin",user_id:A.id}});
  const pin=(await renewed.text()).match(/<strong>(\d{6})<\/strong>/)?.[1];assert.ok(pin);
  await p.t.sync();assert.equal(p.t.held(),true);assert.match(p.t.status(),/expired/i);
  const cookie=await setupSelection(await signIn(pin),"rpe"),resumed=await page(cookie,retained);
  try{await settle(resumed);assert.equal(dbData(A.id).sessions["0-0"].note,"rotation queued");assert.equal(resumed.t.pending().dirty,false);}finally{resumed.close();}
 }finally{p.close();}
});
test("dirty or active local workout prevents direct My programs click",async()=>{
 // Session rotation above invalidates the original shared session, so use
 // a separate synthetic account for the actual link guard.
 const memberC=await member("Synthetic client C"),cookie=await setupSelection(memberC.cookie,"rpe"),p=await page(cookie);
 try{await settle(p);p.t.pause();
  const link=p.w.document.querySelector('a[href="/programs"]');assert.ok(link);
  const event=new p.w.MouseEvent("click",{bubbles:true,cancelable:true});link.dispatchEvent(event);
  assert.equal(event.defaultPrevented,true);
  assert.match(p.t.status(),/finish or reset/i);
 }finally{p.close();}
});

test("fresh journal bootstrap persists actual raw program/version and safely merges disjoint new session after first read stalls",async()=>{
 const m=await member("Synthetic bootstrap",false),cookie=m.cookie,writer=await page(cookie);
 try{await settle(writer);assert.equal(dbData(m.id).program,"rpe");assert.equal(dbData(m.id).programVersion,"fixture");
  writer.t.note("existing authoritative");await writer.t.sync();
 }finally{writer.close();}
 const fresh=await page(cookie);
 try{const release=fresh.holdNextRead(),pending=fresh.t.sync();fresh.t.note("new disjoint session","0-1");release();await pending;await settle(fresh);
  const saved=dbData(m.id);assert.equal(saved.sessions["0-0"].note,"existing authoritative");assert.equal(saved.sessions["0-1"].note,"new disjoint session");assert.equal(fresh.t.pending().dirty,false);
 }finally{fresh.close();}
 const overlap=await page(cookie);
 try{const release=overlap.holdNextRead(),pending=overlap.t.sync();overlap.t.note("overlapping local");release();await pending;
  assert.equal(overlap.t.held(),true);assert.equal(dbData(m.id).sessions["0-0"].note,"existing authoritative");assert.equal(overlap.t.cache().state.sessions["0-0"].note,"overlapping local");
  assert.equal(overlap.requests.filter(r=>r.method==="PATCH").length,0);
 }finally{overlap.close();}
});
test("concurrent existing session change during a current-revision GET holds newly queued local draft",async()=>{
 const m=await member("Synthetic concurrent read",false),p=await page(m.cookie),writer=await page(m.cookie);
 try{await settle(p);await settle(writer);const release=p.holdNextRead(),pending=p.t.sync();
  p.t.note("local while loading");writer.t.note("other authoritative");await writer.t.sync();release();await pending;
  assert.equal(p.t.held(),true);assert.equal(dbData(m.id).sessions["0-0"].note,"other authoritative");assert.equal(p.t.cache().state.sessions["0-0"].note,"local while loading");
 }finally{p.close();writer.close();}
});
test("confirmation malformed exact same-account cache holds safely and clean state re-enables choice",async()=>{
 const m=await member("Synthetic local unknown"),cookie=await setupSelection(m.cookie,"rpe");
 const response=await send("/programs?p=ignition",{cookie}),html=await response.text(),key="triphasic-training-journal-v2:"+m.id;
 const dom=new JSDOM(html,{url:origin+"/programs?p=ignition",runScripts:"dangerously",beforeParse:w=>w.localStorage.setItem(key,"{malformed")});
 try{const w=dom.window,form=w.document.querySelector("#confirm-program"),button=form.querySelector("button"),status=w.document.querySelector("#program-local-status");
  assert.equal(button.disabled,true);assert.match(status.textContent,/could not be checked/i);
  const blocked=new w.Event("submit",{bubbles:true,cancelable:true});form.dispatchEvent(blocked);assert.equal(blocked.defaultPrevented,true);
  assert.equal(w.localStorage.getItem(key),"{malformed");
  w.localStorage.removeItem(key);w.dispatchEvent(new w.StorageEvent("storage",{key}));assert.equal(button.disabled,false);
  const allowed=new w.Event("submit",{bubbles:true,cancelable:true});form.dispatchEvent(allowed);assert.equal(allowed.defaultPrevented,false);
 }finally{dom.window.close();}
});

test("F1 lost save reply then next set and reload preserves all own sets",async()=>{
 const m=await member("Synthetic lost reply",false),p=await page(m.cookie);let retained;
 try{await settle(p);p.t.set(0);await settle(p);
  p.t.set(1);p.loseACK();await p.t.sync();
  assert.equal(Object.keys(dbData(m.id).sessions["0-0"].sets.squat).length,2);
  p.t.set(2);retained=p.t.cache();
 }finally{p.close();}
 const resumed=await page(m.cookie,retained);
 try{await resumed.t.sync();await awaitAutomatic(()=>Object.keys(dbData(m.id).sessions["0-0"].sets.squat).length===3&&!resumed.t.pending().dirty);assert.equal(resumed.t.held(),false);
  assert.equal(Object.keys(dbData(m.id).sessions["0-0"].sets.squat).length,3);
  assert.equal(resumed.t.pending().dirty,false);
 }finally{resumed.close();}
});
test("F2 independent devices preserve disjoint training days across reload",async()=>{
 const m=await member("Synthetic two device",false),a=await page(m.cookie),b=await page(await signIn(m.pin));let retained;
 try{await settle(a);await settle(b);
  a.t.note("first training day","0-0");await settle(a);
  b.t.note("second training day","0-1");await b.t.sync();await awaitAutomatic(()=>dbData(m.id).sessions["0-1"]?.note==="second training day"&&!b.t.pending().dirty);retained=b.t.cache();
 }finally{a.close();b.close();}
 const resumed=await page(m.cookie,retained);
 try{await settle(resumed);assert.equal(resumed.t.held(),false);
  const saved=dbData(m.id).sessions;
  assert.equal(saved["0-0"].note,"first training day");
  assert.equal(saved["0-1"].note,"second training day");
  assert.equal(resumed.t.pending().dirty,false);
 }finally{resumed.close();}
});
test("F4 actual signed-in app renders saved record without sets, retains original note",async()=>{
 const m=await member("Synthetic missing sets",false);
 const seed={sessions:{"0-0":{note:"historical note without sets"}},program:"rpe",programVersion:"fixture",conditioning:{}};
 db.prepare("INSERT INTO training_logs(user_id,data) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET data=excluded.data").run(m.id,JSON.stringify(seed));
 const html=await (await send("/",{cookie:m.cookie})).text();
 const dom=new JSDOM(html,{url:origin+"/",runScripts:"outside-only",pretendToBeVisual:true}),w=dom.window;
 try{
  w.structuredClone=structuredClone;w.CSS??={};w.CSS.escape??=s=>String(s);w.Element.prototype.scrollIntoView=()=>{};
  w.fetch=async(input,init={})=>{
   const headers=new Headers(init.headers);headers.set("Cookie",m.cookie);headers.set("Origin",origin);
   return worker.fetch(new Request(new URL(typeof input==="string"?input:input.url,origin),{...init,headers}),env);
  };
  const scripts=[];
  for(const script of w.document.querySelectorAll("script[src]")){
   const url=new URL(script.src,origin);if(url.origin!==origin)continue;
   const response=await send(url.pathname+url.search,{cookie:m.cookie});assert.equal(response.status,200,url.pathname);
   scripts.push(await response.text());
  }
  w.eval(scripts.join("\n;\n"));
  // All scripts share the global classic-script realm, including the real app.
  const limit=Date.now()+3000;
  while(Date.now()<limit&&w.document.querySelector("#journal-status")?.textContent!=="Log synced")await new Promise(r=>setTimeout(r,20));
  assert.equal(w.document.querySelector("#journal-status")?.textContent,"Log synced");
  assert.equal(dbData(m.id).sessions["0-0"].note,seed.sessions["0-0"].note);
  assert.equal(Object.hasOwn(dbData(m.id).sessions["0-0"],"sets"),false,"read-only rendering must not rewrite the historical record");
  const start=w.document.querySelector("#start-workout");assert.ok(start);start.click();
  const skip=w.document.querySelector("[data-preflight-skip]");if(skip&&!skip.disabled)skip.click();
  assert.ok(w.document.querySelector(".set-card"),"normal start flow renders usable set cards");
  assert.equal(dbData(m.id).sessions["0-0"].note,seed.sessions["0-0"].note);
 }finally{w.close();}
});

test("F2 same-record conflict preserves both and deliberate in-app choice archives both locally",async()=>{
 const m=await member("Synthetic explicit conflict",false),a=await page(m.cookie),b=await page(await signIn(m.pin));let retained;
 try{await settle(a);await settle(b);
  a.t.note("server version");await settle(a);b.t.note("device version");await b.t.sync();
  await awaitAutomatic(()=>b.t.held());retained=b.t.cache();
  assert.equal(dbData(m.id).sessions["0-0"].note,"server version");
  assert.equal(retained.state.sessions["0-0"].note,"device version");
 }finally{a.close();b.close();}
 const reopened=await page(m.cookie,retained);
 try{await reopened.t.sync();await awaitAutomatic(()=>!!reopened.w.document.querySelector('[aria-label="Resolve saved workout conflicts"]'));
  const doc=reopened.w.document,apply=[...doc.querySelectorAll("button")].find(b=>b.textContent==="Apply selected versions");
  const keep=[...doc.querySelectorAll("button")].find(b=>b.textContent==="Keep device version");
  assert.ok(apply?.disabled&&keep);keep.click();assert.equal(apply.disabled,false);apply.click();
  await awaitAutomatic(()=>dbData(m.id).sessions["0-0"]?.note==="device version"&&!reopened.t.pending().dirty);
  const copies=reopened.t.cache().resolution.records;assert.ok(copies.some(c=>c.local.note==="device version"&&c.remote.note==="server version"));
  assert.equal(Object.hasOwn(dbData(m.id),"resolution"),false);
 }finally{reopened.close();}
});

test("F2 unresolved original conflict pair survives reload and later remote edit before deliberate choice",async()=>{
 const m=await member("Synthetic original conflict",false),a=await page(m.cookie),b=await page(await signIn(m.pin));let retained;
 try{await settle(a);await settle(b);
  a.t.note("original server");await settle(a);b.t.note("original device");await b.t.sync();
  await awaitAutomatic(()=>b.t.held());retained=b.t.cache();
  const pair=retained.unresolved.find(c=>c.key==="0-0");
  assert.equal(pair.local.note,"original device");assert.equal(pair.remote.note,"original server");
  a.t.note("later server");await settle(a);
 }finally{a.close();b.close();}
 const reopened=await page(m.cookie,retained);
 try{await reopened.t.sync();await awaitAutomatic(()=>!!reopened.w.document.querySelector('[aria-label="Resolve saved workout conflicts"]'));
  const doc=reopened.w.document,group=doc.querySelector('[aria-label="Resolve saved workout conflicts"]');
  assert.match(group.textContent,/original server/);assert.match(group.textContent,/later server/);assert.match(group.textContent,/original device/);
  const pair=reopened.t.cache().unresolved.find(c=>c.key==="0-0");
  assert.equal(pair.remote.note,"original server");assert.equal(pair.local.note,"original device");
  const apply=[...group.querySelectorAll("button")].find(b=>b.textContent==="Apply selected versions");
  const keep=[...group.querySelectorAll("button")].find(b=>b.textContent==="Keep device version");
  assert.ok(apply?.disabled&&keep);keep.click();apply.click();
  await awaitAutomatic(()=>dbData(m.id).sessions["0-0"]?.note==="original device"&&!reopened.t.pending().dirty);
  const copy=reopened.t.cache().resolution.records.find(c=>c.key==="0-0");
  assert.equal(copy.local.note,"original device");assert.equal(copy.remote.note,"later server");
  assert.equal(copy.original.local.note,"original device");assert.equal(copy.original.remote.note,"original server");
  assert.equal(reopened.t.cache().unresolved.length,0);
  assert.equal(Object.hasOwn(dbData(m.id),"resolution"),false);assert.equal(Object.hasOwn(dbData(m.id),"unresolved"),false);
 }finally{reopened.close();}
});
test("F2 storage failure during conflict does not claim retention or expose choice or mutate server",async()=>{
 const m=await member("Synthetic conflict storage",false),a=await page(m.cookie),b=await page(await signIn(m.pin));
 try{await settle(a);await settle(b);
  a.t.note("server survives");await settle(a);b.t.note("device survives");
  const prior=b.w.localStorage.getItem(b.key),server=JSON.stringify(dbData(m.id));
  const original=b.w.Storage.prototype.setItem;
  b.w.Storage.prototype.setItem=function(k,v){if(k===b.key)throw new Error("synthetic storage full");return original.call(this,k,v);};
  await b.t.sync();await awaitAutomatic(()=>b.t.held());
  assert.match(b.t.status(),/could not be saved|not saved|keep this tab open/i);
  assert.doesNotMatch(b.t.status(),/original local and server versions are retained/i);
  assert.equal(b.w.document.querySelector('[aria-label="Resolve saved workout conflicts"]'),null);
  assert.equal(b.w.localStorage.getItem(b.key),prior);
  assert.equal(JSON.stringify(dbData(m.id)),server);
 }finally{a.close();b.close();}
});

test("R1 request never arrives then lost reply syncs all sets and stays synced after two reloads",async()=>{
 const m=await member("Synthetic R1 offline then lost",false),p=await page(m.cookie);let retained;
 try{
  await settle(p);p.t.set(0);await settle(p);
  assert.equal(Object.keys(dbData(m.id).sessions["0-0"].sets.squat).length,1);
  p.t.set(1);p.offline(true);await p.t.sync();
  assert.equal(Object.keys(dbData(m.id).sessions["0-0"].sets.squat).length,1,"never-arrived request leaves server unchanged");
  p.offline(false);p.t.set(2);p.loseACK();await p.t.sync();
  await p.t.sync();
  assert.equal(p.t.status(),"Log synced");assert.equal(p.t.held(),false);assert.equal(p.t.pending().dirty,false);
  assert.equal(Object.keys(dbData(m.id).sessions["0-0"].sets.squat).length,3,"all sets reach the server");
  retained=p.t.cache();
 }finally{p.close();}
 let cache=retained;
 for(let reload=1;reload<=2;reload++){
  const r=await page(m.cookie,cache);
  try{
   await settle(r);
   assert.equal(r.t.held(),false,`reload ${reload} must not hold`);
   assert.equal(r.t.status(),"Log synced");
   assert.equal(r.t.pending().dirty,false);
   assert.equal(Object.keys(dbData(m.id).sessions["0-0"].sets.squat).length,3);
   cache=r.t.cache();
  }finally{r.close();}
 }
});

test("R1 two requests never arrive then lost reply syncs all sets and stays synced after two reloads",async()=>{
 const m=await member("Synthetic R1 two offline then lost",false),p=await page(m.cookie);let retained;
 try{
  await settle(p);p.t.set(0);await settle(p);
  p.t.set(1);p.offline(true);await p.t.sync();
  p.t.set(2);p.offline(true);await p.t.sync();
  assert.equal(Object.keys(dbData(m.id).sessions["0-0"].sets.squat).length,1,"both never-arrived requests leave server unchanged");
  p.offline(false);p.t.set(3);p.loseACK();await p.t.sync();
  await p.t.sync();
  assert.equal(p.t.status(),"Log synced");assert.equal(p.t.held(),false);assert.equal(p.t.pending().dirty,false);
  assert.equal(Object.keys(dbData(m.id).sessions["0-0"].sets.squat).length,4,"all sets reach the server");
  retained=p.t.cache();
 }finally{p.close();}
 let cache=retained;
 for(let reload=1;reload<=2;reload++){
  const r=await page(m.cookie,cache);
  try{
   await settle(r);
   assert.equal(r.t.held(),false,`reload ${reload} must not hold`);
   assert.equal(r.t.status(),"Log synced");
   assert.equal(r.t.pending().dirty,false);
   assert.equal(Object.keys(dbData(m.id).sessions["0-0"].sets.squat).length,4);
   cache=r.t.cache();
  }finally{r.close();}
 }
});

test("R3 conflict screen shows plain summaries and what each choice drops",async()=>{
 const m=await member("Synthetic R3 conflict summary",false),a=await page(m.cookie),b=await page(await signIn(m.pin));let retained;
 try{
  await settle(a);await settle(b);
  a.t.note("server version");a.t.set(0);await settle(a);
  b.t.note("device version");b.t.set(1);await b.t.sync();await awaitAutomatic(()=>b.t.held());retained=b.t.cache();
 }finally{a.close();b.close();}
 const reopened=await page(m.cookie,retained);
 try{
  await reopened.t.sync();await awaitAutomatic(()=>!!reopened.w.document.querySelector('[aria-label="Resolve saved workout conflicts"]'));
  const group=reopened.w.document.querySelector('[aria-label="Resolve saved workout conflicts"]');
  const text=group.textContent;
  assert.match(text,/Program: RPE Training/);
  assert.match(text,/Week 1, Day 1/);
  assert.match(text,/Exercises: 1/);
  assert.match(text,/Sets: 1/);
  assert.match(text,/weight 20/);assert.match(text,/reps 5/);
  assert.match(text,/Last saved:/);
  assert.match(text,/Keep server version uses the server version above and drops this device's version/);
  assert.match(text,/Keep device version uses this device's version above and drops the server version/);
  assert.doesNotMatch(text,/\{"|\":\s*\{/,"no raw JSON code blocks in the conflict screen");
  assert.equal(group.querySelector("pre"),null,"conflict versions are not raw preformatted data");
  assert.ok([...group.querySelectorAll("button")].some(button=>button.textContent==="Keep server version"));
  assert.ok([...group.querySelectorAll("button")].some(button=>button.textContent==="Keep device version"));
 }finally{reopened.close();}
});

test("R2 unfinished workout in another program is named on the picker and in the blocked-start message with a direct link that opens it",async()=>{
 const m=await member("Synthetic R2 named recovery",true),cookie=await setupSelection(m.cookie,"rpe");
 const openId=m.id+":ignition",openData={sessions:{"1-2":{workoutStartedAt:Date.now()-120000,workoutPausedAt:Date.now()-60000,workoutElapsedMs:60000,sets:{squat:{"0":{load:100,value:5,rpe:5,done:true}}}}}};
 db.prepare("INSERT INTO training_logs(user_id,data) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET data=excluded.data").run(openId,JSON.stringify(openData));
 try{
  const picker=await (await send("/programs",{cookie})).text();
  assert.match(picker,/Unfinished workout: Week 2, Day 3/);
  assert.ok(picker.includes('/programs?p=ignition&week=1&day=2'),"picker carries the direct link to the unfinished workout");
  const shell=await (await send("/",{cookie})).text();
  assert.equal(field(shell,"workout-recovery-only"),"true");
  assert.equal(field(shell,"workout-recovery-name"),"IGNITION");
  assert.equal(field(shell,"workout-recovery-week"),"1");
  assert.equal(field(shell,"workout-recovery-day"),"2");
  assert.equal(field(shell,"workout-recovery-link"),"/programs?p=ignition&week=1&day=2");
  const dom=new JSDOM(shell,{url:origin+"/",runScripts:"outside-only",pretendToBeVisual:true}),w=dom.window;
  try{
   w.structuredClone=structuredClone;w.CSS??={};w.CSS.escape??=s=>String(s);w.Element.prototype.scrollIntoView=()=>{};
   w.fetch=async(input,init={})=>{
    const headers=new Headers(init.headers);headers.set("Cookie",cookie);headers.set("Origin",origin);
    return worker.fetch(new Request(new URL(typeof input==="string"?input:input.url,origin),{...init,headers}),env);
   };
   const scripts=[];
   for(const script of w.document.querySelectorAll("script[src]")){
    const url=new URL(script.src,origin);if(url.origin!==origin)continue;
    const response=await send(url.pathname+url.search,{cookie});assert.equal(response.status,200,url.pathname);
    scripts.push(await response.text());
   }
   w.eval(scripts.join("\n;\n"));
   const start=w.document.querySelector("#start-workout");assert.ok(start,"served app renders a Start button");
   start.click();
   const notice=w.document.querySelector("#status");
   assert.match(notice.textContent,/IGNITION Week 2, Day 3/);
   assert.match(notice.textContent,/Finish or reset/);
   const link=notice.querySelector('a[href="/programs?p=ignition&week=1&day=2"]');assert.ok(link,"blocked-start message links directly to the unfinished workout");
   assert.ok(!dbData(openId).sessions["1-2"].finished,"blocking does not delete or finish history");
  }finally{w.close();}
  const confirmation=await send("/programs?p=ignition&week=1&day=2",{cookie});assert.equal(confirmation.status,200);
  const chtml=await confirmation.text();assert.match(chtml,/Open IGNITION · Week 2, Day 3/);
  const cdom=new JSDOM(chtml,{url:origin+"/programs?p=ignition&week=1&day=2"});
  let entries;try{const form=cdom.window.document.querySelector("form#confirm-program");assert.ok(form);entries=[...new cdom.window.FormData(form).entries()];}finally{cdom.window.close();}
  assert.ok(entries.some(([key,value])=>key==="week"&&value==="1"));assert.ok(entries.some(([key,value])=>key==="day"&&value==="2"));
  const chosen=await send("/programs",{cookie,method:"POST",form:entries});
  assert.equal(chosen.status,303);assert.equal(chosen.headers.get("location"),"/?week=1&day=2");
  const ignitionCookie=updateCookie(cookie,chosen);assert.equal(await selected(ignitionCookie),"ignition");
  assert.deepEqual(JSON.parse(db.prepare("SELECT data FROM training_logs WHERE user_id=?").get(openId).data),openData,"direct link preserves the unfinished history");
 }finally{
  db.prepare("DELETE FROM training_logs WHERE user_id=?").run(openId);
 }
});

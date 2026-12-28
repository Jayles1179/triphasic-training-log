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
const send=(path,{cookie="",method="GET",body,form,requestOrigin=origin,context,revision,accountContext,bearer}={})=>{
 const headers=new Headers({Cookie:cookie});
 if(requestOrigin!==null)headers.set("Origin",requestOrigin);
 if(context!==undefined)headers.set("X-CGA-Journal-Context",context);
 if(revision!==undefined)headers.set("X-CGA-Journal-Revision",revision);
 if(accountContext!==undefined)headers.set("X-CGA-Account-Context",accountContext);
 if(bearer!==undefined)headers.set("Authorization","Bearer "+bearer);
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
const A=await member("Synthetic A"),B=await member("Synthetic B");
const first=await setupSelection(A.cookie,"rpe"),second=await setupSelection(A.cookie,"ignition"),other=await setupSelection(B.cookie,"rpe");
const journals=[A.id,A.id+":ignition",B.id];
const seedFinished=new Date(0).toISOString();
function seed(){
 for(const [i,id] of journals.entries()){
  const data=JSON.stringify({sessions:{"0-0":{note:"private-fixture-"+i,finished:seedFinished,sets:{squat:{"0":{load:100+i,value:5,rpe:5,done:true}}}}}});
  db.prepare("INSERT INTO training_logs(user_id,data) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET data=excluded.data").run(id,data);
 }
 db.exec("CREATE TABLE IF NOT EXISTS achievements (user_id TEXT NOT NULL,session_key TEXT NOT NULL,trophy_id TEXT NOT NULL,awarded_at TEXT NOT NULL,PRIMARY KEY(user_id,session_key,trophy_id))");
 for(const [i,id] of journals.entries()){
  db.prepare("DELETE FROM achievements WHERE user_id=?").run(id);
  db.prepare("INSERT INTO achievements VALUES(?,?,?,?)").run(id,"0-0","fixture-"+(i+1),seedFinished);
 }
}
const snapshot=()=>({
 journals:db.prepare("SELECT user_id,data FROM training_logs ORDER BY user_id").all(),
 achievements:db.prepare("SELECT user_id,session_key,trophy_id,awarded_at FROM achievements ORDER BY user_id,trophy_id").all()
});
const denied=status=>[400,401,403,405,409,412,422,428].includes(status);


// Exact historical client is a fixture only, not a shipped application asset.
// SHA is the verified e7e5f10c production-source/web/journal.js git blob.
import {createHash} from "node:crypto";
import vm from "node:vm";
const oldBytes=await readFile(new URL("fixtures/journal-e7e5f10c.js",import.meta.url));
assert.equal(createHash("sha1").update("blob "+oldBytes.length+"\0").update(oldBytes).digest("hex"),"f88b7d15f6fac6e399fdd03b049996b416bbb307");
const oldScript=oldBytes.toString("utf8"),newScript=await readFile(new URL("web/journal.js",source),"utf8");
const pwaScript=await readFile(new URL("web/pwa-update.js",source),"utf8");
const pwa=vm.createContext({});vm.runInContext(pwaScript,pwa);
const meta={program:"rpe",version:"v14"};
const row=id=>JSON.parse(db.prepare("SELECT data FROM training_logs WHERE user_id=?").get(id).data);
function seedStamped(){
 seed();for(const id of [A.id,B.id]){
  const data={...row(id),conditioning:{},...meta};
  db.prepare("UPDATE training_logs SET data=? WHERE user_id=?").run(JSON.stringify(data),id);
 }
}
async function client(cookie,script,cache=null,old=false){
 const response=await send("/",{cookie});assert.equal(response.status,200);
 const dom=new JSDOM(await response.text(),{url:origin+"/",runScripts:"outside-only",pretendToBeVisual:true});
 const w=dom.window,d=w.document;
 if(old){
  d.querySelector('meta[name="journal-context"]')?.remove();
  d.querySelector('meta[name="account-context"]')?.remove();
 }
 const key="triphasic-training-journal-v2:"+d.querySelector('meta[name="journal-account"]').content;
 if(cache!==null)w.localStorage.setItem(key,cache);
 w.structuredClone=structuredClone;w.programMeta=meta;
 let offline=false,requests=[];
 w.fetch=async(input,init={})=>{
  const headers=new Headers(init.headers),path=new URL(typeof input==="string"?input:input.url,origin).pathname;
  if(offline)throw Error("synthetic offline");
  headers.set("Cookie",cookie);headers.set("Origin",origin);
  const response=await worker.fetch(new Request(origin+path,{...init,headers,redirect:"manual"}),env);
  requests.push({method:init.method||"GET",status:response.status});
  return response;
 };
 w.eval(script+`
  let state={...emptyJournal(),week:0,day:0,...journalCache.state};
  let storageAvailable=true;
  const settleLanding=()=>{};
  const renderWorkoutView=()=>true;
  const activeTab=()=>"workout";
  globalThis.api={
    sync:synchronizeJournal,
    edit:(key,note)=>{state.sessions[key]={...(state.sessions[key]??{}),note};saveJournalCache();},
    data:()=>structuredClone(journalData(state)),
    held:()=>typeof journalContextHeld!=="undefined"&&journalContextHeld,
    conflict:()=>typeof journalConflict!=="undefined"&&journalConflict,
    cancel:()=>{clearTimeout(syncTimer);syncTimer=undefined;}
  };
 `);
 return {dom,w,d,api:w.api,requests,offline:v=>offline=v,cache:()=>w.localStorage.getItem(key),
  close:()=>{w.api.cancel();w.close();}};
}
const cachedLegacy=()=>JSON.stringify({state:{...row(A.id),week:0,day:0},base:row(A.id),pendingJournalResets:{},legacyImported:true});
async function oldOfflineDraft(slot,note){
 const old=await client(first,oldScript,cachedLegacy(),true);
 try{
  old.offline(true);old.api.edit(slot,note);
  const saved=old.cache();assert.equal(JSON.parse(saved).state.sessions[slot].note,note);
  old.offline(false);await old.api.sync();
  assert.ok(old.requests.some(r=>r.method==="PATCH"&&[400,401,403,409,428].includes(r.status)));
  assert.equal(old.cache(),saved,"old client rejected write must not alter persisted cache");
  const state=old.w.cgaJournalSyncState();
  assert.equal(state.dirty,true);
  assert.equal(pwa.cgaPwaUpdate.reloadDecision({journalDirty:state.dirty,journalSyncing:state.syncing,pendingResets:state.pendingResets,storageUnavailable:state.storageUnavailable},[],false),"defer");
  return saved;
 }finally{old.close();}
}
test("two-build migration: old dirty offline client is refused and preserved; updated same-scope page resumes exact matching base",async()=>{
 seedStamped();const before=snapshot(),draft=await oldOfflineDraft("0-1","older client draft");
 assert.deepEqual(snapshot(),before);
 const next=await client(first,newScript,draft);
 try{
  await next.api.sync();await next.api.sync();
  assert.equal(row(A.id).sessions["0-1"].note,"older client draft");
  assert.equal(row(A.id).sessions["0-0"].note,"private-fixture-0");
  assert.equal(next.api.data().sessions["0-1"].note,"older client draft");
  assert.equal(next.w.cgaJournalSyncState().dirty,false);
  assert.deepEqual(snapshot().journals.filter(r=>r.user_id!==A.id),before.journals.filter(r=>r.user_id!==A.id));
 }finally{next.close();}
});
test("two-build migration: changed authoritative base preserves legacy local draft and new server history across reopen",async()=>{
 seedStamped();const draft=await oldOfflineDraft("0-1","older conflicting draft");
 const remote=await client(first,newScript);
 try{
  await remote.api.sync();remote.api.edit("0-1","newer authoritative synthetic entry");await remote.api.sync();
  assert.equal(row(A.id).sessions["0-1"].note,"newer authoritative synthetic entry");
 }finally{remote.close();}
 const before=snapshot();let next=await client(first,newScript,draft);
 try{
  await next.api.sync();
  assert.ok(next.api.held()&&next.api.conflict());
  assert.equal(JSON.parse(next.cache()).state.sessions["0-1"].note,"older conflicting draft");
  assert.deepEqual(snapshot(),before);
  const held=next.cache();next.close();next=await client(first,newScript,held);
  await next.api.sync();assert.ok(next.api.held()&&next.api.conflict());
  assert.equal(JSON.parse(next.cache()).state.sessions["0-1"].note,"older conflicting draft");
  assert.deepEqual(snapshot(),before);
  const count=next.requests.length;await next.api.sync();assert.equal(next.requests.length,count,"held client cannot auto-resubmit");
 }finally{next.close();}
});
test("malformed current-scope local cache is preserved byte-for-byte and safely holds",async()=>{
 seedStamped();const before=snapshot(),raw='{"state":{"sessions":{"0-1":{"note":"incomplete synthetic cache"';
 const next=await client(first,newScript,raw);
 try{
  await next.api.sync();
  assert.equal(next.cache(),raw,"malformed scoped data must not be overwritten");
  assert.ok(next.api.held(),"requires explicit recovery");
  assert.deepEqual(snapshot(),before);
 }finally{next.close();}
});
test("active-workout selection refusal is accessible recovery HTML and non-mutating",async()=>{
 seedStamped();db.prepare("UPDATE training_logs SET data=? WHERE user_id=?").run(JSON.stringify({sessions:{"0-0":{workoutStartedAt:Date.now(),workoutLastActiveAt:Date.now(),sets:{squat:{"0":{load:5,value:5,rpe:3,done:true}}}}}}),A.id);
 const before=snapshot(),form=await confirmedForm(first,"ignition");assert.ok(form);
 const response=await send(form.path,{cookie:first,method:"POST",form:form.form});
 assert.equal(response.status,409);assert.equal(await selected(updateCookie(first,response)),"rpe");
 assert.deepEqual(snapshot(),before);
 assert.match(response.headers.get("content-type")??"",/text\/html/,"browser form refusal must have accessible recovery page");
 const dom=new JSDOM(await response.text(),{url:origin});
 try{
  const document=dom.window.document;
  assert.ok(document.querySelector('a[href="/"]')?.textContent.trim(),"return to current workout");
  assert.ok(document.querySelector('a[href="/programs"]')?.textContent.trim(),"return to program picker");
 }finally{dom.window.close();}
});

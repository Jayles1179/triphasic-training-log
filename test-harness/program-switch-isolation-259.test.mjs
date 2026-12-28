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

test("program selection GET is non-mutating and preserves all histories",async()=>{
 seed();const before=snapshot();
 const response=await send("/programs?p=ignition",{cookie:first});
 assert.deepEqual(snapshot(),before);
 assert.equal(await selected(updateCookie(first,response)),"rpe");
});
test("served confirmed POST selects an entitled program; foreign or missing Origin cannot select",async()=>{
 seed();const before=snapshot();
 const form=await confirmedForm(first,"ignition");
 assert.ok(form,"same-origin explicit confirmation form must exist");
 for(const requestOrigin of ["https://other.invalid",null]){
  const response=await send(form.path,{cookie:first,method:"POST",form:form.form,requestOrigin});
  assert.ok(denied(response.status),"untrusted origin denied");
  assert.equal(await selected(updateCookie(first,response)),"rpe");
 }
 const ok=await send(form.path,{cookie:first,method:"POST",form:form.form});
 assert.equal(ok.status,303);assert.equal(await selected(updateCookie(first,ok)),"ignition");
 assert.deepEqual(snapshot(),before);
});
test("an active workout blocks confirmed program selection",async()=>{
 seed();
 db.prepare("UPDATE training_logs SET data=? WHERE user_id=?").run(JSON.stringify({sessions:{"0-0":{workoutStartedAt:Date.now(),workoutLastActiveAt:Date.now(),sets:{squat:{"0":{load:100,value:5,rpe:5,done:true}}}}}}),A.id);
 const before=snapshot(),form=await confirmedForm(first,"ignition");
 assert.ok(form,"active-workout switch must have an explicit confirmation path");
 const response=await send(form.path,{cookie:first,method:"POST",form:form.form});
 assert.ok(denied(response.status),"active workout blocks switch");
 assert.equal(await selected(updateCookie(first,response)),"rpe");
 assert.deepEqual(snapshot(),before);
});
// A persisted unfinished workout elsewhere must prevent abandoning it,
// not trap recovery of the sole exact target that owns that workout.
const pausedFixture=()=>({sessions:{"0-0":{workoutStartedAt:Date.now()-120000,workoutPausedAt:Date.now()-60000,workoutElapsedMs:60000,sets:{squat:{"0":{load:100,value:5,rpe:5,done:true}}}}}});
test("a member with no unfinished current workout can return to the sole unfinished target and recover it intact",async()=>{
 seed();const target=pausedFixture(),id=A.id+":ignition";
 db.prepare("UPDATE training_logs SET data=? WHERE user_id=?").run(JSON.stringify(target),id);
 const before=snapshot(),form=await confirmedForm(first,"ignition");
 assert.ok(form);
 const response=await send(form.path,{cookie:first,method:"POST",form:form.form});
 assert.deepEqual(snapshot(),before,"return must preserve workout and history");
 assert.equal(response.status,303,"sole unfinished target must remain reachable");
 const cookie=updateCookie(first,response);assert.equal(await selected(cookie),"ignition");
 const proof=await contextFor(cookie,"ignition"),read=await boundJournal(cookie,proof);
 assert.deepEqual(read.data.sessions["0-0"],target.sessions["0-0"]);
});
test("F3 returning to either existing unfinished target preserves history, even with multiple unfinished workouts",async()=>{
 seed();const extraId=A.id+":cobalt";
 db.prepare("UPDATE training_logs SET data=? WHERE user_id=?").run(JSON.stringify(pausedFixture()),A.id+":ignition");
 db.prepare("INSERT INTO training_logs(user_id,data) VALUES(?,?)").run(extraId,JSON.stringify(pausedFixture()));
 try{
  const before=snapshot(),form=await confirmedForm(first,"ignition");assert.ok(form);
  const response=await send(form.path,{cookie:first,method:"POST",form:form.form});
  assert.equal(response.status,303);
  assert.equal(await selected(updateCookie(first,response)),"ignition");
  assert.deepEqual(snapshot(),before);
  for(const target of ["ignition","cobalt","rpe"]){
   const fresh=await signIn(A.pin),choice=await confirmedForm(fresh,target);assert.ok(choice);
   const chosen=await send(choice.path,{cookie:fresh,method:"POST",form:choice.form});
   assert.equal(chosen.status,303,"first choice must be accessible");
   assert.equal(await selected(updateCookie(fresh,chosen)),target);
   assert.deepEqual(snapshot(),before);
  }
 }finally{db.prepare("DELETE FROM training_logs WHERE user_id=?").run(extraId);}
});
// Confirmation's same-browser advisory must recheck on submit: an
// offline tab can begin an unsent workout while this document is open.
async function confirmationDOM(){
 const response=await send("/programs?p=ignition",{cookie:first});
 assert.equal(response.status,200);
 return new JSDOM(await response.text(),{url:origin+"/programs?p=ignition",runScripts:"dangerously"});
}
const cachedWorkout=()=>JSON.stringify({state:pausedFixture(),base:{sessions:{}},pendingJournalResets:{}});
function submitConfirmation(dom){
 const w=dom.window,form=w.document.querySelector('form[method="post"]');
 assert.ok(form);
 const event=new w.Event("submit",{bubbles:true,cancelable:true});
 return {proceeds:form.dispatchEvent(event)&&!event.defaultPrevented,form};
}
test("confirmation rechecks newly saved unsent workout in another same-account browser tab",async()=>{
 seed();const dom=await confirmationDOM(),w=dom.window;
 try{
  w.localStorage.setItem("triphasic-training-journal-v2:"+A.id,cachedWorkout());
  assert.equal(submitConfirmation(dom).proceeds,false,"unsent current-owner workout must prevent accidental switch");
 }finally{dom.window.close();}
});
test("confirmation advisory ignores unrelated account and selected recovery target's local cache",async()=>{
 seed();const dom=await confirmationDOM(),w=dom.window;
 try{
  w.localStorage.setItem("triphasic-training-journal-v2:"+B.id,cachedWorkout());
  w.localStorage.setItem("triphasic-training-journal-v2:"+A.id+":ignition",cachedWorkout());
  assert.equal(submitConfirmation(dom).proceeds,true,"unrelated account or exact recovery target may not strand the member");
 }finally{dom.window.close();}
});
for(const [label,cookie] of [["different program",second],["different signed-in account",other]]){
 for(const [route,method,body] of [
  ["/api/journal","GET",undefined],
  ["/api/journal","PATCH",{sessions:{"0-0":{note:"stale-fixture"}}}],
  ["/api/journal","PATCH",{sessions:{"0-0":null}}],
  ["/api/achievements","GET",undefined],
  ["/api/achievements","POST",{awards:[{sessionKey:"0-0",trophyId:"fixture-9"}]}]
 ]){
  test("unbound page context refuses "+method+" "+route+" after "+label+" change",async()=>{
   seed();const before=snapshot();
   const response=await send(route,{cookie,method,body});
   const text=await response.text();
   // Capture actual unchanged evidence before failing a status assertion.
   assert.deepEqual(snapshot(),before,"denied context must not mutate any journal or achievement");
   assert.ok(denied(response.status),"unbound context denied");
   assert.doesNotMatch(text,/private-fixture-|fixture-[123]/,"no private fixture contents returned");
  });
 }
}
// Actual served scope and revision; values remain in memory and are never
// printed, manufactured, or written to disk.
async function contextFor(cookie,program){
 const response=await send("/",{cookie});
 assert.equal(response.status,200);
 const html=await response.text();
 assert.equal(field(html,"program-id"),program);
 const context=field(html,"journal-context");
 assert.ok(typeof context==="string"&&context.length>0,"authenticated shell supplies page context");
 return context;
}
async function boundJournal(cookie,context){
 const response=await send("/api/journal",{cookie,context});
 assert.equal(response.status,200,"own bound journal read allowed");
 const revision=response.headers.get("X-CGA-Journal-Revision");
 assert.ok(typeof revision==="string"&&revision.length>0,"own revision issued");
 return {revision,data:await response.json()};
}
function assertOtherScopesUnchanged(before,ownId){
 const after=snapshot();
 assert.deepEqual(after.journals.filter(r=>r.user_id!==ownId),before.journals.filter(r=>r.user_id!==ownId));
 assert.deepEqual(after.achievements.filter(r=>r.user_id!==ownId),before.achievements.filter(r=>r.user_id!==ownId));
}
test("fresh bound journal loads its own history and permits idempotent same-scope save/retry",async()=>{
 seed();const before=snapshot(),context=await contextFor(first,"rpe"),initial=await boundJournal(first,context);
 assert.equal(initial.data.sessions["0-0"].note,"private-fixture-0");
 const body={program:"rpe",sessions:{"0-1":{note:"new synthetic entry",sets:{squat:{"0":{load:5,value:5,rpe:3,done:true}}}}}};
 const write=await send("/api/journal",{cookie:first,context,revision:initial.revision,method:"PATCH",body});
 assert.equal(write.status,200);
 const nextRevision=write.headers.get("X-CGA-Journal-Revision");
 assert.ok(nextRevision&&nextRevision!==initial.revision,"revision advanced on a change");
 const own=await write.json();assert.equal(own.sessions["0-1"].note,"new synthetic entry");
 assert.equal(own.sessions["0-0"].note,"private-fixture-0","older history retained");
 const saved=snapshot();
 const duplicate=await send("/api/journal",{cookie:first,context,revision:initial.revision,method:"PATCH",body});
 assert.equal(duplicate.status,200,"exact retry is a no-op");
 assert.equal(duplicate.headers.get("X-CGA-Journal-Revision"),nextRevision);
 assert.deepEqual(snapshot(),saved,"duplicate retry must not change stored history");
 const freshContext=await contextFor(first,"rpe"),reloaded=await boundJournal(first,freshContext);
 assert.equal(reloaded.revision,nextRevision);
 assert.deepEqual(reloaded.data,own);
 assertOtherScopesUnchanged(before,A.id);
});
test("a non-duplicate queued save with an old revision cannot overwrite a newer save",async()=>{
 seed();const context=await contextFor(first,"rpe"),initial=await boundJournal(first,context);
 const newer=await send("/api/journal",{cookie:first,context,revision:initial.revision,method:"PATCH",body:{sessions:{"0-1":{note:"newer synthetic entry"}}}});
 assert.equal(newer.status,200);const saved=snapshot();
 const delayed=await send("/api/journal",{cookie:first,context,revision:initial.revision,method:"PATCH",body:{sessions:{"0-1":{note:"older synthetic entry"}}}});
 assert.equal(delayed.status,409);
 assert.deepEqual(snapshot(),saved);
 const refreshed=await contextFor(first,"rpe");
 assert.equal((await boundJournal(first,refreshed)).data.sessions["0-1"].note,"newer synthetic entry");
});
test("a delayed reset may not remove a workout that was reopened and changed",async()=>{
 seed();const context=await contextFor(first,"rpe"),initial=await boundJournal(first,context);
 const body={sessions:{"0-0":{finished:null,workoutStartedAt:Date.now(),note:"resumed synthetic workout"}}};
 const newer=await send("/api/journal",{cookie:first,context,revision:initial.revision,method:"PATCH",body});
 assert.equal(newer.status,200);const saved=snapshot();
 const staleReset=await send("/api/journal",{cookie:first,context,revision:initial.revision,method:"PATCH",body:{sessions:{"0-0":null}}});
 assert.equal(staleReset.status,409);
 assert.deepEqual(snapshot(),saved);
 const current=await boundJournal(first,context);
 assert.equal(current.data.sessions["0-0"].note,"resumed synthetic workout");
});
test("the existing RPE day-four workout slot remains valid",async()=>{
 seed();const context=await contextFor(first,"rpe"),initial=await boundJournal(first,context),before=snapshot();
 const response=await send("/api/journal",{cookie:first,context,revision:initial.revision,method:"PATCH",body:{program:"rpe",sessions:{"0-4":{note:"synthetic RPE circuit"}}}});
 assert.equal(response.status,200);
 assert.equal((await response.json()).sessions["0-4"].note,"synthetic RPE circuit");
 assertOtherScopesUnchanged(before,A.id);
});
test("a legitimate bound achievement award belongs only to its own completed workout and duplicates do not multiply",async()=>{
 seed();const before=snapshot(),context=await contextFor(first,"rpe");
 const list=await send("/api/achievements",{cookie:first,context});
 assert.equal(list.status,200);assert.deepEqual((await list.json()).trophies.map(a=>a.trophyId),["fixture-1"]);
 const body={awards:[{sessionKey:"0-0",trophyId:"fixture-8"}]};
 const award=await send("/api/achievements",{cookie:first,context,method:"POST",body});
 assert.equal(award.status,200);
 assert.deepEqual((await award.json()).trophies.map(a=>a.trophyId).sort(),["fixture-1","fixture-8"]);
 const saved=snapshot();
 const repeat=await send("/api/achievements",{cookie:first,context,method:"POST",body});
 assert.equal(repeat.status,200);assert.deepEqual(snapshot(),saved);
 assertOtherScopesUnchanged(before,A.id);
});
for(const [label,cookie] of [["program change",second],["account change",other],["expired browser cookie",""]]){
 test("bound credentials from a previous page cannot access the current journal after "+label,async()=>{
  seed();const previous=await contextFor(first,"rpe"),initial=await boundJournal(first,previous),before=snapshot();
  for(const [route,method,body] of [
   ["/api/journal","GET",undefined],["/api/journal","PATCH",{sessions:{"0-1":{note:"old context fixture"}}}],
   ["/api/achievements","GET",undefined],["/api/achievements","POST",{awards:[{sessionKey:"0-0",trophyId:"fixture-9"}]}]
  ]){
   const response=await send(route,{cookie,method,body,context:previous,revision:initial.revision});
   assert.equal(response.status,cookie?409:401);
   assert.doesNotMatch(await response.text(),/private-fixture-|fixture-[123]/);
   assert.deepEqual(snapshot(),before,"failed context leaves every scope untouched");
  }
  if(cookie){
   const expected=label==="program change"?"ignition":"rpe";
   const scoped=await contextFor(cookie,expected),fresh=await boundJournal(cookie,scoped);
   assert.equal(fresh.data.sessions["0-0"].note,label==="program change"?"private-fixture-1":"private-fixture-2");
  }
 });
}
test("valid page binding cannot stamp a different program or out-of-scope workout slot",async()=>{
 seed();const context=await contextFor(second,"ignition"),initial=await boundJournal(second,context),before=snapshot();
 for(const body of [
  {program:"rpe",sessions:{"0-0":{note:"other program fixture"}}},
  {program:"ignition",sessions:{"0-4":{note:"invalid slot fixture"}}},
  {program:"ignition",sessions:{"48-0":{note:"invalid week fixture"}}}
 ]){
  const response=await send("/api/journal",{cookie:second,context,revision:initial.revision,method:"PATCH",body});
  assert.ok(denied(response.status));
  assert.deepEqual(snapshot(),before);
 }
 const wrongAward=await send("/api/achievements",{cookie:second,context,method:"POST",body:{awards:[{sessionKey:"0-4",trophyId:"fixture-9"}]}});
 assert.ok(denied(wrongAward.status));assert.deepEqual(snapshot(),before);
});
test("session renewal invalidates previous page binding; re-signed-in owner can safely reload",async()=>{
 // A separate synthetic one-program account, with owner-controlled session
 // renewal through the existing member grant workflow.
 const renewal=await member("Synthetic renewal",false);
 const context=await contextFor(renewal.cookie,"rpe");
 const firstRead=await boundJournal(renewal.cookie,context);
 const body={program:"rpe",sessions:{"0-0":{note:"renewal fixture",finished:seedFinished}}};
 const written=await send("/api/journal",{cookie:renewal.cookie,context,revision:firstRead.revision,method:"PATCH",body});
 assert.equal(written.status,200);
 const before=snapshot();
 const grant=await send("/members",{cookie:owner,method:"POST",form:{action:"grant",user_id:renewal.id,program:"ignition"}});
 assert.equal(grant.status,200);
 const expired=await send("/api/journal",{cookie:renewal.cookie,context});
 assert.equal(expired.status,401);
 const signedIn=await signIn(renewal.pin),freshCookie=await setupSelection(signedIn,"rpe");
 const rejected=await send("/api/journal",{cookie:freshCookie,context});
 assert.equal(rejected.status,409);
 const refreshed=await contextFor(freshCookie,"rpe");
 assert.equal((await boundJournal(freshCookie,refreshed)).data.sessions["0-0"].note,"renewal fixture");
 assert.deepEqual(snapshot(),before);
});
// Account-wide state is distinct from the current program's journal.
// Proofs are read from the genuine served shell, never manufactured.
async function accountContextFor(cookie,program){
 const response=await send("/",{cookie});assert.equal(response.status,200);
 const html=await response.text();assert.equal(field(html,"program-id"),program);
 const accountContext=field(html,"account-context");
 assert.ok(typeof accountContext==="string"&&accountContext.length>0,"authenticated shell supplies account proof");
 return accountContext;
}
const tableRows=table=>{
 // Only fixed fixture table names passed below; no external input.
 if(!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table))return [];
 return db.prepare("SELECT * FROM "+table+" ORDER BY user_id").all();
};
const profileFixture=(extra={})=>({units:"metric",birthYear:new Date().getUTCFullYear()-30,experience:"intermediate",goals:["health"],jobTier:2,daysPerWeek:3,equipment:"dumbbells",pathway:"active",sport:"none",minutes:30,...extra});
const profilePut=(cookie,accountContext,profile)=>send("/api/profile",{cookie,accountContext,method:"PUT",body:{profile}});
const profileGet=(cookie,accountContext)=>send("/api/profile",{cookie,accountContext});

test("fixed PIN journal uses the genuine context/revision contract and preserves member journals",async()=>{
 seed();const context=await contextFor(owner,"triphasic"),initial=await boundJournal(owner,context),before=snapshot();
 const body={program:"triphasic",sessions:{"0-0":{note:"synthetic fixed entry",finished:seedFinished}}};
 const saved=await send("/api/journal",{cookie:owner,context,revision:initial.revision,method:"PATCH",body});
 assert.equal(saved.status,200);
 assert.equal((await saved.json()).sessions["0-0"].note,"synthetic fixed entry");
 const correct=await send("/api/achievements",{cookie:owner,context,method:"POST",body:{awards:[{sessionKey:"0-0",trophyId:"fixture-7"}]}});
 assert.equal(correct.status,200);
 assertOtherScopesUnchanged(before,"jason");
 const fixedSnapshot=snapshot();
 for(const [cookie,proof] of [[owner,undefined],[first,context],[owner,await contextFor(first,"rpe")]]){
  const rejected=await send("/api/journal",{cookie,context:proof});
  assert.ok(denied(rejected.status));
  assert.deepEqual(snapshot(),fixedSnapshot);
 }
});
test("profile remains account-wide across entitled programs, while other-account proof is denied",async()=>{
 const a=await accountContextFor(first,"rpe"),b=await accountContextFor(other,"rpe");
 const aProfile=profileFixture({minutes:30}),bProfile=profileFixture({minutes:20});
 assert.equal((await profilePut(first,a,aProfile)).status,200);
 assert.equal((await profilePut(other,b,bProfile)).status,200);
 const alternate=await profileGet(second,a);
 assert.equal(alternate.status,200);
 assert.equal((await alternate.json()).profile.minutes,30);
 const update=await profilePut(second,a,profileFixture({minutes:45}));
 assert.equal(update.status,200);
 assert.equal((await (await profileGet(first,a)).json()).profile.minutes,45);
 const before=tableRows("member_profiles");
 for(const response of [await profileGet(other,a),await profilePut(other,a,profileFixture({minutes:60})),await profileGet(other,undefined)]){
  assert.ok(denied(response.status));assert.deepEqual(tableRows("member_profiles"),before);
 }
 assert.equal((await (await profileGet(other,b)).json()).profile.minutes,20);
});
test("fixed PIN profile uses its own proof and cannot read another synthetic account",async()=>{
 const own=await accountContextFor(owner,"triphasic"),memberProof=await accountContextFor(first,"rpe");
 assert.equal((await profilePut(owner,own,profileFixture({minutes:60}))).status,200);
 assert.equal((await (await profileGet(owner,own)).json()).profile.minutes,60);
 const before=tableRows("member_profiles");
 for(const response of [await profileGet(owner,memberProof),await profileGet(first,own),await profilePut(owner,undefined,profileFixture())]){
  assert.ok(denied(response.status));assert.deepEqual(tableRows("member_profiles"),before);
 }
});
const readinessFixture=(extra={})=>({date:new Date().toISOString().slice(0,10),jobTier:2,shift:"off",stress:2,soreness:2,acutePain:false,painAreas:[],feelingSick:false,sleepHours:7,source:"manual",...extra});
const readiness=(cookie,accountContext,method="GET",body)=>send("/api/occupational-readiness",{cookie,accountContext,method,body});
test("readiness is account-wide across programs and only its own proof can read or save",async()=>{
 const a=await accountContextFor(first,"rpe"),b=await accountContextFor(other,"rpe");
 const initial=await readiness(first,a,"POST",readinessFixture());
 assert.equal(initial.status,200);const entry=await initial.json();assert.ok(entry.id);
 const alternate=await readiness(second,a);
 assert.equal(alternate.status,200);
 assert.ok((await alternate.json()).checkins.some(row=>row.id===entry.id));
 const before=tableRows("daily_readiness_checkins");
 for(const response of [await readiness(other,a),await readiness(other,a,"POST",readinessFixture({stress:5})),await readiness(other,undefined)]){
  assert.ok(denied(response.status));assert.deepEqual(tableRows("daily_readiness_checkins"),before);
 }
 assert.equal((await readiness(other,b)).status,200);
});
test("fixed PIN occupational readiness remains available with current account proof",async()=>{
 const a=await accountContextFor(owner,"triphasic");
 const response=await readiness(owner,a,"POST",readinessFixture());
 assert.equal(response.status,200);
 const entry=await response.json();assert.ok(entry.id);
 const list=await readiness(owner,a);assert.equal(list.status,200);
 assert.ok((await list.json()).checkins.some(row=>row.id===entry.id));
 const before=tableRows("daily_readiness_checkins");
 assert.ok(denied((await readiness(owner,undefined)).status));
 assert.deepEqual(tableRows("daily_readiness_checkins"),before);
});
const trainerFixture=(program="rpe",extra={})=>({id:randomUUID(),program,sessionKey:"0-0",fit:"pivot",barrier:"time",focus:"trunk",goal:"time",minutes:15,exerciseKey:"squat",exercise:"Back squat",change:"Synthetic adjustment.",direction:"Synthetic cue.",...extra});
test("trainer uses current journal proof but retains the same member's past program history",async()=>{
 seed();const a=await contextFor(first,"rpe"),a2=await contextFor(second,"ignition"),b=await contextFor(other,"rpe");
 const initial=await send("/api/trainer",{cookie:first,context:a});
 assert.equal(initial.status,200);assert.ok((await initial.json()).workouts.some(row=>row.program==="ignition"));
 const entry=trainerFixture(),saved=await send("/api/trainer",{cookie:first,context:a,method:"POST",body:entry});
 assert.equal(saved.status,200);
 const alternate=await send("/api/trainer",{cookie:second,context:a2});
 assert.equal(alternate.status,200);
 assert.ok((await alternate.json()).checkins.some(row=>row.id===entry.id));
 const before=tableRows("trainer_checkins");
 for(const response of [
  await send("/api/trainer",{cookie:second,context:a}),
  await send("/api/trainer",{cookie:second,context:a,method:"POST",body:trainerFixture("ignition")}),
  await send("/api/trainer",{cookie:other,context:a}),
  await send("/api/trainer",{cookie:other,context:undefined}),
  await send("/api/trainer",{cookie:second,context:a2,method:"POST",body:trainerFixture("rpe")}),
  await send("/api/trainer",{cookie:second,context:a2,method:"POST",body:trainerFixture("ignition",{sessionKey:"0-4"})})
 ]){
  assert.ok(denied(response.status));assert.deepEqual(tableRows("trainer_checkins"),before);
 }
 const otherList=await send("/api/trainer",{cookie:other,context:b});
 assert.equal(otherList.status,200);assert.ok(!(await otherList.json()).checkins.some(row=>row.id===entry.id));
});
test("fixed PIN trainer uses its own journal context",async()=>{
 const fixed=await contextFor(owner,"triphasic"),a=await contextFor(first,"rpe");
 const read=await send("/api/trainer",{cookie:owner,context:fixed});
 assert.equal(read.status,200);
 const post=await send("/api/trainer",{cookie:owner,context:fixed,method:"POST",body:trainerFixture("triphasic")});
 assert.equal(post.status,200);
 const before=tableRows("trainer_checkins");
 for(const response of [await send("/api/trainer",{cookie:owner,context:undefined}),await send("/api/trainer",{cookie:first,context:fixed}),await send("/api/trainer",{cookie:owner,context:a})]){
  assert.ok(denied(response.status));assert.deepEqual(tableRows("trainer_checkins"),before);
 }
});
async function intake(cookie,minutes){
 const response=await send("/programs/find",{cookie});
 assert.equal(response.status,200);
 const dom=new JSDOM(await response.text(),{url:origin+"/programs/find"});
 try{
  const form=dom.window.document.querySelector('form[action="/programs/profile-match"]');
  assert.ok(form,"served intake");
  const data=new dom.window.FormData(form);
  assert.ok(data.get("accountContext"),"actual hidden account proof");
  const p=profileFixture({minutes});
  for(const [key,value] of Object.entries(p)){
   if(key==="goals")continue;
   data.set(key,String(value));
  }
  data.delete("goals");data.append("goals","health");
  return [...data.entries()];
 }finally{dom.window.close();}
}
test("the served intake form saves only to its signed-in account and leaves other profiles unchanged",async()=>{
 const formA=await intake(first,30),formB=await intake(other,20);
 assert.equal((await send("/programs/profile-match",{cookie:first,method:"POST",form:formA})).status,200);
 assert.equal((await send("/programs/profile-match",{cookie:other,method:"POST",form:formB})).status,200);
 const before=tableRows("member_profiles");
 for(const response of [
  await send("/programs/profile-match",{cookie:other,method:"POST",form:formA}),
  await send("/programs/profile-match",{cookie:other,method:"POST",form:formB.filter(([key])=>key!=="accountContext")}),
  await send("/programs/profile-match",{cookie:other,method:"POST",form:formB,requestOrigin:"https://other.invalid"})
 ]){
  assert.ok(denied(response.status));assert.deepEqual(tableRows("member_profiles"),before);
 }
 const stored=before.find(row=>row.user_id===B.id);assert.equal(JSON.parse(stored.profile).minutes,20);
});
const nativeAnswers=(birthYear)=>({birthYear,experience:"intermediate",goals:["everyday"],equipment:"full_gym",daysPerWeek:3,minutes:45,limitations:["none"],jobTier:2,sleepHours:7,stress:"moderate",readiness:7});
async function nativeMember(){
 const eligible=await send("/api/app/age-eligibility",{method:"POST",requestOrigin:"capacitor://localhost",body:{eligible:true}});
 assert.equal(eligible.status,200);const token=(await eligible.json()).token;
 const response=await send("/api/app/register",{method:"POST",requestOrigin:"capacitor://localhost",body:{email:randomUUID()+"@fixture.invalid",password:randomUUID(),name:"Synthetic native",ageEligibilityToken:token}});
 assert.equal(response.status,201);const data=await response.json();assert.ok(data.token&&data.account?.id);return data;
}
test("native bearer legitimate initial assessment and durable age hold remain unchanged",async()=>{
 const adult=await nativeMember(),young=await nativeMember(),year=new Date().getUTCFullYear();
 const response=await send("/api/app/assessment",{method:"POST",requestOrigin:"capacitor://localhost",bearer:adult.token,body:{answers:nativeAnswers(year-30)}});
 assert.equal(response.status,200);assert.ok((await response.json()).program);
 const held=await send("/api/app/assessment",{method:"POST",requestOrigin:"capacitor://localhost",bearer:young.token,body:{answers:nativeAnswers(year-10)}});
 assert.equal(held.status,200);assert.equal((await held.json()).underage,true);
 const before=tableRows("onboarding_assessments"),age=db.prepare("SELECT underage,birth_year FROM accounts WHERE user_id=?").get(young.account.id);
 assert.equal(age.underage,1);
 const attempted=await send("/api/app/assessment",{method:"POST",requestOrigin:"capacitor://localhost",bearer:young.token,body:{answers:nativeAnswers(year-30)}});
 assert.ok(denied(attempted.status));assert.deepEqual(tableRows("onboarding_assessments"),before);
 assert.deepEqual(db.prepare("SELECT underage,birth_year FROM accounts WHERE user_id=?").get(young.account.id),age);
});
const no=Array(7).fill(false);
const adult=await member("Synthetic adult",false),minor=await member("Synthetic age hold",false);
const adultYear=new Date().getUTCFullYear()-30,youngYear=new Date().getUTCFullYear()-10;
const screen=async(member,year,underage,requestOrigin=origin,proof)=>send("/api/screening",{method:"POST",cookie:member.cookie,accountContext:proof??await accountContextFor(member.cookie,"rpe"),requestOrigin,body:{birthYear:year,underage,answers:no,attested:true}});
const ageRow=member=>db.prepare("SELECT birth_year,screen_status,screened_at,coach_cleared,underage FROM accounts WHERE user_id=?").get(member.id);
test("screening proof is account-wide across programs; another account and fixed PIN remain refused",async()=>{
 const a=await accountContextFor(first,"rpe"),b=await accountContextFor(other,"rpe"),fixed=await accountContextFor(owner,"triphasic");
 const payload={birthYear:adultYear,underage:false,answers:no,attested:true};
 const firstScreen=await send("/api/screening",{cookie:first,accountContext:a,method:"POST",body:payload});
 assert.equal(firstScreen.status,200);
 const switched=await send("/api/screening",{cookie:second,accountContext:a,method:"POST",body:payload});
 assert.equal(switched.status,200);
 const bScreen=await send("/api/screening",{cookie:other,accountContext:b,method:"POST",body:payload});
 assert.equal(bScreen.status,200);
 const before=ageRow(B);
 for(const response of [
  await send("/api/screening",{cookie:other,accountContext:a,method:"POST",body:{...payload,birthYear:adultYear-1}}),
  await send("/api/screening",{cookie:other,method:"POST",body:{...payload,birthYear:adultYear-1}}),
  await send("/api/screening",{cookie:owner,accountContext:fixed,method:"POST",body:payload})
 ]){
  assert.ok(denied(response.status));assert.deepEqual(ageRow(B),before);
 }
});
test("initial legitimate same-origin adult screening still clears",async()=>{
 const response=await screen(adult,adultYear,false);
 assert.equal(response.status,200);
 assert.equal((await response.json()).status,"cleared");
 assert.equal(ageRow(adult).underage,0);
});
for(const [label,requestOrigin] of [["foreign","https://other.invalid"],["absent",null]]){
 test("screening mutation refuses "+label+" Origin with unchanged state",async()=>{
  const before=ageRow(adult);
  const response=await screen(adult,before.birth_year-1,false,requestOrigin);
  assert.deepEqual(ageRow(adult),before);
  assert.ok(denied(response.status));
 });
}
test("previously established age hold cannot be self-cleared by a later member attestation",async()=>{
 const proof=await accountContextFor(minor.cookie,"rpe");
 const hold=await screen(minor,youngYear,true,origin,proof);
 assert.equal(hold.status,200);
 assert.equal((await hold.json()).status,"underage");
 const before=ageRow(minor);
 assert.equal(before.underage,1);
 const response=await screen(minor,adultYear,false,origin,proof);
 assert.deepEqual(ageRow(minor),before);
 assert.ok(denied(response.status)||(await response.json()).status==="underage");
 const blocked=await send("/",{cookie:minor.cookie});assert.match(await blocked.text(),/Adults only/);
 const journal=await send("/api/journal",{cookie:minor.cookie});assert.ok(denied(journal.status));
});

test("F5 About You underage year establishes durable age safety hold",async()=>{
 const m=await member("Synthetic age profile",false),proof=await accountContextFor(m.cookie,"rpe");
 const year=new Date().getUTCFullYear()-15;
 const result=await profilePut(m.cookie,proof,profileFixture({birthYear:year}));
 assert.ok([200,403].includes(result.status));
 assert.equal(ageRow(m).underage,1);
 assert.equal(ageRow(m).birth_year,year);
 const before=ageRow(m),retry=await screen(m,adultYear,false,origin,proof);
 assert.ok(denied(retry.status)||(await retry.json()).status==="underage");
 assert.deepEqual(ageRow(m),before);
});
test("F5 birth year turning eighteen is not auto-cleared without age result",async()=>{
 const m=await member("Synthetic birthday unknown",false),year=new Date().getUTCFullYear()-18;
 const result=await screen(m,year,undefined);
 assert.ok([200,400,403].includes(result.status));
 assert.notEqual((await result.json()).status,"cleared");
 assert.notEqual(ageRow(m).screen_status,"cleared");
 const adultResult=await screen(m,year,false);assert.equal(adultResult.status,200);assert.equal((await adultResult.json()).status,"cleared");
});
test("F3 new device first choice may open an idle program, but cannot start a new conflicting workout",async()=>{
 seed();const m=await member("Synthetic historical workouts"),id=m.id+":ignition";
 db.prepare("INSERT INTO training_logs(user_id,data) VALUES(?,?)").run(id,JSON.stringify(pausedFixture()));
 const fresh=await signIn(m.pin),form=await confirmedForm(fresh,"rpe");assert.ok(form);
 const before=snapshot(),choice=await send(form.path,{cookie:fresh,method:"POST",form:form.form});
 assert.equal(choice.status,303);const cookie=updateCookie(fresh,choice);assert.equal(await selected(cookie),"rpe");
 assert.deepEqual(snapshot(),before);
 const proof=await contextFor(cookie,"rpe"),journal=await boundJournal(cookie,proof);
 const prior=snapshot(),response=await send("/api/journal",{cookie,context:proof,revision:journal.revision,method:"PATCH",body:{program:"rpe",sessions:{"0-1":pausedFixture().sessions["0-0"]}}});
 assert.ok(denied(response.status),"new conflicting workout must not begin");
 assert.deepEqual(snapshot(),prior);
});

test("F3 inaccessible historical unfinished program never blocks legitimate granted training or mutates history",async()=>{
 seed();const m=await member("Synthetic revoked historical workout",false),id=m.id+":ignition",data=JSON.stringify(pausedFixture());
 db.prepare("INSERT INTO training_logs(user_id,data) VALUES(?,?)").run(id,data);
 const proof=await contextFor(m.cookie,"rpe"),journal=await boundJournal(m.cookie,proof);
 const response=await send("/api/journal",{cookie:m.cookie,context:proof,revision:journal.revision,method:"PATCH",body:{program:"rpe",sessions:{"0-1":pausedFixture().sessions["0-0"]}}});
 assert.equal(response.status,200);
 assert.equal(db.prepare("SELECT data FROM training_logs WHERE user_id=?").get(id).data,data);
 const invalid=await send("/programs?p=ignition",{cookie:m.cookie});
 assert.ok(denied(invalid.status)||[302,303,404].includes(invalid.status),"unavailable program response: "+invalid.status);
 assert.equal(await confirmedForm(m.cookie,"ignition"),null);
 assert.equal(await selected(updateCookie(m.cookie,invalid)),"rpe");
});

test("unknown program grant is ignored and does not mark the account as having an unfinished workout",async()=>{
 const m=await member("Synthetic retired grant",false),staleId=m.id+":retired-program",staleData=JSON.stringify(pausedFixture());
 db.prepare("INSERT OR IGNORE INTO entitlements(user_id,program,granted_at) VALUES(?,?,?)").run(m.id,"retired-program",new Date().toISOString());
 db.prepare("INSERT INTO training_logs(user_id,data) VALUES(?,?)").run(staleId,staleData);
 try{
  const cookie=await setupSelection(m.cookie,"rpe");
  const shell=await (await send("/",{cookie})).text();
  assert.equal(field(shell,"program-id"),"rpe");
  assert.equal(field(shell,"workout-recovery-only"),null,"unknown grant must not set recovery-only");
  const proof=await contextFor(cookie,"rpe"),journal=await boundJournal(cookie,proof);
  const start=await send("/api/journal",{cookie,context:proof,revision:journal.revision,method:"PATCH",body:{program:"rpe",sessions:{"0-1":pausedFixture().sessions["0-0"]}}});
  assert.equal(start.status,200,"unknown grant must not block a new workout");
  assert.equal(db.prepare("SELECT data FROM training_logs WHERE user_id=?").get(staleId).data,staleData,"unrelated history is untouched");
 }finally{
  db.prepare("DELETE FROM entitlements WHERE user_id=? AND program='retired-program'").run(m.id);
  db.prepare("DELETE FROM training_logs WHERE user_id=?").run(staleId);
 }
});

test("R2 blocked start response names the unfinished program week and day with a direct link",async()=>{
 seed();
 const open={sessions:{"2-1":pausedFixture().sessions["0-0"]}};
 db.prepare("UPDATE training_logs SET data=? WHERE user_id=?").run(JSON.stringify(open),A.id+":ignition");
 const before=snapshot(),proof=await contextFor(first,"rpe"),journal=await boundJournal(first,proof);
 const response=await send("/api/journal",{cookie:first,context:proof,revision:journal.revision,method:"PATCH",body:{program:"rpe",sessions:{"0-1":pausedFixture().sessions["0-0"]}}});
 assert.equal(response.status,409);
 const failure=await response.json();
 assert.equal(failure.code,"WORKOUT_RECOVERY_REQUIRED");
 assert.match(failure.error,/IGNITION Week 3, Day 2/);
 assert.equal(failure.recovery.program,"ignition");
 assert.equal(failure.recovery.week,2);assert.equal(failure.recovery.day,1);
 assert.equal(failure.recovery.href,"/programs?p=ignition&week=2&day=1");
 assert.deepEqual(snapshot(),before,"blocked start preserves every journal");
});

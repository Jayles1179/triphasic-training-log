// #259: defensive isolation acceptance; ONLY synthetic accounts in ephemeral
// SQLite and an in-process Worker. No network, no real member or secrets.
// Build once before node --test (like member-id-migration.test.mjs).
// Positive page-context binding transport remains pending the owner contract;
// the denial/unchanged-history assertions below are independent of its shape.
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
const send=(path,{cookie="",method="GET",body,form,requestOrigin=origin}={})=>{
 const headers=new Headers({Cookie:cookie});
 if(requestOrigin!==null)headers.set("Origin",requestOrigin);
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
 const response=await send("/members",{method:"POST",cookie:owner,form:{action:"create",name,program:"rpe",all:all?"1":"0"}});
 const html=await response.text(),pin=html.match(/<strong>(\d{6})<\/strong>/)?.[1];
 assert.ok(pin,"synthetic account created");
 const id=db.prepare("SELECT user_id FROM accounts WHERE display_name=?").get(name)?.user_id;
 assert.ok(id);
 return {id,cookie:await signIn(pin)};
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
const no=Array(7).fill(false);
const adult=await member("Synthetic adult",false),minor=await member("Synthetic age hold",false);
const adultYear=new Date().getUTCFullYear()-30,youngYear=new Date().getUTCFullYear()-10;
const screen=(member,year,underage,requestOrigin=origin)=>send("/api/screening",{method:"POST",cookie:member.cookie,requestOrigin,body:{birthYear:year,underage,answers:no,attested:true}});
const ageRow=member=>db.prepare("SELECT birth_year,screen_status,screened_at,coach_cleared,underage FROM accounts WHERE user_id=?").get(member.id);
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
 const hold=await screen(minor,youngYear,true);
 assert.equal(hold.status,200);
 assert.equal((await hold.json()).status,"underage");
 const before=ageRow(minor);
 assert.equal(before.underage,1);
 const response=await screen(minor,adultYear,false);
 assert.deepEqual(ageRow(minor),before);
 assert.ok(denied(response.status)||(await response.json()).status==="underage");
 const blocked=await send("/",{cookie:minor.cookie});assert.match(await blocked.text(),/Adults only/);
 const journal=await send("/api/journal",{cookie:minor.cookie});assert.ok(denied(journal.status));
});

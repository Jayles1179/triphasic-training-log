// #236/#260 secondary account-scope safety acceptance. Test-only checkpoint.
// Baseline 88371b9 is expected to fail stale-page assertions; never skip
// them in release CI once the dedicated follow-up is ready. Two synthetic
// accounts, in-memory SQLite and the actual built Worker; no network or
// real member data. Build once before node --test.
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
 STRAVA_CLIENT_ID:"77",STRAVA_CLIENT_SECRET:"fixture-only",STRAVA_VERIFY_TOKEN:"fixture-only",STRAVA_SUBSCRIPTION_ID:"4242",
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
  ...(body!==undefined?{body:JSON.stringify(body)}:form!==undefined?{body:new URLSearchParams(form)}:{})}),env,{waitUntil:()=>{}});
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

const A=await member("Synthetic secondary A"),B=await member("Synthetic secondary B");
const first=await setupSelection(A.cookie,"rpe"),sameAccountNext=await setupSelection(A.cookie,"ignition"),other=await setupSelection(B.cookie,"rpe");
async function pageProof(cookie){
 const proof=field(await (await send("/",{cookie})).text(),"account-context");
 assert.ok(proof,"authenticated synthetic page has account proof");
 return proof;
}
const proofA=await pageProof(first),proofB=await pageProof(other);
const post=(path,body,cookie,accountContext)=>send(path,{method:"POST",body,cookie,accountContext});
const today=new Date().toISOString().slice(0,10);
const fixtureWorkout=id=>({externalId:id,sport:"run",startedAt:new Date(Date.now()-3600000).toISOString(),durationS:600});
const imports=id=>({source:"file_import",mode:"commit",workouts:[fixtureWorkout(id)]});
const quick=id=>({externalId:id,source:"other",activity:"walk",date:today,minutes:7});
const trackedTables=["training_logs","external_workouts","tracker_connections","connected_sources","feedback","feedback_prompt_state","feedback_answers","feedback_comments"];
function snapshot(){
 return JSON.stringify(Object.fromEntries(trackedTables.map(name=>[name,
  db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(name)
    ? db.prepare("SELECT * FROM "+name).all().map(r=>JSON.stringify(r)).sort():[]])));
}
async function requireRefusedWithoutChange(run){
 const before=snapshot(),result=await run(),after=snapshot();
 assert.deepEqual({refused:[401,403,409].includes(result.status),historyUnchanged:before===after},
  {refused:true,historyUnchanged:true},"stale account context must fail closed");
}
async function connectedForm(cookie,action,source){
 const response=await send("/connected",{cookie});
 assert.equal(response.status,200);
 const dom=new JSDOM(await response.text(),{url:origin+"/connected"});
 try{
  const form=[...dom.window.document.querySelectorAll('form[method="post"]')].find(f=>
   f.querySelector('[name="action"]')?.value===action&&(!source||f.querySelector('[name="source"]')?.value===source));
  assert.ok(form,"actual connected form available");
  const button=action==="priority"?form.querySelector('button[name="direction"]:not([disabled])'):form.querySelector('button[type="submit"]');
  return new URLSearchParams([...new dom.window.FormData(form,button??undefined).entries()]);
 }finally{dom.window.close();}
}
const formPost=(form,cookie)=>send("/connected",{method:"POST",form,cookie});
const realFetch=globalThis.fetch;
let networkCalls=0;
globalThis.fetch=async()=>{networkCalls++;throw new Error("External network disabled in this fixture");};
test.after(()=>{globalThis.fetch=realFetch;db.close();assert.equal(networkCalls,0,"no external request");});

test("same account proof survives legitimate program change, tracker history stays account-wide",async()=>{
 assert.equal(await pageProof(sameAccountNext),proofA);
 assert.notEqual(proofA,proofB);
 assert.equal((await post("/api/integrations/import",imports("fixture-own-import"),sameAccountNext,proofA)).status,200);
 assert.equal((await post("/api/connected/import",quick("fixture-own-quick"),sameAccountNext,proofA)).status,200);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM external_workouts WHERE user_id=?").get(A.id).n,2);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM external_workouts WHERE user_id=?").get(B.id).n,0);
 const form=await connectedForm(first,"flag","other");
 assert.equal((await formPost(form,sameAccountNext)).status,303);
});
test("old account file import is refused and both synthetic histories unchanged",async()=>{
 await requireRefusedWithoutChange(()=>post("/api/integrations/import",imports("fixture-stale-import"),other,proofA));
});
test("old account quick-log API is refused and both synthetic histories unchanged",async()=>{
 await requireRefusedWithoutChange(()=>post("/api/connected/import",quick("fixture-stale-quick"),other,proofA));
});
test("old account quick-log form is refused and both synthetic histories unchanged",async()=>{
 const form=await connectedForm(first,"log");
 form.set("source","other");form.set("activity","walk");form.set("minutes","9");
 await requireRefusedWithoutChange(()=>formPost(form,other));
});
test("old account equipment flag is refused and both synthetic histories unchanged",async()=>{
 const form=await connectedForm(first,"flag","echelon");
 await requireRefusedWithoutChange(()=>formPost(form,other));
});
test("old account priority preference is refused and both synthetic histories unchanged",async()=>{
 const form=await connectedForm(first,"priority","file_import");
 await requireRefusedWithoutChange(()=>formPost(form,other));
});
test("old account disconnect cannot remove new account's own synthetic imported history",async()=>{
 // The real page displays a disconnect control for a connected wearable.
 const wearable=id=>({source:"apple_health",mode:"commit",workouts:[fixtureWorkout(id)]});
 assert.equal((await post("/api/integrations/import",wearable("fixture-own-wearable"),first,proofA)).status,200);
 assert.equal((await post("/api/integrations/import",wearable("fixture-other-wearable"),other,proofB)).status,200);
 const form=await connectedForm(first,"disconnect","apple_health");
 assert.ok(db.prepare("SELECT COUNT(*) n FROM external_workouts WHERE user_id=? AND source='apple_health'").get(B.id).n>0);
 await requireRefusedWithoutChange(()=>formPost(form,other));
});
test("native Bearer import remains valid without a web page proof",async()=>{
 const token=cookieMap(first).get("triphasic_session");
 assert.ok(token);
 const response=await send("/api/integrations/import",{method:"POST",body:imports("fixture-native"),bearer:token,requestOrigin:"capacitor://localhost"});
 assert.equal(response.status,200);
 assert.equal(db.prepare("SELECT COUNT(*) n FROM external_workouts WHERE user_id=? AND external_id=?").get(A.id,"fixture-native").n,1);
});
test("OAuth retains its own per-account state; canceled callback never calls provider",async()=>{
 const auth=await send("/api/integrations/strava/auth",{cookie:first});
 const target=new URL(auth.headers.get("Location")),state=target.searchParams.get("state");
 assert.ok(state);
 const canceled="/api/integrations/strava/callback?error=access_denied&state="+encodeURIComponent(state);
 const wrong=await send(canceled,{cookie:other}),correct=await send(canceled,{cookie:sameAccountNext});
 assert.equal(new URL(wrong.headers.get("Location")).searchParams.get("done"),"strava-expired");
 assert.equal(new URL(correct.headers.get("Location")).searchParams.get("done"),"strava-denied");
});
test("legacy feedback with fresh bound account remains valid",async()=>{
 const result=await post("/api/feedback",{answers:{feel:"Smooth"}},sameAccountNext,proofA);
 assert.equal(result.status,200);
});
test("legacy feedback in old account page is refused without changing either history",async()=>{
 await requireRefusedWithoutChange(()=>post("/api/feedback",{answers:{feel:"About right"}},other,proofA));
});
const finishedAt=new Date(Date.now()-120000).toISOString();
function seedCompleted(){
 // Two synthetic legitimate completions at the same clock instant.
 // Ownership cannot depend solely on timestamp equality across accounts.
 for(const id of [A.id,B.id]){
  db.prepare("INSERT INTO training_logs(user_id,data) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET data=excluded.data")
   .run(id,JSON.stringify({sessions:{"0-0":{finished:finishedAt}}}));
 }
}
const feedback=(action,extra={})=>({action,sessionKey:"0-0",finishedAt,...extra});
test("completed-workout invitation uses same account history across program change",async()=>{
 seedCompleted();
 const good=await post("/api/product-feedback",feedback("invite"),sameAccountNext,proofA);
 assert.equal(good.status,200);
 assert.equal((await good.json()).show,true);
 const own=await post("/api/product-feedback",feedback("invite"),other,proofB);
 assert.equal(own.status,200);
 assert.equal((await own.json()).show,true);
});
for(const [action,extra] of [["invite",{}],["answer",{answer:"up"}],["comment",{comment:"Synthetic feedback"}],["dismiss",{}]]) {
 test("old account completed-workout "+action+" is refused even when both accounts had a valid completion",async()=>{
  // Independent prompt state per case; only disposable fixture rows.
  for(const table of ["feedback_prompt_state","feedback_answers","feedback_comments"]){
   if(db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table))db.exec("DELETE FROM "+table);
  }
  const invited=await post("/api/product-feedback",feedback("invite"),sameAccountNext,proofA);
  assert.equal(invited.status,200);assert.equal((await invited.json()).show,true);
  if(action!=="invite"){
   const own=await post("/api/product-feedback",feedback("invite"),other,proofB);
   assert.equal(own.status,200);assert.equal((await own.json()).show,true);
  }
  await requireRefusedWithoutChange(()=>post("/api/product-feedback",feedback(action,extra),other,proofA));
 });
}

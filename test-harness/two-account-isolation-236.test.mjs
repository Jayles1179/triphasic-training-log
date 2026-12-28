// CGA Security Shield #236: authenticated two-account tenant isolation.
// Real built Worker, real in-memory D1, real /signin PIN sessions (no token
// minting, no mocks). Two synthetic member accounts are created by the owner
// through the served /members station and signed in with their own PINs.
// Proves owner-only routes fail closed, neither account can read or change
// the other account's data, denied writes leave storage unchanged, and
// authenticated responses/bundles expose neither secrets nor other-account
// data. Synthetic fixtures only; no network, no real member or secret.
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
db.exec("CREATE TABLE IF NOT EXISTS achievements (user_id TEXT NOT NULL, session_key TEXT NOT NULL, trophy_id TEXT NOT NULL, awarded_at TEXT NOT NULL, PRIMARY KEY(user_id, session_key, trophy_id))");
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
async function member(name,all=false){
 const response=await send("/members",{cookie:owner,method:"POST",form:{action:"create", adult: "1",name,program:"rpe",all:all?"1":"0"}});
 assert.equal(response.status,200,"synthetic account created");
 const html=await response.text(),pin=html.match(/<strong>(\d{6})<\/strong>/)?.[1];
 assert.ok(pin,"synthetic account PIN issued");
 const id=db.prepare("SELECT user_id FROM accounts WHERE display_name=?").get(name)?.user_id;
 assert.ok(id);
 return {id,name,pin,cookie:await signIn(pin)};
}
function field(html,name){
 const dom=new JSDOM(html);
 try{return dom.window.document.querySelector('meta[name="'+name+'"]')?.content??null;}finally{dom.window.close();}
}
async function selected(cookie){
 return field(await (await send("/",{cookie})).text(),"program-id");
}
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
 return matchingForm(await confirmation.text(),target,path);
}
async function setupSelection(cookie,target){
 const form=await confirmedForm(cookie,target);
 const response=form?await send(form.path,{method:"POST",cookie,form:form.form}):await send("/programs?p="+encodeURIComponent(target),{cookie});
 const next=updateCookie(cookie,response);
 assert.equal(await selected(next),target,"fixture selection");
 return next;
}
const A=await member("Synthetic shield A"),B=await member("Synthetic shield B");
const first=await setupSelection(A.cookie,"rpe"),other=await setupSelection(B.cookie,"rpe");
async function contextFor(cookie,program){
 const response=await send("/",{cookie});
 assert.equal(response.status,200);
 const html=await response.text();
 assert.equal(field(html,"program-id"),program);
 const context=field(html,"journal-context");
 assert.ok(typeof context==="string"&&context.length>0,"authenticated shell supplies page context");
 return context;
}
async function accountContextFor(cookie,program){
 const response=await send("/",{cookie});assert.equal(response.status,200);
 const html=await response.text();assert.equal(field(html,"program-id"),program);
 const accountContext=field(html,"account-context");
 assert.ok(typeof accountContext==="string"&&accountContext.length>0,"authenticated shell supplies account proof");
 return accountContext;
}
async function boundJournal(cookie,context){
 const response=await send("/api/journal",{cookie,context});
 assert.equal(response.status,200,"own bound journal read allowed");
 const revision=response.headers.get("X-CGA-Journal-Revision");
 assert.ok(typeof revision==="string"&&revision.length>0,"own revision issued");
 return {response,revision,data:await response.json()};
}
const denied=status=>[400,401,403,405,409,412,422,428].includes(status);
const tableRows=table=>{
 if(!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table))return [];
 return db.prepare("SELECT * FROM "+table+" ORDER BY user_id").all();
};
const journalSnapshot=()=>db.prepare("SELECT user_id,data FROM training_logs ORDER BY user_id").all();
const seedNote=suffix=>"private-"+suffix+"-"+randomUUID();
function seedJournal(id,note){
 const data=JSON.stringify({sessions:{"0-0":{note,finished:new Date(0).toISOString(),sets:{squat:{"0":{load:100,value:5,rpe:5,done:true}}}}}});
 db.prepare("INSERT INTO training_logs(user_id,data) VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET data=excluded.data").run(id,data);
}
const profileFixture=(extra={})=>({units:"metric",birthYear:new Date().getUTCFullYear()-30,experience:"intermediate",goals:["health"],jobTier:2,daysPerWeek:3,equipment:"dumbbells",pathway:"active",sport:"none",minutes:30,...extra});
const profilePut=(cookie,accountContext,profile)=>send("/api/profile",{cookie,accountContext,method:"PUT",body:{profile}});
const profileGet=(cookie,accountContext)=>send("/api/profile",{cookie,accountContext});
const readinessFixture=(extra={})=>({date:new Date().toISOString().slice(0,10),jobTier:2,shift:"off",stress:2,soreness:2,acutePain:false,painAreas:[],feelingSick:false,sleepHours:7,source:"manual",...extra});
const readiness=(cookie,accountContext,method="GET",body)=>send("/api/occupational-readiness",{cookie,accountContext,method,body});
const trainerFixture=(program="rpe",extra={})=>({id:randomUUID(),program,sessionKey:"0-0",fit:"pivot",barrier:"time",focus:"trunk",goal:"time",minutes:15,exerciseKey:"squat",exercise:"Back squat",change:"Synthetic shield adjustment.",direction:"Synthetic shield cue.",...extra});
const ageRow=id=>db.prepare("SELECT birth_year, screen_status, screened_at, coach_cleared, underage FROM accounts WHERE user_id=?").get(id);

test("signed-out requests are refused on member, owner and API routes",async()=>{
 for(const path of ["/api/journal","/api/profile","/api/occupational-readiness","/api/trainer","/api/achievements","/api/product-feedback","/api/feedback","/api/connected","/api/ops/access-check"]){
  const response=await send(path,{});
  assert.ok([401,403].includes(response.status),`${path} refused signed-out (got ${response.status})`);
 }
 const screening=await send("/api/screening",{method:"POST",body:{birthYear:1990,underage:false,answers:Array(7).fill(false),attested:true}});
 assert.equal(screening.status,401);
 for(const path of ["/members","/control","/control/business","/control/feedback-review","/control/preview/ignition"]){
  const response=await send(path,{});
  assert.ok([302,303,401,403,404].includes(response.status),`${path} refused signed-out (got ${response.status})`);
  assert.notEqual(response.status,200);
  assert.doesNotMatch(await response.text(),/Synthetic shield|journal-context|account-context/);
 }
});

test("each authenticated account has its own PIN session and forged cookies fail",async()=>{
 assert.ok(first.startsWith("triphasic_session="));
 assert.ok(other.startsWith("triphasic_session="));
 assert.notEqual(first,other);
 assert.notEqual(owner,first);
 const forged=await send("/api/journal",{cookie:"triphasic_session=forged"});
 assert.equal(forged.status,401);
 const shell=await send("/",{cookie:"triphasic_session=forged"});
 assert.ok([302,303].includes(shell.status));
 const bad=await send("/signin",{method:"POST",form:{pin:"000000"}});
 assert.equal(bad.status,401);
});

test("owner-only routes and member administration fail closed for both members",async()=>{
 const before=db.prepare("SELECT COUNT(*) AS n FROM accounts").get().n;
 for(const [label,cookie] of [["A",first],["B",other]]){
  for(const path of ["/members","/control","/control/business","/control/feedback-review","/control/preview/ignition"]){
   const response=await send(path,{cookie});
   assert.equal(response.status,404,`${label} ${path} must be hidden`);
  }
  const escalate=await send("/members",{cookie,method:"POST",form:{action:"create", adult: "1",name:"Escalation Attempt "+label,program:"rpe",all:"1"}});
  assert.equal(escalate.status,404);
  const ops=await send("/api/ops/access-check",{cookie});
  assert.equal(ops.status,403);
  assert.doesNotMatch(await ops.text(),/Escalation Attempt|private-/);
 }
 assert.equal(db.prepare("SELECT COUNT(*) AS n FROM accounts").get().n,before);
 const members=await send("/members",{cookie:owner});
 assert.equal(members.status,200);
 const html=await members.text();
 assert.ok(html.includes(A.name)&&html.includes(B.name),"owner sees both members");
 const ownerOps=await send("/api/ops/access-check",{cookie:owner});
 assert.equal(ownerOps.status,200);
 const opsText=await ownerOps.text(),ops=JSON.parse(opsText);
 assert.deepEqual(Object.keys(ops).sort(),["activeMembers","allAccessColumn","everyProgramMembers","everyProgramMissingATemplate","programs"]);
 for(const sensitive of [A.name,B.name,A.pin,B.pin,env.APP_PIN,env.SESSION_SECRET])assert.ok(!opsText.includes(sensitive),"owner aggregate check leaks no identity or secret");
});

test("account B cannot read or change account A's journal",async()=>{
 const noteA=seedNote("A"),noteB=seedNote("B");
 seedJournal(A.id,noteA);seedJournal(B.id,noteB);
 const contextA=await contextFor(first,"rpe"),contextB=await contextFor(other,"rpe");
 const ownA=await boundJournal(first,contextA),ownB=await boundJournal(other,contextB);
 assert.equal(ownA.data.sessions["0-0"].note,noteA);
 assert.equal(ownB.data.sessions["0-0"].note,noteB);
 assert.ok(!JSON.stringify(ownB.data).includes(noteA),"B's own journal contains no A data");
 for(const request of [
  {cookie:other,context:contextA},
  {cookie:other},
  {cookie:other,context:contextB,method:"PATCH",revision:ownA.revision,body:{sessions:{"0-0":{note:"cross-account overwrite"}}}},
 ]){
  const before=journalSnapshot();
  const response=await send("/api/journal",request);
  const text=await response.text();
  assert.ok(denied(response.status),"cross-account journal request denied");
  assert.ok(!text.includes(noteA),"denied response leaks no A data");
  assert.deepEqual(journalSnapshot(),before,"denied request mutates nothing");
 }
 const revA=ownA.revision;
 const attempt=await send("/api/journal",{cookie:other,context:contextA,revision:revA,method:"PATCH",body:{sessions:{"0-0":{note:"cross-account overwrite"}}}});
 assert.ok(denied(attempt.status));
 assert.equal(JSON.parse(db.prepare("SELECT data FROM training_logs WHERE user_id=?").get(A.id).data).sessions["0-0"].note,noteA);
 const stale=await send("/api/journal",{cookie:other,context:contextB,revision:revA,method:"PATCH",body:{sessions:{"0-0":{note:"wrong revision overwrite"}}}});
 assert.ok(denied(stale.status));
 assert.equal(JSON.parse(db.prepare("SELECT data FROM training_logs WHERE user_id=?").get(B.id).data).sessions["0-0"].note,noteB);
 const updated=await send("/api/journal",{cookie:other,context:contextB,revision:ownB.revision,method:"PATCH",body:{sessions:{"0-0":{note:"private-B-updated"}}}});
 assert.equal(updated.status,200);
 assert.equal(JSON.parse(db.prepare("SELECT data FROM training_logs WHERE user_id=?").get(A.id).data).sessions["0-0"].note,noteA,"A's row unchanged by B's write");
 assert.equal((await boundJournal(first,await contextFor(first,"rpe"))).data.sessions["0-0"].note,noteA);
});

test("account B cannot read or change A's profile, readiness, screening, trainer or achievements",async()=>{
 const acctA=await accountContextFor(first,"rpe"),acctB=await accountContextFor(other,"rpe");
 // Profile
 assert.equal((await profilePut(first,acctA,profileFixture({minutes:30}))).status,200);
 const bProfile=await profileGet(other,acctB);
 assert.equal(bProfile.status,200);
 const bData=await bProfile.json();
 assert.ok(bData.profile===null||bData.profile.minutes!==30,"B sees no A profile");
 const profilesBefore=tableRows("member_profiles");
 for(const response of [await profileGet(other,acctA),await profilePut(other,acctA,profileFixture({minutes:60})),await profileGet(other,undefined)]){
  assert.ok(denied(response.status),"cross-account profile request denied");
  assert.deepEqual(tableRows("member_profiles"),profilesBefore);
 }
 assert.equal((await (await profileGet(first,acctA)).json()).profile.minutes,30);
 // Occupational readiness
 const ready=await readiness(first,acctA,"POST",readinessFixture());
 assert.equal(ready.status,200);
 const entry=await ready.json();assert.ok(entry.id);
 const bReady=await readiness(other,acctB);assert.equal(bReady.status,200);
 assert.ok(!(await bReady.json()).checkins.some(row=>row.id===entry.id),"B sees no A readiness entry");
 const readyBefore=tableRows("daily_readiness_checkins");
 for(const response of [await readiness(other,acctA),await readiness(other,acctA,"POST",readinessFixture({stress:5})),await readiness(other,undefined)]){
  assert.ok(denied(response.status),"cross-account readiness request denied");
  assert.deepEqual(tableRows("daily_readiness_checkins"),readyBefore);
 }
 // Screening (account-wide proof)
 const payload={birthYear:new Date().getUTCFullYear()-30,underage:false,answers:Array(7).fill(false),attested:true};
 const clearA=await send("/api/screening",{cookie:first,accountContext:acctA,method:"POST",body:payload});
 assert.equal(clearA.status,200);
 const bAgeBefore=ageRow(B.id),aAge=ageRow(A.id);
 const crossScreen=await send("/api/screening",{cookie:other,accountContext:acctA,method:"POST",body:{...payload,birthYear:payload.birthYear-1}});
 assert.ok(denied(crossScreen.status),"A's screening proof refused for B");
 assert.deepEqual(ageRow(B.id),bAgeBefore,"B's account row unchanged");
 assert.deepEqual(ageRow(A.id),aAge,"A's account row unchanged");
 // Trainer (journal proof)
 const ctxA=await contextFor(first,"rpe"),ctxB=await contextFor(other,"rpe");
 const trainerEntry=trainerFixture();
 const savedTrainer=await send("/api/trainer",{cookie:first,context:ctxA,method:"POST",body:trainerEntry});
 assert.equal(savedTrainer.status,200);
 const bTrainer=await send("/api/trainer",{cookie:other,context:ctxB});
 assert.equal(bTrainer.status,200);
 assert.ok(!(await bTrainer.json()).checkins.some(row=>row.id===trainerEntry.id),"B sees no A trainer check-in");
 const trainerBefore=tableRows("trainer_checkins");
 for(const response of [
  await send("/api/trainer",{cookie:other,context:ctxA}),
  await send("/api/trainer",{cookie:other,context:ctxA,method:"POST",body:trainerFixture()}),
  await send("/api/trainer",{cookie:other,context:undefined}),
 ]){
  assert.ok(denied(response.status),"cross-account trainer request denied");
  assert.deepEqual(tableRows("trainer_checkins"),trainerBefore);
 }
 // Achievements
 db.prepare("DELETE FROM achievements WHERE user_id IN (?,?)").run(A.id,B.id);
 const stamp=new Date(0).toISOString();
 db.prepare("INSERT INTO achievements VALUES(?,?,?,?)").run(A.id,"0-0","shield-A-trophy",stamp);
 const aAch=await send("/api/achievements",{cookie:first,context:ctxA});
 assert.equal(aAch.status,200);
 assert.ok((await aAch.json()).trophies.some(row=>row.trophyId==="shield-A-trophy"));
 const crossAch=await send("/api/achievements",{cookie:other,context:ctxA});
 assert.ok(denied(crossAch.status),"B cannot read A achievements with A's proof");
 const bAch=await send("/api/achievements",{cookie:other,context:ctxB});
 assert.equal(bAch.status,200);
 assert.ok(!(await bAch.json()).trophies.some(row=>row.trophyId==="shield-A-trophy"));
});

test("authenticated responses are not cacheable and bundles carry no secret or cross-account data",async()=>{
 const acctA=await accountContextFor(first,"rpe"),ctxA=await contextFor(first,"rpe");
 const shell=await send("/",{cookie:first});
 assert.equal(shell.status,200);
 assert.match(shell.headers.get("cache-control")||"",/no-store/);
 const shellText=await shell.text();
 for(const sensitive of [B.name,B.pin,env.APP_PIN,env.SESSION_SECRET]){
  assert.ok(!shellText.includes(sensitive),"member shell leaks no other-account or secret value");
 }
 const profile=await profileGet(first,acctA);
 assert.equal(profile.status,200);
 assert.match(profile.headers.get("cache-control")||"",/no-store/);
 const journal=await send("/api/journal",{cookie:first,context:ctxA});
 assert.equal(journal.status,200);
 assert.match(journal.headers.get("cache-control")||"",/no-store/);
 const app=await send("/app.js",{});
 assert.equal(app.status,200);
 const appText=await app.text();
 for(const sensitive of [env.APP_PIN,env.SESSION_SECRET,A.pin,B.pin]){
  assert.ok(!appText.includes(sensitive),"client bundle leaks no secret or PIN");
 }
});

test("cross-origin and non-JSON writes are refused without mutating either account",async()=>{
 const noteA=seedNote("origin-A");
 seedJournal(A.id,noteA);
 const ctxA=await contextFor(first,"rpe"),initial=await boundJournal(first,ctxA),acctA=await accountContextFor(first,"rpe");
 const before=journalSnapshot(),profilesBefore=tableRows("member_profiles");
 for(const requestOrigin of ["https://evil.invalid",null]){
  const patch=await send("/api/journal",{cookie:first,context:ctxA,revision:initial.revision,method:"PATCH",body:{sessions:{"0-0":{note:"cross-origin write"}}},requestOrigin});
  assert.equal(patch.status,403,"journal write requires same-origin JSON");
  assert.deepEqual(journalSnapshot(),before);
  const profile=await send("/api/profile",{cookie:first,accountContext:acctA,method:"PUT",body:{profile:profileFixture({minutes:99})},requestOrigin});
  assert.equal(profile.status,403,"profile write requires same-origin JSON");
  assert.deepEqual(tableRows("member_profiles"),profilesBefore);
 }
 const wrongType=await worker.fetch(new Request(new URL("/api/journal",origin),{method:"PATCH",headers:{Cookie:first,Origin:origin,"X-CGA-Journal-Context":ctxA,"X-CGA-Journal-Revision":initial.revision,"Content-Type":"text/plain"},body:JSON.stringify({sessions:{"0-0":{note:"wrong content type"}}})}),env);
 assert.equal(wrongType.status,403,"journal write requires application/json");
 assert.deepEqual(journalSnapshot(),before);
});


const finishedStamp=new Date(0).toISOString();
const feedbackPost=(cookie,body,requestOrigin=origin)=>send("/api/product-feedback",{cookie,method:"POST",body,requestOrigin});
const legacyFeedbackPost=(cookie,body,requestOrigin=origin)=>send("/api/feedback",{cookie,method:"POST",body,requestOrigin});
const connectedImport=(cookie,body,requestOrigin=origin)=>send("/api/connected/import",{cookie,method:"POST",body,requestOrigin});
const rowsOf=table=>{
 if(!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?").get(table))return [];
 return db.prepare("SELECT * FROM "+table).all();
};

test("account B cannot read or change A's product feedback, legacy feedback or connected data",async()=>{
 // A has a completed session at finishedStamp; B gets a different completed session.
 assert.equal(JSON.parse(db.prepare("SELECT data FROM training_logs WHERE user_id=?").get(A.id).data).sessions["0-0"].finished,finishedStamp);
 const otherFinished="1970-01-02T00:00:00.000Z";
 db.prepare("UPDATE training_logs SET data=? WHERE user_id=?").run(JSON.stringify({sessions:{"0-0":{note:"private-B-finished",finished:otherFinished}}}),B.id);
 // Product feedback: invitation and private comment belong to A only.
 const invite=await feedbackPost(first,{action:"invite",sessionKey:"0-0",finishedAt:finishedStamp});
 assert.equal(invite.status,200);
 assert.equal((await invite.json()).show,true);
 const aPrompt=rowsOf("feedback_prompt_state").filter(r=>r.user_id===A.id);
 assert.equal(aPrompt.length,1);
 const crossInvite=await feedbackPost(other,{action:"invite",sessionKey:"0-0",finishedAt:finishedStamp});
 assert.equal(crossInvite.status,403,"B cannot use A's completed session");
 assert.equal(rowsOf("feedback_prompt_state").filter(r=>r.user_id===B.id).length,0);
 const aComment="Synthetic shield A private comment "+randomUUID().replace(/\d/g,"x");
 const comment=await feedbackPost(first,{action:"comment",sessionKey:"0-0",finishedAt:finishedStamp,comment:aComment});
 assert.equal(comment.status,200);
 assert.equal((await comment.json()).recorded,true);
 const aCommentRows=rowsOf("feedback_comments").filter(r=>r.user_id===A.id);
 assert.equal(aCommentRows.length,1);assert.equal(aCommentRows[0].text,aComment);
 const crossComment=await feedbackPost(other,{action:"comment",sessionKey:"0-0",finishedAt:finishedStamp,comment:"cross-account comment"});
 assert.equal(crossComment.status,403);
 assert.equal(rowsOf("feedback_comments").filter(r=>r.user_id===B.id).length,0);
 assert.deepEqual(rowsOf("feedback_comments").filter(r=>r.user_id===A.id),aCommentRows,"B cannot alter A's private comment");
 const bInvite=await feedbackPost(other,{action:"invite",sessionKey:"0-0",finishedAt:otherFinished});
 assert.equal(bInvite.status,200);
 assert.equal(rowsOf("feedback_prompt_state").filter(r=>r.user_id===B.id).length,1,"B writes only its own prompt state");
 assert.deepEqual(rowsOf("feedback_prompt_state").filter(r=>r.user_id===A.id),aPrompt);
 assert.equal((await send("/api/product-feedback",{cookie:other})).status,405,"no product-feedback read route");
 // Legacy feedback: each row belongs to its own account and no read route exists.
 const aOpinion="private-A-opinion-"+randomUUID();
 const aLegacy=await legacyFeedbackPost(first,{answers:{feel:"Smooth"},opinion:aOpinion});
 assert.equal(aLegacy.status,200);
 const aRows=rowsOf("feedback").filter(r=>r.user_id===A.id);
 assert.equal(aRows.length,1);assert.ok(aRows[0].opinion.includes(aOpinion));
 const bLegacy=await legacyFeedbackPost(other,{answers:{},opinion:"private-B-opinion-"+randomUUID()});
 assert.equal(bLegacy.status,200);
 assert.deepEqual(rowsOf("feedback").filter(r=>r.user_id===A.id),aRows,"A's legacy feedback row unchanged");
 const allFeedback=rowsOf("feedback");
 assert.equal(allFeedback.filter(r=>r.user_id===B.id).length,1);
 assert.ok(!JSON.stringify(allFeedback.filter(r=>r.user_id===B.id)).includes(aOpinion));
 const legacyBefore=allFeedback.length;
 const crossLegacy=await legacyFeedbackPost(other,{answers:{},opinion:"cross-origin"},"https://evil.invalid");
 assert.equal(crossLegacy.status,403);
 assert.equal(rowsOf("feedback").length,legacyBefore);
 assert.equal((await send("/api/feedback",{cookie:other})).status,405,"no legacy feedback read route");
 // Connected equipment: quick log and flags are scoped per account.
 const today=new Date().toISOString().slice(0,10);
 const externalId="shieldA-"+randomUUID().replace(/-/g,"").slice(0,20);
 const quick=await connectedImport(first,{source:"echelon",externalId,activity:"ride",date:today,minutes:42,calories:321});
 assert.equal(quick.status,200);
 assert.equal((await quick.json()).status,"imported");
 const aWorkouts=rowsOf("external_workouts").filter(r=>r.user_id===A.id);
 assert.equal(aWorkouts.length,1);
 const aConnected=await send("/api/connected",{cookie:first});
 assert.equal(aConnected.status,200);
 const aConnectedData=await aConnected.json();
 assert.ok(aConnectedData.recent.some(r=>r.duration_s===2520&&r.calories===321),"A sees own quick log");
 const bConnected=await send("/api/connected",{cookie:other});
 assert.equal(bConnected.status,200);
 const bConnectedData=await bConnected.json();
 assert.ok(!bConnectedData.recent.some(r=>r.duration_s===2520),"B sees no A quick log");
 assert.ok(!JSON.stringify(bConnectedData).includes(externalId),"B response contains no A external id");
 const bImportSameId=await connectedImport(other,{source:"echelon",externalId,activity:"ride",date:today,minutes:15,calories:111});
 assert.equal(bImportSameId.status,200);
 assert.deepEqual(rowsOf("external_workouts").filter(r=>r.user_id===A.id),aWorkouts,"B's import cannot change A's workout row");
 const crossImport=await connectedImport(other,{source:"echelon",externalId:"shieldB-"+randomUUID().replace(/-/g,"").slice(0,20),activity:"walk",date:today,minutes:11},"https://evil.invalid");
 assert.equal(crossImport.status,403);
 // Equipment flags are per account.
 const flagA=await send("/connected",{cookie:first,method:"POST",form:{action:"flag",source:"echelon",enabled:"1"}});
 assert.equal(flagA.status,303);
 const flagB=await send("/connected",{cookie:other,method:"POST",form:{action:"flag",source:"peloton",enabled:"1"}});
 assert.equal(flagB.status,303);
 const flags=rowsOf("connected_sources");
 assert.ok(flags.some(r=>r.user_id===A.id&&r.source==="echelon"&&r.enabled===1));
 assert.ok(!flags.some(r=>r.user_id===A.id&&r.source==="peloton"));
 assert.ok(flags.some(r=>r.user_id===B.id&&r.source==="peloton"&&r.enabled===1));
 assert.ok(!flags.some(r=>r.user_id===B.id&&r.source==="echelon"));
});

test("worker logs contain no secrets, PINs, cookies, journal notes or feedback text",async()=>{
 const messages=[];
 const methods=["log","info","warn","error"];
 const originals=Object.fromEntries(methods.map(m=>[m,console[m]]));
 for(const m of methods)console[m]=(...args)=>{messages.push(args.map(a=>{try{return typeof a==="string"?a:JSON.stringify(a);}catch{return String(a);}}).join(" "));};
 try{
  const ctxA=await contextFor(first,"rpe"),ctxB=await contextFor(other,"rpe"),acctA=await accountContextFor(first,"rpe");
  await send("/",{cookie:first});
  await send("/api/journal",{cookie:first,context:ctxA});
  await send("/api/journal",{cookie:other,context:ctxA});
  await send("/api/profile",{cookie:other,accountContext:acctA});
  await send("/api/connected",{cookie:first});
  await send("/api/connected/import",{cookie:other,method:"POST",body:{source:"echelon",externalId:"log-test",activity:"ride",date:"invalid",minutes:10}});
  await send("/api/product-feedback",{cookie:first,method:"POST",body:{action:"comment",sessionKey:"0-0",finishedAt:finishedStamp,comment:"log-redaction-probe"}});
  await send("/api/journal",{cookie:other,context:ctxB});
  await send("/signin",{method:"POST",form:{pin:"000000"}});
  await new Promise(resolve=>setTimeout(resolve,20));
 }finally{for(const m of methods)console[m]=originals[m];}
 const text=messages.join("\n");
 const noteA=JSON.parse(db.prepare("SELECT data FROM training_logs WHERE user_id=?").get(A.id).data).sessions["0-0"].note;
 for(const sensitive of [env.APP_PIN,env.SESSION_SECRET,A.pin,B.pin,first,other,noteA,"private-B-finished","Synthetic shield A private comment"]){
  assert.ok(!text.includes(String(sensitive)),"logs leaked a sensitive value");
 }
});

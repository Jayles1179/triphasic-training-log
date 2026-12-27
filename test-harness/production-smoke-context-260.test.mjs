// In-process synthetic verification of the exact dedicated smoke request
// builders. No request is sent to production: Worker.fetch receives each
// Request directly, with a throwaway PIN/session and an in-memory database.
import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFile} from "node:fs/promises";
import {productionSmokeContexts,smokeFinderFields,smokeJournalRevision} from "./production-smoke-context-contract.mjs";

test("dedicated smoke proves its rendered scope, preserves route denials and uses an exact invalid-write revision",async()=>{
  const source=new URL("../production-source/",import.meta.url);
  const bundle=await readFile(new URL("dist/server/index.js",source),"utf8");
  const {default:worker}=await import("data:text/javascript;base64,"+Buffer.from(bundle).toString("base64"));
  const db=new DatabaseSync(":memory:");
  db.exec(await readFile(new URL("drizzle/0000_training_logs.sql",source),"utf8"));
  db.exec("PRAGMA foreign_keys=ON");
  const DB={prepare(query){const st=db.prepare(query);const wrap=args=>({first:async()=>st.get(...args),all:async()=>({results:st.all(...args)}),run:async()=>st.run(...args)});return {...wrap([]),bind:(...args)=>wrap(args)};},
    async batch(statements){db.exec("BEGIN");try{for(const statement of statements)await statement.run();db.exec("COMMIT");}catch(e){db.exec("ROLLBACK");throw e;}}};
  const env={DB,APP_PIN:"local-owner-only",CGA_TEST_PIN:"local-dedicated-smoke",SESSION_SECRET:"local-isolated-smoke-secret"};
  const origin="https://app.example";
  const send=(path,init={})=>worker.fetch(new Request(origin+path,{redirect:"manual",...init}),env);
  const json=(path,method,headers,body,extra={})=>send(path,{method,headers:{...headers,Origin:origin,"Content-Type":"application/json",...extra},body:JSON.stringify(body)});
  try{
    assert.equal((await send("/api/occupational-readiness")).status,401);
    const login=await send("/signin",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({pin:"local-dedicated-smoke"})});
    assert.equal(login.status,303);
    const cookie=login.headers.get("set-cookie")?.split(";")[0];
    const rawHeaders={Cookie:cookie};
    const shell=await send("/",{headers:rawHeaders});assert.equal(shell.status,200);
    const shellHTML=await shell.text(),scope=productionSmokeContexts(shellHTML,cookie);
    const {accountHeaders,journalHeaders}=scope;
    assert.throws(()=>productionSmokeContexts(shellHTML.replace('name="journal-account" content="cga-production-test"','name="journal-account" content="wrong-account"'),cookie),/Wrong smoke account/);
    assert.throws(()=>productionSmokeContexts(shellHTML.replace('name="program-id" content="rpe"','name="program-id" content="other"'),cookie),/Wrong smoke program/);
    assert.throws(()=>productionSmokeContexts(shellHTML.replace(/<meta name="journal-context"[^>]*>/,""),cookie),/rendered smoke journal context/);
    assert.throws(()=>productionSmokeContexts(shellHTML.replace(/<meta name="account-context"[^>]*>/,m=>m+m),cookie),/rendered smoke account context/);
    for(const path of ["/api/profile","/api/occupational-readiness","/api/trainer","/api/journal"])
      assert.equal((await send(path,{headers:rawHeaders})).status,409,path+" raw context must fail");
    const finder=await send("/programs/find",{headers:rawHeaders});assert.equal(finder.status,200);
    const finderHTML=await finder.text(),fields={units:"imperial",birthYear:"2003",heightFt:"6",heightIn:"1",weightLb:"200",pathway:"sport",sport:"football",goals:"sport",experience:"intermediate",jobTier:"1",equipment:"full_gym",daysPerWeek:"3",minutes:"60"};
    const form=smokeFinderFields(finderHTML,fields,accountHeaders);
    assert.equal(form.get("sport"),"football");
    assert.throws(()=>smokeFinderFields(finderHTML.replace(/name="accountContext" value="[^"]*"/,'name="accountContext" value=""'),fields,accountHeaders),/rendered finder context/);
    assert.throws(()=>smokeFinderFields(finderHTML,fields,journalHeaders),/Finder account context differs/);
    assert.equal((await send("/programs/profile-match",{method:"POST",headers:{...rawHeaders,Origin:origin,"Content-Type":"application/x-www-form-urlencoded"},body:form})).status,200);
    const profile={units:"imperial",birthYear:1985,heightCm:180.3,weightKg:81.6,experience:"intermediate",goals:["strength","health"],jobTier:2,daysPerWeek:3,equipment:"full_gym"};
    assert.equal((await json("/api/profile","PUT",accountHeaders,{profile:{...profile,goals:[]}})).status,400);
    assert.equal((await json("/api/profile","PUT",accountHeaders,{profile},{Referer:origin+"/control/preview/rpe"})).status,403);
    assert.equal((await json("/api/profile","PUT",accountHeaders,{profile})).status,200);
    assert.deepEqual((await (await send("/api/profile",{headers:accountHeaders})).json()).profile,profile);
    const readiness={date:new Date().toISOString().slice(0,10),jobTier:3,shift:"hard",stress:3,soreness:3,acutePain:false,painAreas:[],feelingSick:false,sleepHours:6};
    assert.equal((await json("/api/occupational-readiness","POST",accountHeaders,{...readiness,userId:"jason"})).status,400);
    assert.equal((await json("/api/occupational-readiness","POST",accountHeaders,readiness,{Origin:"https://invalid.example"})).status,403);
    assert.equal((await json("/api/occupational-readiness","POST",accountHeaders,readiness)).status,200);
    assert.equal((await send("/api/occupational-readiness",{headers:accountHeaders})).status,200);
    const trainer={id:crypto.randomUUID(),program:"rpe",sessionKey:"8-0",fit:"pivot",barrier:"time",focus:"trunk",goal:"time",minutes:15,exerciseKey:"",exercise:"",change:"Synthetic smoke",direction:"Review a shorter training option"};
    assert.equal((await json("/api/trainer","POST",journalHeaders,{...trainer,userId:"jason"})).status,400);
    assert.equal((await json("/api/trainer","POST",journalHeaders,trainer)).status,200);
    assert.equal((await send("/api/trainer",{headers:journalHeaders})).status,200);
    const before=await send("/api/journal",{headers:journalHeaders}),revision=smokeJournalRevision(before),old=await before.json();
    assert.throws(()=>smokeJournalRevision(new Response(null,{status:200})),/Missing server-issued/);
    const invalid={sessions:{"0-0":{preFlight:{readiness_score:6,zone:"Go",tags:[],skipped:false,timestamp:new Date().toISOString()}}}};
    assert.equal((await json("/api/journal","PATCH",{...journalHeaders,"X-CGA-Journal-Revision":revision},invalid)).status,400);
    assert.deepEqual(await (await send("/api/journal",{headers:journalHeaders})).json(),old,"invalid smoke payload must not mutate the journal");
  }finally{db.close();}
});

test("F6 production smoke binds signed-in page context on finder intake, trainer, profile and journal",async()=>{
  const source=await readFile(new URL("../production-readiness-smoke.mjs",import.meta.url),"utf8");
  assert.match(source,/import \{productionSmokeContexts, smokeFinderFields, smokeJournalRevision\} from '\.\/test-harness\/production-smoke-context-contract\.mjs';/);
  assert.match(source,/const \{accountHeaders,journalHeaders\}=productionSmokeContexts\(shellHTML,cookie\);/);
  // Finder intake sends the rendered accountContext and never a bare field payload.
  assert.match(source,/request\(origin\+'\/programs\/profile-match',\{method:'POST',headers:\{\.\.\.headers,Origin:origin,'Content-Type':'application\/x-www-form-urlencoded'\},body:smokeFinderFields\(finderText,fields,accountHeaders\)\}\)/);
  assert.doesNotMatch(source,/body:new URLSearchParams\(fields\)/);
  assert.doesNotMatch(source,/request\(origin\+'\/programs\/profile-match',\{[^}]*headers:\{\.\.\.accountHeaders/);
  // The reset check is behavioral: a pending reset survives reload and syncs
  // with context/revision instead of a brittle journal source-text match.
  assert.match(source,/import \{checkPendingResetPersistence\} from '\.\/test-harness\/pending-reset-smoke-fixture\.mjs';/);
  assert.match(source,/await checkPendingResetPersistence\(shellHTML, fixtureOrigin\);/);
  assert.doesNotMatch(source,/legacyImported, pendingJournalResets/);
  // Trainer reads and writes use the journal proof.
  assert.match(source,/const trainerPost = input => request\(trainer,\{method:'POST',\s*headers:\{\.\.\.journalHeaders,Origin:origin,'Content-Type':'application\/json'\},body:JSON\.stringify\(input\)\}\);/);
  assert.match(source,/const record = await request\(trainer,\{headers:journalHeaders\}\);/);
  assert.match(source,/const afterQuickRecord=await \(await request\(trainer,\{headers:journalHeaders\}\)\)\.json\(\);/);
  // About You writes and reads use the account proof.
  assert.match(source,/const jsonHeaders=\{\.\.\.accountHeaders,Origin:origin,'Content-Type':'application\/json'\};/);
  assert.match(source,/const aboutRead=await \(await request\(origin\+'\/api\/profile',\{headers:accountHeaders\}\)\)\.json\(\);/);
  // Journal read and the revision-bound invalid write use the journal proof and revision.
  assert.match(source,/const syncRead=await request\(origin\+'\/api\/journal',\{headers:journalHeaders\}\);/);
  assert.match(source,/request\(origin\+'\/api\/journal',\{method:'PATCH',headers:\{\.\.\.journalHeaders,Origin:origin,'Content-Type':'application\/json','X-CGA-Journal-Revision':revision\}/);
  // No target route may fall back to the bare signed-in cookie headers.
  for(const target of ["/api/journal","/api/trainer","/api/profile"])
    assert.doesNotMatch(source,new RegExp("request\\((?:origin\\+'"+target.replaceAll("/","\\/")+"'|trainer),\\{headers\\}\\)"));
  assert.doesNotMatch(source,/request\(endpoint,\{headers\}\)/);
  assert.doesNotMatch(source,/const post=\(body,source=origin\)=>request\(endpoint,\{method:'POST',headers:\{\.\.\.headers,/);
});

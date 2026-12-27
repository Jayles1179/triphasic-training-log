import {httpFixture} from "./member-context-fixture.mjs";
import { openDetailedPreflight } from "./preflight-test-helpers.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {Readable} from "node:stream";
import {DatabaseSync} from "node:sqlite";
import {readFile} from "node:fs/promises";
import {JSDOM,VirtualConsole} from "jsdom";

test("built Worker: every daily check-in is scored with Readiness Rubric v2, saved privately, and applied without overriding the template level (tasks 35-36)",async()=>{
 const source=new URL("../production-source/",import.meta.url);
 const bundle=await readFile(new URL("dist/server/index.js",source),"utf8");
 const {default:worker}=await import("data:text/javascript;base64,"+Buffer.from(bundle).toString("base64"));
 const db=new DatabaseSync(":memory:");
 db.exec(await readFile(new URL("drizzle/0000_training_logs.sql",source),"utf8"));
 db.exec("PRAGMA foreign_keys=ON");
 const DB={prepare(query){const statement=db.prepare(query);const wrap=args=>({first:async()=>statement.get(...args),all:async()=>({results:statement.all(...args)}),run:async()=>statement.run(...args)});return {...wrap([]),bind:(...args)=>wrap(args)};},async batch(statements){db.exec("BEGIN");try{for(const statement of statements)await statement.run();db.exec("COMMIT");}catch(e){db.exec("ROLLBACK");throw e;}}};
 const env={DB,APP_PIN:"test-jason",MEGAN_PIN:"test-megan",RPE_PIN:"test-rpe",SESSION_SECRET:"readiness-isolated-test"};
 let origin,dom;
 const server=createServer(async(req,res)=>{
   try{const request=new Request(new URL(req.url,origin),{method:req.method,headers:new Headers(req.headers),...(req.method==="GET"||req.method==="HEAD"?{}:{body:Readable.toWeb(req),duplex:"half"})});
     const reply=await worker.fetch(request,env);res.writeHead(reply.status,Object.fromEntries(reply.headers));res.end(Buffer.from(await reply.arrayBuffer()));
   }catch(e){res.writeHead(500);res.end(String(e));}
 });
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 origin="http://127.0.0.1:"+server.address().port;
 const endpoint=origin+"/api/occupational-readiness";
 const signin=async(pin)=>{
   const result=await fetch(origin+"/signin",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({pin}),redirect:"manual"});
   assert.equal(result.status,303);
   return result.headers.get("set-cookie").split(";")[0];
 };
 const until=async(fn)=>{for(let n=0;n<300;n++){const value=fn();if(value)return value;await new Promise(r=>setTimeout(r,25));}throw Error("UI condition not reached");};
 try{
   assert.equal((await fetch(endpoint)).status,401);
   const cookie=await signin("test-rpe");
   const other=await signin("test-jason");
   const vc=new VirtualConsole();
   dom=new JSDOM(await (await fetch(origin+"/",{headers:{Cookie:cookie}})).text(),{url:origin+"/",resources:"usable",runScripts:"dangerously",pretendToBeVisual:true,virtualConsole:vc,beforeParse(w){
     w.structuredClone=structuredClone;w.CSS=w.CSS||{};w.CSS.escape=w.CSS.escape||(x=>String(x).replace(/[^a-zA-Z0-9_-]/g,c=>"\\"+c));
     w.Element.prototype.scrollIntoView=()=>{};
     w.fetch=(input,init={})=>{const headers=new Headers(init.headers||{});headers.set("Cookie",cookie);headers.set("Origin",origin);return fetch(new URL(typeof input==="string"?input:input.url,origin),{...init,headers});};
   }});
   const w=dom.window,d=w.document;
   await until(()=>openDetailedPreflight(d)&&d.querySelector("[data-cga-job]")&&d.querySelector("#journal-status")?.textContent==="Log synced");
   const click=selector=>{const el=d.querySelector(selector);assert.ok(el,selector);el.click();};
   assert.equal(d.querySelector("#occupational-checkin"),null,"the separate optional form is folded into the check-in");
   // Heavy physical job, a hard day, low energy, sore, 5½–7 h sleep: the
   // template's own level is MID (score 14) and stays MID (program
   // structure first); Rubric v2 says 48/100, Tier 3 → RPE capped at 7 and
   // extra work trimmed, the main lift keeps every set.
   click('[data-cga-job="3"]');
   await until(()=>d.querySelector(".cga-job-line"));
   for(const [field,value] of [["workday",8],["energy",4],["soreness",4]])click('[data-rpe-checkin="'+field+'"][data-value="'+value+'"]');
   click('[data-cga-sleep="6.5"]');
   await until(()=>/Readiness score 48\/100 · Tier 3/.test(d.querySelector(".cga-level")?.textContent??""));
   const level=d.querySelector(".cga-level").textContent;
   assert.match(level,/Today's level: MID/);assert.match(level,/RPE capped at 7, extra work trimmed; your main lift keeps every set/);
   click("[data-rpe-deploy]");
   await until(()=>d.querySelector(".rpe-band-banner")?.textContent.includes("MID band"));
   assert.match(d.querySelector(".rpe-band-banner").textContent,/Readiness score 48\/100 \(Tier 3\): RPE capped at 7/);
   let log, status, saved;
   for(let n=0;n<40;n++){
     const response=await httpFixture(origin).journal(cookie);
     status=response.status;log=await response.json();
     saved=Object.values(log.sessions??{}).find(r=>r.band==="mid"&&r.computedBand==="mid"&&r.readinessScore?.tier===3&&typeof r.occupationalCheckin==="string");
     if(saved)break;
     await new Promise(r=>setTimeout(r,200));
   }
   assert.ok(saved,"Journal verification failed: HTTP "+status+"; UI "+d.querySelector("#journal-status")?.textContent);
   assert.deepEqual({version:saved.readinessScore.version,total:saved.readinessScore.total,limited:saved.readinessScore.limited,jobTier:saved.readinessScore.jobTier},{version:"readiness-v2",total:48,limited:false,jobTier:3});
   assert.equal(saved.occupationalTier,undefined,"strength templates keep their own level: no band limit stamped");
   const checkins=await (await httpFixture(origin).authorized(cookie,"/api/occupational-readiness",{},"account")).json();
   assert.equal(checkins.checkins.length,1);
   assert.equal(checkins.checkins[0].tier,3);assert.equal(Math.round(checkins.checkins[0].total),48);assert.equal(checkins.checkins[0].hold,false);
   assert.equal((await (await httpFixture(origin).authorized(other,"/api/occupational-readiness",{},"account")).json()).checkins.length,0);
 }finally{dom?.window.close();await new Promise(resolve=>server.close(resolve));db.close();}
});

import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {Readable} from "node:stream";
import {DatabaseSync} from "node:sqlite";
import {readFile} from "node:fs/promises";
import {JSDOM,VirtualConsole} from "jsdom";

test("built Worker: occupational check-in saves privately, offers rest for pain and only downgrades readiness-based prescriptions",async()=>{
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
   await until(()=>d.querySelector("[data-occ-save]")&&d.querySelector("#journal-status")?.textContent==="Log synced");
   const click=selector=>{const el=d.querySelector(selector);assert.ok(el,selector);el.click();};
   const input=(key,value)=>{const el=d.querySelector('[data-occ-input="'+key+'"]');assert.ok(el,key);el.value=value;el.dispatchEvent(new w.Event("input",{bubbles:true}));};
   for(const [field,value] of [["workday",1],["energy",10],["soreness",1]])click('[data-rpe-checkin="'+field+'"][data-value="'+value+'"]');
   const checkin={jobTier:"3",shift:"hard",stress:"3",soreness:"2",sleepHours:"7",acutePain:"yes",painArea:"knee",feelingSick:"no"};
   Object.entries(checkin).forEach(([key,value])=>input(key,value));
   click("[data-occ-save]");
   await until(()=>d.querySelector("#occupational-checkin")?.textContent.includes("Rest or reschedule"));
   assert.equal(d.querySelector("[data-rpe-deploy]").disabled,true);
   input("acutePain","no");click("[data-occ-save]");
   await until(()=>d.querySelector("#occupational-checkin")?.textContent.includes("Maximum band: LOW")&&!d.querySelector("[data-rpe-deploy]").disabled);
   click("[data-rpe-deploy]");
   await until(()=>d.querySelector(".rpe-band-banner")?.textContent.includes("LOW band"));
   assert.equal(d.querySelector('[data-rpe-band="high"]'),null);
   assert.equal(d.querySelector('[data-rpe-band="mid"]'),null);
   let log, status;
   for(let n=0;n<40;n++){
     const response=await fetch(origin+"/api/journal",{headers:{Cookie:cookie}});
     status=response.status;log=await response.json();
     if(Object.values(log.sessions??{}).some(r=>r.band==="low"&&r.computedBand==="high"&&r.occupationalTier===3))break;
     await new Promise(r=>setTimeout(r,200));
   }
   assert.ok(Object.values(log?.sessions??{}).some(r=>r.band==="low"&&r.computedBand==="high"&&r.occupationalTier===3),"Journal verification failed: HTTP "+status+"; UI "+d.querySelector("#journal-status")?.textContent);
   const checkins=await (await fetch(endpoint,{headers:{Cookie:cookie}})).json();
   assert.equal(checkins.checkins.length,2);
   assert.equal((await (await fetch(endpoint,{headers:{Cookie:other}})).json()).checkins.length,0);
 }finally{dom?.window.close();await new Promise(resolve=>server.close(resolve));db.close();}
});

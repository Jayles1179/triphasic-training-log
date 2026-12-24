import {test} from "node:test";
import assert from "node:assert/strict";
import {readFile,writeFile,mkdtemp,rm} from "node:fs/promises";
import {createServer} from "node:http";
import {Readable} from "node:stream";
import {DatabaseSync} from "node:sqlite";
import {execFileSync,spawnSync} from "node:child_process";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {JSDOM,VirtualConsole} from "jsdom";
const root=new URL("../production-source/",import.meta.url);
const schema=await readFile(new URL("drizzle/0000_training_logs.sql",root),"utf8");
const workerSource=await readFile(new URL("dist/server/index.js",root),"utf8");
const importWorker=async source=>(await import("data:text/javascript;base64,"+Buffer.from(source).toString("base64"))).default;
const CLOSED=await importWorker(workerSource);
assert.equal(workerSource.split("const PRIME_RELEASE_ENABLED = false;").length,2);
const syntheticSource=workerSource.replace("const PRIME_RELEASE_ENABLED = false;","const PRIME_RELEASE_ENABLED = true;");
const SIM=await importWorker(syntheticSource); // Memory only. Production source remains closed.
const patterns=["squat","hinge","lunge","push","pull","carry","rotation","gait","balance","landing","deceleration","agility"];
function exercise(key,roles,regions,alt){
  const slug=key.toLowerCase().replace(/[^a-z0-9]+/g,"-"),sha="a".repeat(64),instructionSha="b".repeat(64);
  const review=digest=>({status:"PASS",independent:true,exactKey:key,sha256:digest,reviewId:"TEST ONLY synthetic review"});
  return {key,asset:{path:"/cga-photo-"+slug+".webp",sha256:sha,faceless:true,review:review(sha)},
    instructions:{how:"Fixture instruction",cues:"Fixture cue",safety:"Fixture safety",why:"Fixture reason",sha256:instructionSha,review:review(instructionSha)},
    roles:Array.isArray(roles)?roles:[roles],regions,patterns,blocks:["general"],equipment:["none"],impact:"none",
    fatigueCost:"low",loaded:false,difficulty:1,conditioningBurst:false,supportedBalance:true,alternativeKey:alt};
}
const catalog=[];
for(const [name,roles,regions] of [["Raise","raise",["upper","lower"]],["Mobility","mobility",["upper","lower"]],["Core",["core","balance"],["trunk","lower"]],["Activate","activation",["upper","lower"]],["Rehearse","rehearse",["upper","lower"]]]){
  catalog.push(exercise("Fixture "+name+" A",roles,regions,"Fixture "+name+" B"),exercise("Fixture "+name+" B",roles,regions,"Fixture "+name+" A"));
}
const fixtureCatalogScript="const CGAPrimeCatalog = Object.freeze({releaseReady:true,approved:"+JSON.stringify(catalog)+"});";
function setup(){
 const db=new DatabaseSync(":memory:");db.exec(schema);
 const env={DB:{prepare(sql){const q=db.prepare(sql);const wrap=values=>({first:async()=>q.get(...values),run:async()=>q.run(...values),all:async()=>({results:q.all(...values)})});return {bind:(...values)=>wrap(values),...wrap([])};}},
 APP_PIN:"prime-owner-test-pin",MEGAN_PIN:"prime-megan-test-pin",RPE_PIN:"prime-rpe-test-pin",SESSION_SECRET:"prime-test-secret"};
 return {db,env};
}
const origin="https://app.cgaathletics.fit";
async function req(worker,env,path,{cookie="",method="GET",body,form}={}){
 const headers=new Headers();if(cookie)headers.set("Cookie",cookie);
 if(body!==undefined){headers.set("Content-Type","application/json");headers.set("Origin",origin);}
 if(form){headers.set("Content-Type","application/x-www-form-urlencoded");headers.set("Origin",origin);}
 return worker.fetch(new Request(origin+path,{headers,method,body:form?new URLSearchParams(form):body===undefined?undefined:JSON.stringify(body)}),env);
}
const cookie=r=>(r.headers.get("set-cookie")??"").split(";")[0];
async function member(worker,fixture,program,name){
 const owner=cookie(await req(worker,fixture.env,"/signin",{method:"POST",form:{pin:"prime-owner-test-pin"}}));
 const created=await req(worker,fixture.env,"/members",{method:"POST",cookie:owner,form:{action:"create",program,name}});
 const createdText=await created.text();const pin=createdText.match(/<strong>(\d{6})<\/strong>/)?.[1];assert.ok(pin,"synthetic member created "+created.status+" "+createdText.match(/class="notice"[^>]*>([^<]*)/)?.[1]);
 const session=cookie(await req(worker,fixture.env,"/signin",{method:"POST",form:{pin}}));
 const screened=await req(worker,fixture.env,"/api/screening",{method:"POST",cookie:session,body:{birthYear:1990,underage:false,attested:true,answers:Array(7).fill(false)}});
 assert.equal(screened.status,200);return {session,owner,pin,id:fixture.db.prepare("SELECT user_id FROM accounts WHERE display_name=?").get(name).user_id};
}
const terminal={type:"FLOW",selectedMinutes:5,intensity:"Low",workSeconds:10,recoverySeconds:5,elapsedSeconds:15,status:"early",readinessBand:"mid"};
test("normal release closed: no PRIME shell download, forged terminal refused, existing journal unchanged",async()=>{
 const f=setup(),m=await member(CLOSED,f,"cobalt","Closed Fixture");
 const html=await(await req(CLOSED,f.env,"/",{cookie:m.session})).text();
 assert.doesNotMatch(html,/prime-(?:planner|session|catalog)\.js|prime\.css|__PRIME_ASSETS__/);
 const refused=await req(CLOSED,f.env,"/api/journal",{method:"PATCH",cookie:m.session,body:{primers:{"0-0":terminal}}});
 assert.equal(refused.status,403);
 const old=await req(CLOSED,f.env,"/api/journal",{method:"PATCH",cookie:m.session,body:{sessions:{"0-0":{sets:{},note:"existing"}}}});
 assert.equal(old.status,200);assert.equal((await old.json()).sessions["0-0"].note,"existing");
 assert.equal((await(await req(CLOSED,f.env,"/api/journal",{cookie:m.session})).json()).primers,undefined);
 f.db.close();
});
test("synthetic-only server terminal: atomic first wins, old client reset/merge, auth/cross-account/program and active holds",async()=>{
 const f=setup(),a=await member(SIM,f,"cobalt","Prime A"),b=await member(SIM,f,"cobalt","Prime B");
 const patch=(m,body)=>req(SIM,f.env,"/api/journal",{method:"PATCH",cookie:m.session,body});
 const get=m=>req(SIM,f.env,"/api/journal",{cookie:m.session}).then(r=>r.json());
 const invalid=[{...terminal,elapsedSeconds:600},{...terminal,readinessBand:"unknown",intensity:"Hard"},
  {...terminal,status:"complete"},{...terminal,rawData:"forbidden"},null];
 for(const record of invalid)assert.equal((await patch(a,{primers:{"0-0":record}})).status,400);
 assert.equal((await patch(a,{primers:{"0-4":terminal}})).status,400);
 const changed={...terminal,elapsedSeconds:16,recoverySeconds:6};
 const first=await patch(a,{primers:{"0-0":terminal}});assert.equal(first.status,200);assert.deepEqual((await first.json()).primers["0-0"],terminal);
 const duplicate=await patch(a,{primers:{"0-0":changed}});assert.equal(duplicate.status,200);assert.deepEqual((await duplicate.json()).primers["0-0"],terminal);
 assert.equal((await patch(a,{primers:{"0-0":null}})).status,400);
 assert.equal((await patch(a,{sessions:{"0-0":{sets:{},note:"existing"}}})).status,200);
 assert.equal((await patch(a,{sessions:{"0-0":null}})).status,200);
 assert.deepEqual((await get(a)).primers["0-0"],terminal);assert.equal((await get(b)).primers,undefined);
 assert.equal((await req(SIM,f.env,"/api/journal",{method:"PATCH",body:{primers:{"0-0":terminal}}})).status,401);
 // Simultaneous incoming active workout receives its ordinary patch but no primer.
 assert.equal((await patch(a,{sessions:{"0-1":{sets:{},workoutStartedAt:Date.now()}},primers:{"0-1":terminal}})).status,200);
 const after=await get(a);assert.equal(after.primers["0-1"],undefined);assert.ok(after.sessions["0-1"].workoutStartedAt);
 // An unfinished paused/running workout in another slot blocks a new primer.
 assert.equal((await patch(a,{primers:{"0-2":terminal}})).status,200);assert.equal((await get(a)).primers["0-2"],undefined);
 assert.equal((await patch(a,{sessions:{"0-1":null}})).status,200);
 // Race of two exact slot terminal PATCHes preserves the first SQLite result.
 const race=await Promise.all([patch(b,{primers:{"0-0":terminal}}),patch(b,{primers:{"0-0":changed}})]);
 assert.ok(race.every(r=>r.status===200));const winner=(await get(b)).primers["0-0"];
 assert.ok(JSON.stringify(winner)===JSON.stringify(terminal)||JSON.stringify(winner)===JSON.stringify(changed));
 assert.deepEqual((await (await patch(b,{primers:{"0-0":{...terminal,workSeconds:11,recoverySeconds:4}}})).json()).primers["0-0"],winner);
 const grant=await req(SIM,f.env,"/members",{method:"POST",cookie:a.owner,form:{action:"grant",user_id:a.id,program:"alloy"}});
 assert.ok(grant.status===200||grant.status===302);
 a.session=cookie(await req(SIM,f.env,"/signin",{method:"POST",form:{pin:a.pin}}));
 const select=await req(SIM,f.env,"/programs?p=alloy",{cookie:a.session});
 const programCookie=cookie(select);assert.ok(programCookie);
 const alternate={session:a.session+"; "+programCookie};
 assert.equal((await get(alternate)).primers,undefined);
 assert.equal((await patch(alternate,{primers:{"0-0":changed}})).status,200);
 assert.deepEqual((await get(alternate)).primers["0-0"],changed);
 f.db.close();
});
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function until(fn,timeout=8000){const end=Date.now()+timeout;while(Date.now()<end){if(fn())return true;await sleep(25);}return false;}
async function startServer(f,worker){
 const server=createServer(async(incoming,outgoing)=>{
  try{
   const base="http://127.0.0.1:"+server.address().port;
   const url=new URL(incoming.url,base);
   // Test-only approved synthetic catalog served by this disposable local
   // HTTP server. Production worker assets and source remain untouched.
   if(url.pathname==="/prime-catalog.js"){outgoing.writeHead(200,{"Content-Type":"text/javascript"});outgoing.end(fixtureCatalogScript);return;}
   // Same bounded decoded-media handling as the existing disposable preview.
   if(/^\/cga-photoreal-[a-z0-9-]+\.webp$/.test(url.pathname)){
     const actual=await readFile(new URL("media"+url.pathname,root));
     outgoing.writeHead(200,{"Content-Type":"image/webp"});outgoing.end(actual);return;
   }
   const method=incoming.method;
   const response=await worker.fetch(new Request(url,{method,headers:new Headers(incoming.headers),
     body:method==="GET"||method==="HEAD"?undefined:Readable.toWeb(incoming),duplex:"half"}),f.env);
   outgoing.writeHead(response.status,Object.fromEntries(response.headers));
   outgoing.end(Buffer.from(await response.arrayBuffer()));
  }catch(error){outgoing.writeHead(500);outgoing.end(String(error));}
 });
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 return {server,base:"http://127.0.0.1:"+server.address().port};
}
async function browserApp(base,session,width,height){
 const html=await(await fetch(base+"/",{headers:{Cookie:session}})).text();
 const consoleErrors=[];
 const virtualConsole=new VirtualConsole();virtualConsole.on("jsdomError",err=>{
   if(!/Not implemented: Window/.test(err.message))consoleErrors.push(err.message);
 });
 const dom=new JSDOM(html,{url:base+"/",resources:"usable",runScripts:"dangerously",pretendToBeVisual:true,virtualConsole,
   beforeParse(window){
    window.structuredClone=globalThis.structuredClone;
    window.CSS=window.CSS||{};window.CSS.escape=window.CSS.escape|| (value=>String(value).replace(/[^a-zA-Z0-9_-]/g,c=>"\\"+c));
    window.scrollTo=()=>{};window.Element.prototype.scrollIntoView=()=>{};
    Object.defineProperty(window,"innerWidth",{value:width});Object.defineProperty(window,"innerHeight",{value:height});
    window.__fixtureClock=Date.now();window.Date.now=()=>window.__fixtureClock;
    if(!window.HTMLDialogElement.prototype.showModal)window.HTMLDialogElement.prototype.showModal=function(){this.open=true;};
    if(!window.HTMLDialogElement.prototype.close)window.HTMLDialogElement.prototype.close=function(){if(this.open){this.open=false;this.dispatchEvent(new window.Event("close"));}};
    window.fetch=async(input,init={})=>{
     const headers=new Headers(init.headers||{});headers.set("Cookie",session);headers.set("Origin",base);
     return fetch(new URL(typeof input==="string"?input:input.url,base+"/"),{...init,headers});
    };
   }});
 const synced=await until(()=>dom.window.document.querySelector("#journal-status")?.textContent==="Log synced"&&
   dom.window.document.querySelector("[data-cga-prime-open]"));
 if(!synced){
   let context;
   try{context=dom.window.eval("JSON.stringify({ready:journalReady,screened:cgaPrimeScreened(),enabled:cgaPrimeEnabled(),status:sessionStatus(currentRecord()),landing:landingSlot(),week:state.week,day:state.day,tab:activeTab(),conflict:cgaPrimeTimerConflict(),hard:cgaPrimeHardHold(),meta:document.querySelector('meta[name=program-id]')?.content,prime:typeof CGAPrimeSession,host:cgaPrimeReady(true,true)})");}catch(error){context=String(error);}
   const detail="status "+dom.window.document.querySelector("#journal-status")?.textContent+" / "+context+" / "+consoleErrors.join("; ");
   dom.window.close();assert.fail("synthetic active host did not render PRIME: "+detail);
 }
 return {dom,consoleErrors};
}
test("actual app integration in disposable synthetic host: 390x844 picker, desktop regular, Furnace; preflight never starts main, one real terminal journal",async()=>{
 const f=setup(), isolated=await importWorker(syntheticSource+"\n// isolated browser fixture"), local=await startServer(f,isolated);
 const profiles=[["cobalt",390,844,false],["athlete",1200,900,true],["furnace",390,844,true]];
 try{
  for(const [program,width,height,seedBand] of profiles){
   const m=await member(isolated,f,program,"UI Fixture "+program);
   if(seedBand)assert.equal((await req(isolated,f.env,"/api/journal",{method:"PATCH",cookie:m.session,body:{sessions:{"0-0":{sets:{},band:"low"}}}})).status,200);
   const before=await(await req(isolated,f.env,"/api/journal",{cookie:m.session})).json();
   const {dom,consoleErrors}=await browserApp(local.base,m.session,width,height);
   try{
    const w=dom.window,d=w.document,q=s=>d.querySelector(s),tap=s=>{const el=q(s);assert.ok(el,s);el.click();};
    assert.equal(w.innerWidth,width);assert.equal(w.innerHeight,height);
    assert.equal(d.querySelectorAll("[data-cga-prime-open]").length,1);assert.match(q("[data-cga-prime-open]").textContent,/PRIME/);
    if(program==="cobalt")assert.ok(q("#start-workout")&&!q(".set-card"));
    if(program==="athlete")assert.ok(q(".set-card"));
    if(program==="furnace")assert.ok(q(".circuit-moves"));
    tap("[data-cga-prime-open]");
    assert.ok(q("#cga-preflight")?.open);assert.ok(q("[data-prime-prepare]").disabled);
    assert.equal(q("[data-preflight-start]"),null);
    tap("[data-preflight-cancel]");assert.ok(!q("#cga-preflight"));
    assert.equal(w.eval("!!currentRecord().workoutStartedAt || !!currentRecord().circuitStartedAt"),false);
    tap("[data-cga-prime-open]");tap("[data-prime-safe-confirm]");
    assert.equal(q("[data-prime-prepare]").disabled,false);
    tap("[data-prime-prepare]");
    assert.ok(q(".cga-prime-dialog")?.open,"guided selection opens");
    assert.equal(w.eval("cgaPwaSafetyState().readinessDraft"),true);
    assert.equal(q("[data-prime-start]").disabled,false);
    assert.equal(q("[data-prime-type]").value,"FLOW");assert.equal(q("[data-prime-intensity]").value,"Low");
    tap("[data-prime-start]");assert.ok(!q("[data-prime-guided]").hidden);
    // Deterministic synthetic clock, actual shared set-timer tick. No fake
    // completion call, no workout start, no real production data.
    w.eval("for(let i=0;i<1200;i++){window.__fixtureClock+=250;cgaSetTimerTick()}");
    assert.ok(!q(".cga-prime-dialog"));assert.equal(w.eval("cgaPwaSafetyState().readinessDraft"),false);
    assert.equal(w.eval("!!currentRecord().workoutStartedAt || !!currentRecord().circuitStartedAt"),false);
    assert.equal(w.eval("Object.keys(state.primers??{}).length"),1);
    let after;
    for(let attempt=0;attempt<40;attempt++){
      after=await(await req(isolated,f.env,"/api/journal",{cookie:m.session})).json();
      if(after.primers?.["0-0"])break;
      await sleep(100);
    }
    assert.ok(after.primers?.["0-0"],"actual prime journal synced; status "+q("#journal-status").textContent);
    assert.deepEqual(after.sessions??{},before.sessions??{});assert.deepEqual(after.conditioning??{},before.conditioning??{});
    assert.equal(after.primers["0-0"].status,"complete");assert.equal(after.primers["0-0"].elapsedSeconds,300);
    assert.equal(q("[data-cga-prime-open]"),null);
    // Scheduled workout remains independently startable; no implicit launch.
    if(program==="cobalt"){tap("#start-workout");assert.ok(q("[data-preflight-start]"));tap("[data-preflight-cancel]");}
    // Synthetic assets intentionally do not exist; this verifies UI/clock, never media approval.
    assert.deepEqual(consoleErrors.filter(e=>!e.startsWith("Could not load img: \""+local.base+"/cga-photo-fixture-")),[]);
   }finally{dom.window.close();}
  }
 }finally{await new Promise(resolve=>local.server.close(resolve));f.db.close();}
});

const layoutBrowser=["google-chrome","chromium","chromium-browser"].find(cmd=>spawnSync(cmd,["--version"],{encoding:"utf8"}).status===0);
test("real Chromium layout: native PRIME selection/guided modal fits 390×844 and desktop, finish accessible",
 {timeout:50000,skip:!layoutBrowser?"Chromium binary unavailable; real layout remains unverified":false},async()=>{
 const browser=layoutBrowser;
 const dir=await mkdtemp(join(tmpdir(),"cga-prime-layout-"));
 try{
  const files=await Promise.all(["style.css","prime.css","prime-planner.js","prime-session.js"].map(name=>readFile(new URL("web/"+name,root),"utf8")));
  const [baseCss,primeCss,plannerJs,sessionJs]=files;
  const context={authorization:{authenticated:true,adultEligible:true,screeningStatus:"cleared",coachCleared:true,over45:false,rpeCap:10},
    session:{program:"cobalt",phase:"Growth",block:"hypertrophy",active:false,completed:false,current:true,heavy:false,upcomingPatterns:["squat","push"],secondaryPatterns:["hinge"],week:0,day:0},
    readiness:{current:true,score:9,tier:1,occupationTier:1,heavyFatigue:false,symptomatic:false,hardHold:false,restRecommended:false,occupationalHold:false,balanceStable:true},
    workload:{known:true,conditioningPlanned:false,recentHard:false,duplicatePreparation:false},experience:"experienced",equipment:["none"]};
  const inline=s=>s.replaceAll("</script","<\\/script");
  const fixture=`<!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${baseCss.replaceAll("</style","<\\/style")}\n${primeCss}</style><body><main class="shell"><section class="panel" id="prime-card"></section><button class="button" id="main-start">Start workout</button></main><script>${inline(plannerJs)}</script><script>${inline(sessionJs)}</script><script>
    window.fixtureClock=1000;window.terminals=[];window.mainStarts=0;
    document.querySelector("#main-start").addEventListener("click",()=>window.mainStarts++);
    document.querySelector("#prime-card").innerHTML=CGAPrimeSession.cardHTML();
    const ctx=${JSON.stringify(context).replaceAll("<","\\u003c")},catalog=${JSON.stringify(catalog).replaceAll("<","\\u003c")};
    const trigger=document.querySelector("[data-cga-prime-open]");
    trigger.addEventListener("click",()=>CGAPrimeSession.open(trigger,{sessionKey:"0-0",isCurrent:()=>true,isEligible:()=>true,
      selectionOptions:()=>CGAPrimePlanner.selectionOptions(ctx),buildPlan:s=>CGAPrimePlanner.build(ctx,s,catalog),
      now:()=>fixtureClock,elapsed:(timer,now)=>now-timer.startedAt,formatClock:s=>String(s),canSpeak:()=>false,
      onTerminal:r=>{terminals.push(r);return true}}));
  </script></body></html>`;
  const specs=[[390,844],[1200,900]].map(([width,height])=>({width,height,html:fixture}));
  const outer=`<!doctype html><meta charset=utf-8><pre id="result">PENDING</pre><script>
  const specs=${JSON.stringify(specs).replaceAll("<","\\u003c")};
  Promise.all(specs.map(spec=>new Promise(resolve=>{
    const frame=document.createElement("iframe");frame.style.cssText="display:block;border:0;width:"+spec.width+"px;height:"+spec.height+"px";
    frame.onload=()=>{const d=frame.contentDocument,w=frame.contentWindow,errors=[],q=s=>d.querySelector(s),rect=el=>el.getBoundingClientRect();
      const fit=el=>{const r=rect(el);return r.left>=-1&&r.right<=spec.width+1&&r.top>=-1&&r.bottom<=spec.height+1};
      try{
       q("[data-cga-prime-open]").click();let modal=q(".cga-prime-dialog");if(!modal?.open||!fit(modal))errors.push("selection modal does not fit");
       const start=q("[data-prime-start]");start.scrollIntoView({block:"center"});
       if(start.disabled||rect(start).height<44||!start.contains(d.elementFromPoint(rect(start).left+rect(start).width/2,rect(start).top+rect(start).height/2)))errors.push("selection start inaccessible");
       start.click();modal=q(".cga-prime-dialog");if(!modal?.open||!fit(modal)||q("[data-prime-guided]").hidden)errors.push("guided dialog does not fit");
       const finish=q("[data-prime-finish]");finish.scrollIntoView({block:"center"});
       if(rect(finish).height<44||!finish.contains(d.elementFromPoint(rect(finish).left+rect(finish).width/2,rect(finish).top+rect(finish).height/2)))errors.push("finish inaccessible");
       w.eval("window.fixtureClock+=250;CGAPrimeSession.tick()");finish.click();
       if(w.terminals.length!==1||w.terminals[0].status!=="early"||q(".cga-prime-dialog")||w.mainStarts!==0)errors.push("terminal/main state");
      }catch(e){errors.push(String(e));}resolve({width:spec.width,height:spec.height,errors});
    };frame.srcdoc=spec.html;document.body.append(frame);
  }))).then(result=>document.querySelector("#result").textContent=JSON.stringify(result));
  </script>`;
  const file=join(dir,"test.html");await writeFile(file,outer);
  const run=spawnSync(browser,["--headless","--no-sandbox","--disable-gpu","--disable-dev-shm-usage","--no-first-run","--virtual-time-budget=8000","--dump-dom","--user-data-dir="+join(dir,"profile"),"file://"+file],{encoding:"utf8",timeout:45000,maxBuffer:4*1024*1024});
  assert.equal(run.status,0,run.stderr?.slice(-1200));
  const raw=run.stdout.match(/<pre id="result">([^<]*)<\/pre>/)?.[1];assert.ok(raw&&raw!=="PENDING","browser completed fixture");
  for(const result of JSON.parse(raw))assert.deepEqual(result.errors,[],JSON.stringify(result));
 }finally{await rm(dir,{recursive:true,force:true});}
});

import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";

const source=readFileSync(new URL("../production-source/web/sw.js",import.meta.url),"utf8");
const origin="https://app.cgaathletics.fit";
const asset=origin+"/cga-photo-synthetic.webp?v=build-a";
const deferred=()=>{let resolve,reject;const promise=new Promise((r,j)=>{resolve=r;reject=j;});return {promise,resolve,reject};};
const tick=()=>new Promise(resolve=>setImmediate(resolve));

function worker({headers={"Cache-Control":"public,max-age=60"},failure="",pauseOpen=false}={}) {
  const handlers={},stored=new Map(),timers=new Map(),gate=deferred();
  let network=true,opens=0,puts=0,nextId=0,waited=[];
  const cache={
    async put(request,response) {
      puts++;
      if(failure==="put") throw Error("synthetic quota");
      stored.set(request.url,await response.text());
    },
    async match(request,options) {
      if(stored.has(request.url)) return new Response(stored.get(request.url));
      if(options?.ignoreSearch) for(const [k,v] of stored)
        if(k.split("?")[0]===request.url.split("?")[0]) return new Response(v);
      return undefined;
    }
  };
  const context=vm.createContext({
    URL,Response,Promise,
    setTimeout(fn,ms){const id=++nextId;timers.set(id,{fn,ms});return id;},
    clearTimeout(id){timers.delete(id);},
    caches:{async open(){
      opens++;
      if(failure==="open") throw Error("synthetic cache open failure");
      if(pauseOpen&&opens===1) await gate.promise;
      return cache;
    }},
    fetch:async()=>{if(!network)throw Error("offline");return new Response("new public guide bytes",{headers});},
    self:{location:{origin},addEventListener:(event,handler)=>{handlers[event]=handler;}}
  });
  vm.runInContext(source,context);
  return {
    request(url=asset,{method="GET",mode="cors"}={}) {
      let response;
      waited=[];
      handlers.fetch({request:{url,method,mode},respondWith:p=>{response=p;},waitUntil:p=>waited.push(p)});
      return {response,lifetime:[...waited]};
    },
    offline(){network=false;},
    unblock(){gate.resolve();},
    expire(){for(const {fn} of [...timers.values()])fn();},
    metrics(){return {opens,puts,stored,timers};}
  };
}

test("online body is consumable before cache open; exact bytes retained for offline lookup",async()=>{
  const w=worker({pauseOpen:true});
  const {response,lifetime}=w.request();
  assert.equal(lifetime.length,1,"lifetime registered synchronously");
  const online=await response;
  assert.equal(await online.text(),"new public guide bytes");
  assert.equal(online.bodyUsed,true);
  assert.equal(w.metrics().puts,0,"response must not await cache open");
  w.unblock();
  await Promise.all(lifetime);
  assert.equal(w.metrics().stored.get(asset),"new public guide bytes");
  assert.equal(w.metrics().timers.size,0);
  w.offline();
  const offline=w.request();
  assert.equal(await (await offline.response).text(),"new public guide bytes");
  // Existing offline precache/version-query compatibility is unchanged.
  const otherQuery=w.request(asset.replace("build-a","build-b"));
  assert.equal(await (await otherQuery.response).text(),"new public guide bytes");
  const absent=w.request(origin+"/missing.webp");
  assert.equal((await absent.response).status,504);
});

test("cache open and write failures never interrupt online response or reject waitUntil",async()=>{
  for(const failure of ["open","put"]) {
    const w=worker({failure}),{response,lifetime}=w.request();
    assert.equal(await (await response).text(),"new public guide bytes");
    await Promise.all(lifetime);
    assert.equal(w.metrics().stored.size,0);
    assert.equal(w.metrics().timers.size,0);
  }
});

test("runtime lifetime is bounded; late cache opening cannot install a stale task",async()=>{
  const w=worker({pauseOpen:true}),{response,lifetime}=w.request();
  assert.equal(await (await response).text(),"new public guide bytes");
  assert.deepEqual([...w.metrics().timers.values()].map(t=>t.ms),[5000]);
  w.expire();
  await Promise.all(lifetime);
  w.unblock();
  await tick();
  assert.equal(w.metrics().puts,0);
  assert.equal(w.metrics().timers.size,0);
});

test("private, no-store and Set-Cookie responses still bypass runtime cache",async()=>{
  for(const headers of [
    {"Cache-Control":"private,max-age=10"},
    {"Cache-Control":"no-store"},
    {"Cache-Control":"public","Set-Cookie":"synthetic=1"}
  ]) {
    const w=worker({headers}),{response,lifetime}=w.request();
    assert.equal(await (await response).text(),"new public guide bytes");
    await Promise.all(lifetime);
    assert.equal(w.metrics().opens,0);
    assert.equal(w.metrics().puts,0);
  }
});
test("network-only routes, mp4, cross-origin and non-GET remain unmanaged; navigation not stored",async()=>{
  const w=worker();
  for(const url of [origin+"/api/journal",origin+"/signin",origin+"/version.json",origin+"/sw.js",origin+"/demo.mp4","https://example.com/style.css"]) {
    const {response,lifetime}=w.request(url);assert.equal(response,undefined);assert.equal(lifetime.length,0);
  }
  assert.equal(w.request(asset,{method:"POST"}).response,undefined);
  assert.equal(await (await w.request(origin+"/",{mode:"navigate"}).response).text(),"new public guide bytes");
  assert.equal(w.metrics().opens,0);
});

test("precache retains the persistent rest timer and interactions shell",()=>{
  // Regression guard (Claude 8163968535): porting the runtime-cache fix
  // must never drop /persistent-rest.js from the offline precache.
  assert.match(source,/CGA_PRECACHE = \[[\s\S]*?"\/persistent-rest\.js"[\s\S]*?\];/);
  assert.match(source,/CGA_PRECACHE = \[[\s\S]*?"\/interactions\.js"[\s\S]*?\];/);
});

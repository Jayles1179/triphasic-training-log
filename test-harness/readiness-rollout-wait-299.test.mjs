import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import {runProductionReadinessSmoke} from '../production-readiness-smoke.mjs';

// Issue #299 regression: during a Worker rollout the old Worker can still
// answer the signed-in page request after the new assets exist. That old page
// carries the same "Strength That Adapts" heading, so the readiness wait must
// not stop until the page also carries the built style.css pin and the #299
// RPE theme hook. This mirrors attempt 1 of deploy run 52635183970.
const source=new URL('../production-source/',import.meta.url);

test('#299 readiness wait retries past the old Worker page and accepts the new page',async()=>{
  const workerSource=await readFile(new URL('dist/server/index.js',source),'utf8');
  const {default:worker}=await import('data:text/javascript;base64,'+Buffer.from(workerSource).toString('base64'));
  const database=new DatabaseSync(':memory:');
  database.exec(await readFile(new URL('drizzle/0000_training_logs.sql',source),'utf8'));
  const env={CGA_TEST_PIN:'synthetic-verification-pin',APP_PIN:'synthetic-owner-pin',SESSION_SECRET:'synthetic-verification-secret',
    DB:{prepare(sql) {
      const stmt=database.prepare(sql);
      const wrap=args=>({first:async()=>stmt.get(...args),run:async()=>stmt.run(...args),all:async()=>({results:stmt.all(...args)})});
      return {bind:(...args)=>wrap(args),...wrap([])};
    },async batch(statements){database.exec('BEGIN');try{const out=[];for(const stmt of statements)out.push(await stmt.run());database.exec('COMMIT');return out;}catch(error){database.exec('ROLLBACK');throw error;}}}};
  async function request(url,options={}) {
    const u=new URL(url);
    assert.ok(u.protocol==='https:'&&['app.cgaathletics.fit','cgaathletics.fit'].includes(u.hostname),'Unexpected smoke destination');
    if(/^\/cga-photoreal-[a-z0-9-]+\.(mp4|webp)$/.test(u.pathname)) {
      const bytes=await readFile(new URL('media'+u.pathname,source));
      return new Response(bytes,{headers:{'Content-Type':u.pathname.endsWith('.mp4')?'video/mp4':'image/webp'}});
    }
    return worker.fetch(new Request(u,options),env,{waitUntil(){}});
  }
  // First signed-in page response is the old Worker page: same heading and
  // account, but old style.css pin, old theme-color and no #299 theme hook.
  let staleServed=false, signedInShellRequests=0;
  async function rollingRequest(url,options={}) {
    const response=await request(url,options);
    const isSignedInShell=String(url)==='https://app.cgaathletics.fit/'&&options.headers?.Cookie;
    if(!isSignedInShell) return response;
    signedInShellRequests++;
    if(staleServed) return response;
    staleServed=true;
    const html=await response.text();
    assert.ok(html.includes('style.css?v=20261228-299'),'built shell carries the #299 style pin');
    const stale=html
      .replace(/<html lang="en"[^>]*>/,'<html lang="en">')
      .replace(/name="theme-color" content="#[0-9A-Fa-f]+"/,'name="theme-color" content="#0C1828"')
      .replace(/style\.css\?v=[0-9A-Za-z-]+/g,'style.css?v=20261228-298');
    assert.notEqual(stale,html,'stale fixture must differ from the built shell');
    assert.ok(stale.includes('Strength That Adapts'),'old Worker page still has the new heading');
    const headers=new Headers(response.headers); headers.delete('content-length');
    return new Response(stale,{status:response.status,headers});
  }
  const server=createServer(async(incoming,outgoing)=>{
    try {
      assert.equal(incoming.method,'GET');
      const response=await request('https://app.cgaathletics.fit'+incoming.url,{headers:incoming.headers});
      outgoing.writeHead(response.status,Object.fromEntries(response.headers));
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    } catch(error){outgoing.writeHead(500);outgoing.end(String(error));}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const originalFetch=globalThis.fetch;
  globalThis.fetch=(url,options)=>{
    assert.equal(new URL(typeof url==='string'||url instanceof URL?url:url.url).origin,'http://127.0.0.1:'+server.address().port,'Mirror forbids external network fetch');
    return originalFetch(url,options);
  };
  try {
    await runProductionReadinessSmoke({pin:env.CGA_TEST_PIN,request:rollingRequest,fixtureOrigin:'http://127.0.0.1:'+server.address().port,log:message=>console.log(message.replace(/^LIVE/,'PREBUILD'))});
    assert.ok(staleServed,'the old Worker page was served first');
    assert.ok(signedInShellRequests>=2,`the readiness wait retried after the old page (requests: ${signedInShellRequests})`);
  } finally {globalThis.fetch=originalFetch;await new Promise(resolve=>server.close(resolve));database.close();}
});

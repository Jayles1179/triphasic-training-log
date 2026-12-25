import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,mkdtemp,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:http';
import {DatabaseSync} from 'node:sqlite';
import vm from 'node:vm';
import {runProductionReadinessSmoke} from '../production-readiness-smoke.mjs';
import {readBuiltAssets,runAppSlice,verifySettingsModal,verifyBuildVersion,verifyShellVersions} from '../production-smoke-contract.mjs';
import {writeAtomic} from '../production-source/scripts/write-atomic.mjs';

const source=new URL('../production-source/',import.meta.url);
const assets=await readBuiltAssets();

test('pre-merge mirror executes every production smoke assertion on built Worker and isolated synthetic database',async()=>{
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
  // This transport cannot fall through to fetch() or production, including
  // the gateway origin. All writes go only to the disposable database.
  async function request(url,options={}) {
    const u=new URL(url);
    assert.ok(['app.cgaathletics.fit','cgaathletics.fit'].includes(u.hostname),'Unexpected smoke destination');
    if(/^\/cga-photoreal-[a-z0-9-]+\.(mp4|webp)$/.test(u.pathname)) {
      const bytes=await readFile(new URL('media'+u.pathname,source));
      return new Response(bytes,{headers:{'Content-Type':u.pathname.endsWith('.mp4')?'video/mp4':'image/webp'}});
    }
    return worker.fetch(new Request(u,options),env,{waitUntil(){}});
  }
  // JSDOM fixtures load scripts only from this loopback server. The actual
  // Worker provides their bytes; no synthetic HTML or customer log is used.
  const server=createServer(async(incoming,outgoing)=>{
    try {
      assert.equal(incoming.method,'GET');
      const response=await request('https://app.cgaathletics.fit'+incoming.url,{headers:incoming.headers});
      outgoing.writeHead(response.status,Object.fromEntries(response.headers));
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    } catch(error){outgoing.writeHead(500);outgoing.end(String(error));}
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  try {
    await runProductionReadinessSmoke({pin:env.CGA_TEST_PIN,request,fixtureOrigin:'http://127.0.0.1:'+server.address().port});
  } finally {await new Promise(resolve=>server.close(resolve));database.close();}
});

test('#232/#263 marker regressions: missing required settings body, X, label or close hook fails shared rendered check',()=>{
  const app=assets['/app.js'];
  verifySettingsModal(app);
  for(const [before,after] of [
    ['class="cga-modal-body cga-settings-menu"','class="cga-modal-body"'],
    ['class="cga-modal-x" data-cga-settings-close data-cga-modal-close','class="not-a-close" data-cga-settings-close data-cga-modal-close'],
    ['aria-label="Close workout settings"','aria-label="Ignore"'],
    ['data-cga-settings-close data-cga-modal-close aria-label="Close workout settings"','data-cga-settings-close aria-label="Close workout settings"'],
  ]) {
    assert.ok(app.includes(before),'mutation must target real source');
    assert.throws(()=>verifySettingsModal(app.replace(before,after)),/AssertionError|missing persistent X/);
  }
});

test('#257 missing actual dependency fails with diagnosis; unrelated errors propagate',()=>{
  const app=assets['/app.js'];
  const ctx=vm.createContext({startingLoads:{},validNumber:v=>v!=null&&v!==''&&Number.isFinite(Number(v))});
  runAppSlice(app,'function cgaEffortRestricted(','function cgaEffectiveDetail(',ctx,['cgaEffortRestricted']);
  const mutated=app.replace('if (!exercise.weighted || cgaEffortRestricted(exercise))','if (!exercise.weighted || missingSyntheticDependency(exercise) || cgaEffortRestricted(exercise))');
  assert.notEqual(mutated,app);
  const {cgaInitialLoadNumber}=runAppSlice(mutated,'function cgaInitialLoadNumber(','function logRow(',ctx,['cgaInitialLoadNumber']);
  assert.throws(()=>cgaInitialLoadNumber({weighted:true,low:100}),/missing dependency: missingSyntheticDependency is not defined/);
  const {bad}=runAppSlice('function bad(){throw new TypeError("ordinary failure")} function stop(){}','function bad(','function stop(',vm.createContext({}),['bad']);
  assert.throws(()=>bad(),/ordinary failure/);
});

test('missing built assets, stale query versions, or wrong build ID are rejected',()=>{
  verifyShellVersions(assets['/'],assets);
  verifyBuildVersion(assets,assets['/version.json'],assets['/sw.js']);
  const missing={...assets};delete missing['/app.js'];
  assert.throws(()=>verifyShellVersions(assets['/'],missing),/Missing built shell asset/);
  assert.throws(()=>verifyShellVersions(assets['/'].replace(/app\.js\?v=[^"]+/,'app.js?v=stale'),assets),/does not load tested/);
  assert.throws(()=>verifyBuildVersion(assets,JSON.stringify({buildId:'0000000000000000'}),assets['/sw.js']),/build ID differs/);
  assert.throws(()=>verifyBuildVersion(assets,assets['/version.json'],assets['/sw.js']+' '),/service worker differs/);
});

test('parallel harness consumes prebuilt bundle; atomic publication never exposes a partial replacement',async()=>{
  const host=await readFile(new URL('./host-prescription-254.test.mjs',import.meta.url),'utf8');
  assert.doesNotMatch(host,/scripts\/build\.mjs|execFileSync/);
  const dir=await mkdtemp(join(tmpdir(),'cga-atomic-'));
  const dest=join(dir,'index.js');
  const complete=['a'.repeat(2**19),'b'.repeat(2**19),'c'.repeat(2**19)];
  try {
    await writeAtomic(dest,complete[0]);
    let done=false;
    const writes=Promise.all(complete.slice(1).map(value=>writeAtomic(dest,value))).finally(()=>{done=true;});
    while(!done) assert.ok(complete.includes(await readFile(dest,'utf8')),'Reader saw partial bundle');
    await writes;
    assert.ok(complete.includes(await readFile(dest,'utf8')));
    assert.deepEqual(await readdir(dir),['index.js']);
  } finally {await rm(dir,{recursive:true,force:true});}
});

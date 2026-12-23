
import assert from "node:assert/strict";
import {test} from "node:test";
import {readFile} from "node:fs/promises";
import {DatabaseSync} from "node:sqlite";
import vm from "node:vm";
const pages=await readFile(new URL("../production-source/worker/app-pages.mjs",import.meta.url),"utf8");
const context=vm.createContext({Response,URL,URLSearchParams,Date,Set,console,crypto:globalThis.crypto,btoa,TextEncoder,responseHeaders:{"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"},esc:v=>String(v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))});
vm.runInContext(pages,context);
const db=new DatabaseSync(":memory:");
const env={DB:{prepare(sql){const stmt=db.prepare(sql);const bind=(...args)=>({run:async()=>stmt.run(...args),all:async()=>({results:stmt.all(...args)}),first:async()=>stmt.get(...args)??null});return{...bind(),bind};}}};
const get=async(path,{method="GET",e=env,headers={}}={})=>{
  const u=new URL(path,"https://cgaathletics.fit");return await context.publicPageResponse(new Request(u,{method,headers}),e,u);
};
const slugs=["exercise-education","relatable-training","athletic-performance","strength-for-life"];
test("four distinct landing pages are crawlable, canonical, accurate and linked",async()=>{
  const titles=new Set();
  for(const slug of slugs){
    const r=await get("/learn/"+slug+"?utm_source=instagram");
    assert.equal(r.status,200);const html=await r.text();
    assert.match(html,new RegExp('rel="canonical" href="https://cgaathletics.fit/learn/'+slug+'"'));
    assert.match(html,/<meta name="description"/);assert.match(html,/7-day trial/);assert.match(html,/\$7\.99/);
    assert.match(html,new RegExp('/go/'+slug+'\\?utm_source=instagram'));assert.match(html,/Ask about joining/);
    titles.add(html.match(/<title>(.*?)<\/title>/)[1]);
  }
  assert.equal(titles.size,4);
  const hub=await(await get("/learn")).text();
  for(const slug of slugs)assert.ok(hub.includes("/learn/"+slug));
});
test("sitemap and robots expose guides but not redirect routes",async()=>{
  const sitemap=await get("/sitemap.xml");assert.match(sitemap.headers.get("Content-Type"),/xml/);
  const contents=await sitemap.text();for(const slug of slugs)assert.ok(contents.includes("/learn/"+slug));
  assert.ok(!contents.includes("/go/"));assert.match(await(await get("/robots.txt")).text(),/Sitemap: https:\/\/cgaathletics.fit\/sitemap.xml/);
});
test("share page is noindex, referral links are tagged and clicks use fixed destination",async()=>{
  const refer=await(await get("/refer")).text();assert.match(refer,/noindex,follow/);
  for(const slug of slugs)assert.ok(refer.includes("/learn/"+slug+"?utm_source=referral&utm_medium=share"));
  await get("/learn/exercise-education?utm_source=referral");
  const click=await get("/go/exercise-education?utm_source=referral&next=https://evil.test");
  assert.equal(click.status,303);assert.equal(click.headers.get("Location"),"/subscription");
  const rows=db.prepare("SELECT channel,event,n FROM growth_counts WHERE pillar='exercise-education' AND channel='referral' ORDER BY event").all();
  assert.deepEqual(rows.map(r=>[r.event,r.n]),[["membership_click",1],["page_request",1]]);
});
test("unknown channel labels and identifiers are never stored or reflected",async()=>{
  const r=await get("/learn/strength-for-life?utm_source=someone%40example.com&utm_campaign=%3Cscript%3E");
  const h=await r.text();assert.ok(!h.includes("someone@example.com"));assert.ok(!h.includes("%3Cscript"));
  const rows=db.prepare("SELECT DISTINCT channel FROM growth_counts").all();assert.ok(rows.every(r=>["direct","instagram","referral"].includes(r.channel)));
  assert.deepEqual(db.prepare("PRAGMA table_info(growth_counts)").all().map(r=>r.name),["day","pillar","channel","event","n"]);
});
test("HEAD and deployment checks do not count, unavailable D1 doesn't change pages, unknown routes remain absent",async()=>{
  const before=db.prepare("SELECT SUM(n) AS n FROM growth_counts").get().n;
  assert.equal((await get("/learn/strength-for-life",{method:"HEAD"})).status,200);
  assert.equal((await get("/learn/strength-for-life?utm_source=deployment-check")).status,200);
  assert.equal(db.prepare("SELECT SUM(n) AS n FROM growth_counts").get().n,before);
  assert.equal((await get("/learn/strength-for-life",{e:{DB:{prepare(){throw Error("quota");}}}})).status,200);
  assert.equal(await get("/learn/no-such-guide"),null);
  assert.equal(await get("/go/no-such-guide"),null);
  assert.equal(await get("/learn/strength-for-life",{method:"POST"}),null);
  const summary=await context.growthSummary(env);assert.ok(summary.length>0);
  assert.match(context.growthSummaryHTML(summary),/not unique visitors/);
});
test("legacy public membership and privacy pages still render",async()=>{
  assert.match(await(await get("/subscription")).text(),/Apple/);
  assert.match(await(await get("/privacy")).text(),/aggregate page and membership-link requests/);
});

const tagQuery="?utm_source=ig&utm_medium=organic&utm_campaign=relatable-training&utm_content=20261221-15-minute-slot-a";
const navHeaders={"sec-fetch-mode":"navigate","sec-fetch-dest":"document","sec-fetch-user":"?1","user-agent":"Mozilla/5.0"};
test("registered campaign navigation preserves exact UTM and separates landing and membership link events",async()=>{
  const r=await get("/learn/relatable-training"+tagQuery,{headers:navHeaders});
  assert.equal(r.status,200);
  assert.ok((await r.text()).includes("/go/relatable-training"+tagQuery.replaceAll("&","&amp;")));
  const redirect=await get("/go/relatable-training"+tagQuery,{headers:navHeaders});
  assert.equal(redirect.status,303);assert.equal(redirect.headers.get("Location"),"/subscription");
  const rows=db.prepare("SELECT event_type,source,medium,campaign,content,slot,ref_code,conversion_id FROM acquisition_events ORDER BY id").all();
  assert.equal(rows.length,2);
  assert.deepEqual(rows.map(x=>x.event_type),["link_click","membership_click"]);
  for(const row of rows){assert.equal(row.source,"ig");assert.equal(row.medium,"organic");assert.equal(row.campaign,"relatable-training");assert.equal(row.content,"20261221-15-minute-slot-a");assert.equal(row.slot,"A");assert.equal(row.ref_code,null);assert.equal(row.conversion_id,null);}
  const summary=await context.acquisitionSummary(env);
  assert.equal(summary.length,2);assert.ok(summary.every(r=>r.n7===1&&r.n30===1));
  assert.match(context.acquisitionSummaryHTML(summary),/not unique people or conversions/);
});
test("unknown or ambiguous tags, wrong pillar, bots, previews, HEAD and no activation cannot write tagged events",async()=>{
  const before=db.prepare("SELECT COUNT(*) AS n FROM acquisition_events").get().n;
  const u="/learn/relatable-training"+tagQuery;
  await get(u,{headers:{}});
  await get(u+"&cga_deployment_check=1",{headers:navHeaders});
  await get(u,{method:"HEAD",headers:navHeaders});
  await get(u,{headers:{...navHeaders,"user-agent":"ExampleBot"}});
  await get(u,{headers:{...navHeaders,"sec-purpose":"prefetch"}});
  await get(u+"&utm_content=20261221-15-minute-slot-a",{headers:navHeaders});
  await get(u.replace("20261221-15-minute-slot-a","unknown%40example.com"),{headers:navHeaders});
  await get(u.replace("/relatable-training","/exercise-education"),{headers:navHeaders});
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM acquisition_events").get().n,before);
  await get(u+"&ref=someone%40example.com",{headers:navHeaders});
  const row=db.prepare("SELECT ref_code,conversion_id,event_type FROM acquisition_events ORDER BY id DESC LIMIT 1").get();
  assert.equal(row.ref_code,null);assert.equal(row.conversion_id,null);assert.equal(row.event_type,"link_click");
});
test("campaign writes are bounded and no public conversion endpoints exist",async()=>{
  const u="/learn/relatable-training"+tagQuery;
  for(let i=0;i<25;i++)await get(u,{headers:navHeaders});
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM acquisition_events WHERE event_type='link_click'").get().n,20);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM acquisition_events WHERE event_type IN ('web_signup','trial_start','paid_conversion')").get().n,0);
  assert.equal(await get("/api/acquisition/paid_conversion",{method:"POST"}),null);
  assert.equal((await get(u,{headers:navHeaders,e:{DB:{prepare(){throw Error("unavailable");}}}})).status,200);
});
test("registered campaign navigation sets one opaque first-party token; opt-out, bots, deployment checks and unregistered tags do not",async()=>{
  db.exec("DELETE FROM attribution_tokens");
  const tagged="/learn/exercise-education?utm_source=ig&utm_medium=organic&utm_campaign=exercise-education&utm_content=20261221-rpe-slot-a";
  const r=await get(tagged,{headers:navHeaders});
  assert.equal(r.status,200);
  const cookie=r.headers.get("set-cookie")||"";
  const token=cookie.match(/^cga_attr=([A-Za-z0-9_-]{43}); HttpOnly; Secure; SameSite=Lax; Path=\/; Domain=cgaathletics\.fit; Max-Age=2592000$/);
  assert.ok(token,"token cookie shape");
  const rows=db.prepare("SELECT * FROM attribution_tokens").all();
  assert.equal(rows.length,1);
  assert.notEqual(rows[0].token_hash,token[1]);
  assert.match(rows[0].token_hash,/^[A-Za-z0-9_-]{43}$/);
  assert.equal(rows[0].user_id,null);
  assert.deepEqual([rows[0].source,rows[0].medium,rows[0].campaign,rows[0].content,rows[0].slot],["ig","organic","exercise-education","20261221-rpe-slot-a","A"]);
  assert.equal(Math.round((new Date(rows[0].expires_at)-new Date(rows[0].created_at))/86400000),30);
  assert.ok(!(await r.text()).includes("cga_attr"));
  for(const [path,headers] of [
    [tagged,{...navHeaders,"sec-gpc":"1"}],
    [tagged,{...navHeaders,dnt:"1"}],
    [tagged+"&cga_deployment_check=1",navHeaders],
    [tagged,{...navHeaders,"user-agent":"ExampleBot"}],
    [tagged.replace("20261221-rpe-slot-a","unknown%40example.com"),navHeaders]
  ]){
    const res=await get(path,{headers});
    assert.ok(!(res.headers.get("set-cookie")||"").includes("cga_attr"));
  }
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM attribution_tokens").get().n,1);
});

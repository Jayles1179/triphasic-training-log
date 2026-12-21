
import assert from "node:assert/strict";
import {test} from "node:test";
import {readFile} from "node:fs/promises";
import {DatabaseSync} from "node:sqlite";
import vm from "node:vm";
const pages=await readFile(new URL("../production-source/worker/app-pages.mjs",import.meta.url),"utf8");
const context=vm.createContext({Response,URL,Date,Set,console,responseHeaders:{"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"},esc:v=>String(v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))});
vm.runInContext(pages,context);
const db=new DatabaseSync(":memory:");
const env={DB:{prepare(sql){const stmt=db.prepare(sql);const bind=(...args)=>({run:async()=>stmt.run(...args),all:async()=>({results:stmt.all(...args)})});return{...bind(),bind};}}};
const get=async(path,{method="GET",e=env}={})=>{
  const u=new URL(path,"https://cgaathletics.fit");return await context.publicPageResponse(new Request(u,{method}),e,u);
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

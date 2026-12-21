
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {DatabaseSync} from "node:sqlite";
const source=await readFile(new URL("../production-source/dist/server/index.js",import.meta.url),"utf8");
const {default:worker}=await import("data:text/javascript;base64,"+Buffer.from(source).toString("base64"));
const db=new DatabaseSync(":memory:");
const env={DB:{prepare(sql){const s=db.prepare(sql);const bind=(...v)=>({run:async()=>s.run(...v),first:async()=>s.get(...v),all:async()=>({results:s.all(...v)})});return{...bind(),bind};}},SESSION_SECRET:"local-growth-only"};
const get=path=>worker.fetch(new Request("https://cgaathletics.fit"+path),env);
const home=await get("/");assert.equal(home.status,200);const h=await home.text();assert.ok(h.includes('href="/learn"'));assert.ok(h.includes("https://app.cgaathletics.fit/signin"));
const slugs=["exercise-education","relatable-training","athletic-performance","strength-for-life"];
for(const slug of slugs){
 const r=await get("/learn/"+slug+"?utm_source=referral");assert.equal(r.status,200);const html=await r.text();assert.ok(html.includes('rel="canonical" href="https://cgaathletics.fit/learn/'+slug+'"'));
 const click=await get("/go/"+slug+"?utm_source=referral");assert.equal(click.status,303);assert.equal(click.headers.get("Location"),"/subscription");
}
assert.equal(db.prepare("SELECT SUM(n) AS n FROM growth_counts WHERE channel='referral'").get().n,8);
assert.equal((await get("/learn/not-a-pillar")).status,404);
assert.equal((await get("/api/app/me")).status,404);
assert.equal((await get("/privacy")).status,200);assert.equal((await get("/subscription")).status,200);
assert.match(await(await get("/sitemap.xml")).text(),/strength-for-life/);
console.log("PASS CGA growth: four apex guides, tagged referral counters, membership redirect, app isolation and gateway navigation");


import assert from "node:assert/strict";
const base="https://cgaathletics.fit";
const routes=["exercise-education","relatable-training","athletic-performance","strength-for-life"];
async function verify(){
 const get=path=>fetch(base+path,{headers:{"Cache-Control":"no-cache"},redirect:"manual",signal:AbortSignal.timeout(15000)});
 const home=await get("/");assert.equal(home.status,200);const body=await home.text();assert.ok(body.includes('href="/learn"')&&body.includes("https://app.cgaathletics.fit/signin"));
 for(const slug of routes){const r=await get("/learn/"+slug+"?utm_source=deployment-check");assert.equal(r.status,200);const html=await r.text();assert.ok(html.includes('rel="canonical" href="'+base+'/learn/'+slug+'"'));assert.ok(html.includes("View membership details"));}
 const sitemap=await get("/sitemap.xml");assert.equal(sitemap.status,200);const xml=await sitemap.text();assert.ok(routes.every(s=>xml.includes("/learn/"+s)));
 const refer=await get("/refer?utm_source=deployment-check");assert.equal(refer.status,200);const rtxt=await refer.text();assert.ok(routes.every(s=>rtxt.includes("/learn/"+s+"?utm_source=referral")));
 const click=await get("/go/exercise-education?utm_source=deployment-check");assert.equal(click.status,303);assert.equal(click.headers.get("Location"),"/subscription");
 const membership=await get("/subscription");assert.equal(membership.status,200);assert.ok((await membership.text()).includes("$7.99"));
 const isolated=await get("/api/app/me");assert.equal(isolated.status,404);
}
let error;for(let attempt=1;attempt<=6;attempt++){try{await verify();error=null;break;}catch(e){error=e;console.warn("CGA growth verification attempt "+attempt+": "+e.message);if(attempt<6)await new Promise(r=>setTimeout(r,5000));}}
if(error)throw error;
console.log("LIVE CGA GROWTH: four canonical guides, gateway navigation, sitemap, referral links, fixed membership redirect and public app isolation verified");

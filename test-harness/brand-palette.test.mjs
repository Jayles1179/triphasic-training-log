import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read=p=>readFileSync(new URL("../production-source/"+p,import.meta.url),"utf8");
const css=read("web/style.css");
const worker=read("worker/index.mjs");
const pages=read("worker/app-pages.mjs");
const custom=read("web/custom-training.html");
const token=name=>new RegExp("--"+name+":(#[a-fA-F0-9]{6})(?:;|})").exec(css)?.[1]?.toUpperCase();
const palette={
  "cga-paper":"#0C1828","cga-surface":"#14263B","cga-raised":"#1E344B","cga-line":"#45607A",
  "cga-brand":"#65B8F4","cga-accent":"#7CC4FF","cga-onAccent":"#0B1A2B","cga-coach":"#B7A9FF",
  "cga-coach-surface":"#2C2F50","cga-ink":"#F5F7FA","cga-muted":"#B8CADB"
};
function lum(hex) {
  const rgb=hex.slice(1).match(/../g).map(x=>parseInt(x,16)/255).map(x=>x<=0.04045?x/12.92:((x+0.055)/1.055)**2.4);
  return 0.2126*rgb[0]+0.7152*rgb[1]+0.0722*rgb[2];
}
function contrast(a,b){const x=lum(a),y=lum(b);return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05);}
test("CGA uses distinct navy, blue, and lavender tokens without legacy orange actions",()=>{
  for(const [name,value] of Object.entries(palette))assert.equal(token(name),value,name);
  // Issue #178 (owner-approved) gives the My Progress hub its own palette,
  // #FF5A1F orange included, scoped to the hub section at the end of the
  // stylesheet. The legacy-orange ban still holds everywhere else.
  const hubAt=css.indexOf("/* My Progress hub (Issue #178)");
  const appCss=hubAt<0?css:css.slice(0,hubAt);
  if(hubAt>=0) assert.ok(css.slice(hubAt).split("\n").every(line=>!/#ff5a1f/i.test(line)||/^\.hub[\s{,.-]/.test(line)||/^\/\*/.test(line)),"#FF5A1F only inside .hub rules");
  for(const src of [appCss,worker,pages,custom]) assert.doesNotMatch(src,/#(?:ff5a1f|fd4d01|ff956c|ffaf8f)\b/i);
  assert.match(css,/\.workout-panel \.set-card \.complete-set\{background:var\(--cga-brand\);border-color:var\(--cga-brand\);color:var\(--cga-onAccent\)\}/);
  assert.match(css,/\.pulse-pt-bubble\{[^}]+background:var\(--cga-coach\)/);
  assert.match(css,/--pulse-coach:var\(--cga-coach\)/);
  const logo=worker.match(/<img src="(data:image\/jpeg;base64,[A-Za-z0-9+/=]+)" alt="CGA Athletics logo">/)?.[1];
  assert.ok(logo && css.includes('--cga-logo:url("'+logo+'")'));
});
test("key text/action combinations meet 4.5:1 contrast (shared graphite incl. TONE Iron Blue)",()=>{
  for(const [fg,bg] of [
    ["cga-ink","cga-paper"],["cga-muted","cga-surface"],["cga-muted","cga-raised"],
    ["cga-onAccent","cga-brand"],["cga-onAccent","cga-accent"],["cga-onAccent","cga-coach"],
    ["cga-coach","cga-coach-surface"],["cga-accent","cga-raised"]
  ]) assert.ok(contrast(palette[fg],palette[bg])>=4.5,fg+" on "+bg);
  assert.ok(contrast("#090D13","#269FD9")>=4.5,"dark ink on Iron Blue");
  assert.ok(contrast("#269FD9","#18212C")>=4.5,"Iron Blue on raised graphite");
});
test("program surfaces, original Tone variant and effort feedback retain their intent",()=>{
  for(const src of [worker,pages,custom]) {
    for(const hex of ["#0C1828","#14263B","#45607A","#7CC4FF"])assert.ok(src.includes(hex),hex);
  }
  assert.ok(worker.includes('themeColor:"#090D13", attrs:\' data-program="megan" data-theme="graphite-dark"\''));
  for(const [zone,hex] of [["green","22c55e"],["yellow","facc15"],["red","f87171"]]){
    assert.ok(css.includes('data-rpe-zone="'+zone+'"]{--rpe-lamp:#'+hex+'}'));
  }
  assert.match(css,/--cga-readiness:#22C55E;--cga-fatigue:#F59E0B;--cga-adaptation:#38BDF8/);
});
test("the iPhone app's own screens use the CGA navy / glacier-blue / lavender identity (mandate priority 3)",()=>{
  const native=readFileSync(new URL("../ios-app/www/app.css",import.meta.url),"utf8");
  for(const token of ["--paper:#0C1828","--surface:#14263B","--raised:#1E344B","--brand:#65B8F4","--accent:#7CC4FF","--on-accent:#0B1A2B","--coach:#B7A9FF"]) assert.ok(native.includes(token),token);
  assert.doesNotMatch(native,/#(?:fd4d01|ff956c|0b0d10|2a1d17)\b/i);
  const config=readFileSync(new URL("../ios-app/capacitor.config.json",import.meta.url),"utf8");
  assert.match(config,/"backgroundColor": "#0C1828"/);assert.doesNotMatch(config,/#fd4d01/i);
  assert.match(readFileSync(new URL("../ios-app/www/index.html",import.meta.url),"utf8"),/name="theme-color" content="#0C1828"/);
});

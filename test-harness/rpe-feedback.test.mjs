import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";

const app=readFileSync(new URL("../production-source/web/app.js",import.meta.url),"utf8");
const ctx=vm.createContext({validNumber:v=>v!=="" && v!=null && Number.isFinite(Number(v))});
const start=app.indexOf("function rpeVisual(value)");
const end=app.indexOf("function paintLastSetEffort",start);
assert.ok(start>=0&&end>start);
vm.runInContext(app.slice(start,end),ctx);
const run=(fn,v,...args)=>{ctx.val=v;ctx.args=args;return vm.runInContext(`${fn}(val,...args)`,ctx);};

test("every effort value uses the correct single zone and ten lamps",()=>{
  for(let rating=1;rating<=10;rating+=0.5){
    const level=Math.round(rating),zone=level<=6?"green":level<=8?"yellow":"red";
    const v=run("rpeVisual",rating),html=run("rpeMeterHTML",rating,true);
    assert.equal(v.number,rating);
    assert.equal(v.zone,zone);
    assert.equal(v.level,level);
    assert.match(html,new RegExp(`data-rpe-zone="${zone}"`));
    assert.equal((html.match(/<i /g)||[]).length,10);
    assert.equal((html.match(/class="on"/g)||[]).length,level);
    assert.match(html,/rpe-strip confirmed/);
    assert.ok(run("loggedEffortHTML",rating).includes(`${rating}/10`));
    assert.doesNotMatch(run("rpeMeterHTML",rating,false),/confirmed/);
  }
});
test("blank or invalid input has no effort confirmation",()=>{
  for(const bad of ["",null,undefined,-1,0,11,NaN,"invalid",6.3]){
    assert.equal(run("rpeVisual",bad),null);
    assert.equal(run("loggedEffortHTML",bad),"");
    const html=run("rpeMeterHTML",bad,true);
    assert.doesNotMatch(html,/class="on"|confirmed/);
  }
});

import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
const context=vm.createContext({});
for(const name of ["onboarding-match.js","profile-rules.js"]) vm.runInContext(readFileSync(new URL("../production-source/web/"+name,import.meta.url),"utf8"),context);
vm.runInContext("globalThis.match=cgaProgramMatch;globalThis.rules=cgaProfileRules",context);
const M=context.match, R=context.rules;
const year=new Date().getFullYear();
const profile={units:"imperial",birthYear:year-23,heightCm:185.4,weightKg:90.7,pathway:"sport",sport:"football",goals:["sport"],experience:"intermediate",jobTier:1,equipment:"full_gym",daysPerWeek:3,minutes:60};
const match=(change={})=>M.profileMatch({...profile,...change},year);
test("qualified sport profiles map to actual programs",()=>{
 assert.equal(match().program,"athlete");
 assert.equal(match({sport:"basketball"}).program,"ignition");
 assert.equal(match({sport:"endurance"}).program,"functional");
 assert.equal(match({equipment:"dumbbells"}).program,"functional");
 assert.equal(match({experience:"new"}).program,"essentials");
});
test("available time and work demands take precedence over competitive programs",()=>{
 assert.equal(match({minutes:20}).program,"essentials");
 const worker={pathway:"work",sport:"none",goals:["conditioning"],jobTier:3,minutes:20,daysPerWeek:2,equipment:"dumbbells"};
 assert.equal(match(worker).program,"furnace");
 assert.equal(match({...worker,experience:"new"}).program,"essentials");
 assert.equal(match({...worker,equipment:"minimal"}).program,"essentials");
 assert.equal(match({...worker,minutes:60,daysPerWeek:3,equipment:"full_gym",goals:["strength"]}).program,"rpe");
});
test("body size is coaching context, not a load or template input",()=>{
 const a=match(), b=match({heightCm:150,weightKg:60});
 assert.equal(a.program,b.program);
 assert.deepEqual(a.reasons,b.reasons);
 assert.equal("load" in a,false);
 assert.equal(match({heightCm:null,weightKg:null}).program,a.program);
});
test("age and malformed fields cannot produce a program card",()=>{
 assert.equal(match({birthYear:year-16}).ok,false);
 assert.equal(match({birthYear:year-16}).program,null);
 for(const change of [{pathway:"unrecognized"},{sport:"none"},{minutes:13},{heightCm:400},{weightKg:-10},{equipment:"invalid"}]) assert.equal(match(change).ok,false);
});
test("profile rules save context, normalize metrics and retain legacy compatibility",()=>{
 assert.equal(R.validate(profile,year).ok,true);
 const saved=R.normalize(profile);
 assert.equal(saved.sport,"football");
 assert.equal(saved.minutes,60);
 assert.equal(saved.heightCm,185.4);
 assert.equal(R.fromAssessment(profile).sport,"football");
 const {pathway,sport,minutes,...legacy}=profile;
 assert.equal(R.validate(legacy,year).ok,true);
 assert.equal("pathway" in R.normalize(legacy),false);
 assert.equal(R.validate({...profile,sport:"none"},year).ok,false);
});

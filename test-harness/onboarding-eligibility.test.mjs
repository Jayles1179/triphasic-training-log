import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";

const web = new URL("../production-source/web/", import.meta.url);
const read = name => readFileSync(new URL(name, web), "utf8");
const year = new Date().getFullYear();
const cleared = {status:"cleared", coachCleared:false};
const pending = {status:"pending_clearance", coachCleared:false};

const engine = vm.createContext({});
for (const name of ["onboarding-match.js", "profile-rules.js", "trainer-coaching.js"]) {
  vm.runInContext(read(name), engine);
}
vm.runInContext("globalThis.M=cgaProgramMatch;globalThis.R=cgaProfileRules;globalThis.T=trainerPlan;globalThis.A=trainerAlternative;globalThis.H=trainerHistoryHTML;", engine);
const M = engine.M, R = engine.R, T = engine.T, A = engine.A;

const known = {birthYear: year - 30, screening: cleared, limitations: ["none"]};

test("one eligibility function covers age, screening, equipment, experience and limitation", () => {
  assert.equal(M.eligibility("ignition", M.eligibilityContext({experience:"intermediate", equipment:"gym", time:"standard", ...known})).ok, true);
  assert.equal(M.eligibility("ignition", M.eligibilityContext({experience:"new", equipment:"gym", time:"standard", ...known})).ok, false);
  assert.equal(M.eligibility("ignition", M.eligibilityContext({experience:"intermediate", equipment:"dumbbells", time:"standard", ...known})).ok, false);
  assert.equal(M.eligibility("ignition", M.eligibilityContext({experience:"intermediate", equipment:"gym", time:"standard", limitations:["knee"], screening:cleared, birthYear:year-30})).ok, false);
  assert.equal(M.eligibility("ignition", M.eligibilityContext({experience:"intermediate", equipment:"gym", time:"standard", limitations:null, screening:cleared, birthYear:year-30})).ok, false);
  assert.equal(M.eligibility("essentials", M.eligibilityContext({experience:"new", equipment:"minimal", time:"short", limitations:["knee"], screening:pending, birthYear:year-70})).ok, true);
  assert.equal(M.eligibility("conjugate", M.eligibilityContext({experience:"advanced", equipment:"gym", time:"more", limitations:["none"], screening:pending, birthYear:year-70})).ok, false);
  assert.equal(M.eligibility("athlete", M.eligibilityContext({experience:"advanced", equipment:"gym", time:"more", limitations:["none"], screening:cleared, birthYear:year-46})).ok, false);
  assert.equal(M.eligibility("athlete", M.eligibilityContext({experience:"advanced", equipment:"gym", time:"more", limitations:["none"], screening:{status:"cleared", coachCleared:true}, birthYear:year-46})).ok, true);
});

test("quickMatch uses fixed expected primaries and independently filtered alternatives", () => {
  const speedGym = M.quickMatch({goal:"speed", experience:"intermediate", equipment:"gym", time:"standard"}, known);
  assert.equal(speedGym.program, "ignition");
  assert.equal(speedGym.alternatives.join(), "functional,athlete");
  const speedHome = M.quickMatch({goal:"speed", experience:"intermediate", equipment:"dumbbells", time:"standard"}, known);
  assert.equal(speedHome.program, "functional");
  assert.equal(speedHome.alternatives.join(), "essentials");
  const speedNew = M.quickMatch({goal:"speed", experience:"new", equipment:"gym", time:"standard"}, known);
  assert.equal(speedNew.program, "essentials");
  assert.equal(speedNew.alternatives.join(), "functional,tut");
  const seniorPending = M.quickMatch({goal:"speed", experience:"advanced", equipment:"gym", time:"more"}, {birthYear:year-70, screening:pending});
  assert.equal(seniorPending.program, "functional");
  assert.equal(seniorPending.alternatives.join(), "essentials");
  assert.ok(!seniorPending.alternatives.includes("ignition") && !seniorPending.alternatives.includes("athlete"));
  const unknown = M.quickMatch({goal:"speed", experience:"intermediate", equipment:"gym", time:"standard"});
  assert.equal(unknown.program, "functional");
  assert.equal(unknown.alternatives.join(), "essentials");
  const minor = M.quickMatch({goal:"speed", experience:"intermediate", equipment:"gym", time:"standard"}, {birthYear:year-16, screening:cleared});
  assert.equal(minor.ok, false);
  assert.equal(minor.program, null);
  assert.equal(minor.alternatives.length, 0);
});

test("profileMatch and recommend agree on limitation, age and screening", () => {
  const profile = {units:"imperial", birthYear:year-23, pathway:"sport", sport:"football", goals:["speed"],
    experience:"intermediate", jobTier:1, equipment:"full_gym", daysPerWeek:3, minutes:45, limitations:["knee"]};
  const match = M.profileMatch(profile, year, {screening:cleared});
  assert.equal(match.program, "functional");
  assert.equal(match.alternatives.join(), "essentials");
  assert.equal(match.limitationsKnown, true);
  const assessment = M.recommend({...profile, limits:undefined, limitations:["knee"], jobTier:2, sleepHours:7, stress:"moderate", readiness:7}, year, {screening:cleared});
  assert.equal(assessment.program, "functional");
  assert.equal(assessment.alternatives.join(), "essentials");
  const unknown = M.profileMatch({...profile, limitations:undefined}, year, {screening:cleared});
  assert.equal(unknown.limitationsKnown, false);
  assert.equal(unknown.program, "functional");
  assert.ok(!unknown.alternatives.includes("ignition") && !unknown.alternatives.includes("athlete"));
  const noLimits = M.profileMatch({...profile, limitations:["none"], goals:["sport"]}, year, {screening:cleared});
  assert.equal(noLimits.program, "athlete");
  const senior = M.profileMatch({...profile, birthYear:year-70, limitations:["none"]}, year, {screening:pending});
  assert.equal(senior.program, "essentials");
  assert.equal(senior.alternatives.join(), "functional,tut");
});

test("profile rules keep a limitation field and reject malformed values", () => {
  const profile = {units:"imperial", birthYear:year-23, experience:"intermediate", goals:["strength"],
    jobTier:2, daysPerWeek:3, equipment:"full_gym", minutes:45, limitations:["knee"]};
  assert.equal(R.validate(profile, year).ok, true);
  assert.equal(R.normalize(profile).limitations.join(), "knee");
  assert.equal(R.fromAssessment(profile).limitations.join(), "knee");
  assert.equal(R.validate({...profile, limitations:[]}, year).ok, false);
  assert.equal(R.validate({...profile, limitations:["bad"]}, year).ok, false);
});

test("trainerAlternative uses About You and screening context instead of always Foundry", () => {
  const profile = {fit:"pivot", barrier:"none", focus:"none", goal:"strength", minutes:45, exerciseKey:"", exercise:""};
  const context = {profile:{birthYear:year-30, experience:"intermediate", equipment:"full_gym", goals:["strength"],
    limitations:["none"], daysPerWeek:3, minutes:45}, screening:cleared};
  const strength = A(profile, "furnace", context);
  assert.equal(strength.program, "rpe");
  const power = A({...profile, goal:"endurance", minutes:60}, "rpe", context);
  assert.equal(power.program, "alloy");
  const noContext = A(profile, "furnace", {});
  assert.equal(noContext.program, "essentials");
  const unknownLimits = A(profile, "furnace", {profile:{...context.profile, limitations:null}, screening:cleared});
  assert.equal(unknownLimits.program, "tut");
  assert.equal(A({...profile, barrier:"pain"}, "furnace", context), null);
  assert.equal(A({...profile, barrier:"illness", illness:"none"}, "furnace", context), null);
  assert.equal(A({...profile, barrier:"illness", illness:"above"}, "furnace", context), null);
});

test("pain and illness hold switching and added work; low energy is not illness", () => {
  const profile = {fit:"pivot", barrier:"none", focus:"none", goal:"strength", minutes:45, exerciseKey:"", exercise:""};
  const context = {profile:{birthYear:year-30, experience:"intermediate", equipment:"full_gym", goals:["strength"],
    limitations:["none"], daysPerWeek:3, minutes:45}, screening:cleared};
  const pain = T({...profile, barrier:"pain"}, "rpe", [], context);
  assert.equal(pain.tone, "stop");
  assert.equal(pain.alternative, null);
  const unknownIllness = T({...profile, barrier:"illness", illness:"none"}, "rpe", [], context);
  assert.equal(unknownIllness.tone, "stop");
  assert.match(unknownIllness.action, /Rest and recover/);
  assert.equal(unknownIllness.alternative, null);
  const missingIllness = T({...profile, barrier:"illness"}, "rpe", [], context);
  assert.equal(missingIllness.tone, "stop");
  assert.equal(missingIllness.alternative, null);
  const below = T({...profile, barrier:"illness", illness:"below"}, "rpe", [], context);
  assert.equal(below.tone, "stop");
  assert.equal(below.alternative, null);
  const above = T({...profile, barrier:"illness", illness:"above"}, "rpe", [], context);
  assert.equal(above.tone, "recovery");
  assert.equal(above.alternative, null);
  const lowEnergy = T({...profile, barrier:"recovery", illness:"none"}, "rpe", [], context);
  assert.equal(lowEnergy.tone, "recovery");
  assert.match(lowEnergy.action, /Review today’s readiness/);
  assert.doesNotMatch(lowEnergy.action, /Rest and recover|Stop the movement/);
  const lowEnergyMissing = T({...profile, barrier:"recovery"}, "rpe", [], context);
  assert.doesNotMatch(lowEnergyMissing.action, /Rest and recover|Stop the movement/);
});

test("the coach screen records illness with the existing neck-check question", () => {
  const ctx = vm.createContext({console, state:{week:0, day:0}, keyFor:()=> "0-0", previewActive:()=>false,
    escapeHTML:v=>String(v).replaceAll("&","&amp;").replaceAll('"',"&quot;").replaceAll("<","&lt;"),
    FormData:class {constructor(form){this.form=form} [Symbol.iterator](){return Object.entries(this.form)[Symbol.iterator]();}},
    document:{querySelector:()=>({content:"rpe"}), getElementById:()=>null, activeElement:null}});
  vm.runInContext(read("trainer-coaching.js"), ctx);
  vm.runInContext(read("trainer.js"), ctx);
  const html = vm.runInContext(`pulseCheckin({fit:"fits",barrier:"illness",focus:"none",goal:"maintain",minutes:"",illness:"none",exercise:"",change:"",direction:""},{},null)`, ctx);
  assert.match(html, /Feeling sick\?/);
  assert.match(html, /name="illness" value="none"/);
  assert.match(html, /name="illness" value="above"/);
  assert.match(html, /name="illness" value="below"/);
  assert.match(html, /Head cold only/);
  assert.match(html, /Fever, chest, stomach or body aches/);
  assert.match(html, /name="barrier" value="illness"/);
  const values = vm.runInContext(`trainerFormValue({fit:"tight",barrier:"illness",goal:"maintain",minutes:"0",illness:"below"})`, ctx);
  assert.equal(values.illness, "below");
  const fallback = vm.runInContext(`trainerFormValue({fit:"tight",barrier:"illness",goal:"maintain",minutes:"0"})`, ctx);
  assert.equal(fallback.illness, "none");
  const response = vm.runInContext(`trainerState.record = {checkins:[], workouts:[], entitlements:[]};
    trainerResponse({program:"rpe",sessionKey:"0-0",profile:{fit:"pivot",barrier:"pain"},
    plan:{tone:"stop",action:"Stop the movement that causes pain.",why:"Pain holds switching.",alternative:{program:"furnace",why:"hidden"}}},
    {exercises:[]}, {}, {})`, ctx);
  assert.doesNotMatch(response, /Find my next program/);
  assert.doesNotMatch(response, /Another program to consider/);
});

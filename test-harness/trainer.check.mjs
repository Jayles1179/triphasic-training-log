import {memberFixture} from "./member-context-fixture.mjs";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {execFileSync} from "node:child_process";
import {readFile} from "node:fs/promises";

const source = new URL("../production-source/",import.meta.url);
execFileSync("node",["scripts/build.mjs"],{cwd:source});
const bundle = await readFile(new URL("dist/server/index.js",source));
const {default:worker} = await import("data:text/javascript;base64," + bundle.toString("base64"));
const database = new DatabaseSync(":memory:");
database.exec(await readFile(new URL("drizzle/0000_training_logs.sql",source),"utf8"));
const env = {
  APP_PIN:"test-owner", MEGAN_PIN:"test-tone", SESSION_SECRET:"local-trainer-test",
  DB:{prepare(sql) {
    const stmt = database.prepare(sql);
    const bind = (...values) => ({
      first:async () => stmt.get(...values), run:async () => stmt.run(...values),
      all:async () => ({results:stmt.all(...values)})
    });
    return {...bind(),bind};
  }}
};
const origin = "https://app.example";
const sendRaw=(path,options={})=>worker.fetch(new Request(origin+path,options),env);
const requestFixture=memberFixture(sendRaw,origin);
const send=(path,options={})=>path==="/api/trainer"?requestFixture.authorized(new Headers(options.headers).get("Cookie")??"",path,options):sendRaw(path,options);
const withCookie = Cookie => ({headers:{Cookie}});
const form = (path, fields, Cookie = "") => send(path, {method:"POST",
  headers:{Cookie,Origin:origin,"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams(fields)});
const responseCookie = response => response.headers.getSetCookie().map(value => value.split(";")[0]).join("; ");
async function login(pin) {
  const response = await form("/signin",{pin});
  assert.equal(response.status,303);
  return responseCookie(response);
}
const owner = await login(env.APP_PIN);
const tone = await login(env.MEGAN_PIN);
async function create(name, program) {
  const response = await form("/members",{action:"create", adult: "1",name,program},owner);
  const pin = (await response.text()).match(/their PIN is <strong>(\d{6})<\/strong>/)?.[1];
  assert.ok(pin);
  const row = database.prepare("SELECT user_id FROM accounts WHERE display_name = ?").get(name);
  return {id:row.user_id, pin, cookie:await login(pin)};
}
const member = await create("Trainer Sample","rpe");
const other = await create("Other Sample","essentials");
await form("/members",{action:"grant",user_id:member.id,program:"furnace"},owner);
member.cookie = await login(member.pin);
const fixture=memberFixture(send,origin);
async function select(program) {
  const chosen = await fixture.select(member.cookie,program);
  assert.equal(chosen.status,303);
  return [member.cookie,responseCookie(chosen)].join("; ");
}
const rpe = await select("rpe");
const furnace = await select("furnace");
const post = (path,method,body,Cookie,headers={}) => {const init={method,headers:{Cookie,Origin:origin,"Content-Type":"application/json",...headers},body:JSON.stringify(body)};return path==="/api/journal"?fixture.journal(Cookie,init):path==="/api/profile"?fixture.authorized(Cookie,path,init,"account"):send(path,init);};
const endpoint = "/api/trainer";
const input = overrides => ({id:crypto.randomUUID(),program:"rpe",sessionKey:"7-0",fit:"pivot",
  barrier:"time",focus:"trunk",goal:"time",minutes:15,exerciseKey:"squat",exercise:"Back squat",
  change:"Protect time for the main lift.",direction:"<script>this is only a note</script>",...overrides});
const finished = day => `2026-12-${day}T18:00:00.000Z`;
await post("/api/journal","PATCH",{sessions:{"6-0":{finished:finished("10"),duration:48,sets:{"squat:goblet-squat":{"0":{load:40,value:8,rpe:6,done:true}}}},
  "7-0":{finished:finished("12"),duration:52,sets:{squat:{"0":{load:150,value:5,rpe:7,done:true}}}}}},rpe);
await post("/api/journal","PATCH",{sessions:{"8-0":{finished:finished("14"),duration:18,scoreRounds:4}},
  conditioning:{"2026-12-13":{finished:finished("13"),minutes:21,rpe:4,activity:"Bike"}}},furnace);

assert.equal((await send(endpoint)).status,401);
assert.equal((await post(endpoint,"POST",input({userId:other.id}),rpe)).status,400);
assert.equal((await post(endpoint,"POST",input({goal:["time"]}),rpe)).status,400);
assert.equal((await post(endpoint,"POST",input(),rpe,{Origin:"https://wrong.example"})).status,403);
assert.equal((await post(endpoint,"POST",input(),rpe,{Referer:origin + "/control/preview/rpe"})).status,403);
assert.equal((await post(endpoint,"POST",input({program:"furnace"}),rpe)).status,409);
console.log("PASS  gate, closed input, identity and program are validated");

await form("/members",{action:"screenclear",user_id:member.id},owner);
const savedProfile = await post("/api/profile","PUT",{profile:{units:"imperial",birthYear:1990,experience:"intermediate",
  goals:["strength"],jobTier:2,daysPerWeek:3,equipment:"full_gym",minutes:45,limitations:["none"]}},rpe);
assert.equal(savedProfile.status,200);
const first = input();
for (let attempt = 0; attempt < 2; attempt++) {
  const response = await post(endpoint,"POST",first,rpe);
  assert.equal(response.status,200);
  const record = await response.json();
  assert.equal(record.checkins.length,1);
  assert.equal(record.checkins[0].plan.alternative.program,"furnace");
  assert.match(record.checkins[0].plan.evidence,/averaged 50 min.*150 lb/);
  assert.equal(record.checkins[0].plan.tone,"plan");
  assert.equal(record.checkins[0].plan.steps.length,2);
  assert.match(record.checkins[0].plan.programPriority,/readiness tier/);
  assert.equal(record.workouts.length,4);
  assert.deepEqual(record.workouts.map(workout => workout.program),["furnace","furnace","rpe","rpe"]);
  assert.equal(record.workouts[1].minutes,21);
}
console.log("PASS  individualized recommendation uses time and logged movement, and saves once on retry");

const strength = input({program:"furnace",sessionKey:"9-0",fit:"pivot",barrier:"none",focus:"none",
  goal:"strength",minutes:45,exerciseKey:"",exercise:""});
const strengthRecord = await (await post(endpoint,"POST",strength,furnace)).json();
const strengthPlan = strengthRecord.checkins.find(entry => entry.id === strength.id).plan;
assert.equal(strengthPlan.alternative.program,"rpe");
assert.match(strengthPlan.alternative.why,/main lift/i);
console.log("PASS  About You and screening context produce individual alternatives, not only Foundry");

const swap = input({exerciseKey:"squat:goblet-squat", exercise:"Goblet squat", barrier:"equipment"});
const swapRecord = await (await post(endpoint,"POST",swap,rpe)).json();
const swapPlan = swapRecord.checkins.find(entry => entry.id === swap.id).plan;
assert.match(swapPlan.evidence,/Goblet squat.*40 lb/);
assert.doesNotMatch(swapPlan.evidence,/150 lb/);

const pivot = input({program:"furnace", sessionKey:"15-2", barrier:"pain", fit:"tight", goal:"mobility"});
const nextBlock = await post(endpoint,"POST",pivot,furnace);
assert.equal(nextBlock.status,200);
const held = (await nextBlock.json()).checkins.find(entry => entry.id === pivot.id);
assert.match(held.plan.action,/Stop the movement/);
assert.equal(held.plan.alternative,null);
assert.equal(held.plan.tone,"stop");
assert.match(held.plan.steps[0],/Pause the painful work/);
assert.equal(held.sessionKey,"15-2");

await form("/members",{action:"revoke",user_id:member.id,program:"rpe"},owner);
const retained = await (await send(endpoint,withCookie(furnace))).json();
assert.equal(retained.checkins.length,4);
assert.equal(retained.workouts.length,4);
assert.deepEqual(retained.entitlements,["furnace"]);
const privateData = await (await send(endpoint,withCookie(other.cookie))).json();
assert.deepEqual(privateData.checkins,[]);
assert.deepEqual(privateData.workouts,[]);
assert.equal((await send("/trainer-record?member=" + member.id,withCookie(other.cookie))).status,404);

const coach = await (await send("/trainer-record?member=" + member.id,withCookie(owner))).text();
assert.match(coach,/Trainer Sample/);
assert.match(coach,/Week 16/);
assert.match(coach,/&lt;script&gt;this is only a note&lt;\/script&gt;/);
assert.doesNotMatch(coach,/<script>this is only a note<\/script>/);
console.log("PASS  history spans blocks and revoked programs, with member isolation and escaped coach records");

const illnessBase = {program:"furnace",sessionKey:"16-0",fit:"pivot",goal:"maintain",focus:"none",minutes:0,exerciseKey:"",exercise:""};
const heldIllness = await (await post(endpoint,"POST",input({...illnessBase,barrier:"illness",illness:"none"}),furnace)).json();
const heldPlan = heldIllness.checkins[0].plan;
assert.equal(heldPlan.tone,"stop");
assert.match(heldPlan.action,/Rest and recover/);
assert.equal(heldPlan.alternative,null);
const missingIllness = await (await post(endpoint,"POST",input({...illnessBase,barrier:"illness"}),furnace)).json();
assert.equal(missingIllness.checkins[0].plan.tone,"stop");
assert.match(missingIllness.checkins[0].plan.action,/Rest and recover/);
assert.equal(missingIllness.checkins[0].plan.alternative,null);
const coldIllness = await (await post(endpoint,"POST",input({...illnessBase,barrier:"illness",illness:"above"}),furnace)).json();
assert.equal(coldIllness.checkins[0].plan.tone,"recovery");
assert.match(coldIllness.checkins[0].plan.action,/easy/);
assert.equal(coldIllness.checkins[0].plan.alternative,null);
const lowEnergy = await (await post(endpoint,"POST",input({...illnessBase,barrier:"recovery",illness:"none"}),furnace)).json();
assert.equal(lowEnergy.checkins[0].plan.tone,"recovery");
assert.doesNotMatch(lowEnergy.checkins[0].plan.action,/Rest and recover|Stop the movement/);
console.log("PASS  illness is recorded from the neck-check answer, unknown/missing illness is held, and low energy is never treated as illness");

const profileWithoutMinutes = await post("/api/profile","PUT",{profile:{units:"imperial",birthYear:1990,experience:"intermediate",
  goals:["strength"],jobTier:2,daysPerWeek:3,equipment:"full_gym",limitations:["none"]}},furnace);
assert.equal(profileWithoutMinutes.status,200);
const baseCheckin = {program:"furnace", sessionKey:"10-0", fit:"pivot", barrier:"none", goal:"strength", focus:"none",
  exerciseKey:"", exercise:""};
const unansweredTime = input({...baseCheckin, minutes:null});
const unansweredResponse = await post(endpoint,"POST",unansweredTime,furnace);
assert.equal(unansweredResponse.status,200);
const unansweredPlan = (await unansweredResponse.json()).checkins.find(entry => entry.id === unansweredTime.id).plan;
assert.equal(unansweredPlan.alternative.program,null);
assert.equal(unansweredPlan.alternative.missing,"minutes");
const noLimitTime = input({...baseCheckin, minutes:0});
const noLimitResponse = await post(endpoint,"POST",noLimitTime,furnace);
assert.equal(noLimitResponse.status,200);
const noLimitPlan = (await noLimitResponse.json()).checkins.find(entry => entry.id === noLimitTime.id).plan;
assert.ok(noLimitPlan.alternative?.program);
assert.equal(noLimitPlan.alternative.missing,undefined);
console.log("PASS  No limit (0) is saved as a real Coach answer; an unanswered hidden time is missing, not 0");

for (const cookie of [owner,tone,furnace,other.cookie]) {
  const shell = await (await send("/",withCookie(cookie))).text();
  assert.match(shell,/pulse-pt-bubble/); assert.doesNotMatch(shell,/Personal Trainer/);
  assert.match(shell,/src="trainer-coaching.js(\?v=[^"]*)?"/);
  assert.match(shell,/src="trainer.js(\?v=[^"]*)?"/);
}
const app = await (await send("/app.js")).text();
assert.doesNotMatch(app,/data-survey-send|Quick survey/);
console.log("PASS  shared shell exposes the trainer across fixed and assigned programs");

import { CONFIG } from './config.mjs';
import { baselineFor, scoreReadiness } from './scoring.mjs';

const isObject=v=>v!==null&&typeof v==="object"&&!Array.isArray(v);
const closed=(v,keys)=>isObject(v)&&Object.keys(v).every(k=>keys.includes(k));
const num=(v,min,max)=>typeof v==="number"&&Number.isFinite(v)&&v>=min&&v<=max;
const validDate=v=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v+"T00:00:00Z"))&&new Date(v+"T00:00:00Z").toISOString().slice(0,10)===v;
export function validateReadinessInput(v){
  const keys=["date","jobTier","shift","beforeShift","yesterdayShift","stress","soreness","acutePain","painAreas","feelingSick","sleepHours","sleepTarget","sleepEfficiency","nonGymSteps","biometric","rpeOverrunSessions","source"];
  if(!closed(v,keys)||!validDate(v.date)||![1,2,3].includes(v.jobTier)||!CONFIG.occupation.shifts.includes(v.shift)||
    ![1,2,3,4,5].includes(v.stress)||![1,2,3,4,5].includes(v.soreness)||typeof v.acutePain!=="boolean"||typeof v.feelingSick!=="boolean"||
    !Array.isArray(v.painAreas)||v.painAreas.length>CONFIG.areas.length||v.painAreas.some(a=>!CONFIG.areas.includes(a))||
    (v.acutePain&&!v.painAreas.length)||(!v.acutePain&&v.painAreas.length))return false;
  // Sleep is optional (packet v2: an unanswered sleep question skips the pillar).
  if(v.sleepHours!==undefined&&!num(v.sleepHours,0,24))return false;
  if(v.rpeOverrunSessions!==undefined&&(!Number.isInteger(v.rpeOverrunSessions)||!num(v.rpeOverrunSessions,0,10)))return false;
  // Where the answers came from: the daily check-in (every check-in
  // template, task 35) or the older optional work form.
  if(v.source!==undefined&&!["checkin","manual"].includes(v.source))return false;
  if(v.beforeShift!==undefined&&typeof v.beforeShift!=="boolean")return false;
  if(v.beforeShift&&!CONFIG.occupation.shifts.includes(v.yesterdayShift))return false;
  if(v.yesterdayShift!==undefined&&!CONFIG.occupation.shifts.includes(v.yesterdayShift))return false;
  if(v.sleepTarget!==undefined&&!num(v.sleepTarget,4,12))return false;
  if(v.sleepEfficiency!==undefined&&!num(v.sleepEfficiency,0,1))return false;
  if(v.nonGymSteps!==undefined&&(!Number.isInteger(v.nonGymSteps)||!num(v.nonGymSteps,0,100000)))return false;
  const b=v.biometric;
  if(b!==undefined&&(!closed(b,["source","hrvType","hrv","rhr","sleepHours","sleepEfficiency"])||
    typeof b.source!=="string"||!(/^[a-z0-9_-]{1,32}$/i).test(b.source)||!["SDNN","RMSSD"].includes(b.hrvType)||
    !num(b.hrv,1,300)||!num(b.rhr,20,220)||(b.sleepHours!==undefined&&!num(b.sleepHours,0,24))||
    (b.sleepEfficiency!==undefined&&!num(b.sleepEfficiency,0,1))))return false;
  return true;
}
export function readinessBandLimit(tier){return ({1:"high",2:"mid",3:"low",4:"low"})[tier]??null;}
// Settled (task 33): acute pain caps the day at Tier 3 and swaps around the
// painful area — it does not cancel the workout. Rest is offered for
// illness or Tier 4.
export function readinessHold(input,result){return input.feelingSick||result.tier===4;}
export function conservativeBand(band,tier){
 const order={low:1,mid:2,high:3},limit=readinessBandLimit(tier);
 return limit&&order[band]>order[limit]?limit:band;
}
export async function readinessRoute(request,db,userId,url,json,schema){
 if(!CONFIG.enabled)return json({error:"Readiness unavailable"},503);
 if(!["GET","POST"].includes(request.method))return json({error:"Method not allowed"},405);
 if(request.method==="POST"&&(request.headers.get("Origin")!==url.origin||request.headers.get("Content-Type")?.split(";")[0]!=="application/json"))return json({error:"Invalid request"},403);
 let input;
 if(request.method==="POST"){
   const reader=request.body?.getReader();
   if(!reader)return json({error:"Missing input"},400);
   const decoder=new TextDecoder();let body="",size=0;
   while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>8192){await reader.cancel();return json({error:"Input too large"},413);}body+=decoder.decode(value,{stream:true});}
   try{input=JSON.parse(body+decoder.decode());}catch{return json({error:"Invalid JSON"},400);}
   if(!validateReadinessInput(input))return json({error:"Invalid readiness fields"},400);
   // A local date may be one day ahead/behind the Worker UTC date.
   if(Math.abs(Date.parse(input.date+"T00:00:00Z")-Date.now())>2*86400000)return json({error:"Check in for today"},400);
 }
 for(const statement of schema.replace(/^\s*--[^\n]*$/gm,"").split(";").map(x=>x.trim()).filter(Boolean))await db.prepare(statement).run();
 if(request.method==="GET"){
   const {results}=await db.prepare("SELECT c.checkin_id,c.local_date,r.result FROM daily_readiness_checkins c JOIN daily_readiness_results r ON r.user_id=c.user_id AND r.checkin_id=c.checkin_id WHERE c.user_id=? ORDER BY c.created_at DESC LIMIT 30").bind(userId).all();
   return json({checkins:results.map(r=>({id:r.checkin_id,date:r.local_date,...JSON.parse(r.result)}))});
 }
 const now=new Date().toISOString(),id=crypto.randomUUID(),b=input.biometric;
 const from=new Date(Date.parse(input.date+"T00:00:00Z")-CONFIG.baseline.windowDays*86400000).toISOString().slice(0,10);
 let baseline=null;
 if(b){
  const {results}=await db.prepare("SELECT local_date AS date,source,hrv_type AS hrvType,hrv,rhr FROM readiness_biometrics WHERE user_id=? AND local_date>=? AND local_date<? AND source=? AND hrv_type=?").bind(userId,from,input.date,b.source,b.hrvType).all();
  baseline=baselineFor(results,{date:input.date,source:b.source,hrvType:b.hrvType});
 }
 const {results:prior}=await db.prepare("SELECT local_date,inputs FROM daily_readiness_checkins WHERE user_id=? AND local_date>=? AND local_date<? ORDER BY created_at DESC").bind(userId,from,input.date).all();
 const distinct=new Map();for(const row of prior)if(!distinct.has(row.local_date))distinct.set(row.local_date,JSON.parse(row.inputs));
 const steps=[...distinct.values()].filter(x=>x.shift!=="off"&&num(x.nonGymSteps,1,100000)).map(x=>x.nonGymSteps);
 const workdayAverageSteps=steps.length?steps.reduce((a,b)=>a+b,0)/steps.length:undefined;
 let painStreak=input.acutePain?1:0;
 if(input.acutePain)for(let day=1;day<=CONFIG.baseline.windowDays;day++){const date=new Date(Date.parse(input.date+"T00:00:00Z")-day*86400000).toISOString().slice(0,10);if(!distinct.get(date)?.acutePain)break;painStreak++;}
 const scored=scoreReadiness({...input,baseline,workdayAverageSteps,painStreak});
 const result={...scored,hold:readinessHold(input,scored),bandLimit:readinessBandLimit(scored.tier)};
 const statements=[
 db.prepare("INSERT INTO readiness_profiles(user_id,job_tier,sleep_target_hrs,updated_at) VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET job_tier=excluded.job_tier,sleep_target_hrs=excluded.sleep_target_hrs,updated_at=excluded.updated_at").bind(userId,input.jobTier,input.sleepTarget??CONFIG.sleep.target,now),
 db.prepare("INSERT INTO daily_readiness_checkins(user_id,checkin_id,local_date,inputs,created_at) VALUES(?,?,?,?,?)").bind(userId,id,input.date,JSON.stringify(input),now),
 db.prepare("INSERT INTO daily_readiness_results(user_id,checkin_id,config_version,result,total,tier,created_at) VALUES(?,?,?,?,?,?,?)").bind(userId,id,CONFIG.version,JSON.stringify(result),result.total,result.tier,now)];
 if(b)statements.push(db.prepare("INSERT INTO readiness_biometrics(user_id,local_date,source,hrv_type,hrv,rhr,sleep_hours,sleep_efficiency,non_gym_steps) VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(user_id,local_date,source,hrv_type) DO UPDATE SET hrv=excluded.hrv,rhr=excluded.rhr,sleep_hours=excluded.sleep_hours,sleep_efficiency=excluded.sleep_efficiency,non_gym_steps=excluded.non_gym_steps").bind(userId,input.date,b.source,b.hrvType,b.hrv,b.rhr,b.sleepHours??input.sleepHours??null,b.sleepEfficiency??input.sleepEfficiency??null,input.nonGymSteps??null));
 await db.batch(statements);
 return json({id,date:input.date,...result});
}

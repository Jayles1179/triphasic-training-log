// REACT — isolated program candidate. Deliberately not registered until the
// nine-week shared cycle, safety input UI, cue lifecycle and media gates pass.
// Evidence and coaching design: #252 comment 8021976983. These conservative
// coaching limits are not a validated combined training protocol.
const programMeta = { program: "react", version: "v1-candidate" };
const benchmarkExerciseId = null, healthExportEnabled = false;
const reactCaps = Object.freeze({ foundation:[10,15,15,20,15,20,20,15,5], athletic:[30,35,40,45,30,45,50,35,15], performance:[30,35,40,45,30,45,50,35,15] });
const reactLevels = ["foundation","athletic","performance"], reactBandLabels = {high:"HIGH",mid:"MID",low:"LOW"};
const rpeBandLabels = reactBandLabels;
const rpeAnchorTitles = {launch:"LAUNCH",shift:"SHIFT",respond:"RESPOND"};
const weeks = Array.from({length:9},(_,i)=>({phase:["Baseline","Learn","Build","Consolidate","Midpoint","Build","Express","Final","Unload"][i],focus:i===8?"Unload: lower demand, never chase volume.":"Quality over fatigue; stop before movement deteriorates."}));
const days = [{name:"LAUNCH",when:"Session A",short:"A",label:"Launch"},{name:"SHIFT",when:"Session B",short:"B",label:"Shift"},{name:"RESPOND",when:"Optional session C",short:"C",label:"Respond"}];
const phases = [{name:"Learn",style:"power",start:0,end:3},{name:"Consolidate",style:"power",start:3,end:5},{name:"Express",style:"power",start:5,end:8},{name:"Unload",style:"unloading",start:8,end:9}];
const phaseGroups = [["Weeks 1–3",phases.slice(0,1)],["Weeks 4–5",phases.slice(1,2)],["Weeks 6–9",phases.slice(2)]];
const unloadWeek = 8, isPowerWeek = w=>w>=0&&w<8, legacyUnload=()=>false;
const progressLifts=[], startingLoads={}, templateGearLabels={};
const rpeFatigueAreas=[{id:"quads",label:"Quadriceps / knees",slots:[]},{id:"hamstrings",label:"Hamstrings / glutes",slots:[]},{id:"calves",label:"Calves / ankles",slots:[]},{id:"fullbody",label:"Full body",slots:[]}];
const rpeAreaLabel=id=>rpeFatigueAreas.find(x=>x.id===id)?.label??id;
function reactSettingsKey(){let a="local";try{if(typeof journalAccount!=="undefined"&&journalAccount)a=journalAccount;}catch{} return `triphasic-react-settings:${a}`;}
function rpeSettings(){ const fallback={experience:"novice",gear:{},pathway:"foundation"};try{const p=JSON.parse(localStorage.getItem(reactSettingsKey()));return {...fallback,pathway:reactLevels.includes(p?.pathway)?p.pathway:"foundation"};}catch{return fallback;} }
function rpeSaveSettings(s){ try{localStorage.setItem(reactSettingsKey(),JSON.stringify({pathway:reactLevels.includes(s?.pathway)?s.pathway:"foundation"}));}catch{} }
function rpeCheckinScore(c){const v=[c?.workdayRpe,c?.energy,c?.soreness];if(!v.every(n=>Number.isInteger(n)&&n>=1&&n<=10))return null;return Math.min(30,Math.max(3,11-v[0]+v[1]+11-v[2]));}
function rpeCheckinResult(c){const score=rpeCheckinScore(c);return {score,band:score===null?null:score>=21?"high":score>=13?"mid":"low",capsFired:[]};}
// Explicit safety evidence is required for all active work. An absent input is
// never interpreted as clearance. Input is user-reported; it does not attest
// clinical fitness. Generic records/low RPE are not promotion authority.
// Browser operation never trusts persisted or user-entered age, clearance,
// effort cap or prior-session count. Those are derived from existing
// authenticated screening and this program's own finished journal.
const reactEvidenceKeys=["checkedAt","pathway","painFree","symptoms","qualityDeclined","repeatedWrongCue","performanceDecline","safeSpace","competency","nextDaySymptoms","hoursSinceDemanding","externalEvents","externalLoadEligible"];
function reactEvidenceComplete(e){
  if(!e||Object.keys(e).length!==reactEvidenceKeys.length||!reactEvidenceKeys.every(k=>Object.hasOwn(e,k)))return false;
  return reactLevels.includes(e.pathway)&&typeof e.checkedAt==="string"&&Number.isFinite(Date.parse(e.checkedAt))&&
    ["painFree","symptoms","qualityDeclined","repeatedWrongCue","performanceDecline","safeSpace","competency","nextDaySymptoms","externalLoadEligible"].every(k=>typeof e[k]==="boolean")&&
    Number.isInteger(e.hoursSinceDemanding)&&e.hoursSinceDemanding>=0&&e.hoursSinceDemanding<=168&&Number.isInteger(e.externalEvents)&&e.externalEvents>=0&&e.externalEvents<=1000;
}
function reactAuthoritativeRecord(record,screening,sessions,now=Date.now()){
  const e=record?.reactEvidence, pre=record?.preFlight;
  const age=Number.isInteger(screening?.birthYear)?new Date(now).getFullYear()-screening.birthYear:null;
  const checked=Date.parse(e?.checkedAt), preAt=Date.parse(pre?.timestamp), maxAge=record?.workoutStartedAt?60*60e3:30*60e3;
  if(!reactEvidenceComplete(e)||!Number.isFinite(preAt)||checked>now||preAt>now||now-checked>maxAge||now-preAt>maxAge||Math.abs(checked-preAt)>30*60e3||age===null||age<18||screening?.status!=="cleared")return {...record,reactSafety:null};
  const prior=Object.values(sessions??{}).filter(r=>r!==record&&r?.finished&&Date.parse(r.finished)<now&&reactEvidenceComplete(r.reactEvidence)&&r.reactEvidence.painFree===true&&r.reactEvidence.symptoms===false&&r.reactEvidence.qualityDeclined===false&&r.reactEvidence.repeatedWrongCue===false&&r.reactEvidence.performanceDecline===false&&Object.values(r.sets??{}).some(rows=>Object.values(rows??{}).some(x=>x?.done===true)));
  const recent=Object.values(sessions??{}).filter(r=>r!==record).flatMap(r=>[Date.parse(r?.finished),r?.workoutStartedAt,r?.workoutLastActiveAt]).filter(t=>Number.isFinite(t)&&t<=now);
  const latest=recent.length?Math.max(...recent):null;
  // Self-reported external recovery cannot override a newer known workout.
  const hours=latest===null?e.hoursSinceDemanding:Math.min(e.hoursSinceDemanding,Math.floor((now-latest)/3600000));
  return {...record,reactSafety:{...e,age,screening:screening.status,coachCleared:screening.coachCleared===true,rpeCap:7,qualitySessions:prior.length,hoursSinceDemanding:hours}};
}
const reactContactLimits=Object.freeze({"react-broad":3,"react-bound":6,"react-vertical":3,"react-shuttle":3});
function reactContactLimit(key){const m=/^(react-(?:broad|bound|vertical|shuttle)):([01])$/.exec(key);return m?reactContactLimits[m[1]]:null;}
function reactLoggedImpact(record){
  let invalid=record?.reactImpactStop===true;const contacts={};
  if(record?.reactContacts!=null){
    if(!record.reactContacts||typeof record.reactContacts!=="object"||Array.isArray(record.reactContacts))invalid=true;
    else for(const [key,value] of Object.entries(record.reactContacts)){
      const limit=reactContactLimit(key);if(limit===null||!Number.isInteger(value)||value<1||value>1000){invalid=true;continue;}
      contacts[key]=value;if(value>limit)invalid=true;
    }
  }
  for(const [id,rows] of Object.entries(record?.sets??{})){
    const limit=reactContactLimits[id];if(limit===undefined)continue;
    for(const [index,row] of Object.entries(rows??{}))if(row?.done){
      const key=id+":"+index,n=Number(row.value);
      if(reactContactLimit(key)===null||!Number.isInteger(n)||n<1||n>limit)invalid=true;
      if(reactContactLimit(key)!==null&&Number.isFinite(n)&&n>0)contacts[key]=Math.max(contacts[key]??0,Math.min(1000,Math.ceil(n)));
    }
  }
  let jump=0,brake=0;for(const [key,value] of Object.entries(contacts)){
    if(key.endsWith(":1")&&!Object.hasOwn(contacts,key.slice(0,-1)+"0"))invalid=true;
    if(key.startsWith("react-shuttle:"))brake+=value;else jump+=value;
  }
  return {jump,brake,invalid,contacts};
}
// Reserve each authored impact set once; maximum of reserved vs observed,
// never their sum. No new reservation after the first contact evidence.
function reactReservePlan(record,plan){
  const spent=reactLoggedImpact(record),contacts={...spent.contacts};
  if(spent.invalid||!plan?.safety?.canMove)return {reactContacts:contacts,reactImpactStop:spent.invalid||spent.jump+spent.brake>0};
  if(Object.keys(contacts).length===0)for(const e of plan.exercises??[]){
    if(!Number.isInteger(e.reactEventsPerSet)||!Number.isInteger(e.sets))continue;
    for(let i=0;i<e.sets;i++){const key=e.id+":"+i,limit=reactContactLimit(key);if(limit===null||e.reactEventsPerSet<1||e.reactEventsPerSet>limit)return {reactContacts:contacts,reactImpactStop:true};contacts[key]=e.reactEventsPerSet;}
  }
  const total=Object.values(contacts).reduce((n,v)=>n+v,0);
  return {reactContacts:contacts,reactImpactStop:total>plan.safety.cap};
}
function reactEvidenceStopped(e){return !!e&&(e.painFree===false||e.symptoms===true||e.qualityDeclined===true||e.repeatedWrongCue===true||e.performanceDecline===true);}
// Reconcile a complete local session and server session AFTER ordinary journal
// merge. STOP is atomic/monotonic; stale pending positive state cannot erase
// remote stop. Editable rows stay in history, but reservations/observations
// come from the union of all three snapshots, so no reclaimed contact budget.
function reactMergeSafetyRecord(remote,local,merged){
  const out={...(merged??remote??local??{})},a=remote?.reactEvidence,b=local?.reactEvidence;
  const validA=reactEvidenceComplete(a),validB=reactEvidenceComplete(b);
  if(validA&&reactEvidenceStopped(a))out.reactEvidence={...a};
  else if(validB&&reactEvidenceStopped(b))out.reactEvidence={...b};
  else if(validA&&(!validB||Date.parse(a.checkedAt)>=Date.parse(b.checkedAt)))out.reactEvidence={...a};
  else if(validB)out.reactEvidence={...b};
  else delete out.reactEvidence;
  const union={};let stop=reactEvidenceStopped(a)||reactEvidenceStopped(b);
  // A server-confirmed impact attempt is immutable for the active slot. The
  // ordinary merge may replay an in-flight pending un-complete/value edit or
  // nested deletion. Restore the entire authoritative row before rendering;
  // any divergent attempted actual result stops this slot (even same owner).
  for(const [id,rows] of Object.entries(remote?.sets??{}))for(const [index,row] of Object.entries(rows??{})){
    if(row?.done!==true||reactContactLimit(`${id}:${index}`)===null)continue;
    const pending=out.sets?.[id]?.[index];
    const same=(x,y)=>x===y||(x!=null&&y!=null&&String(x)!==""&&String(y)!==""&&Number.isFinite(Number(x))&&Number.isFinite(Number(y))&&Number(x)===Number(y));
    if(pending?.done!==true||!same(pending.value,row.value)||!same(pending.rpe,row.rpe))stop=true;
    out.sets={...(out.sets??{}),[id]:{...(out.sets?.[id]??{}),[index]:{...row}}};
  }
  for(const r of [remote,local,merged]){const spent=reactLoggedImpact(r);stop||=spent.invalid;for(const [key,count] of Object.entries(spent.contacts))union[key]=Math.max(union[key]??0,count);}
  if(remote?.reactReservationId)out.reactReservationId=remote.reactReservationId;else if(local?.reactReservationId)out.reactReservationId=local.reactReservationId;
  if(Object.keys(union).length)out.reactContacts=union;
  else delete out.reactContacts;
  if(remote?.reactAssessment)out.reactAssessment={...remote.reactAssessment};
  else if(stop)delete out.reactAssessment; // an unacknowledged measurement cannot survive a remote safety STOP
  if(stop||remote?.reactImpactStop===true||local?.reactImpactStop===true||merged?.reactImpactStop===true)out.reactImpactStop=true;
  else delete out.reactImpactStop;
  return out;
}
// An expired positive check-in may be refreshed only before any activity or
// contact reservation. Started/stopped/spent slots require rescheduling to
// another eligible slot; never discard prior history or safety flags.
function reactRecheckAllowed(record,now=Date.now()){
  const e=record?.reactEvidence,spent=reactLoggedImpact(record),p=record?.preFlight;
  if(record?.finished||record?.workoutStartedAt||record?.workoutElapsedMs!=null||Object.values(record?.sets??{}).some(rows=>Object.values(rows??{}).some(row=>row?.done))||spent.invalid||spent.jump+spent.brake>0||reactEvidenceStopped(e))return false;
  if(!reactEvidenceComplete(e))return true;
  const checked=Date.parse(e.checkedAt),preAt=Date.parse(p?.timestamp);
  return now-checked>30*60e3||(Number.isFinite(preAt)&&now-preAt>30*60e3);
}
function reactSafety(week,day,record){
  if(typeof screeningState!=="undefined"){
    let sessions={};try{if(typeof state!=="undefined")sessions=state.sessions;}catch{}
    record=reactAuthoritativeRecord(record,screeningState,sessions);
  }
  const s=record?.reactSafety??{}, c=record?.checkin??{}, p=record?.preFlight??{};
  const ready=p.skipped===false&&Number.isInteger(p.readiness_score)&&p.readiness_score>=1&&p.readiness_score<=10?p.readiness_score:null;
  const validWeek=Number.isInteger(week)&&week>=0&&week<9, validDay=Number.isInteger(day)&&day>=0&&day<3;
  const request=reactLevels.includes(s.pathway)?s.pathway:"foundation";
  const base={pathway:"foundation",cap:0,canMove:false,reason:"Missing safety evidence — rest or reassess.",readiness:ready};
  const actual=reactLoggedImpact(record);const spent=actual.jump+actual.brake;
  const stop={...base,reason:"Logged or reserved impact exceeds the allowed dose. Stop and recover; actual history is retained."};
  if(actual.invalid)return stop;
  if(!validWeek||!validDay||record?.occupationalHold===true||record?.occupationalTier===4||record?.checkin?.illness)return base;
  if(!Number.isInteger(s.age)||s.age<18||s.screening!=="cleared"||!Number.isInteger(s.rpeCap)||s.rpeCap<1||s.rpeCap>10||s.painFree!==true||s.symptoms!==false||c.fatigue?.some?.(x=>x?.kind==="pain"))return {...base,reason:"Screening, age or pain/symptoms gate — rest and reassess."};
  if(s.qualityDeclined===true||s.repeatedWrongCue===true||s.performanceDecline===true)return {...base,reason:"Movement quality declined — stop, recover and reassess."};
  if(ready===null||ready<=3||rpeCheckinScore(c)===null||s.safeSpace!==true||s.qualityDeclined!==false||s.repeatedWrongCue!==false||s.performanceDecline!==false)return base;
  const low={...base,canMove:true,effortCap:Math.min(5,s.rpeCap),reason:"Low-impact only; no rapid cuts or ballistic landing."};
  const noImpact=spent>0?stop:low;
  // Session C is optional only for qualified Performance members. Zero-impact
  // still requires clearance and competence, not merely an experience label.
  const advanced=s.coachCleared===true&&s.competency===true&&Number.isInteger(s.qualitySessions)&&s.qualitySessions>=2&&s.nextDaySymptoms===false;
  if(day===2&&! (request==="performance"&&advanced&&ready>=6&&Number.isFinite(s.hoursSinceDemanding)&&s.hoursSinceDemanding>=48&&s.externalLoadEligible===true&&Number.isInteger(s.externalEvents)&&s.externalEvents>=0&&Number.isInteger(record.occupationalTier)&&record.occupationalTier<=2&&c.workdayRpe<8&&c.energy>=4&&c.soreness<8&&!c.fatigue?.some?.(x=>x?.kind==="sore"&&["quads","hamstrings","calves","fullbody"].includes(x.area))))return {...base,reason:"Optional RESPOND unavailable unless qualified and recovered."};
  if(day===2)return spent>0?stop:{...low,pathway:"performance",reason:"Optional response practice; zero added impact."};
  if(s.competency!==true||s.coachCleared!==true||s.qualitySessions<2||!Number.isInteger(s.qualitySessions)||s.nextDaySymptoms!==false||!Number.isFinite(s.hoursSinceDemanding)||s.hoursSinceDemanding<48||!Number.isInteger(s.externalEvents)||s.externalEvents<0||s.externalLoadEligible!==true||!Number.isInteger(s.rpeCap)||s.rpeCap<6||s.rpeCap>10)return noImpact;
  if(![1,2,3].includes(record.occupationalTier)||ready<=5||record.occupationalTier>=3||c.workdayRpe>=8||c.soreness>=8||c.energy<=3||c.fatigue?.some?.(x=>x?.kind==="sore"&&["quads","hamstrings","calves","fullbody"].includes(x.area)))return noImpact;
  const pathway=advanced?request:"foundation";
  let cap=reactCaps[pathway][week];
  if(ready<=7||record.band!=="high"||c.workdayRpe>=6||c.soreness>=6||c.energy<=5||record.occupationalTier===2)cap=Math.floor(cap/2);
  cap=Math.max(0,cap-s.externalEvents);
  if(spent>cap)return stop;
  return {...low,pathway,cap,spent,remaining:cap-spent,impactEffortCap:Math.min(7,s.rpeCap),reason:cap?"Screened, competent, recovered; event ceiling is not a target.":"No impact budget after recovery/external workload."};
}
// Exact existing approved first-party media keys or explicitly held keys. The
// missing list is not a claim of review; release requires verified exact demos.
const reactMoves=Object.freeze({
  bridge:{name:"Glute bridge",category:"prep",media:true}, calf:{name:"Standing calf raise",category:"prep",media:true},
  bird:{name:"Bird dog",category:"recovery",media:true}, step:{name:"Step-up",category:"prep",media:true},
  broad:{name:"Standing broad jump",category:"jump",media:true}, bound:{name:"Lateral bound and stick",category:"jump",media:true},
  vertical:{name:"Countermovement jump",category:"jump",media:false},
  lateral:{name:"Lateral step and stick",category:"choice",media:false}, march:{name:"March in place",category:"prep",media:false},
  wall:{name:"Acceleration wall drive",category:"prep",media:false}, shuttle:{name:"5-10-5 shuttle",category:"brake",media:false},
  response:{name:"Randomized directional drill",category:"choice",media:false}
});
function reactExercise(key,sets,target,unit,extras={}){
  const m=reactMoves[key];return {id:`react-${key}`,name:m.name,sets,target,unit,detail:m.category==="jump"?"Land softly, reset completely. Stop if quality declines. Rest 90 seconds; take 2–3 minutes for demanding efforts.":"Move under control. End the set if quality declines. Rest 45–90 seconds.",weighted:false,perHand:false,cap:5,reactCategory:m.category,reactApprovedMedia:m.media,reactNoChallenge:true,main:true,...extras};
}
function reactPlan(week,day,record){
  const safety=reactSafety(week,day,record), exercises=[], missing=new Set(), counts={jump:0,brake:0};
  const push=(key,sets,target,unit,extras={})=>{const e=reactExercise(key,sets,target,unit,{cap:safety.effortCap,...extras});if(!e.reactApprovedMedia){missing.add(e.name);return false;}exercises.push(e);return true;};
  const impact=(key,perSet,desiredSets)=>{const m=reactMoves[key];if(!m.media){missing.add(m.name);return;}const ledger=reactLoggedImpact(record).contacts,existing=Object.keys(ledger).length>0;const left=safety.cap-counts.jump-counts.brake;const n=existing?Math.min(desiredSets,[0,1].filter(i=>Object.hasOwn(ledger,`react-${key}:${i}`)).length):Math.min(desiredSets,Math.floor(left/perSet));if(n<=0)return; if(push(key,n,perSet,"reps",{reactEventsPerSet:perSet,reactSideRule:key==="bound"?"Three alternating contacts per side; six total.":"One landing per repetition.",cap:safety.impactEffortCap}))counts[m.category]+=n*perSet;};
  const assessment=[0,4,7].includes(week)&&day!==2;
  if(safety.canMove){
    push("bridge",1,5,"reps");push("calf",1,5,"reps");
    if(day===0){
      if(safety.cap>=3){impact("broad",3,assessment||week===8?1:2); if(!assessment&&week!==8&&safety.pathway!=="foundation")impact("vertical",3,1);}
      if(assessment){missing.add("Countermovement jump");missing.add("5-10-5 shuttle");missing.add("Randomized directional drill");}
      push("wall",1,5,"reps");
    }else if(day===1){
      if(safety.cap>=3&&safety.pathway!=="foundation")impact("bound",6,assessment||week===8?1:2);
      push("lateral",1,5,"reps");
      if(assessment){missing.add("5-10-5 shuttle");missing.add("Randomized directional drill");}
    }else{push("lateral",1,5,"reps");}
    // Choice drills require a verified cue driver and exact demo. Until then
    // they are held, not silently substituted or recorded as completed.
    missing.add("Randomized directional drill");
    push("bird",1,5,"reps");
  }
  return {safety,exercises,counts,assessment,missingDemos:[...missing],assessmentStatus:assessment?"unavailable — manual measurement / exact demo and UI integration pending":"not scheduled",releaseReady:false};
}
// Optional manually observed assessment. No test is added to the day's
// exercise dose. A is distance/jump, B is directional assessment; absent
// equipment/media/measurement or a skipped/unsafe attempt is unavailable.
const reactAssessmentFields={broadCm:{day:0,key:"react-broad",max:500,label:"Standing broad jump (cm)"},verticalCm:{day:0,key:"react-vertical",max:180,label:"Vertical jump (cm)"},shuttleSec:{day:1,key:"react-shuttle",max:120,label:"5-10-5 shuttle (seconds)"},choiceCorrect:{day:1,key:"react-response",max:3,label:"Correct directional cues"},choiceTotal:{day:1,key:"react-response",max:3,label:"Directional cues attempted"}};
function reactAssessmentSlot(week,day){return Number.isInteger(week)&&week>=0&&week<45&&[0,4,7].includes(week%9)&&(day===0||day===1);}
function reactAssessmentOptions(week,day,record){
  if(!reactAssessmentSlot(week,day))return [];
  const safe=!reactLoggedImpact(record).invalid&&record?.reactEvidence&&record.reactEvidence.painFree===true&&!record.reactEvidence.symptoms&&!record.reactEvidence.qualityDeclined&&!record.reactEvidence.repeatedWrongCue&&!record.reactEvidence.performanceDecline;
  return Object.entries(reactAssessmentFields).filter(([,f])=>f.day===day).map(([id,f])=>({id,...f,available:!!safe&&reactMoves[f.key.slice(6)]?.media===true&&Object.values(record?.sets?.[f.key]??{}).some(row=>row?.done===true&&Number(row.value)>0)}));
}
function reactAssessmentCapture(week,day,record,values,now=new Date()){
  if(!reactAssessmentSlot(week,day)||record?.reactAssessment||!values||typeof values!=="object")return null;
  const out={method:"manual",recordedAt:now.toISOString()};
  const opts=reactAssessmentOptions(week,day,record);
  for(const [key,value] of Object.entries(values)){
    if(value===""||value==null)continue;
    if(key==="landing"){
      if(!opts.some(o=>o.available)||!["controlled","needs_work"].includes(value))return null;
      out.landing=value;continue;
    }
    const opt=opts.find(o=>o.id===key&&o.available);if(!opt)return null;
    const n=Number(value);if(!Number.isFinite(n)||n>opt.max||(key==="choiceCorrect"?n<0:n<=0)||((key.startsWith("choice")||key.endsWith("Cm"))&&!Number.isInteger(n)))return null;
    out[key]=n;
  }
  if(Object.hasOwn(out,"choiceCorrect")!==Object.hasOwn(out,"choiceTotal")||out.choiceCorrect>out.choiceTotal||Object.keys(out).length<=2)return null;
  return out;
}
function rpeDeployPlan(week,day,record){const p=reactPlan(week,day,record);return {adaptations:[],whyLine:p.safety.reason,score:rpeCheckinScore(record?.checkin),capsFired:[],react:p};}
function getSession(week,day,record){if(!weeks[week]||!days[day])return null;const p=reactPlan(week,day,record);const browser=typeof screeningState!=="undefined";const exercises=browser?p.exercises.filter(e=>!e.reactEventsPerSet||(typeof cgaReactCanDisplayImpact==="function"&&cgaReactCanDisplayImpact(record,e))):p.exercises;return {...days[day],rpeAnchor:["launch","shift","respond"][day],rpePicker:!record?.band,rpeBand:record?.band??"low",rpeBlock:week<4?1:2,rpeBlockWeek:week+1,rpeDeload:week===8,pickerRange:"20–30",optional:day===2,focus:p.safety.reason,warmup:"Five minutes easy movement and controlled preparation.",duration:p.safety.canMove?25:0,exercises,react:p};}
function journalExercises(week,day,record){const p=getSession(week,day,record)?.exercises??[], ids=new Set(p.map(x=>x.id));const old=Object.keys(record?.sets??{}).map(k=>k.split(":")[0]);for(const k of Object.keys(reactMoves)){if(reactMoves[k].media&&old.includes(`react-${k}`)&&!ids.has(`react-${k}`))p.push(reactExercise(k,1,3,"reps"));}return p;}
function rpeRecommendLift(){return null;}
function rpeNextSetSuggestion(){return null;}
function rpeHealthPayload(){return null;}
function rpeHealthURL(){return null;}

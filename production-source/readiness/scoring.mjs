import { CONFIG } from './config.mjs';
function finite(x){return typeof x==="number"&&Number.isFinite(x);}
function invariant(ok,msg){if(!ok)throw new RangeError(msg);}
export function baselineFor(history,current,c=CONFIG){
  const end=Date.parse(current.date+"T00:00:00Z");
  invariant(Number.isFinite(end),"valid ISO date required");
  const days=new Map();
  for(const h of history??[]){
    const t=Date.parse(h.date+"T00:00:00Z");
    if(!Number.isFinite(t)||t>=end||t<end-c.baseline.windowDays*86400000||h.source!==current.source||h.hrvType!==current.hrvType||!finite(h.hrv)||h.hrv<=0||!finite(h.rhr)||h.rhr<=0)continue;
    days.set(h.date,h);
  }
  const rows=[...days.values()];
  if(rows.length<c.baseline.minNights)return null;
  const mean=k=>rows.reduce((s,r)=>s+r[k],0)/rows.length;
  const hrv=mean("hrv");
  return {source:current.source,hrvType:current.hrvType,nights:rows.length,hrvMean:hrv,hrvSD:Math.sqrt(rows.reduce((s,r)=>s+(r.hrv-hrv)**2,0)/(rows.length-1)),rhrMean:mean("rhr")};
}
export function scoreReadiness(input,c=CONFIG){
  invariant([1,2,3].includes(input.jobTier),"job tier required");
  invariant(Number.isInteger(input.stress)&&input.stress>=1&&input.stress<=c.subjective.length&&Number.isInteger(input.soreness)&&input.soreness>=1&&input.soreness<=c.subjective.length,"stress and soreness required");
  invariant(typeof input.acutePain==="boolean"&&typeof input.feelingSick==="boolean","pain and sick answers required");
  const painAreas=[...new Set(input.painAreas??[])];
  invariant(painAreas.every(a=>c.areas.includes(a))&&(!input.acutePain||painAreas.length>0),"select pain area");
  const o=c.occupation, shift=o.shifts.indexOf(input.shift);
  invariant(shift>=0,"shift required");
  let row=shift;
  if(input.beforeShift){const y=o.shifts.indexOf(input.yesterdayShift);invariant(y>=0,"yesterday shift required");row=Math.max(row,y);}
  const stepsAdjusted=finite(input.nonGymSteps)&&finite(input.workdayAverageSteps)&&input.workdayAverageSteps>0&&input.nonGymSteps>=o.stepsMultiplier*input.workdayAverageSteps;
  if(stepsAdjusted)row=Math.min(o.shifts.length-1,row+o.stepRowDrop);
  const biometric=input.biometric, baseline=input.baseline;
  const eligible=biometric&&baseline&&typeof biometric.source==="string"&&biometric.source.length>0&&["SDNN","RMSSD"].includes(biometric.hrvType)&&biometric.source===baseline.source&&biometric.hrvType===baseline.hrvType&&baseline.nights>=c.baseline.minNights&&(!finite(input.daysSinceStart)||input.daysSinceStart>c.baseline.minNights)&&finite(biometric.hrv)&&biometric.hrv>0&&finite(biometric.rhr)&&biometric.rhr>0&&finite(baseline.hrvMean)&&baseline.hrvMean>0&&finite(baseline.hrvSD)&&baseline.hrvSD>=0&&finite(baseline.rhrMean)&&baseline.rhrMean>0;
  let autonomic=null,hrv=null,rhr=null;
  if(eligible){
    const z=baseline.hrvSD===0?(biometric.hrv>=baseline.hrvMean?0:-Infinity):(biometric.hrv-baseline.hrvMean)/baseline.hrvSD;
    hrv=c.hrv.points[z>=c.hrv.thresholds[0]?0:z>=c.hrv.thresholds[1]?1:2];
    const delta=biometric.rhr-baseline.rhrMean;
    rhr=c.rhr.points[delta<=c.rhr.thresholds[0]?0:delta<=c.rhr.thresholds[1]?1:2];
    autonomic=hrv+rhr;
  }
  // Packet v2 cold start: days 1-14 self-report only; days 15-30 blend the
  // personal baseline in; day 30+ fully personal. Unknown start = personal.
  const span=c.baseline.windowDays-c.baseline.minNights;
  const autonomicWeight=autonomic===null?0:finite(input.daysSinceStart)&&input.daysSinceStart<c.baseline.windowDays?Math.max(0,Math.min(1,(input.daysSinceStart-c.baseline.minNights)/span)):1;
  if(autonomic!==null)autonomic=autonomicWeight>0?autonomic*autonomicWeight:null;
  const target=input.sleepTarget??c.sleep.target;
  const hours=eligible&&finite(biometric.sleepHours)?biometric.sleepHours:input.sleepHours;
  invariant(finite(target)&&target>0,"valid sleep target required");
  // Sleep not answered and no wearable night: the pillar is skipped and the
  // total rescaled (packet v2 missing-data rule) — never scored as zero.
  let sleep=null;
  if(hours!==undefined&&hours!==null){
    invariant(finite(hours)&&hours>=0&&hours<=24,"valid sleep hours required");
    const ratio=hours/target, band=c.sleep.thresholds.findIndex(v=>ratio>=v);
    sleep=c.sleep.points[band===-1?c.sleep.thresholds.length:band];
    const eff=eligible&&finite(biometric.sleepEfficiency)?biometric.sleepEfficiency:input.sleepEfficiency;
    if(finite(eff)){invariant(eff>=0&&eff<=1,"sleep efficiency must be fraction");if(eff<c.sleep.efficiencyMin)sleep=Math.max(0,sleep-c.sleep.efficiencyPenalty);}
  }
  const occupational=o.matrix[row][input.jobTier-1];
  const subjective=c.subjective[input.stress-1]+c.subjective[input.soreness-1];
  const pillars={autonomic,sleep,occupational,subjective};
  const availableMax=c.scoreMax-c.pillarMax.autonomic*(1-autonomicWeight)-(sleep===null?c.pillarMax.sleep:0);
  const raw=Object.values(pillars).reduce((s,v)=>s+(v??0),0);
  const total=raw*c.scoreMax/availableMax;
  let tier=total>=c.tiers[0]?1:total>=c.tiers[1]?2:total>=c.tiers[2]?3:4;
  const baseTier=tier,overrides=[];
  const cap=(t,reason)=>{tier=Math.max(tier,t);overrides.push(reason);};
  if(input.acutePain)cap(c.overrides.painTier,"acute_pain");
  if(input.feelingSick)cap(c.overrides.sickTier,"feeling_sick");
  const zeros=Object.values(pillars).filter(x=>x===0).length;
  if(zeros>=2)cap(c.overrides.twoZeroTier,"two_zero_pillars");else if(zeros===1)cap(c.overrides.oneZeroTier,"one_zero_pillar");
  if(o.zeroForcesTier3&&occupational===0)cap(c.overrides.twoZeroTier,"occupational_zero");
  // Settled (task 33): wearable vs. feel conflict drops one tier, and the
  // conflict alone never sets a ceiling below Tier 2 — "feels wrecked with
  // great biometrics gets Tier 2, not Tier 1" (packet v2). Pain, illness and
  // zero-pillar overrides are separate and still apply in full.
  if(autonomic!==null&&autonomicWeight===1){const objective=(autonomic+(sleep??0))/(c.pillarMax.autonomic+(sleep===null?0:c.pillarMax.sleep))*100;const discrepancy=Math.abs(objective-subjective/c.pillarMax.subjective*100);if(discrepancy>=c.overrides.conflictPoints){overrides.push("subjective_objective_conflict");if(tier<c.overrides.conflictMaxTier)tier=Math.min(tier+1,c.overrides.conflictMaxTier);}}
  // Feedback loop: logged RPE beat its target by 1.5+ two sessions running.
  if(finite(input.rpeOverrunSessions)&&input.rpeOverrunSessions>=c.feedback.sessions&&tier<c.feedback.maxTier){tier=Math.min(tier+1,c.feedback.maxTier);overrides.push("rpe_feedback");}
  return {configVersion:c.version,pillars,components:{hrv,rhr,autonomicWeight},raw,availableMax,total,baseTier,tier,overrides,stepsAdjusted,effectiveShift:o.shifts[row],painAreas:input.acutePain?painAreas:[],restOffered:input.feelingSick,notice:input.acutePain&&input.painStreak>=c.overrides.painStreak?"Consider checking with a qualified professional.":null};
}

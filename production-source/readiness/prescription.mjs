import { CONFIG } from './config.mjs';
function finite(x){return typeof x==="number"&&Number.isFinite(x);}
function invariant(ok,msg){if(!ok)throw new RangeError(msg);}
export function prescribe(session,result,library,options={},c=CONFIG){
 invariant([1,2,3,4].includes(result.tier),"invalid tier");
 if(options.started||options.finished||session.finished||session.workoutStartedAt)return {session,unchanged:true,reason:"existing_session"};
 if(result.restOffered)return {session:null,rest:true,reason:"feeling_sick"};
 const rule=c.prescription[result.tier], decisions=[], original=session.exercises??[],pain=new Set(result.painAreas??[]);
 const equipment=options.equipmentTier??"bodyweight", skill=options.skillLevel??"beginner";
 const canUse=m=>m&&c.equipment.indexOf(m.equipment_tier)<=c.equipment.indexOf(equipment)&&c.skill.indexOf(m.skill_level)<=c.skill.indexOf(skill)&&!(m.required_gear??[]).some(x=>!(options.gear??[]).includes(x))&&!m.body_area_loaded.some(x=>pain.has(x));
 const getMeta=e=>library[e.logKey??e.id];
 // Settled rule (task 33): a template's primary lift keeps its place and its
 // sets at every tier; readiness only caps its RPE. Acute pain in an area it
 // loads is the one exception (safety): the program's own pattern-matched
 // alternative replaces it, or it is held for today with no safe swap.
 const isPrimary=e=>e.role==="primary"||c.primaryFlags.some(k=>e[k]===true);
 const candidates=original.flatMap(e=>{
   const m=getMeta(e);
   if(!m){decisions.push({id:e.id,reason:"unclassified"});return [];}
   const primary=isPrimary(e);
   const painHit=m.body_area_loaded.some(x=>pain.has(x));
   const hard=!primary&&result.tier===3&&(m.cns_demand>=rule.swapDemand||m.axial_load>=rule.swapDemand);
   const gentle=!primary&&result.tier===4&&(m.cns_demand>1||m.axial_load>1||m.equipment_tier!=="bodyweight");
   const required=hard||gentle||(primary?painHit:!canUse(m));
   let picked=e,meta=m;
   if(required){
     const key=gentle?m.swap_tier4_id:m.swap_tier3_id;
     const replacement=key?options.resolveSwap?.(e,key):null;
     const next=library[key];
     const safe=canUse(next)&&next.movement_pattern===m.movement_pattern&&(!hard||(next.cns_demand<rule.swapDemand&&next.axial_load<rule.swapDemand))&&(!gentle||(next.cns_demand<=1&&next.axial_load<=1));
     if(!replacement||!safe||(replacement.logKey??replacement.id)!==key){decisions.push({id:e.id,reason:"no_safe_compatible_swap"});return [];}
     picked=replacement;meta=next;decisions.push({id:e.id,replacement:key,reason:"readiness_swap"});
   }
   const sets=Number(e.sets);
   if(!Number.isInteger(sets)||sets<1){decisions.push({id:e.id,reason:"unsupported_set_structure"});return [];}
   const cap=Math.min(finite(e.cap)?e.cap:rule.cap,finite(picked.cap)?picked.cap:rule.cap,rule.cap,finite(options.screeningCap)?options.screeningCap:rule.cap,meta.default_rpe_range[1]);
   if(options.bodyweightOnly&&picked.weighted){decisions.push({id:e.id,reason:"screening_bodyweight_only"});return [];}
   return [{exercise:{...picked,sets,cap},meta,originalSets:sets,primary,role:primary?"primary":e.optional?"optional":e.role??"required"}];
 });
 // Volume fraction applies to everything except primary lifts.
 const scaled=candidates.filter(x=>!x.primary);
 const target=Math.floor(scaled.reduce((n,x)=>n+x.originalSets,0)*rule.fraction+0.5);
 let allocated=0;
 for(const x of scaled){x.exercise.sets=Math.floor(x.originalSets*rule.fraction);allocated+=x.exercise.sets;}
 const byRemainder=scaled.slice().sort((a,b)=>(b.originalSets*rule.fraction%1)-(a.originalSets*rule.fraction%1));
 for(const x of byRemainder){if(allocated>=target)break;if(x.exercise.sets<x.originalSets){x.exercise.sets++;allocated++;}}
 const kept=candidates.filter(x=>x.exercise.sets>0);
 const minutes=options.minutes;
 const budget=Math.min(finite(minutes)&&minutes>0?minutes:Infinity,rule.maxMinutes??Infinity);
 const warmup=rule.warmupMinutes??c.defaultWarmupMinutes;
 const duration=()=>warmup+kept.reduce((s,x)=>s+x.exercise.sets*x.meta.est_set_time_sec/60,0);
 // Preserve required slots and prescribed rests. Trim only explicitly
 // classified optional work, then standalone accessories above their floor.
 // Grouped movements are not independently trimmed (contrast/circuit order).
 for(const roles of [c.timeTrim.optionalRoles,c.timeTrim.accessoryRoles]){
   for(const x of [...kept].reverse()){
     if(duration()<=budget)break;
     if(x.primary||!roles.includes(x.role)||x.exercise.group||x.exercise.conjMain||x.exercise.power||x.exercise.tempoGuidance)continue;
     const floor=c.timeTrim.optionalRoles.includes(x.role)?0:c.timeTrim.minimumAccessorySets;
     const before=x.exercise.sets;
     while(duration()>budget&&x.exercise.sets>floor)x.exercise.sets--;
     if(x.exercise.sets<before)decisions.push({id:x.exercise.id,reason:"time_trim",removedSets:before-x.exercise.sets});
   }
 }
 const estimate=duration(), remaining=kept.filter(x=>x.exercise.sets>0);
 const requiresTimeTrim=estimate>budget;
 return {session:{...session,exercises:remaining.map(x=>x.exercise),warmupMinutes:warmup},decisions,estimatedMinutes:estimate,requiresTimeTrim,ready:!requiresTimeTrim&&remaining.length>0&&!decisions.some(x=>["unclassified","unsupported_set_structure"].includes(x.reason)),budgetMinutes:Number.isFinite(budget)?budget:null};
}

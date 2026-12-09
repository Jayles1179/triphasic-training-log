import { CONFIG } from './config.mjs';
function finite(x){return typeof x==="number"&&Number.isFinite(x);}
export function validateExerciseLibrary(library,c=CONFIG){
 const errors=[];
 for(const [id,m] of Object.entries(library)){
  const valid=c.patterns.includes(m.movement_pattern)&&[1,2,3].includes(m.cns_demand)&&[1,2,3].includes(m.axial_load)&&c.equipment.includes(m.equipment_tier)&&Array.isArray(m.body_area_loaded)&&m.body_area_loaded.every(x=>c.areas.includes(x))&&["unilateral","bilateral"].includes(m.laterality)&&c.skill.includes(m.skill_level)&&Array.isArray(m.default_rpe_range)&&m.default_rpe_range.length===2&&m.default_rpe_range.every(x=>finite(x)&&x>=1&&x<=10)&&m.default_rpe_range[0]<=m.default_rpe_range[1]&&finite(m.est_set_time_sec)&&m.est_set_time_sec>0&&(m.video_url===null||(typeof m.video_url==="string"&&m.video_url.startsWith("https://")))&&["cue_setup","cue_execution","cue_tempo"].every(k=>typeof m[k]==="string"&&m[k].trim().split(/\s+/).length>=5&&m[k].trim().split(/\s+/).length<=7);
  if(!valid)errors.push(id+": invalid metadata");
  for(const k of ["swap_tier3_id","swap_tier4_id"]){const s=m[k];if(s!==null&&(!library[s]||library[s].movement_pattern!==m.movement_pattern))errors.push(id+": invalid "+k);}
 }
 return errors;
}

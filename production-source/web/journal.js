const journalAccount = document.querySelector('meta[name="journal-account"]').content;
// Control-room previews carry a preview-mode meta (the worker adds it to
// preview shells only): the journal then lives entirely in memory —
// seeded by the preview's boot script, never read from or written to
// localStorage or /api/journal — so grazing a template can neither show
// nor change any account's real log.
const previewMode = document.querySelector('meta[name="preview-mode"]') !== null;
const journalPageContext=document.querySelector('meta[name="journal-context"]')?.content??null;
const journalContextHeaders=()=>journalPageContext?{"X-CGA-Journal-Context":journalPageContext}:{};
const accountPageContext=document.querySelector('meta[name="account-context"]')?.content??null;
const accountContextHeaders=()=>accountPageContext?{"X-CGA-Account-Context":accountPageContext}:{};

const journalKey = "triphasic-training-journal-v2:" + journalAccount;
const legacyJournalKey = "triphasic-training-log-v1";
const journalStatus = document.querySelector("#journal-status");
const emptyJournal = () => ({sessions:{}, conditioning:{}});
const journalObject = value => value !== null && typeof value === "object" && !Array.isArray(value);

let journalCacheUnreadable=false;
function readJournalCache() {
  if (previewMode) return window.__PREVIEW_SEED__ ?? {};
  try {
    const raw=localStorage.getItem(journalKey);
    if(raw===null)return {};
    const cache=JSON.parse(raw);
    if(!journalObject(cache)||!journalObject(cache.state)||!journalObject(cache.base)||
      [cache.state,cache.base].some(record=>["sessions","conditioning"].some(key=>record[key]!==undefined&&!journalObject(record[key])))||
      (cache.pendingJournalResets!==undefined&&!journalObject(cache.pendingJournalResets)))throw Error("Unreadable saved edits");
    return cache;
  } catch {
    // Never overwrite the only copy of a damaged or inaccessible draft.
    journalCacheUnreadable=true;
    return {};
  }
}
function readLegacyJournal() {
  if (previewMode||journalPageContext) return null;
  try {
    const previous = JSON.parse(localStorage.getItem(legacyJournalKey));
    if (Object.keys(previous?.sessions ?? {}).length || Object.keys(previous?.conditioning ?? {}).length) {
      return journalData(previous);
    }
  } catch {
    return null;
  }
  return null;
}
function journalData(value,stamp=true) {
  const data = {sessions:value.sessions ?? {}, conditioning:value.conditioning ?? {}};
  // Program stamps (v23): the saved journal carries the loaded program
  // module's name and version, so the backend record always says which
  // program produced it. The stamps ride the normal sync delta — a
  // journal stored before stamping gains them on its next sync — and the
  // worker validator accepts exactly these two optional string fields.
  const meta=stamp&&typeof programMeta!=="undefined"?programMeta:null;
  const program = meta?.program ?? value.program;
  const programVersion = meta?.version ?? value.programVersion;
  if (typeof program === "string" && program) data.program = program;
  if (typeof programVersion === "string" && programVersion) data.programVersion = programVersion;
  return data;
}
function journalDelta(before, after) {
  const patch = {};
  for (const key of Object.keys(before)) {
    if (!Object.hasOwn(after,key)) patch[key] = null;
  }
  for (const [key,value] of Object.entries(after)) {
    const prior = Object.hasOwn(before,key) ? before[key] : undefined;
    if (key === "preFlight" && journalObject(value)) {
      // Atomic value: JSON null on a skipped readiness is data, not deletion.
      if (JSON.stringify(value)!==JSON.stringify(prior)) patch[key]=value;
    } else if (journalObject(value) && journalObject(prior)) {
      const nested = journalDelta(prior,value);
      if (Object.keys(nested).length) patch[key] = nested;
    } else if (Array.isArray(value) && Array.isArray(prior)) {
      // Arrays compare by content, not reference: checkin.fatigue,
      // adaptations and readiness overrides are arrays, and a reference
      // compare re-patched them on every sync forever — header stuck
      // on "Syncing your log…" in a continuous PATCH loop (Dec 21 2026).
      if (JSON.stringify(value) !== JSON.stringify(prior)) patch[key] = value;
    } else if (value !== prior) patch[key] = value;
  }
  return patch;
}
function mergeJournal(base, patch) {
  const merged = {...base};
  for (const [key,value] of Object.entries(patch)) {
    if (["__proto__","constructor","prototype"].includes(key)) continue;
    if (value === null) delete merged[key];
    else if (key === "preFlight" && journalObject(value)) merged[key] = structuredClone(value);
    else if (journalObject(value)) merged[key] = mergeJournal(journalObject(merged[key]) ? merged[key] : {}, value);
    else merged[key] = value;
  }
  return merged;
}
const journalCache = readJournalCache();
// A genuinely fresh page may create a workout while the first GET stalls.
// Never treat a persisted unversioned dirty cache as a fresh page.
let freshJournalBootstrap=!journalCacheUnreadable&&!Object.hasOwn(journalCache,"state")&&!Object.hasOwn(journalCache,"base")&&!Object.hasOwn(journalCache,"revision");
const journalRecords=value=>({sessions:value.sessions??{},conditioning:value.conditioning??{}});
const journalRecordsEqual=(base,remote)=>Object.keys(journalDelta(journalRecords(base),journalRecords(remote))).length===0;
function journalTouchedUnchanged(base,remote,delta){
 return ["sessions","conditioning"].every(field=>Object.keys(delta[field]??{}).every(key=>{
  const prior=base[field]?.[key],next=remote[field]?.[key];
  return JSON.stringify(prior)===JSON.stringify(next);
 }));
}
let journalBase = journalCache.base ?? emptyJournal();
let legacyImported = !!journalCache.legacyImported;
let journalReady = false;
let journalRevisionToken=typeof journalCache.revision==="string"?journalCache.revision:null;
let journalConflict=journalCache.conflict===true;
// Retain every unacknowledged patch since the last confirmed save. A dropped
// connection or lost reply can leave any of them on the server, so a reload
// must recognise its own data when it matches any recorded attempt.
const journalAttemptList=value=>Array.isArray(value)?value.filter(journalObject):journalObject(value)?[value]:[];
let journalAttempts=journalAttemptList(journalCache.attempts ?? journalCache.attempt);
let journalResolution=journalObject(journalCache.resolution)?journalCache.resolution:null;
// Preserve original conflict pairs in this scoped cache before member review.
let journalUnresolved=Array.isArray(journalCache.unresolved)?journalCache.unresolved:[];
const journalSameConflict=(a,b)=>a.field===b.field&&a.key===b.key;
const journalConflictLimit=2*1024*1024;
let journalRecoveryRetries=0;
const journalEqual=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function journalRecovery(base,local,remote,resets){
 const delta=journalDelta(base,local);
 const expectedAttempts=journalAttempts.map(attempt=>mergeJournal(base,attempt));
 const combined=structuredClone(remote),conflicts=[];
 for(const field of ["sessions","conditioning"]){
  const keys=new Set([...Object.keys(delta[field]??{}),...(field==="sessions"?resets:[]),...journalUnresolved.filter(c=>c.field===field).map(c=>c.key)]);
  combined[field]??={};
  for(const key of keys){
   const prior=base[field]?.[key],desired=local[field]?.[key],actual=remote[field]?.[key];
   // Any prior attempt may have reached the server. It authorizes a rebase
   // only when its authoritative result exactly equals the server record.
   const own=journalAttempts.some((attempt,index)=>Object.hasOwn(attempt[field]??{},key)&&journalEqual(actual,expectedAttempts[index][field]?.[key]));
   if(!journalUnresolved.some(c=>c.field===field&&c.key===key)&&(journalEqual(actual,prior)||own)){
    if(desired===undefined)delete combined[field][key];else combined[field][key]=structuredClone(desired);
   }else conflicts.push({field,key,local:desired,remote:actual});
  }
 }
 return {combined,conflicts};
}
const journalProgramNames={rpe:"RPE Training",athlete:"Athlete",furnace:"FURNACE",conjugate:"Tempered",functional:"Functional Performance",essentials:"Foundry Strength",alloy:"ALLOY",ignition:"IGNITION",cobalt:"COBALT",tut:"PULSE",triphasic:"Forged"};
function journalProgramName(value){
 const id=typeof value==="string"&&value?value:(document.querySelector('meta[name="program-id"]')?.content??(typeof programMeta!=="undefined"?programMeta?.program:"")??"");
 return journalProgramNames[id]??(id?String(id).replace(/[-_]+/g," ").replace(/\b\w/g,c=>c.toUpperCase()):"Unknown program");
}
function journalExerciseName(key){return String(key).replace(/[-_]+/g," ").replace(/\b\w/g,c=>c.toUpperCase());}
function journalSavedTime(record){
 if(!journalObject(record))return "no saved time";
 for(const key of ["finished","workoutLastActiveAt","workoutStartedAt","circuitStartedAt","updatedAt","savedAt"]){
  const value=record[key];if(value==null||value==="")continue;
  const date=new Date(value);if(!Number.isNaN(date.getTime()))return date.toLocaleString(undefined,{dateStyle:"medium",timeStyle:"short"});
 }
 return "no saved time";
}
function journalRecordLines(field,key,record,remote){
 if(field!=="sessions"){
  if(record===undefined)return [{kind:"detail",text:`Conditioning entry ${key}: no record saved in this version.`}];
  if(!journalObject(record))return [{kind:"detail",text:`Conditioning entry ${key}: saved record is not readable.`}];
  const bits=[];if(record.activity)bits.push(String(record.activity));if(record.minutes)bits.push(`${record.minutes} minutes`);
  return [{kind:"detail",text:`Conditioning entry ${key}: ${bits.length?bits.join(", "):"saved entry"}`},{kind:"detail",text:`Last saved: ${journalSavedTime(record)}`}];
 }
 const slot=/^(\d+)-(\d+)$/.exec(key),week=slot?Number(slot[1])+1:null,day=slot?Number(slot[2])+1:null;
 const lines=[{kind:"detail",text:`Program: ${journalProgramName(record?.program??remote?.program)}`},{kind:"detail",text:week&&day?`Week ${week}, Day ${day}`:`Workout ${key}`}];
 if(record===undefined)lines.push({kind:"detail",text:"No record saved in this version."});
 else if(!journalObject(record))lines.push({kind:"detail",text:"Saved record is not readable."});
 else{
  const sets=journalObject(record.sets)?record.sets:{},names=Object.keys(sets);
  if(!names.length)lines.push({kind:"detail",text:"Exercises: none logged"},{kind:"detail",text:"Sets: 0"});
  else{
   let total=0;const rows=[];
   for(const name of names){
    const entries=journalObject(sets[name])?Object.entries(sets[name]).filter(([,entry])=>journalObject(entry)):[];
    total+=entries.length;
    const details=entries.map(([index,entry])=>{
     const bits=[];
     if(entry.load!==undefined&&entry.load!=="")bits.push(`weight ${entry.load}`);
     if(entry.value!==undefined&&entry.value!=="")bits.push(`reps ${entry.value}`);
     if(entry.skipped)bits.push("skipped");else if(entry.done)bits.push("done");
     return bits.length?`set ${Number(index)+1}: ${bits.join(", ")}`:`set ${Number(index)+1}: not filled`;
    });
    rows.push(`${journalExerciseName(name)} (${entries.length} ${entries.length===1?"set":"sets"}${details.length?` — ${details.join("; ")}`:""})`);
   }
   lines.push({kind:"detail",text:`Exercises: ${names.length}`},...rows.map(text=>({kind:"exercise",text})),{kind:"detail",text:`Sets: ${total}`});
  }
  if(typeof record.note==="string"&&record.note.trim())lines.push({kind:"note",text:`Note: ${record.note}`});
  if(record.finished)lines.push({kind:"detail",text:"Finished"});
  lines.push({kind:"detail",text:`Last saved: ${journalSavedTime(record)}`});
 }
 return lines;
}
function journalSummaryElement(field,key,record,remote){
 const box=document.createElement("div");box.className="journal-version-summary";
 for(const line of journalRecordLines(field,key,record,remote)){
  const row=document.createElement("p");row.className=`journal-summary-line journal-${line.kind}-line`;row.textContent=line.text;box.append(row);
 }
 return box;
}
function showJournalResolution(conflicts,remote,revision){
 const originalPairs=[...journalUnresolved,...conflicts.filter(c=>!journalUnresolved.some(old=>journalSameConflict(old,c)))];
 if(JSON.stringify(originalPairs).length>journalConflictLimit){
  journalHold("Sync paused: saved log changed. Your edits are retained, but the additional recovery copies exceed this device's safe limit. Contact support before trying again.",true);return;
 }
 journalUnresolved=structuredClone(originalPairs);
 if(!journalHold("Sync paused: saved log changed. Review each conflicting workout. The original local and server versions are retained on this device.",true))return;
 journalStatus.classList.add("journal-conflict-open");
 const list=document.createElement("div");list.setAttribute("role","group");list.setAttribute("aria-label","Resolve saved workout conflicts");
 const choices=new Map();
 for(const conflict of conflicts){
  const slot=/^(\d+)-(\d+)$/.exec(conflict.key);
  const label=conflict.field==="sessions"?(slot?`Week ${Number(slot[1])+1}, Day ${Number(slot[2])+1}`:`workout ${conflict.key}`):`conditioning entry ${conflict.key}`;
  const details=document.createElement("details"),summary=document.createElement("summary");summary.textContent=`Review ${label}`;details.open=conflicts.length===1;details.append(summary);
  for(const [headingText,value] of [["Saved on server",conflict.remote],["Saved on this device",conflict.local]]){
   const heading=document.createElement("p");heading.textContent=headingText;
   details.append(heading,journalSummaryElement(conflict.field,conflict.key,value,remote));
  }
  const original=journalUnresolved.find(c=>journalSameConflict(c,conflict));
  if(original&&(!journalEqual(original.local,conflict.local)||!journalEqual(original.remote,conflict.remote))){
   const prior=document.createElement("details"),title=document.createElement("summary");title.textContent="Original conflict copies (before later changes)";prior.append(title);
   for(const [headingText,value] of [["Original device version",original.local],["Original server version",original.remote]]){
    const heading=document.createElement("p");heading.textContent=headingText;
    prior.append(heading,journalSummaryElement(conflict.field,conflict.key,value,remote));
   }details.append(prior);
  }
  const warning=document.createElement("p");warning.className="journal-choice-warning";
  warning.textContent="Keep server version uses the server version above and drops this device's version of this workout. Keep device version uses this device's version above and drops the server version of this workout. The dropped version stays only in the local recovery copy on this device.";
  details.append(warning);
  for(const [choice,label] of [["remote","Keep server version"],["local","Keep device version"]]){const b=document.createElement("button");b.type="button";b.textContent=label;b.setAttribute("aria-pressed","false");b.addEventListener("click",()=>{choices.set(conflict,choice);for(const other of details.querySelectorAll("button"))other.setAttribute("aria-pressed",String(other===b));apply.disabled=choices.size!==conflicts.length;});details.append(b);}
  list.append(details);
 }
 const apply=document.createElement("button");apply.type="button";apply.textContent="Apply selected versions";apply.disabled=true;
 apply.addEventListener("click",()=>{
  if(choices.size!==conflicts.length)return;
  const local=journalData(state),resets=Object.keys(pendingJournalResets);
  // Edits made since displaying a choice invalidate the selection; review again.
  if(conflicts.some(c=>!journalEqual(local[c.field]?.[c.key],c.local))){journalContextHeld=false;journalConflict=true;scheduleJournalSync(0);return;}
  const resolved=journalRecovery(journalBase,local,remote,resets);
  if(resolved.conflicts.length!==conflicts.length||resolved.conflicts.some(c=>!conflicts.some(v=>v.field===c.field&&v.key===c.key))){journalContextHeld=false;journalConflict=true;scheduleJournalSync(0);return;}
  // Keep both versions locally, scoped and bounded by the existing cache limit; never transmit this recovery copy.
  const savedCopies=journalResolution?.records??[];
  const reviewed=conflicts.map(c=>{const original=journalUnresolved.find(old=>journalSameConflict(old,c));return original&&(!journalEqual(original.local,c.local)||!journalEqual(original.remote,c.remote))?{...c,original}:c;});
  if(savedCopies.length&&(savedCopies.some(old=>conflicts.some(c=>journalSameConflict(c,old)))||JSON.stringify([...savedCopies,...reviewed]).length>journalConflictLimit)){
   journalStatus.textContent="An earlier copy of this workout is retained. Save that copy before resolving this newer conflict.";
   const download=document.createElement("button");download.type="button";download.textContent="Save earlier conflict copy";
   download.addEventListener("click",()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(journalResolution,null,2)],{type:"application/json"}));const a=document.createElement("a");a.href=url;a.download="CGA-saved-workout-recovery.json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);const confirm=document.createElement("button");confirm.type="button";confirm.textContent="I saved the copy; continue review";confirm.addEventListener("click",()=>{journalResolution=null;if(saveJournalCache()){journalContextHeld=false;journalConflict=true;scheduleJournalSync(0);}});journalStatus.append(confirm);},{once:true});journalStatus.append(download);return;
  }
  if(JSON.stringify(reviewed).length>journalConflictLimit){journalStatus.textContent="Recovery copies exceed this device's safe limit. Your original copies and local edits remain retained. Contact support before continuing.";return;}
  journalResolution={records:[...savedCopies,...reviewed]};journalUnresolved=[];
  for(const c of conflicts){const choice=choices.get(c),value=choice==="local"?c.local:c.remote;if(value===undefined)delete resolved.combined[c.field][c.key];else resolved.combined[c.field][c.key]=structuredClone(value);if(choice==="remote"&&c.field==="sessions")delete pendingJournalResets[c.key];}
  state={...state,...resolved.combined};journalBase=structuredClone(remote);journalRevisionToken=revision;journalAttempts=[];journalConflict=false;journalContextHeld=false;
  if(!saveJournalCache()){journalContextHeld=true;journalStatus.textContent="Recovery not saved to device. Keep this tab open and contact support.";return;}
  scheduleJournalSync(0);
 });list.append(apply);journalStatus.append(list);
}

let journalContextHeld=false;
function journalHold(message,conflict=false){
 journalContextHeld=true;
 journalStatus.classList.add("journal-action");
 if(conflict)journalConflict=true;else journalStatus.classList.remove("journal-conflict-open");
 const stored=saveJournalCache();
 journalStatus.textContent=stored?message+" ":"Sync paused. Keep this tab open; edits could not be saved to device storage. ";
 const support=document.createElement("a");support.href="https://cgaathletics.fit/support";support.textContent="Get help with saved edits.";
 journalStatus.append(support);
 return stored;
}

// Reset workout: a discarded day stays discarded until the server confirms
// the deletion, even across reloads or a slower, older server snapshot.
let pendingJournalResets = {...(journalCache.pendingJournalResets ?? {})};
function queueJournalReset(key) {
  if (!previewMode) pendingJournalResets[key] = (pendingJournalResets[key] ?? 0)+1;
}
let syncTimer;
let syncInFlight = false;
// A4 (#260): a failed save or read keeps the warning in place while the next
// attempt runs, and clears it only when the log reaches "Log synced".
let journalSyncFailed = false;
// A dropped connection, a busy server or a 5xx is retried soon while the page
// is visible, then falls back to the 30-second interval (#295).
const journalRetryDelays = [2000,5000,15000];
let journalRetries = 0;
let renderSyncedJournal = false;
// Consecutive immediate re-syncs triggered by a still-dirty delta. If
// the server keeps normalizing a field the client keeps sending, the
// delta never empties and the header would read "Syncing your log…"
// forever while hammering PATCH (owner report Dec 21 2026). Cap the
// chain; the 30-second interval and the next edit retry as usual.
let syncChain = 0;

function saveJournalCache() {
  if (previewMode) return true;
  if(journalCacheUnreadable){storageAvailable=false;return false;}
  try {
    localStorage.setItem(journalKey, JSON.stringify({state, base:journalBase, legacyImported, pendingJournalResets,revision:journalRevisionToken,conflict:journalConflict,attempts:journalAttempts,resolution:journalResolution,unresolved:journalUnresolved}));
    storageAvailable = true;
    return true;
  } catch {
    storageAvailable = false;
    return false;
  }
}
// PWA update safety (Issue #122): unsaved journal state defers any
// service-worker activation/reload until sync settles.
globalThis.cgaJournalSyncState = () => ({
  syncing: syncInFlight || !!syncTimer,
  pendingResets: Object.keys(pendingJournalResets).length > 0,
  dirty: typeof state !== "undefined" &&
    Object.keys(journalDelta(journalBase, journalData(state))).length > 0,
  storageUnavailable: journalCacheUnreadable || typeof storageAvailable !== "undefined" && !storageAvailable
});
function scheduleJournalSync(delay = 500) {
  clearTimeout(syncTimer);
  syncTimer=undefined;
  if(journalContextHeld)return;
  syncTimer=setTimeout(()=>{syncTimer=undefined;synchronizeJournal();},delay);
}
async function synchronizeJournal() {
  if (previewMode) {
    journalReady = true;
    journalSyncFailed = false;
    journalStatus.classList.remove("journal-conflict-open","journal-action");
    journalStatus.textContent = "Control-room preview — nothing here is saved.";
    return;
  }
  if (syncInFlight||journalContextHeld) return;
  clearTimeout(syncTimer);syncTimer=undefined;
  if(journalCacheUnreadable){
    journalContextHeld=true;storageAvailable=false;
    journalStatus.classList.add("journal-action");
    journalStatus.textContent="Saved edits could not be checked. Nothing has been overwritten. Keep this tab open and contact CGA Support before training. ";
    const support=document.createElement("a");support.href="https://cgaathletics.fit/support";support.textContent="Get help with saved edits.";journalStatus.append(support);
    return;
  }
  syncInFlight = true;
  let responseTimedOut = false;
  let requestTimer;
  try {
    const sent = structuredClone(journalData(state));
    const patch = journalDelta(journalBase,sent);
    const sentResets = {...pendingJournalResets};
    // Delete first; a workout started again after the reset syncs on the next pass.
    for (const key of Object.keys(sentResets)) (patch.sessions ??= {})[key] = null;
    const changed = Object.keys(patch).length > 0;
    // Old same-scope offline caches may reconnect only if their saved
    // base still agrees with the server. Never send unversioned deltas.
    const needsBase=!!journalPageContext&&(!journalRevisionToken||journalConflict);
    const write=changed&&!needsBase;
    if(write&&journalPageContext){const stored=structuredClone(patch);if(!journalAttempts.some(attempt=>journalEqual(attempt,stored))){journalAttempts.push(stored);saveJournalCache();}}
    if (changed || !journalReady){
      const keepWarning=journalSyncFailed||journalConflict||journalStorageFailed()||journalContextHeld;
      if(!keepWarning)journalStatus.classList.remove("journal-conflict-open","journal-action");
      journalStatus.textContent = journalSyncFailed ?
        (journalStorageFailed() ? "Retrying sync. Keep this tab open to protect unsaved edits." : "Retrying sync. Edits are saved on this device.") :
        changed ? "Syncing your log…" : "Loading your saved log…";
    }
    // Abort the network request where Fetch's native Request is available.
    // The deadline also covers the response body and older browser shims.
    const controller = typeof Request === "function" && typeof AbortController === "function" ?
      new AbortController() : null;
    const deadline = new Promise((_,reject) => {
      requestTimer = setTimeout(() => {
        responseTimedOut = true;
        reject(new Error("Journal sync timed out"));
        controller?.abort();
      }, 8000);
    });
    const request = (async () => {
      const response = await fetch("/api/journal", {
        headers:{...journalContextHeaders(),...(write?{"Content-Type":"application/json",...(journalPageContext?{"X-CGA-Journal-Revision":journalRevisionToken}:{})}:{})},
        ...(write?{method:"PATCH",body:JSON.stringify(patch)}:{}),
        cache:"no-store", ...(controller ? {signal:controller.signal} : {})
      });
      if(!response.ok){
        if(response.status===409&&journalPageContext){
          const failure=await response.json().catch(()=>({}));
          const error=new Error("409");error.conflict=failure.code==="JOURNAL_REVISION_CHANGED";error.recovery=failure.code==="WORKOUT_RECOVERY_REQUIRED";error.recoveryInfo=failure.recovery??null;throw error;
        }
        throw new Error(String(response.status));
      }
      const revision=response.headers?.get?.("X-CGA-Journal-Revision")??null;
      if(journalPageContext&&!/^[A-Za-z0-9_-]{43}$/.test(revision??""))throw new Error("Missing journal revision");
      // Preserve actual persisted root stamps; the desired loaded program
      // metadata is added only when computing the next outgoing delta.
      return {data:journalData(await response.json(),false),revision};
    })();
    const response=await Promise.race([request,deadline]),remote=response.data;
    clearTimeout(requestTimer);
    const pending=journalDelta(sent,journalData(state));
    if(needsBase){
      // Include edits made DURING the first GET, not merely those present
      // when it began. Existing dirty cache needs exact records agreement.
      const latest=journalDelta(journalBase,journalData(state));
      const resets=Object.keys(pendingJournalResets);
      const queued=resets.length>0||Object.keys(latest.sessions??{}).length>0||Object.keys(latest.conditioning??{}).length>0;
      if(queued||journalConflict){
        const recovered=journalRecovery(journalBase,journalData(state),remote,resets);
        if(recovered.conflicts.length){showJournalResolution(recovered.conflicts,remote,response.revision);return;}
        const beforeCombined=journalData(state);
        state={...state,...recovered.combined};
        renderSyncedJournal ||= Object.keys(journalDelta(beforeCombined,recovered.combined)).length>0;
        for(const key of resets)if(journalAttempts.some(attempt=>attempt.sessions?.[key]===null)&&!Object.hasOwn(remote.sessions??{},key))delete pendingJournalResets[key];
        journalBase=structuredClone(remote);journalAttempts=[];
        journalRevisionToken=response.revision;journalConflict=false;freshJournalBootstrap=false;
        journalReady=true;saveJournalCache();
        refreshSyncedJournal();
        scheduleJournalSync(0);return;
      }
    }else if(journalPageContext&&!write&&!journalTouchedUnchanged(journalBase,remote,pending)){
      // A concurrent change to a record edited while a read was pending
      // cannot be auto-rebased onto the newer authoritative record.
      journalHold("Sync paused: saved log changed. Local edits are retained on this device.",true);return;
    }
    journalRevisionToken=response.revision;journalConflict=false;freshJournalBootstrap=false;journalAttempts=[];journalRecoveryRetries=0;
    const combined = mergeJournal(remote,pending);
    combined.sessions = {...combined.sessions};
    // An unacknowledged reset wins over an older server snapshot. A workout
    // started again after the reset is kept and syncs once the deletion lands.
    for (const [key,version] of Object.entries(pendingJournalResets)) {
      if (Object.hasOwn(state.sessions ?? {},key)) combined.sessions[key]=structuredClone(state.sessions[key]);
      else delete combined.sessions[key];
      if (write&&sentResets[key]===version&&!Object.hasOwn(remote.sessions??{},key))delete pendingJournalResets[key];
    }
    const more=Object.keys(pendingJournalResets).length>0||Object.keys(journalDelta(remote,journalData(combined))).length>0;
    renderSyncedJournal ||= !journalReady || Object.keys(journalDelta(journalData(state),combined)).length > 0;
    state = {...state,...combined};
    // journalBase must stay a private snapshot of the server journal. If it
    // shared objects with the live state, in-place edits would change the
    // base too, the next sync would compute an empty patch, fetch instead of
    // saving, and overwrite the edits with the older server journal.
    journalBase = structuredClone(remote);
    journalReady = true;
    // Auto-advance (v37, app.js): the first successful sync settles the
    // landing day against the server's journal, in case it moved on
    // another device since this device's cache was written.
    // One-time cleanup (app.js): old-plan days with only a running clock.
    const cleared = typeof cgaClearOldPlanStarts === "function" && cgaClearOldPlanStarts();
    if (cleared) renderSyncedJournal = true;
    settleLanding();
    if (typeof settleStaleWorkouts === "function") settleStaleWorkouts();
    saveJournalCache();
    const chainCapped = (more || cleared) && ++syncChain > 3;
    if (!more && !cleared) syncChain = 0;
    const settled = (!more && !cleared) || chainCapped;
    if (settled) {
      journalSyncFailed = false;
      journalRetries = 0;
      journalStatus.classList.remove("journal-conflict-open","journal-action");
      journalStatus.textContent = "Log synced";
    } else {
      // Still syncing: keep a warning that is already showing until Log synced.
      journalStatus.classList.remove("journal-conflict-open");
      if (journalSyncFailed) journalStatus.classList.add("journal-action");
      else journalStatus.classList.remove("journal-action");
      journalStatus.textContent = "Syncing your log…";
    }
    refreshSyncedJournal();
    if (changed && activeTab() === "trainer") trainerLoad(true);
    if ((more || cleared) && !chainCapped) scheduleJournalSync(Object.keys(pendingJournalResets).length ? 500 : 0);
    // Trophies (v39): once the journal is saved, store any awards its
    // finished sessions have earned (separate store; the journal is not
    // touched). Awards the server cannot yet see are retried next sync.
    else if (typeof syncAchievements === "function") syncAchievements();
  } catch (error) {
    // A 401 means the PIN session is gone (expired or signed out): send the
    // page to the worker's sign-in form. The pathname check keeps this from
    // looping if journal code ever runs on the sign-in page itself.
    if(error.message==="409"&&journalPageContext){
      if(error.conflict){journalConflict=true;saveJournalCache();
       if(++journalRecoveryRetries<=3){scheduleJournalSync(0);return;}
       journalHold("Sync paused: the saved log keeps changing. Your edits are retained. Retry when the other device finishes.",true);
       const retry=document.createElement("button");retry.type="button";retry.textContent="Retry saved edits";retry.onclick=()=>{journalRecoveryRetries=0;journalContextHeld=false;scheduleJournalSync(0);};journalStatus.append(retry);return;}
      if(error.recovery){
       const info=error.recoveryInfo;
       if(info&&Number.isFinite(info.week)&&Number.isFinite(info.day)){
        if(!journalHold(`Finish or reset ${info.name??info.program} Week ${info.week+1}, Day ${info.day+1} before starting another. Local edits are retained on this device.`))return;
        if(info.href){const link=document.createElement("a");link.href=info.href;link.textContent=" Open that workout to finish or reset it.";journalStatus.append(link);}
        return;
       }
       journalHold("Finish an existing unfinished workout before starting another. Local edits are retained on this device.");return;
      }
      journalHold("Training context changed. Return to the same account and program; local edits are retained on this device.");
      return;
    }
    if(error.message==="401"&&journalPageContext){
      journalHold("Sign-in expired. Local edits are retained on this device.");
      const link=document.createElement("a");link.href="/signin";link.textContent=" Sign in again.";journalStatus.append(link);
      return;
    }
    if (error.message === "401" && window.location.pathname !== "/signin" && !journalPageContext) {
      window.location.assign("/signin");
    }
    journalSyncFailed = true;
    journalStatus.classList.remove("journal-conflict-open");
    journalStatus.classList.add("journal-action");
    journalStatus.textContent = error.message === "401" ?
      "Sign in again to sync your log." : storageAvailable ?
      "Sync paused. Edits are saved on this device." : "Sync unavailable. Keep this tab open to protect unsaved edits.";
    if (responseTimedOut && !document.hidden) scheduleJournalSync(5000);
    else if (!document.hidden && journalRetries < journalRetryDelays.length && !/^(?!429)4\d\d$/.test(error.message))
      scheduleJournalSync(journalRetryDelays[journalRetries++]);
  } finally {
    clearTimeout(requestTimer);
    syncInFlight = false;
  }
}
function refreshSyncedJournal() {
  if (!renderSyncedJournal || document.activeElement?.matches("#view input, #view textarea, #view select, #view button, #view summary, #view a")) return;
  // An open panel, the Coach sheet or a drag keeps its screen (#295); the
  // redraw runs once when it closes.
  if (globalThis.cgaInteractions?.busy()) return;
  renderSyncedJournal = false;
  const focused = document.activeElement;
  const selector = focused?.id ? "#" + CSS.escape(focused.id) :
    focused?.hasAttribute("data-next-set") ?
      `[data-row-log-key="${CSS.escape(focused.closest(".set-card").dataset.rowLogKey)}"][data-row-set="${focused.closest(".set-card").dataset.rowSet}"] [data-next-set]` :
    focused?.dataset.week !== undefined ? '[data-week="' + focused.dataset.week + '"]' :
    focused?.dataset.day !== undefined ? '[data-day="' + focused.dataset.day + '"]' : null;
  const redraw = globalThis.cgaInteractions?.keepScroll ?? (run => run());
  if (!redraw(renderWorkoutView)) renderSyncedJournal = true;
  if (selector && !focused.isConnected) view.querySelector(selector)?.focus({preventScroll:true});
}
function importLegacyJournal() {
  const previous = readLegacyJournal();
  if (!journalReady || legacyImported || !previous) return;
  state = {...state,...mergeJournal(previous,journalData(state))};
  legacyImported = true;
  persist();
  scheduleJournalSync(0);
  render();
  notify("Earlier entries imported. Existing synced entries take priority.");
}

document.addEventListener("click",event=>{
 const link=event.target?.closest?.('a[href="/programs"]');
 if(!link||!journalPageContext||previewMode)return;
 const live=typeof state!=="undefined"&&Object.values(state.sessions??{}).some(r=>r&&!r.finished&&(
  r.workoutStartedAt!=null||r.workoutPausedAt!=null||r.workoutElapsedMs!=null||r.circuitStartedAt!=null||r.circuitElapsedMs!=null||
  Object.values(r.sets??{}).some(group=>group&&Object.keys(group).length)));
 const sync=globalThis.cgaJournalSyncState();
 if(live||sync.syncing||sync.dirty||sync.pendingResets||sync.storageUnavailable||journalContextHeld){
  event.preventDefault();journalStatus.classList.remove("journal-conflict-open");journalStatus.classList.add("journal-action");journalStatus.textContent="Finish or reset your workout and sync saved edits before switching programs.";
 }
});
window.addEventListener("online", () => scheduleJournalSync(0));
window.addEventListener("focus", () => scheduleJournalSync(0));
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) scheduleJournalSync(0);
});
document.addEventListener("focusout", () => {
  if (renderSyncedJournal) setTimeout(refreshSyncedJournal,0);
});
setInterval(() => {
  if (!document.hidden) synchronizeJournal();
},30000);

// A2 (#260): during a workout, header.top (which holds #journal-status) is
// hidden and the finish screen covers the page. Every status that needs the
// member to act therefore also appears as a short notice in a body-level dock:
// at the top of the page during the workout, or just below the finish heading
// and close button on the finish screen. Tapping the notice opens the full
// warning or conflict review in place. Routine statuses ("Log synced") stay in
// the header and never open the dock.
const journalHeaderSlot = journalStatus.parentElement;
let journalDock = null, journalNoticeButton = null, journalNoticeLabel = null, journalPanel = null;
let journalNoticeExpanded = false, journalNoticeHostEl = null, journalNoticeQueued = false;

function journalActionNeeded() {
  return journalStatus.classList.contains("journal-action") || journalContextHeld;
}
function journalStorageFailed() {
  if (journalCacheUnreadable) return true;
  try { return typeof storageAvailable !== "undefined" && storageAvailable === false; } catch { return false; }
}
function journalNoticeText() {
  const text = journalStatus.textContent;
  if (journalConflict || journalStatus.classList.contains("journal-conflict-open")) return "Saved log changed — tap to review";
  if (journalStorageFailed() || text.includes("Keep this tab open")) return "Edits not saved on this device — tap for details";
  if (/Sign-in expired|Sign in again/i.test(text)) return "Sign-in expired — tap for details";
  if (/context changed/i.test(text)) return "Training context changed — tap for details";
  if (/Retrying sync/i.test(text)) return "Retrying sync — tap for details";
  if (/Sync paused/i.test(text)) return "Sync paused — tap for details";
  return "Log needs attention — tap for details";
}
globalThis.cgaJournalActionInfo = () => ({
  active: journalActionNeeded(),
  storageFailed: journalStorageFailed(),
  conflict: journalConflict || journalStatus.classList.contains("journal-conflict-open"),
  retrying: journalSyncFailed
});
globalThis.cgaJournalStorageFailed = journalStorageFailed;
globalThis.cgaJournalFinishCopy = () => {
  const info = globalThis.cgaJournalActionInfo();
  if (!info.active) {
    const sync = typeof globalThis.cgaJournalSyncState === "function" ? globalThis.cgaJournalSyncState() : null;
    // Say saved only when there are no unsynced edits and no save is running.
    if (sync && (sync.syncing || sync.dirty || sync.pendingResets)) return {
      eyebrow: "⏳ Saving your log",
      saved: "Workout finished on this device and saving to your journal. Tap ✕ to close."
    };
    return {eyebrow: "✓ Saved to your log", saved: "Session saved and syncing to your journal. Tap ✕ to close."};
  }
  if (info.storageFailed) return {
    eyebrow: "⚠ Not saved to device storage",
    saved: "Workout finished but not saved on this device and not yet synced. Keep this tab open; edits could not be saved to device storage."
  };
  return {
    eyebrow: "⚠ Not synced",
    saved: "Workout saved on this device only and not yet synced. Tap ✕ to close."
  };
};
globalThis.cgaJournalFlagStorageFailure = () => {
  if (!journalActionNeeded()) {
    journalStatus.classList.remove("journal-conflict-open");
    journalStatus.classList.add("journal-action");
    journalStatus.textContent = "Sync unavailable. Keep this tab open to protect unsaved edits.";
  }
  queueJournalNotice();
};

function journalFinishMode() {
  return document.body.classList.contains("cga-end-summary") || document.body.classList.contains("cga-end-notes");
}
function journalNoticeHost() {
  if (journalFinishMode()) {
    const screen = document.querySelector("#cga-end-screen");
    if (!screen) return null;
    // On both finish steps the notice sits in the scroll flow below the
    // heading and above the cards or notes textarea. It takes its own space,
    // so one- and two-line text can never cover a card, field or control.
    return screen.querySelector(".cga-end-scroll") || screen.querySelector(".cga-end-inner") || screen;
  }
  if (document.body.classList.contains("cga-takeover") || document.body.classList.contains("cga-lookback")) return document.body;
  return null;
}
function createJournalDock() {
  if (journalDock) return journalDock;
  journalDock = document.createElement("div");
  journalDock.id = "journal-action-dock";
  journalDock.hidden = true;
  journalNoticeButton = document.createElement("button");
  journalNoticeButton.type = "button";
  journalNoticeButton.id = "journal-action-notice";
  journalNoticeButton.setAttribute("aria-expanded", "false");
  journalNoticeButton.setAttribute("aria-controls", "journal-status");
  journalNoticeLabel = document.createElement("span");
  journalNoticeLabel.id = "journal-action-notice-text";
  journalNoticeLabel.setAttribute("role", "status");
  const cue = document.createElement("span");
  cue.className = "journal-notice-cue";
  cue.setAttribute("aria-hidden", "true");
  cue.textContent = "▾";
  journalNoticeButton.append(journalNoticeLabel, cue);
  journalNoticeButton.addEventListener("click", () => {
    journalNoticeExpanded = !journalNoticeExpanded;
    syncJournalNotice();
  });
  journalPanel = document.createElement("div");
  journalPanel.id = "journal-action-panel";
  journalPanel.hidden = true;
  journalDock.append(journalNoticeButton, journalPanel);
  document.body.insertBefore(journalDock, document.body.firstChild);
  return journalDock;
}
function journalRestoreStatus() {
  if (journalHeaderSlot && journalStatus.parentElement !== journalHeaderSlot) journalHeaderSlot.append(journalStatus);
}
function updateFinishJournalCopy() {
  const screen = document.querySelector("#cga-end-screen.cga-end-summary");
  if (!screen) return;
  const copy = globalThis.cgaJournalFinishCopy();
  const eyebrow = screen.querySelector(".cga-end-eyebrow");
  if (eyebrow && eyebrow.textContent !== copy.eyebrow) eyebrow.textContent = copy.eyebrow;
  const saved = screen.querySelector(".cga-end-saved");
  if (saved && saved.textContent !== copy.saved) saved.textContent = copy.saved;
}
function syncJournalNotice() {
  const active = journalActionNeeded();
  document.body.classList.toggle("journal-action-active", active);
  updateFinishJournalCopy();
  const host = active ? journalNoticeHost() : null;
  if (!active || !host) {
    if (journalDock) journalDock.hidden = true;
    journalNoticeExpanded = false;
    journalNoticeHostEl = null;
    journalRestoreStatus();
    return;
  }
  const dock = createJournalDock();
  const finishFlowMode = journalFinishMode();
  if (journalNoticeHostEl !== host) { journalNoticeExpanded = false; journalNoticeHostEl = host; }
  if (finishFlowMode) {
    if (dock.parentElement !== host) host.prepend(dock);
  } else if (dock.parentElement !== document.body) {
    document.body.insertBefore(dock, document.body.firstChild);
  }
  dock.hidden = false;
  const label = journalNoticeText();
  if (journalNoticeLabel.textContent !== label) journalNoticeLabel.textContent = label;
  journalNoticeButton.setAttribute("aria-expanded", String(journalNoticeExpanded));
  if (journalNoticeExpanded) {
    if (journalPanel.hidden) journalPanel.hidden = false;
    if (journalStatus.parentElement !== journalPanel) journalPanel.append(journalStatus);
  } else {
    if (!journalPanel.hidden) journalPanel.hidden = true;
    journalRestoreStatus();
  }
}
function queueJournalNotice() {
  if (journalNoticeQueued) return;
  journalNoticeQueued = true;
  const run = () => { journalNoticeQueued = false; syncJournalNotice(); };
  if (typeof requestAnimationFrame === "function") requestAnimationFrame(run);
  else setTimeout(run, 0);
}
function journalNoticeRelevant(node) {
  if (!node || node.nodeType !== 1) return false;
  return node.id === "cga-end-screen" || node.id === "journal-action-dock" || node.id === "journal-status" ||
    node.classList?.contains("cga-end-scroll") || !!node.querySelector?.("#cga-end-screen,#journal-action-dock,#journal-status");
}
const journalNoticeObserver = new MutationObserver(records => {
  for (const record of records) {
    if (record.type === "attributes") { queueJournalNotice(); return; }
    if (record.type === "childList") {
      if (journalNoticeRelevant(record.target)) { queueJournalNotice(); return; }
      for (const node of [...record.addedNodes, ...record.removedNodes])
        if (journalNoticeRelevant(node)) { queueJournalNotice(); return; }
    }
  }
});
journalNoticeObserver.observe(journalStatus, {attributes: true, childList: true, subtree: true, characterData: true});
journalNoticeObserver.observe(document.body, {attributes: true, attributeFilter: ["class"]});
journalNoticeObserver.observe(document.body, {childList: true, subtree: true});
window.addEventListener("resize", queueJournalNotice);
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", queueJournalNotice);
else queueJournalNotice();

const journalAccount = document.querySelector('meta[name="journal-account"]').content;
// Control-room previews carry a preview-mode meta (the worker adds it to
// preview shells only): the journal then lives entirely in memory —
// seeded by the preview's boot script, never read from or written to
// localStorage or /api/journal — so grazing a template can neither show
// nor change any account's real log.
const previewMode = document.querySelector('meta[name="preview-mode"]') !== null;
const journalKey = "triphasic-training-journal-v2:" + journalAccount;
const legacyJournalKey = "triphasic-training-log-v1";
const journalStatus = document.querySelector("#journal-status");
const emptyJournal = () => ({sessions:{}, conditioning:{}});
const journalObject = value => value !== null && typeof value === "object" && !Array.isArray(value);

function readJournalCache() {
  if (previewMode) return window.__PREVIEW_SEED__ ?? {};
  try {
    return JSON.parse(localStorage.getItem(journalKey)) ?? {};
  } catch {
    return {};
  }
}
function readLegacyJournal() {
  if (previewMode) return null;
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
// PRIME terminals are independent from workout sessions/history and immutable
// per existing journal slot. No extra storage key, sync endpoint or timer.
// Mirrors the reviewed planner's exact work/recovery phase families. Early
// records can skip work but cannot skip mandatory preceding recovery. These
// are timer feasibility checks, never evidence of physical exercise.
function cgaPrimeTimingPossible(value) {
  const {type,selectedMinutes:n,intensity,workSeconds:w,recoverySeconds:r,elapsedSeconds,status}=value;
  if(status==="complete"?elapsedSeconds!==n*60:elapsedSeconds>=n*60)return false;
  function matches(pairs){
    let work=0,recovery=0;
    for(const [nextWork,nextRecovery] of pairs){
      work+=nextWork;
      if(status==="early"&&w<=work&&r>=recovery&&r<=recovery+nextRecovery)return true;
      recovery+=nextRecovery;
    }
    return status==="complete"&&w===work&&r===recovery;
  }
  function visit(middle,pairs,bursts,conservative){
    if(middle===n-2)return matches([...pairs,[20,40]]);
    if(visit(middle+1,[...pairs,conservative?[20,40]:[30,30]],bursts,conservative))return true;
    return type==="IGNITE"&&intensity!=="Low"&&bursts<2&&
      visit(middle+1,[...pairs,[20,10],[20,10]],bursts+1,conservative);
  }
  return visit(0,[[30,30]],0,false)||
    (type==="FLOW"&&intensity==="Low"&&n===5&&visit(0,[[30,30]],0,true));
}
function cgaPrimerTerminal(value) {
  return journalObject(value) && Object.keys(value).length===8 &&
    ["FLOW","ACTIVATE","IGNITE"].includes(value.type) &&
    ["Low","Medium","Hard"].includes(value.intensity) &&
    Number.isInteger(value.selectedMinutes)&&value.selectedMinutes>=5&&value.selectedMinutes<=10 &&
    [value.workSeconds,value.recoverySeconds,value.elapsedSeconds].every(x=>Number.isInteger(x)&&x>=0&&x<=600) &&
    value.workSeconds+value.recoverySeconds===value.elapsedSeconds && value.elapsedSeconds<=value.selectedMinutes*60 &&
    value.workSeconds<=value.selectedMinutes*30+10 && value.recoverySeconds<=value.selectedMinutes*40 &&
    ["complete","early"].includes(value.status)&&cgaPrimeTimingPossible(value) &&
    ["unknown","low","mid","high"].includes(value.readinessBand)&&(value.readinessBand==="high"||value.intensity==="Low") &&
    ["type","selectedMinutes","intensity","workSeconds","recoverySeconds","elapsedSeconds","status","readinessBand"].every(k=>Object.hasOwn(value,k));
}
const cgaPrimerSlot=key=>/^(?:[0-9]|[1-3][0-9]|4[0-7])-[0-4]$/.test(key);
function cgaPrimerMap(value) {
  return Object.fromEntries(Object.entries(journalObject(value)?value:{}).filter(([key,record])=>cgaPrimerSlot(key)&&cgaPrimerTerminal(record)));
}
const cgaPrimerSyncEnabled=()=>typeof CGAPrimeCatalog!=="undefined"&&CGAPrimeCatalog.releaseReady===true;
// Never persisted, and every ordinary authenticated journal refresh replaces
// this snapshot (missing/malformed headers or failed requests clear it).
let cgaPrimeJournalSafety=null;
function cgaPrimeSafetyFrom(response){
  if(!cgaPrimerSyncEnabled())return null;
  try{
    const v=JSON.parse(response.headers.get("X-CGA-Prime-Safety"));
    if(v?.ok!==true||Object.keys(v).length!==5||typeof v.accountBusy!=="boolean"||
      typeof v.coachCleared!=="boolean"||typeof v.over45!=="boolean"||
      v.rpeCap!==(v.over45&&!v.coachCleared?7:10))return null;
    return Object.freeze({...v,seenAt:Date.now()});
  }catch{return null;}
}
function cgaPrimeFreshAuthority() {
  const s=cgaPrimeJournalSafety;
  return s&&Date.now()>=s.seenAt&&Date.now()-s.seenAt<=45000?s:null;
}
function journalData(value) {
  const data = {sessions:value.sessions ?? {}, conditioning:value.conditioning ?? {}};
  const primers=cgaPrimerMap(value.primers);
  if(Object.keys(primers).length)data.primers=primers;
  // Program stamps (v23): the saved journal carries the loaded program
  // module's name and version, so the backend record always says which
  // program produced it. The stamps ride the normal sync delta — a
  // journal stored before stamping gains them on its next sync — and the
  // worker validator accepts exactly these two optional string fields.
  const meta = typeof programMeta !== "undefined" ? programMeta : null;
  const program = meta?.program ?? value.program;
  const programVersion = meta?.version ?? value.programVersion;
  if (typeof program === "string" && program) data.program = program;
  if (typeof programVersion === "string" && programVersion) data.programVersion = programVersion;
  return data;
}
function journalDelta(before, after) {
  const patch = {};
  for (const key of Object.keys(before)) {
    if (key!=="primers"&&!Object.hasOwn(after,key)) patch[key] = null;
  }
  for (const [key,value] of Object.entries(after)) {
    const prior = Object.hasOwn(before,key) ? before[key] : undefined;
    if(key==="primers") {
      if(cgaPrimerSyncEnabled()) {
        const existing=cgaPrimerMap(prior), incoming=cgaPrimerMap(value);
        const additions=Object.fromEntries(Object.entries(incoming).filter(([slot])=>!Object.hasOwn(existing,slot)));
        if(Object.keys(additions).length)patch.primers=additions;
      }
    } else if (key === "preFlight" && journalObject(value)) {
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
    if(key==="primers") {
      // Read back the server winner when two devices attempt one terminal.
      const prior=cgaPrimerMap(merged[key]), additions=cgaPrimerMap(value);
      merged[key]={...additions,...prior};
    } else if (value === null) delete merged[key];
    else if (key === "preFlight" && journalObject(value)) merged[key] = structuredClone(value);
    else if (journalObject(value)) merged[key] = mergeJournal(journalObject(merged[key]) ? merged[key] : {}, value);
    else merged[key] = value;
  }
  return merged;
}
const journalCache = readJournalCache();
let journalBase = journalCache.base ?? emptyJournal();
let legacyImported = !!journalCache.legacyImported;
let journalReady = false;
// Reset workout: a discarded day stays discarded until the server confirms
// the deletion, even across reloads or a slower, older server snapshot.
let pendingJournalResets = {...(journalCache.pendingJournalResets ?? {})};
function queueJournalReset(key) {
  if (!previewMode) pendingJournalResets[key] = (pendingJournalResets[key] ?? 0)+1;
}
let syncTimer;
let syncInFlight = false;
let renderSyncedJournal = false;
// Consecutive immediate re-syncs triggered by a still-dirty delta. If
// the server keeps normalizing a field the client keeps sending, the
// delta never empties and the header would read "Syncing your log…"
// forever while hammering PATCH (owner report Dec 21 2026). Cap the
// chain; the 30-second interval and the next edit retry as usual.
let syncChain = 0;

function saveJournalCache() {
  if (previewMode) return true;
  try {
    localStorage.setItem(journalKey, JSON.stringify({state, base:journalBase, legacyImported, pendingJournalResets}));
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
  storageUnavailable: typeof storageAvailable !== "undefined" && !storageAvailable
});
function scheduleJournalSync(delay = 500) {
  clearTimeout(syncTimer);
  syncTimer = setTimeout(synchronizeJournal, delay);
}
async function synchronizeJournal() {
  if (previewMode) {
    journalReady = true;
    journalStatus.textContent = "Control-room preview — nothing here is saved.";
    return;
  }
  if (syncInFlight) return;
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
    if (changed || !journalReady) journalStatus.textContent = changed ? "Syncing your log…" : "Loading your saved log…";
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
        ...(changed ? {
          method:"PATCH", headers:{"Content-Type":"application/json"}, body:JSON.stringify(patch)
        } : {}),
        cache:"no-store", ...(controller ? {signal:controller.signal} : {})
      });
      if (!response.ok) throw new Error(String(response.status));
      return {data:journalData(await response.json()),primeSafety:cgaPrimeSafetyFrom(response)};
    })();
    const {data:remote,primeSafety}=await Promise.race([request,deadline]);
    // Refresh the card when safety changes even if journal data did not.
    const authorityChanged=JSON.stringify(cgaPrimeJournalSafety && {...cgaPrimeJournalSafety,seenAt:0})!==
      JSON.stringify(primeSafety && {...primeSafety,seenAt:0});
    cgaPrimeJournalSafety=primeSafety;
    if(authorityChanged)renderSyncedJournal=true;
    clearTimeout(requestTimer);
    const pending = journalDelta(sent,journalData(state));
    const combined = mergeJournal(remote,pending);
    combined.sessions = {...combined.sessions};
    // An unacknowledged reset wins over an older server snapshot. A workout
    // started again after the reset is kept and syncs once the deletion lands.
    for (const [key,version] of Object.entries(pendingJournalResets)) {
      if (Object.hasOwn(state.sessions ?? {},key)) combined.sessions[key]=structuredClone(state.sessions[key]);
      else delete combined.sessions[key];
      if (sentResets[key]===version && !Object.hasOwn(remote.sessions ?? {},key)) delete pendingJournalResets[key];
    }
    const more = Object.keys(pendingJournalResets).length>0 || Object.keys(journalDelta(remote,combined)).length>0;
    renderSyncedJournal ||= !journalReady || Object.keys(journalDelta(journalData(state),combined)).length > 0;
    state = {...state,...combined};
    // The server may decline a stale primer because its workout is active.
    // Absence is authoritative; do not retain/resend that attempted entry.
    if(Object.hasOwn(sent,"primers")||Object.hasOwn(remote,"primers")||Object.hasOwn(pending,"primers"))state.primers=combined.primers??{};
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
    journalStatus.textContent = (more || cleared) && !chainCapped ? "Syncing your log…" : "Log synced";
    refreshSyncedJournal();
    if (changed && activeTab() === "trainer") trainerLoad(true);
    if ((more || cleared) && !chainCapped) scheduleJournalSync(Object.keys(pendingJournalResets).length ? 500 : 0);
    // Trophies (v39): once the journal is saved, store any awards its
    // finished sessions have earned (separate store; the journal is not
    // touched). Awards the server cannot yet see are retried next sync.
    else if (typeof syncAchievements === "function") syncAchievements();
  } catch (error) {
    cgaPrimeJournalSafety=null;
    // A 401 means the PIN session is gone (expired or signed out): send the
    // page to the worker's sign-in form. The pathname check keeps this from
    // looping if journal code ever runs on the sign-in page itself.
    if (error.message === "401" && window.location.pathname !== "/signin") {
      window.location.assign("/signin");
    }
    journalStatus.textContent = error.message === "401" ?
      "Sign in again to sync your log." : storageAvailable ?
      "Sync paused. Edits are saved on this device." : "Sync unavailable. Keep this tab open to protect unsaved edits.";
    if (responseTimedOut && !document.hidden) scheduleJournalSync(5000);
  } finally {
    clearTimeout(requestTimer);
    syncInFlight = false;
  }
}
function refreshSyncedJournal() {
  if (!renderSyncedJournal || (typeof CGAPrimeSession!=="undefined"&&CGAPrimeSession.isBlocking()) || document.activeElement?.matches("#view input, #view textarea, #view select, #view button, #view summary, #view a")) return;
  renderSyncedJournal = false;
  const focused = document.activeElement;
  const selector = focused?.id ? "#" + CSS.escape(focused.id) :
    focused?.hasAttribute("data-next-set") ?
      `[data-row-log-key="${CSS.escape(focused.closest(".set-card").dataset.rowLogKey)}"][data-row-set="${focused.closest(".set-card").dataset.rowSet}"] [data-next-set]` :
    focused?.dataset.week !== undefined ? '[data-week="' + focused.dataset.week + '"]' :
    focused?.dataset.day !== undefined ? '[data-day="' + focused.dataset.day + '"]' : null;
  if (!renderWorkoutView()) renderSyncedJournal = true;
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

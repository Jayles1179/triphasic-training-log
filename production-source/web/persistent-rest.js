// CGA persistent rest clock — deterministic state only. No intervals, DOM,
// audio, member records, network writes or journal mutations here. The host
// owns its single ticker, invokes transitions at actual workout boundaries,
// and validates restore against the current authenticated program journal.
const cgaRestClock = (() => {
  const VERSION=1, PREFIX="cga-rest-clock-v1:", MAX_MS=30*60*1000, MIN_MS=1000;
  const stamp=n=>Number.isSafeInteger(n)&&n>=0;
  const scopePart=s=>typeof s==="string"&&/^[A-Za-z0-9_.:@-]{1,128}$/.test(s);
  const scopeKey=(account,program,options=null)=>!options?.preview&&scopePart(account)&&scopePart(program)
    ? PREFIX+encodeURIComponent(account)+":"+encodeURIComponent(program) : null;
  function validScopeKey(key) {
    if(typeof key!=="string"||!key.startsWith(PREFIX))return false;
    try {
      const parts=key.slice(PREFIX.length).split(":");
      return parts.length===2&&scopeKey(decodeURIComponent(parts[0]),decodeURIComponent(parts[1]))===key;
    } catch {return false;}
  }
  function parseKey(key,session) {
    if (typeof key!=="string" || typeof session!=="string" ||
        !/^\d{1,2}-\d{1,2}$/.test(session) || !key.startsWith(session+":") || key.length>250) return null;
    const tail=key.slice(session.length+1), cut=tail.lastIndexOf(":");
    if(cut<1)return null;
    const logKey=tail.slice(0,cut), index=tail.slice(cut+1);
    return /^[A-Za-z0-9_.:-]{1,200}$/.test(logKey)&&/^\d{1,3}$/.test(index)&&Number(index)<200
      ? {logKey,index:String(Number(index))}:null;
  }
  const duration=ms=>stamp(ms)&&ms>=MIN_MS&&ms<=MAX_MS;
  const positiveRemaining=ms=>stamp(ms)&&ms>0&&ms<=MAX_MS;
  const clamp=ms=>Math.min(MAX_MS,Math.max(MIN_MS,Math.round(ms)));
  // Keep only whitelisted scalar timing fields in browser storage. Never
  // persist a label, exercise text, account profile, RPE, weight or reps.
  function validated(raw) {
    if(!raw||raw.version!==VERSION||!parseKey(raw.key,raw.session)||
      !duration(raw.prescribedMs)||!stamp(raw.updatedAt)||
      !["running","paused","finished"].includes(raw.status))return null;
    const {status,end,remainingMs,pauseReason,updatedAt}=raw;
    if(status==="running"&&(!stamp(end)||end<=updatedAt||end-updatedAt>MAX_MS||remainingMs!==null||pauseReason!==null))return null;
    if(status==="paused"&&(end!==null||!positiveRemaining(remainingMs)||!["manual","workout"].includes(pauseReason)))return null;
    if(status==="finished"&&(end!==null||remainingMs!==0||pauseReason!==null))return null;
    return {version:VERSION,key:raw.key,session:raw.session,prescribedMs:raw.prescribedMs,status,
      end,remainingMs,pauseReason,updatedAt};
  }
  function start(key,session,seconds,now=Date.now(),current=null) {
    if(!parseKey(key,session)||!Number.isFinite(seconds)||!duration(seconds*1000)||!stamp(now)||!stamp(now+seconds*1000))return null;
    // Repeated Done/rest-start for the same ongoing set cannot restart it,
    // but a finished rest is complete: completing that set again starts a
    // new full prescribed rest.
    const existing=validated(current);
    if(existing?.key===key&&(existing.status==="running"||existing.status==="paused"))return existing;
    return validated({version:VERSION,key,session,prescribedMs:seconds*1000,status:"running",
      end:now+seconds*1000,remainingMs:null,pauseReason:null,updatedAt:now});
  }
  function remaining(timer,now=Date.now()) {
    const t=validated(timer);
    if(!t||!stamp(now))return 0;
    if(t.status==="paused")return t.remainingMs;
    if(t.status==="finished")return 0;
    // A wall-clock move backwards must not create an unbounded rest.
    return Math.min(t.end-t.updatedAt,Math.max(0,t.end-Math.max(now,t.updatedAt)));
  }
  function tick(timer,now=Date.now()) {
    const t=validated(timer);
    if(!t||!stamp(now))return {timer:t,expiredNow:false};
    if(t.status!=="running")return {timer:t,expiredNow:false};
    // A backward wall-clock jump pauses with the last persisted balance.
    // It can be resumed explicitly without waiting for the old clock.
    if(now<t.updatedAt)return {timer:{...t,status:"paused",end:null,
      remainingMs:t.end-t.updatedAt,pauseReason:"manual",updatedAt:now},expiredNow:false};
    if(remaining(t,now)>0)return {timer:{...t,updatedAt:now},expiredNow:false};
    return {timer:{...t,status:"finished",end:null,remainingMs:0,pauseReason:null,updatedAt:now},expiredNow:true};
  }
  // Both observation and user-action transitions report the expiry edge.
  // A pause/reset click exactly at zero must not silently consume the cue.
  function mutate(timer,action,now=Date.now(),value) {
    const {timer:t,expiredNow}=tick(timer,now);
    const result=next=>({timer:next,expiredNow});
    if(!t||!stamp(now))return result(t);
    const clock=Math.max(now,t.updatedAt);
    const ms=remaining(t,clock);
    const running=amount=>validated({...t,status:"running",end:clock+amount,
      remainingMs:null,pauseReason:null,updatedAt:clock});
    const paused=(amount,reason)=>validated({...t,status:"paused",end:null,remainingMs:amount,pauseReason:reason,updatedAt:clock});
    if(action==="pause"){
      if(t.status!=="running")return result(t);
      return result(paused(ms,value==="workout"?"workout":"manual"));
    }
    if(action==="resume"){
      if(t.status!=="paused")return result(t);
      // A workout resume must not undo a manual rest pause, and a manual
      // rest resume must not silently undo an active workout pause.
      if((value==="workout")!==(t.pauseReason==="workout"))return result(t);
      return result(running(ms));
    }
    if(action==="reset"){
      if(t.status==="running")return result(running(t.prescribedMs));
      return result(paused(t.prescribedMs,t.pauseReason??"manual"));
    }
    if(action==="adjust"||action==="retarget"){
      if(t.status==="finished"||!Number.isSafeInteger(value)||Math.abs(value)>MAX_MS||
          (action==="retarget"&&!duration(value)))return result(t);
      const amount=clamp(action==="adjust"?ms+value:value);
      return result(t.status==="running"?running(amount):paused(amount,t.pauseReason));
    }
    return result(t);
  }
  function save(key,timer,storage,options=null) {
    if(options?.preview||!validScopeKey(key))return false;
    try {
      const local=storage??localStorage;
      if(timer==null)local.removeItem(key);
      else {
        const clean=validated(timer);
        if(!clean)return false;
        local.setItem(key,JSON.stringify(clean));
      }
      return true;
    } catch {return false;}
  }
  function restore(key,sessions,now=Date.now(),storage,options=null) {
    // Do not delete a valid rest just because the journal has not loaded.
    if(options?.preview||!validScopeKey(key)||!sessions||typeof sessions!=="object"||!stamp(now))return null;
    try {
      const local=storage??localStorage;
      const stored=local.getItem(key);
      if(stored==null)return null;
      let t=validated(JSON.parse(stored));
      const record=t&&Object.hasOwn(sessions,t.session)?sessions[t.session]:null;
      const slot=t&&parseKey(t.key,t.session), sets=record?.sets;
      const rows=slot&&sets&&Object.hasOwn(sets,slot.logKey)?sets[slot.logKey]:null;
      const row=slot&&rows&&Object.hasOwn(rows,slot.index)?rows[slot.index]:null;
      if(!t||!record||record.finished||row?.done!==true||row.skipped===true){
        save(key,null,local);return null;
      }
      // A journaled workout pause may have landed before a rest-state
      // save. Reconcile from the authoritative pause timestamp, not the
      // reopening time. Only the host's explicit workout resume restarts
      // a workout-paused rest; a manually paused rest stays frozen.
      if(t.status==="running"&&stamp(record.workoutPausedAt)&&!record.workoutStartedAt){
        t=mutate(t,"pause",Math.min(now,Math.max(t.updatedAt,record.workoutPausedAt)),"workout").timer;
      }
      // A timer which expired away is displayed complete; persistence
      // consumes that boundary silently so reload cannot replay stale cues.
      t=tick(t,now).timer;
      save(key,t,local);
      return t;
    } catch {
      // Corrupt input or unavailable storage never touches the journal or
      // prevents training. Malformed cache bytes are discarded best effort.
      save(key,null,storage);return null;
    }
  }
  return Object.freeze({scopeKey,start,remaining,tick,mutate,validated,save,restore,MAX_MS,MIN_MS});
})();

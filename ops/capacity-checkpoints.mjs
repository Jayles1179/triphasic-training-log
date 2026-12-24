// Deterministic checkpoint consumer; no live adapter or dispatcher enabled.
import { triage } from "./capacity-triage.mjs";
// The trusted adapter is responsible for authenticated,
// current GitHub refs, verified issue/comment authors and approved #245 evaluation.
// Neither caller booleans nor issue body text constitute authority.
const ms = x => typeof x === 'string' && x.endsWith('Z') ? Date.parse(x) : NaN;
const sha = x => /^[0-9a-f]{40}$/.test(x ?? '');
const paths = p => Array.isArray(p) && p.length && p.every(x=>typeof x==='string' && x && !x.startsWith('/') && !x.includes('..') && !/[?\[\]{}!\\]/.test(x));
const prefix = x=>x.split('*')[0].replace(/\/$/,'');
const overlap=(a,b)=>!paths(a)||!paths(b)||a.some(x=>b.some(y=>prefix(x).startsWith(prefix(y))||prefix(y).startsWith(prefix(x))));
const matching=(a,b)=>a?.issue===b.issue&&a?.branch===b.branch&&a?.head===b.head;
const fresh=(d,now)=>Number.isFinite(ms(d))&&ms(d)<=now&&now-ms(d)<=3600000;
const denied=(reason)=>({ok:false,reason});
// Ren and Kilo are aliases of the shared builder lane; a lane cannot
// count as an independent reviewer or alternative to itself.
const actors=new Map([['Freebuff','Freebuff'],['Claude','Claude'],['Ren','Ren+Kilo'],['Kilo','Ren+Kilo'],['Ren+Kilo','Ren+Kilo'],['Codex','Codex'],['Muse','ChatGPT'],['ChatGPT','ChatGPT'],['ChatGPT/Muse','ChatGPT'],['Antigravity','Antigravity']]);
const actor=x=>actors.get(x);
const valid=(s)=>Number.isInteger(s?.rev)&&s.rev>=0&&sha(s.head)&&Number.isInteger(s.issue)&&paths(s.paths)&&actor(s.owner)&&actor(s.reviewer)&&actor(s.owner)!==actor(s.reviewer);
const bound=3;
const samePaths=(a,b)=>paths(a)&&paths(b)&&JSON.stringify([...new Set(a)].sort())===JSON.stringify([...new Set(b)].sort());

export function reduce(s,e,authority,nowISO) {
  const now=ms(nowISO);
  if(!valid(s)||!Number.isFinite(now)||typeof e?.id!=='string'||!e.id||e.id.length>128||!authority?.source||!matching(authority,s)||authority.owner!==s.owner||authority.rev!==s.rev||!fresh(authority.at,now))
    return denied('unknown_or_stale_authority');
  if(e.id===s.lastEvent) return {ok:true,unchanged:true,dispatch:false,state:s};
  if(e.expectedRev!==s.rev||e.expectedHead!==s.head||!matching(e,s)) return denied('stale_revision_or_head');
  if(!Array.isArray(authority.activeClaims)||authority.activeClaims.some(c=>c?.active!==false&&(c?.issue===s.issue||overlap(c?.paths,s.paths))))return denied('overlap_or_unknown_claim');
  const apply=(patch)=>({ok:true,state:{...s,...patch,rev:s.rev+1,lastEvent:e.id,updatedAt:nowISO}});
  const hold=s.hold;
  switch(e.type){
    case 'checkpoint':
      if(authority.eventActor!==s.owner||s.pendingAck||!authority.checkpoint?.verified||!matching(authority.checkpoint,s)||authority.checkpoint.owner!==s.owner||!fresh(authority.checkpoint.at,now)||!authority.checkpoint.ref)return denied('checkpoint_unverified');
      const consent=authority.checkpoint.quotaHandoffConsent;
      const allowQuotaHandoff=consent?.verified===true&&consent.owner===s.owner&&consent.head===s.head&&consent.checkpointRef===authority.checkpoint.ref&&consent.remoteClean===true&&typeof consent.ref==='string'&&consent.ref.length>0&&fresh(consent.at,now);
      return apply({checkpoint:{ref:authority.checkpoint.ref,head:s.head,owner:s.owner,version:Math.max(s.checkpoint?.version??0,s.resumeFrom?.version??0)+1,quotaHandoffConsent:allowQuotaHandoff?consent.ref:null},release:null});
    case 'release':
      if(authority.eventActor!==s.owner||s.pendingAck||!s.checkpoint||authority.release?.checkpointRef!==s.checkpoint.ref||authority.release.version!==s.checkpoint.version||!matching(authority.release,s)||!fresh(authority.release.at,now))return denied('release_unverified');
      return apply({release:{owner:s.owner,checkpointRef:s.checkpoint.ref,version:s.checkpoint.version}});
    case 'handoff': {
      const c=authority.candidate,p=authority.protectedLock,input=authority.triageInput;
      // Only the configured #245 policy evaluator may derive the decision.
      // Its normalized evidence is loaded by the trusted adapter, not event.
      let q;try { q=triage(input); } catch {return denied('triage_unavailable');}
      if(!input||!matching(input.claim,s)||!samePaths(input.claim.paths,s.paths)||input.claim.agent!==s.owner||input.claim.reviewer!==s.reviewer||
          input.now!==nowISO||!matching(input.candidate,s)||!samePaths(input.candidate.paths,s.paths)||input.candidate.agent!==c?.agent||
          input.checkpoint?.ref!==s.checkpoint?.ref||input.release?.checkpointRef!==s.checkpoint?.ref||
          (s.release?.reason==='verified_quota_with_prior_consent'&&(input.release?.consentRef!==s.release.consentRef||input.release?.at!==s.release.at)))
        return denied('triage_input_mismatch');
      if(!s.release||s.pendingAck||s.retry||s.release.owner!==s.owner||s.release.version!==s.checkpoint?.version||s.release.checkpointRef!==s.checkpoint?.ref||q?.status!=='handoff_ready'
      ||!p||p.permitted!==true||!sha(p.baseHead)||!matching(p,s)||!samePaths(p.paths,s.paths)||p.owner!==s.owner||p.rev!==s.rev||!fresh(p.at,now)||!c||!matching(c,s)||!actor(c.agent)||actor(c.agent)===actor(s.owner)||actor(c.agent)===actor(s.reviewer)||c.eligible!==true||c.idle!==true||!fresh(c.at,now)||authority.activeClaims.some(o=>actor(o?.agent)===actor(c.agent)&&o?.active!==false)||authority.reviewer?.agent!==s.reviewer||authority.reviewer.available!==true||!fresh(authority.reviewer.at,now)||hold?.kind==='auth')
        return denied('handoff_not_authorized');
      return apply({owner:c.agent,pendingAck:true,release:null,hold:null,attempts:0,checkpoint:null,
        resumeFrom:{...s.checkpoint,handoffId:e.id,handoffAt:nowISO}});
    }
    case 'ack':
      if(!s.pendingAck||authority.eventActor!==s.owner||!fresh(authority.ackAt,now)||!s.resumeFrom||ms(authority.ackAt)<ms(s.resumeFrom.handoffAt)||authority.ack?.handoffId!==s.resumeFrom.handoffId||authority.ack.ref!==s.resumeFrom.ref||authority.ack.head!==s.resumeFrom.head||authority.ack.version!==s.resumeFrom.version)return denied('ack_unverified');
      return apply({pendingAck:false});
    case 'failure': {
      const f=authority.failure;
      if(!f||!matching(f,s)||f.owner!==s.owner||!fresh(f.at,now)||!f.channel)return denied('failure_unverified');
      if(hold && ms(f.at)<=ms(hold.at))return denied('stale_failure_observation');
      if(s.retry && (f.retryEvent!==s.retry.event||f.channel!==hold?.channel||ms(f.at)<=ms(s.retry.at)))return denied('failure_not_correlated_to_reserved_attempt');
      if(hold && !s.retry && hold.channel===f.channel && hold.code===f.code && hold.credentialVersion===f.credentialVersion)
        return {ok:true,unchanged:true,dispatch:false,state:s};
      if(s.retry?.kind==='credential_verification' && f.credentialVersion!==s.retry.credentialVersion)return denied('credential_version_mismatch');
      const recorded={channel:f.channel,code:f.code,credentialVersion:f.credentialVersion,at:f.at};
      if([401,403].includes(f.code)) return apply({retry:null,hold:{kind:'auth',...recorded,verificationUsed:(s.verifiedVersions??[]).includes(f.channel+':'+f.credentialVersion)}});
      if(f.code===429){
        const until=f.authoritative===true&&Number.isFinite(ms(f.retryAt))&&ms(f.retryAt)>ms(f.at)?Math.max(now,ms(f.retryAt)):null;
        // An exhausted agent can release without a new owner prompt only if it
        // already gave verified consent at this exact durable clean checkpoint.
        const cp=s.checkpoint; const automaticRelease=f.verified===true&&!s.pendingAck&&cp?.quotaHandoffConsent&&cp.head===s.head&&cp.owner===s.owner;
        const release=automaticRelease?{owner:s.owner,checkpointRef:cp.ref,version:cp.version,reason:'verified_quota_with_prior_consent',consentRef:cp.quotaHandoffConsent,at:nowISO}:s.release;
        return apply({retry:null,hold:{kind:'quota',...recorded,until},release});
      }
      if([408,500,502,503,504].includes(f.code))return apply({retry:null,hold:{kind:'transient',...recorded,until:now+Math.min(300000,15000*2**(s.attempts??0))}});
      return apply({retry:null,hold:{kind:'unknown',...recorded}});
    }
    case 'reserve_retry': {
      if(!hold||s.retry||s.pendingAck||(s.attempts??0)>=bound)return denied('retry_not_available');
      const proof=authority.recovery;
      const observed=proof?.observed===true&&proof.channel===hold.channel&&matching(proof,s)&&fresh(proof.at,now)&&ms(proof.at)>ms(hold.at);
      if(hold.kind==='auth'){
        if(!observed||!hold.credentialVersion||!proof.credentialVersion||proof.credentialVersion===hold.credentialVersion|| (s.verifiedVersions??[]).includes(hold.channel+':'+proof.credentialVersion))return denied('changed_credential_verification_required');
        return apply({attempts:(s.attempts??0)+1,hold:{...hold,verificationUsed:true},verifiedVersions:[...(s.verifiedVersions??[]),hold.channel+':'+proof.credentialVersion],retry:{event:e.id,kind:'credential_verification',at:nowISO,credentialVersion:proof.credentialVersion}});
      }
      if(hold.kind==='quota'&&!(observed||(hold.until!==null&&now>=hold.until)))return denied('quota_cooldown_or_observed_recovery_required');
      if(hold.kind==='transient'&&now<hold.until)return denied('cooldown');
      if(!['quota','transient'].includes(hold.kind))return denied('unknown_failure');
      return apply({attempts:(s.attempts??0)+1,hold:{...hold,kind:'reserved'},retry:{event:e.id,kind:'bounded_verification',at:nowISO}});
    }
    case 'recovered': {
      const p=authority.recovery;
      if(!hold||!s.retry||p?.observed!==true||!matching(p,s)||p.channel!==hold.channel||!fresh(p.at,now)||ms(p.at)<=ms(s.retry.at)||p.retryEvent!==s.retry.event||p.verified!==true||(s.retry.kind==='credential_verification'&&p.credentialVersion!==s.retry.credentialVersion))return denied('recovery_not_verified');
      return apply({hold:null,retry:null,attempts:0});
    }
    default:return denied('unknown_event');
  }
}

// CAS must compare both ledger revision and protected ref head in a single
// authoritative write; issue comments/body updates alone are NOT atomic CAS.
// Adapter read is authoritative normalized evidence, never a boolean from caller.
export async function resume(adapter,event,now){
  const {state,authority}=await adapter.read(event);
  const next=reduce(state,event,authority,now);
  if(!next.ok||next.unchanged)return next;
  try {
    const committed=await adapter.compareAndSwap({expectedRev:state.rev,expectedHead:state.head,eventId:event.id,state:next.state});
    if(committed===true)return {...next,dispatch:false};
    if(committed===false)return denied('cas_conflict');
  } catch { /* lost response: do not retry a write or emit a launch */ }
  try{
    const observed=(await adapter.read(event)).state;
    if(observed.lastEvent===event.id && observed.rev===next.state.rev && observed.head===state.head)
      return {ok:true,unchanged:true,dispatch:false,reason:'commit_observed_hold_for_idempotent_dispatch',state:observed};
  }catch{}
  return denied('ambiguous_commit_hold');
}

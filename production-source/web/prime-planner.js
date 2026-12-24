/* PRIME #253 — pure block-aware preparation planner. Not a release adapter.
 * The caller must derive the context from authenticated, current existing state
 * and supply a build-reviewed exact-key media/instruction catalog. No I/O here.
 * Coaching limits, not clinical validation of a protocol. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CGAPrimePlanner = api;
})(typeof globalThis === 'object' ? globalThis : this, function () {
  'use strict';
  const TYPES = ['FLOW','ACTIVATE','IGNITE'];
  const LEVELS = ['Low','Medium','Hard'];
  const PATTERNS = ['squat','hinge','lunge','push','pull','carry','rotation','gait','balance','landing','deceleration','agility'];
  const ROLES = ['raise','mobility','core','balance','activation','rehearse'];
  const REGIONS = ['upper','lower','trunk'];
  const EQUIPMENT = ['none','mat','wall','chair','band','bench','step'];
  const PROGRAMS = ['triphasic','alloy','athlete','cobalt','conjugate','essentials','functional','furnace','ignition','megan','rpe','tut','react'];
  const BLOCKS = ['eccentric','isometric','concentric','heavy-lower','heavy-upper','total-strength','hypertrophy','contrast','power','react','conditioning','unload','recovery','general'];
  const DEFAULTS = {
    eccentric:['ACTIVATE',6,'Low'], isometric:['ACTIVATE',6,'Low'], concentric:['ACTIVATE',6,'Low'],
    'heavy-lower':['ACTIVATE',6,'Low'], 'heavy-upper':['ACTIVATE',8,'Medium'], 'total-strength':['IGNITE',6,'Medium'],
    hypertrophy:['ACTIVATE',6,'Medium'], contrast:['ACTIVATE',5,'Low'], power:['ACTIVATE',5,'Low'], react:['ACTIVATE',5,'Low'],
    conditioning:['ACTIVATE',5,'Low'], unload:['FLOW',5,'Low'], recovery:['FLOW',10,'Low'], general:['FLOW',5,'Low']
  };
  const SPEC = {
    eccentric:['squat','hinge','lunge','balance'], isometric:['squat','hinge','push','pull','balance'], concentric:['squat','hinge','push','pull'],
    'heavy-lower':['squat','hinge','lunge','balance'], 'heavy-upper':['push','pull','rotation'], 'total-strength':['squat','hinge','push','pull'],
    hypertrophy:['squat','hinge','push','pull'], contrast:['squat','hinge','landing','deceleration'], power:['landing','deceleration','squat','hinge'],
    react:['balance','landing','deceleration','agility'], conditioning:['gait','balance'], unload:['balance','rotation'], recovery:['balance','rotation'], general:[]
  };
  const PROTECTED = new Set(['eccentric','isometric','heavy-lower','heavy-upper','contrast','power','react','unload','recovery','conditioning','general']);
  const SHALLOW = new Set(['eccentric','isometric','contrast','power','react','unload','recovery','general']);
  const knownStrings = (arr, allowed) => Array.isArray(arr) && arr.length <= allowed.length && arr.every(x=>allowed.includes(x)) && new Set(arr).size===arr.length;
  const nint = (v,min,max) => Number.isInteger(v) && v>=min && v<=max;
  const text = v => typeof v==='string' && v.trim().length>0 && v.length<=500;
  const hash = v => typeof v==='string' && /^[a-f0-9]{64}$/.test(v);
  const validReview = (r,key,digest) => r && r.status==='PASS' && r.independent===true && r.exactKey===key && r.sha256===digest && text(r.reviewId);
  const fail = reason => Object.freeze({ok:false,reason});
  function immutable(v){if(v&&typeof v==='object'&&!Object.isFrozen(v)){Object.values(v).forEach(immutable);Object.freeze(v);}return v;}
  const knownBlock = raw => BLOCKS.includes(raw) ? raw : 'general';
  // The app adapter may supply a vetted explicit classification. Structural
  // flags override less restrictive classes; phase strings are existing labels.
  function classify(session) {
    if (!session || !PROGRAMS.includes(session.program)) return 'general';
    const p = typeof session.phase==='string' ? session.phase.toLowerCase() : '';
    if (session.unload===true || /unload|deload/.test(p)) return 'unload';
    if (session.recovery===true) return 'recovery';
    if (session.program==='react') return 'react';
    if (session.contrast===true || /french contrast/.test(p)) return 'contrast';
    if (session.power===true || session.program==='ignition' || /\bpower\b/.test(p)) return 'power';
    if (session.conditioning===true || session.program==='furnace' || session.rpeAnchor==='conditioning') return 'conditioning';
    if (/eccentric/.test(p)) return 'eccentric';
    if (/isometric/.test(p)) return 'isometric';
    if (/concentric/.test(p)) return 'concentric';
    if (session.block && BLOCKS.includes(session.block)) return knownBlock(session.block);
    if (session.rpeAnchor==='squat' || session.rpeAnchor==='hinge') return 'heavy-lower';
    if (session.rpeAnchor==='press') return 'heavy-upper';
    if (/hypertrophy|growth/.test(p)) return 'hypertrophy';
    // A generic strength label alone doesn't establish specific movements.
    if (/strength/.test(p)) return 'total-strength';
    return 'general';
  }
  function policy(ctx) {
    const a=ctx?.authorization, s=ctx?.session, r=ctx?.readiness, w=ctx?.workload;
    if (!a || a.authenticated!==true || a.adultEligible!==true || a.screeningStatus!=='cleared' || !nint(a.rpeCap,1,10) || typeof a.coachCleared!=='boolean' || typeof a.over45!=='boolean') return fail('Current adult screening and effort clearance required.');
    if (!s || s.active!==false || s.completed!==false || s.current!==true) return fail('PRIME only prepares a scheduled, not-started workout.');
    if (!r || r.symptomatic!==false || r.hardHold!==false || r.restRecommended!==false || r.occupationalHold!==false) return fail('Rest and reassess; current safety information is required.');
    if (a.rpeCap<3) return fail('Existing effort limit does not allow this primer.');
    const block=classify(s);
    const knownReady=r.current===true && nint(r.score,1,10) && nint(r.tier,1,4) && nint(r.occupationTier,1,3) && typeof r.heavyFatigue==='boolean';
    if (r.tier===4 || (r.current===true && nint(r.score,1,3))) return fail('Readiness indicates recovery; skip PRIME.');
    const knownWork=w?.known===true && typeof w.conditioningPlanned==='boolean' && typeof w.recentHard==='boolean' && typeof w.duplicatePreparation==='boolean';
    if (w?.duplicatePreparation===true && (block==='react' || block==='power' || block==='contrast')) return fail('Preparation is already included; skip the extra primer.');
    const knownEquipment=knownStrings(ctx.equipment,EQUIPMENT);
    const knownPatterns=knownStrings(s.upcomingPatterns,PATTERNS) && s.upcomingPatterns.length>0;
    const unknownBlock=block==='general';
    const duplicatePrep=w?.duplicatePreparation===true;
    const conservative=unknownBlock || duplicatePrep || !knownReady || !knownWork || !knownEquipment || !knownPatterns || r.heavyFatigue===true || r.occupationTier===3 || r.tier>=3 || r.score<=5 || w?.recentHard===true;
    const green=!conservative && r.score>=8 && r.tier===1 && r.occupationTier<=2;
    const experience=ctx.experience==='experienced';
    const noExtraConditioning=block==='conditioning' || w?.conditioningPlanned===true || !knownWork;
    let maxRpe=Math.min(a.rpeCap, conservative || !green || SHALLOW.has(block) || noExtraConditioning ? 4 : block==='heavy-lower'||block==='heavy-upper' ? 5 : 6);
    if (green && experience && a.coachCleared===true && s.heavy===false && !PROTECTED.has(block) && !noExtraConditioning) maxRpe=Math.min(a.rpeCap,7);
    if (a.over45 && !a.coachCleared) maxRpe=Math.min(maxRpe,5);
    if(s.heavy!==false)maxRpe=Math.min(maxRpe,5);
    const allowedTypes=conservative || block==='unload' || block==='recovery' || block==='general' ? ['FLOW'] : (PROTECTED.has(block)||noExtraConditioning||!green||s.heavy!==false ? ['FLOW','ACTIVATE'] : TYPES.slice());
    const allowedLevels=LEVELS.filter(level=>maxRpe>=({Low:3,Medium:5,Hard:7}[level]));
    const durationLimit=conservative ? 5 : block==='react'||block==='contrast'||block==='power' ? 5 : block==='conditioning' ? 6 : 10;
    const allowedDurations=Array.from({length:durationLimit-4},(_,i)=>i+5);
    const [defType,defDuration,defLevel]=DEFAULTS[block];
    const recommendation={type:allowedTypes.includes(defType)?defType:'FLOW',duration:Math.min(defDuration,durationLimit),intensity:allowedLevels.includes(defLevel)?defLevel:'Low'};
    if (conservative) recommendation.duration=5;
    const reason=duplicatePrep ? 'Preparation is already included; keep any optional extra movement short and gentle, or skip.' : unknownBlock ? 'This training block has no verified specific preparation mapping; use gentle general movement only or skip.' : conservative ? 'Use a short gentle primer because readiness, workload, equipment or movement information is limited.' : 'Prepare for this session without pre-fatigue; keep exercise-specific warm-up sets.';
    return {ok:true,block,allowedTypes,allowedLevels,allowedDurations,recommendation,maxRpe,reason,conservative,
      equipment:knownEquipment?ctx.equipment.slice():[], patterns:knownPatterns?s.upcomingPatterns.slice():[], secondary:knownStrings(s.secondaryPatterns,PATTERNS)?s.secondaryPatterns.slice():[], noExtraConditioning,
      allowBurst:green&&s.heavy===false&&!noExtraConditioning&&!PROTECTED.has(block),supportedBalanceRequired:r.balanceStable!==true||(a.over45&&!a.coachCleared),rotation:nint(s.week,0,1000)&&nint(s.day,0,30)?s.week*31+s.day:0};
  }
  function exerciseDescriptor(e,p) {
    if (!e || !text(e.key) || !e.asset || e.asset.faceless!==true || !hash(e.asset.sha256) || !/^\/cga-photo-[a-z0-9-]+\.webp$/.test(e.asset.path) || !validReview(e.asset.review,e.key,e.asset.sha256)) return false;
    const i=e.instructions;
    if (!i || !hash(i.sha256) || !validReview(i.review,e.key,i.sha256) || !text(i.how) || !text(i.cues) || !text(i.safety) || !text(i.why) || !text(e.alternativeKey) || e.alternativeKey===e.key) return false;
    if (!knownStrings(e.roles,ROLES)||!e.roles.length||!knownStrings(e.regions,REGIONS)||!e.regions.length||!knownStrings(e.patterns,PATTERNS)||!knownStrings(e.equipment,EQUIPMENT)||!e.equipment.length||!knownStrings(e.blocks,BLOCKS)||!e.blocks.length) return false;
    if (e.impact!=='none'||e.loaded!==false||e.fatigueCost!=='low'||!nint(e.difficulty,1,3)||typeof e.conditioningBurst!=='boolean'||typeof e.supportedBalance!=='boolean'||e.equipment.some(x=>x!=='none'&&!p.equipment.includes(x))) return false;
    // Unknown templates use only explicitly general-safe moves.
    if (!e.blocks.includes(p.block) && !e.blocks.includes('general')) return false;
    if (p.conservative && e.difficulty!==1) return false;
    if (p.supportedBalanceRequired && e.roles.includes('balance') && !e.supportedBalance) return false;
    return !(e.conditioningBurst && !p.allowBurst);
  }
  const maskOf=e=>e.roles.reduce((m,x)=>m|(1<<ROLES.indexOf(x)),0)|e.regions.reduce((m,x)=>m|(1<<(ROLES.length+REGIONS.indexOf(x))),0);
  const ALL=(1<<(ROLES.length+REGIONS.length))-1;
  function selectionEligible(e,p,selection){
    if(!exerciseDescriptor(e,p))return false;
    if(selection.intensity==='Low'&&e.difficulty>1)return false;
    if(e.conditioningBurst&&(selection.type!=='IGNITE'||selection.intensity==='Low'||!p.allowBurst))return false;
    return true;
  }
  function preparePool(catalog,p,selection) {
    if (!Array.isArray(catalog)||catalog.length>128) return [];
    const keys=new Set(),paths=new Map();
    for(const e of catalog){if (!e||!text(e.key)||keys.has(e.key))return [];keys.add(e.key);
      if (e.asset?.path) {const old=paths.get(e.asset.path);if(old&&old!==e.asset.sha256)return [];paths.set(e.asset.path,e.asset.sha256);}}
    let ready=catalog.filter(e=>selectionEligible(e,p,selection));
    // An alternative is itself exposed to the member. Resolve the approved
    // alternate graph until stable so dangling or ineligible alternatives
    // cannot enter a plan, even transitively.
    for(;;){const byKey=new Map(ready.map(e=>[e.key,e]));
      const next=ready.filter(e=>{const alt=byKey.get(e.alternativeKey);return alt&&alt.difficulty<=e.difficulty&&alt.conditioningBurst===e.conditioningBurst&&e.roles.every(x=>alt.roles.includes(x))&&e.regions.every(x=>alt.regions.includes(x))&&e.patterns.every(x=>alt.patterns.includes(x))&&alt.equipment.every(x=>x==='none'||e.equipment.includes(x));});
      if(next.length===ready.length)return next;ready=next;}
  }
  function choose(pool,p,selection) {
    const duration=selection.duration;
    const primary=p.patterns.length?p.patterns:SPEC[p.block];
    const blockFocus=SPEC[p.block];
    const sorted=pool.slice().sort((a,b)=>a.key<b.key?-1:a.key>b.key?1:0);
    const rank=new Map(sorted.map((e,i)=>[e.key,(i+p.rotation)%Math.max(1,sorted.length)]));
    const byKey=new Map(sorted.map(e=>[e.key,e]));
    function score(e,role){return e.patterns.filter(x=>primary.includes(x)).length*15+e.patterns.filter(x=>p.secondary.includes(x)).length*6+e.patterns.filter(x=>blockFocus.includes(x)).length*5+(e.blocks.includes(p.block)?3:0)+(role==='raise'&&e.difficulty===1?8:0)+(selection.type==='FLOW'&&e.roles.includes('mobility')?4:0)+(selection.type==='ACTIVATE'&&e.roles.includes('activation')?4:0)+(selection.type==='IGNITE'&&e.conditioningBurst?4:0);}
    // Five minimum cells: easy raise, mobility, core/balance, task activation,
    // task rehearsal. Additional cells rotate and add secondary movement work.
    const roles=['raise','mobility','core-balance','activation',...Array.from({length:duration-5},(_,i)=>['balance','mobility','activation','core-balance','activation'][i%5]),'rehearse'];
    let states=new Map([[0,{mask:0,score:0,items:[]}]]);
    for(const role of roles){
      const roleEligible=e=>{if (!e||!selectionEligible(e,p,selection))return false;
        if (role==='core-balance' ? !(e.roles.includes('core')||e.roles.includes('balance')) : !e.roles.includes(role))return false;
        if ((role==='raise'||role==='rehearse')&&e.conditioningBurst) return false;
        if (role==='raise'&&e.difficulty!==1)return false;
        if (role==='rehearse'&&primary.length&&!e.patterns.some(x=>primary.includes(x)))return false;
        return true;};
      // Both actual choices must satisfy the same slot. The graph preserves
      // every primary coverage tag and burst class; substitution cannot turn
      // a standard slot into a burst or lose required whole-body coverage.
      const opts=sorted.filter(e=>roleEligible(e)&&roleEligible(byKey.get(e.alternativeKey)));
      if (!opts.length)return null;
      const next=new Map();
      for(const st of states.values())for(const e of opts){const bursts=st.items.filter(x=>x.e.conditioningBurst).length+(e.conditioningBurst?1:0);if(bursts>2)continue;
        const mask=st.mask|maskOf(e), points=st.score+score(e,role)*128+(sorted.length-rank.get(e.key))-st.items.filter(x=>x.e.key===e.key).length*700;
        const k=mask+bursts*(ALL+1), prev=next.get(k);if(!prev||points>prev.score)next.set(k,{mask,score:points,items:[...st.items,{e,role}]});}
      states=next;
      if(!states.size)return null;
    }
    let best=null;for(const st of states.values())if(st.mask===ALL&&(!best||st.score>best.score))best=st;
    return best?.items??null;
  }
  function selectionOptions(ctx){return immutable(policy(ctx));}
  function build(ctx,selection,catalog){
    const p=policy(ctx);if(!p.ok)return p;
    if (!selection||!TYPES.includes(selection.type)||!LEVELS.includes(selection.intensity)||!nint(selection.duration,5,10)) return fail('Choose a valid primer, duration and intensity.');
    if(!p.allowedTypes.includes(selection.type)||!p.allowedLevels.includes(selection.intensity)||!p.allowedDurations.includes(selection.duration)) return fail('Selection exceeds current workout or readiness limits.');
    const pool=preparePool(catalog,p,selection);
    const items=choose(pool,p,selection);
    if(!items)return fail('Approved exact exercise demonstrations, instructions and alternatives do not yet cover this primer.');
    const targetRpe=selection.intensity==='Low'?Math.min(p.maxRpe,4):Math.min(p.maxRpe,6);
    const maxRpe=selection.intensity==='Hard'?Math.min(p.maxRpe,7):targetRpe;
    const phases=[];const byKey=new Map(pool.map(e=>[e.key,e]));
    function push(phase,seconds,slot,entry,repMax){const e=entry.e, alt=byKey.get(e.alternativeKey);phases.push({phase,seconds,slot,exerciseKey:e.key,asset:{path:e.asset.path,sha256:e.asset.sha256},instructions:{how:e.instructions.how,cues:e.instructions.cues,safety:e.instructions.safety,why:e.instructions.why},alternativeKey:e.alternativeKey,alternative:{key:alt.key,path:alt.asset.path,sha256:alt.asset.sha256,how:alt.instructions.how,cues:alt.instructions.cues,safety:alt.instructions.safety,why:alt.instructions.why},repMax:phase==='work'?repMax:null,maxHoldSeconds:phase==='work'&&p.block==='isometric'?10:null});}
    for(let slot=0;slot<items.length;slot++){const entry=items[slot], e=entry.e;
      if(slot===0){push('work',30,slot,entry,5);push('recovery',30,slot,entry,null);}
      else if(slot===items.length-1){push('work',20,slot,entry,5);push('recovery',40,slot,entry,null);}
      else if(e.conditioningBurst){push('work',20,slot,entry,5);push('recovery',10,slot,entry,null);push('work',20,slot,entry,5);push('recovery',10,slot,entry,null);}
      else {const work=selection.type==='FLOW'&&p.conservative?20:30;push('work',work,slot,entry,p.block==='isometric'?1:5);push('recovery',60-work,slot,entry,null);}
    }
    const totalSeconds=phases.reduce((sum,x)=>sum+x.seconds,0);
    if(totalSeconds!==selection.duration*60)return fail('Invalid schedule duration.');
    // Recovery includes planned transitions. Do not shorten recovery, force
    // completion, or treat elapsed phase time as proof of exercise performance.
    return immutable({ok:true,type:selection.type,durationMinutes:selection.duration,intensity:selection.intensity,targetRpe,maxRpe,block:p.block,totalSeconds,jumpContacts:0,phases,
      reminder:'Stop if pain, dizziness, breathlessness or residual fatigue occurs. Recovery includes transitions; take longer or finish early if needed. Keep separate progressive exercise-specific warm-up sets.',
      completionDoesNotStartWorkout:true});
  }
  return Object.freeze({classify,selectionOptions,build});
});

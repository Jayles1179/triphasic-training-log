// CGA IGNITION — 8-week contrast training. Existing public member template
// contract: three training days + optional recovery, readiness, swaps, logging,
// 8-week cycles, shared unloading, and the universal set-card experience.
const programMeta = { program: "ignition", version: "v1" };
const benchmarkExerciseId = null;
const healthExportEnabled = false;

// ---- Template settings (device-local) -------------------------------------

const athConditioningModalities = ["treadmill", "bike", "rower"];
const athDefaultSettings = () => ({
  experience: "intermediate",
  // The RPE template's equipment list, plus the two athlete additions —
  // plyo box and medicine balls — both unticked by default (the design
  // names them additions, so the athlete profile carries one med-ball
  // tick, medBalls, in place of the RPE list's medicineBall key).
  // Profiles saved without the new keys resolve them unticked, never
  // silently on — the same rule the RPE template's v2/v3 keys follow.
  gear: { cables: false, dipBars: false, stabilityBall: false, kettlebells: false, treadmill: true, bands: false, pullUp: false, plyoBox: false, medBalls: false },
  conditioningModality: "treadmill"
});
function athSettingsKey() {
  let account = "ignition";
  try { if (typeof journalAccount !== "undefined" && journalAccount) account = journalAccount; } catch { /* journal.js not loaded (harness) */ }
  return `triphasic-ignition-settings:${account}`;
}
function rpeSettings() {
  const fallback = athDefaultSettings();
  try {
    if (typeof localStorage === "undefined") return fallback;
    const raw = localStorage.getItem(athSettingsKey());
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return {
      experience: ["novice", "intermediate", "experienced"].includes(parsed?.experience) ? parsed.experience : fallback.experience,
      gear: { ...fallback.gear, ...(parsed?.gear ?? {}) },
      conditioningModality: athConditioningModalities.includes(parsed?.conditioningModality) ? parsed.conditioningModality : fallback.conditioningModality
    };
  } catch { return fallback; }
}
function rpeSaveSettings(settings) {
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(athSettingsKey(), JSON.stringify(settings));
  } catch { /* storage unavailable — settings stay at defaults */ }
}
// The setup panel's equipment labels for this template (app.js falls
// back to the RPE template's list when a module does not define this).
const templateGearLabels = { cables: "Cable machine", dipBars: "Dip bars", stabilityBall: "Stability ball", kettlebells: "Kettlebells", treadmill: "Treadmill", bands: "Resistance bands", pullUp: "Pull-up bar", plyoBox: "Plyo box", medBalls: "Medicine balls" };
const athCalibrationWindow = experience => ({ novice: 3, intermediate: 2, experienced: 1 })[experience] ?? 2;

const athAnchorOrder = ["squat", "hinge", "press"];
const athAnchorTitles = { squat: "Lower-body drive", hinge: "Hip power", press: "Upper-body drive" };
const rpeAnchorTitles = athAnchorTitles;
const athBandCaps = { high: 8, mid: 7, low: 5 };
const rpeBandLabels = { high: "HIGH", mid: "MID", low: "LOW" };
const ignitionWeeks = [
  {phase:"Foundation", focus:"Learn the strength-to-speed pair; start light, reset between reps.", sets:3, reps:5, cap:6},
  {phase:"Foundation", focus:"Practice crisp landings and fast intent; increase only if every rep is controlled.", sets:3, reps:5, cap:7},
  {phase:"Build", focus:"One extra round with clean sets of four. Speed matters more than load.", sets:4, reps:4, cap:7},
  {phase:"Unload", focus:"Recover: half the work, lighter loads and grounded speed practice.", sets:4, reps:4, cap:6},
  {phase:"Convert", focus:"Return to fast sets of four and build force without grinding.", sets:3, reps:4, cap:7},
  {phase:"Convert", focus:"Four rounds of heavy triples and precise explosive reps.", sets:4, reps:3, cap:8},
  {phase:"Express", focus:"Quality peak: fast triples, no maximum testing or failure.", sets:4, reps:3, cap:8},
  {phase:"Unload", focus:"Reduce volume and load; grounded technique. Review logged reps and effort before the next cycle.", sets:4, reps:3, cap:6}
];
const weeks = ignitionWeeks.map(({phase,focus})=>({phase,focus}));
const phases = [
  {name:"Foundation + build",style:"strength",start:0,end:3},
  {name:"Unload",style:"unloading",start:3,end:4},
  {name:"Convert + express",style:"power",start:4,end:7},
  {name:"Unload",style:"unloading",start:7,end:8}
];
const phaseGroups = [["Weeks 1–4",phases.slice(0,2)],["Weeks 5–8",phases.slice(2)]];
const unloadWeek = -1;
const isPowerWeek = () => false;
const legacyUnload = () => false;
const progressLifts = [["ig-squat",0],["ig-goblet",0],["ig-rdl",1],["ig-dbrdl",1],["ig-bench",2],["ig-dbbench",2]];
const days = [
 {name:"Lower-body drive", when:"Monday", short:"Day 1", label:"Squat + jump"},
 {name:"Hip power", when:"Wednesday", short:"Day 2", label:"Hinge + speed"},
 {name:"Upper-body drive", when:"Friday", short:"Day 3", label:"Press + throw"},
 {name:"Recovery", when:"Any other day", short:"Day 4", label:"Optional recovery"}
];
const startingLoads = Object.fromEntries(progressLifts.map(([id])=>[id,"Start at a load that leaves at least four good reps in reserve; never grind."]));
// ---- Exercise factories (same shape as the other program modules) ---------

function lift(id, name, sets, target, unit, detail, perSide = false, cap = null, extras = {}) {
  return { id, name, sets, target, unit, detail, perSide, weighted: true, perHand: false, cap, ...extras };
}
function item(id, name, sets, target, unit, detail, perSide = false, extras = {}) {
  return { id, name, sets, target, unit, detail, perSide, weighted: false, perHand: false, cap: null, ...extras };
}

// ---- Rotation / history helpers -------------------------------------------

function athJournalSessions() {
  try { return typeof state !== "undefined" && state?.sessions ? state.sessions : {}; }
  catch { return {}; }
}
function athSlotBefore(key, week, day) {
  const [w, d] = key.split("-").map(Number);
  return w < week || (w === week && d < day);
}
// The anchor — and the power block's rotation — advance once per
// completed lifting session, regardless of the calendar: count
// finished Day 1-3 sessions in earlier slots.
function athRotationIndex(week, day, sessions) {
  let completed = 0;
  for (const [key, record] of Object.entries(sessions ?? {})) {
    const [, d] = key.split("-").map(Number);
    if (d <= 2 && record?.finished && athSlotBefore(key, week, day)) completed += 1;
  }
  return completed;
}
function athAnchorFor(week, day) { return athAnchorOrder[day % 3]; }
function athExposuresBefore(week, day, sessions, exerciseId, exactKey = null) {
  let count = 0;
  for (const [key, record] of Object.entries(sessions ?? {})) {
    if (!record?.finished || !athSlotBefore(key, week, day)) continue;
    if (exactKey) {
      if ((record.sets?.[exactKey] ?? []).some(Boolean)) count += 1;
      continue;
    }
    if (Object.keys(record.sets ?? {}).some(logKey => logKey === exerciseId || logKey.startsWith(exerciseId + ":"))) count += 1;
  }
  return count;
}

// ---- The pre-workout check-in, scoring caps, localized fatigue ------------
//
// The same Adaptive Readiness machinery as the RPE template (its v5):
// three distinct measurements, recorded under three distinct names and
// never conflated — workday RPE (the job), the readiness inputs
// (energy, soreness, sleep), and exercise RPE (per set, unchanged
// elsewhere). The score is a stated starting rule, not validated
// science: each input contributes 1-10, so the range is a true 3-30.
// Thresholds and caps are the same named provisional constants.

// Provisional extreme-input caps: one terrible input must not hide
// behind two good ones (energy 1 on a desk day with no soreness would
// otherwise score 21 -> HIGH). A fired cap pulls HIGH down to MID —
// never up, never past MID — and the why-line names it.
const athCheckinCaps = { energyLow: 2, sorenessHigh: 9, workdayExtreme: 10 };
const athCheckinBands = { highAt: 21, midAt: 13 };

function rpeCheckinScore(checkin) {
  let score = (11 - Number(checkin?.workdayRpe)) + Number(checkin?.energy) + (11 - Number(checkin?.soreness));
  if (!Number.isFinite(score)) return null;
  const sleep = checkin?.sleepHours;
  if (sleep !== null && sleep !== undefined && Number.isFinite(Number(sleep))) {
    if (Number(sleep) < 5.5) score -= 2;
    else if (Number(sleep) >= 8) score += 1;
  }
  return Math.min(30, Math.max(3, score));
}
function rpeCheckinResult(checkin, experience) {
  const score = rpeCheckinScore(checkin);
  if (score === null) return { score: null, band: null, capsFired: [] };
  let band = score >= athCheckinBands.highAt ? "high" : score >= athCheckinBands.midAt ? "mid" : "low";
  // Novice honesty guard: an exact boundary score deploys the lower band.
  if (experience === "novice" && (score === athCheckinBands.highAt || score === athCheckinBands.midAt)) {
    band = band === "high" ? "mid" : "low";
  }
  const capsFired = [];
  if (band === "high") {
    if (Number(checkin.energy) <= athCheckinCaps.energyLow) capsFired.push(`energy ${checkin.energy}`);
    if (Number(checkin.soreness) >= athCheckinCaps.sorenessHigh) capsFired.push(`soreness ${checkin.soreness}`);
    if (Number(checkin.workdayRpe) === athCheckinCaps.workdayExtreme) capsFired.push(`workday ${checkin.workdayRpe}`);
    if (capsFired.length) band = "mid";
  }
  return { score, band, capsFired };
}

// Localized fatigue: the same nine areas, each mapped to the
// movement-pattern slot(s) it can ease. Full body maps to no slot —
// the band already carries it (its only reach is the conditioning
// rule below). The clean and snatch families sit in the hinge slot
// (posterior-chain power: low-back and hamstring flags ease the
// opener), the jerk family in the press slot, and the jumps in the
// squat slot (quadriceps / knees).
const rpeFatigueAreas = [
  { id: "quads", label: "Quadriceps / knees", slots: ["squat"] },
  { id: "hamstrings", label: "Hamstrings / glutes", slots: ["hinge"] },
  { id: "lowback", label: "Low back", slots: ["hinge"] },
  { id: "chest", label: "Chest", slots: ["press"] },
  { id: "shoulders", label: "Shoulders", slots: ["press"] },
  { id: "upperback", label: "Upper back", slots: ["pull"] },
  { id: "grip", label: "Grip / forearms", slots: ["pull", "carry"] },
  { id: "calves", label: "Calves", slots: ["squat","hinge","finisher"] },
  { id: "fullbody", label: "Full body", slots: [] }
];
const rpeAreaLabel = id => rpeFatigueAreas.find(area => area.id === id)?.label ?? id;
const athExerciseSlots = {
  "ig-squat":"squat","ig-goblet":"squat","ig-box":"squat","ig-jump":"squat","ig-rise":"squat","ig-squat-easy":"squat",
  "ig-rdl":"hinge","ig-dbrdl":"hinge","ig-bridge":"hinge","ig-swing":"hinge","ig-snap":"hinge","ig-hinge-easy":"hinge",
  "ig-bench":"press","ig-dbbench":"press","ig-incline":"press","ig-throw":"press","ig-fastpush":"press","ig-wall":"press",
  "ig-lunge":"squat","ig-split":"squat","ig-row":"pull","ig-prone":"pull","ig-floor":"press","ig-push":"press",
  "ig-step":"squat","ig-supported":"squat","ig-deadbug":"finisher","ig-carry":"carry","ig-march":"finisher"
};
function athEntrySlots(exercise, role) {
  const slot = athExerciseSlots[exercise?.id];
  const slots = slot ? [slot] : [];
  if (exercise?.contrastRole === "power" && slot === "squat") slots.push("hinge","finisher");
  if (exercise?.contrastRole === "power" && slot === "hinge") slots.push("carry","finisher");
  return [...new Set(slots)];
}
// The slot's gentlest existing alternative: the last bodyweight option
// in the slot's Alternatives list (the lists are authored with the
// bodyweight fallback last), gear-gated options only while their tick
// is on. Null when the slot has no bodyweight alternative to offer.
function athGentlestAlternative(exercise) {
  if (typeof swapChoices !== "function") return null;
  const activeKey = exercise?.logKey ?? exercise?.id;
  const visible = swapChoices(exercise).filter(option =>
    typeof swapOptionVisible !== "function" || swapOptionVisible(option, activeKey));
  const bodyweight = visible.filter(option => option.weighted === false);
  return bodyweight.length ? bodyweight[bodyweight.length - 1] : null;
}

// Apply one slot action to one exercise — the same hierarchy as the
// RPE template: step 1 trims the slot cap by 1 (never below 6), step 2
// trims the cap and one set (floors: anchor 2 sets, everything else
// 1), step 3 substitutes the gentlest alternative, step 4 removes —
// pain only, or pain with no alternative to swap to. Returns the eased
// exercise, the SAME object when the step changes nothing (the floor
// rule), or null when the movement is removed.
function athApplySlotAction(exercise, action, isAnchor) {
  const step = Number(action?.step);
  if (step === 4) return null;
  if (step === 3) {
    const gentlest = athGentlestAlternative(exercise);
    if (!gentlest) return action?.kind === "pain" ? null : exercise;
    if (action?.kind === "pain") {
      return { ...gentlest, detail: `${gentlest.detail} Pain swap — this replaces the ${exercise.name.toLowerCase()} today: stop and reassess, and end the session if the pain persists or sharpens.` };
    }
    return gentlest;
  }
  if (step === 1 || step === 2) {
    let next = exercise;
    if (Number.isFinite(next.cap) && next.cap > 6) next = { ...next, cap: next.cap - 1 };
    if (step === 2) {
      const floor = isAnchor ? 2 : 1;
      if (next.sets > floor) next = { ...next, sets: next.sets - 1 };
    }
    return next;
  }
  return exercise;
}
function athApplyAdaptations(exercise, role, isAnchor, record) {
  const actions = Array.isArray(record?.adaptations) ? record.adaptations : [];
  if (!actions.length) return exercise;
  const slots = athEntrySlots(exercise, role);
  const relevant = actions.filter(item => item && slots.includes(item.slot));
  const action = relevant.find(item => item.kind === "pain") ?? relevant[0];
  if (!action) return exercise;
  return athApplySlotAction(exercise, action, isAnchor);
}

// Plan the easings for a deployed session — the same deterministic
// rules as the RPE template: one easing per slot, pain skips the
// hierarchy, a LOW day substitutes (there is no load left to trim),
// and a slot already at its floor is kept, with the why-line saying so.
function athPlanAdaptations(band, checkin, entries) {
  const fatigue = Array.isArray(checkin?.fatigue) ? checkin.fatigue : [];
  const soreBySlot = new Map(), painBySlot = new Map();
  for (const flag of fatigue) {
    const area = rpeFatigueAreas.find(item => item.id === flag?.area);
    if (!area) continue;
    const target = flag.kind === "pain" ? painBySlot : soreBySlot;
    for (const slot of (flag.kind === "pain" && flag.area === "fullbody" ? ["squat","hinge","press","pull","carry","finisher"] : area.slots)) {
      if (!target.has(slot)) target.set(slot, []);
      if (!target.get(slot).includes(area)) target.get(slot).push(area);
    }
  }
  const adaptations = [], notes = [], claimed = new Set();
  const firstIndex = slot => entries.findIndex(entry => athEntrySlots(entry.ex, entry.role).includes(slot));
  const slots = [...new Set([...soreBySlot.keys(), ...painBySlot.keys()])]
    .sort((a, b) => firstIndex(a) - firstIndex(b) || a.localeCompare(b));
  for (const slot of slots) {
    const candidates = entries
      .map((entry, index) => ({ entry, index }))
      .filter(({ entry, index }) => (!claimed.has(index) || painBySlot.has(slot)) && athEntrySlots(entry.ex, entry.role).includes(slot));
    if (!candidates.length) continue;
    const painAreas = painBySlot.get(slot) ?? [];
    if (painAreas.length) {
      const step = 4;
      adaptations.push({ slot, step, kind: "pain", reason: painAreas.map(area => area.label).join(" + ") });
      notes.push(step === 3
        ? `${slot} swapped out for ${painAreas[0].label.toLowerCase()} pain — stop and reassess`
        : `${slot} removed for ${painAreas[0].label.toLowerCase()} pain — stop and reassess`);
      for (const { index } of candidates) claimed.add(index);
      continue;
    }
    const soreAreas = soreBySlot.get(slot) ?? [];
    if (!soreAreas.length) continue;
    const reason = soreAreas.map(area => area.label).join(" + ");
    if (band === "low") {
      if (candidates.some(({ entry }) => athGentlestAlternative(entry.ex))) {
        adaptations.push({ slot, step: 3, kind: "sore", reason });
        notes.push(`${slot} slot swapped gentler for ${soreAreas[0].label.toLowerCase()}`);
        for (const { entry, index } of candidates) {
          if (athApplySlotAction(entry.ex, { slot, step: 3, kind: "sore" }, entry.anchorEntry) !== entry.ex) claimed.add(index);
        }
      } else {
        notes.push(`${slot} already at its lightest — kept`);
      }
      continue;
    }
    const step = soreAreas.length >= 2 ? 2 : 1;
    const action = { slot, step, kind: "sore", reason };
    const changed = candidates.filter(({ entry }) =>
      athApplySlotAction(entry.ex, action, entry.anchorEntry) !== entry.ex);
    if (changed.length) {
      adaptations.push({ slot, step, kind: "sore", reason });
      notes.push(`${slot} slot eased for ${soreAreas[0].label.toLowerCase()}`);
      for (const { index } of changed) claimed.add(index);
    } else {
      notes.push(`${slot} already at its lightest — kept`);
    }
  }
  return { adaptations, notes };
}

function athWhyLine(checkin, band, notes) {
  if (!checkin || !band) return "";
  const base = `Workday ${checkin.workdayRpe} · Energy ${checkin.energy} · Soreness ${checkin.soreness} → ${rpeBandLabels[band] ?? String(band).toUpperCase()}`;
  return notes.length ? `${base} — ${notes.join(" · ")}` : base;
}

// The conditioning day's effective tier: any pain flag deploys the
// gentlest version with the stop-and-reassess note, whatever the band
// says; full-body soreness deploys one tier gentler. Individual sore
// areas do not reach conditioning.
function athCondTier(deployed, record) {
  const fatigue = Array.isArray(record?.checkin?.fatigue) ? record.checkin.fatigue : [];
  if (fatigue.some(flag => flag?.kind === "pain")) {
    return { tier: "low",
      note: "Pain flagged — today's conditioning is the gentlest version. Stop and reassess: if the pain persists or sharpens, skip the session." };
  }
  if (fatigue.some(flag => flag?.area === "fullbody" && flag?.kind === "sore")) {
    const gentler = { high: "mid", mid: "low", low: "low" }[deployed] ?? deployed;
    return { tier: gentler,
      note: gentler !== deployed ? "Full-body soreness — conditioning runs one tier gentler today." : null };
  }
  return { tier: deployed, note: null };
}

// The deploy-time plan for a session whose record already carries its
// band and check-in: the adaptations to stamp and the why-line to show.
// Shared by the front end's deploy tap and the band banner's pre-set
// recompute, so the stamp and the session can never drift apart.
function rpeDeployPlan(weekIndex, dayIndex, record) {
  const checkin = record?.checkin ?? null;
  const result = checkin ? rpeCheckinResult(checkin, rpeSettings().experience)
    : { score: null, band: null, capsFired: [] };
  const band = ["high", "mid", "low"].includes(record?.band) ? record.band : result.band;
  const notes = [];
  if (result.capsFired.length) notes.push(`capped at MID — ${result.capsFired.join(", ")}`);
  let adaptations = [];
  if (checkin && band) {
    if (dayIndex === 3) {
      const fatigue = Array.isArray(checkin.fatigue) ? checkin.fatigue : [];
      if (fatigue.some(flag => flag?.kind === "pain")) {
        notes.push("pain flagged — gentlest conditioning today, stop and reassess");
      } else if (fatigue.some(flag => flag?.area === "fullbody" && flag?.kind === "sore") && band !== "low") {
        notes.push("full-body soreness — conditioning one tier gentler");
      }
    } else {
      const plan = athPlanAdaptations(band, checkin, athSessionBuild(weekIndex, dayIndex, record).entries);
      adaptations = plan.adaptations;
      notes.push(...plan.notes);
    }
  }
  return { adaptations, whyLine: athWhyLine(checkin, band, notes), score: result.score, capsFired: result.capsFired };
}

// Seed protection: recommendations judge a finished day by its
// UN-eased deployment. A check-in-driven easing is never evidence
// about the base lift, so the historical lookup runs on a copy of the
// record with the adaptations stripped. Only logged performance
// moves seeds.
function athUnadapted(record) {
  if (!record || !Array.isArray(record.adaptations) || !record.adaptations.length) return record;
  const copy = { ...record };
  delete copy.adaptations;
  return copy;
}

// Main and power cards share a pair marker so the existing set-card flow
// alternates A1/B1/A2/B2, with actual recovery after BOTH movements.
function athBlockOf(w) { return {block:Math.floor(w/4)+1,blockWeek:w%4+1}; }
function ignitionEffectiveBand(band, record) {
  const cap = typeof screeningCaps !== "undefined" ? screeningCaps : null;
  if (cap?.bodyweightOnly) return "low";
  return band;
}
const ignitionMainCue = "Strength first. Control the lowering, then lift smoothly with intent. Keep at least two good reps in reserve. Rest 2 min before the speed movement.";
const ignitionPowerCue = "Move quickly only while you can control every rep. Reset fully; stop if speed or form drops. Rest 3 min before repeating the pair.";
function ignitionEntries(anchor, ctx, band) {
  const w=ctx.weekIndex, spec=ignitionWeeks[w], gear=ctx.settings.gear ?? {};
  const low=band==="low", experienced=ctx.settings.experience==="experienced";
  const ballistic=band==="high" && experienced && !ctx.deload && ctx.allowBallistic !== false;
  const barbell=band==="high" && experienced;
  const n=low?2:Math.max(2,spec.sets-(band==="mid"?1:0));
  const mainReps=low?6:spec.reps, cap=Math.min(spec.cap,athBandCaps[band],ctx.settings.experience==="novice"?6:8);
  const pair=(role,extra={})=>({contrastPair:"A",contrastRole:role,anchor:true,restSeconds:role==="strength"?120:180,...extra});
  const weight=(id,name,sets,reps,cue,extras={})=>lift(id,name,sets,reps,extras.perSide?"reps/side":"reps",cue,!!extras.perSide,cap,extras);
  const bw=(id,name,sets,reps,cue,extras={})=>item(id,name,sets,reps,extras.perSide?"reps/side":"reps",cue,!!extras.perSide,{cap,...extras});
  const main=(id,name,perHand=false)=>weight(id,name,n,mainReps,ignitionMainCue,pair("strength",{perHand}));
  const easy=(id,name,cue)=>bw(id,name,n,mainReps,cue,pair("strength",{restSeconds:60}));
  const speed=(id,name,cue,extra={})=>bw(id,name,n,3,cue+" "+ignitionPowerCue,pair("power",{cap:Math.min(6,cap),...extra}));
  let strength,power;
  if(anchor==="squat") {
    strength=low?easy("ig-box","Bodyweight box squat","Sit to a stable bench; stand smoothly. Rest 60 sec."):barbell?main("ig-squat","Back squat"):main("ig-goblet","Goblet squat");
    power=low?bw("ig-squat-easy","Bodyweight squat",n,4,"Comfortable controlled range; no jumps. Rest 60 sec.",pair("power",{restSeconds:60})):ballistic?speed("ig-jump","Bodyweight squat jump","Land softly and steady yourself before the next rep.",{plyo:true}):speed("ig-rise","Squat to calf raise","Stand briskly and rise onto toes; no jump.");
  } else if(anchor==="hinge") {
    strength=low?easy("ig-bridge","Glute bridge","Press through heels and squeeze the glutes. Rest 60 sec."):barbell?main("ig-rdl","Barbell Romanian deadlift"):main("ig-dbrdl","Dumbbell Romanian deadlift",true);
    power=low?bw("ig-hinge-easy","Hip hinge drill",n,4,"Hips back, stand smoothly. Rest 60 sec.",pair("power",{restSeconds:60})):ballistic&&gear.kettlebells?weight("ig-swing","Kettlebell swing",n,5,"Use a light bell, hinge and snap the hips. "+ignitionPowerCue,pair("power",{cap:Math.min(6,cap),powerLoad:true})):speed("ig-snap","Broad hip snap","Bodyweight hinge, snap to tall; feet stay grounded.");
  } else {
    strength=low?easy("ig-incline","Incline push-up","Hands on stable support; smooth and controlled. Rest 60 sec."):barbell?main("ig-bench","Barbell bench press"):main("ig-dbbench","Dumbbell bench press",true);
    power=low?bw("ig-wall","Wall push-up",n,4,"Slow controlled reps. Rest 60 sec.",pair("power",{restSeconds:60})):ballistic&&gear.medBalls?speed("ig-throw","Medicine-ball chest pass","Use a light ball and clear throwing space; reset before each throw.",{plyo:true}):speed("ig-fastpush","Fast incline push-up","Hands stay on a stable bench; press quickly, lower under control.");
  }
  const s=low?1:2, rest={restSeconds:75}, accessory="Controlled reps; stop well short of failure. Rest 75 sec.";
  const row=low?bw("ig-prone","Prone W raise",s,8,accessory,rest):weight("ig-row","One-arm dumbbell row",s,8,accessory,{...rest,perSide:true});
  const lower=low?bw("ig-split","Supported split squat",s,6,accessory,{...rest,perSide:true}):weight("ig-lunge","Dumbbell reverse lunge",s,6,accessory,{...rest,perSide:true,perHand:true});
  const push=low?bw("ig-push","Wall push-up",s,6,accessory,rest):weight("ig-floor","Dumbbell floor press",s,8,accessory,{...rest,perHand:true});
  const trunk=bw("ig-deadbug","Dead bug",s,6,"Exhale as opposite arm and leg reach. Rest 60 sec.",{perSide:true,restSeconds:60});
  const extras=anchor==="squat"?[row,push,trunk]:anchor==="hinge"?[lower,push,row,trunk]:[lower,row,trunk];
  return [{ex:strength,role:"main",anchorEntry:true},{ex:power,role:"main",anchorEntry:true},...extras.map(ex=>({ex,role:"accessory",anchorEntry:false}))];
}
function athHighSession(a,c) { return ignitionEntries(a,c,"high"); }
function athMidSession(a,c) { return ignitionEntries(a,c,"mid"); }
function athLowSession(a,c) { return ignitionEntries(a,c,"low"); }
function athBenchmarks() { return []; }
function athCondModality(settings) { return athConditioningModalities.includes(settings?.conditioningModality)?settings.conditioningModality:"treadmill"; }
function athConditioningSession(band, settings) {
  const modality=athCondModality(settings), minutes=band==="low"?15:20;
  const [id,name]=modality==="bike"?["ig-bike","Easy spin"]:modality==="rower"?["ig-rower","Easy row"]:["ig-walk","Recovery walk"];
  return [item(id,name,1,minutes,"min","Optional easy movement at a fully conversational pace. No intervals. Skip if tired, ill, or in pain.",false,{cap:3})];
}
function athSessionBuild(weekIndex, dayIndex, record) {
  const settings=rpeSettings(), band=["high","mid","low"].includes(record?.band)?record.band:null;
  const deployed=ignitionEffectiveBand(band??"high",record);
  const {block,blockWeek}=athBlockOf(weekIndex), deload=blockWeek===4;
  const anchor=athAnchorFor(weekIndex,dayIndex);
  const screeningLimit = typeof screeningCaps !== "undefined" ? screeningCaps : null;
  const allowBallistic = !(screeningLimit?.rpeCap <= 7 || record?.readinessScore?.tier >= 3 || record?.checkin?.fatigue?.length);
  const entries=ignitionEntries(anchor,{settings,weekIndex,block,deload,allowBallistic},deployed);
  return {settings,band,deployed,deload,anchor,entries};
}
function getSession(weekIndex, dayIndex, record) {
  const {settings,band,deployed,deload,anchor,entries}=athSessionBuild(weekIndex,dayIndex,record);
  const {block,blockWeek}=athBlockOf(weekIndex);
  const base={...days[dayIndex], optional:dayIndex===3, rpePicker:!band, rpeBand:deployed,rpeBlock:block,rpeBlockWeek:blockWeek,rpeDeload:deload,pickerRange:"20–60"};
  if(dayIndex===3) {
    const pain=record?.checkin?.fatigue?.some(f=>f.kind==="pain");
    return {...base,rpeAnchor:"conditioning",rpeModality:athCondModality(settings),warmup:"Start easy.",focus:pain?"Skip conditioning while pain is present.":"Optional easy recovery, not another hard training day.",duration:pain?0:deployed==="low"?15:20,exercises:pain?[]:athConditioningSession(deload?"low":deployed,settings)};
  }
  let exercises=entries.flatMap(({ex,role,anchorEntry})=>{
    const adapted=athApplyAdaptations(ex,role,anchorEntry,record);
    return adapted?[adapted]:[];
  });
  // Never retain an orphan power drill when the strength movement was
  // removed; preserve pair order and equal round count after easing.
  const strength=exercises.find(e=>e.contrastRole==="strength");
  exercises=exercises.filter(e=>e.contrastRole!=="power" || strength).map(e=>e.contrastRole==="power"?{...e,sets:Math.min(e.sets,strength.sets)}:e);
  return {...base,rpeAnchor:anchor,name:athAnchorTitles[anchor]+(band?" · "+rpeBandLabels[deployed]:" · readiness check"),
    warmup:"5–8 min easy movement, practice the pattern, then two light ramp-up sets before the strength work. On power days rehearse soft landings or the throw.",
    focus:weeks[weekIndex].focus+" "+(deployed==="low"?"Easy controlled reps only; no jumps or throws.": "Alternate strength and speed sets. Take the full recovery; stop a power set when speed fades."),
    duration:deployed==="low"?25:deployed==="mid"?40:55, exercises};
}
let athCatalogCache = null;
function athExerciseCatalog() {
  if (athCatalogCache) return athCatalogCache;
  const catalog = {};
  const add = ex => { if (ex && !catalog[ex.id]) catalog[ex.id] = ex; };
  const baseGear = { cables: false, dipBars: false, stabilityBall: false, kettlebells: false, treadmill: true, bands: false, pullUp: false, plyoBox: false, medBalls: false };
  const profiles = [
    { experience: "experienced", gear: { ...baseGear, cables: true, dipBars: true, stabilityBall: true, kettlebells: true, bands: true, pullUp: true, plyoBox: true, medBalls: true } },
    { experience: "intermediate", gear: { ...baseGear, cables: true, kettlebells: true } },
    { experience: "novice", gear: { ...baseGear } },
    { experience: "experienced", gear: { ...baseGear, bands: true } },
    { experience: "intermediate", gear: { ...baseGear, pullUp: true } },
    { experience: "intermediate", gear: { ...baseGear, plyoBox: true, medBalls: true } }
  ];
  for (const settings of profiles) {
    for (const weekIndex of [0, 2, 3, 4, 6, 7]) {
      for (const anchor of athAnchorOrder) {
        for (const rotation of [0, 1, 2]) {
          for (const band of ["high", "mid", "low"]) {
            const cap = athBandCaps[band];
            const ctx = { cap, openerCap: Math.min(7, cap), deload: weekIndex % 4 === 3, settings, weekIndex, rotation, block: athBlockOf(weekIndex).block, experienced: settings.experience === "experienced" };
            const built = band === "high" ? athHighSession(anchor, ctx)
              : band === "mid" ? athMidSession(anchor, ctx) : athLowSession(anchor, ctx);
            for (const { ex } of built) add(ex);
          }
        }
      }
    }
  }
  for (const anchor of athAnchorOrder) for (const { ex } of athBenchmarks(anchor)) add(ex);
  for (const modality of athConditioningModalities) {
    const settings = { experience: "intermediate", conditioningModality: modality, gear: { ...baseGear, cables: true, kettlebells: true } };
    for (const band of ["high", "mid", "low"]) {
      for (const ex of athConditioningSession(band, settings)) add(ex);
    }
  }
  const noTreadmill = { experience: "intermediate", conditioningModality: "treadmill", gear: { ...baseGear, treadmill: false } };
  for (const band of ["high", "mid", "low"]) {
    for (const ex of athConditioningSession(band, noTreadmill)) add(ex);
  }
  athCatalogCache = catalog;
  return catalog;
}

function journalExercises(week, day, record) {
  const planned = getSession(week, day, record).exercises;
  const plannedIds = new Set(planned.map(exercise => exercise.id));
  const catalog = athExerciseCatalog();
  const archived = Object.keys(record?.sets ?? {})
    .map(logKey => logKey.split(":")[0])
    .filter((id, index, ids) => !plannedIds.has(id) && catalog[id] && ids.indexOf(id) === index)
    .map(id => catalog[id]);
  return [...planned, ...archived];
}

function athRoundLoad(load, exercise) {
  const step = exercise.perHand ? 2.5 : 5;
  return Math.max(step, Math.round(load / step) * step);
}
function athLoadFloor(exercise) {
  return exercise.perHand ? 2.5 : 5;
}
function athAdjustment(exercise, set) {
  if (!exercise?.weighted || !(Number(set?.load) > 0)) return null;
  // Missing data is not evidence (Live Coaching, Dec 21 2026): null/""
  // reps or RPE must never read as 0 — a missing RPE is not "under the
  // cap" and missing reps are not a missed target. No conclusion.
  const rawReps = set?.reps ?? set?.value, rawRpe = set?.rpe;
  if (rawReps == null || rawReps === "" || rawRpe == null || rawRpe === "") return null;
  const reps = Number(rawReps), rpe = Number(rawRpe);
  if (!Number.isFinite(reps) || reps < 0 || !Number.isFinite(rpe) || rpe < 1 || rpe > 10 || !Number.isFinite(exercise.cap)) return null;
  const target = Number(exercise.target) || reps;
  const missed = Math.max(0, target - reps);
  if (missed >= 3 || rpe >= 10) return { pct: -10, reason: missed >= 3 ? `missed ${missed} of ${target} reps` : "RPE 10 — an all-out set" };
  if (missed === 2) return { pct: -7.5, reason: "missed 2 reps" };
  if (missed === 1) return { pct: -5, reason: "missed 1 rep" };
  if (rpe > exercise.cap) return { pct: -5, reason: `RPE ${rpe} over the ${exercise.cap} cap with every rep` };
  if (exercise.contrastRole === "power" || exercise.unload) return { pct: 0, reason: exercise.unload ? "Keep the unload load light" : "Keep the power load light and fast" };
  if (rpe <= exercise.cap - 1) return { pct: 2.5, reason: `every rep at RPE ${rpe}, under the ${exercise.cap} cap` };
  return { pct: 0, reason: `every rep right at the RPE ${exercise.cap} cap` };
}
function athApplyAdjustment(load, exercise, pct) {
  if (pct === 0) return load;
  const step = exercise.perHand ? 2.5 : 5;
  let next = athRoundLoad(load * (1 + pct / 100), exercise);
  if (next === load) next = load + (pct > 0 ? step : -step);
  return Math.max(athLoadFloor(exercise), next);
}

function rpeNextSetSuggestion(exercise, set) {
  const adjustment = athAdjustment(exercise, set);
  if (!adjustment) return null;
  const load = Number(set.load);
  if (adjustment.pct === 0) {
    return { weight: load, units: " lb", pct: 0, direction: "hold", reason: `${adjustment.reason} — same weight next set` };
  }
  let reason = adjustment.reason;
  if (adjustment.pct === -10 && exercise.cap <= 6) reason += " — on a LOW day, skip this exercise's last set";
  return {
    weight: athApplyAdjustment(load, exercise, adjustment.pct), units: " lb",
    pct: adjustment.pct, direction: adjustment.pct > 0 ? "up" : "down", reason
  };
}

// No Apple Health hand-off in athlete v1: the shared chrome reaches
// these only behind the RPE program's own gates, and they return null.
function rpeHealthPayload() { return null; }
function rpeHealthURL() { return null; }

// Logged rows for one exercise in a record, in set order. The lookup is
// EXACT-key: a primary exercise reads only its own rows, and an
// Alternatives swap (exercise.logKey, e.g. "ath-squat:goblet-squat")
// reads only the rows logged under that variation — each variation
// keeps its own load history, so a goblet-squat swap never contaminates
// the barbell squat's seed (and vice versa).
function athLoggedRows(record, exercise) {
  const key = typeof exercise === "string" ? exercise : (exercise?.logKey ?? exercise?.id);
  const rows = [];
  for (const [logKey, sets] of Object.entries(record?.sets ?? {})) {
    if (logKey !== key || !sets) continue;
    // Rows sit in an index-keyed object (writeSetField's shape, the one
    // the journal validator requires) or, in older fixtures, an array.
    // Reading only the array shape threw on every render for members
    // with a finished logged session (owner report Dec 21 2026).
    const entries = Array.isArray(sets)
      ? sets.map((set, index) => [index, set])
      : Object.entries(sets).map(([index, set]) => [Number(index), set]);
    for (const [index, set] of entries) if (set) rows.push({ ...set, index });
  }
  return rows.sort((a, b) => a.index - b.index);
}

const athAnchorLiftIds = { squat: ["ig-squat", "ig-goblet"], hinge: ["ig-rdl", "ig-dbrdl"], press: ["ig-bench", "ig-dbbench"] };
function rpeRecommendLift(sessions, week, day, exercise) {
  if (!exercise?.weighted) return null;
  const keys = Object.keys(sessions ?? {})
    .filter(key => athSlotBefore(key, week, day))
    .sort((a, b) => {
      const [aw, ad] = a.split("-").map(Number);
      const [bw, bd] = b.split("-").map(Number);
      return bw - aw || bd - ad;
    });
  const settings = rpeSettings();
  const window = athCalibrationWindow(settings.experience);
  for (const key of keys) {
    const record = sessions[key];
    if (!record?.finished) continue;
    const rows = athLoggedRows(record, exercise).filter(row => Number(row?.load) > 0);
    if (!rows.length) continue;
    const [priorWeek, priorDay] = key.split("-").map(Number);
    // Judge the day by the exercise as it was deployed THAT day (its
    // tier cap and rep target), not by today's deployment — and by its
    // UN-eased deployment (seed protection: athUnadapted strips the
    // day's check-in adaptations, so a fatigue easing never lowers —
    // or raises — the seed). For an Alternatives variation, resolve
    // the variation itself as deployed in that day's slot, so it is
    // judged by its own cap and rep target.
    const original = journalExercises(priorWeek, priorDay, athUnadapted(record)).find(entry => entry.id === exercise.id);
    if (!original) return null;
    const deployed = exercise.logKey && typeof swapChoices === "function"
      ? (swapChoices(original).find(option => option.logKey === exercise.logKey) ?? original)
      : original;
    if (!Number.isFinite(deployed.cap)) return null;
    const last = rows[rows.length - 1];
    const lastLoad = Number(last.load);
    const adjustment = athAdjustment(deployed, last);
    if (!adjustment) return null;
    const exposures = athExposuresBefore(week, day, sessions, exercise.id, exercise.logKey ?? null);
    // HIGH-day step rule: the anchor lift itself (never a swapped
    // variation of it), every set at the top of the rep range at or
    // under cap, steps up by the experience step — but only once the
    // calibration window has closed.
    const isAnchorLift = !exercise.logKey && (athAnchorLiftIds[record.anchor] ?? []).includes(exercise.id);
    const cleanHighDay = record.band === "high" && isAnchorLift &&
      rows.every(row => (row.reps ?? row.value) != null && (row.reps ?? row.value) !== "" && row.rpe != null && row.rpe !== "" && Number(row.reps ?? row.value) >= deployed.target && Number(row.rpe) >= 1 && Number(row.rpe) <= deployed.cap);
    if (cleanHighDay && exposures >= window && adjustment.pct > 0 && rows.length >= deployed.sets) {
      const step = exercise.perHand ? 2.5 : (settings.experience === "novice" ? 2.5 : 5);
      return {
        weight: lastLoad + step, units: " lb", direction: "up", attempted: lastLoad, week: priorWeek + 1,
        reason: `clean HIGH day in week ${priorWeek + 1} — every set at the top of the range, at or under the RPE ${deployed.cap} cap`
      };
    }
    if (adjustment.pct === 0) {
      return {
        weight: lastLoad, units: " lb", direction: "hold", attempted: lastLoad, week: priorWeek + 1,
        reason: `week ${priorWeek + 1}'s last set: ${adjustment.reason} — start here`
      };
    }
    return {
      weight: athApplyAdjustment(lastLoad, exercise, adjustment.pct), units: " lb",
      direction: adjustment.pct > 0 ? "up" : "down", attempted: lastLoad, week: priorWeek + 1,
      reason: `week ${priorWeek + 1}'s last set: ${adjustment.reason}`
    };
  }
  return null;
}

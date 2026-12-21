// CGA ALLOY — original 8-week hybrid template (strength + engine). Built
// 2026-12-13 from the weekly trends + research pass (see CHANGELOG): hybrid
// strength-and-endurance training (the HYROX-style boom), wearables
// (ACSM's No. 1 trend, used here for heart-rate targets with a talk-test
// fallback), power for longevity, and balance/core work. Uses the existing
// CGA readiness interface; no endorsement implied.
const programMeta = { program: "alloy", version: "v1" };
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
  gear: { cables: true, dipBars: false, stabilityBall: false, kettlebells: true, treadmill: true, bands: false, pullUp: false, plyoBox: false, medBalls: false },
  conditioningModality: "treadmill"
});
function athSettingsKey() {
  let account = "alloy";
  try { if (typeof journalAccount !== "undefined" && journalAccount) account = journalAccount; } catch { /* journal.js not loaded (harness) */ }
  return `triphasic-alloy-settings:${account}`;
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

// ---- Program skeleton ------------------------------------------------------

const athAnchorOrder = ["squat", "hinge", "press"];
const athAnchorTitles = { squat: "Squat", hinge: "Hinge", press: "Press" };
// The shared template interface name (app.js renders the banner and the
// history titles from it).
const rpeAnchorTitles = athAnchorTitles;
const athBandCaps = { high: 8, mid: 7, low: 6 };
const rpeBandLabels = { high: "HIGH", mid: "MID", low: "LOW" };

const weeks = Array.from({length:8}, (_,i)=>({
 phase:["Base","Base","Build","Unload","Strength","Strength","Peak","Unload + retest"][i],
 focus:["Learn the main lifts at RPE 7; finishers stay steady, never all-out.","Add a set; keep 2–3 reps in reserve on every main-lift set.","Heavier sets of 5; the finisher gets longer, not faster.","Unload: lighter weights, half the sets, easier versions of the barbell lifts.","Strength block: sets of 5, then 4, then 3 — move the weight with intent.","Heavier and fewer reps; finishers stretch to 12 minutes.","Peak week: crisp heavy triples and the longest finisher of the cycle.","Unload + retest: lighter week, then repeat the week-1 engine day and compare your note."][i]
}));

const phases = [0, 1].flatMap(block => [
  { name: `Block ${block + 1} · ${block ? "Strength" : "Base"}`, style: "strength", start: block * 4, end: block * 4 + 3 },
  { name: `Block ${block + 1} · Unload`, style: "unloading", start: block * 4 + 3, end: block * 4 + 4 }
]);
const phaseGroups = [0, 1].map(block => [
  `Block ${block + 1} · Weeks ${block * 4 + 1}–${block * 4 + 4}`,
  phases.slice(block * 2, block * 2 + 2)
]);
const unloadWeek = -1;
const isPowerWeek = () => false;
const legacyUnload = () => false;
const progressLifts = [["al-squat", 0], ["al-rdl", 1], ["al-bench", 2]];

const days = [
  { name: "Session 1", when: "Session 1", short: "Day 1", label: "Strength + engine" },
  { name: "Session 2", when: "Session 2", short: "Day 2", label: "Strength + engine" },
  { name: "Session 3", when: "Session 3", short: "Day 3", label: "Strength + engine" },
  { name: "Engine day", when: "Any day", short: "Day 4", label: "Engine" }
];

const startingLoads = Object.fromEntries(["al-squat","al-goblet","al-rdl","al-dbrdl","al-bench","al-dbbench","al-kbswing","al-dbswing","al-revlunge","al-rfess","al-stepup","al-sldl","al-row","al-csrow","al-pulldown"].map(id=>[id,"Start with a load you can move for the prescribed reps at RPE 6 — about four reps left."]));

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
function athAnchorFor(week, day, sessions) {
  return athAnchorOrder[athRotationIndex(week, day, sessions) % 3];
}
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
  { id: "calves", label: "Calves", slots: ["finisher"] },
  { id: "fullbody", label: "Full body", slots: [] }
];
const rpeAreaLabel = id => rpeFatigueAreas.find(area => area.id === id)?.label ?? id;
const athExerciseSlots = {
 "al-squat":"squat","al-goblet":"squat","al-boxsquat":"squat","al-revlunge":"squat","al-rfess":"squat","al-stepup":"squat","al-supported":"squat",
 "al-boxjump":"squat","al-squatjump":"squat","al-snapdown":"squat","al-march":"squat","al-fin-lunge":"squat",
 "al-rdl":"hinge","al-dbrdl":"hinge","al-bridge":"hinge","al-sldl":"hinge","al-kbswing":"hinge","al-dbswing":"hinge",
 "al-bench":"press","al-dbbench":"press","al-incline":"press","al-mbpass":"press","al-plyopush":"press",
 "al-row":"pull","al-csrow":"pull","al-pulldown":"pull","al-pullup":"pull","al-prone":"pull",
 "al-fin-carry":"carry","al-fin-wallball":"finisher","al-fin-thruster":"finisher",
 "al-pallof":"finisher","al-deadbug":"finisher","al-sideplank":"finisher"
};

function athEntrySlots(exercise,role) {
 const id=exercise?.id, slots=[athExerciseSlots[id]].filter(Boolean);
 if(["al-boxjump","al-squatjump","al-snapdown","al-march"].includes(id)) slots.push("finisher","hinge");
 if(["al-kbswing","al-dbswing"].includes(id)) slots.push("carry");
 if(id==="al-fin-carry") slots.push("hinge","pull","finisher");
 if(id==="al-fin-lunge") slots.push("finisher");
 if(["al-fin-wallball","al-fin-thruster"].includes(id)) slots.push("squat","press");
 if(["al-pallof","al-deadbug","al-sideplank"].includes(id)) slots.push("hinge");
 if(role==="finisher")slots.push("finisher");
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

// ALLOY programming. One session = power opener (fresh, full intent) ->
// one heavy main lift -> a unilateral + pull pair with a core move ->
// a short engine finisher. The engine work comes after the lifting on
// purpose: concurrent training does not blunt strength or muscle gains,
// but power suffers most when endurance work comes first in the same
// session (Schumann et al. 2022, Sports Med). Main lifts stay at 2–3
// reps in reserve — failure is not needed for strength or size
// (Grgic et al. 2022).
function athBlockOf(w){return {block:Math.floor(w/4)+1,blockWeek:w%4+1};}
const alReps=[8,6,5,6,5,4,3,5], alSets=[3,4,4,4,4,5,5,4];
const alFinisherMinutes=[8,10,12,6,10,12,14,6];
const alPower="Power first, while you are fresh: move every rep as fast as you can control, with a full reset between reps. Stop the set the moment speed drops. Rest 90 sec.";
const alMain="Main lift. Leave 2–3 reps in reserve — no grinding. Rest 2–3 min.";
const alPair="Alternate the paired exercises with controlled reps. Rest 60–90 sec after each round.";
const alEngineHow="It comes after the lifting on purpose. Steady-hard (RPE 7–8): a pace you could hold for the whole clock. Watch on? Stay around 80–90% of your max heart rate; no watch, you can say a few words at a time. Log the minutes worked and put your rounds in the note.";
function alSession(anchor,ctx,band){
 const {weekIndex:w,cap,settings,deload}=ctx, low=band==="low", mid=band==="mid", novice=settings.experience==="novice";
 const g=settings.gear??{};
 const primary=low?2:Math.max(2,alSets[w]-(mid?1:0));
 const reps=low?10:alReps[w];
 const n=low||mid?2:3, openSets=mid?2:3, later=w>=4;
 const result=[];
 const add=(ex,role="main",anchorEntry=false)=>result.push({ex,role,anchorEntry});
 const weighted=(id,name,sets,target,side=false,perHand=false,group=null,detail=alPair,c=cap)=>lift(id,name,sets,target,side?"reps/side":"reps",detail,side,c,{perHand,...(group?{group}:{})});
 const body=(id,name,sets,target,side=false,group=null,detail=alPair,extra={})=>item(id,name,sets,target,side?"reps/side":"reps",detail,side,{...(group?{group}:{}),...extra});
 // 1. Power opener — not on LOW days; novices get a grounded version of the jump.
 if(low){
  add(body("al-march","Fast standing march",2,6,true,null,"Drive the knee up briskly without leaving the ground. Rest 45 sec."),"opener");
 }else if(anchor==="squat"){
  if(novice) add(body("al-snapdown","Snap-down to athletic stance",openSets,4,false,"P","Rise onto the toes, then snap into a quiet athletic stance. Feet stay on the floor. Rest 60 sec."),"opener");
  else if(g.plyoBox) add(body("al-boxjump","Box jump",openSets,3,false,"P","Use a low box. Jump up, land soft, then step down — never jump down. "+alPower,{plyo:true}),"opener");
  else add(body("al-squatjump","Bodyweight squat jump",openSets,3,false,"P","Land quietly and hold the landing for a second. "+alPower,{plyo:true}),"opener");
 }else if(anchor==="hinge"){
  if(g.kettlebells) add(weighted("al-kbswing","Kettlebell swing",openSets,8,false,false,"P",alPower,Math.min(7,cap)),"opener");
  else add(weighted("al-dbswing","Dumbbell swing",openSets,8,false,false,"P","Hold one dumbbell by the end. "+alPower,Math.min(7,cap)),"opener");
 }else{
  if(g.medBalls) add(body("al-mbpass","Medicine-ball chest pass",openSets,5,false,"P","Throw hard into a wall or to a partner; catch, reset, repeat. "+alPower),"opener");
  else add(body("al-plyopush","Fast incline push-up",openSets,5,false,"P","Hands on a bench; press away fast, hands stay on the bench. "+alPower),"opener");
 }
 // 2. Main lift — the anchor of the day.
 const main={
  squat: low?body("al-boxsquat","Bodyweight box squat",primary,reps,false,null,"Sit back to a box or bench and stand tall. Smooth, pain-free reps. Rest 60 sec.")
   : novice?weighted("al-goblet","Goblet squat",primary,reps,false,false,null,alMain)
   : weighted("al-squat","Back squat",primary,reps,false,false,null,alMain),
  hinge: low?body("al-bridge","Glute bridge",primary,reps,false,null,"Squeeze the glutes at the top; keep ribs down. Rest 60 sec.")
   : novice?weighted("al-dbrdl","Dumbbell Romanian deadlift",primary,reps,false,true,null,alMain)
   : weighted("al-rdl","Barbell Romanian deadlift",primary,reps,false,false,null,alMain),
  press: low?body("al-incline","Incline push-up",primary,reps,false,null,"Hands on a bench or counter; body in one line. Rest 60 sec.")
   : novice?weighted("al-dbbench","Dumbbell bench press",primary,reps,false,true,null,alMain)
   : weighted("al-bench","Barbell bench press",primary,reps,false,false,null,alMain)
 }[anchor];
 add(main,"main",true);
 // 3. Unilateral + pull pair, plus a core move (balance and trunk control).
 const prone=()=>body("al-prone","Prone W raise",n,10,false,"B","No load; squeeze the shoulder blades gently. "+alPair);
 const supported=()=>body("al-supported","Supported split squat",n,8,true,"B",alPair);
 if(anchor==="squat"){
  add(low?supported():later?weighted("al-rfess","Rear-foot-elevated split squat",n,8,true,true,"B"):weighted("al-revlunge","Dumbbell reverse lunge",n,8,true,true,"B"),"accessory");
  add(low?prone():weighted("al-row","One-arm dumbbell row",n,10,true,false,"B"),"accessory");
  add(!low&&(g.cables||g.bands)?body("al-pallof","Pallof press",n,8,true,"B","Cable or band at chest height; press out and resist the twist. Rest 45 sec."):body("al-deadbug","Dead bug",n,6,true,"B","Keep the low back still and exhale as you reach. Rest 45 sec."),"accessory");
 }else if(anchor==="hinge"){
  add(low?supported():weighted("al-stepup","Dumbbell step-up",n,8,true,true,"B"),"accessory");
  add(low?prone():g.pullUp&&!novice?body("al-pullup","Pull-up",n,5,false,"B","Use a band for assistance as needed; stop before grinding. "+alPair):g.cables?weighted("al-pulldown","Lat pulldown",n,10,false,false,"B"):weighted("al-row","One-arm dumbbell row",n,10,true,false,"B"),"accessory");
  add(item("al-sideplank","Side plank",n,later?30:20,"sec/side","Bent knees are fine. Stack the hips and breathe. Rest 45 sec.",true,{group:"B"}),"accessory");
 }else{
  add(low?body("al-bridge","Glute bridge",n,10,false,"B",alPair):weighted("al-sldl","Single-leg dumbbell Romanian deadlift",n,8,true,false,"B","Hold a support with the free hand if you need it. "+alPair),"accessory");
  add(low?prone():weighted("al-csrow","Chest-supported dumbbell row",n,10,false,true,"B"),"accessory");
  add(body("al-deadbug","Dead bug",n,6,true,"B","Keep the low back still and exhale as you reach. Rest 45 sec."),"accessory");
 }
 // 4. Engine finisher — HIGH and MID only, never on a LOW day.
 if(!low){
  const minutes=mid||deload?6:alFinisherMinutes[w];
  const finisher=anchor==="squat"
   ? item("al-fin-carry","Engine finisher · row + farmer carry",1,minutes,"min",`${minutes}-min clock: 250 m row (or 200 m run / 0.3 mi bike), then a 40 m farmer carry with two heavy dumbbells. Repeat until the clock ends. ${alEngineHow}`)
   : anchor==="hinge"
   ? item("al-fin-lunge","Engine finisher · lunges + engine",1,minutes,"min",`${minutes}-min clock: alternate 1 min of walking lunges (bodyweight or light dumbbells) with 1 min on the rower, bike or treadmill. ${alEngineHow}`)
   : g.medBalls
   ? item("al-fin-wallball","Engine finisher · wall balls + row",1,minutes,"min",`${minutes}-min clock, every minute: 8 wall balls to a target, then row easy for the rest of the minute. ${alEngineHow}`)
   : item("al-fin-thruster","Engine finisher · dumbbell thrusters + row",1,minutes,"min",`${minutes}-min clock, every minute: 8 light dumbbell thrusters, then row or bike easy for the rest of the minute. ${alEngineHow}`);
  add(finisher,"finisher");
 }
 return result;
}
function athHighSession(a,c){return alSession(a,c,"high")}
function athMidSession(a,c){return alSession(a,c,"mid")}
function athLowSession(a,c){return alSession(a,c,"low")}
function athBenchmarks(){return []}


// ---- Engine day (Day 4) -----------------------------------------------------
//
// Three correlated versions — treadmill, stationary bike, rower — behind the
// same modality toggle. HIGH is the Norwegian 4×4 (4 × 4 min at 85–95% of
// max heart rate with 3 min easy between): in Helgerud et al. 2007 (MSSE)
// it raised VO2max more than steady or threshold work of the same total
// load. MID is a Zone 2 steady piece; LOW is an easy 20 minutes. Unload
// weeks run HIGH as MID (getSession).

function athCondModality(settings) {
  return athConditioningModalities.includes(settings?.conditioningModality) ? settings.conditioningModality : "treadmill";
}
const alHard="Hard = 85–95% of your max heart rate if you wear a watch, or a pace where you can only say a few words (RPE 8–9). Each 4 minutes should feel hard but repeatable — even, never all-out.";
function athTreadmillSession(band,onMachine){
 const where=onMachine?"":" No treadmill? Use a hill outdoors.";
 if(band==="high")return [item("al-eng-tread-4x4","Norwegian 4×4 · treadmill",1,38,"min",`10 min easy warm-up, then 4 × 4 min hard with 3 min easy walking between; 7 min easy to finish. Run, or walk at a steep incline. ${alHard}${where}`)];
 return [item("al-eng-tread",band==="mid"?"Zone 2 · steady incline walk or jog":"Easy walk",1,band==="mid"?35:20,"min",(band==="mid"?"Steady pace you could keep for an hour — you can speak in full sentences (about 60–70% of max heart rate).":"Fully conversational. Today is about blood flow, not work.")+where)];
}
function athBikeSession(band) {
  if (band === "high") return [item("al-eng-bike-4x4", "Norwegian 4×4 · bike", 1, 38, "min",
    `10 min easy spin, then 4 × 4 min hard in a big gear with 3 min easy spinning between; 7 min easy to finish. ${alHard}`)];
  return [item("al-eng-bike", band === "mid" ? "Zone 2 · steady bike" : "Easy spin", 1, band === "mid" ? 35 : 20, "min",
    band === "mid" ? "A steady gear you could keep for an hour — you can speak in full sentences." : "The lightest gear, no pressure. Blood flow, not work.")];
}
function athRowerSession(band) {
  if (band === "high") return [item("al-eng-row-4x4", "Norwegian 4×4 · rower", 1, 38, "min",
    `10 min easy rowing, then 4 × 4 min hard with 3 min easy rowing between; 7 min easy to finish. Drive with the legs; keep the recovery slow. ${alHard}`)];
  return [item("al-eng-row", band === "mid" ? "Zone 2 · steady row" : "Easy row", 1, band === "mid" ? 35 : 20, "min",
    band === "mid" ? "Smooth strokes you could keep for an hour — you can speak in full sentences." : "Gentle strokes, fully conversational. Blood flow, not work.")];
}
function athConditioningSession(band, settings) {
  const modality = athCondModality(settings);
  if (modality === "bike") return athBikeSession(band);
  if (modality === "rower") return athRowerSession(band);
  return athTreadmillSession(band, !!settings?.gear?.treadmill);
}
const athCondFocus = {
  treadmill: { high: "Norwegian 4×4 — the interval set best known for raising VO2max. About 38 minutes.", mid: "Zone 2 — a steady 35 minutes at a pace you could talk through.", low: "An easy walk — about 20 minutes. Blood flow, not work." },
  bike: { high: "Norwegian 4×4 on the bike — about 38 minutes.", mid: "Zone 2 — a steady 35-minute ride.", low: "An easy spin — about 20 minutes. Blood flow, not work." },
  rower: { high: "Norwegian 4×4 on the rower — about 38 minutes.", mid: "Zone 2 — a steady 35-minute row.", low: "An easy row — about 20 minutes. Blood flow, not work." }
};

const athTierMinutes = {
  squat: { high: 60, mid: 46, low: 28 },
  hinge: { high: 58, mid: 45, low: 27 },
  press: { high: 58, mid: 45, low: 27 }
};
const athTierFocus={
 high:"Power first, one heavy main lift, a unilateral pair, then a short engine finisher. Strong and fit at the same time.",
 mid:"Same order, fewer sets and a lower cap, and a 6-minute finisher.",
 low:"Bodyweight strength and balance only — no jumps, no finisher. Stop any painful exercise."
};
const athWarmups={
 high:"6–8 min: easy row or bike, then single-leg balance reach, hip switches, world's greatest stretch, scapular push-ups and two light ramp-up sets of the main lift.",
 mid:"5 min: easy row or bike, single-leg balance reach, hip switches and light ramp-up sets.",
 low:"3–5 min easy march, gentle joint circles and supported single-leg balance. Stop if pain occurs."
};
// ---- Session construction ----------------------------------------------------

function athCap(band, deload) { return athBandCaps[band] - (deload ? 1 : 0); }

// Experience scaling: accessories and finishers move; anchors, openers
// and main circuits do not. Novices take the low end (finishers
// optional on MID/LOW), experienced trainees take an extra set.
function athScale(exercise,role,band,experience){return exercise;}

// The raw deployed entries for a lifting day (builders + experience
// scaling, before any check-in adaptation) — shared by getSession and
// the deploy planner so both see the same session.
function athSessionBuild(weekIndex, dayIndex, record) {
  const settings = rpeSettings();
  const band = ["high", "mid", "low"].includes(record?.band) ? record.band : null;
  const deployed = band ?? "high";
  const { block, blockWeek } = athBlockOf(weekIndex);
  const deload = blockWeek === 4;
  const sessions = athJournalSessions();
  const anchor = athAnchorOrder.includes(record?.anchor) ? record.anchor : athAnchorFor(weekIndex, dayIndex, sessions);
  const cap = athCap(deployed, deload);
  const ctx = {
    cap, deload, settings, weekIndex, block,
    rotation: athRotationIndex(weekIndex, dayIndex, sessions),
    openerCap: Math.min(7, cap),
    experienced: settings.experience === "experienced"
  };
  const built = deployed === "high" ? athHighSession(anchor, ctx)
    : deployed === "mid" ? athMidSession(anchor, ctx) : athLowSession(anchor, ctx);
  const entries = built.map(entry => ({
    ex: athScale(entry.ex, entry.role, deployed, settings.experience),
    role: entry.role, anchorEntry: entry.anchorEntry === true
  }));
  return { settings, band, deployed, deload, anchor, entries };
}

function getSession(weekIndex, dayIndex, record) {
  const base = { ...days[dayIndex], optional: dayIndex === 3, focus: weeks[weekIndex].focus };
  const { block, blockWeek } = athBlockOf(weekIndex);
  const deload = blockWeek === 4;
  const settings = rpeSettings();
  const band = ["high", "mid", "low"].includes(record?.band) ? record.band : null;
  const deployed = band ?? "high";
  const stamps = { rpePicker: !band, rpeBand: deployed, rpeBlock: block, rpeBlockWeek: blockWeek, rpeDeload: deload, pickerRange: "27–60" };

  if (dayIndex === 3) {
    const modality = athCondModality(settings);
    // Pain and full-body soreness gentle the conditioning day (see
    // athCondTier); the record's band — and its stamps — stay as deployed.
    const cond = athCondTier(deployed, record);
    if ((record?.checkin?.fatigue ?? []).some(f=>f?.kind==="pain")) return {...base,...stamps,rpeAnchor:"conditioning",rpeModality:modality,name:"Recovery check",warmup:"Rest and reassess.",focus:"Skip conditioning while pain is present.",duration:0,exercises:[]};
    if(deload && cond.tier==="high")cond.tier="mid";
    return {
      ...base, ...stamps, rpeAnchor: "conditioning", rpeModality: modality,
      name: "Engine day",
      warmup: "The first minutes are the warm-up — start easier than you think and build into it.",
      focus: athCondFocus[modality][cond.tier],
      duration: cond.tier === "high" ? 38 : cond.tier === "mid" ? 35 : 20,
      rpeCondNote: cond.note,
      exercises: athConditioningSession(cond.tier, settings)
    };
  }

  const { anchor, entries } = athSessionBuild(weekIndex, dayIndex, record);
  const sessions = athJournalSessions();
  const window = athCalibrationWindow(settings.experience);
  const exercises = entries.flatMap(entry => {
    // The record's stamped fatigue adaptations ease the deployment
    // (a step-4 pain removal drops the exercise entirely).
    const adapted = athApplyAdaptations(entry.ex, entry.role, entry.anchorEntry, record);
    if (!adapted) return [];
    if (entry.role === "main" && adapted.weighted && band &&
        athExposuresBefore(weekIndex, dayIndex, sessions, adapted.id) < window) {
      return [{ ...adapted, detail: `${adapted.detail} Calibration set: make set 1 a feeler at about RPE 5 — let the per-set table set the working load from there.` }];
    }
    return [adapted];
  });
  // Week 8 benchmarks ride inside the normal sessions, appended after
  // scaling, adaptation and calibration mapping — nothing eases them.
  const withBenchmarks = exercises;
  return {
    ...base, ...stamps, rpeAnchor: anchor,
    name: band ? `${athAnchorTitles[anchor]} anchor · ${rpeBandLabels[deployed]} day` : `${athAnchorTitles[anchor]} anchor · readiness check`,
    warmup: athWarmups[deployed],
    focus: athTierFocus[deployed],
    duration: athTierMinutes[anchor][deployed],
    exercises: withBenchmarks
  };
}

// Every exercise the builders can emit, across the equipment profiles
// (full, minimal, bands, pull-up bar, and the athlete additions — plyo
// box and medicine balls), the opener progressions across the blocks,
// and every conditioning modality, so sets logged under any tier or
// profile still render in History after the deployment changes.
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
    for (const weekIndex of [0, 2, 4, 6, 7]) {
      for (const anchor of athAnchorOrder) {
        for (const rotation of [0, 1, 2]) {
          for (const band of ["high", "mid", "low"]) {
            const cap = athBandCaps[band];
            const ctx = { cap, openerCap: Math.min(7, cap), deload: false, settings, weekIndex, rotation, block: athBlockOf(weekIndex).block, experienced: settings.experience === "experienced" };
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

// ---- Progression: the design's per-set percentage table ---------------------
//
// One table drives both surfaces (dispatched from progression.js when
// this program is active): the within-session next-set suggestion, and
// the seed for the next session — the day's FINAL adjustment is applied
// to the day's final logged load for that exercise. All reps at
// RPE <= cap-1 -> +2.5%, all reps at cap -> hold, all reps over cap ->
// -5%, missed reps -> -5% (1), -7.5% (2), -10% (3+, or any RPE 10; on a
// LOW day the exercise's last set is dropped instead — the suggestion
// says so). Loads round to loadable increments: 5 lb total, 2.5 lb
// per hand.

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

const athAnchorLiftIds = { squat: ["al-squat", "al-goblet"], hinge: ["al-rdl", "al-dbrdl"], press: ["al-bench", "al-dbbench"] };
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
    if (cleanHighDay && exposures >= window) {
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

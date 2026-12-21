// CGA COBALT — original 8-week muscle-building template (stretch-focused
// hypertrophy). Built 2026-12-18 from the weekly trends + research pass
// (see CHANGELOG): "2027 is the year of muscle" (NASM 2027 trends report —
// strength for long-term health, women's and life-stage strength, muscle
// on weight-management medication), ACSM 2027 (wearables, older adults,
// traditional strength training), and the long-muscle-length research
// (Wolf et al. 2025 systematic review; Wolf et al. 2025 PeerJ trial) plus
// the weekly-set dose-response work (Pelland et al. 2024; Lyristakis et al.
// 2026). Uses the existing CGA readiness interface; no endorsement implied.
//
// The idea, in one line: three short full-body sessions where every
// exercise is picked to load the muscle where it is longest (the bottom of
// a deep squat, the stretch of a Romanian deadlift, a dumbbell press that
// sinks below the chest), three working sets at most, more legs and back
// than mirror muscles, and an easy Zone 2 day.
const programMeta = { program: "cobalt", version: "v1" };
const benchmarkExerciseId = null;
const healthExportEnabled = false;

// ---- Template settings (device-local) -------------------------------------

const athConditioningModalities = ["treadmill", "bike", "rower"];
const athDefaultSettings = () => ({
  experience: "intermediate",
  // A muscle-building gym list. Gear a profile never saved resolves
  // unticked — never silently on.
  gear: { cables: true, dipBars: false, stabilityBall: false, kettlebells: false, treadmill: true, bands: false, pullUp: false },
  conditioningModality: "treadmill"
});
function athSettingsKey() {
  let account = "cobalt";
  try { if (typeof journalAccount !== "undefined" && journalAccount) account = journalAccount; } catch { /* journal.js not loaded (harness) */ }
  return `triphasic-cobalt-settings:${account}`;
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
// The setup panel's equipment labels for this template.
const templateGearLabels = { cables: "Cable machine", dipBars: "Dip bars", stabilityBall: "Stability ball", kettlebells: "Kettlebells", treadmill: "Treadmill", bands: "Resistance bands", pullUp: "Pull-up bar" };
const athCalibrationWindow = experience => ({ novice: 3, intermediate: 2, experienced: 1 })[experience] ?? 2;

// ---- Program skeleton ------------------------------------------------------

const athAnchorOrder = ["squat", "hinge", "press"];
const athAnchorTitles = { squat: "Squat", hinge: "Hinge", press: "Press" };
const rpeAnchorTitles = athAnchorTitles;
const athBandCaps = { high: 8, mid: 7, low: 6 };
const rpeBandLabels = { high: "HIGH", mid: "MID", low: "LOW" };

const weeks = Array.from({length:8}, (_,i)=>({
 phase:["Base","Base","Build","Bridge unload","Growth","Growth","Peak","Unload + retest"][i],
 focus:["Learn the deep positions: sets of 12 at RPE 7, slow on the way down.","Sets of 10. Same weights as last week or a little heavier — every rep reaches the stretch.","Sets of 10, heavier than week 2. Still 2–3 reps left in the tank on every set.","Bridge week: every set stays, but weights drop to about 75% and the effort cap drops by one. Practice the stretch, recover, then build again.","Sets of 8. On HIGH days, the last set of some exercises adds a few half reps in the stretched position.","Sets of 8, heavier than week 5. Keep the slow lowering.","Peak week: sets of 6 on the main lift — the heaviest week of the cycle.","Unload + retest: half the sets and lighter weights. On a HIGH day, redo your week-1 main-lift weight for as many clean reps as you can and compare."][i]
}));

const phases = [0, 1].flatMap(block => [
  { name: `Block ${block + 1} · ${block ? "Growth" : "Base"}`, style: "strength", start: block * 4, end: block * 4 + 3 },
  { name: block ? "Block 2 · Unload + retest" : "Block 1 · Bridge unload", style: "unloading", start: block * 4 + 3, end: block * 4 + 4 }
]);
const phaseGroups = [0, 1].map(block => [
  `Block ${block + 1} · Weeks ${block * 4 + 1}–${block * 4 + 4}`,
  phases.slice(block * 2, block * 2 + 2)
]);
// Week 4 is this template's own "in between" unload (see cycles.js
// cgaTemplateUnload): the sets stay, the shared rules still drop the
// weights to 75% and swap the barbell lifts, and the cap drops by one.
// Week 8 is the full shared unload (half the sets) plus the retest.
const unloadWeek = 3;
const isPowerWeek = () => false;
const legacyUnload = () => false;
const progressLifts = [["co-squat", 0], ["co-rdl", 1], ["co-dbbench", 2]];

const days = [
  { name: "Session 1", when: "Session 1", short: "Day 1", label: "Full-body muscle" },
  { name: "Session 2", when: "Session 2", short: "Day 2", label: "Full-body muscle" },
  { name: "Session 3", when: "Session 3", short: "Day 3", label: "Full-body muscle" },
  { name: "Zone 2 day", when: "Any day", short: "Day 4", label: "Easy cardio" }
];

const startingLoads = Object.fromEntries(["co-squat","co-goblet","co-goblet-deep","co-rdl","co-dbrdl","co-dbbench","co-incline-db","co-rfess","co-split","co-legcurl","co-pullover","co-pulldown","co-latpull","co-dbrow","co-cablerow","co-csrow","co-cablelat","co-latraise","co-calf"].map(id=>[id,"Start with a load you can lift for the prescribed reps at RPE 6 — about four reps left — through the full stretched range."]));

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
// The anchor advances once per completed lifting session, regardless of
// the calendar: count finished Day 1-3 sessions in earlier slots.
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
// The same Adaptive Readiness machinery as the other readiness templates:
// workday RPE, the readiness inputs (energy, soreness, sleep) and exercise
// RPE are recorded separately and never conflated. The score is a stated
// starting rule, not validated science (range 3-30).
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

// Localized fatigue: the same nine areas, each mapped to the movement
// slot(s) it can ease. Lateral raises and pullovers sit with the press
// (shoulders / chest); calves and the trunk move sit in "finisher".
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
 "co-squat":"squat","co-goblet":"squat","co-goblet-deep":"squat","co-rfess":"squat","co-split":"squat",
 "co-bwsquat":"squat","co-boxsquat":"squat","co-supported":"squat",
 "co-rdl":"hinge","co-dbrdl":"hinge","co-legcurl":"hinge","co-hingedrill":"hinge","co-bridge":"hinge",
 "co-dbbench":"press","co-incline-db":"press","co-dips":"press","co-cgpush":"press","co-incline":"press",
 "co-cablelat":"press","co-latraise":"press",
 "co-pullover":"pull","co-pulldown":"pull","co-latpull":"pull","co-chinup":"pull","co-dbrow":"pull",
 "co-cablerow":"pull","co-csrow":"pull","co-pronew":"pull","co-proney":"pull","co-pronet":"pull",
 "co-calf":"finisher","co-calf-bw":"finisher",
 "co-deadbug":"finisher","co-rollout":"finisher","co-birddog":"finisher"
};
function athEntrySlots(exercise,role) {
 const id=String(exercise?.id ?? "").replace(/-benchmark$/, "");
 const benchmarkSlot={"co-squat":"squat","co-goblet":"squat","co-rdl":"hinge","co-dbrdl":"hinge","co-dbbench":"press"};
 const slots=[athExerciseSlots[id] ?? (exercise?.retestOf ? benchmarkSlot[exercise.retestOf] : undefined)].filter(Boolean);
 if(id==="co-pullover") slots.push("press");
 if(["co-rfess","co-split","co-goblet-deep"].includes(id)) slots.push("hinge");
 if(["co-deadbug","co-rollout","co-birddog"].includes(id)) slots.push("hinge");
 if(["co-cablerow","co-csrow","co-dbrow","co-chinup","co-pulldown","co-latpull"].includes(id)) slots.push("carry");
 if(role==="finisher") slots.push("finisher");
 return [...new Set(slots)];
}

// The slot's gentlest existing alternative: the last bodyweight option in
// the slot's Alternatives list (authored with the bodyweight option last).
function athGentlestAlternative(exercise) {
  if (typeof swapChoices !== "function") return null;
  const activeKey = exercise?.logKey ?? exercise?.id;
  const visible = swapChoices(exercise).filter(option =>
    typeof swapOptionVisible !== "function" || swapOptionVisible(option, activeKey));
  const bodyweight = visible.filter(option => option.weighted === false);
  return bodyweight.length ? bodyweight[bodyweight.length - 1] : null;
}

// One slot action on one exercise: step 1 trims the cap by 1 (never below
// 6), step 2 trims the cap and one set (floors: main lift 2, others 1),
// step 3 substitutes the gentlest alternative, step 4 removes (pain).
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

// Plan the easings for a deployed session: one easing per slot, pain skips
// the hierarchy, a LOW day substitutes, a slot at its floor is kept.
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
      adaptations.push({ slot, step: 4, kind: "pain", reason: painAreas.map(area => area.label).join(" + ") });
      notes.push(`${slot} removed for ${painAreas[0].label.toLowerCase()} pain — stop and reassess`);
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

// The Zone 2 day's effective tier: pain deploys a recovery check, full-body
// soreness one tier gentler. Individual sore areas do not reach it.
function athCondTier(deployed, record) {
  const fatigue = Array.isArray(record?.checkin?.fatigue) ? record.checkin.fatigue : [];
  if (fatigue.some(flag => flag?.kind === "pain")) {
    return { tier: "low",
      note: "Pain flagged — today's cardio is the gentlest version. Stop and reassess: if the pain persists or sharpens, skip the session." };
  }
  if (fatigue.some(flag => flag?.area === "fullbody" && flag?.kind === "sore")) {
    const gentler = { high: "mid", mid: "low", low: "low" }[deployed] ?? deployed;
    return { tier: gentler,
      note: gentler !== deployed ? "Full-body soreness — today's cardio runs one tier gentler." : null };
  }
  return { tier: deployed, note: null };
}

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
        notes.push("pain flagged — gentlest cardio today, stop and reassess");
      } else if (fatigue.some(flag => flag?.area === "fullbody" && flag?.kind === "sore") && band !== "low") {
        notes.push("full-body soreness — cardio one tier gentler");
      }
    } else {
      const plan = athPlanAdaptations(band, checkin, athSessionBuild(weekIndex, dayIndex, record).entries);
      adaptations = plan.adaptations;
      notes.push(...plan.notes);
    }
  }
  return { adaptations, whyLine: athWhyLine(checkin, band, notes), score: result.score, capsFired: result.capsFired };
}

// Seed protection: recommendations judge a finished day by its UN-eased
// deployment, so a check-in easing never moves the next weight.
function athUnadapted(record) {
  if (!record || !Array.isArray(record.adaptations) || !record.adaptations.length) return record;
  const copy = { ...record };
  delete copy.adaptations;
  return copy;
}

// ---- COBALT programming -------------------------------------------------------
//
// One session = one main lift taken through its deepest safe range -> two
// pairs of accessories chosen for the stretched position -> calves or trunk.
// Research basis (CHANGELOG 2026-12-18):
//  * Long muscle length: training where the muscle is longest "may be
//    superior" for growth (Wolf et al. 2025, systematic review, 8 studies,
//    preliminary evidence); lengthened partial reps matched full-range reps
//    in trained lifters (Wolf et al. 2025, PeerJ). So: full range, a slow
//    lowering and a brief pause in the stretch on every rep, and stretched
//    half reps only as an optional last-set add-on in weeks 5-7.
//  * Volume: muscle growth rises with weekly sets but with diminishing
//    returns (Pelland et al. 2024 preprint; Lyristakis et al. 2026 meta-
//    analysis shows a plateau for strength). So about 9-12 hard sets per
//    muscle a week, 3 sets per exercise at most — completion drops sharply
//    at a fourth prescribed set (Fitbod 2026 data).
//  * Balance: more legs and back than chest and arms ("lifters train what
//    they see": Fitbod 2026, 2.7× upper- vs lower-body sets).
//  * Effort: 2-3 reps in reserve under the band's RPE cap; failure is not
//    needed for growth (Grgic et al. 2022).
function athBlockOf(w){return {block:Math.floor(w/4)+1,blockWeek:w%4+1};}
const inMainReps=[12,10,10,10,8,8,6,8], inAccReps=[12,12,10,12,10,10,8,10];
const inStretch="Lower for 3 seconds and pause for 1 second in the deepest position you control — that stretched position is the point of this program.";
const inMain=`Main lift. ${inStretch} Leave 2–3 reps in reserve. Rest 2–3 min.`;
const inPair="Alternate the paired exercises. Slow lowering, a 1-second pause in the stretch, 2–3 reps in reserve. Rest 60–90 sec after each round.";
const inPartials=" Last set only: when you reach the rep target, add 3–4 half reps in the stretched half of the movement — still stop with 1–2 good reps left.";
const inRetest="Retest: load your week-1 weight for this lift. One set of as many clean, full-range reps as you can while keeping 2–3 in reserve. Compare the reps with week 1 — more reps at the same weight shows the muscle you built.";
function inSession(anchor,ctx,band){
 const {weekIndex:w,cap,settings,deload}=ctx, low=band==="low", mid=band==="mid", novice=settings.experience==="novice";
 const g=settings.gear??{};
 const mainSets=low?2:3, accSets=low?2:mid?2:3;
 const mainReps=low?12:inMainReps[w], reps=low?12:inAccReps[w];
 // Lengthened partials: HIGH days of the growth block (weeks 5-7), never
 // for novices, never on an unload week.
 const partials=band==="high" && w>=4 && w<=6 && !deload && !novice;
 const result=[];
 const add=(ex,role="accessory",anchorEntry=false)=>result.push({ex,role,anchorEntry});
 const weighted=(id,name,sets,target,{side=false,perHand=false,group=null,detail=inPair,lp=false}={})=>
  lift(id,name,sets,target,side?"reps/side":"reps",detail+(lp&&partials?inPartials:""),side,cap,{perHand,...(group?{group}:{}),...(lp&&partials?{lengthenedPartials:true}:{})});
 const body=(id,name,sets,target,{side=false,group=null,detail=inPair,unit=null}={})=>
  item(id,name,sets,target,unit??(side?"reps/side":"reps"),detail,side,{...(group?{group}:{})});
 if(low){
  // LOW: bodyweight and low-impact only — the same stretch-and-pause idea.
  const lowHow="Slow down, pause briefly at the bottom, smooth up. Stop any exercise that hurts. Rest 45–60 sec.";
  if(anchor==="squat"){
   add(body("co-bwsquat","Bodyweight squat",mainSets,mainReps,{detail:"Sit as deep as is comfortable and pause for 1 second. "+lowHow}),"main",true);
   add(body("co-bridge","Glute bridge",accSets,reps,{group:"A",detail:lowHow}));
   add(body("co-incline","Incline push-up",accSets,10,{group:"A",detail:"Hands on a bench or counter; let the chest sink between the hands. "+lowHow}));
   add(body("co-proney","Prone Y raise",accSets,10,{group:"B",detail:lowHow}));
   add(body("co-calf-bw","Supported single-leg calf raise",accSets,12,{side:true,group:"B",detail:"Hold a support; let the heel sink below the step, pause, then rise. "+lowHow}),"finisher");
  }else if(anchor==="hinge"){
   add(body("co-hingedrill","Hip hinge drill",mainSets,mainReps,{detail:"Push the hips back until the hamstrings stretch, pause, stand tall. "+lowHow}),"main",true);
   add(body("co-supported","Supported split squat",accSets,10,{side:true,group:"A",detail:"Hold a support; sink until the front thigh is loaded, pause. "+lowHow}));
   add(body("co-pronew","Prone W raise",accSets,10,{group:"A",detail:lowHow}));
   add(body("co-deadbug","Dead bug",accSets,6,{side:true,group:"B",detail:"Keep the low back still and exhale as you reach. Rest 45 sec."}),"finisher");
  }else{
   add(body("co-incline","Incline push-up",mainSets,mainReps,{detail:"Hands on a bench or counter; let the chest sink between the hands and pause. "+lowHow}),"main",true);
   add(body("co-boxsquat","Bodyweight box squat",accSets,reps,{group:"A",detail:lowHow}));
   add(body("co-pronet","Prone T raise",accSets,10,{group:"A",detail:lowHow}));
   add(body("co-birddog","Bird dog",accSets,6,{side:true,group:"B",detail:"Reach long and slow; keep the hips level. Rest 45 sec."}),"finisher");
  }
  return result;
 }
 // HIGH / MID: one main lift taken deep, then two stretch-focused pairs.
 const main={
  squat: novice?weighted("co-goblet","Goblet squat",mainSets,mainReps,{detail:inMain})
   : weighted("co-squat","High-bar back squat",mainSets,mainReps,{detail:inMain}),
  hinge: novice?weighted("co-dbrdl","Dumbbell Romanian deadlift",mainSets,mainReps,{perHand:true,detail:inMain})
   : weighted("co-rdl","Barbell Romanian deadlift",mainSets,mainReps,{detail:inMain}),
  press: weighted("co-dbbench","Flat dumbbell bench press",mainSets,mainReps,{perHand:true,detail:"Main lift. Let the dumbbells sink a little below the chest: lower for 3 seconds and pause for 1 second at the bottom. Leave 2–3 reps in reserve. Rest 2–3 min."})
 }[anchor];
 add(main,"main",true);
 const lateral=()=>g.cables
  ? weighted("co-cablelat","Cable lateral raise",accSets,reps+2,{side:true,group:"B",detail:"Cable low and slightly behind you, so the shoulder starts stretched. "+inPair,lp:true})
  : weighted("co-latraise","Lateral raise",accSets,reps+2,{perHand:true,group:"B",detail:"Lean a little to one side with a support, or stand tall; lower slowly all the way down. "+inPair,lp:true});
 const calves=()=>weighted("co-calf","Standing calf raise",accSets,reps+2,{group:"C",detail:"Heels sink as low as they go and pause for 2 seconds at the bottom, then rise. Rest 60 sec.",lp:true});
 if(anchor==="squat"){
  add(weighted("co-legcurl","Lying leg curl",accSets,reps,{group:"A",detail:"Control the last third as the leg straightens. "+inPair,lp:true}));
  add(weighted("co-pullover","Dumbbell pullover",accSets,reps,{group:"A",detail:"One dumbbell over the chest; lower it behind the head until the lats and chest stretch. "+inPair}));
  add(g.cables?weighted("co-pulldown","Neutral-grip pulldown",accSets,reps,{group:"B",detail:"Let the arms rise all the way so the lats stretch at the top. "+inPair,lp:true})
   : weighted("co-dbrow","One-arm dumbbell row",accSets,reps,{side:true,group:"B",detail:"Let the shoulder blade reach toward the floor at the bottom of each rep. "+inPair}));
  add(lateral());
  add(calves(),"finisher");
 }else if(anchor==="hinge"){
  add(novice?weighted("co-split","Dumbbell split squat",accSets,reps,{side:true,perHand:true,group:"A"})
   : weighted("co-rfess","Rear-foot-elevated split squat",accSets,reps,{side:true,perHand:true,group:"A",detail:"Sink until the front thigh and rear-leg hip stretch. "+inPair}));
  add(weighted("co-incline-db","Incline DB bench press",accSets,reps,{perHand:true,group:"A",detail:"Let the dumbbells sink beside the chest. "+inPair}));
  add(g.cables?weighted("co-cablerow","Seated cable row",accSets,reps,{group:"B",detail:"Let the shoulders reach forward at the start of each rep. "+inPair})
   : weighted("co-csrow","Chest-supported dumbbell row",accSets,reps,{perHand:true,group:"B",detail:"Let the arms hang long at the bottom of each rep. "+inPair}));
  add(g.dipBars&&!novice?body("co-dips","Dips",accSets,8,{group:"B",detail:"Lower until the chest and shoulders stretch — only as deep as is comfortable. Add a belt only once 12 come easily. "+inPair})
   : body("co-cgpush","Close-grip push-up",accSets,10,{group:"B",detail:"Elbows close; let the chest sink between the hands. "+inPair}));
  add(g.stabilityBall&&!novice?body("co-rollout","Stability-ball rollout",2,8,{group:"C",detail:"Roll out until the trunk stretches; keep the ribs down. Rest 45 sec."})
   : body("co-deadbug","Dead bug",2,6,{side:true,group:"C",detail:"Keep the low back still and exhale as you reach. Rest 45 sec."}),"finisher");
 }else{
  add(weighted("co-goblet-deep","Goblet squat",accSets,reps,{group:"A",detail:"Sit all the way down between the knees and pause. "+inPair}));
  add(g.pullUp&&!novice?body("co-chinup","Chin-up",accSets,6,{group:"A",detail:"Start from a full hang every rep; use a band if needed and stop before grinding. "+inPair})
   : g.cables?weighted("co-latpull","Lat pulldown",accSets,reps,{group:"A",detail:"Let the bar rise until the arms are long. "+inPair,lp:true})
   : weighted("co-dbrow","One-arm dumbbell row",accSets,reps,{side:true,group:"A",detail:"Let the shoulder blade reach toward the floor at the bottom of each rep. "+inPair}));
  add(weighted("co-legcurl","Lying leg curl",accSets,reps,{group:"B",detail:"Control the last third as the leg straightens. "+inPair,lp:true}));
  add(lateral());
  add(calves(),"finisher");
 }
 return result;
}
function athHighSession(a,c){return inSession(a,c,"high")}
function athMidSession(a,c){return inSession(a,c,"mid")}
function athLowSession(a,c){return inSession(a,c,"low")}
// Week 8 retest (HIGH days only): the day's main lift at the week-1 weight,
// one set of reps in reserve, kept whole by the shared unload rules.
function athBenchmarks(anchor, ctx = null, band = "high") {
  if (band !== "high") return [];
  const novice = ctx?.settings?.experience === "novice";
  const cap = ctx?.cap ?? athBandCaps.high - 1;
  const of = { squat: novice ? ["co-goblet", "Goblet squat"] : ["co-squat", "High-bar back squat"],
    hinge: novice ? ["co-dbrdl", "Dumbbell Romanian deadlift"] : ["co-rdl", "Barbell Romanian deadlift"],
    press: ["co-dbbench", "Flat dumbbell bench press"] }[anchor];
  if (!of) return [];
  const perHand = of[0] === "co-dbrdl" || of[0] === "co-dbbench";
  return [lift(`${of[0]}-benchmark`, of[1], 1, inMainReps[0], "reps", inRetest, false, cap, { perHand, benchmark: true, retestOf: of[0] })];
}


// ---- Zone 2 day (Day 4) -----------------------------------------------------
//
// Low-interference cardio for a muscle-building block: Zone 2 on HIGH and
// MID (heart and longevity benefits without competing with the lifting),
// an easy session on LOW. Treadmill, bike or rower behind the same toggle.

function athCondModality(settings) {
  return athConditioningModalities.includes(settings?.conditioningModality) ? settings.conditioningModality : "treadmill";
}
const inZone2="A steady pace you could keep for an hour — you can speak in full sentences (about 60–70% of max heart rate if you wear a watch). It helps recovery between lifting days; it should never feel like a workout.";
function athTreadmillSession(band,onMachine){
 const where=onMachine?"":" No treadmill? Walk a hilly route outdoors.";
 if(band==="low")return [item("co-easy-walk","Easy walk",1,20,"min","Fully conversational. Today is about blood flow, not work."+where)];
 return [item("co-z2-tread","Zone 2 · steady incline walk or jog",1,band==="high"?40:30,"min",inZone2+where)];
}
function athBikeSession(band) {
  if (band === "low") return [item("co-easy-spin", "Easy spin", 1, 20, "min", "The lightest gear, no pressure. Blood flow, not work.")];
  return [item("co-z2-bike", "Zone 2 · steady bike", 1, band === "high" ? 40 : 30, "min", inZone2)];
}
function athRowerSession(band) {
  if (band === "low") return [item("co-easy-row", "Easy row", 1, 20, "min", "Gentle strokes, fully conversational. Blood flow, not work.")];
  return [item("co-z2-row", "Zone 2 · steady row", 1, band === "high" ? 40 : 30, "min", "Smooth strokes. " + inZone2)];
}
function athConditioningSession(band, settings) {
  const modality = athCondModality(settings);
  if (modality === "bike") return athBikeSession(band);
  if (modality === "rower") return athRowerSession(band);
  return athTreadmillSession(band, !!settings?.gear?.treadmill);
}
const athCondFocus = {
  treadmill: { high: "Zone 2 — a steady 40-minute incline walk or easy jog you could talk through.", mid: "Zone 2 — a steady 30 minutes you could talk through.", low: "An easy walk — about 20 minutes. Blood flow, not work." },
  bike: { high: "Zone 2 — a steady 40-minute ride.", mid: "Zone 2 — a steady 30-minute ride.", low: "An easy spin — about 20 minutes. Blood flow, not work." },
  rower: { high: "Zone 2 — a steady 40-minute row.", mid: "Zone 2 — a steady 30-minute row.", low: "An easy row — about 20 minutes. Blood flow, not work." }
};

const athTierMinutes = {
  squat: { high: 55, mid: 42, low: 25 },
  hinge: { high: 55, mid: 42, low: 22 },
  press: { high: 55, mid: 42, low: 22 }
};
const athTierFocus={
 high:"One main lift taken deep, then two stretch-focused pairs and calves or trunk. Three sets each, slow on the way down.",
 mid:"Same exercises, two sets on the accessories and a lower effort cap.",
 low:"Bodyweight only, slow and controlled, with a pause at the bottom. Stop any exercise that hurts."
};
const athWarmups={
 high:"6–8 min: easy bike or walk, then deep bodyweight squats, hip hinges, arm circles and two light ramp-up sets of the main lift through the full range.",
 mid:"5 min: easy bike or walk, deep bodyweight squats, arm circles and light ramp-up sets.",
 low:"3–5 min easy march, gentle joint circles and a few slow bodyweight squats. Stop if pain occurs."
};
// ---- Session construction ----------------------------------------------------

function athCap(band, deload) { return athBandCaps[band] - (deload ? 1 : 0); }

// Experience scaling: novices keep the main lift's three sets and take two
// sets on each accessory (still well above the minimum effective dose).
function athScale(exercise,role,band,experience){
 if(experience==="novice" && role!=="main" && exercise.sets>2) return {...exercise,sets:2};
 return exercise;
}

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
    experienced: settings.experience === "experienced"
  };
  const built = deployed === "high" ? athHighSession(anchor, ctx)
    : deployed === "mid" ? athMidSession(anchor, ctx) : athLowSession(anchor, ctx);
  let entries = built.map(entry => ({
    ex: athScale(entry.ex, entry.role, deployed, settings.experience),
    role: entry.role, anchorEntry: entry.anchorEntry === true
  }));
  // Week 8 HIGH: the retest takes the main lift's place.
  if (weekIndex === 7) {
    const [retest] = athBenchmarks(anchor, ctx, deployed);
    if (retest) entries = entries.map(entry => entry.role === "main" ? { ...entry, ex: retest } : entry);
  }
  return { settings, band, deployed, deload, anchor, entries };
}

function getSession(weekIndex, dayIndex, record) {
  const base = { ...days[dayIndex], optional: dayIndex === 3, focus: weeks[weekIndex].focus };
  const { block, blockWeek } = athBlockOf(weekIndex);
  const deload = blockWeek === 4;
  const settings = rpeSettings();
  const band = ["high", "mid", "low"].includes(record?.band) ? record.band : null;
  const deployed = band ?? "high";
  const stamps = { rpePicker: !band, rpeBand: deployed, rpeBlock: block, rpeBlockWeek: blockWeek, rpeDeload: deload, pickerRange: "22–55" };

  if (dayIndex === 3) {
    const modality = athCondModality(settings);
    const cond = athCondTier(deployed, record);
    if ((record?.checkin?.fatigue ?? []).some(f=>f?.kind==="pain")) return {...base,...stamps,rpeAnchor:"conditioning",rpeModality:modality,name:"Recovery check",warmup:"Rest and reassess.",focus:"Skip cardio while pain is present.",duration:0,exercises:[]};
    return {
      ...base, ...stamps, rpeAnchor: "conditioning", rpeModality: modality,
      name: "Zone 2 day",
      warmup: "The first 5 minutes are the warm-up — start easy and settle into the pace.",
      focus: athCondFocus[modality][cond.tier],
      duration: cond.tier === "high" ? 40 : cond.tier === "mid" ? 30 : 20,
      rpeCondNote: cond.note,
      exercises: athConditioningSession(cond.tier, settings)
    };
  }

  const { anchor, entries } = athSessionBuild(weekIndex, dayIndex, record);
  const sessions = athJournalSessions();
  const window = athCalibrationWindow(settings.experience);
  const exercises = entries.flatMap(entry => {
    const adapted = athApplyAdaptations(entry.ex, entry.role, entry.anchorEntry, record);
    if (!adapted) return [];
    if (entry.role === "main" && adapted.weighted && !adapted.benchmark && band &&
        athExposuresBefore(weekIndex, dayIndex, sessions, adapted.id) < window) {
      return [{ ...adapted, detail: `${adapted.detail} Calibration set: make set 1 a feeler at about RPE 5 — let the per-set table set the working load from there.` }];
    }
    return [adapted];
  });
  return {
    ...base, ...stamps, rpeAnchor: anchor,
    name: band ? `${athAnchorTitles[anchor]} anchor · ${rpeBandLabels[deployed]} day` : `${athAnchorTitles[anchor]} anchor · readiness check`,
    warmup: athWarmups[deployed],
    focus: athTierFocus[deployed],
    duration: athTierMinutes[anchor][deployed],
    exercises
  };
}

// Every exercise the builders can emit across the equipment profiles,
// experience levels, weeks and bands, the retests and every Zone 2
// modality, so sets logged under any of them still render in History.
let athCatalogCache = null;
function athExerciseCatalog() {
  if (athCatalogCache) return athCatalogCache;
  const catalog = {};
  const add = ex => { if (ex && !catalog[ex.id]) catalog[ex.id] = ex; };
  const baseGear = { cables: false, dipBars: false, stabilityBall: false, kettlebells: false, treadmill: true, bands: false, pullUp: false };
  const profiles = [
    { experience: "experienced", gear: { ...baseGear, cables: true, dipBars: true, stabilityBall: true, kettlebells: true, bands: true, pullUp: true } },
    { experience: "intermediate", gear: { ...baseGear, cables: true } },
    { experience: "novice", gear: { ...baseGear } },
    { experience: "intermediate", gear: { ...baseGear } },
    { experience: "intermediate", gear: { ...baseGear, pullUp: true, dipBars: true } }
  ];
  for (const settings of profiles) {
    for (const weekIndex of [0, 3, 4, 6, 7]) {
      for (const anchor of athAnchorOrder) {
        for (const band of ["high", "mid", "low"]) {
          const cap = athBandCaps[band];
          const ctx = { cap, deload: false, settings, weekIndex, rotation: 0, block: athBlockOf(weekIndex).block, experienced: settings.experience === "experienced" };
          const built = band === "high" ? athHighSession(anchor, ctx)
            : band === "mid" ? athMidSession(anchor, ctx) : athLowSession(anchor, ctx);
          for (const { ex } of built) add(ex);
          for (const ex of athBenchmarks(anchor, ctx, band)) add(ex);
        }
      }
    }
  }
  for (const modality of athConditioningModalities) {
    const settings = { experience: "intermediate", conditioningModality: modality, gear: { ...baseGear, cables: true } };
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

// ---- Progression: the shared per-set percentage table ------------------------
//
// All reps at RPE <= cap-1 -> +2.5%, all reps at cap -> hold, over cap ->
// -5%, missed reps -> -5% (1), -7.5% (2), -10% (3+, or any RPE 10; on a LOW
// day the exercise's last set is dropped instead). Loads round to 5 lb
// total, 2.5 lb per hand.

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
  // The retest is one set at the week-1 weight: no next-set change.
  if (exercise?.benchmark) return null;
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

function rpeHealthPayload() { return null; }
function rpeHealthURL() { return null; }

// Logged rows for one exercise in a record, in set order — exact key, so a
// swapped variation keeps its own load history.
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

// The retest's weight: the heaviest load logged for that main lift in the
// first week of the same cycle.
function inRetestLoad(sessions, week, lift) {
  const cycleStart = Number(week) - (Number(week) % 8);
  let best = null;
  for (const [key, record] of Object.entries(sessions ?? {})) {
    const [w] = key.split("-").map(Number);
    if (w !== cycleStart || !record?.finished) continue;
    for (const row of athLoggedRows(record, lift)) {
      const load = Number(row?.load);
      if (load > 0 && (best === null || load > best)) best = load;
    }
  }
  return best;
}

const athAnchorLiftIds = { squat: ["co-squat", "co-goblet"], hinge: ["co-rdl", "co-dbrdl"], press: ["co-dbbench"] };
function rpeRecommendLift(sessions, week, day, exercise) {
  if (!exercise?.weighted) return null;
  if (exercise.retestOf) {
    const load = inRetestLoad(sessions, week, exercise.retestOf);
    if (load === null) return null;
    return { weight: load, units: " lb", direction: "hold", attempted: load, week: Number(week) - (Number(week) % 8) + 1,
      reason: "Retest: your week-1 weight — compare your reps with week 1" };
  }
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
    // HIGH-day step rule: the main lift itself, every set at the rep target
    // at or under cap, steps up — once the calibration window has closed.
    const isAnchorLift = !exercise.logKey && (athAnchorLiftIds[record.anchor] ?? []).includes(exercise.id);
    const cleanHighDay = record.band === "high" && isAnchorLift &&
      rows.every(row => (row.reps ?? row.value) != null && (row.reps ?? row.value) !== "" && row.rpe != null && row.rpe !== "" && Number(row.reps ?? row.value) >= deployed.target && Number(row.rpe) >= 1 && Number(row.rpe) <= deployed.cap);
    if (cleanHighDay && exposures >= window) {
      const step = exercise.perHand ? 2.5 : (settings.experience === "novice" ? 2.5 : 5);
      return {
        weight: lastLoad + step, units: " lb", direction: "up", attempted: lastLoad, week: priorWeek + 1,
        reason: `clean HIGH day in week ${priorWeek + 1} — every set at the rep target, at or under the RPE ${deployed.cap} cap`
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

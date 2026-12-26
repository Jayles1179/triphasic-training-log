// CGA VISE — original 8-week template: strength + isometric holds + balance.
// Built 2026-12-25 from the weekly trends + research pass (see CHANGELOG):
// ACSM 2027 trends (balance, flow and core strength No. 3; programs for
// older adults No. 4; traditional strength training No. 5), the 2027
// longevity-training push, and the isometric-exercise blood-pressure
// research (Edwards et al. 2023, Br J Sports Med network meta-analysis;
// Yan et al. 2026, Front Public Health; Edwards et al. 2026, Eur J Appl
// Physiol) plus balance-training evidence for older adults (Zhong et al.
// 2025, Front Physiol). Uses the existing CGA readiness interface; no
// endorsement implied.
//
// The idea, in one line: a vise holds steady under pressure. Three full-
// body sessions — a balance primer, one paused main lift, a single-leg and
// pull pair with a static hold — each ending with the Vise set: four 2-
// minute wall sits, the protocol the blood-pressure trials use, three days
// a week. Plus an optional walking day.
const programMeta = { program: "vise", version: "v1" };
const benchmarkExerciseId = null;
const healthExportEnabled = false;

// ---- Template settings (device-local) -------------------------------------

const athConditioningModalities = ["treadmill", "bike", "rower"];
const athDefaultSettings = () => ({
  experience: "intermediate",
  // Dumbbells and a bench are the base; the cable machine and treadmill
  // only change which pull and walk version deploys. Gear a profile never
  // saved resolves unticked — never silently on.
  gear: { cables: true, kettlebells: false, treadmill: true, bands: false, pullUp: false, stabilityBall: false },
  conditioningModality: "treadmill"
});
function athSettingsKey() {
  let account = "vise";
  try { if (typeof journalAccount !== "undefined" && journalAccount) account = journalAccount; } catch { /* journal.js not loaded (harness) */ }
  return `triphasic-vise-settings:${account}`;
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
const templateGearLabels = { cables: "Cable machine", kettlebells: "Kettlebells", treadmill: "Treadmill", bands: "Resistance bands", pullUp: "Pull-up bar", stabilityBall: "Stability ball" };
const athCalibrationWindow = experience => ({ novice: 3, intermediate: 2, experienced: 1 })[experience] ?? 2;

// ---- Program skeleton ------------------------------------------------------

const athAnchorOrder = ["squat", "hinge", "press"];
const athAnchorTitles = { squat: "Squat", hinge: "Hinge", press: "Press" };
const rpeAnchorTitles = athAnchorTitles;
const athBandCaps = { high: 8, mid: 7, low: 6 };
const rpeBandLabels = { high: "HIGH", mid: "MID", low: "LOW" };

const weeks = Array.from({length:8}, (_,i)=>({
 phase:["Base","Base","Build","Bridge unload","Strength","Strength","Peak","Unload + retest"][i],
 focus:["Learn the paused main lifts at RPE 7 and the Vise set: four 1-minute wall sits.","Same lifts, same or slightly heavier weights. Wall sits grow to 90 seconds.","Sets of 6 on the main lift. Wall sits reach the full 4 × 2 minutes.","Bridge week: every set stays, but weights drop to about 75% and the effort cap drops by one. Wall sits stay at 2 minutes on a slightly higher seat.","Strength block: sets of 6, heavier than week 3. Lower the wall-sit seat a little if it got easier.","Sets of 5 — heavier again. Balance reaches get longer.","Peak week: the heaviest sets of 5 of the cycle, with the same 4 × 2-minute wall sits.","Unload + retest: half the sets and lighter weights. On a HIGH day, redo your week-1 main-lift weight for as many clean reps as you can and compare."][i]
}));

const phases = [0, 1].flatMap(block => [
  { name: `Block ${block + 1} · ${block ? "Strength" : "Base"}`, style: "strength", start: block * 4, end: block * 4 + 3 },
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
const progressLifts = [["vi-squat", 0], ["vi-rdl", 1], ["vi-bench", 2]];

const days = [
  { name: "Session 1", when: "Session 1", short: "Day 1", label: "Strength + holds" },
  { name: "Session 2", when: "Session 2", short: "Day 2", label: "Strength + holds" },
  { name: "Session 3", when: "Session 3", short: "Day 3", label: "Strength + holds" },
  { name: "Walking day", when: "Any day", short: "Day 4", label: "Walk" }
];

const startingLoads = Object.fromEntries(["vi-squat","vi-goblet","vi-rdl","vi-dbrdl","vi-bench","vi-dbbench","vi-split","vi-rfess","vi-stepup","vi-sldl","vi-sldl-sup","vi-dbrow","vi-csrow","vi-bodrow","vi-pulldown","vi-cablerow"].map(id=>[id,"Start with a load you can lift for the prescribed reps at RPE 6 — about four reps left — with the 1-second pause."]));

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
// slot(s) it can ease. The wall sit loads the quads (squat slot) and is the
// session's finisher; the balance primers sit with the leg that stands.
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
 "vi-squat":"squat","vi-goblet":"squat","vi-sitstand":"squat","vi-split":"squat","vi-rfess":"squat","vi-stepup":"squat",
 "vi-supported":"squat","vi-lowstep":"squat","vi-wallsit":"squat",
 "vi-slreach":"squat","vi-slreach-sup":"squat","vi-stance":"squat","vi-tandem":"squat","vi-crossreach":"squat",
 "vi-rdl":"hinge","vi-dbrdl":"hinge","vi-bridge":"hinge","vi-stagbridge":"hinge","vi-sldl":"hinge","vi-sldl-sup":"hinge",
 "vi-bench":"press","vi-dbbench":"press","vi-incline":"press","vi-wallpush":"press",
 "vi-dbrow":"pull","vi-csrow":"pull","vi-bodrow":"pull","vi-pulldown":"pull","vi-cablerow":"pull","vi-pronew":"pull","vi-proney":"pull",
 "vi-farmer":"carry","vi-suitcase":"carry",
 "vi-plank":"finisher","vi-sideplank-bk":"finisher","vi-birddog":"finisher","vi-deadbug":"finisher"
};
function athEntrySlots(exercise,role) {
 const id=String(exercise?.id ?? "").replace(/-benchmark$/, "");
 const benchmarkSlot={"vi-squat":"squat","vi-goblet":"squat","vi-rdl":"hinge","vi-dbrdl":"hinge","vi-bench":"press","vi-dbbench":"press"};
 const slots=[athExerciseSlots[id] ?? (exercise?.retestOf ? benchmarkSlot[exercise.retestOf] : undefined)].filter(Boolean);
 if(["vi-split","vi-rfess","vi-stepup","vi-sldl","vi-sldl-sup"].includes(id)) slots.push("hinge");
 if(["vi-dbrow","vi-csrow","vi-bodrow","vi-pulldown","vi-cablerow"].includes(id)) slots.push("carry");
 if(["vi-farmer","vi-suitcase"].includes(id)) slots.push("pull");
 if(["vi-plank","vi-sideplank-bk","vi-birddog","vi-deadbug"].includes(id)) slots.push("hinge");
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

// The walking day's effective tier: pain deploys a recovery check, full-body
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

// ---- VISE programming ---------------------------------------------------------
//
// One session = a balance primer -> one main strength lift with a 1-second
// pause at the bottom -> a single-leg + pull pair with a static hold ->
// the Vise set: a timed wall sit, the same four holds three days a week.
// Research basis (CHANGELOG 2026-12-25):
//  * Isometric training and resting blood pressure: in a network meta-
//    analysis of 270 trials (15,827 people) isometric training lowered
//    resting blood pressure the most of any exercise mode (about -8.2/-4.0
//    mmHg), with the wall squat ranked best for systolic pressure (Edwards
//    et al. 2023, Br J Sports Med). A 2026 meta-analysis of 40 RCTs found
//    about -6.6/-2.6 mmHg, with larger effects for wall squats three times
//    a week for more than 8 weeks (Yan et al. 2026, Front Public Health;
//    exploratory subgroups). The usual protocol is 4 x 2 min with 2 min
//    rest; a 2026 crossover trial used it at home, 3x a week (Edwards et
//    al. 2026, Eur J Appl Physiol). So: 4 x 2-minute wall sits on every
//    lifting day, built up over three weeks, effort set by the seat height.
//  * Balance: sensorimotor / neurofunctional training ranked highest for
//    dynamic balance in older adults (Zhong et al. 2025, Front Physiol,
//    network meta-analysis of 49 RCTs). So: a short balance primer first,
//    while fresh, every lifting day.
//  * Trends: ACSM 2027 — balance, flow and core strength (No. 3), programs
//    for older adults (No. 4), traditional strength training (No. 5).
//  * Effort: 2-3 reps in reserve under the band's RPE cap; failure is not
//    needed for strength (Grgic et al. 2022).
// This is training, not treatment: the wall-sit copy tells members with
// high blood pressure to check with their clinician and never to hold
// their breath.
function athBlockOf(w){return {block:Math.floor(w/4)+1,blockWeek:w%4+1};}
const viMainReps=[8,8,6,6,6,5,5,8], viMainSets=[3,3,4,4,4,4,4,3];
const viAccReps=[10,10,8,8,8,8,8,10];
const viWallSec=[60,90,120,120,120,120,120,120];
const viMain="Main lift. Pause for 1 second in the bottom position on every rep, then stand or press up smoothly. Leave 2–3 reps in reserve. Rest 2–3 min.";
const viPair="Alternate the paired exercises with smooth, controlled reps. Leave 2–3 reps in reserve. Rest 60–90 sec after each round.";
const viBreathe="Breathe steadily the whole time — never hold your breath.";
const viBalance="Stand tall, eyes on a fixed point, and reach slowly. Touch a wall or rail whenever you need it. Rest 30 sec.";
const viRetest="Retest: load your week-1 weight for this lift. One set of as many clean reps as you can, with the same 1-second pause, while keeping 2–3 in reserve. Compare the reps with week 1.";
function viWallSit(band,w,novice,deload){
 const low=band==="low", mid=band==="mid";
 const sets=low?2:mid||novice?3:4;
 const sec=low?45:mid?Math.min(90,viWallSec[w]):viWallSec[w];
 const effort=low
  ? "Use a high seat — knees only slightly bent — so each hold feels easy to moderate (about 5 out of 10)."
  : mid
  ? "Pick a seat height where the last 30 seconds feel moderately hard (about 6–7 out of 10)."
  : deload
  ? "Lighter week: use a slightly higher seat than last week, so each hold feels moderately hard (about 6–7 out of 10)."
  : w>=4
  ? "Lower the seat a little from week 3 if the holds got easier — the last 30 seconds should feel hard (about 7–8 out of 10), never all-out."
  : "Pick a seat height where the last 30 seconds feel hard (about 7–8 out of 10), never all-out.";
 return item("vi-wallsit","Wall sit",sets,sec,"sec",
  `The Vise set. Back flat against the wall, feet hip-width, knees over the ankles, hands off the thighs. ${effort} Rest 2 min between holds. ${viBreathe} If you have high blood pressure, check with your clinician first; stop if you feel dizzy, get a headache or chest discomfort.`);
}
function viSession(anchor,ctx,band){
 const {weekIndex:w,cap,settings,deload}=ctx, low=band==="low", mid=band==="mid", novice=settings.experience==="novice";
 const g=settings.gear??{};
 const later=w>=4;
 const mainSets=low?2:Math.max(2,viMainSets[w]-(mid?1:0));
 const mainReps=low?10:viMainReps[w], reps=low?10:viAccReps[w];
 const accSets=low||mid?2:3;
 const result=[];
 const add=(ex,role="accessory",anchorEntry=false)=>result.push({ex,role,anchorEntry});
 const weighted=(id,name,sets,target,{side=false,perHand=false,group=null,detail=viPair}={})=>
  lift(id,name,sets,target,side?"reps/side":"reps",detail,side,cap,{perHand,...(group?{group}:{})});
 const body=(id,name,sets,target,{side=false,group=null,detail=viPair,unit=null}={})=>
  item(id,name,sets,target,unit??(side?"reps/side":"reps"),detail,side,{...(group?{group}:{})});
 // 1. Balance primer — first, while fresh. LOW days hold a supported stance.
 if(low){
  add(body("vi-stance","Supported single-leg stance",2,20,{side:true,unit:"sec/side",detail:"Hold a counter or rail with one hand; stand tall on one leg with a soft knee. Rest 30 sec."}),"opener");
 }else if(anchor==="squat"){
  add(novice?body("vi-slreach-sup","Supported single-leg balance reach",2,5,{side:true,detail:"Keep a fingertip on a wall or rail. "+viBalance})
   : body("vi-slreach","Single-leg balance reach",2,later?6:5,{side:true,detail:"Reach the free foot forward, to the side and behind without touching down. "+viBalance}),"opener");
 }else if(anchor==="hinge"){
  add(body("vi-tandem","Tandem stance reach",2,later?8:6,{side:true,detail:"One foot directly in front of the other; reach slowly across the body and back. "+viBalance}),"opener");
 }else{
  add(body("vi-crossreach","Split-stance cross-body reach",2,later?8:6,{side:true,detail:"Narrow split stance; reach one hand across toward the front foot and back up tall. "+viBalance}),"opener");
 }
 // 2. Main lift — the anchor of the day.
 if(low){
  const lowHow="Slow down, pause briefly at the bottom, smooth up. Stop any exercise that hurts. Rest 45–60 sec.";
  const main={
   squat: body("vi-sitstand","Sit-to-stand",mainSets,mainReps,{detail:"Use a sturdy chair; stand up without using the hands if you can, sit down slowly. "+lowHow}),
   hinge: body("vi-bridge","Glute bridge",mainSets,mainReps,{detail:"Squeeze the glutes and hold the top for 2 seconds; ribs down. "+lowHow}),
   press: body("vi-incline","Incline push-up",mainSets,mainReps,{detail:"Hands on a bench or counter; body in one line, pause just above the bench. "+lowHow})
  }[anchor];
  add(main,"main",true);
 }else{
  const main={
   squat: novice?weighted("vi-goblet","Goblet squat",mainSets,mainReps,{detail:viMain})
    : weighted("vi-squat","Back squat",mainSets,mainReps,{detail:viMain}),
   hinge: novice?weighted("vi-dbrdl","Dumbbell Romanian deadlift",mainSets,mainReps,{perHand:true,detail:"Main lift. Pause for 1 second when the hamstrings are stretched, then stand tall. Leave 2–3 reps in reserve. Rest 2–3 min."})
    : weighted("vi-rdl","Barbell Romanian deadlift",mainSets,mainReps,{detail:"Main lift. Pause for 1 second when the hamstrings are stretched, then stand tall. Leave 2–3 reps in reserve. Rest 2–3 min."}),
   press: novice?weighted("vi-dbbench","Dumbbell bench press",mainSets,mainReps,{perHand:true,detail:"Main lift. Pause for 1 second with the dumbbells beside the chest, then press. Leave 2–3 reps in reserve. Rest 2–3 min."})
    : weighted("vi-bench","Barbell bench press",mainSets,mainReps,{detail:"Main lift. Pause for 1 second with the bar on the chest, then press. Leave 2–3 reps in reserve. Rest 2–3 min."})
  }[anchor];
  add(main,"main",true);
 }
 // 3. Single-leg + pull pair, with a static hold (core or grip).
 if(low){
  const lowHow="Smooth and pain-free. Rest 45 sec.";
  if(anchor==="squat"){
   add(body("vi-supported","Supported split squat",2,8,{side:true,group:"B",detail:"Hold a support; small range. "+lowHow}));
   add(body("vi-wallpush","Wall push-up",2,10,{group:"B",detail:"Hands on the wall at shoulder height; body in one line. "+lowHow}));
   add(body("vi-birddog","Bird dog",2,6,{side:true,group:"B",detail:"Reach long and slow; hold each reach for 2 seconds. "+lowHow}));
  }else if(anchor==="hinge"){
   add(body("vi-lowstep","Supported low step-up",2,8,{side:true,group:"B",detail:"Low step, hand on a rail. "+lowHow}));
   add(body("vi-pronew","Prone W raise",2,10,{group:"B",detail:"No load; squeeze the shoulder blades gently and hold 2 seconds. "+lowHow}));
   add(body("vi-deadbug","Dead bug",2,6,{side:true,group:"B",detail:"Keep the low back still and exhale as you reach. "+lowHow}));
  }else{
   add(body("vi-stagbridge","Staggered glute bridge",2,8,{side:true,group:"B",detail:"One heel closer; hips level, hold the top for 2 seconds. "+lowHow}));
   add(body("vi-proney","Prone Y raise",2,10,{group:"B",detail:"No load; reach long and hold 2 seconds. "+lowHow}));
   add(item("vi-sideplank-bk","Bent-knee side plank",2,20,"sec/side","Knees bent, hips stacked. "+viBreathe+" Rest 45 sec.",true,{group:"B"}));
  }
 }else if(anchor==="squat"){
  add(later&&!novice?weighted("vi-rfess","Rear-foot-elevated split squat",accSets,reps,{side:true,perHand:true,group:"B",detail:"Rear foot on a bench; hold the bottom for 1 second. "+viPair})
   : weighted("vi-split","Dumbbell split squat",accSets,reps,{side:true,perHand:true,group:"B",detail:"Hold the bottom for 1 second. "+viPair}));
  add(weighted("vi-dbrow","One-arm dumbbell row",accSets,reps,{side:true,group:"B",detail:"Squeeze for 1 second at the top. "+viPair}));
  add(item("vi-plank","Plank",accSets,later?45:30,"sec","Forearms down, long body, ribs down, glutes squeezed. "+viBreathe+" Rest 45 sec.",false,{group:"B"}));
 }else if(anchor==="hinge"){
  add(weighted("vi-stepup","Dumbbell step-up",accSets,reps,{side:true,perHand:true,group:"B",detail:"Stand tall on top for 1 second before stepping down slowly. "+viPair}));
  add(g.cables?weighted("vi-pulldown","Neutral-grip pulldown",accSets,reps,{group:"B",detail:"Squeeze for 1 second with the bar at the upper chest. "+viPair})
   : weighted("vi-csrow","Chest-supported dumbbell row",accSets,reps,{perHand:true,group:"B",detail:"Squeeze for 1 second at the top. "+viPair}));
  add(item("vi-farmer","Farmer carry",accSets,later?45:30,"sec","A heavy dumbbell in each hand; walk tall and slow, squeezing the handles hard. Set them down before your grip or posture fails. "+viBreathe+" Rest 60 sec.",false,{group:"B"}));
 }else{
  add(novice?weighted("vi-sldl-sup","Supported single-leg dumbbell RDL",accSets,reps,{side:true,group:"B",detail:"Free hand on a support; hinge until the standing hamstring stretches. "+viPair})
   : weighted("vi-sldl","Single-leg dumbbell Romanian deadlift",accSets,reps,{side:true,group:"B",detail:"Dumbbell in the hand opposite the standing leg; hold a support if you need it. "+viPair}));
  add(g.cables?weighted("vi-cablerow","Seated cable row",accSets,reps,{group:"B",detail:"Squeeze for 1 second at the ribs. "+viPair})
   : weighted("vi-bodrow","Bent-over dumbbell row",accSets,reps,{perHand:true,group:"B",detail:"Flat back; squeeze for 1 second at the top. "+viPair}));
  add(item("vi-suitcase","Suitcase hold",accSets,later?40:30,"sec/side","One heavy dumbbell at your side; stand tall and level without leaning, and squeeze the handle hard. "+viBreathe+" Rest 45 sec.",true,{group:"B"}));
 }
 // 4. The Vise set — the same wall-sit protocol every lifting day.
 add(viWallSit(band,w,novice,deload),"finisher");
 return result;
}
function athHighSession(a,c){return viSession(a,c,"high")}
function athMidSession(a,c){return viSession(a,c,"mid")}
function athLowSession(a,c){return viSession(a,c,"low")}
// Week 8 retest (HIGH days only): the day's main lift at the week-1 weight,
// one set of reps in reserve, kept whole by the shared unload rules.
function athBenchmarks(anchor, ctx = null, band = "high") {
  if (band !== "high") return [];
  const novice = ctx?.settings?.experience === "novice";
  const cap = ctx?.cap ?? athBandCaps.high - 1;
  const of = { squat: novice ? ["vi-goblet", "Goblet squat"] : ["vi-squat", "Back squat"],
    hinge: novice ? ["vi-dbrdl", "Dumbbell Romanian deadlift"] : ["vi-rdl", "Barbell Romanian deadlift"],
    press: novice ? ["vi-dbbench", "Dumbbell bench press"] : ["vi-bench", "Barbell bench press"] }[anchor];
  if (!of) return [];
  const perHand = of[0] === "vi-dbrdl" || of[0] === "vi-dbbench";
  return [lift(`${of[0]}-benchmark`, of[1], 1, viMainReps[0], "reps", viRetest, false, cap, { perHand, benchmark: true, retestOf: of[0] })];
}


// ---- Walking day (Day 4) ------------------------------------------------------
//
// Brisk walking intervals on HIGH (5 rounds of 3 min brisk / 3 min easy),
// a steady brisk walk on MID, an easy walk on LOW. The bike and rower
// versions behind the modality toggle are steady pieces of the same length. Unload weeks run HIGH
// as MID (getSession). Plain, joint-friendly aerobic work for every age.

function athCondModality(settings) {
  return athConditioningModalities.includes(settings?.conditioningModality) ? settings.conditioningModality : "treadmill";
}
const viBrisk="Brisk = you can talk in short phrases but would rather not sing (about 6–7 out of 10). Easy = fully conversational.";
function athTreadmillSession(band,onMachine){
 const where=onMachine?"":" No treadmill? Walk outdoors — a route with a gentle hill is ideal.";
 if(band==="high")return [item("vi-walk-int","Brisk walking intervals",1,35,"min",`5 min easy, then 5 rounds of 3 min brisk walking and 3 min easy walking. ${viBrisk}${where}`)];
 if(band==="mid")return [item("vi-walk-steady","Steady brisk walk",1,30,"min",`A steady brisk pace for 30 minutes — you can talk in short phrases. Add a slight incline if it feels too easy.${where}`)];
 return [item("vi-walk-easy","Easy walk",1,20,"min","Fully conversational. Today is about blood flow, not work."+where)];
}
function athBikeSession(band) {
  if (band === "high") return [item("vi-bike-z2", "Zone 2 · steady bike", 1, 35, "min", "A steady gear for 35 minutes — you can talk in short phrases (about 6 out of 10).")];
  if (band === "mid") return [item("vi-bike-steady", "Steady bike", 1, 30, "min", "A steady, comfortable gear for 30 minutes — fully conversational.")];
  return [item("vi-bike-easy", "Easy spin", 1, 20, "min", "The lightest gear, no pressure. Blood flow, not work.")];
}
function athRowerSession(band) {
  if (band === "high") return [item("vi-row-z2", "Zone 2 · steady row", 1, 35, "min", "Smooth strokes for 35 minutes — you can talk in short phrases (about 6 out of 10). Drive with the legs; keep the recovery slow.")];
  if (band === "mid") return [item("vi-row-steady", "Steady row", 1, 30, "min", "Smooth, comfortable strokes for 30 minutes — fully conversational.")];
  return [item("vi-row-easy", "Easy row", 1, 20, "min", "Gentle strokes, fully conversational. Blood flow, not work.")];
}
function athConditioningSession(band, settings) {
  const modality = athCondModality(settings);
  if (modality === "bike") return athBikeSession(band);
  if (modality === "rower") return athRowerSession(band);
  return athTreadmillSession(band, !!settings?.gear?.treadmill);
}
const athCondFocus = {
  treadmill: { high: "Brisk walking intervals — 5 rounds of 3 minutes brisk, 3 minutes easy. About 35 minutes.", mid: "A steady 30-minute brisk walk.", low: "An easy walk — about 20 minutes. Blood flow, not work." },
  bike: { high: "A steady 35-minute ride you could talk through.", mid: "An easy, steady 30-minute ride.", low: "An easy spin — about 20 minutes. Blood flow, not work." },
  rower: { high: "A steady 35-minute row you could talk through.", mid: "An easy, steady 30-minute row.", low: "An easy row — about 20 minutes. Blood flow, not work." }
};

const athTierMinutes = {
  squat: { high: 58, mid: 45, low: 26 },
  hinge: { high: 58, mid: 45, low: 26 },
  press: { high: 58, mid: 45, low: 26 }
};
const athTierFocus={
 high:"Balance first, one paused main lift, a single-leg pair with a hold, then the Vise set: four 2-minute wall sits.",
 mid:"Same order, one set fewer, a lower effort cap and three wall sits of up to 90 seconds.",
 low:"Bodyweight and low-impact only: a supported balance hold, easy strength moves and two gentle wall sits. Stop any exercise that hurts."
};
const athWarmups={
 high:"6–8 min: easy walk or bike, ankle and hip circles, a few slow bodyweight squats and hinges, arm circles and two light ramp-up sets of the main lift.",
 mid:"5 min: easy walk or bike, ankle and hip circles, slow bodyweight squats and light ramp-up sets.",
 low:"3–5 min easy march, gentle joint circles and a few slow sit-to-stands. Stop if pain occurs."
};
// ---- Session construction ----------------------------------------------------

function athCap(band, deload) { return athBandCaps[band] - (deload ? 1 : 0); }

// Experience scaling: novices take two sets on each strength accessory
// (the balance primer, main lift and wall sit are set in viSession).
function athScale(exercise,role,band,experience){
 if(experience==="novice" && role==="accessory" && exercise.sets>2) return {...exercise,sets:2};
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
  const stamps = { rpePicker: !band, rpeBand: deployed, rpeBlock: block, rpeBlockWeek: blockWeek, rpeDeload: deload, pickerRange: "26–58" };

  if (dayIndex === 3) {
    const modality = athCondModality(settings);
    const cond = athCondTier(deployed, record);
    if ((record?.checkin?.fatigue ?? []).some(f=>f?.kind==="pain")) return {...base,...stamps,rpeAnchor:"conditioning",rpeModality:modality,name:"Recovery check",warmup:"Rest and reassess.",focus:"Skip the walk while pain is present.",duration:0,exercises:[]};
    if (deload && cond.tier === "high") cond.tier = "mid";
    return {
      ...base, ...stamps, rpeAnchor: "conditioning", rpeModality: modality,
      name: "Walking day",
      warmup: "The first 5 minutes are the warm-up — start easy and build into the pace.",
      focus: athCondFocus[modality][cond.tier],
      duration: cond.tier === "high" ? 35 : cond.tier === "mid" ? 30 : 20,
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
// experience levels, weeks and bands, the retests and every walking-day
// modality, so sets logged under any of them still render in History.
let athCatalogCache = null;
function athExerciseCatalog() {
  if (athCatalogCache) return athCatalogCache;
  const catalog = {};
  const add = ex => { if (ex && !catalog[ex.id]) catalog[ex.id] = ex; };
  const baseGear = { cables: false, kettlebells: false, treadmill: true, bands: false, pullUp: false, stabilityBall: false };
  const profiles = [
    { experience: "experienced", gear: { ...baseGear, cables: true, kettlebells: true, bands: true, pullUp: true, stabilityBall: true } },
    { experience: "intermediate", gear: { ...baseGear, cables: true } },
    { experience: "novice", gear: { ...baseGear } },
    { experience: "intermediate", gear: { ...baseGear } }
  ];
  for (const settings of profiles) {
    for (const weekIndex of [0, 1, 2, 3, 4, 6, 7]) {
      for (const anchor of athAnchorOrder) {
        for (const band of ["high", "mid", "low"]) {
          const cap = athBandCaps[band];
          const deload = athBlockOf(weekIndex).blockWeek === 4;
          const ctx = { cap, deload, settings, weekIndex, rotation: 0, block: athBlockOf(weekIndex).block, experienced: settings.experience === "experienced" };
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
function viRetestLoad(sessions, week, lift) {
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

const athAnchorLiftIds = { squat: ["vi-squat", "vi-goblet"], hinge: ["vi-rdl", "vi-dbrdl"], press: ["vi-bench", "vi-dbbench"] };
function rpeRecommendLift(sessions, week, day, exercise) {
  if (!exercise?.weighted) return null;
  if (exercise.retestOf) {
    const load = viRetestLoad(sessions, week, exercise.retestOf);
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

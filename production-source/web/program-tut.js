// Time Under Tension (REC-TUT-001, Jason authorized 2026-12-17) — 8-week tempo
// strength block: two core days + optional Day C + optional conditioning,
// following the current CGA workout template standard (readiness check-in,
// HIGH/MID/LOW bands, swaps with bodyweight fallback, journal logging).
// Every exercise carries a prescribed tempo ("eccentric-isometric-concentric"
// seconds) that drives the Tempo Bar tool in the workout flow. Research-honest:
// effort near failure drives growth; tempo removes momentum so that effort is
// honest and joint-friendlier — no miracle claims.
const programMeta = { program: "tut", version: "v1" };
const benchmarkExerciseId = null;
const healthExportEnabled = false;
// ---- Template settings (device-local) -------------------------------------

const athConditioningModalities = ["treadmill", "bike", "rower"];
const athDefaultSettings = () => ({
  experience: "novice",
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
  let account = "tut";
  try { if (typeof journalAccount !== "undefined" && journalAccount) account = journalAccount; } catch { /* journal.js not loaded (harness) */ }
  return `triphasic-tut-settings:${account}`;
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
const athAnchorTitles = { squat: "Day A · Squat + Push", hinge: "Day B · Hinge + Pull", press: "Day C · Full Body + Arms" };
const rpeAnchorTitles = athAnchorTitles;
const athBandCaps = { high: 8, mid: 7, low: 6 };
const rpeBandLabels = { high: "HIGH", mid: "MID", low: "LOW" };
const tutWeeks = [{"phase": "Learn the clock", "focus": "Why tempo: slowing the lowering phase removes momentum, so the muscle \u2014 not gravity \u2014 does the work. Research supports controlled eccentrics for strength and muscle when effort is high; tempo is a tool for honest effort, not magic.", "sets": 2, "reps": "8\u201310", "rpe": "6", "tempoNote": "Base tempos as written"}, {"phase": "Learn the clock", "focus": "Eccentric control: you are stronger lowering than lifting. Owning the negative builds tendon and muscle resilience and teaches positions you can trust under load.", "sets": 3, "reps": "8\u201310", "rpe": "6\u20137", "tempoNote": "Base tempos"}, {"phase": "Accumulate", "focus": "Isometric pauses kill the bounce. A one-second pause in the stretch makes lighter weights productive \u2014 joint-friendlier training for busy, beat-up bodies.", "sets": 3, "reps": "10\u201312", "rpe": "7", "tempoNote": "Add 1s eccentric on first exercise"}, {"phase": "Accumulate", "focus": "Progressive overload inside TUT: add reps first, then seconds, then load. Small weekly wins compound; chasing load with sloppy tempo is how form \u2014 and joints \u2014 break.", "sets": 3, "reps": "10\u201312", "rpe": "7\u20138", "tempoNote": "Add 1s eccentric everywhere"}, {"phase": "Intensify", "focus": "Effort is the driver. Studies comparing tempos find similar growth when sets are taken close to failure; TUT makes that effort safer to reach with moderate loads.", "sets": 4, "reps": "8\u201310", "rpe": "8", "tempoNote": "Base tempos, heavier load"}, {"phase": "Intensify", "focus": "The stretch position is where muscle is most challenged. Pausing there builds strength where life needs it \u2014 getting up, catching yourself, carrying kids.", "sets": 4, "reps": "6\u20138", "rpe": "8", "tempoNote": "Add 1s pause in stretch"}, {"phase": "Peak tension", "focus": "Peak week: longest tension, highest effort, perfect reps only. If form breaks, the set is over \u2014 the clock serves the movement, never the reverse.", "sets": 4, "reps": "6\u20138", "rpe": "8\u20139", "tempoNote": "Slowest tempos of the block"}, {"phase": "Deload + test", "focus": "Deload and retest: repeat Week 1 loads and compare reps and control. Adaptation happens between sessions \u2014 sleep, protein, and easy movement finish the work.", "sets": 2, "reps": "8", "rpe": "5\u20136", "tempoNote": "Base tempos, light"}];
const weeks = tutWeeks.map(w => ({ phase: w.phase, focus: w.focus }));
const phases = [
  { name: "Learn the clock", style: "tempo", start: 0, end: 2 },
  { name: "Accumulate", style: "tempo", start: 2, end: 4 },
  { name: "Intensify", style: "strength", start: 4, end: 6 },
  { name: "Peak tension", style: "strength", start: 6, end: 7 },
  { name: "Deload + test", style: "unloading", start: 7, end: 8 }
];
const phaseGroups = [["CGA Pulse · Tempo Block Weeks 1–8", phases]];
const unloadWeek = 7;
const isPowerWeek = () => false;
const legacyUnload = () => false;
const progressLifts = [["tut-goblet", 0], ["tut-dbrdl", 1], ["tut-dbbench", 0]];
const days = [
  { name: "Day A — Squat + Push", when: "Day A", short: "Day A", label: "Squat + Push" },
  { name: "Day B — Hinge + Pull", when: "Day B", short: "Day B", label: "Hinge + Pull" },
  { name: "Day C — Full Body + Arms", when: "Day C", short: "Day C", label: "Optional full body" },
  { name: "Conditioning", when: "Any day", short: "Day 4", label: "Conditioning" }
];
const startingLoads = Object.fromEntries(["tut-goblet", "tut-dbbench", "tut-revlunge", "tut-kneelpress", "tut-calf", "tut-deadbug", "tut-dbrdl", "tut-csrow", "tut-hipthrust", "tut-pulldown", "tut-slider", "tut-carry", "tut-split", "tut-incline", "tut-row", "tut-latraise", "tut-pushdown", "tut-pallof"].map(id => [id, "Start with a load you can move at the full prescribed tempo, 2–3 reps in reserve."]));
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
      if (Object.values(record.sets?.[exactKey] ?? {}).some(row => row?.done)) count += 1;
      continue;
    }
    if (Object.entries(record.sets ?? {}).some(([logKey, rows]) => (logKey === exerciseId || logKey.startsWith(exerciseId + ":")) && Object.values(rows ?? {}).some(row => row?.done))) count += 1;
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
const athExerciseSlots = {"tut-goblet": "squat", "tut-dbbench": "press", "tut-revlunge": "squat", "tut-kneelpress": "press", "tut-calf": "finisher", "tut-deadbug": "finisher", "tut-dbrdl": "hinge", "tut-csrow": "pull", "tut-hipthrust": "hinge", "tut-pulldown": "pull", "tut-slider": "hinge", "tut-carry": "carry", "tut-split": "squat", "tut-incline": "press", "tut-row": "pull", "tut-latraise": "pull", "tut-pushdown": "press", "tut-pallof": "finisher", "tut-cond-walk": "finisher", "tut-cond-bike": "finisher", "tut-cond-row": "finisher"};

function athEntrySlots(exercise,role) {
 const id=exercise?.id, slots=[athExerciseSlots[id]].filter(Boolean);
 if(["tut-none","fp-bound","fp-hop","fp-march","fp-balance"].includes(id)) slots.push("finisher","hinge");
 if(["tut-none2","fp-rotation"].includes(id)) slots.push("press","hinge","pull");
 if(["tut-carry","fp-deadbug","fp-side","fp-pallof"].includes(id)) slots.push("hinge");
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
    return { ...gentlest, sets: exercise.sets, cap: Number.isFinite(gentlest.cap) ? Math.min(gentlest.cap, exercise.cap) : exercise.cap };
  }
  if (step === 1 || step === 2) {
    let next = exercise;
    if (Number.isFinite(next.cap) && next.cap > 4) next = { ...next, cap: next.cap - 1 };
    if (step === 2) {
      const floor = 1;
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


// ---- TUT session construction ----------------------------------------------
// Tempo progression across the block (program.json tempo_note): week 3 adds a
// second of eccentric on the first exercise, week 4 everywhere, week 6 adds a
// second of pause in the stretch, week 7 is the slowest of the block.
const tutExercises = {"tut-goblet": {"name": "Goblet squat", "tempo": "3-1-2", "cue": "Sit between your heels, chest tall, stand by pushing the floor away.", "equipment": "dumbbell (goblet)", "weighted": true, "perHand": false, "perSide": false}, "tut-dbbench": {"name": "Dumbbell bench press", "tempo": "3-1-2", "cue": "Lower to a deep stretch, pause, press without bouncing.", "equipment": "dumbbells + bench", "weighted": true, "perHand": true, "perSide": false}, "tut-revlunge": {"name": "Dumbbell reverse lunge", "tempo": "3-0-2", "cue": "Step back soft, front shin tall, drive through the whole foot.", "equipment": "dumbbell in each hand", "weighted": true, "perHand": true, "perSide": true}, "tut-kneelpress": {"name": "Half-kneeling single-arm dumbbell press", "tempo": "2-1-2", "cue": "Ribs down, glute tight, press straight up \u2014 no lean.", "equipment": "one dumbbell", "weighted": true, "perHand": false, "perSide": true}, "tut-calf": {"name": "Standing calf raise", "tempo": "2-2-2", "cue": "Full stretch at the bottom, two-second squeeze at the top.", "equipment": "bodyweight + support", "weighted": false, "perHand": false, "perSide": false}, "tut-deadbug": {"name": "Dead bug", "tempo": "3-1-3", "cue": "Low back glued down; exhale as arm and leg reach long.", "equipment": "bodyweight", "weighted": false, "perHand": false, "perSide": true}, "tut-dbrdl": {"name": "Dumbbell Romanian deadlift", "tempo": "4-1-2", "cue": "Hips back, lats tight, feel hamstrings load like cables.", "equipment": "dumbbells", "weighted": true, "perHand": true, "perSide": false}, "tut-csrow": {"name": "Bench-supported dumbbell row", "tempo": "3-1-2", "cue": "Chest on pad, pull to ribs, lower slower than you lifted.", "equipment": "dumbbell + incline bench", "weighted": true, "perHand": false, "perSide": true}, "tut-hipthrust": {"name": "Hip thrust", "tempo": "2-2-2", "cue": "Chin tucked, ribs down, two-second lockout squeeze.", "equipment": "barbell across hips + bench", "weighted": true, "perHand": false, "perSide": false}, "tut-pulldown": {"name": "Lat pulldown", "tempo": "3-1-2", "cue": "Chest tall, elbows to ribs, control the way up.", "equipment": "cable lat pulldown machine", "weighted": true, "perHand": false, "perSide": false}, "tut-slider": {"name": "Slider hamstring curl", "tempo": "4-0-2", "cue": "Hips high, slide out slow \u2014 own every inch back.", "equipment": "sliders / towels", "weighted": false, "perHand": false, "perSide": false}, "tut-carry": {"name": "Farmer carry", "tempo": "0-0-0", "cue": "Heavy in each hand, walk tall, breathe behind the brace.", "equipment": "dumbbell in each hand", "weighted": true, "perHand": true, "perSide": false}, "tut-split": {"name": "Dumbbell split squat", "tempo": "3-1-2", "cue": "Torso tall, front foot flat, own the bottom pause.", "equipment": "dumbbell in each hand", "weighted": true, "perHand": true, "perSide": true}, "tut-incline": {"name": "Incline push-up", "tempo": "3-1-2", "cue": "Body in one line; chest to the edge, pause, press.", "equipment": "hands on bench", "weighted": false, "perHand": false, "perSide": false}, "tut-row": {"name": "One-arm dumbbell row", "tempo": "3-1-2", "cue": "Hips square, pull to hip pocket, slow lower.", "equipment": "dumbbell + bench", "weighted": true, "perHand": false, "perSide": true}, "tut-latraise": {"name": "Lateral raise", "tempo": "2-1-3", "cue": "Lead with elbows, stop at shoulder height, lower slow.", "equipment": "dumbbells", "weighted": true, "perHand": true, "perSide": false}, "tut-pushdown": {"name": "Cable pushdown", "tempo": "2-1-3", "cue": "Elbows pinned; full lockout, resist the return.", "equipment": "cable machine", "weighted": true, "perHand": false, "perSide": false}, "tut-pallof": {"name": "Pallof press", "tempo": "2-2-2", "cue": "Press out, refuse to rotate, breathe.", "equipment": "cable", "weighted": true, "perHand": false, "perSide": true}};
const tutDays = [["tut-goblet", "tut-dbbench", "tut-revlunge", "tut-kneelpress", "tut-calf", "tut-deadbug"], ["tut-dbrdl", "tut-csrow", "tut-hipthrust", "tut-pulldown", "tut-slider", "tut-carry"], ["tut-split", "tut-incline", "tut-row", "tut-latraise", "tut-pushdown", "tut-pallof"]];
function tutTempoFor(id, weekIndex, first) {
  const base = tutExercises[id].tempo.split("-").map(Number);
  if (base.every(n => n === 0)) return "0-0-0"; // carries count TUT up
  let [e, i, c] = base;
  if (weekIndex === 2 && first) e += 1;
  if (weekIndex === 3) e += 1;
  if (weekIndex === 5) i += 1;
  if (weekIndex === 6) { e += 1; i += 1; }
  return `${e}-${i}-${c}`;
}
const tutTempoWords = tempo => tempo === "0-0-0"
  ? "Carry for time — the tempo bar counts your time under tension up."
  : `Tempo ${tempo}: lower ${tempo.split("-")[0]} sec, hold ${tempo.split("-")[1]} sec, lift ${tempo.split("-")[2]} sec. Use the tempo bar on each set.`;
function athBlockOf(w) { return { block: Math.floor(w / 4) + 1, blockWeek: w % 4 + 1 }; }
function athCap(band, deload) { return athBandCaps[band] - (deload ? 2 : 0); }
function athScale(exercise) { return exercise; }
function tutSessionEntries(weekIndex, dayIndex, band) {
  const week = tutWeeks[weekIndex];
  const cap = Math.min(athCap(band, weekIndex === 7), parseInt(week.rpe, 10) + (band === "high" ? 1 : 0));
  // Readiness scaling (program.json): good day as written; hard day cuts one
  // set and load guidance but keeps the tempo — tension quality over load.
  const sets = band === "high" ? week.sets : Math.max(1, week.sets - 1);
  const target = parseInt(week.reps.split("–")[0], 10);
  return tutDays[dayIndex].map((id, index) => {
    const spec = tutExercises[id];
    const tempo = tutTempoFor(id, weekIndex, index === 0);
    const detail = `${spec.cue} ${tutTempoWords(tempo)} Equipment: ${spec.equipment}. RPE cap ${cap}. Rest 60–90 sec.`;
    const extras = { cap, perHand: spec.perHand, tempo };
    const carry = id === "tut-carry";
    const ex = carry ? lift(id, spec.name, sets, 40, "sec", detail, false, cap, extras) : spec.weighted
      ? lift(id, spec.name, sets, target, spec.perSide ? "reps/side" : "reps", detail, spec.perSide, cap, extras)
      : item(id, spec.name, sets, target, spec.perSide ? "reps/side" : "reps", detail, spec.perSide, extras);
    return { ex, role: index === 0 ? "main" : "accessory", anchorEntry: index === 0 };
  });
}
function athHighSession(a, c) { return tutSessionEntries(c.weekIndex, c.dayIndex, "high"); }
function athMidSession(a, c) { return tutSessionEntries(c.weekIndex, c.dayIndex, "mid"); }
function athLowSession(a, c) { return tutSessionEntries(c.weekIndex, c.dayIndex, "low"); }
function athBenchmarks() { return []; }
function athCondModality(settings, recordedModality) {
  if (athConditioningModalities.includes(recordedModality)) return recordedModality;
  return athConditioningModalities.includes(settings?.conditioningModality) ? settings.conditioningModality : "treadmill";
}
const tutConditioningMovements = {
  treadmill: ["tut-cond-walk", "Steady brisk walk", "Easy walk"],
  bike: ["tut-cond-bike", "Steady bike", "Easy spin"],
  rower: ["tut-cond-row", "Steady row", "Easy row"]
};
const tutConditioningDetail = {
  "Steady brisk walk": "Walk briskly enough that talking takes effort. Rest 60 sec after.",
  "Easy walk": "Flat belt, conversational pace. Blood flow, not a workout. Rest 60 sec after.",
  "Steady bike": "Steady conversational effort on the bike. Rest 60 sec after.",
  "Easy spin": "Light resistance, easy cadence. Rest 60 sec after.",
  "Steady row": "Smooth strokes at a conversational pace. Rest 60 sec after.",
  "Easy row": "Gentle strokes, fully conversational. Rest 60 sec after."
};
function athConditioningSession(band, settings, recordedModality) {
  const [id, steadyName, easyName] = tutConditioningMovements[athCondModality(settings, recordedModality)];
  const name = band === "low" ? easyName : steadyName;
  return [item(id, name, 1, band === "low" ? 15 : 20, "min", tutConditioningDetail[name])];
}
const athCondFocus = Object.fromEntries(athConditioningModalities.map(m => [m, { high: "Optional 20 minutes at conversational pace.", mid: "Optional 20 minutes at conversational pace.", low: "Optional 15 minutes easy, or rest." }]));
const athTierMinutes = Object.fromEntries(athAnchorOrder.map(a => [a, { high: 45, mid: 35, low: 25 }]));
const athTierFocus = { high: "Full dose at the prescribed tempo. Add load only where every rep held tempo last session.", mid: "One set cut, load down 10–20%, tempos unchanged — tension quality over load.", low: "Lightest version: fewer sets, easy load, same honest tempo. Stop any painful exercise." };
const athWarmups = { high: "3–5 min easy movement, then one light practice set of the first exercise at tempo.", mid: "3–5 min easy movement and practice reps at tempo.", low: "3 min easy movement; stop if pain occurs." };
function athSessionBuild(weekIndex, dayIndex, record) {
  const settings = rpeSettings();
  const band = ["high", "mid", "low"].includes(record?.band) ? record.band : null;
  const deployed = band ?? "high";
  const { block, blockWeek } = athBlockOf(weekIndex);
  const deload = weekIndex === 7;
  const anchor = athAnchorOrder[Math.min(dayIndex, 2)];
  const cap = athCap(deployed, deload);
  const ctx = { cap, deload, settings, weekIndex, dayIndex, block, rotation: 0, openerCap: Math.min(7, cap), experienced: settings.experience === "experienced" };
  const entries = tutSessionEntries(weekIndex, dayIndex, deployed);
  return { settings, band, deployed, deload, anchor, entries };
}
function getSession(weekIndex, dayIndex, record) {
  const base = { ...days[dayIndex], optional: dayIndex >= 2, focus: weeks[weekIndex].focus };
  const { block, blockWeek } = athBlockOf(weekIndex);
  const deload = weekIndex === 7;
  const settings = rpeSettings();
  const band = ["high", "mid", "low"].includes(record?.band) ? record.band : null;
  const deployed = band ?? "high";
  const stamps = { rpePicker: !band, rpeBand: deployed, rpeBlock: block, rpeBlockWeek: blockWeek, rpeDeload: deload, pickerRange: "25–45" };
  if (dayIndex === 3) {
    const modality = athCondModality(settings, record?.modality);
    const cond = athCondTier(deployed, record);
    if ((record?.checkin?.fatigue ?? []).some(f => f?.kind === "pain")) return { ...base, ...stamps, rpeAnchor: "conditioning", rpeModality: modality, name: "Recovery check", warmup: "Rest and reassess.", focus: "Skip conditioning while pain is present.", duration: 0, exercises: [] };
    return { ...base, ...stamps, rpeAnchor: "conditioning", rpeModality: modality,
      name: "Conditioning mini-day",
      warmup: "The first minutes are the warm-up — start easier than you think and build into it.",
      focus: athCondFocus[modality][cond.tier],
      duration: cond.tier === "low" ? 15 : 20, rpeCondNote: cond.note,
      exercises: athConditioningSession(cond.tier, settings, modality) };
  }
  if ((record?.checkin?.fatigue ?? []).some(f => f?.kind === "pain")) return { ...base, ...stamps, rpeAnchor: athAnchorOrder[Math.min(dayIndex, 2)], name: "Recovery check", warmup: "Rest and reassess.", focus: "Skip lifting while pain is present.", duration: 0, exercises: [] };
  const { anchor, entries } = athSessionBuild(weekIndex, dayIndex, record);
  const exercises = entries.flatMap(entry => {
    const adapted = athApplyAdaptations(entry.ex, entry.role, entry.anchorEntry, record);
    return adapted ? [adapted] : [];
  });
  return { ...base, ...stamps, rpeAnchor: anchor,
    name: `${days[dayIndex].name} · ${rpeBandLabels[deployed]} day`,
    warmup: athWarmups[deployed],
    focus: `${tutWeeks[weekIndex].phase} — ${tutWeeks[weekIndex].tempoNote}. ${athTierFocus[deployed]}`,
    duration: athTierMinutes[anchor][deployed],
    exercises };
}
let athCatalogCache = null;
function athExerciseCatalog() {
  if (athCatalogCache) return athCatalogCache;
  const catalog = {};
  for (let w = 0; w < 8; w++) for (let d = 0; d < 3; d++)
    for (const { ex } of tutSessionEntries(w, d, "high")) if (!catalog[ex.id]) catalog[ex.id] = ex;
  for (const modality of athConditioningModalities)
    for (const band of ["high", "low"])
      for (const ex of athConditioningSession(band, { conditioningModality: modality })) if (!catalog[ex.id]) catalog[ex.id] = ex;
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
  if (rpe <= exercise.cap - 1) return { pct: 0, reason: `every rep at RPE ${rpe}; hold today. After two comfortable sessions, consider the smallest load increase` };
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
  if (adjustment.pct === -10) reason += " — rest, and skip remaining sets if form or comfort is compromised";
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
    if (logKey !== key) continue;
    Object.entries(sets ?? {}).forEach(([index, set]) => { if (set) rows.push({ ...set, index: Number(index) }); });
  }
  return rows.sort((a, b) => a.index - b.index);
}

function rpeRecommendLift(sessions, week, day, exercise) {
  if (!exercise?.weighted) return null;
  const keys = Object.keys(sessions ?? {})
    .filter(key => athSlotBefore(key, week, day))
    .sort((a, b) => {
      const [aw, ad] = a.split("-").map(Number);
      const [bw, bd] = b.split("-").map(Number);
      return bw - aw || bd - ad;
    });
  for (const key of keys) {
    const record = sessions[key];
    if (!record?.finished) continue;
    const rows = athLoggedRows(record, exercise).filter(row => row.done && Number(row?.load) > 0);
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
    const adjustment = athAdjustment({ ...deployed, cap: Number.isFinite(exercise.cap) ? Math.min(exercise.cap, deployed.cap) : deployed.cap }, last);
    if (!adjustment) return null;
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

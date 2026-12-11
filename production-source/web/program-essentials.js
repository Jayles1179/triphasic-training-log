// Foundry Strength — eight weeks of time-efficient full-body resistance training for screened adults. Evidence and design assumptions: docs/research/2026-12-10-essentials.md.
const programMeta = { program: "essentials", version: "v1" };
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
  let account = "essentials";
  try { if (typeof journalAccount !== "undefined" && journalAccount) account = journalAccount; } catch { /* journal.js not loaded (harness) */ }
  return `triphasic-essentials-settings:${account}`;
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
const athAnchorTitles = { squat: "Squat first", hinge: "Hinge first", press: "Press first" };
// The shared template interface name (app.js renders the banner and the
// history titles from it): the athlete day titles.
const rpeAnchorTitles = athAnchorTitles;
const athBandCaps = { high: 7, mid: 6, low: 5 };
const rpeBandLabels = { high: "HIGH", mid: "MID", low: "LOW" };

const weeks = Array.from({length:8}, (_,i)=>({
 phase:["Learn","Learn","Build","Consolidate","Build","Build","Repeat","Consolidate"][i],
 focus:["Learn four movement patterns; use one easy practice set.","Repeat clean technique and leave reps in reserve.","Build to two sets when ready; stop before grinding.","One set per movement; reduce effort.","Repeat stable movements; increase reps before weight.","Keep two nonconsecutive days; third session optional.","Repeat or progress only if two previous sessions were comfortable.","One set per movement; compare clean submaximal performance."][i]
}));
const phases = [0, 1].flatMap(block => [
  { name: `Block ${block + 1} · Build`, style: "strength", start: block * 4, end: block * 4 + 3 },
  { name: `Block ${block + 1} · Deload-leaning`, style: "unloading", start: block * 4 + 3, end: block * 4 + 4 }
]);
const phaseGroups = [0, 1].map(block => [
  `Block ${block + 1} · Weeks ${block * 4 + 1}–${block * 4 + 4}`,
  phases.slice(block * 2, block * 2 + 2)
]);
const unloadWeek = -1;
const isPowerWeek = () => false;
const legacyUnload = () => false;
const progressLifts = [["fp-split", 0], ["fp-kickstand", 1], ["fp-dbbench", 2]];

const days = [
  { name: "Session 1", when: "Session 1", short: "Day 1", label: "Full-body" },
  { name: "Session 2", when: "Session 2", short: "Day 2", label: "Full-body" },
  { name: "Session 3", when: "Session 3", short: "Day 3", label: "Optional full-body" },
  { name: "Conditioning", when: "Any day", short: "Day 4", label: "Conditioning" }
];

const startingLoads = Object.fromEntries(["fp-split","fp-slrdl","fp-dbbench","fp-step","fp-lateral","fp-row","fp-csrow","fp-reverse","fp-floor","fp-kneelpress","fp-pulldown","fp-carry","fp-kickstand"].map(id=>[id,"Start with a load you can control for the prescribed reps at RPE 4–5."]));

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
const athExerciseSlots = {
 "fp-split":"squat","fp-step":"squat","fp-lateral":"squat","fp-reverse":"squat","fp-supported":"squat",
 "fp-jump":"squat","fp-bound":"squat","fp-hop":"squat","fp-march":"squat","fp-balance":"squat",
 "fp-slrdl":"hinge","fp-kickstand":"hinge","fp-bridge":"hinge","fp-slider":"hinge","fp-walkout":"hinge",
 "fp-dbbench":"press","fp-floor":"press","fp-kneelpress":"press","fp-incline":"press","fp-push":"press",
 "fp-prone":"pull","fp-row":"pull","fp-csrow":"pull","fp-pulldown":"pull","fp-pullup":"pull",
 "fp-carry":"carry","fp-slam":"finisher","fp-rotation":"finisher","fp-deadbug":"finisher","fp-side":"finisher","fp-pallof":"finisher"
};

function athEntrySlots(exercise,role) {
 const id=exercise?.id, slots=[athExerciseSlots[id]].filter(Boolean);
 if(["fp-jump","fp-bound","fp-hop","fp-march","fp-balance"].includes(id)) slots.push("finisher","hinge");
 if(["fp-slam","fp-rotation"].includes(id)) slots.push("press","hinge","pull");
 if(["fp-carry","fp-deadbug","fp-side","fp-pallof"].includes(id)) slots.push("hinge");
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

// Foundry-specific setup and technique, shared by prescriptions and Show me how.
const foundryExerciseCues = {
  "Dumbbell split squat": ["Hold a dumbbell in each hand at your sides and plant your feet in a split stance.", "Bend both knees to lower, then stand through the whole front foot. Keep your feet in place and repeat on both sides."],
  "Dumbbell reverse lunge": ["Stand holding a dumbbell in each hand at your sides.", "Step back and bend both knees. Push through the whole front foot to return to standing. Repeat on both sides."],
  "Low dumbbell step-up": ["Hold a dumbbell in each hand and place one whole foot on a low, stable step.", "Drive through the foot on the step to stand tall. Lower under control and repeat on both sides."],
  "Supported split squat": ["Use one hand on a wall or sturdy rail and plant your feet in a split stance.", "Bend both knees to lower, then press through the front foot to rise. Keep your feet in place and repeat on both sides."],
  "Supported reverse lunge": ["Stand beside a wall or sturdy rail and hold it lightly with one hand.", "Step back, lower through both knees and push through the front foot to return. Repeat on both sides."],
  "Supported low step-up": ["Place one whole foot on a low, stable step and hold a sturdy rail for balance.", "Drive through the foot on the step to stand tall. Step down slowly and repeat on both sides."],
  "Shallow supported split squat": ["Set a split stance and hold a wall or sturdy rail for balance.", "Bend both knees a few inches, keeping the front foot planted. Rise slowly and repeat on both sides."],
  "Dumbbell kickstand Romanian deadlift": ["Hold a dumbbell in each hand and set the toes of one foot slightly behind the other for balance.", "Keep most of your weight on the front leg. Push hips back with soft knees, then stand tall. Repeat on both sides."],
  "Dumbbell kickstand RDL, shorter range": ["Hold a dumbbell in each hand and use your back toes as a kickstand.", "Push your hips back a short distance with most of your weight on the front leg. Stand back up and repeat on both sides."],
  "Supported single-leg dumbbell RDL": ["Hold one dumbbell and use your free hand on a sturdy support. Stand on one leg with a soft knee.", "Hinge at the hip as the free leg reaches back. Keep hips square, stand up slowly and repeat on both sides."],
  "Single-leg glute bridge": ["Lie on your back with one foot flat and the other knee lifted.", "Press through the planted heel to lift your hips without arching your back. Keep the pelvis level and repeat on both sides."],
  "Staggered glute bridge": ["Lie on your back with both feet flat and one foot slightly farther from your hips.", "Press mostly through the nearer heel, keeping both feet down and hips level. Switch which foot is closer after your reps."],
  "Single-leg bridge, shorter range": ["Lie on your back with one foot flat and the other knee lifted.", "Lift your hips a few inches through the planted heel, keeping them level. Lower slowly and repeat on both sides."],
  "Supported hip extension": ["Stand with both hands on a sturdy support and keep a soft bend in the standing knee.", "Reach the free leg backward from the hip without tipping forward or arching your back. Return slowly and switch sides."],
  "Dumbbell bench press": ["Lie on a flat bench with feet planted and a dumbbell in each hand at chest level.", "Press above your chest with wrists stacked over elbows, then lower both weights under control."],
  "Dumbbell floor press": ["Lie on the floor with feet flat and a dumbbell in each hand above your chest.", "Lower until your upper arms touch the floor lightly, then press up without bouncing."],
  "Neutral-grip dumbbell bench press": ["Lie on a flat bench with feet planted and hold a dumbbell in each hand, palms facing each other.", "Press above your chest and lower under control, keeping your palms facing each other the whole time."],
  "Incline push-up": ["Set both hands on a stable elevated surface and step back into a straight body line.", "Lower your chest toward the support, then press back up without letting your hips sag."],
  "Wall push-up": ["Place both palms on a wall at shoulder height and step back slightly.", "Bend both elbows to bring your chest toward the wall. Press away while keeping your body straight."],
  "High-incline push-up": ["Set both hands on a fixed rail or sturdy surface near chest height and step back.", "Lower your chest toward your hands, then press away with shoulders, hips and ankles in line."],
  "Counter push-up": ["Place both hands on a stable, roughly waist-high countertop and step back.", "Lower your chest toward the edge, then press up while keeping your body straight."],
  "One-arm dumbbell row": ["Brace one hand and knee on a stable bench and hold one dumbbell in the free hand.", "Pull the dumbbell toward your ribs without turning your trunk. Lower under control and repeat on both sides."],
  "Bench-supported dumbbell row": ["Support your chest on an incline bench, with feet planted and one dumbbell in hand.", "Pull your elbow toward your ribs while keeping your chest on the pad. Lower slowly and repeat on both sides."],
  "Single-arm cable row": ["Sit at a low cable with feet braced and a single handle in one hand.", "Pull the handle toward your lower ribs without leaning or rotating. Return slowly and repeat on both sides."],
  "Prone single-arm W raise": ["Lie face down and bend one arm to form half a W. Keep the other arm relaxed.", "Lift the bent arm slightly without shrugging or rolling your trunk. Lower slowly and repeat on both sides."],
  "Prone W raise": ["Lie face down with both elbows bent and hands near shoulder height, forming a W with your arms.", "Lift both arms a little without shrugging or arching. Lower them slowly."],
  "Prone T raise": ["Lie face down and reach both arms straight out to the sides in a T.", "Lift both arms slightly without shrugging, then lower them slowly."],
  "Prone Y raise": ["Lie face down and reach both arms diagonally overhead in a Y.", "Lift both arms a little without arching your back, then lower slowly."],
  "Standing scapular retraction": ["Stand tall and reach both arms forward at a comfortable height.", "Gently draw both shoulder blades back while keeping elbows straight and shoulders down, then release slowly."],
  "Steady brisk walk": ["Choose a comfortable outdoor route or a treadmill and start at an easy pace.", "Build to a steady pace at which you can speak in full sentences. Ease down before stopping."],
  "Easy walk": ["Choose a flat, comfortable route or a treadmill set to an easy speed.", "Walk at a relaxed pace with easy breathing throughout."],
  "Steady bike": ["Set the seat on a stationary bike so your knee stays slightly bent at the bottom of each pedal stroke.", "Pedal smoothly at a resistance that lets you talk comfortably. Ease down before stopping."],
  "Easy spin": ["Adjust the stationary bike seat and set light resistance.", "Pedal easily with relaxed breathing throughout."],
  "Steady row": ["Secure your feet on the rowing machine and start with arms long.", "Push with legs, open the hips slightly, then pull the handle toward the lower ribs. Return arms, body, then knees at a conversational pace."],
  "Easy row": ["Secure your feet on the rowing machine and use light resistance.", "Drive legs, body, then arms. Return arms, body, then legs with smooth, easy strokes."],
  "Recovery walk": ["Use a flat route or a slow treadmill speed.", "Keep the walk easy throughout, or take a rest day."]
};
const foundryLiftingDetail = name =>
  `${foundryExerciseCues[name][1]} Stop at the effort cap or sooner if technique changes. Rest 60–90 sec (up to 2 min if needed).`;

// Four stable patterns, ordered by the anchor. Two nonconsecutive sessions per week;
// a third is optional only if recovered. No power drills or failure sets.
function athBlockOf(w){return {block:Math.floor(w/4)+1,blockWeek:w%4+1};}
function fpSession(anchor,ctx,band){
 const {weekIndex:w,cap,settings,deload}=ctx, low=band==="low", novice=settings.experience==="novice";
 const sets=low||deload||(novice&&w<2)?1:2;
 const target=low?6:w<2?8:10;
 const body=(id,name,side=false)=>item(id,name,sets,target,side?"reps/side":"reps",foundryLiftingDetail(name),side,{cap});
 const weighted=(id,name,side=false,perHand=false)=>lift(id,name,sets,target,side?"reps/side":"reps",foundryLiftingDetail(name),side,cap,{perHand});
 const movements={
  squat:low?body("fp-supported","Supported split squat",true):weighted("fp-split","Dumbbell split squat",true,true),
  hinge:low?body("fp-bridge","Single-leg glute bridge",true):weighted("fp-kickstand","Dumbbell kickstand Romanian deadlift",true,true),
  press:low?body("fp-incline","Incline push-up"):weighted("fp-dbbench","Dumbbell bench press",false,true),
  pull:low?body("fp-prone","Prone W raise"):weighted("fp-row","One-arm dumbbell row",true,false)
 };
 const order=[anchor,...["squat","hinge","press","pull"].filter(x=>x!==anchor)];
 return order.map((key,i)=>({ex:movements[key],role:i===0?"main":"accessory",anchorEntry:i===0}));
}
function athHighSession(a,c){return fpSession(a,c,"high")}
function athMidSession(a,c){return fpSession(a,c,"mid")}
function athLowSession(a,c){return fpSession(a,c,"low")}
function athBenchmarks(){return []}


// ---- Conditioning day (Day 4) ----------------------------------------------
//
// Each modality uses the same duration and conversational effort for the band.
function athCondModality(settings, recordedModality) {
  if (athConditioningModalities.includes(recordedModality)) return recordedModality;
  return athConditioningModalities.includes(settings?.conditioningModality) ? settings.conditioningModality : "treadmill";
}
const foundryConditioningMovements = {
  treadmill: ["fp-cond-walk", "Steady brisk walk", "Easy walk"],
  bike: ["fp-cond-bike", "Steady bike", "Easy spin"],
  rower: ["fp-cond-row", "Steady row", "Easy row"]
};
function athConditioningSession(band, settings, recordedModality) {
  const [id, steadyName, easyName] = foundryConditioningMovements[athCondModality(settings, recordedModality)];
  const easy = band === "low";
  const name = easy ? easyName : steadyName;
  return [item(id, name, 1, easy ? 15 : 20, "min", foundryExerciseCues[name].join(" "))];
}
const athCondFocus=Object.fromEntries(athConditioningModalities.map(m=>[m,{high:"Optional 20 minutes at conversational pace.",mid:"Optional 20 minutes at conversational pace.",low:"Optional 15 minutes easy, or rest."}]));
const athTierMinutes=Object.fromEntries(athAnchorOrder.map(a=>[a,{high:30,mid:25,low:15}]));
const athTierFocus={high:"Two controlled sets when ready; never train to failure.",mid:"Controlled reps and conservative load; take longer rests if needed.",low:"One bodyweight set per movement. Stop any painful exercise."};
const athWarmups={high:"3–5 min easy movement and an easy practice set of each unfamiliar movement.",mid:"3–5 min easy movement and practice reps.",low:"3 min easy movement; stop if pain occurs."};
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
  const base = { ...days[dayIndex], optional: dayIndex >= 2, focus: weeks[weekIndex].focus };
  const { block, blockWeek } = athBlockOf(weekIndex);
  const deload = blockWeek === 4;
  const settings = rpeSettings();
  const band = ["high", "mid", "low"].includes(record?.band) ? record.band : null;
  const deployed = band ?? "high";
  const stamps = { rpePicker: !band, rpeBand: deployed, rpeBlock: block, rpeBlockWeek: blockWeek, rpeDeload: deload, pickerRange: "15–30" };

  if (dayIndex === 3) {
    const modality = athCondModality(settings, record?.modality);
    // Pain and full-body soreness gentle the conditioning day (see
    // athCondTier); the record's band — and its stamps — stay as deployed.
    const cond = athCondTier(deployed, record);
    if ((record?.checkin?.fatigue ?? []).some(f=>f?.kind==="pain")) return {...base,...stamps,rpeAnchor:"conditioning",rpeModality:modality,name:"Recovery check",warmup:"Rest and reassess.",focus:"Skip conditioning while pain is present.",duration:0,exercises:[]};
    if(deload && cond.tier==="high")cond.tier="mid";
    return {
      ...base, ...stamps, rpeAnchor: "conditioning", rpeModality: modality,
      name: "Conditioning mini-day",
      warmup: "The first minutes are the warm-up — start easier than you think and build into it.",
      focus: athCondFocus[modality][cond.tier],
      duration: cond.tier === "low" ? 15 : 20,
      rpeCondNote: cond.note,
      exercises: athConditioningSession(cond.tier, settings, modality)
    };
  }

  if ((record?.checkin?.fatigue ?? []).some(f=>f?.kind==="pain")) return {...base,...stamps,rpeAnchor:athAnchorFor(weekIndex,dayIndex,athJournalSessions()),name:"Recovery check",warmup:"Rest and reassess.",focus:"Skip lifting while pain is present.",duration:0,exercises:[]};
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

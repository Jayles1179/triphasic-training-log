// Athlete template program (v1) — a second member template on the RPE
// template's buildout, geared for athletes in sport (design:
// Athlete-Template-Design.md). Adult athletes only in Phases 0–1 —
// college competitors and experienced adults: the Dec 3 brief's
// advanced-high-school audience is superseded by the Phase 0 Lock's
// adult age gate (Card 1, approved and shipped 2026-12-06); under-18
// accounts are held at screening, so no minor can be served this or
// any template until an under-18 pathway is separately approved.
// Total-body sessions built around Olympic
// lifts and plyometrics sprinkled in, deployed by the same readiness
// machinery as the RPE template — the v5 pre-workout check-in (workday
// RPE, energy, soreness, optional sleep, localized fatigue) computes
// the band, and the band deploys the tier. Since v9 every tier opens
// with a dynamic power block (see athPowerBlock): rotated medicine-ball
// throws and plyo / sprint primers on HIGH, reduced contacts on MID,
// and throws plus single-leg balance work with no jumping on LOW —
// fast, concentric-dominant work that potentiates the Olympic opener
// and anchor behind it. What differs is what each
// tier holds: HIGH is the full athletic day (barbell Olympic opener,
// heavy anchor, contrast power work), MID shrinks the Olympic work to
// hang positions and dumbbell derivatives, and LOW is technique drills,
// throws and bodyweight circuits — no maximal jumping. Olympic openers
// are capped at RPE 7 at every tier (speed and positions over load; a
// missed lift ends the opener), positional progressions run hang ->
// below-knee -> floor for cleans across the two blocks and push press
// (Block 1) -> push jerk (Block 2), and plyo ground contacts are capped
// per session (HIGH <= 30, MID <= 16, LOW 0 jumps — throws only).
// Experience still gates the barbell Olympic versions: Novice and
// Intermediate profiles deploy the dumbbell derivative even on HIGH,
// with the barbell version waiting in the Alternatives fold.
//
// The program runs 8 weeks: two 4-week blocks (3 build weeks + a
// deload-leaning week 4 — one fewer anchor set, caps one notch lower),
// Block 1 "Groove" and Block 2 "Express", with optional benchmarks
// inside the week 8 sessions. Three lifting days rotate squat -> hinge
// -> press per COMPLETED session (the calendar never advances the
// rotation), and Day 4 is an optional conditioning mini-day tiered by
// the same band, behind the treadmill / bike / rower modality toggle.
//
// Like the other program modules, this file defines the shared module
// globals (programMeta, getSession, journalExercises, weeks, days...)
// plus the readiness-template interface app.js, progression.js,
// conditioning.js and swaps.js look up (rpeSettings, rpeCheckinResult,
// rpeDeployPlan, rpeRecommendLift, rpeNextSetSuggestion, rpeFatigueAreas,
// rpeAnchorTitles, rpeBandLabels) — only one program module is ever
// loaded, so the athlete implementations below are the ones those
// lookups find. Athlete-internal helpers carry an "ath" prefix.
// Settings live on the device under their own key, so an athlete
// member's profile never touches an RPE member's. There is no Apple
// Health hand-off in athlete v1: the payload functions return null.
const programMeta = { program: "athlete", version: "v12" };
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
  let account = "athlete";
  try { if (typeof journalAccount !== "undefined" && journalAccount) account = journalAccount; } catch { /* journal.js not loaded (harness) */ }
  return `triphasic-athlete-settings:${account}`;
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
const athAnchorTitles = { squat: "Squat + power", hinge: "Hinge + speed", press: "Press + athletic" };
// The shared template interface name (app.js renders the banner and the
// history titles from it): the athlete day titles.
const rpeAnchorTitles = athAnchorTitles;
const athBandCaps = { high: 8, mid: 7, low: 6 };
const rpeBandLabels = { high: "HIGH", mid: "MID", low: "LOW" };

const weeks = Array.from({ length: 8 }, (_, index) => {
  const block = Math.floor(index / 4) + 1;
  const blockWeek = (index % 4) + 1;
  return {
    phase: `Block ${block} · ${blockWeek === 4 ? "Deload-leaning" : block === 1 ? "Groove" : "Express"}`,
    focus: blockWeek === 4
      ? "Same tiers, one fewer anchor set and RPE caps a notch lower — absorb the block, then start the next one."
      : block === 1
        ? "Groove the positions: hang cleans, push presses, crisp jumps. Readiness picks the tier each day; a LOW day still advances the rotation."
        : "Express it: cleans from the floor, push jerks, contrast work on HIGH days. Week 8 carries the optional benchmarks inside the normal sessions."
  };
});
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
const progressLifts = [["ath-squat", 0], ["ath-bench", 1], ["ath-deadlift", 2]];

const days = [
  { name: "Session 1", when: "Session 1", short: "Day 1", label: "Full-body" },
  { name: "Session 2", when: "Session 2", short: "Day 2", label: "Full-body" },
  { name: "Session 3", when: "Session 3", short: "Day 3", label: "Full-body" },
  { name: "Conditioning", when: "Any day", short: "Day 4", label: "Conditioning" }
];

const startingLoads = {
  "ath-squat": "Start light — a load you could squat for 8–10 clean reps (often 95–135 lb)",
  "ath-bench": "Start light — a load you could press for 8–10 clean reps (often 95–135 lb)",
  "ath-deadlift": "Start light — a load you could pull for 8 clean reps (often 135–185 lb)",
  "ath-bb-press": "Start light — often 45–65 lb",
  "ath-hang-clean": "Start light — a clean you could lift fast for triples (often 65–95 lb)",
  "ath-bk-clean": "Start light — a clean you could lift fast for triples (often 65–95 lb)",
  "ath-power-clean": "Start light — a clean you could lift fast for triples (often 75–115 lb)",
  "ath-hang-snatch": "Start with an empty bar or a training bar — positions before load",
  "ath-push-press": "Start light — often 45–75 lb, driven by the legs",
  "ath-push-jerk": "Start light — often 45–75 lb, caught with locked arms",
  "ath-db-hang-clean": "Start about 30 lb per hand",
  "ath-db-snatch": "Start about 25 lb",
  "ath-db-push-press": "Start about 25 lb per hand",
  "ath-goblet-squat": "Start about 40 lb (one dumbbell or kettlebell at the chest)",
  "ath-db-bench": "Start about 40 lb per hand",
  "ath-stability-bench": "Start about 35 lb per hand",
  "ath-db-press": "Start about 30 lb per hand",
  "ath-db-rdl": "Start about 45 lb per hand",
  "ath-db-deadlift": "Start about 50 lb per hand (or one kettlebell held with both hands)",
  "ath-db-box-squat": "Start about 25 lb total, held at the chest",
  "ath-db-row": "Start about 40 lb",
  "ath-cs-row": "Start about 35 lb per hand",
  "ath-split-squat": "Start about 20 lb per hand",
  "ath-pulldown": "Start about 90 lb on the stack",
  "ath-cable-row": "Start about 80 lb on the stack",
  "ath-cable-chop": "Start about 20 lb on the stack",
  "ath-pull-through": "Start about 40 lb on the stack",
  "ath-pallof": "Start about 20 lb on the stack",
  "ath-band-pallof": "Start with a band you can hold steady for 10 reps a side",
  "ath-band-pull-through": "Start with a band you can hinge against for 10 clean reps",
  "ath-band-row": "Start with a band you can row for 10 reps without shrugging",
  "ath-db-pullover": "Start about 35 lb (one dumbbell)",
  "ath-farmer": "Start about 50 lb per hand",
  "ath-tall-clean": "Empty bar, or a dowel — this is a positions drill",
  "ath-benchmark-clean": "Build across the attempts — the single should be heavy and still fast",
  "ath-benchmark-squat": "Your best clean triple — stop the set if the reps grind"
};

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
  "ath-squat": "squat", "ath-goblet-squat": "squat", "ath-db-box-squat": "squat",
  "ath-bw-box-squat": "squat", "ath-split-squat": "squat",
  "ath-broad-jump": "squat", "ath-box-jump": "squat", "ath-snatch-drill": "squat",
  "ath-skater": "squat", "ath-cmj": "squat", "ath-wall-drive": "squat", "ath-balance-reach": "squat",
  "ath-benchmark-squat": "squat", "ath-benchmark-vjump": "squat", "ath-benchmark-bjump": "squat",
  "ath-deadlift": "hinge", "ath-db-deadlift": "hinge", "ath-db-rdl": "hinge",
  "ath-pull-through": "hinge", "ath-band-pull-through": "hinge", "ath-glute-bridge": "hinge",
  "ath-hang-clean": "hinge", "ath-bk-clean": "hinge", "ath-power-clean": "hinge",
  "ath-db-hang-clean": "hinge", "ath-tall-clean": "hinge",
  "ath-hang-snatch": "hinge", "ath-db-snatch": "hinge", "ath-benchmark-clean": "hinge",
  "ath-mb-scoop": "hinge", "ath-mb-overhead": "hinge",
  "ath-bench": "press", "ath-bb-press": "press", "ath-db-bench": "press", "ath-stability-bench": "press",
  "ath-db-press": "press", "ath-push-up": "press", "ath-band-push-up": "press",
  "ath-incline-push-up": "press", "ath-push-press": "press", "ath-push-jerk": "press",
  "ath-db-push-press": "press",
  "ath-db-row": "pull", "ath-cs-row": "pull", "ath-cable-row": "pull",
  "ath-band-row": "pull", "ath-pulldown": "pull", "ath-pull-up": "pull",
  "ath-inverted-row": "pull", "ath-db-pullover": "pull", "ath-band-pull-apart": "pull",
  "ath-farmer": "carry",
  "ath-pallof": "finisher", "ath-band-pallof": "finisher", "ath-dead-bug": "finisher",
  "ath-mb-throw": "finisher", "ath-cable-chop": "finisher", "ath-mb-rotational": "finisher"
};
function athEntrySlots(exercise, role) {
  const slots = [];
  const slot = athExerciseSlots[exercise?.id];
  if (slot) slots.push(slot);
  if (role === "finisher" && !slots.includes("finisher")) slots.push("finisher");
  return slots;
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
  const action = actions.find(item => item && slots.includes(item.slot));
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
    for (const slot of area.slots) {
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
      .filter(({ entry, index }) => !claimed.has(index) && athEntrySlots(entry.ex, entry.role).includes(slot));
    if (!candidates.length) continue;
    const painAreas = painBySlot.get(slot) ?? [];
    if (painAreas.length) {
      const step = candidates.some(({ entry }) => athGentlestAlternative(entry.ex)) ? 3 : 4;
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

// ---- Tier session builders -------------------------------------------------
//
// The tier table, from the design: every tier leads with the dynamic
// power block (athPowerBlock, v9). HIGH deploys the full athletic day —
// power block, Olympic opener, heavy anchor, accessories; MID
// keeps the skeleton but shrinks the Olympic work to hang positions
// and dumbbell derivatives, keeps the anchor movement as straight
// sets, and swaps the accessories for one density circuit; LOW is
// technique and tissue — a throws-and-balance primer, drill work,
// bodyweight circuits and mobility, no maximal jumping. The anchor entry of each day (the set
// floor's 2-set protection in the fatigue hierarchy) is flagged on the
// entry: the squat on Day A, the deadlift on Day B, and the bench
// press on Day C — Day C's anchor works third, behind the snatch and
// jerk openers.

const athPairText = "Superset — alternate the two lifts, one set each. Rest 90 sec after each pair.";
const athMidMainText = "Main lift — straight sets, the day's anchor movement at MID loads. Rest 90 sec between sets.";
const athCircuitText = names =>
  `Accessory circuit — ${names}, one set each in rotation. Rest 60 sec between rounds — about 20 sec to the next station.`;
const athLowCircuitText = names =>
  `Bodyweight circuit — ${names}, one set each in rotation. Rest 60 sec between rounds — about 20 sec to the next station.`;
const athOpenerDetail = "Opener — speed and positions over load: every rep crisp, full recovery between sets. Rest 2–3 min. A missed lift ends the opener — no grinding retries.";
const athDrillDetail = "Technique drill — empty bar or very light: positions over load, every rep crisp. Rest 60 sec between sets.";

function athBlockOf(weekIndex) { return { block: Math.floor(weekIndex / 4) + 1, blockWeek: (weekIndex % 4) + 1 }; }
// The clean family's positional progression: Block 1 grooving moves
// from the hang to below the knee across its build weeks, Block 2
// pulls from the floor.
function athCleanId(weekIndex) {
  const { block, blockWeek } = athBlockOf(weekIndex);
  if (block >= 2) return "ath-power-clean";
  return blockWeek <= 2 ? "ath-hang-clean" : "ath-bk-clean";
}
const athCleanNames = {
  "ath-hang-clean": "Hang power clean",
  "ath-bk-clean": "Below-knee hang power clean",
  "ath-power-clean": "Power clean"
};
// The press family's overhead progression: push press in Block 1,
// push jerk in Block 2.
function athJerkId(weekIndex) { return athBlockOf(weekIndex).block >= 2 ? "ath-push-jerk" : "ath-push-press"; }
const athJerkNames = { "ath-push-press": "Push press", "ath-push-jerk": "Push jerk" };
function athPlyoPick(settings) {
  return settings.gear.plyoBox
    ? ["ath-box-jump", "Box jump"]
    : ["ath-broad-jump", "Broad jump"];
}
// Preset swap chain resolution: the first option whose equipment need
// the profile meets wins (primary kit needs nothing).
function athPick(settings, options) {
  for (const option of options) {
    if (!option.needs || settings.gear[option.needs]) return option.make();
  }
  return options[options.length - 1].make();
}
function athPallofChain(settings, cap, sets = 1, target = 10, group = null) {
  const extras = group ? { group } : {};
  if (settings.gear.cables) return lift("ath-pallof", "Pallof press", sets, target, "reps/side", "Cable machine — press straight out and resist the rotation.", true, cap, extras);
  if (settings.gear.bands) return lift("ath-band-pallof", "Band Pallof press", sets, target, "reps/side", "Resistance bands — same press-out, resist the rotation.", true, cap, extras);
  return item("ath-dead-bug", "Dead bug", sets, target, "reps/side", "Bodyweight core — slow, ribs down, no arch.", true, extras);
}

// Experience gates the barbell Olympic versions: only Experienced
// profiles deploy them; Novice and Intermediate deploy the dumbbell
// derivative even on HIGH, and the barbell version waits in the
// Alternatives fold (swaps.js carries it there).
function athCleanOpener(ctx, sets, target) {
  if (ctx.experienced) {
    const id = athCleanId(ctx.weekIndex);
    return lift(id, athCleanNames[id], sets, target, "reps", athOpenerDetail, false, ctx.openerCap);
  }
  return lift("ath-db-hang-clean", "Dumbbell hang clean", sets, 4, "reps", "Dumbbell derivative — the barbell clean waits in the Alternatives fold until the positions are grooved. Speed over load; a missed lift ends the opener.", false, ctx.openerCap, { perHand: true });
}
function athSnatchOpener(ctx, sets, target) {
  if (ctx.experienced) {
    return lift("ath-hang-snatch", "Hang power snatch", sets, target, "reps", athOpenerDetail, false, ctx.openerCap);
  }
  return lift("ath-db-snatch", "Dumbbell snatch", sets, 4, "reps/side", "Dumbbell derivative — the barbell snatch waits in the Alternatives fold until the positions are grooved. Punch the weight up; a missed lift ends the opener.", true, ctx.openerCap);
}
function athJerkLift(ctx, sets, target) {
  if (ctx.experienced) {
    const id = athJerkId(ctx.weekIndex);
    return lift(id, athJerkNames[id], sets, target, "reps", "Second barbell lift — drive with the legs and catch with locked arms. Speed over load; a missed lift ends the lift.", false, ctx.openerCap);
  }
  return lift("ath-db-push-press", "Dumbbell push press", sets, 5, "reps", "Dumbbell derivative — dip, drive, press out. The barbell version waits in the Alternatives fold.", false, ctx.openerCap, { perHand: true });
}

// ---- The dynamic power block (v9) -------------------------------------------
//
// Every tier opens with a dynamic power block: fast, concentric-
// dominant work — medicine-ball throws and plyo / sprint primers —
// rotated by completed-session count (the same count that advances
// the anchor), so the block never repeats monotonously, and sequenced
// ahead of the Olympic opener and the anchor so the throws and jumps
// potentiate the barbell work behind them. The coaching principles are
// the published sports-performance basics, in the template's own words:
// throwing is nearly all concentric, so it costs little soreness and
// can open every session; a light ball thrown at maximum intent beats
// a heavy ball thrown slowly, and the ball gets lighter the moment
// positions break down; rotational power comes from the hips with the
// head staying behind the ball; and power is trained in every plane —
// sagittal throws and jumps, frontal-plane bounds, transverse-plane
// rotational throws. HIGH takes the full block, MID keeps the throws
// and halves the jumps, LOW takes throws and single-leg balance work
// only — no jumping at all. Ground contacts stay inside the standing
// caps by construction (HIGH <= 30, MID <= 16, LOW 0): the block's
// primer is the only plyo-flagged entry in the block, at 3 sets of 3
// (skater hops 3 x 6) on HIGH and 2 sets on MID. Throws need the
// medBalls tick; without it the block leads with the wall drive, a
// sprint-posture primer that needs no equipment at all. The block is
// NOT trimmed on deload weeks — concentric power work is the cheapest
// work in the session; the deload lever stays on the barbell work,
// where it already was.
//
// v11 (Jason, Dec 6): the throw is the block's MAIN exercise and
// carries 4-5 sets — 5 on HIGH, 4 on MID, 4 on LOW (the floor of the
// range: on a low-readiness day the throws are the day's only power
// stimulus and its cheapest work, so the main exercise keeps the
// range's floor while everything around it shrinks). Throws add no
// ground contacts at any set count, so the caps above are untouched.
// The throws' Alternatives are plyometric or med-ball work only (see
// swaps.js): the rotational throw — the one throw that deploys on
// LOW — swaps to other throws only, so a LOW day can never swap its
// way into a jump.

function athThrowEntry(id, sets, block) {
  if (id === "ath-mb-rotational") {
    const momentum = block >= 2
      ? " Block 2 layer: step behind with the back foot as you load the back hip, then unwind into the throw — momentum on top of the same positions."
      : "";
    return item("ath-mb-rotational", "Rotational med-ball throw", sets, 5, "reps/side",
      `Power block — stand side-on to a wall, ball at your back hip. Load the back hip, rotate through your hips and throw hard into the wall, head staying behind the ball — the power comes from your hips, not your low back. Light ball (4–8 lb): maximum speed every rep, and go lighter the moment your positions break down.${momentum} Rest 60 sec between sets.`, true);
  }
  if (id === "ath-mb-scoop") return item("ath-mb-scoop", "Medicine-ball scoop toss", sets, 6, "reps",
    "Power block — ball low between your feet: hinge, then extend hard through your hips and scoop the ball up and out for distance, or up against a wall. 6–10 lb ball, maximum intent every rep. Rest 60 sec between sets.");
  if (id === "ath-mb-overhead") return item("ath-mb-overhead", "Medicine-ball overhead throw", sets, 5, "reps",
    "Power block — squat down with the ball between your feet, then explode to full extension and throw it backward over your head for distance. 6–10 lb ball, tall finish every rep. Rest 60 sec between sets.");
  return item("ath-mb-throw", "Med-ball chest throw", sets, 8, "reps",
    "Power block — throw hard against a wall or to a partner, full effort every rep. Rest 60 sec between sets.");
}

// The primer rotation works across planes: the day's vertical jump
// (box jump with the plyo-box tick, broad jump without), then lateral
// bounds, then a countermovement jump.
function athPrimerEntry(ctx, sets) {
  const pool = [athPlyoPick(ctx.settings), ["ath-skater", "Skater hops"], ["ath-cmj", "Countermovement jump"]];
  const [id, name] = pool[(ctx.rotation ?? 0) % pool.length];
  if (id === "ath-skater") return item(id, name, sets, 6, "reps",
    "Power block — bound side to side, landing on one foot and sticking for a breath before the next bound (3 bounds per side). Quiet, balanced landings. Rest 90 sec between sets.", false, { plyo: true });
  if (id === "ath-cmj") return item(id, name, sets, 3, "reps",
    "Power block — dip and jump as high as you can, land soft and reset fully between reps. Rest 90 sec between sets.", false, { plyo: true });
  return item(id, name, sets, 3, "reps",
    "Power block — crisp jumps, land soft and quiet, full recovery between sets. Rest 90 sec between sets.", false, { plyo: true });
}
function athWallDriveEntry() {
  return item("ath-wall-drive", "Acceleration wall drive", 2, 6, "reps/side",
    "Power block — lean into a wall at about 45 degrees, glutes tight, body in one line. Drive one knee up fast, pause, then punch that foot straight back down into the floor; switch sides. Sprint posture without the sprinting. Rest 60 sec between sets.", true);
}
function athBalanceEntry() {
  return item("ath-balance-reach", "Single-leg balance reach", 2, 5, "reps/side",
    "Power primer — stand on one leg, hinge and reach the free leg back while the same-side hand reaches toward the floor, then stand tall. Slow and steady beats fast; hold a wall for balance if you need it. Rest 45 sec between sets.", true);
}

// The throw rotation is anchored to the day's pattern: the squat day
// leads with the sagittal scoop toss, the hinge day with the
// rotational throw, the press day with the overhead throw, and the
// rotation walks each pool forward a step per completed session.
const athThrowPools = {
  squat: ["ath-mb-scoop", "ath-mb-rotational", "ath-mb-overhead"],
  hinge: ["ath-mb-rotational", "ath-mb-overhead", "ath-mb-scoop"],
  press: ["ath-mb-overhead", "ath-mb-rotational", "ath-mb-throw"]
};
function athPowerBlock(anchor, band, ctx) {
  if (band === "low") {
    const entries = [];
    if (ctx.settings.gear.medBalls) entries.push({ ex: athThrowEntry("ath-mb-rotational", 4, ctx.block), role: "main" });
    entries.push({ ex: athBalanceEntry(), role: "main" });
    return entries;
  }
  const entries = [];
  if (ctx.settings.gear.medBalls) {
    const throwId = athThrowPools[anchor][(ctx.rotation ?? 0) % 3];
    entries.push({ ex: athThrowEntry(throwId, band === "high" ? 5 : 4, ctx.block), role: "main" });
  } else {
    entries.push({ ex: athWallDriveEntry(), role: "main" });
  }
  entries.push({ ex: athPrimerEntry(ctx, band === "high" ? 3 : 2), role: "main" });
  return entries;
}

function athHighSession(anchor, ctx) {
  const { cap, deload, settings } = ctx;
  const anchorSets = deload ? 4 : 5;
  if (anchor === "squat") return [
    ...athPowerBlock(anchor, "high", ctx),
    { ex: athCleanOpener(ctx, 3, 3), role: "main" },
    { ex: lift("ath-squat", "Back squat", anchorSets, 5, "reps", "The anchor — straight sets at the day's RPE cap. Rest 2 min between sets.", false, cap), role: "main", anchorEntry: true },
    { ex: lift("ath-bench", "Barbell bench press", 3, 6, "reps", "Second lift — straight sets, full rest between them. Rest 90 sec.", false, cap), role: "main" },
    { ex: lift("ath-db-rdl", "Dumbbell Romanian deadlift", 3, 8, "reps", athPairText, false, cap, { perHand: true, group: "A" }), role: "accessory" },
    { ex: lift("ath-db-row", "One-arm dumbbell row", 3, 8, "reps", athPairText, true, cap, { group: "A" }), role: "accessory" },
    { ex: settings.gear.medBalls
        ? item("ath-mb-throw", "Med-ball chest throw", 2, 8, "reps", "Finisher — throw hard against a wall or to a partner, full effort every rep.")
        : athPallofChain(settings, cap), role: "finisher" }
  ];
  if (anchor === "hinge") return [
    ...athPowerBlock(anchor, "high", ctx),
    { ex: lift("ath-deadlift", "Deadlift", anchorSets, 4, "reps", "The anchor — straight sets, every rep from a dead stop. Rest 2 min between sets.", false, cap), role: "main", anchorEntry: true },
    { ex: lift("ath-bb-press", "Barbell overhead press", 3, 6, "reps", "Second lift — strict press, straight sets. Rest 90 sec.", false, cap), role: "main" },
    { ex: lift("ath-split-squat", "Dumbbell split squat", 3, 8, "reps/side", athPairText, true, cap, { perHand: true, group: "A" }), role: "accessory" },
    { ex: lift("ath-cs-row", "Chest-supported dumbbell row", 3, 8, "reps", athPairText, false, cap, { perHand: true, group: "A" }), role: "accessory" },
    { ex: lift("ath-farmer", "Farmer's carry", 2, 50, "ft", "Finisher — heavy carries, tall posture, no leaning.", false, cap, { perHand: true }), role: "finisher" }
  ];
  return [
    ...athPowerBlock(anchor, "high", ctx),
    { ex: athSnatchOpener(ctx, 3, 3), role: "main" },
    { ex: athJerkLift(ctx, 3, 3), role: "main" },
    { ex: lift("ath-bench", "Barbell bench press", anchorSets, 5, "reps", "The anchor — straight sets at the day's RPE cap. Rest 2 min between sets.", false, cap), role: "main", anchorEntry: true },
    { ex: lift("ath-split-squat", "Dumbbell split squat", 3, 8, "reps/side", athPairText, true, cap, { perHand: true, group: "A" }), role: "accessory" },
    { ex: lift("ath-db-rdl", "Dumbbell Romanian deadlift", 3, 8, "reps", athPairText, false, cap, { perHand: true, group: "A" }), role: "accessory" },
    { ex: settings.gear.cables
        ? lift("ath-cable-chop", "Cable wood chop", 2, 10, "reps/side", "Finisher — rotate through the trunk, hips quiet.", true, cap)
        : athPallofChain(settings, cap, 2, 10), role: "finisher" }
  ];
}

// MID structure: the power block leads (throws at 4 of HIGH's 5 sets,
// jumps halved to 2 sets), the opener shrinks (3 sets, hang positions and
// derivatives), the day's anchor movement leads as straight sets
// (4 sets, 3 on the deload week) at MID loads under the RPE 7 cap,
// followed by ONE accessory circuit of 2 rounds.
function athMidSession(anchor, ctx) {
  const { cap, deload, settings } = ctx;
  const mainSets = deload ? 3 : 4;
  const rounds = 2;
  const squatNames = "dumbbell bench → dumbbell RDL → one-arm row → dead bug";
  const hingeNames = "dumbbell overhead press → pull → glute bridge → anti-rotation core";
  const pressNames = "goblet squat → row → dumbbell overhead press → farmer's carry";
  if (anchor === "squat") return [
    ...athPowerBlock(anchor, "mid", ctx),
    { ex: athCleanOpener(ctx, 3, 3), role: "main" },
    { ex: lift("ath-goblet-squat", "Goblet squat", mainSets, 8, "reps", athMidMainText, false, cap), role: "main", anchorEntry: true },
    { ex: athPick(settings, [
        { needs: "stabilityBall", make: () => lift("ath-stability-bench", "Stability-ball dumbbell bench press", rounds, 8, "reps", athCircuitText(squatNames), false, cap, { perHand: true, group: "A" }) },
        { make: () => lift("ath-db-bench", "Dumbbell bench press", rounds, 8, "reps", athCircuitText(squatNames), false, cap, { perHand: true, group: "A" }) }
      ]), role: "accessory" },
    { ex: lift("ath-db-rdl", "Dumbbell Romanian deadlift", rounds, 8, "reps", athCircuitText(squatNames), false, cap, { perHand: true, group: "A" }), role: "accessory" },
    { ex: lift("ath-db-row", "One-arm dumbbell row", rounds, 8, "reps", athCircuitText(squatNames), true, cap, { group: "A" }), role: "accessory" },
    { ex: item("ath-dead-bug", "Dead bug", rounds, 8, "reps/side", athCircuitText(squatNames), true, { group: "A" }), role: "accessory" }
  ];
  if (anchor === "hinge") {
    return [
      ...athPowerBlock(anchor, "mid", ctx),
      { ex: settings.gear.kettlebells
          ? lift("ath-db-deadlift", "Kettlebell deadlift", mainSets, 8, "reps", athMidMainText, false, cap)
          : lift("ath-db-deadlift", "Dumbbell deadlift", mainSets, 8, "reps", athMidMainText, false, cap, { perHand: true }), role: "main", anchorEntry: true },
      { ex: lift("ath-db-press", "Dumbbell overhead press", rounds, 8, "reps", athCircuitText(hingeNames), false, cap, { perHand: true, group: "A" }), role: "accessory" },
      { ex: athPick(settings, [
          { needs: "cables", make: () => lift("ath-pulldown", "Cable lat pulldown", rounds, 10, "reps", athCircuitText(hingeNames), false, cap, { group: "A" }) },
          { needs: "pullUp", make: () => item("ath-pull-up", "Pull-up", rounds, 8, "reps", `${athCircuitText(hingeNames)} Full hang to chin over the bar. Submax — stop 2 reps shy of failure and log the reps you did.`, false, { group: "A" }) },
          { needs: "bands", make: () => lift("ath-band-row", "Band row", rounds, 10, "reps", `${athCircuitText(hingeNames)} Anchor the band at chest height and row to the ribs.`, false, cap, { group: "A" }) },
          { make: () => item("ath-inverted-row", "Inverted row", rounds, 8, "reps", athCircuitText(hingeNames), false, { group: "A" }) }
        ]), role: "accessory" },
      { ex: item("ath-glute-bridge", "Glute bridge", rounds, 10, "reps", athCircuitText(hingeNames), false, { group: "A" }), role: "accessory" },
      { ex: athPallofChain(settings, cap, rounds, 8, "A"), role: "accessory" }
    ];
  }
  return [
    ...athPowerBlock(anchor, "mid", ctx),
    { ex: athSnatchOpener(ctx, 3, 3), role: "main" },
    { ex: lift("ath-db-bench", "Dumbbell bench press", mainSets, 8, "reps", athMidMainText, false, cap, { perHand: true }), role: "main", anchorEntry: true },
    { ex: lift("ath-goblet-squat", "Goblet squat", rounds, 8, "reps", athCircuitText(pressNames), false, cap, { group: "A" }), role: "accessory" },
    { ex: athPick(settings, [
        { needs: "cables", make: () => lift("ath-cable-row", "Seated cable row", rounds, 10, "reps", athCircuitText(pressNames), false, cap, { group: "A" }) },
        { needs: "bands", make: () => lift("ath-band-row", "Band row", rounds, 10, "reps", `${athCircuitText(pressNames)} Anchor the band at chest height and row to the ribs.`, false, cap, { group: "A" }) },
        { make: () => lift("ath-db-row", "One-arm dumbbell row", rounds, 8, "reps", athCircuitText(pressNames), true, cap, { group: "A" }) }
      ]), role: "accessory" },
    { ex: lift("ath-db-press", "Dumbbell overhead press", rounds, 8, "reps", athCircuitText(pressNames), false, cap, { perHand: true, group: "A" }), role: "accessory" },
    { ex: lift("ath-farmer", "Farmer's carry", rounds, 40, "ft", athCircuitText(pressNames), false, cap, { perHand: true, group: "A" }), role: "accessory" }
  ];
}

const athMobilityDetail = "One easy pass, about a minute each: 90/90 hip switches → half-kneeling hip-flexor stretch → open books → wall slides → ankle rocks → easy squat hold. Breathe slowly; nothing passes RPE 4.";
function athLowSession(anchor, ctx) {
  const { cap, settings } = ctx;
  const mobility = { ex: item("ath-mobility", "Mobility flow", 1, 6, "min", athMobilityDetail), role: "main" };
  if (anchor === "squat") {
    const names = settings.gear.medBalls
      ? "dumbbell box squat → push-up → med-ball throw → glute bridge"
      : "dumbbell box squat → push-up → glute bridge";
    return [
      ...athPowerBlock(anchor, "low", ctx),
      { ex: lift("ath-tall-clean", "Tall clean drill", 3, 3, "reps", athDrillDetail, false, cap), role: "main" },
      { ex: lift("ath-db-box-squat", "Dumbbell box squat", 3, 8, "reps", athLowCircuitText(names), false, cap, { group: "A" }), role: "main" },
      { ex: item("ath-push-up", "Push-up", 3, 12, "reps", `${athLowCircuitText(names)} Submax — stop 3–4 reps shy of failure and log the reps you did.`, false, { group: "A" }), role: "main" },
      ...(settings.gear.medBalls
        ? [{ ex: item("ath-mb-throw", "Med-ball chest throw", 3, 8, "reps", `${athLowCircuitText(names)} Throw hard against a wall or to a partner — throws count today, jumps don't.`, false, { group: "A" }), role: "main" }]
        : []),
      { ex: item("ath-glute-bridge", "Glute bridge", 3, 10, "reps", athLowCircuitText(names), false, { group: "A" }), role: "main" },
      mobility
    ];
  }
  if (anchor === "press") return [
    ...athPowerBlock(anchor, "low", ctx),
    { ex: item("ath-snatch-drill", "Snatch balance drill", 3, 3, "reps", "Technique drill — dowel or empty bar: press yourself under into a full overhead squat. Positions over load."), role: "main" },
    { ex: settings.gear.bands && ctx.experienced
        ? item("ath-band-push-up", "Band-resisted push-up", 3, 10, "reps", `${athLowCircuitText("band-resisted push-up → bodyweight box squat → inverted row")} Band across the upper back, ends under the palms. Submax — stop 3–4 reps shy of failure and log the reps you did.`, false, { group: "A" })
        : item("ath-push-up", "Push-up", 3, 12, "reps", `${athLowCircuitText("push-up → bodyweight box squat → inverted row")} Submax — stop 3–4 reps shy of failure and log the reps you did.`, false, { group: "A" }), role: "main" },
    { ex: item("ath-bw-box-squat", "Bodyweight box squat", 3, 8, "reps", athLowCircuitText("push-up → bodyweight box squat → inverted row"), false, { group: "A" }), role: "main" },
    { ex: item("ath-inverted-row", "Inverted row", 3, 8, "reps", athLowCircuitText("push-up → bodyweight box squat → inverted row"), false, { group: "A" }), role: "main" },
    mobility
  ];
  return [
    ...athPowerBlock(anchor, "low", ctx),
    { ex: athPick(settings, [
        { needs: "cables", make: () => lift("ath-pull-through", "Cable pull-through", 3, 10, "reps", athLowCircuitText("cable pull-through → incline push-up → dead bug"), false, cap, { group: "A" }) },
        { needs: "bands", make: () => lift("ath-band-pull-through", "Band pull-through", 3, 10, "reps", `${athLowCircuitText("band pull-through → incline push-up → dead bug")} Anchor the band low behind you and hinge against it.`, false, cap, { group: "A" }) },
        { make: () => lift("ath-db-deadlift", "Dumbbell deadlift", 3, 8, "reps", `${athLowCircuitText("dumbbell deadlift → incline push-up → dead bug")} Keep it light — this is the no-cables stand-in for the pull-through.`, false, cap, { perHand: true, group: "A" }) }
      ]), role: "main" },
    { ex: item("ath-incline-push-up", "Incline push-up", 3, 12, "reps", `${athLowCircuitText("hinge → incline push-up → dead bug")} Hands on a bench or counter. Submax — stop 3–4 reps shy of failure and log the reps you did.`, false, { group: "A" }), role: "main" },
    { ex: item("ath-dead-bug", "Dead bug", 3, 6, "reps/side", athLowCircuitText("hinge → incline push-up → dead bug"), true, { group: "A" }), role: "main" },
    mobility
  ];
}

// Week 8's optional benchmarks live inside the normal sessions: they
// are appended after scaling, adaptation and calibration mapping with
// role "benchmark", so nothing ever eases, scales or re-seeds them.
// Optional and skippable — journaled only when logged.
function athBenchmarks(anchor) {
  if (anchor === "squat") return [
    { ex: lift("ath-benchmark-clean", "Benchmark — power clean heavy single", 3, 1, "reps",
        "Optional benchmark — build to one heavy, technical single across three attempts; a miss ends it. Skip it freely — it is journaled only if you log it.", false, 7), role: "benchmark" },
    { ex: lift("ath-benchmark-squat", "Benchmark — squat top set", 1, 3, "reps",
        "Optional benchmark — one top set of 3 at the most you can move with clean reps. Skip it freely — it is journaled only if you log it.", false, 9), role: "benchmark" }
  ];
  if (anchor === "hinge") return [
    { ex: item("ath-benchmark-vjump", "Benchmark — vertical jump", 3, undefined, "in",
        "Optional benchmark — best of 3, measured in inches. Skip it freely — it is journaled only if you log it.", false, { plyo: true }), role: "benchmark" }
  ];
  return [
    { ex: item("ath-benchmark-bjump", "Benchmark — broad jump", 3, undefined, "in",
        "Optional benchmark — best of 3, measured in inches. Skip it freely — it is journaled only if you log it.", false, { plyo: true }), role: "benchmark" }
  ];
}

// ---- Conditioning day (Day 4) ----------------------------------------------
//
// The same tiered conditioning mini-day as the RPE template, in three
// correlated versions — treadmill, stationary bike, rower — behind the
// same modality toggle. The correlation is exact: same band structure,
// same minutes, same intent. The HIGH day is always 6 × 15-second
// alactic efforts on an 85-second easy interval plus a 15-minute
// steady piece; MID is the 28-minute steady piece; LOW is the
// 20-minute easy piece.

function athCondModality(settings) {
  return athConditioningModalities.includes(settings?.conditioningModality) ? settings.conditioningModality : "treadmill";
}
function athTreadmillSession(band, onMachine) {
  if (band === "high") return [
    item("ath-cond-sprints", onMachine ? "Alactic treadmill sprints" : "Alactic hill sprints", 1, 10, "min",
      onMachine
        ? "Warm up inside the first minutes, then 6 × 15 seconds fast at 12–15% grade with 85 seconds easy between — start each effort straddling the belt, step on once it's moving, and step off to the rails rather than riding it down. Crisp and powerful, never all-out. Log total minutes."
        : "Warm up inside the first minutes, then 6 × 15 seconds fast up a gentle hill with an easy walk back down between — crisp and powerful, never all-out. Log total minutes."),
    item("ath-cond-walk", onMachine ? "Steady incline walk" : "Steady brisk walk", 1, 15, "min",
      onMachine ? "3–4 mph at 8–12% grade, conversational throughout." : "Brisk and conversational throughout; use hills if you have them.")
  ];
  if (band === "mid") return [
    item("ath-cond-walk", onMachine ? "Steady incline walk" : "Steady brisk walk", 1, 28, "min",
      onMachine ? "3–4 mph at 6–10% grade, conversational throughout — you should be able to speak in full sentences." : "Brisk and conversational throughout — you should be able to speak in full sentences.")
  ];
  return [
    item("ath-cond-walk", onMachine ? "Light treadmill walk" : "Light walk", 1, 20, "min",
      onMachine ? "Flat to 3% grade, fully conversational. Today is about blood flow, not work." : "Easy and fully conversational. Today is about blood flow, not work.")
  ];
}
function athBikeSession(band) {
  if (band === "high") return [
    item("ath-cond-bike-sprints", "Alactic bike sprints", 1, 10, "min",
      "Warm up inside the first minutes, then 6 × 15 seconds hard in a big gear with 85 seconds easy spinning between — the bike's version of the treadmill's 12–15% grade. Start each effort from a near-stop, stay seated, and spin the gear down instead of braking hard. Crisp and powerful, never all-out. Log total minutes."),
    item("ath-cond-bike", "Steady bike", 1, 15, "min",
      "A steady gear at a conversational pace throughout — you should be able to speak in full sentences.")
  ];
  if (band === "mid") return [
    item("ath-cond-bike", "Steady bike", 1, 28, "min",
      "A steady gear at a conversational pace throughout — you should be able to speak in full sentences.")
  ];
  return [
    item("ath-cond-bike", "Easy spin", 1, 20, "min",
      "The lightest gear, no pressure — just turn the pedals over. Today is about blood flow, not work.")
  ];
}
function athRowerSession(band) {
  if (band === "high") return [
    item("ath-cond-row-sprints", "Alactic rowing sprints", 1, 10, "min",
      "Warm up inside the first minutes, then 6 × 15 seconds of hard strokes with 85 seconds easy rowing between — the rower's version of the treadmill's 12–15% grade. Start each effort from a dead stop, drive with the legs, and let the recovery stay slow. Crisp and powerful, never all-out. Log total minutes."),
    item("ath-cond-row", "Steady row", 1, 15, "min",
      "Smooth strokes at a conversational pace throughout — you should be able to speak in full sentences.")
  ];
  if (band === "mid") return [
    item("ath-cond-row", "Steady row", 1, 28, "min",
      "Smooth strokes at a conversational pace throughout — you should be able to speak in full sentences.")
  ];
  return [
    item("ath-cond-row", "Easy row", 1, 20, "min",
      "Gentle strokes, fully conversational. Today is about blood flow, not work.")
  ];
}
function athConditioningSession(band, settings) {
  const modality = athCondModality(settings);
  if (modality === "bike") return athBikeSession(band);
  if (modality === "rower") return athRowerSession(band);
  // Treadmill is the default; without one in the profile the same tiers
  // become an outdoor walk.
  return athTreadmillSession(band, !!settings?.gear?.treadmill);
}
const athCondFocus = {
  treadmill: {
    high: "Alactic treadmill sprints plus a steady walk — about 30 minutes, and it never touches the anchor rotation.",
    mid: "A steady incline walk — about 25–30 minutes of Zone 2.",
    low: "An easy walk — about 20 minutes. Blood flow, not work."
  },
  bike: {
    high: "Alactic bike sprints plus a steady ride — about 30 minutes, and it never touches the anchor rotation.",
    mid: "A steady ride — about 25–30 minutes of Zone 2.",
    low: "An easy spin — about 20 minutes. Blood flow, not work."
  },
  rower: {
    high: "Alactic rowing sprints plus a steady row — about 30 minutes, and it never touches the anchor rotation.",
    mid: "A steady row — about 25–30 minutes of Zone 2.",
    low: "An easy row — about 20 minutes. Blood flow, not work."
  }
};

const athTierMinutes = {
  squat: { high: 57, mid: 44, low: 28 },
  hinge: { high: 56, mid: 43, low: 27 },
  press: { high: 58, mid: 44, low: 28 }
};
const athTierFocus = {
  high: "The full athletic day — a dynamic power block of throws and jumps leads into the Olympic opener and a heavy anchor, then accessories. Full rests; speed and positions stay honest.",
  mid: "The power block leads, then derivatives and straight sets — the Olympic work shrinks to hang positions and dumbbells, the anchor movement leads, and one accessory circuit keeps the density up.",
  low: "Technique and tissue — a gentle power primer of throws and balance work, drill work, bodyweight circuits and mobility. The day still counts: it advances the rotation and is never a failed day."
};
const athWarmups = {
  high: "5 min easy treadmill walk or marching in place, then the power block at full intent, and ramp the opener: 2–3 light positional sets before the working weight.",
  mid: "3–4 min easy walk or marching in place, the power block, one light set of the opener and the main lift, then a walk through the circuit stations.",
  low: "2–3 min of easy marching in place and gentle joint circles. The mobility flow at the end is the cooldown."
};

// ---- Session construction ----------------------------------------------------

function athCap(band, deload) { return athBandCaps[band] - (deload ? 1 : 0); }

// Experience scaling: accessories and finishers move; anchors, openers
// and main circuits do not. Novices take the low end (finishers
// optional on MID/LOW), experienced trainees take an extra set.
function athScale(exercise, role, band, experience) {
  if (role === "main" || role === "benchmark" || experience === "intermediate") return exercise;
  if (experience === "novice") {
    if (role === "accessory") return { ...exercise, sets: Math.min(exercise.sets, 2) };
    if (role === "finisher") return band === "high"
      ? { ...exercise, sets: Math.min(exercise.sets, 2) }
      : { ...exercise, sets: 1, detail: `Optional finisher — ${exercise.detail}` };
    return exercise;
  }
  if (role === "accessory") return { ...exercise, sets: Math.max(exercise.sets, 3) };
  if (role === "finisher" && band === "high") return { ...exercise, sets: exercise.sets + 1 };
  return exercise;
}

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
  const stamps = { rpePicker: !band, rpeBand: deployed, rpeBlock: block, rpeBlockWeek: blockWeek, rpeDeload: deload, pickerRange: "27–58" };

  if (dayIndex === 3) {
    const modality = athCondModality(settings);
    // Pain and full-body soreness gentle the conditioning day (see
    // athCondTier); the record's band — and its stamps — stay as deployed.
    const cond = athCondTier(deployed, record);
    return {
      ...base, ...stamps, rpeAnchor: "conditioning", rpeModality: modality,
      name: "Conditioning mini-day",
      warmup: "The first minutes are the warm-up — start easier than you think and build into it.",
      focus: athCondFocus[modality][cond.tier],
      duration: cond.tier === "high" ? 30 : cond.tier === "mid" ? 28 : 20,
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
  const withBenchmarks = weekIndex === 7 && band
    ? exercises.concat(athBenchmarks(anchor).map(entry => entry.ex))
    : exercises;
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
    for (const weekIndex of [0, 2, 4, 7]) {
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
  return !exercise.logKey && ["ath-squat", "ath-bench", "ath-deadlift"].includes(exercise.id) ? 45 : (exercise.perHand ? 2.5 : 5);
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

const athAnchorLiftIds = { squat: "ath-squat", hinge: "ath-deadlift", press: "ath-bench" };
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
    const isAnchorLift = !exercise.logKey && athAnchorLiftIds[record.anchor] === exercise.id;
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

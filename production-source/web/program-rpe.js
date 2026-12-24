// RPE template program (v4) — "Full-Body Tiers" (Architecture Build-Out B).
// v2 adds resistance bands to the equipment profile and swap chains, bike
// and rower versions of the conditioning mini-day behind a modality toggle,
// and an Apple Health hand-off (a settings opt-in plus a "Send to Apple
// Health" button that passes the finished workout to the trainee's
// "Log RPE Workout" Shortcut — a web app cannot write to HealthKit itself).
// v3 adds a pull-up bar to the equipment profile: ticked, it deploys the
// pull-up in the vertical-pull preset chains (behind cables, ahead of the
// band row) and unlocks pull-up / chin-up in the pull slots' Alternatives
// folds; unticked, every render is exactly v2.
// v4 adds the session average RPE: a read-only Avg RPE box beside the
// duration field (the live mean of every logged set's RPE, tap to expand
// the per-exercise breakdown), the average stamped onto the record at
// finish (avgRpe), an automatic Apple Health hand-off on Finish when the
// opt-in is on (the Send button stays as a fallback), and a fifth payload
// line carrying the average.
// v5 (Adaptive Readiness Foundation) replaces the single readiness tap
// with a pre-workout check-in: workday RPE, energy and soreness (three
// distinct measurements, never conflated) plus optional sleep hours and
// optional multi-select localized fatigue. A stated formula computes a
// 3-30 score and the band, with provisional extreme-input caps; fatigue
// eases only the affected movement-pattern slot, through a hierarchy
// that preserves the movement before substituting it, and pain skips
// the hierarchy entirely. The check-in, the computed score and band,
// every easing applied, and the why-line are stamped at deploy — the
// prediction stamps are never overwritten, and a check-in-driven easing
// is never evidence for the load seeds (see rpeRecommendLift).
// v7 (the first-client survey fixes) adds an optional fourth slot to LOW
// days — one more exercise after the circuit, before the mobility flow,
// drawn from the template's own pool to cover the pattern the day is
// missing (see rpeLowOptional) — and takes the HIGH-day rest trim Jason's
// own program got in his v28: anchor and second-lift rests 2 min -> 90
// sec, the superset pair rest 90 -> 60 sec. MID's 90-second main-lift
// rest and every 60-second circuit rest already sat inside that scheme
// and are unchanged, as are warm-ups, mobility and conditioning.
// v12 adds a second optional conditioning day (Day 5): a low-volume,
// low-impact circuit drawn from the template's own movement pool,
// deployed through the same check-in and gentled by the same
// conditioning tier rules as the mini-day (rpeCondTier — pain deploys
// the gentlest version, full-body soreness drops it a tier). The
// circuit itself is movements only; the day closes with one short
// conditioning finisher in the member's chosen modality — treadmill,
// rower, or bike, picked with the same toggle the mini-day uses (the
// no-bike rule is Jason's own FORGED program's, not this template's).
// It is optional in the strong sense — it never touches the anchor
// rotation, never counts toward the week, and skipping it blocks
// nothing. The lifting days and the mini-day are unchanged.
// The shared shell items (traffic-light set flow, next-set prefill,
// rest chips, the info "i" explainers) live in app.js.
//
// A reusable template, not a fixed plan: every session is full-body, built
// around one anchor lift that rotates squat -> press -> hinge per COMPLETED
// session (the calendar never advances the rotation). The session's first
// step is the pre-workout check-in (v5, below): its computed band deploys
// the tier — HIGH a straight-set barbell day (~57 min), MID a straight-set
// main lift plus a dumbbell/kettlebell circuit (~42 min), LOW a bodyweight
// circuit plus a mobility flow (~28 min). Per-set RPE caps are
// 8 / 7 / 6 by tier. Training runs in 4-week blocks (3 build weeks + a
// deload-leaning week 4: one fewer anchor set, caps one notch lower), and
// Day 4 is an optional conditioning mini-day tiered by the same band.
//
// Loads are driven by the design's per-set percentage table (see
// rpeAdjustment below): the final adjustment of a day seeds the next
// session's starting suggestion for that exercise at that tier, and HIGH-day
// anchor completions at or under cap step the load up. Equipment profile and
// experience level are template settings, kept on the device (localStorage),
// that resolve the preset swap chains and scale accessory volume.
const programMeta = { program: "rpe", version: "v14" };
const benchmarkExerciseId = null;
const healthExportEnabled = false;

// ---- Template settings (device-local) -------------------------------------

const rpeConditioningModalities = ["treadmill", "bike", "rower"];
const rpeDefaultSettings = () => ({
  experience: "intermediate",
  // Pre-ticked for a full basement gym (the worked example in the design
  // doc); the setup panel unticks whatever the trainee does not have.
  // Bands default off: they joined the profile in v2, so profiles saved by
  // v1 (which have no bands key) resolve to unticked, never silently on.
  // Pull-up bar likewise defaults off: it joined in v3, so profiles saved
  // by v1/v2 (no pullUp key) resolve to unticked.
  gear: { cables: true, dipBars: false, stabilityBall: false, medicineBall: true, kettlebells: true, treadmill: true, bands: false, pullUp: false },
  conditioningModality: "treadmill",
  appleHealth: false
});
function rpeSettingsKey() {
  let account = "rpe";
  try { if (typeof journalAccount !== "undefined" && journalAccount) account = journalAccount; } catch { /* journal.js not loaded (harness) */ }
  return `triphasic-rpe-settings:${account}`;
}
function rpeSettings() {
  const fallback = rpeDefaultSettings();
  try {
    if (typeof localStorage === "undefined") return fallback;
    const raw = localStorage.getItem(rpeSettingsKey());
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return {
      experience: ["novice", "intermediate", "experienced"].includes(parsed?.experience) ? parsed.experience : fallback.experience,
      gear: { ...fallback.gear, ...(parsed?.gear ?? {}) },
      conditioningModality: rpeConditioningModalities.includes(parsed?.conditioningModality) ? parsed.conditioningModality : fallback.conditioningModality,
      appleHealth: parsed?.appleHealth === true
    };
  } catch { return fallback; }
}
function rpeSaveSettings(settings) {
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(rpeSettingsKey(), JSON.stringify(settings));
  } catch { /* storage unavailable — settings stay at defaults */ }
}
const rpeCalibrationWindow = experience => ({ novice: 3, intermediate: 2, experienced: 1 })[experience] ?? 2;

// ---- Program skeleton ------------------------------------------------------

const rpeAnchorOrder = ["squat", "press", "hinge"];
const rpeAnchorTitles = { squat: "Squat", press: "Press", hinge: "Hinge" };
const rpeBandCaps = { high: 8, mid: 7, low: 6 };
const rpeBandLabels = { high: "HIGH", mid: "MID", low: "LOW" };

const weeks = Array.from({ length: 16 }, (_, index) => {
  const block = Math.floor(index / 4) + 1;
  const blockWeek = (index % 4) + 1;
  return {
    phase: `Block ${block} · ${blockWeek === 4 ? "Deload-leaning" : "Build"}`,
    focus: blockWeek === 4
      ? "Same tiers, one fewer anchor set and RPE caps a notch lower — absorb the block, then start the next one."
      : "Readiness picks the tier each day. HIGH completions move the loads; a LOW day still advances the rotation."
  };
});
const phases = [0, 1, 2, 3].flatMap(block => [
  { name: `Block ${block + 1} · Build`, style: "strength", start: block * 4, end: block * 4 + 3 },
  { name: `Block ${block + 1} · Deload-leaning`, style: "unloading", start: block * 4 + 3, end: block * 4 + 4 }
]);
const phaseGroups = [0, 1, 2, 3].map(block => [
  `Block ${block + 1} · Weeks ${block * 4 + 1}–${block * 4 + 4}`,
  phases.slice(block * 2, block * 2 + 2)
]);
const unloadWeek = -1;
const isPowerWeek = () => false;
const legacyUnload = () => false;
const progressLifts = [["rpe-squat", 0], ["rpe-bench", 1], ["rpe-deadlift", 2]];

const days = [
  { name: "Session 1", when: "Session 1", short: "Day 1", label: "Full-body" },
  { name: "Session 2", when: "Session 2", short: "Day 2", label: "Full-body" },
  { name: "Session 3", when: "Session 3", short: "Day 3", label: "Full-body" },
  { name: "Conditioning", when: "Any day", short: "Day 4", label: "Conditioning" },
  { name: "Conditioning circuit", when: "Any day", short: "Day 5", label: "Circuit" }
];

const startingLoads = {
  "rpe-squat": "Start light — a load you could squat for 8–10 clean reps (often 95–135 lb)",
  "rpe-bench": "Start light — a load you could press for 8–10 clean reps (often 95–135 lb)",
  "rpe-deadlift": "Start light — a load you could pull for 8 clean reps (often 135–185 lb)",
  "rpe-bb-press": "Start light — often 45–65 lb",
  "rpe-goblet-squat": "Start about 40 lb (one dumbbell or kettlebell at the chest)",
  "rpe-db-bench": "Start about 40 lb per hand",
  "rpe-db-press": "Start about 30 lb per hand",
  "rpe-db-rdl": "Start about 45 lb per hand",
  "rpe-db-deadlift": "Start about 50 lb per hand (or one kettlebell held with both hands)",
  "rpe-db-box-squat": "Start about 25 lb total, held at the chest",
  "rpe-db-row": "Start about 40 lb",
  "rpe-cs-row": "Start about 35 lb per hand",
  "rpe-split-squat": "Start about 20 lb per hand",
  "rpe-pulldown": "Start about 90 lb on the stack",
  "rpe-cable-row": "Start about 80 lb on the stack",
  "rpe-pull-through": "Start about 40 lb on the stack",
  "rpe-pallof": "Start about 20 lb on the stack",
  "rpe-band-pallof": "Start with a band you can hold steady for 10 reps a side",
  "rpe-band-pull-through": "Start with a band you can hinge against for 10 clean reps",
  "rpe-band-row": "Start with a band you can row for 10 reps without shrugging",
  "rpe-band-pull-apart": "Start with a band you can open 12 times with straight arms",
  "rpe-band-push-up": "Use a band you can press for 8 clean reps across your back",
  "rpe-db-pullover": "Start about 35 lb (one dumbbell)",
  "rpe-farmer": "Start about 50 lb per hand"
};

// ---- Exercise factories (same shape as the other program modules) ---------

function lift(id, name, sets, target, unit, detail, perSide = false, cap = null, extras = {}) {
  return { id, name, sets, target, unit, detail, perSide, weighted: true, perHand: false, cap, ...extras };
}
function item(id, name, sets, target, unit, detail, perSide = false, extras = {}) {
  return { id, name, sets, target, unit, detail, perSide, weighted: false, perHand: false, cap: null, ...extras };
}

// ---- Rotation / history helpers -------------------------------------------

function rpeJournalSessions() {
  try { return typeof state !== "undefined" && state?.sessions ? state.sessions : {}; }
  catch { return {}; }
}
function rpeSlotBefore(key, week, day) {
  const [w, d] = key.split("-").map(Number);
  return w < week || (w === week && d < day);
}
// The anchor advances once per completed lifting session, regardless of the
// calendar: count finished Day 1-3 sessions in earlier slots.
function rpeAnchorFor(week, day, sessions) {
  let completed = 0;
  for (const [key, record] of Object.entries(sessions ?? {})) {
    const [, d] = key.split("-").map(Number);
    if (d <= 2 && record?.finished && rpeSlotBefore(key, week, day)) completed += 1;
  }
  return rpeAnchorOrder[completed % 3];
}
function rpeExposuresBefore(week, day, sessions, exerciseId, exactKey = null) {
  let count = 0;
  for (const [key, record] of Object.entries(sessions ?? {})) {
    if (!record?.finished || !rpeSlotBefore(key, week, day)) continue;
    // With an exactKey (an Alternatives variation), count only sessions
    // where that variation itself was logged; without one, count the
    // slot's sessions (the primary plus any of its variations).
    if (exactKey) {
      if ((record.sets?.[exactKey] ?? []).some(Boolean)) count += 1;
      continue;
    }
    if (Object.keys(record.sets ?? {}).some(logKey => logKey === exerciseId || logKey.startsWith(exerciseId + ":"))) count += 1;
  }
  return count;
}

// ---- v5: pre-workout check-in, scoring caps, localized fatigue ------------
//
// The check-in replaces the single readiness tap. Three distinct
// measurements, recorded under three distinct names and never conflated:
// workday RPE (the job), the readiness inputs (energy, soreness, sleep),
// and exercise RPE (per set, unchanged elsewhere). The score is a stated
// starting rule, not validated science: each input contributes 1-10, so
// the range is a true 3-30. Thresholds and caps are named provisional
// constants, tuned later only from stamped evidence, with approval.

// Provisional extreme-input caps: one terrible input must not hide
// behind two good ones (energy 1 on a desk day with no soreness would
// otherwise score 21 -> HIGH). A fired cap pulls HIGH down to MID —
// never up, never past MID — and the why-line names it.
const rpeCheckinCaps = { energyLow: 2, sorenessHigh: 9, workdayExtreme: 10 };
const rpeCheckinBands = { highAt: 21, midAt: 13 };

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
  let band = score >= rpeCheckinBands.highAt ? "high" : score >= rpeCheckinBands.midAt ? "mid" : "low";
  // Novice honesty guard: an exact boundary score deploys the lower band.
  if (experience === "novice" && (score === rpeCheckinBands.highAt || score === rpeCheckinBands.midAt)) {
    band = band === "high" ? "mid" : "low";
  }
  const capsFired = [];
  if (band === "high") {
    if (Number(checkin.energy) <= rpeCheckinCaps.energyLow) capsFired.push(`energy ${checkin.energy}`);
    if (Number(checkin.soreness) >= rpeCheckinCaps.sorenessHigh) capsFired.push(`soreness ${checkin.soreness}`);
    if (Number(checkin.workdayRpe) === rpeCheckinCaps.workdayExtreme) capsFired.push(`workday ${checkin.workdayRpe}`);
    if (capsFired.length) band = "mid";
  }
  return { score, band, capsFired };
}

// Localized fatigue: nine areas, each mapped to the movement-pattern
// slot(s) it can ease. Full body maps to no slot — the band already
// carries it (its only v5.0 reach is the conditioning rule below).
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
// Which movement-pattern slot each deployable exercise belongs to. An
// exercise with the finisher role also sits in the finisher slot (the
// farmer carry closes HIGH days), which is what Calves reaches.
const rpeExerciseSlots = {
  "rpe-squat": "squat", "rpe-goblet-squat": "squat", "rpe-db-box-squat": "squat",
  "rpe-bw-box-squat": "squat", "rpe-split-squat": "squat",
  "rpe-deadlift": "hinge", "rpe-db-deadlift": "hinge", "rpe-db-rdl": "hinge",
  "rpe-pull-through": "hinge", "rpe-band-pull-through": "hinge", "rpe-glute-bridge": "hinge",
  "rpe-bench": "press", "rpe-bb-press": "press", "rpe-db-bench": "press",
  "rpe-db-press": "press", "rpe-push-up": "press", "rpe-band-push-up": "press",
  "rpe-incline-push-up": "press",
  "rpe-db-row": "pull", "rpe-cs-row": "pull", "rpe-cable-row": "pull",
  "rpe-band-row": "pull", "rpe-pulldown": "pull", "rpe-pull-up": "pull",
  "rpe-inverted-row": "pull", "rpe-db-pullover": "pull", "rpe-band-pull-apart": "pull",
  "rpe-farmer": "carry",
  "rpe-pallof": "finisher", "rpe-band-pallof": "finisher", "rpe-dead-bug": "finisher"
};
function rpeEntrySlots(exercise, role) {
  const slots = [];
  const slot = rpeExerciseSlots[exercise?.id];
  if (slot) slots.push(slot);
  if (role === "finisher" && !slots.includes("finisher")) slots.push("finisher");
  return slots;
}

// The slot's gentlest existing alternative: the last bodyweight option
// in the slot's Alternatives list (the lists are authored with the
// bodyweight fallback last), gear-gated options only while their tick
// is on. Null when the slot has no bodyweight alternative to offer.
function rpeGentlestAlternative(exercise) {
  if (typeof swapChoices !== "function") return null;
  const activeKey = exercise?.logKey ?? exercise?.id;
  const visible = swapChoices(exercise).filter(option =>
    typeof swapOptionVisible !== "function" || swapOptionVisible(option, activeKey));
  const bodyweight = visible.filter(option => option.weighted === false);
  return bodyweight.length ? bodyweight[bodyweight.length - 1] : null;
}

// Apply one slot action to one exercise. Returns the eased exercise, the
// SAME object when the step changes nothing (the floor rule), or null
// when the movement is removed. The hierarchy, for ordinary fatigue:
// step 1 trims the slot cap by 1 (never below 6), step 2 trims the cap
// and one set (floors: anchor 2 sets, everything else 1), step 3
// substitutes the gentlest alternative. Step 4 removes — pain only, or
// pain with no alternative to swap to. Pain substitutions carry the
// stop-and-reassess note on the exercise itself.
function rpeApplySlotAction(exercise, action, isAnchor) {
  const step = Number(action?.step);
  if (step === 4) return null;
  if (step === 3) {
    const gentlest = rpeGentlestAlternative(exercise);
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
// Apply the record's stamped adaptations to one built exercise (the
// first stamped action whose slot the exercise sits in — one easing per
// exercise, however many slots it touches).
function rpeApplyAdaptations(exercise, role, isAnchor, record) {
  const actions = Array.isArray(record?.adaptations) ? record.adaptations : [];
  if (!actions.length) return exercise;
  const slots = rpeEntrySlots(exercise, role);
  const action = actions.find(item => item && slots.includes(item.slot));
  if (!action) return exercise;
  return rpeApplySlotAction(exercise, action, isAnchor);
}

// Plan the easings for a deployed session: which slots the check-in's
// fatigue flags ease, at which hierarchy step, and the why-line notes
// (including the floor rule's "already at its lightest — kept"). Pure:
// it applies each candidate action to the built entries to learn
// whether it changes anything, and an exercise already eased through
// one slot is never eased again through another.
function rpePlanAdaptations(band, checkin, entries) {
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
  const firstIndex = slot => entries.findIndex(entry => rpeEntrySlots(entry.ex, entry.role).includes(slot));
  const slots = [...new Set([...soreBySlot.keys(), ...painBySlot.keys()])]
    .sort((a, b) => firstIndex(a) - firstIndex(b) || a.localeCompare(b));
  for (const slot of slots) {
    const candidates = entries
      .map((entry, index) => ({ entry, index }))
      .filter(({ entry, index }) => !claimed.has(index) && rpeEntrySlots(entry.ex, entry.role).includes(slot));
    if (!candidates.length) continue;
    const painAreas = painBySlot.get(slot) ?? [];
    if (painAreas.length) {
      // Pain skips the hierarchy: swap the movement out to the gentlest
      // alternative, or remove it when there is none.
      const step = candidates.some(({ entry }) => rpeGentlestAlternative(entry.ex)) ? 3 : 4;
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
      // LOW has no load left to trim and the cap is already 6, so the
      // hierarchy goes straight to substitution — or the floor rule.
      if (candidates.some(({ entry }) => rpeGentlestAlternative(entry.ex))) {
        adaptations.push({ slot, step: 3, kind: "sore", reason });
        notes.push(`${slot} slot swapped gentler for ${soreAreas[0].label.toLowerCase()}`);
        for (const { entry, index } of candidates) {
          if (rpeApplySlotAction(entry.ex, { slot, step: 3, kind: "sore" }, entry.anchorEntry) !== entry.ex) claimed.add(index);
        }
      } else {
        notes.push(`${slot} already at its lightest — kept`);
      }
      continue;
    }
    const step = soreAreas.length >= 2 ? 2 : 1;
    const action = { slot, step, kind: "sore", reason };
    const changed = candidates.filter(({ entry }) =>
      rpeApplySlotAction(entry.ex, action, entry.anchorEntry) !== entry.ex);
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

function rpeWhyLine(checkin, band, notes) {
  if (!checkin || !band) return "";
  const base = `Workday ${checkin.workdayRpe} · Energy ${checkin.energy} · Soreness ${checkin.soreness} → ${rpeBandLabels[band] ?? String(band).toUpperCase()}`;
  return notes.length ? `${base} — ${notes.join(" · ")}` : base;
}

// The conditioning day's effective tier (v5): any pain flag deploys the
// gentlest version with the stop-and-reassess note, whatever the band
// says; full-body soreness deploys one tier gentler. Individual sore
// areas do not reach conditioning in v5.0.
function rpeCondTier(deployed, record) {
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
    if (dayIndex >= 3) {
      const fatigue = Array.isArray(checkin.fatigue) ? checkin.fatigue : [];
      if (fatigue.some(flag => flag?.kind === "pain")) {
        notes.push("pain flagged — gentlest conditioning today, stop and reassess");
      } else if (fatigue.some(flag => flag?.area === "fullbody" && flag?.kind === "sore") && band !== "low") {
        notes.push("full-body soreness — conditioning one tier gentler");
      }
    } else {
      const plan = rpePlanAdaptations(band, checkin, rpeSessionBuild(weekIndex, dayIndex, record).entries);
      adaptations = plan.adaptations;
      notes.push(...plan.notes);
    }
  }
  return { adaptations, whyLine: rpeWhyLine(checkin, band, notes), score: result.score, capsFired: result.capsFired };
}

// Seed protection (v5): recommendations judge a finished day by its
// UN-eased deployment. A check-in-driven easing — a trimmed cap, a
// dropped set, a swapped-out movement — is never evidence about the
// base lift, so the historical lookup runs on a copy of the record
// with the adaptations stripped. Only logged performance moves seeds.
function rpeUnadapted(record) {
  if (!record || !Array.isArray(record.adaptations) || !record.adaptations.length) return record;
  const copy = { ...record };
  delete copy.adaptations;
  return copy;
}

// ---- Session construction ---------------------------------------------------

function rpeCap(band, deload) { return rpeBandCaps[band] - (deload ? 1 : 0); }

// Preset swap chain resolution: the first option whose equipment need the
// profile meets wins (primary kit needs nothing).
function rpePick(settings, options) {
  for (const option of options) {
    if (!option.needs || settings.gear[option.needs]) return option.make();
  }
  return options[options.length - 1].make();
}
// Experience scaling: accessories and finishers move; anchors and main
// circuits do not. Novices take the low end (finishers optional on MID/LOW),
// experienced trainees take an extra set.
function rpeScale(exercise, role, band, experience) {
  if (role === "main" || experience === "intermediate") return exercise;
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

function rpeHighSession(anchor, ctx) {
  const { cap, deload, settings } = ctx;
  // v2: the anchor works 5 sets (4 on the deload week). The extra set is
  // paid for by the finisher (one set lighter on every anchor day) and a
  // shorter anchor rest (2 min), keeping HIGH days inside the 60-minute
  // budget — the main lift and the second barbell lift never lose sets.
  const anchorSets = deload ? 4 : 5;
  const pair = "Superset — alternate the two lifts, one set each. Rest 60 sec after each pair.";
  if (anchor === "squat") return [
    { ex: lift("rpe-squat", "Back squat", anchorSets, 5, "reps", "The anchor — straight sets, full rest, the day's main work. Rest 90 sec between sets.", false, cap), role: "main" },
    { ex: lift("rpe-bench", "Barbell bench press", 3, 6, "reps", "Second lift, still barbell. Rest 90 sec between sets.", false, cap), role: "main" },
    { ex: lift("rpe-db-rdl", "Dumbbell Romanian deadlift", 3, 8, "reps", pair, false, cap, { perHand: true, group: "A" }), role: "accessory" },
    { ex: lift("rpe-db-row", "One-arm dumbbell row", 3, 8, "reps", pair, true, cap, { group: "A" }), role: "accessory" },
    { ex: lift("rpe-farmer", "Farmer carry", 1, 50, "ft", "Finisher — one heavy trip, tall posture, full grip.", false, cap, { perHand: true }), role: "finisher" }
  ];
  if (anchor === "press") return [
    { ex: lift("rpe-bench", "Barbell bench press", anchorSets, 5, "reps", "The anchor — straight sets, full rest, the day's main work. Rest 90 sec between sets.", false, cap), role: "main" },
    { ex: lift("rpe-squat", "Back squat", 3, 6, "reps", "Second lift, still barbell. Rest 90 sec between sets.", false, cap), role: "main" },
    { ex: rpePick(settings, [
        { needs: "cables", make: () => lift("rpe-pulldown", "Cable lat pulldown", 3, 10, "reps", pair, false, cap, { group: "A" }) },
        { needs: "pullUp", make: () => item("rpe-pull-up", "Pull-up", 3, 8, "reps", `${pair} Full hang to chin over the bar. Submax — stop 2 reps shy of failure and log the reps you did.`, false, { group: "A" }) },
        { needs: "bands", make: () => lift("rpe-band-row", "Band row", 3, 10, "reps", `${pair} Anchor the band at chest height and row to the ribs.`, false, cap, { group: "A" }) },
        { make: () => lift("rpe-db-pullover", "Dumbbell pullover", 3, 10, "reps", pair, false, cap, { group: "A" }) }
      ]), role: "accessory" },
    { ex: lift("rpe-db-rdl", "Dumbbell Romanian deadlift", 3, 8, "reps", pair, false, cap, { perHand: true, group: "A" }), role: "accessory" },
    { ex: rpePick(settings, [
        { needs: "cables", make: () => lift("rpe-pallof", "Pallof press", 1, 10, "reps", "Finisher — one hard set, brace hard, ribs down, no rotation.", true, cap) },
        { needs: "bands", make: () => lift("rpe-band-pallof", "Band Pallof press", 1, 10, "reps", "Finisher — anchor the band at chest height; one hard set, brace hard, ribs down, no rotation.", true, cap) },
        { make: () => item("rpe-dead-bug", "Dead bug", 1, 10, "reps", "Finisher — one set, low back stays glued down; exhale as the limbs extend.", true) }
      ]), role: "finisher" }
  ];
  return [
    { ex: lift("rpe-deadlift", "Deadlift", anchorSets, 4, "reps", "The anchor — 4–5 reps per set, straight sets, full rest. Rest 90 sec between sets.", false, cap), role: "main" },
    { ex: lift("rpe-bb-press", "Barbell overhead press", 3, 6, "reps", "Second lift, still barbell. Rest 90 sec between sets.", false, cap), role: "main" },
    { ex: lift("rpe-split-squat", "Dumbbell split squat", 3, 8, "reps", pair, true, cap, { perHand: true, group: "A" }), role: "accessory" },
    { ex: lift("rpe-cs-row", "Chest-supported dumbbell row", 3, 8, "reps", `${pair} Aim for 8–10 reps.`, false, cap, { perHand: true, group: "A" }), role: "accessory" },
    { ex: lift("rpe-farmer", "Farmer carry", 2, 50, "ft", "Finisher — heavy carries, tall posture, full grip. Rest 60 sec between trips.", false, cap, { perHand: true }), role: "finisher" }
  ];
}

// v2 MID structure: the day's anchor movement leads as STRAIGHT SETS
// (4 sets, 3 on the deload week) at MID loads under the RPE 7 cap — the
// % adjustment engine and calibration steer it exactly like a HIGH main
// lift — followed by ONE accessory circuit (2 rounds; the block-week-3
// density lever adds a 3rd round instead of touching the main lift).
function rpeMidSession(anchor, ctx) {
  const { cap, deload, settings, densityBoost } = ctx;
  const mainSets = deload ? 3 : 4;
  const rounds = densityBoost ? 3 : 2;
  const mainText = "Main lift — straight sets, the day's anchor movement at MID loads. Rest 90 sec between sets.";
  const circuitText = names => `Accessory circuit — ${names}, one set each in rotation. Rest 60 sec between rounds — about 20 sec to the next station.`;
  // The press circuit gains a band pull-apart station when the profile
  // has bands and the trainee is experienced — posture work that fits
  // the press day without touching the circuit's sets or timing.
  const pressNames = settings.gear.bands && settings.experience === "experienced"
    ? "goblet squat → row → dumbbell overhead press → farmer carry → band pull-apart"
    : "goblet squat → row → dumbbell overhead press → farmer carry";
  const hingeNames = "dumbbell overhead press → pull → glute bridge → Pallof press";
  if (anchor === "squat") return [
    { ex: lift("rpe-goblet-squat", "Goblet squat", mainSets, 8, "reps", mainText, false, cap), role: "main" },
    { ex: lift("rpe-db-bench", "Dumbbell bench press", rounds, 8, "reps", circuitText("dumbbell bench → dumbbell RDL → one-arm row → dead bug"), false, cap, { perHand: true, group: "A" }), role: "accessory" },
    { ex: lift("rpe-db-rdl", "Dumbbell Romanian deadlift", rounds, 8, "reps", circuitText("dumbbell bench → dumbbell RDL → one-arm row → dead bug"), false, cap, { perHand: true, group: "A" }), role: "accessory" },
    { ex: lift("rpe-db-row", "One-arm dumbbell row", rounds, 8, "reps", circuitText("dumbbell bench → dumbbell RDL → one-arm row → dead bug"), true, cap, { group: "A" }), role: "accessory" },
    { ex: item("rpe-dead-bug", "Dead bug", rounds, 8, "reps", circuitText("dumbbell bench → dumbbell RDL → one-arm row → dead bug"), true, { group: "A" }), role: "accessory" }
  ];
  if (anchor === "press") return [
    { ex: lift("rpe-db-bench", "Dumbbell bench press", mainSets, 8, "reps", mainText, false, cap, { perHand: true }), role: "main" },
    { ex: lift("rpe-goblet-squat", "Goblet squat", rounds, 8, "reps", circuitText(pressNames), false, cap, { group: "A" }), role: "accessory" },
    { ex: rpePick(settings, [
        { needs: "cables", make: () => lift("rpe-cable-row", "Seated cable row", rounds, 10, "reps", circuitText(pressNames), false, cap, { group: "A" }) },
        { needs: "bands", make: () => lift("rpe-band-row", "Band row", rounds, 10, "reps", `${circuitText(pressNames)} Anchor the band at chest height and row to the ribs.`, false, cap, { group: "A" }) },
        { make: () => lift("rpe-db-row", "One-arm dumbbell row", rounds, 8, "reps", circuitText(pressNames), true, cap, { group: "A" }) }
      ]), role: "accessory" },
    { ex: lift("rpe-db-press", "Dumbbell overhead press", rounds, 8, "reps", circuitText(pressNames), false, cap, { perHand: true, group: "A" }), role: "accessory" },
    { ex: lift("rpe-farmer", "Farmer carry", rounds, 40, "ft", circuitText(pressNames), false, cap, { perHand: true, group: "A" }), role: "accessory" },
    ...(settings.gear.bands && settings.experience === "experienced"
      ? [{ ex: item("rpe-band-pull-apart", "Band pull-apart", rounds, 12, "reps", circuitText(pressNames), false, { group: "A" }), role: "accessory" }] : [])
  ];
  return [
    { ex: settings.gear.kettlebells
        ? lift("rpe-db-deadlift", "Kettlebell deadlift", mainSets, 8, "reps", mainText, false, cap)
        : lift("rpe-db-deadlift", "Dumbbell deadlift", mainSets, 8, "reps", mainText, false, cap, { perHand: true }), role: "main" },
    { ex: lift("rpe-db-press", "Dumbbell overhead press", rounds, 8, "reps", circuitText(hingeNames), false, cap, { perHand: true, group: "A" }), role: "accessory" },
    { ex: rpePick(settings, [
        { needs: "cables", make: () => lift("rpe-pulldown", "Cable lat pulldown", rounds, 10, "reps", circuitText(hingeNames), false, cap, { group: "A" }) },
        { needs: "pullUp", make: () => item("rpe-pull-up", "Pull-up", rounds, 8, "reps", `${circuitText(hingeNames)} Full hang to chin over the bar. Submax — stop 2 reps shy of failure and log the reps you did.`, false, { group: "A" }) },
        { needs: "bands", make: () => lift("rpe-band-row", "Band row", rounds, 10, "reps", `${circuitText(hingeNames)} Anchor the band at chest height and row to the ribs.`, false, cap, { group: "A" }) },
        { make: () => item("rpe-inverted-row", "Inverted row", rounds, 8, "reps", circuitText(hingeNames), false, { group: "A" }) }
      ]), role: "accessory" },
    { ex: item("rpe-glute-bridge", "Glute bridge", rounds, 10, "reps", circuitText(hingeNames), false, { group: "A" }), role: "accessory" },
    { ex: rpePick(settings, [
        { needs: "cables", make: () => lift("rpe-pallof", "Pallof press", rounds, 8, "reps", circuitText(hingeNames), true, cap, { group: "A" }) },
        { needs: "bands", make: () => lift("rpe-band-pallof", "Band Pallof press", rounds, 8, "reps", circuitText("dumbbell overhead press → pull → glute bridge → band Pallof press"), true, cap, { group: "A" }) },
        { make: () => item("rpe-dead-bug", "Dead bug", rounds, 8, "reps", circuitText("dumbbell overhead press → pull → glute bridge → dead bug"), true, { group: "A" }) }
      ]), role: "accessory" }
  ];
}

const rpeMobilityDetail = "One easy pass, about a minute each: 90/90 hip switches → half-kneeling hip-flexor stretch → open books → wall slides → ankle rocks → easy squat hold. Breathe slowly; nothing passes RPE 4.";

// The optional LOW-day slot (v7, the cousin's survey: LOW days felt too
// light). After the bodyweight circuit's three exercises and before the
// mobility flow the day offers ONE more slot, drawn from the template's
// existing pool to cover the pattern the day is missing — a pull on
// squat day, a hinge on press day, a squat pattern on hinge day — each
// with its own Alternatives and a bodyweight fallback, like every other
// slot. It is optional in the strong sense: it carries the `optional`
// flag the shell labels, skipping it changes nothing (the day finishes,
// counts and advances the rotation exactly as before, and no progression
// evidence reads it), and logging it journals like any other slot.
function rpeLowOptional(anchor) {
  const detail = "Optional — add this only if you have more in the tank: two easy sets after the circuit, before the mobility flow. Skipping it changes nothing — the day counts in full either way.";
  if (anchor === "squat") return { ex: item("rpe-inverted-row", "Inverted row", 2, 8, "reps", detail, false, { group: "A", optional: true }), role: "accessory" };
  if (anchor === "press") return { ex: item("rpe-glute-bridge", "Glute bridge", 2, 10, "reps", detail, false, { group: "A", optional: true }), role: "accessory" };
  return { ex: item("rpe-bw-box-squat", "Bodyweight box squat", 2, 8, "reps", detail, false, { group: "A", optional: true }), role: "accessory" };
}
function rpeLowSession(anchor, ctx) {
  const { cap, settings } = ctx;
  const circuit = names => `Bodyweight circuit — ${names}, one set each in rotation. Rest 60 sec between rounds — about 20 sec to the next station.`;
  const mobility = { ex: item("rpe-mobility", "Mobility flow", 1, 6, "min", rpeMobilityDetail), role: "main" };
  if (anchor === "squat") return [
    { ex: lift("rpe-db-box-squat", "Dumbbell box squat", 3, 8, "reps", circuit("dumbbell box squat → push-up → glute bridge"), false, cap, { group: "A" }), role: "main" },
    { ex: item("rpe-push-up", "Push-up", 3, 12, "reps", `${circuit("dumbbell box squat → push-up → glute bridge")} Submax — stop 3–4 reps shy of failure and log the reps you did.`, false, { group: "A" }), role: "main" },
    { ex: item("rpe-glute-bridge", "Glute bridge", 3, 10, "reps", circuit("dumbbell box squat → push-up → glute bridge"), false, { group: "A" }), role: "main" },
    rpeLowOptional(anchor),
    mobility
  ];
  if (anchor === "press") return [
    { ex: settings.gear.bands && settings.experience === "experienced"
        ? item("rpe-band-push-up", "Band-resisted push-up", 3, 10, "reps", `${circuit("band-resisted push-up → bodyweight box squat → inverted row")} Band across the upper back, ends under the palms. Submax — stop 3–4 reps shy of failure and log the reps you did.`, false, { group: "A" })
        : item("rpe-push-up", "Push-up", 3, 12, "reps", `${circuit("push-up → bodyweight box squat → inverted row")} Submax — stop 3–4 reps shy of failure and log the reps you did.`, false, { group: "A" }), role: "main" },
    { ex: item("rpe-bw-box-squat", "Bodyweight box squat", 3, 8, "reps", circuit("push-up → bodyweight box squat → inverted row"), false, { group: "A" }), role: "main" },
    { ex: item("rpe-inverted-row", "Inverted row", 3, 8, "reps", circuit("push-up → bodyweight box squat → inverted row"), false, { group: "A" }), role: "main" },
    rpeLowOptional(anchor),
    mobility
  ];
  return [
    { ex: rpePick(settings, [
        { needs: "cables", make: () => lift("rpe-pull-through", "Cable pull-through", 3, 10, "reps", circuit("cable pull-through → incline push-up → dead bug"), false, cap, { group: "A" }) },
        { needs: "bands", make: () => lift("rpe-band-pull-through", "Band pull-through", 3, 10, "reps", `${circuit("band pull-through → incline push-up → dead bug")} Anchor the band low behind you and hinge against it.`, false, cap, { group: "A" }) },
        { make: () => lift("rpe-db-deadlift", "Dumbbell deadlift", 3, 8, "reps", `${circuit("dumbbell deadlift → incline push-up → dead bug")} Keep it light — this is the no-cables stand-in for the pull-through.`, false, cap, { perHand: true, group: "A" }) }
      ]), role: "main" },
    { ex: item("rpe-incline-push-up", "Incline push-up", 3, 12, "reps", `${circuit("hinge → incline push-up → dead bug")} Hands on a bench or counter. Submax — stop 3–4 reps shy of failure and log the reps you did.`, false, { group: "A" }), role: "main" },
    { ex: item("rpe-dead-bug", "Dead bug", 3, 6, "reps", circuit("hinge → incline push-up → dead bug"), true, { group: "A" }), role: "main" },
    rpeLowOptional(anchor),
    mobility
  ];
}

// Conditioning modalities (v2): the mini-day exists in three correlated
// versions — treadmill, stationary bike, rower — behind one toggle. The
// correlation is exact: same band structure, same minutes, same intent.
// The HIGH day is always 6 × 15-second alactic efforts on an 85-second
// easy interval plus a 15-minute steady piece; MID is the 28-minute steady
// piece; LOW is the 20-minute easy piece. Only the machine changes: the
// treadmill's 12–15% grade becomes a hard gear on the bike and hard
// strokes on the rower, with the same safety shape (start from a straddle
// / a dead stop, efforts crisp, never all-out).
function rpeCondModality(settings) {
  return rpeConditioningModalities.includes(settings?.conditioningModality) ? settings.conditioningModality : "treadmill";
}
function rpeTreadmillSession(band, onMachine) {
  if (band === "high") return [
    item("rpe-cond-sprints", onMachine ? "Alactic treadmill sprints" : "Alactic hill sprints", 1, 10, "min",
      onMachine
        ? "Warm up inside the first minutes, then 6 × 15 seconds fast at 12–15% grade with 85 seconds easy between — start each effort straddling the belt, step on once it's moving, and step off to the rails rather than riding it down. Crisp and powerful, never all-out. Log total minutes."
        : "Warm up inside the first minutes, then 6 × 15 seconds fast up a gentle hill with an easy walk back down between — crisp and powerful, never all-out. Log total minutes."),
    item("rpe-cond-walk", onMachine ? "Steady incline walk" : "Steady brisk walk", 1, 15, "min",
      onMachine ? "3–4 mph at 8–12% grade, conversational throughout." : "Brisk and conversational throughout; use hills if you have them.")
  ];
  if (band === "mid") return [
    item("rpe-cond-walk", onMachine ? "Steady incline walk" : "Steady brisk walk", 1, 28, "min",
      onMachine ? "3–4 mph at 6–10% grade, conversational throughout — you should be able to speak in full sentences." : "Brisk and conversational throughout — you should be able to speak in full sentences.")
  ];
  return [
    item("rpe-cond-walk", onMachine ? "Light treadmill walk" : "Light walk", 1, 20, "min",
      onMachine ? "Flat to 3% grade, fully conversational. Today is about blood flow, not work." : "Easy and fully conversational. Today is about blood flow, not work.")
  ];
}
function rpeBikeSession(band) {
  if (band === "high") return [
    item("rpe-cond-bike-sprints", "Alactic bike sprints", 1, 10, "min",
      "Warm up inside the first minutes, then 6 × 15 seconds hard in a big gear with 85 seconds easy spinning between — the bike's version of the treadmill's 12–15% grade. Start each effort from a near-stop, stay seated, and spin the gear down instead of braking hard. Crisp and powerful, never all-out. Log total minutes."),
    item("rpe-cond-bike", "Steady bike", 1, 15, "min",
      "A steady gear at a conversational pace throughout — you should be able to speak in full sentences.")
  ];
  if (band === "mid") return [
    item("rpe-cond-bike", "Steady bike", 1, 28, "min",
      "A steady gear at a conversational pace throughout — you should be able to speak in full sentences.")
  ];
  return [
    item("rpe-cond-bike", "Easy spin", 1, 20, "min",
      "The lightest gear, no pressure — just turn the pedals over. Today is about blood flow, not work.")
  ];
}
function rpeRowerSession(band) {
  if (band === "high") return [
    item("rpe-cond-row-sprints", "Alactic rowing sprints", 1, 10, "min",
      "Warm up inside the first minutes, then 6 × 15 seconds of hard strokes with 85 seconds easy rowing between — the rower's version of the treadmill's 12–15% grade. Start each effort from a dead stop, drive with the legs, and let the recovery stay slow. Crisp and powerful, never all-out. Log total minutes."),
    item("rpe-cond-row", "Steady row", 1, 15, "min",
      "Smooth strokes at a conversational pace throughout — you should be able to speak in full sentences.")
  ];
  if (band === "mid") return [
    item("rpe-cond-row", "Steady row", 1, 28, "min",
      "Smooth strokes at a conversational pace throughout — you should be able to speak in full sentences.")
  ];
  return [
    item("rpe-cond-row", "Easy row", 1, 20, "min",
      "Gentle strokes, fully conversational. Today is about blood flow, not work.")
  ];
}
function rpeConditioningSession(band, settings) {
  const modality = rpeCondModality(settings);
  if (modality === "bike") return rpeBikeSession(band);
  if (modality === "rower") return rpeRowerSession(band);
  // Treadmill is the default; without one in the profile the same tiers
  // become an outdoor walk (the design's Template D fallback).
  return rpeTreadmillSession(band, !!settings?.gear?.treadmill);
}
const rpeCondFocus = {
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
// The second conditioning day (v12): a low-volume, low-impact circuit
// built from the template's own movement pool — the same stations the
// MID and LOW circuits already use — at clearly less volume than the
// mini-day's 20–30 minutes of machine work. The tier comes from
// rpeCondTier, exactly as the mini-day's does: HIGH takes three rounds
// with the full push-up, MID two rounds a step gentler, LOW two rounds
// of the bodyweight versions. No jumping or plyometrics at any tier.
// The row station resolves through the equipment profile exactly like
// the lifting circuits (cables, then bands, then the bodyweight row),
// and every station carries its usual Alternatives in the shell.
const rpeCircuitFocus = {
  high: "A low-volume circuit — three easy rounds of the template's own stations plus a short conditioning finisher, about 25 minutes. Optional, and it never touches the anchor rotation.",
  mid: "A low-volume circuit — two easy rounds of the template's own stations plus a short conditioning finisher, about 20 minutes. Optional, and it never touches the anchor rotation.",
  low: "The gentlest circuit — two bodyweight rounds plus an easy conditioning finisher, about 15–18 minutes. Optional, and it never touches the anchor rotation."
};
const rpeCircuitFinisherFocus = {
  treadmill: { high: "The finisher is a short set of treadmill sprints.", mid: "The finisher is a steady incline walk.", low: "The finisher is a light treadmill walk." },
  bike: { high: "The finisher is a short set of bike sprints.", mid: "The finisher is a steady ride.", low: "The finisher is an easy spin." },
  rower: { high: "The finisher is a short set of rowing sprints.", mid: "The finisher is a steady row.", low: "The finisher is an easy row." }
};
function rpeCircuitFinisher(tier, modality) {
  // The circuit day's conditioning piece: one short finisher in the
  // member's chosen modality, tier-scaled exactly like the mini-day's
  // pieces and clearly smaller — HIGH gets four alactic efforts
  // (the mini-day runs six plus a steady piece), MID a steady piece,
  // LOW an easy one. The ids are the mini-day's own conditioning ids,
  // so the journal, the catalog, and history treat the finisher
  // exactly like the mini-day's work; the circuit stations above are
  // identical whichever modality is chosen.
  if (modality === "bike") {
    if (tier === "high") return item("rpe-cond-bike-sprints", "Alactic bike sprints", 1, 8, "min", "Finisher: 4 × 15s hard / 85s easy spin, then spin it out. Log total minutes.", false, { group: "A" });
    if (tier === "mid") return item("rpe-cond-bike", "Steady bike", 1, 12, "min", "Finisher: conversational pace, steady resistance. Log total minutes.", false, { group: "A" });
    return item("rpe-cond-bike", "Easy spin", 1, 10, "min", "Finisher: very light resistance, relaxed pace. Log total minutes.", false, { group: "A" });
  }
  if (modality === "rower") {
    if (tier === "high") return item("rpe-cond-row-sprints", "Alactic rowing sprints", 1, 8, "min", "Finisher: 4 × 15s hard / 85s easy rowing, then row it out. Log total minutes.", false, { group: "A" });
    if (tier === "mid") return item("rpe-cond-row", "Steady row", 1, 12, "min", "Finisher: conversational pace, smooth strokes. Log total minutes.", false, { group: "A" });
    return item("rpe-cond-row", "Easy row", 1, 10, "min", "Finisher: very easy pace, smooth strokes. Log total minutes.", false, { group: "A" });
  }
  if (tier === "high") return item("rpe-cond-sprints", "Alactic treadmill sprints", 1, 8, "min", "Finisher: 4 × 15s fast / 85s easy on a 12–15% grade, then walk it out. Log total minutes.", false, { group: "A" });
  if (tier === "mid") return item("rpe-cond-walk", "Steady incline walk", 1, 12, "min", "Finisher: 12–15% grade at a conversational pace. Log total minutes.", false, { group: "A" });
  return item("rpe-cond-walk", "Light treadmill walk", 1, 10, "min", "Finisher: flat or a gentle grade, easy pace. Log total minutes.", false, { group: "A" });
}
function rpeCircuitSession(tier, settings) {
  const cap = rpeBandCaps[tier];
  const rounds = tier === "high" ? 3 : 2;
  const squat = tier === "low"
    ? item("rpe-bw-box-squat", "Bodyweight box squat", rounds, 8, "reps", "", false, { group: "A" })
    : lift("rpe-goblet-squat", "Goblet squat", rounds, tier === "high" ? 10 : 8, "reps", "", false, cap, { group: "A" });
  const push = tier === "high"
    ? item("rpe-push-up", "Push-up", rounds, 10, "reps", "", false, { group: "A" })
    : item("rpe-incline-push-up", "Incline push-up", rounds, 10, "reps", "", false, { group: "A" });
  const row = rpePick(settings, [
    { needs: "cables", make: () => lift("rpe-cable-row", "Seated cable row", rounds, 10, "reps", "", false, cap, { group: "A" }) },
    { needs: "bands", make: () => lift("rpe-band-row", "Band row", rounds, 10, "reps", "", false, cap, { group: "A" }) },
    { make: () => item("rpe-inverted-row", "Inverted row", rounds, 8, "reps", "", false, { group: "A" }) }
  ]);
  const bridge = item("rpe-glute-bridge", "Glute bridge", rounds, 12, "reps", "", false, { group: "A" });
  const stations = [squat, push, row, bridge];
  if (tier === "high") {
    stations.push(lift("rpe-farmer", "Farmer carry", rounds, 40, "ft", "", false, cap, { perHand: true, group: "A" }));
  }
  const names = stations.map(station => station.name.toLowerCase()).join(" → ");
  const detail = `Low-volume circuit — ${names}, one set each in rotation. Rest 60 sec between rounds — about 20 sec to the next station. Keep it easy: blood flow with a pulse, not a second workout.`;
  return stations.map(station => ({
    ...station,
    detail: station.id === "rpe-band-row" ? `${detail} Anchor the band at chest height and row to the ribs.` : detail
  }));
}
// Apple Health workout types per modality (the "Log RPE Workout" Shortcut
// maps these strings to Health workout types; lifting is always Strength).
const rpeHealthTypes = { treadmill: "Walking", bike: "Cycling", rower: "Rowing" };
const rpeModalityLabels = { treadmill: "Treadmill", bike: "Bike", rower: "Rower" };

const rpeTierMinutes = {
  squat: { high: 57, mid: 42, low: 28 },
  press: { high: 56, mid: 41, low: 27 },
  hinge: { high: 57, mid: 42, low: 28 }
};
const rpeTierFocus = {
  high: "Straight sets and full rests — the barbell day. The anchor leads, a second barbell lift follows, then a superset and a finisher.",
  mid: "A straight-set main lift, then one dumbbell/kettlebell accessory circuit — dense, joint-friendly, no barbell. Keep moving; the clock is part of the stimulus.",
  low: "A bodyweight circuit plus a mobility flow. The day still counts: it advances the rotation and is never a failed day."
};

const rpeWarmups = {
  high: "5 min easy treadmill walk or marching in place, then 2–3 progressively heavier warm-up sets for the anchor lift.",
  mid: "3–4 min easy walk or marching in place, then one light set of the main lift and a walk through the circuit stations.",
  low: "2–3 min of easy marching in place and gentle joint circles. The mobility flow at the end is the cooldown."
};
// The raw deployed entries for a lifting day (builders + experience
// scaling, before any check-in adaptation) — shared by getSession and
// the deploy planner so both see the same session.
function rpeSessionBuild(weekIndex, dayIndex, record) {
  const settings = rpeSettings();
  const band = ["high", "mid", "low"].includes(record?.band) ? record.band : null;
  const deployed = band ?? "high";
  const blockWeek = (weekIndex % 4) + 1;
  const deload = blockWeek === 4;
  const anchor = rpeAnchorOrder.includes(record?.anchor) ? record.anchor : rpeAnchorFor(weekIndex, dayIndex, rpeJournalSessions());
  const ctx = {
    cap: rpeCap(deployed, deload), deload, settings,
    // MID density lever: the accessory circuit gains a third round in
    // block week 3 for intermediate and experienced trainees (novices
    // stay at two); the main lift's straight sets never change.
    densityBoost: deployed === "mid" && blockWeek === 3 && settings.experience !== "novice"
  };
  const built = deployed === "high" ? rpeHighSession(anchor, ctx)
    : deployed === "mid" ? rpeMidSession(anchor, ctx) : rpeLowSession(anchor, ctx);
  const entries = built.map((entry, index) => ({
    ex: rpeScale(entry.ex, entry.role, deployed, settings.experience),
    role: entry.role, anchorEntry: index === 0
  }));
  return { settings, band, deployed, deload, anchor, entries };
}
function getSession(weekIndex, dayIndex, record) {
  const base = { ...days[dayIndex], optional: dayIndex === 3 || dayIndex === 4, focus: weeks[weekIndex].focus };
  const block = Math.floor(weekIndex / 4) + 1;
  const blockWeek = (weekIndex % 4) + 1;
  const deload = blockWeek === 4;
  const settings = rpeSettings();
  const band = ["high", "mid", "low"].includes(record?.band) ? record.band : null;
  const deployed = band ?? "high";
  const stamps = { rpePicker: !band, rpeBand: deployed, rpeBlock: block, rpeBlockWeek: blockWeek, rpeDeload: deload };

  if (dayIndex === 4) {
    // v12: the low-volume circuit day. It deploys through the same
    // check-in and the same conditioning tier rules as the mini-day
    // (rpeCondTier). The stations are a movement circuit; the day's
    // conditioning piece is one short finisher in the member's chosen
    // modality (rpeCondModality — treadmill, rower, or bike, via the
    // same toggle the mini-day uses). The record's anchor stays
    // "conditioning" — the journal's closed field set is unchanged,
    // with rpeCircuit marking the day for the shell and the Health
    // payload (a circuit day is Strength, not Walking).
    const cond = rpeCondTier(deployed, record);
    const modality = rpeCondModality(settings);
    return {
      ...base, ...stamps, rpeAnchor: "conditioning", rpeModality: modality, rpeCircuit: true,
      pickerRange: "18–25",
      name: "Conditioning circuit",
      warmup: "2–3 min of easy marching in place and gentle joint circles, then walk through the stations once at half effort.",
      focus: `${rpeCircuitFocus[cond.tier]} ${rpeCircuitFinisherFocus[modality][cond.tier]}`,
      duration: cond.tier === "high" ? 25 : cond.tier === "mid" ? 22 : 18,
      rpeCondNote: cond.note,
      exercises: [...rpeCircuitSession(cond.tier, settings), rpeCircuitFinisher(cond.tier, modality)]
    };
  }

  if (dayIndex === 3) {
    const modality = rpeCondModality(settings);
    // v5: pain and full-body soreness gentle the conditioning day (see
    // rpeCondTier); the record's band — and its stamps — stay as deployed.
    const cond = rpeCondTier(deployed, record);
    return {
      ...base, ...stamps, rpeAnchor: "conditioning", rpeModality: modality,
      name: "Conditioning mini-day",
      warmup: "The first minutes are the warm-up — start easier than you think and build into it.",
      focus: rpeCondFocus[modality][cond.tier],
      duration: cond.tier === "high" ? 30 : cond.tier === "mid" ? 28 : 20,
      rpeCondNote: cond.note,
      exercises: rpeConditioningSession(cond.tier, settings)
    };
  }

  const { anchor, entries } = rpeSessionBuild(weekIndex, dayIndex, record);
  const sessions = rpeJournalSessions();
  const window = rpeCalibrationWindow(settings.experience);
  const exercises = entries.flatMap(entry => {
    // v5: the record's stamped fatigue adaptations ease the deployment
    // (a step-4 pain removal drops the exercise entirely).
    const adapted = rpeApplyAdaptations(entry.ex, entry.role, entry.anchorEntry, record);
    if (!adapted) return [];
    if (entry.role === "main" && adapted.weighted && band &&
        rpeExposuresBefore(weekIndex, dayIndex, sessions, adapted.id) < window) {
      return [{ ...adapted, detail: `${adapted.detail} Calibration set: make set 1 a feeler at about RPE 5 — let the per-set table set the working load from there.` }];
    }
    return [adapted];
  });
  return {
    ...base, ...stamps, rpeAnchor: anchor,
    name: band ? `${rpeAnchorTitles[anchor]} anchor · ${rpeBandLabels[deployed]} day` : `${rpeAnchorTitles[anchor]} anchor · readiness check`,
    warmup: rpeWarmups[deployed],
    focus: rpeTierFocus[deployed],
    duration: rpeTierMinutes[anchor][deployed],
    exercises
  };
}

// Every exercise the builders can emit, under both a full and a minimal
// equipment profile, so sets logged under any tier or profile still render
// in History after the deployment changes.
let rpeCatalogCache = null;
function rpeExerciseCatalog() {
  if (rpeCatalogCache) return rpeCatalogCache;
  const catalog = {};
  const profiles = [
    { experience: "intermediate", gear: { cables: true, dipBars: true, stabilityBall: true, medicineBall: true, kettlebells: true, treadmill: true } },
    { experience: "intermediate", gear: { cables: false, dipBars: false, stabilityBall: false, medicineBall: false, kettlebells: false, treadmill: false } }
  ];
  for (const settings of profiles) {
    for (const anchor of rpeAnchorOrder) {
      for (const band of ["high", "mid", "low"]) {
        const ctx = { cap: rpeBandCaps[band], deload: false, settings, densityBoost: false };
        const built = band === "high" ? rpeHighSession(anchor, ctx) : band === "mid" ? rpeMidSession(anchor, ctx) : rpeLowSession(anchor, ctx);
        for (const { ex } of built) if (!catalog[ex.id]) catalog[ex.id] = ex;
      }
    }
    for (const band of ["high", "mid", "low"]) {
      for (const ex of rpeConditioningSession(band, settings)) if (!catalog[ex.id]) catalog[ex.id] = ex;
    }
  }
  // v2 additions: the band variants (a bands-only, experienced profile —
  // the only way the band chains and the experienced band stations deploy)
  // and every conditioning modality, so sets logged under any of them
  // still render after the profile or the toggle changes.
  const bandProfile = { experience: "experienced", gear: { cables: false, dipBars: false, stabilityBall: false, medicineBall: false, kettlebells: false, treadmill: false, bands: true } };
  for (const anchor of rpeAnchorOrder) {
    for (const band of ["high", "mid", "low"]) {
      const ctx = { cap: rpeBandCaps[band], deload: false, settings: bandProfile, densityBoost: false };
      const built = band === "high" ? rpeHighSession(anchor, ctx) : band === "mid" ? rpeMidSession(anchor, ctx) : rpeLowSession(anchor, ctx);
      for (const { ex } of built) if (!catalog[ex.id]) catalog[ex.id] = ex;
    }
  }
  // v3 additions: the pull-up deployments (a pull-up-bar profile with no
  // cables — the only way the pull-up chain entries win their slots), so
  // sets logged under the pull-up still render after the profile changes.
  const pullUpProfile = { experience: "intermediate", gear: { cables: false, dipBars: false, stabilityBall: false, medicineBall: false, kettlebells: false, treadmill: false, pullUp: true } };
  for (const anchor of rpeAnchorOrder) {
    for (const band of ["high", "mid", "low"]) {
      const ctx = { cap: rpeBandCaps[band], deload: false, settings: pullUpProfile, densityBoost: false };
      const built = band === "high" ? rpeHighSession(anchor, ctx) : band === "mid" ? rpeMidSession(anchor, ctx) : rpeLowSession(anchor, ctx);
      for (const { ex } of built) if (!catalog[ex.id]) catalog[ex.id] = ex;
    }
  }
  for (const modality of rpeConditioningModalities) {
    const settings = { experience: "intermediate", conditioningModality: modality,
      gear: { cables: true, dipBars: true, stabilityBall: true, medicineBall: true, kettlebells: true, treadmill: true, bands: true } };
    for (const band of ["high", "mid", "low"]) {
      for (const ex of rpeConditioningSession(band, settings)) if (!catalog[ex.id]) catalog[ex.id] = ex;
    }
  }
  // v12: the circuit day's stations under both catalog profiles, so a
  // profile change never orphans a logged station.
  for (const settings of profiles) {
    for (const tier of ["high", "mid", "low"]) {
      for (const ex of rpeCircuitSession(tier, settings)) if (!catalog[ex.id]) catalog[ex.id] = ex;
    }
  }
  rpeCatalogCache = catalog;
  return catalog;
}

function journalExercises(week, day, record) {
  const planned = getSession(week, day, record).exercises;
  const plannedIds = new Set(planned.map(exercise => exercise.id));
  const catalog = rpeExerciseCatalog();
  const archived = Object.keys(record?.sets ?? {})
    .map(logKey => logKey.split(":")[0])
    .filter((id, index, ids) => !plannedIds.has(id) && catalog[id] && ids.indexOf(id) === index)
    .map(id => catalog[id]);
  return [...planned, ...archived];
}


 // Adaptive Challenge: eligibility is recalculated from the actual previous
 // set and the original deployment. No tier promotion or new sets.
function rpeChallengeOptions(record, session, original, index, settings = rpeSettings()) {
  if (!original || !record?.band || record.finished || record.downgrade ||
      session?.rpeDeload || session?.screeningCaps || session?.rpeAnchor === "conditioning" ||
      session?.rpePicker || index < 1 || index >= original.sets || original.logKey ||
      record.swaps?.[original.id] || record.adaptations?.length || record.checkin?.fatigue?.length) return [];
  const checkin = record.checkin;
  if (checkin && (Number(checkin.energy) <= 2 || Number(checkin.soreness) >= 9 ||
      Number(checkin.workdayRpe) === 10 || (checkin.sleepHours != null && Number(checkin.sleepHours) < 5))) return [];
  const prior = record.sets?.[original.id]?.[index - 1];
  const cap = Math.min(original.cap ?? rpeBandCaps[record.band], rpeBandCaps[record.band]);
  if (!Number.isFinite(cap) || !prior?.done || !Number.isFinite(Number(prior.value ?? prior.reps)) ||
      Number(prior.value ?? prior.reps) < original.target) return [];
  if (prior.rpe == null || prior.rpe === "" || Number(prior.rpe) < 1 ||
      !Number.isFinite(Number(prior.rpe)) || Number(prior.rpe) > cap - 1) return [];
  // A typed draft or completed set is never overwritten by an alternative.
  const used = Object.entries(record.sets ?? {}).some(([key, rows]) =>
    (key === original.id || key.startsWith(original.id + ":")) &&
    Object.values(rows?.[index] ?? {}).some(value => value !== "" && value != null && value !== false));
  if (used) return [];
  return performedSwapChoices(original).filter(option => option.challengeOnly &&
    (!option.needs || settings.gear?.[option.needs]) &&
    (!option.experiencedOnly || settings.experience === "experienced"))
    .map(option => ({...option, cap: Math.min(option.cap ?? cap, cap)}));
}

// ---- Progression: the design's per-set percentage table ---------------------
//
// One table drives both surfaces (dispatched from progression.js when this
// program is active): the within-session next-set suggestion, and the seed
// for the next session — the day's FINAL adjustment is applied to the day's
// final logged load for that exercise. All reps at RPE <= cap-1 -> +2.5%,
// all reps at cap -> hold, all reps over cap -> -5%, missed reps -> -5%
// (1), -7.5% (2), -10% (3+, or any RPE 10; on a LOW day the exercise's last
// set is dropped instead — the suggestion says so). Loads round to loadable
// increments: 5 lb total, 2.5 lb per hand.

function rpeRoundLoad(load, exercise) {
  const step = exercise.perHand ? 2.5 : 5;
  return Math.max(step, Math.round(load / step) * step);
}
function rpeLoadFloor(exercise) {
  return !exercise.logKey && ["rpe-squat", "rpe-bench", "rpe-deadlift"].includes(exercise.id) ? 45 : (exercise.perHand ? 2.5 : 5);
}
function rpeAdjustment(exercise, set) {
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
function rpeApplyAdjustment(load, exercise, pct) {
  if (pct === 0) return load;
  const step = exercise.perHand ? 2.5 : 5;
  let next = rpeRoundLoad(load * (1 + pct / 100), exercise);
  if (next === load) next = load + (pct > 0 ? step : -step);
  return Math.max(rpeLoadFloor(exercise), next);
}

function rpeNextSetSuggestion(exercise, set) {
  const adjustment = rpeAdjustment(exercise, set);
  if (!adjustment) return null;
  const load = Number(set.load);
  if (adjustment.pct === 0) {
    return { weight: load, units: " lb", pct: 0, direction: "hold", reason: `${adjustment.reason} — same weight next set` };
  }
  let reason = adjustment.reason;
  if (adjustment.pct === -10 && exercise.cap <= 6) reason += " — on a LOW day, skip this exercise's last set";
  return {
    weight: rpeApplyAdjustment(load, exercise, adjustment.pct), units: " lb",
    pct: adjustment.pct, direction: adjustment.pct > 0 ? "up" : "down", reason
  };
}

// ---- Apple Health hand-off ---------------------------------------------------
//
// A web app cannot write to Apple HealthKit, so the hand-off goes through
// an Apple Shortcut the trainee builds once (the setup panel in app.js
// teaches the exact recipe, mirrored in the template's companion guide).
// The payload is PLAIN TEXT, one value per line — the Shortcut splits it
// on new lines and reads only lines 1–2, so the line order and the four
// type strings are a fixed contract:
//   line 1: type — Strength | Walking | Cycling | Rowing
//   line 2: duration in whole minutes
//   line 3: session date (ISO, from the finish stamp)
//   line 4: session label (e.g. "Squat — HIGH")
//   line 5: "Avg RPE 7.3" — only when the finish stamped a session
//           average (v4); the Shortcut never reads it, so it is inert.
const rpeHealthShortcutName = "Log RPE Workout";
function rpeRecordMinutes(record) {
  try {
    if (typeof durationMinutes === "function") {
      const value = Number(durationMinutes(record));
      if (Number.isFinite(value) && value > 0) return value;
    }
  } catch { /* app.js not loaded (harness) — fall back to the raw field */ }
  return Number(record?.duration);
}
function rpeHealthPayload(session, record) {
  if (!session || !record?.finished) return null;
  const minutes = Math.round(rpeRecordMinutes(record));
  if (!Number.isFinite(minutes) || minutes <= 0) return null;
  const date = String(record.finished).slice(0, 10);
  const band = rpeBandLabels[session.rpeBand] ?? String(session.rpeBand ?? "").toUpperCase();
  let lines;
  if (session.rpeAnchor === "conditioning" && !session.rpeCircuit) {
    const modality = rpeCondModality({ conditioningModality: session.rpeModality });
    lines = [rpeHealthTypes[modality], minutes, date, `${rpeModalityLabels[modality]} — ${band}`];
  } else {
    lines = ["Strength", minutes, date, session.rpeCircuit ? `Circuit — ${band}` : `${rpeAnchorTitles[session.rpeAnchor]} — ${band}`];
  }
  // v4: the session's average RPE rides along as a fifth line when the
  // finish stamped one (record.avgRpe). Lines 1–4 are byte-unchanged,
  // and the Shortcut reads only lines 1–2, so the extra line is inert.
  const avgRpe = Number(record.avgRpe);
  if (Number.isFinite(avgRpe) && avgRpe > 0) lines.push(`Avg RPE ${avgRpe.toFixed(1)}`);
  return lines.join("\n");
}
function rpeHealthURL(session, record) {
  const payload = rpeHealthPayload(session, record);
  if (!payload) return null;
  return "shortcuts://run-shortcut?name=" + encodeURIComponent(rpeHealthShortcutName) +
    "&input=text&text=" + encodeURIComponent(payload);
}

// Logged rows for one exercise in a record, in set order. The lookup is
// EXACT-key: a primary exercise reads only its own rows, and an
// Alternatives swap (exercise.logKey, e.g. "rpe-squat:goblet-squat")
// reads only the rows logged under that variation — each variation
// keeps its own load history, exactly like the triphasic program, so a
// goblet-squat swap never contaminates the barbell squat's seed (and
// vice versa).
function rpeLoggedRows(record, exercise) {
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

const rpeAnchorLiftIds = { squat: "rpe-squat", press: "rpe-bench", hinge: "rpe-deadlift" };
function rpeRecommendLift(sessions, week, day, exercise) {
  if (!exercise?.weighted) return null;
  const keys = Object.keys(sessions ?? {})
    .filter(key => rpeSlotBefore(key, week, day))
    .sort((a, b) => {
      const [aw, ad] = a.split("-").map(Number);
      const [bw, bd] = b.split("-").map(Number);
      return bw - aw || bd - ad;
    });
  const settings = rpeSettings();
  const window = rpeCalibrationWindow(settings.experience);
  for (const key of keys) {
    const record = sessions[key];
    if (!record?.finished) continue;
    const rows = rpeLoggedRows(record, exercise).filter(row => Number(row?.load) > 0);
    if (!rows.length) continue;
    const [priorWeek, priorDay] = key.split("-").map(Number);
    // Judge the day by the exercise as it was deployed THAT day (its tier
    // cap and rep target), not by today's deployment — and by its UN-eased
    // deployment (v5 seed protection: rpeUnadapted strips the day's
    // check-in adaptations, so a fatigue easing never lowers — or raises —
    // the seed). For an Alternatives variation, resolve the variation
    // itself as deployed in that day's slot, so it is judged by its own
    // cap and rep target.
    const original = journalExercises(priorWeek, priorDay, rpeUnadapted(record)).find(entry => entry.id === exercise.id);
    if (!original) return null;
    const deployed = exercise.logKey && typeof swapChoices === "function"
      ? ((typeof performedSwapChoices === "function" ? performedSwapChoices(original) : swapChoices(original)).find(option => option.logKey === exercise.logKey) ?? original)
      : original;
    if (!Number.isFinite(deployed.cap)) return null;
    const last = rows[rows.length - 1];
    const lastLoad = Number(last.load);
    const adjustment = rpeAdjustment(deployed, last);
    if (!adjustment) return null;
    const exposures = rpeExposuresBefore(week, day, sessions, exercise.id, exercise.logKey ?? null);
    // HIGH-day step rule: the anchor lift itself (never a swapped
    // variation of it), every set at the top of the rep range at or
    // under cap, steps up by the experience step — but only once the
    // calibration window has closed.
    const isAnchorLift = !exercise.logKey && rpeAnchorLiftIds[record.anchor] === exercise.id;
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
      weight: rpeApplyAdjustment(lastLoad, exercise, adjustment.pct), units: " lb",
      direction: adjustment.pct > 0 ? "up" : "down", attempted: lastLoad, week: priorWeek + 1,
      reason: `week ${priorWeek + 1}'s last set: ${adjustment.reason}`
    };
  }
  return null;
}

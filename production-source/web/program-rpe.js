// RPE template program (v1) — "Full-Body Tiers" (Architecture Build-Out B).
//
// A reusable template, not a fixed plan: every session is full-body, built
// around one anchor lift that rotates squat -> press -> hinge per COMPLETED
// session (the calendar never advances the rotation). The session's first
// step is a readiness score (1-10): HIGH 8-10 deploys a straight-set barbell
// day (~57 min), MID 4-7 two dumbbell/kettlebell circuits (~42 min), LOW 1-3
// a bodyweight circuit plus a mobility flow (~28 min). Per-set RPE caps are
// 8 / 7 / 6 by tier. Training runs in 4-week blocks (3 build weeks + a
// deload-leaning week 4: one fewer anchor set, caps one notch lower), and
// Day 4 is an optional conditioning mini-day tiered by the same score.
//
// Loads are driven by the design's per-set percentage table (see
// rpeAdjustment below): the final adjustment of a day seeds the next
// session's starting suggestion for that exercise at that tier, and HIGH-day
// anchor completions at or under cap step the load up. Equipment profile and
// experience level are template settings, kept on the device (localStorage),
// that resolve the preset swap chains and scale accessory volume.
const programMeta = { program: "rpe", version: "v1" };
const benchmarkExerciseId = null;
const healthExportEnabled = false;

// ---- Template settings (device-local) -------------------------------------

const rpeDefaultSettings = () => ({
  experience: "intermediate",
  // Pre-ticked for a full basement gym (the worked example in the design
  // doc); the setup panel unticks whatever the trainee does not have.
  gear: { cables: true, dipBars: false, stabilityBall: false, medicineBall: true, kettlebells: true, treadmill: true }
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
      gear: { ...fallback.gear, ...(parsed?.gear ?? {}) }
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
  { name: "Conditioning", when: "Any day", short: "Day 4", label: "Conditioning" }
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
function rpeExposuresBefore(week, day, sessions, exerciseId) {
  let count = 0;
  for (const [key, record] of Object.entries(sessions ?? {})) {
    if (!record?.finished || !rpeSlotBefore(key, week, day)) continue;
    if (Object.keys(record.sets ?? {}).some(logKey => logKey === exerciseId || logKey.startsWith(exerciseId + ":"))) count += 1;
  }
  return count;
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
  const anchorSets = deload ? 3 : 4;
  const pair = "Superset — alternate the two lifts, one set each. Rest 90 sec after each pair.";
  if (anchor === "squat") return [
    { ex: lift("rpe-squat", "Back squat", anchorSets, 5, "reps", "The anchor — straight sets, full rest, the day's main work. Rest 2–3 min between sets.", false, cap), role: "main" },
    { ex: lift("rpe-bench", "Barbell bench press", 3, 6, "reps", "Second lift, still barbell. Rest 2 min between sets.", false, cap), role: "main" },
    { ex: lift("rpe-db-rdl", "Dumbbell Romanian deadlift", 3, 8, "reps", pair, false, cap, { perHand: true, group: "A" }), role: "accessory" },
    { ex: lift("rpe-db-row", "One-arm dumbbell row", 3, 8, "reps", pair, true, cap, { group: "A" }), role: "accessory" },
    { ex: lift("rpe-farmer", "Farmer carry", 2, 50, "ft", "Finisher — heavy carries, tall posture, full grip. Rest 60 sec between trips.", false, cap, { perHand: true }), role: "finisher" }
  ];
  if (anchor === "press") return [
    { ex: lift("rpe-bench", "Barbell bench press", anchorSets, 5, "reps", "The anchor — straight sets, full rest, the day's main work. Rest 2–3 min between sets.", false, cap), role: "main" },
    { ex: lift("rpe-squat", "Back squat", 3, 6, "reps", "Second lift, still barbell. Rest 2 min between sets.", false, cap), role: "main" },
    { ex: rpePick(settings, [
        { needs: "cables", make: () => lift("rpe-pulldown", "Cable lat pulldown", 3, 10, "reps", pair, false, cap, { group: "A" }) },
        { make: () => lift("rpe-db-pullover", "Dumbbell pullover", 3, 10, "reps", pair, false, cap, { group: "A" }) }
      ]), role: "accessory" },
    { ex: lift("rpe-db-rdl", "Dumbbell Romanian deadlift", 3, 8, "reps", pair, false, cap, { perHand: true, group: "A" }), role: "accessory" },
    { ex: rpePick(settings, [
        { needs: "cables", make: () => lift("rpe-pallof", "Pallof press", 2, 10, "reps", "Finisher — brace hard, ribs down, no rotation. Rest 60 sec between sides.", true, cap) },
        { make: () => item("rpe-dead-bug", "Dead bug", 2, 10, "reps", "Finisher — low back stays glued down; exhale as the limbs extend. Rest 60 sec between sets.", true) }
      ]), role: "finisher" }
  ];
  return [
    { ex: lift("rpe-deadlift", "Deadlift", anchorSets, 4, "reps", "The anchor — 4–5 reps per set, straight sets, full rest. Rest 2–3 min between sets.", false, cap), role: "main" },
    { ex: lift("rpe-bb-press", "Barbell overhead press", 3, 6, "reps", "Second lift, still barbell. Rest 2 min between sets.", false, cap), role: "main" },
    { ex: lift("rpe-split-squat", "Dumbbell split squat", 3, 8, "reps", pair, true, cap, { perHand: true, group: "A" }), role: "accessory" },
    { ex: lift("rpe-cs-row", "Chest-supported dumbbell row", 3, 8, "reps", `${pair} Aim for 8–10 reps.`, false, cap, { perHand: true, group: "A" }), role: "accessory" },
    { ex: lift("rpe-farmer", "Farmer carry", 3, 50, "ft", "Finisher — heavy carries, tall posture, full grip. Rest 60 sec between trips.", false, cap, { perHand: true }), role: "finisher" }
  ];
}

function rpeMidSession(anchor, ctx) {
  const { cap, settings, densityBoost } = ctx;
  const roundsA = densityBoost ? 4 : 3;
  const aText = names => `Circuit A — ${names}, one set each in rotation. Rest 90 sec between rounds — about 30 sec to the next station.`;
  const bText = names => `Circuit B — ${names}, one set each in rotation. Rest 60 sec between rounds.`;
  if (anchor === "squat") return [
    { ex: lift("rpe-goblet-squat", "Goblet squat", roundsA, 8, "reps", aText("goblet squat → dumbbell bench → dumbbell RDL"), false, cap, { group: "A" }), role: "main" },
    { ex: lift("rpe-db-bench", "Dumbbell bench press", roundsA, 8, "reps", aText("goblet squat → dumbbell bench → dumbbell RDL"), false, cap, { perHand: true, group: "A" }), role: "main" },
    { ex: lift("rpe-db-rdl", "Dumbbell Romanian deadlift", roundsA, 8, "reps", aText("goblet squat → dumbbell bench → dumbbell RDL"), false, cap, { perHand: true, group: "A" }), role: "main" },
    { ex: lift("rpe-db-row", "One-arm dumbbell row", 2, 8, "reps", bText("one-arm row → dead bug"), true, cap, { group: "B" }), role: "accessory" },
    { ex: item("rpe-dead-bug", "Dead bug", 2, 8, "reps", bText("one-arm row → dead bug"), true, { group: "B" }), role: "accessory" }
  ];
  if (anchor === "press") return [
    { ex: lift("rpe-db-bench", "Dumbbell bench press", roundsA, 8, "reps", aText("dumbbell bench → goblet squat → row"), false, cap, { perHand: true, group: "A" }), role: "main" },
    { ex: lift("rpe-goblet-squat", "Goblet squat", roundsA, 8, "reps", aText("dumbbell bench → goblet squat → row"), false, cap, { group: "A" }), role: "main" },
    { ex: rpePick(settings, [
        { needs: "cables", make: () => lift("rpe-cable-row", "Seated cable row", roundsA, 10, "reps", aText("dumbbell bench → goblet squat → row"), false, cap, { group: "A" }) },
        { make: () => lift("rpe-db-row", "One-arm dumbbell row", roundsA, 8, "reps", aText("dumbbell bench → goblet squat → row"), true, cap, { group: "A" }) }
      ]), role: "main" },
    { ex: lift("rpe-db-press", "Dumbbell overhead press", 2, 8, "reps", bText("dumbbell overhead press → farmer carry"), false, cap, { perHand: true, group: "B" }), role: "accessory" },
    { ex: lift("rpe-farmer", "Farmer carry", 2, 40, "ft", bText("dumbbell overhead press → farmer carry"), false, cap, { perHand: true, group: "B" }), role: "accessory" }
  ];
  return [
    { ex: settings.gear.kettlebells
        ? lift("rpe-db-deadlift", "Kettlebell deadlift", roundsA, 8, "reps", aText("deadlift → dumbbell overhead press → pull"), false, cap, { group: "A" })
        : lift("rpe-db-deadlift", "Dumbbell deadlift", roundsA, 8, "reps", aText("deadlift → dumbbell overhead press → pull"), false, cap, { perHand: true, group: "A" }), role: "main" },
    { ex: lift("rpe-db-press", "Dumbbell overhead press", roundsA, 8, "reps", aText("deadlift → dumbbell overhead press → pull"), false, cap, { perHand: true, group: "A" }), role: "main" },
    { ex: rpePick(settings, [
        { needs: "cables", make: () => lift("rpe-pulldown", "Cable lat pulldown", roundsA, 10, "reps", aText("deadlift → dumbbell overhead press → pull"), false, cap, { group: "A" }) },
        { make: () => item("rpe-inverted-row", "Inverted row", roundsA, 8, "reps", aText("deadlift → dumbbell overhead press → pull"), false, { group: "A" }) }
      ]), role: "main" },
    { ex: item("rpe-glute-bridge", "Glute bridge", 2, 10, "reps", bText("glute bridge → Pallof press"), false, { group: "B" }), role: "accessory" },
    { ex: rpePick(settings, [
        { needs: "cables", make: () => lift("rpe-pallof", "Pallof press", 2, 8, "reps", bText("glute bridge → Pallof press"), true, cap, { group: "B" }) },
        { make: () => item("rpe-dead-bug", "Dead bug", 2, 8, "reps", bText("glute bridge → dead bug"), true, { group: "B" }) }
      ]), role: "accessory" }
  ];
}

const rpeMobilityDetail = "One easy pass, about a minute each: 90/90 hip switches → half-kneeling hip-flexor stretch → open books → wall slides → ankle rocks → easy squat hold. Breathe slowly; nothing passes RPE 4.";
function rpeLowSession(anchor, ctx) {
  const { cap, settings } = ctx;
  const circuit = names => `Bodyweight circuit — ${names}, one set each in rotation. Rest 60 sec between rounds — about 20 sec to the next station.`;
  const mobility = { ex: item("rpe-mobility", "Mobility flow", 1, 6, "min", rpeMobilityDetail), role: "main" };
  if (anchor === "squat") return [
    { ex: lift("rpe-db-box-squat", "Dumbbell box squat", 3, 8, "reps", circuit("dumbbell box squat → push-up → glute bridge"), false, cap, { group: "A" }), role: "main" },
    { ex: item("rpe-push-up", "Push-up", 3, 12, "reps", `${circuit("dumbbell box squat → push-up → glute bridge")} Submax — stop 3–4 reps shy of failure and log the reps you did.`, false, { group: "A" }), role: "main" },
    { ex: item("rpe-glute-bridge", "Glute bridge", 3, 10, "reps", circuit("dumbbell box squat → push-up → glute bridge"), false, { group: "A" }), role: "main" },
    mobility
  ];
  if (anchor === "press") return [
    { ex: item("rpe-push-up", "Push-up", 3, 12, "reps", `${circuit("push-up → bodyweight box squat → inverted row")} Submax — stop 3–4 reps shy of failure and log the reps you did.`, false, { group: "A" }), role: "main" },
    { ex: item("rpe-bw-box-squat", "Bodyweight box squat", 3, 8, "reps", circuit("push-up → bodyweight box squat → inverted row"), false, { group: "A" }), role: "main" },
    { ex: item("rpe-inverted-row", "Inverted row", 3, 8, "reps", circuit("push-up → bodyweight box squat → inverted row"), false, { group: "A" }), role: "main" },
    mobility
  ];
  return [
    { ex: rpePick(settings, [
        { needs: "cables", make: () => lift("rpe-pull-through", "Cable pull-through", 3, 10, "reps", circuit("cable pull-through → incline push-up → dead bug"), false, cap, { group: "A" }) },
        { make: () => lift("rpe-db-deadlift", "Dumbbell deadlift", 3, 8, "reps", `${circuit("dumbbell deadlift → incline push-up → dead bug")} Keep it light — this is the no-cables stand-in for the pull-through.`, false, cap, { perHand: true, group: "A" }) }
      ]), role: "main" },
    { ex: item("rpe-incline-push-up", "Incline push-up", 3, 12, "reps", `${circuit("hinge → incline push-up → dead bug")} Hands on a bench or counter. Submax — stop 3–4 reps shy of failure and log the reps you did.`, false, { group: "A" }), role: "main" },
    { ex: item("rpe-dead-bug", "Dead bug", 3, 6, "reps", circuit("hinge → incline push-up → dead bug"), true, { group: "A" }), role: "main" },
    mobility
  ];
}

function rpeConditioningSession(band, settings) {
  const treadmill = settings.gear.treadmill;
  if (band === "high") return [
    item("rpe-cond-sprints", treadmill ? "Alactic treadmill sprints" : "Alactic hill sprints", 1, 10, "min",
      treadmill
        ? "Warm up inside the first minutes, then 6 × 15 seconds fast at 12–15% grade with 85 seconds easy between — crisp and powerful, never all-out. Log total minutes."
        : "Warm up inside the first minutes, then 6 × 15 seconds fast up a gentle hill with an easy walk back down between — crisp and powerful, never all-out. Log total minutes."),
    item("rpe-cond-walk", treadmill ? "Steady incline walk" : "Steady brisk walk", 1, 15, "min",
      treadmill ? "3–4 mph at 8–12% grade, conversational throughout." : "Brisk and conversational throughout; use hills if you have them.")
  ];
  if (band === "mid") return [
    item("rpe-cond-walk", treadmill ? "Steady incline walk" : "Steady brisk walk", 1, 28, "min",
      treadmill ? "3–4 mph at 6–10% grade, conversational throughout — you should be able to speak in full sentences." : "Brisk and conversational throughout — you should be able to speak in full sentences.")
  ];
  return [
    item("rpe-cond-walk", treadmill ? "Light treadmill walk" : "Light walk", 1, 20, "min",
      treadmill ? "Flat to 3% grade, fully conversational. Today is about blood flow, not work." : "Easy and fully conversational. Today is about blood flow, not work.")
  ];
}

const rpeTierMinutes = {
  squat: { high: 57, mid: 42, low: 28 },
  press: { high: 56, mid: 41, low: 27 },
  hinge: { high: 57, mid: 42, low: 28 }
};
const rpeTierFocus = {
  high: "Straight sets and full rests — the barbell day. The anchor leads, a second barbell lift follows, then a superset and a finisher.",
  mid: "Two dumbbell/kettlebell circuits — dense, joint-friendly, no barbell. Keep moving; the clock is part of the stimulus.",
  low: "A bodyweight circuit plus a mobility flow. The day still counts: it advances the rotation and is never a failed day."
};

const rpeWarmups = {
  high: "5 min easy treadmill walk or marching in place, then 2–3 progressively heavier warm-up sets for the anchor lift.",
  mid: "3–4 min easy walk or marching in place, then one light pass through Circuit A before the first full round.",
  low: "2–3 min of easy marching in place and gentle joint circles. The mobility flow at the end is the cooldown."
};
function getSession(weekIndex, dayIndex, record) {
  const base = { ...days[dayIndex], optional: dayIndex === 3, focus: weeks[weekIndex].focus };
  const block = Math.floor(weekIndex / 4) + 1;
  const blockWeek = (weekIndex % 4) + 1;
  const deload = blockWeek === 4;
  const settings = rpeSettings();
  const band = ["high", "mid", "low"].includes(record?.band) ? record.band : null;
  const deployed = band ?? "high";
  const stamps = { rpePicker: !band, rpeBand: deployed, rpeBlock: block, rpeBlockWeek: blockWeek, rpeDeload: deload };

  if (dayIndex === 3) {
    return {
      ...base, ...stamps, rpeAnchor: "conditioning",
      name: "Conditioning mini-day",
      warmup: "The first minutes are the warm-up — start easier than you think and build into it.",
      focus: deployed === "high"
        ? "Alactic treadmill sprints plus a steady walk — about 30 minutes, and it never touches the anchor rotation."
        : deployed === "mid" ? "A steady incline walk — about 25–30 minutes of Zone 2." : "An easy walk — about 20 minutes. Blood flow, not work.",
      duration: deployed === "high" ? 30 : deployed === "mid" ? 28 : 20,
      exercises: rpeConditioningSession(deployed, settings)
    };
  }

  const anchor = rpeAnchorOrder.includes(record?.anchor) ? record.anchor : rpeAnchorFor(weekIndex, dayIndex, rpeJournalSessions());
  const ctx = {
    cap: rpeCap(deployed, deload), deload, settings,
    // MID density lever: Circuit A gains a fourth round in block week 3 for
    // intermediate and experienced trainees (novices stay at three).
    densityBoost: deployed === "mid" && blockWeek === 3 && settings.experience !== "novice"
  };
  const built = deployed === "high" ? rpeHighSession(anchor, ctx)
    : deployed === "mid" ? rpeMidSession(anchor, ctx) : rpeLowSession(anchor, ctx);
  const sessions = rpeJournalSessions();
  const window = rpeCalibrationWindow(settings.experience);
  const exercises = built.map(({ ex, role }) => {
    const scaled = rpeScale(ex, role, deployed, settings.experience);
    if (role === "main" && scaled.weighted && band &&
        rpeExposuresBefore(weekIndex, dayIndex, sessions, scaled.id) < window) {
      return { ...scaled, detail: `${scaled.detail} Calibration set: make set 1 a feeler at about RPE 5 — let the per-set table set the working load from there.` };
    }
    return scaled;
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
  return ["rpe-squat", "rpe-bench", "rpe-deadlift"].includes(exercise.id) ? 45 : (exercise.perHand ? 2.5 : 5);
}
function rpeAdjustment(exercise, set) {
  if (!exercise?.weighted || !(Number(set?.load) > 0)) return null;
  const reps = Number(set?.reps), rpe = Number(set?.rpe);
  if (!Number.isFinite(reps) || !Number.isFinite(rpe) || !Number.isFinite(exercise.cap)) return null;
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

// Logged rows for one exercise in a record, in set order (mirrors the
// journal's journalLogSets semantics for a single exercise id).
function rpeLoggedRows(record, exerciseId) {
  const rows = [];
  for (const [logKey, sets] of Object.entries(record?.sets ?? {})) {
    if (logKey !== exerciseId && !logKey.startsWith(exerciseId + ":")) continue;
    (sets ?? []).forEach((set, index) => { if (set) rows.push({ ...set, index }); });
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
    const rows = rpeLoggedRows(record, exercise.id).filter(row => Number(row?.load) > 0);
    if (!rows.length) continue;
    const [priorWeek, priorDay] = key.split("-").map(Number);
    // Judge the day by the exercise as it was deployed THAT day (its tier
    // cap and rep target), not by today's deployment.
    const deployed = journalExercises(priorWeek, priorDay, record).find(entry => entry.id === exercise.id);
    if (!deployed || !Number.isFinite(deployed.cap)) return null;
    const last = rows[rows.length - 1];
    const lastLoad = Number(last.load);
    const adjustment = rpeAdjustment(deployed, last);
    if (!adjustment) return null;
    const exposures = rpeExposuresBefore(week, day, sessions, exercise.id);
    // HIGH-day step rule: the anchor lift, every set at the top of the rep
    // range at or under cap, steps up by the experience step — but only
    // once the calibration window has closed.
    const isAnchorLift = rpeAnchorLiftIds[record.anchor] === exercise.id;
    const cleanHighDay = record.band === "high" && isAnchorLift &&
      rows.every(row => Number(row.reps) >= deployed.target && Number(row.rpe) <= deployed.cap);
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

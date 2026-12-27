// Conjugate template program (v1) — a member template on the RPE /
// Athlete buildout, running the conjugate (Westside) method faithfully
// (design: Conjugate-Template-Design.md). Four lifting days rotate by
// session — Heavy Day: Legs, Heavy Day: Press, Speed Day: Legs, Speed
// Day: Press (Max Effort Lower / Upper, Dynamic Effort Lower / Upper
// in the method's own terms, which ride as subtitles under the plain
// day names of design §1A). ME days work up a ramp to one top set on a
// variation that changes every week (no variation repeats in the 8
// weeks; good mornings are never singled); DE days run speed work on
// two 3-week percentage waves off the member's tested bests, with
// bands counted inside the total percentage when the bands tick is on.
// Accessories are first-class: four slots a day in the method's
// families, weak-point picks at setup steering which movement leads,
// progressed by the same per-set percentage table as the other
// templates. Week 8 is the test week: squat, bench and deadlift top
// singles inside the normal day shapes.
//
// Readiness is Option B (design §6, locked): the v5 check-in runs with
// the same inputs, score and stamps as the other templates, but the
// band never restructures the day — pain flags swap a movement (ME
// variation included) or remove it with the stop-and-reassess note,
// sore flags ease ACCESSORIES ONLY through the preserve-first
// hierarchy, and extreme inputs (soreness 9-10, workday RPE 10) raise
// one advisory prompt on ME days. The per-set percentage table never
// touches the ME work-up or the DE wave loads; it drives accessories
// in full. Experience gates the top sets (design §10): Experienced
// takes the tabled singles, Intermediate caps at a 3RM top set (5RM
// good mornings), and Novice is declined in plain language toward RPE
// Training / Athlete. Every session is costed to the §5A 60-minute
// budget — the prescribed rests in the detail text are what make the
// totals, and the harness pins them.
//
// Like the other program modules, this file defines the shared module
// globals (programMeta, getSession, journalExercises, weeks, days...)
// plus the readiness-template interface app.js, progression.js,
// conditioning.js and swaps.js look up (rpeSettings, rpeCheckinResult,
// rpeDeployPlan, rpeRecommendLift, rpeNextSetSuggestion,
// rpeFatigueAreas, rpeAnchorTitles, rpeBandLabels) — only one program
// module is ever loaded, so the conjugate implementations below are
// the ones those lookups find. Conjugate-internal helpers carry a
// "conj" prefix. Settings (experience, gear, bests, weak points) live
// on the device under their own key. There is no Apple Health hand-off
// in conjugate v1: the payload functions return null.
const programMeta = { program: "conjugate", version: "v7" };
const benchmarkExerciseId = null;
const healthExportEnabled = false;

// ---- Template settings (device-local) -------------------------------------

const conjDefaultSettings = () => ({
  experience: "intermediate",
  // The RPE/Athlete equipment list, unchanged (design §7): bands is
  // the accommodating-resistance tick this template leans on, pullUp
  // gates pull-ups / chin-ups / hanging knee raises, dipBars gates
  // dips, medBalls serve the Extra Work Day. Profiles saved without a
  // key resolve it unticked, never silently on.
  gear: { cables: true, dipBars: false, stabilityBall: false, kettlebells: true, treadmill: true, bands: false, pullUp: false, plyoBox: false, medBalls: false },
  // "Your best squat / bench / deadlift so far" (design §1A): the
  // entered number, as typed, plus what it was — a true single, or a
  // hard set of 3 or 5 the app converts and labels an estimate (§10).
  maxes: { squat: "", bench: "", deadlift: "" },
  maxKinds: { squat: "single", bench: "single", deadlift: "single" },
  // One weak-point pick per lift (design §5); "none" is the default.
  weakPoints: { squat: "none", bench: "none", deadlift: "none" }
});
const conjWeakOptions = {
  squat: [["none", "No pick"], ["halfway", "Stalls halfway up"], ["forward", "Falling forward"]],
  bench: [["none", "No pick"], ["chest", "Off the chest"], ["lockout", "Lockout / triceps"]],
  deadlift: [["none", "No pick"], ["floor", "Sticking just off the floor"], ["lockout", "Lockout"]]
};
const conjLiftNames = { squat: "squat", bench: "bench", deadlift: "deadlift" };
function conjSettingsKey() {
  let account = "conjugate";
  try { if (typeof journalAccount !== "undefined" && journalAccount) account = journalAccount; } catch { /* journal.js not loaded (harness) */ }
  return `triphasic-conjugate-settings:${account}`;
}
function rpeSettings() {
  const fallback = conjDefaultSettings();
  try {
    if (typeof localStorage === "undefined") return fallback;
    const raw = localStorage.getItem(conjSettingsKey());
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    const cleanMax = value => {
      const number = Number(value);
      return value !== "" && value != null && Number.isFinite(number) && number > 0 && number <= 2000 ? number : "";
    };
    const cleanKind = value => ["single", "3", "5"].includes(value) ? value : "single";
    const cleanWeak = (lift, value) => conjWeakOptions[lift].some(([key]) => key === value) ? value : "none";
    return {
      experience: ["novice", "intermediate", "experienced"].includes(parsed?.experience) ? parsed.experience : fallback.experience,
      gear: { ...fallback.gear, ...(parsed?.gear ?? {}) },
      maxes: { squat: cleanMax(parsed?.maxes?.squat), bench: cleanMax(parsed?.maxes?.bench), deadlift: cleanMax(parsed?.maxes?.deadlift) },
      maxKinds: { squat: cleanKind(parsed?.maxKinds?.squat), bench: cleanKind(parsed?.maxKinds?.bench), deadlift: cleanKind(parsed?.maxKinds?.deadlift) },
      weakPoints: { squat: cleanWeak("squat", parsed?.weakPoints?.squat), bench: cleanWeak("bench", parsed?.weakPoints?.bench), deadlift: cleanWeak("deadlift", parsed?.weakPoints?.deadlift) }
    };
  } catch { return fallback; }
}
function rpeSaveSettings(settings) {
  try {
    if (typeof localStorage !== "undefined") localStorage.setItem(conjSettingsKey(), JSON.stringify(settings));
  } catch { /* storage unavailable — settings stay at defaults */ }
}
// The setup panel's equipment labels for this template (app.js falls
// back to the RPE template's list when a module does not define this).
const templateGearLabels = { cables: "Cable machine", dipBars: "Dip bars", stabilityBall: "Stability ball", kettlebells: "Kettlebells", treadmill: "Treadmill", bands: "Resistance bands", pullUp: "Pull-up bar", plyoBox: "Plyo box", medBalls: "Medicine balls" };

// The member's effective best for one lift: the entered number when it
// was a single, or the app's conversion of a hard set of 3 (~90%) or 5
// (~85%) — an estimate, and labelled one wherever it is shown (§10).
// Rounded to the nearest 5 lb, the loadable increment. Null when the
// lift has no entered best yet.
function conjEffectiveMax(settings, lift) {
  const entered = Number(settings?.maxes?.[lift]);
  if (!Number.isFinite(entered) || entered <= 0) return null;
  const kind = settings?.maxKinds?.[lift] ?? "single";
  const factor = kind === "3" ? 1 / 0.9 : kind === "5" ? 1 / 0.85 : 1;
  return Math.max(5, Math.round(entered * factor / 5) * 5);
}
function conjEffectiveMaxes(settings) {
  const maxes = {};
  for (const lift of ["squat", "bench", "deadlift"]) {
    const value = conjEffectiveMax(settings, lift);
    if (value !== null) maxes[lift] = value;
  }
  return maxes;
}

// ---- Program skeleton ------------------------------------------------------

// The plain-language day layer (design §1A — the harness pins these
// strings verbatim): members see the plain name first, the method's
// term as the subtitle, and the one-line description under it. The
// fifth entry is the optional Extra Work Day (§8), which lives on the
// Conditioning tab — it is not a session slot and never blocks the
// four-day rotation.
const conjDayInfo = [
  { key: "heavy-legs", name: "Heavy Day: Legs", subtitle: "Max Effort Lower", tip: "conj-me",
    description: "Build up to the heaviest clean squat or deadlift variation you can lift today — then train the muscles that make it stronger." },
  { key: "heavy-press", name: "Heavy Day: Press", subtitle: "Max Effort Upper", tip: "conj-me",
    description: "Build up to the heaviest clean press you can lift today — then train the arms and back that drive it." },
  { key: "speed-legs", name: "Speed Day: Legs", subtitle: "Dynamic Effort Lower", tip: "conj-de",
    description: "Lighter squats and deadlifts moved as fast as you can — this is how heavy weight learns to move." },
  { key: "speed-press", name: "Speed Day: Press", subtitle: "Dynamic Effort Upper", tip: "conj-de",
    description: "Lighter bench presses moved as fast as you can, in lots of short sets." },
  { key: "extra-work", name: "Extra Work Day", subtitle: "GPP / Conditioning", tip: "conj-gpp", optional: true,
    description: "Easy carries and light work that build fitness and help you recover between the heavy days. Nothing here is heavy." }
];
// The shared template interface name (app.js renders the history
// titles from it): the conjugate day titles by day-type key.
const rpeAnchorTitles = Object.fromEntries(conjDayInfo.slice(0, 4).map(day => [day.key, day.name]));
const rpeBandLabels = { high: "HIGH", mid: "MID", low: "LOW" };
// The explainers (design §1A — final wording, pinned by the harness).
// app.js merges these into its shared infoTips map when this module
// is the loaded one; the "i" buttons ride in the session text the
// module builds, at the surfaces §1A names.
const conjInfoTips = {
  "conj-me": { title: "Max Effort",
    body: "Heavy work: you add weight set by set until you reach the heaviest clean lift you can do today. That's what builds top-end strength." },
  "conj-de": { title: "Dynamic Effort / speed work",
    body: "Speed work: lighter weights lifted as fast as you can. Moving light weight fast is what makes heavy weight move later." },
  "conj-topset": { title: "Top set",
    body: "Your heaviest clean set of the day — the one that counts. Everything before it is the build-up." },
  "conj-ramp": { title: "Work up / ramp",
    body: "Adding weight a set at a time toward your top set, in smaller jumps the heavier it gets, so you don't spend your strength on the way up." },
  "conj-variation": { title: "Variation",
    body: "A close cousin of a main lift — a squat onto a box instead of a regular squat, say. It changes every week, so you never stall on the same lift." },
  "conj-accessory": { title: "Accessory",
    body: "Support exercises done after the main lift. They build the muscles the main lift depends on — most of your training volume lives here." },
  "conj-weakpoint": { title: "Weak point",
    body: "The spot in a lift where you usually stall — stuck halfway up in a squat, or stuck near the top of a deadlift. Pick yours and the program gives it extra work, first in line." },
  "conj-bands": { title: "Bands / accommodating resistance",
    body: "Bands make the weight heavier as you lift — lighter at the bottom, heavier at the top — so you learn to keep pushing through the whole lift." },
  "conj-gpp": { title: "GPP",
    body: "General fitness work: carries and easy conditioning. It builds the engine that lets you recover between hard days." }
};
// An info-"i" button for a conjugate tip, when the shared shell is
// present to render it (the module-only harness has no shell — the
// session text is built without buttons there, and the UI suite pins
// their presence in the real page).
const conjInfoBtn = tip => typeof infoButtonHTML === "function" ? ` ${infoButtonHTML(tip)}` : "";

const weeks = Array.from({ length: 8 }, (_, index) => {
  if (index === 7) return { phase: "Test week",
    focus: "Test week: the block's receipt. Squat, bench and deadlift top singles inside the normal day shapes, accessories at half volume — the tested numbers seed the next block's speed waves." };
  if (index === 6) return { phase: "Week 7 · Sharpen",
    focus: "Volume and loads hold — no new movements the week before tests. The ME lift still rotates; the speed work runs short and sharp." };
  const wave = index < 3 ? "First wave" : "Second wave";
  return { phase: `${wave} · Week ${index + 1}`,
    focus: index < 3
      ? "Heavy days chase a top set on a fresh variation; speed days run the wave's percentages as fast as the bar will move. Accessories rotate with the block."
      : "The second wave: same shape, the accessory slots rotate to the next movement in each family, and the speed percentages climb again." };
});
const phases = [
  { name: "First wave · Weeks 1–3", style: "strength", start: 0, end: 3 },
  { name: "Second wave · Weeks 4–6", style: "strength", start: 3, end: 6 },
  { name: "Sharpen · Week 7", style: "strength", start: 6, end: 7 },
  { name: "Test week · Week 8", style: "unloading", start: 7, end: 8 }
];
const phaseGroups = [["Tempered · Weeks 1–8", phases]];
const unloadWeek = -1;
const isPowerWeek = () => false;
const legacyUnload = () => false;
const progressLifts = [["conj-box-squat", 0], ["conj-floor-press", 1], ["conj-test-deadlift", 2]];

const days = [
  { name: "Heavy Day: Legs", when: "Day 1 · Mon", short: "Heavy Legs", label: "Heavy · Legs" },
  { name: "Heavy Day: Press", when: "Day 2 · Wed", short: "Heavy Press", label: "Heavy · Press" },
  { name: "Speed Day: Legs", when: "Day 3 · Fri", short: "Speed Legs", label: "Speed · Legs" },
  { name: "Speed Day: Press", when: "Day 4 · Sat", short: "Speed Press", label: "Speed · Press" }
];

const startingLoads = {
  "conj-box-squat": "Work up by feel — the ramp starts near 40% of the top you expect today",
  "conj-deficit-deadlift": "Work up by feel — the ramp starts near 40% of the top you expect today",
  "conj-good-morning": "Work up by feel — good mornings stay honest: strict form, never a single",
  "conj-front-squat": "Work up by feel — the ramp starts near 40% of the top you expect today",
  "conj-pin-squat": "Work up by feel — every rep starts from a dead stop on the pins",
  "conj-rack-pull": "Work up by feel — the ramp starts near 40% of the top you expect today",
  "conj-good-morning-wide": "Work up by feel — good mornings stay honest: strict form, never a single",
  "conj-floor-press": "Work up by feel — the ramp starts near 40% of the top you expect today",
  "conj-close-grip-bench": "Work up by feel — the ramp starts near 40% of the top you expect today",
  "conj-pin-press": "Work up by feel — every rep starts from a dead stop on the pins",
  "conj-incline-press": "Work up by feel — the ramp starts near 40% of the top you expect today",
  "conj-board-press": "Work up by feel — the ramp starts near 40% of the top you expect today",
  "conj-paused-bench": "Work up by feel — a full 3-second pause on every rep",
  "conj-close-grip-incline": "Work up by feel — the ramp starts near 40% of the top you expect today",
  "conj-test-squat": "Work up by feel — test day: the ramp finds the number",
  "conj-test-bench": "Work up by feel — test day: the ramp finds the number",
  "conj-test-deadlift": "Work up by feel — test day: the ramp finds the number",
  "conj-speed-box-squat": "Enter your best squat so far in Your plan setup to get wave loads — until then, a load you can move fast on every rep",
  "conj-speed-deadlift": "Enter your best deadlift so far in Your plan setup to get wave loads — until then, a load you can move fast on every rep",
  "conj-speed-bench": "Enter your best bench so far in Your plan setup to get wave loads — until then, a load you can move fast on every rep",
  "conj-rdl": "Start light — a load you could lift for 10 clean reps",
  "conj-block-pull": "Start light — a load you could lift for 10 clean reps",
  "conj-gm-reps": "Start very light — good mornings for reps are a form lift first",
  "conj-pull-through": "Start about 40 lb on the stack",
  "conj-db-rdl": "Start about 45 lb per hand",
  "conj-cable-row": "Start about 80 lb on the stack",
  "conj-pulldown": "Start about 90 lb on the stack",
  "conj-pallof": "Start about 20 lb on the stack",
  "conj-cable-crunch": "Start about 40 lb on the stack"
};

// ---- Exercise factories (same shape as the other program modules) ---------

function lift(id, name, sets, target, unit, detail, perSide = false, cap = null, extras = {}) {
  return { id, name, sets, target, unit, detail, perSide, weighted: true, perHand: false, cap, ...extras };
}
function item(id, name, sets, target, unit, detail, perSide = false, extras = {}) {
  return { id, name, sets, target, unit, detail, perSide, weighted: false, perHand: false, cap: null, ...extras };
}

// ---- Rotation / history helpers -------------------------------------------

function conjJournalSessions() {
  try { return typeof state !== "undefined" && state?.sessions ? state.sessions : {}; }
  catch { return {}; }
}
function conjSlotBefore(key, week, day) {
  const [w, d] = key.split("-").map(Number);
  return w < week || (w === week && d < day);
}
// Logged rows for one exercise in a record, in set order — EXACT-key,
// like the other templates: a primary exercise reads only its own
// rows, an Alternatives swap (exercise.logKey) only the variation's.
// A record's rows can sit in an array or an index-keyed object
// (writeSetField creates the object shape; a sync round-trip can
// hand either back), so both shapes are read.
function conjLoggedRows(record, exercise) {
  const key = typeof exercise === "string" ? exercise : (exercise?.logKey ?? exercise?.id);
  const rows = [];
  for (const [logKey, sets] of Object.entries(record?.sets ?? {})) {
    if (logKey !== key || !sets) continue;
    const entries = Array.isArray(sets)
      ? sets.map((set, index) => [index, set])
      : Object.entries(sets).map(([index, set]) => [Number(index), set]);
    for (const [index, set] of entries) if (set) rows.push({ ...set, index });
  }
  return rows.sort((a, b) => a.index - b.index);
}

// ---- The pre-workout check-in, scoring caps, localized fatigue ------------
//
// The same Adaptive Readiness machinery as the RPE template (its v5),
// with the same named provisional constants — what differs is only
// what the band is allowed to touch (design §6, Option B): nothing in
// the skeleton, accessory easings and pain swaps only.

const conjCheckinCaps = { energyLow: 2, sorenessHigh: 9, workdayExtreme: 10 };
const conjCheckinBands = { highAt: 21, midAt: 13 };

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
  let band = score >= conjCheckinBands.highAt ? "high" : score >= conjCheckinBands.midAt ? "mid" : "low";
  // Novice honesty guard: an exact boundary score deploys the lower band.
  if (experience === "novice" && (score === conjCheckinBands.highAt || score === conjCheckinBands.midAt)) {
    band = band === "high" ? "mid" : "low";
  }
  const capsFired = [];
  if (band === "high") {
    if (Number(checkin.energy) <= conjCheckinCaps.energyLow) capsFired.push(`energy ${checkin.energy}`);
    if (Number(checkin.soreness) >= conjCheckinCaps.sorenessHigh) capsFired.push(`soreness ${checkin.soreness}`);
    if (Number(checkin.workdayRpe) === conjCheckinCaps.workdayExtreme) capsFired.push(`workday ${checkin.workdayRpe}`);
    if (capsFired.length) band = "mid";
  }
  return { score, band, capsFired };
}

// Localized fatigue: the same nine areas as the other templates, each
// mapped to the movement-pattern slot(s) it can ease. On this template
// the slots tag the ME/DE main work and the accessory families alike;
// which entries an easing may touch is decided by role in the planner
// below (sore never reaches the main work; pain can swap it).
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

// The Option B advisory (design §6 — verbatim): extreme inputs on an
// ME day raise this prompt. Advice, stamped in the why-line, never a
// forced downgrade.
const conjAdvisory = "Rough day on paper. The ramp will tell the truth — shut it down early if the warm-ups feel heavy.";
function conjExtremeDay(checkin) {
  return !!checkin && (Number(checkin.soreness) >= 9 || Number(checkin.workdayRpe) === 10);
}
function conjIsMeDay(weekIndex, dayIndex) {
  return dayIndex <= 1 || (weekIndex === 7 && dayIndex === 2);
}

// ---- The ME rotation (design §3) -------------------------------------------
//
// No variation repeats in the 8 weeks; Week 8 replaces the rotation
// with the tests (§4). `target` is the tabled top-set target for an
// Experienced profile; the tier caps in conjTopTarget reshape it for
// Intermediate (§10). `maxLift` / `maxFactor` seed the expected top
// from the member's entered bests when the variation has no history.
// `slot` is the fatigue slot the variation answers to; `safeties`
// carries the alone-training setup line the variation needs (§1).

const conjMeLower = [
  { id: "conj-box-squat", name: "Box squat", target: 1, slot: "squat", maxLift: "squat", maxFactor: 1.0,
    cue: "Squat onto a parallel box — sit back, pause on the box, and drive up without rocking.",
    safeties: "Set the rack safeties just under the box height before the first work-up set." },
  { id: "conj-deficit-deadlift", name: "Deficit deadlift", target: 1, slot: "hinge", maxLift: "deadlift", maxFactor: 0.9,
    cue: "Deadlift standing on a plate or low block (~1–2 in) — a longer pull that builds power off the floor." },
  { id: "conj-good-morning", name: "Good morning", target: 3, gm: true, slot: "hinge", maxLift: "squat", maxFactor: 0.5,
    cue: "Barbell good morning, strict — hinge with a flat back and soft knees. Good mornings are never singled: the top set is a heavy set of reps, always.",
    safeties: "Set the rack safeties at hip height before the first work-up set — a good morning you can't finish gets set down, never folded under." },
  { id: "conj-front-squat", name: "Barbell front squat", target: 1, slot: "squat", maxLift: "squat", maxFactor: 0.8,
    cue: "Front squat in a comfortable rack position — upright torso, honest depth.",
    safeties: "Set the rack safeties just below your bottom position before the first work-up set." },
  { id: "conj-pin-squat", name: "Squat to pins", target: 1, slot: "squat", maxLift: "squat", maxFactor: 0.9,
    cue: "Squat to pins set just below parallel (Anderson-style) — every rep starts from a dead stop on the pins.",
    safeties: "The pins ARE the safeties here: set them just below parallel before the first work-up set and start every rep from them." },
  { id: "conj-rack-pull", name: "Rack pull", target: 1, slot: "hinge", maxLift: "deadlift", maxFactor: 1.05,
    cue: "Rack pull from pins just below the knee — lockout strength. (Sumo deadlift waits in Alternatives if that's your stance.)",
    safeties: "Set the pins just below the knee before the first work-up set." },
  { id: "conj-good-morning-wide", name: "Wide-stance good morning", target: 3, gm: true, slot: "hinge", maxLift: "squat", maxFactor: 0.5,
    cue: "Good morning from a wide stance, strict — the block's second good-morning angle. Never singled: the top set is a heavy set of reps, always.",
    safeties: "Set the rack safeties at hip height before the first work-up set — a good morning you can't finish gets set down, never folded under." },
  { id: "conj-test-squat", name: "Back squat", target: 1, test: true, slot: "squat", maxLift: "squat", maxFactor: 1.0,
    cue: "Test day — the back squat itself, measured. Work up to one true top single under the same shutdown rules.",
    safeties: "Set the rack safeties just below your bottom position before the first work-up set." }
];
const conjMeUpper = [
  { id: "conj-floor-press", name: "Barbell floor press", target: 1, slot: "press", maxLift: "bench", maxFactor: 0.95,
    cue: "Floor press — alone-safe by design: the floor is the safety. Pause with the upper arms on the floor, then press." },
  { id: "conj-close-grip-bench", name: "Close-grip bench press", target: 1, slot: "press", maxLift: "bench", maxFactor: 0.9,
    cue: "Close-grip bench press — hands just inside shoulder width; triceps strength that carries to the bench.",
    safeties: "Bench variations need the rack safeties set (or a spotter) before the first work-up set — no max press alone without them." },
  { id: "conj-pin-press", name: "Pin press", target: 1, slot: "press", maxLift: "bench", maxFactor: 0.9,
    cue: "Pin press from pins at chest level — every rep starts from a dead stop on the pins. Alone-safe in the rack.",
    safeties: "The pins ARE the safeties here: set them at chest level before the first work-up set and start every rep from them." },
  { id: "conj-incline-press", name: "Barbell incline press", target: 1, slot: "press", maxLift: "bench", maxFactor: 0.8,
    cue: "Barbell incline press — upper chest and shoulders from a different angle.",
    safeties: "Bench variations need the rack safeties set (or a spotter) before the first work-up set — no max press alone without them." },
  { id: "conj-board-press", name: "Board press", target: 1, slot: "press", maxLift: "bench", maxFactor: 1.05,
    cue: "Board press — a stack of books or a foam block on the chest stands in for boards (or use a second pin height). Lockout overload.",
    safeties: "Bench variations need the rack safeties set (or a spotter) before the first work-up set — no max press alone without them." },
  { id: "conj-paused-bench", name: "Paused bench press", target: 1, slot: "press", maxLift: "bench", maxFactor: 0.95,
    cue: "Bench press with a full 3-second pause on the chest — honest strength, no bounce.",
    safeties: "Bench variations need the rack safeties set (or a spotter) before the first work-up set — no max press alone without them." },
  { id: "conj-close-grip-incline", name: "Close-grip incline press", target: 3, slot: "press", maxLift: "bench", maxFactor: 0.75,
    cue: "Close-grip incline press — a rep-max week before the tests. (Heavy dumbbell bench waits in Alternatives.)",
    safeties: "Bench variations need the rack safeties set (or a spotter) before the first work-up set — no max press alone without them." },
  { id: "conj-test-bench", name: "Barbell bench press", target: 1, test: true, slot: "press", maxLift: "bench", maxFactor: 1.0,
    cue: "Test day — the bench press itself, measured. Work up to one true top single under the same shutdown rules.",
    safeties: "Bench variations need the rack safeties set (or a spotter) before the first work-up set — no max press alone without them." }
];
const conjTestDeadlift = { id: "conj-test-deadlift", name: "Deadlift", target: 1, test: true, slot: "hinge", maxLift: "deadlift", maxFactor: 1.0,
  cue: "Test day — the deadlift itself, measured. A shorter session shape: warm up and take one true top single under the same shutdown rules." };

// The day's ME row: day 0 reads the Lower rotation, day 1 the Upper,
// and Week 8's Speed Legs slot becomes the deadlift test (§4).
function conjMeRow(weekIndex, dayIndex) {
  if (weekIndex === 7 && dayIndex === 2) return conjTestDeadlift;
  if (dayIndex === 0) return conjMeLower[weekIndex];
  if (dayIndex === 1) return conjMeUpper[weekIndex];
  return null;
}
// The tiered top-set target (§10): Experienced takes the table as
// written; Intermediate caps at a 3RM top set — good mornings at 5RM
// — and never sees a single. Good mornings are never singled at any
// tier (§1). The Week 8 tests are the exception at every tier (§4):
// a test is a true top single, or it produces no best to wave from.
function conjTopTarget(row, experience) {
  if (row.test) return 1;
  if (experience === "intermediate") return row.gm ? 5 : 3;
  return row.target;
}
// The ramp's bar-set count (§5A: capped at ~8 bar sets; Intermediate
// runs the 7-set ramp the budget is costed on).
function conjRampSets(row, experience) {
  if (row.test) return 8;
  if (experience === "experienced") return row.target === 1 ? 9 : 8;
  return 7;
}
function conjMeExercise(row, settings) {
  const target = conjTopTarget(row, settings.experience);
  const topWord = row.gm
    ? `a heavy set of ${target} — good mornings are never singled`
    : target === 1 ? "your top single" : `a top set of ${target}`;
  const detail =
    `${row.cue} Work up in sets of 3–5 at about 40 / 55 / 65 / 75% of the expected top, then ${target === 1 ? "singles" : "sets of " + target} from about 85% — jumps of 5% of the top load or less once past 90%. ` +
    `Rest 60–90 sec between warm-up sets. Rest 2 min between sets from about 85% up. Rest 3 min before the top attempt. The timer allows 3 min for every ramp set; use Ready earlier only when recovered from a lighter warm-up set. ` +
    `Log every bar set; the day ends at ${topWord}: two misses at the same load end the work (no third try), and a grinder counts as the top set and ends it too.` +
    (row.safeties ? ` ${row.safeties}` : "") +
    conjInfoBtn("conj-topset") + conjInfoBtn("conj-ramp") + conjInfoBtn("conj-variation");
  return lift(row.id, row.name, conjRampSets(row, settings.experience), target, "reps", detail, false, null,
    { conjMain: true, conjMe: true, conjTest: row.test === true, conjSlot: row.slot, restSeconds: 180 });
}

// ---- The DE waves (design §2) ----------------------------------------------
//
// Two 3-week waves, then the light Week 7; Week 8 is the test week.
// Percentages are of the member's current best in the competition
// lift and are TOTALS: with the bands tick on, the app shows the
// split — bar weight plus roughly a quarter of the total as band
// tension at the top (§2) — as guidance text, never false precision.

const conjDeLowerWave = [
  { squatPct: 50, squatSets: 12, dlPct: 60, dlSets: 6 },
  { squatPct: 55, squatSets: 10, dlPct: 65, dlSets: 6 },
  { squatPct: 60, squatSets: 8, dlPct: 70, dlSets: 8 },
  { squatPct: 50, squatSets: 12, dlPct: 60, dlSets: 6 },
  { squatPct: 55, squatSets: 10, dlPct: 65, dlSets: 8 },
  { squatPct: 60, squatSets: 8, dlPct: 70, dlSets: 10 },
  { squatPct: 55, squatSets: 8, dlPct: 60, dlSets: 6 },
  null
];
const conjDeUpperWave = [
  { pct: 50, sets: 9 }, { pct: 50, sets: 9 }, { pct: 55, sets: 9 },
  { pct: 50, sets: 9 }, { pct: 50, sets: 9 }, { pct: 55, sets: 9 },
  { pct: 50, sets: 6 }, null
];
const conjRound5 = value => Math.max(5, Math.round(value / 5) * 5);
// The wave load for one speed lift: the straight load, and — with
// bands — the bar load under the ~25%-of-total band guideline.
function conjWaveLoad(pct, max) {
  if (!max) return { total: null, bar: null };
  const total = conjRound5(max * pct / 100);
  return { total, bar: conjRound5(total * 0.75) };
}
function conjDeDetail(kind, pct, sets, reps, max, liftLabel, settings) {
  const wave = conjWaveLoad(pct, max);
  const base = kind === "bench"
    ? `Speed bench — rotate three grips across the sets (close / medium / wide), every rep pressed as fast as you can. `
    : kind === "squat"
      ? `Speed box squat — sit back to the box and drive up as fast as you can, every rep. `
      : `Speed deadlift — every pull as fast as you can off the floor. `;
  const loadText = !wave.total
    ? `The wave calls for ${pct}% of your best ${liftLabel} — enter it in Your plan setup and the load appears here. Until then, use a load you can move fast on every single rep. `
    : settings.gear.bands
      ? `The wave: ${sets} × ${reps} at ${pct}% of your ${max} lb ${liftLabel} best ≈ ${wave.total} lb at the top — about ${wave.bar} lb on the bar + your light bands ≈ ${wave.total} lb at the top. Bands count inside the total, never on top of it. `
      : `The wave: ${sets} × ${reps} at ${pct}% of your ${max} lb ${liftLabel} best ≈ ${wave.total} lb straight weight. `;
  return base + loadText +
    `Rest 60 sec between sets, on the clock. If the bar slows down, the day's speed work is done or the load drops — speed work that isn't fast is just light work.` +
    (settings.gear.bands ? conjInfoBtn("conj-bands") : "");
}
function conjDeExercises(weekIndex, dayIndex, settings) {
  const maxes = conjEffectiveMaxes(settings);
  if (dayIndex === 2) {
    const wave = conjDeLowerWave[weekIndex];
    const squatWave = conjWaveLoad(wave.squatPct, maxes.squat);
    const dlWave = conjWaveLoad(wave.dlPct, maxes.deadlift);
    return [
      lift("conj-speed-box-squat", "Speed box squat", wave.squatSets, 2, "reps",
        conjDeDetail("squat", wave.squatPct, wave.squatSets, 2, maxes.squat ?? null, "squat", settings),
        false, null, { conjMain: true, conjDe: true, conjSlot: "squat", low: (settings.gear.bands ? squatWave.bar : squatWave.total) ?? undefined }),
      lift("conj-speed-deadlift", "Barbell speed deadlift", wave.dlSets, 1, "reps",
        conjDeDetail("deadlift", wave.dlPct, wave.dlSets, 1, maxes.deadlift ?? null, "deadlift", settings),
        false, null, { conjMain: true, conjDe: true, conjSlot: "hinge", low: (settings.gear.bands ? dlWave.bar : dlWave.total) ?? undefined })
    ];
  }
  if (weekIndex === 7) {
    // Week 8's Speed Press slot: light speed/technique work at 50%,
    // or skipped at no cost (§4) — the session itself is optional.
    const wave = conjWaveLoad(50, maxes.bench ?? null);
    return [lift("conj-speed-bench", "Speed bench press", 6, 3, "reps",
      conjDeDetail("bench", 50, 6, 3, maxes.bench ?? null, "bench", settings),
      false, null, { conjMain: true, conjDe: true, conjSlot: "press", low: (settings.gear.bands ? wave.bar : wave.total) ?? undefined })];
  }
  const wave = conjDeUpperWave[weekIndex];
  const benchWave = conjWaveLoad(wave.pct, maxes.bench ?? null);
  return [lift("conj-speed-bench", "Speed bench press", wave.sets, 3, "reps",
    conjDeDetail("bench", wave.pct, wave.sets, 3, maxes.bench ?? null, "bench", settings),
    false, null, { conjMain: true, conjDe: true, conjSlot: "press", low: (settings.gear.bands ? benchWave.bar : benchWave.total) ?? undefined })];
}

// ---- Accessories: the repetition method (design §5) ------------------------
//
// Four slots a day in the method's families, authored in the §5A pair
// order (the shell pairs consecutive accessories A/B; abs are always
// the B side of the final pair). Loads are moderate — RPE 7–8 work
// under a cap of 8 — and the standard machinery (per-set logging, the
// % table, recommendations, Alternatives) drives them. Weeks 1–3 run
// each family's first movement, Weeks 4–6 rotate to the next, Week 7
// holds, Week 8 halves the volume (§5).

const conjAccessoryCap = 8;
const conjFamilies = {
  pcHeavy: [
    { id: "conj-rdl", name: "Barbell Romanian deadlift" },
    { id: "conj-gm-reps", name: "Good morning" },
    { id: "conj-block-pull", name: "Barbell block pull" }
  ],
  pcRep: [
    { id: "conj-pull-through", name: "Cable pull-through", needs: "cables" },
    { id: "conj-db-rdl", name: "Dumbbell Romanian deadlift", perHand: true },
    { id: "conj-nordic", name: "Nordic curl negatives", weighted: false },
    { id: "conj-sb-curl", name: "Stability-ball hamstring curl", needs: "stabilityBall", weighted: false },
    { id: "conj-sb-extension", name: "Stability-ball back extension", needs: "stabilityBall", weighted: false }
  ],
  singleLeg: [
    { id: "conj-rev-lunge", name: "Dumbbell reverse lunge", perHand: true, perSide: true },
    { id: "conj-split-squat", name: "Dumbbell split squat", perHand: true, perSide: true },
    { id: "conj-step-up", name: "Low dumbbell step-up", perHand: true, perSide: true },
    { id: "conj-sl-rdl", name: "Single-leg Romanian deadlift", perSide: true }
  ],
  tricepsHeavy: [
    { id: "conj-cg-bench-acc", name: "Close-grip bench press" },
    { id: "conj-pushdown", name: "Cable pushdown", needs: "cables" },
    { id: "conj-db-extension", name: "Dumbbell floor extension", perHand: true },
    { id: "conj-dips", name: "Dips", needs: "dipBars", weighted: false }
  ],
  tricepsRep: [
    { id: "conj-pushdown", name: "Cable pushdown", needs: "cables" },
    { id: "conj-band-pushdown", name: "Band pushdown", needs: "bands", weighted: false },
    { id: "conj-db-extension", name: "Dumbbell floor extension", perHand: true },
    { id: "conj-dips", name: "Dips", needs: "dipBars", weighted: false }
  ],
  lats: [
    // The pull-up bar tick leads the menu (the RPE template's v3
    // rule): ticked, pull-ups and chin-ups deploy as the slot's
    // movement; unticked, the walk falls through to the barbell row.
    { id: "conj-pull-up", name: "Pull-up", needs: "pullUp", weighted: false },
    { id: "conj-bb-row", name: "Barbell row" },
    { id: "conj-chin-up", name: "Chin-up", needs: "pullUp", weighted: false },
    { id: "conj-db-row", name: "One-arm dumbbell row", perSide: true },
    { id: "conj-cable-row", name: "Seated cable row", needs: "cables" },
    { id: "conj-pulldown", name: "Cable lat pulldown", needs: "cables" }
  ],
  upperBack: [
    { id: "conj-face-pull", name: "Cable face pull", needs: "cables" },
    { id: "conj-cs-row", name: "Chest-supported dumbbell row", perHand: true },
    { id: "conj-pull-apart", name: "Band pull-apart", needs: "bands", weighted: false },
    { id: "conj-rear-delt", name: "Rear-delt raise", perHand: true }
  ],
  shoulders: [
    { id: "conj-db-press", name: "Dumbbell overhead press", perHand: true },
    { id: "conj-landmine", name: "Landmine press", perSide: true },
    { id: "conj-lat-raise", name: "Lateral raise", perHand: true }
  ],
  glutes: [
    { id: "conj-hip-thrust", name: "Hip thrust" },
    { id: "conj-pull-through", name: "Cable pull-through", needs: "cables" },
    { id: "conj-glute-bridge", name: "Barbell glute bridge" },
    { id: "conj-band-abduction", name: "Banded abduction", needs: "bands", weighted: false }
  ],
  abs: [
    { id: "conj-cable-crunch", name: "Standing cable crunch", needs: "cables" },
    { id: "conj-pallof", name: "Pallof press" },
    { id: "conj-dead-bug", name: "Dead bug", weighted: false, perSide: true },
    { id: "conj-sb-rollout", name: "Stability-ball rollout", needs: "stabilityBall", weighted: false },
    { id: "conj-knee-raise", name: "Hanging knee raise", needs: "pullUp", weighted: false },
    { id: "conj-plank", name: "Plank", weighted: false, unit: "sec", target: 30 }
  ]
};
// The slot layout per day (§5), in §5A pair order: [family, sets,
// target, fatigue slot]. Abs close every day.
const conjDaySlots = [
  [["pcHeavy", 4, 6, "hinge"], ["singleLeg", 3, 8, "squat"], ["pcRep", 4, 10, "hinge"], ["abs", 3, 10, "finisher"]],
  [["tricepsHeavy", 4, 8, "press"], ["lats", 4, 10, "pull"], ["upperBack", 3, 13, "pull"], ["abs", 3, 10, "finisher"]],
  [["pcRep", 4, 10, "hinge"], ["singleLeg", 3, 8, "squat"], ["glutes", 3, 12, "hinge"], ["abs", 3, 10, "finisher"]],
  [["tricepsRep", 4, 12, "press"], ["shoulders", 3, 10, "press"], ["lats", 4, 10, "pull"], ["abs", 3, 10, "finisher"]]
];
// Accessory rotation index (§5): Weeks 1–3 the family's first
// movement, Weeks 4–6 the next, then held through the tests.
const conjRotationIndex = weekIndex => weekIndex < 3 ? 0 : 1;
// Pick a family's movement for the week: start at the rotation index
// and walk forward (wrapping) to the first movement whose equipment
// the profile has. Every family carries a no-gear movement, so a pick
// always lands.
function conjFamilyPick(family, weekIndex, settings, forcedId = null) {
  const menu = conjFamilies[family];
  if (forcedId) {
    const forced = menu.find(entry => entry.id === forcedId);
    if (forced && (!forced.needs || settings.gear[forced.needs])) return forced;
  }
  const start = conjRotationIndex(weekIndex) % menu.length;
  for (let step = 0; step < menu.length; step++) {
    const entry = menu[(start + step) % menu.length];
    if (!entry.needs || settings.gear[entry.needs]) return entry;
  }
  return menu[menu.length - 1];
}
// Abs rotate daily through the menu (§5): the day count picks the
// movement, gear-gated the same way.
function conjAbsPick(weekIndex, dayIndex, settings) {
  const menu = conjFamilies.abs;
  const start = (weekIndex * 4 + dayIndex) % menu.length;
  for (let step = 0; step < menu.length; step++) {
    const entry = menu[(start + step) % menu.length];
    if (!entry.needs || settings.gear[entry.needs]) return entry;
  }
  return menu[menu.length - 1];
}
// Weak-point emphasis (design §5): the pick never removes a slot
// family — it forces which movement a slot leads with, moves that
// slot first in line where the table says it leads, and adds one
// extra targeted set on the relevant days. Returns per-slot
// overrides keyed by day slot index: {force, sets, first}.
function conjWeakEmphasis(settings, dayIndex) {
  const weak = settings.weakPoints;
  const emphasis = {};
  if (dayIndex === 0 || dayIndex === 2) {
    if (weak.deadlift === "floor") {
      // Heavy Legs: PC-heavy leads with the RDL. Speed Legs: the
      // repetition slot leads with the dumbbell RDL.
      emphasis[0] = dayIndex === 0 ? { force: "conj-rdl", sets: 1 } : { force: "conj-db-rdl", sets: 1 };
    }
    if (weak.deadlift === "lockout") {
      // Heavy Legs: PC-heavy leads with the block pull. Speed Legs:
      // glute work leads the day.
      if (dayIndex === 0) emphasis[0] = { force: "conj-block-pull", sets: 1 };
      else emphasis[2] = { force: "conj-hip-thrust", sets: 1, first: true };
    }
  }
  if (dayIndex === 0) {
    if (weak.squat === "halfway") emphasis[1] = { force: "conj-step-up", sets: 1, first: true };
    if (weak.squat === "forward") emphasis[1] = { force: "conj-split-squat", sets: 1, first: true };
  }
  if (dayIndex === 1 || dayIndex === 3) {
    if (weak.bench === "chest") {
      // Paused/DB pressing leads the pressing slot; the lats slot
      // gains the extra set (chest + lat volume).
      emphasis[0] = { force: "conj-db-bench" };
      emphasis[dayIndex === 1 ? 1 : 2] = { sets: 1 };
    }
    if (weak.bench === "lockout") {
      // The heavy triceps slot goes first (it already leads) and
      // gains a set, on both press days.
      emphasis[0] = { sets: 1, first: true };
    }
  }
  return emphasis;
}
// The pressing accessory the bench "off the chest" pick leads with —
// not a triceps-family movement, so it is built directly.
const conjDbBenchAcc = { id: "conj-db-bench", name: "Dumbbell bench press", perHand: true };

function conjAccessoryExercise(entry, sets, target, slot, restText, extra = {}) {
  const unit = entry.unit ?? (entry.perSide ? "reps/side" : "reps");
  const doseTarget = entry.target ?? target;
  const detail = entry.id === "conj-plank"
    ? `Accessory work — moderate loads, clean reps, every set at RPE 8 or under. Hold the plank tall and tight. ${restText}`
    : `Accessory work — moderate loads, clean reps, every set at RPE 8 or under. ${restText}`;
  if (entry.weighted === false) {
    return item(entry.id, entry.name, sets, doseTarget, unit, detail, entry.perSide === true,
      { conjSlot: slot, ...extra });
  }
  return lift(entry.id, entry.name, sets, doseTarget, unit, detail, entry.perSide === true,
    conjAccessoryCap, { perHand: entry.perHand === true, conjSlot: slot, ...extra });
}
// Build one day's accessory entries in pair order, with weak-point
// emphasis applied and the §5A rest text stamped by final position:
// 60 sec between movements inside a pair, 45–60 sec in the final
// pair (accessory + abs).
function conjAccessoryEntries(weekIndex, dayIndex, settings) {
  const testWeek = weekIndex === 7;
  const emphasis = conjWeakEmphasis(settings, dayIndex);
  const slots = conjDaySlots[dayIndex].map(([family, sets, target, slot], index) => {
    const over = emphasis[index] ?? {};
    let entry;
    if (over.force === "conj-db-bench") entry = conjDbBenchAcc;
    else if (family === "abs") entry = conjAbsPick(weekIndex, dayIndex, settings);
    else entry = conjFamilyPick(family, weekIndex, settings, over.force ?? null);
    let finalSets = sets + (over.sets ?? 0);
    if (testWeek) finalSets = Math.max(1, Math.ceil(finalSets / 2));
    return { entry, sets: finalSets, target, slot, first: over.first === true, family };
  });
  // A "leads" pick moves its slot to the front of the accessory
  // order; abs always close the day (§5A: abs are the final pair's
  // B side, never their own block).
  const lead = slots.filter(slot => slot.first && slot.family !== "abs");
  const rest = slots.filter(slot => !slot.first && slot.family !== "abs");
  const abs = slots.filter(slot => slot.family === "abs");
  const ordered = [...lead, ...rest, ...abs];
  return ordered.map((slot, index) => {
    const finalPair = index >= ordered.length - 2;
    const restText = finalPair
      ? "Rest 45–60 sec between movements in this final pair."
      : "Rest 60 sec between movements — alternate the pair, one set each.";
    const extra = {};
    if (index === 0) extra.infoAccessory = true;
    if (testWeek && dayIndex === 3) extra.optional = true;
    const ex = conjAccessoryExercise(slot.entry, slot.sets, slot.target, slot.slot, restText, extra);
    if (extra.infoAccessory) ex.detail += conjInfoBtn("conj-accessory");
    if (extra.optional) ex.optional = true;
    return { ex, role: "accessory", slot: slot.slot };
  });
}

// ---- Session construction ---------------------------------------------------

const conjWarmups = {
  heavy: "About 3 minutes of easy movement — treadmill walk or marching in place — then empty-bar sets of today's lift before the ramp starts.",
  speed: "About 3 minutes of easy movement, then 4 quick ramp sets up to the wave weight — the speed work starts fast, not cold.",
  test: "About 3 minutes of easy movement, then empty-bar sets and a careful ramp — today is a test day, and a fresh lifter is the whole point."
};
// §5A day totals (Intermediate / Experienced): the prescribed rests
// are what make these numbers; the harness pins both.
function conjDuration(weekIndex, dayIndex, settings) {
  const experienced = settings.experience === "experienced";
  if (weekIndex === 7) return dayIndex === 3 ? 30 : 43;
  if (dayIndex === 0) return experienced ? 54 : 47;
  if (dayIndex === 1) return experienced ? 50 : 45;
  if (dayIndex === 2) return [51, 47, 44, 51, 47, 44, 44][weekIndex];
  return 41;
}
function conjPickerRange(weekIndex, dayIndex) {
  if (weekIndex === 7) return dayIndex === 3 ? "30" : "43";
  return ["47–54", "45–50", "44–51", "41"][dayIndex];
}
// The raw deployed entries for a day (builders only, before any
// check-in adaptation) — shared by getSession and the deploy planner
// so both see the same session. Option B: the band is not an input;
// the skeleton is the same at every band.
function conjSessionBuild(weekIndex, dayIndex, settings) {
  const entries = [];
  if (dayIndex <= 1 || (weekIndex === 7 && dayIndex === 2)) {
    const row = conjMeRow(weekIndex, dayIndex);
    entries.push({ ex: conjMeExercise(row, settings), role: "main", slot: row.slot });
  } else {
    for (const ex of conjDeExercises(weekIndex, dayIndex, settings)) {
      entries.push({ ex, role: "main", slot: ex.conjSlot });
    }
  }
  entries.push(...conjAccessoryEntries(weekIndex, dayIndex, settings));
  return { settings, entries };
}

// ---- Check-in adaptations — Option B (design §6) ---------------------------
//
// The preserve-first hierarchy of the other templates, fenced to
// where Option B allows it: sore flags ease ACCESSORIES ONLY (cap −1,
// then cap −1 and −1 set, then — on a LOW day — substitute the
// gentlest alternative; a sore slot is never removed). Pain flags can
// reach any entry: an accessory swaps to its gentlest alternative or
// is removed, and the ME variation or DE lift swaps to its first
// Alternatives option (authored as the pain swap) — or is removed
// when it has none — always with the stop-and-reassess note.

function conjGentlestAlternative(exercise) {
  if (typeof swapChoices !== "function") return null;
  const activeKey = exercise?.logKey ?? exercise?.id;
  const visible = swapChoices(exercise).filter(option =>
    typeof swapOptionVisible !== "function" || swapOptionVisible(option, activeKey));
  const bodyweight = visible.filter(option => option.weighted === false);
  return bodyweight.length ? bodyweight[bodyweight.length - 1] : null;
}
function conjApplySlotAction(entry, action) {
  const exercise = entry.ex;
  const step = Number(action?.step);
  if (step === 4) return null;
  if (step === 3) {
    if (action?.kind === "pain" && entry.role === "main") {
      // The ME/DE pain swap: the variation's first Alternatives
      // option, carrying the day's sets and target with it.
      if (typeof swapChoices !== "function") return null;
      const activeKey = exercise?.logKey ?? exercise?.id;
      const visible = swapChoices(exercise).filter(option =>
        typeof swapOptionVisible !== "function" || swapOptionVisible(option, activeKey));
      if (!visible.length) return null;
      const swap = visible[0];
      return { ...swap, detail: `${swap.detail} Pain swap — this replaces the ${exercise.name.toLowerCase()} today: stop and reassess, and end the session if the pain persists or sharpens.` };
    }
    const gentlest = conjGentlestAlternative(exercise);
    if (!gentlest) return action?.kind === "pain" ? null : exercise;
    if (action?.kind === "pain") {
      return { ...gentlest, detail: `${gentlest.detail} Pain swap — this replaces the ${exercise.name.toLowerCase()} today: stop and reassess, and end the session if the pain persists or sharpens.` };
    }
    return gentlest;
  }
  if (step === 1 || step === 2) {
    let next = exercise;
    if (Number.isFinite(next.cap) && next.cap > 6) next = { ...next, cap: next.cap - 1 };
    if (step === 2 && next.sets > 1) next = { ...next, sets: next.sets - 1 };
    return next;
  }
  return exercise;
}
function conjApplyAdaptations(entry, record) {
  const actions = Array.isArray(record?.adaptations) ? record.adaptations : [];
  if (!actions.length) return entry.ex;
  const action = actions.find(item => item && item.slot === entry.slot &&
    (item.kind === "pain" || entry.role === "accessory"));
  if (!action) return entry.ex;
  return conjApplySlotAction(entry, action);
}
// Plan the easings for a deployed session: one easing per slot, pain
// skips the hierarchy, a LOW day substitutes (there is no load left
// to trim), and a slot already at its floor is kept, with the
// why-line saying so.
function conjPlanAdaptations(band, checkin, entries) {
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
  const firstIndex = slot => entries.findIndex(entry => entry.slot === slot);
  const slots = [...new Set([...soreBySlot.keys(), ...painBySlot.keys()])]
    .sort((a, b) => firstIndex(a) - firstIndex(b) || a.localeCompare(b));
  for (const slot of slots) {
    const painAreas = painBySlot.get(slot) ?? [];
    if (painAreas.length) {
      const candidates = entries
        .map((entry, index) => ({ entry, index }))
        .filter(({ entry, index }) => !claimed.has(index) && entry.slot === slot);
      if (!candidates.length) continue;
      const step = candidates.some(({ entry }) => conjApplySlotAction(entry, { slot, step: 3, kind: "pain" }) !== entry.ex &&
        conjApplySlotAction(entry, { slot, step: 3, kind: "pain" }) !== null) ? 3 : 4;
      adaptations.push({ slot, step, kind: "pain", reason: painAreas.map(area => area.label).join(" + ") });
      notes.push(step === 3
        ? `${slot} swapped out for ${painAreas[0].label.toLowerCase()} pain — stop and reassess`
        : `${slot} removed for ${painAreas[0].label.toLowerCase()} pain — stop and reassess`);
      for (const { index } of candidates) claimed.add(index);
      continue;
    }
    const soreAreas = soreBySlot.get(slot) ?? [];
    if (!soreAreas.length) continue;
    // Option B: soreness eases accessories only — a sore slot with no
    // accessory in it today is noted and left alone.
    const candidates = entries
      .map((entry, index) => ({ entry, index }))
      .filter(({ entry, index }) => !claimed.has(index) && entry.slot === slot && entry.role === "accessory");
    if (!candidates.length) {
      notes.push(`${slot} soreness noted — the main work stands, accessories carry the day`);
      continue;
    }
    const reason = soreAreas.map(area => area.label).join(" + ");
    if (band === "low") {
      if (candidates.some(({ entry }) => conjGentlestAlternative(entry.ex))) {
        adaptations.push({ slot, step: 3, kind: "sore", reason });
        notes.push(`${slot} slot swapped gentler for ${soreAreas[0].label.toLowerCase()}`);
        for (const { entry, index } of candidates) {
          if (conjApplySlotAction(entry, { slot, step: 3, kind: "sore" }) !== entry.ex) claimed.add(index);
        }
      } else {
        notes.push(`${slot} already at its lightest — kept`);
      }
      continue;
    }
    const step = soreAreas.length >= 2 ? 2 : 1;
    const action = { slot, step, kind: "sore", reason };
    const changed = candidates.filter(({ entry }) => conjApplySlotAction(entry, action) !== entry.ex);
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

function conjWhyLine(checkin, band, notes) {
  if (!checkin || !band) return "";
  const base = `Workday ${checkin.workdayRpe} · Energy ${checkin.energy} · Soreness ${checkin.soreness} → ${rpeBandLabels[band] ?? String(band).toUpperCase()}`;
  return notes.length ? `${base} — ${notes.join(" · ")}` : base;
}

// The deploy-time plan for a session whose record already carries its
// band and check-in: the adaptations to stamp and the why-line to
// show. Shared by the front end's deploy tap and the band banner's
// pre-set recompute, so the stamp and the session can never drift
// apart. The Option B advisory leads the notes on an extreme ME day,
// so it is always inside the stamped why-line (§6).
function rpeDeployPlan(weekIndex, dayIndex, record) {
  const checkin = record?.checkin ?? null;
  const result = checkin ? rpeCheckinResult(checkin, rpeSettings().experience)
    : { score: null, band: null, capsFired: [] };
  const band = ["high", "mid", "low"].includes(record?.band) ? record.band : result.band;
  const notes = [];
  if (checkin && conjExtremeDay(checkin) && conjIsMeDay(weekIndex, dayIndex)) notes.push(conjAdvisory);
  if (result.capsFired.length) notes.push(`capped at MID — ${result.capsFired.join(", ")}`);
  let adaptations = [];
  if (checkin && band) {
    const plan = conjPlanAdaptations(band, checkin, conjSessionBuild(weekIndex, dayIndex, rpeSettings()).entries);
    adaptations = plan.adaptations;
    notes.push(...plan.notes);
  }
  return { adaptations, whyLine: conjWhyLine(checkin, band, notes), score: result.score, capsFired: result.capsFired };
}

// Seed protection: recommendations judge a finished day by its
// UN-eased deployment. A check-in-driven easing is never evidence
// about the base lift, so the historical lookup runs on a copy of the
// record with the adaptations stripped.
function conjUnadapted(record) {
  if (!record || !Array.isArray(record.adaptations) || !record.adaptations.length) return record;
  const copy = { ...record };
  delete copy.adaptations;
  return copy;
}

// ---- getSession ---------------------------------------------------------------

const conjNoviceDecline = "Tempered is built for experienced lifters — RPE Training or Athlete is the road here. This template works up to true top sets on barbell variations and speed work off tested bests; build the base first, and this work will be waiting.";

function getSession(weekIndex, dayIndex, record) {
  const info = conjDayInfo[dayIndex];
  const settings = rpeSettings();
  const band = ["high", "mid", "low"].includes(record?.band) ? record.band : null;
  const deployed = band ?? "high";
  const testWeek = weekIndex === 7;
  const stamps = {
    rpePicker: !band, rpeBand: deployed,
    rpeBlock: Math.floor(weekIndex / 4) + 1, rpeBlockWeek: (weekIndex % 4) + 1, rpeDeload: false,
    pickerRange: conjPickerRange(weekIndex, dayIndex),
    rpeAnchor: info.key,
    conjDayLine: `${info.name} · ${info.subtitle} · Week ${weekIndex + 1} of 8`
  };
  const base = { ...days[dayIndex], optional: testWeek && dayIndex === 3, focus: weeks[weekIndex].focus };
  const focus = `${info.subtitle} — ${info.description}` +
    (testWeek && dayIndex <= 2 ? " Test day: one true top single, under the same shutdown rules." : "") +
    conjInfoBtn(info.tip);
  const warmup = testWeek ? conjWarmups.test : dayIndex <= 1 ? conjWarmups.heavy : conjWarmups.speed;
  const advisory = band && conjExtremeDay(record?.checkin) && conjIsMeDay(weekIndex, dayIndex) ? conjAdvisory : null;

  if (settings.experience === "novice") {
    // The tiered floor (§10): the template declines to deploy its
    // work for a Novice profile and says why, in plain language.
    return { ...base, ...stamps, name: info.name, warmup,
      focus, duration: conjDuration(weekIndex, dayIndex, settings),
      rpeCondNote: advisory, conjNotice: conjNoviceDecline, exercises: [] };
  }

  const { entries } = conjSessionBuild(weekIndex, dayIndex, settings);
  const exercises = entries.flatMap(entry => {
    const adapted = conjApplyAdaptations(entry, record);
    return adapted ? [adapted] : [];
  });
  return { ...base, ...stamps, name: info.name, warmup,
    focus, duration: conjDuration(weekIndex, dayIndex, settings),
    rpeCondNote: advisory, exercises };
}

// Every exercise the builders can emit, across the equipment
// profiles, experiences, weak-point picks and week shapes, so sets
// logged under any profile still render in History after the
// deployment changes.
let conjCatalogCache = null;
function conjExerciseCatalog() {
  if (conjCatalogCache) return conjCatalogCache;
  const catalog = {};
  const add = ex => { if (ex && !catalog[ex.id]) catalog[ex.id] = ex; };
  const baseGear = { cables: false, dipBars: false, stabilityBall: false, kettlebells: false, treadmill: true, bands: false, pullUp: false, plyoBox: false, medBalls: false };
  const fullGear = { cables: true, dipBars: true, stabilityBall: true, kettlebells: true, treadmill: true, bands: true, pullUp: true, plyoBox: true, medBalls: true };
  const weakSets = [
    { squat: "none", bench: "none", deadlift: "none" },
    { squat: "halfway", bench: "chest", deadlift: "floor" },
    { squat: "forward", bench: "lockout", deadlift: "lockout" }
  ];
  for (const experience of ["intermediate", "experienced"]) {
    for (const gear of [baseGear, fullGear]) {
      for (const weakPoints of weakSets) {
        const settings = { experience, gear, weakPoints,
          maxes: { squat: 315, bench: 225, deadlift: 405 },
          maxKinds: { squat: "single", bench: "single", deadlift: "single" } };
        for (let weekIndex = 0; weekIndex < 8; weekIndex++) {
          for (let dayIndex = 0; dayIndex < 4; dayIndex++) {
            for (const entry of conjSessionBuild(weekIndex, dayIndex, settings).entries) add(entry.ex);
          }
        }
      }
    }
  }
  // Backstop: every menu movement in every family, so a movement a
  // profile deployed once (a gear-gated pick, a forced weak-point
  // lead) still resolves after the profile changes.
  const familySlots = { pcHeavy: "hinge", pcRep: "hinge", singleLeg: "squat",
    tricepsHeavy: "press", tricepsRep: "press", lats: "pull", upperBack: "pull",
    shoulders: "press", glutes: "hinge", abs: "finisher" };
  for (const [family, menu] of Object.entries(conjFamilies)) {
    for (const entry of menu) {
      add(conjAccessoryExercise(entry, 3, 10, familySlots[family],
        "Rest 60 sec between movements — alternate the pair, one set each."));
    }
  }
  add(conjAccessoryExercise(conjDbBenchAcc, 3, 10, "press",
    "Rest 60 sec between movements — alternate the pair, one set each."));
  conjCatalogCache = catalog;
  return catalog;
}

function journalExercises(week, day, record) {
  const planned = getSession(week, day, record).exercises;
  const plannedIds = new Set(planned.map(exercise => exercise.id));
  const catalog = conjExerciseCatalog();
  const archived = Object.keys(record?.sets ?? {})
    .map(logKey => logKey.split(":")[0])
    .filter((id, index, ids) => !plannedIds.has(id) && catalog[id] && ids.indexOf(id) === index)
    .map(id => catalog[id]);
  return [...planned, ...archived];
}

// ---- The ME top set: state, stamps, confirmation ----------------------------
//
// The ME exercise's logged rows ARE the ramp. The state derivation
// reads them the way the method judges them (§1): the top set is the
// heaviest clean set; two misses at the same load shut the work down
// (result "shutdown"); a top set at RPE 10 is a grinder; attempts
// with no clean set are a miss. The member can also call the result
// directly (the Clean / Grinder / Missed buttons in the ME panel) —
// the tap wins over the derivation.

function conjMeState(record, exercise) {
  const rows = conjLoggedRows(record, exercise)
    .filter(row => Number(row?.load) > 0);
  const attempts = rows.length;
  const clean = rows.filter(row => Number(row?.value) >= 1);
  const misses = new Map();
  for (const row of rows) {
    if (Number.isFinite(Number(row?.value)) && Number(row.value) === 0) {
      misses.set(Number(row.load), (misses.get(Number(row.load)) ?? 0) + 1);
    }
  }
  const shutdownLoad = [...misses.entries()].find(([, count]) => count >= 2)?.[0] ?? null;
  let top = null;
  for (const row of clean) {
    if (!top || Number(row.load) > top.load ||
        (Number(row.load) === top.load && Number(row.value) > top.reps)) {
      top = { load: Number(row.load), reps: Number(row.value), rpe: Number(row.rpe) || null };
    }
  }
  let derived = null;
  if (attempts) {
    if (shutdownLoad !== null) derived = "shutdown";
    else if (!top) derived = "missed";
    else if (top.rpe !== null && top.rpe >= 10) derived = "grinder";
    else derived = "clean";
  }
  return { attempts, top, misses, shutdownLoad, derived };
}
const conjMeResults = ["clean", "grinder", "missed", "shutdown"];
// The finish-time stamps for an ME / test day (design §9): the
// rotation variation, its top load and reps, and the result — the
// member's tap when they made one, the derivation otherwise. No ME
// sets logged, no stamps.
function conjugateFinishStamps(weekIndex, dayIndex, record) {
  const stamps = {};
  if (record?.testedMaxes) stamps.testedMaxes = record.testedMaxes;
  if (!conjIsMeDay(weekIndex, dayIndex)) return stamps;
  const row = conjMeRow(weekIndex, dayIndex);
  if (!row) return stamps;
  const settings = rpeSettings();
  if (settings.experience === "novice") return stamps;
  const slotExercise = conjMeExercise(row, settings);
  const performed = typeof substitutedExercise === "function"
    ? substitutedExercise(slotExercise, record?.swaps?.[slotExercise.id]) : slotExercise;
  const state = conjMeState(record, performed);
  if (!state.attempts || !state.top) return stamps;
  stamps.meLift = row.id;
  stamps.meTopLoad = state.top.load;
  stamps.meTopReps = state.top.reps;
  stamps.meResult = conjMeResults.includes(record?.meResult) ? record.meResult : state.derived;
  return stamps;
}
// The deploy-time stamps (design §9): the weak-point picks ride on
// every deployed record; DE days stamp the wave week and the bests
// the wave was computed from, so a session can always be re-read
// against the numbers that produced it.
function conjugateDeployStamps(weekIndex, dayIndex) {
  const settings = rpeSettings();
  const stamps = { weakPoints: { ...settings.weakPoints } };
  if (dayIndex === 2 || dayIndex === 3) {
    if (weekIndex < 7) stamps.deWaveWeek = weekIndex + 1;
    const maxes = conjEffectiveMaxes(settings);
    if (Object.keys(maxes).length) stamps.maxesUsed = maxes;
  }
  return stamps;
}
// Week 8 confirmation (§4): the tested number becomes the member's
// new best only when they tap to confirm it — never silently. Writes
// the settings best (as a single) and the record's testedMaxes stamp.
function conjugateConfirmMax(lift) {
  if (typeof currentRecord !== "function" || typeof mutateCurrent !== "function") return false;
  const weekIndex = state.week, dayIndex = state.day;
  const row = conjMeRow(weekIndex, dayIndex);
  if (!row?.test || row.maxLift !== lift) return false;
  const record = currentRecord();
  const stamps = conjugateFinishStamps(weekIndex, dayIndex, record);
  if (!stamps.meTopLoad) return false;
  const settings = rpeSettings();
  settings.maxes[lift] = stamps.meTopLoad;
  settings.maxKinds[lift] = "single";
  rpeSaveSettings(settings);
  const next = mutateCurrent();
  next.testedMaxes = { ...(next.testedMaxes ?? {}), [lift]: stamps.meTopLoad };
  persist();
  return true;
}

// The ME block's live panel (rendered by the shared exerciseHTML
// behind the conjugate gate): the top set so far, the shutdown state,
// the Clean / Grinder / Missed call, and — on a test day — the
// confirm-a-new-best button.
function conjugateMePanelHTML(exercise, original) {
  if (typeof currentRecord !== "function") return "";
  const record = currentRecord();
  const state = conjMeState(record, exercise);
  const lines = [];
  if (state.top) lines.push(`<p class="conj-me-line"><strong>Top set so far: ${state.top.load} lb × ${state.top.reps}</strong></p>`);
  if (state.shutdownLoad !== null) {
    lines.push(`<p class="conj-me-line"><strong>Two misses at ${state.shutdownLoad} lb — the ME work is done.</strong> No third try: the last clean set is your top set. On to the accessories.</p>`);
  } else if (state.derived === "grinder" && state.top) {
    lines.push(`<p class="conj-me-line"><strong>That top set was a grinder — it counts, and the ramp is done.</strong> No heavier attempt today.</p>`);
  } else if (state.attempts && !state.top) {
    lines.push(`<p class="conj-me-line">No clean set yet — the top set is still out there. Drop to a load you can own if the misses pile up.</p>`);
  }
  if (!record.finished) {
    const current = conjMeResults.includes(record.meResult) ? record.meResult : null;
    lines.push(`<div class="conj-me-result"><span>Call the top set:</span>${["clean", "grinder", "missed"].map(result =>
      `<button type="button" class="button" data-conj-result="${result}" aria-pressed="${current === result}">${result[0].toUpperCase() + result.slice(1)}</button>`).join("")}</div>`);
  }
  const slotExercise = original ?? exercise;
  if (slotExercise.conjTest) {
    const row = [...conjMeLower, ...conjMeUpper, conjTestDeadlift].find(entry => entry.id === slotExercise.id);
    const liftName = row?.maxLift;
    if (liftName) {
      const tested = record.testedMaxes?.[liftName];
      if (tested) lines.push(`<p class="conj-me-line"><strong>Saved as your new best ${liftName}: ${tested} lb.</strong> The next block's speed waves run off it.</p>`);
      else if (state.top && !record.finished) {
        lines.push(`<div class="conj-me-result"><span>Tested ${state.top.load} lb × ${state.top.reps}.</span><button type="button" class="button" data-conj-maxes="${liftName}">Save ${state.top.load} lb as my new best ${liftName}</button></div>`);
      }
    }
  }
  return lines.length ? `<div class="conj-me-panel">${lines.join("")}</div>` : "";
}

// ---- The conjugate setup section (design §5, §7, §10) -----------------------
//
// Rendered by the shared setup panel behind the conjugate gate: the
// "your best so far" fields, the weak-point pickers, and the lines
// for bands and the Extra Work Day. The experience picker and the
// equipment ticks above it are the shared panel's own.

function conjugateSetupHTML(settings) {
  const maxRow = lift => {
    const effective = conjEffectiveMax(settings, lift);
    const kind = settings.maxKinds[lift];
    const note = effective === null
      ? "Not entered yet — the speed waves wait on this one."
      : `Speed work runs off ≈ ${effective} lb${kind === "single" ? "" : ` (an estimate, converted from your set of ${kind})`}.`;
    return `<div class="rpe-setup-row"><span>Your best ${lift} so far</span><div>
      <label><input type="number" data-conj-max="${lift}" min="0" max="2000" step="5" inputmode="decimal" value="${settings.maxes[lift]}" placeholder="lb"> lb</label>
      <div class="rpe-setup-buttons">${[["single", "A single"], ["3", "A set of 3"], ["5", "A set of 5"]].map(([value, label]) =>
        `<button type="button" class="button" data-conj-maxkind="${lift}" data-value="${value}" aria-pressed="${kind === value}">${label}</button>`).join("")}</div>
      <p class="muted">${note} No tested best? Enter a hard top set of 3–5 and mark what it was — the app converts it and labels it an estimate.</p></div></div>`;
  };
  const weakRow = lift => `<div class="rpe-setup-row"><span>Weak point — ${lift}${lift === "squat" ? conjInfoBtn("conj-weakpoint") : ""}</span><div class="rpe-setup-buttons">${conjWeakOptions[lift].map(([value, label]) =>
    `<button type="button" class="button" data-conj-weak="${lift}" data-value="${value}" aria-pressed="${settings.weakPoints[lift] === value}">${label}</button>`).join("")}</div></div>`;
  return `<div class="conj-setup">
    <h3>Your bests &amp; weak points</h3>
    <p class="muted">The speed waves are percentages of your bests, and the weak-point picks steer the accessory work — the pick is served first and gains a set, and never removes anything.</p>
    ${maxRow("squat")}${maxRow("bench")}${maxRow("deadlift")}
    ${weakRow("squat")}${weakRow("bench")}${weakRow("deadlift")}
    <p class="muted">Bands on the speed work${conjInfoBtn("conj-bands")}: tick <strong>Resistance bands</strong> in Equipment above and the speed loads split — bar weight plus band tension at the top, counted inside the wave percentage.</p>
    <p class="muted">Extra Work Day (optional)${conjInfoBtn("conj-gpp")}: easy carries and light conditioning live on the Conditioning tab — 20–30 minutes, nothing heavy, and skipping it costs nothing, forever.</p>
    ${settings.experience === "novice" ? `<p class="muted"><strong>${conjNoviceDecline}</strong></p>` : ""}
  </div>`;
}

// ---- Progression: the design's per-set percentage table ---------------------
//
// One table drives both surfaces for the ACCESSORIES (dispatched
// from progression.js when this program is active): the within-
// session next-set suggestion, and the seed for the next session.
// It never applies to the ME work-up or the DE wave loads (§6): the
// ME slot's recommendation is the work-up guide, and the DE slots
// return no recommendation — their load is the wave, carried on the
// exercise itself. All reps at RPE <= cap-1 -> +2.5%, all reps at
// cap -> hold, all reps over cap -> -5%, missed reps -> -5% (1),
// -7.5% (2), -10% (3+, or any RPE 10). Loads round to loadable
// increments: 5 lb total, 2.5 lb per hand.

const conjBarbellIds = new Set(["conj-rdl", "conj-block-pull", "conj-bb-row", "conj-hip-thrust", "conj-glute-bridge", "conj-cg-bench-acc"]);
function conjRoundLoad(load, exercise) {
  const step = exercise.perHand ? 2.5 : 5;
  return Math.max(step, Math.round(load / step) * step);
}
function conjLoadFloor(exercise) {
  return conjBarbellIds.has(exercise.id) ? 45 : (exercise.perHand ? 2.5 : 5);
}
function conjAdjustment(exercise, set) {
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
function conjApplyAdjustment(load, exercise, pct) {
  if (pct === 0) return load;
  const step = exercise.perHand ? 2.5 : 5;
  let next = conjRoundLoad(load * (1 + pct / 100), exercise);
  if (next === load) next = load + (pct > 0 ? step : -step);
  return Math.max(conjLoadFloor(exercise), next);
}

function rpeNextSetSuggestion(exercise, set) {
  // The table never touches the ME work-up or the DE wave (§6).
  if (exercise?.conjMe || exercise?.conjDe) return null;
  const adjustment = conjAdjustment(exercise, set);
  if (!adjustment) return null;
  const load = Number(set.load);
  if (adjustment.pct === 0) {
    return { weight: load, units: " lb", pct: 0, direction: "hold", reason: `${adjustment.reason} — same weight next set` };
  }
  return {
    weight: conjApplyAdjustment(load, exercise, adjustment.pct), units: " lb",
    pct: adjustment.pct, direction: adjustment.pct > 0 ? "up" : "down", reason: adjustment.reason
  };
}

// No Apple Health hand-off in conjugate v1: the shared chrome reaches
// these only behind the RPE program's own gates, and they return null.
function rpeHealthPayload() { return null; }
function rpeHealthURL() { return null; }

// The ME slot's recommendation is the work-up guide (§9): ramp
// percentages of the expected top, seeded from that variation's last
// top set — its stamped record when the variation ran as prescribed,
// its own logged rows when it ran as a swap — or, with no history,
// from the member's entered best for the parent lift.
function conjMeGuide(sessions, week, day, exercise) {
  const row = [...conjMeLower, ...conjMeUpper, conjTestDeadlift].find(entry => entry.id === exercise.id);
  if (!row) return null;
  const keys = Object.keys(sessions ?? {})
    .filter(key => conjSlotBefore(key, week, day))
    .sort((a, b) => {
      const [aw, ad] = a.split("-").map(Number);
      const [bw, bd] = b.split("-").map(Number);
      return bw - aw || bd - ad;
    });
  for (const key of keys) {
    const record = sessions[key];
    if (!record?.finished) continue;
    const [priorWeek] = key.split("-").map(Number);
    if (exercise.logKey) {
      const top = conjMeState(record, exercise).top;
      if (top) {
        return { weight: top.load, units: " lb", direction: "Work up", attempted: top.load, week: priorWeek + 1,
          reason: `Last time on ${exercise.name}: ${top.load} × ${top.reps} — Week ${priorWeek + 1}. ${conjRampGuide(top.load, exercise.target)}` };
      }
      continue;
    }
    if (record.meLift === exercise.id && Number(record.meTopLoad) > 0) {
      return { weight: Number(record.meTopLoad), units: " lb", direction: "Work up", attempted: Number(record.meTopLoad), week: priorWeek + 1,
        reason: `Last time on ${exercise.name}: ${record.meTopLoad} × ${record.meTopReps} — Week ${priorWeek + 1}. ${conjRampGuide(Number(record.meTopLoad), exercise.target)}` };
    }
    const [pw, pd] = key.split("-").map(Number);
    if (conjMeRow(pw, pd)?.id === exercise.id) {
      const top = conjMeState(record, exercise).top;
      if (top) {
        return { weight: top.load, units: " lb", direction: "Work up", attempted: top.load, week: priorWeek + 1,
          reason: `Last time on ${exercise.name}: ${top.load} × ${top.reps} — Week ${priorWeek + 1}. ${conjRampGuide(top.load, exercise.target)}` };
      }
    }
  }
  // A swap variation with no top set of its own gets no invented
  // guide — the member works up by feel, and its first record starts
  // its history. The prescribed variation seeds from the bests.
  if (exercise.logKey) return null;
  const settings = rpeSettings();
  const max = conjEffectiveMax(settings, row.maxLift);
  if (max) {
    const expected = conjRound5(max * row.maxFactor);
    return { weight: expected, units: " lb", direction: "Work up", attempted: expected, week: week + 1,
      reason: `No ${exercise.name} on record yet — seeded from your best ${row.maxLift} so far (${max} lb). The ramp finds the real number. ${conjRampGuide(expected, exercise.target)}` };
  }
  return null;
}
function conjRampGuide(expectedTop, target) {
  const at = pct => conjRound5(expectedTop * pct / 100);
  return `Ramp guide: ~40% × 5 ≈ ${at(40)} lb · ~55% × 5 ≈ ${at(55)} lb · ~65% × 3 ≈ ${at(65)} lb · ~75% × 3 ≈ ${at(75)} lb · then ${target === 1 ? "singles" : "top-end sets"} from ~85% ≈ ${at(85)} lb.`;
}

function rpeRecommendLift(sessions, week, day, exercise) {
  if (exercise?.conjMe) return conjMeGuide(sessions, week, day, exercise);
  if (exercise?.conjDe) return null;
  if (!exercise?.weighted) return null;
  const keys = Object.keys(sessions ?? {})
    .filter(key => conjSlotBefore(key, week, day))
    .sort((a, b) => {
      const [aw, ad] = a.split("-").map(Number);
      const [bw, bd] = b.split("-").map(Number);
      return bw - aw || bd - ad;
    });
  for (const key of keys) {
    const record = sessions[key];
    if (!record?.finished) continue;
    const rows = conjLoggedRows(record, exercise).filter(row => Number(row?.load) > 0);
    if (!rows.length) continue;
    const [priorWeek, priorDay] = key.split("-").map(Number);
    // Judge the day by the exercise as it was deployed THAT day (its
    // cap and rep target), on its UN-eased deployment — and for an
    // Alternatives variation, resolve the variation itself as
    // deployed in that day's slot, so it is judged by its own cap.
    const original = journalExercises(priorWeek, priorDay, conjUnadapted(record)).find(entry => entry.id === exercise.id);
    if (!original) return null;
    const deployed = exercise.logKey && typeof swapChoices === "function"
      ? (swapChoices(original).find(option => option.logKey === exercise.logKey) ?? original)
      : original;
    if (!Number.isFinite(deployed.cap)) return null;
    const last = rows[rows.length - 1];
    const lastLoad = Number(last.load);
    const adjustment = conjAdjustment(deployed, last);
    if (!adjustment) return null;
    if (adjustment.pct === 0) {
      return { weight: lastLoad, units: " lb", direction: "hold", attempted: lastLoad, week: priorWeek + 1,
        reason: `week ${priorWeek + 1}'s last set: ${adjustment.reason} — start here` };
    }
    return { weight: conjApplyAdjustment(lastLoad, exercise, adjustment.pct), units: " lb",
      direction: adjustment.pct > 0 ? "up" : "down", attempted: lastLoad, week: priorWeek + 1,
      reason: `week ${priorWeek + 1}'s last set: ${adjustment.reason}` };
  }
  return null;
}

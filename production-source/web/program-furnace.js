// Furnace template program (v1) — a third member template on the RPE
// template's buildout: total-body timed circuits, Hyrox/CrossFit style
// (design: Furnace-Template-Design.md). One template, three tiers, and
// the tier sets the clock — HIGH 20 minutes, MID 15, LOW 10 — deployed
// by the same readiness machinery as the RPE and Athlete templates: the
// v5 pre-workout check-in (workday RPE, energy, soreness, optional
// sleep, localized fatigue) computes the band, and the band deploys
// the tier. The library holds ten circuits rotating by completed
// sessions — AMRAP, for-time, EMOM and interval formats — built from
// light dumbbell/kettlebell work, bodyweight dynamics and plyometrics,
// with plyo ground contacts capped by construction per tier (HIGH
// <= 60, MID <= 36, LOW zero — no jumping at all on a LOW day). There
// is no fixed block: the program rolls, and the journaled SCORE
// (rounds + reps, or a finish time, stamped with the circuit id, the
// format and the band) is the progression record — when a circuit
// comes around again at the same tier, the session shows the last
// score on it. Loads never progress per set in a circuit, so the
// progression lookups return null; the score is the progression.
//
// Like the other program modules, this file defines the shared module
// globals (programMeta, getSession, journalExercises, weeks, days...)
// plus the readiness-template interface app.js, progression.js,
// conditioning.js and swaps.js look up (rpeSettings, rpeCheckinResult,
// rpeDeployPlan, rpeRecommendLift, rpeNextSetSuggestion,
// rpeFatigueAreas, rpeAnchorTitles, rpeBandLabels) — only one program
// module is ever loaded, so the furnace implementations below are the
// ones those lookups find. Furnace-internal helpers carry a "fur"
// prefix. Settings live on the device under their own key, so a
// furnace member's profile never touches another member's. There is
// no Apple Health hand-off in furnace v1: the payload functions
// return null.
const programMeta = { program: "furnace", version: "v7" };
const benchmarkExerciseId = null;
const healthExportEnabled = false;

// ---- Template settings (device-local) -------------------------------------
//
// Equipment-light by design: dumbbells and kettlebells in light loads
// are assumed. The two profile ticks are the athlete additions — plyo
// box and medicine balls — both unticked by default, gating at build
// time exactly like the other templates (a gated slot deploys its
// fallback movement). Profiles saved without the keys resolve them
// unticked, never silently on.
const furDefaultSettings = () => ({
  experience: "intermediate",
  gear: { plyoBox: false, medBalls: false }
});
function furSettingsKey() {
  let account = "furnace";
  try { if (typeof journalAccount !== "undefined" && journalAccount) account = journalAccount; } catch { /* journal.js not loaded (harness) */ }
  return `triphasic-furnace-settings:${account}`;
}
function rpeSettings() {
  const fallback = furDefaultSettings();
  try {
    if (typeof localStorage === "undefined") return fallback;
    const raw = localStorage.getItem(furSettingsKey());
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
    if (typeof localStorage !== "undefined") localStorage.setItem(furSettingsKey(), JSON.stringify(settings));
  } catch { /* storage unavailable — settings stay at defaults */ }
}
// The setup panel's equipment labels for this template (app.js falls
// back to the RPE template's list when a module does not define this).
const templateGearLabels = { plyoBox: "Plyo box", medBalls: "Medicine balls" };

// ---- Program skeleton ------------------------------------------------------
//
// A rolling program: the 17-week x 4-day grid is just the calendar the
// rotation walks. Every day is a full circuit day — there is no
// separate conditioning mini-day, because conditioning is the program.
// Furnace sessions carry no anchor and no block, so rpeAnchorTitles
// stays empty (the shared chrome reads it only for records that carry
// an anchor, and furnace records never do).
const rpeAnchorTitles = {};
const rpeBandLabels = { high: "HIGH", mid: "MID", low: "LOW" };
const furTierMinutes = { high: 20, mid: 15, low: 10 };
const furFormatLabels = { amrap: "AMRAP", emom: "EMOM", fortime: "For-time", intervals: "Intervals" };
const furFormatFocus = {
  amrap: "As many rounds as possible inside the clock. Move steadily, keep every rep honest, and write down rounds + reps when the clock stops.",
  emom: "One movement on the minute, every minute, cycling through the list. Finish each minute's reps with time to breathe — if a minute overflows, take the next one off and rejoin.",
  fortime: "A fixed number of rounds, done as fast as good form allows, hard-capped at the tier clock. If the clock wins, record the rounds + reps you reached.",
  intervals: "Work/rest intervals rotating through the stations. The work windows are for quality reps, not survival — the rest is part of the workout."
};
const weeks = Array.from({ length: 17 }, () => ({
  phase: "Rolling circuits",
  focus: "Rolling circuits — the check-in sets the tier, the tier sets the clock, and the score is the record. Any day can be a training day; the next circuit is always the next one in the rotation."
}));
const phases = [{ name: "Furnace · Rolling circuits", style: "power", start: 0, end: 17 }];
const phaseGroups = [["Rolling program · Weeks 1–17", phases]];
const unloadWeek = -1;
const isPowerWeek = () => false;
const legacyUnload = () => false;
// Circuits do not track starting loads per lift — the score is the
// progression — so the Progress tab's load tracker stays empty.
const progressLifts = [];

const days = [1, 2, 3, 4].map(number => ({
  name: "Circuit day", when: "Any day", short: `Day ${number}`, label: "Circuit"
}));

const startingLoads = {
  "fur-thruster": "Light — a pair you can press overhead fast for the full clock (often 10–20 lb per hand)",
  "fur-kb-swing": "Light — often 25–35 lb, hip snap over arm lift",
  "fur-goblet-squat": "Light — often 20–35 lb at the chest",
  "fur-push-press": "Light — often 10–20 lb per hand, driven by the legs",
  "fur-db-snatch": "Light — often 15–25 lb, one dumbbell, alternating arms",
  "fur-db-deadlift": "Light — often 20–30 lb per hand",
  "fur-db-row": "Light — often 15–25 lb, one arm at a time",
  "fur-farmer": "Moderate — often 30–45 lb per hand; grip is the limit",
  "fur-russian-twist": "Light — often 10–15 lb, or a med ball"
};

// ---- Exercise factories (same shape as the other program modules) ---------

function furMove(id, name, sets, target, unit, detail, perSide = false, cap = null, extras = {}) {
  return { id, name, sets, target, unit, detail, perSide, weighted: false, perHand: false, cap, ...extras };
}

// ---- Rotation / history helpers -------------------------------------------

function furJournalSessions() {
  try { return typeof state !== "undefined" && state?.sessions ? state.sessions : {}; }
  catch { return {}; }
}
function furSlotBefore(key, week, day) {
  const [w, d] = key.split("-").map(Number);
  return w < week || (w === week && d < day);
}

// ---- The pre-workout check-in, scoring caps, localized fatigue ------------
//
// The same Adaptive Readiness machinery as the RPE template (its v5)
// and the Athlete template: three distinct measurements, recorded
// under three distinct names and never conflated — workday RPE (the
// job), the readiness inputs (energy, soreness, sleep), and exercise
// RPE (per set, unchanged elsewhere). The score is a stated starting
// rule, not validated science: each input contributes 1-10, so the
// range is a true 3-30. Thresholds and caps are the same named
// provisional constants.

// Provisional extreme-input caps: one terrible input must not hide
// behind two good ones (energy 1 on a desk day with no soreness would
// otherwise score 21 -> HIGH). A fired cap pulls HIGH down to MID —
// never up, never past MID — and the why-line names it.
const furCheckinCaps = { energyLow: 2, sorenessHigh: 9, workdayExtreme: 10 };
const furCheckinBands = { highAt: 21, midAt: 13 };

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
  let band = score >= furCheckinBands.highAt ? "high" : score >= furCheckinBands.midAt ? "mid" : "low";
  // Novice honesty guard: an exact boundary score deploys the lower band.
  if (experience === "novice" && (score === furCheckinBands.highAt || score === furCheckinBands.midAt)) {
    band = band === "high" ? "mid" : "low";
  }
  const capsFired = [];
  if (band === "high") {
    if (Number(checkin.energy) <= furCheckinCaps.energyLow) capsFired.push(`energy ${checkin.energy}`);
    if (Number(checkin.soreness) >= furCheckinCaps.sorenessHigh) capsFired.push(`soreness ${checkin.soreness}`);
    if (Number(checkin.workdayRpe) === furCheckinCaps.workdayExtreme) capsFired.push(`workday ${checkin.workdayRpe}`);
    if (capsFired.length) band = "mid";
  }
  return { score, band, capsFired };
}

// Localized fatigue: the same nine areas, each mapped to the
// movement-pattern slot(s) it can ease. Full body maps to no slot —
// the band already carries it. The furnace slots are the circuit
// patterns: thrusters and jumps sit in squat, swings and snatches in
// hinge, presses and push-ups in press, rows in pull, carries in
// carry, and the dynamic/core work in finisher.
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

// ---- The movement catalog ---------------------------------------------------
//
// Every movement the library can deploy, by stable id (shared across
// circuits, so Alternatives, history and how-to photos behave as on
// the other templates). `jump` is ground contacts per rep — the cap
// audit counts a circuit's construction from it. `needs` names the
// equipment tick the movement requires; `fallback` is the movement
// deployed in its place while the tick is off.
const furMovements = {
  "fur-thruster": { name: "Dumbbell thruster", slot: "squat", weighted: true, perHand: true, low: 15,
    detail: "Light dumbbells — squat to full depth, stand and press in one motion. Fast but controlled; the load never slows the clock down.",
    brief: "Hold a light dumbbell in each hand at your shoulders. Squat to full depth, then stand and press both dumbbells overhead in one motion." },
  "fur-goblet-squat": { name: "Goblet squat", slot: "squat", weighted: true, low: 25,
    detail: "One dumbbell or kettlebell at the chest, full depth, knees tracking out. Steady reps — this is the circuit's bread and butter.",
    brief: "Hold one dumbbell or kettlebell at your chest with both hands. Squat down between your legs with your chest up and back straight, then stand tall." },
  "fur-squat": { name: "Bodyweight squat", slot: "squat",
    detail: "Full depth, chest up, whole foot on the floor. Fast and crisp — air squats are the engine room of the circuit.",
    brief: "Stand with feet about shoulder width apart, chest up. Sit down between your heels as deep as you can, whole foot on the floor, then stand tall." },
  "fur-box-jump": { name: "Box jump", slot: "squat", jump: 1, needs: "plyoBox", fallback: "fur-broad-jump",
    detail: "Two-foot jump onto the box, stand tall, step back down — never jump down. Soft landings, full hip extension on top.",
    brief: "Stand a short step from the box, dip and jump with both feet, landing softly on top. Stand tall on the box, then step back down." },
  "fur-broad-jump": { name: "Broad jump", slot: "squat", jump: 1,
    detail: "Two-foot jump for distance, stick the landing for a breath, walk back. Distance matters less than a quiet, balanced landing.",
    brief: "From a partial squat, swing your arms and jump forward with both feet. Land soft in a partial squat and hold your balance for a breath." },
  "fur-squat-jump": { name: "Bodyweight squat jump", slot: "squat", jump: 1,
    detail: "Squat to parallel and jump, land soft and go straight into the next rep. Quiet feet — if the landings get loud, the set is done.",
    brief: "Squat down, then jump straight up as high as you can. Land soft and sink straight into the next squat." },
  "fur-tuck-jump": { name: "Tuck jump", slot: "squat", jump: 1,
    detail: "Jump and pull the knees up, land soft on the same spot. Fewer, higher, cleaner — never sloppy volume.",
    brief: "Dip into a quarter squat and explode up, driving your knees toward your chest. Extend your legs before landing and absorb the landing softly." },
  "fur-skaters": { name: "Skater hops", slot: "squat", jump: 1,
    detail: "Leap side to side like a speed skater, landing on one foot with the knee tracking over the toes. Rhythm over distance.",
    brief: "Leap sideways onto one foot like a speed skater, letting the other leg sweep behind you. Push straight into the next leap in the opposite direction." },
  "fur-step-overs": { name: "Lateral step-overs", slot: "squat",
    detail: "Step side to side over a line or low object, staying low and quick. The grounded version of the skater hop — no air time.",
    brief: "Stand side-on to a line or low object. Step over it sideways one foot at a time, staying low, then step back the other way." },
  "fur-step-up": { name: "Step-up", slot: "squat",
    detail: "Onto a box or sturdy step, drive through the whole foot and stand tall. Alternate legs; no pushing off the floor foot.",
    brief: "Place your whole foot on a box or sturdy step. Drive through that foot to stand tall on top, then step down and switch legs." },
  "fur-jump-lunge": { name: "Jumping lunges", slot: "squat", jump: 1,
    detail: "Split jump, switch legs in the air, land soft with the front knee tracking out. Count each jump as one rep, alternating legs.",
    brief: "From a split stance, jump and switch legs in the air. Land soft in the opposite split stance, front knee tracking over the toes." },
  "fur-reverse-lunge": { name: "Bodyweight reverse lunge", slot: "squat",
    detail: "Step back, front knee tracking over the toes, drive up through the front foot. Alternate legs — the grounded lunge, no jumping.",
    brief: "Step one leg straight back and lower until both knees are bent, torso tall. Push through the front foot to stand back up, then switch legs." },
  "fur-kb-swing": { name: "Kettlebell swing", slot: "hinge", weighted: true, low: 30,
    detail: "Hinge and snap — the bell floats up from hip power, never an arm lift. Lats on, ribs down, glutes through.",
    brief: "Hinge at the hips with the kettlebell hanging between your legs, lats tight. Snap your hips forward to float the bell to chest height — your arms only guide it — then hinge to repeat." },
  "fur-db-snatch": { name: "Dumbbell snatch", slot: "hinge", weighted: true, low: 20,
    detail: "One dumbbell from the floor (or a hang) to overhead in one pull, alternating arms each rep. Punch the hand through at the top.",
    brief: "Start with one dumbbell between your feet or at the hang. Pull it up close to your body in one motion and punch your hand through to lock it out overhead, then switch arms." },
  "fur-db-deadlift": { name: "Dumbbell deadlift", slot: "hinge", weighted: true, perHand: true, low: 25,
    detail: "Light dumbbells, hinge with a flat back and push the floor away. Circuit weight — every rep identical, no grinding.",
    brief: "Hold a dumbbell in each hand in front of your thighs, back flat. Hinge and bend the knees to lower them toward the floor, then push the floor away to stand tall." },
  "fur-push-press": { name: "Dumbbell push press", slot: "press", weighted: true, perHand: true, low: 15,
    detail: "Dip, drive, press — the legs start it and the arms finish it. Lock out overhead, ribs down.",
    brief: "Hold the dumbbells at your shoulders. Dip a few inches at the knees, drive up with your legs and press the dumbbells to lockout overhead." },
  "fur-push-up": { name: "Push-up", slot: "press",
    detail: "Straight line from head to heels, chest to an inch off the floor. Elevate the hands from the Alternatives if the reps break down.",
    brief: "Hands under your shoulders, body in one straight line from head to heels. Lower your chest to an inch off the floor, then press the floor away to full lockout." },
  "fur-plyo-push-up": { name: "Plyo push-up", slot: "press",
    detail: "Press up hard enough that the hands leave the floor, land soft and go again. Power, not volume — stop if the pop goes.",
    brief: "From a normal push-up position, lower, then press explosively so your hands leave the floor. Land soft with the elbows slightly bent and go again." },
  "fur-db-row": { name: "Dumbbell row", slot: "pull", weighted: true, low: 20,
    detail: "One arm at a time, free hand braced on a knee or bench, row to the hip without twisting. Alternate arms rep by rep.",
    brief: "Brace one hand on a knee or bench, back flat, dumbbell in the free hand. Row it up to your hip, then lower it under control." },
  "fur-farmer": { name: "Farmer's carry", slot: "carry", weighted: true, perHand: true, low: 35, unit: "m",
    detail: "Heavy-ish dumbbells or kettlebells at your sides, tall posture, short quick steps. Grip is the limit — set them down before form goes.",
    brief: "Pick up a heavy weight in each hand and stand tall, shoulders down and grip tight. Walk with short, quick steps." },
  "fur-burpee": { name: "Burpee", slot: "finisher", jump: 1,
    detail: "Chest to floor, get up and jump with a clap overhead. Every jump the same height — quality reps over sloppy ones.",
    brief: "Place your hands down, jump your feet back to a plank and lower your chest to the floor. Get back up, jump your feet in and finish with a jump, hands overhead." },
  "fur-walkout-burpee": { name: "Walk-out burpee", slot: "finisher",
    detail: "Hands down, walk the feet back to a plank, chest to floor if you can, walk back in and stand tall. No jump — the LOW-day burpee.",
    brief: "Hinge down and walk your hands out to a plank; lower your chest to the floor if you can. Walk your hands back in and stand tall — no jump." },
  "fur-mountain-climbers": { name: "Mountain climbers", slot: "finisher", perSide: true, unit: "reps/side",
    detail: "Plank position, drive the knees toward the chest one at a time, hips level. Counted per side — fast feet, quiet hips.",
    brief: "Start in a push-up position, weight on your hands and toes. Drive one knee up under your hip, then switch legs in one quick motion, alternating fast." },
  "fur-bear-crawl": { name: "Bear crawl", slot: "finisher", unit: "m",
    detail: "Hands and feet, knees hovering an inch off the floor, opposite hand and foot moving together. Slow enough to keep the back flat.",
    brief: "On hands and feet with your knees hovering an inch off the floor and your back flat. Crawl by moving the opposite hand and foot together, keeping your hips quiet." },
  "fur-russian-twist": { name: "Russian twist", slot: "finisher", weighted: true, low: 10,
    detail: "Light dumbbell, kettlebell or med ball, rotate the whole trunk side to side — the load follows the ribs, not the arms.",
    brief: "Sit tall with knees bent, holding a light weight at your chest. Rotate your whole trunk to one side, then the other — the weight follows your ribs." },
  "fur-dead-bug": { name: "Dead bug", slot: "finisher",
    detail: "Bodyweight core — slow, ribs down, no arch. Opposite arm and leg reach long while the low back stays glued down.",
    brief: "Lie on your back with your arms pointing at the ceiling and your hips and knees bent at 90 degrees. Slowly extend the opposite arm and leg without letting your low back arch, then switch." },
  "fur-plank": { name: "Plank", slot: "finisher", unit: "sec",
    detail: "Forearms down, straight line head to heels, breathe behind the brace. The hold is the rep — no sagging, no piking.",
    brief: "Support your weight on your forearms and toes, arms bent directly under your shoulders. Keep one straight line from head to heels and hold." },
  "fur-mb-throw": { name: "Med-ball chest throw", slot: "press", needs: "medBalls", fallback: "fur-plyo-push-up",
    detail: "Medicine ball at the chest, throw it hard at a wall or to a partner and reset each time. Every throw at full intent.",
    brief: "Hold the ball at your chest with both hands. Step in and throw it hard from the chest at a wall or to a partner, then reset." }
};

// ---- The circuit library ----------------------------------------------------
//
// Ten circuits rotating by completed sessions. A movement entry names
// its per-tier amount (reps, metres or seconds by the movement's
// unit); a tier may instead name a variant movement ({ id, reps }) —
// that is how LOW days lose their jumping (walk-out burpees, step-ups,
// reverse lunges, grounded squats) and how gated movements fall back.
// For-time circuits carry their rounds per tier; interval circuits
// carry rounds plus per-tier work/rest seconds. EMOM circuits cycle
// their movements one per minute for the tier's minutes.
const furCircuits = [
  { id: "ember", name: "Ember", format: "amrap", movements: [
    { id: "fur-thruster", tiers: { high: 10, mid: 8, low: 6 } },
    { id: "fur-burpee", tiers: { high: 8, mid: 6, low: { id: "fur-walkout-burpee", reps: 5 } } },
    { id: "fur-kb-swing", tiers: { high: 12, mid: 10, low: 8 } },
    { id: "fur-push-up", tiers: { high: 10, mid: 8, low: 6 } },
    { id: "fur-dead-bug", tiers: { high: 10, mid: 8, low: 8 } }
  ] },
  { id: "anvil", name: "Anvil", format: "fortime", rounds: { high: 4, mid: 3, low: 3 }, movements: [
    { id: "fur-goblet-squat", tiers: { high: 12, mid: 10, low: 8 } },
    { id: "fur-push-press", tiers: { high: 10, mid: 8, low: 6 } },
    { id: "fur-box-jump", tiers: { high: 8, mid: 6, low: { id: "fur-step-up", reps: 8 } } },
    { id: "fur-farmer", tiers: { high: 40, mid: 30, low: 20 } },
    { id: "fur-mountain-climbers", tiers: { high: 10, mid: 8, low: 6 } }
  ] },
  { id: "kindling", name: "Kindling", format: "emom", movements: [
    { id: "fur-db-snatch", tiers: { high: 10, mid: 8, low: 6 } },
    { id: "fur-squat", tiers: { high: 15, mid: 12, low: 10 } },
    { id: "fur-push-up", tiers: { high: 8, mid: 6, low: 5 } },
    { id: "fur-squat-jump", tiers: { high: 8, mid: 6, low: { id: "fur-dead-bug", reps: 8 } } }
  ] },
  { id: "bellows", name: "Bellows", format: "intervals", rounds: 4,
    workRest: { high: [30, 30], mid: [30, 15], low: [15, 15] }, movements: [
    { id: "fur-kb-swing", tiers: { high: 12, mid: 10, low: 8 } },
    { id: "fur-burpee", tiers: { high: 8, mid: 6, low: { id: "fur-walkout-burpee", reps: 5 } } },
    { id: "fur-goblet-squat", tiers: { high: 10, mid: 8, low: 8 } },
    { id: "fur-mountain-climbers", tiers: { high: 8, mid: 7, low: 5 } },
    { id: "fur-plank", tiers: { high: 30, mid: 30, low: 15 } }
  ] },
  { id: "slag", name: "Slag", format: "amrap", movements: [
    { id: "fur-db-snatch", tiers: { high: 10, mid: 8, low: 6 } },
    { id: "fur-jump-lunge", tiers: { high: 10, mid: 8, low: { id: "fur-reverse-lunge", reps: 8 } } },
    { id: "fur-push-press", tiers: { high: 10, mid: 8, low: 6 } },
    { id: "fur-bear-crawl", tiers: { high: 20, mid: 15, low: 10 } },
    { id: "fur-russian-twist", tiers: { high: 16, mid: 12, low: 10 } }
  ] },
  { id: "coal-bed", name: "Coal Bed", format: "fortime", rounds: { high: 5, mid: 4, low: 3 }, movements: [
    { id: "fur-kb-swing", tiers: { high: 15, mid: 12, low: 10 } },
    { id: "fur-push-up", tiers: { high: 12, mid: 10, low: 8 } },
    { id: "fur-broad-jump", tiers: { high: 6, mid: 5, low: { id: "fur-squat", reps: 8 } } },
    { id: "fur-db-deadlift", tiers: { high: 12, mid: 10, low: 8 } },
    { id: "fur-dead-bug", tiers: { high: 12, mid: 10, low: 8 } }
  ] },
  { id: "draft", name: "Draft", format: "emom", movements: [
    { id: "fur-goblet-squat", tiers: { high: 12, mid: 10, low: 8 } },
    { id: "fur-db-row", tiers: { high: 10, mid: 8, low: 8 } },
    { id: "fur-skaters", tiers: { high: 12, mid: 10, low: { id: "fur-step-overs", reps: 10 } } },
    { id: "fur-push-up", tiers: { high: 10, mid: 8, low: 6 } },
    { id: "fur-mb-throw", tiers: { high: 10, mid: 8, low: { id: "fur-dead-bug", reps: 10 } } }
  ] },
  { id: "scorch", name: "Scorch", format: "intervals", rounds: 4,
    workRest: { high: [30, 30], mid: [30, 15], low: [15, 15] }, movements: [
    { id: "fur-thruster", tiers: { high: 8, mid: 7, low: 6 } },
    { id: "fur-box-jump", tiers: { high: 6, mid: 5, low: { id: "fur-step-up", reps: 8 } } },
    { id: "fur-mountain-climbers", tiers: { high: 8, mid: 7, low: 5 } },
    { id: "fur-push-press", tiers: { high: 8, mid: 7, low: 6 } },
    { id: "fur-dead-bug", tiers: { high: 10, mid: 8, low: 8 } }
  ] },
  { id: "hearth", name: "Hearth", format: "amrap", movements: [
    { id: "fur-goblet-squat", tiers: { high: 10, mid: 8, low: 8 } },
    { id: "fur-db-row", tiers: { high: 10, mid: 8, low: 8 } },
    { id: "fur-step-up", tiers: { high: 12, mid: 10, low: 8 } },
    { id: "fur-push-up", tiers: { high: 10, mid: 8, low: 6 } },
    { id: "fur-farmer", tiers: { high: 30, mid: 25, low: 20 } },
    { id: "fur-plank", tiers: { high: 30, mid: 25, low: 20 } }
  ] },
  { id: "wildfire", name: "Wildfire", format: "fortime", rounds: { high: 4, mid: 3, low: 2 }, movements: [
    { id: "fur-burpee", tiers: { high: 10, mid: 8, low: { id: "fur-walkout-burpee", reps: 6 } } },
    { id: "fur-thruster", tiers: { high: 8, mid: 8, low: 6 } },
    { id: "fur-tuck-jump", tiers: { high: 5, mid: 4, low: { id: "fur-squat", reps: 10 } } },
    { id: "fur-kb-swing", tiers: { high: 12, mid: 10, low: 8 } },
    { id: "fur-mountain-climbers", tiers: { high: 10, mid: 8, low: 6 } }
  ] }
];
const furCircuitIds = furCircuits.map(circuit => circuit.id);

// The circuit a slot serves: the record's stamped circuit once it is
// deployed (a deployed session never changes its circuit), otherwise
// the rotation — one step per FURNACE session finished in an earlier
// slot, regardless of the calendar.
function furCircuitFor(week, day, record) {
  if (record?.circuit) {
    const stamped = furCircuits.find(circuit => circuit.id === record.circuit);
    if (stamped) return stamped;
  }
  let completed = 0;
  for (const [key, entry] of Object.entries(furJournalSessions())) {
    if (entry?.finished && entry?.circuit && furSlotBefore(key, week, day)) completed += 1;
  }
  return furCircuits[completed % furCircuits.length];
}
function furCircuitNumber(circuit) {
  return furCircuits.findIndex(entry => entry.id === circuit.id) + 1;
}

// Build one movement of a circuit at a tier: resolve the tier's
// variant, then the equipment fallback (a gated movement deploys its
// fallback while the tick is off — display-time gating, the RPE /
// Athlete rule).
function furBuildMovement(spec, band, settings) {
  const tier = spec.tiers[band];
  let id = spec.id, target = tier;
  if (tier && typeof tier === "object") { id = tier.id; target = tier.reps; }
  let definition = furMovements[id];
  if (definition?.needs && !settings.gear[definition.needs] && definition.fallback) {
    id = definition.fallback;
    definition = furMovements[id];
  }
  if (!definition) return null;
  return furMove(id, definition.name, 1, target, definition.unit ?? "reps", definition.detail,
    definition.perSide ?? false, null, {
      brief: definition.brief ?? "",
      weighted: definition.weighted ?? false,
      perHand: definition.perHand ?? false,
      ...(definition.low ? { low: definition.low } : {}),
      slot: definition.slot,
      jump: definition.jump ?? 0
    });
}

// The construction jump-contact count for a built circuit — the audit
// behind the design's caps (HIGH <= 60, MID <= 36, LOW 0). AMRAP
// counts per round (its rounds are unbounded; the clock bounds the
// total), every other format counts the whole session: for-time and
// intervals multiply by their rounds, EMOM by how often each movement
// comes up inside the tier's minutes.
function furContacts(circuit, exercises, band) {
  const perRound = exercises.reduce((total, exercise) =>
    total + (exercise.jump ?? 0) * (Number(exercise.target) || 0), 0);
  if (circuit.format === "amrap") return perRound;
  if (circuit.format === "fortime") return perRound * (circuit.rounds?.[band] ?? 1);
  if (circuit.format === "intervals") return perRound * (circuit.rounds ?? 1);
  if (circuit.format === "emom") {
    const minutes = furTierMinutes[band];
    return exercises.reduce((total, exercise, index) => {
      const turns = Math.floor((minutes - 1 - index) / exercises.length) + 1;
      return total + (exercise.jump ?? 0) * (Number(exercise.target) || 0) * Math.max(0, turns);
    }, 0);
  }
  return perRound;
}

// ---- Scores -------------------------------------------------------------------
//
// The journaled score is the progression record. One formatter serves
// the session's "last time" line, the log titles and the module's own
// checks: a finish time when one was recorded, otherwise rounds +
// reps, otherwise a bare rep total.
function furClockText(totalSeconds) {
  const seconds = Math.max(0, Math.round(Number(totalSeconds) || 0));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}
function furnaceScoreText(record) {
  if (!record) return null;
  const seconds = Number(record.scoreSeconds);
  if (Number.isFinite(seconds) && seconds > 0) return furClockText(seconds);
  const rounds = Number(record.scoreRounds), reps = Number(record.scoreReps);
  const hasRounds = Number.isFinite(rounds) && rounds > 0;
  const hasReps = Number.isFinite(reps) && reps > 0;
  if (hasRounds && hasReps) return `${rounds} rounds + ${reps} reps`;
  if (hasRounds) return `${rounds} rounds`;
  if (hasReps) return `${reps} reps`;
  return null;
}
// The most recent finished score on this circuit at this band — the
// comparison the session surfaces. A different tier's score is never
// the comparison: the tiers are different workouts.
function furLastScore(circuitId, band) {
  let best = null;
  for (const entry of Object.values(furJournalSessions())) {
    if (!entry?.finished || entry.circuit !== circuitId || entry.band !== band) continue;
    if (!furnaceScoreText(entry)) continue;
    if (!best || String(entry.finished) > String(best.finished)) best = entry;
  }
  return best;
}

// ---- Fatigue adaptations: preserve-first, circuit-native --------------------
//
// The same slot machinery as the other templates (one easing per
// slot, pain skips the hierarchy), with circuit-native steps:
// step 1 trims the slot's amounts ~25% (reps, metres, seconds);
// step 2 trims AND takes the jumping out of the slot; step 3
// substitutes the gentlest bodyweight alternative; step 4 removes —
// pain only, or pain with no alternative to swap to.

// The slot's gentlest existing alternative: the last bodyweight,
// non-jumping option in the movement's Alternatives list (the lists
// are authored with the bodyweight fallback last), gear-gated options
// only while their tick is on. Null when there is none to offer.
function furGentlestAlternative(exercise) {
  if (typeof swapChoices !== "function") return null;
  const activeKey = exercise?.logKey ?? exercise?.id;
  const visible = swapChoices(exercise).filter(option =>
    typeof swapOptionVisible !== "function" || swapOptionVisible(option, activeKey));
  const bodyweight = visible.filter(option => option.weighted === false);
  const grounded = bodyweight.filter(option => !(option.jump > 0));
  const pool = grounded.length ? grounded : bodyweight;
  return pool.length ? pool[pool.length - 1] : null;
}
// The slot's grounded (non-jumping) alternative for step 2 — any
// visible option that takes the jump out, weighted or not.
function furGroundedAlternative(exercise) {
  if (typeof swapChoices !== "function") return null;
  const activeKey = exercise?.logKey ?? exercise?.id;
  const visible = swapChoices(exercise).filter(option =>
    typeof swapOptionVisible !== "function" || swapOptionVisible(option, activeKey));
  const grounded = visible.filter(option => !(option.jump > 0));
  return grounded.length ? grounded[grounded.length - 1] : null;
}
function furTrimAmount(exercise, factor) {
  const target = Number(exercise.target);
  if (!Number.isFinite(target)) return exercise;
  const trimmed = Math.max(1, Math.round(target * factor));
  return trimmed === target ? exercise : { ...exercise, target: trimmed };
}
function furApplySlotAction(exercise, action) {
  const step = Number(action?.step);
  if (step === 4) return null;
  if (step === 3) {
    const gentlest = furGentlestAlternative(exercise);
    if (!gentlest) return action?.kind === "pain" ? null : exercise;
    if (action?.kind === "pain") {
      return { ...gentlest, detail: `${gentlest.detail} Pain swap — this replaces the ${exercise.name.toLowerCase()} today: stop and reassess, and end the session if the pain persists or sharpens.` };
    }
    return gentlest;
  }
  if (step === 2) {
    let next = furTrimAmount(exercise, 0.75);
    if ((next.jump ?? 0) > 0) {
      const grounded = furGroundedAlternative(next);
      if (grounded) next = { ...grounded, target: next.target };
      else next = furTrimAmount(next, 0.5);
    }
    return next;
  }
  if (step === 1) return furTrimAmount(exercise, 0.75);
  return exercise;
}
function furApplyAdaptations(exercise, record) {
  const actions = Array.isArray(record?.adaptations) ? record.adaptations : [];
  if (!actions.length) return exercise;
  const action = actions.find(item => item && item.slot === exercise.slot);
  if (!action) return exercise;
  return furApplySlotAction(exercise, action);
}

// Plan the easings for a deployed session — the same deterministic
// rules as the other templates: one easing per slot, pain skips the
// hierarchy, a LOW day substitutes (there is no density left to trim
// first), and a slot already at its floor is kept, with the why-line
// saying so.
function furPlanAdaptations(band, checkin, exercises) {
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
  const firstIndex = slot => exercises.findIndex(exercise => exercise.slot === slot);
  const slots = [...new Set([...soreBySlot.keys(), ...painBySlot.keys()])]
    .sort((a, b) => firstIndex(a) - firstIndex(b) || a.localeCompare(b));
  for (const slot of slots) {
    const candidates = exercises
      .map((exercise, index) => ({ exercise, index }))
      .filter(({ exercise, index }) => !claimed.has(index) && exercise.slot === slot);
    if (!candidates.length) continue;
    const painAreas = painBySlot.get(slot) ?? [];
    if (painAreas.length) {
      const step = candidates.some(({ exercise }) => furGentlestAlternative(exercise)) ? 3 : 4;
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
      if (candidates.some(({ exercise }) => furGentlestAlternative(exercise))) {
        adaptations.push({ slot, step: 3, kind: "sore", reason });
        notes.push(`${slot} slot swapped gentler for ${soreAreas[0].label.toLowerCase()}`);
        for (const { exercise, index } of candidates) {
          if (furApplySlotAction(exercise, { slot, step: 3, kind: "sore" }) !== exercise) claimed.add(index);
        }
      } else {
        notes.push(`${slot} already at its lightest — kept`);
      }
      continue;
    }
    const step = soreAreas.length >= 2 ? 2 : 1;
    const action = { slot, step, kind: "sore", reason };
    const changed = candidates.filter(({ exercise }) => furApplySlotAction(exercise, action) !== exercise);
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

function furWhyLine(checkin, band, notes) {
  if (!checkin || !band) return "";
  const base = `Workday ${checkin.workdayRpe} · Energy ${checkin.energy} · Soreness ${checkin.soreness} → ${rpeBandLabels[band] ?? String(band).toUpperCase()}`;
  return notes.length ? `${base} — ${notes.join(" · ")}` : base;
}

// The raw deployed build for a slot (circuit resolution + tier build,
// before any check-in adaptation) — shared by getSession and the
// deploy planner so both see the same session.
function furSessionBuild(weekIndex, dayIndex, record) {
  const settings = rpeSettings();
  const band = ["high", "mid", "low"].includes(record?.band) ? record.band : null;
  const deployed = band ?? "high";
  const circuit = furCircuitFor(weekIndex, dayIndex, record);
  const exercises = circuit.movements
    .map(spec => furBuildMovement(spec, deployed, settings))
    .filter(Boolean);
  return { settings, band, deployed, circuit, exercises };
}

// The deploy-time plan for a session whose record already carries its
// band and check-in: the adaptations to stamp and the why-line to
// show. Shared by the front end's deploy tap and the band banner's
// pre-start recompute, so the stamp and the session can never drift
// apart.
function rpeDeployPlan(weekIndex, dayIndex, record) {
  const checkin = record?.checkin ?? null;
  const result = checkin ? rpeCheckinResult(checkin, rpeSettings().experience)
    : { score: null, band: null, capsFired: [] };
  const band = ["high", "mid", "low"].includes(record?.band) ? record.band : result.band;
  const notes = [];
  if (result.capsFired.length) notes.push(`capped at MID — ${result.capsFired.join(", ")}`);
  let adaptations = [];
  if (checkin && band) {
    const plan = furPlanAdaptations(band, checkin, furSessionBuild(weekIndex, dayIndex, record).exercises);
    adaptations = plan.adaptations;
    notes.push(...plan.notes);
  }
  return { adaptations, whyLine: furWhyLine(checkin, band, notes), score: result.score, capsFired: result.capsFired };
}

// ---- Sessions -----------------------------------------------------------------

function getSession(weekIndex, dayIndex, record) {
  const base = { ...days[dayIndex], optional: false, focus: weeks[weekIndex].focus };
  const { deployed, band, circuit, exercises: raw } = furSessionBuild(weekIndex, dayIndex, record);
  // The record's stamped fatigue adaptations ease the deployment (a
  // step-4 pain removal drops the movement entirely).
  const exercises = raw
    .map(exercise => furApplyAdaptations(exercise, record))
    .filter(Boolean);
  const minutes = furTierMinutes[deployed];
  const number = furCircuitNumber(circuit);
  const last = band ? furLastScore(circuit.id, band) : null;
  const info = {
    id: circuit.id, number, name: circuit.name, format: circuit.format,
    formatLabel: furFormatLabels[circuit.format], minutes,
    rounds: circuit.format === "fortime" ? (circuit.rounds?.[deployed] ?? null)
      : circuit.format === "intervals" ? (circuit.rounds ?? null) : null,
    workSec: circuit.format === "intervals" ? circuit.workRest[deployed][0] : null,
    restSec: circuit.format === "intervals" ? circuit.workRest[deployed][1] : null,
    contacts: furContacts(circuit, raw, deployed),
    lastScore: last ? furnaceScoreText(last) : null,
    lastBand: last ? last.band : null,
    lastDate: last ? last.finished : null
  };
  return {
    ...base,
    rpePicker: !band, rpeBand: deployed, pickerRange: "10–20",
    name: band
      ? `Circuit ${number} · ${circuit.name}`
      : `Circuit ${number} · ${circuit.name} — readiness check`,
    warmup: "Two easy minutes of marching or light jogging in place, then one slow practice round of the circuit at half reps. The first minutes are the warm-up — start easier than you think and build into it.",
    focus: furFormatFocus[circuit.format],
    duration: minutes,
    exercises,
    furnaceCircuit: info
  };
}

// Every movement the library can deploy, across tiers, variants and
// equipment profiles, so sets or swaps logged under any deployment
// still render in History after the deployment changes.
function furExerciseCatalog() {
  const catalog = {};
  for (const [id, definition] of Object.entries(furMovements)) {
    catalog[id] = furMove(id, definition.name, 1, 10, definition.unit ?? "reps", definition.detail,
      definition.perSide ?? false, null, {
        weighted: definition.weighted ?? false,
        perHand: definition.perHand ?? false,
        ...(definition.low ? { low: definition.low } : {}),
        slot: definition.slot,
        jump: definition.jump ?? 0
      });
  }
  return catalog;
}

function journalExercises(week, day, record) {
  const planned = getSession(week, day, record).exercises;
  const plannedIds = new Set(planned.map(exercise => exercise.id));
  const catalog = furExerciseCatalog();
  const archived = Object.keys(record?.sets ?? {})
    .map(logKey => logKey.split(":")[0])
    .filter((id, index, ids) => !plannedIds.has(id) && catalog[id] && ids.indexOf(id) === index)
    .map(id => catalog[id]);
  return [...planned, ...archived];
}

// ---- Progression ---------------------------------------------------------------
//
// Circuits do not progress loads per set — the loads stay light and
// the SCORE is the progression record — so both lookups the shared
// chrome dispatches here return null, exactly the athlete module's
// shape for a program without a load table.
function rpeNextSetSuggestion() { return null; }
function rpeRecommendLift() { return null; }

// No Apple Health hand-off in furnace v1: the shared chrome reaches
// these only behind the RPE program's own gates, and they return null.
function rpeHealthPayload() { return null; }
function rpeHealthURL() { return null; }

// Volume (tonnage) fixtures for the v39 Training Volume system.
//
// Loads the real program.js + swaps.js + progression.js + stats.js into a vm
// and proves, against hand-computed fixtures, that tonnage counts only
// completed sets as logged load x logged reps; counts both hands for
// per-hand dumbbell work (the definition decides, never the name) but never
// doubles unilateral per-side logging; keeps bodyweight, timed, distance and
// explosive work in separate tallies; follows the performed-exercise key
// through swaps; and ignores unfinished sessions.
//
// Run: node volume.check.mjs   (exit code 0 = all passed)
import { loadStats, makeChecker } from "./stats-vm.mjs";

const { check, finish } = makeChecker();
const { run } = loadStats();

const row = (load, value, done = true, rpe = 7) => ({ load, value, rpe, done });
const day0 = {
  finished: "2026-03-02T15:00:00.000Z",
  sets: {
    // barbell: 225x5 + 235x3 completed; a draft (done:false) and a skipped, blank row never count;
    // a 0 lb "bodyweight" squat set goes to the bodyweight tally.
    squat: { 0: row(225, 5), 1: row(235, 3), 2: row(245, 5, false), 3: { load: "", value: "", done: false }, 4: row(0, 10) },
    // original per-hand dumbbell (perHandLifts): (40x8 + 45x6) x 2 hands
    "incline-db": { 0: row(40, 8), 1: row(45, 6) },
    // swap whose catalog option declares perHand: 50x10 x 2
    "incline-db:flat-dumbbell-bench-press": { 0: row(50, 10) },
    // swap that inherits weighted from the squat slot, one dumbbell: 40x10, no doubling
    "squat:goblet-squat": { 0: row(40, 10) },
    cmj: { 0: row("", 3), 1: row("", 3), 2: row("", 3) }, // explosive (jump drill)
    plank: { 0: row("", 30), 1: row("", 30) }, // timed, seconds
    calf: { 0: row("", 15) } // bodyweight reps
  }
};
const day1 = {
  finished: "2026-03-04T15:00:00.000Z",
  sets: {
    row: { 0: row(30, 10) }, // original per hand: 30x10 x 2 = 600
    "row:seated-cable-row": { 0: row(100, 10) }, // inherits perHand from the slot; the option does not declare it: 1000
    "row:single-arm-dumbbell-row": { 0: row(50, 8) }, // unilateral, logged per side: 400, never doubled
    lunge: { 0: row(25, 8) }, // two dumbbells, reps as logged: 25x8 x 2 = 400
    "mb-throw": { 0: row(10, 5) }, // weighted throw: explosive
    "mb-throw:explosive-cable-press": { 0: row(30, 8) }, // swap into the throw slot: explosive
    bench: { 0: row(185, 5) } // 925
  }
};
const day2 = {
  finished: "2026-03-06T15:00:00.000Z",
  sets: {
    deadlift: { 0: row(315, 3) }, // 945
    "deadlift:hex-bar-deadlift": { 0: row(275, 5) }, // 1375, kept apart from the original
    "step-up": { 0: row(20, 10) }, // per hand: 400
    sandbag: { 0: row(100, 60) } // weighted carry by distance (ft): distance tally, not tonnage
  }
};
const draft = { sets: { squat: { 0: row(315, 5) } } }; // never finished

globalThis.__sessions = { "10-0": day0, "10-1": day1, "10-2": day2, "10-3": draft };
const sessions = JSON.stringify(globalThis.__sessions);
const summary = key => run(`
  const sessions = ${sessions};
  const ctx = statsDefaultContext();
  return statsSessionSummary("${key}", sessions["${key}"], ctx);`);

const a = summary("10-0");
check("barbell: only completed sets count (225x5 + 235x3 + goblet 40x10 + per-hand fixtures)",
  a.exercises.squat.tonnage === 225 * 5 + 235 * 3, `squat tonnage ${a.exercises.squat.tonnage}`);
check("draft, blank/skipped rows never count (squat has 2 counted sets + 1 bodyweight set)",
  a.exercises.squat.sets.length === 3 && a.exercises.squat.sets.filter(s => s.volume > 0).length === 2);
check("per-hand original dumbbell counts both hands: (40x8 + 45x6) x 2 = 1180",
  a.exercises["incline-db"].tonnage === 1180, String(a.exercises["incline-db"].tonnage));
check("per-hand swap (option declares perHand) counts both hands: 50x10 x 2 = 1000 under its own key",
  a.exercises["incline-db:flat-dumbbell-bench-press"].tonnage === 1000);
check("a swap that is not per hand (goblet squat) is counted once: 40x10 = 400, apart from the barbell squat",
  a.exercises["squat:goblet-squat"].tonnage === 400 && a.exercises.squat.tonnage === 1830);
check("session tonnage is the hand-computed sum 1830 + 1180 + 1000 + 400 = 4410", a.tonnage === 4410, String(a.tonnage));
check("jump drill sets go to the explosive tally (3 sets, 9 reps), never tonnage",
  a.explosive.sets === 3 && a.explosive.reps === 9 && !a.exercises.cmj.tonnage);
check("timed work is a separate tally (2 sets, 60 seconds)", a.timed.sets === 2 && a.timed.seconds === 60);
check("bodyweight tally: calf raises (15) + the 0 lb squat set (10) = 2 sets, 25 reps",
  a.bodyweight.sets === 2 && a.bodyweight.reps === 25, JSON.stringify(a.bodyweight));
check("completed-set count excludes the draft and skipped rows: 3 squat + 2 incline + 1 flat + 1 goblet + 3 cmj + 2 plank + 1 calf = 13",
  a.completedSets === 13, String(a.completedSets));

const b = summary("10-1");
check("original per-hand row: 30x10 x 2 = 600", b.exercises.row.tonnage === 600);
check("a swap that merely INHERITS perHand from its slot is not doubled: seated cable row 100x10 = 1000",
  b.exercises["row:seated-cable-row"].tonnage === 1000);
check("unilateral single-arm row logged per side counts as logged: 50x8 = 400",
  b.exercises["row:single-arm-dumbbell-row"].tonnage === 400);
check("lunge (two dumbbells, reps as logged) = 25x8 x 2 = 400", b.exercises.lunge.tonnage === 400);
check("weighted throws and the swapped explosive press are explosive, not tonnage (2 sets, 13 reps)",
  b.explosive.sets === 2 && b.explosive.reps === 13 && !b.exercises["mb-throw"].tonnage &&
  !b.exercises["mb-throw:explosive-cable-press"].tonnage);
check("session tonnage 600 + 1000 + 400 + 400 + 925 = 3325", b.tonnage === 3325, String(b.tonnage));

const c = summary("10-2");
check("weighted carry by distance goes to the distance tally (60 ft), never tonnage",
  c.distance.ft === 60 && !c.exercises.sandbag.tonnage);
check("swap and original of the same slot stay distinct: deadlift 945, hex-bar 1375",
  c.exercises.deadlift.tonnage === 945 && c.exercises["deadlift:hex-bar-deadlift"].tonnage === 1375);
check("original step-up counts both hands: 20x10 x 2 = 400", c.exercises["step-up"].tonnage === 400);
check("session tonnage 945 + 1375 + 400 = 2720", c.tonnage === 2720, String(c.tonnage));

// Definition vs name: custom definitions prove the classifier reads metadata, not the name string.
const definitions = run(`
  const loaded = (name, extra) => ({id: "x", name, weighted: true, unit: "reps", ...extra});
  return {
    namedDumbbellNotPerHand: statsPerHand(loaded("Dumbbell squat", {perHand: false})),
    namedBarbellButPerHand: statsPerHand(loaded("Barbell row", {perHand: true})),
    repsSide: statsExerciseKind(loaded("Split squat", {unit: "reps/side"})),
    seconds: statsExerciseKind(loaded("Weighted hold", {unit: "sec"})),
    minutes: statsExerciseKind({id: "z", name: "Easy walk", weighted: false, unit: "min"}),
    plyoFlag: statsExerciseKind({id: "z", name: "Lateral bound", weighted: false, plyo: true, unit: "reps"}),
    swingByName: statsExerciseKind(loaded("Kettlebell swing", {})),
    plainLoaded: statsExerciseKind(loaded("Leg press", {})),
    plainBodyweight: statsExerciseKind({id: "z", name: "Push-up", weighted: false, unit: "reps"})
  };`);
check("per-hand comes from the definition: 'Dumbbell squat' with perHand:false is not doubled",
  definitions.namedDumbbellNotPerHand === false);
check("per-hand comes from the definition: 'Barbell row' with perHand:true is doubled (original definition)",
  definitions.namedBarbellButPerHand === true);
check("unit reps/side is loaded work", definitions.repsSide === "loaded");
check("timed units (sec, min) never reach tonnage", definitions.seconds === "timed" && definitions.minutes === "timed");
check("plyo flag and explosive names are explosive; plain loaded / bodyweight classify correctly",
  definitions.plyoFlag === "explosive" && definitions.swingByName === "explosive" &&
  definitions.plainLoaded === "loaded" && definitions.plainBodyweight === "bodyweight");

// History: only finished sessions, oldest first, idempotent.
const history = run(`
  const sessions = ${sessions};
  const first = statsHistory(sessions);
  const again = statsHistory(sessions);
  return {keys: first.map(s => s.key), same: JSON.stringify(first) === JSON.stringify(again),
    lifetime: statsTotals(first).tonnage};`);
check("history holds finished sessions only, oldest first", history.keys.join() === "10-0,10-1,10-2");
check("derivation is idempotent (same journal -> identical figures)", history.same);
check("lifetime tonnage 4410 + 3325 + 2720 = 10455", history.lifetime === 10455, String(history.lifetime));

// The journal is read only.
const untouched = run(`
  const sessions = ${sessions};
  const before = JSON.stringify(sessions);
  statsHistory(sessions);
  return JSON.stringify(sessions) === before;`);
check("deriving stats never mutates the journal rows", untouched);

finish();

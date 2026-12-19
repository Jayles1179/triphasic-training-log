// Workout timer checks (REC-TIMER-001, Dec 16 2026).
//
// Owner report: "Workout time 19:23:31 — it continuously runs, there
// is no stop start." Root cause: the elapsed clock was pure wall-clock
// since the journaled workoutStartedAt stamp, with no pause; closing
// the app mid-workout and reopening the next day kept counting.
//
// This check proves, behaviorally on the shipped pure functions:
//  (a) pause freezes the elapsed clock and persists the accumulation;
//  (b) resume restarts from the saved elapsed, not wall-clock since
//      the original start (reload/away time never counts);
//  (c) a stale running session (>2h untouched) auto-pauses on restore,
//      frozen at last activity, flagged for resume-or-erase — the
//      19-hour regression case;
//  (d) two-strike erase: one tap never erases, a second tap inside
//      the window does, a late second tap only re-arms;
//  (e) erase clears sets/note/clocks/stamps, keeps check-in/swaps;
//  (f) wiring: clock-bar Pause/Resume/Reset controls, click handlers,
//      boot + journal-sync stale settling, activity stamping on
//      pagehide, and the worker validator accepting the new fields.
//
// Run: node workout-timer.check.mjs   (exit 0 = all checks passed)
import { readFileSync } from "node:fs";

const webDir = new URL("../production-source/web/", import.meta.url);
const appJs = readFileSync(new URL("app.js", webDir), "utf8");
const journalJs = readFileSync(new URL("journal.js", webDir), "utf8");
const worker = readFileSync(new URL("../production-source/worker/index.mjs", import.meta.url), "utf8");

let passed = 0;
function check(name, ok) {
  if (!ok) throw new Error("FAILED: " + name);
  passed++;
  console.log("ok -", name);
}

// Extract the pure timer functions from the shipped source and run them.
const start = appJs.indexOf("function workoutElapsed");
const end = appJs.indexOf("function clockText");
if (start < 0 || end < 0) throw new Error("timer functions not found");
const state = { sessions: {} };
let persistCalls = 0;
const persist = () => { persistCalls++; };
const factory = new Function("state", "persist",
  appJs.slice(start, end) +
  "\nreturn { workoutElapsed, workoutRunning, workoutPaused, pauseWorkout," +
  " resumeWorkout, workoutStale, autoPauseStaleWorkout, settleStaleWorkouts," +
  " plannedWorkoutMinutes, workoutCapMs, workoutCapReached, autoStopWorkout," +
  " stampPlannedWorkoutMinutes, settleWorkoutTimer," +
  " eraseStrike, eraseArmed, eraseWorkoutRecord, WORKOUT_STALE_MS, ERASE_ARM_MS };");
const T = factory(state, persist);
const H = 3600_000, M = 60_000;

// (a) pause freezes
let r = { sets: {}, note: "", workoutStartedAt: 1_000_000 };
check("running elapsed is wall-clock segment", T.workoutElapsed(r, 1_000_000 + 30 * M) === 30 * M);
check("pause succeeds while running", T.pauseWorkout(r, 1_000_000 + 30 * M) === true);
check("pause folds segment into elapsed and stamps paused-at",
  r.workoutElapsedMs === 30 * M && r.workoutStartedAt === undefined &&
  r.workoutPausedAt === 1_000_000 + 30 * M && T.workoutPaused(r));
check("paused clock does not advance over 19 hours away",
  T.workoutElapsed(r, 1_000_000 + 19 * H) === 30 * M);
check("pause is a no-op when already paused", T.pauseWorkout(r, 1_000_000 + 19 * H) === false);

// (b) resume from saved elapsed
const resumeAt = 1_000_000 + 19 * H;
check("resume succeeds from paused", T.resumeWorkout(r, resumeAt) === true);
check("resume clears paused stamps and restarts segment",
  r.workoutStartedAt === resumeAt && r.workoutPausedAt === undefined);
check("10 min after resume, elapsed is 40 min — away time excluded",
  T.workoutElapsed(r, resumeAt + 10 * M) === 40 * M);
check("resume is a no-op while running", T.resumeWorkout(r, resumeAt + 11 * M) === false);
check("resume refuses a finished record",
  T.resumeWorkout({ finished: "2026-12-16T00:00:00.000Z", workoutElapsedMs: 5 }, resumeAt) === false);

// (c) stale auto-pause — the 19:23:31 regression
let legacy = { sets: {}, note: "", workoutStartedAt: 0 }; // no activity stamp
check("legacy 19h running session is stale", T.workoutStale(legacy, 19 * H + 23 * M) === true);
check("auto-pause freezes it and flags resume-or-erase",
  T.autoPauseStaleWorkout(legacy, 19 * H + 23 * M) === true &&
  legacy.workoutStartedAt === undefined && legacy.workoutAutoPaused === true &&
  T.workoutPaused(legacy));
check("frozen legacy clock no longer counts",
  T.workoutElapsed(legacy, 40 * H) === T.workoutElapsed(legacy, 20 * H));

let tracked = { sets: {}, note: "", workoutStartedAt: 0, workoutLastActiveAt: 45 * M };
check("session touched 45 min in, reopened next day, is stale",
  T.workoutStale(tracked, 19 * H) === true);
T.autoPauseStaleWorkout(tracked, 19 * H);
check("tracked stale session freezes at last activity (45 min, not 19 h)",
  tracked.workoutElapsedMs === 45 * M);
check("recently active session is not stale",
  T.workoutStale({ workoutStartedAt: 0, workoutLastActiveAt: 100 * M }, 100 * M + 30 * M) === false);
check("finished session is never stale-paused",
  T.autoPauseStaleWorkout({ finished: "x", workoutStartedAt: 0 }, 99 * H) === false);

state.sessions = { "0-0": { sets: {}, note: "", workoutStartedAt: 0, workoutLastActiveAt: 10 * M },
                   "0-1": { sets: {}, note: "" } };
check("settleStaleWorkouts freezes stale sessions and persists once",
  T.settleStaleWorkouts(5 * H) === true && persistCalls === 1 &&
  state.sessions["0-0"].workoutElapsedMs === 10 * M);
check("settleStaleWorkouts is idempotent", T.settleStaleWorkouts(6 * H) === false && persistCalls === 1);

// (d) two-strike erase
check("first Reset tap only arms", T.eraseStrike("0-0", 1000) === "arm" && T.eraseArmed("0-0", 2000));
check("second tap inside window erases", T.eraseStrike("0-0", 3000) === "erase" && !T.eraseArmed("0-0", 3000));
check("tap after window only re-arms, never erases",
  T.eraseStrike("0-0", 10_000) === "arm" &&
  T.eraseStrike("0-0", 10_000 + T.ERASE_ARM_MS + 1) === "arm");
check("arming one day does not arm another",
  T.eraseStrike("0-1", 20_000) === "arm" && !T.eraseArmed("0-0", 20_000));

// (e) erase scope
let full = { sets: { squat: { 0: { value: 5 } } }, note: "hi", workoutStartedAt: 1,
  workoutElapsedMs: 9, workoutPausedAt: 2, workoutLastActiveAt: 3, workoutAutoPaused: true,
  workoutAutoStopped: true, workoutPlannedMin: 60,
  circuitStartedAt: 4, circuitElapsedMs: 5, scoreRounds: 3, avgRpe: 8,
  checkin: { energy: 7 }, swaps: { squat: "box-squat" } };
T.eraseWorkoutRecord(full);
check("erase clears sets, note, clocks and stamps",
  Object.keys(full.sets).length === 0 && full.note === "" &&
  full.workoutStartedAt === undefined && full.workoutElapsedMs === undefined &&
  full.workoutPausedAt === undefined && full.workoutAutoStopped === undefined &&
  full.workoutPlannedMin === undefined && full.circuitStartedAt === undefined &&
  full.scoreRounds === undefined && full.avgRpe === undefined);
check("erase keeps the day's check-in and swaps",
  full.checkin.energy === 7 && full.swaps.squat === "box-squat");

// (g) auto-stop cap (REC-TIMER-002): planned + 60 min grace.
// Jason's example: workout calls for an hour, time at 2 hours -> stop.
let cap60 = { sets: { squat: { 0: { value: 5 } } }, note: "keep me",
  workoutStartedAt: 0, workoutPlannedMin: 60, workoutLastActiveAt: 119 * M };
check("planned 60 does not stop at 119 min",
  T.autoStopWorkout(cap60, 119 * M) === false && cap60.workoutStartedAt === 0);
check("planned 60 auto-stops at 120 min, frozen exactly at cap",
  T.autoStopWorkout(cap60, 120 * M) === true &&
  cap60.workoutElapsedMs === 120 * M && cap60.workoutStartedAt === undefined &&
  cap60.workoutAutoStopped === true && T.workoutPaused(cap60));
check("auto-stop preserves logged sets and note",
  cap60.sets.squat[0].value === 5 && cap60.note === "keep me");
check("auto-stopped clock never counts past cap",
  T.workoutElapsed(cap60, 19 * H) === 120 * M);
check("explicit resume past cap re-plans another grace hour",
  T.resumeWorkout(cap60, 19 * H) === true && cap60.workoutAutoStopped === undefined &&
  T.autoStopWorkout(cap60, 19 * H + 59 * M) === false &&
  T.autoStopWorkout(cap60, 19 * H + 60 * M) === true &&
  cap60.workoutElapsedMs === 180 * M);

let cap30 = { sets: {}, note: "", workoutStartedAt: 0, workoutPlannedMin: 30 };
check("planned 30 does not stop at 89 min", T.autoStopWorkout(cap30, 89 * M) === false);
check("planned 30 auto-stops at 90 min",
  T.autoStopWorkout(cap30, 90 * M) === true && cap30.workoutElapsedMs === 90 * M);
let cap90 = { sets: {}, note: "", workoutStartedAt: 0, workoutPlannedMin: 90 };
check("planned 90 auto-stops at 150 min, not 120",
  T.autoStopWorkout(cap90, 120 * M) === false &&
  T.autoStopWorkout(cap90, 150 * M) === true && cap90.workoutElapsedMs === 150 * M);

// Paused/away time excluded: 30 min run, 5 h paused, 89 min run = 119.
let pausedCap = { sets: {}, note: "", workoutStartedAt: 0, workoutPlannedMin: 60 };
T.pauseWorkout(pausedCap, 30 * M);
T.resumeWorkout(pausedCap, 30 * M + 5 * H);
check("paused time does not count toward cap",
  T.autoStopWorkout(pausedCap, 30 * M + 5 * H + 89 * M) === false &&
  T.autoStopWorkout(pausedCap, 30 * M + 5 * H + 90 * M) === true &&
  pausedCap.workoutElapsedMs === 120 * M);

// Boot/sync settle: crossed cap while closed freezes at cap, not beyond.
let crossed = { sets: { bench: { 0: { value: 8 } } }, note: "",
  workoutStartedAt: 0, workoutPlannedMin: 60, workoutLastActiveAt: 115 * M };
check("boot-settle freezes crossed-cap session at cap with sets preserved",
  T.settleWorkoutTimer(crossed, 19 * H) === true &&
  crossed.workoutElapsedMs === 120 * M && crossed.workoutAutoStopped === true &&
  crossed.sets.bench[0].value === 8);
let legacyCap = { sets: {}, note: "", workoutStartedAt: 0 }; // no stamps at all
check("legacy 19h session settles at default cap (planned 60 -> 120)",
  T.settleWorkoutTimer(legacyCap, 19 * H + 23 * M) === true &&
  legacyCap.workoutElapsedMs === 120 * M && legacyCap.workoutAutoStopped === true);
let abandoned = { sets: {}, note: "", workoutStartedAt: 0,
  workoutPlannedMin: 60, workoutLastActiveAt: 45 * M };
check("abandoned before cap still stale-freezes at last activity (45 min)",
  T.settleWorkoutTimer(abandoned, 19 * H) === true &&
  abandoned.workoutElapsedMs === 45 * M && abandoned.workoutAutoPaused === true &&
  abandoned.workoutAutoStopped === undefined);

// Normal workout under cap untouched; finished records never capped.
let normal = { sets: {}, note: "", workoutStartedAt: 0, workoutPlannedMin: 60,
  workoutLastActiveAt: 55 * M };
check("normal 55 min workout untouched by settle and cap",
  T.settleWorkoutTimer(normal, 56 * M) === false &&
  normal.workoutStartedAt === 0 && T.workoutElapsed(normal, 56 * M) === 56 * M);
check("finished record never auto-stops or caps",
  T.autoStopWorkout({ finished: "x", workoutStartedAt: 0, workoutPlannedMin: 30 }, 99 * H) === false &&
  T.workoutElapsed({ finished: "x", workoutElapsedMs: 200 * M }, 99 * H) === 200 * M);

// Planned-duration sources follow the template standard.
check("planned minutes: stamp > time budget > day5 > default 60",
  T.plannedWorkoutMinutes({ workoutPlannedMin: 45, timeBudget: 30 }) === 45 &&
  T.plannedWorkoutMinutes({ timeBudget: 30 }) === 30 &&
  T.plannedWorkoutMinutes({ day5Option: { minutes: 20 } }) === 20 &&
  T.plannedWorkoutMinutes({}) === 60);
let stamp = { sets: {}, note: "" };
check("stamp rounds estimate up to 5 min and never restamps",
  T.stampPlannedWorkoutMinutes(stamp, 57.3) === true && stamp.workoutPlannedMin === 60 &&
  T.stampPlannedWorkoutMinutes(stamp, 30) === false && stamp.workoutPlannedMin === 60);

// (f) wiring in shipped sources
for (const token of ['"pause-workout"', '"resume-workout"', "data-cga-menu-pause",
    "cga-settings-menu", "paused and saved", "settleStaleWorkouts();",
    'window.addEventListener("pagehide", stampWorkoutActivity)']) {
  check(`app.js wires ${JSON.stringify(token)}`, appJs.includes(token));
}
check("the floating clock no longer carries a second Reset (it lives in Workout settings)", !appJs.includes('id="reset-workout"'));
check("journal sync settles stale workouts after merge",
  journalJs.includes("settleStaleWorkouts"));
for (const token of ["auto-stopped at", "longer than a normal session",
    "autoStopWorkout(record)", "stampPlannedWorkoutMinutes(record"]) {
  check(`app.js wires REC-TIMER-002 ${JSON.stringify(token)}`, appJs.includes(token));
}
for (const token of ["workoutPausedAt:numeric", "workoutLastActiveAt:numeric", "workoutAutoPaused:",
    "workoutPlannedMin:numeric", "workoutAutoStopped:"]) {
  check(`worker validator accepts ${token}`, worker.includes(token));
}

console.log(`\n${passed} checks passed`);

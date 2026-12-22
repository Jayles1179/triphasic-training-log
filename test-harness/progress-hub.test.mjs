// My Progress hub (Issue #178): pure formula tests.
// Run: node --test test-harness/progress-hub.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import vm from "node:vm";

const require = createRequire(import.meta.url);
const WEB = new URL("../production-source/web/", import.meta.url);
const hub = require(new URL("progress-hub.js", WEB).pathname);
const source = readFileSync(new URL("progress-hub.js", WEB), "utf8");

test("member-local calendar dates follow the timezone offset", () => {
  // 03:00 UTC on Dec 22 is still Dec 21 in New York (UTC-5) but Dec 22 in Sydney (UTC+10).
  assert.equal(hub.hubLocalDay("2026-12-22T03:00:00Z", 300), "2026-12-21");
  assert.equal(hub.hubLocalDay("2026-12-22T03:00:00Z", -600), "2026-12-22");
  assert.equal(hub.hubLocalDay("not a date", 0), null);
});

test("weekly goal: base target, capped by program days, never below 1", () => {
  assert.equal(hub.hubWeeklyGoal({base: 3, programDays: 4, done: 0}).target, 3);
  assert.equal(hub.hubWeeklyGoal({base: 5, programDays: 3, done: 0}).target, 3);
  assert.equal(hub.hubWeeklyGoal({base: 0, programDays: 4, done: 0}).target, 1);
  const met = hub.hubWeeklyGoal({base: 2, programDays: 4, done: 3});
  assert.equal(met.met, true);
  assert.equal(met.percent, 100);
});

test("weekly goal eases for recovery, low readiness and occupational fatigue, once, and never rises", () => {
  const deload = hub.hubWeeklyGoal({base: 3, programDays: 4, deload: true, done: 0});
  assert.deepEqual([deload.target, deload.adjusted, deload.reasons], [2, true, ["planned recovery week"]]);
  assert.equal(hub.hubWeeklyGoal({base: 3, programDays: 4, sessionsInWeek: [{band: "low"}], done: 0}).target, 2);
  assert.equal(hub.hubWeeklyGoal({base: 3, programDays: 4, sessionsInWeek: [{preFlight: {skipped: false, readiness_score: 3}}], done: 0}).target, 2);
  const work = hub.hubWeeklyGoal({base: 3, programDays: 4, sessionsInWeek: [{occupationalTier: 3}], done: 0});
  assert.deepEqual([work.target, work.reasons], [2, ["high work fatigue this week"]]);
  // A recovery week with low readiness eases once, not twice.
  assert.equal(hub.hubWeeklyGoal({base: 3, programDays: 4, deload: true, sessionsInWeek: [{band: "low"}], done: 0}).target, 2);
  // A missed earlier week never raises the next target.
  assert.equal(hub.hubWeeklyGoal({base: 3, programDays: 4, sessionsInWeek: [{band: "high"}], done: 0}).target, 3);
  assert.equal(hub.hubWeeklyGoal({base: 1, programDays: 4, deload: true, done: 0}).target, 1);
});

test("consistency counts consecutive weeks on goal; a recovery week neither breaks nor extends the run", () => {
  const weeks = goals => new Map(goals.map((goal, week) => [week, goal]));
  const on = {met: true}, off = {met: false}, recovery = {met: false, deload: true};
  assert.equal(hub.hubConsistency(weeks([on, on, on]), 2), 3);
  // The latest week still underway does not break the run.
  assert.equal(hub.hubConsistency(weeks([on, on, off]), 2), 2);
  assert.equal(hub.hubConsistency(weeks([on, recovery, on]), 2), 2);
  assert.equal(hub.hubConsistency(weeks([on, off, on, on]), 3), 2);
  assert.equal(hub.hubConsistency(new Map(), null), 0);
});

test("average effort uses rated completed sets only, with the sample size", () => {
  assert.deepEqual(hub.hubEffort([{rpeTotal: 21, rpeCount: 3}, {rpeTotal: 16, rpeCount: 2}]), {avg: 7.4, count: 5});
  assert.deepEqual(hub.hubEffort([{rpeTotal: 0, rpeCount: 0}]), {avg: null, count: 0});
});

test("strength series skips sessions without an estimate and honours the window", () => {
  const item = {points: [
    {at: "2026-10-01T10:00:00Z", session: "0-0", estimate: 100, bestSet: {load: 80, value: 8}},
    {at: "2026-11-20T10:00:00Z", session: "1-0", estimate: null, bestSet: null},
    {at: "2026-12-10T10:00:00Z", session: "2-0", estimate: 120, bestSet: {load: 95, value: 8}}
  ]};
  assert.deepEqual(hub.hubStrengthSeries(item).map(p => p.estimate), [100, 120]);
  assert.deepEqual(hub.hubStrengthSeries(item, "2026-11-01T00:00:00Z").map(p => p.estimate), [120]);
  assert.deepEqual(hub.hubStrengthSeries(undefined), []);
});

test("muscle coverage: primary counts 1, secondary 0.5, ratio capped, conditioning ignored, unknown listed", () => {
  const {groups, unmapped} = hub.hubMuscleCoverage(
    [{name: "Back squat", sets: 4}, {name: "Barbell bench press", sets: 3}, {name: "Easy walk", sets: 1}, {name: "Mystery move", sets: 2}],
    [{name: "Back squat", sets: 6}, {name: "Barbell bench press", sets: 1}, {name: "Mystery move", sets: 2}]);
  assert.deepEqual([groups.quads.planned, groups.quads.done, groups.quads.ratio], [4, 6, 1]);
  assert.deepEqual([groups.hamstrings.planned, groups.hamstrings.done], [2, 3]);
  assert.deepEqual([groups.chest.planned, groups.chest.done], [3, 1]);
  assert.equal(groups.shoulders.planned, 1.5);
  assert.equal(groups.calves.ratio, null, "nothing planned means no ratio, never 0%");
  assert.deepEqual(unmapped, ["Mystery move"]);
});

test("every pinned exercise name maps to a muscle group or is marked conditioning/mobility", () => {
  const ctx = vm.createContext({URLSearchParams});
  vm.runInContext(readFileSync(new URL("exercise-videos.js", WEB), "utf8") + ";globalThis.__pins = pinnedExerciseVideos;", ctx);
  const names = Object.keys(ctx.__pins);
  assert.ok(names.length > 300);
  const missing = names.filter(name => !hub.hubMuscleMap(name));
  assert.deepEqual(missing, [], "add a rule in HUB_MUSCLE_RULES for each new exercise name");
  // Spot checks for names that once matched the wrong rule.
  assert.deepEqual(hub.hubMuscleMap("Benchmark · Side plank hold").primary, ["core"]);
  assert.deepEqual(hub.hubMuscleMap("Cable wood chop").primary, ["core"]);
  assert.deepEqual(hub.hubMuscleMap("Bench-supported dumbbell row").primary, ["upperBack", "lats"]);
  assert.deepEqual(hub.hubMuscleMap("Close-grip bench press").primary, ["triceps"]);
  assert.equal(hub.hubMuscleMap("Norwegian 4×4 · rower").conditioning, true);
});

test("the hub reads only the signed-in member's journal and sends nothing anywhere", () => {
  // No network, storage or AI access: tenant isolation stays with the
  // server's per-session journal, and nothing leaves the device unless the
  // member taps Share.
  for (const banned of ["fetch(", "XMLHttpRequest", "localStorage", "sessionStorage", "sendBeacon", "indexedDB", "anthropic", "openai"]) {
    assert.ok(!source.includes(banned), `progress-hub.js must not use ${banned}`);
  }
  assert.ok(!/journal-account|display_name|email/.test(source), "no member identifiers are read");
});

// Issue #272 D5 parity: Coach's fallback limit must match the working-set cap
// exposed by activeExercises(session, record) for every program, all 48 weeks,
// every band and screening state, Pre-Flight none/1/3 and readiness-v2 tiers.
// The active list matters: rotated and swapped exercises carry their own
// readiness cap. Tests/benchmarks never set the working limit, and a day with
// no working cap uses its band limit (LOW = 6). An at-limit session never warns.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import {
  programFiles, screeningForState, screeningGroups, screeningStates,
  realContext, realActiveExercises, plannedSwapsFor, sessionLimit, realRpeLimit
} from "./rpe-limit-fixture.mjs";

const coachingSource = readFileSync(new URL("../production-source/web/trainer-coaching.js", import.meta.url), "utf8");
const coach = vm.createContext({});
vm.runInContext(coachingSource + `;globalThis.api={
  trainerPrescribedRpeLimit, trainerSessionRpeLimit, trainerRecentSignals, trainerPlan, trainerRpeLimit
};`, coach);
const {trainerPrescribedRpeLimit, trainerSessionRpeLimit, trainerRecentSignals} = coach.api;

test("Coach limit matches activeExercises working caps and at-limit sessions stay quiet", () => {
  let checked = 0;
  for (const program of Object.keys(programFiles)) {
    for (const group of screeningGroups()) {
      const context = realContext(program, {screening: group.realMeta});
      for (let week = 0; week < 48; week++) {
        for (let day = 0; day < context.api.days.length; day++) {
          for (const band of ["high", "mid", "low"]) {
            for (const preFlight of [null, 1, 3]) {
              for (const swaps of [true, false]) {
                const options = {band, preFlight, screening: group.states[0]};
                const baseRecord = {sets: {}, band, cycleVersion: 1};
                if (preFlight !== null) baseRecord.preFlight = {readiness_score: preFlight, skipped: false};
                const record = swaps ? {...baseRecord, swaps: plannedSwapsFor(context, week, day, options)} : baseRecord;
                for (const stateName of group.states) {
                  const state = screeningForState(stateName);
                  const {active} = realActiveExercises(program, week, day, {...options, band, preFlight, swaps});
                  const realLimit = sessionLimit({exercises: active}, band);
                  const coachLimit = trainerPrescribedRpeLimit(program, `${week}-${day}`, record, state.context);
                  assert.ok(coachLimit <= realLimit,
                    `${program} week ${week + 1} day ${day + 1} ${band} ${stateName} preflight ${preFlight}: Coach ${coachLimit} > real ${realLimit}`);
                  assert.equal(coachLimit, realLimit,
                    `${program} week ${week + 1} day ${day + 1} ${band} ${stateName} preflight ${preFlight} swaps ${swaps}: Coach ${coachLimit} != real ${realLimit}`);
                  const workout = {
                    program, key: `${week}-${day}`, kind: "workout", band,
                    effort: realLimit, rpeLimit: coachLimit,
                    exercises: [{id: "parity", cap: coachLimit, sets: [{rpe: realLimit}, {rpe: realLimit}]}]
                  };
                  const signals = trainerRecentSignals([workout, workout]);
                  assert.equal(signals.highEffort, 0,
                    `${program} week ${week + 1} day ${day + 1} ${band} ${stateName} preflight ${preFlight}: at-limit session warned`);
                  if (band !== "low") assert.equal(signals.caution, false,
                    `${program} week ${week + 1} day ${day + 1} ${band} ${stateName} preflight ${preFlight}: at-limit session triggered caution`);
                  checked++;
                }
              }
            }
          }
        }
      }
    }
  }
  assert.ok(checked >= 240000, `checked ${checked} program/week/day/band/screening/preflight active cases`);
});

test("readinessScore v2 limits match activeExercises and at-limit sessions stay quiet", () => {
  let checked = 0;
  for (const program of Object.keys(programFiles)) {
    for (const group of screeningGroups()) {
      const context = realContext(program, {screening: group.realMeta});
      for (let cycleWeek = 0; cycleWeek < 8; cycleWeek++) {
        for (let day = 0; day < context.api.days.length; day++) {
          for (const band of ["high", "mid", "low"]) {
            for (const tier of [1, 2, 3, 4]) {
              for (const swaps of [true, false]) {
                const readinessScore = {version: "readiness-v2", tier, total: 50};
                const record = {sets: {}, band, cycleVersion: 1, readinessScore};
                const options = {band, readinessScore, screening: group.states[0]};
                if (swaps) record.swaps = plannedSwapsFor(context, cycleWeek, day, options);
                for (const stateName of group.states) {
                  const state = screeningForState(stateName);
                  const session = context.api.getSession(cycleWeek, day, {sets: {}, band, cycleVersion: 1, readinessScore});
                  const activeRecord = swaps ? record : {...record, swaps: {}};
                  const active = context.api.activeExercises(session, {...activeRecord, finished: "2026-12-01T00:00:00.000Z"});
                  const realLimit = sessionLimit({exercises: active}, band);
                  const coachLimit = trainerPrescribedRpeLimit(program, `${cycleWeek}-${day}`, record, state.context);
                  assert.ok(coachLimit <= realLimit,
                    `${program} cycle week ${cycleWeek + 1} day ${day + 1} ${band} ${stateName} tier ${tier}: Coach ${coachLimit} > real ${realLimit}`);
                  assert.equal(coachLimit, realLimit,
                    `${program} cycle week ${cycleWeek + 1} day ${day + 1} ${band} ${stateName} tier ${tier} swaps ${swaps}: Coach ${coachLimit} != real ${realLimit}`);
                  const workout = {
                    program, key: `${cycleWeek}-${day}`, kind: "workout", band,
                    effort: realLimit, rpeLimit: coachLimit,
                    exercises: [{id: "parity", cap: coachLimit, sets: [{rpe: realLimit}, {rpe: realLimit}]}]
                  };
                  const signals = trainerRecentSignals([workout, workout]);
                  assert.equal(signals.highEffort, 0,
                    `${program} cycle week ${cycleWeek + 1} day ${day + 1} ${band} ${stateName} tier ${tier}: at-limit session warned`);
                  checked++;
                }
              }
            }
          }
        }
      }
    }
  }
  assert.ok(checked >= 40000, `checked ${checked} readinessScore cases`);
});

test("all six screening states are covered", () => {
  assert.deepEqual(screeningStates.sort(), ["cleared", "cleared45", "coachCleared45", "fixed", "pending", "unscreened"]);
});

test("IGNITION novice active session limit is 6 and Coach saves and checks it", () => {
  const noviceSettings = {"triphasic-ignition-settings:ignition": JSON.stringify({experience: "novice"})};
  const context = realContext("ignition", {settings: noviceSettings});
  const record = {sets: {}, band: "high", cycleVersion: 1};
  const session = context.api.getSession(5, 0, record);
  const active = context.api.activeExercises(session, {...record, finished: "2026-12-01T18:00:00.000Z", swaps: {}});
  assert.equal(sessionLimit({exercises: active}, "high"), 6, "IGNITION novice real active limit is 6");
  assert.equal(trainerSessionRpeLimit(active, "high"), 6);
  assert.equal(trainerPrescribedRpeLimit("ignition", "5-0", {band: "high", rpeLimit: 6}, null), 6);
  // The novice setting is device-local, so the saved limit carries it.
  const workouts = [
    {program: "ignition", key: "4-0", kind: "workout", band: "high", effort: 8, rpeLimit: 6, exercises: []},
    {program: "ignition", key: "5-0", kind: "workout", band: "high", effort: 8, rpeLimit: 6, exercises: []}
  ];
  const signals = trainerRecentSignals(workouts);
  assert.equal(signals.highEffort, 2, "saved IGNITION novice limit warns at effort 8");
  assert.equal(signals.caution, true);
});

test("Tempered age 45+ Pre-Flight 1 active swaps cap at 5 on weeks 9 and 10", () => {
  for (const [week, day] of [[8, 2], [9, 0]]) {
    const options = {band: "low", preFlight: 1, screening: "cleared45", swaps: true};
    const real = realRpeLimit("conjugate", week, day, options);
    assert.equal(real, 5, `Tempered week ${week + 1} day ${day + 1} active limit is 5`);
    const swaps = plannedSwapsFor(
      realContext("conjugate", {screening: screeningForState("cleared45").realMeta}),
      week, day, options);
    const entry = {
      band: "low", cycleVersion: 1, swaps,
      preFlight: {readiness_score: 1, skipped: false}
    };
    const coachLimit = trainerPrescribedRpeLimit("conjugate", `${week}-${day}`, entry,
      {status: "cleared", over45: true, coachCleared: false});
    assert.equal(coachLimit, real);
    const workouts = [entry, entry].map(item => ({
      program: "conjugate", key: `${week}-${day}`, kind: "workout", band: "low",
      effort: 7, rpeLimit: coachLimit, exercises: []
    }));
    const signals = trainerRecentSignals(workouts);
    assert.equal(signals.highEffort, 2, `Tempered week ${week + 1} day ${day + 1}: effort 7 warns at limit 5`);
    assert.equal(signals.caution, true);
  }
});

test("benchmark caps never set the working limit and a LOW day with no cap stays 6", () => {
  assert.equal(realRpeLimit("athlete", 7, 0, {band: "mid"}), 6);
  assert.equal(trainerPrescribedRpeLimit("athlete", "7-0", {band: "mid"}, null), 6);
  for (const program of ["functional", "alloy", "cobalt"]) {
    assert.equal(realRpeLimit(program, 0, 0, {band: "low"}), 6, `${program} LOW day with no cap is 6`);
    assert.equal(trainerPrescribedRpeLimit(program, "0-0", {band: "low"}, null), 6);
  }
  assert.equal(sessionLimit({exercises: []}, "low"), 6);
  assert.equal(sessionLimit({exercises: [{id: "benchmark", cap: 9}, {id: "working", cap: 6}]}, "mid"), 6);
});

test("warm-up, core, mobility and conditioning caps never set the lift limit", () => {
  const active = [
    {id: "lift", weighted: true, cap: 5},
    {id: "warmup", weighted: false, cap: 7},
    {id: "core", weighted: false, cap: 7},
    {id: "benchmark", benchmark: true, weighted: true, cap: 9}
  ];
  assert.equal(trainerSessionRpeLimit(active, "high"), 5);
  assert.equal(sessionLimit({exercises: active}, "high"), 5);
  assert.equal(realRpeLimit("athlete", 0, 0, {band: "high", preFlight: 1, screening: "cleared45", swaps: true}), 5);
  assert.equal(realRpeLimit("alloy", 0, 0, {band: "high", preFlight: 1, screening: "cleared45", swaps: true}), 5);
  assert.equal(realRpeLimit("functional", 0, 0, {band: "high", preFlight: 1, screening: "cleared45", swaps: true}), 5);
  assert.equal(realRpeLimit("conjugate", 1, 0, {band: "high", preFlight: 1, screening: "cleared45", swaps: true}), 5);
  for (const [program, key] of [["athlete", "0-0"], ["alloy", "0-0"], ["functional", "0-0"], ["conjugate", "1-0"]]) {
    const [week, day] = key.split("-").map(Number);
    const context = realContext(program);
    const swaps = plannedSwapsFor(context, week, day, {band: "high", preFlight: 1, screening: "cleared45"});
    const entry = {band: "high", preFlight: {readiness_score: 1, skipped: false}, swaps};
    assert.equal(trainerPrescribedRpeLimit(program, key, entry, screeningForState("cleared45").context), 5,
      `${program} ${key}: fallback uses lift cap 5, not the 7 screening cap on warm-up/core`);
  }
  for (const program of ["rpe", "athlete"]) {
    assert.equal(trainerPrescribedRpeLimit(program, "0-0", {band: "low"}, screeningForState("cleared45").context), 6,
      `${program} LOW fallback keeps lift cap 6`);
  }
});

test("saved limits lower or equal the fallback limit and never raise Coach above real", () => {
  const real = realRpeLimit("ignition", 5, 0, {band: "high"});
  assert.equal(real, 8);
  assert.equal(trainerPrescribedRpeLimit("ignition", "5-0", {band: "high", rpeLimit: 6}, null), 6);
  assert.equal(trainerPrescribedRpeLimit("ignition", "5-0", {band: "high", rpeLimit: 10}, null), real);
});

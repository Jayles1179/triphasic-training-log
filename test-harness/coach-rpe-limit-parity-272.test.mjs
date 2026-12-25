// Issue #272 D5 parity: Coach's fallback limit must match the real resolved
// session limit for every program, all 48 weeks, every band and screening
// state, and Pre-Flight none/1/3. An at-limit session must never warn.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import {
  programFiles, screeningForState, screeningGroups, screeningStates,
  realContext, realSession, sessionLimit, realRpeLimit
} from "./rpe-limit-fixture.mjs";

const coachingSource = readFileSync(new URL("../production-source/web/trainer-coaching.js", import.meta.url), "utf8");
const coach = vm.createContext({});
vm.runInContext(coachingSource + `;globalThis.api={
  trainerPrescribedRpeLimit, trainerSessionRpeLimit, trainerRecentSignals, trainerPlan, trainerRpeLimit
};`, coach);
const {trainerPrescribedRpeLimit, trainerSessionRpeLimit, trainerRecentSignals} = coach.api;

test("Coach limit never exceeds the real resolved limit and at-limit sessions stay quiet", () => {
  let checked = 0;
  for (const program of Object.keys(programFiles)) {
    for (const group of screeningGroups()) {
      const context = realContext(program, {screening: group.realMeta});
      for (let week = 0; week < 48; week++) {
        for (let day = 0; day < context.api.days.length; day++) {
          for (const band of ["high", "mid", "low"]) {
            for (const preFlight of [null, 1, 3]) {
              const realRecord = {sets: {}, band, cycleVersion: 1};
              if (preFlight !== null) realRecord.preFlight = {readiness_score: preFlight, skipped: false};
              const realLimit = sessionLimit(context.api.getSession(week, day, realRecord));
              for (const stateName of group.states) {
                const entry = {...realRecord};
                const state = screeningForState(stateName);
                const coachLimit = trainerPrescribedRpeLimit(program, `${week}-${day}`, entry, state.context);
                assert.ok(coachLimit <= realLimit,
                  `${program} week ${week + 1} day ${day + 1} ${band} ${stateName} preflight ${preFlight}: Coach ${coachLimit} > real ${realLimit}`);
                assert.equal(coachLimit, realLimit,
                  `${program} week ${week + 1} day ${day + 1} ${band} ${stateName} preflight ${preFlight}: Coach ${coachLimit} != real ${realLimit}`);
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
  assert.ok(checked >= 120000, `checked ${checked} program/week/day/band/screening/preflight cases`);
});

test("readinessScore v2 limits match real sessions and at-limit sessions stay quiet", () => {
  let checked = 0;
  for (const program of Object.keys(programFiles)) {
    for (const group of screeningGroups()) {
      const context = realContext(program, {screening: group.realMeta});
      for (let cycleWeek = 0; cycleWeek < 8; cycleWeek++) {
        for (let day = 0; day < context.api.days.length; day++) {
          for (const band of ["high", "mid", "low"]) {
            for (const tier of [1, 2, 3, 4]) {
              const readinessScore = {version: "readiness-v2", tier, total: 50};
              const record = {sets: {}, band, cycleVersion: 1, readinessScore};
              const realLimit = sessionLimit(context.api.getSession(cycleWeek, day, record));
              for (const stateName of group.states) {
                const coachLimit = trainerPrescribedRpeLimit(program, `${cycleWeek}-${day}`, record, screeningForState(stateName).context);
                assert.ok(coachLimit <= realLimit,
                  `${program} cycle week ${cycleWeek + 1} day ${day + 1} ${band} ${stateName} tier ${tier}: Coach ${coachLimit} > real ${realLimit}`);
                assert.equal(coachLimit, realLimit,
                  `${program} cycle week ${cycleWeek + 1} day ${day + 1} ${band} ${stateName} tier ${tier}: Coach ${coachLimit} != real ${realLimit}`);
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
  assert.ok(checked >= 20000, `checked ${checked} readinessScore cases`);
});

test("all six screening states are covered", () => {
  assert.deepEqual(screeningStates.sort(), ["cleared", "cleared45", "coachCleared45", "fixed", "pending", "unscreened"]);
});

test("finish hook saves the resolved IGNITION novice limit 6 and reopen clears it", () => {
  const noviceSettings = {"triphasic-ignition-settings:ignition": JSON.stringify({experience: "novice"})};
  const context = realContext("ignition", {settings: noviceSettings});
  const resolved = context.api.getSession(5, 0, {sets: {}, band: "high", cycleVersion: 1});
  assert.equal(sessionLimit(resolved), 6, "IGNITION novice real limit is 6");
  assert.equal(trainerSessionRpeLimit(resolved), 6);

  const record = {sets: {}, band: "high", cycleVersion: 1};
  let saved = 0;
  const sandbox = {
    console,
    state: {week: 5, day: 0},
    currentRecord: () => record,
    getSession: (week, day, entry) => context.api.getSession(week, day, entry),
    persist: () => { saved++; return true; },
    document: {readyState: "complete", addEventListener() {}}
  };
  sandbox.window = sandbox;
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(coachingSource, sandbox, {filename: "trainer-coaching.js"});
  record.finished = "2026-12-01T18:00:00.000Z";
  sandbox.persist();
  assert.equal(saved, 1);
  assert.equal(record.rpeLimit, 6, "finish saved the resolved session limit, including device-local novice setting");
  delete record.finished;
  sandbox.persist();
  assert.equal(saved, 2);
  assert.equal(Object.hasOwn(record, "rpeLimit"), false, "reopen clears the saved limit");
});

test("saved limits lower or equal the fallback limit and never raise Coach above real", () => {
  const real = realRpeLimit("ignition", 5, 0, {band: "high"});
  assert.equal(real, 8);
  assert.equal(trainerPrescribedRpeLimit("ignition", "5-0", {band: "high", rpeLimit: 6}, null), 6);
  assert.equal(trainerPrescribedRpeLimit("ignition", "5-0", {band: "high", rpeLimit: 10}, null), real);
});

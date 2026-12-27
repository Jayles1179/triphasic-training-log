// Issue #272 D5: Coach recent effort compares against the prescribed RPE limit.
// At-limit sessions must not warn; sessions over the limit must still warn.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../production-source/web/trainer-coaching.js", import.meta.url), "utf8");
const context = vm.createContext({});
vm.runInContext(source + ";globalThis.trainerPlan=trainerPlan;globalThis.trainerRecentSignals=trainerRecentSignals;", context);
const profile = {fit:"fits", barrier:"none", focus:"none", goal:"strength", minutes:0, exerciseKey:"", exercise:""};
const session = (rpe, {band = "high", effort = rpe, key = "0-0"} = {}) => ({
  program:"rpe", kind:"workout", band, effort, key,
  exercises:[{id:"rpe-squat", sets:[{rpe}, {rpe}, {rpe}]}]
});

test("at-limit sessions give no high-effort warning", () => {
  const atLimitHigh = context.trainerPlan(profile, "rpe", [session(8), session(8)]);
  assert.equal(atLimitHigh.tone, "plan");
  assert.doesNotMatch(atLimitHigh.action, /Review today’s readiness before adding work/);
  assert.doesNotMatch(atLimitHigh.evidence, /recorded high effort/);
  const signals = context.trainerRecentSignals([session(8), session(8)]);
  assert.equal(signals.highEffort, 0);
  assert.equal(signals.caution, false);
  const atLimitMid = context.trainerPlan(profile, "rpe", [session(7, {band:"mid"}), session(7, {band:"mid"})]);
  assert.equal(atLimitMid.tone, "plan");
  const setsOnly = context.trainerRecentSignals([
    {...session(8), effort:null},
    {...session(8), effort:null}
  ]);
  assert.equal(setsOnly.highEffort, 0);
});

test("over-limit sessions still warn", () => {
  const overHigh = context.trainerPlan(profile, "rpe", [session(9), session(9)]);
  assert.equal(overHigh.tone, "recovery");
  assert.match(overHigh.action, /Review today’s readiness before adding work/);
  assert.match(overHigh.evidence, /2 of your last 2 sessions recorded high effort/);
  const overMid = context.trainerPlan(profile, "rpe", [session(8, {band:"mid"}), session(8, {band:"mid"})]);
  assert.equal(overMid.tone, "recovery");
  const setsOnly = context.trainerRecentSignals([
    {...session(9), effort:null},
    {...session(9), effort:null}
  ]);
  assert.equal(setsOnly.highEffort, 2);
  assert.equal(setsOnly.caution, true);
});

test("an explicit prescribed limit is used for the set comparison", () => {
  const atExplicitLimit = context.trainerRecentSignals([
    {program:"rpe", kind:"workout", band:"low", exercises:[{id:"x", cap:8, sets:[{rpe:8}, {rpe:8}]}]},
    {program:"rpe", kind:"workout", band:"low", exercises:[{id:"x", cap:8, sets:[{rpe:8}, {rpe:8}]}]}
  ]);
  assert.equal(atExplicitLimit.highEffort, 0);
  const overExplicitLimit = context.trainerRecentSignals([
    {program:"rpe", kind:"workout", band:"low", exercises:[{id:"x", cap:8, sets:[{rpe:9}, {rpe:9}]}]},
    {program:"rpe", kind:"workout", band:"low", exercises:[{id:"x", cap:8, sets:[{rpe:9}, {rpe:9}]}]}
  ]);
  assert.equal(overExplicitLimit.highEffort, 2);
});

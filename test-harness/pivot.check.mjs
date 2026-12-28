// Run: node pivot.check.mjs   (exit code 0 = all checks passed)
// PIVOT — Adapt. Align. Advance. Deterministic engine, safety, confirmation,
// optional BRIDGE, Coach follow-up, Worker record, and client contract.
import { DatabaseSync } from "node:sqlite";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { webcrypto } from "node:crypto";
import vm from "node:vm";
import { makeChecker, read } from "./stats-vm.mjs";

const { check, finish } = makeChecker();
const web = new URL("../production-source/web/", import.meta.url);
const source = new URL("../production-source/", import.meta.url);
const ALL = ["rpe", "athlete", "furnace", "conjugate", "functional", "essentials", "alloy", "ignition", "cobalt", "tut"];
const NOW = Date.parse("2026-12-24T12:00:00.000Z");
const DAY = 86400000;
const UUID = "11111111-1111-4111-8111-111111111111";
const iso = ms => new Date(ms).toISOString();

// ---------- Part A: the deterministic engine ----------
const engine = vm.createContext({ console, fetch: () => { throw new Error("PIVOT engine must not make network calls"); } });
vm.runInContext(read("onboarding-match.js"), engine, { filename: "onboarding-match.js" });
vm.runInContext(read("pivot.js"), engine, { filename: "pivot.js" });
const { P, M } = vm.runInContext("({ P: cgaPivot, M: cgaProgramMatch })", engine);
check("engine loads with the shared program matcher (no fourth recommender)", P && P.VERSION === "pivot-v1" &&
  typeof M.recommendFromContext === "function" && typeof M.eligibility === "function");

const clean = [{ program: "rpe", kind: "workout", key: "0-0", date: "2026-12-20", minutes: 45, band: "mid", cap: 7, effort: 7 }];
const strong = { experience: "intermediate", equipment: "full_gym", goals: ["muscle"], daysPerWeek: 4, minutes: 60, limitations: ["none"] };
const cleared = { status: "cleared", coachCleared: true };
const ctx = (extra = {}) => ({ program: "rpe", profile: strong, screening: cleared, entitlements: ALL, workouts: clean, checkins: [], now: NOW, ...extra });
const input = (extra = {}) => ({ reason: "time", minutes: 30, daysPerWeek: 3, illness: "none", pain: false, limitations: null, ...extra });

// Triage routing.
const triageLife = P.triage(input({ reason: "time" }), ctx());
const triageRecovery = P.triage(input({ reason: "recovery" }), ctx());
const triageProgramming = P.triage(input({ reason: "program" }), ctx());
const triageIllness = P.triage(input({ reason: "illness", illness: "above" }), ctx());
const triagePain = P.triage(input({ reason: "pain" }), ctx());
check("triage routes schedule/travel/stress/equipment to life circumstances",
  triageLife.roadblock === "life" && ["travel", "stress", "equipment"].every(reason => P.triage(input({ reason }), ctx()).roadblock === "life"));
check("triage routes energy/recovery to recovery", triageRecovery.roadblock === "recovery" && triageRecovery.explanation.includes("reduce training stress"));
check("triage routes program/goal to programming", triageProgramming.roadblock === "programming" && P.triage(input({ reason: "goal" }), ctx()).roadblock === "programming");
check("triage puts illness under life and flags safety", triageIllness.roadblock === "life" && triageIllness.safety.kind === "illness_above");
check("triage puts pain under safety first, never as a program switch", triagePain.safety.blocked && triagePain.safety.kind === "pain");

// Pre-fill comes from existing member data and can be edited.
const prefilled = P.prefill(ctx({
  profile: { ...strong, minutes: 40 },
  checkins: [{ profile: { barrier: "time", minutes: 25 } }],
  workouts: [{ program: "rpe", kind: "workout", date: "2026-12-20", minutes: 50 }]
}));
check("pre-fill uses About You, last check-in and recent sessions, and marks the source",
  prefilled.values.reason === "time" && prefilled.values.minutes === 40 && prefilled.values.daysPerWeek === 4 &&
  prefilled.sources.minutes === "From About you" && prefilled.sources.reason === "From your last check-in" && prefilled.profileKnown);
const prefilledRecent = P.prefill(ctx({ profile: {}, workouts: [{ program: "rpe", kind: "workout", date: "2026-12-20", minutes: 50 }, { program: "rpe", kind: "workout", date: "2026-12-18", minutes: 40 }] }));
check("pre-fill falls back to recent session length and never invents days", prefilledRecent.values.minutes === 45 && prefilledRecent.values.daysPerWeek === 0 && prefilledRecent.sources.minutes === "From your recent sessions");

// ADAPT preference: adjustment before any program change.
const adaptTime = P.recommend(input(), ctx());
const adaptTravel = P.recommend(input({ reason: "travel" }), ctx());
const adaptEquip = P.recommend(input({ reason: "equipment" }), ctx());
const adaptGoal = P.recommend(input({ reason: "goal", goal: "strength", minutes: 60, daysPerWeek: 4 }), ctx());
const adaptNone = P.recommend(input({ reason: "none", minutes: 60, daysPerWeek: 4 }), ctx());
check("ADAPT for time keeps the current program and requires confirmation",
  adaptTime.kind === "adapt" && adaptTime.requiresConfirmation && adaptTime.switchApplied === false && adaptTime.switchOptions.length === 0 &&
  adaptTime.adapt.keepsPosition && adaptTime.action.includes("shorten the session") && adaptTime.evidence.some(line => line.includes("recent timed sessions")));
check("ADAPT covers travel, equipment and a goal the current program still fits",
  [adaptTravel, adaptEquip, adaptGoal, adaptNone].every(rec => rec.kind === "adapt" && rec.switchOptions.length === 0 && rec.requiresConfirmation) &&
  adaptTravel.title.includes("travel") && adaptEquip.title.includes("swap exercises") && adaptGoal.adapt.keepsPosition);
check("every recommendation carries evidence, protections and a 14-day follow-up label",
  [adaptTime, adaptGoal].every(rec => Array.isArray(rec.evidence) && rec.evidence.length > 0 &&
    rec.protections.historyPreserved && rec.protections.prsPreserved && rec.protections.positionPreserved && rec.protections.autoSwitch === false &&
    rec.followUp.days === 14 && rec.followUp.label === "Coach follow-up"));

// SWITCH: only eligible programs, matched by the shared engine, never automatic.
const ctxSwitch = ctx({ workouts: [] });
const sw = P.recommend(input({ reason: "program", minutes: 60, daysPerWeek: 4 }), ctxSwitch);
check("SWITCH is offered when the program no longer fits, with 1–3 eligible options",
  sw.kind === "switch" && sw.requiresConfirmation && sw.switchApplied === false && sw.switchOptions.length >= 1 && sw.switchOptions.length <= 3 &&
  sw.why.includes("Nothing switches until you confirm") && sw.protections.autoSwitch === false);
check("every SWITCH option passes entitlement and conservative eligibility",
  sw.switchOptions.every(option => option.id !== "rpe" && P.validateProgram(option.id, { ...ctxSwitch, entitlements: ALL }, input({ reason: "program", minutes: 60, daysPerWeek: 4 })).ok));
check("SWITCH never offers an ineligible program (no gym, new lifter, dumbbells only)",
  (() => {
    const limited = ctx({ workouts: [], profile: { ...strong, experience: "new", equipment: "dumbbells", goals: ["muscle"], daysPerWeek: 2, minutes: 30 }, program: "tut" });
    const rec = P.recommend(input({ reason: "program", minutes: 30, daysPerWeek: 2 }), limited);
    return rec.kind === "adapt" || rec.switchOptions.every(option => P.validateProgram(option.id, { ...limited, entitlements: ALL }, input({ reason: "program", minutes: 30, daysPerWeek: 2 })).ok);
  })());
// Fixed expected results (not the matcher checking itself) and unscreened case.
const fixedMuscleGym = M.recommendFromContext({ goals: ["muscle"], experience: "intermediate", equipment: "full_gym", daysPerWeek: 4, minutes: 60, limitations: ["none"] }, { screening: cleared, age: 30 });
const fixedMuscleHome = M.recommendFromContext({ goals: ["muscle"], experience: "intermediate", equipment: "dumbbells", daysPerWeek: 3, minutes: 45, limitations: ["none"] }, { screening: cleared, age: 30 });
const fixedFounder = M.quickMatch({ goal: "strength", experience: "new", equipment: "gym", time: "short" }, { screening: cleared, age: 30 });
const fixedFounderHome = M.quickMatch({ goal: "muscle", experience: "intermediate", equipment: "dumbbells", time: "standard" }, { screening: cleared, age: 30 });
const unscreenedFounder = M.quickMatch({ goal: "muscle", experience: "intermediate", equipment: "gym", time: "standard" }, { age: 30 });
const under18Quick = M.quickMatch({ goal: "muscle", experience: "advanced", equipment: "gym", time: "more" }, { age: 16 });
check("fixed expected alternatives: COBALT then PULSE and Tempered; PULSE with no gym; new lifter stays Foundry",
  fixedMuscleGym.program === "cobalt" && fixedMuscleGym.alternatives.join() === "tut,rpe" &&
  fixedMuscleHome.program === "tut" && fixedMuscleHome.alternatives.join() === "functional" &&
  fixedFounder.program === "essentials" && fixedFounder.alternatives.join() === "tut,functional");
check("unscreened member is limited to all-level programs with fixed expected result",
  unscreenedFounder.ok && unscreenedFounder.program === "tut" && unscreenedFounder.alternatives.join() === "functional" &&
  fixedFounderHome.program === "tut" && fixedFounderHome.alternatives.join() === "functional");
check("quickMatch with a known under-18 age refuses and returns no ineligible program",
  under18Quick.ok === false && under18Quick.underage === true && under18Quick.program === null && under18Quick.alternatives.length === 0);
check("illness rule: reason illness with none or missing holds as unknown, and unknown holds whatever the reason",
  (() => {
    const noneIllness = P.recommend(input({ reason: "illness", illness: "none" }), ctx({ workouts: [] }));
    const missing = P.recommend({ reason: "illness" }, ctx({ workouts: [] }));
    const unknownOtherReason = P.recommend(input({ reason: "time", illness: "unknown" }), ctx());
    const unknownSelected = P.recommend(input({ reason: "program", illness: "unknown", minutes: 60, daysPerWeek: 4 }), ctx({ workouts: [] }));
    return [noneIllness, missing, unknownOtherReason, unknownSelected].every(rec => rec.kind === "safety" && rec.safety.kind === "illness" &&
      rec.tone === "stop" && rec.switchOptions.length === 0);
  })());
check("active workout protection: no SWITCH for any reason, RECOVER stays available, confirm rejects the switch",
  (() => {
    const kneeProfile = { ...strong, limitations: ["knee"] };
    const base = { workouts: [], profile: kneeProfile };
    const wanted = input({ reason: "goal", goal: "muscle", minutes: 60, daysPerWeek: 4, limitations: ["knee"] });
    const withoutActive = P.recommend(wanted, ctx(base));
    const withActive = P.recommend(wanted, ctx({ ...base, activeWorkout: true }));
    const recoverActive = P.recommend(input({ reason: "recovery" }), ctx({ activeWorkout: true }));
    const confirmBlocked = P.validateConfirm({ version: P.VERSION, action: "confirm", id: "55555555-5555-4555-8555-555555555555",
      kind: "switch", program: "rpe", targetProgram: sw.switchOptions[0].id, reason: "goal",
      input: input({ reason: "goal", minutes: 60, daysPerWeek: 4, limitations: ["knee"] }), bridge: false, unloadCarry: false },
      { ...ctx({ ...base, activeWorkout: true }), activeWorkout: true }, NOW);
    return withoutActive.kind === "switch" && withActive.kind === "protect" && withActive.switchOptions.length === 0 &&
      recoverActive.kind === "recover" && confirmBlocked.error !== undefined;
  })());
check("a saved pain check-in holds pain precedence until a new check-in clears it (same rule as trainerSwitchHeld)",
  (() => {
    const recent = P.recommend(input({ reason: "time" }), ctx({ checkins: [{ date: iso(NOW - 2 * DAY), profile: { barrier: "pain" } }] }));
    const old = P.recommend(input({ reason: "time" }), ctx({ checkins: [{ date: iso(NOW - 30 * DAY), profile: { barrier: "pain" } }] }));
    const cleared = P.recommend(input({ reason: "time" }), ctx({ checkins: [{ date: iso(NOW), profile: { barrier: "none", illness: "none" } }] }));
    return recent.kind === "safety" && recent.safety.kind === "pain" && old.kind === "safety" && old.safety.kind === "pain" && cleared.kind === "adapt";
  })());
const notEntitled = P.recommend(input({ reason: "program", minutes: 60, daysPerWeek: 4 }), ctx({ workouts: [], entitlements: ["rpe"] }));
check("SWITCH falls back to keeping the current program when no option is entitled",
  notEntitled.kind === "adapt" && notEntitled.switchOptions.length === 0 && notEntitled.protections.positionPreserved);

// RECOVER: reduction before switching, evidence from effort caps and readiness.
const overrunWorkouts = [
  { program: "rpe", kind: "workout", key: "0-0", date: "2026-12-20", minutes: 45, band: "mid", cap: 7, effort: 9, exercises: [{ id: "squat", sets: [{ load: 185, value: 5, rpe: 9 }] }] },
  { program: "rpe", kind: "workout", key: "1-0", date: "2026-12-19", minutes: 45, band: "mid", cap: 7, effort: 9, exercises: [{ id: "squat", sets: [{ load: 190, value: 5, rpe: 9 }] }] }
];
const recoverOverrun = P.recommend(input({ reason: "program", minutes: 45, daysPerWeek: 4 }), ctx({ workouts: overrunWorkouts }));
const recoverAsked = P.recommend(input({ reason: "recovery" }), ctx());
const recoverStress = P.recommend(input({ reason: "stress" }), ctx());
const lowReadiness = P.recommend(input(), ctx({ workouts: [
  { program: "rpe", kind: "workout", key: "0-0", date: "2026-12-20", minutes: 30, band: "low", cap: 5, effort: 5 },
  { program: "rpe", kind: "workout", key: "1-0", date: "2026-12-18", minutes: 25, band: "low", cap: 5, effort: 5 }
] }));
check("RECOVER wins before SWITCH when effort overran the prescribed cap twice",
  recoverOverrun.kind === "recover" && recoverOverrun.reason === "program" && recoverOverrun.switchOptions.length === 0 &&
  recoverOverrun.why.includes("above the prescribed effort cap") && recoverOverrun.adapt.changes.some(line => line.includes("75%")));
check("RECOVER handles low energy/recovery and stress, and repeated LOW readiness",
  recoverAsked.kind === "recover" && recoverAsked.tone === "recovery" && recoverStress.kind === "recover" &&
  lowReadiness.kind === "recover" && lowReadiness.why.includes("LOW readiness"));

// Safety precedence.
const pain = P.recommend(input({ reason: "program", pain: true }), ctx({ workouts: [] }));
const illnessBelow = P.recommend(input({ reason: "time", illness: "below" }), ctx());
const illnessAbove = P.recommend(input({ reason: "illness", illness: "above" }), ctx());
const pending = ctx({ workouts: [], screening: { status: "unscreened", coachCleared: false } });
const screeningRec = P.recommend(input({ reason: "program", minutes: 60, daysPerWeek: 4 }), pending);
const minor = P.recommend(input(), ctx({ profile: { ...strong, birthYear: new Date(NOW).getUTCFullYear() - 16 } }));
const senior = P.recommend(input({ reason: "program", minutes: 60, daysPerWeek: 4 }), ctx({ workouts: [], profile: { ...strong, birthYear: 1955 } }));
const over45 = P.recommend(input({ reason: "program", minutes: 60, daysPerWeek: 4 }), ctx({ workouts: [], screening: { status: "cleared", coachCleared: false }, profile: { ...strong, birthYear: 1975 } }));
check("pain takes precedence over every recommendation and never encourages training through it",
  pain.kind === "safety" && pain.tone === "stop" && pain.safety.kind === "pain" && !pain.requiresConfirmation &&
  pain.switchOptions.length === 0 && pain.action.includes("Do not switch programs") && pain.evidence.length > 0);
check("illness below the neck stops training; above the neck routes to easy-only RECOVER",
  illnessBelow.kind === "safety" && illnessBelow.safety.kind === "illness" && illnessBelow.tone === "stop" && illnessBelow.switchOptions.length === 0 &&
  illnessAbove.kind === "recover" && illnessAbove.safety.kind === "illness_above" && illnessAbove.tone === "recovery" && illnessAbove.switchOptions.length === 0);
check("screening pending blocks switching and keeps the current program with caps",
  screeningRec.kind === "adapt" && screeningRec.switchOptions.length === 0 &&
  screeningRec.safety.kind === "screening" && screeningRec.action.includes("Keep your current program") && screeningRec.why.includes("screening caps stay in force"));
check("age safeguards are preserved: under-18 hold blocks; 65+ and 45+ uncleared get the shared matcher's eligible choices with caps and reasons",
  minor.kind === "safety" && minor.safety.kind === "age" && minor.tone === "stop" &&
  senior.kind === "switch" && senior.safety.kind === "age65" && senior.switchOptions.map(option => option.id).join() === "tut,functional" &&
  senior.why.includes("all-level") && senior.why.includes("For ages 65 and over") &&
  over45.kind === "switch" && over45.safety.kind === "age45" && over45.switchOptions.map(option => option.id).join() === "tut,functional" &&
  over45.why.includes("RPE 7"));
check("cleared 45+ and all 65+ members see the shared matcher's real choices (RPE and PULSE; PULSE and Functional) and real rejection reasons",
  (() => {
    const strengthProfile = { ...strong, goals: ["strength"], experience: "intermediate", equipment: "full_gym", daysPerWeek: 3, minutes: 45, limitations: ["none"] };
    const base45 = { program: "functional", profile: strengthProfile, workouts: [], checkins: [], entitlements: ALL,
      screening: { status: "cleared", coachCleared: false }, now: NOW };
    const base65 = { ...base45, program: "essentials", screening: { status: "cleared", coachCleared: true } };
    const cleared45 = P.recommend({ reason: "program", minutes: 45, daysPerWeek: 3, illness: "none", pain: false, limitations: null }, { ...base45, profile: { ...strengthProfile, birthYear: 1975 } });
    const cleared65 = P.recommend({ reason: "program", minutes: 45, daysPerWeek: 3, illness: "none", pain: false, limitations: null }, { ...base65, profile: { ...strengthProfile, birthYear: 1955 } });
    const rejectedBy45 = P.recommend({ reason: "program", minutes: 45, daysPerWeek: 3, illness: "none", pain: false, limitations: null },
      { ...base45, program: "cobalt", profile: { ...strengthProfile, birthYear: 1975 } });
    const rejectedBy65 = P.recommend({ reason: "program", minutes: 45, daysPerWeek: 3, illness: "none", pain: false, limitations: null },
      { ...base65, program: "rpe", profile: { ...strengthProfile, birthYear: 1955 } });
    return cleared45.kind === "switch" && cleared45.safety.kind === "age45" && cleared45.switchOptions.map(option => option.id).join() === "rpe,tut" &&
      cleared45.why.includes("RPE 7") &&
      cleared65.kind === "switch" && cleared65.safety.kind === "age65" && cleared65.switchOptions.map(option => option.id).join() === "tut,functional" &&
      cleared65.why.includes("all-level") &&
      rejectedBy45.kind === "switch" && !rejectedBy45.switchOptions.some(option => option.id === "cobalt") &&
      rejectedBy45.why.includes("Your current program does not meet your current limits: Over 45 without coach clearance") &&
      rejectedBy65.kind === "switch" && !rejectedBy65.switchOptions.some(option => ["rpe", "cobalt", "alloy"].includes(option.id)) &&
      rejectedBy65.why.includes("Your current program does not meet your current limits: For ages 65 and over, start with an all-level program");
  })());
check("an active workout is protected from a mid-session switch",
  P.recommend(input({ reason: "program", minutes: 60, daysPerWeek: 4 }), ctx({ workouts: [], activeWorkout: true })).kind === "protect");
const injuryAdapt = P.recommend(input({ reason: "goal", goal: "muscle", limitations: ["knee"] }), ctx({ workouts: [], profile: { ...strong, limitations: ["knee"] } }));
check("known limitations restrict options to all-level programs; missing data lowers the choice",
  M.eligibility("ignition", M.eligibilityContext({ experience: "new", equipment: "minimal", daysPerWeek: 2, minutes: 20 })).ok === false &&
  M.eligibility("cobalt", M.eligibilityContext({ experience: "intermediate", equipment: "full_gym", daysPerWeek: 4, minutes: 60, limitations: ["knee"] })).ok === false &&
  injuryAdapt.switchOptions.length > 0 &&
  injuryAdapt.switchOptions.every(option => M.eligibility(option.id, M.eligibilityContext({ experience: "intermediate", equipment: "full_gym", daysPerWeek: 4, minutes: 60, limitations: ["knee"] })).ok) &&
  !injuryAdapt.switchOptions.some(option => ["cobalt", "ignition", "athlete", "conjugate", "alloy", "rpe"].includes(option.id)));

// BRIDGE: optional, individualised, reuses unload rules, never mandatory, never stacked.
const bridgeInput = input({ reason: "program", minutes: 60, daysPerWeek: 4 });
const bridgeOpen = P.bridgePlan({ from: "rpe", to: "cobalt", context: ctx({ workouts: [] }), input: bridgeInput, reason: "program" });
const bridgeDueCtx = ctx({ workouts: [
  { program: "rpe", kind: "workout", key: "0-0", date: "2026-12-20", minutes: 45, band: "mid", cap: 7, effort: 7 },
  { program: "rpe", kind: "workout", key: "1-0", date: "2026-12-18", minutes: 45, band: "mid", cap: 7, effort: 7 },
  { program: "rpe", kind: "workout", key: "2-0", date: "2026-12-16", minutes: 45, band: "mid", cap: 7, effort: 7 }
] });
const bridgeBlocked = P.bridgePlan({ from: "rpe", to: "cobalt", context: bridgeDueCtx, input: bridgeInput, reason: "program" });
check("BRIDGE is offered for an eligible switch and is always optional (7 days, never mandatory)",
  sw.bridge.offered && sw.bridge.optional && sw.bridge.mandatory === false && sw.bridge.days === 7 &&
  bridgeOpen.offered && bridgeOpen.optional && bridgeOpen.mandatory === false && bridgeOpen.startNow.includes("not a requirement") &&
  bridgeOpen.adjustments[0].includes("75%") && bridgeOpen.adjustments[0].includes("half the sets"));
check("BRIDGE never stacks on a due unload or unload week, and the unload clock counts across programs",
  P.unloadStatus(bridgeDueCtx).due && P.unloadStatus(bridgeDueCtx).streak === 3 && bridgeBlocked.offered === false &&
  bridgeBlocked.blockedByUnload === true && bridgeBlocked.mandatory === false && bridgeBlocked.why.includes("planned unload") &&
  P.unloadStatus(ctx({ position: { week: 2 } })).due === true && P.unloadStatus(ctx({ position: { week: 3 } })).inUnloadWeek === true &&
  P.loadingStreak({ workouts: [{ program: "rpe", kind: "workout", key: "1-0" }, { program: "athlete", kind: "workout", key: "0-0" }, { program: "athlete", kind: "workout", key: "1-0" }] }) === 3);

// Audit FAIL 8070353422 corrections.
check("saved illness check-ins use the trainerSwitchHeld rule: fever, not sure and above-neck hold until a new check-in clears them",
  (() => {
    const fever = P.recommend(input({ reason: "program", minutes: 60, daysPerWeek: 4 }), ctx({ workouts: [], checkins: [{ date: iso(NOW - 1 * DAY), profile: { barrier: "illness", illness: "below" } }] }));
    const notSure = P.recommend(input({ reason: "program", minutes: 60, daysPerWeek: 4 }), ctx({ workouts: [], checkins: [{ date: iso(NOW - 1 * DAY), profile: { barrier: "illness", illness: "none" } }] }));
    const missing = P.recommend(input({ reason: "program", minutes: 60, daysPerWeek: 4 }), ctx({ workouts: [], checkins: [{ date: iso(NOW - 1 * DAY), profile: { barrier: "illness" } }] }));
    const oldFever = P.recommend(input({ reason: "program", minutes: 60, daysPerWeek: 4 }), ctx({ workouts: [], checkins: [{ date: iso(NOW - 30 * DAY), profile: { barrier: "illness", illness: "unknown" } }] }));
    const above = P.recommend(input({ reason: "program", minutes: 60, daysPerWeek: 4 }), ctx({ workouts: [], checkins: [{ date: iso(NOW), profile: { barrier: "illness", illness: "above" } }] }));
    const cleared = P.recommend(input({ reason: "program", minutes: 60, daysPerWeek: 4 }), ctx({ workouts: [], checkins: [{ date: iso(NOW), profile: { barrier: "none", illness: "none" } }] }));
    return [fever, notSure, missing, oldFever].every(rec => rec.kind === "safety" && rec.safety.kind === "illness" && rec.tone === "stop" && rec.switchOptions.length === 0) &&
      above.kind === "recover" && above.safety.kind === "illness_above" && above.switchOptions.length === 0 && cleared.kind === "switch";
  })());
check("unsynced device edits, conflicts and pending resets protect a switch in the engine and in the client context",
  (() => {
    const dirty = P.recommend(input({ reason: "program", minutes: 60, daysPerWeek: 4 }), ctx({ workouts: [], deviceDirty: true }));
    return dirty.kind === "protect" && dirty.switchOptions.length === 0 && dirty.title.includes("Save your edits");
  })());
check("a loading streak from long ago does not count toward the unload clock",
  (() => {
    const old = ctx({ workouts: [
      { program: "rpe", kind: "workout", key: "0-0", date: "2026-08-01" },
      { program: "rpe", kind: "workout", key: "1-0", date: "2026-08-08" },
      { program: "rpe", kind: "workout", key: "2-0", date: "2026-08-15" }
    ] });
    const recent = ctx({ workouts: [
      { program: "rpe", kind: "workout", key: "0-0", date: iso(NOW - 1 * DAY) },
      { program: "rpe", kind: "workout", key: "1-0", date: iso(NOW - 8 * DAY) },
      { program: "rpe", kind: "workout", key: "2-0", date: iso(NOW - 15 * DAY) }
    ] });
    return P.loadingStreak(old) === 0 && P.loadingStreak(recent) === 3 && P.unloadStatus(old).due === false && P.unloadStatus(recent).due === true;
  })());
check("a changed goal is asked for and compared with the current program's purpose before ADAPT or SWITCH",
  (() => {
    const foundrySpeed = { ...strong, goals: ["speed"] };
    const base = ctx({ program: "essentials", profile: foundrySpeed, workouts: [] });
    const missing = P.recommend(input({ reason: "goal", minutes: 60, daysPerWeek: 4 }), base);
    const speedSwitch = P.recommend(input({ reason: "goal", goal: "speed", minutes: 60, daysPerWeek: 4 }), base);
    const fits = P.recommend(input({ reason: "goal", goal: "strength", minutes: 60, daysPerWeek: 4 }), ctx({ workouts: [] }));
    const missingConfirm = P.validateConfirm({ version: P.VERSION, action: "confirm", id: UUID, kind: "adapt", program: "essentials",
      targetProgram: null, reason: "goal", input: input({ reason: "goal", minutes: 60, daysPerWeek: 4 }), bridge: false, unloadCarry: false }, base, NOW);
    return missing.kind === "adapt" && missing.requiresConfirmation === false && missingConfirm.error !== undefined &&
      speedSwitch.kind === "switch" && speedSwitch.switchOptions.some(option => option.id === "ignition") &&
      !speedSwitch.why.includes("still matches your goal") && speedSwitch.why.includes("Speed and agility") &&
      fits.kind === "adapt" && fits.why.includes("Build strength");
  })());
const bridgeNew = P.bridgePlan({ from: "rpe", to: "cobalt", context: ctx({ profile: { ...strong, experience: "new" }, workouts: [] }), input: bridgeInput, reason: "program" });
const bridgeAdvanced = P.bridgePlan({ from: "rpe", to: "cobalt", context: ctx({ workouts: [] }), input: bridgeInput, reason: "program" });
const bridgeTravel = P.bridgePlan({ from: "rpe", to: "cobalt", context: ctx({ workouts: [] }), input: bridgeInput, reason: "travel" });
const bridgeRecovery = P.bridgePlan({ from: "rpe", to: "cobalt", context: ctx({ workouts: [] }), input: bridgeInput, reason: "recovery" });
check("BRIDGE individualises by reason and experience (outgoing/incoming, recovery, travel, sets)",
  bridgeNew.adjustments.some(line => line.includes("Start with one or two sets")) &&
  bridgeAdvanced.adjustments.some(line => line.includes("Keep the main lift pattern")) &&
  bridgeTravel.adjustments.some(line => line.includes("two shorter sessions")) &&
  bridgeRecovery.adjustments.some(line => line.includes("easier version and half sets")) &&
  bridgeAdvanced.adjustments.some(line => line.includes("COBALT asks more of you")) && bridgeOpen.recommended === true);

// Confirmation payload validation (server authority).
const adaptRec = P.recommend(input(), ctx());
const adaptPayload = { version: P.VERSION, action: "confirm", id: UUID, kind: "adapt", program: "rpe", targetProgram: null,
  reason: "time", input: { ...input() }, bridge: false, unloadCarry: false };
const checkedAdapt = P.validateConfirm(adaptPayload, ctx(), NOW);
check("confirming ADAPT validates and records a 14-day follow-up due date without switching",
  checkedAdapt.ok && checkedAdapt.entry.kind === "adapt" && checkedAdapt.entry.targetProgram === null &&
  checkedAdapt.entry.confirmedAt === iso(NOW) && checkedAdapt.entry.dueAt === iso(NOW + 14 * DAY) && checkedAdapt.entry.bridge === false);
const switchPayload = { version: P.VERSION, action: "confirm", id: UUID, kind: "switch", program: "rpe", targetProgram: sw.switchOptions[0].id,
  reason: "program", input: { ...input({ reason: "program", minutes: 60, daysPerWeek: 4 }) }, bridge: true, unloadCarry: false };
const checkedSwitch = P.validateConfirm(switchPayload, ctxSwitch, NOW);
check("confirming SWITCH needs an eligible target and accepts an optional bridge",
  checkedSwitch.ok && checkedSwitch.entry.targetProgram === sw.switchOptions[0].id && checkedSwitch.entry.bridge === true && checkedSwitch.recommendation.switchApplied === false);
check("confirmation rejects wrong action, wrong kind, ineligible target, pain and bad ids",
  P.validateConfirm({ ...adaptPayload, kind: "switch", targetProgram: "cobalt" }, ctx(), NOW).error !== undefined &&
  P.validateConfirm({ ...adaptPayload, kind: "recover" }, ctx(), NOW).error !== undefined &&
  P.validateConfirm({ ...switchPayload, targetProgram: "rpe" }, ctxSwitch, NOW).error !== undefined &&
  P.validateConfirm({ ...switchPayload, targetProgram: "not-a-program" }, ctxSwitch, NOW).error !== undefined &&
  P.validateConfirm({ ...adaptPayload, id: "nope" }, ctx(), NOW).error !== undefined &&
  P.validateConfirm({ ...adaptPayload, input: { ...input(), reason: "time", pain: true }, reason: "time" }, ctx(), NOW).error !== undefined &&
  P.validateConfirm({ ...adaptPayload, program: "cobalt" }, ctx(), NOW).error !== undefined);
const bridgeDueSwitch = P.recommend(input({ reason: "program", minutes: 60, daysPerWeek: 4 }), bridgeDueCtx);
check("a bridge is refused on a due unload week and the continued lighter week is an optional choice, not forced",
  bridgeDueSwitch.kind === "switch" && bridgeDueSwitch.bridge.offered === false &&
  bridgeDueSwitch.bridge.unloadChoice?.optional === true &&
  (() => {
    const payload = { ...switchPayload, targetProgram: bridgeDueSwitch.switchOptions[0].id, input: { ...switchPayload.input } };
    const blocked = P.validateConfirm({ ...payload, bridge: true, unloadCarry: false }, bridgeDueCtx, NOW);
    const declined = P.validateConfirm({ ...payload, bridge: false, unloadCarry: false }, bridgeDueCtx, NOW);
    const carried = P.validateConfirm({ ...payload, bridge: false, unloadCarry: true }, bridgeDueCtx, NOW);
    const notDue = P.validateConfirm({ ...payload, bridge: false, unloadCarry: true }, ctxSwitch, NOW);
    return blocked.error !== undefined && declined.ok && declined.entry.unloadCarry === false && declined.entry.bridge === false &&
      carried.ok && carried.entry.unloadCarry === true && notDue.error !== undefined;
  })());

// Coach follow-up timing and routing.
const confirmedAt = iso(NOW - 14 * DAY);
const dueEvent = { id: UUID, kind: "adapt", program: "rpe", confirmedAt, dueAt: iso(NOW) };
const beforeDue = P.followUpState([dueEvent], NOW - 1);
const atDue = P.followUpState([dueEvent], NOW);
const answeredEvent = P.followUpState([{ ...dueEvent, followupAnswer: "fits", followupAt: iso(NOW) }], NOW);
const dismissedEvent = P.followUpState([{ ...dueEvent, dismissedAt: iso(NOW) }], NOW);
const supersededEvent = P.followUpState([{ ...dueEvent, supersededBy: "22222222-2222-4222-8222-222222222222" }], NOW);
const latestOnly = P.followUpState([dueEvent, { ...dueEvent, id: "33333333-3333-4333-8333-333333333333", confirmedAt: iso(NOW - 2 * DAY), dueAt: iso(NOW + 12 * DAY) }], NOW);
check("Coach follow-up appears about 14 days after confirmation, not before, and only for the latest event",
  beforeDue.show === false && beforeDue.dueInDays === 1 && atDue.show === true && atDue.event.id === UUID &&
  P.FOLLOW_UP_ANSWERS.fits === "Fits my life well" && P.FOLLOW_UP_ANSWERS.too_much === "Too much right now" && P.FOLLOW_UP_ANSWERS.ready === "Ready for more" &&
  latestOnly.show === false && latestOnly.event.id === "33333333-3333-4333-8333-333333333333");
check("Coach follow-up hides once answered, dismissed or replaced",
  answeredEvent.show === false && dismissedEvent.show === false && supersededEvent.show === false);
const routeTooMuch = P.followUpRoute("too_much", ctx(), dueEvent);
const routeFits = P.followUpRoute("fits", ctx(), dueEvent);
const routeReady = P.followUpRoute("ready", ctx(), dueEvent);
const routeReadyTired = P.followUpRoute("ready", ctx({ workouts: overrunWorkouts }), dueEvent);
const routeReadyRestricted = P.followUpRoute("ready", pending, dueEvent);
check("follow-up routes through existing coaching and safety logic: fits→maintain, too much→recover, ready→progress only when earned",
  routeFits.route === "maintain" && routeTooMuch.route === "recover" && routeTooMuch.tone === "recovery" &&
  routeReady.route === "progress" && routeReadyTired.route === "recover" && routeReadyRestricted.route === "recover" &&
  P.followUpRoute("unknown", ctx(), dueEvent).ok === false &&
  P.followUpState(pending ? [] : []).show === false);
check("follow-up submissions are validated and idempotent keys are UUID-only",
  P.followUpSubmission({ version: P.VERSION, action: "followup", eventId: UUID, answer: "fits" }).ok &&
  P.followUpSubmission({ version: P.VERSION, action: "followup", eventId: "bad", answer: "fits" }).error !== undefined &&
  P.followUpSubmission({ version: P.VERSION, action: "followup", eventId: UUID, answer: "more" }).error !== undefined &&
  P.dismissSubmission({ version: P.VERSION, action: "dismiss", eventId: UUID }).ok &&
  P.dismissSubmission({ version: P.VERSION, action: "dismiss", eventId: "bad" }).error !== undefined);

// History/PRs/progression/position preserved; deterministic; no AI or network.
const resultA = JSON.stringify(P.recommend(input({ reason: "program", minutes: 60, daysPerWeek: 4 }), ctxSwitch));
const resultB = JSON.stringify(P.recommend(input({ reason: "program", minutes: 60, daysPerWeek: 4 }), ctxSwitch));
const historyWorkouts = JSON.stringify(ctxSwitch.workouts);
check("recommendations are deterministic, read-only, and mark history/PRs/position as preserved",
  resultA === resultB && JSON.stringify(ctxSwitch.workouts) === historyWorkouts && sw.protections.historyPreserved &&
  sw.protections.prsPreserved && sw.protections.positionPreserved && sw.adapt === null && sw.switchApplied === false);
const pivotSource = read("pivot.js");
const trainerSource = readFileSync(new URL("trainer.js", web), "utf8");
const indexSource = readFileSync(new URL("index.html", web), "utf8");
const styleSource = read("style.css");
check("no live AI or new cost: the engine has no network calls, AI vendor names or API keys",
  !/\bfetch\s*\(|XMLHttpRequest|WebSocket|EventSource/.test(pivotSource) &&
  !/openai|anthropic|claude|gemini|api[_-]?key|https?:\/\//i.test(pivotSource));

// ---------- Part B: client contract and UI flow in a DOM-less vm ----------
const ui = vm.createContext({
  console, state: { week: 0, day: 0 }, keyFor: (w, d) => `${w}-${d}`, previewActive: () => true,
  escapeHTML: value => String(value).replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;"),
  __tab: "other", activeTab: () => vm.runInContext("__tab", ui), render: () => { vm.runInContext("__renders = (__renders || 0) + 1", ui); }, crypto: { randomUUID: () => UUID },
  __uiProgram: "rpe", __renders: 0,
  document: { querySelector: () => ({ content: vm.runInContext("__uiProgram", ui) }), getElementById: () => null, activeElement: null }
});
const storage = new Map();
ui.localStorage = { getItem: key => storage.has(key) ? storage.get(key) : null, setItem: (key, value) => storage.set(key, String(value)), removeItem: key => storage.delete(key),
  get length() { return storage.size; }, key: index => [...storage.keys()][index] ?? null };
for (const file of ["onboarding-match.js", "trainer-coaching.js", "trainer.js", "pivot.js"]) {
  vm.runInContext(readFileSync(new URL(file, web), "utf8"), ui, { filename: file });
}
const runner = code => vm.runInContext(code, ui);
runner(`trainerState.record = { checkins: [], workouts: [], entitlements: ${JSON.stringify(ALL)} };`);
check("client contract: PIVOT lives inside CGA Coach as a compact card and loads after the shared matcher",
  indexSource.indexOf("onboarding-match.js") > 0 && indexSource.indexOf("onboarding-match.js") < indexSource.indexOf("pivot.js?v=20261225-pivot") &&
  indexSource.indexOf("pivot.js?v=20261225-pivot") < indexSource.indexOf("trainer.js?v=20261225-pivot") &&
  trainerSource.includes("cga-pivot-card") && trainerSource.includes("data-pivot-open") && trainerSource.includes("Open PIVOT") &&
  trainerSource.includes("trainerMatchContext") && trainerSource.includes("accountContextHeaders"));
check("client contract: accessible shadow box with visible Close, dialog semantics, Escape, focus return and focus trap",
  trainerSource.includes('role="dialog" aria-modal="true" aria-labelledby="cga-pivot-title" aria-describedby="cga-pivot-desc"') &&
  trainerSource.includes('aria-label="Close PIVOT"') && trainerSource.includes("data-pivot-close") &&
  trainerSource.includes('event.key === "Escape"') && trainerSource.includes("pivot.opener") && trainerSource.includes("opener.focus({preventScroll:true})") &&
  trainerSource.includes('event.target.closest?.("[data-pivot-close]") || event.target.matches?.("[data-pivot-modal]")') &&
  trainerSource.includes("event.key !== \"Tab\"") && trainerSource.includes("last.focus()"));
check("client contract: mobile-safe and themed by existing dark/light tokens",
  styleSource.includes(".cga-pivot-dialog{") && styleSource.includes("max-height:calc(100dvh") && styleSource.includes("overflow-y:auto") &&
  styleSource.includes("min-height:44px") && styleSource.includes("env(safe-area-inset-bottom") && styleSource.includes("var(--panel)") &&
  styleSource.includes('html[data-program="megan"] .cga-pivot-dialog') && styleSource.includes("@media(max-width:520px)"));
check("client contract: confirmation is explicit and a switch goes to the existing #264 confirmation page (never form.submit)",
  trainerSource.includes('data-pivot-confirm') && trainerSource.includes('location.href = "/programs?p=" + encodeURIComponent(selected.id)') &&
  trainerSource.includes('?accountContextHeaders():{})') && !pivotSource.includes("/programs") &&
  !trainerSource.slice(trainerSource.indexOf("async function pivotConfirm"), trainerSource.indexOf("function trainerQuickHelpHTML")).includes("form.submit") &&
  !trainerSource.includes('form.action = "/programs"'));

const recUI = runner(`(() => {
  trainerState.pivot.open = true; trainerState.pivot.step = "triage";
  trainerState.pivot.input = pivotInputFromForm({ reason: "time", minutes: 30, daysPerWeek: 3 });
  trainerState.pivot.rec = cgaPivot.recommend(trainerState.pivot.input, pivotContext());
  trainerState.pivot.step = "result";
  return { rec: trainerState.pivot.rec.kind, html: pivotModalHTML(pivotContext()) };
})()`);
check("UI triage → result shows ADAPT with evidence and a confirm button, and keeps Close available",
  recUI.rec === "adapt" && recUI.html.includes('data-pivot-kind="adapt"') && recUI.html.includes("From your training log") &&
  recUI.html.includes("data-pivot-confirm") && recUI.html.includes("data-pivot-close") && recUI.html.includes("aria-label=\"Close PIVOT\"") &&
  runner("cgaPivot.recommend(trainerState.pivot.input, pivotContext()).switchApplied === false"));
const switchUI = runner(`(() => {
  trainerState.pivot.input = pivotInputFromForm({ reason: "program", minutes: 60, daysPerWeek: 4 });
  trainerState.pivot.rec = cgaPivot.recommend(trainerState.pivot.input,
    { ...pivotContext(), workouts: [], profile: { experience: "intermediate", equipment: "full_gym", goals: ["muscle"], daysPerWeek: 4, minutes: 60, limitations: ["none"] } });
  trainerState.pivot.step = "result"; trainerState.pivot.selected = null;
  const first = pivotModalHTML(pivotContext());
  trainerState.pivot.selected = trainerState.pivot.rec.switchOptions[0].id;
  const second = pivotModalHTML(pivotContext());
  return { kind: trainerState.pivot.rec.kind, first, second, option: trainerState.pivot.selected };
})()`);
check("UI SWITCH lists eligible options, needs a choice, offers the optional bridge, and never switches by itself",
  switchUI.kind === "switch" && switchUI.first.includes("data-pivot-choose=") && !switchUI.first.includes("data-pivot-confirm") &&
  switchUI.second.includes("data-pivot-confirm") && switchUI.second.includes("Confirm switch to") && switchUI.second.includes("data-pivot-bridge") &&
  switchUI.second.includes("Optional 7-day bridge") && switchUI.second.includes("not a requirement") &&
  switchUI.second.includes("stay saved") && runner("trainerState.switching === null && trainerState.pivot.step === 'result'"));
const unloadUI = runner(`(() => {
  const old = { input: trainerState.pivot.input, rec: trainerState.pivot.rec, selected: trainerState.pivot.selected, bridge: trainerState.pivot.bridge, unloadCarry: trainerState.pivot.unloadCarry };
  const context = { ...pivotContext(), workouts: [
    { program: "rpe", kind: "workout", key: "0-0", date: "2026-12-20", minutes: 45, band: "mid", cap: 7, effort: 7 },
    { program: "rpe", kind: "workout", key: "1-0", date: "2026-12-18", minutes: 45, band: "mid", cap: 7, effort: 7 },
    { program: "rpe", kind: "workout", key: "2-0", date: "2026-12-16", minutes: 45, band: "mid", cap: 7, effort: 7 }
  ], profile: { experience: "intermediate", equipment: "full_gym", goals: ["muscle"], daysPerWeek: 4, minutes: 60, limitations: ["none"] } };
  const input = pivotInputFromForm({ reason: "program", minutes: 60, daysPerWeek: 4 });
  const rec = cgaPivot.recommend(input, context);
  trainerState.pivot.input = input; trainerState.pivot.rec = rec; trainerState.pivot.selected = rec.switchOptions[0].id; trainerState.pivot.bridge = false; trainerState.pivot.unloadCarry = false;
  const html = pivotResultHTML(context, rec);
  trainerState.pivot.input = old.input; trainerState.pivot.rec = old.rec; trainerState.pivot.selected = old.selected; trainerState.pivot.bridge = old.bridge; trainerState.pivot.unloadCarry = old.unloadCarry;
  return { kind: rec.kind, html };
})()`);
check("UI shows the continued lighter week as an optional checkbox after 3 loading weeks (no forced bridge)",
  unloadUI.kind === "switch" && unloadUI.html.includes('data-pivot-unload') && unloadUI.html.includes("Continue the lighter week (optional)") &&
  unloadUI.html.includes("at full sets instead") && !unloadUI.html.includes("data-pivot-bridge"));
const confirmed = await vm.runInContext(`(async () => {
  trainerState.pivot.selected = trainerState.pivot.rec.switchOptions[0].id;
  trainerState.pivot.bridge = true;
  await pivotConfirm();
  return { step: trainerState.pivot.step, events: trainerState.pivot.record.events,
    transition: cgaPivot.transitionState(Date.now()), key: cgaPivot.transitionKey(typeof journalAccount !== "undefined" && journalAccount ? journalAccount : "local") };
})()`, ui);
check("confirming SWITCH records a 14-day follow-up and keeps the bridge for the new program only (preview stays on the page)",
  confirmed.step === "done" && confirmed.events.length === 1 && confirmed.events[0].kind === "switch" && confirmed.events[0].bridge === true &&
  confirmed.events[0].targetProgram === switchUI.option && confirmed.transition === null &&
  Date.parse(confirmed.events[0].dueAt) - Date.parse(confirmed.events[0].confirmedAt) === 14 * DAY && confirmed.key.startsWith("cga-pivot-transition:"));
const bridgeMatch = runner(`(() => {
  const saved = JSON.parse(localStorage.getItem(cgaPivot.transitionKey("local")) || "null");
  if (!saved) return { activeBefore: null, activeAfter: null };
  __uiProgram = "rpe";
  const activeBefore = cgaPivot.transitionState(Date.now());
  __uiProgram = saved.program;
  const activeAfter = cgaPivot.transitionState(Date.now());
  return { activeBefore, activeAfter: activeAfter?.program ?? null };
})()`);
check("7-day adjustment applies only when the active program matches the saved program",
  bridgeMatch.activeBefore === null && bridgeMatch.activeAfter === switchUI.option);
const followBefore = runner("pivotFollowUpHTML()");
runner(`(() => { const e = trainerState.pivot.record.events[0]; e.confirmedAt = new Date(Date.now() - 14 * 86400000).toISOString(); e.dueAt = new Date(Date.now()).toISOString(); })()`);
const followCard = runner("pivotFollowUpHTML()");
check("Coach follow-up card shows only when due, with the three one-tap answers and a dismiss control",
  followBefore === "" && followCard.includes('aria-label="Coach follow-up"') && followCard.includes("Fits my life well") &&
  followCard.includes("Too much right now") && followCard.includes("Ready for more") && followCard.includes("data-pivot-followup=") &&
  followCard.includes("data-pivot-dismiss=") && followCard.includes("Not now"));
const answered = await vm.runInContext(`(async () => {
  await pivotAnswer("too_much");
  return { result: trainerState.pivot.result, html: pivotFollowUpHTML(), record: trainerState.pivot.record.events[0] };
})()`, ui);
check("answering the follow-up routes through coaching logic and hides the question",
  answered.result.route === "recover" && answered.result.tone === "recovery" && answered.record.followupAnswer === "too_much" &&
  answered.html.includes('data-followup-route="recover"') && !answered.html.includes("data-pivot-followup="));
runner(`cgaPivot.clearTransition(); trainerState.pivot.result = null;
  const e = trainerState.pivot.record.events[0]; delete e.followupAnswer; delete e.followupResult; delete e.followupAt; e.id = "44444444-4444-4444-8444-444444444444";`);
await vm.runInContext(`pivotDismiss("44444444-4444-4444-8444-444444444444")`, ui);
check("dismissing the follow-up hides it without changing training",
  runner("pivotFollowUpHTML()") === "" && runner("trainerState.pivot.record.events[0].dismissedAt") != null);
const coachingAlt = runner(`(() => {
  const about = { goals: ["muscle"], experience: "intermediate", equipment: "full_gym", daysPerWeek: 4, minutes: 60, limitations: ["none"] };
  const screening = { status: "cleared", coachCleared: true };
  const pick = (goal, barrier = "none", profile = about, scr = screening) =>
    trainerAlternative({ fit: "pivot", barrier, goal, minutes: 60 }, "rpe", { profile, screening: scr });
  return { muscle: pick("maintain"), strength: pick("strength", "none", { ...about, goals: ["strength"] }),
    weight: pick("weight", "none", { ...about, goals: ["fat_loss"] }), unscreened: pick("maintain", "none", about, { status: "unscreened", coachCleared: false }),
    pain: pick("maintain", "pain") };
})()`);
check("Coach check-in alternative uses About You and screening context (varied programs, safety hold preserved)",
  coachingAlt.muscle?.program === "functional" && coachingAlt.strength?.program === "tut" &&
  coachingAlt.weight?.program === "alloy" && coachingAlt.unscreened?.program === "functional" && coachingAlt.pain === null);
const stopResponse = runner(`trainerResponse({ program: "rpe", sessionKey: "0-0",
  profile: { fit: "pivot", barrier: "pain", goal: "maintain" },
  plan: { tone: "stop", action: "Pause", why: "Pain takes precedence.", alternative: null } }, { exercises: [] }, {}, {})`);
check("client keeps the existing stop/pain safety response ahead of any switch prompt",
  !stopResponse.includes('data-pulse-switch="start"') && stopResponse.includes("Pause"));
const closeState = runner(`(() => {
  let focused = false;
  trainerState.pivot.opener = { focus: () => { focused = true; }, isConnected: true };
  trainerState.pivot.open = true;
  pivotClose();
  return { open: trainerState.pivot.open, focused, opener: trainerState.pivot.opener };
})()`);
check("closing PIVOT restores focus to the opener and always closes on request",
  closeState.open === false && closeState.focused === true && closeState.opener === null);
const fallbackFocus = runner(`(() => {
  let focused = null;
  const fakeButton = { isConnected: true, focus: () => { focused = "open-pivot"; } };
  const oldQuery = document.querySelector;
  document.querySelector = selector => selector === "[data-pivot-open]" ? fakeButton : ({ content: __uiProgram });
  trainerState.pivot.opener = { focus: () => { focused = "detached-opener"; }, isConnected: false };
  trainerState.pivot.open = true;
  pivotClose();
  document.querySelector = oldQuery;
  return { open: trainerState.pivot.open, focused, opener: trainerState.pivot.opener };
})()`);
check("closing PIVOT after a re-render returns focus to the Open PIVOT button, for Close and Escape",
  fallbackFocus.open === false && fallbackFocus.focused === "open-pivot" &&
  trainerSource.includes('document.querySelector("[data-pivot-open]")') &&
  trainerSource.includes('event.key === "Escape"') && trainerSource.includes("pivotClose(); return;"));
const draftKeep = runner(`(() => {
  const oldTab = __tab; __tab = "trainer";
  trainerState.pivot.open = true; trainerState.pivot.internal = false;
  __renders = 0;
  trainerRefresh(true); trainerRefresh();
  const blocked = __renders;
  pivotRender();
  const result = { blocked, internal: __renders };
  __tab = oldTab;
  return result;
})()`);
check("late background load never re-renders an open PIVOT form, so the draft and focus stay",
  draftKeep.blocked === 0 && draftKeep.internal === 1);
const unfinished = runner(`(() => {
  const day = { sessions: { "2-3": { workoutStartedAt: 123 } } };
  const circuit = { sessions: { "0-1": { circuitStartedAt: 456 } } };
  const sets = { sessions: { "4-0": { sets: { squat: { "0": { weight: 100 } } } } } };
  const done = { sessions: { "0-0": { finished: true, workoutStartedAt: 1, sets: { squat: { "0": { weight: 100 } } } } } };
  const oldState = state;
  state = { week: 0, day: 0, sessions: { "2-3": { workoutStartedAt: 123 } } };
  const detectedOtherDay = pivotContext().activeWorkout;
  state = oldState;
  return { day: trainerUnfinished(day), circuit: trainerUnfinished(circuit), sets: trainerUnfinished(sets), done: trainerUnfinished(done), detectedOtherDay };
})()`);
check("active workout detection uses the app's real start fields on any day and counts logged sets",
  unfinished.day && unfinished.circuit && unfinished.sets && !unfinished.done && unfinished.detectedOtherDay);
const dirtyDevice = runner(`(() => {
  const key = "triphasic-training-journal-v2:member-1:rpe";
  localStorage.setItem(key, JSON.stringify({ state: { sessions: { "0-0": { sets: { squat: { "0": { weight: 100 } } } } } }, base: { sessions: {} } }));
  const dirty = pivotContext().deviceDirty;
  const rec = cgaPivot.recommend(pivotInputFromForm({ reason: "program", minutes: 60, daysPerWeek: 4 }), { ...pivotContext(), workouts: [], profile: { experience: "intermediate", equipment: "full_gym", goals: ["muscle"], daysPerWeek: 4, minutes: 60, limitations: ["none"] } });
  localStorage.setItem(key, JSON.stringify({ state: { sessions: {} }, base: { sessions: {} }, conflict: true }));
  const conflict = pivotContext().deviceDirty;
  localStorage.setItem(key, JSON.stringify({ state: { sessions: {} }, base: { sessions: {} }, pendingJournalResets: { "0-0": true } }));
  const reset = pivotContext().deviceDirty;
  localStorage.removeItem(key);
  return { dirty, rec: rec.kind, conflict, reset, clean: pivotContext().deviceDirty };
})()`);
check("client context detects unsynced edits, conflicts and pending resets and blocks a PIVOT switch until they save",
  dirtyDevice.dirty && dirtyDevice.rec === "protect" && dirtyDevice.conflict && dirtyDevice.reset && dirtyDevice.clean === false);
const goalForm = runner(`pivotTriageHTML(pivotContext())`);
const goalInputs = runner(`({ speed: pivotInputFromForm({ reason: "goal", goal: "speed" }).goal, bad: pivotInputFromForm({ reason: "goal", goal: "not-a-goal" }).goal })`);
check("the PIVOT form asks for the member's goal and carries it into the recommendation input",
  goalForm.includes('name="goal"') && goalForm.includes("Your goal now") && goalForm.includes("Choose your goal") &&
  goalForm.includes("Speed and agility") && goalInputs.speed === "speed" && goalInputs.bad === "");
const focusChoose = runner(`(() => {
  let focused = null;
  const choice = { dataset: { pivotChoose: "cobalt" }, value: "cobalt", focus: () => { focused = "cobalt"; } };
  const fakeDialog = { querySelectorAll: () => [choice] };
  const hadView = Object.prototype.hasOwnProperty.call(globalThis, "view");
  const oldView = globalThis.view;
  globalThis.view = { querySelector: selector => selector === "[data-pivot-dialog]" ? fakeDialog : null };
  pivotFocusChoice("cobalt");
  if (hadView) globalThis.view = oldView; else delete globalThis.view;
  return focused;
})()`);
const transitionKeyCheck = runner(`(() => ({
  a: cgaPivot.transitionKey("member-1:essentials"), b: cgaPivot.transitionKey("member-1:conjugate"),
  c: cgaPivot.transitionKey("member-1") }))()`);
check("focus returns to the chosen program and the 7-day transition key is account-only across program names",
  focusChoose === "cobalt" && trainerSource.includes("pivotFocusChoice(trainerState.pivot.selected)") &&
  transitionKeyCheck.a === "cga-pivot-transition:member-1" && transitionKeyCheck.b === transitionKeyCheck.a && transitionKeyCheck.c === transitionKeyCheck.a);
check("PIVOT phone layout at 320x568 keeps buttons in flow and brings program choices up by collapsing evidence",
  styleSource.includes(".cga-pivot-body .pulse-actions{position:static") && styleSource.includes("@media(max-width:360px)") &&
  !trainerSource.includes('class="cga-pivot-evidence" open') &&
  trainerSource.includes('class="cga-pivot-edit" ${input.reason === "illness" || input.reason === "goal"'));

// ---------- Part C: the built Worker record and API (D1) ----------
execFileSync("node", ["scripts/build.mjs"], { cwd: source });
const bundle = await readFile(new URL("dist/server/index.js", source));
const { default: worker } = await import("data:text/javascript;base64," + bundle.toString("base64"));
const database = new DatabaseSync(":memory:");
database.exec(await readFile(new URL("drizzle/0000_training_logs.sql", source), "utf8"));
const env = { APP_PIN: "owner-pin", SESSION_SECRET: "pivot-test-secret",
  DB: { prepare(sql) { const statement = database.prepare(sql);
    const bind = (...values) => ({ first: async () => statement.get(...values), run: async () => statement.run(...values),
      all: async () => ({ results: statement.all(...values) }) });
    return { ...bind(), bind }; } } };
const origin = "https://app.example";
const send = (path, options = {}) => worker.fetch(new Request(origin + path, options), env);
const cookieOf = response => response.headers.getSetCookie().map(value => value.split(";")[0]).join("; ");
const withProgramCookie = (cookie, next) => [...cookie.split("; ").filter(part => !part.startsWith("triphasic_program=")), next].join("; ");
const form = (path, fields, Cookie = "") => send(path, { method: "POST",
  headers: { Cookie, Origin: origin, "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields) });
const pageMeta = async (Cookie, name) => {
  const html = await (await send("/", { headers: { Cookie } })).text();
  return html.match(new RegExp('<meta name="' + name + '" content="([^"]+)"'))?.[1] ?? null;
};
const programProof = async (Cookie, program) => {
  const page = await send("/programs?p=" + encodeURIComponent(program), { headers: { Cookie } });
  const html = await page.text();
  const proof = html.match(/name="context" value="([A-Za-z0-9_-]{43})"/)?.[1] ?? null;
  return { page, html, proof };
};
const selectProgram = async (Cookie, program) => {
  const { proof } = await programProof(Cookie, program);
  return form("/programs", { p: program, context: proof ?? "" }, Cookie);
};
const confirmPivotSwitch = async (Cookie, payload) => {
  const proof = await programProof(Cookie, payload.targetProgram);
  const response = await form("/programs", { p: payload.targetProgram, context: proof.proof ?? "", pivot: JSON.stringify(payload) }, Cookie);
  const next = cookieOf(response);
  return { response, proof, cookie: next.startsWith("triphasic_program=") ? withProgramCookie(Cookie, next) : Cookie };
};
const owner = cookieOf(await form("/signin", { pin: env.APP_PIN }));
const created = await (await form("/members", { action: "create", name: "Pivot Member", program: "rpe", all: "1" }, owner)).text();
const pin = created.match(/<strong>(\d{6})<\/strong>/)?.[1];
const memberId = database.prepare("SELECT user_id FROM accounts WHERE display_name = ?").get("Pivot Member").user_id;
let member = cookieOf(await form("/signin", { pin }));
const selectResponse = await selectProgram(member, "rpe");
member = [member, cookieOf(selectResponse)].join("; ");
database.prepare("UPDATE accounts SET screen_status = 'cleared', coach_cleared = 1, birth_year = 1990 WHERE user_id = ?").run(memberId);
database.exec("CREATE TABLE IF NOT EXISTS member_profiles (user_id TEXT PRIMARY KEY, profile TEXT NOT NULL, updated_at TEXT NOT NULL)");
database.prepare("INSERT INTO member_profiles (user_id, profile, updated_at) VALUES (?, ?, ?)")
  .run(memberId, JSON.stringify(strong), new Date().toISOString());
const api = async (method, body, Cookie = member, extra = {}, withProof = true) => {
  const headers = { Cookie, Origin: origin, "Content-Type": "application/json", ...extra };
  if (method === "POST" && withProof && !("X-CGA-Account-Context" in headers)) {
    headers["X-CGA-Account-Context"] = await pageMeta(Cookie, "account-context");
  }
  return send("/api/pivot", { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
};

check("worker: PIVOT API requires sign-in and same-origin JSON POSTs",
  (await send("/api/pivot")).status === 401 &&
  (await api("POST", { action: "confirm" }, member, { Origin: "https://evil.example" })).status === 403 &&
  (await api("POST", { action: "confirm" }, member, { "Content-Type": "text/plain" })).status === 403);
const adaptInput = { reason: "time", minutes: 30, daysPerWeek: 3, illness: "none", pain: false, limitations: null };
const adaptBody = { version: "pivot-v1", action: "confirm", id: UUID, kind: "adapt", program: "rpe", targetProgram: null,
  reason: "time", input: adaptInput, bridge: false, unloadCarry: false };
const noProof = await api("POST", adaptBody, member, {}, false);
check("worker: every PIVOT write needs the #260 account/session proof; a missing proof is refused",
  noProof.status === 409 && (await noProof.json()).code === "ACCOUNT_CONTEXT_CHANGED");
const initial = await api("GET");
const initialBody = await initial.json();
check("worker: signed-in member starts with no PIVOT events", initial.status === 200 && initialBody.version === "pivot-v1" && initialBody.events.length === 0);

const savedAdapt = await api("POST", adaptBody);
const savedBody = await savedAdapt.json();
check("worker: a confirmed ADAPT is stored once with a 14-day follow-up due date and never changes the program",
  savedAdapt.status === 200 && savedBody.events.length === 1 && savedBody.events[0].kind === "adapt" &&
  savedBody.events[0].targetProgram === null && Date.parse(savedBody.events[0].dueAt) - Date.parse(savedBody.events[0].confirmedAt) === 14 * DAY &&
  database.prepare("SELECT program FROM accounts WHERE user_id = ?").get(memberId).program === "rpe");
const retried = await api("POST", adaptBody);
check("worker: retrying the same confirmation is idempotent",
  retried.status === 200 && (await retried.json()).events.length === 1);
const badKind = await api("POST", { ...adaptBody, id: "22222222-2222-4222-8222-222222222222", kind: "switch", targetProgram: "cobalt" });
const badTarget = await api("POST", { ...adaptBody, id: "22222222-2222-4222-8222-222222222222", kind: "adapt", targetProgram: "cobalt" });
const badPain = await api("POST", { ...adaptBody, id: "22222222-2222-4222-8222-222222222222", reason: "pain",
  input: { ...adaptInput, reason: "pain", pain: true } });
check("worker: the server recomputes the recommendation and rejects mismatched kinds, targets and blocked pain",
  badKind.status === 400 && badTarget.status === 400 && badPain.status === 400 &&
  (await api("GET").then(response => response.json())).events.length === 1);
const badIllness = await api("POST", { ...adaptBody, id: "22222222-2222-4222-8222-222222222222", reason: "illness",
  input: { ...adaptInput, reason: "illness", illness: "none" } });
check("worker: illness with reason illness and answer none is held as unknown on the server",
  badIllness.status === 400 && (await api("GET").then(response => response.json())).events.length === 1);

const switchInput = { reason: "program", minutes: 60, daysPerWeek: 4, illness: "none", pain: false, limitations: null };
const switchBody = { version: "pivot-v1", action: "confirm", id: "33333333-3333-4333-8333-333333333333", kind: "switch", program: "rpe",
  targetProgram: "cobalt", reason: "program", input: switchInput, bridge: true, unloadCarry: false };
// An unfinished session on another day (real start fields) blocks the switch
// on the server and in the POST /programs form.
database.prepare("INSERT INTO training_logs (user_id, data) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET data = excluded.data")
  .run(memberId, JSON.stringify({ sessions: { "2-3": { circuitStartedAt: Date.now() } } }));
const activeBlockedApi = await api("POST", { ...switchBody, id: "44444444-4444-4444-8444-444444444444" });
const activeBlockedForm = await selectProgram(member, "cobalt");
database.prepare("DELETE FROM training_logs WHERE user_id = ?").run(memberId);
check("worker: an unfinished session blocks a PIVOT switch and a POST /programs switch",
  activeBlockedApi.status === 400 && activeBlockedForm.status === 409);

const prematureSwitch = await api("POST", switchBody);
check("worker: /api/pivot refuses to record a switch before the program switch succeeds",
  prematureSwitch.status === 400 && (await api("GET").then(response => response.json())).events.length === 1);
const savedSwitch = await confirmPivotSwitch(member, switchBody);
const switchData = await api("GET", undefined, savedSwitch.cookie).then(response => response.json());
member = savedSwitch.cookie;
check("worker: a confirmed SWITCH is recorded only by the successful /programs POST, supersedes the older follow-up, and redirects with the bridge choice",
  savedSwitch.response.status === 303 && savedSwitch.response.headers.get("Location") === "/?pivot=bridge" &&
  switchData.events.length === 2 && switchData.events[0].targetProgram === "cobalt" && switchData.events[0].bridge === true &&
  switchData.events[0].id === switchBody.id && switchData.events[1].id === UUID &&
  database.prepare("SELECT program FROM accounts WHERE user_id = ?").get(memberId).program === "rpe");
// Audit FAIL 8075280330: a deep link /?pivot=bridge alone must never change training
// state. Only the signed one-time cookie set by the confirmed switch proves it.
const switchSetCookies = savedSwitch.response.headers.getSetCookie();
const pivotSwitchSetCookie = switchSetCookies.find(value => value.startsWith("cga_pivot_switch="));
const switchCookieHeader = savedSwitch.cookie;
const tamperedCookie = switchCookieHeader.replace(/cga_pivot_switch=([^;]+)/, (all, value) => {
  const cut = value.slice(0, -1) + (value.endsWith("A") ? "B" : "A");
  return "cga_pivot_switch=" + cut;
});
const memberWithoutSwitchProof = switchCookieHeader.split("; ").filter(part => !part.startsWith("cga_pivot_switch=")).join("; ");
const deepLinkPage = await send("/?pivot=bridge", {headers: {Cookie: memberWithoutSwitchProof}});
const deepLinkCookies = deepLinkPage.headers.getSetCookie();
const switchNoProof = await send("/api/pivot/switch", {headers: {Cookie: memberWithoutSwitchProof}});
const switchNoProofBody = await switchNoProof.json();
const tampered = await send("/api/pivot/switch", {headers: {Cookie: tamperedCookie}});
const tamperedBody = await tampered.json();
const switchProof = await send("/api/pivot/switch", {headers: {Cookie: switchCookieHeader}});
const switchProofBody = await switchProof.json();
const switchProofCleared = switchProof.headers.getSetCookie().some(value => value.startsWith("cga_pivot_switch=;") && /Max-Age=0/i.test(value));
const plainAfterProof = await send("/api/pivot/switch", {headers: {Cookie: memberWithoutSwitchProof}});
check("worker: deep link /?pivot=bridge sets no bridge proof; only the signed cookie from the confirmed switch returns the bridge and is cleared",
  !deepLinkCookies.some(value => value.startsWith("cga_pivot_switch=")) &&
  switchNoProof.status === 200 && switchNoProofBody.ok === false && tampered.status === 200 && tamperedBody.ok === false &&
  switchProof.status === 200 && switchProofBody.ok === true && switchProofBody.type === "bridge" &&
  switchProofBody.program === "cobalt" && switchProofBody.eventId === switchBody.id && switchProofCleared &&
  (await plainAfterProof.json()).ok === false && switchSetCookies.some(value => value.startsWith("cga_pivot_switch=")));
member = memberWithoutSwitchProof;
const confirmProof = savedSwitch.proof;
const confirmHTML = confirmProof.html;
check("worker: GET /programs?p= shows a confirmation page, and only a same-origin POST with the proof sets the program cookie",
  confirmProof.page.status === 200 && confirmHTML.includes('method="post" action="/programs"') && confirmHTML.includes('name="p" value="cobalt"') &&
  /name="context" value="[A-Za-z0-9_-]{43}"/.test(confirmHTML) && confirmHTML.includes("cga-pivot-pending-switch") &&
  confirmHTML.includes("pagehide") && !cookieOf(confirmProof.page).includes("triphasic_program=cobalt") &&
  (await send("/programs", { method: "POST", headers: { Cookie: member, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ p: "cobalt", context: confirmProof.proof }) })).status === 403);
const wrongProofPost = await form("/programs", { p: "cobalt", context: "A".repeat(43) }, member);
check("worker: an explicit same-origin POST form with the served proof confirms the switch; a wrong proof is refused",
  wrongProofPost.status === 409 && savedSwitch.response.status === 303 &&
  cookieOf(savedSwitch.response).startsWith("triphasic_program=cobalt.") &&
  database.prepare("SELECT program FROM accounts WHERE user_id = ?").get(memberId).program === "rpe");
// A normal switch without a PIVOT payload succeeds and records nothing.
const plainSwitch = await selectProgram(member, "cobalt");
const plainSwitchEvents = await api("GET", undefined, member).then(response => response.json());
check("worker: a program switch without a PIVOT choice leaves the PIVOT record unchanged",
  plainSwitch.status === 303 && plainSwitchEvents.events.length === 2);

const follow = await api("POST", { version: "pivot-v1", action: "followup", eventId: switchBody.id, answer: "too_much" });
const followBody = await follow.json();
check("worker: a one-tap follow-up answer is stored with its routed result",
  follow.status === 200 && followBody.result?.route === "recover" && followBody.result?.tone === "recovery" &&
  followBody.events.find(event => event.id === switchBody.id).followupAnswer === "too_much");
const againFollow = await api("POST", { version: "pivot-v1", action: "followup", eventId: switchBody.id, answer: "too_much" });
const changedFollow = await api("POST", { version: "pivot-v1", action: "followup", eventId: switchBody.id, answer: "fits" });
const supersededFollow = await api("POST", { version: "pivot-v1", action: "followup", eventId: UUID, answer: "fits" });
const supersededDismiss = await api("POST", { version: "pivot-v1", action: "dismiss", eventId: UUID });
const dismissed = await api("POST", { version: "pivot-v1", action: "dismiss", eventId: switchBody.id });
check("worker: follow-up answers are idempotent; different answers and superseded events are refused; dismiss closes it",
  againFollow.status === 200 && changedFollow.status === 409 && supersededFollow.status === 409 && supersededDismiss.status === 200 &&
  dismissed.status === 200 && (await api("GET").then(response => response.json())).events.length === 2);

// A recent pain check-in is enforced by the server itself.
database.exec(`CREATE TABLE IF NOT EXISTS trainer_checkins (user_id TEXT NOT NULL, entry_id TEXT NOT NULL, program TEXT NOT NULL,
  session_key TEXT NOT NULL, created_at TEXT NOT NULL, profile TEXT NOT NULL, plan TEXT NOT NULL, PRIMARY KEY (user_id, entry_id))`);
database.prepare("INSERT INTO trainer_checkins (user_id, entry_id, program, session_key, created_at, profile, plan) VALUES (?, ?, ?, ?, ?, ?, ?)")
  .run(memberId, "66666666-6666-4666-8666-666666666666", "cobalt", "0-0", new Date().toISOString(),
    JSON.stringify({ barrier: "pain", fit: "pivot", goal: "maintain" }), "{}");
const painServer = await api("POST", { ...adaptBody, id: "77777777-7777-4777-8777-777777777777", program: "cobalt",
  reason: "time", input: adaptInput });
check("worker: a recent pain check-in blocks any PIVOT confirmation on the server",
  painServer.status === 400 && (await api("GET").then(response => response.json())).events.length === 2);
database.prepare("DELETE FROM trainer_checkins WHERE user_id = ?").run(memberId);

// Audit FAIL 8070353422 through the real Worker.
const saveCheckin = (entryId, profile, createdAt = new Date().toISOString()) => database.prepare(
  "INSERT INTO trainer_checkins (user_id, entry_id, program, session_key, created_at, profile, plan) VALUES (?, ?, ?, ?, ?, ?, ?)")
  .run(memberId, entryId, "cobalt", "0-0", createdAt, JSON.stringify(profile), "{}");
const checkinIdA = "66666666-6666-4666-8666-666666666667";
const checkinIdB = "66666666-6666-4666-8666-666666666668";
saveCheckin(checkinIdA, { barrier: "illness", illness: "none", fit: "pivot", goal: "maintain" });
const illnessServer = await api("POST", { ...adaptBody, id: "77777777-7777-4777-8777-777777777778", program: "cobalt" });
database.prepare("DELETE FROM trainer_checkins WHERE user_id = ?").run(memberId);
saveCheckin(checkinIdA, { barrier: "none", illness: "none", fit: "pivot", goal: "maintain" });
const clearedServer = await api("POST", { ...adaptBody, id: "77777777-7777-4777-8777-777777777779", program: "cobalt" });
database.prepare("DELETE FROM trainer_checkins WHERE user_id = ?").run(memberId);
saveCheckin(checkinIdB, { barrier: "pain", fit: "pivot", goal: "maintain" }, new Date(Date.now() - 30 * DAY).toISOString());
const oldPainServer = await api("POST", { ...adaptBody, id: "77777777-7777-4777-8777-777777777780", program: "cobalt" });
database.prepare("DELETE FROM trainer_checkins WHERE user_id = ?").run(memberId);
check("worker: a saved illness check-in (even 'not sure') blocks PIVOT until a new check-in clears it; an old pain check-in still holds",
  illnessServer.status === 400 && clearedServer.status === 200 && oldPainServer.status === 400);
const goalSwitchBody = { version: "pivot-v1", action: "confirm", id: "77777777-7777-4777-8777-777777777781", kind: "switch",
  program: "cobalt", targetProgram: "ignition", reason: "goal", input: { ...switchInput, reason: "goal", goal: "speed" }, bridge: false, unloadCarry: false };
const goalWrongKind = await api("POST", { ...goalSwitchBody, id: "77777777-7777-4777-8777-777777777782", kind: "adapt", targetProgram: null });
const goalSwitchServer = await confirmPivotSwitch(member, goalSwitchBody);
member = goalSwitchServer.cookie;
const goalBody = await api("GET").then(response => response.json());
check("worker: a changed goal is compared with the program purpose and switches to the goal program, not a false 'still matches'",
  goalSwitchServer.response.status === 303 && goalBody.events?.[0]?.targetProgram === "ignition" && goalBody.events?.[0]?.input?.goal === "speed" &&
  goalWrongKind.status === 400);
// Return to COBALT for the continued lighter week checks (plain selection, no PIVOT event).
member = withProgramCookie(member, cookieOf(await selectProgram(member, "cobalt")));
const cobaltJournal = { sessions: {
  "0-0": { finished: new Date(Date.now() - 1 * DAY).toISOString(), minutes: 45, band: "mid" },
  "1-0": { finished: new Date(Date.now() - 8 * DAY).toISOString(), minutes: 45, band: "mid" },
  "2-0": { finished: new Date(Date.now() - 15 * DAY).toISOString(), minutes: 45, band: "mid" }
} };
database.prepare("INSERT INTO training_logs (user_id, data) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET data = excluded.data")
  .run(memberId + ":cobalt", JSON.stringify(cobaltJournal));
const unloadSwitchBody = { version: "pivot-v1", action: "confirm", id: "77777777-7777-4777-8777-777777777783", kind: "switch",
  program: "cobalt", targetProgram: "tut", reason: "program", input: switchInput, bridge: false, unloadCarry: false };
const unloadDeclined = await confirmPivotSwitch(member, unloadSwitchBody);
const unloadCarried = await confirmPivotSwitch(member, { ...unloadSwitchBody, id: "77777777-7777-4777-8777-777777777784", unloadCarry: true });
const unloadEvents = await api("GET", undefined, member).then(response => response.json());
const unloadDeclinedEvent = unloadEvents.events.find(event => event.id === unloadSwitchBody.id);
const unloadCarriedEvent = unloadEvents.events.find(event => event.id === "77777777-7777-4777-8777-777777777784");
database.prepare("DELETE FROM training_logs WHERE user_id = ?").run(memberId + ":cobalt");
const unloadNotDue = await confirmPivotSwitch(member, { ...unloadSwitchBody, id: "77777777-7777-4777-8777-777777777785", unloadCarry: true });
const notDueEvents = await api("GET", undefined, member).then(response => response.json());
check("worker: after 3 loading weeks the continued lighter week is an optional choice on the real switch, not forced",
  unloadDeclined.response.status === 303 && unloadDeclinedEvent?.unloadCarry === false &&
  unloadCarried.response.status === 303 && unloadCarriedEvent?.unloadCarry === true &&
  unloadNotDue.response.status === 303 && !notDueEvents.events.some(event => event.id === "77777777-7777-4777-8777-777777777785"));
const recoverServer = await api("POST", { ...adaptBody, id: "77777777-7777-4777-8777-777777777786", program: "cobalt",
  kind: "recover", reason: "recovery", input: { ...adaptInput, reason: "recovery" } });
const recoverBody = await recoverServer.json().catch(() => ({}));
check("worker: a confirmed RECOVER is stored and activates the same 7-day adjustment that lightens the next load",
  recoverServer.status === 200 && recoverBody.events?.[0]?.kind === "recover" && recoverBody.events?.[0]?.reason === "recovery");
// Audit FAIL 8075280330: the Worker journal allowlist accepts the Start-time
// pivotAdjustment snapshot (strictly) so a started workout syncs and the
// second device sees it. Before the fix the whole PATCH returned 400.
const journalContextProof = await pageMeta(member, "journal-context");
const journalRequest = async patch => {
  const get = await send("/api/journal", {headers: {Cookie: member, "X-CGA-Journal-Context": journalContextProof}});
  const revision = get.headers.get("x-cga-journal-revision");
  await get.text();
  return send("/api/journal", {method: "PATCH", headers: {Cookie: member, "X-CGA-Journal-Context": journalContextProof,
    "Content-Type": "application/json", Origin: origin, "X-CGA-Journal-Revision": revision}, body: JSON.stringify(patch)});
};
const adjustStart = Date.now(), adjustEnd = adjustStart + 7 * DAY;
const adjustRecord = (type, program = "cobalt") => ({workoutStartedAt: adjustStart, pivotAdjustment: {type, program, start: adjustStart, end: adjustEnd}});
const journalBridge = await journalRequest({sessions: {"3-0": adjustRecord("bridge")}});
const journalRecover = await journalRequest({sessions: {"3-1": adjustRecord("recover")}});
const journalCarry = await journalRequest({sessions: {"3-2": adjustRecord("unload-carry")}});
const journalRead = await send("/api/journal", {headers: {Cookie: member, "X-CGA-Journal-Context": journalContextProof}}).then(response => response.json());
const journalInvalid = async adjustment => (await journalRequest({sessions: {"3-3": {workoutStartedAt: adjustStart,
  pivotAdjustment: adjustment}}})).status;
const badAdjustments = [
  {type: "bogus", program: "cobalt", start: adjustStart, end: adjustEnd},
  {type: "bridge", program: "not-a-program", start: adjustStart, end: adjustEnd},
  {type: "recover", program: "cobalt", start: adjustStart, end: adjustStart},
  {type: "bridge", program: "cobalt", start: adjustStart, end: adjustEnd, extra: true},
  {type: "bridge", program: "cobalt", start: adjustStart},
  {type: "bridge", program: "cobalt", start: "now", end: adjustEnd}
];
const invalidStatuses = [];
for (const adjustment of badAdjustments) invalidStatuses.push(await journalInvalid(adjustment));
check("worker: /api/journal PATCH accepts a Start-time pivotAdjustment for bridge, recover and unload-carry, keeps it on the server, and rejects malformed snapshots",
  journalBridge.status === 200 && journalRecover.status === 200 && journalCarry.status === 200 &&
  journalRead.sessions?.["3-0"]?.pivotAdjustment?.type === "bridge" && journalRead.sessions["3-0"].pivotAdjustment.program === "cobalt" &&
  journalRead.sessions?.["3-1"]?.pivotAdjustment?.type === "recover" && journalRead.sessions?.["3-2"]?.pivotAdjustment?.type === "unload-carry" &&
  invalidStatuses.every(status => status === 400));
database.prepare("DELETE FROM training_logs WHERE user_id = ?").run(memberId + ":cobalt");
const ignitionProof = await programProof(member, "ignition");
const ignitionSwitch = await form("/programs", { p: "ignition", context: ignitionProof.proof }, member);
const ignitionCookie = cookieOf(ignitionSwitch);
member = withProgramCookie(member, ignitionCookie);
check("worker: the real switch confirmation page carries the device check (unsynced edits, conflicts, pending resets) and switches with its proof",
  ignitionProof.html.includes("cache.conflict===true") && ignitionProof.html.includes("pendingJournalResets") &&
  ignitionProof.html.includes("Another workout or unsynced edits") && ignitionSwitch.status === 303 && ignitionCookie.startsWith("triphasic_program=ignition."));

// Audit P3: age alone must not remove suitable choices; the shared matcher's result is shown.
const makePivotAgeMember = async (name, program, birthYear) => {
  const text = await (await form("/members", { action: "create", name, program, all: "1" }, owner)).text();
  const memberPin = text.match(/<strong>(\d{6})<\/strong>/)?.[1];
  const userId = database.prepare("SELECT user_id FROM accounts WHERE display_name = ?").get(name).user_id;
  let cookie = cookieOf(await form("/signin", { pin: memberPin }));
  const selected = await selectProgram(cookie, program);
  cookie = withProgramCookie(cookie, cookieOf(selected));
  database.prepare("UPDATE accounts SET screen_status = 'cleared', coach_cleared = 0, birth_year = ? WHERE user_id = ?").run(birthYear, userId);
  database.prepare("INSERT OR REPLACE INTO member_profiles (user_id, profile, updated_at) VALUES (?, ?, ?)")
    .run(userId, JSON.stringify({ ...strong, goals: ["strength"], experience: "intermediate", equipment: "full_gym", daysPerWeek: 3, minutes: 45, limitations: ["none"] }), new Date().toISOString());
  return { userId, cookie };
};
const cleared45 = await makePivotAgeMember("Pivot Age 45", "functional", 1975);
const cleared65 = await makePivotAgeMember("Pivot Age 65", "essentials", 1955);
const ageSwitchInput = { reason: "program", minutes: 45, daysPerWeek: 3, illness: "none", pain: false, limitations: null };
const ageSwitchBody = (program, targetProgram, id) => ({ version: "pivot-v1", action: "confirm", id, kind: "switch", program,
  targetProgram, reason: "program", input: ageSwitchInput, bridge: false, unloadCarry: false });
const cleared45Rpe = await confirmPivotSwitch(cleared45.cookie, ageSwitchBody("functional", "rpe", "99999999-9999-4999-8999-999999999991"));
const cleared45Pulse = await confirmPivotSwitch(cleared45.cookie, ageSwitchBody("functional", "tut", "99999999-9999-4999-8999-999999999992"));
const cleared45Cobalt = await confirmPivotSwitch(cleared45.cookie, ageSwitchBody("functional", "cobalt", "99999999-9999-4999-8999-999999999993"));
const cleared45Body = await api("GET", undefined, cleared45.cookie).then(response => response.json());
const cleared45Events = cleared45Body.events ?? [];
check("worker: a cleared 45+ member without coach clearance gets the shared matcher's RPE and PULSE choices; a real rejection stays refused",
  cleared45Rpe.response.status === 303 && cleared45Events.some(event => event.id === "99999999-9999-4999-8999-999999999991" && event.targetProgram === "rpe") &&
  cleared45Pulse.response.status === 303 && cleared45Events.some(event => event.id === "99999999-9999-4999-8999-999999999992" && event.targetProgram === "tut") &&
  !cleared45Events.some(event => event.id === "99999999-9999-4999-8999-999999999993"));
const cleared65Pulse = await confirmPivotSwitch(cleared65.cookie, ageSwitchBody("essentials", "tut", "99999999-9999-4999-8999-999999999994"));
const cleared65Functional = await confirmPivotSwitch(cleared65.cookie, ageSwitchBody("essentials", "functional", "99999999-9999-4999-8999-999999999995"));
const cleared65Rpe = await confirmPivotSwitch(cleared65.cookie, ageSwitchBody("essentials", "rpe", "99999999-9999-4999-8999-999999999996"));
const cleared65Events = (await api("GET", undefined, cleared65.cookie).then(response => response.json())).events ?? [];
check("worker: a member aged 65+ gets the shared matcher's PULSE and Functional choices; a higher-demand program stays refused",
  cleared65Pulse.response.status === 303 && cleared65Events.some(event => event.id === "99999999-9999-4999-8999-999999999994" && event.targetProgram === "tut") &&
  cleared65Functional.response.status === 303 && cleared65Events.some(event => event.id === "99999999-9999-4999-8999-999999999995" && event.targetProgram === "functional") &&
  !cleared65Events.some(event => event.id === "99999999-9999-4999-8999-999999999996"));

const otherText = await (await form("/members", { action: "create", name: "Other Pivot", program: "rpe" }, owner)).text();
const otherPin = otherText.match(/<strong>(\d{6})<\/strong>/)?.[1];
const wrongMember = cookieOf(await form("/signin", { pin: otherPin }));
const wrongMemberSelect = cookieOf(await selectProgram(wrongMember, "rpe"));
const otherCookie = wrongMemberSelect ? [wrongMember, wrongMemberSelect].join("; ") : wrongMember;
const memberProof = await pageMeta(member, "account-context");
const staleAccount = await api("POST", { version: "pivot-v1", action: "followup", eventId: switchBody.id, answer: "fits" }, otherCookie,
  { "X-CGA-Account-Context": memberProof });
const otherFollow = await api("POST", { version: "pivot-v1", action: "followup", eventId: switchBody.id, answer: "fits" }, otherCookie);
check("worker: a stale account proof is refused and another member cannot read or answer someone else's follow-up",
  staleAccount.status === 409 && otherFollow.status === 404 &&
  (await api("GET", undefined, otherCookie).then(response => response.json())).events.length === 0);

// The under-18 gate is on the /api/pivot route itself; removing it fails this check.
database.prepare("UPDATE accounts SET underage = 1 WHERE user_id = ?").run(memberId);
const underageGet = await api("GET");
const underagePost = await api("POST", { ...adaptBody, id: "88888888-8888-4888-8888-888888888888", program: "cobalt" });
database.prepare("UPDATE accounts SET underage = 0 WHERE user_id = ?").run(memberId);
check("worker: the server under-18 gate refuses every /api/pivot read and write",
  underageGet.status === 403 && underagePost.status === 403);

// ---------- Part D: bridge/recovery transition reuses unload.js ----------
const bridgeVm = vm.createContext({
  console, state: { week: 0, day: 0 }, programMeta: { program: "cobalt" },
  getSession: (week, day, record) => record?.band === "low"
    ? { id: "0-0", band: "low", exercises: [{ id: "squat", sets: 3, reps: "5" }] }
    : { id: "0-0", exercises: [{ id: "squat", sets: 5, reps: "5" }, { id: "row", sets: 4, reps: "8" }] },
  cgaProgramName: () => "rpe", cgaIsUnloadWeek: week => week % 8 === 3 || week % 8 === 7, cgaBuiltInUnload: () => false,
  cgaLegacyRecord: () => false, cgaIsTestExercise: () => false, cgaLoggedSetCount: () => 0, cgaUnloadSwapNames: {},
  recommendLift: () => null, cgaRecommendedLift: () => null,
  cgaUnloadNote: () => "Unload week: about 75% load and half the sets.", cgaPrograms: { rpe: { name: "Readiness Training" } }
});
vm.runInContext("const cgaProgramMatch = {PROGRAMS:{rpe:{name:'Readiness Training'}}};", bridgeVm);
bridgeVm.cgaPrograms; // provided above for unload helpers that read the catalog
const unloadSrc = readFileSync(new URL("unload.js", web), "utf8");
const pivotSrc = readFileSync(new URL("pivot.js", web), "utf8");
const bridgeStorage = new Map();
bridgeVm.localStorage = { getItem: key => bridgeStorage.has(key) ? bridgeStorage.get(key) : null, setItem: (key, value) => bridgeStorage.set(key, String(value)), removeItem: key => bridgeStorage.delete(key) };
let bridgeLoaded = true;
try {
  vm.runInContext(unloadSrc, bridgeVm, { filename: "unload.js" });
  vm.runInContext(pivotSrc, bridgeVm, { filename: "pivot.js" });
} catch (error) { bridgeLoaded = false; check("bridge test harness loads unload.js and pivot.js", false, String(error?.message ?? error)); }
if (bridgeLoaded) {
  const B = vm.runInContext("cgaPivot", bridgeVm);
  const plain = bridgeVm.getSession(0, 0, {});
  B.activateTransition({ type: "bridge", program: "cobalt", now: Date.now() });
  const bridged = bridgeVm.getSession(0, 0, {});
  const unloadWeek = bridgeVm.getSession(3, 0, {});
  bridgeVm.programMeta.program = "rpe";
  B.activateTransition({ type: "recover", program: "rpe", now: Date.now() });
  const recovered = bridgeVm.getSession(0, 0, {});
  bridgeVm.programMeta.program = "cobalt";
  check("BRIDGE/RECOVER apply the existing unload rules for 7 days on a normal week (half sets, ~75% load guidance, easier versions) without touching the unload week",
    plain.exercises[0].sets === 5 && bridged.exercises[0].sets === 3 && bridged.exercises[1].sets === 2 &&
    bridged.bridge === true && bridged.unload === true && bridged.focus.startsWith("Optional 7-day bridge: about 75% load, half sets and easier listed versions.") &&
    unloadWeek.exercises[0].sets === 3 && unloadWeek.bridge !== true &&
    recovered.recoveryAdjustment === true && recovered.transition === "recover" && recovered.focus.startsWith("Recovery adjustment (7 days): about 75% load"));
  B.clearTransition();
  check("the 7-day transition expires and can be cleared, leaving the original session unchanged",
    B.transitionState(Date.now() + 8 * DAY) === null && bridgeVm.getSession(0, 0, {}).exercises[0].sets === 5 && B.transitionActive() === false);
  // Audit FAIL 8070353422: RECOVER lightens the next load, FURNACE runs LOW, and the key is account-only.
  bridgeVm.programMeta.program = "cobalt";
  B.clearTransition();
  const liftSessions = { "0-0": { finished: true, sets: { squat: { "0": { load: 205 } } } } };
  const liftExercise = { id: "squat", weighted: true };
  const plainLift = bridgeVm.recommendLift(liftSessions, 1, 0, liftExercise);
  B.activateTransition({ type: "recover", program: "cobalt", now: Date.now() });
  const recoverLift = bridgeVm.recommendLift(liftSessions, 1, 0, liftExercise);
  check("RECOVER lightens the next suggested load to about 75% (205 lb → 150 lb), as the copy says",
    plainLift === null && recoverLift && recoverLift.weight === 150 && recoverLift.bridge === true && recoverLift.direction.includes("7-day adjustment"));
  const originalProgramName = bridgeVm.cgaProgramName;
  bridgeVm.programMeta.program = "furnace";
  bridgeVm.cgaProgramName = () => "furnace";
  B.clearTransition();
  const furnacePlain = bridgeVm.getSession(0, 0, {});
  B.activateTransition({ type: "recover", program: "furnace", now: Date.now() });
  const furnaceRecover = bridgeVm.getSession(0, 0, {});
  B.clearTransition();
  bridgeVm.cgaProgramName = originalProgramName;
  check("RECOVER on FURNACE really reduces the circuit: the LOW level (shorter clock, fewer rounds) applies on the adjustment week",
    furnacePlain.band !== "low" && furnacePlain.exercises[0].sets === 5 && furnaceRecover.band === "low" &&
    furnaceRecover.exercises[0].sets === 3 && furnaceRecover.recoveryAdjustment === true &&
    furnaceRecover.focus.includes("FURNACE circuit runs at the LOW level"));
  // Audit FAIL 8074369383: decide on Start, keep for that workout, never
  // change a workout that began before the adjustment, and cover all types.
  bridgeVm.programMeta.program = "cobalt";
  B.clearTransition();
  B.activateTransition({ type: "bridge", program: "cobalt", now: Date.now() });
  const bridgePreviewRecord = { cycleVersion: 1 };
  const bridgePreview = bridgeVm.getSession(0, 0, bridgePreviewRecord);
  const bridgeStartedRecord = { cycleVersion: 1 };
  B.captureTransition(bridgeStartedRecord);
  bridgeStartedRecord.workoutStartedAt = Date.now();
  B.clearTransition();
  const bridgeStarted = bridgeVm.getSession(0, 0, bridgeStartedRecord);
  B.activateTransition({ type: "recover", program: "cobalt", now: Date.now() });
  const recoverStartedRecord = { cycleVersion: 1 };
  B.captureTransition(recoverStartedRecord);
  recoverStartedRecord.workoutStartedAt = Date.now();
  B.clearTransition();
  const recoverStarted = bridgeVm.getSession(0, 0, recoverStartedRecord);
  B.activateTransition({ type: "unload-carry", program: "cobalt", now: Date.now() });
  const carryStartedRecord = { cycleVersion: 1 };
  B.captureTransition(carryStartedRecord);
  carryStartedRecord.workoutStartedAt = Date.now();
  B.clearTransition();
  const carryStarted = bridgeVm.getSession(0, 0, carryStartedRecord);
  const oldStarted = { workoutStartedAt: Date.now() - DAY, cycleVersion: 1 };
  const oldFinished = { finished: iso(Date.now() - DAY), workoutStartedAt: Date.now() - DAY, duration: 20, band: "high", cycleVersion: 1 };
  B.activateTransition({ type: "recover", program: "cobalt", now: Date.now() });
  const oldStartedSession = bridgeVm.getSession(0, 0, oldStarted);
  const oldFinishedSession = bridgeVm.getSession(0, 0, oldFinished);
  B.clearTransition();
  check("RECOVER, bridge and continued lighter week are fixed on Start, kept for that workout, and never change an earlier started or finished workout",
    bridgePreview.exercises[0].sets === 3 && bridgeStarted.exercises[0].sets === 3 && bridgeStarted.exercises[1].sets === 2 &&
    bridgeStartedRecord.pivotAdjustment?.type === "bridge" &&
    recoverStarted.exercises[0].sets === 3 && recoverStarted.recoveryAdjustment === true &&
    carryStarted.exercises[0].sets === 3 && carryStarted.unloadCarry === true &&
    oldStartedSession.exercises[0].sets === 5 && oldStartedSession.bridge !== true &&
    oldFinishedSession.exercises[0].sets === 5 && oldFinishedSession.unload !== true);
  bridgeVm.programMeta.program = "furnace";
  bridgeVm.cgaProgramName = () => "furnace";
  B.clearTransition();
  B.activateTransition({ type: "recover", program: "furnace", now: Date.now() });
  const oldFurnace = { finished: iso(Date.now() - DAY), workoutStartedAt: Date.now() - DAY, duration: 20, band: "high", cycleVersion: 1 };
  const oldFurnaceSession = bridgeVm.getSession(0, 0, oldFurnace);
  const newFurnace = { cycleVersion: 1 };
  B.captureTransition(newFurnace);
  newFurnace.circuitStartedAt = Date.now();
  B.clearTransition();
  const newFurnaceSession = bridgeVm.getSession(0, 0, newFurnace);
  B.clearTransition();
  bridgeVm.cgaProgramName = originalProgramName;
  check("a finished FURNACE workout from before RECOVER stays at its normal clock and movements; one started in the window keeps LOW",
    oldFurnaceSession.band !== "low" && oldFurnaceSession.exercises[0].sets === 5 &&
    newFurnaceSession.band === "low" && newFurnaceSession.exercises[0].sets === 3 && newFurnaceSession.recoveryAdjustment === true);
  bridgeVm.programMeta.program = "essentials";
  bridgeVm.journalAccount = "member-1:essentials";
  B.clearTransition();
  B.activateTransition({ type: "bridge", program: "conjugate", now: Date.now() });
  const bridgeBeforeSwitch = B.transitionState(Date.now());
  bridgeVm.journalAccount = "member-1:conjugate";
  bridgeVm.programMeta.program = "conjugate";
  const bridgeAfterSwitch = B.transitionState(Date.now());
  const bridgeSession = bridgeVm.getSession(0, 0, {});
  bridgeVm.journalAccount = "member-1";
  const bridgeHome = B.transitionState(Date.now());
  B.clearTransition();
  check("the 7-day bridge uses an account-only key, so it stays active after the real program switch changes journalAccount",
    bridgeBeforeSwitch === null && bridgeAfterSwitch?.program === "conjugate" &&
    bridgeSession.bridge === true && bridgeSession.exercises[0].sets === 3 && bridgeHome?.program === "conjugate" &&
    B.transitionKey("member-1:essentials") === "cga-pivot-transition:member-1" && B.transitionKey("member-1:conjugate") === "cga-pivot-transition:member-1");
  // Audit FAIL 8075280330: a deep link /?pivot=bridge never activates a lighter
  // week. Only the server-confirmed switch proof may activate it, for the
  // active program only.
  bridgeVm.programMeta.program = "cobalt";
  B.clearTransition();
  bridgeVm.location = {search: "?pivot=bridge", pathname: "/", hash: ""};
  bridgeVm.history = {replaced: null, replaceState(_state, _title, url) { this.replaced = url; }};
  bridgeVm.URLSearchParams = URLSearchParams;
  const deepLink = await vm.runInContext(`(async () => {
    cgaPivot.consumeSwitchRedirect();
    const afterDeepLink = cgaPivot.transitionState(Date.now());
    const cleaned = history.replaced;
    const wrongProgram = cgaPivot.activateConfirmedSwitch({ok: true, type: "bridge", program: "rpe"});
    const fake = cgaPivot.activateConfirmedSwitch({ok: false, type: "bridge", program: "cobalt"});
    const afterNoProof = cgaPivot.transitionState(Date.now());
    const confirmed = cgaPivot.activateConfirmedSwitch({ok: true, type: "bridge", program: "cobalt"});
    const afterConfirmed = cgaPivot.transitionState(Date.now());
    cgaPivot.clearTransition();
    return {afterDeepLink, cleaned, wrongProgram, fake, afterNoProof, confirmed, afterConfirmed};
  })()`, bridgeVm);
  check("deep link /?pivot=bridge cleans the URL and changes no training state; only the server-confirmed proof for the active program turns the bridge on",
    deepLink.afterDeepLink === null && deepLink.cleaned === "/" && deepLink.wrongProgram === false && deepLink.fake === false &&
    deepLink.afterNoProof === null && deepLink.confirmed === true && deepLink.afterConfirmed?.type === "bridge" &&
    deepLink.afterConfirmed?.program === "cobalt");
  // Audit P3: a second phone, or cleared app data, restores the confirmed
  // lighter week from the stored server events. Already-started workouts keep
  // their own record and stay unchanged.
  bridgeVm.programMeta.program = "cobalt";
  const eventNow = Date.now();
  const eventUuid = i => "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa" + i;
  const recoverEvent = {id: eventUuid(1), kind: "recover", program: "cobalt", targetProgram: null, bridge: false, unloadCarry: false,
    confirmedAt: iso(eventNow - 2 * DAY)};
  const staleRecoverEvent = {id: eventUuid(2), kind: "recover", program: "cobalt", targetProgram: null, bridge: false, unloadCarry: false,
    confirmedAt: iso(eventNow - 8 * DAY)};
  const switchBridgeEvent = {id: eventUuid(3), kind: "switch", program: "rpe", targetProgram: "cobalt", bridge: true, unloadCarry: false,
    confirmedAt: iso(eventNow - DAY)};
  const switchCarryEvent = {id: eventUuid(4), kind: "switch", program: "rpe", targetProgram: "cobalt", bridge: false, unloadCarry: true,
    confirmedAt: iso(eventNow - DAY)};
  const plainSwitchEvent = {id: eventUuid(5), kind: "switch", program: "rpe", targetProgram: "cobalt", bridge: false, unloadCarry: false,
    confirmedAt: iso(eventNow - DAY)};
  const otherProgramEvent = {id: eventUuid(6), kind: "recover", program: "rpe", targetProgram: null, bridge: false, unloadCarry: false,
    confirmedAt: iso(eventNow - DAY)};
  B.clearTransition();
  const restoredRecover = B.restoreTransitionFromEvents([recoverEvent], eventNow);
  const restoredRecoverState = B.transitionState(eventNow);
  const restoredPreview = bridgeVm.getSession(0, 0, {});
  const startedBeforeRestore = {workoutStartedAt: eventNow - DAY, cycleVersion: 1};
  const startedSession = bridgeVm.getSession(0, 0, startedBeforeRestore);
  B.clearTransition();
  const restoredBridge = B.restoreTransitionFromEvents([switchBridgeEvent], eventNow);
  const restoredBridgeState = B.transitionState(eventNow);
  const restoredBridgePreview = bridgeVm.getSession(0, 0, {});
  B.clearTransition();
  const restoredCarry = B.restoreTransitionFromEvents([switchCarryEvent], eventNow);
  const restoredCarryState = B.transitionState(eventNow);
  B.clearTransition();
  const expiredRestore = B.restoreTransitionFromEvents([staleRecoverEvent], eventNow);
  const plainRestore = B.restoreTransitionFromEvents([plainSwitchEvent], eventNow);
  const otherProgramRestore = B.restoreTransitionFromEvents([otherProgramEvent], eventNow);
  B.clearTransition();
  check("a second phone or cleared app data restores the confirmed RECOVER, bridge and continued lighter week from server events, without changing a started workout",
    restoredRecover?.type === "recover" && restoredRecover.start === Date.parse(recoverEvent.confirmedAt) &&
    restoredRecover.end - restoredRecover.start === 7 * DAY && restoredRecoverState?.program === "cobalt" &&
    restoredPreview.recoveryAdjustment === true && restoredPreview.exercises[0].sets === 3 &&
    startedSession.exercises[0].sets === 5 && startedSession.recoveryAdjustment !== true &&
    restoredBridgeState?.type === "bridge" && restoredBridgePreview.bridge === true && restoredBridgePreview.exercises[0].sets === 3 &&
    restoredCarry?.type === "unload-carry" && restoredCarryState?.type === "unload-carry" &&
    expiredRestore === null && plainRestore === null && otherProgramRestore === null && B.transitionState(eventNow) === null);
}

finish();

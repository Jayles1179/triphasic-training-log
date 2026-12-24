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
const adaptGoal = P.recommend(input({ reason: "goal", minutes: 60, daysPerWeek: 4 }), ctx());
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
    const wanted = input({ reason: "goal", minutes: 60, daysPerWeek: 4, limitations: ["knee"] });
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
check("recent pain check-in holds pain precedence; an old check-in does not",
  (() => {
    const recent = P.recommend(input({ reason: "time" }), ctx({ checkins: [{ date: iso(NOW - 2 * DAY), profile: { barrier: "pain" } }] }));
    const old = P.recommend(input({ reason: "time" }), ctx({ checkins: [{ date: iso(NOW - 30 * DAY), profile: { barrier: "pain" } }] }));
    return recent.kind === "safety" && recent.safety.kind === "pain" && old.kind === "adapt";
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
check("age safeguards are preserved: under-18 hold, 65+ all-level only, 45+ uncleared capped",
  minor.kind === "safety" && minor.safety.kind === "age" && minor.tone === "stop" &&
  senior.kind === "adapt" && senior.safety.kind === "age65" && senior.switchOptions.length === 0 && senior.why.includes("all-level") &&
  over45.kind === "adapt" && over45.safety.kind === "age45" && over45.switchOptions.length === 0 && over45.why.includes("RPE 7"));
check("an active workout is protected from a mid-session switch",
  P.recommend(input({ reason: "program", minutes: 60, daysPerWeek: 4 }), ctx({ workouts: [], activeWorkout: true })).kind === "protect");
const injuryAdapt = P.recommend(input({ reason: "goal", limitations: ["knee"] }), ctx({ workouts: [], profile: { ...strong, limitations: ["knee"] } }));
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
check("a bridge is refused on a due unload week and the unload carry is recorded instead",
  bridgeDueSwitch.kind === "switch" && bridgeDueSwitch.bridge.offered === false &&
  (() => {
    const payload = { ...switchPayload, targetProgram: bridgeDueSwitch.switchOptions[0].id, input: { ...switchPayload.input } };
    const blocked = P.validateConfirm({ ...payload, bridge: true, unloadCarry: false }, bridgeDueCtx, NOW);
    const carried = P.validateConfirm({ ...payload, bridge: false, unloadCarry: false }, bridgeDueCtx, NOW);
    return blocked.error !== undefined && carried.ok && carried.entry.unloadCarry === true && carried.entry.bridge === false;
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
ui.localStorage = { getItem: key => storage.has(key) ? storage.get(key) : null, setItem: (key, value) => storage.set(key, String(value)), removeItem: key => storage.delete(key) };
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
check("client contract: confirmation is explicit and the only program switch is a same-origin form POST with the #260 proof",
  trainerSource.includes('data-pivot-confirm') && trainerSource.includes('form.method = "post"') && trainerSource.includes('form.action = "/programs"') &&
  trainerSource.includes('[["p", selected.id], ["context", switchProof]]') && trainerSource.includes("/programs?p=") &&
  trainerSource.includes('?accountContextHeaders():{})') && !pivotSource.includes("/programs") &&
  !trainerSource.slice(trainerSource.indexOf("function pivotResultHTML"), trainerSource.indexOf("function pivotDoneHTML")).includes("form.submit"));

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

const savedSwitch = await api("POST", switchBody);
const switchData = await savedSwitch.json();
check("worker: a confirmed SWITCH records the eligible target and optional bridge, supersedes the older follow-up, and leaves the account program to the explicit form POST",
  savedSwitch.status === 200 && switchData.events.length === 2 && switchData.events[0].targetProgram === "cobalt" && switchData.events[0].bridge === true &&
  switchData.events[0].id === switchBody.id && switchData.events[1].id === UUID &&
  database.prepare("SELECT program FROM accounts WHERE user_id = ?").get(memberId).program === "rpe");
const confirmProof = await programProof(member, "cobalt");
const confirmHTML = confirmProof.html;
check("worker: GET /programs?p= shows a confirmation page, and only a same-origin POST with the proof sets the program cookie",
  confirmProof.page.status === 200 && confirmHTML.includes('method="post" action="/programs"') && confirmHTML.includes('name="p" value="cobalt"') &&
  /name="context" value="[A-Za-z0-9_-]{43}"/.test(confirmHTML) && !cookieOf(confirmProof.page).includes("triphasic_program=cobalt") &&
  (await send("/programs", { method: "POST", headers: { Cookie: member, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ p: "cobalt", context: confirmProof.proof }) })).status === 403);
const wrongProofPost = await form("/programs", { p: "cobalt", context: "A".repeat(43) }, member);
const switched = await form("/programs", { p: "cobalt", context: confirmProof.proof }, member);
const programCookie = cookieOf(switched);
member = [member, programCookie].join("; ");
check("worker: an explicit same-origin POST form with the served proof confirms the switch; a wrong proof is refused",
  wrongProofPost.status === 409 && switched.status === 303 && programCookie.startsWith("triphasic_program=cobalt.") &&
  database.prepare("SELECT program FROM accounts WHERE user_id = ?").get(memberId).program === "rpe");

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
  console, state: { week: 0, day: 0 }, programMeta: { program: "cobalt" }, getSession: () => ({ id: "0-0", exercises: [{ id: "squat", sets: 5, reps: "5" }, { id: "row", sets: 4, reps: "8" }] }),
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
}

finish();

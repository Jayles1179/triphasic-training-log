// CGA Athletics — PIVOT: Adapt. Align. Advance.
//
// One deterministic, evidence-based pathway for a member whose training has
// hit a roadblock. Shared by the browser and the Worker (scripts/build.mjs)
// so the recommendation shown in CGA Coach is the same one the Worker
// validates before anything is recorded. $0: no AI inference, no network,
// no paid service. Every recommendation is grounded in the member's own
// training evidence and follows one rule order:
//   1. age hold, screening and coach clearance
//   2. pain or illness → stop or rest; no SWITCH, no added work
//   3. an active workout is protected (no switch mid-workout)
//   4. RECOVER when there is a real recovery signal
//   5. ADAPT the current program if that solves the problem
//   6. SWITCH only to individually eligible programs, or keep the current one
//   7. the member confirms; only then is anything written
// Missing data never raises volume, intensity or program level.
// Thresholds are CGA coaching choices (not clinical predictions).
const cgaPivot = (() => {
  const VERSION = "pivot-v1";
  const FOLLOW_UP_DAYS = 14;
  const BRIDGE_DAYS = 7;
  const BRIDGE_LOAD = 0.75;
  const FOLLOW_UP_ANSWERS = { fits: "Fits my life well", too_much: "Too much right now", ready: "Ready for more" };
  const REASONS = {
    time: { category: "life", label: "Time or schedule" },
    travel: { category: "life", label: "Travel or a break in routine" },
    stress: { category: "life", label: "Stress or poor sleep" },
    equipment: { category: "life", label: "Equipment or training space" },
    recovery: { category: "recovery", label: "Energy or recovery" },
    program: { category: "programming", label: "The program no longer fits" },
    goal: { category: "programming", label: "My goal has changed" },
    pain: { category: "life", label: "Pain with a movement" },
    illness: { category: "life", label: "Illness or feeling unwell" },
    none: { category: "programming", label: "Not sure — review my plan" }
  };
  const ILLNESS = {
    none: "No illness", above: "Symptoms above the neck only",
    below: "Fever, chest, stomach or whole-body symptoms", unknown: "Not sure"
  };
  const LIMIT_KEYS = ["none", "lower_back", "knee", "shoulder", "hip", "other", "unknown"];
  // Member goal labels (About You goals) and what each program is built for.
  const GOALS = {
    strength: "Build strength", muscle: "Build muscle", speed: "Speed and agility",
    sport: "Power for sport", conditioning: "Build endurance", fat_loss: "Lose fat",
    everyday: "Move better", health: "Stay healthy", joints: "Train around achy joints"
  };
  const PROGRAM_GOALS = {
    essentials: ["strength", "everyday", "health"], functional: ["everyday", "health", "speed", "sport"],
    rpe: ["strength"], tut: ["muscle", "strength", "joints"], furnace: ["conditioning", "fat_loss"],
    alloy: ["conditioning", "fat_loss", "strength"], athlete: ["sport", "speed"], conjugate: ["strength"],
    ignition: ["speed"], cobalt: ["muscle"], triphasic: ["strength"], megan: ["everyday"]
  };
  const programGoalList = id => PROGRAM_GOALS[id] ?? [];
  const programMatchesGoal = (id, goal) => !goal || programGoalList(id).includes(goal);
  const BAND_CAPS = { high: 8, mid: 7, low: 6 };
  const LAYOFF_DAYS = 14;
  const RECENT_CHECKIN_DAYS = 7;
  const STREAK_DAYS = 56;
  const DAY_MS = 86400000;
  const programName = id => (typeof trainerPrograms !== "undefined" && trainerPrograms[id])
    || (typeof cgaProgramMatch !== "undefined" && cgaProgramMatch.PROGRAMS?.[id]?.name) || id || "your program";
  const toMs = value => {
    if (value instanceof Date) return value.getTime();
    if (typeof value === "number") return value;
    const ms = Date.parse(String(value ?? ""));
    return Number.isFinite(ms) ? ms : Date.now();
  };
  const programsOf = list => Array.isArray(list) ? list.filter(Boolean) : [];
  const oneOf = (value, options) => Object.hasOwn(options, value) ? value : null;

  // ---- Input normalisation -------------------------------------------------
  const EMPTY_INPUT = { reason: "none", goal: "", minutes: 0, daysPerWeek: 0, illness: "none", pain: false, limitations: null };
  function normalizeInput(raw, context = {}) {
    const source = raw && typeof raw === "object" ? raw : {};
    const latest = context.checkins?.[0]?.profile ?? {};
    const reason = oneOf(source.reason, REASONS) ?? oneOf(latest.barrier, REASONS) ?? "none";
    const minutes = Math.max(0, Math.min(240, Number.isFinite(Number(source.minutes)) ? Number(source.minutes) : Number(latest.minutes) || 0));
    const daysPerWeek = Math.max(0, Math.min(7, Number.isInteger(Number(source.daysPerWeek)) ? Number(source.daysPerWeek) : 0));
    const illness = oneOf(source.illness, ILLNESS) ?? "none";
    const goal = oneOf(source.goal, GOALS) ?? "";
    const pain = source.pain === true || reason === "pain" || latest.barrier === "pain" && source.reason == null;
    const limitations = Array.isArray(source.limitations) ? source.limitations.filter(value => LIMIT_KEYS.includes(value)) : null;
    return { ...EMPTY_INPUT, ...source, reason, goal, minutes, daysPerWeek, illness, pain, limitations };
  }

  // ---- Pre-fill: the member confirms or edits quickly ----------------------
  function prefill(context = {}) {
    const profile = context.profile ?? {};
    const latest = context.checkins?.[0]?.profile ?? {};
    const programs = context.workouts ?? [];
    const recent = programs.filter(w => w.kind === "workout" && w.program === context.program && w.minutes > 0).slice(0, 6);
    const typical = recent.length ? Math.round(recent.reduce((sum, w) => sum + Number(w.minutes || 0), 0) / recent.length) : 0;
    const barrierMap = { none: "none", time: "time", recovery: "recovery", equipment: "equipment", movement: "equipment", pain: "pain" };
    const reason = barrierMap[latest.barrier] ?? "none";
    const minutes = Number(profile.minutes) || Number(latest.minutes) || typical || 0;
    const daysPerWeek = Number(profile.daysPerWeek) || 0;
    const goal = (Array.isArray(profile.goals) ? profile.goals : []).find(value => Object.hasOwn(GOALS, value)) ?? "";
    return {
      values: { reason, goal, minutes, daysPerWeek, illness: "none", pain: reason === "pain", limitations: Array.isArray(profile.limitations) ? profile.limitations : null },
      sources: {
        reason: latest.barrier ? "From your last check-in" : "Choose one",
        minutes: profile.minutes ? "From About you" : latest.minutes ? "From your last check-in" : typical ? "From your recent sessions" : "Choose one",
        daysPerWeek: profile.daysPerWeek ? "From About you" : "Choose one"
      },
      profileKnown: !!(profile && (profile.experience || profile.goals || profile.equipment))
    };
  }

  // ---- Safety precedence (age, screening, pain, illness) -------------------
  function safetyCheck(input, context = {}) {
    const screening = context.screening ?? null;
    const age = context.age ?? (Number.isInteger(context.profile?.birthYear) ? new Date().getFullYear() - context.profile.birthYear
      : (Number.isInteger(screening?.birthYear) ? new Date().getFullYear() - screening.birthYear : null));
    const underage = context.underage === true || context.profile?.underage === true || (age != null && age < 18)
      || screening?.underage === true;
    if (underage) {
      return { blocked: true, hold: true, kind: "age", tone: "stop", title: "Account on hold — adults only",
        action: "CGA Athletics programs are for adults 18 and over. No PIVOT change can run for this account.",
        why: "The age gate takes precedence over every recommendation.", steps: ["Talk to Jason about the account."], restricted: true };
    }
    // Saved check-ins use the same safety hold as trainerSwitchHeld: a pain
    // or illness check-in holds until a new check-in clears it (no 7-day drop).
    const latest = context.checkins?.[0];
    const checkinProfile = latest?.profile ?? {};
    const checkinIllness = checkinProfile.barrier === "illness"
      ? (["above", "below", "unknown"].includes(checkinProfile.illness) ? checkinProfile.illness : "unknown")
      : (["above", "below", "unknown"].includes(checkinProfile.illness) ? checkinProfile.illness : null);
    const checkinPain = checkinProfile.barrier === "pain";
    const pain = input?.pain === true || input?.reason === "pain" || checkinPain;
    if (pain) {
      return { blocked: true, hold: true, kind: "pain", tone: "stop", title: "Pause the painful work",
        action: "Stop the movement that causes pain. Do not switch programs or add work to train through it.",
        why: "Pain takes precedence over every recommendation. Swapping an exercise can carry the same irritation into another movement.",
        steps: ["Pause the painful work.", "Ask your coach or a qualified clinician what to resume if pain persists or worsens.", "Reassess before returning to that movement."],
        restricted: true, noSwitch: true, noAddedWork: true };
    }
    // Selecting Illness with no valid answer (none, missing or unknown) is
    // held as unknown whatever the other answers say. Unknown illness holds.
    // A saved illness check-in holds with the same rule as trainerSwitchHeld.
    const rawIllness = input?.illness;
    const inputIllness = ["above", "below", "unknown"].includes(rawIllness) ? rawIllness
      : (input?.reason === "illness" ? "unknown" : null);
    const illnessList = [inputIllness, checkinIllness].filter(Boolean);
    const illness = illnessList.includes("below") ? "below"
      : illnessList.includes("unknown") ? "unknown"
      : illnessList.includes("above") ? "above" : null;
    if (illness === "below" || illness === "unknown") {
      return { blocked: true, hold: true, kind: "illness", tone: "stop", title: "Rest while you are unwell",
        action: "Rest today and do not train through fever, chest, stomach or whole-body symptoms.",
        why: "Illness takes precedence over every recommendation. This is the same neck-check rule your daily readiness check uses.",
        steps: ["Rest and recover.", "Return when you feel well and complete the readiness check first.", "Do not add work or change programs while unwell."],
        restricted: true, noSwitch: true, noAddedWork: true };
    }
    if (illness === "above") {
      return { blocked: false, hold: false, kind: "illness_above", tone: "recovery", title: "Easy only — symptoms above the neck",
        action: "Symptoms above the neck allow an easier, lighter session only. Keep effort low.",
        why: "The existing neck-check rule keeps a head cold at the LOW level. Do not push through symptoms.",
        steps: ["Use the LOW readiness level or the easier option.", "Stop if symptoms move below the neck.", "No added work while unwell."],
        restricted: true, noSwitch: true, noAddedWork: true };
    }
    const coachCleared = !!screening?.coachCleared;
    const status = screening?.status ?? null;
    const restricted = !!screening && !coachCleared && status !== "cleared";
    if (restricted) {
      return { blocked: false, hold: false, kind: "screening", tone: "plan", title: "Screening clearance pending",
        action: "Your existing screening caps stay in force (bodyweight only, effort at or under RPE 5). PIVOT will only keep or adapt your current program, not move you to a higher-demand program.",
        why: "The existing screening rule keeps effort and load capped until your coach clears you.",
        steps: ["Keep the screening caps on today’s session.", "Complete your screening or ask your coach about clearance.", "Re-run PIVOT after clearance for program options."],
        restricted: true, noSwitch: true };
    }
    if (age != null && age >= 65) {
      return { blocked: false, hold: false, kind: "age65", tone: "plan", title: "All-level program only",
        action: "For ages 65 and over, CGA Coach only offers all-level programs with their listed alternatives. Your screening caps stay in force.",
        why: "CGA’s coaching rule keeps members 65 and over on all-level programs and keeps the existing screening caps. CGA Coach still shows every suitable all-level program the shared matcher finds; age alone does not remove those choices.",
        steps: ["Review the eligible all-level programs the shared matcher finds.", "Keep the existing effort caps and alternatives.", "Stop any movement that causes pain."],
        restricted: true, noSwitch: false };
    }
    const over45 = context.over45 === true || screening?.over45 === true || (age != null && age >= 45);
    if (over45 && !coachCleared) {
      return { blocked: false, hold: false, kind: "age45", tone: "plan",
        title: "Effort capped at RPE 7",
        action: "Members 45 and over train under an RPE 7 ceiling until coach clearance. CGA Coach only offers programs the shared eligibility check allows.",
        why: "The existing 45+ screening rule caps effort at RPE 7 and locks higher-demand programs until your coach clears it. Age alone does not remove suitable all-level choices the shared matcher finds.",
        steps: ["Keep today’s work at or under the prescribed effort ceiling.", "Review the eligible programs the shared matcher allows below.", "Ask your coach about clearance to lift the cap."],
        restricted: true, noSwitch: false };
    }
    return { blocked: false, hold: false, kind: null, tone: "plan", title: "", action: "", why: "", steps: [], restricted: false, noSwitch: false };
  }

  // ---- Evidence from the member's own training log -------------------------
  function signals(context = {}, input = {}) {
    const workouts = programsOf(context.workouts).filter(w => w.kind !== "conditioning" || w.program);
    const allWorkouts = workouts.filter(w => w.kind === "workout" || !w.kind);
    const sorted = [...allWorkouts].sort((a, b) => String(b.date ?? "").localeCompare(String(a.date ?? "")));
    const recent = sorted.filter(w => !context.program || w.program === context.program).slice(0, 6);
    const window = (recent.length ? recent : sorted).slice(0, 3);
    const nowMs = toMs(context.now);
    const lastDate = sorted[0]?.date ?? null;
    const daysSince = lastDate ? Math.max(0, Math.floor((nowMs - toMs(lastDate)) / DAY_MS)) : null;
    const timed = recent.filter(w => Number(w.minutes) > 0);
    const typical = timed.length ? Math.round(timed.reduce((sum, w) => sum + Number(w.minutes || 0), 0) / timed.length) : 0;
    // Effort is compared with the prescribed cap (audit D5), not raw effort >= 8.
    const overrun = window.filter(w => {
      const cap = Number.isFinite(Number(w.cap)) ? Number(w.cap) : BAND_CAPS[w.band];
      if (!Number.isFinite(cap)) return false;
      const efforts = [];
      if (Number(w.effort) >= 1) efforts.push(Number(w.effort));
      for (const exercise of w.exercises ?? []) for (const set of exercise.sets ?? []) {
        if (Number(set.rpe) >= 1) efforts.push(Number(set.rpe));
      }
      if (!efforts.length) return false;
      const avg = efforts.reduce((sum, value) => sum + value, 0) / efforts.length;
      return avg >= cap + 1.5 || Math.max(...efforts) >= cap + 2;
    }).length;
    const lowReadiness = window.filter(w => w.band === "low").length;
    let progression = {};
    for (const workout of sorted) {
      for (const exercise of workout.exercises ?? []) {
        const loaded = (exercise.sets ?? []).filter(set => Number(set.load) > 0)
          .map(set => ({ load: Number(set.load), rpe: Number(set.rpe) || null, value: set.value }));
        if (!loaded.length) continue;
        const best = loaded.reduce((a, b) => b.load > a.load ? b : a);
        const key = String(exercise.id || "exercise").split(":").slice(-1)[0].replaceAll("-", " ");
        if (!progression[key]) progression[key] = { exercise: key, lastLoad: best.load, rpe: best.rpe };
        else if (best.load > progression[key].lastLoad) progression[key].previous = progression[key].lastLoad, progression[key].lastLoad = best.load;
      }
    }
    const top = Object.values(progression)[0] ?? null;
    const layoff = daysSince != null && daysSince > LAYOFF_DAYS;
    return { recent, sorted, window, count: window.length, overrun, lowReadiness, typical, lastDate, daysSince, layoff, progression: top,
      recoverySignal: overrun >= 2 || lowReadiness >= 2 || layoff };
  }

  function evidenceLines(context, sig, input) {
    const lines = [];
    const name = programName(context.program);
    if (sig.recent.length) lines.push(`You have finished ${sig.recent.length} session${sig.recent.length === 1 ? "" : "s"} in ${name}.`);
    if (sig.lastDate) lines.push(sig.daysSince === 0 ? `Your last finished session was today (${String(sig.lastDate).slice(0, 10)}).`
      : `Your last finished session was ${sig.daysSince} day${sig.daysSince === 1 ? "" : "s"} ago (${String(sig.lastDate).slice(0, 10)}).`);
    if (sig.typical && Number(input?.minutes) > 0) lines.push(`Your recent timed sessions averaged ${sig.typical} min; you have ${input.minutes} min available.`);
    if (sig.overrun) lines.push(`${sig.overrun} of your last ${sig.count} session${sig.count === 1 ? "" : "s"} went above the prescribed effort cap (CGA coaching guide: about 1.5 points over).`);
    if (sig.lowReadiness) lines.push(`${sig.lowReadiness} of your last ${sig.count} session${sig.count === 1 ? "" : "s"} used the LOW readiness level.`);
    if (sig.progression?.lastLoad) lines.push(`Your last logged ${sig.progression.exercise} set was ${sig.progression.lastLoad} lb${sig.progression.rpe ? ` at RPE ${sig.progression.rpe}` : ""}.`);
    if (!lines.length) lines.push(`There are no finished ${name} sessions in your recent log yet, so CGA Coach uses conservative limits. Your existing screening caps and effort ceilings still apply.`);
    return lines;
  }

  // ---- Unload clock across programs (audit D2) ------------------------------
  function loadingStreak(context = {}) {
    const seen = new Set();
    let streak = 0;
    const nowMs = toMs(context.now);
    const sorted = programsOf(context.workouts).filter(w => (w.kind ?? "workout") === "workout")
      .sort((a, b) => String(a.date ?? "").localeCompare(String(b.date ?? "")));
    for (const workout of sorted) {
      const week = Number(String(workout.key || "").split("-")[0]);
      if (!Number.isFinite(week)) continue;
      // A streak from long ago is history, not a current unload clock.
      if (workout.date != null) {
        const when = Date.parse(String(workout.date));
        if (Number.isFinite(when) && nowMs - when > STREAK_DAYS * DAY_MS) continue;
      }
      const tag = `${workout.program}:${week}`;
      if (seen.has(tag)) continue;
      seen.add(tag);
      if (week % 8 === 3 || week % 8 === 7) { streak = 0; continue; }
      streak++;
    }
    return Math.min(streak, 8);
  }
  function unloadStatus(context = {}) {
    const streak = loadingStreak(context);
    const week = Number(context.position?.week);
    const inUnloadWeek = Number.isFinite(week) && (week % 8 === 3 || week % 8 === 7);
    const upcomingUnload = Number.isFinite(week) && (week % 8 === 2 || week % 8 === 6);
    const due = streak >= 3 || upcomingUnload || inUnloadWeek;
    return { streak, inUnloadWeek, upcomingUnload, due,
      note: due ? `You have ${streak} loading week${streak === 1 ? "" : "s"} across programs without a lighter week. The next week continues as your planned unload instead of stacking a bridge.` : "" };
  }

  // ---- Member eligibility context -------------------------------------------
  function memberMatchContext(context = {}, input = {}) {
    const profile = context.profile ?? {};
    const screening = context.screening ?? null;
    const year = new Date(context.now ?? Date.now()).getFullYear();
    const age = context.age ?? (Number.isInteger(profile.birthYear) ? year - profile.birthYear
      : (Number.isInteger(screening?.birthYear) ? year - screening.birthYear : null));
    return {
      age, over45: screening?.over45 ?? (age != null && age >= 45),
      screening: screening ? { status: screening.status ?? "unscreened", coachCleared: !!screening.coachCleared, over45: screening.over45 ?? (age != null && age >= 45) } : null,
      experience: profile.experience ?? null,
      equipment: profile.equipment ?? null,
      goals: input?.goal && Object.hasOwn(GOALS, input.goal) ? [input.goal] : (Array.isArray(profile.goals) ? profile.goals : null),
      daysPerWeek: Number(input?.daysPerWeek) || Number(profile.daysPerWeek) || null,
      minutes: Number(input?.minutes) || Number(profile.minutes) || null,
      limitations: input?.limitations ?? profile.limitations ?? null
    };
  }
  function validateProgram(id, context = {}, input = {}) {
    const allowed = typeof cgaProgramMatch !== "undefined" && cgaProgramMatch.PROGRAMS && Object.hasOwn(cgaProgramMatch.PROGRAMS, id);
    if (!allowed) return { ok: false, entitled: false, reasons: ["Not an available CGA program."] };
    const eligibility = cgaProgramMatch.eligibility(id, memberMatchContext(context, input));
    const entitled = !Array.isArray(context.entitlements) || context.entitlements.includes(id);
    const reasons = [...eligibility.reasons];
    if (!entitled) reasons.push("This program is not switched on for your account yet.");
    return { ok: eligibility.ok && entitled, eligible: eligibility.ok, entitled, reasons };
  }
  function switchResult(input, context = {}) {
    if (typeof cgaProgramMatch === "undefined" || !cgaProgramMatch.recommendFromContext) return { options: [], rejections: [] };
    const ctx = memberMatchContext(context, input);
    const result = cgaProgramMatch.recommendFromContext(ctx, ctx);
    if (!result?.ok) return { options: [], rejections: result?.error ? [result.error] : [] };
    const ids = [...new Set([result.program, ...(result.alternatives ?? [])])].filter(id => id && id !== context.program);
    const options = [];
    const rejections = [];
    for (const id of ids) {
      const checked = validateProgram(id, context, input);
      if (!checked.ok) {
        for (const reason of checked.reasons) rejections.push(`${programName(id)}: ${reason}`);
        continue;
      }
      options.push({ id, name: programName(id), summary: cgaProgramMatch.PROGRAMS?.[id]?.summary ?? "",
        why: id === result.program ? (result.reasons?.[0] ?? cgaProgramMatch.PROGRAMS[id].summary)
          : `${cgaProgramMatch.PROGRAMS[id].summary} It also fits your goal, equipment and schedule.`,
        eligible: true });
      if (options.length >= 3) break;
    }
    return { options, rejections };
  }
  function switchOptions(input, context = {}) { return switchResult(input, context).options; }

  // ---- Optional 7-day BRIDGE (never mandatory, never stacked) --------------
  function bridgePlan({ from, to, context = {}, input = {}, reason = "none" } = {}) {
    const profile = context.profile ?? {};
    const sig = signals(context, input);
    const unload = unloadStatus({ ...context, position: context.position });
    const experience = profile.experience ?? "new";
    const advanced = experience === "advanced" || experience === "intermediate";
    const recoveryStatus = input?.recoveryStatus ?? (sig.recoverySignal ? "low" : "ok");
    const demandUp = (() => {
      if (typeof cgaProgramMatch === "undefined") return false;
      const a = cgaProgramMatch.PROGRAM_RULES?.[from], b = cgaProgramMatch.PROGRAM_RULES?.[to];
      if (!a || !b) return false;
      return b.rank > a.rank || b.equip > a.equip || b.days > a.days || b.minutes > a.minutes;
    })();
    const reasonNeedsBridge = ["recovery", "illness", "stress", "travel"].includes(reason);
    const offered = !unload.due;
    const recommended = offered && (reasonNeedsBridge || recoveryStatus === "low" || sig.recoverySignal || sig.layoff || demandUp);
    const adjustments = [
      `Reuse the existing unload rules for 7 days: about ${Math.round(BRIDGE_LOAD * 100)}% of your last working load, half the sets (at least one), and the easier listed version of heavy barbell lifts.`,
      `Keep your usual training days in ${programName(to)}; lower effort first and stop any movement that causes pain.`
    ];
    if (["recovery", "illness", "stress"].includes(reason) || recoveryStatus === "low") {
      adjustments.push("Start with the easier version and half sets for all 7 days. Return to full sets only when your readiness is not LOW.");
    } else if (["travel", "time"].includes(reason)) {
      adjustments.push("Use two shorter sessions (warm-up plus main lift) at the reduced load. This keeps the load while cutting sets — maintenance, not progress.");
    } else if (advanced) {
      adjustments.push(`Keep the main lift pattern of ${programName(from)} at the reduced load; skip optional work first.`);
    } else {
      adjustments.push("Start with one or two sets per exercise and practice the movements. Add sets only after the 7 days.");
    }
    if (demandUp) adjustments.push(`${programName(to)} asks more of you than ${programName(from)}. The bridge lets you arrive at the new program fresher.`);
    if (sig.layoff) adjustments.push(`You have been away about ${sig.daysSince} days. Your saved place is kept; the bridge is a reduced re-entry, not a restart.`);
    return {
      offered, optional: true, mandatory: false, recommended, days: BRIDGE_DAYS,
      title: offered ? "Optional 7-day bridge" : "Optional continued lighter week", from, to,
      why: offered
        ? (recommended ? "Your recent recovery, a layoff, the reason for changing or the higher demand of the new program makes an easier first week useful. It is still your choice."
          : "You can start your new program now. A lighter first week is available if you prefer it.")
        : `${unload.note} You can continue the lighter week or start ${programName(to)} at full sets; it is your choice.`,
      adjustments, blockedByUnload: !unload.due ? false : true, unload,
      unloadChoice: unload.due ? { optional: true, title: "Continue the lighter week (optional)",
        why: unload.note, startNow: `You can start ${programName(to)} at full sets instead — the continued lighter week is your choice.` } : null,
      startNow: `You can start ${programName(to)} now instead — the bridge is a choice, not a requirement.`,
      startNowSafe: !["pain"].includes(reason) && input?.illness !== "below"
    };
  }

  // ---- Main deterministic recommendation ------------------------------------
  function recommend(rawInput = {}, context = {}) {
    const input = normalizeInput(rawInput, context);
    const sig = signals(context, input);
    const evidence = evidenceLines(context, sig, input);
    const safety = safetyCheck(input, context);
    const program = context.program || null;
    const base = { version: VERSION, reason: input.reason, roadblock: REASONS[input.reason]?.category ?? "programming",
      program, evidence, safety, switchApplied: false,
      protections: { historyPreserved: true, prsPreserved: true, positionPreserved: true, autoSwitch: false },
      followUp: { days: FOLLOW_UP_DAYS, label: "Coach follow-up" }, bridge: { offered: false, optional: true, mandatory: false } };
    // 1–2. Safety precedence: age, screening, pain, illness.
    if (safety.blocked) {
      return { ...base, kind: "safety", tone: safety.tone, title: safety.title, action: safety.action, why: safety.why,
        steps: safety.steps, requiresConfirmation: false, switchOptions: [], bridge: { offered: false, optional: true, mandatory: false },
        protections: { ...base.protections, protectsActiveWorkout: true } };
    }
    // Screening restrictions block switching/added work but keep the current program.
    const canSwitchBySafety = !safety.noSwitch;
    const recoverySignal = input.reason === "recovery" || input.reason === "stress" || safety.kind === "illness_above"
      || sig.overrun >= 2 || sig.lowReadiness >= 2;
    // 4. RECOVER: real recovery signal, or accumulated fatigue. Uses existing LOW band / unload transform (audit D4).
    if (recoverySignal) {
      let plan = null;
      try {
        if (typeof trainerPlan === "function") plan = trainerPlan({ fit: "tight", barrier: "recovery", focus: "none",
          goal: "maintain", minutes: input.minutes || 0, exerciseKey: "", exercise: "" }, program, context.workouts ?? []);
      } catch { /* evidence still works without trainerPlan */ }
      const reasons = [];
      if (sig.overrun >= 2) reasons.push(`${sig.overrun} of your last ${sig.count} sessions went above the prescribed effort cap.`);
      if (sig.lowReadiness >= 2) reasons.push(`${sig.lowReadiness} of your last ${sig.count} sessions used the LOW readiness level.`);
      if (input.reason === "recovery" || input.reason === "stress") reasons.push(input.reason === "stress" ? "You told us stress or sleep is affecting training." : "You told us energy or recovery is low.");
      if (safety.kind === "illness_above") reasons.push("Symptoms above the neck allow an easier session only.");
      return { ...base, kind: "recover", tone: safety.tone === "stop" ? "stop" : "recovery",
        title: "RECOVER — reduce training stress first",
        action: plan?.action ?? "Use the existing easier option or the unload rules for your next sessions.",
        why: (reasons.join(" ") + " Reducing training stress first protects the work you have already done. The CGA coaching guide treats two recent sessions above the prescribed cap, or repeated LOW readiness, as a recovery signal — this is a coaching choice, not a medical prediction.").trim(),
        steps: [
          "Use the LOW readiness level or the easier option today; do not add sets or load.",
          plan?.steps?.[1] ?? "Follow the prescribed effort cap; do not compensate by increasing load.",
          "Switch programs only after recovery is steady. Your current program, history and position stay saved."
        ],
        requiresConfirmation: true, switchOptions: [], adapt: { kind: "recover", effective: "reduced stress", changes: ["Half sets and easier versions (existing unload transform)", "About 75% of the last working load where a load applies", "Keep usual training days; lower effort first"], keepsPosition: true },
        bridge: { offered: false, optional: true, mandatory: false } };
    }
    // 3. Active workout is protected: no program switch mid-workout (audit D6).
    const wantsSwitch = input.reason === "program" || input.reason === "goal";
    if ((context.activeWorkout || context.deviceDirty) && wantsSwitch) {
      const dirtyOnly = !context.activeWorkout && context.deviceDirty;
      return { ...base, kind: "protect", tone: "plan",
        title: dirtyOnly ? "Save your edits before switching" : "Protect your active workout",
        action: dirtyOnly ? "Save or sync your unsynced edits before changing programs. Your saved edits have not been changed."
          : "Finish or end your current workout before changing programs. Your sets, weights and timer stay exactly as they are.",
        why: dirtyOnly ? "Unsynced edits, a saved conflict or pending resets are on this device. PIVOT does not switch programs until they are saved or synced."
          : "An active workout keeps running while you look at CGA Coach. PIVOT does not switch programs mid-workout.",
        steps: dirtyOnly ? ["Return to your workout and save or sync your edits.", "Reopen PIVOT when your edits are saved."]
          : ["Return to your workout and finish or end it.", "Reopen PIVOT when the workout is closed."],
        requiresConfirmation: false, switchOptions: [], switchAllowed: false };
    }
    // "My goal has changed" must capture the new goal and compare it with the
    // current program's purpose before deciding ADAPT or SWITCH.
    const chosenGoal = input.goal && oneOf(input.goal, GOALS) ? input.goal : "";
    if (input.reason === "goal" && !chosenGoal) {
      return { ...base, kind: "adapt", tone: "plan", title: "Choose your new goal",
        action: "Choose your new goal so CGA Coach can compare it with your current program.",
        why: "A goal change needs your new goal first. CGA Coach will then keep your current program if it serves that goal, or offer programs that do.",
        steps: ["Go back and choose your new goal.", "Review the programs that fit your new goal."],
        requiresConfirmation: false, switchOptions: [], bridge: { offered: false, optional: true, mandatory: false },
        adapt: { kind: "keep", effective: "normal", changes: ["Choose your new goal"], keepsPosition: true } };
    }
    const goalMatchesCurrent = input.reason !== "goal" || programMatchesGoal(program, chosenGoal);
    // 5. ADAPT the current program if it solves the problem; prefer adjustment over a program change.
    const currentCheck = program ? validateProgram(program, { ...context, entitlements: context.currentEntitled === false ? [] : undefined }, input) : { ok: false, reasons: [] };
    // For the current program, only the eligibility check matters (it is already entitled).
    const eligibleCtx = typeof cgaProgramMatch !== "undefined" ? cgaProgramMatch.eligibility(program, memberMatchContext(context, input)) : { ok: true, reasons: [] };
    const adaptReason = ["time", "travel", "equipment", "goal", "none"].includes(input.reason);
    const adaptAlways = ["time", "travel", "equipment"].includes(input.reason);
    if (adaptReason && (eligibleCtx.ok || adaptAlways) && goalMatchesCurrent) {
      const steps = [];
      if (input.reason === "time") {
        steps.push("Keep your current program and use the shorter option your program allows, or cut sets while keeping the load.");
        steps.push("Keep the warm-up and prescribed rests. Defer optional work first.");
        if (sig.layoff) steps.push(`You have been away ${sig.daysSince} days. Keep your saved place; use the existing LOW level or unload transform for your first 1–2 sessions.`);
        return { ...base, kind: "adapt", tone: "plan", title: "ADAPT — keep your program, fit your time",
          action: "Keep your current program and shorten the session instead of changing programs.",
          why: "Your Program is still a fit. For limited time, cutting sets or days while keeping the load maintains strength (CGA coaching guide; Spiering 2021) — it is maintenance, not progress. An adjustment comes before a program change.",
          steps,
          requiresConfirmation: true, switchOptions: [],
          adapt: { kind: "time", effective: "maintenance", changes: ["Reduce sets first, keep the load", "Defer optional work", "Move the session to a day with more time if needed"], keepsPosition: true },
          bridge: { offered: false, optional: true, mandatory: false } };
      }
      if (input.reason === "travel") {
        steps.push("Keep your current program with two shorter maintenance sessions while you travel.");
        steps.push("Use bodyweight or listed alternatives for missing equipment. Keep sets low and load moderate.");
        if (sig.layoff) steps.push(`After ${sig.daysSince} days away, use the LOW level or unload transform for your first sessions. Your saved place stays.`);
        return { ...base, kind: "adapt", tone: "plan", title: "ADAPT — keep your program while you travel",
          action: "Keep your current program and use shorter maintenance sessions until your routine returns.",
          why: "Travel changes your schedule, not your goal. A short maintenance plan keeps the habit and the load without starting over. A break does not erase your progress (Halonen 2024).",
          steps, requiresConfirmation: true, switchOptions: [],
          adapt: { kind: "travel", effective: "maintenance", changes: ["Two short sessions", "Listed equipment alternatives", "Keep the saved position"], keepsPosition: true },
          bridge: { offered: false, optional: true, mandatory: false } };
      }
      if (input.reason === "equipment") {
        steps.push("Use the listed swap alternatives for the exercises you cannot load.");
        steps.push("Keep the same movement pattern and stay within the effort cap.");
        return { ...base, kind: "adapt", tone: "plan", title: "ADAPT — swap exercises, keep your program",
          action: "Keep your current program and use the listed alternatives for the exercises you cannot do.",
          why: "Your current program still fits your goal, experience and schedule. Every exercise has a listed alternative, so an adjustment fits better than a program change.",
          steps, requiresConfirmation: true, switchOptions: [],
          adapt: { kind: "equipment", effective: "normal", changes: ["Use listed swap alternatives", "Stay within the effort cap"], keepsPosition: true },
          bridge: { offered: false, optional: true, mandatory: false } };
      }
      if (sig.layoff && (input.reason === "none" || input.reason === "goal")) {
        steps.push(`Keep your saved place in ${programName(program)}. Use the existing LOW level or unload transform for your first 1–2 sessions.`);
        steps.push("Return to full sets only when readiness is not LOW and reps stay pain-free.");
      }
      // "goal" that the current program still satisfies, or an unsure review → keep and adapt.
      return { ...base, kind: "adapt", tone: "plan", title: "ADAPT — keep your program and refocus",
        action: sig.layoff ? `Keep ${programName(program)} and re-enter with the easier option for your first sessions.` : `Keep ${programName(program)} and refocus your next block.`,
        why: sig.layoff
          ? "Your saved position is kept. After a break, untrained adults regain losses quickly and finish level with continuous training (Halonen 2024); a reduced re-entry is safer than switching programs."
          : input.reason === "goal"
            ? `Your new goal is ${GOALS[chosenGoal]}. ${programName(program)} is built for that goal, so the existing plan stays your main pathway. An adjustment comes before a program change.`
            : "Your current program still matches your goal, equipment and schedule, so the existing plan stays your main pathway. An adjustment comes before a program change.",
        steps: steps.length ? steps : ["Follow the current program’s priority work and its effort cap.", "Record reps, effort and any changes so the next recommendation has a reliable baseline."],
        requiresConfirmation: true, switchOptions: [],
        adapt: { kind: "refocus", effective: sig.layoff ? "reduced re-entry" : "normal", changes: sig.layoff ? ["Use LOW level or unload transform for 1–2 sessions"] : ["Keep the current plan and its priority work"], keepsPosition: true },
        bridge: { offered: false, optional: true, mandatory: false } };
    }
    // 6. SWITCH: only individually eligible programs; explicit confirmation required.
    // Any unfinished session protects the member from a program switch for
    // every SWITCH reason; RECOVER and ADAPT stay available above.
    if (context.activeWorkout || context.deviceDirty) {
      const dirtyOnly = !context.activeWorkout && context.deviceDirty;
      return { ...base, kind: "protect", tone: "plan",
        title: dirtyOnly ? "Save your edits before switching" : "Protect your active workout",
        action: dirtyOnly ? "Save or sync your unsynced edits before changing programs. Your saved edits have not been changed."
          : "Finish or end your current workout before changing programs. Your sets, weights and timer stay exactly as they are.",
        why: dirtyOnly ? "Unsynced edits, a saved conflict or pending resets are on this device. PIVOT does not switch programs until they are saved or synced."
          : "An unfinished workout keeps running while you look at CGA Coach. PIVOT does not switch programs mid-workout; a recovery or bridge change starts at your next unstarted session.",
        steps: dirtyOnly ? ["Return to your workout and save or sync your edits.", "Reopen PIVOT when your edits are saved."]
          : ["Return to your workout and finish or end it.", "Reopen PIVOT when the workout is closed."],
        requiresConfirmation: false, switchOptions: [], switchAllowed: false };
    }
    const switchDecision = canSwitchBySafety ? switchResult(input, context) : { options: [], rejections: [] };
    const options = switchDecision.options;
    if (options.length) {
      const top = options[0];
      const bridge = bridgePlan({ from: program, to: top.id, context, input, reason: input.reason });
      const whyBits = [];
      if (input.reason === "program") whyBits.push("You told us the current program no longer fits.");
      if (input.reason === "goal") whyBits.push(`Your new goal is ${GOALS[chosenGoal]}. ${programName(program)} is built for ${programGoalList(program).map(id => GOALS[id] ?? id).join(" or ") || "a different goal"}, so CGA Coach checked the program library against your new goal, experience, equipment and availability.`);
      if (safety.restricted && safety.action) whyBits.push(safety.action);
      if (switchDecision.rejections.length) whyBits.push(`Not offered: ${switchDecision.rejections.slice(0, 2).join(" ")}`);
      if (!eligibleCtx.ok) whyBits.push(`Your current program does not meet your current limits: ${eligibleCtx.reasons.join(" ")}`);
      whyBits.push(`Each option below is checked against your eligibility, equipment, experience, time and entitlement. Nothing switches until you confirm, and your history and position in ${programName(program)} stay saved.`);
      return { ...base, kind: "switch", tone: "plan", title: "SWITCH — programs that fit you now",
        action: "Choose one of the eligible programs below, then confirm. You can also keep your current program.",
        why: whyBits.join(" "), steps: [
          "Review the eligible programs below.",
          "Choose one and confirm. Nothing changes until you confirm.",
          "Your history, records and saved position in the current program stay saved."
        ],
        requiresConfirmation: true, switchApplied: false, switchOptions: options, bridge,
        adapt: null };
    }
    // No eligible switch (screening restriction, missing entitlement, or no fit): keep and adapt.
    return { ...base, kind: "adapt", tone: "plan", title: "ADAPT — keep your current program for now",
      action: canSwitchBySafety ? "Keep your current program. No other program fits your current limits yet." : "Keep your current program while screening clearance is pending.",
      why: (safety.restricted ? safety.action + " " : "") + (switchDecision.rejections.length ? `Not offered: ${switchDecision.rejections.slice(0, 2).join(" ")} ` : "") +
        "No eligible program is available to switch to right now, so PIVOT keeps what you already hold and protects your history and position.",
      steps: ["Keep the existing screening caps and effort ceilings.", "Use the listed alternatives and the easier option when needed.", "Ask your coach about other programs when you are ready."],
      requiresConfirmation: true, switchOptions: [],
      adapt: { kind: "keep", effective: "normal", changes: ["Keep the current program"], keepsPosition: true },
      bridge: { offered: false, optional: true, mandatory: false } };
  }

  // ---- Triage (programming / recovery / life circumstances) ----------------
  function triage(rawInput = {}, context = {}) {
    const input = normalizeInput(rawInput, context);
    const safety = safetyCheck(input, context);
    const sig = signals(context, input);
    const category = REASONS[input.reason]?.category ?? "programming";
    let roadblock = category;
    if (safety.kind === "illness" || safety.kind === "illness_above" || input.reason === "illness") roadblock = "life";
    return {
      roadblock, reason: input.reason, label: REASONS[input.reason]?.label ?? "Review my plan",
      safety: { blocked: safety.blocked, kind: safety.kind, title: safety.title },
      recoverySignal: sig.recoverySignal,
      explanation: safety.blocked ? safety.why
        : roadblock === "recovery" ? "Your recent training points to recovery. PIVOT will reduce training stress first."
        : roadblock === "life" ? "Your circumstance is the roadblock. PIVOT will adapt your current program first, and only offer a switch if it is appropriate."
        : "Your program is the roadblock. PIVOT checked adaptation first; if a change is truly needed, it will offer only eligible programs and wait for your confirmation.",
      prefill: prefill(context)
    };
  }

  // ---- Coach follow-up (PULSE follow-up, named Coach follow-up in UI) ------
  function followUpState(events = [], now = Date.now()) {
    const nowMs = toMs(now);
    const list = programsOf(events).filter(event => event && (event.confirmedAt || event.confirmed_at))
      .sort((a, b) => String(b.confirmedAt || b.confirmed_at).localeCompare(String(a.confirmedAt || a.confirmed_at)));
    const latest = list[0] ?? null;
    if (!latest) return { show: false, event: null, answers: FOLLOW_UP_ANSWERS };
    const answered = latest.followupAnswer || latest.followup_answer;
    const dismissed = latest.dismissedAt || latest.dismissed_at;
    const superseded = latest.supersededBy || latest.superseded_by;
    const confirmedMs = toMs(latest.confirmedAt || latest.confirmed_at);
    const dueMs = toMs(latest.dueAt || latest.due_at || new Date(confirmedMs + FOLLOW_UP_DAYS * DAY_MS).toISOString());
    const done = { show: false, event: latest, answered: !!answered, dismissed: !!dismissed, superseded: !!superseded, dueAt: new Date(dueMs).toISOString(), answers: FOLLOW_UP_ANSWERS };
    if (answered || dismissed || superseded) return done;
    if (nowMs < dueMs) return { ...done, show: false, dueInDays: Math.ceil((dueMs - nowMs) / DAY_MS) };
    return { ...done, show: true, dueInDays: 0, overdueDays: Math.max(0, Math.floor((nowMs - dueMs) / DAY_MS)), answers: FOLLOW_UP_ANSWERS };
  }

  function followUpRoute(answer, context = {}, event = null) {
    if (!Object.hasOwn(FOLLOW_UP_ANSWERS, answer)) return { ok: false, error: "Choose one answer." };
    const sig = signals(context, {});
    const safety = safetyCheck({ reason: "none" }, context);
    const label = FOLLOW_UP_ANSWERS[answer];
    const base = { ok: true, answer, label, evidence: evidenceLines(context, sig, {}), followUp: true };
    if (safety.blocked) {
      return { ...base, route: "safety", tone: "stop", title: safety.title, action: safety.action, why: safety.why, steps: safety.steps };
    }
    if (answer === "too_much") {
      let plan = null;
      try { if (typeof trainerPlan === "function") plan = trainerPlan({ fit: "tight", barrier: "recovery", focus: "none", goal: "maintain", minutes: 0, exerciseKey: "", exercise: "" }, context.program, context.workouts ?? []); } catch {}
      return { ...base, route: "recover", tone: "recovery", title: "Let’s ease the load",
        action: plan?.action ?? "Use the existing easier option or the unload rules for your next sessions.",
        why: "You said the change feels like too much right now. CGA Coach routes that through the same recovery and safety rules: lower the effort, cut sets first, and keep your place.",
        steps: ["Use the LOW readiness level or the easier option.", "Reduce sets first; keep the load only where reps stay pain-free.", "Ask for a program change only after this feels steady."] };
    }
    if (answer === "ready") {
      if (safety.restricted || sig.recoverySignal) {
        return { ...base, route: "recover", tone: "recovery", title: "One step at a time",
          action: safety.restricted ? safety.action : "Your recent log still shows fatigue, so keep the easier option this week.",
          why: safety.restricted ? safety.why : "You feel ready, but your recent sessions show a recovery signal. CGA Coach checks the log before adding work.",
          steps: ["Keep the current effort cap.", "Add load only after two steady sessions without overrun or LOW readiness.", "Stop any movement that causes pain."] };
      }
      let plan = null;
      try { if (typeof trainerPlan === "function") plan = trainerPlan({ fit: "fits", barrier: "none", focus: "none", goal: "maintain", minutes: 0, exerciseKey: "", exercise: "" }, context.program, context.workouts ?? []); } catch {}
      return { ...base, route: "progress", tone: "plan", title: "Ready for a small step up",
        action: plan?.action ?? "Keep the current program. Add load only when every rep met the effort cap and readiness is not LOW.",
        why: "You said you are ready for more. CGA Coach keeps the change small and earned: the same movement, full reps within the effort cap, then a small load increase. The existing screening and RPE caps still apply.",
        steps: ["Follow today’s prescribed effort cap.", "When all planned reps meet the cap and readiness is not LOW, add a small load on the same lift.", "Keep your current program position."] };
    }
    // fits
    let plan = null;
    try { if (typeof trainerPlan === "function") plan = trainerPlan({ fit: "fits", barrier: "none", focus: "none", goal: "maintain", minutes: 0, exerciseKey: "", exercise: "" }, context.program, context.workouts ?? []); } catch {}
    return { ...base, route: "maintain", tone: "plan", title: "Keep going",
      action: plan?.action ?? "Keep following your current program and its effort caps.",
      why: "You said the change fits your life well. Keep going, record effort honestly, and use PIVOT again when something changes.",
      steps: ["Keep your usual schedule and effort caps.", "Use the listed alternatives if something does not fit.", "Stop any movement that causes pain."] };
  }

  // ---- Confirm payload validation (server authority) ------------------------
  function validInputShape(input) {
    if (!input || typeof input !== "object" || Array.isArray(input)) return false;
    const allowed = ["reason", "goal", "minutes", "daysPerWeek", "illness", "pain", "limitations"];
    if (Object.keys(input).some(key => !allowed.includes(key))) return false;
    if (!oneOf(input.reason, REASONS)) return false;
    if (input.minutes != null && !(Number.isInteger(Number(input.minutes)) && Number(input.minutes) >= 0 && Number(input.minutes) <= 240)) return false;
    if (input.daysPerWeek != null && !(Number.isInteger(Number(input.daysPerWeek)) && Number(input.daysPerWeek) >= 0 && Number(input.daysPerWeek) <= 7)) return false;
    if (input.goal != null && input.goal !== "" && !oneOf(input.goal, GOALS)) return false;
    if (input.illness != null && !oneOf(input.illness, ILLNESS)) return false;
    if (input.pain != null && typeof input.pain !== "boolean") return false;
    if (input.limitations != null && (!Array.isArray(input.limitations) || input.limitations.some(value => !LIMIT_KEYS.includes(value)))) return false;
    return true;
  }
  function validateConfirm(payload, context = {}, now = Date.now()) {
    if (!payload || typeof payload !== "object" || payload.version !== VERSION || payload.action !== "confirm") return { error: "Invalid PIVOT submission." };
    if (typeof payload.id !== "string" || !/^[a-f0-9-]{36}$/.test(payload.id)) return { error: "Invalid PIVOT id." };
    if (!["adapt", "recover", "switch"].includes(payload.kind)) return { error: "Invalid PIVOT action." };
    if (!oneOf(payload.reason, REASONS)) return { error: "Invalid PIVOT reason." };
    if (!validInputShape(payload.input)) return { error: "Invalid PIVOT answers." };
    if (typeof payload.program !== "string" || payload.program !== context.program) return { error: "Open your current program before confirming." };
    if (payload.input.reason !== payload.reason) return { error: "PIVOT answers do not match." };
    const input = normalizeInput(payload.input, context);
    const safety = safetyCheck(input, context);
    if (safety.blocked) return { error: "Safety guidance must be followed first." };
    const rec = recommend(input, { ...context, program: context.program });
    if (rec.kind !== payload.kind) return { error: "That action does not match the current recommendation." };
    if (rec.requiresConfirmation === false) return { error: "Answer the open question before confirming." };
    const bridge = payload.bridge === true;
    const unloadCarry = payload.unloadCarry === true;
    if (typeof payload.bridge !== "undefined" && typeof payload.bridge !== "boolean") return { error: "Invalid PIVOT bridge choice." };
    if (typeof payload.unloadCarry !== "undefined" && typeof payload.unloadCarry !== "boolean") return { error: "Invalid PIVOT unload choice." };
    const unload = unloadStatus(context);
    if (bridge && unload.due) return { error: "Your unload is already due; a bridge cannot stack on it." };
    if (unloadCarry && !unload.due) return { error: "No continued lighter week is due right now." };
    let targetProgram = null;
    if (payload.kind === "switch") {
      targetProgram = payload.targetProgram;
      if (typeof targetProgram !== "string") return { error: "Choose a program to switch to." };
      const allowed = (rec.switchOptions ?? []).some(option => option.id === targetProgram);
      if (!allowed) return { error: "That program is not eligible for this switch." };
      if (bridge) {
        const plan = bridgePlan({ from: context.program, to: targetProgram, context, input, reason: input.reason });
        if (!plan.offered) return { error: "A bridge is not available right now." };
      }
    } else {
      if (payload.targetProgram != null && payload.targetProgram !== null) return { error: "This adjustment does not change your program." };
    }
    const confirmedMs = toMs(now);
    return { ok: true, entry: {
      id: payload.id, kind: payload.kind, program: payload.program, targetProgram, reason: payload.reason, input,
      bridge: payload.kind === "switch" ? bridge : false, unloadCarry: payload.kind === "switch" ? unloadCarry : false,
      confirmedAt: new Date(confirmedMs).toISOString(), dueAt: new Date(confirmedMs + FOLLOW_UP_DAYS * DAY_MS).toISOString()
    }, recommendation: rec };
  }
  function followUpSubmission(payload) {
    if (!payload || payload.version !== VERSION || payload.action !== "followup") return { error: "Invalid follow-up submission." };
    if (typeof payload.eventId !== "string" || !/^[a-f0-9-]{36}$/.test(payload.eventId)) return { error: "Invalid follow-up id." };
    if (!Object.hasOwn(FOLLOW_UP_ANSWERS, payload.answer)) return { error: "Choose one answer." };
    return { ok: true, eventId: payload.eventId, answer: payload.answer };
  }
  function dismissSubmission(payload) {
    if (!payload || payload.version !== VERSION || payload.action !== "dismiss") return { error: "Invalid request." };
    if (typeof payload.eventId !== "string" || !/^[a-f0-9-]{36}$/.test(payload.eventId)) return { error: "Invalid follow-up id." };
    return { ok: true, eventId: payload.eventId };
  }

  // ---- Client bridge / recovery transition using existing unload rules -----
  // Stored locally per account; the server event is the durable record and
  // drives the follow-up. A bridge or confirmed RECOVER applies the existing
  // unload transform for 7 days in the current program and never stacks on
  // an unload week (unload.js wrapper checks that too).
  function storage() { try { return typeof localStorage !== "undefined" ? localStorage : null; } catch { return null; } }
  function accountName() { try { if (typeof journalAccount !== "undefined" && journalAccount) return journalAccount; } catch {} return "local"; }
  const knownProgramIds = new Set(["triphasic", "megan", "essentials", "functional", "rpe", "tut", "furnace", "alloy", "athlete", "conjugate", "ignition", "cobalt"]);
  try { if (typeof cgaProgramMatch !== "undefined") for (const id of Object.keys(cgaProgramMatch.PROGRAMS ?? {})) knownProgramIds.add(id); } catch {}
  // journalAccount includes the program (account:program); the 7-day
  // adjustment belongs to the account, so it survives a program switch.
  function accountOnly(name) {
    const value = String(name || "local");
    for (const id of knownProgramIds) if (value.endsWith(":" + id)) return value.slice(0, -(id.length + 1));
    return value;
  }
  function transitionKey(account) { return "cga-pivot-transition:" + accountOnly(account ?? accountName()); }
  function activeProgram() {
    try { if (typeof programMeta !== "undefined" && programMeta?.program) return programMeta.program; } catch {}
    try { if (typeof trainerProgramId === "function") return trainerProgramId(); } catch {}
    try { if (typeof cgaProgramName === "function") return cgaProgramName(); } catch {}
    return null;
  }
  function transitionState(now = Date.now()) {
    const store = storage(); if (!store) return null;
    let raw = null; try { raw = store.getItem(transitionKey(accountName())); } catch { return null; }
    if (!raw) return null;
    let state = null; try { state = JSON.parse(raw); } catch { return null; }
    const start = Number(state?.start);
    if (!Number.isFinite(start) || toMs(now) >= start + BRIDGE_DAYS * DAY_MS) return null;
    // The 7-day adjustment belongs to its program only: a bridge saved for a
    // new program never applies to the old one, and RECOVER never leaks.
    if (!state?.program || activeProgram() !== state.program) return null;
    return state;
  }
  function activateTransition({ type, program, now = Date.now(), start } = {}) {
    const store = storage(); if (!store) return null;
    if (!["bridge", "recover", "unload-carry"].includes(type)) return null;
    const from = Number.isFinite(Number(start)) && start != null ? Number(start) : toMs(now);
    const state = { type, program: program || null, start: from, end: from + BRIDGE_DAYS * DAY_MS };
    try { store.setItem(transitionKey(accountName()), JSON.stringify(state)); } catch {}
    return state;
  }
  // The server stores every confirmed PIVOT choice. A second phone, or a
  // device whose app data was cleared, restores the confirmed lighter week
  // from those events for the active program. The window starts at the
  // member's confirmation, not at this device's first load, and a workout
  // that already started keeps its own record (checkpoint at Start).
  function restoreTransitionFromEvents(events = [], now = Date.now()) {
    const program = activeProgram();
    if (!program) return null;
    const list = programsOf(events).filter(event => event && (event.confirmedAt || event.confirmed_at))
      .sort((a, b) => String(b.confirmedAt || b.confirmed_at).localeCompare(String(a.confirmedAt || a.confirmed_at)));
    for (const event of list) {
      const when = toMs(event.confirmedAt || event.confirmed_at);
      if (!Number.isFinite(when)) continue;
      let type = null;
      if (event.kind === "recover" && event.program === program) type = "recover";
      else if (event.kind === "switch" && event.targetProgram === program) {
        if (event.bridge === true) type = "bridge";
        else if (event.unloadCarry === true) type = "unload-carry";
      }
      if (!type) continue;
      const nowMs = toMs(now);
      if (when > nowMs + 60000 || nowMs >= when + BRIDGE_DAYS * DAY_MS) return null;
      return activateTransition({ type, program, now: nowMs, start: when });
    }
    return null;
  }
  function clearTransition() {
    const store = storage(); if (!store) return;
    try { store.removeItem(transitionKey(accountName())); } catch {}
  }
  function bridgeState(now = Date.now()) { const state = transitionState(now); return state && state.type !== "recover" ? state : null; }
  function transitionActive(now = Date.now()) { return !!transitionState(now); }

  const cgaPivotSessionStarted = record => !!record && (record.finished === true ||
    record.workoutStartedAt != null || record.workoutPausedAt != null || record.workoutElapsedMs != null ||
    record.circuitStartedAt != null || record.circuitElapsedMs != null ||
    record.scoreRounds != null || record.scoreReps != null || record.scoreSeconds != null ||
    (record.sets && typeof record.sets === "object" && Object.values(record.sets).some(group =>
      group && typeof group === "object" && Object.values(group).some(entry => entry && typeof entry === "object" && Object.keys(entry).length))));
  // Decide the adjustment when a workout starts and keep it for that workout.
  // An unstarted session previews the active window; the moment Start is
  // tapped the record carries its own snapshot, so later Start renders and
  // finished history never change. Sessions started before the window was
  // activated (or already finished) have no snapshot and stay untouched.
  function captureTransition(record, now = Date.now()) {
    if (!record || typeof record !== "object" || record.finished || record.pivotAdjustment || cgaPivotSessionStarted(record)) return record;
    const state = transitionState(now);
    if (!state) return record;
    record.pivotAdjustment = { type: state.type, program: state.program, start: state.start, end: state.end };
    return record;
  }
  function adjustmentFor(record, now = Date.now()) {
    const saved = record?.pivotAdjustment;
    if (saved && typeof saved === "object" && ["bridge", "recover", "unload-carry"].includes(saved.type) && saved.program) return saved;
    if (cgaPivotSessionStarted(record)) return null;
    return transitionState(now);
  }
  // After a real switch succeeds the program page redirects with the chosen
  // adjustment. A URL parameter is never trusted: deep links never change
  // training state. The server holds a signed one-time cookie only after the
  // member confirmed the switch and the switch succeeded. Ask the server for
  // that proof, clean the URL, then activate only the server's answer.
  function consumeSwitchRedirect() {
    try {
      if (typeof location === "undefined" || typeof URLSearchParams === "undefined") return;
      const params = new URLSearchParams(location.search || "");
      if (!params.has("pivot")) return;
      params.delete("pivot");
      const query = params.toString();
      if (typeof history !== "undefined" && typeof history.replaceState === "function") {
        history.replaceState(null, "", location.pathname + (query ? "?" + query : "") + (location.hash || ""));
      }
    } catch { /* URL state is best-effort and never blocks boot */ }
  }
  // Apply the server's answer after a confirmed switch. A URL parameter alone
  // is never enough: the program must match the active one and the server
  // must have returned a proof for the stored switch event.
  function activateConfirmedSwitch(body) {
    if (!body || body.ok !== true || !["bridge", "unload-carry"].includes(body.type) || !body.program) return false;
    const program = activeProgram();
    if (!program || program !== body.program) return false;
    activateTransition({ type: body.type, program: body.program });
    return true;
  }
  // Global hooks used by unload.js for the bridge/recovery load rule.
  if (typeof globalThis !== "undefined") {
    globalThis.cgaPivotBridgeActive = () => !!transitionState();
    globalThis.cgaPivotTransitionActive = () => !!transitionState();
    globalThis.cgaPivotAdjustmentFor = record => adjustmentFor(record);
  }
  // Wrap the deployed session with the existing unload transform while a
  // bridge or recovery window is active. Never stacks on an unload week.
  if (typeof getSession === "function" && typeof cgaUnloadSession === "function") {
    const cgaPivotBaseGetSession = getSession;
    getSession = function (week, day, record) {
      const base = cgaPivotBaseGetSession(week, day, record);
      const state = adjustmentFor(record);
      if (!state) return base;
      if (typeof cgaIsUnloadWeek === "function" && cgaIsUnloadWeek(week)) return base;
      const reduced = cgaUnloadSession(base, week, record, true);
      const furnace = (() => { try { return (typeof cgaProgramName === "function" ? cgaProgramName() : null) === "furnace" || activeProgram() === "furnace"; } catch { return false; } })();
      const title = state.type === "recover" ? "Recovery adjustment (7 days): " : state.type === "unload-carry" ? "Continued unload week: " : "Optional 7-day bridge: ";
      const note = reduced.focus ? " " + reduced.focus.replace(/^Unload week:[^.]*\.\s*/, "") : "";
      const summary = furnace ? "today's FURNACE circuit runs at the LOW level — shorter clock and fewer rounds, at an easy pace."
        : "about 75% load, half sets and easier listed versions.";
      return { ...reduced, bridge: state.type === "bridge", recoveryAdjustment: state.type === "recover", unloadCarry: state.type === "unload-carry",
        transition: state.type, focus: title + summary + note };
    };
  }

  return {
    VERSION, FOLLOW_UP_DAYS, BRIDGE_DAYS, BRIDGE_LOAD, FOLLOW_UP_ANSWERS, REASONS, ILLNESS, GOALS, PROGRAM_GOALS, LIMIT_KEYS, LAYOFF_DAYS, RECENT_CHECKIN_DAYS,
    prefill, normalizeInput, safetyCheck, signals, unloadStatus, loadingStreak, memberMatchContext,
    validateProgram, switchOptions, bridgePlan, recommend, triage,
    followUpState, followUpRoute, validateConfirm, followUpSubmission, dismissSubmission,
    transitionState, activateTransition, restoreTransitionFromEvents, clearTransition, bridgeState, transitionActive, transitionKey,
    captureTransition, adjustmentFor, consumeSwitchRedirect, activateConfirmedSwitch
  };
})();
if (typeof module !== "undefined") module.exports = cgaPivot;

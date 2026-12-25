// Shared by the member app and the Worker so a saved recommendation matches the app.
const trainerFit = {fits:"Fits my life",tight:"I can make it work",pivot:"I need a change"};
const trainerBarrier = {
  none:"No specific barrier", time:"Time or schedule", recovery:"Energy or recovery",
  equipment:"Equipment", movement:"An exercise or muscle group", pain:"Pain with a movement",
  illness:"Illness or feeling unwell"
};
const trainerIllness = {none:"No", above:"Head cold only", below:"Fever, chest, stomach or body aches"};
// Illness is recorded only from the member's own neck-check answer. Low energy
// or a recovery barrier never implies illness. Selecting illness with no valid
// answer (none/missing/unknown) is held as unknown until resolved.
function trainerIllnessState(profile) {
  const value = profile?.illness;
  const reason = profile?.barrier === "illness";
  if (value === "below") return "below";
  if (value === "above") return "above";
  if (value === "unknown" || (reason && (!value || value === "none"))) return "unknown";
  return null;
}
const trainerFocus = {
  none:"No specific focus", lower:"Lower body", upper:"Upper body", trunk:"Core and stability",
  mobility:"Mobility", conditioning:"Conditioning"
};
const trainerGoals = {
  maintain:"Stay consistent", strength:"Increase the weight I can lift", basics:"Improve foundational movements",
  mobility:"Improve flexibility", muscle:"Build lean muscle", weight:"Support weight loss",
  time:"Spend less time training", endurance:"Build conditioning"
};
const trainerPrograms = {
  triphasic:"Forged Strength", megan:"Tone & Strength", rpe:"Readiness Training",
  athlete:"Athlete", furnace:"FURNACE", conjugate:"Tempered",
  functional:"Functional Performance", essentials:"Foundry Strength", alloy:"ALLOY", tut:"PULSE", ignition:"IGNITION", cobalt:"COBALT"
};
const trainerGoalGuide = {
  maintain:["Repeat the training days you can reliably make.", "A repeatable schedule gives you enough comparable sessions to judge whether the plan is working."],
  strength:["Compare clean reps and effort on the same lift. Use the plan’s next load when you’ve met its rep and effort targets.", "A heavier set only shows progress when the reps and technique are comparable. Planned unloads give you a chance to recover before retesting."],
  basics:["Pick one movement cue and practice it on a familiar lift. Use the exercise demo and log how the reps felt.", "Practicing the same movement gives you a baseline and builds control before you add load."],
  mobility:["Use the plan’s warm-up and mobility work. Pick one controlled range you can practice without pain and compare it again in a few weeks.", "Repeating the same movement makes changes in control and range easier to see."],
  muscle:["Keep the plan’s working sets and compare reps and effort on the same exercises from week to week.", "Good sets you can recover from give you a clearer signal than adding exercises every time you train."],
  weight:["Keep a lifting schedule you can sustain and use the plan’s optional conditioning if it fits. Review consistency and strength as well as any weight trend you already track.", "Lifting helps preserve strength during weight loss. A workout log shows training consistency, while body weight reflects more than training alone."],
  time:["Use the days you can commit to and check the plan’s session length before starting.", "A shorter schedule you can repeat gives you more useful training than repeatedly missing longer sessions."],
  endurance:["Repeat the same conditioning format at a similar effort before comparing pace or duration.", "Holding the format and effort steady helps separate fitness gains from a harder effort on the day."]
};
const trainerFocusGuide = {
  lower:"Compare one planned squat, hinge, or single-leg movement across sessions.",
  upper:"Follow a planned press or pull across sessions and compare reps and effort.",
  trunk:"Use the plan’s core work and track control or hold time before adding resistance.",
  mobility:"Compare the same pain-free range and keep the movement controlled.",
  conditioning:"Repeat a comparable session and note pace, duration, and how it felt."
};
// 0 is the real "No limit" answer; only an absent or empty value is unanswered.
function trainerMinutesAnswer(value) {
  if (value === "" || value == null) return null;
  const n = Number(value);
  return Number.isFinite(n) && n >= 0 ? n : null;
}
function trainerAlternative(profile, program, context = {}) {
  if (profile.barrier === "pain" || trainerIllnessState(profile)) return null;
  const short = profile.barrier === "time" || profile.goal === "time";
  if (profile.fit !== "pivot" && !(profile.fit === "tight" && short)) return null;
  if (typeof cgaProgramMatch === "undefined" || typeof cgaProgramMatch.recommendFromContext !== "function") return null;
  const about = context?.profile && typeof context.profile === "object" ? context.profile : {};
  const barrier = profile.barrier;
  const goals = ({ strength:["strength"], muscle:["muscle"], mobility:["joints"], weight:["fat_loss"],
    endurance:["conditioning"], basics:["everyday"], maintain:["everyday"], time:["conditioning"] })[profile.goal] ??
    (Array.isArray(about.goals) && about.goals.length ? about.goals : ["everyday"]);
  const minutesValue = trainerMinutesAnswer(profile.minutes) ?? trainerMinutesAnswer(context?.minutes) ??
    trainerMinutesAnswer(about.minutes);
  if (minutesValue == null) {
    return {program:null, missing:"minutes",
      why:"Tell us how much time you have for a session in your check-in so CGA Coach can match a program."};
  }
  const minutes = minutesValue;
  const daysPerWeek = Number.isInteger(context?.daysPerWeek) ? context.daysPerWeek :
    (Number.isInteger(about.daysPerWeek) ? about.daysPerWeek : (minutes <= 20 ? 2 : 3));
  const limitations = Array.isArray(context?.limitations) ? context.limitations :
    (Array.isArray(about.limitations) ? about.limitations : (Array.isArray(profile.limitations) ? profile.limitations : null));
  // An equipment barrier means the saved equipment may be unavailable; never
  // assume the member still has access to the gym saved in their profile.
  const equipment = barrier === "equipment" ? "minimal" :
    (context?.equipment ?? about.equipment ?? profile.equipment ?? null);
  const raw = {goals, minutes, daysPerWeek, limitations,
    experience: context?.experience ?? about.experience ?? profile.experience ?? null,
    equipment,
    age: context?.age ?? about.age ?? profile.age ?? null,
    birthYear: context?.birthYear ?? about.birthYear ?? profile.birthYear ?? null,
    underage: context?.underage ?? about.underage ?? profile.underage,
    screening: context?.screening ?? about.screening ?? profile.screening ?? null};
  const result = cgaProgramMatch.recommendFromContext(raw, raw);
  if (!result?.ok || !result.program) return null;
  const rules = cgaProgramMatch.PROGRAM_RULES ?? {};
  // A recovery reason must never lead to a more demanding program than the
  // member's current one.
  const noMoreDemanding = id => {
    if (barrier !== "recovery") return true;
    const candidate = rules[id], current = rules[program];
    if (!candidate) return false;
    if (!current) return candidate.rank <= 0;
    if (candidate.rank !== current.rank) return candidate.rank < current.rank;
    return candidate.days <= current.days && candidate.minutes <= current.minutes;
  };
  const eligibleCtx = cgaProgramMatch.eligibilityContext(raw, raw);
  const eligibleForAlternative = id => id && id !== program && cgaProgramMatch.PROGRAMS?.[id] &&
    noMoreDemanding(id) && cgaProgramMatch.eligibility(id, eligibleCtx).ok;
  const ordered = [...new Set([result.program, ...(result.alternatives ?? []),
    ...Object.keys(rules), ...(cgaProgramMatch.FOUNDATIONAL ?? [])])];
  const pick = ordered.find(eligibleForAlternative) ?? null;
  if (!pick) return null;
  const name = cgaProgramMatch.PROGRAMS?.[pick]?.name ?? pick;
  const why = pick === result.program && result.reasons?.[0]
    ? result.reasons[0] : `${name} fits your goal, experience, equipment and schedule from the same program matcher CGA Coach uses.`;
  return {program:pick, why};
}
// Coaching guidance only; the training engine retains all prescriptions and caps.
const trainerProgramPriority = {
  triphasic:"Respect the current tempo, strength, power or unload phase. Compare matching phases and movements.",
  megan:"Keep planned lifting days and treadmill work manageable; compare matching movements and effort.",
  rpe:"Use the readiness tier the program deploys; keep the anchor lift within its prescribed effort cap.",
  athlete:"Prioritize crisp power and landing quality; stop explosive work when quality drops.",
  furnace:"Use the assigned circuit and timer; compare scores only for the same circuit, tier and duration.",
  conjugate:"Keep heavy and speed days distinct; compare speed work at the same wave and variation.",
  functional:"Prioritize controlled unilateral work, stable positions and pain-free ranges.",
  essentials:"Protect foundational movement patterns and the nonconsecutive training days.",
  alloy:"Keep the main strength and engine work distinct; compare matching conditioning formats.",
  ignition:"Keep strength and power pairs together with full recovery; NEVER increase power load or impact to chase fatigue. Grounded speed on MID and unload days; controlled bodyweight work on LOW days.",
  cobalt:"Keep every rep through the full stretched range with a slow lowering; add load only when all sets reach the rep target within the effort cap. Stretched half reps are optional and HIGH-day only.",
  tut:"Hold the prescribed tempo on every rep; add load only where the full tempo held."
};
const trainerBandRpeLimits = {high:8, mid:7, low:6};
const trainerSessionKeyParts = key => {
  const match = /^(\d{1,2})-(\d)$/.exec(String(key ?? ""));
  return match ? {week:Number(match[1]), day:Number(match[2])} : null;
};
function trainerSavedRpeLimit(value) {
  for (const candidate of [value?.rpeLimit, value?.effectiveLimit, value?.cap]) {
    if (candidate === null || candidate === undefined || candidate === "") continue;
    const n = Number(candidate);
    if (Number.isInteger(n) && n >= 1 && n <= 10) return n;
  }
  return null;
}
function trainerScreeningRpeCap(screening) {
  if (!screening || typeof screening !== "object" || screening.notApplicable || screening.not_applicable) return null;
  if (screening.coachCleared) return null;
  if (screening.status !== "cleared") return 5;
  if (screening.over45) return 7;
  return null;
}
function trainerBandOf(entry) {
  const raw = String(entry?.band ?? entry?.rpeBand ?? "").toLowerCase();
  return ["high","mid","low"].includes(raw) ? raw : "high";
}
function trainerCycleWeekOf(key) {
  const parts = trainerSessionKeyParts(key);
  return parts ? ((parts.week % 8) + 8) % 8 : null;
}
function trainerProgramOptionalDay(program, cycleWeek, day) {
  if (day === null) return false;
  if (program === "rpe") return day === 3 || day === 4;
  if (program === "conjugate") return cycleWeek === 7 && day === 3;
  if (program === "essentials" || program === "tut") return day >= 2;
  if (program === "furnace") return false;
  return day === 3;
}
// Raw day limit from the program tables, using cycle week 0..7. Forged runs
// its original weeks [0,1,2,3,4,6,7,8] through cycles.js; weeks 9+ repeat the
// same eight-week cycle. No readiness or screening overlay is applied here.
function trainerProgramRawRpeLimit(program, key, entry) {
  const parts = trainerSessionKeyParts(key);
  const cycleWeek = parts ? ((parts.week % 8) + 8) % 8 : null;
  const day = parts ? parts.day : null;
  const band = trainerBandOf(entry);
  const bandLimit = trainerBandRpeLimits[band];
  const deload = cycleWeek !== null && cycleWeek % 4 === 3;
  if (program === "triphasic") {
    if (day === null || cycleWeek === null) return 8;
    if (day >= 3) return null;
    if (cycleWeek <= 3) return 8;
    if (cycleWeek <= 5) return day === 2 ? 7 : 8;
    return cycleWeek === 6 ? 7 : 6;
  }
  if (program === "megan") {
    if (day === null || cycleWeek === null) return 7;
    if (day >= 3) return null;
    return [7,7,7,8,8,8,8,6][cycleWeek];
  }
  if (program === "rpe") {
    if (day === null || cycleWeek === null) return bandLimit;
    if (day === 3) return null;
    if (day === 4) return bandLimit;
    return bandLimit - (deload ? 1 : 0);
  }
  if (program === "athlete") {
    if (day === null || cycleWeek === null) return bandLimit;
    if (day >= 3) return null;
    if (cycleWeek === 7) return 9;
    return bandLimit - (deload ? 1 : 0);
  }
  if (program === "functional" || program === "alloy" || program === "cobalt") {
    if (band === "low") return null;
    if (day === null || cycleWeek === null) return bandLimit;
    if (day >= 3) return null;
    return bandLimit - (deload ? 1 : 0);
  }
  if (program === "essentials") {
    const base = {high:7, mid:6, low:5}[band];
    if (day === null || cycleWeek === null) return base;
    if (day >= 3) return null;
    return base - (deload ? 1 : 0);
  }
  if (program === "ignition") {
    const bandCap = band === "high" ? 8 : band === "mid" ? 7 : 5;
    if (day === null || cycleWeek === null) return bandCap;
    if (day >= 3) return 3;
    return Math.min([6,7,7,6,7,8,8,6][cycleWeek], bandCap);
  }
  if (program === "tut") {
    if (day === null || cycleWeek === null) return bandLimit;
    if (day >= 3) return null;
    const table = {
      high:[7,7,8,8,8,8,8,6], mid:[6,6,7,7,7,7,7,5], low:[6,6,6,6,6,6,6,4]
    }[band];
    return table[cycleWeek];
  }
  if (program === "conjugate") {
    if (day === null) return 8;
    if (day >= 4) return null;
    return 8;
  }
  if (program === "furnace") return null;
  return bandLimit;
}
// The readiness cap cgaReadinessSession would apply to capped work. Pre-Flight
// leaves optional, conditioning and unload weeks alone; readiness-v2 does not
// skip unload weeks and never overlays FURNACE.
function trainerReadinessOverlayCap(program, key, entry) {
  const parts = trainerSessionKeyParts(key);
  const cycleWeek = parts ? ((parts.week % 8) + 8) % 8 : null;
  const day = parts ? parts.day : null;
  const stamp = entry?.readinessScore;
  if (stamp && stamp.version === "readiness-v2") {
    if (program === "furnace") return null;
    if (Number.isInteger(stamp.tier) && stamp.tier >= 2 && stamp.tier <= 4) {
      return stamp.tier === 2 ? 8 : stamp.tier === 3 ? 7 : 5;
    }
    return null;
  }
  const pre = entry?.preFlight;
  if (!pre || pre.skipped || !Number.isInteger(pre.readiness_score) || pre.readiness_score < 1 || pre.readiness_score > 4) return null;
  if (program === "furnace") return null;
  if (trainerProgramOptionalDay(program, cycleWeek, day)) return null;
  if (cycleWeek !== null && (cycleWeek === 3 || cycleWeek === 7)) return null;
  return pre.readiness_score <= 2 ? 5 : 7;
}
// Which uncapped exercises a day contains: T = benchmark/test, R = non-test
// resistance (weighted or unit reps), F = any other non-test (unit min,
// reps/side, seconds). Screening caps every uncapped exercise; readiness lowers
// only R when screening also supplies the ceiling.
function trainerRawNullFlags(program, cycleWeek, day, band) {
  if (day === null || cycleWeek === null) return "";
  if (program === "triphasic") {
    if (day === 0 || day === 3) return "RF";
    if (day === 1) return "F";
    if (day === 2) return cycleWeek === 7 ? "RF" : "R";
    return "";
  }
  if (program === "megan") {
    if (day === 1) return "";
    if (day === 2) return cycleWeek === 7 ? "TF" : "RF";
    return day === 0 || day === 3 ? "RF" : "";
  }
  if (program === "rpe") {
    if (day === 3) return "F";
    if (day === 4) return "RF";
    if (day <= 2) return band === "low" ? "RF" : band === "mid" ? "R" : "";
    return "";
  }
  if (program === "athlete" || program === "functional" || program === "alloy") {
    if (day === 3) return "F";
    return day <= 2 ? "RF" : "";
  }
  if (program === "essentials" || program === "tut") {
    return day === 3 ? "F" : "";
  }
  if (program === "cobalt") {
    if (day === 3) return "F";
    return day <= 2 && band === "low" ? "RF" : "";
  }
  if (program === "ignition") return "";
  if (program === "furnace") return day <= 3 ? "R" : "";
  if (program === "conjugate") {
    const table = [
      ["R","RF","RF","R","RF","RF","R","TF"],
      ["R","RF","RF","R","RF","RF","R","TF"],
      ["RF","R","RF","RF","R","RF","RF","T"],
      ["RF","R","RF","RF","R","RF","RF","R"]
    ];
    return table[day]?.[cycleWeek] ?? "";
  }
  return "";
}
function trainerFallbackRpeLimit(program, key, entry, screening) {
  const raw = trainerProgramRawRpeLimit(program, key, entry);
  const ready = trainerReadinessOverlayCap(program, key, entry);
  const screen = trainerScreeningRpeCap(screening);
  const cycleWeek = trainerCycleWeekOf(key);
  const parts = trainerSessionKeyParts(key);
  const day = parts ? parts.day : null;
  const band = trainerBandOf(entry);
  const flags = trainerRawNullFlags(program, cycleWeek, day, band);
  if (raw !== null) {
    const candidates = [];
    const benchmark = (program === "athlete" && cycleWeek === 7 && day !== null && day >= 0 && day <= 2 && raw === 9) ||
      (program === "cobalt" && band === "high" && cycleWeek === 7 && day !== null && day >= 0 && day <= 2 && raw === 7);
    let limit = raw;
    if (ready !== null && !benchmark) limit = Math.min(limit, ready);
    if (screen !== null) limit = Math.min(limit, screen);
    candidates.push(limit);
    if (screen !== null) {
      if (flags.includes("T") || flags.includes("F")) candidates.push(screen);
      if (flags.includes("R")) candidates.push(ready !== null ? Math.min(screen, ready) : screen);
    }
    return Math.max(...candidates);
  }
  if (screen !== null) {
    const candidates = [];
    if (flags.includes("T") || flags.includes("F")) candidates.push(screen);
    if (flags.includes("R")) candidates.push(ready !== null && program !== "furnace" ? Math.min(screen, ready) : screen);
    if (!candidates.length) candidates.push(screen);
    return Math.max(...candidates);
  }
  return 10;
}
function trainerPrescribedRpeLimit(program, key, entry, screening) {
  const upper = trainerFallbackRpeLimit(program, key, entry, screening);
  const saved = trainerSavedRpeLimit(entry);
  return saved === null ? upper : Math.min(saved, upper);
}
function trainerRpeLimit(workout) {
  const explicit = trainerSavedRpeLimit(workout);
  if (explicit !== null) return explicit;
  if (workout?.program && workout?.key !== undefined) {
    return trainerFallbackRpeLimit(workout.program, workout.key, workout, null);
  }
  return trainerBandRpeLimits[String(workout?.band ?? "").toLowerCase()] ?? 8;
}
// Effective session limit saved when a workout is finished: the highest finite
// cap in the resolved session, or 10 when the session has no effort cap.
function trainerSessionRpeLimit(session) {
  const caps = (session?.exercises ?? []).map(exercise => Number(exercise?.cap))
    .filter(cap => Number.isInteger(cap) && cap >= 1 && cap <= 10);
  return caps.length ? Math.max(...caps) : 10;
}
function trainerInstallRpeLimitSaveHook(win, doc) {
  if (!win || !doc) return;
  const install = () => {
    if (typeof win.persist !== "function" || win.persist.__cgaRpeLimitHook) return;
    const original = win.persist;
    const wrapped = function (...args) {
      try {
        if (typeof state !== "undefined" && typeof currentRecord === "function" && typeof getSession === "function") {
          const record = currentRecord();
          if (record && Number.isInteger(state.week) && Number.isInteger(state.day)) {
            if (record.finished) {
              record.rpeLimit = trainerSessionRpeLimit(getSession(state.week, state.day, record));
            } else if (Object.hasOwn(record, "rpeLimit")) {
              delete record.rpeLimit;
            }
          }
        }
      } catch { /* keep the app's own save path intact */ }
      return original.apply(this, args);
    };
    wrapped.__cgaRpeLimitHook = true;
    win.persist = wrapped;
  };
  if (doc.readyState === "loading") doc.addEventListener("DOMContentLoaded", install, {once:true});
  else install();
}
if (typeof window !== "undefined" && typeof document !== "undefined") trainerInstallRpeLimitSaveHook(window, document);
function trainerRecentSignals(recent) {
  const window = recent.slice(0,3);
  const highEffort = window.filter(w => {
    const limit = trainerRpeLimit(w);
    const rated = (w.exercises ?? []).flatMap(e => {
      const exerciseLimit = [e?.rpeLimit, e?.cap].map(Number).find(n => Number.isFinite(n) && n >= 1 && n <= 10);
      return (e.sets ?? []).map(set => {
        const rpe = Number(set?.rpe);
        if (!(rpe >= 1 && rpe <= 10)) return null;
        const setLimit = [set?.rpeLimit, set?.cap].map(Number).find(n => Number.isFinite(n) && n >= 1 && n <= 10);
        return {rpe, limit:setLimit ?? exerciseLimit ?? limit};
      }).filter(Boolean);
    });
    const sessionEffort = Number(w.effort);
    const sessionOver = sessionEffort >= 1 && sessionEffort <= 10 && sessionEffort > limit;
    const setAverageOver = rated.length >= 2 &&
      rated.reduce((sum, entry) => sum + entry.rpe, 0) / rated.length >
      rated.reduce((sum, entry) => sum + entry.limit, 0) / rated.length;
    return sessionOver || setAverageOver;
  }).length;
  const lowReadiness = window.filter(w => w.band === "low").length;
  return {highEffort, lowReadiness, count:window.length, caution:highEffort >= 2 || lowReadiness >= 2};
}
function trainerPlan(profile, program, workouts, context = {}) {
  const [goalAction, goalWhy] = trainerGoalGuide[profile.goal];
  const recent = workouts.filter(workout => workout.program === program && workout.kind === "workout").slice(0, 6);
  const timed = recent.filter(workout => workout.minutes > 0);
  const typical = timed.length
    ? Math.round(timed.reduce((sum, workout) => sum + workout.minutes, 0) / timed.length) : 0;
  const durationNote = timed.length >= 2 && profile.minutes
    ? `Your last ${timed.length} timed sessions in this program averaged ${typical} min. You have ${profile.minutes} min available.`
    : recent.length ? `This program has ${recent.length === 6 ? "at least " : ""}${recent.length} finished ${recent.length === 1 ? "workout" : "workouts"} in your recent log.` : "";
  const movementHistory = profile.exerciseKey ? recent.flatMap(workout => workout.exercises
    .filter(exercise => exercise.id === profile.exerciseKey)
    .map(exercise => ({workout, exercise}))) : [];
  const lastMovement = movementHistory[0];
  const lastWorkingSet = lastMovement?.exercise.sets.filter(set => Number(set.load) > 0).slice(-1)[0];
  const movementNote = lastWorkingSet && profile.exercise
    ? `The last logged loaded set for ${profile.exercise} in this program was ${lastWorkingSet.load} lb${lastWorkingSet.rpe ? ` at effort ${lastWorkingSet.rpe}/10` : ""}. Use it as a reference for the same movement and dose.`
    : "";
  const signals = trainerRecentSignals(recent);
  const signalNote = [
    signals.highEffort >= 2 ? signals.highEffort + " of your last " + signals.count + " sessions recorded high effort (above the prescribed RPE limit)." : "",
    signals.lowReadiness >= 2 ? signals.lowReadiness + " of your last " + signals.count + " sessions used the LOW readiness tier." : ""
  ].filter(Boolean).join(" ");
  const evidence = [durationNote, movementNote, signalNote].filter(Boolean).join(" ");
  const illness = trainerIllnessState(profile);
  let today;
  if (profile.barrier === "pain") {
    today = ["Stop the movement that causes pain.", "Changing load or swapping an exercise can carry the same irritation into another movement. Pause that work and ask your coach or a qualified clinician what to resume if pain persists or worsens."];
  } else if (illness === "below" || illness === "unknown") {
    today = ["Rest and recover today.", "Fever, chest, stomach or whole-body symptoms mean rest. If you are unsure or symptoms persist, check with a qualified clinician before returning to training."];
  } else if (illness === "above") {
    today = ["Keep today’s work easy while you recover.", "A head cold can make training harder on your body. Do not add work or switch programs until you feel well."];
  } else if (profile.barrier === "recovery" || signals.caution) {
    today = ["Review today’s readiness before adding work.", "Your plan’s easier option or a rest day lets you respond to how you feel today. Keep the session’s stated effort cap and check in again next time."];
  } else if (profile.barrier === "time" || (profile.minutes && typical > profile.minutes)) {
    today = ["Use the shorter option your program allows, or move the session to a day with more time.", "Keep the warm-up and the prescribed rests. Move optional work out first, so the priority work still has time for good reps."];
  } else if (profile.barrier === "equipment" || profile.barrier === "movement") {
    today = ["Review the listed alternatives for the exercise you flagged.", "An alternative from that exercise’s swap list can keep the intended movement pattern while fitting the equipment or movement you have available."];
  } else {
    today = [goalAction, goalWhy];
  }
  const focus = trainerFocusGuide[profile.focus] ?? "";
  const stop = profile.barrier === "pain" || illness === "below" || illness === "unknown";
  const recovery = !stop && (profile.barrier === "recovery" || signals.caution || illness === "above");
  const tone = stop ? "stop" : recovery ? "recovery" : "plan";
  const steps = profile.barrier === "pain" ? ["Pause the painful work; do not use the swap list to train through pain.", "Seek appropriate guidance if pain persists or worsens."] :
    stop ? ["Rest and monitor your symptoms; do not add sets or increase load.", "Seek appropriate guidance if symptoms persist or worsen."] :
    illness === "above" ? ["Keep the session easy and stop if symptoms get worse.", "Do not add sets, increase load or switch programs until you feel well."] :
    recovery ? ["Recheck readiness and consider the existing easier option or rest.", "Follow the prescribed cap; do not add sets or increase load to compensate."] :
    profile.barrier === "time" || (profile.minutes && typical > profile.minutes) ? ["Keep warm-up and prescribed rest periods.", "Defer optional work first; reschedule if priority work will not fit."] :
    ["Follow the assigned session and its effort limits.", "Record reps, effort and any changes so the next recommendation has a reliable baseline."];
  return {
    action:today[0], why:today[1], evidence, tone, steps,
    programPriority:stop || illness ? "" : (trainerProgramPriority[program] ?? ""),
    next:stop ? (profile.barrier === "pain" ? "Reassess before returning to the painful movement." : "Rest until your symptoms settle before returning to training.") :
      illness === "above" ? "Check symptoms again next session before considering progression." :
      recovery ? "Check readiness again next session before considering progression." :
      today[0] === goalAction ? focus : [goalAction, focus].filter(Boolean).join(" "),
    alternative:stop || illness || signals.caution ? null : trainerAlternative(profile, program, context)
  };
}

function trainerSessionLabel(key) {
  const [week, day] = key.split("-").map(Number);
  return `Week ${week + 1} · Day ${day + 1}`;
}
function trainerHistoryHTML({checkins, workouts}, escape, limit = 6) {
  const items = [
    ...checkins.map(entry => ({...entry, type:"checkin"})),
    ...workouts.map(entry => ({...entry, type:"workout"}))
  ].sort((a,b) => b.date.localeCompare(a.date));
  if (!items.length) return "<p>Check-ins and finished workouts will appear here.</p>";
  const name = id => escape(trainerPrograms[id] ?? id);
  const row = entry => {
    const date = escape(entry.date.slice(0,10));
    if (entry.type === "checkin") {
      const {profile, plan} = entry;
      return `<details class="trainer-entry"><summary>${date} · ${name(entry.program)} · Trainer check-in</summary>
        <p>${trainerSessionLabel(entry.sessionKey)} · ${escape(trainerFit[profile.fit])} · ${escape(trainerGoals[profile.goal])}</p>
        <p>${escape([trainerBarrier[profile.barrier], profile.illness && profile.illness !== "none" ? `Illness: ${trainerIllness[profile.illness] ?? profile.illness}` : "", trainerFocus[profile.focus], profile.exercise,
          profile.minutes ? `${profile.minutes} min available` : ""].filter(Boolean).join(" · "))}</p>
        ${profile.change ? `<p><strong>What to change</strong> ${escape(profile.change)}</p>` : ""}
        ${profile.direction ? `<p><strong>Future programming</strong> ${escape(profile.direction)}</p>` : ""}
        <p>${escape(plan.action)} ${escape(plan.why)}</p>
        ${plan.next ? `<p>${escape(plan.next)}</p>` : ""}
        ${plan.alternative ? (plan.alternative.program ? `<p><strong>Alternative</strong> ${name(plan.alternative.program)}. ${escape(plan.alternative.why)}</p>` : `<p><strong>Alternative</strong> ${escape(plan.alternative.why)}</p>`) : ""}
      </details>`;
    }
    const workout = entry.kind === "conditioning" ? "Conditioning" : trainerSessionLabel(entry.key);
    const metrics = [entry.minutes ? `${entry.minutes} min` : "", entry.effort ? `Effort ${entry.effort}/10` : "",
      entry.band ? `${entry.band.toUpperCase()} readiness` : "", entry.score].filter(Boolean).join(" · ");
    return `<details class="trainer-entry"><summary>${date} · ${name(entry.program)} · ${workout}</summary>
      ${metrics ? `<p>${escape(metrics)}</p>` : ""}
      ${entry.note ? `<p>${escape(entry.note)}</p>` : ""}
      ${entry.exercises.length ? `<ul>${entry.exercises.map(exercise => `<li><strong>${escape(exercise.id.split(":").slice(-1)[0].replaceAll("-", " "))}</strong>
        ${exercise.sets.map(set => escape([set.load !== "" ? `${set.load} lb` : "", set.value,
          set.rpe !== "" ? `effort ${set.rpe}/10` : ""].filter(value => value !== "").join(" · "))).join(" / ")}</li>`).join("")}</ul>` : ""}
    </details>`;
  };
  const more = items.slice(limit);
  return items.slice(0,limit).map(row).join("") + (more.length
    ? `<details class="trainer-entry"><summary>Earlier entries (${more.length})</summary>${more.map(row).join("")}</details>` : "");
}

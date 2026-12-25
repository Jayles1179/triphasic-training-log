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
const trainerProgramRpeLimits = {
  rpe: trainerBandRpeLimits, athlete: trainerBandRpeLimits, functional: trainerBandRpeLimits,
  alloy: trainerBandRpeLimits, cobalt: trainerBandRpeLimits, furnace: trainerBandRpeLimits,
  conjugate: trainerBandRpeLimits, tut: trainerBandRpeLimits,
  essentials: {high:7, mid:6, low:5},
  ignition: {high:8, mid:7, low:5}
};
const trainerIgnitionWeekCaps = [6,7,7,6,7,8,8,6];
const trainerTutWeekCaps = [6,6,7,7,8,8,8,5];
function trainerSavedRpeLimit(value) {
  for (const candidate of [value?.rpeLimit, value?.effectiveLimit, value?.cap]) {
    if (candidate === null || candidate === undefined || candidate === "") continue;
    const n = Number(candidate);
    if (Number.isFinite(n) && n >= 1 && n <= 10) return n;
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
function trainerWeekOf(workout) {
  const match = /^(\d{1,2})-/.exec(String(workout?.key ?? workout ?? ""));
  return match ? Number(match[1]) : null;
}
function trainerProgramDayRpeLimit(program, key, entry) {
  const week = trainerWeekOf(key ?? entry);
  const rawBand = String(entry?.band ?? entry?.rpeBand ?? "").toLowerCase();
  const band = ["high","mid","low"].includes(rawBand) ? rawBand : "high";
  const table = trainerProgramRpeLimits[program] ?? trainerBandRpeLimits;
  const base = Number.isFinite(table[band]) ? table[band] : 8;
  if (program === "megan") {
    if (week === null) return base;
    return ([7,8,8,6])[week <= 2 ? 0 : week <= 5 ? 1 : week === 6 ? 2 : 3];
  }
  if (program === "triphasic") {
    if (week === null) return base;
    const n = week + 1;
    return week === 8 || entry?.rpeDeload === true || entry?.deload === true ? 6 :
      (n <= 4 || (n >= 10 && n <= 11) || n >= 16 || n === 8) ? 7 : 8;
  }
  if (program === "ignition") {
    if (week !== null && Number.isFinite(trainerIgnitionWeekCaps[week])) return Math.min(base, trainerIgnitionWeekCaps[week]);
    if (entry?.rpeDeload === true || entry?.deload === true || Number(entry?.blockWeek) === 4) return Math.min(base, 6);
    return base;
  }
  if (program === "tut") {
    const deload = week !== null ? week === 7 : (entry?.rpeDeload === true || entry?.deload === true || Number(entry?.blockWeek) === 4);
    const weekCap = week !== null && Number.isFinite(trainerTutWeekCaps[week]) ? trainerTutWeekCaps[week] + (band === "high" ? 1 : 0) : base;
    return Math.min(base - (deload ? 2 : 0), weekCap);
  }
  if (["essentials","rpe","athlete","functional","alloy","cobalt"].includes(program)) {
    const deload = week !== null ? week % 4 === 3 : (entry?.rpeDeload === true || entry?.deload === true || Number(entry?.blockWeek) === 4);
    return deload ? base - 1 : base;
  }
  return base;
}
function trainerPrescribedRpeLimit(program, key, entry, screening) {
  const saved = trainerSavedRpeLimit(entry);
  if (saved !== null) return saved;
  const day = trainerProgramDayRpeLimit(program, key, entry);
  const screen = trainerScreeningRpeCap(screening);
  return screen === null ? day : Math.min(day, screen);
}
function trainerRpeLimit(workout) {
  const explicit = trainerSavedRpeLimit(workout);
  if (explicit !== null) return explicit;
  return trainerBandRpeLimits[String(workout?.band ?? "").toLowerCase()] ?? 8;
}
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

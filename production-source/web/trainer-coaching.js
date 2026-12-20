// Shared by the member app and the Worker so a saved recommendation matches the app.
const trainerFit = {fits:"Fits my life",tight:"I can make it work",pivot:"I need a change"};
const trainerBarrier = {
  none:"No specific barrier", time:"Time or schedule", recovery:"Energy or recovery",
  equipment:"Equipment", movement:"An exercise or muscle group", pain:"Pain with a movement"
};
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
function trainerAlternative(profile, program) {
  if (profile.barrier === "pain") return null;
  const short = profile.barrier === "time" || profile.goal === "time";
  if (profile.fit !== "pivot" && !(profile.fit === "tight" && short)) return null;
  let choice;
  if (short) {
    if (["basics","strength","muscle"].includes(profile.goal) || program === "furnace") {
      choice = ["essentials","Foundry gives you two short strength days with an optional third, so you can keep practicing the basics."];
    } else if (profile.minutes > 0 && profile.minutes <= 20) {
      choice = ["furnace","FURNACE offers 10–20 minute circuits by readiness. It suits a conditioning goal if the circuit format and movements fit you."];
    } else {
      choice = ["essentials","Foundry gives you two short, full-body strength sessions per week and a third only if it fits."];
    }
  } else if (profile.barrier === "recovery") {
    choice = ["rpe","Readiness Training adjusts the day’s work to your energy, soreness, and physical workload while keeping your place in the plan."];
  } else if (profile.barrier === "equipment" || profile.goal === "basics") {
    choice = ["essentials","Foundry is built around dumbbells and a stable bench and provides bodyweight alternatives."];
  } else if (profile.goal === "mobility" || profile.focus === "mobility") {
    choice = ["functional","Functional Performance emphasizes movement quality, single-leg stability, and low-impact alternatives."];
  } else if (profile.goal === "endurance") {
    choice = ["alloy","ALLOY pairs structured lifting with conditioning, including an optional engine day."];
  } else if (profile.goal === "strength" || profile.goal === "muscle") {
    choice = ["rpe","Readiness Training repeats familiar lifts and uses logged effort to guide load, which gives you a baseline before progressing."];
  }
  if (!choice) choice = ["rpe","Readiness Training uses the same recurring movement patterns and adapts the session to changes in your schedule and energy."];
  if (choice[0] === program && profile.fit === "pivot" && !short) {
    choice = ["essentials","Foundry gives you two shorter full-body sessions and an optional third. It’s a place to rebuild a repeatable training week."];
  }
  return choice[0] !== program ? {program:choice[0], why:choice[1]} : null;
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
function trainerRecentSignals(recent) {
  const window = recent.slice(0,3);
  const highEffort = window.filter(w => {
    const setEfforts = (w.exercises ?? []).flatMap(e => (e.sets ?? []).map(set => Number(set.rpe))).filter(n => n >= 1 && n <= 10);
    const sessionEffort = Number(w.effort);
    return (sessionEffort >= 8 && sessionEffort <= 10) ||
      (setEfforts.length >= 2 && setEfforts.reduce((sum,n)=>sum+n,0)/setEfforts.length >= 8);
  }).length;
  const lowReadiness = window.filter(w => w.band === "low").length;
  return {highEffort, lowReadiness, count:window.length, caution:highEffort >= 2 || lowReadiness >= 2};
}
function trainerPlan(profile, program, workouts) {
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
    signals.highEffort >= 2 ? signals.highEffort + " of your last " + signals.count + " sessions recorded high effort (8/10 or above)." : "",
    signals.lowReadiness >= 2 ? signals.lowReadiness + " of your last " + signals.count + " sessions used the LOW readiness tier." : ""
  ].filter(Boolean).join(" ");
  const evidence = [durationNote, movementNote, signalNote].filter(Boolean).join(" ");
  let today;
  if (profile.barrier === "pain") {
    today = ["Stop the movement that causes pain.", "Changing load or swapping an exercise can carry the same irritation into another movement. Pause that work and ask your coach or a qualified clinician what to resume if pain persists or worsens."];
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
  const stop = profile.barrier === "pain";
  const recovery = profile.barrier === "recovery" || signals.caution;
  const tone = stop ? "stop" : recovery ? "recovery" : "plan";
  const steps = stop ? ["Pause the painful work; do not use the swap list to train through pain.", "Seek appropriate guidance if pain persists or worsens."] :
    recovery ? ["Recheck readiness and consider the existing easier option or rest.", "Follow the prescribed cap; do not add sets or increase load to compensate."] :
    profile.barrier === "time" || (profile.minutes && typical > profile.minutes) ? ["Keep warm-up and prescribed rest periods.", "Defer optional work first; reschedule if priority work will not fit."] :
    ["Follow the assigned session and its effort limits.", "Record reps, effort and any changes so the next recommendation has a reliable baseline."];
  return {
    action:today[0], why:today[1], evidence, tone, steps,
    programPriority:stop ? "" : (trainerProgramPriority[program] ?? ""),
    next:stop ? "Reassess before returning to the painful movement." :
      recovery ? "Check readiness again next session before considering progression." :
      today[0] === goalAction ? focus : [goalAction, focus].filter(Boolean).join(" "),
    alternative:stop || signals.caution ? null : trainerAlternative(profile, program)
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
        <p>${escape([trainerBarrier[profile.barrier], trainerFocus[profile.focus], profile.exercise,
          profile.minutes ? `${profile.minutes} min available` : ""].filter(Boolean).join(" · "))}</p>
        ${profile.change ? `<p><strong>What to change</strong> ${escape(profile.change)}</p>` : ""}
        ${profile.direction ? `<p><strong>Future programming</strong> ${escape(profile.direction)}</p>` : ""}
        <p>${escape(plan.action)} ${escape(plan.why)}</p>
        ${plan.next ? `<p>${escape(plan.next)}</p>` : ""}
        ${plan.alternative ? `<p><strong>Alternative</strong> ${name(plan.alternative.program)}. ${escape(plan.alternative.why)}</p>` : ""}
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

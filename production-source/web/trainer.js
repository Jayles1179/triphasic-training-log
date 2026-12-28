const trainerState = {record:null, draft:null, context:"", pending:false, loading:false, error:"", saved:"", requestId:"", switching:null, quick:null};
const trainerProgramId = () => document.querySelector('meta[name="program-id"]').content;
const trainerKey = () => keyFor(state.week, state.day);
function trainerScreeningContext() {
  try {
    if (typeof screeningState !== "undefined" && screeningState) return {status:screeningState.status, coachCleared:!!screeningState.coachCleared,
      birthYear:screeningState.birthYear ?? null, over45:!!screeningState.over45};
  } catch {}
  return null;
}
function trainerMatchContext() {
  let profile = null;
  try { if (typeof cgaAboutState !== "undefined" && cgaAboutState.profile) profile = cgaAboutState.profile; } catch {}
  const screening = trainerScreeningContext();
  if (!profile) return {screening};
  const age = Number.isInteger(profile.birthYear) ? new Date().getFullYear() - profile.birthYear : null;
  return {profile, age, birthYear:profile.birthYear ?? null, experience:profile.experience ?? null,
    equipment:profile.equipment ?? null, goals:profile.goals ?? null, limitations:profile.limitations ?? null,
    daysPerWeek:profile.daysPerWeek ?? null, minutes:profile.minutes ?? null, screening};
}
function trainerSafetyHold(profile) {
  const illness = profile?.illness;
  return profile?.barrier === "pain" || profile?.barrier === "illness" ||
    ["above","below","unknown"].includes(illness) ||
    (profile?.barrier === "illness" && (!illness || illness === "none"));
}
function trainerSwitchHeld() {
  const latest = trainerState.record?.checkins?.[0];
  if (!latest) return false;
  return trainerSafetyHold(latest.profile) || latest.plan?.tone === "stop";
}

function trainerHash(tab) {
  return (previewActive() ? escapeHTML(location.pathname + location.search) : "") + "#" + tab;
}
function trainerWorkoutLink(inFocus = false) {
  const href = trainerHash("trainer");
  return inFocus ? `<a class="trainer-in-workout" href="${href}">CGA Coach</a>` :
    `<a class="trainer-workout-link" href="${href}">CGA Coach <span>Short on time? Need an adjustment?</span></a>`;
}
function trainerRefresh(preserveInput = false) {
  if (activeTab() !== "trainer") return;
  if (preserveInput && document.activeElement?.matches("#trainer-checkin input, #trainer-checkin select, #trainer-checkin textarea")) return;
  render();
}
async function trainerLoad(refresh = false) {
  if (trainerState.loading || trainerState.pending || (!refresh && trainerState.record) || previewActive()) return;
  const previous = trainerState.record;
  trainerState.loading = true;
  trainerState.error = "";
  try {
    const response = await fetch("/api/trainer",{cache:"no-store",headers:journalContextHeaders()});
    if (!response.ok) throw new Error();
    const record = await response.json();
    if (trainerState.record === previous && !trainerState.pending) trainerState.record = record;
  } catch {
    trainerState.error = "Couldn’t load your training record. Try again.";
  } finally {
    trainerState.loading = false;
    trainerRefresh(true);
  }
}
// Quick coaching uses the existing validated planning engine and member record.
const trainerQuickIntentLabels={time:"Short on time", recovery:"Low energy", equipment:"Equipment or alternative", movement:"Exercise doesn’t fit", pain:"Movement hurts"};
function trainerOpenQuickCoach(intent, exercise="") {
  if (!Object.hasOwn(trainerQuickIntentLabels,intent) || trainerState.pending) return;
  trainerState.quick={intent,exercise,context:trainerProgramId()+":"+trainerKey(),applied:false};
  if (activeTab()==="trainer") trainerRefresh();
  else location.hash="trainer";
}
function trainerApplyQuick(exercises) {
  const quick=trainerState.quick;
  if (!quick || quick.applied || quick.context!==trainerState.context || !trainerState.draft) return;
  const draft=trainerState.draft;
  trainerState.draft={...draft, fit:draft.fit || "tight",barrier:quick.intent,
    exercise:quick.exercise && Object.hasOwn(exercises,quick.exercise) ? quick.exercise : ""};
  trainerState.requestId="";
  trainerState.saved="";
  quick.applied=true;
}
function trainerQuickHelpHTML(session,saved,exercises) {
  const draft=trainerState.draft;
  const quick=trainerState.quick;
  const selected=quick?.context===trainerState.context && draft.barrier===quick.intent ? quick.intent : "";
  const controls=Object.entries(trainerQuickIntentLabels).map(([key,label])=>
    `<button type="button" class="button" data-trainer-quick="${key}" aria-pressed="${key===selected}" ${trainerState.pending?"disabled":""}>${escapeHTML(label)}</button>`).join("");
  let response="";
  if (selected) {
    const active=(session.exercises??[]).find(exercise=>exercise.id===draft.exercise);
    const performed=active && activeExercises({exercises:[active]},saved)[0];
    const profile={...draft,goal:Object.hasOwn(trainerGoals,draft.goal)?draft.goal:"maintain",
      minutes:trainerMinutesAnswer(draft.minutes),exercise:performed?.name||"",exerciseKey:performed?exerciseLogKey(performed):""};
    const plan=trainerPlan(profile,trainerProgramId(),trainerState.record.workouts??[],trainerMatchContext());
    response=`<div class="cga-quick-answer" data-coaching-tone="${plan.tone}" role="status">
      <strong>${escapeHTML(plan.action)}</strong><p>${escapeHTML(plan.why)}</p>
      ${plan.evidence?`<details><summary>Why this fits your training</summary><p>${escapeHTML(plan.evidence)}</p></details>`:""}
      ${plan.tone==="stop"?"":trainerWorkoutOptions(plan.tone==="recovery"?{...profile,barrier:"recovery"}:profile,session,saved,exercises)}
      <small>No changes have been applied. Review or save your check-in below.</small></div>`;
  }
  return `<section class="panel cga-quick-coach" aria-label="Quick coaching"><h2>What do you need today?</h2>
    <p class="muted">Get help now, or update your goal and check-in below.</p>
    <div class="cga-coach-choices">${controls}</div>${response}</section>`;
}
function trainerFormDefaults() {
  const latest = trainerState.record?.checkins[0]?.profile ?? {};
  return {fit:latest.fit ?? "", barrier:"none", focus:latest.focus ?? "none",
    goal:latest.goal ?? "maintain", minutes:latest.minutes ?? "", illness:"none",
    exercise:"", change:"", direction:""};
}
function trainerSelect(name, label, options, value, required = false) {
  return `<label class="field">${label}<select name="${name}" ${required ? "required" : ""}>
    ${required ? '<option value="">Choose one</option>' : ""}
    ${Object.entries(options).map(([key, text]) =>
      `<option value="${escapeHTML(key)}" ${key === value ? "selected" : ""}>${escapeHTML(text)}</option>`).join("")}</select></label>`;
}
function trainerExerciseChoices(session, saved) {
  return Object.fromEntries([["","No specific exercise"], ...(session.exercises ?? []).map(original => {
    const exercise = activeExercises({exercises:[original]},saved)[0];
    return [original.id, exercise.name];
  })]);
}
// Use the real workout controls for pivots. Readiness and swaps still apply
// the same screening, effort caps, and logged-set rules as the workout.
function trainerWorkoutOptions(profile, session, saved, exercises) {
  if (!profile || trainerSafetyHold(profile) || saved.finished ||
      (occupationalCurrent(saved) && saved.occupationalHold)) return "";
  const targeted = profile.barrier === "equipment" || profile.barrier === "movement";
  const target = Object.keys(exercises).find(id => id && exercises[id] === profile.exercise);
  if (targeted && target) {
    const original = session.exercises.find(exercise => exercise.id === target);
    const active = activeExercises({exercises:[original]},saved)[0];
    if (!(state.day === 3 && !furnaceProgram) && target !== "broad-jump" && swaps[target]?.length &&
      displayedSwapChoices(original,active,sessionStyle()).some(
        option => exerciseLogKey(option) !== exerciseLogKey(active))) {
      return `<button type="button" class="button" data-trainer-return="swap" data-trainer-exercise="${escapeHTML(target)}">Review swaps for ${escapeHTML(profile.exercise)}</button>`;
    }
  }
  if (["recovery","time"].includes(profile.barrier) && templateProgram) {
    if (session.rpePicker) return '<button type="button" class="button" data-trainer-return="readiness">Review today’s readiness</button>';
    if (session.rpeBand && session.rpeBand !== "low" && occupationalBand("low", saved) === "low") {
      return '<button type="button" class="button" data-trainer-return="tier">Review the easier option</button>';
    }
  }
  return "";
}
function trainerResponse(entry, session, saved, exercises) {
  if (!entry) return "";
  const {plan, profile} = entry;
  const alternative = plan.alternative;
  const haveAlternative = alternative && alternative.program && trainerState.record.entitlements.includes(alternative.program);
  const inCurrentWorkout = entry.program === trainerProgramId() && entry.sessionKey === trainerKey();
  const tone = ["stop","recovery","plan"].includes(plan.tone) ? plan.tone : profile.barrier === "pain" ? "stop" : profile.barrier === "recovery" ? "recovery" : "plan";
  const status = {stop:"Pause movement",recovery:"Recovery first",plan:"Session guidance"}[tone];
  return `<section class="panel trainer-response" data-coaching-tone="${tone}">
    <p class="trainer-status-label">${status}</p>
    <h2>${inCurrentWorkout ? "Your trainer’s recommendation" : "Your last trainer check-in"}</h2>
    ${inCurrentWorkout ? "" : `<p class="muted">${escapeHTML(trainerPrograms[entry.program])} · ${trainerSessionLabel(entry.sessionKey)}</p>`}
    <p><strong>${escapeHTML(plan.action)}</strong></p>
    <p>${escapeHTML(plan.why)}</p>
    ${plan.steps?.length ? `<div class="trainer-action-card"><h3>Your next steps</h3><ol>${plan.steps.map(step=>`<li>${escapeHTML(step)}</li>`).join("")}</ol></div>` : ""}
    ${plan.evidence ? `<div class="trainer-evidence-card"><h3>From your training log</h3><p>${escapeHTML(plan.evidence)}</p></div>` : ""}
    ${plan.programPriority ? `<p class="trainer-program-priority"><strong>Program priority</strong> ${escapeHTML(plan.programPriority)}</p>` : ""}
    ${plan.next ? `<h3>What to focus on next</h3><p>${escapeHTML(plan.next)}</p>` : ""}
    ${inCurrentWorkout && tone !== "stop" && !trainerSafetyHold(profile) ? trainerWorkoutOptions(tone === "recovery" ? {...profile,barrier:"recovery"} : profile, session, saved, exercises) : ""}
    ${profile.fit === "pivot" && tone !== "stop" && !trainerSafetyHold(profile) && !trainerState.switching ? `<p><button type="button" class="button primary" data-pulse-switch="start">Find my next program — 4 quick questions</button></p>` : ""}
    ${alternative && tone !== "stop" && !trainerSafetyHold(profile) ? (alternative.program
      ? `<h3>Another program to consider</h3><p><strong>${escapeHTML(trainerPrograms[alternative.program])}</strong> · ${escapeHTML(alternative.why)}</p>
      ${haveAlternative ? `<a class="button" href="/programs?p=${encodeURIComponent(alternative.program)}">Open ${escapeHTML(trainerPrograms[alternative.program])}</a>`
        : "<p>Ask your coach about switching. This check-in is saved in your member record for them to review.</p>"}`
      : `<h3>Another program to consider</h3><p>${escapeHTML(alternative.why)}</p>`) : ""}
  </section>`;
}
// Native radio tiles keep keyboard, touch, FormData and API validation aligned.
function pulseChoices(name, legend, choices, selected, required = false, style = "") {
  return `<fieldset class="pulse-group ${style}"><legend>${escapeHTML(legend)}</legend>
    <div class="pulse-grid">${Object.entries(choices).map(([key,label]) =>
      `<label class="pulse-tile" data-choice="${escapeHTML(key)}"><input type="radio" name="${name}" value="${escapeHTML(key)}" ${key === selected ? "checked" : ""} ${required ? "required" : ""}><span>${escapeHTML(label)}</span></label>`).join("")}</div></fieldset>`;
}
const pulseFit = {fits:"Dialed in", tight:"Making it work", pivot:"Need a change"};
const pulseBarrier = {none:"All good",time:"Short on time",recovery:"Low energy",pain:"Pain",illness:"Illness"};
const pulseIllness = {none:"No",above:"Head cold only",below:"Fever, chest, stomach or body aches"};
const pulseOtherBarriers = {equipment:"Equipment",movement:"Movement"};
const pulseGoals = {maintain:"Stay consistent",strength:"Get stronger",time:"Train smarter / shorter",mobility:"Move better"};
const pulseOtherGoals = {muscle:"Build muscle",endurance:"Build endurance",basics:"Master the basics",weight:"Weight management"};
function pulseCheckin(draft, exercises, latest) {
  const fit = draft.fit || "";
  const goal = draft.goal || "maintain";
  const timeOpen = draft.barrier === "time" || goal === "time" || fit === "pivot" || fit === "tight" ||
    draft.minutes == null || draft.minutes === "" || Number(draft.minutes) === 0;
  return `<section class="panel trainer-checkin pulse-panel">
    <div class="pulse-title"><div><p class="pulse-kicker">CGA ATHLETICS / COACHING</p><h2 tabindex="-1" id="trainer-heading">CGA COACH</h2></div><span class="pulse-mark" aria-hidden="true">↗</span></div>
    <p class="pulse-subtitle">${latest ? "Update your check-in" : "Tell us how training is going"} · review your recommendations</p>
    <form id="trainer-checkin" data-session-key="${trainerKey()}">
      <fieldset ${trainerState.pending ? "disabled" : ""}>
        ${pulseChoices("fit","01 / How’s training fitting your life?",pulseFit,fit,true,"pulse-fit")}
        ${pulseChoices("barrier","02 / What’s in the way?",pulseBarrier,draft.barrier || "none",true,"pulse-barriers")}
        <details class="pulse-drawer" ${Object.hasOwn(pulseOtherBarriers,draft.barrier) ? "open" : ""}><summary>MORE BARRIERS</summary>${pulseChoices("barrier","Other barriers",pulseOtherBarriers,draft.barrier,false,"pulse-compact")}</details>
        <div class="pulse-time${timeOpen ? " pulse-time-open" : ""}">
          ${pulseChoices("minutes","Time available",{"0":"No limit","10":"10 min","20":"20 min","30":"30 min","45":"45 min","60":"60 min",...(draft.minutes && ![10,20,30,45,60,0].includes(Number(draft.minutes)) ? {[draft.minutes]:String(draft.minutes) + " min"} : {})},draft.minutes == null || draft.minutes === "" ? "" : String(draft.minutes),false,"pulse-minutes")}
          ${draft.minutes && ![10,20,30,45,60,0].includes(Number(draft.minutes)) ? `<p class="pulse-small">Previous time: ${escapeHTML(draft.minutes)} min. Choose a new duration if needed.</p>` : ""}
          ${draft.minutes == null || draft.minutes === "" ? '<p class="pulse-small">Choose your time available so CGA Coach can match a program.</p>' : ""}
        </div>
        <div class="pulse-pain" role="status">Stop any movement that causes pain. Do not increase effort or load to work through it.</div>
        ${pulseChoices("goal","03 / What do you want next?",pulseGoals,goal,true,"pulse-goals")}
        <details class="pulse-drawer" ${Object.hasOwn(pulseOtherGoals,goal) ? "open" : ""}><summary>MORE GOALS</summary>${pulseChoices("goal","Other goals",pulseOtherGoals,goal,false,"pulse-compact")}</details>
        <div class="pulse-illness">${pulseChoices("illness","04 / Feeling sick? (the “neck check”)",pulseIllness,draft.illness && Object.hasOwn(pulseIllness,draft.illness) ? draft.illness : "none",true,"pulse-illness")}</div>
        <details class="pulse-drawer" ${draft.focus !== "none" || draft.exercise || draft.change || draft.direction ? "open" : ""}>
          <summary>+ ADD DETAIL <span>OPTIONAL</span></summary>
          ${pulseChoices("focus","Training focus",trainerFocus,draft.focus || "none",false,"pulse-compact")}
          <details class="pulse-drawer pulse-exercise" ${draft.exercise ? "open" : ""}><summary>Flag an exercise</summary>
            ${pulseChoices("exercise","Current workout",exercises,draft.exercise || "",false,"pulse-compact")}
          </details>
          <label class="field">Change for today<textarea name="change" rows="2" maxlength="500" placeholder="Optional">${escapeHTML(draft.change)}</textarea></label>
          <label class="field">Next block note<textarea name="direction" rows="2" maxlength="500" placeholder="Optional">${escapeHTML(draft.direction)}</textarea></label>
        </details>
        <div class="pulse-actions"><button type="submit" class="button primary pulse-apply" ${trainerState.pending ? "disabled" : ""}>${trainerState.pending ? "SAVING…" : "APPLY &amp; REVIEW SESSION"} <span aria-hidden="true">→</span></button>
          <a class="pulse-skip" href="${trainerHash("workouts")}">Skip · back to workout</a>
        </div>
      </fieldset>
      <p class="status pulse-status" aria-live="polite">${escapeHTML(trainerState.error || trainerState.saved)}</p>
    </form>
  </section>`;
}
// ---- Switch programs with the PT (Jason, 2026-12-18) -------------------------
// A member who tells the PT they want a different program — mid-program or
// not — gets the same four finder questions as /programs/find, one at a
// time, then a best fit and two alternatives (cgaProgramMatch.quickMatch,
// the one shared engine). One tap switches; the current program's history
// stays saved and comes back when they return to it. Nothing switches until
// the member taps; a program they don't hold says to ask the coach.
const pulseSwitchSteps = [
  ["goal", "What do you want from your next program?"],
  ["experience", "How much lifting have you done?"],
  ["equipment", "Where will you train?"],
  ["time", "How much time do you have each week?"]
];
function pulseSwitchStart() {
  // About you (mandate §1): answers the member already gave are not asked
  // again — the finder starts at the first question the profile can't answer.
  const known = typeof cgaAboutFinderAnswers === "function" ? cgaAboutFinderAnswers() : null;
  const answers = {};
  for (const [key] of pulseSwitchSteps) {
    const value = known?.[key];
    const valid = cgaProgramMatch.FINDER[key]?.some(([option]) => option === value) || (key === "equipment" && value === "home_gym");
    if (value && valid) answers[key] = value; else break;
  }
  trainerState.switching = {step:Object.keys(answers).length, answers, fromProfile:Object.keys(answers).length > 0};
}
function pulseSwitchProgramCard(id, best, current) {
  const held = (trainerState.record?.entitlements ?? []).includes(id);
  const detail = cgaProgramMatch.DETAILS[id];
  const trained = (trainerState.record?.workouts ?? []).some(workout => workout.program === id && workout.kind === "workout");
  const name = cgaProgramMatch.PROGRAMS[id]?.name ?? trainerPrograms[id] ?? id;
  const action = id === current ? `<p class="pulse-small"><strong>You’re already training this one.</strong> Stay the course, or pick another below.</p>`
    : previewActive() ? `<p class="pulse-small">Preview — switching is off here.</p>`
    : held ? `<a class="button ${best ? "primary" : ""}" data-pulse-switch-to="${escapeHTML(id)}" href="/programs?p=${encodeURIComponent(id)}">Switch to ${escapeHTML(name)}</a>
        <p class="pulse-small">${trained ? "You’ve trained this before — you’ll pick up right where you left off." : "You’ll start at week 1 of this program."}</p>`
    : `<p class="pulse-small">This program isn’t switched on for your account yet — ask Jason to add it.</p>`;
  return `<div class="pulse-switch-card${best ? " best" : ""}">
    ${best ? '<p class="pulse-kicker">BEST FIT FOR YOU</p>' : ""}
    <h3>${escapeHTML(name)}</h3>
    <p>${escapeHTML(cgaProgramMatch.PROGRAMS[id]?.summary ?? "")}</p>
    ${detail ? `<p class="pulse-small">${escapeHTML(detail.level)} · ${escapeHTML(detail.week)} · ${escapeHTML(detail.minutes)} · ${escapeHTML(detail.equipment)}</p>` : ""}
    ${action}
  </div>`;
}
function pulseSwitchHTML() {
  const flow = trainerState.switching;
  const current = trainerProgramId();
  if (trainerSwitchHeld()) {
    const latest = trainerState.record?.checkins?.[0];
    const heldByPain = latest?.profile?.barrier === "pain";
    return `<section class="panel pulse-switch-entry pulse-switch-held">
      <p class="pulse-kicker">CHANGE PROGRAMS</p>
      <p>${heldByPain ? "Changing programs is paused while you report pain." : "Changing programs is paused while you are unwell."} A new check-in that clears this hold brings the change-programs option back.</p>
    </section>`;
  }
  if (!flow) {
    return `<section class="panel pulse-switch-entry">
      <p class="pulse-kicker">CHANGE PROGRAMS</p>
      <p>Want a different program — even partway through this one? Answer 4 quick questions and CGA Coach will help you find a good fit. Your history here stays saved.</p>
      <button type="button" class="button" data-pulse-switch="start">I want to switch programs</button>
    </section>`;
  }
  if (flow.step < pulseSwitchSteps.length) {
    const [key, question] = pulseSwitchSteps[flow.step];
    return `<section class="panel pulse-switch" aria-live="polite">
      <p class="pulse-kicker">FIND YOUR NEXT PROGRAM · ${flow.step + 1} OF ${pulseSwitchSteps.length}</p>
      ${flow.fromProfile ? '<p class="pulse-small">Earlier answers come from <a href="#about">About you</a>.</p>' : ""}
      <h2 tabindex="-1" id="pulse-switch-heading">${escapeHTML(question)}</h2>
      <div class="pulse-grid pulse-switch-options">${cgaProgramMatch.FINDER[key].map(([value, label]) =>
        `<button type="button" class="pulse-tile" data-pulse-switch-answer="${escapeHTML(key)}" data-value="${escapeHTML(value)}">${escapeHTML(label)}</button>`).join("")}</div>
      <div class="pulse-actions">${flow.step ? '<button type="button" class="pulse-skip" data-pulse-switch="back">← Back</button>' : ""}
        <button type="button" class="pulse-skip" data-pulse-switch="cancel">Keep my current program</button></div>
    </section>`;
  }
  const result = cgaProgramMatch.quickMatch(flow.answers, trainerMatchContext());
  if (!result.ok) { trainerState.switching = {step:0, answers:{}}; return pulseSwitchHTML(); }
  const currentName = trainerPrograms[current] ?? current;
  return `<section class="panel pulse-switch" aria-live="polite">
    <p class="pulse-kicker">CGA COACH RECOMMENDATION</p>
    <h2 tabindex="-1" id="pulse-switch-heading">${result.program === current ? "You’re in the right program" : "Here’s your next program"}</h2>
    <ul class="reasons">${result.reasons.map(reason => `<li>${escapeHTML(reason)}</li>`).join("")}</ul>
    ${pulseSwitchProgramCard(result.program, true, current)}
    ${result.missingLimitations ? `<div class="pulse-switch-limits"><h3>One more answer needed</h3>
      <p>Tell us if you have any areas to work around. Choose None if none apply.</p>
      <div class="pulse-grid pulse-switch-options">${[["none","None"],["lower_back","Lower back"],["knee","Knee"],["shoulder","Shoulder"],["hip","Hip"],["other","Other"]].map(([value, label]) =>
        `<button type="button" class="pulse-tile" data-pulse-switch-answer="limitations" data-value="${escapeHTML(value)}">${escapeHTML(label)}</button>`).join("")}</div></div>` : ""}
    ${result.alternatives.length ? `<h3>Also a good fit</h3>
    ${result.alternatives.map(id => pulseSwitchProgramCard(id, false, current)).join("")}` : ""}
    <p class="pulse-small">Switching keeps everything you logged in ${escapeHTML(currentName)} — come back any time from “My programs” and it picks up where you left off. Your daily check-in, safety screening and effort limits work the same in every program.</p>
    <div class="pulse-actions"><button type="button" class="pulse-skip" data-pulse-switch="restart">Answer again</button>
      <button type="button" class="pulse-skip" data-pulse-switch="cancel">Keep my current program</button></div>
  </section>`;
}

function renderTrainer() {
  if (previewActive()) trainerState.record ??= {checkins:[], workouts:[], entitlements:[]};
  if (!trainerState.record) {
    if (!trainerState.loading && !trainerState.error) trainerLoad();
    return `<section class="panel"><h2>CGA Coach</h2><p role="status">${escapeHTML(trainerState.error || "Loading your training record…")}</p>
      ${trainerState.error ? "" : globalThis.cgaInteractions?.skeleton(["line","card","title","line","line","button"]) ?? ""}
      ${trainerState.error ? '<button class="button" type="button" data-trainer-retry>Try again</button>' : ""}</section>`;
  }
  const context = `${trainerProgramId()}:${trainerKey()}`;
  if (trainerState.context !== context) {
    trainerState.context = context;
    trainerState.draft = trainerFormDefaults();
    if (trainerState.quick?.context!==context) trainerState.quick=null;
    trainerState.requestId = "";
    trainerState.saved = "";
    trainerState.error = "";
  }
  const latest = trainerState.record.checkins[0];
  const saved = currentRecord();
  const session = getSession(state.week, state.day, saved);
  const exercises = trainerExerciseChoices(session, saved);
  trainerApplyQuick(exercises);
  const draft = trainerState.draft;
  const cycle = cgaCycleOf(state.week) + 1;
  const cycleWeek = state.week % CGA_CYCLE_WEEKS + 1;
  const finished = trainerState.record.workouts.filter(workout => workout.program === trainerProgramId() &&
    workout.kind === "workout" && cgaCycleOf(Number(workout.key.split("-")[0])) + 1 === cycle).length;
  const tempoToday = (session.exercises ?? []).filter(exercise => exercise.tempo);
  const pulseToday = `<details class="panel pulse-today" aria-label="CGA Coach today">
      <summary class="pulse-kicker">COACH TODAY · how your plan adapts</summary>
      <p>${saved.band ? `Readiness band <strong>${escapeHTML(String(saved.band).toUpperCase())}</strong> is steering today's dose. ` : "Complete today's check-in in the workout to see your training level. "}${saved.occupationalTier ? `Occupational fatigue tier ${escapeHTML(String(saved.occupationalTier))} is factored into effort caps. ` : ""}${tempoToday.length ? `Tempo work today: ${tempoToday.map(exercise => escapeHTML(exercise.name) + " (" + escapeHTML(String(exercise.tempo)) + ")").join(", ")} — follow the Tempo Line and log only reps that met the tempo. ` : "No tempo prescription today; tempo tools appear on any template when a set prescribes one. "}Effort is adaptive: log honest RPE, and CGA Coach recommends load, swap, recovery or progression changes for your review — nothing changes your program until you approve it.</p>
      <p class="pulse-small">Recovery first when energy is low or pain is present. Progressive overload stays small and earned: full-tempo, pain-free sets at or below the effort cap before load goes up.</p>
    </details>`;
  // Keep the program finder focused while it is in progress.
  if (trainerState.switching) return `<div class="trainer-layout pulse-layout">${pulseSwitchHTML()}</div>`;
  return `<div class="trainer-layout pulse-layout">
    ${trainerState.saved ? trainerResponse(latest,session,saved,exercises) : ""}
    ${trainerQuickHelpHTML(session,saved,exercises)}
    ${pulseCheckin(draft,exercises,latest)}
    ${pulseSwitchHTML()}
    ${pulseToday}
    <details class="panel pulse-telemetry"><summary><span>TRAINING STATUS</span><span>BLOCK ${cycle} / WK ${cycleWeek}</span></summary>
      <p>${escapeHTML(trainerPrograms[trainerProgramId()])} · ${finished} finished in this block · Week ${cycleWeek} of ${CGA_CYCLE_WEEKS}</p>
    </details>
    ${!trainerState.saved && latest ? `<details class="panel pulse-drawer"><summary>LAST RECOMMENDATION</summary>${trainerResponse(latest,session,saved,exercises)}</details>` : ""}
    <details class="panel trainer-history pulse-drawer"><summary>TRAINING RECORD</summary>${trainerHistoryHTML(trainerState.record,escapeHTML)}</details>
  </div>`;
}

function trainerFormValue(form) {
  const values = Object.fromEntries(new FormData(form));
  // Keep the existing server contract, including empty optional values.
  const illness = Object.hasOwn(pulseIllness, values.illness) ? values.illness : "none";
  return {fit:"",barrier:"none",focus:"none",goal:"maintain",minutes:"",illness:"none",exercise:"",change:"",direction:"",...values, illness};
}
async function trainerSave(form) {
  if (trainerState.pending) return;
  trainerState.draft = trainerFormValue(form);
  trainerState.pending = true;
  trainerState.error = "";
  trainerState.saved = "";
  trainerState.requestId ||= crypto.randomUUID();
  const draft = trainerState.draft;
  const [week, day] = form.dataset.sessionKey.split("-").map(Number);
  const workout = recordFor(week,day);
  const original = draft.exercise && getSession(week,day,workout).exercises.find(exercise => exercise.id === draft.exercise);
  const performed = original && activeExercises({exercises:[original]},workout)[0];
  const entry = {...draft, minutes:trainerMinutesAnswer(draft.minutes), program:trainerProgramId(),
    sessionKey:form.dataset.sessionKey, id:trainerState.requestId,
    exerciseKey:performed ? exerciseLogKey(performed) : "",
    exercise:performed ? performed.name : ""};
  trainerRefresh();
  try {
    if (previewActive()) {
      const plan = trainerPlan(entry, entry.program, [], trainerMatchContext());
      trainerState.record.checkins.unshift({id:entry.id, program:entry.program,
        sessionKey:entry.sessionKey, date:new Date().toISOString(), profile:entry, plan});
      trainerState.saved = "Preview check-in recorded here.";
      trainerState.quick=null;
      trainerState.requestId = "";
      return;
    }
    const response = await fetch("/api/trainer",{method:"POST",headers:{"Content-Type":"application/json",...journalContextHeaders()},
      body:JSON.stringify(entry)});
    if (!response.ok) {
      if (response.status === 409) throw new Error("Open the assigned program again before saving.");
      throw new Error("Couldn’t save your check-in. Try again.");
    }
    trainerState.record = await response.json();
    trainerState.saved = "Check-in saved.";
    trainerState.quick=null;
    trainerState.requestId = "";
  } catch (error) {
    trainerState.error = error instanceof TypeError ? "Couldn’t save your check-in. Check your connection and try again." : error.message;
  } finally {
    trainerState.pending = false;
    trainerRefresh();
    if (activeTab() === "trainer" && trainerState.saved) {
      const heading = document.querySelector(".trainer-response h2");
      if (heading) { heading.tabIndex = -1; heading.focus(); }
    }
  }
}
function trainerShowWorkout(button) {
  const action = button.dataset.trainerReturn;
  const id = button.dataset.trainerExercise;
  cgaFullWorkout = true;
  cgaLookBack = false;
  cgaFinishing = false;
  if (id) openSwapFolds.add(`${trainerKey()}:${id}`);
  window.addEventListener("hashchange", () => {
    if (activeTab() !== "workouts") return;
    const target = action === "swap" ? view.querySelector(`[data-swap-fold="${CSS.escape(id)}"]`)
      : action === "tier" ? view.querySelector("[data-rpe-band='low']")
      : view.querySelector(".cga-checkin h3");
    if (!target) return;
    for (let panel = target.closest("details"); panel; panel = panel.parentElement.closest("details")) panel.open = true;
    if (target.tagName !== "BUTTON") target.tabIndex = -1;
    target.focus();
    target.scrollIntoView?.({block:"center"});
  }, {once:true});
  location.hash = "workouts";
}
function trainerBind(root) {
  if (previewActive()) document.querySelector('.pulse-pt-bubble')?.setAttribute("href", trainerHash("trainer"));
  root.addEventListener("submit", event => {
    if (event.target.id !== "trainer-checkin") return;
    event.preventDefault();
    trainerSave(event.target);
  });
  root.addEventListener("input", event => {
    if (event.target.form?.id !== "trainer-checkin" || trainerState.pending) return;
    trainerState.draft = trainerFormValue(event.target.form);
    trainerState.requestId = "";
  });
  root.addEventListener("click", event => {
    if (event.target.closest("[data-trainer-retry]")) { trainerLoad(); trainerRefresh(); }
    const quickControl=event.target.closest("[data-trainer-quick]");
    if (quickControl) { trainerOpenQuickCoach(quickControl.dataset.trainerQuick); document.querySelector(".cga-quick-answer")?.scrollIntoView?.({block:"nearest"}); return; }
    const switchControl = event.target.closest("[data-pulse-switch]");
    const switchAnswer = event.target.closest("[data-pulse-switch-answer]");
    if (switchControl || switchAnswer) {
      const command = switchControl?.dataset.pulseSwitch;
      if (command === "start" || command === "restart") pulseSwitchStart();
      else if (command === "cancel") trainerState.switching = null;
      else if (command === "back" && trainerState.switching) trainerState.switching.step = Math.max(0, trainerState.switching.step - 1);
      else if (switchAnswer && trainerState.switching) {
        trainerState.switching.answers[switchAnswer.dataset.pulseSwitchAnswer] = switchAnswer.dataset.value;
        trainerState.switching.step++;
      }
      trainerRefresh();
      const heading = document.getElementById("pulse-switch-heading") ?? document.querySelector(".pulse-switch-entry button");
      heading?.focus?.();
      heading?.scrollIntoView?.({block:"start"});
      return;
    }
    const button = event.target.closest("[data-trainer-return]");
    if (button) trainerShowWorkout(button);
  });
}

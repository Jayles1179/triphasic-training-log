const trainerState = {record:null, draft:null, context:"", pending:false, loading:false, error:"", saved:"", requestId:""};
const trainerProgramId = () => document.querySelector('meta[name="program-id"]').content;
const trainerKey = () => keyFor(state.week, state.day);

function trainerHash(tab) {
  return (previewActive() ? escapeHTML(location.pathname + location.search) : "") + "#" + tab;
}
function trainerWorkoutLink(inFocus = false) {
  const href = trainerHash("trainer");
  return inFocus ? `<a class="trainer-in-workout" href="${href}">Personal Trainer</a>` :
    `<a class="trainer-workout-link" href="${href}">Personal Trainer <span>Adjust today or plan ahead</span></a>`;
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
    const response = await fetch("/api/trainer", {cache:"no-store"});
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
function trainerFormDefaults() {
  const latest = trainerState.record?.checkins[0]?.profile ?? {};
  return {fit:latest.fit ?? "", barrier:"none", focus:latest.focus ?? "none",
    goal:latest.goal ?? "", minutes:latest.minutes || "", exercise:"", change:"", direction:""};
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
  if (!profile || profile.barrier === "pain" || saved.finished ||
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
  const haveAlternative = alternative && trainerState.record.entitlements.includes(alternative.program);
  const inCurrentWorkout = entry.program === trainerProgramId() && entry.sessionKey === trainerKey();
  return `<section class="panel trainer-response">
    <h2>${inCurrentWorkout ? "Your trainer’s recommendation" : "Your last trainer check-in"}</h2>
    ${inCurrentWorkout ? "" : `<p class="muted">${escapeHTML(trainerPrograms[entry.program])} · ${trainerSessionLabel(entry.sessionKey)}</p>`}
    <p><strong>${escapeHTML(plan.action)}</strong></p>
    <p>${escapeHTML(plan.why)}</p>
    ${plan.evidence ? `<p class="muted">${escapeHTML(plan.evidence)}</p>` : ""}
    ${plan.next ? `<h3>What to focus on next</h3><p>${escapeHTML(plan.next)}</p>` : ""}
    ${inCurrentWorkout ? trainerWorkoutOptions(profile, session, saved, exercises) : ""}
    ${alternative ? `<h3>Another program to consider</h3><p><strong>${escapeHTML(trainerPrograms[alternative.program])}</strong> · ${escapeHTML(alternative.why)}</p>
      ${haveAlternative ? `<a class="button" href="/programs?p=${encodeURIComponent(alternative.program)}">Open ${escapeHTML(trainerPrograms[alternative.program])}</a>`
        : "<p>Ask your coach about switching. This check-in is saved in your member record for them to review.</p>"}` : ""}
  </section>`;
}
function renderTrainer() {
  if (previewActive()) trainerState.record ??= {checkins:[], workouts:[], entitlements:[]};
  if (!trainerState.record) {
    if (!trainerState.loading && !trainerState.error) trainerLoad();
    return `<section class="panel"><h2>Personal Trainer</h2><p role="status">${escapeHTML(trainerState.error || "Loading your training record…")}</p>
      ${trainerState.error ? '<button class="button" type="button" data-trainer-retry>Try again</button>' : ""}</section>`;
  }
  const context = `${trainerProgramId()}:${trainerKey()}`;
  if (trainerState.context !== context) {
    trainerState.context = context;
    trainerState.draft = trainerFormDefaults();
    trainerState.requestId = "";
    trainerState.saved = "";
    trainerState.error = "";
  }
  const latest = trainerState.record.checkins[0];
  const saved = currentRecord();
  const session = getSession(state.week, state.day, saved);
  const exercises = trainerExerciseChoices(session, saved);
  const draft = trainerState.draft;
  const cycle = cgaCycleOf(state.week) + 1;
  const cycleWeek = state.week % CGA_CYCLE_WEEKS + 1;
  const finished = trainerState.record.workouts.filter(workout => workout.program === trainerProgramId() &&
    workout.kind === "workout" && cgaCycleOf(Number(workout.key.split("-")[0])) + 1 === cycle).length;
  return `<div class="trainer-layout"><section class="panel trainer-checkin">
    <h2 tabindex="-1" id="trainer-heading">Personal Trainer</h2>
    <p class="muted">${escapeHTML(trainerPrograms[trainerProgramId()])} · Block ${cycle} · Week ${cycleWeek} of ${CGA_CYCLE_WEEKS} · ${finished} finished</p>
    ${cycleWeek === CGA_CYCLE_WEEKS ? "<p>As you finish this block, tell me what to carry over and what to change for the next one.</p>" :
      "<p>Tell me how training fits your life and where you want to go next.</p>"}
  </section>
  ${trainerResponse(latest,session,saved,exercises)}
  <section class="panel trainer-checkin"><h2>${latest ? "Update your check-in" : "Your first check-in"}</h2>
    <form id="trainer-checkin" data-session-key="${trainerKey()}">
      <fieldset ${trainerState.pending ? "disabled" : ""}>
      ${trainerSelect("fit","How does this program fit your life right now?",trainerFit,draft.fit,true)}
      <div class="trainer-fields">
        ${trainerSelect("barrier","What’s getting in the way?",trainerBarrier,draft.barrier)}
        <label class="field">Minutes available <small>Optional</small><input name="minutes" type="number" min="1" max="240" inputmode="numeric" value="${escapeHTML(draft.minutes)}"></label>
        ${trainerSelect("focus","What would you like to work on?",trainerFocus,draft.focus)}
        ${trainerSelect("exercise","An exercise from this workout",exercises,draft.exercise)}
      </div>
      <label class="field">What would you change? <small>Optional</small><textarea name="change" rows="2" maxlength="500" placeholder="An exercise, muscle group, or part of the workout">${escapeHTML(draft.change)}</textarea></label>
      ${trainerSelect("goal","What do you want from your next block?",trainerGoals,draft.goal,true)}
      <label class="field">Anything else to plan for? <small>Optional</small><textarea name="direction" rows="2" maxlength="500" placeholder="A goal, schedule change, or something to keep">${escapeHTML(draft.direction)}</textarea></label>
      <p class="muted">${previewActive() ? "Practice check-ins stay in this preview."
      : "Your check-in is saved with your workouts. You and your CGA coach can review it."}</p>
      <div class="actions"><button type="submit" class="button primary" ${trainerState.pending ? "disabled" : ""}>${trainerState.pending ? "Saving…" : "Save and get guidance"}</button>
      <a class="button" href="${trainerHash("workouts")}">Back to workout</a></div>
      </fieldset>
      <p class="status" aria-live="polite">${escapeHTML(trainerState.error || trainerState.saved)}</p>
    </form>
  </section>
  <section class="panel trainer-history"><h2>Your training record</h2>${trainerHistoryHTML(trainerState.record,escapeHTML)}</section></div>`;
}

function trainerFormValue(form) {
  return Object.fromEntries(new FormData(form));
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
  const entry = {...draft, minutes:Number(draft.minutes || 0), program:trainerProgramId(),
    sessionKey:form.dataset.sessionKey, id:trainerState.requestId,
    exerciseKey:performed ? exerciseLogKey(performed) : "",
    exercise:performed ? performed.name : ""};
  trainerRefresh();
  try {
    if (previewActive()) {
      const plan = trainerPlan(entry, entry.program, []);
      trainerState.record.checkins.unshift({id:entry.id, program:entry.program,
        sessionKey:entry.sessionKey, date:new Date().toISOString(), profile:entry, plan});
      trainerState.saved = "Preview check-in recorded here.";
      trainerState.requestId = "";
      return;
    }
    const response = await fetch("/api/trainer", {method:"POST", headers:{"Content-Type":"application/json"},
      body:JSON.stringify(entry)});
    if (!response.ok) {
      if (response.status === 409) throw new Error("Open the assigned program again before saving.");
      throw new Error("Couldn’t save your check-in. Try again.");
    }
    trainerState.record = await response.json();
    trainerState.saved = "Check-in saved.";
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
  if (previewActive()) document.querySelector('[data-tab="trainer"]')?.setAttribute("href", trainerHash("trainer"));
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
    const button = event.target.closest("[data-trainer-return]");
    if (button) trainerShowWorkout(button);
  });
}

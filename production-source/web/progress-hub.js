// My Progress hub (Issue #178): weekly goal, metric cards, strength trends,
// muscle coverage map, training calendar, coach insights and an opt-in
// share card, at the top of the existing My progress destination.
//
// Everything here is DERIVED from the member's own journal (state.sessions,
// synced to their D1 training_logs row, served only to their signed-in
// session) through stats.js, so it obeys the owner-approved counting rules
// there: completed sets only, per-hand dumbbell loads x2, unilateral sets
// as logged, bodyweight/timed/explosive work outside tonnage, each session
// key counted once. Nothing here writes to the journal, calls an AI service
// or sends data anywhere. Aggregates are cached per journal snapshot: the
// cache key is the journal's own serialized sessions, so any edit, delete
// or completion produces a new key (invalidation without bookkeeping).
//
// Muscle coverage is TRAINING EXPOSURE against the program's planned sets
// for the plan week: a primary muscle counts a completed set as 1, a
// secondary muscle as 0.5. It is never measured activation and never a
// recovery estimate. Exercises no rule maps are listed as "not mapped".

// ---- Exercise -> muscle mapping (documented, first matching rule wins) ----
const HUB_MUSCLES = [
  ["chest", "Chest"], ["shoulders", "Shoulders"], ["upperBack", "Upper back"], ["lats", "Lats"],
  ["biceps", "Biceps"], ["triceps", "Triceps"], ["core", "Core"], ["glutes", "Glutes"],
  ["quads", "Quads"], ["hamstrings", "Hamstrings"], ["calves", "Calves"]
];
const HUB_MUSCLE_NAME = Object.fromEntries(HUB_MUSCLES);
// [pattern, primary muscles, secondary muscles]; primary null = conditioning
// or mobility work that is deliberately not a muscle-group target.
const HUB_MUSCLE_RULES = [
  [/\b(walk|walking|run|jog|spin|ride|bike|zone 2|sprints?|intervals|norwegian|aerobic|treadmill|engine|recovery|mobility|flow|rowing|rower|stretch)\b|run–walk|\+ row\b|row \+|easy row|steady row|thoracic|ankle|quadruped shoulder|circles|cross-body reach|trunk rotation|extra work day/i, null, []],
  [/calf|heel raise|toe raise|shin raise|dorsiflexion/i, ["calves"], []],
  [/thruster/i, ["quads", "shoulders"], ["glutes", "triceps"]],
  [/jerk|push press/i, ["shoulders", "triceps"], ["quads", "glutes"]],
  [/clean|snatch|high pull/i, ["glutes", "hamstrings"], ["quads", "upperBack", "shoulders"]],
  [/chest (throw|pass)|plyo push/i, ["chest", "triceps"], ["shoulders"]],
  [/slam|overhead throw|wall throw/i, ["core", "lats"], ["shoulders"]],
  [/jump|\bhops?\b|bound|pogo|skater|and stick|snap-down|step taps|knee drive|hip snap|wall drive|arm drive|fast .*march|step-overs|side steps/i, ["quads", "glutes"], ["calves"]],
  [/nordic|hamstring curl|leg curl|hamstring walkout|heel-dig/i, ["hamstrings"], ["glutes"]],
  [/deadlift|\brdl\b|romanian|good morning|pull-through|swing|hip hinge|rack pull|block pull|back extension|hip extension/i, ["hamstrings", "glutes"], ["upperBack", "core"]],
  [/bridge|hip thrust|frog pump|kickback|abduction|glute|clam/i, ["glutes"], ["hamstrings"]],
  [/squat|sit-to-stand|lunge|step-up|leg press|wall sit/i, ["quads", "glutes"], ["hamstrings", "core"]],
  [/pike push|overhead press|shoulder press|landmine press|(single|one)-arm (cable |db |dumbbell |wall )?press|wall press/i, ["shoulders", "triceps"], ["core"]],
  [/close-grip|pushdown|floor extension|skull|dips/i, ["triceps"], ["chest", "shoulders"]],
  [/pullover/i, ["lats"], ["chest"]],
  [/rear-delt|reverse fly|face pull|pull-apart|[ytw] raise|snow angel|scapular|retraction/i, ["upperBack"], ["shoulders"]],
  [/\brow\b/i, ["upperBack", "lats"], ["biceps"]],
  [/\bbench\b|push-up|floor press|chest press|incline press|pin press|board press|cable press|\bfly\b|burpee/i, ["chest", "triceps"], ["shoulders"]],
  [/lateral raise/i, ["shoulders"], []],
  [/pull-up|chin-up|pulldown/i, ["lats"], ["biceps", "upperBack"]],
  [/curl/i, ["biceps"], []],
  [/plank|dead bug|bird dog|crunch|rollout|knee raise|knee tuck|leg raise|hollow|mountain climber|bear crawl|heel tap|sit-up|twist|reach-through|pallof|chop|cable lift|medicine-ball lift|rotation|anti-|supine .*march|toe tap/i, ["core"], []],
  [/carry|hold\b|suitcase march/i, ["core"], ["upperBack", "shoulders"]],
  [/balance|stance|weight shift|single-leg .*reach/i, ["glutes"], ["core"]],
  [/scoop|toss/i, ["glutes", "core"], ["shoulders"]],
  [/\bmarch\b/i, ["core"], []],
  [/squeeze/i, ["glutes"], []]
];
function hubMuscleMap(name) {
  const text = String(name ?? "");
  for (const [pattern, primary, secondary] of HUB_MUSCLE_RULES) {
    if (pattern.test(text)) return primary ? {primary, secondary, conditioning: false} : {primary: [], secondary: [], conditioning: true};
  }
  return null;
}

// ---- Small pure helpers ----------------------------------------------------
const hubEscape = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const hubLb = value => Math.round(value).toLocaleString("en-US") + " lb";
const HUB_DAY_MS = 86400000;
// The member-local calendar date of an ISO timestamp, as YYYY-MM-DD.
function hubLocalDay(iso, tzOffsetMinutes) {
  const date = new Date(iso);
  if (!Number.isFinite(date.getTime())) return null;
  const offset = Number.isFinite(tzOffsetMinutes) ? tzOffsetMinutes : date.getTimezoneOffset();
  const local = new Date(date.getTime() - offset * 60000);
  return local.toISOString().slice(0, 10);
}

// Weekly goal, adapted to readiness, occupational fatigue and planned
// recovery. It only ever eases (never raises the target to make up for a
// missed session) and never exceeds the program's own days per week.
function hubWeeklyGoal({base, programDays, sessionsInWeek, deload, done}) {
  const cap = Math.max(1, Math.min(programDays || base || 1, 7));
  let target = Math.max(1, Math.min(base || 1, cap));
  const reasons = [];
  if (deload) { target = Math.max(1, target - 1); reasons.push("planned recovery week"); }
  const records = sessionsInWeek ?? [];
  const lowReadiness = records.some(record => String(record?.band ?? "").toLowerCase() === "low" ||
    (record?.preFlight?.skipped === false && Number(record.preFlight.readiness_score) <= 4));
  const occupational = records.some(record => Number(record?.occupationalTier) >= 3 || record?.occupationalHold);
  if (!deload && (lowReadiness || occupational)) {
    target = Math.max(1, target - 1);
    reasons.push(occupational ? "high work fatigue this week" : "low readiness this week");
  }
  const met = done >= target;
  return {target, base: Math.max(1, Math.min(base || 1, cap)), done, met, adjusted: target !== Math.max(1, Math.min(base || 1, cap)),
    reasons, percent: Math.min(100, Math.round(done / target * 100))};
}

// Consecutive plan weeks meeting their (adapted) goal, ending at the latest
// week with training, or the week before while that week is underway. A
// planned recovery week below its goal neither breaks nor extends the run.
function hubConsistency(weekGoals, latestWeek) {
  if (latestWeek == null) return 0;
  let week = weekGoals.get(latestWeek)?.met ? latestWeek : latestWeek - 1;
  let streak = 0;
  while (week >= 0) {
    const goal = weekGoals.get(week);
    if (goal?.met) streak++;
    else if (!goal?.deload) break;
    week--;
  }
  return streak;
}

// Average of valid logged working-set RPEs (1-10, completed sets only)
// with its sample size and the planned caps it sat against.
function hubEffort(sessions) {
  let total = 0, count = 0;
  for (const session of sessions) { total += session.rpeTotal; count += session.rpeCount; }
  return {avg: count ? Math.round(total / count * 10) / 10 : null, count};
}

// Strength trend points for one performed exercise within a window.
function hubStrengthSeries(progressItem, sinceIso) {
  return (progressItem?.points ?? []).filter(point => point.estimate != null && (!sinceIso || point.at >= sinceIso))
    .map(point => ({at: point.at, session: point.session, estimate: point.estimate, bestSet: point.bestSet}));
}

// Muscle exposure for one plan week: planned sets (from the program's
// prescription) and completed sets per muscle group.
function hubMuscleCoverage(planned, completed) {
  const groups = Object.fromEntries(HUB_MUSCLES.map(([id]) => [id, {planned: 0, done: 0}]));
  const unmapped = new Set();
  const add = (field, name, sets) => {
    const map = hubMuscleMap(name);
    if (!map) { if (sets > 0) unmapped.add(name); return; }
    for (const id of map.primary) groups[id][field] += sets;
    for (const id of map.secondary) groups[id][field] += sets * 0.5;
  };
  for (const {name, sets} of planned) add("planned", name, sets);
  for (const {name, sets} of completed) add("done", name, sets);
  for (const group of Object.values(groups)) {
    group.planned = Math.round(group.planned * 10) / 10;
    group.done = Math.round(group.done * 10) / 10;
    group.ratio = group.planned > 0 ? Math.min(1, group.done / group.planned) : null;
  }
  return {groups, unmapped: [...unmapped].sort()};
}

// ---- Browser view state (presentation only, never stored in the journal) --
let hubWeek = null;          // plan week shown; null = the current plan week
let hubLift = null;          // performed-exercise key for the strength chart
let hubRange = "12w";        // strength chart window
const HUB_RANGES = [["4w", "4 weeks", 28], ["12w", "12 weeks", 84], ["all", "All time", null]];
let hubCache = {key: null, value: null};

function hubProgramDays() { return typeof days !== "undefined" && Array.isArray(days) ? days.length : 3; }
function hubWeekCount() { return typeof weeks !== "undefined" && Array.isArray(weeks) ? weeks.length : 1; }
function hubWeekLabel(week) { return typeof cgaWeekLabel === "function" ? cgaWeekLabel(week) : "Week " + (week + 1); }
function hubCapped() { return typeof dashCapped === "function" && dashCapped(); }
function hubBaseTarget() {
  const fallback = typeof MOMENTUM_WEEKLY_TARGET !== "undefined" ? MOMENTUM_WEEKLY_TARGET : 2;
  return typeof cgaAboutWeeklyTarget === "function" ? cgaAboutWeeklyTarget(fallback) : fallback;
}

// Everything the hub shows, computed once per journal snapshot and view.
function hubAggregate(sessions, week) {
  const key = JSON.stringify(sessions ?? {}) + "|" + week + "|" + hubBaseTarget() + "|" + (typeof programMeta !== "undefined" ? programMeta.program : "");
  if (hubCache.key === key) return hubCache.value;
  const ctx = statsDefaultContext();
  const history = statsHistory(sessions, ctx);
  const progress = statsExerciseProgress(history);
  const recordsFor = (week) => Object.entries(sessions ?? {}).filter(([k, r]) => /^\d+-\d+$/.test(k) && Number(k.split("-")[0]) === week).map(([, r]) => r);
  const perWeek = new Map();
  for (const session of history) (perWeek.get(session.week) ?? perWeek.set(session.week, []).get(session.week)).push(session);
  const goalFor = w => ({...hubWeeklyGoal({base: hubBaseTarget(), programDays: hubProgramDays(), sessionsInWeek: recordsFor(w),
    deload: ctx.isDeloadWeek(w, {}) || ctx.phaseStyle(w) === "unloading", done: (perWeek.get(w) ?? []).length}),
    deload: ctx.isDeloadWeek(w, {}) || ctx.phaseStyle(w) === "unloading"});
  const weekGoals = new Map();
  const latest = history.length ? Math.max(...history.map(s => s.week)) : null;
  for (let w = 0; w <= Math.max(latest ?? 0, week); w++) weekGoals.set(w, goalFor(w));
  const weekSessions = perWeek.get(week) ?? [];
  // Planned sets this plan week, from the program's prescription.
  const planned = [];
  for (let day = 0; day < hubProgramDays(); day++) {
    let list = [];
    const record = sessions?.[`${week}-${day}`] ?? {sets: {}};
    try { list = (typeof getSession === "function" ? getSession(week, day, {sets: {}, ...record}).exercises : journalExercises(week, day, {sets: {}, ...record})) ?? []; } catch { list = []; }
    for (const exercise of list) if (Number(exercise?.sets) > 0) planned.push({name: exercise.name, sets: Number(exercise.sets)});
  }
  const completed = [];
  let capTotal = 0, capCount = 0;
  for (const session of weekSessions) {
    const defs = ctx.definitions(session.week, session.day, sessions[session.key]);
    for (const entry of Object.values(session.exercises)) {
      completed.push({name: entry.name, sets: entry.sets.length});
      const cap = Number(defs.get(entry.key)?.cap);
      if (cap > 0) for (const set of entry.sets) if (set.rpe != null) { capTotal += cap; capCount++; }
    }
  }
  const records = [];
  for (const item of Object.values(progress)) for (const record of item.records) records.push({name: item.name, key: item.key, ...record});
  records.sort((a, b) => String(a.at).localeCompare(String(b.at)));
  const weekKeys = new Set(weekSessions.map(s => s.key));
  const value = {
    history, progress, records, weekSessions, weekGoals,
    goal: weekGoals.get(week),
    streak: hubConsistency(weekGoals, latest),
    effort: hubEffort(weekSessions), lifetimeEffort: hubEffort(history),
    capAvg: capCount ? Math.round(capTotal / capCount * 10) / 10 : null,
    tonnage: weekSessions.reduce((t, s) => t + s.tonnage, 0),
    lifetimeTonnage: history.reduce((t, s) => t + s.tonnage, 0),
    setsDone: weekSessions.reduce((t, s) => t + s.completedSets, 0),
    weekRecords: records.filter(r => weekKeys.has(r.session)).length,
    coverage: hubMuscleCoverage(planned, completed)
  };
  hubCache = {key, value};
  return value;
}

function hubCard(tone, label, value, note) {
  return `<div class="hub-card hub-${tone}"><span class="hub-card-label">${hubEscape(label)}</span><strong class="hub-card-value">${hubEscape(value)}</strong><small>${hubEscape(note)}</small></div>`;
}
function hubGoalHTML(agg, week) {
  const goal = agg.goal;
  const tone = goal.met ? "green" : goal.done ? "orange" : "blue";
  return `<div class="hub-goal" aria-labelledby="hub-goal-title">
    <div class="hub-goal-head"><h3 id="hub-goal-title">Weekly goal</h3><span class="hub-goal-count">${goal.done > goal.target ? `<strong>${goal.done}</strong> workouts · goal ${goal.target}` : `<strong>${goal.done}</strong> / ${goal.target} workouts`}</span></div>
    <div class="hub-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${goal.target}" aria-valuenow="${Math.min(goal.done, goal.target)}" aria-label="${goal.done} of ${goal.target} workouts in ${hubEscape(hubWeekLabel(week))}"><i class="hub-fill-${tone}" style="width:${goal.percent}%"></i></div>
    <p class="hub-goal-note">${goal.met ? "Goal met for this plan week." : goal.done ? `${goal.target - goal.done} more planned ${goal.target - goal.done === 1 ? "workout" : "workouts"} to reach this week's goal.` : "Your first workout this week starts the bar."}
    ${goal.adjusted ? ` Goal eased from ${goal.base} to ${goal.target}: ${hubEscape(goal.reasons.join(", "))}. Missed sessions are never added back.` : ""}</p>
  </div>`;
}
function hubMetricsHTML(agg) {
  const capped = hubCapped();
  const effort = agg.effort;
  const cards = [
    capped ? hubCard("orange", "Sets completed", String(agg.setsDone), "this plan week")
      : hubCard("orange", "Weight lifted", agg.tonnage > 0 ? hubLb(agg.tonnage) : "0 lb", `this week · ${hubLb(agg.lifetimeTonnage)} lifetime`),
    capped ? hubCard("blue", "Workouts finished", String(agg.history.length), "in total")
      : hubCard("blue", "Personal records", String(agg.records.length), `${agg.weekRecords} this week · estimated, ≤12-rep sets`),
    hubCard("amber", "Average effort", effort.avg == null ? "—" : "RPE " + effort.avg,
      effort.count ? `${effort.count} rated ${effort.count === 1 ? "set" : "sets"}${agg.capAvg ? ` · plan caps ≤ ${agg.capAvg}` : ""}` : "no rated sets this week"),
    hubCard("green", "Consistency", agg.streak + (agg.streak === 1 ? " week" : " weeks"), "in a row meeting the weekly goal")
  ];
  return `<div class="hub-cards">${cards.join("")}</div>`;
}

// Strength chart: estimated top performance per session, original SVG.
function hubStrengthHTML(agg) {
  if (hubCapped()) return `<div class="hub-panel"><h3>Strength trend</h3><p class="hub-muted">Load figures stay off while your screening caps apply.</p></div>`;
  const lifts = Object.values(agg.progress).filter(item => item.points.filter(p => p.estimate != null).length >= 1)
    .sort((a, b) => b.points.length - a.points.length || a.name.localeCompare(b.name));
  if (!lifts.length) return `<div class="hub-panel"><h3>Strength trend</h3><p class="hub-muted">Finish a workout with loaded sets of 12 reps or fewer and your strength trend starts here.</p></div>`;
  const item = lifts.find(l => l.key === hubLift) ?? lifts[0];
  const days = HUB_RANGES.find(([id]) => id === hubRange)?.[2];
  const latestAt = agg.history.length ? agg.history[agg.history.length - 1].finished : null;
  const since = days && latestAt ? new Date(new Date(latestAt).getTime() - days * HUB_DAY_MS).toISOString() : null;
  const series = hubStrengthSeries(item, since);
  const W = 320, H = 150, P = 26;
  let chart = `<p class="hub-muted">No sessions for ${hubEscape(item.name)} in this window.</p>`;
  if (series.length) {
    const values = series.map(p => p.estimate);
    const min = Math.min(...values), max = Math.max(...values), span = Math.max(1, max - min);
    const x = i => series.length === 1 ? W / 2 : P + i * (W - 2 * P) / (series.length - 1);
    const y = v => H - P - (v - min) / span * (H - 2 * P);
    const line = series.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.estimate).toFixed(1)}`).join(" ");
    const area = `${line} L${x(series.length - 1).toFixed(1)},${H - P} L${x(0).toFixed(1)},${H - P} Z`;
    const label = p => `${new Date(p.at).toLocaleDateString(undefined, {month: "short", day: "numeric"})}: est. ${hubLb(p.estimate)}${p.bestSet ? ` (best set ${p.bestSet.load} lb × ${p.bestSet.value})` : ""}`;
    chart = `<svg class="hub-chart" viewBox="0 0 ${W} ${H}" role="group" aria-label="Estimated strength trend for ${hubEscape(item.name)}">
      <line x1="${P}" y1="${H - P}" x2="${W - P}" y2="${H - P}" class="hub-axis"/>
      <text x="${P}" y="14" class="hub-tick">${hubEscape(hubLb(max))}</text><text x="${P}" y="${H - 8}" class="hub-tick">${hubEscape(hubLb(min))}</text>
      <path d="${area}" class="hub-area"/><path d="${line}" class="hub-line"/>
      ${series.map((p, i) => `<circle cx="${x(i).toFixed(1)}" cy="${y(p.estimate).toFixed(1)}" r="7" class="hub-point" tabindex="0" role="button" data-hub-point="${hubEscape(label(p))}" aria-label="${hubEscape(label(p))}"/>`).join("")}
    </svg>
    <p class="hub-readout" aria-live="polite" data-hub-readout>${hubEscape(label(series[series.length - 1]))}</p>`;
  }
  const first = series[0]?.estimate, last = series[series.length - 1]?.estimate;
  const change = series.length >= 2 ? last - first : null;
  return `<div class="hub-panel"><div class="hub-panel-head"><h3>Strength trend</h3>
      <label class="hub-select"><span class="hub-sr">Exercise</span><select data-hub-lift>${lifts.map(l => `<option value="${hubEscape(l.key)}"${l === item ? " selected" : ""}>${hubEscape(l.name)}</option>`).join("")}</select></label></div>
    <div class="hub-chips" role="group" aria-label="Time window">${HUB_RANGES.map(([id, text]) => `<button type="button" class="hub-chip" data-hub-range="${id}" aria-pressed="${id === hubRange}">${text}</button>`).join("")}</div>
    ${chart}
    <p class="hub-muted">Estimated one-rep max from your best set each session (load × (1 + reps ÷ 30), sets of 12 reps or fewer).${change != null ? ` ${change >= 0 ? "Up" : "Down"} ${hubLb(Math.abs(change))} across this window.` : ""}</p>
  </div>`;
}

function progressHubHTML() {
  if (typeof statsHistory !== "function" || typeof state === "undefined") return "";
  const week = Math.max(0, Math.min(hubWeekCount() - 1, hubWeek ?? state.week));
  const agg = hubAggregate(state.sessions, week);
  return `<section class="hub" aria-labelledby="hub-title">
    <div class="hub-head"><div><p class="hub-eyebrow">MY PROGRESS</p><h2 id="hub-title">${hubEscape(hubWeekLabel(week))}</h2></div>
      <div class="hub-step" role="group" aria-label="Plan week"><button type="button" class="hub-chip" data-hub-week="${week - 1}" aria-label="Previous week"${week <= 0 ? " disabled" : ""}>‹</button><button type="button" class="hub-chip" data-hub-week="current"${week === state.week ? " disabled" : ""}>This week</button><button type="button" class="hub-chip" data-hub-week="${week + 1}" aria-label="Next week"${week >= hubWeekCount() - 1 ? " disabled" : ""}>›</button></div></div>
    ${hubGoalHTML(agg, week)}
    ${hubMetricsHTML(agg)}
    ${hubStrengthHTML(agg)}
  </section>`;
}

if (typeof document !== "undefined") {
  const rerender = () => { if (typeof render === "function") render(); };
  document.addEventListener("click", event => {
    const el = event.target.closest?.("[data-hub-week],[data-hub-range],[data-hub-point]");
    if (!el) return;
    if (el.dataset.hubPoint) { const out = el.closest(".hub-panel")?.querySelector("[data-hub-readout]"); if (out) out.textContent = el.dataset.hubPoint; return; }
    if (el.dataset.hubWeek) {
      hubWeek = el.dataset.hubWeek === "current" ? null : Number(el.dataset.hubWeek);
    }
    else if (el.dataset.hubRange) hubRange = el.dataset.hubRange;
    const focusKey = Object.entries(el.dataset).map(([k, v]) => `[data-${k.replace(/[A-Z]/g, c => "-" + c.toLowerCase())}="${v}"]`)[0];
    rerender();
    const again = focusKey && document.querySelector(focusKey);
    if (again && !again.disabled) again.focus({preventScroll: true});
  });
  document.addEventListener("keydown", event => {
    if ((event.key === "Enter" || event.key === " ") && event.target.matches?.("[data-hub-point]")) { event.preventDefault(); event.target.dispatchEvent(new MouseEvent("click", {bubbles: true})); }
  });
  document.addEventListener("change", event => {
    if (event.target.matches?.("[data-hub-lift]")) { hubLift = event.target.value; rerender(); document.querySelector("[data-hub-lift]")?.focus({preventScroll: true}); }
  });
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {HUB_MUSCLES, HUB_MUSCLE_RULES, hubMuscleMap, hubLocalDay, hubWeeklyGoal, hubConsistency, hubEffort, hubStrengthSeries, hubMuscleCoverage};
}

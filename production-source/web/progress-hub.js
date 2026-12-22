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
let hubMuscle = null;        // tapped muscle group
let hubMonth = null;         // calendar month YYYY-MM
let hubDay = null;           // tapped calendar date YYYY-MM-DD
let hubShareOpen = false;
const hubShareOptions = {workouts: true, streak: true, record: false};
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

// Original front/back figure. Each muscle region is a tappable control.
const HUB_FIGURE = {
  front: [
    ["shoulders", "M30 58 q-10 4 -11 18 l11 2 q2 -12 8 -16z M90 58 q10 4 11 18 l-11 2 q-2 -12 -8 -16z"],
    ["chest", "M40 60 h19 v22 q-12 4 -21 -2 q-2 -12 2 -20z M61 60 h19 q4 8 2 20 q-9 6 -21 2z"],
    ["biceps", "M19 80 l11 2 q0 16 -3 26 l-10 -2 q-1 -14 2 -26z M101 80 l-11 2 q0 16 3 26 l10 -2 q1 -14 -2 -26z"],
    ["core", "M42 86 q18 6 36 0 l-2 46 q-16 8 -32 0z"],
    ["quads", "M42 140 q8 -4 16 2 l-2 52 q-8 4 -14 0 q-4 -28 0 -54z M78 140 q-8 -4 -16 2 l2 52 q8 4 14 0 q4 -28 0 -54z"],
    ["calves", "M44 202 q6 -3 11 0 l-1 40 q-5 3 -9 0 q-3 -20 -1 -40z M76 202 q-6 -3 -11 0 l1 40 q5 3 9 0 q3 -20 1 -40z"]
  ],
  back: [
    ["upperBack", "M44 56 q16 -6 32 0 l4 26 q-20 8 -40 0z"],
    ["shoulders", "M30 58 q-10 4 -11 18 l11 2 q2 -12 8 -16z M90 58 q10 4 11 18 l-11 2 q-2 -12 -8 -16z"],
    ["lats", "M40 84 q20 8 40 0 l-6 34 q-14 6 -28 0z"],
    ["triceps", "M19 80 l11 2 q0 16 -3 26 l-10 -2 q-1 -14 2 -26z M101 80 l-11 2 q0 16 3 26 l10 -2 q1 -14 -2 -26z"],
    ["glutes", "M42 124 q9 -4 17 1 v16 q-9 6 -17 0 q-2 -10 0 -17z M78 124 q-9 -4 -17 1 v16 q9 6 17 0 q2 -10 0 -17z"],
    ["hamstrings", "M42 146 q8 4 16 0 l-2 48 q-8 4 -14 0 q-3 -24 0 -48z M78 146 q-8 4 -16 0 l2 48 q8 4 14 0 q3 -24 0 -48z"],
    ["calves", "M44 202 q6 -3 11 0 l-1 40 q-5 3 -9 0 q-3 -20 -1 -40z M76 202 q-6 -3 -11 0 l1 40 q5 3 9 0 q3 -20 1 -40z"]
  ]
};
// Base silhouette (original simple shapes), drawn under the muscle regions.
const HUB_BODY = `<g class="hub-body" aria-hidden="true"><circle cx="60" cy="24" r="13"/><rect x="54" y="35" width="12" height="14" rx="4"/>
  <path d="M33 52 Q60 42 87 52 L91 84 L83 142 L37 142 L29 84 Z"/>
  <rect x="15" y="56" width="16" height="56" rx="8"/><rect x="89" y="56" width="16" height="56" rx="8"/>
  <rect x="13" y="108" width="14" height="38" rx="7"/><rect x="93" y="108" width="14" height="38" rx="7"/>
  <rect x="40" y="134" width="19" height="66" rx="9"/><rect x="61" y="134" width="19" height="66" rx="9"/>
  <rect x="42" y="196" width="14" height="52" rx="7"/><rect x="64" y="196" width="14" height="52" rx="7"/></g>`;
function hubTone(group) {
  if (!group || group.ratio == null) return "none";
  if (group.ratio >= 1) return "full";
  if (group.ratio >= 0.5) return "most";
  if (group.ratio > 0) return "some";
  return "zero";
}
function hubGroupText(id, group) {
  const name = HUB_MUSCLE_NAME[id];
  if (!group || group.ratio == null) return `${name}: not in this week's plan${group?.done ? ` (${group.done} sets done)` : ""}`;
  return `${name}: ${group.done} of ${group.planned} planned sets (${Math.round(group.ratio * 100)}%)`;
}
function hubMuscleHTML(agg, week) {
  const {groups, unmapped} = agg.coverage;
  const figure = side => `<svg class="hub-figure" viewBox="0 0 120 266" role="group" aria-label="${side === "front" ? "Front" : "Back"} muscle groups">
    ${HUB_BODY}
    ${HUB_FIGURE[side].map(([id, d]) => `<path d="${d}" class="hub-muscle hub-tone-${hubTone(groups[id])}${hubMuscle === id ? " hub-muscle-on" : ""}" data-hub-muscle="${id}" tabindex="0" role="button" aria-pressed="${hubMuscle === id}" aria-label="${hubEscape(hubGroupText(id, groups[id]))}"/>`).join("")}
    <text x="60" y="262" class="hub-figure-label">${side === "front" ? "Front" : "Back"}</text></svg>`;
  const anyPlan = Object.values(groups).some(g => g.planned > 0);
  return `<div class="hub-panel"><h3>Muscle coverage · ${hubEscape(hubWeekLabel(week))}</h3>
    <p class="hub-muted">Completed sets against this week's planned sets. Primary muscles count a set as 1, secondary as ½. This shows training exposure, not measured activation or recovery.</p>
    ${anyPlan ? `<div class="hub-figures">${figure("front")}${figure("back")}</div>
    <p class="hub-readout" aria-live="polite">${hubMuscle ? hubEscape(hubGroupText(hubMuscle, groups[hubMuscle])) : "Tap a muscle group for its sets."}</p>
    <ul class="hub-legend" aria-hidden="true"><li><i class="hub-tone-full"></i>Planned sets done</li><li><i class="hub-tone-most"></i>Half or more</li><li><i class="hub-tone-some"></i>Under half</li><li><i class="hub-tone-zero"></i>Not yet</li><li><i class="hub-tone-none"></i>Not planned</li></ul>
    <details class="hub-breakdown"><summary>All muscle groups</summary><ul>${HUB_MUSCLES.map(([id]) => `<li>${hubEscape(hubGroupText(id, groups[id]))}</li>`).join("")}</ul></details>`
    : `<p class="hub-muted">This week's plan has no mapped strength work (conditioning and mobility aren't counted toward muscle groups).</p>`}
    ${unmapped.length ? `<p class="hub-muted">Not mapped to a muscle group: ${hubEscape(unmapped.join(", "))}.</p>` : ""}
  </div>`;
}

// Calendar of finished workouts by member-local date.
function hubCalendarHTML(agg) {
  const byDay = new Map();
  for (const session of agg.history) {
    const day = hubLocalDay(session.finished);
    if (day) (byDay.get(day) ?? byDay.set(day, []).get(day)).push(session);
  }
  const today = hubLocalDay(new Date().toISOString());
  const latest = agg.history.length ? hubLocalDay(agg.history[agg.history.length - 1].finished) : today;
  const month = hubMonth ?? latest.slice(0, 7);
  const [year, mon] = month.split("-").map(Number);
  const first = new Date(year, mon - 1, 1), count = new Date(year, mon, 0).getDate();
  const lead = first.getDay();
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push(`<span class="hub-cal-pad"></span>`);
  for (let d = 1; d <= count; d++) {
    const iso = `${month}-${String(d).padStart(2, "0")}`;
    const items = byDay.get(iso);
    cells.push(items ? `<button type="button" class="hub-cal-day hub-cal-done${hubDay === iso ? " hub-cal-on" : ""}${iso === today ? " hub-cal-today" : ""}" data-hub-day="${iso}" aria-pressed="${hubDay === iso}" aria-label="${new Date(year, mon - 1, d).toLocaleDateString(undefined, {weekday: "long", month: "long", day: "numeric"})}: ${items.length} ${items.length === 1 ? "workout" : "workouts"}">${d}</button>`
      : `<span class="hub-cal-day${iso === today ? " hub-cal-today" : ""}">${d}</span>`);
  }
  const monthCount = [...byDay.keys()].filter(day => day.startsWith(month)).reduce((t, day) => t + byDay.get(day).length, 0);
  const shift = delta => { const date = new Date(year, mon - 1 + delta, 1); return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`; };
  const selected = hubDay && byDay.get(hubDay);
  return `<div class="hub-panel"><div class="hub-panel-head"><h3>Training calendar</h3>
      <div class="hub-step"><button type="button" class="hub-chip" data-hub-month="${shift(-1)}" aria-label="Previous month">‹</button><span>${first.toLocaleDateString(undefined, {month: "long", year: "numeric"})}</span><button type="button" class="hub-chip" data-hub-month="${shift(1)}" aria-label="Next month">›</button></div></div>
    <p class="hub-muted">${monthCount} ${monthCount === 1 ? "workout" : "workouts"} this month. Tap a highlighted day for details.</p>
    <div class="hub-cal" role="group" aria-label="Workout days">${["S", "M", "T", "W", "T", "F", "S"].map(d => `<span class="hub-cal-head" aria-hidden="true">${d}</span>`).join("")}${cells.join("")}</div>
    ${selected ? `<div class="hub-cal-detail" aria-live="polite">${selected.map(hubSessionDetailHTML).join("")}</div>` : ""}
  </div>`;
}
function hubSessionDetailHTML(session) {
  const record = state.sessions?.[session.key] ?? {};
  const dayName = typeof days !== "undefined" && days[session.day] ? days[session.day].name : "Workout";
  const minutes = Number(record.duration) > 0 ? Math.round(Number(record.duration)) : Number(record.workoutElapsedMs) > 0 ? Math.round(record.workoutElapsedMs / 60000) : null;
  const capped = hubCapped();
  const exercises = Object.values(session.exercises).map(entry =>
    `<li>${typeof exerciseVideoLink === "function" ? exerciseVideoLink(entry.name) : hubEscape(entry.name)} <small>${entry.sets.length} ${entry.sets.length === 1 ? "set" : "sets"}${!capped && entry.bestSet ? ` · best ${entry.bestSet.load} lb × ${entry.bestSet.value}` : ""}</small></li>`).join("");
  return `<article class="hub-session"><h4>${hubEscape(dayName)} <small>${hubEscape(hubWeekLabel(session.week))}</small></h4>
    <p class="hub-muted">${new Date(session.finished).toLocaleTimeString(undefined, {hour: "numeric", minute: "2-digit"})}${minutes ? ` · ${minutes} min` : ""} · ${session.completedSets} sets${!capped && session.tonnage > 0 ? ` · ${hubLb(session.tonnage)}` : ""}${session.avgRpe != null ? ` · avg RPE ${session.avgRpe}` : ""}</p>
    ${exercises ? `<ul class="hub-session-list">${exercises}</ul>` : ""}
    <button type="button" class="hub-chip" data-history="${hubEscape(session.key)}">Open workout</button></article>`;
}

// Coach insights: deterministic sentences from the member's own records.
function hubInsights(agg, week) {
  const out = [];
  const goal = agg.goal;
  if (goal.adjusted) out.push({tone: "blue", text: `This week's goal is ${goal.target} ${goal.target === 1 ? "workout" : "workouts"} (${goal.reasons.join(", ")}). Train as planned; nothing needs making up.`});
  else if (goal.met) out.push({tone: "green", text: `Weekly goal met: ${goal.done} of ${goal.target} workouts in ${hubWeekLabel(week)}.`});
  if (!hubCapped()) {
    let best = null;
    const latestAt = agg.history.length ? agg.history[agg.history.length - 1].finished : null;
    const since = latestAt ? new Date(new Date(latestAt).getTime() - 28 * HUB_DAY_MS).toISOString() : null;
    for (const item of Object.values(agg.progress)) {
      const series = hubStrengthSeries(item, since);
      if (series.length < 2) continue;
      const gain = series[series.length - 1].estimate - series[0].estimate;
      if (gain > 0 && (!best || gain / series[0].estimate > best.pct)) best = {name: item.name, gain, pct: gain / series[0].estimate};
    }
    if (best) out.push({tone: "orange", text: `${best.name}: estimated strength up ${hubLb(best.gain)} (${Math.round(best.pct * 100)}%) over your last 4 weeks of sessions.`});
  }
  const groups = Object.entries(agg.coverage.groups).filter(([, g]) => g.planned >= 2 && g.ratio < 0.5);
  if (groups.length && agg.weekSessions.length) {
    const [id, g] = groups.sort((a, b) => a[1].ratio - b[1].ratio)[0];
    out.push({tone: "amber", text: `${HUB_MUSCLE_NAME[id]} has ${g.done} of ${g.planned} planned sets so far this week. Your remaining planned sessions cover it; no extra sets are needed.`});
  }
  if (agg.effort.count >= 3 && agg.capAvg) {
    const within = agg.effort.avg <= agg.capAvg;
    out.push({tone: within ? "green" : "amber", text: within
      ? `Average effort RPE ${agg.effort.avg} across ${agg.effort.count} rated sets, inside your plan's caps (≤ ${agg.capAvg}).`
      : `Average effort RPE ${agg.effort.avg} across ${agg.effort.count} rated sets, above your plan's caps (≤ ${agg.capAvg}). Lighter loads within the cap keep progress steady.`});
  }
  if (!out.length) out.push({tone: "blue", text: agg.history.length ? "Keep logging sets with weight, reps and RPE; insights build from your own records." : "Finish your first workout and your coach insights start here."});
  return out.slice(0, 3);
}
function hubInsightsHTML(agg, week) {
  return `<div class="hub-panel"><h3>Coach insights</h3><ul class="hub-insights">${hubInsights(agg, week).map(item =>
    `<li class="hub-insight hub-${item.tone}">${hubEscape(item.text)}</li>`).join("")}</ul>
    <p class="hub-muted">Calculated from your logged sets. No AI service reads your training data.</p></div>`;
}

// Opt-in share card: CGA branding plus only the figures the member ticks.
// No name, member ID, readiness or health details are ever drawn.
function hubShareLines(agg) {
  const lines = [];
  if (hubShareOptions.workouts) lines.push([String(agg.history.length), agg.history.length === 1 ? "workout finished" : "workouts finished"]);
  if (hubShareOptions.streak) lines.push([String(agg.streak), agg.streak === 1 ? "week in a row on goal" : "weeks in a row on goal"]);
  const record = agg.records[agg.records.length - 1];
  if (hubShareOptions.record && record && !hubCapped()) lines.push(["PR", `${record.name} · est. ${hubLb(record.estimate)}`]);
  return lines;
}
function hubShareHTML(agg) {
  if (!hubShareOpen) return `<div class="hub-panel hub-share"><h3>Share an achievement</h3><p class="hub-muted">Make a CGA-branded card. Nothing is shared until you choose to.</p><button type="button" class="hub-button" data-hub-share="open">Create share card</button></div>`;
  const option = (id, text, disabled) => `<label class="hub-check"><input type="checkbox" data-hub-share-opt="${id}"${hubShareOptions[id] ? " checked" : ""}${disabled ? " disabled" : ""}> ${text}</label>`;
  const lines = hubShareLines(agg);
  return `<div class="hub-panel hub-share"><h3>Share an achievement</h3>
    <div class="hub-share-preview" role="img" aria-label="Share card preview: ${hubEscape(lines.map(l => l.join(" ")).join(", ") || "CGA Athletics")}">
      <p class="hub-share-brand">CGA ATHLETICS</p>${lines.map(([big, small]) => `<p class="hub-share-line"><strong>${hubEscape(big)}</strong> ${hubEscape(small)}</p>`).join("")}<p class="hub-share-foot">cgaathletics.fit</p></div>
    <fieldset class="hub-share-opts"><legend>Show on the card</legend>${option("workouts", "Workouts finished")}${option("streak", "Weeks in a row")}${option("record", "Latest personal record", hubCapped() || !agg.records.length)}</fieldset>
    <p class="hub-muted">Your name, member ID, readiness and health details are never on the card.</p>
    <div class="hub-share-actions"><button type="button" class="hub-button" data-hub-share="go">Share image</button><button type="button" class="hub-chip" data-hub-share="close">Cancel</button></div>
    <p class="hub-muted" data-hub-share-status aria-live="polite"></p></div>`;
}
function hubShareCanvas(lines) {
  const canvas = document.createElement("canvas");
  canvas.width = 1080; canvas.height = 1080;
  const g = canvas.getContext && canvas.getContext("2d");
  if (!g) return null;
  g.fillStyle = "#0A0C0F"; g.fillRect(0, 0, 1080, 1080);
  g.fillStyle = "#181E27"; g.beginPath(); g.roundRect ? g.roundRect(60, 60, 960, 960, 48) : g.rect(60, 60, 960, 960); g.fill();
  g.fillStyle = "#FF5A1F"; g.fillRect(60, 60, 960, 16);
  g.font = "800 56px system-ui, -apple-system, sans-serif"; g.fillStyle = "#FF5A1F"; g.fillText("CGA ATHLETICS", 120, 200);
  let y = 330;
  for (const [big, small] of lines) {
    g.font = "900 150px system-ui, -apple-system, sans-serif"; g.fillStyle = "#FFFFFF"; g.fillText(big, 120, y);
    g.font = "600 52px system-ui, -apple-system, sans-serif"; g.fillStyle = "#C9D3DF"; g.fillText(small.slice(0, 34), 120, y + 70);
    y += 220;
  }
  g.font = "600 40px system-ui, -apple-system, sans-serif"; g.fillStyle = "#22C55E"; g.fillText("cgaathletics.fit", 120, 960);
  return canvas;
}
async function hubShareGo(statusEl) {
  const agg = hubAggregate(state.sessions, hubWeek ?? state.week);
  const canvas = hubShareCanvas(hubShareLines(agg));
  if (!canvas) { if (statusEl) statusEl.textContent = "Sharing images isn't supported in this browser."; return; }
  const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
  if (!blob) return;
  const file = new File([blob], "cga-achievement.png", {type: "image/png"});
  try {
    if (navigator.canShare?.({files: [file]})) { await navigator.share({files: [file], title: "CGA Athletics"}); if (statusEl) statusEl.textContent = "Shared."; return; }
  } catch (error) { if (error?.name === "AbortError") return; }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob); link.download = "cga-achievement.png";
  document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
  if (statusEl) statusEl.textContent = "Image saved.";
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
    ${hubInsightsHTML(agg, week)}
    ${hubStrengthHTML(agg)}
    ${hubMuscleHTML(agg, week)}
    ${hubCalendarHTML(agg)}
    ${hubShareHTML(agg)}
  </section>`;
}

if (typeof document !== "undefined") {
  const rerender = () => { if (typeof render === "function") render(); };
  document.addEventListener("click", event => {
    const el = event.target.closest?.("[data-hub-week],[data-hub-range],[data-hub-muscle],[data-hub-month],[data-hub-day],[data-hub-share],[data-hub-point]");
    if (!el) return;
    if (el.dataset.hubPoint) { const out = el.closest(".hub-panel")?.querySelector("[data-hub-readout]"); if (out) out.textContent = el.dataset.hubPoint; return; }
    if (el.dataset.hubWeek) {
      hubWeek = el.dataset.hubWeek === "current" ? null : Number(el.dataset.hubWeek);
      hubMuscle = null;
    }
    else if (el.dataset.hubRange) hubRange = el.dataset.hubRange;
    else if (el.dataset.hubMuscle) hubMuscle = hubMuscle === el.dataset.hubMuscle ? null : el.dataset.hubMuscle;
    else if (el.dataset.hubMonth) { hubMonth = el.dataset.hubMonth; hubDay = null; }
    else if (el.dataset.hubDay) hubDay = hubDay === el.dataset.hubDay ? null : el.dataset.hubDay;
    else if (el.dataset.hubShare === "open") hubShareOpen = true;
    else if (el.dataset.hubShare === "close") hubShareOpen = false;
    else if (el.dataset.hubShare === "go") { hubShareGo(el.closest(".hub-share")?.querySelector("[data-hub-share-status]")); return; }
    const focusKey = Object.entries(el.dataset).map(([k, v]) => `[data-${k.replace(/[A-Z]/g, c => "-" + c.toLowerCase())}="${v}"]`)[0];
    rerender();
    const again = focusKey && document.querySelector(focusKey);
    if (again && !again.disabled) again.focus({preventScroll: true});
  });
  document.addEventListener("keydown", event => {
    if ((event.key === "Enter" || event.key === " ") && event.target.matches?.("[data-hub-muscle],[data-hub-point]")) { event.preventDefault(); event.target.dispatchEvent(new MouseEvent("click", {bubbles: true})); }
  });
  document.addEventListener("change", event => {
    if (event.target.matches?.("[data-hub-lift]")) { hubLift = event.target.value; rerender(); document.querySelector("[data-hub-lift]")?.focus({preventScroll: true}); }
    else if (event.target.matches?.("[data-hub-share-opt]")) { hubShareOptions[event.target.dataset.hubShareOpt] = event.target.checked; rerender(); document.querySelector(`[data-hub-share-opt="${event.target.dataset.hubShareOpt}"]`)?.focus({preventScroll: true}); }
  });
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {HUB_MUSCLES, HUB_MUSCLE_RULES, hubMuscleMap, hubLocalDay, hubWeeklyGoal, hubConsistency, hubEffort, hubStrengthSeries, hubMuscleCoverage};
}

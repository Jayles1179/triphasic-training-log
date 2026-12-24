// Progress dashboard, session recap and achievements (v39).
//
// A persistent training log whose every figure is derived from the journal
// on each render (stats.js), so it cannot disagree with history. Nothing in
// this file writes to the journal. The only thing stored is the achievement
// collection, kept apart from the journal rows in its own D1 table behind
// /api/achievements and mirrored in a separate browser key. Awards are
// keyed (journal, session key, trophy id), so syncing the same award any
// number of times stores it once.
//
// Copy rules (see stats.js): a lower number is context, never a verdict; no
// "beat last week", no streak-loss wording, no load-chasing. Members under
// the screening caps see completion and consistency milestones only.

let dashFrame = "week";
const DASH_FRAMES = [["session", "Session"], ["week", "Week"], ["month", "Month"], ["block", "Block"], ["lifetime", "Lifetime"]];
const DASH_BAR_COUNT = 12;
const dashLb = value => Math.round(value).toLocaleString("en-US") + " lb";
const dashEscape = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const dashCapped = () => typeof screeningCaps !== "undefined" && !!screeningCaps && !!screeningCaps.bodyweightOnly;

// ---- Achievement store (client side) ----------------------------------------
let achievementStored = [];
let achievementsLoaded = false;
let achievementSyncing = false;
const achievementCacheKey = () =>
  "triphasic-achievements-v1:" + document.querySelector('meta[name="journal-account"]').content;
(function readAchievementCache() {
  try {
    const cached = JSON.parse(localStorage.getItem(achievementCacheKey()));
    if (Array.isArray(cached)) achievementStored = cached.filter(item => item && item.trophyId && item.sessionKey);
  } catch { /* no cache yet */ }
})();
function achievementSaveCache() {
  if (typeof previewMode !== "undefined" && previewMode) return;
  try { localStorage.setItem(achievementCacheKey(), JSON.stringify(achievementStored)); } catch { /* storage unavailable */ }
}

// Every trophy to show: the stored awards (permanent) plus anything derived
// from the journal that has not been stored yet. A stored award always wins
// over a re-derived one, so editing history can move nothing already earned.
function achievementsMerged(history) {
  const {trophies, metrics} = trophyDerive(history);
  const byId = new Map(achievementStored.map(item => [item.trophyId, {id: item.trophyId, sessionKey: item.sessionKey,
    finishedAt: item.awardedAt ?? null, stored: true}]));
  for (const trophy of trophies) if (!byId.has(trophy.id)) byId.set(trophy.id, {...trophy, stored: false});
  return {earned: [...byId.values()], derived: trophies, metrics};
}

async function syncAchievements() {
  if(previewActive()||achievementSyncing||!journalReady||journalContextHeld)return;
  achievementSyncing = true;
  try {
    if (!achievementsLoaded) {
      const response = await fetch("/api/achievements", {cache:"no-store",headers:journalContextHeaders()});
      if (!response.ok) return;
      const listed = (await response.json()).trophies ?? [];
      const have = new Set(achievementStored.map(item => item.trophyId));
      for (const item of listed) if (!have.has(item.trophyId)) achievementStored.push(item);
      achievementsLoaded = true;
    }
    const stored = new Set(achievementStored.map(item => item.trophyId));
    const awards = trophyDerive(statsHistory(state.sessions)).trophies
      .filter(trophy => !stored.has(trophy.id)).map(trophy => ({sessionKey: trophy.sessionKey, trophyId: trophy.id}));
    if (awards.length) {
      const response = await fetch("/api/achievements", {
        method:"POST",headers:{"Content-Type":"application/json",...journalContextHeaders()},body:JSON.stringify({awards:awards.slice(0,64)})
      });
      // A refused award (the journal has not synced the finish yet) is
      // simply retried after the next journal sync.
      if (response.ok) achievementStored = (await response.json()).trophies ?? achievementStored;
    }
    achievementSaveCache();
  } catch { /* offline: derived trophies still show, storing retries on the next sync */ }
  finally { achievementSyncing = false; }
}

// ---- Session volume and recap -----------------------------------------------

function dashSessionSummary(record) {
  return statsSessionSummary(keyFor(state.week, state.day), record, statsDefaultContext());
}
function sessionVolumeBoxHTML(record) {
  const summary = dashSessionSummary(record);
  return `<div class="volume-box"><span>Volume</span><span class="volume-value" id="session-volume">${summary.tonnage > 0 ? dashLb(summary.tonnage) : "—"}</span></div>`;
}
function dashTalliesLine(totals) {
  const parts = [];
  if (totals.bodyweight.sets) parts.push(`Bodyweight ${totals.bodyweight.sets} ${totals.bodyweight.sets === 1 ? "set" : "sets"} · ${totals.bodyweight.reps} reps`);
  if (totals.timed.sets) parts.push(`Timed ${totals.timed.sets} ${totals.timed.sets === 1 ? "set" : "sets"} · ${Math.round(totals.timed.seconds / 6) / 10} min`);
  if (totals.explosive.sets) parts.push(`Explosive ${totals.explosive.sets} ${totals.explosive.sets === 1 ? "set" : "sets"} · ${totals.explosive.reps} reps`);
  for (const [unit, value] of Object.entries(totals.distance)) parts.push(`Distance ${Math.round(value * 10) / 10} ${unit}`);
  return parts.length ? `<p class="muted dash-tallies">${parts.join(" · ")} <small>(not counted in volume)</small></p>` : "";
}

// The recap under a finished workout's notes: the session's volume tallies,
// the trophies it earned (kept permanently — they show again on every visit
// to the finished session), and progress toward the next milestones.
function sessionRecapHTML(record) {
  if (!record?.finished) return "";
  const key = keyFor(state.week, state.day);
  const history = statsHistory(state.sessions);
  const summary = history.find(session => session.key === key);
  if (!summary) return "";
  const {earned, metrics} = achievementsMerged(history);
  const mine = earned.filter(trophy => trophy.sessionKey === key);
  const framing = STATS_FRAMING_NOTES[summary.context];
  const earnedIds = new Set(earned.map(trophy => trophy.id));
  const progress = trophyProgress(metrics, earnedIds, {capped: dashCapped()});
  return `<div class="session-recap" id="session-recap">
    <h3>Session summary</h3>
    <p><strong>${summary.tonnage > 0 ? dashLb(summary.tonnage) : "No loaded volume"}</strong> total volume · ${summary.completedSets} completed ${summary.completedSets === 1 ? "set" : "sets"}</p>
    ${dashTalliesLine(summary)}
    ${framing ? `<p class="dash-context">${framing}</p>` : ""}
    ${sessionRecordsHTML(key, history)}
    ${mine.length ? `<div class="trophy-new"><h4>Trophies earned</h4><ul class="trophy-list">${mine.map(trophy => dashTrophyItem(trophy)).join("")}</ul></div>` : ""}
    ${progress.length ? `<div class="trophy-progress"><h4>Progress toward your next milestones</h4>${progress.map(dashProgressLine).join("")}</div>` : ""}
    <p><a href="#achievements">View all achievements</a></p>
  </div>`;
}
function dashTrophyItem(trophy) {
  const def = trophyById(trophy.id);
  if (!def) return "";
  return `<li class="trophy" data-trophy="${dashEscape(trophy.id)}"><strong>${dashEscape(def.title)}</strong><small>${dashEscape(def.detail)}</small></li>`;
}
function dashProgressLine(line) {
  return `<div class="trophy-line"><span>${dashEscape(line.text)}</span><progress max="100" value="${line.percent}" aria-label="${dashEscape(line.title)}"></progress></div>`;
}

// ---- Momentum: the accountability loop (Jason, 2026-12-18) --------------------
// One glance at the top of every workout: the current run of consistent
// weeks, this week's finished workouts and check-ins, the newest personal
// records and the next milestone. Derived from the journal on every render;
// nothing is stored. Copy rules above still hold: only what was done is
// counted — no lost-streak, missed or "beat" wording. Members under the
// screening caps see consistency and check-ins only, never load.
const MOMENTUM_WEEKLY_TARGET = typeof TROPHY_CONFIG !== "undefined" ? TROPHY_CONFIG.streak.minSessionsPerWeek : 2;
function momentumData(sessions, viewedWeek) {
  const history = statsHistory(sessions);
  const perWeek = new Map();
  for (const session of history) perWeek.set(session.week, (perWeek.get(session.week) ?? 0) + 1);
  const latest = history.length ? Math.max(...history.map(session => session.week)) : null;
  // The live run: consecutive qualifying weeks ending at the latest week
  // trained (or the week before it, while the latest is still underway).
  let streak = 0;
  if (latest !== null) {
    let week = (perWeek.get(latest) ?? 0) >= MOMENTUM_WEEKLY_TARGET ? latest : latest - 1;
    while (week >= 0 && (perWeek.get(week) ?? 0) >= MOMENTUM_WEEKLY_TARGET) { streak++; week--; }
  }
  const checkins = Object.entries(sessions ?? {}).filter(([key, record]) =>
    /^\d+-\d+$/.test(key) && (record?.preFlight?.skipped === false || record?.checkin) && Number(key.split("-")[0]) === viewedWeek).length;
  const totalCheckins = Object.entries(sessions ?? {}).filter(([key, record]) => /^\d+-\d+$/.test(key) && (record?.preFlight?.skipped === false || record?.checkin)).length;
  const records = [];
  for (const item of Object.values(statsExerciseProgress(history))) {
    for (const record of item.records) records.push({name: item.name, ...record});
  }
  records.sort((a, b) => String(b.at).localeCompare(String(a.at)));
  return {history, streak, weekDone: perWeek.get(viewedWeek) ?? 0, checkins, totalCheckins, records};
}
function momentumHTML() {
  if (typeof statsHistory !== "function") return "";
  const data = momentumData(state.sessions, state.week);
  const capped = dashCapped();
  const {earned, metrics} = achievementsMerged(data.history);
  const next = trophyProgress(metrics, new Set(earned.map(trophy => trophy.id)), {capped})[0];
  const weekLeft = Math.max(0, MOMENTUM_WEEKLY_TARGET - data.weekDone);
  const planWeek = typeof cgaWeekLabel === "function" ? cgaWeekLabel(state.week) : "Week " + (state.week + 1);
  const streakText = data.streak > 0
    ? `${data.streak} ${data.streak === 1 ? "week" : "weeks"} in a row`
    : "Build your consistency";
  const streakNote = data.streak > 0
    ? `${MOMENTUM_WEEKLY_TARGET}+ workouts each plan week`
    : `Aim for ${MOMENTUM_WEEKLY_TARGET} workouts per plan week`;
  const recent = capped ? [] : data.records.slice(0, 3);
  return `<section class="momentum" aria-label="Training progress summary">
    <div class="momentum-grid">
      <div class="momentum-stat"><span>Consistency</span><strong>${dashEscape(streakText)}</strong><small>${dashEscape(streakNote)}</small></div>
      <div class="momentum-stat"><span>Workouts completed</span><strong>${data.weekDone} ${data.weekDone === 1 ? "workout" : "workouts"}</strong><small>${dashEscape(planWeek)} · ${weekLeft ? `${weekLeft} to the ${MOMENTUM_WEEKLY_TARGET}-workout milestone` : "Weekly milestone reached"}</small></div>
      <div class="momentum-stat"><span>Readiness check-ins</span><strong>${data.checkins} in ${dashEscape(planWeek)}</strong><small>${data.totalCheckins} in total</small></div>
      ${capped ? "" : `<div class="momentum-stat"><span>Personal bests</span><strong>${data.records.length}</strong><small>${recent.length ? "Newest below" : "None recorded yet"}</small></div>`}
    </div>
    ${recent.length ? `<ul class="momentum-prs">${recent.map(record =>
      `<li><strong>Best</strong> ${dashEscape(record.name)} · est. ${dashLb(record.estimate)} <small>up from ${dashLb(record.previous)}</small></li>`).join("")}</ul>` : ""}
    ${next ? `<div class="trophy-line momentum-next"><span>Next milestone: ${dashEscape(next.text)}</span><progress max="100" value="${next.percent}" aria-label="${dashEscape(next.title)}"></progress></div>` : ""}
  </section>`;
}
// The personal records set in one session, for its recap.
function sessionRecordsHTML(key, history) {
  if (dashCapped()) return "";
  const today = [];
  for (const item of Object.values(statsExerciseProgress(history))) {
    for (const record of item.records) if (record.session === key) today.push({name: item.name, ...record});
  }
  return today.length ? `<div class="trophy-new momentum-today"><h4>New personal ${today.length === 1 ? "record" : "records"} today</h4><ul class="momentum-prs">${today.map(record =>
    `<li><strong>PR</strong> ${dashEscape(record.name)} · est. ${dashLb(record.estimate)} <small>up from ${dashLb(record.previous)}</small></li>`).join("")}</ul></div>` : "";
}

// ---- Progress dashboard -----------------------------------------------------

function dashBarsHTML(periods) {
  const shown = periods.slice(-DASH_BAR_COUNT);
  const max = Math.max(1, ...shown.map(period => period.totals.tonnage));
  return `<div class="dash-bars" role="img" aria-label="Volume by ${dashEscape(dashFrame)}">${shown.map(period =>
    `<div class="dash-bar ${period.kinds.length ? "lighter" : ""}" title="${dashEscape(period.label)}: ${dashLb(period.totals.tonnage)}">
      <i style="height:${Math.round(period.totals.tonnage / max * 100)}%"></i><span>${dashEscape(period.label.replace(/^Week /, "W").replace(/ · Day /, "·D"))}</span></div>`).join("")}</div>`;
}
function dashExerciseHTML(progress) {
  const items = Object.values(progress).sort((a, b) => b.tonnage - a.tonnage);
  if (!items.length) return `<p class="muted">Per-exercise progress appears once you finish a workout with loaded sets.</p>`;
  return items.map(item => {
    const shown = item.points.slice(-DASH_BAR_COUNT);
    const max = Math.max(1, ...shown.map(point => point.tonnage));
    return `<details class="dash-exercise"><summary>${dashEscape(item.name)} <small>${item.bestSet ? `best ${item.bestSet.load} lb × ${item.bestSet.value}` : ""}${item.records.length ? ` · ${item.records.length} PR${item.records.length === 1 ? "" : "s"}` : ""}</small></summary>
      <p class="muted">Estimated top performance ${item.bestEstimate ? dashLb(item.bestEstimate) : "—"} · total volume ${dashLb(item.tonnage)}</p>
      <div class="dash-bars small" role="img" aria-label="Volume over time for ${dashEscape(item.name)}">${shown.map(point =>
        `<div class="dash-bar" title="${dashEscape(point.session)}: ${dashLb(point.tonnage)}"><i style="height:${Math.round(point.tonnage / max * 100)}%"></i></div>`).join("")}</div>
      ${item.records.length ? `<ul class="history">${item.records.slice(-5).map(record =>
        `<li><span>Personal record · est. ${dashLb(record.estimate)}<small>Week ${Number(record.session.split("-")[0]) + 1} · up from ${dashLb(record.previous)}</small></span></li>`).join("")}</ul>` : ""}
    </details>`;
  }).join("");
}
function progressDashboardHTML() {
  const history = statsHistory(state.sessions);
  if (!history.length) return `<section class="panel dashboard"><h2>Training volume</h2><p class="muted">Finish a workout and your volume, personal records and trophies will build here automatically.</p></section>`;
  const periods = statsPeriods(history, dashFrame);
  const current = periods[periods.length - 1];
  const framing = statsFramingFor(current);
  const progress = statsExerciseProgress(history);
  const lifetime = statsTotals(history);
  return `<section class="panel dashboard"><h2>Training volume</h2>
    <div class="dash-frames" role="group" aria-label="Time frame">${DASH_FRAMES.map(([id, label]) =>
      `<button type="button" class="button ${id === dashFrame ? "primary" : ""}" data-dash-frame="${id}" aria-pressed="${id === dashFrame}">${label}</button>`).join("")}</div>
    <div class="summary-grid dash-metrics">
      <div class="metric"><span>${dashEscape(current.label)}</span><strong>${dashLb(current.totals.tonnage)}</strong></div>
      <div class="metric"><span>Cumulative</span><strong>${dashLb(current.cumulative)}</strong><small>through this period</small></div>
      <div class="metric"><span>Lifetime</span><strong>${dashLb(lifetime.tonnage)}</strong><small>${lifetime.sessions} ${lifetime.sessions === 1 ? "workout" : "workouts"}</small></div>
    </div>
    <p class="dash-change">${framing.changeText ? dashEscape(framing.changeText) : ""}</p>
    ${framing.lines.map(line => `<p class="dash-context">${dashEscape(line)}</p>`).join("")}
    ${dashFrame === "lifetime" ? "" : dashBarsHTML(periods)}
    ${dashTalliesLine(current.totals)}
    <h3>By exercise</h3>${dashExerciseHTML(progress)}
    <p><a href="#achievements">Achievements</a></p>
  </section>`;
}

// ---- Achievements view ------------------------------------------------------

function renderAchievements() {
  const history = statsHistory(state.sessions);
  const {earned, metrics} = achievementsMerged(history);
  const earnedIds = new Set(earned.map(trophy => trophy.id));
  const progress = trophyProgress(metrics, earnedIds, {capped: dashCapped()});
  const order = trophyDefinitions().map(def => def.id);
  const sorted = [...earned].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
  return `<section class="panel achievements"><div class="session-head"><div><p class="eyebrow">ACHIEVEMENTS</p><h2>Your trophies</h2></div>
    <a class="button" href="#progress">Back to progress</a></div>
    <p class="intro">Trophies are earned automatically when you finish workouts and are kept permanently. Showing up and finishing counts as much as the weight on the bar.</p>
    ${sorted.length ? `<ul class="trophy-list">${sorted.map(trophy => dashTrophyItem(trophy)).join("")}</ul>` :
      `<p class="muted">Your first trophy arrives when you finish a workout.</p>`}
    ${progress.length ? `<div class="trophy-progress"><h3>Next milestones</h3>${progress.map(dashProgressLine).join("")}</div>` : ""}
  </section>`;
}

document.addEventListener("click", event => {
  const button = event.target.closest?.("[data-dash-frame]");
  if (!button) return;
  dashFrame = button.dataset.dashFrame;
  render();
});

// ---- Weekly progress report (mandate priority 4) -----------------------------
// The top of My progress: the last 7 days against the 7 before, what to be
// proud of, and up to three next steps from the member's own history.
function weeklyReportHTML(now = new Date()) {
  if (typeof statsWeeklyReport !== "function") return "";
  const capped = dashCapped();
  const report = statsWeeklyReport(statsHistory(state.sessions), state.sessions, now,
    {capped, weeklyTarget: typeof cgaAboutWeeklyTarget === "function" ? cgaAboutWeeklyTarget(typeof MOMENTUM_WEEKLY_TARGET !== "undefined" ? MOMENTUM_WEEKLY_TARGET : 2) : (typeof MOMENTUM_WEEKLY_TARGET !== "undefined" ? MOMENTUM_WEEKLY_TARGET : 2)});
  const compare = (value, before, unit) => before ? `${value > before ? "up" : value < before ? "down" : "same as"} ${value === before ? "the 7 days before" : `from ${before}${unit}`}` : "first week to compare";
  const stats = [
    ["Workouts", `${report.workouts}`, compare(report.workouts, report.priorWorkouts, "")],
    ["Sets completed", `${report.sets}`, compare(report.sets, report.priorSets, "")],
    capped ? ["Bodyweight reps", `${report.bodyweightReps}`, "load figures stay off while screening caps apply"]
      : ["Volume lifted", dashLb(report.tonnage ?? 0), report.volumeChange === null ? "first week to compare" : `${report.volumeChange > 0 ? "+" : ""}${report.volumeChange}% vs the 7 days before`],
    ["Average effort", report.avgRpe === null ? "—" : `RPE ${report.avgRpe}`, "how hard sets felt, 1–10"]
  ];
  return `<section class="panel weekly-report" aria-labelledby="weekly-report-heading">
    <h2 id="weekly-report-heading">Your last 7 days</h2>
    <div class="weekly-report-grid">${stats.map(([label, value, note]) =>
      `<div class="momentum-stat"><span>${dashEscape(label)}</span><strong>${dashEscape(value)}</strong><small>${dashEscape(note)}</small></div>`).join("")}</div>
    ${report.recognition.length ? `<h3>Worth celebrating</h3><ul class="weekly-report-list wins">${report.recognition.map(line => `<li>${dashEscape(line)}</li>`).join("")}</ul>` : ""}
    ${report.next.length ? `<h3>Your next steps</h3><ul class="weekly-report-list next">${report.next.map(step => `<li data-report-step="${dashEscape(step.id)}">${dashEscape(step.text)}</li>`).join("")}</ul>` : ""}
  </section>`;
}

// Trophies (v39): automatic achievements, derived from finished sessions.
//
// Every threshold lives in TROPHY_CONFIG below — the one configurable table;
// no other file carries a milestone literal. A trophy is derived by replaying
// the finished sessions in order and noting which session first crossed each
// threshold, so the attribution is deterministic: the same journal always
// yields the same (session key, trophy id) pairs, whenever it is computed.
//
// Trophies are awarded ONLY for finished sessions (statsHistory drops
// everything else). The award key is (account, session key, trophy id); the
// worker stores awards in their own table with INSERT OR IGNORE, so a
// re-finish, an edit or a re-sync can never award the same trophy twice. The
// journal itself is never written.
//
// Consistency and completion count as much as load: of the five families,
// two (sessions finished, weekly consistency) never depend on weight at all.
// Nothing here names a lost streak, a missed target or a "beat" prompt.

const TROPHY_CONFIG = {
  // Cumulative tonnage across every finished session, in lb.
  volume: {unit: "lb", thresholds: [10000, 25000, 50000, 100000, 250000, 500000, 1000000]},
  // Finished sessions, lifetime.
  sessions: {thresholds: [1, 5, 10, 25, 50, 100]},
  // Consecutive program weeks with at least `minSessionsPerWeek` finished
  // sessions. Planned deload weeks count like any other.
  streak: {minSessionsPerWeek: 2, thresholds: [2, 4, 8, 12]},
  // Best estimated max on any one performed exercise vs its first logged
  // estimate, in percent, once it has `minSessions` ordinary sessions logged.
  // Deload and recovery-tier sessions never count toward improvement.
  improvement: {minSessions: 3, thresholds: [5, 10, 20]},
  // Personal records, lifetime count.
  records: {thresholds: [1, 5, 15, 30]}
};

const trophyNumber = value => value.toLocaleString("en-US");

function trophyDefinitions(config = TROPHY_CONFIG) {
  const defs = [];
  for (const target of config.sessions.thresholds) {
    defs.push({id: `sessions-${target}`, family: "sessions", threshold: target,
      title: target === 1 ? "First workout finished" : `${target} workouts finished`,
      detail: `Finished ${target} ${target === 1 ? "workout" : "workouts"} in total.`});
  }
  for (const target of config.streak.thresholds) {
    defs.push({id: `streak-${target}`, family: "streak", threshold: target,
      title: `${target} consistent weeks`,
      detail: `Finished at least ${config.streak.minSessionsPerWeek} workouts in each of ${target} weeks in a row.`});
  }
  for (const target of config.volume.thresholds) {
    defs.push({id: `volume-${target}`, family: "volume", threshold: target,
      title: `${trophyNumber(target)} ${config.volume.unit} lifted`,
      detail: `${trophyNumber(target)} ${config.volume.unit} of completed work across all workouts.`});
  }
  for (const target of config.records.thresholds) {
    defs.push({id: `pr-${target}`, family: "records", threshold: target,
      title: target === 1 ? "First personal record" : `${target} personal records`,
      detail: `Set ${target} personal ${target === 1 ? "record" : "records"} on your estimated top performance.`});
  }
  for (const target of config.improvement.thresholds) {
    defs.push({id: `improve-${target}`, family: "improvement", threshold: target,
      title: `${target}% stronger on a lift`,
      detail: `An exercise's estimated top performance is up ${target}% from where you started.`});
  }
  return defs;
}

const trophyById = id => trophyDefinitions().find(def => def.id === id) ?? null;

// Replay the finished-session history. Returns the derived trophies (one per
// id, attributed to the first session that crossed its threshold) and the
// running metrics the progress lines read.
function trophyDerive(history, config = TROPHY_CONFIG) {
  const defs = trophyDefinitions(config);
  const earned = new Map();
  const award = (family, value, session) => {
    for (const def of defs) {
      if (def.family === family && value >= def.threshold && !earned.has(def.id)) {
        earned.set(def.id, {id: def.id, family, sessionKey: session.key, finishedAt: session.finished});
      }
    }
  };
  const weekCounts = new Map();
  const bestEstimate = new Map();
  const firstEstimate = new Map();
  const ordinarySessions = new Map();
  const metrics = {sessions: 0, volume: 0, records: 0, streak: 0, improvement: 0};
  for (const session of history) {
    metrics.sessions++;
    metrics.volume += session.tonnage;
    weekCounts.set(session.week, (weekCounts.get(session.week) ?? 0) + 1);
    // The run of consecutive qualifying weeks through this session's week.
    const qualifies = week => (weekCounts.get(week) ?? 0) >= config.streak.minSessionsPerWeek;
    if (qualifies(session.week)) {
      let low = session.week, high = session.week;
      while (qualifies(low - 1)) low--;
      while (qualifies(high + 1)) high++;
      metrics.streak = Math.max(metrics.streak, high - low + 1);
    }
    for (const entry of Object.values(session.exercises)) {
      if (entry.kind !== "loaded" || entry.bestEstimate === null) continue;
      const earlier = bestEstimate.get(entry.key);
      if (earlier !== undefined && entry.bestEstimate > earlier && session.context !== "deload") metrics.records++;
      if (earlier === undefined || entry.bestEstimate > earlier) bestEstimate.set(entry.key, entry.bestEstimate);
      if (session.context === "normal" || session.context === "power") {
        ordinarySessions.set(entry.key, (ordinarySessions.get(entry.key) ?? 0) + 1);
        if (!firstEstimate.has(entry.key)) firstEstimate.set(entry.key, entry.bestEstimate);
        if (ordinarySessions.get(entry.key) >= config.improvement.minSessions) {
          const gain = (bestEstimate.get(entry.key) - firstEstimate.get(entry.key)) / firstEstimate.get(entry.key) * 100;
          metrics.improvement = Math.max(metrics.improvement, Math.floor(gain));
        }
      }
    }
    metrics.volume = Math.round(metrics.volume * 100) / 100;
    award("sessions", metrics.sessions, session);
    award("streak", metrics.streak, session);
    award("volume", metrics.volume, session);
    award("records", metrics.records, session);
    award("improvement", metrics.improvement, session);
  }
  return {trophies: [...earned.values()], metrics};
}

// Progress toward the next unearned milestone of each family. Members under
// the screening caps (bodyweight only) see only the completion and
// consistency families, so nothing here points past a cap.
function trophyProgress(metrics, earnedIds, {capped = false, config = TROPHY_CONFIG} = {}) {
  const lines = [];
  const families = capped ? ["sessions", "streak"] : ["sessions", "streak", "volume", "records", "improvement"];
  for (const family of families) {
    const next = trophyDefinitions(config).find(def => def.family === family && !earnedIds.has(def.id));
    if (!next) continue;
    const current = family === "volume" ? Math.floor(metrics.volume) : metrics[family];
    const text = {
      sessions: `${current} of ${next.threshold} workouts finished`,
      streak: `${current} of ${next.threshold} consistent weeks`,
      volume: `${trophyNumber(current)} of ${trophyNumber(next.threshold)} ${config.volume.unit} lifted`,
      records: `${current} of ${next.threshold} personal records`,
      improvement: `${current}% of ${next.threshold}% on your best lift`
    }[family];
    lines.push({family, id: next.id, title: next.title, current, target: next.threshold,
      percent: Math.min(100, Math.round(current / next.threshold * 100)), text});
  }
  return lines;
}

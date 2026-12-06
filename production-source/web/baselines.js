// CGA Athletics — the four Sunday baselines (Phase 1, Card 2, lightest
// form). Pure functions over journal documents the app already stores;
// no new data is collected for any of them. This file is the single
// source for the computations: scripts/build.mjs inlines it into the
// worker bundle ahead of the worker's own code, so the members station
// renders its Sunday numbers with exactly these functions, and
// scripts/sunday-baselines.mjs runs the same code over journal exports.
//
// Inputs: journals = [{ userId, program, doc }] where doc is one
// training_logs document ({ sessions: { "week-day": record, ... },
// conditioning: { "yyyy-mm-dd": entry, ... } }). Set rows live at
// record.sets[exerciseKey][setIndex] = { load, value, rpe, done }.
//
// The four baselines and their methods:
//  1. RPE gap — RPE-template journals only. For every done set with a
//     logged RPE, the gap is (the effort cap the set was prescribed
//     under) − (logged RPE); the cap comes from the record's stamped
//     deployment band (HIGH 8 / MID 7 / LOW 6, one notch lower in a
//     deload block week). The baseline is the mean gap; the Lock's bar
//     is an average gap of at most 1.0.
//  2. Rep prediction — the share of done sets whose logged reps land
//     within 2 of the prescribed target. Prescribed targets live in the
//     program tables, not the journal, so this one needs a resolver:
//     resolveTargets(journal) -> Map of "week-day|logKey" -> target.
//     Without a resolver the baseline reports itself unmeasured rather
//     than guessing.
//  3. Session completion — finished sessions as a share of started
//     sessions (a session counts as started when its record carries a
//     finish, a workout start, a check-in, or any set row at all).
//  4. Retention to date — of member accounts at least 7 days old, the
//     share with a finished session in the last 7 days. Accounts come
//     from the caller (the station's accounts table; the script derives
//     a first-activity proxy when it only has journals).

const cgaBandCaps = { high: 8, mid: 7, low: 6 };

function cgaNumeric(value) {
  if (value === null || value === undefined || value === "") return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}
function cgaSetRows(record) {
  const rows = [];
  for (const sets of Object.values(record?.sets ?? {})) {
    if (!sets || typeof sets !== "object") continue;
    for (const row of Object.values(sets)) if (row && typeof row === "object") rows.push(row);
  }
  return rows;
}
function cgaSessionsOf(doc) {
  return Object.entries(doc?.sessions ?? {}).filter(([, record]) => record && typeof record === "object");
}

function cgaRpeGap(journals) {
  let sum = 0, sets = 0;
  for (const journal of journals) {
    if (journal.program !== "rpe") continue;
    for (const [key, record] of cgaSessionsOf(journal.doc)) {
      const band = record.band ?? record.computedBand;
      if (!Object.hasOwn(cgaBandCaps, band ?? "")) continue;
      const week = Number(key.split("-")[0]);
      const blockWeek = cgaNumeric(record.blockWeek) ?? ((week % 4) + 1);
      const cap = cgaBandCaps[band] - (blockWeek === 4 ? 1 : 0);
      for (const row of cgaSetRows(record)) {
        const rpe = cgaNumeric(row.rpe);
        if (row.done && rpe !== null) { sum += cap - rpe; sets += 1; }
      }
    }
  }
  return { value: sets ? sum / sets : null, sets };
}

function cgaRepPrediction(journals, resolveTargets) {
  if (typeof resolveTargets !== "function") return { pct: null, sets: 0, unmeasured: true };
  let within = 0, sets = 0;
  for (const journal of journals) {
    const targets = resolveTargets(journal);
    if (!targets) continue;
    for (const [key, record] of cgaSessionsOf(journal.doc)) {
      for (const [logKey, exerciseSets] of Object.entries(record.sets ?? {})) {
        const target = targets.get(`${key}|${logKey}`);
        if (!Number.isFinite(target)) continue;
        for (const row of Object.values(exerciseSets ?? {})) {
          const reps = cgaNumeric(row?.value);
          if (row?.done && reps !== null) {
            sets += 1;
            if (Math.abs(reps - target) <= 2) within += 1;
          }
        }
      }
    }
  }
  return { pct: sets ? (within / sets) * 100 : null, sets, within };
}

function cgaSessionCompletion(journals) {
  let started = 0, finished = 0;
  for (const journal of journals) {
    for (const [, record] of cgaSessionsOf(journal.doc)) {
      const isFinished = typeof record.finished === "string" && record.finished.length > 0;
      const isStarted = isFinished || record.workoutStartedAt != null ||
        record.checkin != null || cgaSetRows(record).length > 0;
      if (isStarted) started += 1;
      if (isFinished) finished += 1;
    }
  }
  return { started, finished, pct: started ? (finished / started) * 100 : null };
}

function cgaLastActivity(journals) {
  const last = new Map();
  const note = (userId, stamp) => {
    if (typeof stamp !== "string" || !stamp) return;
    if (!last.has(userId) || stamp > last.get(userId)) last.set(userId, stamp);
  };
  for (const journal of journals) {
    for (const [, record] of cgaSessionsOf(journal.doc)) note(journal.userId, record.finished);
    for (const entry of Object.values(journal.doc?.conditioning ?? {})) note(journal.userId, entry?.finished);
  }
  return last;
}

function cgaRetention(accounts, journals, nowISO) {
  const now = Date.parse(nowISO);
  const day = 24 * 60 * 60 * 1000;
  const last = cgaLastActivity(journals);
  let eligible = 0, retained = 0;
  for (const account of accounts ?? []) {
    const created = Date.parse(account.createdAt ?? "");
    if (!Number.isFinite(created) || now - created < 7 * day) continue;
    eligible += 1;
    const activity = last.get(account.userId);
    if (activity && now - Date.parse(activity) <= 7 * day) retained += 1;
  }
  return {
    eligible, retained,
    pct: eligible ? (retained / eligible) * 100 : null,
    accounts: (accounts ?? []).length,
    activeAccounts: [...last.keys()].length
  };
}

function cgaBaselines(journals, options = {}) {
  return {
    rpeGap: cgaRpeGap(journals),
    repPrediction: cgaRepPrediction(journals, options.resolveTargets),
    sessionCompletion: cgaSessionCompletion(journals),
    retention: cgaRetention(options.accounts ?? [], journals, options.now ?? new Date().toISOString())
  };
}

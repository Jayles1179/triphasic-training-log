// Readiness check-in "neck check" (Jason, 2026-12-13; queue task 51).
//
// The check-in now asks first whether the member feels sick, using the
// "neck check" doctors use: symptoms only above the neck (runny nose,
// sneezing, mild sore throat) allow a lighter session; fever, chest,
// stomach or whole-body symptoms mean rest. The rest answer never
// deploys a day (app.js blocks the start button); a head cold is stamped
// on the check-in as illness: "above" and this rule keeps that day at the
// LOW level, whatever the other answers say. The score itself and every
// other rule are unchanged — the six check-in templates share one
// rpeCheckinResult, wrapped here once.
if (typeof rpeCheckinResult === "function") {
  const cgaTemplateCheckinResult = rpeCheckinResult;
  // eslint-disable-next-line no-global-assign
  rpeCheckinResult = function (checkin, experience) {
    const result = cgaTemplateCheckinResult(checkin, experience);
    if (checkin?.illness === "above" && result?.band && result.band !== "low") {
      return { ...result, band: "low", capsFired: [...(result.capsFired ?? []), "head-cold symptoms"] };
    }
    return result;
  };
}

// Readiness Rubric v2 on every daily check-in (queue task 35; rubric from
// the Dec 9 Roundtable Packet v2, settled in task 33 — see
// production-source/readiness/README.md). The same tested scoring code the
// Worker uses is served to the browser as readiness-v2.js. The check-in's
// own answers feed it — nothing is asked twice — plus the member's usual
// work, asked once and remembered.
//
// Settled rule (task 33, Jason Dec 14: respect the program's structure,
// never override primary lifts). The template's own level (HIGH/MID/LOW,
// from its own check-in rules) stands — it alone decides which main lift
// the day has. The v2 tier then works as an overlay on that day (task 36):
// RPE capped (Tier 2: 8, Tier 3: 7, Tier 4: 5) on every capped exercise,
// and at Tier 3/4 the non-primary work trimmed (sets x0.725 / x0.5).
// Primary lifts keep every set; benchmark/test work is untouched. Pain
// still swaps the painful slot through the template's own rules. FURNACE
// has no primary lifts — its level is the circuit clock — so there the
// tier lowers the level (Tier 2 MID, 3/4 LOW) and the circuit stays.
const cgaReadinessAreaMap = {
  quads: ["knee"], calves: ["knee"], hamstrings: ["hip"], lowback: ["low_back"],
  chest: ["shoulder"], shoulders: ["shoulder"], upperback: ["shoulder"], grip: ["elbow_wrist"],
  fullbody: ["knee", "low_back", "shoulder", "elbow_wrist", "hip"]
};
const cgaJobTierLabels = { 1: "Mostly seated", 2: "On my feet / mixed physical", 3: "Heavy physical work" };
function cgaJobTierKey() {
  let account = "local";
  try { if (typeof journalAccount !== "undefined" && journalAccount) account = journalAccount; } catch { /* harness */ }
  return "cga-job-tier:" + account;
}
function cgaJobTier() {
  try { const v = Number(localStorage.getItem(cgaJobTierKey())); return [1, 2, 3].includes(v) ? v : null; }
  catch { return null; }
}
function cgaSetJobTier(tier) {
  try { if ([1, 2, 3].includes(tier)) localStorage.setItem(cgaJobTierKey(), String(tier)); else localStorage.removeItem(cgaJobTierKey()); }
  catch { /* storage unavailable: the tier is asked again next time */ }
}
function cgaLocalDate() {
  const d = new Date();
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, "0"), String(d.getDate()).padStart(2, "0")].join("-");
}
// Packet v2 feedback loop: the last finished sessions whose logged RPE beat
// their level's cap by 1.5 or more, counted back from the newest.
function cgaRpeOverrunSessions() {
  try {
    if (typeof state === "undefined" || typeof sessionRpeSummary !== "function" || typeof rpeBandCaps === "undefined") return 0;
    const finished = Object.values(state.sessions ?? {}).filter(r => r?.finished && ["high", "mid", "low"].includes(r.band))
      .sort((a, b) => String(b.finished).localeCompare(String(a.finished)));
    let count = 0;
    for (const record of finished) {
      const avg = sessionRpeSummary(record).average;
      if (avg === null || avg - rpeBandCaps[record.band] < 1.5) break;
      count++;
    }
    return count;
  } catch { return 0; }
}
// The check-in's answers in the rubric's terms. Workday 1-10 → today's
// shift; energy 1-10 (10 best) → stress 1-5 (1 best); soreness 1-10 → 1-5;
// sleep choice → hours (unanswered: the pillar is skipped, not zeroed);
// any area marked Pain → acute pain in the mapped body areas.
function cgaReadinessInput(checkin) {
  const fatigue = Array.isArray(checkin?.fatigue) ? checkin.fatigue : [];
  const painAreas = [...new Set(fatigue.filter(f => f?.kind === "pain").flatMap(f => cgaReadinessAreaMap[f.area] ?? []))];
  const w = Number(checkin.workdayRpe);
  const clamp5 = v => Math.min(5, Math.max(1, v));
  const input = {
    date: cgaLocalDate(),
    jobTier: cgaJobTier() ?? 1,
    shift: w <= 1 ? "off" : w <= 3 ? "light" : w <= 6 ? "normal" : w <= 8 ? "hard" : "brutal",
    stress: clamp5(Math.ceil((11 - Number(checkin.energy)) / 2)),
    soreness: clamp5(Math.ceil(Number(checkin.soreness) / 2)),
    acutePain: painAreas.length > 0,
    painAreas,
    feelingSick: checkin.illness === "below",
    source: "checkin"
  };
  if (Number.isFinite(Number(checkin.sleepHours)) && checkin.sleepHours !== undefined) input.sleepHours = Number(checkin.sleepHours);
  const overrun = cgaRpeOverrunSessions();
  if (overrun) input.rpeOverrunSessions = Math.min(10, overrun);
  return input;
}
function cgaReadinessLimit(tier) { return ({ 1: "high", 2: "mid", 3: "low", 4: "low" })[tier] ?? null; }
if (typeof rpeCheckinResult === "function") {
  const cgaNeckCheckResult = rpeCheckinResult;
  // eslint-disable-next-line no-global-assign
  rpeCheckinResult = function (checkin, experience) {
    const result = cgaNeckCheckResult(checkin, experience);
    if (!result?.band || !checkin || typeof cgaReadinessV2 === "undefined") return result;
    try {
      const input = cgaReadinessInput(checkin);
      const scored = cgaReadinessV2.scoreReadiness(input);
      const furnace = typeof programMeta !== "undefined" && programMeta.program === "furnace";
      const order = { low: 1, mid: 2, high: 3 };
      const limit = furnace ? cgaReadinessLimit(scored.tier) : null;
      const limited = !!limit && order[result.band] > order[limit];
      return {
        ...result, templateBand: result.band, band: limited ? limit : result.band,
        readinessV2: {
          version: scored.configVersion, total: Math.round(scored.total), tier: scored.tier, baseTier: scored.baseTier,
          overrides: scored.overrides, limit: limit ?? undefined, limited, restRecommended: scored.tier === 4,
          jobTier: input.jobTier, jobTierAssumed: cgaJobTier() === null, notice: scored.notice, input
        }
      };
    } catch { return result; }
  };
}

// ---- The tier overlay on the deployed day (task 36) ----------------------
function cgaReadinessRx(tier) {
  const rx = typeof cgaReadinessV2 !== "undefined" ? cgaReadinessV2.CONFIG.prescription[tier] : null;
  return rx && tier >= 2 ? { cap: rx.cap, fraction: rx.fraction } : null;
}
// The template's primary work for the day, from its own session builder:
// the main lifts (role "main"), the anchor entry, conjugate's main lifts
// and benchmarks. Unknown builder: nothing is set-trimmed (cap only).
function cgaReadinessPrimaryIds(week, day, record) {
  try {
    let built = null;
    if (typeof rpeSessionBuild === "function") built = rpeSessionBuild(week, day, record);
    else if (typeof athSessionBuild === "function") built = athSessionBuild(week, day, record);
    else if (typeof conjSessionBuild === "function") built = conjSessionBuild(week, day, typeof rpeSettings === "function" ? rpeSettings() : undefined);
    if (!built || !Array.isArray(built.entries)) return null;
    return new Set(built.entries.filter(e => e.role === "main" || e.role === "benchmark" || e.anchorEntry || e.ex?.conjMain).map(e => e.ex?.id).filter(Boolean));
  } catch { return null; }
}
function cgaReadinessSession(session, week, day, record) {
  const stamp = record?.readinessScore;
  if (!session || !Array.isArray(session.exercises)) return session;
  if (!stamp || stamp.version !== "readiness-v2") {
    const pre=record?.preFlight;
    // New slider answers are subjective pace guidance, never fabricated
    // rubric inputs. For low readings, only lower existing effort ceilings.
    // Keep all primary/secondary exercise IDs and sets, tests, circuit
    // clocks, optional/recovery and unload sessions exactly as authored.
    if (!pre || pre.skipped || pre.readiness_score>4 || !Number.isInteger(pre.readiness_score) ||
        session.optional || session.rpeDeload || session.rpeAnchor==="conditioning" ||
        session.furnaceCircuit || (typeof cgaIsUnloadWeek==="function" && cgaIsUnloadWeek(week))) return session;
    const cap=pre.readiness_score<=2 ? 5 : 7;
    return {...session, exercises:session.exercises.map(exercise=>
      (typeof cgaIsTestExercise==="function" && cgaIsTestExercise(exercise)) || exercise.benchmark
        ? exercise : {...exercise, readinessAlternativeCap:cap,
          ...(Number.isFinite(exercise.cap) && exercise.cap>cap ? {cap, readinessCapFrom: exercise.cap} : {})})};
  }
  if (typeof programMeta !== "undefined" && programMeta.program === "furnace") return session;
  const rx = cgaReadinessRx(stamp.tier);
  if (!rx) return session;
  const primary = cgaReadinessPrimaryIds(week, day, record);
  const isTest = exercise => typeof cgaIsTestExercise === "function" ? cgaIsTestExercise(exercise) : exercise?.benchmark === true;
  const logged = exercise => typeof cgaLoggedSetCount === "function" ? cgaLoggedSetCount(record, exercise) : 0;
  let trimmed = 0;
  const exercises = session.exercises.map(exercise => {
    if (isTest(exercise)) return exercise;
    // Preserve uncapped original work, but a replacement may introduce a
    // heavier resistance prescription. Carry the overlay to swap resolution.
    let next = { ...exercise, readinessAlternativeCap:rx.cap };
    if (Number.isFinite(exercise.cap) && exercise.cap > rx.cap) next = { ...next, cap: rx.cap, readinessCapFrom: exercise.cap };
    const isPrimary = !primary || primary.has(exercise.id) || exercise.conjMain === true;
    if (!isPrimary && rx.fraction < 1 && Number.isFinite(exercise.sets) && exercise.sets > 1) {
      const sets = Math.max(1, Math.round(exercise.sets * rx.fraction), logged(exercise));
      if (sets < exercise.sets) { next = { ...next, sets, readinessFromSets: exercise.sets }; trimmed++; }
    }
    return next;
  });
  const note = `Readiness Tier ${stamp.tier} (${stamp.total}/100): RPE capped at ${rx.cap}${trimmed ? ", extra work trimmed" : ""} — your main lift keeps every set.`;
  return { ...session, exercises, readinessOverlay: { tier: stamp.tier, cap: rx.cap, fraction: rx.fraction }, focus: note + (session.focus ? " " + session.focus : "") };
}
if (typeof getSession === "function") {
  const cgaTemplateSessionForReadiness = getSession;
  // eslint-disable-next-line no-global-assign
  getSession = function (week, day, record) {
    return cgaReadinessSession(cgaTemplateSessionForReadiness(week, day, record), week, day, record);
  };
}

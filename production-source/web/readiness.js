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
// work, asked once and remembered. The template's level is computed first
// exactly as before; the v2 tier can only LOWER it (Tier 1 HIGH, 2 MID,
// 3 LOW, 4 LOW with rest recommended). Each template's own HIGH/MID/LOW
// prescriptions then build the day, so program structure and primary
// lifts are never overridden by the score.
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
      const limit = cgaReadinessLimit(scored.tier), order = { low: 1, mid: 2, high: 3 };
      const limited = order[result.band] > order[limit];
      return {
        ...result, templateBand: result.band, band: limited ? limit : result.band,
        readinessV2: {
          version: scored.configVersion, total: Math.round(scored.total), tier: scored.tier, baseTier: scored.baseTier,
          overrides: scored.overrides, limit, limited, restRecommended: scored.tier === 4,
          jobTier: input.jobTier, jobTierAssumed: cgaJobTier() === null, notice: scored.notice, input
        }
      };
    } catch { return result; }
  };
}

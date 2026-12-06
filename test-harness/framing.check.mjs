// Adaptive-framing copy rules (v39, safety-critical).
//
// Intentional volume reductions — deload weeks, recovery-tier (LOW) days and
// explosive-power phases — are framed neutrally or positively, never as
// regression, and the percentage display carries that context. Nothing may
// pressure the member: no "beat last week", no streak-loss shaming, no
// load-chasing. Members under the screening caps see completion and
// consistency milestones only.
//
// Run: node framing.check.mjs   (exit code 0 = all passed)
import { readFileSync } from "node:fs";
import { loadStats, makeChecker, read } from "./stats-vm.mjs";

const { check, finish } = makeChecker();
const { run } = loadStats();

// Words and phrases that pressure, shame or chase load.
const BANNED = /\b(beat|regress\w*|fail(ed|ure|s)?|lost|lose|loss|broke(n)?|break(ing)? your|miss(ed|ing)?|behind|lazy|weak(er)?|slack\w*|push harder|go heavier|heavier|must|need to|catch up|max out|more weight|add weight|don't stop|keep (up )?your streak|streak (lost|broken|at risk))\b/i;

const squat = (...sets) => ({ squat: Object.fromEntries(sets.map(([load, value], index) => [index, { load, value, rpe: 7, done: true }])) });
const at = (iso, sets, extra = {}) => ({ finished: iso, sets, ...extra });
const framingFor = (sessions, frame, label) => run(`
  const periods = statsPeriods(statsHistory(${JSON.stringify(sessions)}), "${frame}");
  const period = periods.find(p => p.label === ${JSON.stringify(label)});
  return period ? statsFramingFor(period) : null;`);

// 1. Deload week: Week 9 (index 8) is the planned unload, much lighter than Week 8.
const deload = framingFor({
  "7-0": at("2026-03-02T12:00:00.000Z", squat([250, 5], [250, 5])),
  "8-0": at("2026-03-09T12:00:00.000Z", squat([150, 5]))
}, "week", "Week 9");
check("deload week: the -70% drop is shown WITH the baseline named", deload.changeText === "-70% vs Week 8", deload.changeText);
check("deload week: framed as a planned lighter week, never as regression",
  deload.lines.some(line => /Planned lighter week/.test(line)) && deload.lighter === true && deload.tone === "neutral", JSON.stringify(deload.lines));

// 2. Recovery-tier (LOW readiness) day.
const recovery = framingFor({
  "0-0": at("2026-03-02T12:00:00.000Z", squat([200, 5], [200, 5])),
  "1-0": at("2026-03-09T12:00:00.000Z", squat([120, 5]), { band: "low" })
}, "week", "Week 2");
check("recovery-tier day: framed as lighter by design", recovery.lines.some(line => /Recovery-tier day — lighter by design/.test(line)) && recovery.changeText === "-70% vs Week 1");

// 3. Explosive-power phase (weeks 5-8 of the Triphasic block).
const power = framingFor({
  "3-0": at("2026-03-02T12:00:00.000Z", squat([220, 5], [220, 5])),
  "4-0": at("2026-03-09T12:00:00.000Z", squat([220, 3]))
}, "week", "Week 5");
check("explosive-power phase: percentage carries the phase context (jumps and throws tracked separately)",
  power.lines.some(line => /Explosive-power phase/.test(line)) && /vs Week 4$/.test(power.changeText), JSON.stringify(power));

// 4. An ordinary drop is context, not a verdict; a rise after a deload is expected, not a milestone.
const ordinary = framingFor({
  "1-0": at("2026-03-02T12:00:00.000Z", squat([200, 5], [200, 5])),
  "2-0": at("2026-03-09T12:00:00.000Z", squat([200, 5]))
}, "week", "Week 3");
check("ordinary lower week: neutral line, no scolding", ordinary.change === -50 && ordinary.lines.join() === "Lower weeks are a normal part of training.", JSON.stringify(ordinary.lines));
const afterDeload = run(`
  const periods = statsPeriods(statsHistory(${JSON.stringify({
    "8-0": at("2026-03-02T12:00:00.000Z", squat([150, 5])),
    "9-0": at("2026-03-09T12:00:00.000Z", squat([200, 5], [200, 5]))
  })}), "week");
  return statsFramingFor(periods[1]);`);
check("a rise after a planned lighter week says differences are expected", afterDeload.lines.some(line => /planned lighter work, so differences are expected/.test(line)));
const highEffort = run(`
  const rows = {squat: {0: {load: 200, value: 5, rpe: 9.5, done: true}}};
  const periods = statsPeriods(statsHistory({"1-0": {finished: "2026-03-02T12:00:00.000Z", sets: rows}}), "week");
  return statsFramingFor(periods[0]);`);
check("very high average effort is met with a recovery note, not praise for load",
  highEffort.lines.some(line => /recovery is part of progress/.test(line)));

// 5. Every string the system can show to a member passes the banned-wording rule.
const strings = [];
const collect = value => { if (typeof value === "string") strings.push(value); else if (value && typeof value === "object") Object.values(value).forEach(collect); };
[deload, recovery, power, ordinary, afterDeload, highEffort].forEach(collect);
collect(run(`return STATS_FRAMING_NOTES;`));
collect(run(`return trophyDefinitions().map(d => [d.title, d.detail]);`));
collect(run(`
  const metrics = {sessions: 4, volume: 9000, records: 0, streak: 1, improvement: 0};
  return [trophyProgress(metrics, new Set()), trophyProgress(metrics, new Set(), {capped: true})].map(list => list.map(l => [l.title, l.text]));`));
const offenders = strings.filter(text => BANNED.test(text));
check(`no generated copy (${strings.length} strings: framing, notes, trophy titles/details, progress lines) uses pressure, shaming or load-chasing wording`,
  offenders.length === 0, offenders.join(" | "));

// 6. The source of the user-facing modules, comments stripped, is clean too.
const stripComments = source => source.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter(line => !/^\s*\/\//.test(line)).join("\n");
for (const file of ["stats.js", "trophies.js", "dashboard.js"]) {
  const code = stripComments(read(file));
  const hit = code.match(new RegExp(BANNED.source, "gi"));
  check(`${file}: no banned wording in code or string literals`, !hit, hit ? hit.join(", ") : "");
}

// 7. Capped members: completion and consistency only.
const capped = run(`
  const metrics = {sessions: 4, volume: 9000, records: 2, streak: 1, improvement: 8};
  return {free: trophyProgress(metrics, new Set()).map(l => l.family), capped: trophyProgress(metrics, new Set(), {capped: true}).map(l => l.family)};`);
check("under the screening caps only completion and consistency milestones are shown",
  capped.capped.join() === "sessions,streak" && capped.free.includes("volume") && capped.free.includes("records"), JSON.stringify(capped));
const dashboardSource = read("dashboard.js");
check("the dashboard hides load-based progress when screening caps are in force",
  /dashCapped\(\)/.test(dashboardSource) && /capped: dashCapped\(\)/.test(dashboardSource));

// 8. Trophies are not driven by load alone: two of five families need no weight on the bar.
const families = run(`return [...new Set(trophyDefinitions().map(d => d.family))];`);
check("achievements reward consistency and completion as much as load (sessions + weekly consistency families exist)",
  families.includes("sessions") && families.includes("streak") && families.length === 5, families.join());
const streakDef = run(`return trophyDefinitions().filter(d => d.family === "streak").map(d => d.detail);`);
check("the streak trophies describe what was done, never what could be lost", streakDef.every(text => /^Finished at least \d+ workouts in each of \d+ weeks in a row\.$/.test(text)));

finish();

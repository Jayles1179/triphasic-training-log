// Progression-dashboard derivation checks (v39).
//
// Loads the real stats module over the real Triphasic program tables and
// proves, with hand-computed fixtures: the week / month / block / session /
// lifetime ranges group the right sessions; each period's percentage change
// is measured against the comparable prior period and NAMES that baseline;
// cumulative totals add up; personal records are detected strictly (first
// appearance and ties are not records, deload sessions never set one); stats
// follow the performed-exercise key so a swap and its original stay
// distinct; and the derivation is read-only and repeatable.
//
// Run: node dashboard.check.mjs   (exit code 0 = all passed)
import { loadStats, makeChecker } from "./stats-vm.mjs";

const { check, finish } = makeChecker();
const { run } = loadStats();

const squat = (...sets) => ({ squat: Object.fromEntries(sets.map(([load, value], index) => [index, { load, value, rpe: 7, done: true }])) });
const at = (iso, sets, extra = {}) => ({ finished: iso, sets, ...extra });
const sessions = {
  "0-0": at("2026-03-02T12:00:00.000Z", squat([200, 5])), // 1000
  "1-0": at("2026-03-09T12:00:00.000Z", squat([210, 5], [210, 5])), // 2100
  // 1000 barbell + 400 for a goblet-squat swap logged under its own performed key
  "2-0": at("2026-03-16T12:00:00.000Z", { ...squat([200, 5]), "squat:goblet-squat": { 0: { load: 40, value: 10, rpe: 6, done: true } } }),
  "3-0": at("2026-04-06T12:00:00.000Z", squat([220, 5], [220, 5])), // 2200
  "8-0": at("2026-04-13T12:00:00.000Z", squat([150, 5])), // 750 — Week 9 is the planned unload
  "5-0": { sets: squat([400, 5]) } // never finished: must not appear anywhere
};
const S = JSON.stringify(sessions);
const periods = frame => run(`
  const history = statsHistory(${S});
  return statsPeriods(history, "${frame}").map(p => ({id: p.id, label: p.label, tonnage: p.totals.tonnage, sessions: p.totals.sessions,
    cumulative: p.cumulative, baseline: p.baseline ? p.baseline.label : null, change: statsChange(p), kinds: p.kinds,
    framing: statsFramingFor(p)}));`);

const weeks = periods("week");
const byLabel = (list, label) => list.find(period => period.label === label);
check("week frame groups finished sessions by program week (W1, W2, W3, W4, W9; the unfinished 5-0 is absent)",
  weeks.map(w => w.label).join() === "Week 1,Week 2,Week 3,Week 4,Week 9", weeks.map(w => w.label).join());
check("week volume is hand-computed: W1 1000, W2 2100, W3 1400 (1000 + 400 swap), W4 2200, W9 750",
  weeks.map(w => w.tonnage).join() === "1000,2100,1400,2200,750", weeks.map(w => w.tonnage).join());
check("W2 vs W1: +110%, baseline named 'Week 1'", byLabel(weeks, "Week 2").change === 110 && byLabel(weeks, "Week 2").baseline === "Week 1");
check("W3 vs W2: -33.3%, baseline named 'Week 2'", byLabel(weeks, "Week 3").change === -33.3 && byLabel(weeks, "Week 3").baseline === "Week 2");
check("W4 vs W3: +57.1%, baseline named 'Week 3'", byLabel(weeks, "Week 4").change === 57.1 && byLabel(weeks, "Week 4").baseline === "Week 3");
check("a week with no immediately prior logged week has no baseline and no percentage (Week 9)",
  byLabel(weeks, "Week 9").baseline === null && byLabel(weeks, "Week 9").change === null);
check("the first period has no comparison either", byLabel(weeks, "Week 1").change === null);
check("cumulative totals run oldest to newest: 1000, 3100, 4500, 6700, 7450",
  weeks.map(w => w.cumulative).join() === "1000,3100,4500,6700,7450", weeks.map(w => w.cumulative).join());
check("change text names the baseline on screen", byLabel(weeks, "Week 2").framing.changeText === "+110% vs Week 1",
  byLabel(weeks, "Week 2").framing.changeText);

const months = periods("month");
check("month frame: March 2026 (3 sessions, 4500) then April 2026 (2 sessions, 2950)",
  months.length === 2 && months[0].tonnage === 4500 && months[0].sessions === 3 && months[1].tonnage === 2950 && months[1].sessions === 2,
  JSON.stringify(months.map(m => [m.label, m.tonnage, m.sessions])));
check("April vs the prior calendar month: -34.4%, baseline named", months[1].change === -34.4 &&
  /March 2026/.test(months[1].baseline) && /vs .*March 2026/.test(months[1].framing.changeText), JSON.stringify([months[1].change, months[1].baseline]));

const blocks = periods("block");
check("block frame: the Triphasic program's first block (weeks 1-9) holds every session, one period, no baseline",
  blocks.length === 1 && blocks[0].label === "Block 1" && blocks[0].tonnage === 7450 && blocks[0].baseline === null, JSON.stringify(blocks));
check("a block containing the planned unload is flagged as including lighter work", blocks[0].kinds.includes("deload"));

const lifetime = periods("lifetime");
check("lifetime frame: one period with every finished session, 7450 lb", lifetime.length === 1 && lifetime[0].tonnage === 7450 && lifetime[0].sessions === 5);

const sessionFrame = periods("session");
const w2 = sessionFrame.find(p => p.id === "1-0");
check("session frame compares with the previous session on the same training day (Week 2 Day 1 vs Week 1 Day 1: +110%)",
  w2.change === 110 && w2.baseline === "Week 1 · Day 1", JSON.stringify([w2.change, w2.baseline]));

// Block boundaries come from the program's unloading phases.
const blockTable = run(`return statsBlocks().map(b => [b.start, b.end]);`);
check("Triphasic blocks end after the unloading week: [0,9) and [9,17)", JSON.stringify(blockTable) === "[[0,9],[9,17]]", JSON.stringify(blockTable));

// Personal records.
const progress = run(`
  const progress = statsExerciseProgress(statsHistory(${S}));
  const squat = progress.squat;
  return {keys: Object.keys(progress).sort(), records: squat.records.map(r => [r.session, r.estimate, r.previous]),
    best: squat.bestSet, estimate: squat.bestEstimate, tonnage: squat.tonnage, swapTonnage: progress["squat:goblet-squat"].tonnage};`);
check("progress is keyed by performed exercise: squat and squat:goblet-squat stay distinct",
  progress.keys.join() === "squat,squat:goblet-squat", progress.keys.join());
check("PR detection: Week 2 (210x5, est 245) and Week 4 (220x5, est 256.7) are records; the first appearance, Week 3's lower set and the deload are not",
  JSON.stringify(progress.records) === "[[\"1-0\",245,233.3],[\"3-0\",256.7,245]]", JSON.stringify(progress.records));
check("best set and estimated top performance", progress.best.load === 220 && progress.best.value === 5 && progress.estimate === 256.7);
check("per-exercise volume totals follow the performed key (squat 7050, goblet squat 400)", progress.tonnage === 7050 && progress.swapTonnage === 400);

const ties = run(`
  const sessions = ${JSON.stringify({
    "0-0": at("2026-03-02T12:00:00.000Z", squat([200, 5])),
    "1-0": at("2026-03-09T12:00:00.000Z", squat([200, 5])),
    "8-1": at("2026-04-13T12:00:00.000Z", squat([300, 5]))
  })};
  return statsExerciseProgress(statsHistory(sessions)).squat.records.length;`);
check("an equal estimate is not a record, and a deload-week session never sets one", ties === 0, String(ties));

// Idempotent, read only.
const stable = run(`
  const sessions = ${S};
  const before = JSON.stringify(sessions);
  const one = JSON.stringify(statsPeriods(statsHistory(sessions), "week"));
  const two = JSON.stringify(statsPeriods(statsHistory(sessions), "week"));
  return {same: one === two, untouched: JSON.stringify(sessions) === before};`);
check("deriving the dashboard twice gives identical figures and never mutates the journal", stable.same && stable.untouched);

finish();

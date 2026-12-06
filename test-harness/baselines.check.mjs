// Sunday baselines checks (Phase 1, Card 2): the four baselines in
// web/baselines.js, computed over fabricated journals whose expected
// values are known by construction — the RPE gap against the stamped
// band caps (deload notch included), rep prediction against a target
// resolver, session completion, and retention against account ages.
// The worker station renders three of the four with this same module
// (inlined by the build); the screening suite proves that surface
// exists, this suite proves the arithmetic.
//
// Run: node baselines.check.mjs   (exit code 0 = all checks passed)
import { readFileSync } from "node:fs";
import vm from "node:vm";

const results = [];
function check(name, condition, detail = "") {
  results.push({ name, pass: !!condition });
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}
const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
const context = vm.createContext({ console });
vm.runInContext(readFileSync(SOURCE_DIR + "web/baselines.js", "utf8") + `
;globalThis.__api = { cgaBaselines, cgaRpeGap, cgaRepPrediction, cgaSessionCompletion, cgaRetention };`, context);
const { cgaBaselines, cgaRpeGap, cgaRepPrediction, cgaSessionCompletion, cgaRetention } = context.__api;

const set = (rpe, value, done = true) => ({ load: "100", value: String(value), rpe: String(rpe), done });
const rpeJournal = {
  sessions: {
    // HIGH band, block week 1: cap 8. Gaps: 8-7=1, 8-8=0.
    "0-0": { band: "high", blockWeek: 1, finished: "2026-12-03T15:00:00.000Z",
      sets: { "rpe-squat": { "0": set(7, 5), "1": set(8, 5) } } },
    // MID band in a deload block week: cap 7-1=6. Gap: 6-6=0. Started, unfinished.
    "0-1": { band: "mid", blockWeek: 4, sets: { "rpe-bench": { "0": set(6, 8) } } },
    // LOW band, check-in only: started, no sets, unfinished.
    "1-0": { band: "low", blockWeek: 1, checkin: { workdayRpe: 5, energy: 5, soreness: 5 }, sets: {} },
    // No band stamp: contributes nothing to the gap.
    "1-1": { finished: "2026-12-04T15:00:00.000Z", sets: { "rpe-row": { "0": set(9, 10) } } }
  },
  conditioning: {}
};
const forgedJournal = {
  sessions: {
    "0-0": { finished: "2026-11-26T04:57:25.870Z", sets: { squat: { "0": set(6, 5) } } },
    "0-1": { finished: "2026-11-28T04:57:25.870Z", sets: { bench: { "0": set(7, 5) } } }
  },
  conditioning: {}
};
const journals = [
  { userId: "casey", program: "rpe", doc: rpeJournal },
  { userId: "jason", program: "triphasic", doc: forgedJournal }
];

const gap = cgaRpeGap(journals);
check("RPE gap averages (cap − logged RPE) over done sets in banded RPE sessions",
  gap.sets === 3 && Math.abs(gap.value - 1 / 3) < 1e-9, `value=${gap.value} sets=${gap.sets}`);
check("RPE gap ignores other programs and unbanded records", cgaRpeGap([journals[1]]).sets === 0);

const completion = cgaSessionCompletion(journals);
check("session completion counts started vs finished across journals",
  completion.started === 6 && completion.finished === 4 && Math.abs(completion.pct - (4 / 6) * 100) < 1e-9,
  JSON.stringify(completion));

const targets = new Map([["0-0|rpe-squat", 5], ["0-1|rpe-bench", 5]]);
const prediction = cgaRepPrediction(journals, () => targets);
check("rep prediction: within 2 of target counts, outside does not",
  prediction.sets === 3 && prediction.within === 2 && Math.abs(prediction.pct - (2 / 3) * 100) < 1e-9,
  JSON.stringify(prediction));
check("rep prediction without a resolver reports itself unmeasured",
  cgaRepPrediction(journals).pct === null && cgaRepPrediction(journals).unmeasured === true);

const now = "2026-12-06T12:00:00.000Z";
const accounts = [
  { userId: "casey", createdAt: "2026-11-16T12:00:00.000Z" },
  { userId: "drew", createdAt: "2026-11-16T12:00:00.000Z" },
  { userId: "newbie", createdAt: "2026-12-05T12:00:00.000Z" }
];
const retentionJournals = [
  { userId: "casey", program: "rpe", doc: { sessions: { "0-0": { finished: "2026-12-03T15:00:00.000Z", sets: {} } }, conditioning: {} } },
  { userId: "drew", program: "rpe", doc: { sessions: { "0-0": { finished: "2026-11-06T15:00:00.000Z", sets: {} } }, conditioning: {} } }
];
const retention = cgaRetention(accounts, retentionJournals, now);
check("retention: of members 7+ days old, those active in the last 7 days",
  retention.eligible === 2 && retention.retained === 1 && retention.pct === 50, JSON.stringify(retention));
check("retention with no eligible accounts reports counts, not a fake percentage",
  cgaRetention([accounts[2]], retentionJournals, now).pct === null);

const all = cgaBaselines(journals, { accounts, now, resolveTargets: () => targets });
check("the combined entry point returns all four baselines",
  all.rpeGap.sets === 3 && all.sessionCompletion.started === 6 &&
  all.repPrediction.sets === 3 && typeof all.retention === "object");

const failed = results.filter(result => !result.pass);
console.log(`\n${results.length - failed.length}/${results.length} baselines checks passed`);
if (failed.length) process.exit(1);

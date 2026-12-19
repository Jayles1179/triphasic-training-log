// Weekly progress report (mandate priority 4): last 7 days vs the 7 before,
// recognition and at most three next steps, from hand-computed fixtures over
// the real program, stats and dashboard modules. Also re-verifies the volume,
// PR and history figures the report depends on.
// Run: node test-harness/weekly-report.check.mjs
import { loadStats, makeChecker, read } from "./stats-vm.mjs";
import vm from "node:vm";

const { check, finish } = makeChecker();
const { context, run } = loadStats();
const sq = (...sets) => ({ squat: Object.fromEntries(sets.map(([load, value, rpe = 7], i) => [i, { load, value, rpe, done: true }])) });
const at = (iso, sets, extra = {}) => ({ finished: iso, sets, ...extra });
const NOW = "2026-03-30T12:00:00.000Z";
const report = (sessions, opts = {}, now = NOW) => run(`return statsWeeklyReport(statsHistory(${JSON.stringify(sessions)}), ${JSON.stringify(sessions)}, new Date("${now}"), ${JSON.stringify(opts)});`);

// Two earlier weeks, then the report week (Mar 23 12:00 → Mar 30 12:00].
const base = {
  "0-0": at("2026-03-10T12:00:00.000Z", sq([200, 5])),            // 1000 (older than 14 days)
  "1-0": at("2026-03-17T12:00:00.000Z", sq([200, 5])),            // 1000 prior window
  "2-0": at("2026-03-20T12:00:00.000Z", sq([200, 5])),            // 1000 prior window
  "3-0": at("2026-03-24T12:00:00.000Z", sq([210, 5], [210, 5])),  // 2100 PR
  "4-0": at("2026-03-28T12:00:00.000Z", sq([200, 5]), { checkin: { energy: 3 } }), // 1000
  "5-0": { sets: sq([400, 5]) }                                    // unfinished: never counted
};
const r = report(base);
check("window counts only workouts finished in the last 7 days (2), prior 7 days (2)", r.workouts === 2 && r.priorWorkouts === 2, JSON.stringify([r.workouts, r.priorWorkouts]));
check("sets: 3 this week, 2 before", r.sets === 3 && r.priorSets === 2);
check("volume is hand-computed: 3100 lb vs 2000 lb = +55%", r.tonnage === 3100 && r.priorTonnage === 2000 && r.volumeChange === 55, JSON.stringify([r.tonnage, r.volumeChange]));
check("the personal record set this week is reported", r.records.length === 1 && r.records[0].estimate > r.records[0].previous);
check("recognition names the weekly milestone and the PR",
  r.recognition.some(line => /2 workouts in 7 days — you reached the 2-workout weekly milestone/.test(line)) && r.recognition.some(line => /1 new personal record/.test(line)), JSON.stringify(r.recognition));
check("lifetime milestone: the 5th workout lands this week", r.milestone === 5 && r.recognition.some(line => line === "5 workouts completed with CGA."));
check("a 55% volume jump gives a recovery next step", r.next.some(step => step.id === "volume-jump" && /55%/.test(step.text)));
check("at most three next steps, never verdict or streak-loss wording",
  r.next.length <= 3 && !JSON.stringify(r).match(/lost|broke|failed|beat|behind|missed/i));
check("unfinished workouts never enter the report", r.sets === 3);

const quiet = report({ "0-0": at("2026-03-01T12:00:00.000Z", sq([200, 5])) });
check("no workouts in 7 days: a single, encouraging restart step", quiet.workouts === 0 && quiet.next[0].id === "restart" && quiet.recognition.length === 0);
check("new member: first-workout prompt", report({}).next[0].text.startsWith("Finish your first workout"));
const one = report({ "0-0": at("2026-03-29T12:00:00.000Z", sq([100, 5])) });
check("first workout ever is recognized and the frequency step asks for one more",
  one.milestone === 1 && one.recognition.includes("Your first CGA workout is in the books.") && one.next.some(step => step.id === "frequency" && /Plan 1 more workout/.test(step.text)));

const hard = report({ "1-0": at("2026-03-25T12:00:00.000Z", sq([200, 5, 10], [200, 5, 10], [200, 5, 9.5], [200, 5, 8])) });
check("most sets at 9.5–10 → stay at the prescribed effort", hard.next.some(step => step.id === "effort-high"));
const easy = report({ "1-0": at("2026-03-25T12:00:00.000Z", sq([100, 5, 5], [100, 5, 5], [100, 5, 5], [100, 5, 5])) });
check("easy sets (avg RPE 5) → follow the weight suggestion", easy.next.some(step => step.id === "effort-low" && /RPE 5/.test(step.text)));

// Stalled lift: best estimate set in March 3, three ordinary sessions since at or below it, one in the window.
const stall = report({
  "0-0": at("2026-03-03T12:00:00.000Z", sq([250, 5])), "1-0": at("2026-03-10T12:00:00.000Z", sq([240, 5])),
  "2-0": at("2026-03-17T12:00:00.000Z", sq([245, 5])), "3-0": at("2026-03-26T12:00:00.000Z", sq([250, 5]))
});
check("a lift flat for three ordinary workouts → keep reps clean or ask CGA Coach", stall.next.some(step => step.id === "stalled" && /held near/.test(step.text)), JSON.stringify(stall.next));
check("check-ins are suggested only for programs that use them", !r.next.some(step => step.id === "checkin") &&
  report({ "0-0": at("2026-03-01T12:00:00.000Z", sq([200, 5]), { checkin: { energy: 3 } }), "1-0": at("2026-03-29T12:00:00.000Z", sq([200, 5])) }).next.some(step => step.id === "checkin"));

const capped = report(base, { capped: true });
check("screening caps: no load figures, PRs or load advice", capped.tonnage === null && capped.volumeChange === null && capped.records.length === 0 &&
  !capped.next.some(step => ["volume-jump", "effort-low", "stalled"].includes(step.id)) && !JSON.stringify(capped.recognition).includes("record"));
const before = JSON.stringify(base);
report(base);
check("the report is read-only and repeatable", JSON.stringify(base) === before && JSON.stringify(report(base)) === JSON.stringify(r));

// Rendered card: the real dashboard module in the same context.
context.state.sessions = base;
context.screeningCaps = null;
context.localStorage = { getItem: () => null, setItem: () => {} };
context.document = { querySelector: () => ({ content: "test" }), addEventListener: () => {} };
vm.runInContext(read("dashboard.js"), context, { filename: "dashboard.js" });
const html = vm.runInContext(`weeklyReportHTML(new Date("${NOW}"))`, context);
check("the card renders headline, four figures, wins and next steps",
  /<h2 id="weekly-report-heading">Your last 7 days<\/h2>/.test(html) && (html.match(/momentum-stat/g) ?? []).length === 4 &&
  html.includes("3,100 lb") && html.includes("+55% vs the 7 days before") && html.includes("Worth celebrating") && html.includes("Your next steps"), html.slice(0, 400));
context.screeningCaps = { bodyweightOnly: true };
const cappedHTML = vm.runInContext(`weeklyReportHTML(new Date("${NOW}"))`, context);
check("capped card shows bodyweight reps, never pounds", !/ lb/.test(cappedHTML) && cappedHTML.includes("Bodyweight reps"));
const app = read("app.js");
check("My progress shows the report right after the progress overview",
  /\$\{momentumHTML\(\)\}<\/section>` : ""\}\$\{typeof weeklyReportHTML === "function" \? weeklyReportHTML\(\) : ""\}/.test(app));
finish();

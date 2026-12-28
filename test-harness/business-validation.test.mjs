// #292: keeps the business validation framework honest. Offline and read-only.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { finance, scenario, readPanel, panel, evaluate, score, backlogErrors, outputs, OBJECTIONS, PANEL_LABEL } from "../ops/business-validation.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = path => readFileSync(root + path, "utf8");
const json = path => JSON.parse(read(path));
const months = readdirSync(root + "docs/business/assessments").filter(name => /^\d{4}-\d{2}$/.test(name)).sort();
const latest = months.at(-1);
const dir = "docs/business/assessments/" + latest + "/";
const rubric = json("docs/business/rubric.json");
const perfect = () => ({ gates: [], scores: Object.fromEntries(rubric.categories.flatMap(c => c.criteria).map(c => [c.id, { score: 5, evidence: "x" }])) });

test("price, trial and commission match the app, store file, listing and public pages", () => {
  const { verified, scenarios } = json("docs/business/financial-assumptions.json");
  const worker = read("production-source/worker/membership.mjs");
  assert.equal(Number(worker.match(/MEMBERSHIP_PRICE_USD = ([\d.]+)/)[1]), verified.priceUsdPerMonth);
  assert.equal(Number(worker.match(/APPLE_COMMISSION = ([\d.]+)/)[1]), scenarios.base.commission);
  const store = json("ios-app/ios/App/App/CGAAthletics.storekit");
  const plan = store.subscriptionGroups[0].subscriptions[0];
  assert.equal(Number(plan.displayPrice), verified.priceUsdPerMonth);
  assert.equal(plan.introductoryOffer.subscriptionPeriod, "P1W");
  assert.equal(verified.trialDays, 7);
  for (const path of ["production-source/worker/app-pages.mjs", "ios-app/store/listing.md"]) {
    assert.ok(read(path).includes("$" + verified.priceUsdPerMonth), path + " price");
    assert.match(read(path), /7-day (free )?trial/, path + " trial");
  }
});

test("the financial model is right on a hand-worked case and keeps unknowns unknown", () => {
  const r = scenario({ commission: 0.2, refundRate: 0, variableCostPerSubscriber: 1, otherFixedUsdPerMonth: 10, cashMarketingUsdPerMonth: 20,
    founderHoursPerMonth: 10, founderHourValueUsd: 10, founderAcquisitionShare: 0.5, trialsPerMonth: 20, trialToPaid: 0.5, monthlyChurn: 0.1 }, 10, 120);
  assert.equal(r.contributionPerSubscriber, 7);          // 10 * 0.8 - 1
  assert.equal(r.operatingExpensesCash, 40);             // 120/12 + 10 + 20
  assert.equal(r.breakEvenCash, 6);                      // 40 / 7
  assert.equal(r.breakEvenWithFounderTime, 20);          // 140 / 7
  assert.equal(r.lifetimeValue, 70);                     // 7 / 0.1
  assert.equal(r.cacCash, 2);                            // 20 / 10
  assert.equal(r.cacWithFounderTime, 7);                 // (20 + 50) / 10
  assert.equal(r.steadyStateSubscribers, 100);           // 10 / 0.1
  assert.equal(r.trialsPerMonthFor100Paid, 20);          // 100 * 0.1 / 0.5
  assert.equal(r.subscribersMonth12, 71.8);              // 100 * (1 - 0.9^12)
  assert.equal(r.mrrMonth12, 717.57);
  assert.deepEqual(Object.keys(finance()), ["conservative", "base", "optimistic"]);
  // Public repository: actual figures must never be filled in here.
  for (const [key, value] of Object.entries(json("docs/business/financial-assumptions.json").unknownActuals)) assert.equal(value, null, key);
});

test("the panel has 100 distinct, complete, labelled synthetic profiles", () => {
  const profiles = readPanel();
  assert.equal(profiles.length, 100);
  assert.equal(new Set(profiles.map(p => p.id)).size, 100);
  assert.equal(new Set(profiles.map(p => p.persona)).size, 100);
  assert.equal(new Set(profiles.map(({ id, persona, ...rest }) => JSON.stringify(rest))).size, 100);
  const audiences = profiles.reduce((all, p) => ({ ...all, [p.audience]: (all[p.audience] ?? 0) + 1 }), {});
  assert.equal(Object.keys(audiences).length, 10);
  assert.ok(Object.values(audiences).every(n => n === 10));
  for (const p of profiles) {
    assert.ok(p.age >= 18, p.id + " must be an adult");
    for (const field of ["experience", "goal", "equipment", "alternative"]) assert.ok(p[field], p.id + " " + field);
    for (const field of ["budgetUsd", "daysPerWeek", "minutes", "skepticism"]) assert.ok(Number.isFinite(p[field]), p.id + " " + field);
    assert.ok(OBJECTIONS[p.objection], p.id + " objection");
    assert.ok(["iphone", "android"].includes(p.platform), p.id + " platform");
  }
  const result = panel(profiles);
  assert.equal(result.label, PANEL_LABEL);
  assert.match(PANEL_LABEL, /SIMULATED/);
  assert.ok(result.skeptics >= 20 && result.preferFree >= 10);
  assert.equal(Object.values(result.interest).reduce((a, b) => a + b, 0), 100);
  const iphone = { ...profiles[0], platform: "iphone" };
  assert.equal(evaluate({ ...iphone, platform: "android" }).trialInterest, "blocked");
  assert.ok(evaluate({ ...iphone, budgetUsd: 0 }).fit < evaluate({ ...iphone, budgetUsd: 20 }).fit);
});

test("the rubric totals 100 with the required weights", () => {
  assert.deepEqual(rubric.categories.map(c => c.points), [20, 20, 15, 15, 10, 10, 10]);
  assert.ok(rubric.categories.every(c => c.criteria.length * 5 === c.points));
  assert.equal(score(perfect()).total, 100);
  assert.equal(score(perfect()).verdict, "GO");
});

test("any open critical gate forces NO-GO even at 100 points, and doubt blocks", () => {
  for (const type of ["safety", "security", "billing", "reliability"]) {
    const result = score({ ...perfect(), gates: [{ id: "X", type, severity: "critical", status: "open" }] });
    assert.equal(result.total, 100);
    assert.equal(result.verdict, "NO-GO", type);
    assert.deepEqual(result.blocking, ["X"]);
  }
  const gate = extra => score({ ...perfect(), gates: [{ id: "X", type: "safety", severity: "critical", status: "closed", ...extra }] }).verdict;
  assert.equal(gate({}), "GO");
  assert.equal(gate({ severity: "watch", status: "open" }), "GO");
  assert.equal(gate({ status: "Closed?" }), "NO-GO");
  assert.equal(gate({ severity: "Critical", status: "open" }), "NO-GO");
  const missing = perfect(); delete missing.scores.revenue;
  assert.equal(score(missing).verdict, "NO-GO");
  const unproven = perfect(); unproven.scores.revenue.evidence = " ";
  assert.equal(score(unproven).verdict, "NO-GO");
});

test("the newest assessment is complete, sourced and in step with its inputs", () => {
  const { errors, files } = outputs(latest);
  assert.deepEqual(errors, []);
  for (const [path, text] of Object.entries(files)) assert.equal(read("docs/business/" + path), text, path + " is stale: run ops/business-validation.mjs render " + latest);
  const text = read(dir + "ASSESSMENT.md");
  assert.match(text, /SIMULATED HYPOTHESES/);
  assert.match(text, /Physical iPhone/i);
  for (let role = 1; role <= 11; role++) assert.ok(text.includes(`| ${role}. `), "role " + role);
  const { competitors, reviewLimits } = json(dir + "competitors.json");
  assert.ok(reviewLimits);
  for (const c of competitors) {
    for (const field of ["price", "model", "strengths", "complaints", "onboarding", "retention"]) assert.ok(c[field], c.name + " " + field);
    assert.ok(c.sources.length, c.name);
    for (const source of c.sources) { assert.match(source.url, /^https:\/\//); assert.match(source.copy, /^\d{4}-\d{2}-\d{2}$/); }
  }
});

test("every backlog item is complete and panel improvements point at real items", () => {
  const items = json(dir + "backlog.json");
  assert.deepEqual(backlogErrors(items), []);
  assert.ok([30, 60, 90].every(h => items.some(i => i.horizon === h)));
  const ids = new Set(items.map(i => i.id));
  for (const [key, [, , , id]] of Object.entries(OBJECTIONS)) assert.ok(ids.has(id), key + " -> " + id);
  const { owner, ...broken } = items[0];
  assert.deepEqual(backlogErrors([broken]), [items[0].id + ": owner missing"]);
});

test("the product probe refuses anything but a local preview", () => {
  const run = spawnSync(process.execPath, [root + ".claude/skills/business-validation/scripts/emulation-probe.mjs", "https://app.cgaathletics.fit"], { encoding: "utf8" });
  assert.equal(run.status, 2);
  assert.match(run.stderr, /local preview only/);
});

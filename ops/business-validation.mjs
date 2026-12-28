#!/usr/bin/env node
// CGA business validation (#292). Deterministic, offline, no dependencies, $0.
//
//   node ops/business-validation.mjs finance            scenario table
//   node ops/business-validation.mjs panel              simulated panel summary
//   node ops/business-validation.mjs score 2026-12      scorecard and verdict
//   node ops/business-validation.mjs render 2026-12     rewrite the generated files
//   node ops/business-validation.mjs check 2026-12      fail if anything is invalid or stale
//
// It never reads production, a customer record or the network. The panel is a
// rule-based simulation: it shows what follows from the rules below, and it is
// not customer research.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import { join } from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const base = join(root, "docs/business");
const json = path => JSON.parse(readFileSync(join(base, path), "utf8"));
const round = (value, places = 2) => Number(value.toFixed(places));
export const PANEL_LABEL = "SIMULATED HYPOTHESES — not real customer research, and not validated conversion rates";

// ---------- Finance ----------
export function scenario(input, price, appleYearly) {
  const s = input;
  const contribution = price * (1 - s.refundRate) * (1 - s.commission) - s.variableCostPerSubscriber;
  const fixed = appleYearly / 12 + s.otherFixedUsdPerMonth;
  const founder = s.founderHoursPerMonth * s.founderHourValueUsd;
  const newPaid = s.trialsPerMonth * s.trialToPaid;
  const acquisitionTime = founder * s.founderAcquisitionShare;
  const steady = newPaid / s.monthlyChurn;
  let subscribers = 0;
  for (let month = 0; month < 12; month++) subscribers = subscribers * (1 - s.monthlyChurn) + newPaid;
  const ltv = contribution / s.monthlyChurn;
  const loadedCac = newPaid ? (s.cashMarketingUsdPerMonth + acquisitionTime) / newPaid : null;
  const mrr = subscribers * price;
  return {
    contributionPerSubscriber: round(contribution),
    contributionMargin: round(contribution / price, 3),
    operatingExpensesCash: round(fixed + s.cashMarketingUsdPerMonth),
    trialToPaid: s.trialToPaid,
    monthlyChurn: s.monthlyChurn,
    newPaidPerMonth: round(newPaid, 1),
    subscribersMonth12: round(subscribers, 1),
    mrrMonth12: round(mrr),
    cashResultMonth12: round(subscribers * contribution - fixed - s.cashMarketingUsdPerMonth),
    steadyStateSubscribers: round(steady, 1),
    breakEvenCash: Math.ceil((fixed + s.cashMarketingUsdPerMonth) / contribution),
    breakEvenWithFounderTime: Math.ceil((fixed + s.cashMarketingUsdPerMonth + founder) / contribution),
    lifetimeValue: round(ltv),
    cacCash: newPaid ? round(s.cashMarketingUsdPerMonth / newPaid) : null,
    cacWithFounderTime: loadedCac === null ? null : round(loadedCac),
    ltvToLoadedCac: loadedCac ? round(ltv / loadedCac) : null,
    trialsPerMonthFor100Paid: Math.ceil(100 * s.monthlyChurn / s.trialToPaid)
  };
}
export function finance(assumptions = json("financial-assumptions.json")) {
  const { priceUsdPerMonth } = assumptions.verified;
  const apple = assumptions.knownCosts.appleDeveloperProgramUsdPerYear;
  return Object.fromEntries(Object.entries(assumptions.scenarios)
    .map(([name, input]) => [name, scenario(input, priceUsdPerMonth, apple)]));
}

// ---------- Simulated panel ----------
export const PANEL_FIELDS = ["id", "audience", "persona", "age", "experience", "goal", "budgetUsd", "platform",
  "equipment", "daysPerWeek", "minutes", "alternative", "objection", "skepticism", "prefersFree"];
export function readPanel(text = readFileSync(join(base, "panel-profiles.csv"), "utf8")) {
  const [header, ...rows] = text.trim().split("\n");
  if (header !== PANEL_FIELDS.join("|")) throw new Error("panel header changed");
  return rows.map(row => {
    const cells = row.split("|");
    if (cells.length !== PANEL_FIELDS.length) throw new Error("bad panel row: " + row);
    const profile = Object.fromEntries(PANEL_FIELDS.map((field, i) => [field, cells[i]]));
    for (const field of ["age", "budgetUsd", "daysPerWeek", "minutes", "skepticism"]) profile[field] = Number(profile[field]);
    profile.prefersFree = profile.prefersFree === "1";
    return profile;
  });
}
// objection: [text, points lost today, likely reason to cancel, backlog item]
export const OBJECTIONS = {
  "time": ["I can't keep to a fixed weekly plan", 4, "Missed weeks make the plan feel lost", "BV-09"],
  "fatigue": ["My energy changes daily", 0, "Readiness changes don't feel useful enough", "BV-08"],
  "platform": ["I use Android", 0, "Never able to join", "BV-12"],
  "free-enough": ["Free apps already do this", 14, "Goes back to a free app after the trial", "BV-10"],
  "gear": ["I don't have the equipment", 12, "Too many exercise swaps", "BV-08"],
  "price": ["I won't add another subscription", 12, "Cuts the monthly charge", "BV-11"],
  "switching": ["My history is somewhere else", 8, "Re-entering history is a chore", "BV-08"],
  "proof": ["Who has got results with this?", 14, "No visible result by week four", "BV-08"],
  "safety": ["Will this hurt me?", 0, "A pain or clearance question goes unanswered", "BV-03"],
  "tech": ["Apps confuse me", 10, "Workout screen feels complicated", "BV-06"],
  "coach": ["I want a real person", 14, "Wants human feedback on form", "BV-10"],
  "integration": ["It must work with my devices", 10, "Doesn't sync with existing gear", "BV-12"],
  "depth": ["Is it advanced enough?", 6, "Loading feels too general", "BV-10"],
  "intimidation": ["I'll do it wrong in public", 6, "Demonstrations don't settle form worries", "BV-07"],
  "choice": ["Too many programs", 4, "Unsure the chosen program is right", "BV-09"],
  "media": ["I need to see the movement", 10, "Drawings aren't clear enough", "BV-07"]
};
export function evaluate(profile, price = 7.99) {
  const [text, cost, cancel, improvement] = OBJECTIONS[profile.objection];
  let fit = 60;
  if (["novice", "returning"].includes(profile.experience)) fit += 8;      // guided start, plain-language finder
  if (profile.age >= 40) fit += 6;                                          // screening and effort limits
  if (["fatigue", "safety"].includes(profile.objection)) fit += 8;          // readiness is the strongest match
  if (profile.experience === "advanced") fit -= 6;
  if (profile.equipment === "none") fit -= 8;
  if (profile.daysPerWeek < 3) fit -= 6;                                    // most templates plan 3-4 days
  if (profile.budgetUsd < price) fit -= 22;
  if (profile.prefersFree) fit -= 12;
  fit -= cost + profile.skepticism * 5;
  const blocked = profile.platform === "android";                           // iPhone-only purchase path
  const interest = blocked ? "blocked" : fit >= 58 ? "would consider" : fit >= 42 ? "undecided" : "unlikely";
  return { id: profile.id, audience: profile.audience, fit, trialInterest: interest,
    perceivedValue: fit >= 58 ? "high" : fit >= 42 ? "medium" : "low",
    subscriptionObjection: text, likelyCancelReason: blocked ? "Cannot subscribe on Android" : cancel,
    improvement: blocked ? "BV-12" : improvement };
}
const tally = (rows, key) => Object.fromEntries(Object.entries(rows.reduce((all, row) => {
  all[row[key]] = (all[row[key]] ?? 0) + 1; return all; }, {})).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])));
export function panel(profiles = readPanel()) {
  const results = profiles.map(profile => evaluate(profile));
  const audiences = {};
  for (const row of results) {
    audiences[row.audience] ??= { "would consider": 0, undecided: 0, unlikely: 0, blocked: 0 };
    audiences[row.audience][row.trialInterest]++;
  }
  return { label: PANEL_LABEL, profiles: results.length, assumes: "The iPhone app is available to buy. It is not today.",
    interest: tally(results, "trialInterest"), value: tally(results, "perceivedValue"),
    objections: tally(results, "subscriptionObjection"), improvements: tally(results, "improvement"),
    skeptics: profiles.filter(p => p.skepticism >= 2).length, preferFree: profiles.filter(p => p.prefersFree).length,
    audiences, results };
}

// ---------- Scorecard ----------
export function score(card, rubric = json("rubric.json")) {
  const errors = [];
  const categories = rubric.categories.map(category => {
    let points = 0;
    for (const criterion of category.criteria) {
      const entry = card.scores[criterion.id];
      if (!entry || !Number.isInteger(entry.score) || entry.score < 0 || entry.score > 5) { errors.push("missing or invalid score: " + criterion.id); continue; }
      if (!String(entry.evidence ?? "").trim()) errors.push("no evidence: " + criterion.id);
      points += entry.score;
    }
    if (category.criteria.length * 5 !== category.points) errors.push("points mismatch: " + category.id);
    return { name: category.name, points, of: category.points };
  });
  const total = categories.reduce((sum, category) => sum + category.points, 0);
  for (const gate of card.gates) {
    if (!rubric.override.gateTypes.includes(gate.type)) errors.push("unknown gate type: " + gate.id);
    if (!["open", "closed"].includes(gate.status)) errors.push("unknown gate status: " + gate.id);
    if (!["critical", "watch"].includes(gate.severity)) errors.push("unknown gate severity: " + gate.id);
  }
  // Anything not explicitly closed blocks, so a typo cannot open the gate.
  const blocking = card.gates.filter(gate => gate.severity !== "watch" && gate.status !== "closed");
  const verdict = errors.length || blocking.length ? "NO-GO"
    : total >= rubric.override.goThreshold ? "GO"
      : total >= rubric.override.conditionalThreshold ? "CONDITIONAL" : "NO-GO";
  return { total, verdict, blocking: blocking.map(gate => gate.id), categories, errors };
}

// ---------- Backlog ----------
export const BACKLOG_FIELDS = ["id", "horizon", "priority", "title", "evidence", "impact", "effort", "acceptance", "owner", "dependencies", "verification", "issues"];
export function backlogErrors(items) {
  const errors = [], seen = new Set();
  for (const item of items) {
    for (const field of BACKLOG_FIELDS) if (item[field] === undefined || item[field] === "" || item[field]?.length === 0) errors.push(`${item.id}: ${field} missing`);
    if (seen.has(item.id)) errors.push(item.id + ": duplicate");
    seen.add(item.id);
    if (![30, 60, 90].includes(item.horizon)) errors.push(item.id + ": horizon");
  }
  return errors;
}

// ---------- Rendering ----------
const money = value => value === null ? "n/a" : (value < 0 ? "-$" : "$") + Math.abs(value).toFixed(2);
const percent = value => round(value * 100, 1) + "%";
export function renderFinance(result = finance()) {
  const rows = [["Contribution per subscriber per month", "contributionPerSubscriber", money], ["Contribution margin", "contributionMargin", percent],
    ["Operating expenses per month (cash)", "operatingExpensesCash", money], ["Trial-to-paid", "trialToPaid", percent], ["Monthly churn", "monthlyChurn", percent],
    ["New paid members per month", "newPaidPerMonth", String], ["Subscribers at month 12", "subscribersMonth12", String], ["MRR at month 12", "mrrMonth12", money],
    ["Cash result in month 12", "cashResultMonth12", money], ["Subscriber ceiling at this pace", "steadyStateSubscribers", String],
    ["Break-even subscribers (cash)", "breakEvenCash", String], ["Break-even subscribers (paying for founder time)", "breakEvenWithFounderTime", String],
    ["Lifetime value", "lifetimeValue", money], ["CAC (cash)", "cacCash", money], ["CAC (with founder time)", "cacWithFounderTime", money],
    ["LTV to CAC (with founder time)", "ltvToLoadedCac", String], ["Trials per month needed to hold 100 paid", "trialsPerMonthFor100Paid", String]];
  return "| Planning assumption, not actual | Conservative | Base | Optimistic |\n|---|---:|---:|---:|\n" +
    rows.map(([label, key, format]) => `| ${label} | ${["conservative", "base", "optimistic"].map(name => format(result[name][key])).join(" | ")} |`).join("\n");
}
export function renderScore(result) {
  return "| Category | Score | Out of |\n|---|---:|---:|\n" + result.categories.map(c => `| ${c.name} | ${c.points} | ${c.of} |`).join("\n") +
    `\n| **Total** | **${result.total}** | **100** |\n\n**Verdict: ${result.verdict}**` + (result.blocking.length ? ` (open critical gates: ${result.blocking.join(", ")})` : "");
}
export function renderPanel(result = panel()) {
  const order = ["would consider", "undecided", "unlikely", "blocked"];
  return `**${result.label}.** Assumes: ${result.assumes}\n\n| Audience (10 profiles each) | Would consider a trial | Undecided | Unlikely | Blocked (Android) |\n|---|---:|---:|---:|---:|\n` +
    Object.entries(result.audiences).map(([name, counts]) => `| ${name} | ${order.map(key => counts[key]).join(" | ")} |`).join("\n") +
    `\n| **All 100** | ${order.map(key => "**" + (result.interest[key] ?? 0) + "**").join(" | ")} |`;
}
export function renderBacklog(items) {
  return "# Prioritized improvement backlog\n\nGenerated from `backlog.json` by `ops/business-validation.mjs render`. Edit the JSON, not this file.\nThe linked issues stay authoritative. No item here authorizes billing, spending or a launch.\n" +
    [30, 60, 90].map(horizon => `\n## By day ${horizon}\n` + items.filter(i => i.horizon === horizon).sort((a, b) => a.priority - b.priority).map(i =>
      `\n### ${i.id} — ${i.title}\n\n- **Evidence:** ${i.evidence}\n- **Expected impact:** ${i.impact}\n- **Effort:** ${i.effort}\n- **Acceptance criteria:**\n${i.acceptance.map(a => "  - " + a).join("\n")}\n- **Responsible:** ${i.owner}\n- **Depends on:** ${i.dependencies}\n- **Verification:** ${i.verification}\n- **Existing work:** ${i.issues.map(n => "#" + n).join(", ")}\n`).join("")).join("");
}
const block = (name, text) => `<!-- BEGIN ${name} (generated) -->\n${text}\n<!-- END ${name} -->`;
function inject(document, name, text) {
  const pattern = new RegExp(`<!-- BEGIN ${name} \\(generated\\) -->[\\s\\S]*?<!-- END ${name} -->`);
  if (!pattern.test(document)) throw new Error("ASSESSMENT.md has no " + name + " block");
  return document.replace(pattern, () => block(name, text));
}
export function outputs(period) {
  if (!/^\d{4}-\d{2}$/.test(period ?? "")) throw new Error("Give the assessment month, for example 2026-12");
  const dir = "assessments/" + period + "/";
  const card = json(dir + "scorecard.json"), items = json(dir + "backlog.json");
  const result = score(card);
  const errors = [...result.errors, ...backlogErrors(items)];
  let document = readFileSync(join(base, dir, "ASSESSMENT.md"), "utf8");
  document = inject(document, "SCORE", renderScore(result));
  document = inject(document, "FINANCE", renderFinance());
  document = inject(document, "PANEL", renderPanel());
  return { errors, result, files: {
    [dir + "ASSESSMENT.md"]: document,
    [dir + "BACKLOG.md"]: renderBacklog(items),
    [dir + "panel-results.json"]: JSON.stringify(panel(), null, 1) + "\n" } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, period] = process.argv.slice(2);
  try {
    if (command === "finance") console.log(renderFinance());
    else if (command === "panel") { const { results, ...summary } = panel(); console.log(JSON.stringify(summary, null, 1)); }
    else if (["score", "render", "check"].includes(command)) {
      const { errors, result, files } = outputs(period);
      if (command === "render") for (const [path, text] of Object.entries(files)) writeFileSync(join(base, path), text);
      if (command === "check") for (const [path, text] of Object.entries(files)) {
        let current = ""; try { current = readFileSync(join(base, path), "utf8"); } catch { /* reported as stale */ }
        if (current !== text) errors.push("stale generated content: " + path);
      }
      console.log(renderScore(result));
      if (errors.length) { console.error(errors.join("\n")); process.exitCode = 1; }
    } else { console.error("Commands: finance | panel | score <YYYY-MM> | render <YYYY-MM> | check <YYYY-MM>"); process.exitCode = 2; }
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}

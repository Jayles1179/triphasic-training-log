import {httpFixture} from "./member-context-fixture.mjs";
import { openDetailedPreflight } from "./preflight-test-helpers.mjs";
// Universal template audit (master mandate §17, §18). Every template —
// Forged and Megan's plus every template on the member station, read from
// the station so a future template is audited with no edit here — is
// signed in as a real member, and EVERY day of EVERY week is rendered.
// Every set card on every day must meet the shared workout requirements:
//   * names the performed exercise and has COMPLETE SET for it;
//   * logs the actual result and a required RPE (no "optional" effort);
//   * weighted sets have a weight field that opens with a number (a
//     prefill or the starting weight inside the field) or a calibration
//     hint; bodyweight sets show BW and never a weight field;
//   * timed sets (seconds / minutes, not a Tempo Line set) carry their own
//     set timer pre-set to the prescription;
//   * paired sets say "Exercise A/B" (letter and text, not colour alone);
//   * open sets offer Skip; no per-card "Ask CGA Coach" banner is shown.
// It prints the template inventory (weeks, days, exercises, set cards,
// timed, paired) that docs/TEMPLATE_INVENTORY.md records.
//
// Run: node template-audit.check.mjs   (exit code 0 = all checks passed)
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { Readable } from "node:stream";
import { JSDOM } from "jsdom";

const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
const results = [];
function check(name, condition, detail = "") {
  results.push({ name, pass: !!condition });
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, timeout = 8000, step = 25) {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (fn()) return true; await sleep(step); }
  return fn();
}
execFileSync("node", ["scripts/build.mjs"], { cwd: SOURCE_DIR, stdio: "inherit" });
const workerSource = await readFile(SOURCE_DIR + "dist/server/index.js", "utf8");
const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"));
const schema = await readFile(SOURCE_DIR + "drizzle/0000_training_logs.sql", "utf8");
const JASON_PIN = "jason-test-pin", MEGAN_PIN = "megan-test-pin", RPE_PIN = "rpe-test-pin";

const database = new DatabaseSync(":memory:");
database.exec(schema);
const env = {
  DB: { prepare(sql) {
    const statement = database.prepare(sql);
    const wrap = values => ({
      first: async () => statement.get(...values),
      run: async () => statement.run(...values),
      all: async () => ({ results: statement.all(...values) })
    });
    return { bind: (...values) => wrap(values), ...wrap([]) };
  } },
  APP_PIN: JASON_PIN, MEGAN_PIN, RPE_PIN, SESSION_SECRET: "audit-test-secret"
};
const port = 8829, origin = "http://127.0.0.1:" + port;
const server = createServer(async (incoming, outgoing) => {
  try {
    const method = incoming.method;
    const body = method === "GET" || method === "HEAD" ? undefined : Readable.toWeb(incoming);
    const request = new Request(new URL(incoming.url, origin),
      { method, headers: new Headers(incoming.headers), body, duplex: "half" });
    const response = await worker.fetch(request, env);
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) { outgoing.writeHead(500); outgoing.end(String(error)); }
});
await new Promise(resolve => server.listen(port, "127.0.0.1", resolve));

async function signin(pin) {
  const response = await fetch(origin + "/signin", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ pin }), redirect: "manual"
  });
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
}
async function loadApp(cookie) {
  const nodeFetch = globalThis.fetch, nodeClone = globalThis.structuredClone;
  const html = await (await nodeFetch(origin + "/", { headers: { Cookie: cookie } })).text();
  const dom = new JSDOM(html, {
    url: origin + "/", resources: "usable", runScripts: "dangerously", pretendToBeVisual: true,
    beforeParse(window) {
      window.structuredClone = value => nodeClone(value);
      window.CSS = window.CSS || {};
      window.CSS.escape = window.CSS.escape || (value => String(value).replace(/[^a-zA-Z0-9_-]/g, c => "\\" + c));
      if (!window.Element.prototype.scrollIntoView) window.Element.prototype.scrollIntoView = () => {};
      window.open = () => null;
      window.fetch = async (input, init = {}) => {
        const url = new URL(typeof input === "string" ? input : input.url, origin + "/");
        const headers = new Headers(init.headers || {});
        if (!headers.has("Origin")) headers.set("Origin", origin);
        headers.set("Cookie", cookie);
        return nodeFetch(url, { ...init, headers });
      };
    }
  });
  await until(() => (dom.window.document.querySelector(".exercise") || openDetailedPreflight(dom.window.document)), 10000);
  return dom;
}
// Fill whatever a template asks for before a day deploys (Tempered's
// bests and weak point), then a strong check-in, the way a member would.
async function deployIfAsked(dom) {
  const doc = dom.window.document;
  if (doc.querySelector(".exercise")) return true;
  openDetailedPreflight(doc);
  for (const [lift, value] of [["squat", 315], ["bench", 225], ["deadlift", 405]]) {
    const input = doc.querySelector(`[data-conj-max="${lift}"]`);
    if (input) { input.value = String(value); input.dispatchEvent(new dom.window.Event("change", { bubbles: true })); }
  }
  doc.querySelector(`[data-conj-weak="deadlift"][data-value="floor"]`)?.click();
  for (const [question, value] of [["workday", 1], ["energy", 10], ["soreness", 1]])
    doc.querySelector(`[data-rpe-checkin='${question}'][data-value='${value}']`)?.click();
  doc.querySelector("[data-rpe-deploy]")?.click();
  return until(() => doc.querySelector(".exercise"), 8000);
}
function auditDay(window) {
  const doc = window.document;
  const problems = [];
  const tally = { exercises: doc.querySelectorAll("#view .exercise:not(.circuit-score)").length, cards: 0, weighted: 0, timed: 0, paired: 0 };
  for (const card of doc.querySelectorAll("#view .set-card")) {
    tally.cards++;
    const name = card.querySelector(".cga-active-exercise-title")?.textContent.trim();
    const label = name || "(unnamed set)";
    if (!name || !card.querySelector("[data-next-set]")?.getAttribute("aria-label")?.endsWith(" of " + name)) problems.push(label + ": no exercise title on COMPLETE SET");
    if (!card.querySelector('input[data-field="value"]')) problems.push(label + ": no result field");
    const rpe = card.querySelector('input[data-field="rpe"]');
    if (!rpe) problems.push(label + ": no RPE field");
    if (/optional/i.test(card.querySelector(".cga-effort-field")?.textContent ?? "")) problems.push(label + ": RPE marked optional");
    const ex = window.eval(`(()=>{const c=document.querySelectorAll("#view .set-card")[${tally.cards - 1}];const e=cgaCardExercise(c);return e?JSON.stringify({weighted:!!e.weighted,unit:e.unit,tempo:!!e.tempo,timer:typeof cgaSetTimerSeconds==="function"?cgaSetTimerSeconds(e):null}):"null"})()`);
    const info = JSON.parse(ex);
    if (!info) { problems.push(label + ": card has no exercise definition"); continue; }
    const load = card.querySelector('input[data-field="load"]');
    if (info.weighted) {
      tally.weighted++;
      if (!load) problems.push(label + ": weighted set has no weight field");
      if (!card.classList.contains("recorded") && !card.querySelector("[data-cga-weight-guidance] .load-hint")?.textContent.trim()) problems.push(label + ": no visible load guidance beside logging");
      else if (!card.classList.contains("recorded") && load.value === "" && !/\d/.test(load.getAttribute("placeholder") ?? "") && !(card.querySelector(".load-hint")?.textContent ?? "").trim())
        problems.push(label + ": weighted set opens with no recommended weight or calibration hint");
    } else if (load) problems.push(label + ": bodyweight set offers a weight field");
    if (info.timer) {
      tally.timed++;
      if (!card.classList.contains("recorded") && !card.querySelector("[data-set-timer]")) problems.push(label + ": timed set has no set timer");
      const timer = card.querySelector("[data-set-timer]");
      if (timer && Number(timer.dataset.target) !== info.timer) problems.push(label + ": set timer not pre-set to the prescription");
    }
    if (card.dataset.pair) {
      tally.paired++;
      const tag = card.querySelector(".cga-pair-label")?.textContent ?? "";
      if (!tag.includes("Exercise " + card.dataset.pair)) problems.push(label + ": paired set does not say Exercise " + card.dataset.pair);
    }
    if (!card.classList.contains("recorded") && !card.querySelector("[data-skip-set]")) problems.push(label + ": open set has no Skip");
  }
  if ([...doc.querySelectorAll("#view .set-card .cga-set-coach")].some(el => window.getComputedStyle(el).display !== "none" && !doc.body.classList.contains("cga-coach-sheet"))) problems.push("a per-card Coach banner is visible");
  return { problems, tally };
}
const inventory = [];
async function auditTemplate(label, cookie) {
  const dom = await loadApp(cookie);
  const doc = dom.window.document;
  // The audit renders style.css so the Coach-banner rule is evaluated.
  const css = await (await fetch(origin + "/style.css")).text();
  const style = doc.createElement("style"); style.textContent = css; doc.head.appendChild(style);
  const problems = [];
  const total = { weeks: 0, days: 0, exercises: 0, cards: 0, weighted: 0, timed: 0, paired: 0 };
  const weekIds = () => [...new Set([...doc.querySelectorAll("[data-week]")].map(b => b.dataset.week))];
  const queue = weekIds().length ? weekIds() : [null];
  const seen = new Set();
  while (queue.length) {
    const week = queue.shift();
    if (seen.has(week)) continue;
    seen.add(week);
    if (week !== null) { doc.querySelector(`[data-week='${week}']`)?.click(); await sleep(50); }
    for (const w of weekIds()) if (!seen.has(w)) queue.push(w);
    total.weeks++;
    const dayCount = doc.querySelectorAll(".day[data-day]").length || 1;
    for (let day = 0; day < dayCount; day++) {
      doc.querySelector(`.day[data-day='${day}']`)?.click();
      await sleep(30);
      if (!await deployIfAsked(dom)) { problems.push(`week ${week} day ${day + 1}: no exercises rendered`); continue; }
      const { problems: dayProblems, tally } = auditDay(dom.window);
      total.days++;
      for (const key of ["exercises", "cards", "weighted", "timed", "paired"]) total[key] += tally[key];
      problems.push(...dayProblems.map(p => `week ${week} day ${day + 1}: ${p}`));
    }
  }
  dom.window.close();
  const unique = [...new Set(problems.map(p => p.replace(/^week \S+ day \d+: /, "")))];
  inventory.push({ template: label, ...total });
  check(`${label}: every set card on every day meets the shared workout requirements (${total.weeks} weeks, ${total.days} days, ${total.cards} set cards)`,
    problems.length === 0 && total.days > 0, unique.slice(0, 6).join(" | "));
}

try {
  const jason = await signin(JASON_PIN);
  await auditTemplate("triphasic (Forged)", jason);
  await auditTemplate("megan (Tone & Strength)", await signin(MEGAN_PIN));
  const station = await (await fetch(origin + "/members", { headers: { Cookie: jason } })).text();
  const programs = [...station.matchAll(/name="program" value="([a-z0-9-]+)"(?: checked)?>\s*([^<\n]*)/g)]
    .map(match => ({ id: match[1], label: match[2].trim() }))
    .filter((p, i, all) => all.findIndex(q => q.id === p.id) === i);
  check("the member station lists the templates to audit", programs.length >= 10, programs.map(p => p.id).join(", "));
  for (const program of programs) {
    const created = await (await fetch(origin + "/members", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: jason },
      body: new URLSearchParams({ action: "create", adult: "1", name: `Audit ${program.id}`, program: program.id }), redirect: "manual"
    })).text();
    const pin = created.match(/<strong>(\d{6})<\/strong>/)?.[1];
    if (!pin) { check(`${program.id}: member created`, false); continue; }
    const cookie = await signin(pin);
    await httpFixture(origin).authorized(cookie,"/api/screening", {
      method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie, Origin: origin },
      body: JSON.stringify({ birthYear: 1990, underage: false, answers: [false, false, false, false, false, false, false], attested: true })
    },"account");
    await auditTemplate(`${program.id} (${program.label})`, cookie);
  }
} finally {
  server.close();
}
console.log("\nINVENTORY " + JSON.stringify(inventory));
const failed = results.filter(r => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);

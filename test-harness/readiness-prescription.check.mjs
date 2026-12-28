import {httpFixture} from "./member-context-fixture.mjs";
import { openDetailedPreflight } from "./preflight-test-helpers.mjs";
// Readiness-based prescriptions in the browser (queue task 36; Rubric v2
// from the Dec 9 Roundtable Packet v2, settled in task 33, wired into the
// daily check-in in task 35). On EVERY check-in template, through the real
// app in jsdom against the built Worker:
//  (1) a member whose answers give the template's HIGH level but whose
//      Readiness Rubric v2 score is Tier 3 (heavy job, brutal day, acute
//      grip pain) keeps the template's own level — program structure
//      first — and the tier applies as an overlay: every capped exercise
//      at RPE 7 or less, and non-primary work trimmed;
//  (2) the primary lift stays exactly as authored: same main lift, every
//      set, as the unlimited day (readiness never overrides primary lifts);
//      FURNACE (no primary lifts — its level is the clock) is lowered to
//      LOW instead, keeps the same circuit, and can't be raised back;
//  (3) the day says why and the score is stamped on the day and saved to
//      the private history;
//  (4) Tier 4 recommends rest but still offers the lightest version: RPE 5
//      caps, the primary lift kept with every set.
//
// Run: node readiness-prescription.check.mjs   (exit code 0 = all checks passed)
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";

import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { Readable } from "node:stream";
import { JSDOM } from "jsdom";

const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
const WEB = SOURCE_DIR + "web/";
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

// ---------- Parts B + C ----------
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
  }, async batch(statements) { database.exec("BEGIN"); try { const out = []; for (const statement of statements) out.push(await statement.run()); database.exec("COMMIT"); return out; } catch (error) { database.exec("ROLLBACK"); throw error; } } },
  APP_PIN: JASON_PIN, MEGAN_PIN, RPE_PIN, SESSION_SECRET: "video-test-secret"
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

const sleepMs = ms => new Promise(resolve => setTimeout(resolve, ms));
async function answer(dom, { job, workday, energy, soreness, sleep, pain }) {
  const doc = dom.window.document;
  if (job) { doc.querySelector(`[data-cga-job='${job}']`)?.click(); await sleepMs(30); }
  for (const [lift, value] of [["squat", 315], ["bench", 225], ["deadlift", 405]]) {
    const input = doc.querySelector(`[data-conj-max="${lift}"]`);
    if (input) { input.value = String(value); input.dispatchEvent(new dom.window.Event("change", { bubbles: true })); }
  }
  doc.querySelector(`[data-conj-weak="deadlift"][data-value="floor"]`)?.click();
  for (const [question, value] of [["workday", workday], ["energy", energy], ["soreness", soreness]])
    doc.querySelector(`[data-rpe-checkin='${question}'][data-value='${value}']`)?.click();
  if (sleep) doc.querySelector(`[data-cga-sleep='${sleep}']`)?.click();
  if (pain) {
    doc.querySelector(`[data-rpe-area='${pain}']`)?.click(); await sleepMs(20);
    doc.querySelector(`[data-rpe-kind='pain'][data-area='${pain}']`)?.click(); await sleepMs(20);
  }
  await sleepMs(50);
}
const levelText = dom => dom.window.document.querySelector(".cga-level")?.textContent.replace(/\s+/g, " ").trim() ?? "";
async function deploy(dom) {
  const doc = dom.window.document;
  doc.querySelector("[data-rpe-deploy]")?.click();
  return until(() => doc.querySelector(".exercise"), 8000);
}
const firstLift = dom => {
  const doc = dom.window.document;
  return doc.querySelector("#view .exercise h3 a.exercise-video-link")?.dataset.exerciseVideo ??
    doc.querySelector("#view .exercise h3")?.textContent.trim() ?? null;
};
const circuitName = dom => dom.window.document.querySelector(".circuit-move-name")?.closest(".exercise")?.parentElement?.textContent.match(/Circuit \d+ · \w+/)?.[0] ??
  dom.window.document.body.textContent.match(/Circuit \d+ · [A-Za-z]+/)?.[0] ?? null;
async function newMember(jason, program, name) {
  const created = await (await fetch(origin + "/members", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: jason },
    body: new URLSearchParams({ action: "create", adult: "1", name, program }), redirect: "manual"
  })).text();
  const pin = created.match(/<strong>(\d{6})<\/strong>/)?.[1];
  if (!pin) return null;
  const cookie = await signin(pin);
  await fetch(origin + "/api/screening", {
    method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie, Origin: origin },
    body: JSON.stringify({ birthYear: 1990, underage: false, answers: [false, false, false, false, false, false, false], attested: true })
  });
  return cookie;
}
async function savedDay(cookie, test) {
  for (let n = 0; n < 40; n++) {
    const sessions = (await (await httpFixture(origin).journal(cookie)).json()).sessions ?? {};
    const hit = Object.values(sessions).find(test);
    if (hit) return hit;
    await sleepMs(200);
  }
  return null;
}
try {
  const jason = await signin(JASON_PIN);
  const station = await (await fetch(origin + "/members", { headers: { Cookie: jason } })).text();
  const programs = [...new Set([...station.matchAll(/name="program" value="([a-z0-9-]+)"/g)].map(m => m[1]))];
  check("the member station lists the check-in templates", programs.length >= 7, programs.join(", "));
  // Same check-in answers, so each template picks the same level of its
  // own; only the usual work differs. Desk job → Readiness Tier 2 (cap 8,
  // no trim); heavy physical job → Tier 3 (cap 7, extras trimmed).
  const FRESH = { job: "1", workday: 1, energy: 10, soreness: 1, sleep: "8.5" };
  const DESK = { job: "1", workday: 8, energy: 7, soreness: 4, sleep: "6.5" };
  const HEAVY = { job: "3", workday: 8, energy: 7, soreness: 4, sleep: "6.5" };
  const daySession = dom => JSON.parse(dom.window.eval("JSON.stringify(getSession(state.week, state.day, state.sessions[keyFor(state.week, state.day)]))"));
  const primaryIds = dom => JSON.parse(dom.window.eval("JSON.stringify([...(cgaReadinessPrimaryIds(state.week, state.day, state.sessions[keyFor(state.week, state.day)]) ?? [])])"));
  async function synced(dom) { await until(() => dom.window.document.querySelector("#journal-status")?.textContent === "Log synced", 8000); }
  async function run(program, name, answers) {
    const cookie = await newMember(jason, program, name);
    const dom = await loadApp(cookie);
    if (!openDetailedPreflight(dom.window.document)) { dom.window.close(); return null; }
    await answer(dom, answers);
    const level = levelText(dom);
    const startOn = !dom.window.document.querySelector("[data-rpe-deploy]")?.disabled;
    await deploy(dom);
    const doc = dom.window.document;
    const out = { cookie, level, startOn, session: daySession(dom), primary: primaryIds(dom), first: firstLift(dom), circuit: circuitName(dom),
      banner: (doc.querySelector(".rpe-band-banner")?.textContent ?? "").replace(/\s+/g, " "),
      raise: !!doc.querySelector('[data-rpe-band="high"]') || !!doc.querySelector('[data-rpe-band="mid"]') };
    out.saved = await savedDay(cookie, r => !!r.readinessScore && (r.readinessScore.tier === 1 || typeof r.occupationalCheckin === "string"));
    dom.window.close();
    return out;
  }
  for (const program of programs) {
    const F = await run(program, `RxF ${program}`, FRESH);
    if (!F) continue;
    const A = await run(program, `RxA ${program}`, DESK);
    const B = await run(program, `RxB ${program}`, HEAVY);
    const saved = B.saved;
    check(`(1) ${program}: fresh answers give the full plan at Tier 1`, /Today's level: HIGH/.test(F.level) && /Tier 1/.test(F.level), F.level.slice(0, 140));
    const levelOf = text => text.match(/Today's level: (HIGH|MID|LOW)/)?.[1];
    if (program === "furnace") {
      check(`(2) ${program}: Tier 3 lowers the circuit clock to LOW (no primary lifts on a circuit)`, /Today's level: LOW/.test(B.level) && saved?.band === "low" && saved?.computedBand !== "low" && saved?.computedBand === A.saved?.band, `${B.level.slice(0, 120)} | ${saved?.band}/${saved?.computedBand} vs desk ${A.saved?.band}`);
      check(`(2) ${program}: the day keeps its circuit`, !!A.circuit && A.circuit === B.circuit, `${A.circuit} → ${B.circuit}`);
      check(`(2) ${program}: the level can't be raised back above the readiness limit`, !B.raise);
      check(`(3) ${program}: the day says why; the score is stamped and saved`, /Readiness score \d+\/100 \(Tier 3\) kept today at LOW/.test(B.banner) && saved?.readinessScore?.tier === 3 && typeof saved.occupationalCheckin === "string", B.banner.slice(0, 200));
      continue;
    }
    const capped = B.session.exercises.filter(e => Number.isFinite(e.cap));
    const aById = new Map(A.session.exercises.map(e => [e.id, e]));
    const primaryA = A.session.exercises.filter(e => A.primary.includes(e.id) && !e.benchmark);
    const primaryB = B.session.exercises.filter(e => B.primary.includes(e.id) && !e.benchmark);
    const trimmed = B.session.exercises.filter(e => !B.primary.includes(e.id) && e.readinessFromSets);
    check(`(1) ${program}: Tier 3 keeps the template's own level (program structure first)`,
      levelOf(B.level) && levelOf(B.level) === levelOf(A.level) && /Tier 2/.test(A.level) && /Tier 3/.test(B.level) && /RPE capped at 7/.test(B.level) && saved?.band === saved?.computedBand && saved?.band === A.saved?.band,
      `${B.level.slice(0, 160)} | ${saved?.band}/${saved?.computedBand} vs desk ${A.saved?.band} (${A.level.slice(0, 60)})`);
    check(`(1) ${program}: Tier 3 caps every capped exercise at RPE 7 or less`, capped.length > 0 && capped.every(e => e.cap <= 7), capped.map(e => `${e.name}:${e.cap}`).slice(0, 6).join(", "));
    check(`(1) ${program}: Tier 3 trims non-primary work only (sets x0.725)`,
      B.session.exercises.every(e => !e.readinessFromSets || !B.primary.includes(e.id)) &&
      trimmed.every(e => e.sets === Math.max(1, Math.round(e.readinessFromSets * 0.725))),
      `${trimmed.length} trimmed: ${trimmed.map(e => `${e.name} ${e.readinessFromSets}→${e.sets}`).slice(0, 4).join(", ")}`);
    check(`(2) ${program}: the primary lift stays exactly as authored — same lift, every set`,
      primaryA.length > 0 && A.first === B.first && primaryA.every(e => { const b = B.session.exercises.find(x => x.id === e.id); return b && b.name === e.name && b.sets === e.sets; }),
      `${A.first} → ${B.first}; ${primaryA.map(e => `${e.name} ${e.sets}→${B.session.exercises.find(x => x.id === e.id)?.sets}`).join(", ")}`);
    check(`(3) ${program}: the day says why; the score is stamped and saved to the private history`,
      /Readiness score \d+\/100 \(Tier 3\): RPE capped at 7/.test(B.banner) && /main lift keeps every set/.test(B.banner) &&
      saved?.readinessScore?.version === "readiness-v2" && saved.readinessScore.tier === 3 && saved.readinessScore.jobTier === 3 && typeof saved.occupationalCheckin === "string",
      B.banner.slice(0, 220));
  }
  // (4) Tier 4: rest recommended, the lightest version still available.
  const D = await run("rpe", "RxD rpe", FRESH);
  const C = await run("rpe", "RxC rpe", { job: "3", workday: 10, energy: 1, soreness: 10, sleep: "5" });
  check("(4) Tier 4 recommends rest and still offers the lightest version", /Tier 4/.test(C.level) && /Rest is recommended today/.test(C.level) && C.startOn, C.level.slice(0, 220));
  const primaryD = D.session.exercises.filter(e => D.primary.includes(e.id));
  check("(4) Tier 4: RPE 5 caps; the template's own primary lift for that day keeps every set",
    C.session.exercises.filter(e => Number.isFinite(e.cap)).every(e => e.cap <= 5) &&
    C.session.exercises.filter(e => C.primary.includes(e.id)).every(e => !e.readinessFromSets) && /Rest was recommended/.test(C.banner),
    C.banner.slice(0, 200));
} finally {
  server.close();
}
const failed = results.filter(r => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} readiness prescription checks passed`);
process.exit(failed.length ? 1 : 0);

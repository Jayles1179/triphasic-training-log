import {httpFixture} from "./member-context-fixture.mjs";
import { openDetailedPreflight } from "./preflight-test-helpers.mjs";
// Furnace UI check: drives the REAL built worker + app in jsdom, the
// way render-diff-forge.mjs does, through the whole member flow —
// Jason creates a FURNACE member at the station, the member signs in,
// deploys a HIGH check-in, sees the circuit panel (timer, movements,
// score), starts the clock, enters a score, finishes — and the
// journal round-trips through the worker validator. Seeded finishes
// then prove the rotation and the "last time" line, and malformed
// furnace stamps are rejected by the validator.
// Run: node furnace-ui.check.mjs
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
execFileSync("node", ["scripts/build.mjs"], { cwd: SOURCE_DIR, stdio: "inherit" });
const workerSource = await readFile(SOURCE_DIR + "dist/server/index.js", "utf8");
const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"));
const schema = await readFile(SOURCE_DIR + "drizzle/0000_training_logs.sql", "utf8");
const database = new DatabaseSync(":memory:");
database.exec(schema);
const env = { DB: { prepare(sql) { const st = database.prepare(sql); const wrap = v => ({ first: async () => st.get(...v), run: async () => st.run(...v), all: async () => ({ results: st.all(...v) }) }); return { bind: (...v) => wrap(v), ...wrap([]) }; } },
  APP_PIN: "jason-test-pin", MEGAN_PIN: "megan-test-pin", RPE_PIN: "rpe-test-pin", SESSION_SECRET: "furnace-ui-secret" };
const origin = "http://127.0.0.1:8851";
const server = createServer(async (req, res) => { try {
  const method = req.method; const body = method === "GET" || method === "HEAD" ? undefined : Readable.toWeb(req);
  const request = new Request(new URL(req.url, origin), { method, headers: new Headers(req.headers), body, duplex: "half" });
  const response = await worker.fetch(request, env);
  res.writeHead(response.status, Object.fromEntries(response.headers)); res.end(Buffer.from(await response.arrayBuffer()));
} catch (e) { res.writeHead(500); res.end(String(e)); } });
await new Promise(r => server.listen(8851, "127.0.0.1", r));
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, timeout = 9000, step = 25) {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (fn()) return true; await sleep(step); }
  return fn();
}
async function signin(pin) {
  const r = await fetch(origin + "/signin", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ pin }), redirect: "manual" });
  return (r.headers.get("set-cookie") ?? "").split(";")[0];
}
async function loadApp(cookie, readySelector) {
  const nodeFetch = globalThis.fetch, nodeClone = globalThis.structuredClone;
  const html = await (await nodeFetch(origin + "/", { headers: { Cookie: cookie } })).text();
  const dom = new JSDOM(html, { url: origin + "/", resources: "usable", runScripts: "dangerously", pretendToBeVisual: true,
    beforeParse(window) { window.structuredClone = v => nodeClone(v); window.CSS = window.CSS || {}; window.CSS.escape = window.CSS.escape || (v => String(v).replace(/[^a-zA-Z0-9_-]/g, c => "\\" + c)); if (!window.Element.prototype.scrollIntoView) window.Element.prototype.scrollIntoView = () => {}; window.fetch = async (input, init = {}) => { const url = new URL(typeof input === "string" ? input : input.url, origin + "/"); const headers = new Headers(init.headers || {}); if (!headers.has("Origin")) headers.set("Origin", origin); headers.set("Cookie", cookie); return nodeFetch(url, { ...init, headers }); }; } });
  if (!(await until(() => (readySelector.includes("data-rpe-checkin") ? openDetailedPreflight(dom.window.document) : dom.window.document.querySelector(readySelector))))) throw new Error("no render " + readySelector);
  return dom;
}
const journal = async cookie => (await (await httpFixture(origin).journal(cookie)).json()).sessions ?? {};
async function waitFor(fn, timeout = 9000, step = 50) {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (await fn()) return true; await sleep(step); }
  return fn();
}
const patch = async (cookie, body) => httpFixture(origin).journal(cookie, {
  method: "PATCH", headers: { Cookie: cookie, "Content-Type": "application/json", Origin: origin },
  body: JSON.stringify(body)
});

try {
  // --- The station offers FURNACE and Jason creates the member ---------------
  const jasonCookie = await signin("jason-test-pin");
  const station = await (await fetch(origin + "/members", { headers: { Cookie: jasonCookie } })).text();
  check("the members station picker offers FURNACE", station.includes('name="program" value="furnace"'));
  check("RPE stays the station default", station.includes('name="program" value="rpe" checked'));
  const created = await (await fetch(origin + "/members", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: jasonCookie },
    body: new URLSearchParams({ action: "create", name: "Fern Furnace", program: "furnace" }), redirect: "manual"
  })).text();
  const pin = created.match(/<strong>(\d{6})<\/strong>/)?.[1];
  check("creating a furnace member shows a fresh PIN once", !!pin);
  const memberCookie = await signin(pin);
  const shell = await (await fetch(origin + "/", { headers: { Cookie: memberCookie } })).text();
  check("the furnace member's shell loads the furnace module",
    shell.includes('name="program-id" content="furnace"') && shell.includes("program-furnace.js") &&
    shell.includes("FURNACE"));

  // --- Deploy a HIGH check-in and train Ember ---------------------------------
  const dom = await loadApp(memberCookie, "[data-rpe-checkin='energy']");
  const doc = dom.window.document;
  check("the check-in names the circuit and the tier clocks",
    doc.querySelector("#view").textContent.includes("Circuit 1 — Ember (AMRAP)") &&
    doc.querySelector("#view").textContent.includes("HIGH 20 · MID 15 · LOW 10"));
  doc.querySelector(`[data-rpe-checkin='workday'][data-value='1']`).click();
  doc.querySelector(`[data-rpe-checkin='energy'][data-value='10']`).click();
  doc.querySelector(`[data-rpe-checkin='soreness'][data-value='1']`).click();
  doc.querySelector("[data-rpe-deploy]").click();
  await until(() => doc.querySelector(".circuit-timer"));
  check("deploy renders the circuit panel with a 20-minute AMRAP timer",
    !!doc.querySelector(".circuit-timer") && doc.querySelector("#circuit-clock").textContent === "0:00" &&
    doc.querySelector("#circuit-phase").textContent.includes("AMRAP"));
  check("the banner names the circuit, not an anchor",
    doc.querySelector(".rpe-band-banner").textContent.includes("Circuit 1 · Ember · AMRAP"));
  check("the movement rows render with doses",
    doc.querySelectorAll(".circuit-move").length === 5 &&
    doc.querySelector(".circuit-moves").textContent.includes("Dumbbell thruster"));
  check("every circuit movement renders a brief description under it",
    [...doc.querySelectorAll(".circuit-move")].every(move =>
      move.querySelector(".circuit-brief")?.textContent.trim().length > 20),
    [...doc.querySelectorAll(".circuit-move")].map(m => m.querySelector(".circuit-move-name")?.textContent).join(", "));
  check("all five Ember movements open their own exact original guides (photoreal reel or two-image guide)",
    [...doc.querySelectorAll(".circuit-move h3 a.exercise-video-link")].map(a => a.dataset.exerciseVideo).join(",") === "Dumbbell thruster,Burpee,Kettlebell swing,Push-up,Dead bug" &&
    [...doc.querySelectorAll(".circuit-move h3 a.exercise-video-link")].every(a =>
      /^[a-z0-9-]+$/.test(a.dataset.videoPhotoreal ?? a.dataset.demoPhoto ?? "") && !a.dataset.videoId && !a.dataset.videoLocal &&
      new URL(a.href).pathname === (a.dataset.videoPhotoreal
        ? "/cga-photoreal-"+a.dataset.videoPhotoreal+".mp4"
        : "/cga-photo-"+a.dataset.demoPhoto+".webp") &&
      new URL(a.href).pathname === dom.window.eval("exerciseVideoURL("+JSON.stringify(a.dataset.exerciseVideo)+")")),
    [...doc.querySelectorAll(".circuit-move h3 a.exercise-video-link")].map(a => a.dataset.exerciseVideo).join(", "));
  check("no Show me how photo toggle remains in the circuit",
    !doc.querySelector(".howto-toggle") && !doc.querySelector(".howto-panel"));
  check("the banner 'i' opens the tier explainer in the furnace view (v2 fix)",
    (() => {
      doc.querySelector(".rpe-band-banner [data-info-tip='band']").click();
      const panel = doc.querySelector(".info-tip-panel");
      const ok = !!panel && panel.textContent.includes("HIGH is the full workout");
      if (panel) doc.querySelector(".rpe-band-banner [data-info-tip='band']").click();
      return ok;
    })());
  check("the score panel asks for rounds + reps and sets the mark",
    !!doc.querySelector('[data-score="rounds"]') && !!doc.querySelector('[data-score="reps"]') &&
    doc.querySelector(".circuit-score").textContent.includes("sets the mark"));
  doc.querySelector("[data-circuit-timer='start']").click();
  await waitFor(async () => typeof (await journal(memberCookie))["0-0"]?.circuitStartedAt === "number");
  const started = await journal(memberCookie);
  check("starting the clock stamps circuitStartedAt through the validator",
    typeof started["0-0"]?.circuitStartedAt === "number" && started["0-0"]?.circuit === "ember" &&
    started["0-0"]?.format === "amrap" && started["0-0"]?.computedBand === "high");
  // --- Workout screen on FURNACE (2026-12-12) ----------------------------------
  await until(() => doc.body.classList.contains("cga-takeover"));
  const bar = doc.querySelector("#cga-work-bar");
  check("starting the clock turns the circuit workout screen on",
    doc.body.classList.contains("cga-takeover") && doc.body.classList.contains("cga-circuit") && !!bar && !bar.hidden);
  check("the circuit top bar has Whole workout, no header Finish, and names the circuit",
    !!bar.querySelector("[data-cga-lookback]") && !bar.querySelector("[data-cga-finish]") &&
    bar.querySelector(".cga-where").textContent === "Circuit 1 · Ember · 5 moves", bar.querySelector(".cga-where")?.textContent);
  check("the Next line tells the member to finish and score when the clock ends",
    /tap Finish and enter your score/.test(doc.querySelector(".cga-next-line")?.textContent ?? ""));
  doc.querySelector("[data-circuit-timer='pause']").click();
  await until(() => doc.querySelector("[data-circuit-timer='start']"));
  check("pausing the circuit clock keeps the workout screen",
    doc.body.classList.contains("cga-takeover") && doc.querySelector("[data-circuit-timer='start']").textContent === "Resume the clock");
  doc.querySelector("[data-circuit-timer='start']").click();
  await until(() => doc.querySelector("[data-circuit-timer='pause']"));
  doc.querySelector("[data-cga-lookback]").click();
  await until(() => doc.body.classList.contains("cga-lookback"));
  check("Whole workout opens a read-only sheet of the five moves",
    doc.body.classList.contains("cga-lookback") && !doc.body.classList.contains("cga-takeover") &&
    doc.querySelectorAll("#cga-lookback tbody tr").length === 5 && !doc.querySelector("#cga-lookback input"));
  doc.querySelector("[data-cga-back]").click();
  await until(() => doc.body.classList.contains("cga-takeover"));
  check("Back to clock returns to the workout screen", doc.body.classList.contains("cga-takeover") && !doc.querySelector("#cga-lookback"));
  doc.querySelector("[data-cga-finish]").click();
  doc.querySelector("[data-cga-menu-finish]").click();
  await until(() => !doc.body.classList.contains("cga-takeover"));
  check("Finish leaves the workout screen for the score section",
    !doc.body.classList.contains("cga-takeover") && !doc.body.classList.contains("cga-circuit") && !!doc.querySelector('[data-score="rounds"]'));
  const setInput = (selector, value) => {
    const input = doc.querySelector(selector);
    input.value = value;
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  };
  setInput('[data-score="rounds"]', "7");
  setInput('[data-score="reps"]', "12");
  await waitFor(async () => (await journal(memberCookie))["0-0"]?.scoreReps === 12);
  doc.querySelector("#finish").click();
  await waitFor(async () => (await journal(memberCookie))["0-0"]?.finished);
  const finished = (await journal(memberCookie))["0-0"];
  check("circuit Finish lands on the full-screen summary with the score; X closes it",
    !!doc.querySelector("#cga-end-screen.cga-end-summary") &&
    /7 rounds/.test(doc.querySelector("#cga-end-screen").textContent) &&
    (doc.querySelector("[data-cga-end-close]").click(), !doc.querySelector("#cga-end-screen")));
  const endProgress = doc.querySelector(".workout-panel details.workout-momentum");
  check("circuit completion shows Your progress below Finish, with a link to the full report",
    !!endProgress?.open && endProgress === doc.querySelector(".workout-panel")?.lastElementChild &&
    endProgress.querySelector('a[href="#progress"]')?.textContent === "View full progress");
  check("finishing journals the score with circuit + tier + computedBand",
    finished?.scoreRounds === 7 && finished?.scoreReps === 12 && finished?.band === "high" &&
    finished?.circuit === "ember" && !!finished?.finished && finished?.circuitStartedAt === undefined);

  // --- Rotation + the last-time line -------------------------------------------
  const seeds = [["0-1", "anvil", "fortime"], ["0-2", "kindling", "emom"], ["0-3", "bellows", "intervals"],
    ["1-0", "slag", "amrap"], ["1-1", "coal-bed", "fortime"], ["1-2", "draft", "emom"],
    ["1-3", "scorch", "intervals"], ["2-0", "hearth", "amrap"], ["2-1", "wildfire", "fortime"]];
  const sessions = {};
  for (const [key, circuit, format] of seeds) {
    sessions[key] = { sets: {}, finished: "2026-12-03T16:00:00.000Z", circuit, format, band: "high", scoreReps: 100 };
  }
  const seedRes = await patch(memberCookie, { sessions });
  check("seeded furnace finishes round-trip the validator", seedRes.status === 200, `got ${seedRes.status}`);
  const dom2 = await loadApp(memberCookie, ".day[data-day='2']");
  const doc2 = dom2.window.document;
  doc2.querySelector(`button.day[data-day='2']`)?.click();
  // Week 3 is where slot 2-2 lives: jump there through the phase panel.
  doc2.querySelector(`[data-week='2']`)?.click();
  await until(() => openDetailedPreflight(doc2));
  check("the eleventh slot's check-in offers Ember again",
    doc2.querySelector("#view").textContent.includes("Circuit 1 — Ember"));
  doc2.querySelector(`[data-rpe-checkin='workday'][data-value='1']`).click();
  doc2.querySelector(`[data-rpe-checkin='energy'][data-value='10']`).click();
  doc2.querySelector(`[data-rpe-checkin='soreness'][data-value='1']`).click();
  doc2.querySelector("[data-rpe-deploy]").click();
  await until(() => doc2.querySelector(".circuit-score"));
  // The deploy renders synchronously from the client's in-memory
  // journal, which on a fresh page (empty localStorage) does not yet
  // hold the server's finishes — the "last time" line only appears
  // once the in-flight journal sync merges and re-renders (the app's
  // designed settle, ~50ms here). Asserting the text at first paint
  // raced that settle and failed intermittently on a correct render.
  // Wait for the line itself, the same settle-wait this suite uses
  // for every other async boundary; if it never appears, until()
  // times out and the check fails on the text actually rendered.
  const lastLineShown = await until(() =>
    doc2.querySelector(".circuit-score")?.textContent.includes("Last time (HIGH): 7 rounds + 12 reps"));
  check("the deployed Ember shows the last HIGH score to beat",
    lastLineShown,
    `score panel rendered: ${JSON.stringify(doc2.querySelector(".circuit-score")?.textContent.trim() ?? "(none)")}`);
  dom.window.close(); dom2.window.close();

  // --- The validator stays closed ------------------------------------------------
  const badField = await patch(memberCookie, { sessions: { "3-0": { sets: {}, bogusField: 1 } } });
  check("an unknown session field is still rejected", badField.status === 400, `got ${badField.status}`);
  const badCircuit = await patch(memberCookie, { sessions: { "3-0": { sets: {}, circuit: "nope" } } });
  check("an unknown circuit id is rejected", badCircuit.status === 400, `got ${badCircuit.status}`);
  const badScore = await patch(memberCookie, { sessions: { "3-0": { sets: {}, scoreRounds: 100 } } });
  check("an out-of-range score is rejected", badScore.status === 400, `got ${badScore.status}`);
  const badFormat = await patch(memberCookie, { sessions: { "3-0": { sets: {}, format: "tabata" } } });
  check("an unknown format is rejected", badFormat.status === 400, `got ${badFormat.status}`);
} finally { server.close(); }
const failed = results.filter(r => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} furnace UI checks passed`);
process.exit(failed.length ? 1 : 0);


import {httpFixture} from "./member-context-fixture.mjs";
// Trophy awarding checks (v39).
//
// Part A (vm, real program + stats + trophies): threshold crossing is
// attributed to the first session that crosses it; unfinished sessions earn
// nothing; deload sessions never set records or improvements; derivation is
// idempotent and independent of when it runs; thresholds live in the one
// TROPHY_CONFIG table.
// Part B (the real worker via the local preview): the separate
// /api/achievements store — awards only for finished sessions, idempotent
// under repeats, re-finish and a different session key (unique per trophy),
// retained when a session is reopened, malformed or cross-origin requests
// refused, signed-out requests refused, and the journal row never touched.
// Part C (jsdom, the real app): finishing a workout shows the session volume
// beside duration and Avg RPE, lists the earned trophy with progress toward
// the next milestone in the session notes, stores the award once, keeps it
// through reopen and re-finish, and the dashboard and achievements view
// render from the journal.
//
// Run: node trophies.check.mjs   (exit code 0 = all passed)
import { spawn } from "node:child_process";
import { JSDOM } from "jsdom";
import { loadStats, makeChecker, read } from "./stats-vm.mjs";

const { check, finish } = makeChecker();
const { run } = loadStats();
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, timeout = 8000, step = 25) {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (await fn()) return true; await sleep(step); }
  return !!(await fn());
}

// ---------- Part A ----------
const rows = (load, value, count, done = true) =>
  Object.fromEntries(Array.from({ length: count }, (_, index) => [index, { load, value, rpe: 7, done }]));
const session = (iso, exercise, load, value, count, extra = {}) =>
  ({ finished: iso, sets: { [exercise]: rows(load, value, count) }, ...extra });
const fixture = {
  "0-0": session("2026-03-02T12:00:00.000Z", "squat", 200, 5, 5), // 5000
  "0-2": session("2026-03-04T12:00:00.000Z", "deadlift", 200, 5, 5), // 5000 -> cumulative 10000
  "1-0": session("2026-03-09T12:00:00.000Z", "squat", 205, 5, 5), // 5125, first record
  "1-2": session("2026-03-11T12:00:00.000Z", "deadlift", 200, 5, 5), // week 1 also has two finishes
  "2-0": session("2026-03-16T12:00:00.000Z", "squat", 205, 5, 1), // fifth finished session
  "3-0": session("2026-03-23T12:00:00.000Z", "squat", 215, 5, 1) // est 250.8 vs first 233.3: +7.5%
};
const derived = json => run(`
  const history = statsHistory(${json});
  const result = trophyDerive(history);
  return {trophies: result.trophies.map(t => [t.id, t.sessionKey]), metrics: result.metrics};`);
const d = derived(JSON.stringify(fixture));
const where = id => d.trophies.find(([trophy]) => trophy === id)?.[1];
check("sessions-1 is attributed to the first finished session (0-0)", where("sessions-1") === "0-0", where("sessions-1"));
check("volume-10000 is attributed to the session that crossed it (cumulative 10,000 at 0-2)", where("volume-10000") === "0-2", where("volume-10000"));
check("pr-1 is attributed to the first record, not the baseline (1-0)", where("pr-1") === "1-0", where("pr-1"));
check("streak-2 (two workouts in each of two weeks) is attributed to 1-2", where("streak-2") === "1-2", where("streak-2"));
check("sessions-5 is attributed to the fifth finished session (2-0)", where("sessions-5") === "2-0", where("sessions-5"));
check("improve-5 (+7.5% estimated top on the squat across 3+ sessions) is attributed to 3-0", where("improve-5") === "3-0", where("improve-5"));
check("nothing past a crossed threshold is awarded early (no volume-25000, improve-10, streak-4, pr-5)",
  !["volume-25000", "improve-10", "streak-4", "pr-5", "sessions-10"].some(id => where(id)), d.trophies.map(t => t[0]).join());
check("one trophy per id even when a session crosses several thresholds", new Set(d.trophies.map(t => t[0])).size === d.trophies.length);

const unfinished = derived(JSON.stringify({ "0-0": { sets: { squat: rows(900, 20, 30) } } }));
check("completion only: an unfinished session with enormous logged volume earns nothing", unfinished.trophies.length === 0 && unfinished.metrics.volume === 0);
const draftSets = derived(JSON.stringify({ "0-0": { finished: "2026-03-02T12:00:00.000Z", sets: { squat: rows(900, 20, 30, false) } } }));
check("a finished session whose sets are drafts adds no volume (only sessions-1 for finishing)",
  draftSets.metrics.volume === 0 && draftSets.trophies.map(t => t[0]).join() === "sessions-1");

const deloadFixture = derived(JSON.stringify({
  "0-0": session("2026-03-02T12:00:00.000Z", "squat", 200, 5, 1),
  "1-0": session("2026-03-09T12:00:00.000Z", "squat", 200, 5, 1),
  "2-0": session("2026-03-16T12:00:00.000Z", "squat", 200, 5, 1),
  "8-0": session("2026-04-13T12:00:00.000Z", "squat", 300, 5, 1) // planned unload week
}));
check("a heavy set in the planned deload week sets no record and no improvement",
  deloadFixture.metrics.records === 0 && deloadFixture.metrics.improvement === 0, JSON.stringify(deloadFixture.metrics));

const stable = run(`
  const sessions = ${JSON.stringify(fixture)};
  const before = JSON.stringify(sessions);
  const one = JSON.stringify(trophyDerive(statsHistory(sessions)));
  const two = JSON.stringify(trophyDerive(statsHistory(sessions)));
  // "Re-finishing" rewrites the finished stamp; the award identity (session, trophy) must not move.
  const refinished = JSON.parse(before); refinished["1-2"].finished = "2026-03-11T18:30:00.000Z";
  const ids = result => result.trophies.map(t => t.sessionKey + "|" + t.id).sort().join();
  return {same: one === two, untouched: JSON.stringify(sessions) === before,
    refinishSameKeys: ids(trophyDerive(statsHistory(sessions))) === ids(trophyDerive(statsHistory(refinished)))};`);
check("derivation is idempotent and read only", stable.same && stable.untouched);
check("re-finishing a session (new finish time) leaves every (session key, trophy id) award key unchanged", stable.refinishSameKeys);
const config = run(`return Object.keys(TROPHY_CONFIG);`);
check("every threshold lives in the single TROPHY_CONFIG table",
  config.join() === "volume,sessions,streak,improvement,records" &&
  !/\b(10000|25000|50000)\b/.test(read("dashboard.js") + read("stats.js")));
const progress = run(`
  const result = trophyDerive(statsHistory(${JSON.stringify(fixture)}));
  const earned = new Set(result.trophies.map(t => t.id));
  return trophyProgress(result.metrics, earned).map(l => [l.family, l.id, l.current, l.target, l.percent]);`);
check("progress points at the next unearned milestone of each family",
  progress.find(l => l[0] === "sessions")[1] === "sessions-10" && progress.find(l => l[0] === "volume")[1] === "volume-25000" &&
  progress.find(l => l[0] === "volume")[2] === 22225 && progress.find(l => l[0] === "sessions")[2] === 6, JSON.stringify(progress));

// ---------- Part B / C need the real preview ----------
const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
const PORT = 8799;
const origin = `http://127.0.0.1:${PORT}`;
function startServer() {
  return new Promise((resolve, reject) => {
    const child = spawn("node", ["../local-preview.mjs", String(PORT)], { cwd: SOURCE_DIR });
    let out = "";
    child.stdout.on("data", chunk => { out += chunk; if (out.includes(origin)) resolve(child); });
    child.stderr.on("data", () => {});
    child.on("exit", code => reject(new Error(`preview exited early (${code})`)));
    setTimeout(() => reject(new Error("preview did not start in time")), 10000);
  });
}
const server = await startServer();
const json = { "Content-Type": "application/json", Origin: origin };
const contextFixture=httpFixture(origin);
const api=(path,init={})=>{
 if(init.headers?.["x-preview-no-auth"])return fetch(origin+path,init);
 if(path==="/api/journal")return contextFixture.journal("",init);
 if(path==="/api/achievements")return contextFixture.authorized("",path,init);
 return fetch(origin+path,init);
};
const post = (body, headers = json) => api("/api/achievements", { method: "POST", headers, body: typeof body === "string" ? body : JSON.stringify(body) });
const list = async () => (await (await api("/api/achievements")).json()).trophies;
const patchJournal = patch => api("/api/journal", { method: "PATCH", headers: json, body: JSON.stringify(patch) });
const ISO = "2026-03-02T12:00:00.000Z";

try {
  const empty = await api("/api/achievements");
  check("GET /api/achievements on a fresh account: empty list, table created on first use", empty.status === 200 && (await empty.json()).trophies.length === 0);

  const early = await post({ awards: [{ sessionKey: "0-0", trophyId: "sessions-1" }] });
  const earlyBody = await early.json();
  check("an award for a session the journal does not show as finished is refused and not stored",
    early.status === 200 && earlyBody.refused === 1 && earlyBody.trophies.length === 0);

  await patchJournal({ sessions: { "0-0": { sets: { squat: { 0: { load: "200", value: "5", rpe: "7", done: true } } }, note: "", volumeVersion: 3 },
    "0-1": { sets: {}, note: "", volumeVersion: 3, finished: ISO } } });
  const draftAward = await (await post({ awards: [{ sessionKey: "0-0", trophyId: "sessions-1" }] })).json();
  check("an unfinished session (draft sets only) still cannot be awarded", draftAward.refused === 1 && draftAward.trophies.length === 0);

  await patchJournal({ sessions: { "0-0": { finished: ISO } } });
  const first = await (await post({ awards: [{ sessionKey: "0-0", trophyId: "sessions-1" }] })).json();
  check("an award for a finished session is stored once", first.refused === 0 && first.trophies.length === 1 &&
    first.trophies[0].sessionKey === "0-0" && first.trophies[0].trophyId === "sessions-1");
  const repeat = await (await post({ awards: [{ sessionKey: "0-0", trophyId: "sessions-1" }, { sessionKey: "0-0", trophyId: "sessions-1" }] })).json();
  check("re-syncing the same award (even twice in one request) stores nothing new", repeat.trophies.length === 1);
  const otherSession = await (await post({ awards: [{ sessionKey: "0-1", trophyId: "sessions-1" }] })).json();
  check("the same trophy can never be held under a second session key (re-finish on another day, edits)",
    otherSession.trophies.length === 1 && otherSession.trophies[0].sessionKey === "0-0");
  const second = await (await post({ awards: [{ sessionKey: "0-1", trophyId: "sessions-5" }] })).json();
  check("a different trophy for another finished session is added", second.trophies.length === 2);

  await patchJournal({ sessions: { "0-0": { finished: null } } });
  const reopened = await list();
  check("retention: reopening a session (finished removed) does not remove its trophy", reopened.length === 2 && reopened.some(t => t.trophyId === "sessions-1"));
  await patchJournal({ sessions: { "0-0": { finished: "2026-03-05T12:00:00.000Z" } } });
  await post({ awards: [{ sessionKey: "0-0", trophyId: "sessions-1" }] });
  check("retention: re-finishing and re-syncing keeps exactly the same two trophies", (await list()).length === 2);

  const bad = [
    { awards: [{ sessionKey: "0-0", trophyId: "DROP TABLE" }] }, { awards: [{ sessionKey: "../x", trophyId: "sessions-1" }] },
    { awards: "x" }, { awards: Array.from({ length: 65 }, () => ({ sessionKey: "0-0", trophyId: "sessions-1" })) }, []
  ];
  const statuses = [];
  for (const body of bad) statuses.push((await post(body)).status);
  check("malformed awards are rejected (400)", statuses.every(status => status === 400), statuses.join());
  check("a request without the same-origin header is refused (403)",
    (await post({ awards: [] }, { "Content-Type": "application/json" })).status === 403);
  check("a non-JSON body is refused", (await post("not json")).status === 400);
  const signedOut = await api("/api/achievements", { headers: { "x-preview-no-auth": "1" } });
  check("signed-out requests are refused (401)", signedOut.status === 401);
  const journalNow = await (await api("/api/journal")).json();
  check("the journal document is untouched: no achievements field, only the logged sessions",
    !JSON.stringify(journalNow).includes("sessions-1") && Object.keys(journalNow.sessions).sort().join() === "0-0,0-1");

  // ---------- Part C: the real app ----------
  // Reset to a known journal: one unfinished Week 1 Day 1 with four completed squats (200 x 3 = 2,400 lb).
  await patchJournal({ sessions: { "0-0": null, "0-1": null } });
  await patchJournal({ sessions: { "0-0": { note: "", volumeVersion: 3, sets: { squat: Object.fromEntries([0, 1, 2, 3].map(i => [i, { load: "200", value: "3", rpe: "7", done: true }])) } } } });
  const html = await (await fetch(origin + "/")).text();
  const nodeFetch = globalThis.fetch;
  const nodeClone = globalThis.structuredClone;
  const dom = new JSDOM(html, {
    url: origin + "/", resources: "usable", runScripts: "dangerously", pretendToBeVisual: true,
    beforeParse(window) {
      window.structuredClone = value => nodeClone(value);
      window.CSS = window.CSS || {};
      window.CSS.escape = window.CSS.escape || (value => String(value).replace(/[^a-zA-Z0-9_-]/g, c => "\\" + c));
      window.Element.prototype.scrollIntoView ||= () => {};
      window.fetch = (input, init = {}) => {
        const headers = new Headers(init.headers || {});
        if (!headers.has("Origin")) headers.set("Origin", origin);
        return nodeFetch(new URL(typeof input === "string" ? input : input.url, origin + "/"), { ...init, headers });
      };
    }
  });
  const { window } = dom;
  const doc = window.document;
  check("the app loads with the seeded session", await until(() => doc.querySelector(".set-card")));
  check("the session volume sits beside duration and Avg RPE in the finish row",
    await until(() => doc.querySelector(".finish-row #session-volume")?.textContent === "2,400 lb"), doc.querySelector("#session-volume")?.textContent);
  check("the volume box is in the same row as the Avg RPE box and the duration field",
    !!doc.querySelector(".finish-row .avg-rpe-box") && !!doc.querySelector(".finish-row #duration"));
  check("no recap or trophies appear before the workout is finished", !doc.querySelector("#session-recap"));

  const click = element => element.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
  await sleep(700);
  click(doc.querySelector("#finish"));
  check("finishing shows the session summary with the earned trophy and progress in the session notes",
    await until(() => doc.querySelector("#session-recap .trophy[data-trophy='sessions-1']") && doc.querySelector("#session-recap .trophy-progress progress")),
    doc.querySelector("#session-recap")?.textContent.slice(0, 200));
  check("the recap states the session's total volume",
    /2,400 lb/.test(doc.querySelector("#session-recap")?.textContent ?? ""));
  check("the trophy is stored once, on the server, in its own store",
    await until(async () => (await list()).filter(t => t.trophyId === "sessions-1").length === 1));
  const afterFinish = (await list()).length;

  await sleep(1300); // a tap within 1.2 s of Finish is a double tap and is ignored
  click(doc.querySelector("#finish")); // reopen
  check("reopening hides the recap", await until(() => !doc.querySelector("#session-recap")));
  await sleep(900);
  check("reopening does not remove the stored trophy", (await list()).length === afterFinish);
  click(doc.querySelector("#finish")); // finish again
  check("re-finishing shows the same trophy again", await until(() => doc.querySelector("#session-recap .trophy[data-trophy='sessions-1']")));
  await sleep(1200);
  const finalList = await list();
  check("re-finish and re-sync leave exactly one sessions-1 award", finalList.filter(t => t.trophyId === "sessions-1").length === 1);

  window.location.hash = "#progress";
  check("the Progress tab shows the dashboard with volume, frames and the named baseline copy",
    await until(() => doc.querySelector(".dashboard .dash-frames") && /2,400 lb/.test(doc.querySelector(".dashboard")?.textContent ?? "")));
  click(doc.querySelector("[data-dash-frame='lifetime']"));
  check("selecting a time frame re-renders the dashboard for that frame",
    await until(() => doc.querySelector("[data-dash-frame='lifetime']")?.getAttribute("aria-pressed") === "true"));
  check("the dashboard offers per-exercise progress keyed by performed exercise",
    /Back squat|Squat/i.test(doc.querySelector(".dash-exercise summary")?.textContent ?? ""), doc.querySelector(".dash-exercise summary")?.textContent);
  window.location.hash = "#achievements";
  check("the achievements view lists the retained trophy and the next milestones",
    await until(() => doc.querySelector(".achievements .trophy[data-trophy='sessions-1']") && doc.querySelector(".achievements .trophy-progress")));
  check("the Progress tab stays highlighted for the achievements view", doc.querySelector("[data-tab='progress']")?.hasAttribute("aria-current"));
  const journalAfter = await (await api("/api/journal")).json();
  check("the journal rows carry no achievement or volume fields (format unchanged)",
    !/trophy|achiev|tonnage/i.test(JSON.stringify(journalAfter)));
  window.close();
} catch (error) {
  check("trophy suite ran without an unexpected error", false, String(error?.stack ?? error));
} finally {
  server.kill();
}
finish();

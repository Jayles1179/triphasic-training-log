import {httpFixture} from "./member-context-fixture.mjs";
// RPE workout load recovery (owner report Dec 21 2026): a member with
// 3/24 workouts finished was stranded on "Workout didn't load" with a
// reload link that did nothing and a header stuck on "Syncing your
// log…". This check boots the real signed-in RPE app with that journal
// shape, forces a render failure, and verifies the recovery render,
// the cache-busting fallback reload, and the sync-chain cap.
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { Readable } from "node:stream";
import { JSDOM, VirtualConsole } from "jsdom";

const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
execFileSync("node", ["scripts/build.mjs"], { cwd: SOURCE_DIR, stdio: "inherit" });
const workerSource = await readFile(SOURCE_DIR + "dist/server/index.js", "utf8");
const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"));
const schema = await readFile(SOURCE_DIR + "drizzle/0000_training_logs.sql", "utf8");
const sleep = ms => new Promise(r => setTimeout(r, ms));
const results = [];
const check = (name, ok, detail = "") => { results.push(ok); console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`); };

const db = new DatabaseSync(":memory:"); db.exec(schema);
const env = { DB: { prepare(sql) { const st = db.prepare(sql);
  const wrap = v => ({ first: async () => st.get(...v), run: async () => st.run(...v), all: async () => ({ results: st.all(...v) }) });
  return { bind: (...v) => wrap(v), ...wrap([]) }; } },
  APP_PIN: "jason-test-pin", MEGAN_PIN: "megan-test-pin", RPE_PIN: "rpe-test-pin", SESSION_SECRET: "rpe-recovery-secret" };
const origin = "http://127.0.0.1:8941";
const server = createServer(async (req, res) => { try {
  const body = req.method === "GET" ? undefined : Readable.toWeb(req);
  const r = await worker.fetch(new Request(new URL(req.url, origin),
    { method: req.method, headers: new Headers(req.headers), body, duplex: "half" }), env);
  res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(Buffer.from(await r.arrayBuffer()));
} catch (e) { res.writeHead(500); res.end(String(e)); } });
await new Promise(r => server.listen(8941, "127.0.0.1", r));

try {
  const signin = await fetch(origin + "/signin", { method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ pin: "rpe-test-pin" }), redirect: "manual" });
  const cookie = (signin.headers.get("set-cookie") ?? "").split(";")[0];
  const fin = "2026-12-18T15:00:00.000Z";
  await httpFixture(origin).journal(cookie,{ method: "PATCH",
    headers: { "Content-Type": "application/json", Origin: origin, Cookie: cookie },
    // The screenshot shape: finished sessions with logged sets in the
    // app-written index-keyed object shape (writeSetField), today a
    // band-deployed started session re-planning a logged lift, and a
    // check-in carrying the fatigue array. rpeLoggedRows read only the
    // array shape and threw on every render; journalDelta compared
    // arrays by reference and re-patched fatigue forever.
    body: JSON.stringify({ sessions: {
      "0-0": { sets: { "rpe-squat": { "0": { load: "135", value: "5", rpe: "7", done: true },
                                      "1": { load: "135", value: "5", rpe: "7", done: true } } },
               finished: fin, band: "high", anchor: "squat",
               checkin: { workdayRpe: 5, energy: 7, soreness: 3, fatigue: [] } },
      "0-1": { sets: {}, finished: fin },
      "0-2": { sets: {}, finished: fin },
      "1-0": { sets: {}, band: "high", anchor: "squat",
               workoutStartedAt: Date.now() - 600000,
               checkin: { workdayRpe: 5, energy: 7, soreness: 3, fatigue: [] } } }, conditioning: {} }) });

  const vc = new VirtualConsole();
  vc.on("jsdomError", e => { if (!/Not implemented/.test(e.message)) console.error(e.message); });
  const html = await (await fetch(origin + "/", { headers: { Cookie: cookie } })).text();
  check("shell carries rpefix asset versions",
    html.includes("app.js?v=20261225-planstart") && html.includes("journal.js?v=20261221-rpefix"));
  const dom = new JSDOM(html, { url: origin + "/", resources: "usable",
    runScripts: "dangerously", pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) { w.structuredClone = v => structuredClone(v);
      w.CSS = w.CSS || {}; w.CSS.escape = w.CSS.escape || (v => String(v).replace(/[^a-zA-Z0-9_-]/g, c => "\\" + c));
      w.scrollTo = () => {}; if (!w.Element.prototype.scrollIntoView) w.Element.prototype.scrollIntoView = () => {};
      w.fetch = async (input, init = {}) => { const url = new URL(typeof input === "string" ? input : input.url, origin + "/");
        const h = new Headers(init.headers || {}); h.set("Origin", origin); h.set("Cookie", cookie);
        return fetch(url, { ...init, headers: h }); }; } });
  for (let n = 0; n < 80 && dom.window.document.querySelector("#journal-status")?.textContent !== "Log synced"; n++) await sleep(100);
  const d = dom.window.document;
  check("RPE workout loads with 3 finished (hero 3/24, no fallback)",
    d.querySelector("#hero-count")?.textContent.includes("3") &&
    !d.querySelector("[data-workout-loading]") && d.querySelector("#view").textContent.length > 200);
  check("sync settles on Log synced", d.querySelector("#journal-status")?.textContent === "Log synced");

  // Force a one-time render failure at a stale landing position: the
  // recovery render must re-land and paint the workout, not the fallback.
  const recovered = dom.window.eval(`(() => {
    const realRender = render; let calls = 0;
    render = () => { if (++calls === 1) throw new Error("forced render failure"); return realRender(); };
    state.week = 99; state.day = 99;
    const ok = renderWorkoutView();
    render = realRender;
    return ok && !document.querySelector("[data-workout-loading]") &&
      document.querySelector("#view").textContent.length > 200;
  })()`);
  check("recovery render re-lands and paints after a render failure", recovered === true);

  // Persistent failure: fallback reload must be cache-busting.
  const fallback = dom.window.eval(`(() => {
    document.querySelector("#view").innerHTML =
      '<section class="panel" data-workout-loading><p><strong>Loading your workout…</strong></p>' +
      '<p>If this screen doesn’t change, <a href="/">reload the workout</a>.</p></section>';
    const realRender = render;
    render = () => { throw new Error("persistent render failure"); };
    const ok = renderWorkoutView();
    render = realRender;
    const link = document.querySelector("[data-workout-loading] a");
    return { ok, href: link?.getAttribute("href") ?? "", marked: link?.hasAttribute("data-cga-fresh-reload") ?? false,
      strong: document.querySelector("[data-workout-loading] strong")?.textContent ?? "" };
  })()`);
  check("persistent failure shows fallback with cache-busting reload",
    fallback.ok === false && fallback.strong.includes("didn’t load") &&
    fallback.href.includes("?fresh=") && fallback.marked, JSON.stringify(fallback));

  const journalSource = await readFile(SOURCE_DIR + "web/journal.js", "utf8");
  check("journal sync chain is capped", journalSource.includes("syncChain > 3"));
  const deltaEmpty = dom.window.eval(
    `Object.keys(journalDelta({sessions:{"0-0":{checkin:{fatigue:[]}}}},
      {sessions:{"0-0":{checkin:{fatigue:[]}}}})).length === 0`);
  check("journalDelta compares arrays by content (no Syncing loop)", deltaEmpty === true);
  const rows = dom.window.eval(
    `rpeLoggedRows({sets:{"rpe-squat":{"0":{load:"135",value:"5",rpe:"7",done:true}}}},
      {id:"rpe-squat"}).length`);
  check("rpeLoggedRows reads the app-written object shape", rows === 1);
  dom.window.close();
} finally { server.close(); }
if (results.some(ok => !ok)) process.exit(1);
console.log(`All ${results.length} RPE load-recovery checks passed`);

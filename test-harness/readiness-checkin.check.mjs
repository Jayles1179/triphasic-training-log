import {httpFixture} from "./member-context-fixture.mjs";
import { openDetailedPreflight } from "./preflight-test-helpers.mjs";
// Readiness check-in redesign (queue task 51, 2026-12-13).
// The check-in keeps the same three 1-10 answers and the same score, and adds:
// a "neck check" illness question first (head cold -> today's level is LOW;
// fever, chest, stomach or body aches -> rest, the start button stays off),
// word labels under every scale, quick sleep choices instead of a 49-line
// dropdown, compact sore/pain areas, a live "Today's level" box before
// starting, and an optional work/stress form pre-filled from the main answers.
// Checks: the shared head-cold rule in all six check-in templates (vm), the
// real signed-in app end to end (jsdom), and the server field allowlist.
// Run from the repo root:  node test-harness/readiness-checkin.check.mjs
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { createHmac } from "node:crypto";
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

const JASON_PIN = "jason-test-pin";
const MEGAN_PIN = "megan-test-pin";
const RPE_PIN = "rpe-test-pin";
const SECRET = "readiness-checkin-test-secret";
const hmac = id => createHmac("sha256", SECRET).update(id).digest("base64url");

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

async function startServer(port) {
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
    APP_PIN: JASON_PIN, MEGAN_PIN: MEGAN_PIN, RPE_PIN: RPE_PIN, SESSION_SECRET: SECRET
  };
  const origin = "http://127.0.0.1:" + port;
  const server = createServer(async (incoming, outgoing) => {
    try {
      const method = incoming.method;
      const body = method === "GET" || method === "HEAD" ? undefined : Readable.toWeb(incoming);
      const request = new Request(new URL(incoming.url, origin),
        { method, headers: new Headers(incoming.headers), body, duplex: "half" });
      const response = await worker.fetch(request, env);
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      outgoing.writeHead(500);
      outgoing.end(String(error));
    }
  });
  await new Promise(resolve => server.listen(port, "127.0.0.1", resolve));
  return { server, origin };
}

async function signin(origin, pin) {
  const response = await fetch(origin + "/signin", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ pin }),
    redirect: "manual"
  });
  return { status: response.status, cookie: (response.headers.get("set-cookie") ?? "").split(";")[0] };
}
const getJournal = (origin, cookie) =>
  httpFixture(origin).journal(cookie).then(r=>r.json());

async function loadApp(origin, cookie, readySelector) {
  const nodeFetch = globalThis.fetch;
  const nodeClone = globalThis.structuredClone;
  const virtualConsole = new VirtualConsole();
  virtualConsole.on("jsdomError", () => {});
  const html = await (await nodeFetch(origin + "/", { headers: { Cookie: cookie } })).text();
  const dom = new JSDOM(html, {
    url: origin + "/",
    resources: "usable",
    runScripts: "dangerously",
    pretendToBeVisual: true,
    virtualConsole,
    beforeParse(window) {
      window.structuredClone = value => nodeClone(value);
      window.CSS = window.CSS || {};
      window.CSS.escape = window.CSS.escape ||
        (value => String(value).replace(/[^a-zA-Z0-9_-]/g, c => "\\" + c));
      if (!window.Element.prototype.scrollIntoView) window.Element.prototype.scrollIntoView = () => {};
      window.fetch = async (input, init = {}) => {
        const url = new URL(typeof input === "string" ? input : input.url, origin + "/");
        const headers = new Headers(init.headers || {});
        if (!headers.has("Origin")) headers.set("Origin", origin);
        headers.set("Cookie", cookie);
        return nodeFetch(url, { ...init, headers });
      };
    }
  });
  const ready = await until(() => (readySelector.includes("data-rpe-checkin") ? openDetailedPreflight(dom.window.document) : dom.window.document.querySelector(readySelector)), 8000);
  if (!ready) throw new Error("app did not render " + readySelector);
  const synced = await until(() =>
    dom.window.document.querySelector("#journal-status")?.textContent === "Log synced", 8000);
  if (!synced) throw new Error("app did not sync");
  return dom;
}


const clickEl = (dom, element) =>
  element.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));

// ---------- 1. The shared head-cold rule, in every check-in template ----------
const readinessJs = readFileSync(SOURCE_DIR + "web/readiness.js", "utf8");
const templates = ["athlete", "rpe", "conjugate", "functional", "essentials", "furnace", "alloy", "ignition", "cobalt", "vise"];
const strong = { workdayRpe: 1, energy: 10, soreness: 1, fatigue: [] };
for (const name of templates) {
  const file = SOURCE_DIR + `web/program-${name}.js`;
  let code;
  try { code = readFileSync(file, "utf8"); } catch { check(`${name}: template file exists`, false, file); continue; }
  const context = vm.createContext({ console, Math, Number, String, Array, Object, JSON, Set, Map });
  try {
    vm.runInContext(code + "\n;globalThis.__before = typeof rpeCheckinResult === 'function' ? rpeCheckinResult : null;", context);
  } catch (error) { check(`${name}: template loads on its own`, false, String(error).slice(0, 120)); continue; }
  if (!context.__before) { check(`${name}: has a check-in score`, false); continue; }
  const before = context.__before(strong, "experienced");
  vm.runInContext(readinessJs, context);
  const plain = vm.runInContext("rpeCheckinResult", context)(strong, "experienced");
  const cold = vm.runInContext("rpeCheckinResult", context)({ ...strong, illness: "above" }, "experienced");
  check(`${name}: no illness answer leaves the level and score unchanged`,
    plain.band === before.band && plain.score === before.score, `${before.band}/${before.score} -> ${plain.band}/${plain.score}`);
  check(`${name}: a head cold puts a HIGH day at LOW, score untouched`,
    before.band === "high" && cold.band === "low" && cold.score === before.score &&
    (cold.capsFired ?? []).includes("head-cold symptoms"), `${cold.band}/${cold.score}`);
}

// ---------- 2. The real app, signed in on a check-in template ----------
const { server, origin } = await startServer(8823);
try {
  const rpe = await signin(origin, RPE_PIN);
  const dom = await loadApp(origin, rpe.cookie, "[data-rpe-checkin='energy']");
  const doc = dom.window.document;
  const box = () => doc.querySelector(".cga-checkin");
  const level = () => doc.querySelector(".cga-level")?.textContent.replace(/\s+/g, " ").trim() ?? "";
  const startOn = () => !doc.querySelector("[data-rpe-deploy]")?.disabled;
  const pressed = sel => doc.querySelector(sel)?.getAttribute("aria-pressed") === "true";

  check("the check-in opens with a plain heading and intro",
    box()?.querySelector("h3")?.textContent === "Today's check-in" && box().textContent.includes("About 15 seconds"));
  check("the neck check comes first, with No already chosen",
    box().querySelector(".rpe-checkin-row strong")?.textContent === "Feeling sick?" && pressed("[data-cga-ill='none']") &&
    !!doc.querySelector("[data-cga-ill='above']") && !!doc.querySelector("[data-cga-ill='below']"));
  check("every 1-10 scale has words at 1, 5 and 10",
    [...doc.querySelectorAll(".cga-scale-words")].length === 3 &&
    box().textContent.includes("1 · Desk or day off") && box().textContent.includes("10 · Fully charged") && box().textContent.includes("10 · Very sore"));
  check("sleep is four quick choices (no 49-line dropdown)",
    doc.querySelectorAll("[data-cga-sleep]").length === 4 && !doc.querySelector("#rpe-sleep-hours"));
  check("all nine sore/pain areas are there", doc.querySelectorAll("[data-rpe-area]").length === 9);
  check("before answering, the level box waits and the start button is off",
    level().includes("Answer the three questions") && !startOn());
  check("the level box has its 'i' explainer from the start", !!doc.querySelector(".cga-level [data-info-tip='band']"));
  check("the button reads Start today's plan", doc.querySelector("[data-rpe-deploy]")?.textContent.trim() === "Start today's plan");
  check("the separate optional work form is gone — its questions live in the check-in (task 35)", !doc.querySelector("#occupational-checkin") && !doc.querySelector("[data-occ-save]"));
  check("usual work is asked once, in plain words, inside the check-in",
    doc.querySelectorAll("[data-cga-job]").length === 3 && doc.querySelector(".cga-job")?.textContent.includes("Asked once"));

  clickEl(dom, doc.querySelector("[data-rpe-checkin='workday'][data-value='1']"));
  clickEl(dom, doc.querySelector("[data-rpe-checkin='energy'][data-value='10']"));
  clickEl(dom, doc.querySelector("[data-rpe-checkin='soreness'][data-value='1']"));
  await until(() => level().startsWith("Today's level: HIGH"));
  check("answering shows today's level live (HIGH, the full plan)", level().includes("Today's level: HIGH") && level().includes("The full plan") && startOn(), level());
  check("the level box shows the readiness score from the same answers (Rubric v2)",
    /Readiness score 100\/100 · Tier 1/.test(level()) && level().includes("tell us your usual work"), level());
  clickEl(dom, doc.querySelector("[data-cga-job='3']"));
  await until(() => !!doc.querySelector(".cga-job-line"));
  check("picking usual work saves it and folds it to one line with Change",
    doc.querySelector(".cga-job-line")?.textContent.includes("Heavy physical work") && !!doc.querySelector("[data-cga-job-change]") && !level().includes("tell us your usual work"), level());

  clickEl(dom, doc.querySelector("[data-cga-sleep='7.5']"));
  await until(() => pressed("[data-cga-sleep='7.5']"));
  check("a sleep choice can be picked", pressed("[data-cga-sleep='7.5']"));
  clickEl(dom, doc.querySelector("[data-cga-sleep='7.5']"));
  await until(() => !pressed("[data-cga-sleep='7.5']"));
  check("tapping the same sleep choice clears it", !pressed("[data-cga-sleep='7.5']"));
  clickEl(dom, doc.querySelector("[data-cga-sleep='7.5']"));
  await until(() => pressed("[data-cga-sleep='7.5']"));

  clickEl(dom, doc.querySelector("[data-cga-ill='above']"));
  await until(() => level().includes("LOW"));
  check("a head cold drops the level to LOW and says why",
    level().includes("Today's level: LOW") && level().includes("head-cold symptoms") && startOn(), level());
  check("a head cold still shows the readiness score line", /Readiness score \d+\/100 · Tier [1-4]/.test(level()), level());

  clickEl(dom, doc.querySelector("[data-cga-ill='below']"));
  await until(() => level().startsWith("Rest today"));
  check("fever, chest, stomach or body aches means rest — start stays off",
    level().startsWith("Rest today") && level().includes("check with your doctor") && !startOn(), level().slice(0, 60));
  clickEl(dom, doc.querySelector("[data-rpe-deploy]"));
  await sleep(300);
  check("the disabled start button cannot deploy a sick day", !!doc.querySelector(".cga-checkin"));

  clickEl(dom, doc.querySelector("[data-rpe-area='hamstrings']"));
  await until(() => !!doc.querySelector("[data-rpe-kind='pain'][data-area='hamstrings']"));
  check("tapping an area marks it sore and offers Sore / Pain",
    pressed("[data-rpe-kind='sore'][data-area='hamstrings']") && !!doc.querySelector("[data-rpe-kind='pain'][data-area='hamstrings']"));

  clickEl(dom, doc.querySelector("[data-cga-ill='above']"));
  await until(startOn);
  clickEl(dom, doc.querySelector("[data-rpe-deploy]"));
  await until(() => !doc.querySelector(".cga-checkin"), 8000);
  check("Start today's plan deploys the day", !doc.querySelector(".cga-checkin"));
  let saved = null;
  for (let attempt = 0; attempt < 40 && !saved; attempt++) {
    const sessions = (await getJournal(origin, rpe.cookie)).sessions ?? {};
    saved = Object.values(sessions).find(record => record.checkin?.illness === "above") ?? null;
    if (!saved) await sleep(200);
  }
  check("the server saved the head cold, sleep and sore area with the day",
    saved && saved.checkin.illness === "above" && saved.checkin.sleepHours === 7.5 &&
    saved.checkin.fatigue?.some(f => f.area === "hamstrings" && f.kind === "sore"), JSON.stringify(saved?.checkin));
  check("the saved level is LOW (score kept as computed)",
    saved && saved.band === "low" && saved.computedBand === "low" && Number.isFinite(saved.computedScore), `${saved?.band}/${saved?.computedBand}/${saved?.computedScore}`);
  dom.window.close();

  // ---------- 3. The server only accepts a head cold ----------
  const patch = illness => httpFixture(origin).journal(rpe.cookie, {
    method: "PATCH", headers: { "Content-Type": "application/json", Origin: origin, Cookie: rpe.cookie },
    body: JSON.stringify({ sessions: { "5-1": { checkin: { workdayRpe: 3, energy: 6, soreness: 3, fatigue: [], illness } } } })
  });
  const ok = await patch("above");
  check("the server accepts illness: above", ok.ok, String(ok.status));
  const bad = await patch("below");
  check("the server refuses illness: below (a sick day is never stored as deployed)", !bad.ok, String(bad.status));
  const junk = await patch("flu");
  check("the server refuses any other illness value", !junk.ok, String(junk.status));
} finally {
  server.close();
}
const failed = results.filter(result => !result.pass).length;
console.log(failed ? `${failed} readiness check-in checks FAILED` : `All ${results.length} readiness check-in checks passed`);
process.exit(failed ? 1 : 0);

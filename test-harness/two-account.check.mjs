import {httpFixture} from "./member-context-fixture.mjs";
import { openDetailedPreflight } from "./preflight-test-helpers.mjs";
// Two-account checks for the multi-account release (v23).
//
// Spins up the REAL built worker with its own in-memory D1 and BOTH test
// PINs (no auto-cookie — every request signs in explicitly), and proves:
//  (a) the gate: signed-out journal 401, wrong PIN 401, and each account's
//      cookie is the HMAC of its own account id — Jason's derivation is
//      unchanged from the single-account worker;
//  (b) the shell: Jason's page carries account jason / program triphasic /
//      program.js; Megan's carries megan / megan / program-megan.js;
//  (b2) the theme hook: Issue #299 puts TONE (megan) on the shared graphite
//      foundation with data-program="megan" data-theme="graphite-dark" and
//      Onyx theme-color #090D13; Jason's carries the FORGED hook and is
//      byte-identical to the pre-theme shell (reconstructed from the
//      repo tree's template with the worker's Jason fills, when that tree
//      is readable). RPE v3 adds the header brand to the same per-program
//      fill: Megan's shell keeps the original brand markup, Jason's
//      reads "FORGED TRAINING" since v30, the RPE shell's brand reads
//      "RPE TRAINING";
//  (c) isolation: each account's journal starts empty, round-trips its own
//      writes, and never shows the other account's data, in either
//      direction, after both have written;
//  (d) stamps + validator: saved documents carry program/programVersion
//      for both accounts, a non-string stamp is rejected, and an unknown
//      root field is still rejected;
//  (e) end to end in jsdom on a FRESH database: loading Megan's page and
//      Jason's page with the real front end stamps each fresh journal
//      from journal.js itself (megan/v5, triphasic/v32), Megan's page
//      renders her program (goblet squat opener, 24-workout hero), and
//      her localStorage journal is namespaced to her account.
//
// Run: node two-account.check.mjs   (exit code 0 = all checks passed)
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
const SECRET = "two-account-test-secret";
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
const patchJournal = (origin, cookie, body) => httpFixture(origin).journal(cookie, {
  method: "PATCH",
  headers: { Origin: origin, "Content-Type": "application/json", Cookie: cookie },
  body: JSON.stringify(body)
});

// ---------- Phase A: HTTP flows on one database ----------
{
  const { server, origin } = await startServer(8799);
  try {
    check("(a) signed-out journal is 401",
      (await fetch(origin + "/api/journal")).status === 401);
    check("(a) wrong PIN is 401", (await signin(origin, "not-a-pin")).status === 401);

    const jason = await signin(origin, JASON_PIN);
    check("(a) Jason signs in", jason.status === 303);
    check("(a) Jason's cookie is HMAC('jason') — derivation unchanged",
      jason.cookie === "triphasic_session=" + hmac("jason"), jason.cookie);
    const megan = await signin(origin, MEGAN_PIN);
    check("(a) Megan signs in", megan.status === 303);
    check("(a) Megan's cookie is HMAC('megan') and differs from Jason's",
      megan.cookie === "triphasic_session=" + hmac("megan") && megan.cookie !== jason.cookie);
    const rpe = await signin(origin, RPE_PIN);
    check("(a) the RPE account signs in with its own PIN", rpe.status === 303);
    check("(a) the RPE cookie is HMAC('rpe') — same derivation, third account",
      rpe.cookie === "triphasic_session=" + hmac("rpe") && rpe.cookie !== jason.cookie && rpe.cookie !== megan.cookie);
    check("(a) a tampered cookie is rejected",
      (await fetch(origin + "/api/journal", { headers: { Cookie: "triphasic_session=forged" } })).status === 401);

    const jasonShell = await (await fetch(origin + "/", { headers: { Cookie: jason.cookie } })).text();
    check("(b) Jason's shell: account + program + script",
      /name="journal-account" content="jason"/.test(jasonShell) &&
      /name="program-id" content="triphasic"/.test(jasonShell) &&
      /<script src="program\.js" defer>/.test(jasonShell) &&
      /<title>Forged Training Log<\/title>/.test(jasonShell));
    const meganShell = await (await fetch(origin + "/", { headers: { Cookie: megan.cookie } })).text();
    check("(b) Megan's shell: account + program + script",
      /name="journal-account" content="megan"/.test(meganShell) &&
      /name="program-id" content="megan"/.test(meganShell) &&
      /<script src="program-megan\.js" defer>/.test(meganShell) &&
      /<title>Megan's Training Log<\/title>/.test(meganShell));
    const rpeShell = await (await fetch(origin + "/", { headers: { Cookie: rpe.cookie } })).text();
    // Issue #299: RPE is one of the ten dark programs now stamped with
    // data-program="rpe" data-theme="graphite-dark" and Onyx theme-color.
    check("(b) RPE shell: account + program + script, graphite-dark theme hook",
      /name="journal-account" content="rpe"/.test(rpeShell) &&
      /name="program-id" content="rpe"/.test(rpeShell) &&
      /<script src="program-rpe\.js" defer>/.test(rpeShell) &&
      /<title>RPE Training Log<\/title>/.test(rpeShell) &&
      /<html lang="en" data-program="rpe" data-theme="graphite-dark">/.test(rpeShell) &&
      /name="theme-color" content="#090D13"/.test(rpeShell));

    check("(b) Only the RPE workout uses the Relatable Training heading",
      rpeShell.includes('<p class="eyebrow">RELATABLE TRAINING</p><h1>Strength That Adapts</h1>') &&
      !rpeShell.includes("<h1>Train by Feel</h1>") &&
      !jasonShell.includes("<h1>Strength That Adapts</h1>") &&
      !meganShell.includes("<h1>Strength That Adapts</h1>"));

    check("(b2) Megan's shell carries the TONE graphite-dark theme hook + Onyx theme-color",
      /<html lang="en" data-program="megan" data-theme="graphite-dark">/.test(meganShell) &&
      /name="theme-color" content="#090D13"/.test(meganShell));
    // Issue #298: FORGED (Jason's shell) now carries the graphite pilot hook
    // data-program="triphasic" and the Onyx theme-color #090D13. The other
    // programs keep the old navy hook-free shell until their own stage.
    check("(b2) Jason's shell carries the FORGED graphite theme hook + Onyx theme-color",
      /<html lang="en" data-program="triphasic">/.test(jasonShell) &&
      /name="theme-color" content="#090D13"/.test(jasonShell));
    check("(b2) header brand: Jason's shell reads FORGED TRAINING (v30), Megan's keeps the original brand markup",
      jasonShell.includes('FORGED<span class="brand-light"> TRAINING</span>') &&
      !jasonShell.includes('TRIPHASIC<span class="brand-light">') &&
      meganShell.includes('TRIPHASIC<span class="brand-light"> / TRAINING LOG</span>'));
    check("(b2) header brand: the RPE shell reads RPE TRAINING, never the Triphasic brand",
      rpeShell.includes('RPE<span class="brand-light"> TRAINING</span>') &&
      !rpeShell.includes('TRIPHASIC<span class="brand-light">'));
    // Jason's shell, rebuilt as expected: rebuild the expected shell
    // from the repo tree's template with the worker's Jason fills. (The
    // mirror tracks the shipped repo, so its template now carries the
    // __THEME_COLOR__ / __HTML_ATTRS__ placeholders too; since Issue #298
    // Jason's fills are the FORGED Performance Graphite pilot values —
    // data-program="triphasic" and the Onyx theme color #090D13 — and the
    // invariant still holds byte for byte. RPE v3
    // adds the brand placeholders to the same chain, and v30 renames his
    // program inside the same fills — title, brand, brand label and hero
    // blurb — so the invariant covers the header too: his shell is byte
    // for byte what his current fills produce.)
    let v23Shell = null;
    try {
      const template = await readFile(new URL("../repo/production-source/web/index.html", import.meta.url), "utf8");
      v23Shell = template
        .replace("__HTML_ATTRS__", ' data-program="triphasic"')
        .replace("__BRAND_LABEL__", "Forged Training workouts")
        .replace("__BRAND__", 'FORGED<span class="brand-light"> TRAINING</span>')
        .replace("__THEME_COLOR__", "#090D13")
        .replace("__JOURNAL_ACCOUNT__", "jason")
        .replace("__PROGRAM_ID__", "triphasic")
        .replace("__PROGRAM_SCRIPT__", "program.js")
        .replace("__APP_TITLE__", "Forged Training Log")
        .replace("__APP_DESCRIPTION__", "Log and progress your 17-week strength and power program.")
        .replace("__HERO_EYEBROW__", "17-WEEK TRAINING PLAN")
        .replace("__HERO_HEADING__", "Strength &amp; Power")
        .replace("__HERO_BLURB__", "Eccentric, isometric and concentric phases, an unload, then hypertrophy, strength and power.");
    } catch { /* repo tree not beside this harness — skip the byte check */ }
    if (v23Shell !== null) {
      check("(b2) Jason's shell is byte-identical to the reconstruction from his fills",
        jasonShell === v23Shell,
        jasonShell === v23Shell ? "" : `served ${jasonShell.length} bytes vs reconstruction ${v23Shell.length}`);
    } else {
      console.log("SKIP  (b2) byte-identity vs v23 — repo template not readable from here");
    }

    check("(c) Jason's journal starts empty",
      JSON.stringify(await getJournal(origin, jason.cookie)) === JSON.stringify({ sessions: {}, conditioning: {} }));
    check("(c) Megan's journal starts empty",
      JSON.stringify(await getJournal(origin, megan.cookie)) === JSON.stringify({ sessions: {}, conditioning: {} }));
    check("(c) the RPE journal starts empty",
      JSON.stringify(await getJournal(origin, rpe.cookie)) === JSON.stringify({ sessions: {}, conditioning: {} }));

    const jPatch = await patchJournal(origin, jason.cookie, {
      program: "triphasic", programVersion: "v26",
      sessions: { "0-0": { sets: { squat: { 0: { load: "215", value: "3", rpe: "7", done: true } } } } }
    });
    check("(d) Jason's stamped write is accepted", jPatch.status === 200);
    const mPatch = await patchJournal(origin, megan.cookie, {
      program: "megan", programVersion: "v2",
      sessions: { "0-0": { sets: { "goblet-squat": { 0: { load: "20", value: "8", rpe: "6", done: true } } } } }
    });
    check("(d) Megan's stamped write is accepted", mPatch.status === 200);

    const jDoc = await getJournal(origin, jason.cookie);
    check("(c)+(d) Jason's journal: his sets, his stamps, none of Megan's",
      jDoc.program === "triphasic" && jDoc.programVersion === "v26" &&
      !!jDoc.sessions["0-0"].sets.squat && !JSON.stringify(jDoc).includes("goblet-squat"));
    const mDoc = await getJournal(origin, megan.cookie);
    check("(c)+(d) Megan's journal: her sets, her stamps, none of Jason's",
      mDoc.program === "megan" && mDoc.programVersion === "v2" &&
      !!mDoc.sessions["0-0"].sets["goblet-squat"] && !JSON.stringify(mDoc).includes('"squat"'));

    const rPatch = await patchJournal(origin, rpe.cookie, {
      program: "rpe", programVersion: "v1",
      sessions: { "0-0": { sets: { "rpe-squat": { 0: { load: "185", value: "5", rpe: "8", done: true } } },
        readiness: 9, band: "high", anchor: "squat", block: 1, blockWeek: 1 } }
    });
    check("(d) the RPE stamped write (readiness/band/anchor/block) is accepted", rPatch.status === 200);
    const rDoc = await getJournal(origin, rpe.cookie);
    check("(c)+(d) the RPE journal: its sets and stamps, none of Jason's or Megan's",
      rDoc.program === "rpe" && rDoc.programVersion === "v1" &&
      rDoc.sessions["0-0"].readiness === 9 && rDoc.sessions["0-0"].band === "high" &&
      rDoc.sessions["0-0"].anchor === "squat" && !!rDoc.sessions["0-0"].sets["rpe-squat"] &&
      !JSON.stringify(rDoc).includes("goblet-squat"));
    check("(d) a downgrade chain is accepted for the RPE account",
      (await patchJournal(origin, rpe.cookie, { sessions: { "0-0": { downgrade: "high>mid>low", band: "low" } } })).status === 200);
    check("(d) a conditioning modality stamp is accepted for the RPE account",
      (await patchJournal(origin, rpe.cookie, { sessions: { "0-3": { sets: {}, readiness: 5, band: "mid", anchor: "conditioning", modality: "bike" } } })).status === 200);
    check("(d) an invalid modality value is rejected",
      (await patchJournal(origin, rpe.cookie, { sessions: { "0-3": { modality: "elliptical" } } })).status === 400);
    const rCond = await getJournal(origin, rpe.cookie);
    check("(d) the modality stamp round-trips on the RPE journal",
      rCond.sessions?.["0-3"]?.modality === "bike" && rCond.sessions?.["0-3"]?.anchor === "conditioning");
    check("(d) an invalid band value is rejected",
      (await patchJournal(origin, rpe.cookie, { sessions: { "0-0": { band: "extreme" } } })).status === 400);
    check("(d) a session avgRpe stamp is accepted (any program's finish writes it)",
      (await patchJournal(origin, rpe.cookie, { sessions: { "0-0": { avgRpe: 7.5 } } })).status === 200);
    check("(d) an out-of-range avgRpe is rejected",
      (await patchJournal(origin, rpe.cookie, { sessions: { "0-0": { avgRpe: 11 } } })).status === 400);
    check("(d) a non-numeric avgRpe is rejected",
      (await patchJournal(origin, rpe.cookie, { sessions: { "0-0": { avgRpe: "high" } } })).status === 400);
    // v5: the Adaptive Readiness stamps join the closed field set.
    check("(d) the v5 check-in stamps are accepted for the RPE account",
      (await patchJournal(origin, rpe.cookie, { sessions: { "0-0": {
        checkin: { workdayRpe: 3, energy: 8, soreness: 4, sleepHours: 7.5,
          fatigue: [{ area: "lowback", kind: "sore" }, { area: "grip", kind: "pain" }] },
        computedScore: 24, computedBand: "high",
        adaptations: [{ slot: "hinge", step: 1, kind: "sore", reason: "Low back" }],
        whyLine: "Workday 3 · Energy 8 · Soreness 4 → HIGH — hinge slot eased for low back"
      } } })).status === 200);
    const rV5 = await getJournal(origin, rpe.cookie);
    check("(d) the v5 stamps round-trip on the RPE journal",
      rV5.sessions?.["0-0"]?.checkin?.workdayRpe === 3 &&
      rV5.sessions?.["0-0"]?.checkin?.fatigue?.length === 2 &&
      rV5.sessions?.["0-0"]?.computedScore === 24 &&
      rV5.sessions?.["0-0"]?.computedBand === "high" &&
      rV5.sessions?.["0-0"]?.adaptations?.[0]?.slot === "hinge" &&
      typeof rV5.sessions?.["0-0"]?.whyLine === "string");
    check("(d) a check-in without sleep hours is accepted",
      (await patchJournal(origin, rpe.cookie, { sessions: { "0-1": {
        checkin: { workdayRpe: 5, energy: 5, soreness: 5, fatigue: [] } } } })).status === 200);
    check("(d) an unknown fatigue area is rejected",
      (await patchJournal(origin, rpe.cookie, { sessions: { "0-2": {
        checkin: { workdayRpe: 5, energy: 5, soreness: 5, fatigue: [{ area: "neck", kind: "sore" }] } } } })).status === 400);
    check("(d) an unknown fatigue kind is rejected",
      (await patchJournal(origin, rpe.cookie, { sessions: { "0-2": {
        checkin: { workdayRpe: 5, energy: 5, soreness: 5, fatigue: [{ area: "chest", kind: "tight" }] } } } })).status === 400);
    check("(d) an out-of-range computed score is rejected",
      (await patchJournal(origin, rpe.cookie, { sessions: { "0-2": { computedScore: 31 } } })).status === 400);
    check("(d) an unknown adaptation slot is rejected",
      (await patchJournal(origin, rpe.cookie, { sessions: { "0-2": {
        adaptations: [{ slot: "neck", step: 1, kind: "sore", reason: "x" }] } } })).status === 400);
    check("(d) a non-string why-line is rejected",
      (await patchJournal(origin, rpe.cookie, { sessions: { "0-2": { whyLine: 42 } } })).status === 400);
    check("(d) an unknown computed band is rejected",
      (await patchJournal(origin, rpe.cookie, { sessions: { "0-2": { computedBand: "ultra" } } })).status === 400);
    check("(d) an out-of-range readiness is rejected",
      (await patchJournal(origin, rpe.cookie, { sessions: { "0-0": { readiness: 11 } } })).status === 400);
    check("(d) an invalid session field is still rejected for the RPE account",
      (await patchJournal(origin, rpe.cookie, { sessions: { "0-0": { bogus: 1 } } })).status === 400);

    check("(d) an unknown root field is still rejected",
      (await patchJournal(origin, megan.cookie, { unexpected: true })).status === 400);
    check("(d) a non-string stamp is rejected",
      (await patchJournal(origin, jason.cookie, { program: 42 })).status === 400);
    check("(d) an invalid session field is still rejected",
      (await patchJournal(origin, megan.cookie, { sessions: { "0-0": { bogus: 1 } } })).status === 400);
  } finally {
    server.close();
  }
}

// ---------- Phase B: the real front end, on a fresh database ----------
async function loadApp(origin, cookie) {
  const nodeFetch = globalThis.fetch;
  const nodeClone = globalThis.structuredClone;
  const html = await (await nodeFetch(origin + "/", { headers: { Cookie: cookie } })).text();
  const dom = new JSDOM(html, {
    url: origin + "/",
    resources: "usable",
    runScripts: "dangerously",
    pretendToBeVisual: true,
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
  const ready = await until(() => dom.window.document.querySelector(".set-card"), 8000);
  if (!ready) throw new Error("app did not render set cards");
  const synced = await until(() =>
    dom.window.document.querySelector("#journal-status")?.textContent === "Log synced", 8000);
  if (!synced) throw new Error("app did not sync");
  return dom;
}
{
  const { server, origin } = await startServer(8800);
  try {
    const megan = await signin(origin, MEGAN_PIN);
    const mDom = await loadApp(origin, megan.cookie);
    const mDoc = mDom.window.document;
    check("(e) Megan's page renders her program",
      mDoc.querySelector(".exercise h3")?.textContent.includes("Goblet squat"),
      mDoc.querySelector(".exercise h3")?.textContent);
    check("(e) Megan's workout carries the Avg RPE finish row, em dash before any set",
      !!mDoc.querySelector(".finish-row [data-avg-rpe-toggle]") &&
      (mDoc.querySelector("[data-avg-rpe-toggle]")?.textContent ?? "").includes("—"));
    check("(e) Megan's hero counts her 24 workouts",
      mDom.window.document.querySelector("#hero-count").innerHTML.includes("/ 24"));
    check("(e) Megan's localStorage journal is namespaced to her account",
      mDom.window.localStorage.getItem("triphasic-training-journal-v2:megan") !== null &&
      mDom.window.localStorage.getItem("triphasic-training-journal-v2:jason") === null);
    const mServer = await getJournal(origin, megan.cookie);
    check("(e) the real front end stamped Megan's fresh journal megan/v12",
      mServer.program === "megan" && mServer.programVersion === "v12" &&
      (!mServer.sessions || JSON.stringify(mServer.sessions) === "{}"),
      JSON.stringify({ program: mServer.program, programVersion: mServer.programVersion }));
    mDom.window.close();

    const jason = await signin(origin, JASON_PIN);
    const jDom = await loadApp(origin, jason.cookie);
    const jHeadings = [...jDom.window.document.querySelectorAll(".exercise h3")].map(h => h.textContent);
    check("(e) Jason's page still renders his program",
      jHeadings.some(h => h.includes("Back squat")), jHeadings.slice(0, 3).join(" | "));
    check("(e) Jason's workout carries the Avg RPE finish row, em dash before any set",
      !!jDom.window.document.querySelector(".finish-row [data-avg-rpe-toggle]") &&
      (jDom.window.document.querySelector("[data-avg-rpe-toggle]")?.textContent ?? "").includes("—"));
    const jServer = await getJournal(origin, jason.cookie);
    check("(e) the real front end stamped Jason's fresh journal triphasic/v40",
      jServer.program === "triphasic" && jServer.programVersion === "v40");
    jDom.window.close();
  } finally {
    server.close();
  }
}

// ---------- Phase C: the RPE front end — picker first, then the tier --------
async function loadRpeApp(origin, cookie) {
  const nodeFetch = globalThis.fetch;
  const nodeClone = globalThis.structuredClone;
  const html = await (await nodeFetch(origin + "/", { headers: { Cookie: cookie } })).text();
  const dom = new JSDOM(html, {
    url: origin + "/",
    resources: "usable",
    runScripts: "dangerously",
    pretendToBeVisual: true,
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
  const picker = await until(() => openDetailedPreflight(dom.window.document), 8000);
  if (!picker) throw new Error("rpe app did not render the pre-workout check-in");
  return dom;
}
{
  const { server, origin } = await startServer(8801);
  try {
    const rpe = await signin(origin, RPE_PIN);
    const dom = await loadRpeApp(origin, rpe.cookie);
    const doc = dom.window.document;
    // Drive the v5 pre-workout check-in: three score taps, then Deploy.
    const deployCheckin = (workday, energy, soreness) => {
      doc.querySelector(`[data-rpe-checkin='workday'][data-value='${workday}']`).click();
      doc.querySelector(`[data-rpe-checkin='energy'][data-value='${energy}']`).click();
      doc.querySelector(`[data-rpe-checkin='soreness'][data-value='${soreness}']`).click();
      doc.querySelector("[data-rpe-deploy]").click();
    };
    check("(f) the RPE page opens on the pre-workout check-in (no set cards yet)",
      !!doc.querySelector("[data-rpe-checkin='energy']") && !doc.querySelector(".set-card"));
    check("(f) the check-in names the squat day for the first session",
      doc.querySelector(".rpe-picker")?.textContent.includes("Today: Squat"),
      doc.querySelector(".rpe-picker")?.textContent.slice(0, 80));
    check("(f) the RPE hero counts the cycle's 24 workouts (8 weeks x 3)",
      doc.querySelector("#hero-count").innerHTML.includes("/ 24"),
      doc.querySelector("#hero-count").innerHTML);
    deployCheckin(1, 10, 1);
    const deployed = await until(() => doc.querySelector(".set-card"), 8000);
    check("(f) a full-tank check-in deploys the HIGH tier (set cards render)", deployed);
    const headings = [...doc.querySelectorAll(".exercise h3")].map(h => h.textContent);
    check("(f) the HIGH squat day leads with the back squat",
      headings.some(h => h.includes("Back squat")), headings.slice(0, 3).join(" | "));
    check("(f) the band banner shows the deployed tier",
      doc.querySelector(".rpe-band-banner")?.textContent.includes("HIGH band"),
      doc.querySelector(".rpe-band-banner")?.textContent.slice(0, 60));
    check("(f) the banner carries the check-in's why-line",
      doc.querySelector(".rpe-band-banner")?.textContent.includes("Workday 1 · Energy 10 · Soreness 1 → HIGH"),
      doc.querySelector(".rpe-band-banner")?.textContent.slice(0, 120));
    let serverDoc = await getJournal(origin, rpe.cookie);
    for (let attempt = 0; attempt < 40 && serverDoc.sessions?.["0-0"]?.band !== "high"; attempt++) {
      await sleep(200);
      serverDoc = await getJournal(origin, rpe.cookie);
    }
    check("(f) the pick syncs to the server journal", serverDoc.sessions?.["0-0"]?.band === "high");
    const stamp = serverDoc.sessions?.["0-0"] ?? {};
    check("(f) the server journal carries the v9 session stamps (rpe/v9)",
      serverDoc.program === "rpe" && serverDoc.programVersion === "v14" &&
      stamp.checkin?.workdayRpe === 1 && stamp.checkin?.energy === 10 && stamp.checkin?.soreness === 1 &&
      stamp.computedScore === 30 && stamp.computedBand === "high" &&
      stamp.band === "high" && stamp.anchor === "squat" &&
      stamp.block === 1 && stamp.blockWeek === 1 &&
      typeof stamp.whyLine === "string" && stamp.whyLine.includes("→ HIGH") &&
      stamp.readiness === undefined,
      JSON.stringify(stamp));
    check("(f) the RPE localStorage journal is namespaced to its account",
      dom.window.localStorage.getItem("triphasic-training-journal-v2:rpe") !== null &&
      dom.window.localStorage.getItem("triphasic-training-journal-v2:jason") === null);

    // ---------- Phase C2: the v2 surfaces — setup panel, Alternatives swap,
    // Apple Health hand-off, conditioning modality toggle ----------
    const typeIn = (input, value) => {
      input.value = value;
      input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    };
    const clickEl = element =>
      element.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
    const rpeState = () =>
      JSON.parse(dom.window.localStorage.getItem("triphasic-training-journal-v2:rpe") || "{}").state;

    check("(g) the setup panel offers the Resistance bands tick",
      !!doc.querySelector("[data-rpe-gear='bands']"));
    check("(g) the setup panel offers the Pull-up bar tick (v3)",
      !!doc.querySelector("[data-rpe-gear='pullUp']"));
    const healthBox = doc.querySelector("[data-rpe-health]");
    check("(g) the setup panel carries the Apple Health checkbox with its exact label",
      !!healthBox && healthBox.closest("label").textContent.includes("Upload finished workouts to Apple Health"));
    healthBox.checked = true;
    healthBox.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    const setupShown = await until(() => doc.querySelector(".rpe-health-setup"), 4000);
    check("(g) ticking Apple Health on opens the one-time Shortcut setup (named exactly Log RPE Workout)",
      !!setupShown && doc.querySelector(".rpe-health-setup").textContent.includes("Log RPE Workout"));

    const rowFor = (key, set) => doc.querySelector(`[data-row-log-key="${key}"][data-row-set="${set}"]`);
    const fillSet = (key, set, load, value, rpe) => {
      const row = rowFor(key, set);
      typeIn(row.querySelector("input[data-field='load']"), String(load));
      typeIn(row.querySelector("input[data-field='value']"), String(value));
      typeIn(row.querySelector("input[data-field='rpe']"), String(rpe));
      clickEl(row.querySelector("[data-next-set]"));
    };
    check("(g) the back squat row carries a collapsed Alternatives fold",
      !!doc.querySelector("[data-swap-fold='rpe-squat']") &&
      !doc.querySelector("[data-inline-swap='rpe-squat:goblet-squat']"));
    fillSet("rpe-squat", 0, 185, 5, 8);
    const set1In = await until(() =>
      Object.values(rpeState()?.sessions?.["0-0"]?.sets?.["rpe-squat"] ?? {}).some(Boolean), 4000);
    check("(g) set 1 logs under the barbell squat before any swap", set1In);
    clickEl(doc.querySelector("[data-swap-fold='rpe-squat']"));
    const optionsShown = await until(() => doc.querySelector("[data-inline-swap='rpe-squat:goblet-squat']"), 4000);
    check("(g) opening the fold lists the goblet squat and the bodyweight fallback",
      !!optionsShown && !!doc.querySelector("[data-inline-swap='rpe-squat:bodyweight-box-squat']"));
    clickEl(doc.querySelector("[data-inline-swap='rpe-squat:goblet-squat']"));
    const swapped = await until(() => rowFor("rpe-squat:goblet-squat", 1), 4000);
    check("(g) picking the alternative swaps the remaining sets in place", !!swapped);
    fillSet("rpe-squat:goblet-squat", 1, 80, 8, 7);
    const set2In = await until(() =>
      Object.values(rpeState()?.sessions?.["0-0"]?.sets?.["rpe-squat:goblet-squat"] ?? {}).some(Boolean), 4000);
    check("(g) the swapped set journals under the variation's own key", set2In);

    typeIn(doc.querySelector("#duration"), "57");
    clickEl(doc.querySelector("#finish"));
    let finalDoc = await getJournal(origin, rpe.cookie);
    for (let attempt = 0; attempt < 40 && !finalDoc.sessions?.["0-0"]?.finished; attempt++) {
      await sleep(200);
      finalDoc = await getJournal(origin, rpe.cookie);
    }
    const finalRecord = finalDoc.sessions?.["0-0"] ?? {};
    check("(g) the finished session keeps both history lines and the swap stamp",
      !!finalRecord.finished &&
      Object.values(finalRecord.sets?.["rpe-squat"] ?? {}).some(Boolean) &&
      Object.values(finalRecord.sets?.["rpe-squat:goblet-squat"] ?? {}).some(Boolean) &&
      finalRecord.swaps?.["rpe-squat"] === "rpe-squat:goblet-squat",
      JSON.stringify(finalRecord.swaps ?? {}));
    const sendShown = await until(() => doc.querySelector("[data-rpe-health-send]"), 4000);
    check("(g) the finished session shows the Send to Apple Health button (opt-in on)", !!sendShown);

    clickEl(doc.querySelector("[data-day='3']"));
    const toggleShown = await until(() => doc.querySelector("[data-rpe-modality='bike']"), 4000);
    check("(g) the conditioning view carries the Treadmill / Bike / Rower toggle", !!toggleShown);
    clickEl(doc.querySelector("[data-rpe-modality='bike']"));
    const checkinAgain = await until(() => openDetailedPreflight(doc), 4000);
    if (checkinAgain) deployCheckin(1, 10, 1);
    const bikeShown = await until(() =>
      doc.querySelector("[data-row-log-key='rpe-cond-bike-sprints']") ||
      doc.body.textContent.includes("Bike sprints"), 4000);
    check("(g) switching to Bike deploys the correlated bike workout", !!bikeShown);
    let condDoc = await getJournal(origin, rpe.cookie);
    for (let attempt = 0; attempt < 40 && condDoc.sessions?.["0-3"]?.modality !== "bike"; attempt++) {
      await sleep(200);
      condDoc = await getJournal(origin, rpe.cookie);
    }
    check("(g) the chosen modality is what gets journaled for the conditioning session",
      condDoc.sessions?.["0-3"]?.modality === "bike" && condDoc.sessions?.["0-3"]?.band === "high",
      JSON.stringify(condDoc.sessions?.["0-3"] ?? {}));

    clickEl(doc.querySelector("[data-day='0']"));
    await until(() => doc.querySelector("[data-rpe-health]"), 4000);
    const healthBoxOff = doc.querySelector("[data-rpe-health]");
    healthBoxOff.checked = false;
    healthBoxOff.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    const sendGone = await until(() => !doc.querySelector("[data-rpe-health-send]"), 4000);
    check("(g) with the opt-in off, no Send button appears", sendGone);
    dom.window.close();
  } finally {
    server.close();
  }
}

// ---------- Phase D: session average RPE (v4) — all three programs ----------
// The Avg RPE box beside the duration field, its tap-to-expand breakdown,
// the avgRpe stamp the finish writes, the averages in the log (stamped,
// or computed for pre-stamp workouts), the overall average at the top of
// the Progress tab, and the RPE-only Apple Health auto-send on Finish.
// jsdom cannot navigate to a shortcuts:// URL; the attempt surfaces as a
// "Not implemented: navigation" jsdomError, which is what proves the
// hand-off fired (and, by its absence, that it did not).
async function loadAppV4(origin, cookie, navErrors, readySelector) {
  const nodeFetch = globalThis.fetch;
  const nodeClone = globalThis.structuredClone;
  const virtualConsole = new VirtualConsole();
  virtualConsole.on("jsdomError", error => {
    if (/navigation/.test(error.message)) navErrors.push(error.message);
  });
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
{
  const { server, origin } = await startServer(8802);
  try {
    const typeIn = (dom, input, value) => {
      input.value = value;
      input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    };
    const clickEl = (dom, element) =>
      element.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
    const fillSet = (dom, key, set, load, value, rpe) => {
      const row = dom.window.document.querySelector(`[data-row-log-key="${key}"][data-row-set="${set}"]`);
      if (load !== null) typeIn(dom, row.querySelector("input[data-field='load']"), String(load));
      typeIn(dom, row.querySelector("input[data-field='value']"), String(value));
      if (rpe !== null) typeIn(dom, row.querySelector("input[data-field='rpe']"), String(rpe));
      clickEl(dom, row.querySelector("[data-next-set]"));
    };
    const avgBoxText = dom => dom.window.document.querySelector("[data-avg-rpe-toggle]")?.textContent ?? "";
    const serverSession = async (cookie, key) => (await getJournal(origin, cookie)).sessions?.[key] ?? {};
    const poll = async fn => {
      for (let attempt = 0; attempt < 40; attempt++) { if (await fn()) return true; await sleep(200); }
      return fn();
    };

    // ---- Jason (triphasic/v32) ----
    const jasonNav = [];
    const jason = await signin(origin, JASON_PIN);
    // A workout finished before the avgRpe stamp existed: the log must
    // fall back to computing its average from the record's sets.
    await patchJournal(origin, jason.cookie, {
      sessions: { "1-0": { finished: "2026-11-24T15:00:00.000Z", duration: "45",
        sets: { squat: { 0: { load: "200", value: "3", rpe: "9", done: true },
                         1: { load: "200", value: "3", rpe: "9", done: true } } } } }
    });
    const jDom = await loadAppV4(origin, jason.cookie, jasonNav, ".set-card");
    const jDoc = jDom.window.document;
    check("(h) Jason: the finish row pairs the duration field with the Avg RPE box",
      !!jDoc.querySelector(".finish-row #duration") && !!jDoc.querySelector("[data-avg-rpe-toggle]"));
    check("(h) Jason: his per-session Apple Health checkbox still renders, ticked by default (v35 standing rule)",
      !!jDoc.querySelector("#send-apple-health") && jDoc.querySelector("#send-apple-health").checked);
    check("(h) Jason: the box shows an em dash before any RPE is logged",
      avgBoxText(jDom).includes("—"), avgBoxText(jDom).trim());
    fillSet(jDom, "squat", 0, 215, 3, 7);
    check("(h) Jason: one logged set puts its RPE in the box (7.0)",
      await until(() => avgBoxText(jDom).includes("7.0")));
    fillSet(jDom, "squat", 1, 215, 3, 8);
    check("(h) Jason: the running average spans sets ((7+8)/2 = 7.5)",
      await until(() => avgBoxText(jDom).includes("7.5")));
    clickEl(jDom, jDoc.querySelector("[data-avg-rpe-toggle]"));
    const jBreakdown = await until(() => jDoc.querySelector(".avg-rpe-breakdown"), 4000) ?
      jDoc.querySelector(".avg-rpe-breakdown") : null;
    check("(h) Jason: tapping the box opens the breakdown — per-exercise sets + footer",
      !!jBreakdown && jBreakdown.textContent.includes("Back squat — 7 · 8") &&
      jBreakdown.textContent.includes("2 sets · total 15 · average 7.5"),
      jBreakdown?.textContent.trim());
    clickEl(jDom, jDoc.querySelector("[data-avg-rpe-toggle]"));
    check("(h) Jason: tapping again folds the breakdown",
      await until(() => !jDoc.querySelector(".avg-rpe-breakdown"), 4000));
    typeIn(jDom, jDoc.querySelector("#duration"), "60");
    // v35: the box starts ticked now, so this section unticks it first —
    // the no-navigation assertion below then pins the opt-out: a
    // deliberately unticked box sends nothing.
    const jHealthBox = jDoc.querySelector("#send-apple-health");
    jHealthBox.checked = false;
    jHealthBox.dispatchEvent(new jDom.window.Event("change", { bubbles: true }));
    clickEl(jDom, jDoc.querySelector("#finish"));
    check("(h) Jason: the finish stamps avgRpe 7.5 on the server record, beside the duration",
      await poll(async () => {
        const record = await serverSession(jason.cookie, "0-0");
        return record.avgRpe === 7.5 && !!record.finished;
      }));
    check("(h) Jason: finishing with the box unticked fires NO health navigation (the v35 opt-out holds)",
      jasonNav.length === 0, jasonNav.join("; "));
    jDom.window.location.hash = "progress";
    const progressShown = await until(() => jDoc.querySelector(".workout-log"), 6000);
    const progressText = jDoc.querySelector(".summary")?.textContent ?? "";
    check("(h) Jason: the log shows each workout's average — stamped 7.5 and pre-stamp fallback 9.0",
      !!progressShown && progressText.includes("Avg RPE 7.5") && progressText.includes("Avg RPE 9.0"),
      progressText.slice(0, 160));
    check("(h) Jason: the overall box averages per set across workouts ((7+8+9+9)/4 = 8.3) with counts",
      progressText.includes("Overall avg RPE") && progressText.includes("8.3") &&
      progressText.includes("2 finished workouts · 4 RPE-logged sets"),
      progressText.slice(0, 160));
    jDom.window.close();

    // ---- Megan (megan/v4): the same feature under her theme ----
    const meganNav = [];
    const megan = await signin(origin, MEGAN_PIN);
    const mDom = await loadAppV4(origin, megan.cookie, meganNav, ".set-card");
    const mDoc = mDom.window.document;
    check("(h) Megan: her page keeps the theme hook (palette untouched)",
      mDom.window.document.documentElement.getAttribute("data-program") === "megan");
    check("(h) Megan: the finish row + Avg RPE box render on her workout, em dash first",
      !!mDoc.querySelector(".finish-row #duration") && avgBoxText(mDom).includes("—"));
    fillSet(mDom, "goblet-squat", 0, 20, 8, 6);
    check("(h) Megan: a logged set puts its RPE in the box (6.0)",
      await until(() => avgBoxText(mDom).includes("6.0")));
    typeIn(mDom, mDoc.querySelector("#duration"), "30");
    clickEl(mDom, mDoc.querySelector("#finish"));
    check("(h) Megan: the finish stamps avgRpe 6 on her server record",
      await poll(async () => (await serverSession(megan.cookie, "0-0")).avgRpe === 6));
    check("(h) Megan: no health navigation fires for her account either",
      meganNav.length === 0, meganNav.join("; "));
    mDom.window.close();

    // ---- RPE (v5 front end driving the v4 surfaces): swap-aware
    // breakdown, stamp, reopen, auto-send ----
    const rpeNav = [];
    const rpe = await signin(origin, RPE_PIN);
    const rDom = await loadAppV4(origin, rpe.cookie, rpeNav, "[data-rpe-checkin='energy']");
    const rDoc = rDom.window.document;
    const deployCheckinV4 = (workday, energy, soreness) => {
      clickEl(rDom, rDoc.querySelector(`[data-rpe-checkin='workday'][data-value='${workday}']`));
      clickEl(rDom, rDoc.querySelector(`[data-rpe-checkin='energy'][data-value='${energy}']`));
      clickEl(rDom, rDoc.querySelector(`[data-rpe-checkin='soreness'][data-value='${soreness}']`));
      clickEl(rDom, rDoc.querySelector("[data-rpe-deploy]"));
    };
    deployCheckinV4(1, 10, 1);
    await until(() => rDoc.querySelector(".set-card"), 8000);
    check("(h) RPE: the finish row + Avg RPE box render, em dash before any set",
      !!rDoc.querySelector(".finish-row #duration") && avgBoxText(rDom).includes("—"));
    fillSet(rDom, "rpe-squat", 0, 185, 5, 8);
    check("(h) RPE: one logged set in the box (8.0)",
      await until(() => avgBoxText(rDom).includes("8.0")));
    clickEl(rDom, rDoc.querySelector("[data-swap-fold='rpe-squat']"));
    await until(() => rDoc.querySelector("[data-inline-swap='rpe-squat:goblet-squat']"), 4000);
    clickEl(rDom, rDoc.querySelector("[data-inline-swap='rpe-squat:goblet-squat']"));
    await until(() => rDoc.querySelector("[data-row-log-key='rpe-squat:goblet-squat'][data-row-set='1']"), 4000);
    fillSet(rDom, "rpe-squat:goblet-squat", 1, 80, 8, 7);
    check("(h) RPE: the running average spans the swap ((8+7)/2 = 7.5)",
      await until(() => avgBoxText(rDom).includes("7.5")));
    clickEl(rDom, rDoc.querySelector("[data-avg-rpe-toggle]"));
    const rBreakdown = await until(() => rDoc.querySelector(".avg-rpe-breakdown"), 4000) ?
      rDoc.querySelector(".avg-rpe-breakdown") : null;
    check("(h) RPE: the breakdown lists the swap under its own name, in session order",
      !!rBreakdown && rBreakdown.textContent.includes("Back squat — 8") &&
      rBreakdown.textContent.includes("Goblet squat — 7") &&
      rBreakdown.textContent.indexOf("Back squat") < rBreakdown.textContent.indexOf("Goblet squat") &&
      rBreakdown.textContent.includes("2 sets · total 15 · average 7.5"),
      rBreakdown?.textContent.trim());
    typeIn(rDom, rDoc.querySelector("#duration"), "57");
    clickEl(rDom, rDoc.querySelector("#finish"));
    check("(h) RPE: finish with the opt-in OFF stamps avgRpe 7.5 and fires nothing",
      await poll(async () => (await serverSession(rpe.cookie, "0-0")).avgRpe === 7.5) &&
      rpeNav.length === 0, rpeNav.join("; "));
    // A second tap right after Finish is treated as a double tap and ignored.
    clickEl(rDom, rDoc.querySelector("#finish"));
    check("(h) a double tap on Finish never reopens the workout", rDoc.querySelector("#finish")?.textContent === "Reopen workout");
    await sleep(1300);
    clickEl(rDom, rDoc.querySelector("#finish"));
    check("(h) RPE: reopening clears the stamp (it is recomputed at the next finish)",
      await poll(async () => {
        const record = await serverSession(rpe.cookie, "0-0");
        return !record.finished && !("avgRpe" in record);
      }));
    const healthBox = rDoc.querySelector("[data-rpe-health]");
    healthBox.checked = true;
    healthBox.dispatchEvent(new rDom.window.Event("change", { bubbles: true }));
    await until(() => rDoc.querySelector(".rpe-health-setup"), 4000);
    clickEl(rDom, rDoc.querySelector("#finish"));
    check("(h) RPE: re-finish restamps avgRpe AND auto-fires the Shortcut hand-off",
      await poll(async () => (await serverSession(rpe.cookie, "0-0")).avgRpe === 7.5) &&
      await until(() => rpeNav.length > 0, 4000), rpeNav.join("; "));
    clickEl(rDom, rDoc.querySelector("[data-day='3']"));
    await until(() => openDetailedPreflight(rDoc), 4000);
    deployCheckinV4(5, 5, 5); // score 17 -> MID, the old readiness-5 tier
    await until(() => rDoc.querySelector(".set-card"), 8000);
    check("(h) RPE: the conditioning session's box shows an em dash (no set RPE)",
      avgBoxText(rDom).includes("—"), avgBoxText(rDom).trim());
    fillSet(rDom, "rpe-cond-walk", 0, null, 28, 4);
    typeIn(rDom, rDoc.querySelector("#duration"), "28");
    clickEl(rDom, rDoc.querySelector("#finish"));
    // RPE is required on every set (master mandate §4), so the conditioning
    // set's effort is recorded and stamps the session average like any set.
    check("(h) RPE: the finished conditioning record stamps the recorded set effort",
      await poll(async () => {
        const record = await serverSession(rpe.cookie, "0-3");
        return !!record.finished && record.avgRpe === 4;
      }));
    rDom.window.close();
  } finally {
    server.close();
  }
}

// ---------- Phase E: adaptive readiness (v5) — the RPE front end ----------
// The check-in deploys with fatigue easings visible in the session, the
// computed band survives a manual band change (immutability), the
// extreme-input cap shows in the why-line, and pain gentles the
// conditioning day end to end.
{
  const { server, origin } = await startServer(8803);
  try {
    const clickEl = (dom, element) =>
      element.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
    const serverSession = async (cookie, key) => (await getJournal(origin, cookie)).sessions?.[key] ?? {};
    const poll = async fn => {
      for (let attempt = 0; attempt < 40; attempt++) { if (await fn()) return true; await sleep(200); }
      return fn();
    };
    const navErrors = [];
    const rpe = await signin(origin, RPE_PIN);
    const dom = await loadAppV4(origin, rpe.cookie, navErrors, "[data-rpe-checkin='energy']");
    const doc = dom.window.document;
    const tap = (selector) => clickEl(dom, doc.querySelector(selector));
    const deploy = (workday, energy, soreness, fatigue = []) => {
      tap(`[data-rpe-checkin='workday'][data-value='${workday}']`);
      tap(`[data-rpe-checkin='energy'][data-value='${energy}']`);
      tap(`[data-rpe-checkin='soreness'][data-value='${soreness}']`);
      for (const [area, kind] of fatigue) {
        tap(`[data-rpe-area='${area}']`);
        if (kind === "pain") tap(`[data-rpe-kind='pain'][data-area='${area}']`);
      }
      tap("[data-rpe-deploy]");
    };
    const typeIn = (input, value) => {
      input.value = value;
      input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    };
    const fillSet = (key, set, load, value, rpe) => {
      const row = doc.querySelector(`[data-row-log-key="${key}"][data-row-set="${set}"]`);
      typeIn(row.querySelector("input[data-field='load']"), String(load));
      typeIn(row.querySelector("input[data-field='value']"), String(value));
      typeIn(row.querySelector("input[data-field='rpe']"), String(rpe));
      clickEl(dom, row.querySelector("[data-next-set]"));
    };
    const blockText = key => [...doc.querySelectorAll(".exercise")].find(block =>
      block.querySelector(`[data-row-log-key="${key}"]`))?.textContent ?? "";

    // (i) HIGH deploy with a sore low back: the hinge slot eases (its
    // next-set advice judges against cap 7), the squat does not (cap 8).
    deploy(3, 8, 3, [["lowback", "sore"]]);
    await until(() => doc.querySelector(".set-card"), 8000);
    check("(i) v5: the why-line names the hinge easing",
      doc.querySelector(".rpe-band-banner")?.textContent.includes("hinge slot eased for low back"),
      doc.querySelector(".rpe-band-banner")?.textContent.slice(0, 160));
    fillSet("rpe-db-rdl", 0, 100, 10, 8);
    fillSet("rpe-squat", 0, 185, 5, 8);
    check("(i) v5: the hinge exercise works to the eased cap 7, the squat to cap 8",
      await until(() => blockText("rpe-db-rdl").includes("RPE 8 over the 7 cap"), 4000) &&
      blockText("rpe-squat").includes("right at the RPE 8 cap"),
      blockText("rpe-db-rdl").slice(0, 200));
    check("(i) v5: the server record carries the hinge adaptation",
      await poll(async () => {
        const record = await serverSession(rpe.cookie, "0-0");
        return record.adaptations?.some(a => a.slot === "hinge" && a.step === 1 && a.kind === "sore") &&
          record.computedBand === "high" && record.computedScore === 24;
      }));

    // (ii) The extreme-input cap: energy 1 on a fresh day scores 21,
    // which would be HIGH — the cap deploys MID and the why-line says why.
    tap("[data-day='1']");
    await until(() => openDetailedPreflight(doc), 4000);
    deploy(1, 1, 1);
    await until(() => doc.querySelector(".set-card"), 8000);
    check("(ii) v5: energy 1 deploys MID despite a HIGH score, and the why-line names the cap",
      doc.querySelector(".rpe-band-banner")?.textContent.includes("MID band") &&
      doc.querySelector(".rpe-band-banner")?.textContent.includes("capped at MID — energy 1"),
      doc.querySelector(".rpe-band-banner")?.textContent.slice(0, 160));
    check("(ii) v5: the server record stamps computedScore 21 and computedBand mid",
      await poll(async () => {
        const record = await serverSession(rpe.cookie, "0-1");
        return record.computedScore === 21 && record.computedBand === "mid" && record.band === "mid";
      }));
    tap("[data-rpe-band='low']");
    check("(ii) v5: a pre-set band change re-deploys the new band but never rewrites computedBand",
      await poll(async () => {
        const record = await serverSession(rpe.cookie, "0-1");
        return record.band === "low" && record.computedBand === "mid" && record.computedScore === 21;
      }));

    // (iii) Pain on the conditioning day deploys the gentlest tier.
    tap("[data-day='3']");
    await until(() => openDetailedPreflight(doc), 4000);
    deploy(1, 10, 1, [["grip", "pain"]]);
    await until(() => doc.querySelector("[data-row-log-key='rpe-cond-walk']"), 8000);
    check("(iii) v5: a pain flag deploys the gentlest conditioning tier with the stop note",
      !!doc.querySelector("[data-row-log-key='rpe-cond-walk']") &&
      doc.querySelector(".rpe-band-banner")?.textContent.includes("Stop and reassess"),
      doc.querySelector(".rpe-band-banner")?.textContent.slice(0, 200));
    dom.window.close();
  } finally {
    server.close();
  }
}

const failed = results.filter(r => !r.pass);
console.log(failed.length ? `\n${failed.length} two-account checks FAILED` :
  "\nPASS  three accounts: per-account PIN sign-in with Jason's cookie derivation unchanged, per-program shells, fully isolated journals, program stamps saved and validated, the real front end stamping fresh journals for Jason and Megan, the RPE front end deploying a tier from the v5 pre-workout check-in with its stamps synced (check-in, computed score, computed band, why-line), the v2 surfaces (bands + health setup ticks, a mid-session Alternatives swap journaling both history lines, the health hand-off button gated on the opt-in, and the Bike modality toggle journaling its stamp), the v3 surfaces (the RPE-only header brand and the Pull-up bar setup tick), the v4 session average RPE on all three programs (the finish-row box beside the duration, the tap-to-expand breakdown, the avgRpe finish stamp, per-workout averages in the log with the pre-stamp fallback, the overall average at the top of Progress, and the RPE-only Apple Health auto-send on Finish), and the v5 adaptive readiness surfaces (fatigue easings rendering at eased caps, computedBand immutable across a manual band change, the extreme-input cap named in the why-line, and pain deploying the gentlest conditioning tier).");
process.exit(failed.length ? 1 : 0);

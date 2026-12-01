// Two-account checks for the multi-account release (v23).
//
// Spins up the REAL built worker with its own in-memory D1 and BOTH test
// PINs (no auto-cookie — every request signs in explicitly), and proves:
//  (a) the gate: signed-out journal 401, wrong PIN 401, and each account's
//      cookie is the HMAC of its own account id — Jason's derivation is
//      unchanged from the single-account worker;
//  (b) the shell: Jason's page carries account jason / program triphasic /
//      program.js; Megan's carries megan / megan / program-megan.js;
//  (b2) the theme hook: Megan's shell alone carries data-program="megan"
//      on <html> plus her purple theme-color, Jason's carries neither and
//      is byte-identical to the pre-theme shell (reconstructed from the
//      repo tree's template with the worker's Jason fills, when that tree
//      is readable). RPE v3 adds the header brand to the same per-program
//      fill: Jason's and Megan's shells keep the original brand markup,
//      the RPE shell's brand reads "RPE TRAINING";
//  (c) isolation: each account's journal starts empty, round-trips its own
//      writes, and never shows the other account's data, in either
//      direction, after both have written;
//  (d) stamps + validator: saved documents carry program/programVersion
//      for both accounts, a non-string stamp is rejected, and an unknown
//      root field is still rejected;
//  (e) end to end in jsdom on a FRESH database: loading Megan's page and
//      Jason's page with the real front end stamps each fresh journal
//      from journal.js itself (megan/v2, triphasic/v26), Megan's page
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
import { JSDOM } from "jsdom";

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
      return { bind: (...values) => ({ first: async () => statement.get(...values) }) };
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
  fetch(origin + "/api/journal", { headers: { Cookie: cookie } }).then(r => r.json());
const patchJournal = (origin, cookie, body) => fetch(origin + "/api/journal", {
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
      /<title>Triphasic Training Log<\/title>/.test(jasonShell));
    const meganShell = await (await fetch(origin + "/", { headers: { Cookie: megan.cookie } })).text();
    check("(b) Megan's shell: account + program + script",
      /name="journal-account" content="megan"/.test(meganShell) &&
      /name="program-id" content="megan"/.test(meganShell) &&
      /<script src="program-megan\.js" defer>/.test(meganShell) &&
      /<title>Megan's Training Log<\/title>/.test(meganShell));
    const rpeShell = await (await fetch(origin + "/", { headers: { Cookie: rpe.cookie } })).text();
    check("(b) RPE shell: account + program + script, standard theme (no hook)",
      /name="journal-account" content="rpe"/.test(rpeShell) &&
      /name="program-id" content="rpe"/.test(rpeShell) &&
      /<script src="program-rpe\.js" defer>/.test(rpeShell) &&
      /<title>RPE Training Log<\/title>/.test(rpeShell) &&
      !rpeShell.includes("data-program") &&
      /name="theme-color" content="#101318"/.test(rpeShell) &&
      /<html lang="en">/.test(rpeShell));

    check("(b2) Megan's shell carries the theme hook + her theme-color",
      /<html lang="en" data-program="megan">/.test(meganShell) &&
      /name="theme-color" content="#9333ea"/.test(meganShell));
    check("(b2) Jason's shell has no theme hook and keeps the dark theme-color",
      !jasonShell.includes("data-program") &&
      /name="theme-color" content="#101318"/.test(jasonShell) &&
      /<html lang="en">/.test(jasonShell));
    check("(b2) header brand: Jason's and Megan's shells keep the original brand markup",
      jasonShell.includes('TRIPHASIC<span class="brand-light"> / TRAINING LOG</span>') &&
      meganShell.includes('TRIPHASIC<span class="brand-light"> / TRAINING LOG</span>'));
    check("(b2) header brand: the RPE shell reads RPE TRAINING, never the Triphasic brand",
      rpeShell.includes('RPE<span class="brand-light"> TRAINING</span>') &&
      !rpeShell.includes('TRIPHASIC<span class="brand-light">'));
    // Jason's shell unchanged by the theme work: rebuild the expected shell
    // from the repo tree's template with the worker's Jason fills. (The
    // mirror tracks the shipped repo, so its template now carries the
    // __THEME_COLOR__ / __HTML_ATTRS__ placeholders too; Jason's fills are
    // the pre-theme values — no attribute, the dark theme color — which is
    // exactly the invariant: the theme adds nothing to his page. RPE v3
    // adds the brand placeholders to the same chain: Jason's brand fill
    // is the original brand markup, so the invariant covers the header
    // too — his shell is still byte for byte the pre-v3 shell.)
    let v23Shell = null;
    try {
      const template = await readFile(new URL("../repo/production-source/web/index.html", import.meta.url), "utf8");
      v23Shell = template
        .replace("__HTML_ATTRS__", "")
        .replace("__BRAND_LABEL__", "Triphasic workouts")
        .replace("__BRAND__", 'TRIPHASIC<span class="brand-light"> / TRAINING LOG</span>')
        .replace("__THEME_COLOR__", "#101318")
        .replace("__JOURNAL_ACCOUNT__", "jason")
        .replace("__PROGRAM_ID__", "triphasic")
        .replace("__PROGRAM_SCRIPT__", "program.js")
        .replace("__APP_TITLE__", "Triphasic Training Log")
        .replace("__APP_DESCRIPTION__", "Log and progress your 17-week strength and power program.")
        .replace("__HERO_EYEBROW__", "17-WEEK TRAINING PLAN")
        .replace("__HERO_HEADING__", "Strength &amp; Power")
        .replace("__HERO_BLURB__", "Triphasic, unload, then hypertrophy, strength and power.");
    } catch { /* repo tree not beside this harness — skip the byte check */ }
    if (v23Shell !== null) {
      check("(b2) Jason's shell is byte-identical to the pre-theme shell",
        jasonShell === v23Shell,
        jasonShell === v23Shell ? "" : `served ${jasonShell.length} bytes vs v23 ${v23Shell.length}`);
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
    check("(e) Megan's hero counts her 24 workouts",
      mDom.window.document.querySelector("#hero-count").innerHTML.includes("/ 24"));
    check("(e) Megan's localStorage journal is namespaced to her account",
      mDom.window.localStorage.getItem("triphasic-training-journal-v2:megan") !== null &&
      mDom.window.localStorage.getItem("triphasic-training-journal-v2:jason") === null);
    const mServer = await getJournal(origin, megan.cookie);
    check("(e) the real front end stamped Megan's fresh journal megan/v2",
      mServer.program === "megan" && mServer.programVersion === "v2" &&
      (!mServer.sessions || JSON.stringify(mServer.sessions) === "{}"),
      JSON.stringify({ program: mServer.program, programVersion: mServer.programVersion }));
    mDom.window.close();

    const jason = await signin(origin, JASON_PIN);
    const jDom = await loadApp(origin, jason.cookie);
    const jHeadings = [...jDom.window.document.querySelectorAll(".exercise h3")].map(h => h.textContent);
    check("(e) Jason's page still renders his program",
      jHeadings.some(h => h.includes("Back squat")), jHeadings.slice(0, 3).join(" | "));
    const jServer = await getJournal(origin, jason.cookie);
    check("(e) the real front end stamped Jason's fresh journal triphasic/v26",
      jServer.program === "triphasic" && jServer.programVersion === "v26");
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
  const picker = await until(() => dom.window.document.querySelector("[data-rpe-readiness='9']"), 8000);
  if (!picker) throw new Error("rpe app did not render the readiness picker");
  return dom;
}
{
  const { server, origin } = await startServer(8801);
  try {
    const rpe = await signin(origin, RPE_PIN);
    const dom = await loadRpeApp(origin, rpe.cookie);
    const doc = dom.window.document;
    check("(f) the RPE page opens on the readiness picker (no set cards yet)",
      !!doc.querySelector("[data-rpe-readiness='9']") && !doc.querySelector(".set-card"));
    check("(f) the picker names the squat anchor for the first session",
      doc.querySelector(".rpe-picker")?.textContent.includes("Squat anchor"),
      doc.querySelector(".rpe-picker")?.textContent.slice(0, 80));
    check("(f) the RPE hero counts 48 workouts (16 weeks x 3)",
      doc.querySelector("#hero-count").innerHTML.includes("/ 48"),
      doc.querySelector("#hero-count").innerHTML);
    doc.querySelector("[data-rpe-readiness='9']").click();
    const deployed = await until(() => doc.querySelector(".set-card"), 8000);
    check("(f) tapping readiness 9 deploys the HIGH tier (set cards render)", deployed);
    const headings = [...doc.querySelectorAll(".exercise h3")].map(h => h.textContent);
    check("(f) the HIGH squat day leads with the back squat",
      headings.some(h => h.includes("Back squat")), headings.slice(0, 3).join(" | "));
    check("(f) the band banner shows the deployed tier",
      doc.querySelector(".rpe-band-banner")?.textContent.includes("HIGH band"),
      doc.querySelector(".rpe-band-banner")?.textContent.slice(0, 60));
    let serverDoc = await getJournal(origin, rpe.cookie);
    for (let attempt = 0; attempt < 40 && serverDoc.sessions?.["0-0"]?.band !== "high"; attempt++) {
      await sleep(200);
      serverDoc = await getJournal(origin, rpe.cookie);
    }
    check("(f) the pick syncs to the server journal", serverDoc.sessions?.["0-0"]?.band === "high");
    const stamp = serverDoc.sessions?.["0-0"] ?? {};
    check("(f) the server journal carries the session stamps (rpe/v3)",
      serverDoc.program === "rpe" && serverDoc.programVersion === "v3" &&
      stamp.readiness === 9 && stamp.band === "high" && stamp.anchor === "squat" &&
      stamp.block === 1 && stamp.blockWeek === 1,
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
    const pickerAgain = await until(() => doc.querySelector("[data-rpe-readiness='9']"), 4000);
    if (pickerAgain) clickEl(doc.querySelector("[data-rpe-readiness='9']"));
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

const failed = results.filter(r => !r.pass);
console.log(failed.length ? `\n${failed.length} two-account checks FAILED` :
  "\nPASS  three accounts: per-account PIN sign-in with Jason's cookie derivation unchanged, per-program shells, fully isolated journals, program stamps saved and validated, the real front end stamping fresh journals for Jason and Megan, the RPE front end deploying a tier from the readiness picker with its stamps synced, the v2 surfaces (bands + health setup ticks, a mid-session Alternatives swap journaling both history lines, the health hand-off button gated on the opt-in, and the Bike modality toggle journaling its stamp), and the v3 surfaces (the RPE-only header brand and the Pull-up bar setup tick).");
process.exit(failed.length ? 1 : 0);

// "How to do it" photo checks — the shared exercise-media.js photo book
// and its toggles on exercise rows in all four programs.
//
// Part A (vm): mapping integrity —
//  (a) every entry carries exactly two well-formed Free Exercise DB image
//      URLs (…/0.jpg then …/1.jpg on the dataset CDN) and a non-empty
//      steps list of non-empty strings;
//  (b) every mapped key is an exercise name the four programs actually
//      author (sessions + Alternatives catalogs, enumerated in the vm the
//      way the other suites load the modules);
//  (c) coverage is reported, and the canonical bench press mapping is the
//      medium-grip barbell entry the approved mock-up verified.
//
// Part B (real built worker, HTTP): each account's shell loads
// exercise-media.js, and the file itself serves with the mapping.
//
// Part C (jsdom, real app per program): —
//  (d) Jason: a mapped row (Back squat) shows the toggle; no photo is in
//      the DOM before the first open (lazy); opening renders the two
//      photos + numbered steps; closing removes them; an unmapped row
//      (Broad jump) has no toggle; in the Alternatives fold a mapped
//      option (Barbell front squat) carries a compact toggle inside its
//      cell while an unmapped option's button stays unwrapped; the
//      survey fold is still on the page;
//  (e) Megan: her shell keeps the theme hook and a mapped row shows the
//      toggle;
//  (f) RPE: after the check-in deploy, the HIGH squat day's Back squat
//      row shows the toggle and opens to photos; the synced journal
//      stamps rpe/v6 and the session record carries no how-to field;
//  (g) Athlete: a member created with the athlete program signs in,
//      deploys, and sees the toggle on the squat day's anchor row.
//
// Run: node howto.check.mjs   (exit code 0 = all checks passed)
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { Readable } from "node:stream";
import vm from "node:vm";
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

// ---------- Part A: mapping integrity + coverage (vm) ----------
const mediaContext = vm.createContext({ console });
vm.runInContext(readFileSync(WEB + "exercise-media.js", "utf8") +
  ";globalThis.__media = exerciseMedia;", mediaContext);
const media = mediaContext.__media;
{
  const urlPattern = /^https:\/\/raw\.githubusercontent\.com\/yuhonas\/free-exercise-db\/main\/exercises\/[A-Za-z0-9_()' -]+\/[01]\.jpg$/;
  let bad = [];
  for (const [name, entry] of Object.entries(media)) {
    if (!Array.isArray(entry.images) || entry.images.length !== 2) bad.push(name + ":images");
    else {
      if (!urlPattern.test(entry.images[0]) || !entry.images[0].endsWith("/0.jpg")) bad.push(name + ":img0");
      if (!urlPattern.test(entry.images[1]) || !entry.images[1].endsWith("/1.jpg")) bad.push(name + ":img1");
      if (entry.images[0].slice(0, -5) !== entry.images[1].slice(0, -5)) bad.push(name + ":pair");
    }
    if (!Array.isArray(entry.steps) || !entry.steps.length ||
        entry.steps.some(s => typeof s !== "string" || !s.trim())) bad.push(name + ":steps");
  }
  check("(a) every mapped entry: two paired CDN photo URLs + non-empty steps",
    bad.length === 0, bad.slice(0, 5).join(", "));

  // Enumerate the authored names the way the suites load the modules.
  const authored = new Set();
  const loadInto = files => {
    const store = new Map();
    const ctx = vm.createContext({ console,
      localStorage: { getItem: k => store.has(k) ? store.get(k) : null,
        setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
      state: { sessions: {} } });
    vm.runInContext(files.map(f => readFileSync(WEB + f, "utf8")).join("\n") +
      `;globalThis.__api = { getSession, swaps, swapChoices,
         furMovements: typeof furMovements !== "undefined" ? furMovements : null,
         rpeSaveSettings: typeof rpeSaveSettings !== "undefined" ? rpeSaveSettings : () => {} };`, ctx);
    return ctx.__api;
  };
  const collect = (api, weeks, label) => {
    for (const options of Object.values(api.swaps)) for (const o of options) authored.add(o.name);
    for (let w = 0; w < weeks; w++) for (let d = 0; d < 4; d++) {
      const records = label === "template"
        ? ["high", "mid", "low"].flatMap(band => ["squat", "press", "hinge"].map(anchor => ({ sets: {}, band, anchor })))
        : [{ sets: {} }];
      for (const record of records) {
        let s; try { s = api.getSession(w, d, record); } catch { continue; }
        for (const e of s.exercises ?? []) {
          authored.add(e.name);
          try { for (const o of api.swapChoices(e)) authored.add(o.name); } catch {}
        }
      }
    }
  };
  collect(loadInto(["program.js", "engine.js", "conditioning.js", "swaps.js"]), 17, "std");
  collect(loadInto(["program-megan.js", "engine.js", "conditioning.js", "swaps.js"]), 8, "std");
  for (const file of ["program-rpe.js", "program-athlete.js", "program-furnace.js"]) {
    const api = loadInto([file, "engine.js", "conditioning.js", "swaps.js"]);
    // Furnace deploys one rotating circuit per slot, so session
    // enumeration alone cannot reach every catalog movement; the
    // catalog itself is the authored source for its movement names.
    if (api.furMovements) for (const def of Object.values(api.furMovements)) authored.add(def.name);
    const gearAll = { cables: true, dipBars: true, stabilityBall: true, medicineBall: true,
      kettlebells: true, treadmill: true, bands: true, pullUp: true, plyoBox: true, medBalls: true };
    for (const experience of ["novice", "intermediate", "experienced"])
      for (const gear of [{}, gearAll]) {
        try { api.rpeSaveSettings({ experience, gear }); } catch {}
        collect(api, 16, "template");
      }
  }
  const unknownKeys = Object.keys(media).filter(name => !authored.has(name));
  check("(b) every mapped name is an exercise the programs author",
    unknownKeys.length === 0, unknownKeys.join(", "));
  console.log(`      coverage: ${Object.keys(media).length} mapped of ${authored.size} authored names`);
  check("(c) the bench press mapping is the verified medium-grip entry",
    media["Barbell bench press"]?.images[0].includes("Barbell_Bench_Press_-_Medium_Grip/0.jpg"));

  // (h) The verified set, pinned by name (2026-12-03 full-map re-audit
  // under Jason's standing verification rule: implement, start position,
  // body position and steps must all match the programmed movement; a
  // merely-close match is a fail). Any future map edit must update this
  // pin deliberately, with the audit re-run — never silently.
  const VERIFIED_SET = ["Back squat","Back squat primer","Band pull-apart","Barbell bench press","Barbell block pull","Barbell deadlift","Barbell front squat","Barbell glute bridge","Barbell overhead press","Barbell Romanian deadlift","Barbell speed deadlift","Benchmark — broad jump","Benchmark — power clean heavy single","Benchmark — squat top set","Benchmark · Goblet squat reps","Benchmark · Hip thrust top set","Bodyweight squat","Bodyweight squat jump","Box jump","Broad jump","Cable chest press","Cable face pull","Cable glute kickback","Cable lat pulldown","Cable lift","Cable pull-through","Cable reverse fly","Cable wood chop","Chest-supported DB row","Chest-supported dumbbell row","Chin-up","DB bench press","DB overhead press","DB reverse lunge","Dead bug","Deadlift","Decline push-up","Dumbbell bench press","Dumbbell floor press","Dumbbell overhead press","Dumbbell pullover","Dumbbell reverse lunge","Dumbbell row","Dumbbell squat to a bench","Explosive cable press","Farmer carry","Farmer's carry","Flat dumbbell bench press","Goblet squat","Hang power clean","Hex-bar deadlift","Hip thrust","Incline push-up","Inverted barbell row","Inverted row","Low box jump","Low dumbbell step-up","Low step-up","Med-ball chest throw","Medicine-ball overhead throw","Medicine-ball scoop toss","Mountain climbers","One-arm dumbbell row","Pallof press","Plank","Plyo push-up","Power clean","Push jerk","Seated cable row","Seated dumbbell calf raise","Seated dumbbell overhead press","Single-arm cable pulldown","Single-arm dumbbell row","Single-leg glute bridge","Snatch balance drill","Stability-ball hamstring curl","Standing broad jump","Standing medicine-ball scoop toss","Standing single-arm dumbbell press","Supported ankle circles","Tuck jump"];
  check("(h) the mapped set is exactly the 2026-12-03 verified set (81 names)",
    JSON.stringify(Object.keys(media).sort((a, b) => a.localeCompare(b))) === JSON.stringify(VERIFIED_SET),
    `mapped=${Object.keys(media).length}`);
  check("(h) the re-audit's failures stay unmapped (wrong start / catch / position / implement)",
    ["Dumbbell hang clean", "Hang power snatch", "Below-knee hang power clean",
     "Dumbbell split squat", "Split squat", "Band Pallof press",
     "Chest-supported dumbbell reverse fly", "Dumbbell box squat"]
      .every(name => !(name in media)));
  check("(h) the presses remapped to the standing entries the programs prescribe",
    media["Barbell overhead press"]?.images[0].includes("Standing_Military_Press/0.jpg") &&
    media["DB overhead press"]?.images[0].includes("Standing_Dumbbell_Press/0.jpg") &&
    media["Dumbbell overhead press"]?.images[0].includes("Standing_Dumbbell_Press/0.jpg"));
  check("(h) the Furnace movements mapped to their verified entries",
    media["Tuck jump"]?.images[0].includes("Knee_Tuck_Jump/0.jpg") &&
    media["Mountain climbers"]?.images[0].includes("Mountain_Climbers/0.jpg") &&
    media["Plank"]?.images[0].includes("Plank/0.jpg") &&
    media["Dumbbell row"]?.images[0].includes("One-Arm_Dumbbell_Row/0.jpg"));
}

// ---------- Parts B + C: the built worker ----------
execFileSync("node", ["scripts/build.mjs"], { cwd: SOURCE_DIR, stdio: "inherit" });
const workerSource = await readFile(SOURCE_DIR + "dist/server/index.js", "utf8");
const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"));
const schema = await readFile(SOURCE_DIR + "drizzle/0000_training_logs.sql", "utf8");
const JASON_PIN = "jason-test-pin", MEGAN_PIN = "megan-test-pin", RPE_PIN = "rpe-test-pin";
const SECRET = "howto-test-secret";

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
    } catch (error) { outgoing.writeHead(500); outgoing.end(String(error)); }
  });
  await new Promise(resolve => server.listen(port, "127.0.0.1", resolve));
  return { server, origin };
}
async function signin(origin, pin) {
  const response = await fetch(origin + "/signin", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ pin }), redirect: "manual"
  });
  return { status: response.status, cookie: (response.headers.get("set-cookie") ?? "").split(";")[0] };
}
async function loadApp(origin, cookie, readySelector) {
  const nodeFetch = globalThis.fetch;
  const nodeClone = globalThis.structuredClone;
  const html = await (await nodeFetch(origin + "/", { headers: { Cookie: cookie } })).text();
  const dom = new JSDOM(html, {
    url: origin + "/", resources: "usable", runScripts: "dangerously", pretendToBeVisual: true,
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
  const ready = await until(() => dom.window.document.querySelector(readySelector), 8000);
  if (!ready) throw new Error("app did not render " + readySelector);
  return dom;
}
const deployCheckin = doc => {
  doc.querySelector(`[data-rpe-checkin='workday'][data-value='1']`).click();
  doc.querySelector(`[data-rpe-checkin='energy'][data-value='10']`).click();
  doc.querySelector(`[data-rpe-checkin='soreness'][data-value='1']`).click();
  doc.querySelector("[data-rpe-deploy]").click();
};

{
  const { server, origin } = await startServer(8811);
  try {
    const jason = await signin(origin, JASON_PIN);
    const shell = await (await fetch(origin + "/", { headers: { Cookie: jason.cookie } })).text();
    check("(b) Jason's shell loads exercise-media.js before app.js",
      shell.includes('<script src="exercise-media.js" defer></script>') &&
      shell.indexOf("exercise-media.js") < shell.indexOf("app.js"));
    const mediaResponse = await fetch(origin + "/exercise-media.js");
    const mediaText = await mediaResponse.text();
    check("(b) /exercise-media.js serves the photo book",
      mediaResponse.status === 200 && mediaText.includes("Barbell_Bench_Press_-_Medium_Grip/0.jpg"));

    // ---- Jason (d) ----
    const dom = await loadApp(origin, jason.cookie, ".exercise");
    const doc = dom.window.document;
    const findSection = name => [...doc.querySelectorAll(".exercise")]
      .find(s => s.querySelector("h3")?.textContent.includes(name));
    check("(d) Jason: the Back squat row carries a Show me how toggle",
      !!findSection("Back squat")?.querySelector("[data-howto='Back squat']") &&
      findSection("Back squat")?.querySelector("[data-howto='Back squat'] span")?.textContent === "Show me how");
    check("(d) no photo is in the DOM before the first open (lazy)",
      !doc.querySelector(".howto-panel img") &&
      ![...doc.querySelectorAll("img")].some(img => img.src.includes("free-exercise-db")));
    doc.querySelector("[data-howto='Back squat']").click();
    const panelReady = await until(() => doc.querySelector(".howto-panel"));
    const panel = doc.querySelector(".howto-panel");
    const imgs = panel ? [...panel.querySelectorAll("img")] : [];
    check("(d) opening renders the two photos + numbered steps",
      panelReady && imgs.length === 2 && imgs[0].src.includes("Barbell_Squat/0.jpg") &&
      imgs[1].src.includes("Barbell_Squat/1.jpg") &&
      panel.querySelectorAll(".howto-steps li").length >= 3,
      imgs.map(i => i.src.split("/").slice(-2).join("/")).join(", "));
    doc.querySelector("[data-howto='Back squat']").click();
    check("(d) closing removes the photos again",
      await until(() => !doc.querySelector(".howto-panel")));
    const unmappedSection = [...doc.querySelectorAll(".exercise")].find(s => {
      const name = s.querySelector("h3")?.textContent.trim();
      return name && !(name in media) && !s.querySelector("[data-howto]");
    });
    check("(d) an unmapped row renders with no toggle",
      !!unmappedSection, unmappedSection?.querySelector("h3")?.textContent.trim() ?? "none found");
    // Alternatives fold on the squat row: mapped + unmapped options.
    findSection("Back squat").querySelector("[data-swap-fold]").click();
    const foldReady = await until(() => findSection("Back squat")?.querySelector(".inline-swap-options"));
    const section = findSection("Back squat");
    const frontSquatBtn = [...section.querySelectorAll("[data-inline-swap]")]
      .find(b => b.textContent.includes("Barbell front squat"));
    const safetyBtn = [...section.querySelectorAll("[data-inline-swap]")]
      .find(b => b.textContent.includes("Safety squat bar squat"));
    check("(d) a mapped Alternatives option carries the compact toggle in its cell",
      foldReady && !!frontSquatBtn?.closest(".swap-option-cell")?.querySelector("[data-howto='Barbell front squat']"));
    check("(d) an unmapped Alternatives option stays unwrapped, with no toggle",
      !!safetyBtn && !safetyBtn.closest(".swap-option-cell") &&
      !section.querySelector("[data-howto='Safety squat bar squat']"));
    check("(d) the folded survey is still on Jason's page", !!doc.querySelector("#survey-fold"));
    dom.window.close();

    // ---- Megan (e) ----
    const megan = await signin(origin, MEGAN_PIN);
    const mdom = await loadApp(origin, megan.cookie, ".exercise");
    const mdoc = mdom.window.document;
    check("(e) Megan: her shell keeps the theme hook",
      mdom.window.document.documentElement.getAttribute("data-program") === "megan");
    check("(e) Megan: at least one mapped row shows the toggle",
      !!mdoc.querySelector("[data-howto]"),
      [...mdoc.querySelectorAll("[data-howto]")].slice(0, 3).map(b => b.dataset.howto).join(", "));
    mdom.window.close();

    // ---- RPE (f) ----
    const rpe = await signin(origin, RPE_PIN);
    const rdom = await loadApp(origin, rpe.cookie, "[data-rpe-checkin='energy']");
    const rdoc = rdom.window.document;
    deployCheckin(rdoc);
    const rReady = await until(() => rdoc.querySelector("[data-howto='Back squat']"));
    check("(f) RPE: the deployed HIGH squat day's Back squat row shows the toggle", rReady);
    rdoc.querySelector("[data-howto='Back squat']").click();
    check("(f) RPE: opening renders the photos",
      await until(() => rdoc.querySelectorAll(".howto-panel img").length === 2));
    let serverDoc = await (await fetch(origin + "/api/journal", { headers: { Cookie: rpe.cookie } })).json();
    for (let attempt = 0; attempt < 50 && !serverDoc.sessions?.["0-0"]?.computedBand; attempt++) {
      await sleep(200);
      serverDoc = await (await fetch(origin + "/api/journal", { headers: { Cookie: rpe.cookie } })).json();
    }
    const sessionKeys = Object.keys(serverDoc.sessions?.["0-0"] ?? {}).sort();
    check("(f) the journal stamps rpe/v8 and the session record gains no how-to field",
      serverDoc.program === "rpe" && serverDoc.programVersion === "v8" &&
      !JSON.stringify(serverDoc).includes("howto") &&
      sessionKeys.includes("checkin") && sessionKeys.includes("computedBand"),
      `program=${serverDoc.program} version=${serverDoc.programVersion} keys=${sessionKeys.join(",")}`);
    rdom.window.close();

    // ---- Athlete (g) ----
    const created = await (await fetch(origin + "/members", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: jason.cookie },
      body: new URLSearchParams({ action: "create", name: "Howto Tester", program: "athlete" }),
      redirect: "manual"
    })).text();
    const memberPin = created.match(/<strong>(\d{6})<\/strong>/)?.[1];
    check("(g) Jason issued an athlete member PIN from the station", !!memberPin);
    const member = await signin(origin, memberPin);
    const adom = await loadApp(origin, member.cookie, "[data-rpe-checkin='energy']");
    const adoc = adom.window.document;
    deployCheckin(adoc);
    check("(g) Athlete: the deployed squat day's anchor row shows the toggle",
      await until(() => adoc.querySelector("[data-howto]")));
    adom.window.close();
  } finally {
    server.close();
  }
}

const failed = results.filter(r => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);

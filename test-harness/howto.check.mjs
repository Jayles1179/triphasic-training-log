// "Show me how" photo checks — the shared exercise-media.js photo book
// and its toggles on exercise rows in all programs.
//
// THE STANDARD (Jason, 2026-12-03 night — the LOOSENED rule; it supersedes
// the strict same-movement rule of the first audit, and future map edits
// are judged by THIS rule): a mapping passes only where BOTH hold —
//  1. The DESCRIPTION the member reads is right for the movement as
//     programmed. Non-negotiable. An entry carries either "steps" (the
//     library's own text, verified correct for the programmed movement)
//     or "desc" (an authored description, used where the library steps
//     are wrong or absent for the movement but its photos pass test 2).
//  2. The PHOTOS are extremely close to what the athlete is supposed to
//     execute. Exact identity is NOT required — a near variant (band
//     instead of cable at the same anchor, a hold the description names)
//     passes. Photos of a genuinely different lift — a shown position
//     that contradicts the programmed start, catch or stance — fail,
//     and the exercise stays unmapped.
//
// Part A (vm): mapping integrity —
//  (a) every entry carries exactly two well-formed Free Exercise DB image
//      URLs (…/0.jpg then …/1.jpg on the dataset CDN) and a non-empty
//      description (steps XOR desc, non-empty strings, desc >= 2);
//  (b) every mapped key is an exercise name the programs actually
//      author (sessions + Alternatives catalogs, enumerated in the vm the
//      way the other suites load the modules — all six programs,
//      Conjugate included);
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
//      stamps rpe/v9 and the session record carries no how-to field;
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
    const hasSteps = Array.isArray(entry.steps) && entry.steps.length > 0 &&
      entry.steps.every(s => typeof s === "string" && s.trim());
    const hasDesc = Array.isArray(entry.desc) && entry.desc.length >= 2 &&
      entry.desc.every(s => typeof s === "string" && s.trim());
    if (hasSteps === hasDesc) bad.push(name + ":steps-xor-desc");
  }
  check("(a) every mapped entry: two paired CDN photo URLs + a verified description (library steps XOR authored desc)",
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
  for (const file of ["program-rpe.js", "program-athlete.js", "program-furnace.js", "program-conjugate.js"]) {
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
  // Conjugate (TEMPERED) sessions need the full settings patch (maxes,
  // maxKinds, weakPoints) before getSession deploys; several mapped names
  // (Speed bench press, Speed box squat, Board press, ...) are authored
  // ONLY by its sessions, so enumerate them the way the inventory does.
  {
    const api = loadInto(["program-conjugate.js", "engine.js", "conditioning.js", "swaps.js"]);
    const gearBase = { cables: true, dipBars: false, stabilityBall: false, kettlebells: true,
      treadmill: true, bands: false, pullUp: false, plyoBox: false, medBalls: false };
    for (const experience of ["novice", "intermediate", "experienced"])
      for (const gear of [gearBase, { ...gearBase, bands: true }]) {
        try { api.rpeSaveSettings({ experience, gear,
          maxes: { squat: 315, bench: 225, deadlift: 405 },
          maxKinds: { squat: "single", bench: "single", deadlift: "single" },
          weakPoints: { squat: "floor", bench: "chest", deadlift: "lockout" } }); } catch {}
        for (let w = 0; w < 8; w++) for (let d = 0; d < 4; d++)
          for (const band of ["high", "mid", "low"]) {
            let s; try { s = api.getSession(w, d, { sets: {}, band }); } catch { continue; }
            for (const e of s.exercises ?? []) {
              authored.add(e.name);
              try { for (const o of api.swapChoices(e)) authored.add(o.name); } catch {}
            }
          }
      }
  }
  const unknownKeys = Object.keys(media).filter(name => !authored.has(name));
  check("(b) every mapped name is an exercise the programs author",
    unknownKeys.length === 0, unknownKeys.join(", "));
  console.log(`      coverage: ${Object.keys(media).length} mapped of ${authored.size} authored names`);
  check("(c) the bench press mapping is the verified medium-grip entry",
    media["Barbell bench press"]?.images[0].includes("Barbell_Bench_Press_-_Medium_Grip/0.jpg"));

  // (h) The verified set, pinned by name (2026-12-03 re-audit under
  // Jason's LOOSENED standard, stated in this suite's header: the
  // description must be right for the movement as programmed, and the
  // photos extremely close to the prescribed execution — exact identity
  // no longer required; library steps wrong but photos close => an
  // authored "desc" replaces the steps). Any future map edit must
  // update this pin deliberately, with the audit re-run under that
  // standard — never silently.
  const VERIFIED_SET = ["Acceleration wall drive","Back squat","Back squat primer","Band crunch","Band face pull","Band Pallof press","Band pull-apart","Band pull-through","Band push-up","Band pushdown","Band-resisted push-up","Barbell bench press","Barbell block pull","Barbell deadlift","Barbell floor press","Barbell front squat","Barbell glute bridge","Barbell incline press","Barbell overhead press","Barbell Romanian deadlift","Barbell row","Barbell speed deadlift","Below-knee hang power clean","Benchmark — broad jump","Benchmark — power clean heavy single","Benchmark — squat top set","Benchmark — vertical jump","Benchmark · Goblet squat reps","Benchmark · Hip thrust top set","Benchmark · Side plank hold","Board press","Bodyweight box squat","Bodyweight reverse lunge","Bodyweight squat","Bodyweight squat jump","Box jump","Box squat","Broad jump","Cable chest press","Cable face pull","Cable glute kickback","Cable lat pulldown","Cable lateral raise","Cable lift","Cable pull-through","Cable pushdown","Cable reverse fly","Cable wood chop","Chest-supported DB row","Chest-supported dumbbell reverse fly","Chest-supported dumbbell row","Chin-up","Close-grip bench press","Close-grip incline press","Close-grip push-up","Countermovement jump","DB bench press","DB overhead press","DB reverse lunge","DB Romanian deadlift","Dead bug","Deadlift","Decline push-up","Deficit deadlift","Dumbbell bench press","Dumbbell box squat","Dumbbell floor extension","Dumbbell floor press","Dumbbell overhead press","Dumbbell pullover","Dumbbell push press","Dumbbell reverse lunge","Dumbbell Romanian deadlift","Dumbbell row","Dumbbell squat to a bench","Explosive cable press","Farmer carry","Farmer's carry","Flat dumbbell bench press","Glute bridge","Goblet squat","Good morning","Hang power clean","Hang power snatch","Hex-bar deadlift","High-bar back squat","Hip thrust","Incline DB bench press","Incline push-up","Inverted barbell row","Inverted row","Jumping lunges","Kettlebell thruster","Landmine press","Low box jump","Low dumbbell step-up","Low step-up","Lying knee tuck","Med-ball chest throw","Medicine-ball overhead throw","Medicine-ball scoop toss","Medicine-ball wall throw","Mountain climbers","Nordic curl negatives","One-arm dumbbell row","Pallof press","Paused bench press","Pin press","Plank","Plyo push-up","Power clean","Practice countermovement jump","Pull-up","Push jerk","Push press","Push-up","Quick heel raises","Rack pull","Rear-delt raise","Ring row","Russian twist","Seated cable row","Seated dumbbell calf raise","Seated dumbbell overhead press","Side plank","Single-arm cable pulldown","Single-arm cable row","Single-arm dumbbell row","Single-leg glute bridge","Sit-to-stand","Skater hops","Slider hamstring curl","Snatch balance drill","Speed bench press","Speed box squat","Stability-ball back extension","Stability-ball hamstring curl","Standing broad jump","Standing cable crunch","Standing calf raise","Standing medicine-ball scoop toss","Standing single-arm dumbbell press","Standing vertical jump","Step-up","Sumo deadlift","Supported ankle circles","Supported step-up","Tuck jump","Walk-out burpee","Wide-stance good morning"];
  check("(h) the mapped set is exactly the loosened-standard verified set (150 names; Acceleration wall drive added 2026-12-05 with the athlete v9 power block — the library steps describe the wall drive as programmed and the photos are the drill itself)",
    JSON.stringify(Object.keys(media).sort((a, b) => a.localeCompare(b))) === JSON.stringify(VERIFIED_SET),
    `mapped=${Object.keys(media).length}`);
  check("(h) genuinely different lifts stay unmapped (a shown position contradicts the programmed start, catch, stance or load)",
    ["Dumbbell hang clean", "Split squat", "Dumbbell split squat", "Bodyweight split squat",
     "Safety squat bar squat", "Squat to pins", "Suitcase carry", "Dumbbell suitcase carry",
     "Dumbbell thruster", "Kettlebell swing", "Double dumbbell front squat", "Dumbbell swing",
     "Burpee", "Bird dog", "Prone band hamstring curl", "Cable hip abduction"]
      .every(name => !(name in media)));
  check("(h) authored descriptions ride exactly where the library steps fail the movement (empty, wrong variant, wrong implement)",
    !!media["Push press"]?.desc && !!media["Side plank"]?.desc &&
    !!media["Band Pallof press"]?.desc && !!media["Speed bench press"]?.desc &&
    !!media["Hang power snatch"]?.desc && !!media["Below-knee hang power clean"]?.desc &&
    !media["Push-up"]?.desc && !media["Chest-supported dumbbell reverse fly"]?.desc);
  check("(h) the scope-(a) restorations carry the audited photo entries",
    media["Band Pallof press"]?.images[0].includes("Pallof_Press/0.jpg") &&
    media["Chest-supported dumbbell reverse fly"]?.images[0].includes("Reverse_Flyes/0.jpg") &&
    media["Dumbbell box squat"]?.images[0].includes("Dumbbell_Squat_To_A_Bench/0.jpg") &&
    media["Speed bench press"]?.images[0].includes("Barbell_Bench_Press_-_Medium_Grip/0.jpg"));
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
    // Day 1 is fully mapped at 149 names; Day 2 carries an unmapped
    // exercise (Side plank with rotation, a pair's B side — its name is
    // in the section body, not the head) — switch to it for the proof.
    doc.querySelector("[data-day='1']").click();
    const rotatedShown = await until(() => doc.body.textContent.includes("Side plank with rotation"));
    check("(d) formerly unmapped row has a local movement guide",
      rotatedShown && !!doc.querySelector("[data-howto='Side plank with rotation']"));
    doc.querySelector("[data-howto='Side plank with rotation']")?.click();
    check("(d) the movement guide opens with actual local SVG images and cues",
      await until(() => !!doc.querySelector(".howto-diagrams img")) &&
      [...doc.querySelectorAll(".howto-diagrams img")].every(img => img.src.startsWith("data:image/svg+xml")) &&
      doc.querySelectorAll(".howto-panel .howto-steps li").length >= 2);
    doc.querySelector("[data-day='0']").click();
    await until(() => findSection("Back squat"));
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
    check("(d) previously unmapped Alternatives option now carries its own movement guide",
      !!safetyBtn?.closest(".swap-option-cell")?.querySelector("[data-howto='Safety squat bar squat']"));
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
    check("(f) the journal stamps rpe/v14 and the session record gains no how-to field",
      serverDoc.program === "rpe" && serverDoc.programVersion === "v14" &&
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

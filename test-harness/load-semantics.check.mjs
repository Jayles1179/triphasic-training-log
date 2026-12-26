import {httpFixture} from "./member-context-fixture.mjs";
// Single-implement load semantics (Refs #230, #231).
//
// Covers the shared performed-movement resolver and the rendered app:
//  - Goblet squat variants are one implement, bilateral, total load, reps;
//    goblet lunges are one implement and genuinely unilateral; goblet carries
//    never inherit per-hand; paired-dumbbell and unilateral controls remain.
//  - Standing medicine-ball lift/chop and the direct half-kneeling chop are
//    weighted single-ball movements with an authored 5 lb starter, never BW,
//    never a cable/slot load; timed sets stay timed, rep sets stay reps;
//    throws/benchmarks stay unweighted; FURNACE keeps a loadless fallback.
//  - Volume/history: 40 lb x 6 = 240 per set, 720 for three sets, no x2;
//    timed medicine-ball work stays timed, not tonnage; legacy loadless
//    completed medicine-ball rows remain reviewable as "weight Not recorded".
//  - UI: TUT 3x6 RPE<=7 goblet at 40 lb total; triphasic 25-sec med-ball
//    set edit/complete/history; fatigue path; exact-key history isolation.
//
// Run: node test-harness/load-semantics.check.mjs   (exit code 0 = pass)
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { Readable } from "node:stream";
import vm from "node:vm";
import { JSDOM } from "jsdom";
import { loadStats } from "./stats-vm.mjs";
import { openDetailedPreflight } from "./preflight-test-helpers.mjs";

const results = [];
function check(name, condition, detail = "") {
  results.push({ name, pass: !!condition, detail });
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, timeout = 8000, step = 25) {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (fn()) return true; await sleep(step); }
  return fn();
}

// ---------- Part A: every template / swap source in a vm ---------------------
const WEB = new URL("../production-source/web/", import.meta.url).pathname;
const read = name => readFileSync(WEB + name, "utf8");
const programs = [
  "program.js", "program-megan.js", "program-rpe.js", "program-athlete.js",
  "program-conjugate.js", "program-functional.js", "program-essentials.js",
  "program-furnace.js", "program-alloy.js", "program-ignition.js",
  "program-cobalt.js", "program-vise.js", "program-tut.js"
];
const support = ["engine.js", "conditioning.js", "swaps.js", "progression.js", "cycles.js", "unload.js", "exercise-videos.js"];
const allGear = {experience:"intermediate",gear:{kettlebells:true,medBalls:true,medicineBall:true,cables:true,bands:true,pullUp:true,plyoBox:true,stabilityBall:true,dipBars:true,treadmill:true},conditioningModality:"treadmill"};

function loadProgram(file) {
  const store = new Map();
  const ctx = vm.createContext({
    console, structuredClone, Date, Math, JSON, Intl, URLSearchParams, setTimeout, clearTimeout,
    localStorage: {getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k)}
  });
  ctx.globalThis = ctx; ctx.window = ctx;
  vm.runInContext([read(file), ...support.map(read)].join("\n;\n"), ctx, {filename: file});
  vm.runInContext(`(() => {
    const key = typeof rpeSettingsKey === "function" ? rpeSettingsKey() : "triphasic-rpe-settings:" + (typeof programMeta !== "undefined" ? programMeta.program : "triphasic");
    localStorage.setItem(key, ${JSON.stringify(JSON.stringify(allGear))});
  })()`, ctx);
  return ctx;
}

const bilateralGoblet = /^(Goblet squat|Paused goblet squat|Kettlebell goblet box squat)$/;
const lungeGoblet = /^Goblet (reverse|lateral) lunge$/;
const carryGoblet = /^(Goblet carry|Kettlebell goblet carry)$/;
const medBallMovements = /^(Standing medicine-ball lift|Standing medicine-ball chop|Half-kneeling medicine-ball chop)$/;
const failures = [];
const samples = {};
const fail = (kind, where, msg) => { if (failures.length < 80) failures.push(`${kind}: ${where}: ${msg}`); };

for (const file of programs) {
  const ctx = loadProgram(file);
  const data = JSON.parse(vm.runInContext(`JSON.stringify((() => {
    const out = {bilateral:0, lunge:0, carry:0, medball:0, throws:0, controls:{perHand:0, unilateral:0}, rawGoblet:[], rawMB:[], rotationChop:[], cableLift:[], synthetic:{}, furnace:{}, cue:typeof exerciseTechniqueCue === "function" ? exerciseTechniqueCue("Goblet squat") : ""};
    const seen = new Set();
    const inspect = (tag, ex, orig) => {
      const name = ex.name;
      const key = tag + "|" + (ex.logKey || ex.id) + "|" + name;
      if (seen.has(key)) return;
      seen.add(key);
      const detail = String(ex.detail ?? "");
      if (/^(Goblet squat|Paused goblet squat|Kettlebell goblet box squat)$/.test(name)) {
        out.bilateral++;
        if (!(ex.weighted === true && ex.perHand === false && ex.perSide === false && ex.unit === "reps"))
          out.rawGoblet.push(key + " -> " + JSON.stringify({weighted:ex.weighted,perHand:ex.perHand,perSide:ex.perSide,unit:ex.unit}));
        if (/per\\s+(hand|side)/i.test(detail)) out.rawGoblet.push(key + " detail: " + detail);
      }
      if (/^Goblet (reverse|lateral) lunge$/.test(name)) {
        out.lunge++;
        if (!(ex.weighted === true && ex.perHand === false && ex.perSide === true))
          out.rawGoblet.push(key + " -> " + JSON.stringify({weighted:ex.weighted,perHand:ex.perHand,perSide:ex.perSide,unit:ex.unit}));
        if (orig.unit === "reps/side" && ex.unit !== "reps/side") out.rawGoblet.push(key + " lost reps/side: " + ex.unit);
        if (/per\\s+hand/i.test(detail)) out.rawGoblet.push(key + " detail per hand: " + detail);
      }
      if (/^(Goblet carry|Kettlebell goblet carry)$/.test(name)) {
        out.carry++;
        if (ex.perHand === true) out.rawGoblet.push(key + " perHand true");
        if (/per\\s+hand/i.test(detail)) out.rawGoblet.push(key + " detail per hand: " + detail);
      }
      if (/^(Standing medicine-ball lift|Standing medicine-ball chop|Half-kneeling medicine-ball chop)$/.test(name)) {
        out.medball++;
        if (!(ex.weighted === true && ex.perHand === false && ex.medBall === true && ex.low === 5))
          out.rawMB.push(key + " -> " + JSON.stringify({weighted:ex.weighted,perHand:ex.perHand,medBall:ex.medBall,low:ex.low}));
        if (ex.unit !== orig.unit) out.rawMB.push(key + " unit " + ex.unit + " != " + orig.unit);
        if (ex.sets !== orig.sets || ex.target !== orig.target) out.rawMB.push(key + " dose changed");
        if (/per\\s+hand/i.test(detail)) out.rawMB.push(key + " detail per hand: " + detail);
      }
      if (/(medicine-ball|med-ball).*(throw|scoop|chest pass|slam)|(throw|scoop).*medicine-ball/i.test(name)) {
        out.throws++;
        if (ex.weighted !== false || ex.medBall === true) out.rawMB.push(key + " throw reclassified");
      }
      if (ex.weighted === true && ex.perHand === true) out.controls.perHand++;
      if (ex.perSide === true) out.controls.unilateral++;
      if (ex.logKey === "rotation-chop:standing-medicine-ball-lift" || ex.id === "rotation-chop")
        out.rotationChop.push({key:ex.logKey||ex.id,unit:ex.unit,sets:ex.sets,target:ex.target,weighted:ex.weighted,low:ex.low,medBall:ex.medBall});
      if (ex.logKey === "cable-lift:standing-medicine-ball-lift")
        out.cableLift.push({key:ex.logKey,unit:ex.unit,sets:ex.sets,target:ex.target,weighted:ex.weighted,low:ex.low,medBall:ex.medBall});
    };
    for (let w = 0; w < weeks.length; w++) for (let d = 0; d < days.length; d++) for (const band of ["high","mid","low"]) {
      const record = {band, sets:{}, cycleVersion:1, sessionVersion:999, volumeVersion:999};
      let session;
      try { session = getSession(w, d, record); } catch { continue; }
      if (!session?.exercises) continue;
      let active = session.exercises;
      try { active = typeof activeExercises === "function" ? activeExercises(session, record) : session.exercises; } catch {}
      for (const orig of session.exercises) {
        const performed = active.find(e => e.id === orig.id) ?? orig;
        inspect("direct", performed, orig);
        let options = [];
        try { options = typeof performedSwapChoices === "function" ? performedSwapChoices(orig) : swapChoices(orig); } catch {}
        for (const option of options) inspect("swap", option, orig);
      }
    }
    // Raw catalog metadata for the single-implement goblet squat and ball options.
    for (const [id, list] of Object.entries(swaps)) for (const option of list) {
      if (/^(Goblet squat|Paused goblet squat|Kettlebell goblet box squat)$/.test(option.name) && !(option.weighted === true && option.perHand === false && option.perSide === false))
        out.rawGoblet.push("raw " + id + ":" + option.name + " " + JSON.stringify(option));
      if (/^(Standing medicine-ball lift|Standing medicine-ball chop|Half-kneeling medicine-ball chop)$/.test(option.name) && !(option.weighted === true && option.perHand === false && option.low === 5 && option.medBall === true))
        out.rawMB.push("raw " + id + ":" + option.name + " " + JSON.stringify(option));
    }
    // Synthetic leaky slots: two-dumbbell + unilateral source must not leak.
    try {
      const leaky = {id:"squat", name:"Synthetic split source", weighted:true, perHand:true, perSide:true, unit:"reps/side", sets:3, target:6, cap:7, detail:"Lower under control."};
      const g = swapChoices(leaky).find(o => o.name === "Goblet squat");
      out.synthetic.goblet = g && {weighted:g.weighted, perHand:g.perHand, perSide:g.perSide, unit:g.unit, detail:g.detail, target:g.target};
      const cable = {id:"cable-lift", name:"Cable lift", weighted:true, perHand:true, perSide:true, unit:"reps/side", sets:2, target:8, cap:7, low:80, detail:"Log load per hand. Reps per side. Rest 60 sec."};
      const m = swapChoices(cable).find(o => o.name === "Standing medicine-ball lift");
      out.synthetic.medball = m && {weighted:m.weighted, perHand:m.perHand, perSide:m.perSide, unit:m.unit, low:m.low, medBall:m.medBall, detail:m.detail};
    } catch (error) { out.synthetic.error = String(error); }
    if (typeof swaps["fur-russian-twist"] !== "undefined") {
      const list = swaps["fur-russian-twist"];
      const ball = list.find(o => o.name === "Standing medicine-ball chop");
      const fallback = list.find(o => o.weighted === false && /Standing trunk rotation/.test(o.name));
      out.furnace = {ball:ball && {weighted:ball.weighted,perHand:ball.perHand,low:ball.low,medBall:ball.medBall},
        fallback:!!fallback, bodyweightFallback:list.some(o => o.weighted === false)};
    }
    return out;
  })())`, ctx));

  samples[file] = data;
  if (data.rawGoblet.length) fail("goblet", file, data.rawGoblet.slice(0, 3).join(" | "));
  if (data.rawMB.length) fail("medicine-ball", file, data.rawMB.slice(0, 3).join(" | "));
  if (data.synthetic.error) fail("synthetic", file, data.synthetic.error);
  if (!data.synthetic.goblet || !(data.synthetic.goblet.weighted === true && data.synthetic.goblet.perHand === false && data.synthetic.goblet.perSide === false && data.synthetic.goblet.unit === "reps"))
    fail("synthetic", file, "goblet leak " + JSON.stringify(data.synthetic.goblet));
  if (data.synthetic.goblet && /per\s+(hand|side)/i.test(data.synthetic.goblet.detail || "")) fail("synthetic", file, "goblet detail leaks: " + data.synthetic.goblet.detail);
  if (!data.synthetic.medball || !(data.synthetic.medball.weighted === true && data.synthetic.medball.perHand === false && data.synthetic.medball.low === 5 && data.synthetic.medball.medBall === true))
    fail("synthetic", file, "medicine-ball metadata " + JSON.stringify(data.synthetic.medball));
  if (data.synthetic.medball && /per\s+hand/i.test(data.synthetic.medball.detail || "")) fail("synthetic", file, "medicine-ball detail leaks: " + data.synthetic.medball.detail);
}
check("all 12 templates: resolved Goblet squat variants are weighted, perHand:false, perSide:false, unit reps, with no per-hand/per-side copy",
  programs.some(file => samples[file].bilateral > 0) &&
  programs.every(file => !samples[file].rawGoblet.some(item => /Goblet squat|Paused goblet|Kettlebell goblet box/.test(item))) &&
  failures.filter(f => f.startsWith("goblet:")).length === 0,
  failures.filter(f => f.startsWith("goblet:")).slice(0, 3).join(" | "));
check("all templates: goblet lunges stay single-implement unilateral and goblet carries never read per hand",
  failures.filter(f => f.startsWith("goblet:") || f.startsWith("control:")).length === 0, "");
check("all templates: medicine-ball lift/chop are weighted single-ball with starter 5 lb, unchanged dose/unit/cues; throws stay unweighted",
  failures.filter(f => f.startsWith("medicine-ball:")).length === 0,
  failures.filter(f => f.startsWith("medicine-ball:")).slice(0, 3).join(" | "));
check("templates expose paired-dumbbell per-hand and unilateral controls and keep all goblet lunge checks clean",
  programs.filter(file => samples[file].controls.perHand > 0).length >= 8 &&
  programs.some(file => samples[file].lunge > 0) &&
  failures.filter(f => f.startsWith("goblet:")).length === 0,
  JSON.stringify(Object.fromEntries(programs.map(file => [file, samples[file].controls]))));
check("triphasic medicine-ball chop stays timed (25 sec, unit sec) with 5 lb starter on direct and swapped ball rows; cable/reach options stay unweighted",
  samples["program.js"].rotationChop.length > 0 &&
  samples["program.js"].rotationChop.filter(r => r.medBall === true).every(r => r.unit === "sec" && r.weighted === true && r.low === 5) &&
  samples["program.js"].rotationChop.filter(r => r.medBall !== true).every(r => r.weighted === false) &&
  samples["program.js"].rotationChop.some(r => r.key === "rotation-chop" && r.sets === 2 && r.target === 25) &&
  samples["program.js"].rotationChop.some(r => r.key === "rotation-chop:standing-medicine-ball-lift" && r.sets === 2 && r.target === 25),
  JSON.stringify(samples["program.js"].rotationChop.slice(0, 6)));
check("megan medicine-ball lift keeps reps and its own sets/target with 5 lb starter (never the cable load)",
  samples["program-megan.js"].cableLift.some(r => r.unit === "reps" && r.weighted === true && r.low === 5 && r.medBall === true && r.sets === 2 && r.target === 8),
  JSON.stringify(samples["program-megan.js"].cableLift));
check("FURNACE Russian twist: weighted ball chop plus distinct unweighted rotation fallback and bodyweight fallback",
  Object.entries(samples).filter(([file]) => file === "program-furnace.js").every(([, d]) => d.furnace.ball?.weighted === true && d.furnace.ball?.perHand === false && d.furnace.ball?.low === 5 && d.furnace.ball?.medBall === true && d.furnace.fallback && d.furnace.bodyweightFallback),
  JSON.stringify(samples["program-furnace.js"].furnace));
check("Goblet squat canonical technique cue is exact and the leaky synthetic two-dumbbell source is neutralized",
  samples["program.js"].cue === "Hold one dumbbell at your chest. Sit between your hips, stand tall, and log total reps." &&
  failures.filter(f => f.startsWith("synthetic:")).length === 0,
  failures.filter(f => f.startsWith("synthetic:")).slice(0, 2).join(" | "));

// ---------- Part B: derived volume and history (stats vm) ---------------------
{
  const {run} = loadStats("program.js");
  const rows = JSON.stringify({
    finished:"2026-12-15T12:00:00.000Z",
    sets:{
      "squat:goblet-squat": {0:{load:"40",value:"6",rpe:"7",done:true},1:{load:"40",value:"6",rpe:"7",done:true},2:{load:"40",value:"6",rpe:"7",done:true}}
    }
  });
  const a = run(`const sessions={"0-0":${rows}}; return statsSessionSummary("0-0", sessions["0-0"], statsDefaultContext());`);
  check("volume: 40 lb x 6 goblet = 240/set, 720 for three sets (no x2)", a.exercises["squat:goblet-squat"].tonnage === 720, String(a.exercises["squat:goblet-squat"].tonnage));
  const timedRows = JSON.stringify({finished:"2026-12-15T12:00:00.000Z",sets:{
    "rotation-chop": {0:{value:"25",rpe:"6",done:true},1:{value:"25",rpe:"6",done:true}},
    "rotation-chop:standing-medicine-ball-lift": {0:{load:"8",value:"25",rpe:"6",done:true}}
  }});
  const t = run(`const sessions={"0-2":${timedRows}}; return statsSessionSummary("0-2", sessions["0-2"], statsDefaultContext());`);
  check("volume: timed medicine-ball chop/lift stay timed (3 sets, 75 sec) and never enter tonnage",
    t.timed.sets === 3 && t.timed.seconds === 75 && !t.exercises["rotation-chop"].tonnage &&
    !t.exercises["rotation-chop:standing-medicine-ball-lift"].tonnage && t.tonnage === 0,
    JSON.stringify({timed:t.timed,tonnage:t.tonnage}));
  const legacy = JSON.stringify({finished:"2026-12-10T12:00:00.000Z",sets:{"rotation-chop:standing-medicine-ball-lift":{0:{value:"25",rpe:"6",done:true}}}});
  const b = run(`const sessions={"0-2":${legacy}}; return statsSessionSummary("0-2", sessions["0-2"], statsDefaultContext());`);
  check("history: old loadless medicine-ball row still counts as a completed timed set (25 sec), no zero/Nan weight",
    b.completedSets === 1 && b.timed.sets === 1 && b.timed.seconds === 25 && b.tonnage === 0, JSON.stringify({sets:b.completedSets,timed:b.timed}));
  const step = JSON.stringify({finished:"2026-12-11T12:00:00.000Z",sets:{"step-up:goblet-reverse-lunge":{0:{load:"20",value:"6",rpe:"7",done:true}}}});
  const c = run(`const sessions={"0-2":${step}}; return statsSessionSummary("0-2", sessions["0-2"], statsDefaultContext());`);
  check("volume: goblet reverse lunge one-implement unilateral row = 20 x 6 = 120, never doubled",
    c.exercises["step-up:goblet-reverse-lunge"].tonnage === 120, String(c.exercises["step-up:goblet-reverse-lunge"].tonnage));
}
{
  const {run} = loadStats("program-megan.js");
  const record = JSON.stringify({finished:"2026-12-12T12:00:00.000Z",sets:{
    "goblet-squat": {0:{load:"40",value:"6",rpe:"7",done:true},1:{load:"40",value:"6",rpe:"7",done:true},2:{load:"40",value:"6",rpe:"7",done:true}},
    "cable-lift:standing-medicine-ball-lift": {0:{load:"8",value:"8",rpe:"7",done:true}},
    "cable-lift": {0:{load:"70",value:"8",rpe:"7",done:true}}
  }});
  const m = run(`const sessions={"0-2":${record}}; return statsSessionSummary("0-2", sessions["0-2"], statsDefaultContext());`);
  check("megan volume: direct goblet 720; medicine-ball lift 8x8=64 single ball; cable lift 70x8=560 stays its own key",
    m.exercises["goblet-squat"].tonnage === 720 && m.exercises["cable-lift:standing-medicine-ball-lift"].tonnage === 64 &&
    m.exercises["cable-lift"].tonnage === 560, JSON.stringify({g:m.exercises["goblet-squat"].tonnage,mb:m.exercises["cable-lift:standing-medicine-ball-lift"].tonnage,cable:m.exercises["cable-lift"].tonnage}));
  const legacy = JSON.stringify({finished:"2026-12-09T12:00:00.000Z",sets:{"cable-lift:standing-medicine-ball-lift":{0:{value:"8",rpe:"7",done:true}}}});
  const old = run(`const sessions={"0-2":${legacy}}; return statsSessionSummary("0-2", sessions["0-2"], statsDefaultContext());`);
  check("history: old loadless rep-based medicine-ball row is not zero/Nan tonnage and still counts as a completed set",
    old.completedSets === 1 && old.tonnage === 0 && old.exercises["cable-lift:standing-medicine-ball-lift"].sets.length === 1,
    JSON.stringify({sets:old.completedSets,tonnage:old.tonnage}));
}

// ---------- Part C: real built app in jsdom -----------------------------------
const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
const workerSource = await readFile(SOURCE_DIR + "dist/server/index.js", "utf8");
const {default: worker} = await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"));
const schema = await readFile(SOURCE_DIR + "drizzle/0000_training_logs.sql", "utf8");
const database = new DatabaseSync(":memory:");
database.exec(schema);
const env = {
  DB: {prepare(sql) {
    const statement = database.prepare(sql);
    const wrap = values => ({first: async () => statement.get(...values), run: async () => statement.run(...values), all: async () => ({results: statement.all(...values)})});
    return {bind: (...values) => wrap(values), ...wrap([])};
  }},
  APP_PIN: "jason-test-pin", MEGAN_PIN: "megan-test-pin", RPE_PIN: "rpe-test-pin", SESSION_SECRET: "load-semantics-secret"
};
const port = 8831, origin = "http://127.0.0.1:" + port;
const server = createServer(async (incoming, outgoing) => {
  try {
    const method = incoming.method;
    const body = method === "GET" || method === "HEAD" ? undefined : Readable.toWeb(incoming);
    const request = new Request(new URL(incoming.url, origin), {method, headers: new Headers(incoming.headers), body, duplex: "half"});
    const response = await worker.fetch(request, env);
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) { outgoing.writeHead(500); outgoing.end(String(error)); }
});
await new Promise(resolve => server.listen(port, "127.0.0.1", resolve));

async function signin(pin) {
  const response = await fetch(origin + "/signin", {method: "POST", headers: {"Content-Type": "application/x-www-form-urlencoded"}, body: new URLSearchParams({pin}), redirect: "manual"});
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
}
function browserFetch(cookie, window) {
  const nodeFetch = globalThis.fetch, nodeClone = globalThis.structuredClone;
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
    return nodeFetch(url, {...init, headers});
  };
}
async function loadApp(cookie) {
  const html = await (await globalThis.fetch(origin + "/", {headers: {Cookie: cookie}})).text();
  const dom = new JSDOM(html, {
    url: origin + "/", resources: "usable", runScripts: "dangerously", pretendToBeVisual: true,
    beforeParse(window) { browserFetch(cookie, window); }
  });
  await until(() => dom.window.document.querySelector("#view") && (
    dom.window.document.querySelector("#view .set-card") ||
    dom.window.document.querySelector("#start-workout") ||
    dom.window.document.querySelector("[data-rpe-deploy]")), 10000);
  return dom;
}
async function deployIfAsked(dom) {
  const doc = dom.window.document;
  if (doc.querySelector(".exercise")) return true;
  openDetailedPreflight(doc);
  for (const [question, value] of [["workday", 1], ["energy", 10], ["soreness", 1]])
    doc.querySelector(`[data-rpe-checkin='${question}'][data-value='${value}']`)?.click();
  doc.querySelector("[data-rpe-deploy]")?.click();
  return until(() => doc.querySelector(".exercise"), 8000);
}
const cardHTML = card => card?.textContent ?? "";

try {
  const jason = await signin("jason-test-pin");

  // --- TUT: the pictured 3x6 RPE<=7 goblet squat at 40 lb total ---------------
  const station = await (await fetch(origin + "/members", {headers: {Cookie: jason}})).text();
  const created = await (await fetch(origin + "/members", {
    method: "POST", headers: {"Content-Type": "application/x-www-form-urlencoded", Cookie: jason},
    body: new URLSearchParams({action: "create", name: "Load Semantics TUT", program: "tut"}), redirect: "manual"
  })).text();
  const tutPin = created.match(/<strong>(\d{6})<\/strong>/)?.[1];
  check("ui: created a TUT member page for the goblet squat check", !!tutPin && /TUT|PULSE/i.test(station + created), tutPin ? "" : "no pin");
  const tutCookie = await signin(tutPin);
  await httpFixture(origin).authorized(tutCookie,"/api/screening", {
    method: "POST", headers: {"Content-Type": "application/json", Cookie: tutCookie, Origin: origin},
    body: JSON.stringify({birthYear: 1990, underage: false, answers: [false, false, false, false, false, false, false], attested: true})
  },"account");
  const tut = await loadApp(tutCookie);
  const tutWin = tut.window, tutDoc = tutWin.document;
  tutWin.eval(`state.week=6; state.day=0;
    state.sessions["6-0"]={sets:{},note:"",band:"mid"};
    state.sessions["5-0"]={finished:"2026-12-15T12:00:00.000Z",sets:{"tut-goblet":{0:{load:"40",value:"6",rpe:"7",done:true}}},note:"",band:"mid"};
    persist(); render();`);
  await deployIfAsked(tut);
  if (tutWin.eval(`state.sessions["6-0"]?.band`) !== "mid") {
    tutWin.eval(`state.sessions["6-0"]=Object.assign(state.sessions["6-0"]??{sets:{},note:""},{band:"mid"}); persist(); render();`);
  }
  const gobletCard = tutDoc.querySelector('[data-row-log-key="tut-goblet"][data-row-set="0"]');
  const gobletText = cardHTML(gobletCard);
  const tutFacts = gobletCard ? JSON.parse(tutWin.eval(`(() => {
    const card=document.querySelector('[data-row-log-key="tut-goblet"][data-row-set="0"]');
    const ex=cgaCardExercise(card);
    return JSON.stringify({name:ex.name,weighted:ex.weighted,perHand:ex.perHand,perSide:ex.perSide,unit:ex.unit,sets:ex.sets,target:ex.target,cap:ex.cap,
      hero:card.querySelector(".cga-live-weight strong")?.textContent.trim(),
      hint:card.querySelector(".load-hint")?.textContent.trim(),
      placeholder:card.querySelector('input[data-field="load"]')?.getAttribute("placeholder"),
      loadValue:card.querySelector('input[data-field="load"]')?.value,
      prescription:card.querySelector(".set-prescription")?.textContent.trim(),
      cue:(card.querySelector("details.technique")?.textContent??"").trim()});
  })()`)) : null;
  check("ui TUT: 3x6 RPE<=7 Goblet squat is weighted, bilateral, reps, 40 lb total, editable weight input (not BW)",
    !!gobletCard && tutFacts.weighted === true && tutFacts.perHand === false && tutFacts.perSide === false && tutFacts.unit === "reps" &&
    tutFacts.sets === 3 && tutFacts.target === 6 && tutFacts.cap === 7 && tutFacts.hero === "40 lb" &&
    /3 sets × 6 reps/.test(gobletText) && /Target · 6 reps/.test(tutFacts.prescription) && !!tutDoc.querySelector('[data-row-log-key="tut-goblet"][data-row-set="0"] input[data-field="load"]') &&
    !/BW/.test(gobletCard.querySelector(".log-row")?.textContent ?? "") && !/per hand|per side/i.test(gobletText),
    JSON.stringify(tutFacts));
  check("ui TUT: technique cue is the canonical one-dumbbell bilateral cue; prior 40 lb history is untouched",
    tutFacts?.cue.includes("Hold one dumbbell at your chest. Sit between your hips, stand tall, and log total reps.") &&
    tutWin.eval(`state.sessions["5-0"].sets["tut-goblet"][0].load`) === "40",
    tutFacts?.cue.slice(-120));
  if (gobletCard) {
    const load = gobletCard.querySelector('input[data-field="load"]');
    load.value = "45";
    load.dispatchEvent(new tutWin.Event("input", {bubbles: true}));
    check("ui TUT: the weight is editable; changing it does not imply a second dumbbell and the stored prior load stays 40",
      tutWin.eval(`state.sessions["5-0"].sets["tut-goblet"][0].load`) === "40" && load.value === "45" && !/per hand|per side/i.test(gobletCard.textContent));
    load.value = "40";
    load.dispatchEvent(new tutWin.Event("input", {bubbles: true}));
    const reps = gobletCard.querySelector('input[data-field="value"]');
    const rpe = gobletCard.querySelector('input[data-field="rpe"]');
    reps.value = "6"; reps.dispatchEvent(new tutWin.Event("input", {bubbles: true}));
    rpe.value = "7"; rpe.dispatchEvent(new tutWin.Event("input", {bubbles: true}));
    gobletCard.querySelector("[data-next-set]").click();
    await until(() => tutDoc.querySelector('[data-row-log-key="tut-goblet"][data-row-set="0"]')?.classList.contains("recorded"), 3000);
    const next = tutDoc.querySelector('[data-row-log-key="tut-goblet"][data-row-set="1"]');
    check("ui TUT: completing set 1 at 40 lb x 6 @ RPE 7 logs total load and set 2 stays total 40 lb with no per-hand/per-side copy",
      /40 lb/.test(gobletCard.textContent) && next && /40 lb/.test(next.querySelector(".cga-live-weight strong")?.textContent ?? "") &&
      !/per hand|per side/i.test(next.textContent),
      next?.querySelector(".cga-live-weight strong")?.textContent);
  }
  // Unilateral control on TUT: goblet reverse lunge stays reps/side, single implement.
  const tutRev = tutDoc.querySelector('[data-row-log-key="tut-revlunge"]') ? true : false;
  if (tutRev) {
    tutWin.eval(`state.sessions["6-0"]={sets:{},note:"",band:"mid",swaps:{"tut-revlunge":"tut-revlunge:goblet-reverse-lunge"}}; persist(); render();`);
    await deployIfAsked(tut);
    const lungeCard = tutDoc.querySelector('[data-row-log-key="tut-revlunge:goblet-reverse-lunge"][data-row-set="0"]');
    const lungeFacts = lungeCard ? JSON.parse(tutWin.eval(`(() => {
      const card=document.querySelector('[data-row-log-key="tut-revlunge:goblet-reverse-lunge"][data-row-set="0"]');
      const ex=cgaCardExercise(card);
      return JSON.stringify({name:ex.name,weighted:ex.weighted,perHand:ex.perHand,perSide:ex.perSide,unit:ex.unit,
        valueLabel:card.querySelector('input[data-field="value"]')?.closest("label")?.textContent.trim(),
        hero:card.querySelector(".cga-live-weight strong")?.textContent.trim(),text:card.textContent});
    })()`)) : null;
    check("ui TUT: Goblet reverse lunge is single-implement, genuinely unilateral (reps per side) and never per hand",
      !!lungeCard && lungeFacts.name === "Goblet reverse lunge" && lungeFacts.weighted === true && lungeFacts.perHand === false &&
      lungeFacts.perSide === true && lungeFacts.unit === "reps/side" && /reps per side/i.test(lungeFacts.valueLabel ?? "") &&
      /per side/i.test(lungeFacts.text) && !/per hand/i.test(lungeFacts.text),
      JSON.stringify(lungeFacts));
  }
  tutWin.close();

  // --- Triphasic: medicine-ball lift/chop, history, fatigue, bench control ---
  const tri = await loadApp(jason);
  const triWin = tri.window, triDoc = triWin.document;
  triWin.eval(`state.week=0; state.day=2;
    state.sessions["1-2"]={finished:"2026-12-15T12:00:00.000Z",sets:{"rotation-chop":{0:{load:"100",value:"25",rpe:"6",done:true}}},note:""};
    state.sessions["0-2"]={sets:{},note:"",swaps:{"rotation-chop":"rotation-chop:standing-medicine-ball-lift"}};
    persist(); render();`);
  await deployIfAsked(tri);
  const mbCard = triDoc.querySelector('[data-row-log-key="rotation-chop:standing-medicine-ball-lift"][data-row-set="0"]');
  const mbFacts = mbCard ? JSON.parse(triWin.eval(`(() => {
    const card=document.querySelector('[data-row-log-key="rotation-chop:standing-medicine-ball-lift"][data-row-set="0"]');
    const ex=cgaCardExercise(card);
    return JSON.stringify({name:ex.name,weighted:ex.weighted,perHand:ex.perHand,medBall:ex.medBall,unit:ex.unit,sets:ex.sets,target:ex.target,low:ex.low,
      hero:card.querySelector(".cga-live-weight strong")?.textContent.trim(),
      hint:card.querySelector(".load-hint")?.textContent.trim(),
      placeholder:card.querySelector('input[data-field="load"]')?.getAttribute("placeholder"),
      prescription:card.querySelector(".set-prescription")?.textContent.trim(),
      timer:card.querySelector("[data-set-timer]")?.dataset.target ?? null,
      detail:(card.querySelector("details.technique")?.textContent??"").trim(),text:card.textContent});
  })()`)) : null;
  check("ui triphasic: Standing medicine-ball lift (25-sec set) shows editable 5 lb total weight, never BW, never the cable/slot 100 lb, keeps 2x25 sec and timer",
    !!mbCard && mbFacts.weighted === true && mbFacts.perHand === false && mbFacts.medBall === true && mbFacts.unit === "sec" &&
    mbFacts.sets === 2 && mbFacts.target === 25 && mbFacts.hero === "5 lb" && mbFacts.placeholder === "~5" &&
    mbFacts.timer === "25" && /2 sets × 25 sec/.test(mbFacts.text) && /Target · 25 sec/.test(mbFacts.prescription) && /try ~5 lb/.test(mbFacts.hint) &&
    /Log seconds per side/.test(mbFacts.detail) && !/per hand|BW|\breps\b/.test(mbFacts.text),
    JSON.stringify(mbFacts));
  if (mbCard) {
    const set = (field, value) => { const input = mbCard.querySelector(`input[data-field="${field}"]`); input.value = value; input.dispatchEvent(new triWin.Event("input", {bubbles: true})); };
    set("load", "8"); set("value", "25"); set("rpe", "6");
    mbCard.querySelector("[data-next-set]").click();
    await until(() => triDoc.querySelector('[data-row-log-key="rotation-chop:standing-medicine-ball-lift"][data-row-set="0"]')?.classList.contains("recorded"), 3000);
    const stored = triWin.eval(`JSON.parse(localStorage.getItem("triphasic-training-journal-v2:jason")||"{}").state?.sessions?.["0-2"]?.sets?.["rotation-chop:standing-medicine-ball-lift"]?.[0]?.load`);
    triWin.eval("render()");
    await deployIfAsked(tri);
    const mbCard2 = triDoc.querySelector('[data-row-log-key="rotation-chop:standing-medicine-ball-lift"][data-row-set="0"]');
    const mbNext = triDoc.querySelector('[data-row-log-key="rotation-chop:standing-medicine-ball-lift"][data-row-set="1"]');
    check("ui triphasic: editing load to 8 lb and completing the 25-sec set stores 8 lb, shows it in the set summary, and set 2 stays total load (no per hand, no 100 lb)",
      stored === "8" && /8 lb/.test(mbCard2?.textContent ?? "") && mbNext &&
      !/per hand/.test(mbNext.textContent) && !/100 lb/.test(mbNext.querySelector(".cga-live-weight")?.textContent ?? "") &&
      (mbNext.querySelector(".cga-live-weight strong")?.textContent ?? "") === "8 lb",
      `stored=${stored} next=${mbNext?.querySelector(".cga-live-weight strong")?.textContent}`);
  }
  // Direct half-kneeling medicine-ball chop: weighted 5 lb starter, 2x25 sec.
  triWin.eval(`state.sessions["0-2"]={sets:{},note:""}; state.week=0; state.day=2; persist(); render();`);
  await deployIfAsked(tri);
  const directMb = triDoc.querySelector('[data-row-log-key="rotation-chop"][data-row-set="0"]');
  const directFacts = directMb ? JSON.parse(triWin.eval(`(() => {
    const card=document.querySelector('[data-row-log-key="rotation-chop"][data-row-set="0"]');
    const ex=cgaCardExercise(card);
    return JSON.stringify({name:ex.name,weighted:ex.weighted,unit:ex.unit,sets:ex.sets,target:ex.target,low:ex.low,
      hero:card.querySelector(".cga-live-weight strong")?.textContent.trim(),
      placeholder:card.querySelector('input[data-field="load"]')?.getAttribute("placeholder"),
      prescription:card.querySelector(".set-prescription")?.textContent.trim(),text:card.textContent});
  })()`)) : null;
  check("ui triphasic: direct Half-kneeling medicine-ball chop is weighted with 5 lb starter and keeps 2x25 sec",
    !!directMb && directFacts.name === "Half-kneeling medicine-ball chop" && directFacts.weighted === true && directFacts.unit === "sec" &&
    directFacts.sets === 2 && directFacts.target === 25 && directFacts.low === 5 && directFacts.hero === "5 lb" &&
    directFacts.placeholder === "~5" && /2 sets × 25 sec/.test(directFacts.text) && /Target · 25 sec/.test(directFacts.prescription) &&
    !/per hand|BW|\breps\b/.test(directFacts.text), JSON.stringify(directFacts));

  // Historical loadless medicine-ball row remains reviewable, not NaN / not dropped.
  const historyCheck = JSON.parse(triWin.eval(`(() => {
    const record={finished:"2026-12-08T12:00:00.000Z",sets:{"rotation-chop:standing-medicine-ball-lift":{0:{value:"25",rpe:"6",done:true}}}};
    state.sessions["2-2"]=record;
    const html=workoutLogHTML("2-2",record);
    const ex={...getSession(2,2,{sets:{}}).exercises.find(e=>e.id==="rotation-chop"),weighted:true,medBall:true,perHand:false};
    return JSON.stringify({html,loadlessDone:setRecorded(ex,{value:"25",rpe:"6",done:true}),
      draftNoLoad:setRecorded(ex,{value:"25",rpe:"6"}),
      summary:resultHTML(ex,0,{value:"25",rpe:"6",done:true})});
  })()`));
  check("history: legacy loadless completed medicine-ball row shows 'weight Not recorded' (no NaN) and still counts as complete; an unfinished draft without load does not",
    historyCheck.loadlessDone === true && historyCheck.draftNoLoad === false &&
    historyCheck.html.includes("Standing medicine-ball lift") && historyCheck.html.includes("weight Not recorded") &&
    !/NaN/.test(historyCheck.html) && /weight Not recorded/.test(historyCheck.summary),
    JSON.stringify(historyCheck).slice(0, 260));

  // Exact-key history isolation: a heavy original cable/other row never seeds the swapped movement.
  const triMeganHistory = JSON.parse(triWin.eval(`(() => {
    const c=document.createElement("div");
    c.innerHTML=logRow({...getSession(0,2,{sets:{}}).exercises.find(e=>e.id==="rotation-chop"),logKey:"rotation-chop:standing-medicine-ball-lift",name:"Standing medicine-ball lift",weighted:true,perHand:false,medBall:true,unit:"sec",sets:2,target:25,low:5,detail:"Use a light ball. Log seconds per side. Rest 45–60 sec."},0);
    return JSON.stringify({text:c.textContent,hero:c.querySelector(".cga-live-weight strong")?.textContent.trim(),
      placeholder:c.querySelector('input[data-field="load"]')?.getAttribute("placeholder")});
  })()`));
  check("history isolation: swapped medicine-ball lift ignores the 100 lb rotation-chop row (recommended 5 lb, placeholder ~5)",
    triMeganHistory.hero === "5 lb" && triMeganHistory.placeholder === "~5" && !/100 lb/.test(triMeganHistory.text),
    JSON.stringify(triMeganHistory).slice(0, 160));

  // Fatigue path: perHand flag must come from the performed movement, never the slot id.
  triWin.eval(`(() => {
    const row={load:"200",value:"3",rpe:"9",done:true};
    const lunge={load:"20",value:"6",rpe:"9",done:true};
    state.sessions["0-2"]={sets:{deadlift:{0:row,1:row,2:row,3:row},"step-up:goblet-reverse-lunge":{0:lunge}},note:"",swaps:{"step-up":"step-up:goblet-reverse-lunge"}};
    state.week=0; state.day=2; persist(); render();
  })()`);
  await deployIfAsked(tri);
  triWin.eval("cgaApplyWorkoutFocus && cgaApplyWorkoutFocus(false)");
  await sleep(50);
  const fatigueNext = triDoc.querySelector('[data-row-log-key="step-up:goblet-reverse-lunge"][data-row-set="1"]');
  const fatigueFacts = fatigueNext ? JSON.parse(triWin.eval(`(() => {
    const card=document.querySelector('[data-row-log-key="step-up:goblet-reverse-lunge"][data-row-set="1"]');
    const ex=cgaCardExercise(card);
    return JSON.stringify({name:ex.name,perHand:ex.perHand,perSide:ex.perSide,weighted:ex.weighted,
      hint:card.querySelector(".load-hint")?.textContent.trim(),
      hero:card.querySelector(".cga-live-weight strong")?.textContent.trim(),text:card.textContent});
  })()`)) : null;
  check("ui fatigue path: goblet reverse lunge on a per-hand step-up slot is adjusted as total load, never 'per hand'",
    !!fatigueNext && fatigueFacts.name === "Goblet reverse lunge" && fatigueFacts.perHand === false && fatigueFacts.perSide === true &&
    /fatigue/i.test(fatigueFacts.hint) && !/per hand/i.test(fatigueFacts.hint) && !/per hand/i.test(fatigueFacts.hero) &&
    /per hand|per side/i.test(fatigueNext.textContent) ? !/per hand/i.test(fatigueNext.textContent) : true,
    JSON.stringify(fatigueFacts));

  // Real two-dumbbell bench press control still displays per hand.
  triWin.eval(`state.sessions["0-0"]={finished:"2026-12-15T12:00:00.000Z",sets:{"incline-db:flat-dumbbell-bench-press":{0:{load:"40",value:"8",rpe:"6",done:true}}},note:""};
    state.sessions["0-0"].finished=undefined;
    state.sessions["0-0"]={sets:{},note:"",swaps:{"incline-db":"incline-db:flat-dumbbell-bench-press"}};
    state.week=0; state.day=0; persist(); render();`);
  await deployIfAsked(tri);
  const benchCard = triDoc.querySelector('[data-row-log-key="incline-db:flat-dumbbell-bench-press"][data-row-set="0"]');
  const benchFacts = benchCard ? JSON.parse(triWin.eval(`(() => {
    const card=document.querySelector('[data-row-log-key="incline-db:flat-dumbbell-bench-press"][data-row-set="0"]');
    const ex=cgaCardExercise(card);
    return JSON.stringify({name:ex.name,perHand:ex.perHand,unit:ex.unit,
      hint:card.querySelector(".load-hint")?.textContent.trim(),hero:card.querySelector(".cga-live-weight strong")?.textContent.trim(),text:card.textContent});
  })()`)) : null;
  check("control ui: two-dumbbell Flat dumbbell bench press still displays per hand",
    !!benchCard && benchFacts.perHand === true && /per hand/i.test(benchFacts.text), JSON.stringify(benchFacts).slice(0, 220));
  triWin.close();
} finally {
  server.close();
}

const failed = results.filter(r => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) { console.log("FAILED: " + failed.map(r => r.name).join(" | ")); process.exit(1); }

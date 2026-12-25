import { openDetailedPreflight } from "./preflight-test-helpers.mjs";
// Exercise demo videos — Jason's STANDING RULE (2026-12-14): every exercise
// on every template, current and future, opens a demonstration video when
// the member taps it. Replaces the "Show me how" photo book.
//
// Part A (vm): every pinned demo is a well-formed YouTube id, a pinned
//   exercise links to its own video (never search results) and opens in
//   the in-app pop-up player; an unpinned name reports an unavailable demo locally. Every Alternatives option, unload-week swap
//   and conditioning plan name in the source is pinned (Jason, 2026-12-14:
//   a specific demo for every exercise, no descriptions, no search).
// Part B (built worker, HTTP): the shell loads exercise-videos.js before
//   app.js; the old photo book files are gone.
// Part C (jsdom, real app): Jason's, Megan's and EVERY template offered
//   on the member station — read from the station itself, so a template
//   added later is checked with no edit here — signs in, deploys every
//   day of EVERY week, and on every day every exercise renders as a video
//   link to its own pinned demo (the h3 name, or each drill h4 in a grouped
//   block), every Alternatives option carries a Watch how link, and no
//   photo toggle or library photo remains.
//
// Run: node exercise-videos.check.mjs   (exit code 0 = all checks passed)
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync, existsSync } from "node:fs";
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
// Long JSDOM audits open many local keep-alive sockets to the fixture server;
// retry a transient reset/refused socket without weakening any assertion.
async function stableFetch(...args) {
  for (let attempt = 0; ; attempt++) {
    try { return await fetch(...args); }
    catch (error) {
      const code = error?.cause?.code ?? error?.code;
      if (attempt < 4 && ["ECONNRESET", "ECONNREFUSED", "EPIPE"].includes(code)) { await sleep(100 * (attempt + 1)); continue; }
      throw error;
    }
  }
}

// ---------- Part A ----------
const ctx = vm.createContext({ URLSearchParams });
vm.runInContext(readFileSync(WEB + "exercise-videos.js", "utf8") +
  ";globalThis.__v = { exerciseVideoURL, exerciseVideoLink, exerciseVideoEmbedURL, exerciseVideoButtonHTML, pinnedExerciseVideos, cgaOriginalDemos, cgaPhotoDemonstrations, cgaPhotorealDemos, exerciseInlineDemoHTML, cgaDemoPlaceholders, brandedDemoBlocklist, exerciseDemoHeld };", ctx);
const { exerciseVideoURL, exerciseVideoLink, exerciseVideoEmbedURL, exerciseVideoButtonHTML, pinnedExerciseVideos, cgaOriginalDemos, cgaPhotoDemonstrations, cgaPhotorealDemos, exerciseInlineDemoHTML, cgaDemoPlaceholders, brandedDemoBlocklist, exerciseDemoHeld } = ctx.__v;
const pins = Object.entries(pinnedExerciseVideos);
const isPinned = name => Object.prototype.hasOwnProperty.call(pinnedExerciseVideos, name);
const hasDemo = name => Object.hasOwn(cgaPhotoDemonstrations,name);
const legacyContext=vm.createContext({URLSearchParams});
vm.runInContext(readFileSync(WEB+"exercise-videos.js","utf8").replace(/\/\* CGA_GENERATED_GUIDES_BEGIN \*\/[\s\S]*?\/\* CGA_GENERATED_GUIDES_END \*\//,"").replace(/const cgaPhotorealDemos = Object\.freeze\(\{[\s\S]*?\}\);/,"const cgaPhotorealDemos = Object.freeze({});") + ";globalThis.__legacy={exerciseVideoURL,exerciseVideoLink,exerciseVideoEmbedURL};",legacyContext);
const legacy=legacyContext.__legacy;
check("(a) no known placeholders remain; all original names map to a real local demo",
  cgaDemoPlaceholders.size===0 && Object.keys(cgaOriginalDemos).length>=6 &&
  Object.entries(cgaOriginalDemos).every(([name,slug])=>legacy.exerciseVideoURL(name)==="/cga-demo-"+slug+".mp4" &&
    legacy.exerciseVideoLink(name).includes('data-video-local="'+slug+'"') && !legacy.exerciseVideoLink(name).includes("youtube.")));
check("(a) trademark sweep: known blocked FitnessBlender demo ids are not pinned",
  !pins.some(([,pin]) => brandedDemoBlocklist.includes(pin.split("@")[0])),
  `${pins.length} pins, ${cgaDemoPlaceholders.size} CGA placeholders`);
check("(a) every pinned demo is a YouTube video id (optionally @start seconds)",
  pins.length > 0 && pins.every(([, pin]) => /^[A-Za-z0-9_-]{11}(@\d+)?$/.test(pin)),
  pins.filter(([, pin]) => !/^[A-Za-z0-9_-]{11}(@\d+)?$/.test(pin)).slice(0, 3).map(p => p.join("=")).join(", "));
{
  const [name, pin] = pins.find(([n, p]) => !p.includes("@") && !Object.hasOwn(cgaOriginalDemos,n)) ?? ["", ""];
  check("(a) a pinned exercise links to its own video, never search results",
    legacy.exerciseVideoURL(name) === "https://www.youtube.com/watch?v=" + pin);
  check("(a) a pinned exercise opens in the in-app player (youtube-nocookie embed, muted autoplay, inline)",
    legacy.exerciseVideoLink(name).includes(`data-video-id="${pin}"`) &&
    legacy.exerciseVideoEmbedURL(name).startsWith("https://www.youtube-nocookie.com/embed/" + pin + "?") &&
    /autoplay=1/.test(legacy.exerciseVideoEmbedURL(name)) && /mute=1/.test(legacy.exerciseVideoEmbedURL(name)) && /playsinline=1/.test(legacy.exerciseVideoEmbedURL(name)));
  const started = pins.find(([n, p]) => p.includes("@") && !Object.hasOwn(cgaOriginalDemos,n));
  if (started) check("(a) a demo pinned with @start begins at that second",
    legacy.exerciseVideoURL(started[0]).endsWith("&t=" + started[1].split("@")[1] + "s") &&
    legacy.exerciseVideoEmbedURL(started[0]).includes("start=" + started[1].split("@")[1]));
}
check("(a) unknown exercise never generates a YouTube search or watch URL",
  !isPinned("Zz harness-only lift (30 s)") &&
  exerciseVideoURL("Zz harness-only lift (30 s)") === null &&
  exerciseVideoLink("Zz harness-only lift").includes('data-demo-unavailable="true"') &&
  !exerciseVideoLink("Zz harness-only lift").includes("youtube.com"));
check("(a) the link escapes the name",
  exerciseVideoLink("A <b> lift").includes("A &lt;b&gt; lift"));
check("(a) FURNACE's tier circuits (not single exercises) carry no demo button",
  exerciseVideoButtonHTML("HIGH tier — 20-minute circuit") === "" &&
  exerciseVideoButtonHTML("MID tier — 15-minute circuit") === "" &&
  exerciseVideoButtonHTML("LOW tier — 10-minute circuit") === "");

// Every name a member can be shown outside week-by-week rendering:
// every Alternatives option, every unload-week swap, every conditioning
// plan in the source.
{
  const swapCtx = vm.createContext({});
  vm.runInContext(readFileSync(WEB + "swaps.js", "utf8") + ";globalThis.__s = swaps;globalThis.__challenges = rpeChallengeSwaps;", swapCtx);
  const altNames = new Set(Object.values(swapCtx.__s).flatMap(list => Array.isArray(list) ? list.map(a => a.name) : []));
  const challengeNames = new Set(Object.values(swapCtx.__challenges).flatMap(list => list.map(a => a.name)));
  const unloadSrc = readFileSync(WEB + "unload.js", "utf8");
  const unloadNames = new Set([...unloadSrc.matchAll(/"[a-z0-9-]+":\s*"([^"]+)"/g)].map(m => m[1]));
  const planNames = new Set();
  for (const file of ["engine.js", "conditioning.js", ...readdirSync(WEB).filter(f => /^program.*\.js$/.test(f))])
    for (const m of readFileSync(WEB + file, "utf8").matchAll(/\["([A-Z][^"]{2,70})",\s*\d+,\s*\d+,/g))
      if (!["HIGH tier — 20-minute circuit", "MID tier — 15-minute circuit", "LOW tier — 10-minute circuit"].includes(m[1])) planNames.add(m[1]);
  for (const [label, set] of [["Alternatives option", altNames], ["adaptive RPE challenge", challengeNames], ["unload-week swap", unloadNames], ["conditioning plan", planNames]]) {
    const missing = [...set].filter(name => !hasDemo(name));
    check(`(a) every ${label} has a pinned demo (${set.size} names)`, set.size > 0 && missing.length === 0,
      missing.length ? `${missing.length} missing: ${missing.slice(0, 6).join(", ")}` : "");
  }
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
  } },
  APP_PIN: JASON_PIN, MEGAN_PIN, RPE_PIN, SESSION_SECRET: "video-test-secret"
};
const port = 8823, origin = "http://127.0.0.1:" + port;
const server = createServer(async (incoming, outgoing) => {
  try {
    // Photoreal reels/posters are not inlined into the preview bundle
    // (scripts/build.mjs); serve the exact decoded media/ files from disk,
    // mirroring local-preview.mjs and the production Workers Assets route.
    const pathname = new URL(incoming.url, origin).pathname;
    if ((incoming.method === "GET" || incoming.method === "HEAD") &&
        /^\/cga-photoreal-[a-z0-9-]+\.(mp4|webp)$/.test(pathname)) {
      const bytes = await readFile(SOURCE_DIR + "media/" + pathname.slice(1));
      const type = pathname.endsWith(".mp4") ? "video/mp4" : "image/webp";
      const range = /^bytes=(\d+)-(\d*)$/.exec(incoming.headers.range ?? "");
      if (range && incoming.method === "GET") {
        const start = Number(range[1]);
        const end = Math.min(range[2] ? Number(range[2]) : bytes.length - 1, bytes.length - 1);
        outgoing.writeHead(206, { "content-type": type, "content-length": end - start + 1,
          "content-range": `bytes ${start}-${end}/${bytes.length}`, "accept-ranges": "bytes" });
        outgoing.end(bytes.subarray(start, end + 1));
      } else {
        outgoing.writeHead(200, { "content-type": type, "content-length": bytes.length, "accept-ranges": "bytes" });
        outgoing.end(incoming.method === "HEAD" ? undefined : bytes);
      }
      return;
    }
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
  const response = await stableFetch(origin + "/signin", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ pin }), redirect: "manual"
  });
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
}
async function loadApp(cookie) {
  const nodeFetch = stableFetch, nodeClone = globalThis.structuredClone;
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
// Fill whatever a template asks for before a day deploys (Tempered's
// bests and weak point), then a strong check-in, the way a member would.
async function deployIfAsked(dom) {
  const doc = dom.window.document;
  if (doc.querySelector(".exercise")) return true;
  openDetailedPreflight(doc);
  for (const [lift, value] of [["squat", 315], ["bench", 225], ["deadlift", 405]]) {
    const input = doc.querySelector(`[data-conj-max="${lift}"]`);
    if (input) { input.value = String(value); input.dispatchEvent(new dom.window.Event("change", { bubbles: true })); }
  }
  doc.querySelector(`[data-conj-weak="deadlift"][data-value="floor"]`)?.click();
  for (const [question, value] of [["workday", 1], ["energy", 10], ["soreness", 1]])
    doc.querySelector(`[data-rpe-checkin='${question}'][data-value='${value}']`)?.click();
  doc.querySelector("[data-rpe-deploy]")?.click();
  return until(() => doc.querySelector(".exercise"), 8000);
}
const GROUP_TITLES = new Set(["French Contrast", "Jump practice"]);
// Every exercise on the page must be its own video link.
function auditDay(doc) {
  const problems = [];
  let exercises = 0;
  const linkOk = (link, label) => {
    if (!link) { problems.push(`${label}: no video link`); return; }
    const name = link.dataset.exerciseVideo;
    exercises++;
    if (exerciseDemoHeld(name)) {
      if (link.dataset.demoUnavailable !== "true" || link.dataset.demoPhoto || link.dataset.videoId || link.dataset.videoLocal || link.dataset.videoPhotoreal) problems.push(name+": held demo exposes media");
    } else if (Object.hasOwn(cgaPhotorealDemos,name)) {
      if (link.dataset.videoPhotoreal !== cgaPhotorealDemos[name] || link.dataset.videoId || link.dataset.videoLocal || link.dataset.demoPhoto) problems.push(`${name}: incorrect photoreal demo`);
    } else if (Object.hasOwn(cgaPhotoDemonstrations,name)) {
      if (link.dataset.demoPhoto !== cgaPhotoDemonstrations[name].slug || link.dataset.videoId || link.dataset.videoLocal) problems.push(`${name}: incorrect static demo`);
    } else problems.push(name+": missing original two-image guide");
    if (link.getAttribute("href") !== (exerciseDemoHeld(name) ? "#demo-unavailable" : exerciseVideoURL(name))) problems.push(`${name}: wrong href ${link.href}`);
    if (link.classList.contains("exercise-video-link") && link.textContent !== name)
      problems.push(`${name}: link text ${link.textContent}`);
    if (label.startsWith("Alternative ") && label !== `Alternative ${name}`) problems.push(`${label}: links to ${name}`);
  };
  for (const section of doc.querySelectorAll("#view .exercise:not(.circuit-score)")) {
    const h3 = section.querySelector("h3");
    const title = h3?.textContent.trim() ?? "";
    if (GROUP_TITLES.has(title)) {
      for (const h4 of section.querySelectorAll("h4")) linkOk(h4.querySelector("a.exercise-video-link"), h4.textContent.trim());
    } else linkOk(h3?.querySelector("a.exercise-video-link"), title || "(untitled exercise)");
  }
  for (const option of doc.querySelectorAll("#view [data-inline-swap]")) {
    if (!option.dataset.inlineSwap) continue; // "Restore …" button
    const name = option.querySelector("strong")?.textContent.trim();
    linkOk(option.closest(".swap-option-cell")?.querySelector("a.howto-video"), `Alternative ${name}`);
  }
  for (const card of doc.querySelectorAll(".set-card")) {
    const name=card.querySelector(".cga-active-exercise-title")?.textContent.trim();
    if (!name || !card.querySelector("[data-next-set]")?.getAttribute("aria-label")?.endsWith(" of "+name)) problems.push("set card missing correct performed exercise title");
    const photo=card.querySelector(".cga-photo-guide");
    if (name && exerciseDemoHeld(name)) {
      const hold=card.querySelector(".cga-demo-placeholder");
      if (!hold || hold.dataset.demoPlaceholder!==name || hold.querySelector("img,iframe,video") || !hold.nextElementSibling?.matches(".log-row")) problems.push(name+": incorrect held demo or logging placement");
    } else if (name && Object.hasOwn(cgaPhotorealDemos,name)) {
      const demo=card.querySelector("details.inline-demo--photoreal");
      if (!demo || demo.dataset.inlineDemo!==name || demo.querySelector("img.inline-demo-poster--photoreal")?.getAttribute("src")!=="/cga-photoreal-"+cgaPhotorealDemos[name]+"-poster.webp" || demo.querySelector("video,iframe")) problems.push(name+": incorrect active photoreal demo");
      const logging=demo?.nextElementSibling;
      if (!logging?.matches(".log-row") || logging.querySelectorAll('input').length<2 || !logging.querySelector("[data-next-set]"))
        problems.push(name+": expected photoreal demo immediately before set logging");
    } else if (name && Object.hasOwn(cgaPhotoDemonstrations,name)) {
      if (!photo || photo.dataset.photoExercise!==name || photo.querySelector("img")?.getAttribute("src")!==exerciseVideoURL(name) || card.querySelector("details.inline-demo")) problems.push(name+": incorrect active photo guide");
      const logging=photo?.nextElementSibling;
      if (!logging?.matches(".log-row") || logging.querySelectorAll('input').length<2 ||
          !logging.querySelector("[data-next-set]") || photo.querySelectorAll(".cga-photo-labels > span").length!==2)
        problems.push(name+": expected two inline poses immediately before set logging");
    } else if(name) problems.push(name+": missing original two-image guide");
  }
  if (doc.querySelector(".howto-toggle, .howto-panel")) problems.push("a Show me how toggle is still rendered");
  if ([...doc.querySelectorAll("img")].some(img => /free-exercise-db|data:image\/svg/.test(img.src)))
    problems.push("a how-to photo is still rendered");
  return { problems, exercises };
}
// Opening a demo: the pop-up player shows that exercise's own video in
// the app, and closing it removes the player (stops the video).
async function auditPlayer(dom) {
  const doc = dom.window.document;
  const link = doc.querySelector("#view a.exercise-video-link[data-video-id], #view a.exercise-video-link[data-video-local], #view a.exercise-video-link[data-demo-photo]");
  if (!link) return "no pinned demo link to open";
  const event = new dom.window.MouseEvent("click", { bubbles: true, cancelable: true, button: 0 });
  link.dispatchEvent(event);
  const dialog = doc.getElementById("demo-player");
  const frame = dialog?.querySelector("iframe,video,.cga-photo-image");
  if (!event.defaultPrevented) return "tapping the demo left the app";
  if (!dialog?.hasAttribute("open") || !frame) return "the pop-up player did not open";
  if (link.dataset.demoPhoto ? frame.tagName!=="IMG" || new URL(frame.src).pathname!==exerciseVideoURL(link.dataset.exerciseVideo) : link.dataset.videoLocal ? frame.tagName!=="VIDEO" || new URL(frame.src).pathname!==exerciseVideoURL(link.dataset.exerciseVideo) : !frame.src.startsWith("https://www.youtube-nocookie.com/embed/" + link.dataset.videoId + "?")) return "the player shows " + frame.src;
  if (dialog.querySelector("h2").textContent !== link.dataset.exerciseVideo) return "the player is titled for another exercise";
  dialog.querySelector("[data-demo-close]").click();
  if (dialog.hasAttribute("open") || dialog.querySelector("iframe,video,.cga-photo-image")) return "Close left the demo open";
  return "";
}
async function auditTemplate(label, cookie) {
  const dom = await loadApp(cookie);
  const doc = dom.window.document;
  const problems = [];
  let exercises = 0, days = 0, weeksSeen = 0, playerProblem = null;
  const weekIds = () => [...new Set([...doc.querySelectorAll("[data-week]")].map(b => b.dataset.week))];
  const queue = weekIds().length ? weekIds() : [null];
  const seen = new Set();
  while (queue.length) {
    const week = queue.shift();
    if (seen.has(week)) continue;
    seen.add(week);
    if (week !== null) { doc.querySelector(`[data-week='${week}']`)?.click(); await sleep(60); }
    for (const w of weekIds()) if (!seen.has(w)) queue.push(w);
    weeksSeen++;
    const dayCount = doc.querySelectorAll(".day[data-day]").length || 1;
    for (let day = 0; day < dayCount; day++) {
      doc.querySelector(`.day[data-day='${day}']`)?.click();
      await sleep(40);
      if (!await deployIfAsked(dom)) { problems.push(`week ${week} day ${day + 1}: no exercises rendered`); continue; }
      // Open every Alternatives fold so its options are audited too.
      for (const fold of [...doc.querySelectorAll("#view [data-swap-fold][aria-expanded='false']")]) {
        doc.querySelector(`#view [data-swap-fold='${fold.dataset.swapFold}'][aria-expanded='false']`)?.click();
        await sleep(5);
      }
      const audit = auditDay(doc);
      days++;
      exercises += audit.exercises;
      problems.push(...audit.problems.map(p => `week ${week} day ${day + 1}: ${p}`));
      if (playerProblem === null) playerProblem = await auditPlayer(dom);
    }
  }
  dom.window.close();
  const unique = [...new Set(problems.map(p => p.replace(/^week \S+ day \d+: /, "")))];
  check(`(c) ${label}: every exercise in every week (${weeksSeen}) and day opens its own pinned demo (${exercises} links over ${days} days)`,
    problems.length === 0 && exercises > 0, unique.slice(0, 6).join(" | "));
  check(`(c) ${label}: tapping a demo opens the in-app pop-up player, and Close stops it`, playerProblem === "", playerProblem ?? "never ran");
}

try {
  const jason = await signin(JASON_PIN);
  const shell = await (await stableFetch(origin + "/", { headers: { Cookie: jason } })).text();
  check("(b) the shell loads exercise-videos.js before app.js",
    shell.includes('<script src="exercise-videos.js?v=20261221-photoreal1" defer></script>') &&
    shell.indexOf("exercise-videos.js") < shell.indexOf("app.js"));
  check("(b) the photo book is no longer loaded",
    !shell.includes("exercise-media.js") && !shell.includes("movement-diagrams.js"));
  check("(b) /exercise-videos.js serves",
    (await stableFetch(origin + "/exercise-videos.js")).status === 200);

  check("(b) the reported Dumbbell split squat has its own original two-pose guide", exerciseVideoURL("Dumbbell split squat")==="/cga-photo-db-split-squat.webp" && exerciseVideoEmbedURL("Dumbbell split squat")===null);
  // Original static guides: exact local image, no external player or generic substitute.
  for (const [name, guide] of Object.entries(cgaPhotoDemonstrations)) {
    if (Object.hasOwn(cgaPhotorealDemos,name)) continue; // photoreal reel is primary; verified below
    const path=exerciseVideoURL(name);
    if (exerciseDemoHeld(name)) {
      const asset=await stableFetch(origin+"/cga-photo-"+guide.slug+".webp");
      const expected=readFileSync(SOURCE_DIR+"media/cga-photo-"+guide.slug+".webp");
      check("(b) "+name+" held: original bytes retained, no displayed or external route",
        path===null && asset.status===200 && expected.equals(Buffer.from(await asset.arrayBuffer())) &&
        exerciseVideoEmbedURL(name)===null && !JSDOM.fragment(exerciseInlineDemoHTML(name)).querySelector("img,video,iframe"));
      continue;
    }
    const response=await stableFetch(origin+path);
    const local=WEB+path.slice(1);
    const expected=readFileSync(existsSync(local)?local:SOURCE_DIR+"media/"+path.slice(1)),actual=Buffer.from(await response.arrayBuffer());
    const head=await stableFetch(origin+path,{method:"HEAD"});
    check("(b) "+name+" exact static photo, asset bytes and MIME",path==="/cga-photo-"+guide.slug+".webp" && response.status===200 &&
      response.headers.get("content-type")==="image/webp" && head.status===200 && expected.equals(actual) &&
      actual.subarray(0,4).toString()==="RIFF" && actual.subarray(8,12).toString()==="WEBP" &&
      JSDOM.fragment(exerciseInlineDemoHTML(name)).querySelector(".cga-photo-guide")?.dataset.photoExercise === name &&
      exerciseInlineDemoHTML(name).includes('src="'+path+'"') && !exerciseInlineDemoHTML(name).includes("External video") &&
      exerciseVideoEmbedURL(name)===null);
  }
  for (const slug of new Set(Object.values(cgaPhotorealDemos))) {
    const path="/cga-photoreal-"+slug+".mp4";
    const expected=readFileSync(SOURCE_DIR+"media/"+path.slice(1));
    const response=await stableFetch(origin+path);
    const actual=Buffer.from(await response.arrayBuffer());
    const partial=await stableFetch(origin+path,{headers:{Range:"bytes=0-31"}});
    const poster=await stableFetch(origin+"/cga-photoreal-"+slug+"-poster.webp");
    check("(b) "+slug+" photoreal reel bytes, MIME, range and poster",response.status===200 &&
      response.headers.get("content-type")==="video/mp4" && expected.equals(actual) &&
      actual.subarray(4,8).toString()==="ftyp" && partial.status===206 &&
      partial.headers.get("content-range")==="bytes 0-31/"+actual.length &&
      Buffer.from(await partial.arrayBuffer()).equals(actual.subarray(0,32)) &&
      poster.status===200 && poster.headers.get("content-type")==="image/webp");
  }
  check("(a) similarly named weighted/assisted moves never borrow a bodyweight image",Object.hasOwn(cgaPhotoDemonstrations,"Band-assisted vertical jump or pogos") && exerciseVideoURL("Band-assisted vertical jump or pogos")!==exerciseVideoURL("Low pogos") && exerciseVideoURL("Back squat")!==exerciseVideoURL("Goblet squat"));
  // Check exact bytes, MIME and range support for every original movement.
  for (const slug of new Set(Object.values(cgaOriginalDemos))) {
    const path="/cga-demo-"+slug+".mp4";
    const expected=readFileSync(WEB+path.slice(1));
    const response=await stableFetch(origin+path);
    const actual=Buffer.from(await response.arrayBuffer());
    const partial=await stableFetch(origin+path,{headers:{Range:"bytes=0-31"}});
    check("(b) "+slug+" native video bytes, MIME and range",response.status===200 &&
      response.headers.get("content-type")==="video/mp4" && expected.equals(actual) &&
      actual.subarray(4,8).toString()==="ftyp" && partial.status===206 &&
      partial.headers.get("content-range")==="bytes 0-31/"+actual.length &&
      Buffer.from(await partial.arrayBuffer()).equals(actual.subarray(0,32)));
  }
  // Exercise both local player paths without requiring a particular template day.
  const localDom=await loadApp(jason);
  const localDoc=localDom.window.document;
  let allLocal=true;
  localDom.window.eval("globalThis.__originalPhotoFor=exercisePhotoFor;exercisePhotoFor=()=>null;globalThis.__originalPhotorealFor=exercisePhotorealFor;exercisePhotorealFor=()=>null;");
  for (const name of Object.keys(cgaOriginalDemos)) {
    localDom.window.eval("exerciseVideoOpen("+JSON.stringify(name)+",null)");
    const d=localDoc.getElementById("demo-player"), video=d?.querySelector("video");
    allLocal &&=!!video && !d.querySelector("iframe") && new URL(video.src).pathname===legacy.exerciseVideoURL(name) && video.playsInline && video.muted;
    localDom.window.eval("exerciseVideoClose()");
    allLocal &&=!d.querySelector("video,iframe");
    const holder=localDoc.createElement("div");
    holder.innerHTML=localDom.window.eval("exerciseInlineDemoHTML("+JSON.stringify(name)+")");
    localDoc.body.appendChild(holder);
    const details=holder.querySelector("details"); details.open=true;
    details.dispatchEvent(new localDom.window.Event("toggle"));
    const inline=details.querySelector("video");
    allLocal &&=!!inline && new URL(inline.src).pathname===legacy.exerciseVideoURL(name);
    details.open=false; details.dispatchEvent(new localDom.window.Event("toggle"));
    allLocal &&=!details.querySelector("video,iframe");
    holder.remove();
  }
  localDom.window.eval("exercisePhotoFor=globalThis.__originalPhotoFor;delete globalThis.__originalPhotoFor;exercisePhotorealFor=globalThis.__originalPhotorealFor;delete globalThis.__originalPhotorealFor;");
  for (const name of Object.keys(cgaPhotoDemonstrations)) {
    localDom.window.eval("exerciseVideoOpen("+JSON.stringify(name)+",null)");
    const d=localDoc.getElementById("demo-player");
    if (exerciseDemoHeld(name)) {
      check("(c) "+name+" held modal shows technique, no media",!!d && !d.querySelector("img,iframe,video") && d.querySelector(".demo-player-cue")?.textContent.includes("incline bench"));
      localDom.window.eval("exerciseVideoClose()");
      check("(c) "+name+" held modal closes",!d.hasAttribute("open"));
    } else if (Object.hasOwn(cgaPhotorealDemos,name)) {
      const video=d?.querySelector("video");
      check("(c) "+name+" photoreal reel plays inside CGA",!!video && new URL(video.src).pathname===exerciseVideoURL(name) && !d.querySelector("iframe") && d.querySelector("h2")?.textContent===name);
      localDom.window.eval("exerciseVideoClose()");
      check("(c) "+name+" photoreal reel closes",!d.hasAttribute("open") && !d.querySelector("video,iframe"));
    } else {
      check("(c) "+name+" enlarged photo stays inside CGA",d?.querySelector("img")?.getAttribute("src")===exerciseVideoURL(name) && !d.querySelector("iframe,video") && d.querySelector("h2")?.textContent===name);
      localDom.window.eval("exerciseVideoClose()");
      check("(c) "+name+" enlarged photo closes",!d.hasAttribute("open") && !d.querySelector("img"));
    }
  }
  localDom.window.close();
  check("(c) all original videos mount and close in both shared players",allLocal);
  await auditTemplate("Jason (Forged)", jason);
  await auditTemplate("Megan (Tone)", await signin(MEGAN_PIN));
  await auditTemplate("RPE account", await signin(RPE_PIN));

  const station = await (await stableFetch(origin + "/members", { headers: { Cookie: jason } })).text();
  const programs = [...station.matchAll(/name="program" value="([a-z0-9-]+)"(?: checked)?>\s*([^<\n]*)/g)]
    .map(match => ({ id: match[1], label: match[2].trim() }))
    .filter((p, i, all) => all.findIndex(q => q.id === p.id) === i);
  check("(c) the member station lists the templates to audit", programs.length >= 7, programs.map(p => p.id).join(", "));
  for (const program of programs) {
    const created = await (await stableFetch(origin + "/members", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: jason },
      body: new URLSearchParams({ action: "create", name: `Video ${program.id}`, program: program.id }), redirect: "manual"
    })).text();
    const pin = created.match(/<strong>(\d{6})<\/strong>/)?.[1];
    if (!pin) { check(`(c) ${program.id}: member created`, false); continue; }
    const cookie = await signin(pin);
    await stableFetch(origin + "/api/screening", {
      method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie, Origin: origin },
      body: JSON.stringify({ birthYear: 1990, underage: false, answers: [false, false, false, false, false, false, false], attested: true })
    });
    await auditTemplate(`${program.id} template`, cookie);
  }
} finally {
  server.close();
}

const failed = results.filter(r => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);


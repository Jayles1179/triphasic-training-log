// PWA update lifecycle checks (Issue #122).
// Covers: safe-deferral blockers, one-time reload guard, service-worker
// cache boundaries (never cache private/API/navigation), bounded old-cache
// cleanup, skipWaiting only on page message, and build-ID stamping wiring.
// Run: node test-harness/pwa-update.check.mjs
import {readFileSync} from "node:fs";
import vm from "node:vm";

let passed = 0, failed = 0;
const check = (name, cond) => { cond ? passed++ : failed++; console.log((cond ? "PASS  " : "FAIL  ") + name); };
const web = name => readFileSync(new URL("../production-source/web/" + name, import.meta.url), "utf8");

// --- Page-side decision logic -------------------------------------------
const pageCtx = vm.createContext({console});
vm.runInContext(web("pwa-update.js"), pageCtx);
const api = pageCtx.cgaPwaUpdate;
check("pwa-update exposes decision logic", !!api && typeof api.safeToUpdate === "function");
const safe = {preview:false, activeWorkout:false, endFlow:false, readinessDraft:false,
  journalDirty:false, journalSyncing:false, pendingResets:false, focusedInput:false, storageUnavailable:false};
check("idle state is safe to update", api.safeToUpdate(safe) === true);
for (const [key, label] of [["activeWorkout","active/paused workout defers"],
    ["endFlow","end-of-workout flow defers"], ["readinessDraft","readiness draft defers"],
    ["journalDirty","dirty journal defers"], ["journalSyncing","journal sync in flight defers"],
    ["pendingResets","pending journal reset defers"], ["focusedInput","focused input defers"],
    ["preview","preview mode defers"], ["storageUnavailable","unavailable storage defers"]])
  check(label, api.safeToUpdate({...safe, [key]: true}) === false);
check("unknown state defers (fail closed)", api.safeToUpdate(null) === false);

// --- No reload loop ------------------------------------------------------
const store = new Map();
const storage = {getItem: k => store.get(k) ?? null, setItem: (k,v) => store.set(k,v)};
check("first reload for a build allowed", api.shouldReload(storage, "build-b") === true);
api.markReloaded(storage, "build-b");
check("second reload for same build blocked (no loop)", api.shouldReload(storage, "build-b") === false);
check("a later build may reload once again", api.shouldReload(storage, "build-c") === true);
check("broken storage never reloads", api.shouldReload({getItem(){throw new Error("x")}}, "b") === false);

// --- Service worker behaviour (mocked SW globals) ------------------------
function loadWorker() {
  const handlers = {};
  const deleted = [], put = [];
  const cache = {add: async () => {}, match: async () => undefined,
    put: async (req) => { put.push(typeof req === "string" ? req : req.url); }};
  const ctx = vm.createContext({
    console, URL, Response, Promise, MessageChannel, setTimeout, clearTimeout,
    location: {origin: "https://app.cgaathletics.fit"},
    caches: {
      open: async () => cache,
      keys: async () => ["cga-static-oldbuild", "cga-static-__CGA_BUILD_ID__", "other-app-cache"],
      delete: async name => { deleted.push(name); return true; }
    },
    fetch: async () => new Response("ok", {headers: {"Cache-Control": "public, no-cache"}})
  });
  ctx.self = ctx;
  ctx.self.addEventListener = (type, fn) => { handlers[type] = fn; };
  ctx.self.skipWaiting = () => { ctx.__skipped = true; };
  ctx.self.clients = {claim: async () => { ctx.__claimed = true; }, matchAll: async () => ctx.__clients || []};
  vm.runInContext(web("sw.js"), ctx);
  return {ctx, handlers, deleted, put};
}
const sw = loadWorker();
check("worker registers install/activate/fetch/message", ["install","activate","fetch","message"].every(t => sw.handlers[t]));
check("install does not skipWaiting (page-controlled activation)", !sw.ctx.__skipped);
let waited;
sw.handlers.activate({waitUntil: p => { waited = p; }});
await waited;
check("activate deletes only old CGA caches", JSON.stringify(sw.deleted) === JSON.stringify(["cga-static-oldbuild"]));
sw.handlers.message({data: {type: "CGA_SKIP_WAITING"}});
check("skipWaiting only on explicit page message", sw.ctx.__skipped === true);

async function fetchHandled(url, mode = "cors", method = "GET") {
  let responded = null;
  sw.handlers.fetch({request: {url, mode, method}, respondWith: p => { responded = p; }});
  if (responded) await responded.catch(() => null);
  return responded !== null;
}
check("API/journal requests are network-only (not intercepted)",
  await fetchHandled("https://app.cgaathletics.fit/api/journal") === false);
check("version.json is network-only", await fetchHandled("https://app.cgaathletics.fit/version.json") === false);
check("signin is network-only", await fetchHandled("https://app.cgaathletics.fit/signin") === false);
check("non-GET is never intercepted", await fetchHandled("https://app.cgaathletics.fit/app.js", "cors", "POST") === false);
check("cross-origin is never intercepted", await fetchHandled("https://example.com/app.js") === false);
check("navigation is network-first with offline fallback (intercepted, shell never cached)",
  await fetchHandled("https://app.cgaathletics.fit/", "navigate") === true);
check("public static JS is cache-managed", await fetchHandled("https://app.cgaathletics.fit/app.js?v=1") === true);
check("only static assets were put in cache", sw.put.every(u => /\.(js|css|webp|mp4|webmanifest)/.test(u)));

// --- Wiring: build stamp, worker routes, shell ---------------------------
const build = readFileSync(new URL("../production-source/scripts/build.mjs", import.meta.url), "utf8");
check("build stamps build ID into sw.js and pwa-update.js",
  build.includes('"/sw.js", "/pwa-update.js"') && build.includes("__CGA_BUILD_ID__"));
check("build publishes version.json", build.includes('assets["/version.json"]'));
const worker = readFileSync(new URL("../production-source/worker/index.mjs", import.meta.url), "utf8");
check("worker serves version.json no-store before auth",
  worker.includes('"/version.json"') && worker.includes('"no-store"'));
check("worker serves manifest", worker.includes('"/manifest.webmanifest"'));
const index = web("index.html");
check("shell links manifest and loads pwa-update.js",
  index.includes('rel="manifest"') && index.includes("pwa-update.js"));
check("app exposes workout safety state", web("app.js").includes("cgaPwaSafetyState"));
check("journal exposes sync safety state", web("journal.js").includes("cgaJournalSyncState"));
check("manifest is standalone CGA", JSON.parse(web("manifest.webmanifest")).display === "standalone");

// --- Multi-tab / multi-instance coordination (preflight regression) -----
const now = 1000000;
const idleA = {id: "A", t: now, blockers: []};
const workoutB = {id: "B", t: now, blockers: ["active-workout"]};
check("idle tab A sees active-workout tab B as blocker",
  api.otherClientBlockers([idleA, workoutB], now, "A").includes("other-client:active-workout"));
check("workout tab B does not reload when idle tab A updates",
  api.reloadDecision({...safe, activeWorkout: true}, [], false) === "defer");
check("idle tab A defers activation while tab B has dirty journal",
  api.reloadDecision(safe, api.otherClientBlockers(
    [idleA, {id: "B", t: now, blockers: ["journal-sync"]}], now, "A"), false) === "defer");
check("workout starting between check and activation defers reload",
  api.reloadDecision({...safe, activeWorkout: true}, [], false) === "defer");
check("all clients idle reloads once", api.reloadDecision(safe, [], false) === "reload");
check("already-reloaded build skips (no loop)", api.reloadDecision(safe, [], true) === "skip");
check("worker protocol: all-safe acks activate",
  sw.ctx.cgaActivationDecision([{blockers: []}, {blockers: []}], 2).activate === true);
check("worker protocol: one workout ack defers",
  sw.ctx.cgaActivationDecision([{blockers: []}, {blockers: ["active-workout"]}], 2).activate === false);
check("worker protocol: unresponsive enumerated client defers (fail closed)",
  sw.ctx.cgaActivationDecision([{blockers: []}, null], 2).activate === false);
check("worker protocol: closed client not enumerated, no false-block",
  sw.ctx.cgaActivationDecision([{blockers: []}], 1).activate === true);
check("initiator sequence reloads: guard unset at controllerchange",
  api.reloadDecision(safe, [], !api.shouldReload(storage, "build-new")) === "reload");
check("guard committed only before genuine reload (source order)",
  !/maybeApplyUpdate[\s\S]{0,900}cgaMarkReloaded/.test(web("pwa-update.js").split("function scheduleRecheck")[0].split("function maybeApplyUpdate")[1] || ""));
check("malformed other-client entry is unsafe (fail closed)",
  api.otherClientBlockers([{id: "B", t: now, blockers: null}], now, "A").length > 0);
check("missing entries list is unsafe", api.otherClientBlockers(null, now, "A").length > 0);
const pageSrc = web("pwa-update.js");
check("controllerchange rechecks safety before reload",
  /controllerchange[\s\S]{0,600}cgaReloadDecision\(gatherSafetyState\(\)/.test(pageSrc));
check("missing safety hook treated unsafe",
  pageSrc.includes('cgaPwaSafetyState !== "function"') && pageSrc.includes("storageUnavailable: true"));
check("page answers worker safety queries with fresh state",
  pageSrc.includes("CGA_SAFETY_QUERY") && pageSrc.includes("cgaUpdateBlockers(gatherSafetyState())"));
check("activation via worker enumeration protocol, not heartbeat",
  pageSrc.includes("CGA_REQUEST_ACTIVATION") && !pageSrc.includes("localStorage.setItem(CLIENT_PREFIX"));

// --- Install-time precache privacy + query isolation ---------------------
async function installWith(headersByPath) {
  const putPaths = [];
  const cache = {add: async p => { putPaths.push("ADD:" + p); },
    match: async () => undefined, put: async req => { putPaths.push(typeof req === "string" ? req : req.url); }};
  const handlers = {};
  const ctx = vm.createContext({console, URL, Response, Promise, MessageChannel, setTimeout, clearTimeout,
    location: {origin: "https://app.cgaathletics.fit"},
    caches: {open: async () => cache, keys: async () => [], delete: async () => true},
    fetch: async path => new Response("x", {headers: headersByPath[path] || {"Cache-Control": "public, no-cache"}})});
  ctx.self = ctx;
  ctx.self.addEventListener = (t, fn) => { handlers[t] = fn; };
  ctx.self.skipWaiting = () => {}; ctx.self.clients = {claim: async () => {}};
  vm.runInContext(web("sw.js"), ctx);
  let waited; handlers.install({waitUntil: p => { waited = p; }});
  await waited;
  return putPaths;
}
const precached = await installWith({
  "/app.js": {"Cache-Control": "private, no-store"},
  "/style.css": {"Cache-Control": "public", "Set-Cookie": "session=secret"},
  "/journal.js": {"Cache-Control": "no-store"}});
check("install precache never uses cache.add (bypasses cacheability)",
  !precached.some(p => p.startsWith("ADD:")));
check("install precache stores no private/no-store/Set-Cookie response",
  !precached.includes("/app.js") && !precached.includes("/style.css") && !precached.includes("/journal.js"));
check("install precache stores verified public static assets", precached.includes("/pwa-update.js"));
check("query variants isolated (no ignoreSearch match)", !web("sw.js").includes("ignoreSearch"));

// Simulated clients through the actual worker message handler
async function activationWith(clients) {
  const w = loadWorker(); w.ctx.__clients = clients;
  let waited; const port = {msgs: [], postMessage(m) { this.msgs.push(m); }};
  w.handlers.message({data: {type: "CGA_REQUEST_ACTIVATION"}, ports: [port], waitUntil: p => { waited = p; }});
  await waited;
  return {skipped: !!w.ctx.__skipped, msgs: port.msgs};
}
const mkClient = blockers => ({postMessage(msg, ports) { ports[0].postMessage({blockers}); }});
const act1 = await activationWith([mkClient([]), mkClient(["active-workout"])]);
check("idle A + workout B: worker does not activate, deferral returned",
  act1.skipped === false && act1.msgs[0]?.type === "CGA_ACTIVATION_DEFERRED");
const act2 = await activationWith([mkClient([]), mkClient([])]);
check("all clients safe: worker activates", act2.skipped === true);
const act3 = await activationWith([mkClient([])]);
check("workout client closed (not enumerated): activation proceeds", act3.skipped === true);

console.log(`\n${passed}/${passed + failed} pwa-update checks passed`);
process.exit(failed ? 1 : 0);

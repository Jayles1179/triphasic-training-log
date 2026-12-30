// CGA Athletics service worker (Issue #122 — installed PWA update lifecycle).
//
// Controlled lifecycle: a new worker installs into its own versioned cache
// and WAITS. It never calls skipWaiting on its own; the page (pwa-update.js)
// requests activation only when no workout, draft or unsaved journal state
// can be disturbed, then reloads exactly once.
//
// Cache boundaries (privacy): only public, identical-for-everyone static
// assets (JS/CSS/media) are cached. Navigations are network-first with a
// generic offline fallback — the authenticated shell HTML is private,
// no-store and is NEVER cached, so no account data can leak across
// sign-out or account switch. API/journal/auth/version requests are
// network-only. Responses marked private/no-store or carrying Set-Cookie
// are never stored.
//
// __CGA_BUILD_ID__ is replaced by scripts/build.mjs with a content hash of
// the build, so every deploy is a new worker version and a new cache name.
const CGA_BUILD_ID = "__CGA_BUILD_ID__";
const CGA_CACHE_PREFIX = "cga-static-";
const CGA_CACHE = CGA_CACHE_PREFIX + CGA_BUILD_ID;
// Public shell scripts/styles precached at install so the installed app
// opens offline. No HTML, no account data.
const CGA_PRECACHE = [
  "/style.css", "/app.js", "/journal.js", "/interactions.js", "/pwa-update.js",
  "/engine.js", "/progression.js", "/readiness.js", "/set-timer.js", "/persistent-rest.js",
  "/manifest.webmanifest"
];
const CGA_OFFLINE_HTML = "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\">" +
  "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">" +
  "<title>CGA Athletics — offline</title></head><body style=\"font-family:system-ui;" +
  "background:#0A0C0F;color:#F5F7FA;padding:2rem 1.25rem\">" +
  "<h1>You're offline</h1><p>CGA Athletics needs a connection to load your training log. " +
  "Your saved workouts stay on this device and sync when you reconnect.</p>" +
  "<p><a href=\"/\" style=\"color:#FF5A1F\">Try again</a></p></body></html>";

function cgaIsCacheableStatic(url) {
  return /\.(?:js|css|webp|webmanifest)$/.test(url.pathname) &&
    url.pathname !== "/sw.js" && url.pathname !== "/version.json";
}
function cgaIsNetworkOnly(url) {
  return url.pathname.startsWith("/api/") || url.pathname === "/signin" ||
    url.pathname === "/version.json" || url.pathname === "/sw.js";
}
function cgaResponseCacheable(response) {
  if (!response || !response.ok) return false;
  const cc = (response.headers.get("Cache-Control") || "").toLowerCase();
  if (cc.includes("private") || cc.includes("no-store")) return false;
  if (response.headers.get("Set-Cookie")) return false;
  return true;
}

self.addEventListener("install", event => {
  // Precache best-effort per file through the SAME cacheability checks as
  // fetch-time caching: only explicitly listed public static resources,
  // never private/no-store/Set-Cookie/authenticated responses.
  event.waitUntil(caches.open(CGA_CACHE).then(cache =>
    Promise.all(CGA_PRECACHE.map(path => {
      const url = new URL(path, self.location.origin);
      if (!cgaIsCacheableStatic(url) || cgaIsNetworkOnly(url)) return null;
      return fetch(path, {credentials: "same-origin"}).then(response => {
        if (!cgaResponseCacheable(response)) return null;
        return cache.put(path, response.clone());
      }).catch(() => null);
    }))));
  // Deliberately no skipWaiting here: activation is page-controlled.
});

self.addEventListener("activate", event => {
  // Bounded cleanup: delete only old CGA caches, never other origins' or
  // other apps' caches on this origin.
  event.waitUntil(caches.keys()
    .then(names => Promise.all(names
      .filter(name => name.startsWith(CGA_CACHE_PREFIX) && name !== CGA_CACHE)
      .map(name => caches.delete(name))))
    .then(() => self.clients.claim()));
});

// Deterministic activation protocol: the waiting worker enumerates actual
// open clients (closed/crashed clients are not enumerated, so no stale
// false-block) and requires a fresh safety acknowledgment from EVERY one
// (gathered at query time, so newly-unsafe state is seen). Any blocker,
// missing reply or timeout defers activation — fail closed.
function cgaActivationDecision(replies, expectedCount) {
  if (!Array.isArray(replies) || replies.length !== expectedCount) return {activate: false, blockers: ["unresponsive-client"]};
  const blockers = [];
  replies.forEach(r => {
    if (!r || !Array.isArray(r.blockers)) blockers.push("unknown-state");
    else r.blockers.forEach(b => blockers.push(b));
  });
  return {activate: blockers.length === 0, blockers};
}
self.cgaActivationDecision = cgaActivationDecision;
function cgaQueryClient(client) {
  return new Promise(resolve => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => resolve(null), 3000);
    channel.port1.onmessage = e => { clearTimeout(timer); resolve(e.data); };
    try { client.postMessage({type: "CGA_SAFETY_QUERY"}, [channel.port2]); }
    catch (e) { clearTimeout(timer); resolve(null); }
  });
}
async function cgaRequestActivation(replyPort) {
  // Confirm roster AND safety at activation time: if the client roster
  // changes while acks are gathered, re-query the new roster (bounded);
  // a roster that keeps changing defers fail-closed.
  for (let attempt = 0; attempt < 3; attempt++) {
    const clients = await self.clients.matchAll({type: "window", includeUncontrolled: true});
    const replies = await Promise.all(clients.map(cgaQueryClient));
    const roster = await self.clients.matchAll({type: "window", includeUncontrolled: true});
    const sameRoster = roster.length === clients.length &&
      roster.every(c => clients.some(o => o.id === c.id));
    if (!sameRoster) continue;
    const decision = cgaActivationDecision(replies, clients.length);
    if (decision.activate) { self.skipWaiting(); return; }
    if (replyPort) replyPort.postMessage({type: "CGA_ACTIVATION_DEFERRED", blockers: decision.blockers});
    return;
  }
  if (replyPort) replyPort.postMessage({type: "CGA_ACTIVATION_DEFERRED", blockers: ["roster-changed"]});
}
self.addEventListener("message", event => {
  if (!event.data) return;
  // Legacy CGA_SKIP_WAITING goes through the SAME fail-closed ack
  // protocol — no ungated activation path exists.
  if (event.data.type !== "CGA_REQUEST_ACTIVATION" && event.data.type !== "CGA_SKIP_WAITING") return;
  const replyPort = event.ports && event.ports[0];
  event.waitUntil(cgaRequestActivation(replyPort)
    .catch(() => { if (replyPort) replyPort.postMessage({type: "CGA_ACTIVATION_DEFERRED", blockers: ["unknown-state"]}); }));
});

// Keep an opportunistic runtime cache write alive without delaying the
// online response or letting an unavailable cache hold the worker forever.
function cgaRuntimeCacheWrite(request, copy) {
  let expired = false;
  let timer;
  const timeout = new Promise(resolve => {
    timer = setTimeout(() => { expired = true; resolve(null); }, 5000);
  });
  const write = Promise.resolve().then(() => caches.open(CGA_CACHE))
    .then(cache => expired ? null : cache.put(request, copy))
    .catch(() => null);
  return Promise.race([write, timeout]).finally(() => clearTimeout(timer));
}

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (cgaIsNetworkOnly(url)) return; // default network handling, never cached
  if (request.mode === "navigate") {
    // Network-first navigation; offline gets a generic page, never a
    // cached authenticated shell.
    event.respondWith(fetch(request).catch(() => new Response(CGA_OFFLINE_HTML, {
      headers: {"Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store"}
    })));
    return;
  }
  // Exercise demo video is never SW-handled: Range/206 playback stays
  // exactly as the browser does today.
  if (url.pathname.endsWith(".mp4")) return;
  if (!cgaIsCacheableStatic(url)) return;
  // Network-first: fetch revalidates via ETag/304 so a deploy's new bytes
  // at the same URL are served immediately — builds can never mix. The
  // cache is ONLY the offline fallback (ignoreSearch there so precached
  // unversioned paths answer ?v= requests offline).
  let cacheWrite = Promise.resolve(null);
  const online = fetch(request).then(response => {
    if (cgaResponseCacheable(response)) {
      try {
        // Clone before returning the response: the page can consume its
        // body before the asynchronous cache is opened.
        cacheWrite = cgaRuntimeCacheWrite(request, response.clone());
      } catch (error) { /* caching cannot interrupt an online response */ }
    }
    return response;
  });
  event.respondWith(online.catch(() => caches.open(CGA_CACHE)
    .then(cache => cache.match(request, {ignoreSearch: true}))
    .then(cached => cached || new Response("", {status: 504, statusText: "Offline"}))));
  // Register the lifetime promise synchronously during the fetch event.
  // The cache task is separate from the response, bounded, and best effort.
  if (typeof event.waitUntil === "function")
    event.waitUntil(online.then(() => cacheWrite, () => null));
});

// Exercise demo videos — LIVE check (needs the internet; runs in the PR
// tests and in the deploy, before anything ships).
//
// Every pinned demo in exercise-videos.js must still exist, be public and
// allow playing inside another site, or the in-app pop-up would show a
// dead player. YouTube's oEmbed endpoint answers 200 for exactly those
// videos, 401 when the owner turned embedding off, and 400/403/404 when
// the video is gone or private. A network hiccup is retried; a video that
// still fails after three tries fails the build, naming the exercises
// that use it, so it gets replaced instead of shipping a blank demo.
//
// Run: node exercise-videos-live.check.mjs   (exit code 0 = all checks passed)
import { readFileSync } from "node:fs";
import vm from "node:vm";

const WEB = new URL("../production-source/web/", import.meta.url).pathname;
const ctx = vm.createContext({});
vm.runInContext(readFileSync(WEB + "exercise-videos.js", "utf8") +
  ";globalThis.__p = pinnedExerciseVideos;", ctx);
const byId = new Map();
for (const [name, pin] of Object.entries(ctx.__p)) {
  const id = String(pin).split("@")[0];
  if (!byId.has(id)) byId.set(id, []);
  byId.get(id).push(name);
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function oembed(id) {
  const url = "https://www.youtube.com/oembed?format=json&url=" +
    encodeURIComponent("https://www.youtube.com/watch?v=" + id);
  let last = "";
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(15000) });
      if (response.status === 200) return { ok: true, title: (await response.json()).title };
      last = "HTTP " + response.status + (response.status === 401 ? " (embedding turned off)" : response.status === 429 ? " (rate limited)" : "");
      if (![429, 500, 502, 503, 504].includes(response.status)) break;
    } catch (error) { last = String(error.cause?.code ?? error.name ?? error); }
    await sleep(1500 * attempt);
  }
  return { ok: false, why: last };
}

const failed = [];
const ids = [...byId.keys()];
for (let i = 0; i < ids.length; i += 8) {
  const batch = ids.slice(i, i + 8);
  const results = await Promise.all(batch.map(oembed));
  results.forEach((result, j) => {
    if (!result.ok) failed.push(`${batch[j]} (${result.why}) — used by ${byId.get(batch[j]).join(", ")}`);
  });
}
const pass = ids.length > 0 && failed.length === 0;
console.log(`${pass ? "PASS" : "FAIL"}  (live) every pinned demo video is live and plays in the app (${ids.length} videos for ${Object.keys(ctx.__p).length} exercises)`);
for (const line of failed) console.log("      " + line);
console.log(`\n${pass ? 1 : 0}/1 checks passed`);
process.exit(pass ? 0 : 1);

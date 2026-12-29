import {mkdir, readFile, readdir, writeFile} from "node:fs/promises";
import {createHash as sha256Hash} from "node:crypto";
import {dirname, join} from "node:path";
import {createHash} from "node:crypto";
import {writeAtomic} from "./write-atomic.mjs";
import {fileURLToPath} from "node:url";
import {stripTypeScriptTypes} from "node:module";

// Anchor every path to this script's directory so the build works from any
// working directory (Cloudflare Builds runs it from the repo root; the local
// loop runs it from production-source/).
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const webDir = join(root, "web");
const sources = await readdir(webDir);
const assets = Object.fromEntries(await Promise.all(sources.map(async name =>
  [name === "index.html" ? "/" : "/" + name, await readFile(join(webDir, name), /\.(mp4|webp)$/.test(name) ? "base64" : "utf8")])));
// Generated original guides are static Worker assets in production. The
// disposable preview has no Assets binding, so inline the exact same files
// there to exercise the real public route, MIME and byte integrity.
// REC-VIS-002 photoreal reels are committed as base64 text in media-src/
// (the GitHub connector used for this repo accepts UTF-8 only, no binary).
// Decode them into media/ — the Workers Assets directory — verifying every
// file against the licensing manifest hash before anything ships. The
// decoded files are gitignored build output, regenerated on every build.
{
  const srcDir = join(root, "media-src");
  const mediaDir = join(root, "media");
  const manifest = JSON.parse(await readFile(join(srcDir, "manifest.json"), "utf8"));
  await mkdir(mediaDir, {recursive:true});
  for (const [name, meta] of Object.entries(manifest)) {
    if (!/^cga-photoreal-[a-z0-9-]+\.(mp4|webp)$/.test(name)) throw new Error("Unexpected photoreal asset: "+name);
    const bytes = Buffer.from((await readFile(join(srcDir, name + ".b64"), "utf8")).replace(/\s+/g, ""), "base64");
    const digest = sha256Hash("sha256").update(bytes).digest("hex");
    if (digest !== meta.sha256 || bytes.length !== meta.bytes)
      throw new Error("Photoreal asset hash mismatch: "+name);
    await writeFile(join(mediaDir, name), bytes);
  }
}
if (!process.argv.includes("--deploy")) {
  const mediaDir = join(root, "media");
  for (const name of await readdir(mediaDir)) {
    if (!/^cga-(photo|photoreal)-[a-z0-9-]+\.(webp|mp4)$/.test(name)) throw new Error("Unexpected guide asset: "+name);
    // Photoreal reels/posters are NOT inlined into the preview bundle: at
    // ~16 MB of base64 they pushed the bundle past what parallel test
    // previews could import reliably (done-flow preview exited early in CI
    // Dec 21, 2026). local-preview.mjs serves the exact decoded files from
    // media/ on disk instead, with range support; production serves them
    // as Workers Assets either way.
    if (name.startsWith("cga-photoreal-")) continue;
    assets["/"+name] = await readFile(join(mediaDir,name),"base64");
  }
}
// Tracker integrations are TypeScript (src/integrations). Node strips the
// types, so there is no compiler to install. The browser gets them as ES
// modules under /integrations/; the Worker gets trackerCore inlined.
const integrationsDir = join(root, "src", "integrations");
const integrations = Object.fromEntries(await Promise.all((await readdir(integrationsDir)).filter(name => name.endsWith(".ts")).map(async name =>
  [name.slice(0, -3), stripTypeScriptTypes(await readFile(join(integrationsDir, name), "utf8")).replace(/(from\s+"\.\/[\w-]+)\.ts"/g, '$1.js"')])));
for (const name of ["healthHub", "fileImport", "trackersPage"]) assets[`/integrations/${name}.js`] = integrations[name];
const trackerBundle = "const trackerCore = (()=>{\n" + integrations.trackerCore.replace(/^export /gm, "") +
  "\nreturn {STRAVA_CACHE_MS, normalizePriority, normalizeWorkout, resolveWorkouts, sameSession, workoutsForModel};\n})();\nconst trackerHubSchema = " +
  JSON.stringify(await readFile(join(root, "drizzle", "0002_tracker_hub.sql"), "utf8")) + ";\n";
const worker = await readFile(join(root, "worker", "index.mjs"), "utf8");
// App Store membership (iOS subscriptions, app accounts, public App Store
// pages) — plain scripts in the bundle's scope, ahead of the worker.
const membership = await readFile(join(root, "worker", "membership.mjs"), "utf8");
// Web memberships (Stripe hosted Checkout, test mode): plain script in the
// bundle's scope, ahead of membership so membershipFor can merge entitlements.
const webBilling = await readFile(join(root, "worker", "web-billing.mjs"), "utf8");
// Account recovery (Issue #306): plain script in the bundle's scope, ahead of membership.
const accountRecovery = await readFile(join(root, "worker", "account-recovery.mjs"), "utf8");
const appPages = await readFile(join(root, "worker", "app-pages.mjs"), "utf8");
// Connected equipment and trackers: plain scripts in the bundle's scope, ahead of the worker.
const connected = trackerBundle + (await Promise.all(["connected.mjs", "tracker-hub.mjs", "strava.mjs"].map(name => readFile(join(root, "worker", name), "utf8")))).join("\n");
// Versioned acknowledgments (#216) and versioned legal acceptance (#294),
// both inactive by default with no bundled legal wording.
const riskAck = await readFile(join(root, "worker", "risk-ack.mjs"), "utf8");
const riskAckSchema = await readFile(join(root, "drizzle", "0003_risk_acknowledgments.sql"), "utf8");
const legalAcceptance = await readFile(join(root, "worker", "legal-acceptance.mjs"), "utf8");
const legalAcceptanceSchema = await readFile(join(root, "drizzle", "0004_legal_acceptance.sql"), "utf8");
// The Sunday-baselines module is pure functions over journal documents;
// it is inlined ahead of the worker so the members station renders its
// numbers with the very code the harness suites and the baselines
// script test (web/baselines.js is the single source).
const baselines = await readFile(join(webDir, "baselines.js"), "utf8");
// Bundle the same tested readiness functions into the Worker; keep web assets byte-identical.
const readinessModules = await Promise.all(["config.mjs","scoring.mjs","api.mjs"].map(name=>readFile(join(root,"readiness",name),"utf8")));
const readinessSchema = await readFile(join(root,"drizzle","0001_occupational_readiness.sql"),"utf8");
const readinessBundle = "const occupationalReadiness = (()=>{\n"+readinessModules.map(source=>source.replace(/^import .*;\s*$/gm,"").replace(/^export /gm,"")).join("\n")+"\nreturn {readinessRoute};\n})();\nconst occupationalReadinessSchema = "+JSON.stringify(readinessSchema)+";\n";
// The same rubric for the browser (task 35): config + scoring as one classic
// script, so every daily check-in scores with the code the tests cover.
assets["/readiness-v2.js"] = "// Generated by scripts/build.mjs from production-source/readiness/{config,scoring}.mjs. Do not edit.\nconst cgaReadinessV2 = (()=>{\n" +
  readinessModules.slice(0,2).map(source=>source.replace(/^import .*;\s*$/gm,"").replace(/^export /gm,"")).join("\n") + "\nreturn {CONFIG, scoreReadiness};\n})();\n";
const trainerCoaching = assets["/trainer-coaching.js"];
const trainerWorker = await readFile(join(root, "worker", "trainer.mjs"), "utf8");
// PWA build ID (Issue #122): a content hash of every web asset, stamped
// into sw.js and pwa-update.js and published as /version.json (public,
// non-personal metadata). Every deploy that changes any asset is a new
// build, so installed PWAs can detect it on launch/resume/reconnect.
const cgaBuildId = createHash("sha256")
  .update(Object.entries(assets).sort(([a],[b]) => a.localeCompare(b))
    .map(([path, content]) => path + "\0" + content).join("\0"))
  .digest("hex").slice(0, 16);
for (const path of ["/sw.js", "/pwa-update.js"])
  assets[path] = assets[path].replaceAll("__CGA_BUILD_ID__", cgaBuildId);
assets["/version.json"] = JSON.stringify({buildId: cgaBuildId});
await mkdir(join(root, "dist", "server"), {recursive:true});
// Strong ETags for the static scripts and stylesheet (Batch 2): a content
// hash per file, so a browser revalidates with If-None-Match and gets an
// empty 304 when nothing changed — correct even if a ?v= bump is missed.
const assetEtags = Object.fromEntries(Object.entries(assets).filter(([path]) => /\.(js|css)$/.test(path))
  .map(([path, content]) => [path, '"' + createHash("sha256").update(content).digest("hex").slice(0, 32) + '"']));
await writeAtomic(join(root, "dist", "server", "index.js"), "const assets = " + JSON.stringify(assets) + ";\nconst assetEtags = " + JSON.stringify(assetEtags) + ";\n" + baselines + "\n" + readinessBundle + "\n" + trainerCoaching + "\n" + trainerWorker + "\n" + assets["/onboarding-match.js"] + "\n" + assets["/profile-rules.js"] + "\n" + webBilling + "\n" + accountRecovery + "\n" + membership + "\n" + appPages + "\n" + connected + "\n" + "const RISK_ACK_SCHEMA = " + JSON.stringify(riskAckSchema) + ";\n" + riskAck + "\n" + "const LEGAL_ACCEPTANCE_SCHEMA = " + JSON.stringify(legalAcceptanceSchema) + ";\n" + legalAcceptance + "\n" + worker);

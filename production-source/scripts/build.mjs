import {mkdir, readFile, readdir, writeFile} from "node:fs/promises";
import {dirname, join} from "node:path";
import {fileURLToPath} from "node:url";

// Anchor every path to this script's directory so the build works from any
// working directory (Cloudflare Builds runs it from the repo root; the local
// loop runs it from production-source/).
const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const webDir = join(root, "web");
const sources = await readdir(webDir);
const assets = Object.fromEntries(await Promise.all(sources.map(async name =>
  [name === "index.html" ? "/" : "/" + name, await readFile(join(webDir, name), "utf8")])));
const worker = await readFile(join(root, "worker", "index.mjs"), "utf8");
// The Sunday-baselines module is pure functions over journal documents;
// it is inlined ahead of the worker so the members station renders its
// numbers with the very code the harness suites and the baselines
// script test (web/baselines.js is the single source).
const baselines = await readFile(join(webDir, "baselines.js"), "utf8");
// Bundle the same tested readiness functions into the Worker; keep web assets byte-identical.
const readinessModules = await Promise.all(["config.mjs","scoring.mjs","api.mjs"].map(name=>readFile(join(root,"readiness",name),"utf8")));
const readinessSchema = await readFile(join(root,"drizzle","0001_occupational_readiness.sql"),"utf8");
const readinessBundle = "const occupationalReadiness = (()=>{\n"+readinessModules.map(source=>source.replace(/^import .*;\s*$/gm,"").replace(/^export /gm,"")).join("\n")+"\nreturn {readinessRoute};\n})();\nconst occupationalReadinessSchema = "+JSON.stringify(readinessSchema)+";\n";
await mkdir(join(root, "dist", "server"), {recursive:true});
await writeFile(join(root, "dist", "server", "index.js"), "const assets = " + JSON.stringify(assets) + ";\n" + baselines + "\n" + readinessBundle + "\n" + worker);

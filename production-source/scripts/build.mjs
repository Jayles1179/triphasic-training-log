import {mkdir, readFile, readdir, writeFile} from "node:fs/promises";

const sources = await readdir("web");
const assets = Object.fromEntries(await Promise.all(sources.map(async name =>
  [name === "index.html" ? "/" : "/" + name, await readFile("web/" + name, "utf8")])));
const worker = await readFile("worker/index.mjs", "utf8");
await mkdir("dist/server", {recursive:true});
await writeFile("dist/server/index.js", "const assets = " + JSON.stringify(assets) + ";\n" + worker);

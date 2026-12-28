// Render-diff for the Furnace v1 ship: renders the same shells and
// views against the PRE-CHANGE baseline build (v30, four programs)
// and the NEW build (Furnace added), then asserts:
//  - Jason / Megan / RPE / Athlete shells and views are byte-identical;
//  - the gateway page becomes byte-identical to the baseline after
//    removing ONLY the new card 05 and the four->five intro word —
//    proving the Furnace ship touched nothing else on those surfaces.
// The members station is an intended change surface (the registry
// gains the FURNACE entry); its behavior is covered by
// furnace-ui.check.mjs and members.check.mjs instead.
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { Readable } from "node:stream";
import { JSDOM } from "jsdom";

const NEW_DIR = "/home/hatch/workspace/triphasic-app/production-source/";
const OLD_DIR = "/home/hatch/workspace/furnace-build/baseline-source/";
execFileSync("node", ["scripts/build.mjs"], { cwd: OLD_DIR, stdio: "inherit" });
execFileSync("node", ["scripts/build.mjs"], { cwd: NEW_DIR, stdio: "inherit" });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, timeout = 9000, step = 25) {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (fn()) return true; await sleep(step); }
  return fn();
}
function makeEnv(dir, schema) {
  const database = new DatabaseSync(":memory:");
  database.exec(schema);
  return { DB: { prepare(sql) { const st = database.prepare(sql); const wrap = v => ({ first: async () => st.get(...v), run: async () => st.run(...v), all: async () => ({ results: st.all(...v) }) }); return { bind: (...v) => wrap(v), ...wrap([]) }; } },
    APP_PIN: "jason-test-pin", MEGAN_PIN: "megan-test-pin", RPE_PIN: "rpe-test-pin", SESSION_SECRET: "diff-secret" };
}
async function startServer(port, dir) {
  const workerSource = await readFile(dir + "dist/server/index.js", "utf8");
  const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"));
  const schema = await readFile(dir + "drizzle/0000_training_logs.sql", "utf8");
  const env = makeEnv(dir, schema);
  const origin = "http://127.0.0.1:" + port;
  const server = createServer(async (req, res) => { try {
    const method = req.method; const body = method === "GET" || method === "HEAD" ? undefined : Readable.toWeb(req);
    const request = new Request(new URL(req.url, origin), { method, headers: new Headers(req.headers), body, duplex: "half" });
    const response = await worker.fetch(request, env);
    res.writeHead(response.status, Object.fromEntries(response.headers)); res.end(Buffer.from(await response.arrayBuffer()));
  } catch (e) { res.writeHead(500); res.end(String(e)); } });
  await new Promise(r => server.listen(port, "127.0.0.1", r));
  return { server, origin, worker, env };
}
async function signin(origin, pin) {
  const r = await fetch(origin + "/signin", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ pin }), redirect: "manual" });
  return (r.headers.get("set-cookie") ?? "").split(";")[0];
}
async function loadApp(origin, cookie, readySelector) {
  const nodeFetch = globalThis.fetch, nodeClone = globalThis.structuredClone;
  const html = await (await nodeFetch(origin + "/", { headers: { Cookie: cookie } })).text();
  const dom = new JSDOM(html, { url: origin + "/", resources: "usable", runScripts: "dangerously", pretendToBeVisual: true,
    beforeParse(window) { window.structuredClone = v => nodeClone(v); window.CSS = window.CSS || {}; window.CSS.escape = window.CSS.escape || (v => String(v).replace(/[^a-zA-Z0-9_-]/g, c => "\\" + c)); if (!window.Element.prototype.scrollIntoView) window.Element.prototype.scrollIntoView = () => {}; window.fetch = async (input, init = {}) => { const url = new URL(typeof input === "string" ? input : input.url, origin + "/"); const headers = new Headers(init.headers || {}); if (!headers.has("Origin")) headers.set("Origin", origin); headers.set("Cookie", cookie); return nodeFetch(url, { ...init, headers }); }; } });
  if (!(await until(() => dom.window.document.querySelector(readySelector)))) throw new Error("no render " + readySelector);
  return dom;
}
const deployCheckin = doc => {
  doc.querySelector(`[data-rpe-checkin='workday'][data-value='1']`).click();
  doc.querySelector(`[data-rpe-checkin='energy'][data-value='10']`).click();
  doc.querySelector(`[data-rpe-checkin='soreness'][data-value='1']`).click();
  doc.querySelector("[data-rpe-deploy]").click();
};
// The gateway's intended deltas: the intro count word and card 05.
const normalizeGateway = text => text
  .replace("Five programs live here", "Four programs live here")
  .replace(/<div class="card">\n<h3><span>05<\/span>FURNACE<\/h3>[\s\S]*?<\/dl>\n<\/div>\n/, "");

let failures = 0;
const report = (name, same, extra = "") => { console.log(`${same ? "IDENTICAL" : "DIFFERS  "}  ${name} ${extra}`); if (!same) failures++; };

const oldS = await startServer(8841, OLD_DIR);
const newS = await startServer(8842, NEW_DIR);
try {
  const gwOld = await (await oldS.worker.fetch(new Request("https://cgaathletics.fit/"), oldS.env)).text();
  const gwNew = await (await newS.worker.fetch(new Request("https://cgaathletics.fit/"), newS.env)).text();
  report("gateway page (furnace-normalized)", normalizeGateway(gwNew) === gwOld);
  report("gateway page keeps exactly one link", (gwNew.match(/href=/g) ?? []).length === 1);
  report("gateway page names FURNACE as card 05", gwNew.includes("<span>05</span>FURNACE"));

  for (const [label, pin] of [["Jason", "jason-test-pin"], ["Megan", "megan-test-pin"], ["RPE", "rpe-test-pin"]]) {
    const oldShell = await (await fetch(oldS.origin + "/", { headers: { Cookie: await signin(oldS.origin, pin) } })).text();
    const newShell = await (await fetch(newS.origin + "/", { headers: { Cookie: await signin(newS.origin, pin) } })).text();
    report(`${label} shell (strict)`, newShell === oldShell);
  }

  const viewFlows = [
    ["Jason W1D1", "jason-test-pin", ".exercise", async () => {}],
    ["Jason W1D4 conditioning", "jason-test-pin", ".exercise", async doc => {
      doc.querySelector(`button.day[data-day='3']`).click();
      await until(() => doc.querySelector("#view").textContent.includes("Conditioning"));
    }],
    ["Megan W1D1", "megan-test-pin", ".exercise", async () => {}],
    ["RPE deployed HIGH squat day", "rpe-test-pin", "[data-rpe-checkin='energy']", async doc => {
      deployCheckin(doc);
      await until(() => doc.querySelector(".set-card"));
    }]
  ];
  for (const [label, pin, ready, flow] of viewFlows) {
    const oldDom = await loadApp(oldS.origin, await signin(oldS.origin, pin), ready);
    const newDom = await loadApp(newS.origin, await signin(newS.origin, pin), ready);
    await flow(oldDom.window.document); await flow(newDom.window.document);
    report(`${label} view (strict)`,
      newDom.window.document.querySelector("#view").innerHTML === oldDom.window.document.querySelector("#view").innerHTML);
    oldDom.window.close(); newDom.window.close();
  }

  // Athlete member: shell + deployed view, strict.
  const makeAthlete = async S => {
    const jasonCookie = await signin(S.origin, "jason-test-pin");
    const created = await (await fetch(S.origin + "/members", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: jasonCookie },
      body: new URLSearchParams({ action: "create", adult: "1", name: "Diff Tester", program: "athlete" }), redirect: "manual"
    })).text();
    const pin = created.match(/<strong>(\d{6})<\/strong>/)?.[1];
    if (!pin) throw new Error("athlete member PIN not issued");
    return signin(S.origin, pin);
  };
  const oldACookie = await makeAthlete(oldS), newACookie = await makeAthlete(newS);
  const oldAShell = await (await fetch(oldS.origin + "/", { headers: { Cookie: oldACookie } })).text();
  const newAShell = await (await fetch(newS.origin + "/", { headers: { Cookie: newACookie } })).text();
  report("Athlete member shell (strict)", newAShell === oldAShell);
  const oldADom = await loadApp(oldS.origin, oldACookie, "[data-rpe-checkin='energy']");
  const newADom = await loadApp(newS.origin, newACookie, "[data-rpe-checkin='energy']");
  deployCheckin(oldADom.window.document); deployCheckin(newADom.window.document);
  await until(() => oldADom.window.document.querySelector(".set-card"));
  await until(() => newADom.window.document.querySelector(".set-card"));
  report("Athlete deployed squat view (strict)",
    newADom.window.document.querySelector("#view").innerHTML === oldADom.window.document.querySelector("#view").innerHTML);
  oldADom.window.close(); newADom.window.close();

  // Conditioning + Progress + Swaps tabs for Jason and RPE (shared
  // files changed additively — prove the renders did not move).
  for (const [label, pin, ready] of [["Jason", "jason-test-pin", ".exercise"], ["RPE", "rpe-test-pin", "[data-rpe-checkin='energy']"]]) {
    for (const tab of ["conditioning", "progress", "swaps"]) {
      const oldDom = await loadApp(oldS.origin, await signin(oldS.origin, pin), ready);
      const newDom = await loadApp(newS.origin, await signin(newS.origin, pin), ready);
      for (const dom of [oldDom, newDom]) {
        dom.window.location.hash = tab;
        dom.window.dispatchEvent(new dom.window.Event("hashchange"));
      }
      await until(() => oldDom.window.document.querySelector("#view").textContent.length > 50);
      await until(() => newDom.window.document.querySelector("#view").textContent.length > 50);
      report(`${label} ${tab} tab (strict)`,
        newDom.window.document.querySelector("#view").innerHTML === oldDom.window.document.querySelector("#view").innerHTML);
      oldDom.window.close(); newDom.window.close();
    }
  }
} finally { oldS.server.close(); newS.server.close(); }
console.log(failures ? `\n${failures} render-diff failures` : "\nrender-diff clean");
process.exit(failures ? 1 : 0);

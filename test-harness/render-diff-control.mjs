// Render-diff for the Control Room ship: renders the same shells and
// views against the PRE-CHANGE baseline build (entitlements + Furnace,
// no control room) and the NEW build, then asserts:
//  - the gateway page and the sign-in page are byte-identical;
//  - every account's shell is byte-identical (Jason's included — the
//    Control Room link is a runtime injection, not shell markup);
//  - the rendered views are byte-identical for Jason (two weeks),
//    Megan, and RPE / Athlete / Furnace members (check-in picker and a
//    deployed HIGH session each);
//  - Jason's rendered header differs by exactly the Control Room link
//    and nothing else; Megan's and a member's headers are identical;
//  - the members station page is byte-identical.
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { Readable } from "node:stream";
import { JSDOM } from "jsdom";

const NEW_DIR = "/home/hatch/workspace/control-room-build/production-source/";
const OLD_DIR = "/home/hatch/workspace/control-room-build/baseline2-source/";
execFileSync("node", ["scripts/build.mjs"], { cwd: OLD_DIR, stdio: "inherit" });
execFileSync("node", ["scripts/build.mjs"], { cwd: NEW_DIR, stdio: "inherit" });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, timeout = 9000, step = 25) {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (fn()) return true; await sleep(step); }
  return fn();
}
function makeEnv(schema) {
  const database = new DatabaseSync(":memory:");
  database.exec(schema);
  return { DB: { prepare(sql) { const st = database.prepare(sql); const wrap = v => ({ first: async () => st.get(...v), run: async () => st.run(...v), all: async () => ({ results: st.all(...v) }) }); return { bind: (...v) => wrap(v), ...wrap([]) }; } },
    APP_PIN: "jason-test-pin", MEGAN_PIN: "megan-test-pin", RPE_PIN: "rpe-test-pin", SESSION_SECRET: "diff-secret" };
}
async function startServer(port, dir) {
  const workerSource = await readFile(dir + "dist/server/index.js", "utf8");
  const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"));
  const schema = await readFile(dir + "drizzle/0000_training_logs.sql", "utf8");
  const env = makeEnv(schema);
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
async function loadApp(origin, cookie, path = "/") {
  const nodeFetch = globalThis.fetch, nodeClone = globalThis.structuredClone;
  const html = await (await nodeFetch(origin + path, { headers: { Cookie: cookie } })).text();
  const dom = new JSDOM(html, { url: origin + path, resources: "usable", runScripts: "dangerously", pretendToBeVisual: true,
    beforeParse(window) { window.structuredClone = v => nodeClone(v); window.CSS = window.CSS || {}; window.CSS.escape = window.CSS.escape || (v => String(v).replace(/[^a-zA-Z0-9_-]/g, c => "\\" + c)); if (!window.Element.prototype.scrollIntoView) window.Element.prototype.scrollIntoView = () => {}; window.fetch = async (input, init = {}) => { const url = new URL(typeof input === "string" ? input : input.url, origin + "/"); const headers = new Headers(init.headers || {}); if (!headers.has("Origin")) headers.set("Origin", origin); headers.set("Cookie", cookie); return nodeFetch(url, { ...init, headers }); }; } });
  if (!(await until(() => dom.window.document.querySelector("#view")?.textContent.trim().length > 0))) throw new Error("no render at " + path);
  return dom;
}
const deployCheckin = doc => {
  doc.querySelector(`[data-rpe-checkin='workday'][data-value='1']`)?.click();
  doc.querySelector(`[data-rpe-checkin='energy'][data-value='10']`)?.click();
  doc.querySelector(`[data-rpe-checkin='soreness'][data-value='1']`)?.click();
  doc.querySelector("[data-rpe-deploy]")?.click();
};
const headerHTML = dom => {
  const clone = dom.window.document.querySelector(".top-inner").cloneNode(true);
  const status = clone.querySelector("#journal-status");
  if (status) status.textContent = "";
  return clone.innerHTML;
};
let failures = 0;
const report = (name, same, extra = "") => { console.log(`${same ? "IDENTICAL" : "DIFFERS  "}  ${name} ${extra}`); if (!same) failures++; };

const oldS = await startServer(8851, OLD_DIR);
const newS = await startServer(8852, NEW_DIR);
try {
  const gwOld = await (await oldS.worker.fetch(new Request("https://cgaathletics.fit/"), oldS.env)).text();
  const gwNew = await (await newS.worker.fetch(new Request("https://cgaathletics.fit/"), newS.env)).text();
  report("gateway page", gwNew === gwOld);
  const siOld = await (await oldS.worker.fetch(new Request("http://x/signin"), oldS.env)).text();
  const siNew = await (await newS.worker.fetch(new Request("http://x/signin"), newS.env)).text();
  report("sign-in page", siNew === siOld);

  for (const [label, pin] of [["jason", "jason-test-pin"], ["megan", "megan-test-pin"], ["rpe demo", "rpe-test-pin"]]) {
    const oldCookie = await signin(oldS.origin, pin);
    const newCookie = await signin(newS.origin, pin);
    const oldShell = await (await fetch(oldS.origin + "/", { headers: { Cookie: oldCookie } })).text();
    const newShell = await (await fetch(newS.origin + "/", { headers: { Cookie: newCookie } })).text();
    report(`${label} shell`, newShell === oldShell);
    const oldDom = await loadApp(oldS.origin, oldCookie);
    const newDom = await loadApp(newS.origin, newCookie);
    report(`${label} initial view`,
      newDom.window.document.querySelector("#view").innerHTML === oldDom.window.document.querySelector("#view").innerHTML);
    if (label === "jason") {
      const oldHeader = headerHTML(oldDom);
      const newHeader = headerHTML(newDom);
      const link = '<a href="/control" class="members-link">Control Room</a>';
      report("jason header = baseline + Control Room link only",
        newHeader.includes(link) && newHeader.replace(link, "") === oldHeader);
      oldDom.window.document.querySelector('[data-week="9"]')?.click();
      newDom.window.document.querySelector('[data-week="9"]')?.click();
      await until(() => newDom.window.document.querySelector("#view").textContent.includes("Week 10"));
      await until(() => oldDom.window.document.querySelector("#view").textContent.includes("Week 10"));
      report("jason week 10 view",
        newDom.window.document.querySelector("#view").innerHTML === oldDom.window.document.querySelector("#view").innerHTML);
      const oldStation = await (await fetch(oldS.origin + "/members", { headers: { Cookie: oldCookie } })).text();
      const newStation = await (await fetch(newS.origin + "/members", { headers: { Cookie: newCookie } })).text();
      report("members station page", newStation === oldStation);
    } else {
      report(`${label} header`, headerHTML(newDom) === headerHTML(oldDom));
    }
    oldDom.window.close(); newDom.window.close();
  }

  // Members on each template: picker view, then a deployed HIGH session.
  for (const program of ["rpe", "athlete", "furnace"]) {
    const views = {};
    for (const [side, S] of [["old", oldS], ["new", newS]]) {
      const jasonCookie = await signin(S.origin, "jason-test-pin");
      const created = await (await fetch(S.origin + "/members", { method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: jasonCookie },
        body: new URLSearchParams({ action: "create", adult: "1", name: "Diff Member", program }) })).text();
      const pin = created.match(/<strong>(\d{6})<\/strong>/)?.[1];
      const cookie = await signin(S.origin, pin);
      const dom = await loadApp(S.origin, cookie);
      const picker = dom.window.document.querySelector("#view").innerHTML;
      deployCheckin(dom.window.document);
      await until(() => !dom.window.document.querySelector("[data-rpe-deploy]"));
      const deployed = dom.window.document.querySelector("#view").innerHTML;
      views[side] = { picker, deployed };
      dom.window.close();
    }
    report(`${program} member picker view`, views.new.picker === views.old.picker);
    report(`${program} member deployed view`, views.new.deployed === views.old.deployed);
  }
} finally {
  oldS.server.close(); newS.server.close();
}
console.log(failures ? `\n${failures} render diffs FAILED` : "\nrender diff: all surfaces identical (header delta = the one link)");
process.exit(failures ? 1 : 0);

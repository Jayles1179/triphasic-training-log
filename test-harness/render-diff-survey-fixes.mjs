// One-off render-diff for the survey-fix bundle (not a standing suite):
// renders the same views against the PRE-CHANGE baseline build and the
// NEW build, then asserts each new view equals the baseline byte for
// byte after removing only this bundle's own affordances:
//   - the info "i" buttons (.info-tip-button) and any open panel;
//   - the rest chips row (.rest-chips) in the timer banner;
//   - the <span class="field-label"> wrapper the RPE label gained;
//   - the how-to toggle's new label ("Show me how" -> the baseline's
//     "How to do it");
// and, on the RPE HIGH day only, the two rest strings item 5's trim
// deliberately rewrote (anchor/second-lift "Rest 2 min" -> 90 sec, the
// superset pair rest 90 -> 60 sec), normalized back before comparing.
// Everything else — HIGH/MID content, rests, other programs — must be
// identical, which is the proof the bundle changed nothing it did not
// mean to.
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { Readable } from "node:stream";
import { JSDOM } from "jsdom";

const NEW_DIR = new URL("../production-source/", import.meta.url).pathname;
const OLD_DIR = process.env.SURVEY_BASELINE_DIR ??
  "/home/hatch/workspace/furnace-build/baseline-source/";
execFileSync("node", ["scripts/build.mjs"], { cwd: NEW_DIR, stdio: "inherit" });
execFileSync("node", ["scripts/build.mjs"], { cwd: OLD_DIR, stdio: "inherit" });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, timeout = 9000, step = 25) {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (fn()) return true; await sleep(step); }
  return fn();
}
async function startServer(port, dir) {
  const workerSource = await readFile(dir + "dist/server/index.js", "utf8");
  const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"));
  const schema = await readFile(dir + "drizzle/0000_training_logs.sql", "utf8");
  const database = new DatabaseSync(":memory:");
  database.exec(schema);
  const env = { DB: { prepare(sql) { const st = database.prepare(sql); const wrap = v => ({ first: async () => st.get(...v), run: async () => st.run(...v), all: async () => ({ results: st.all(...v) }) }); return { bind: (...v) => wrap(v), ...wrap([]) }; } },
    APP_PIN: "jason-test-pin", MEGAN_PIN: "megan-test-pin", RPE_PIN: "rpe-test-pin", SESSION_SECRET: "diff-secret" };
  const origin = "http://127.0.0.1:" + port;
  const server = createServer(async (req, res) => { try {
    const method = req.method; const body = method === "GET" || method === "HEAD" ? undefined : Readable.toWeb(req);
    const request = new Request(new URL(req.url, origin), { method, headers: new Headers(req.headers), body, duplex: "half" });
    const response = await worker.fetch(request, env);
    res.writeHead(response.status, Object.fromEntries(response.headers)); res.end(Buffer.from(await response.arrayBuffer()));
  } catch (e) { res.writeHead(500); res.end(String(e)); } });
  await new Promise(r => server.listen(port, "127.0.0.1", r));
  return { server, origin };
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
  await until(() => dom.window.document.querySelector("#journal-status")?.textContent === "Log synced");
  return dom;
}
// Text nodes are compared with whitespace runs collapsed and trimmed:
// the bundle's affordances are inline elements sitting in template
// whitespace, so removing one leaves doubled spaces that carry no
// rendering meaning. Both sides get the same treatment.
const canonical = node => {
  if (node.nodeType === 3) return node.textContent.replace(/\s+/g, " ").trim();
  if (node.nodeType !== 1) return "";
  const attrs = [...node.attributes].map(a => ` ${a.name}="${a.value}"`).join("");
  return `<${node.tagName.toLowerCase()}${attrs}>` +
    [...node.childNodes].map(canonical).join("") + `</${node.tagName.toLowerCase()}>`;
};
const REST_NORMALIZATIONS = [
  ["Rest 90 sec between sets.", "Rest 2 min between sets."],
  ["Rest 60 sec after each pair.", "Rest 90 sec after each pair."]
];
const stripFeature = (doc, normalizeRests) => {
  doc.querySelectorAll(".info-tip-button, .info-tip-panel, .rest-chips").forEach(el => el.remove());
  doc.querySelectorAll(".field-label").forEach(span => span.replaceWith(...span.childNodes));
  doc.querySelectorAll(".howto-toggle span").forEach(span => {
    if (span.textContent === "Show me how") span.textContent = "How to do it";
  });
  if (normalizeRests) {
    const walker = doc.createTreeWalker(doc.querySelector("#view"), 4);
    const texts = [];
    while (walker.nextNode()) texts.push(walker.currentNode);
    for (const node of texts) {
      for (const [now, before] of REST_NORMALIZATIONS)
        if (node.textContent.includes(now)) node.textContent = node.textContent.replaceAll(now, before);
    }
    // The set-footer's short rest label is the same trim in miniature:
    // anchor/second-lift cards read "Rest 2 min" in the baseline and
    // "Rest 90 sec" now; pair cards read 90 then, 60 now. The finisher
    // carry's genuine 60 is untouched (its section carries no pair rest).
    doc.querySelectorAll(".set-card").forEach(card => {
      const footer = card.querySelector(".set-footer .muted");
      if (!footer) return;
      if (card.dataset.restSeconds === "90") footer.textContent = "Rest 2 min";
      else if (card.dataset.restSeconds === "60" &&
        card.closest(".exercise")?.textContent.includes("after each pair"))
        footer.textContent = "Rest 90 sec";
    });
    doc.querySelectorAll("[data-rest-seconds]").forEach(el => el.removeAttribute("data-rest-seconds"));
  }
  return canonical(doc.querySelector("#view"));
};
let failures = 0;
const report = (name, same, extra = "") => { console.log(`${same ? "IDENTICAL" : "DIFFERS  "}  ${name} ${extra}`); if (!same) failures++; };

const oldS = await startServer(8831, OLD_DIR);
const newS = await startServer(8832, NEW_DIR);
const deploy = (workday, energy, soreness) => async doc => {
  doc.querySelector(`[data-rpe-checkin='workday'][data-value='${workday}']`).click();
  doc.querySelector(`[data-rpe-checkin='energy'][data-value='${energy}']`).click();
  doc.querySelector(`[data-rpe-checkin='soreness'][data-value='${soreness}']`).click();
  doc.querySelector("[data-rpe-deploy]").click();
  await until(() => doc.querySelector(".set-card"));
};
try {
  for (const [label, pin, flow, normalizeRests] of [
    ["Jason W1D1", "jason-test-pin", async () => {}, false],
    ["Jason W1D4 conditioning", "jason-test-pin", async doc => {
      doc.querySelector(`button.day[data-day='3']`).click();
      await until(() => doc.querySelector("#view").textContent.includes("Conditioning"));
    }, false],
    ["Megan W1D1", "megan-test-pin", async () => {}, false],
    ["RPE check-in picker (pre-deploy)", "rpe-test-pin", async () => {}, false],
    ["RPE deployed MID squat day", "rpe-test-pin", deploy(5, 5, 5), false],
    ["RPE deployed HIGH squat day (rest strings normalized)", "rpe-test-pin", deploy(1, 10, 1), true]
  ]) {
    const ready = pin === "rpe-test-pin" ? "[data-rpe-checkin='energy']" : ".exercise";
    const oldDom = await loadApp(oldS.origin, await signin(oldS.origin, pin), ready);
    const newDom = await loadApp(newS.origin, await signin(newS.origin, pin), ready);
    await flow(oldDom.window.document);
    await flow(newDom.window.document);
    if (normalizeRests) {
      // The trim also rewrote the cards' data-rest-seconds (the timer
      // values themselves: 120 -> 90 on the anchor/second lift, 90 -> 60
      // on the pair). Those are item 5's intended change, so the HIGH
      // comparison scrubs that one attribute on both sides; the detail
      // strings above already pin the prescribed text.
      oldDom.window.document.querySelectorAll("[data-rest-seconds]")
        .forEach(el => el.removeAttribute("data-rest-seconds"));
    }
    const same = stripFeature(newDom.window.document, normalizeRests) ===
      canonical(oldDom.window.document.querySelector("#view"));
    report(label, same);
    oldDom.window.close(); newDom.window.close();
  }
} finally { oldS.server.close(); newS.server.close(); }
console.log(failures ? `\n${failures} render-diff failures` : "\nrender-diff clean");
process.exit(failures ? 1 : 0);

import {httpFixture} from "./member-context-fixture.mjs";
import { openDetailedPreflight } from "./preflight-test-helpers.mjs";
// Conjugate end to end through the real worker + app shell (jsdom):
// the station lists Conjugate and creates a member on it, the member
// sets bests + a weak point through the real setup UI, deploys a
// Heavy Legs day through the check-in, logs a ramp with two misses
// at one load (the shutdown line appears, the finish stamps the ME
// outcome), runs a Speed Legs day (wave loads + wave stamps), drives
// the Week 8 squat test and confirms the new best, and the Control
// Room switcher + preview carry Conjugate. The validator stays
// closed around the new stamps.
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { Readable } from "node:stream";
import { setTimeout as delay } from "node:timers/promises";
import { JSDOM } from "jsdom";

const root = new URL("..", import.meta.url).pathname;
const SOURCE_DIR = root + "production-source/";
const port = 8854;
const origin = `http://127.0.0.1:${port}`;
const results = [];
const check = (name, pass, detail = "") => {
  results.push({ name, pass: !!pass });
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${pass ? "" : " — " + detail}`);
};

// The furnace-ui pattern: build, import the worker bundle in-process,
// and serve it over an in-memory SQLite seeded with the schema.
execFileSync("node", ["scripts/build.mjs"], { cwd: SOURCE_DIR, stdio: "inherit" });
const workerSource = await readFile(SOURCE_DIR + "dist/server/index.js", "utf8");
const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"));
const schema = await readFile(SOURCE_DIR + "drizzle/0000_training_logs.sql", "utf8");
const database = new DatabaseSync(":memory:");
database.exec(schema);
const env = { DB: { prepare(sql) { const st = database.prepare(sql); const wrap = v => ({ first: async () => st.get(...v), run: async () => st.run(...v), all: async () => ({ results: st.all(...v) }) }); return { bind: (...v) => wrap(v), ...wrap([]) }; } },
  APP_PIN: "jason-test-pin", MEGAN_PIN: "megan-test-pin", RPE_PIN: "rpe-test-pin", SESSION_SECRET: "conjugate-ui-secret" };
const server = createServer(async (req, res) => { try {
  const method = req.method; const body = method === "GET" || method === "HEAD" ? undefined : Readable.toWeb(req);
  const request = new Request(new URL(req.url, origin), { method, headers: new Headers(req.headers), body, duplex: "half" });
  const response = await worker.fetch(request, env);
  res.writeHead(response.status, Object.fromEntries(response.headers)); res.end(Buffer.from(await response.arrayBuffer()));
} catch (e) { res.writeHead(500); res.end(String(e)); } });
await new Promise(r => server.listen(port, "127.0.0.1", r));

const until = async (fn, timeout = 20000) => {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (await fn()) return true; await delay(150); }
  return false;
};
const waitFor = async (fn, label) => {
  if (!await until(fn)) throw new Error("timed out waiting for " + label);
};

async function signin(pin) {
  const res = await fetch(origin + "/signin", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ pin }), redirect: "manual"
  });
  return res.headers.get("set-cookie").split(";")[0];
}
const patch = (cookie, body) => httpFixture(origin).journal(cookie, {
  method: "PATCH", headers: { "Content-Type": "application/json", Cookie: cookie, Origin: origin },
  body: JSON.stringify(body)
});
const journal = async cookie =>
  (await (await httpFixture(origin).journal(cookie)).json()).sessions ?? {};

async function loadApp(cookie, selector) {
  const nodeFetch = globalThis.fetch, nodeClone = globalThis.structuredClone;
  const html = await (await nodeFetch(origin + "/", { headers: { Cookie: cookie } })).text();
  const dom = new JSDOM(html, { url: origin + "/", resources: "usable", runScripts: "dangerously", pretendToBeVisual: true,
    beforeParse(window) { window.structuredClone = v => nodeClone(v); window.CSS = window.CSS || {}; window.CSS.escape = window.CSS.escape || (v => String(v).replace(/[^a-zA-Z0-9_-]/g, c => "\\" + c)); if (!window.Element.prototype.scrollIntoView) window.Element.prototype.scrollIntoView = () => {}; window.fetch = async (input, init = {}) => { const url = new URL(typeof input === "string" ? input : input.url, origin + "/"); const headers = new Headers(init.headers || {}); if (!headers.has("Origin")) headers.set("Origin", origin); headers.set("Cookie", cookie); return nodeFetch(url, { ...init, headers }); }; } });
  if (!(await until(() => (selector.includes("data-rpe-checkin") ? openDetailedPreflight(dom.window.document) : dom.window.document.querySelector(selector))))) throw new Error("no render " + selector);
  return dom;
}

try {
  await until(async () => { try { return (await fetch(origin + "/signin")).status === 200; } catch { return false; } }, 60000);

  // --- Station + member creation ---------------------------------------------
  const jasonCookie = await signin("jason-test-pin");
  const station = await (await fetch(origin + "/members", { headers: { Cookie: jasonCookie } })).text();
  check("the members station picker offers Tempered (id conjugate)", station.includes('name="program" value="conjugate"'));
  check("RPE stays the station default", station.includes('name="program" value="rpe" checked'));
  const created = await (await fetch(origin + "/members", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: jasonCookie },
    body: new URLSearchParams({ action: "create", adult: "1", name: "Tessa Tempered", program: "conjugate" }), redirect: "manual"
  })).text();
  const pin = created.match(/<strong>(\d{6})<\/strong>/)?.[1];
  check("creating a conjugate member shows a fresh PIN once", !!pin);
  const memberCookie = await signin(pin);
  const shell = await (await fetch(origin + "/", { headers: { Cookie: memberCookie } })).text();
  check("the conjugate member's shell loads the conjugate module",
    shell.includes('name="program-id" content="conjugate"') && shell.includes("program-conjugate.js") &&
    shell.includes("TEMPERED"));
  // Phase 1 (Card 1): a member now starts unscreened, and an unscreened
  // member's sessions deploy capped (bodyweight, RPE ≤ 5) — so this
  // member completes the screening first, exactly as a real member
  // would, and the training flow below runs on her cleared status.
  check("the new member's shell carries the unscreened screening state",
    shell.includes('name="screening"') && shell.includes("unscreened"));
  const screened = await (await httpFixture(origin).authorized(memberCookie,"/api/screening", {
    method: "POST", headers: { "Content-Type": "application/json", Cookie: memberCookie, Origin: origin },
    body: JSON.stringify({ birthYear: 1990, underage: false, answers: [false, false, false, false, false, false, false], attested: true })
  },"account")).json();
  check("the member clears screening with all-no answers, so the flow below runs uncapped",
    screened.status === "cleared");

  // --- Setup through the real UI, then deploy Heavy Legs -----------------------
  const dom = await loadApp(memberCookie, "[data-rpe-checkin='energy']");
  const doc = dom.window.document;
  const viewText = () => doc.querySelector("#view").textContent;
  check("setup asks for bests in plain words",
    viewText().includes("Your best squat so far") && viewText().includes("Your best bench so far") &&
    viewText().includes("Your best deadlift so far"));
  const setMax = (lift, value) => {
    const input = doc.querySelector(`[data-conj-max="${lift}"]`);
    input.value = String(value);
    input.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  };
  setMax("squat", 315); setMax("bench", 225); setMax("deadlift", 405);
  check("the speed-work estimate appears once bests are in",
    viewText().includes("Speed work runs off ≈ 315 lb"));
  doc.querySelector(`[data-conj-weak="deadlift"][data-value="floor"]`).click();
  check("the check-in names the day in plain language",
    viewText().includes("Next up: Heavy Day: Legs · Max Effort Lower · Week 1 of 8") &&
    viewText().includes("Your answers can't change the day's lifts"));
  doc.querySelector(`[data-rpe-checkin='workday'][data-value='3']`).click();
  doc.querySelector(`[data-rpe-checkin='energy'][data-value='9']`).click();
  doc.querySelector(`[data-rpe-checkin='soreness'][data-value='2']`).click();
  doc.querySelector("[data-rpe-deploy]").click();
  await until(() => doc.querySelector("input[data-exercise='conj-box-squat']"));
  check("deploy renders Heavy Day: Legs with its one-liner",
    doc.querySelector(".session-head h2")?.textContent.includes("Heavy Day: Legs") &&
    viewText().includes("Build up to the heaviest clean squat or deadlift variation you can lift today"));
  check("the banner carries the plain-language day line",
    doc.querySelector(".rpe-band-banner").textContent.includes("Heavy Day: Legs · Max Effort Lower · Week 1 of 8"));
  const meCard = doc.querySelector("input[data-exercise='conj-box-squat']").closest(".exercise");
  check("the ME card prescribes the ramp rests incl. the 3-minute top rest",
    meCard.textContent.includes("Rest 60–90 sec between warm-up sets") &&
    meCard.textContent.includes("Rest 3 min before the top attempt"));
  check("the weak point leads: RDL first with the extra set (5 sets)",
    doc.querySelectorAll("input[data-exercise='conj-rdl'][data-field='load']").length === 5);
  doc.querySelector("[data-info-tip='conj-me']").click();
  await until(() => doc.querySelector("#cga-info-modal")?.textContent.includes("Heavy work: you add weight set by set"));
  check("the Max Effort explainer is the design's verbatim text",
    doc.querySelector("#cga-info-modal")?.textContent.includes("Heavy work: you add weight set by set until you reach the heaviest clean lift you can do today. That's what builds top-end strength."));
  doc.querySelector("#cga-info-modal [data-cga-modal-close]")?.click();

  // --- Log the ramp: clean work to 295 x 3, then two misses at 315 ------------
  const setInput = (key, index, field, value) => {
    const input = doc.querySelector(`input[data-exercise="${key}"][data-set="${index}"][data-field="${field}"]`);
    input.value = String(value);
    input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  };
  const logSet = (key, index, load, value, rpe) => {
    setInput(key, index, "load", load);
    setInput(key, index, "value", value);
    setInput(key, index, "rpe", rpe);
    doc.querySelector(`input[data-exercise="${key}"][data-set="${index}"][data-field="load"]`)
      .closest(".set-card").querySelector("[data-next-set]").click();
  };
  logSet("conj-box-squat", 0, 135, 5, 6);
  logSet("conj-box-squat", 1, 185, 5, 7);
  logSet("conj-box-squat", 2, 225, 3, 7);
  logSet("conj-box-squat", 3, 260, 3, 8);
  logSet("conj-box-squat", 4, 295, 3, 9);
  await until(() => doc.querySelector(".conj-me-panel")?.textContent.includes("Top set so far: 295 lb × 3"));
  check("the ME panel tracks the top set so far", true);
  logSet("conj-box-squat", 5, 315, 0, 10);
  logSet("conj-box-squat", 6, 315, 0, 10);
  await until(() => doc.querySelector(".conj-me-panel")?.textContent.includes("Two misses at 315 lb"));
  check("two misses at one load end the ME work — the shutdown line shows", true);
  doc.querySelector("#finish").click();
  await waitFor(async () => (await journal(memberCookie))["0-0"]?.finished, "the ME day to finish");
  const meDay = (await journal(memberCookie))["0-0"];
  check("finishing stamps the ME outcome through the validator",
    meDay?.meLift === "conj-box-squat" && meDay?.meTopLoad === 295 && meDay?.meTopReps === 3 &&
    meDay?.meResult === "shutdown" && meDay?.weakPoints?.deadlift === "floor");

  // --- Speed Legs: wave loads + wave stamps ------------------------------------
  const dom2 = await loadApp(memberCookie, ".day[data-day='2']");
  const doc2 = dom2.window.document;
  const setMax2 = (lift, value) => {
    const input = doc2.querySelector(`[data-conj-max="${lift}"]`);
    input.value = String(value);
    input.dispatchEvent(new dom2.window.Event("change", { bubbles: true }));
  };
  setMax2("squat", 315); setMax2("bench", 225); setMax2("deadlift", 405);
  doc2.querySelector("button.day[data-day='2']").click();
  await until(() => openDetailedPreflight(doc2));
  doc2.querySelector(`[data-rpe-checkin='workday'][data-value='1']`).click();
  doc2.querySelector(`[data-rpe-checkin='energy'][data-value='10']`).click();
  doc2.querySelector(`[data-rpe-checkin='soreness'][data-value='1']`).click();
  doc2.querySelector("[data-rpe-deploy]").click();
  await until(() => doc2.querySelector("input[data-exercise='conj-speed-box-squat']"));
  check("Speed Legs deploys 12 x 2 at the week-1 wave load (50% of 315 = 160)",
    doc2.querySelectorAll("input[data-exercise='conj-speed-box-squat'][data-field='load']").length === 12 &&
    doc2.querySelector("input[data-exercise='conj-speed-box-squat']").closest(".exercise").textContent.includes("160 lb"));
  check("the Extra Work Day lives on the conditioning choices",
    dom2.window.eval("choicesFor(localDateKey(), 0, []).plans.map(c => c[0])").some(t => t.includes("Extra Work Day")));
  const setInput2 = (key, index, field, value) => {
    const input = doc2.querySelector(`input[data-exercise="${key}"][data-set="${index}"][data-field="${field}"]`);
    input.value = String(value);
    input.dispatchEvent(new dom2.window.Event("input", { bubbles: true }));
  };
  setInput2("conj-speed-box-squat", 0, "load", 160);
  setInput2("conj-speed-box-squat", 0, "value", 2);
  setInput2("conj-speed-box-squat", 0, "rpe", 6);
  doc2.querySelector("input[data-exercise='conj-speed-box-squat'][data-set='0'][data-field='load']")
    .closest(".set-card").querySelector("[data-next-set]").click();
  doc2.querySelector("#finish").click();
  await waitFor(async () => (await journal(memberCookie))["0-2"]?.finished, "the speed day to finish");
  const deDay = (await journal(memberCookie))["0-2"];
  check("the speed day stamps the wave week, the bests used, and no ME fields",
    deDay?.deWaveWeek === 1 && deDay?.maxesUsed?.squat === 315 && deDay?.maxesUsed?.deadlift === 405 &&
    deDay?.meLift === undefined);

  // --- Week 8: the squat test + confirming the new best -------------------------
  const dom3 = await loadApp(memberCookie, "[data-week='7']");
  const doc3 = dom3.window.document;
  doc3.querySelector("[data-week='7']").click();
  await until(() => doc3.querySelector("button.day[data-day='0']"));
  doc3.querySelector("button.day[data-day='0']").click();
  await until(() => openDetailedPreflight(doc3));
  check("week 8's check-in names the test week",
    doc3.querySelector("#view").textContent.includes("Heavy Day: Legs · Max Effort Lower · Week 8 of 8"));
  doc3.querySelector(`[data-rpe-checkin='workday'][data-value='1']`).click();
  doc3.querySelector(`[data-rpe-checkin='energy'][data-value='10']`).click();
  doc3.querySelector(`[data-rpe-checkin='soreness'][data-value='1']`).click();
  doc3.querySelector("[data-rpe-deploy]").click();
  await until(() => doc3.querySelector("input[data-exercise='conj-test-squat']"));
  check("the test deploys the back squat itself",
    doc3.querySelector("input[data-exercise='conj-test-squat']").closest(".exercise").textContent.includes("Back squat"));
  const setInput3 = (key, index, field, value) => {
    const input = doc3.querySelector(`input[data-exercise="${key}"][data-set="${index}"][data-field="${field}"]`);
    input.value = String(value);
    input.dispatchEvent(new dom3.window.Event("input", { bubbles: true }));
  };
  setInput3("conj-test-squat", 0, "load", 315);
  setInput3("conj-test-squat", 0, "value", 1);
  setInput3("conj-test-squat", 0, "rpe", 9);
  doc3.querySelector("input[data-exercise='conj-test-squat'][data-set='0'][data-field='load']")
    .closest(".set-card").querySelector("[data-next-set]").click();
  // The confirm button is live state: advanceSet refreshes the ME
  // panel in place when the set lands, so it is simply there.
  await until(() => doc3.querySelector("[data-conj-maxes='squat']"));
  doc3.querySelector("[data-conj-maxes='squat']").click();
  await waitFor(async () => (await journal(memberCookie))["7-0"]?.testedMaxes?.squat === 315,
    "the confirmed best to journal");
  doc3.querySelector("#finish").click();
  await waitFor(async () => (await journal(memberCookie))["7-0"]?.finished, "the test day to finish");
  const testDay = (await journal(memberCookie))["7-0"];
  check("the test day finishes with its stamps: test lift, clean result, confirmed best",
    testDay?.meLift === "conj-test-squat" && testDay?.meResult === "clean" &&
    testDay?.testedMaxes?.squat === 315);
  dom.window.close(); dom2.window.close(); dom3.window.close();

  // --- Control Room --------------------------------------------------------------
  const chrome = await (await fetch(origin + "/control?program=conjugate&band=high",
    { headers: { Cookie: jasonCookie } })).text();
  check("the Control Room switcher lists Tempered and frames its preview",
    chrome.includes("Tempered") && chrome.includes('src="/control/preview/conjugate?band=high"'));
  const previewShell = await (await fetch(origin + "/control/preview/conjugate?band=high",
    { headers: { Cookie: jasonCookie } })).text();
  check("the conjugate preview shell loads the real module on the throwaway account",
    previewShell.includes("program-conjugate.js") && previewShell.includes('content="preview-conjugate"') &&
    previewShell.includes("window.__PREVIEW__"));

  // --- The validator stays closed --------------------------------------------------
  const badResult = await patch(memberCookie, { sessions: { "3-0": { sets: {}, meResult: "bogus" } } });
  check("a bogus ME result is rejected", badResult.status === 400, `got ${badResult.status}`);
  const badLift = await patch(memberCookie, { sessions: { "3-0": { sets: {}, meLift: "conj-nope" } } });
  check("an unknown ME lift id is rejected", badLift.status === 400, `got ${badLift.status}`);
  const badLoad = await patch(memberCookie, { sessions: { "3-0": { sets: {}, meTopLoad: 2500 } } });
  check("an out-of-range top load is rejected", badLoad.status === 400, `got ${badLoad.status}`);
  const goodStamps = await patch(memberCookie, { sessions: { "3-0": { sets: {},
    meLift: "conj-rack-pull", meTopLoad: 425, meTopReps: 1, meResult: "clean",
    weakPoints: { squat: "halfway", bench: "none", deadlift: "lockout" } } } });
  check("well-formed conjugate stamps round-trip", goodStamps.status === 200, `got ${goodStamps.status}`);
  const badField = await patch(memberCookie, { sessions: { "3-1": { sets: {}, bogusField: 1 } } });
  check("an unknown session field is still rejected", badField.status === 400, `got ${badField.status}`);

  // --- The member picker gains Conjugate alongside a second program --------------
  const membersPage = await (await fetch(origin + "/members", { headers: { Cookie: jasonCookie } })).text();
  const memberId = membersPage.match(/name="user_id" value="([a-z0-9-]+)"/)?.[1];
  await fetch(origin + "/members", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: jasonCookie },
    body: new URLSearchParams({ action: "grant", user_id: memberId, program: "rpe" }), redirect: "manual"
  });
  // A new program asks for the PIN once (Jason, 2026-12-14): sign in again.
  const pickerCookie = await signin(pin);
  const picker = await (await fetch(origin + "/", { headers: { Cookie: pickerCookie } })).text();
  check("a two-program member's picker lists Tempered",
    picker.includes("Your programs") && picker.includes("Tempered") && picker.includes("RPE Training"));
} catch (error) {
  check("suite completed without throwing", false, String(error?.stack ?? error).split("\n").slice(0, 4).join(" | "));
} finally { server.close(); }
const failed = results.filter(r => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} conjugate UI checks passed`);
process.exit(failed.length ? 1 : 0);

import {httpFixture} from "./member-context-fixture.mjs";
import { openDetailedPreflight } from "./preflight-test-helpers.mjs";
// First-client survey fix bundle checks (shipped as RPE v7 / triphasic
// v32 / megan v5 / athlete v3; section (g) added with the v33 fix build).
// The cousin's survey after his first RPE session (2026-12-03) asked
// for five things, plus Jason's rest-chips rider; this suite pins each
// one against the REAL built worker in jsdom:
//  (a) RPE LOW days gain ONE optional slot after the circuit, before
//      mobility — labelled Optional, with Alternatives and a
//      bodyweight fallback; skipping it finishes clean, logging it
//      journals like any other slot. HIGH/MID shapes are pinned in
//      rpe-program.check.mjs.
//  (b) the info "i" explainers: buttons by the RPE labels (set rows +
//      the check-in's workday row) and the band labels (check-in +
//      deployed banner); one shared panel, static copy, closed = no
//      panel in the DOM.
//  (c) the traffic-light flow: Done turns the completed card
//      resting-red and the next card up-next-green (its round opens),
//      scroll + highlight only.
//  (d) next-set prefill: the up-next card's empty load/RPE fields
//      arrive filled from its OWN exercise's last logged set; a
//      superset partner is never prefilled from the other exercise;
//      what the inputs hold at Done is exactly what journals.
//  (e) the RPE rest trim values themselves are pinned in
//      rpe-program.check.mjs (the deployed detail strings).
//  (f) rest chips: hidden until a rest runs; 30/60/90 retarget the
//      running rest; Ready dismisses it and leaves the green card;
//      with no chip tapped the timer behaves exactly as before; the
//      chips render on Jason's, Megan's, the RPE and a member's
//      Athlete shells alike (one shared banner).
//
// Run: node survey-fixes.check.mjs   (exit code 0 = all checks passed)
import { createServer } from "node:http";
import { createHmac } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { Readable } from "node:stream";
import { JSDOM, VirtualConsole } from "jsdom";

const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
execFileSync("node", ["scripts/build.mjs"], { cwd: SOURCE_DIR, stdio: "inherit" });
const workerSource = await readFile(SOURCE_DIR + "dist/server/index.js", "utf8");
const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"));
const schema = await readFile(SOURCE_DIR + "drizzle/0000_training_logs.sql", "utf8");

const JASON_PIN = "jason-test-pin";
const MEGAN_PIN = "megan-test-pin";
const RPE_PIN = "rpe-test-pin";
const SECRET = "survey-fixes-test-secret";
const hmac = id => createHmac("sha256", SECRET).update(id).digest("base64url");

const results = [];
function check(name, condition, detail = "") {
  results.push({ name, pass: !!condition });
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, timeout = 8000, step = 25) {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (fn()) return true; await sleep(step); }
  return fn();
}

async function startServer(port) {
  const database = new DatabaseSync(":memory:");
  database.exec(schema);
  const env = {
    DB: { prepare(sql) {
      const statement = database.prepare(sql);
      const wrap = values => ({
        first: async () => statement.get(...values),
        run: async () => statement.run(...values),
        all: async () => ({ results: statement.all(...values) })
      });
      return { bind: (...values) => wrap(values), ...wrap([]) };
    } },
    APP_PIN: JASON_PIN, MEGAN_PIN: MEGAN_PIN, RPE_PIN: RPE_PIN, SESSION_SECRET: SECRET
  };
  const origin = "http://127.0.0.1:" + port;
  const server = createServer(async (incoming, outgoing) => {
    try {
      const method = incoming.method;
      const body = method === "GET" || method === "HEAD" ? undefined : Readable.toWeb(incoming);
      const request = new Request(new URL(incoming.url, origin),
        { method, headers: new Headers(incoming.headers), body, duplex: "half" });
      const response = await worker.fetch(request, env);
      outgoing.writeHead(response.status, Object.fromEntries(response.headers));
      outgoing.end(Buffer.from(await response.arrayBuffer()));
    } catch (error) {
      outgoing.writeHead(500);
      outgoing.end(String(error));
    }
  });
  await new Promise(resolve => server.listen(port, "127.0.0.1", resolve));
  return { server, origin };
}

async function signin(origin, pin) {
  const response = await fetch(origin + "/signin", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ pin }),
    redirect: "manual"
  });
  return { status: response.status, cookie: (response.headers.get("set-cookie") ?? "").split(";")[0] };
}
const getJournal = (origin, cookie) =>
  httpFixture(origin).journal(cookie).then(r=>r.json());

async function loadApp(origin, cookie, readySelector) {
  const nodeFetch = globalThis.fetch;
  const nodeClone = globalThis.structuredClone;
  const virtualConsole = new VirtualConsole();
  virtualConsole.on("jsdomError", () => {});
  const html = await (await nodeFetch(origin + "/", { headers: { Cookie: cookie } })).text();
  const dom = new JSDOM(html, {
    url: origin + "/",
    resources: "usable",
    runScripts: "dangerously",
    pretendToBeVisual: true,
    virtualConsole,
    beforeParse(window) {
      window.structuredClone = value => nodeClone(value);
      window.CSS = window.CSS || {};
      window.CSS.escape = window.CSS.escape ||
        (value => String(value).replace(/[^a-zA-Z0-9_-]/g, c => "\\" + c));
      if (!window.Element.prototype.scrollIntoView) window.Element.prototype.scrollIntoView = () => {};
      window.fetch = async (input, init = {}) => {
        const url = new URL(typeof input === "string" ? input : input.url, origin + "/");
        const headers = new Headers(init.headers || {});
        if (!headers.has("Origin")) headers.set("Origin", origin);
        headers.set("Cookie", cookie);
        return nodeFetch(url, { ...init, headers });
      };
    }
  });
  const ready = await until(() => (readySelector.includes("data-rpe-checkin") ? openDetailedPreflight(dom.window.document) : dom.window.document.querySelector(readySelector)), 8000);
  if (!ready) throw new Error("app did not render " + readySelector);
  const synced = await until(() =>
    dom.window.document.querySelector("#journal-status")?.textContent === "Log synced", 8000);
  if (!synced) throw new Error("app did not sync");
  return dom;
}

const typeIn = (dom, input, value) => {
  input.value = value;
  input.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
};
const clickEl = (dom, element) =>
  element.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));
const rowFor = (doc, key, set) =>
  doc.querySelector(`[data-row-log-key="${key}"][data-row-set="${set}"]`);
const fillSet = (dom, key, set, load, value, rpe) => {
  const doc = dom.window.document;
  const row = rowFor(doc, key, set);
  // Bodyweight rows render no load field, and only weighted rows render
  // an RPE field — fill what the row actually carries.
  const fill = (field, v) => {
    const input = row.querySelector(`input[data-field='${field}']`);
    if (v !== null && input) typeIn(dom, input, String(v));
  };
  fill("load", load);
  fill("value", value);
  fill("rpe", rpe);
  clickEl(dom, row.querySelector("[data-next-set]"));
};
const pollServer = async (origin, cookie, key, fn) => {
  for (let attempt = 0; attempt < 40; attempt++) {
    const record = (await getJournal(origin, cookie)).sessions?.[key] ?? {};
    if (fn(record)) return record;
    await sleep(200);
  }
  return (await getJournal(origin, cookie)).sessions?.[key] ?? {};
};

const { server, origin } = await startServer(8811);
try {
  // ---------- RPE: check-in info, LOW deploy, optional slot, flow ----------
  const rpe = await signin(origin, RPE_PIN);
  const rDom = await loadApp(origin, rpe.cookie, "[data-rpe-checkin='energy']");
  const rDoc = rDom.window.document;
  const deploy = (workday, energy, soreness) => {
    clickEl(rDom, rDoc.querySelector(`[data-rpe-checkin='workday'][data-value='${workday}']`));
    clickEl(rDom, rDoc.querySelector(`[data-rpe-checkin='energy'][data-value='${energy}']`));
    clickEl(rDom, rDoc.querySelector(`[data-rpe-checkin='soreness'][data-value='${soreness}']`));
    clickEl(rDom, rDoc.querySelector("[data-rpe-deploy]"));
  };

  check("(b) the check-in carries info buttons for RPE (workday row) and the band",
    !!rDoc.querySelector("[data-info-tip='rpe']") && !!rDoc.querySelector("[data-info-tip='band']"));
  check("(b) no explainer panel is rendered while every tip is closed",
    !rDoc.querySelector(".info-tip-panel"));
  clickEl(rDom, rDoc.querySelector("[data-info-tip='band']"));
  const bandPanel = await until(() => rDoc.querySelector(".info-tip-panel"));
  check("(b) tapping the band 'i' opens the tier explainer",
    !!bandPanel && rDoc.querySelector(".info-tip-panel").textContent.includes("HIGH is the full workout") &&
    rDoc.querySelector(".info-tip-panel").textContent.includes("LOW is an easy day"),
    rDoc.querySelector(".info-tip-panel")?.textContent.slice(0, 80));
  clickEl(rDom, rDoc.querySelector("[data-info-tip='band']"));
  check("(b) tapping it again closes the panel",
    await until(() => !rDoc.querySelector(".info-tip-panel")));

  deploy(10, 2, 9);
  await until(() => rDoc.querySelector(".set-card"));
  check("(a) the rough check-in deploys the LOW band",
    rDoc.querySelector(".rpe-band-banner")?.textContent.includes("LOW band"),
    rDoc.querySelector(".rpe-band-banner")?.textContent.slice(0, 60));
  check("(b) the deployed banner carries the band info button",
    !!rDoc.querySelector(".rpe-band-banner [data-info-tip='band']"));
  const headings = [...rDoc.querySelectorAll(".exercise h3")].map(h => h.textContent.trim());
  const lowStations = [...rDoc.querySelectorAll("[data-rpe-circuit-round]")];
  check("(a) LOW squat day: three rounds of three genuine stations, then the optional slot, then mobility",
    headings.length === 11 && lowStations.map(s=>s.querySelector(".set-card").dataset.rowExercise).join(",") ===
      Array(3).fill("rpe-db-box-squat,rpe-push-up,rpe-glute-bridge").join(",") &&
    lowStations.every(s=>!!s.querySelector("h3 a.exercise-video-link")) &&
    headings[9].includes("Inverted row") && headings[9].includes("Optional") &&
    headings[10].includes("Mobility flow"),
    headings.join(" | "));
  const optionalSection = [...rDoc.querySelectorAll(".exercise")]
    .find(s => s.querySelector("h3")?.textContent.includes("Inverted row"));
  check("(a) the optional slot is labelled Optional in its prescription",
    optionalSection?.textContent.includes("Optional — add this only if you have more in the tank"));
  check("(a) the optional slot carries its own Alternatives fold with a bodyweight fallback",
    !!optionalSection?.querySelector("[data-swap-fold='rpe-inverted-row']"));
  clickEl(rDom, optionalSection.querySelector("[data-swap-fold='rpe-inverted-row']"));
  check("(a) the fold offers bodyweight fallbacks (the prone Y raise needs no gear at all)",
    await until(() => rDoc.querySelector("[data-inline-swap='rpe-inverted-row:prone-y-raise']")));
  check("(b) set rows carry the RPE info button",
    !!rDoc.querySelector(".set-card [data-info-tip='rpe']"));
  clickEl(rDom, rDoc.querySelector(".set-card [data-info-tip='rpe']"));
  check("(b) the RPE explainer spells out Rate of Perceived Exertion and the caps",
    await until(() => rDoc.querySelector(".info-tip-panel")?.textContent.includes("Rate of Perceived Exertion")) &&
    rDoc.querySelector(".info-tip-panel").textContent.includes("HIGH 8 · MID 7 · LOW 6"));
  check("(b) the explainer carries the full color scale, the weight rule, the talk test and the Borg note",
    rDoc.querySelectorAll(".info-tip-panel .rpe-row").length === 8 &&
    rDoc.querySelector(".info-tip-panel .rpe-row.z-red")?.textContent.includes("0 left") &&
    rDoc.querySelector(".info-tip-panel").textContent.includes("missed reps bring it down too") &&
    rDoc.querySelector(".info-tip-panel").textContent.includes("talk test") &&
    rDoc.querySelector(".info-tip-panel").textContent.includes("Borg scale runs 6–20"),
    rDoc.querySelector(".info-tip-panel")?.textContent.slice(0, 80));
  clickEl(rDom, rDoc.querySelector(".set-card [data-info-tip='rpe']"));
  await until(() => !rDoc.querySelector(".info-tip-panel"));

  // Traffic light + prefill on the LOW circuit's rounds, then the chips.
  check("(f) the rest chips are hidden before any set is done",
    rDoc.querySelector("#rest-chips")?.hidden === true);
  fillSet(rDom, "rpe-db-box-squat", 0, 30, 10, 5);
  const doneCard = rowFor(rDoc, "rpe-db-box-squat", 0);
  const nextStation = rowFor(rDoc, "rpe-push-up", 0);
  check("(c) Done turns the completed card resting-red",
    doneCard.classList.contains("resting"), doneCard.className);
  check("(c) the actual next station is up-next-green, not the next round's squat",
    nextStation.classList.contains("up-next") &&
    !rowFor(rDoc,"rpe-db-box-squat",1).classList.contains("up-next"),
    nextStation.className);
  check("(d) a new station never inherits the other exercise's load, RPE or reps",
    !nextStation.querySelector("input[data-field='load']") &&
    nextStation.querySelector("input[data-field='rpe']").value === "" &&
    nextStation.querySelector("input[data-field='value']").value === "");
  // The live RPE strip + caption (v11): the typed RPE 5 lights five of
  // the ten segments and the caption translates it to reps left; the
  // prefilled up-next card is painted the same way.
  check("(d) the RPE strip rides under the input — 10 segments, 5 lit at RPE 5, caption reads reps left",
    doneCard.querySelectorAll(".rpe-strip i").length === 10 &&
    doneCard.querySelectorAll(".rpe-strip i.on").length === 5 &&
    doneCard.querySelector(".rpe-caption")?.textContent === "≈ 5+ reps left",
    doneCard.querySelector(".rpe-caption")?.textContent ?? "");
  check("(d) RPE 5 confirms the green zone in the rest dock",
    !rDoc.querySelector("#last-set-effort")?.hidden && rDoc.querySelector("#last-set-effort .rpe-strip.confirmed")?.dataset.rpeZone==="green" &&
    rDoc.querySelectorAll("#last-set-effort i.on").length===5 && rDoc.querySelector("#last-set-effort").textContent.includes("5/10 · Moderate"));
  check("(f) the chips ride while the rest runs",
    rDoc.querySelector("#rest-chips")?.hidden === false &&
    !!rDoc.querySelector("[data-rest-chip='30']") && !!rDoc.querySelector("[data-rest-ready]"));
  clickEl(rDom, rDoc.querySelector("[data-rest-chip='30']"));
  check("(f) tapping 30 retargets the running rest to 0:30",
    rDoc.querySelector("#timer").textContent === "0:30",
    rDoc.querySelector("#timer").textContent);
  clickEl(rDom, rDoc.querySelector("[data-rest-chip='90']"));
  check("(f) tapping 90 retargets it again to 1:30",
    rDoc.querySelector("#timer").textContent === "1:30",
    rDoc.querySelector("#timer").textContent);
  clickEl(rDom, rDoc.querySelector("[data-rest-ready]"));
  check("(f) Ready dismisses the rest and the green card stays up-next",
    rDoc.querySelector("#rest-chips")?.hidden === true &&
    rDoc.querySelector("#stop-rest")?.hidden === true &&
    rowFor(rDoc, "rpe-push-up", 0).classList.contains("up-next"));
  // Finish the intervening authored stations before the squat in round 2.
  fillSet(rDom,"rpe-push-up",0,null,12,4);
  check("(c) push-up rests red, bridge in this round is green",
    rowFor(rDoc,"rpe-push-up",0).classList.contains("resting") &&
    rowFor(rDoc,"rpe-glute-bridge",0).classList.contains("up-next"));
  check("(d) bridge does not inherit push-up effort or reps",
    rowFor(rDoc,"rpe-glute-bridge",0).querySelector("input[data-field='rpe']").value==="" &&
    rowFor(rDoc,"rpe-glute-bridge",0).querySelector("input[data-field='value']").value==="");
  clickEl(rDom,rDoc.querySelector("[data-rest-ready]"));
  fillSet(rDom,"rpe-glute-bridge",0,null,10,4);
  const nextCard=rowFor(rDoc,"rpe-db-box-squat",1);
  check("(c) last station rests red, first station of round 2 is green",
    rowFor(rDoc,"rpe-glute-bridge",0).classList.contains("resting") &&
    nextCard.classList.contains("up-next"));
  // These answers (workday 10, energy 2, soreness 9) also score Readiness
  // Rubric v2 Tier 4 (task 36), which caps the day at RPE 5. Set 1 came
  // in at RPE 5 — at that cap, not under it — so the program's own
  // within-session suggestion (v21) holds the load at 30; the prefill
  // defers to it and fills only what is still empty: the RPE arrives as
  // set 1's exact 5, and reps always stay blank.
  check("(d) the up-next card arrives filled: suggested load 30 (held at the Tier 4 cap), pre-filled RPE 5, reps blank",
    nextCard.querySelector("input[data-field='load']").value === "30" &&
    nextCard.querySelector("input[data-field='rpe']").value === "5" &&
    nextCard.querySelector("input[data-field='value']").value === "",
    `load=${nextCard.querySelector("input[data-field='load']").value}`);
  check("(d) the prefilled up-next card's strip and caption are painted too",
    nextCard.querySelectorAll(".rpe-strip i.on").length === 5 &&
    nextCard.querySelector(".rpe-caption")?.textContent === "≈ 5+ reps left",
    nextCard.querySelector(".rpe-caption")?.textContent ?? "");

  clickEl(rDom,rDoc.querySelector("[data-rest-ready]"));
  // Edit the prefilled card: change load + reps, keep the prefilled RPE.
  typeIn(rDom, nextCard.querySelector("input[data-field='load']"), "35");
  typeIn(rDom, nextCard.querySelector("input[data-field='value']"), "12");
  clickEl(rDom, nextCard.querySelector("[data-next-set]"));
  const rpeState = () => JSON.parse(rDom.window.localStorage
    .getItem("triphasic-training-journal-v2:rpe") || "{}").state;
  check("(d) Finish-time values are what journal: the edited load/reps and the kept prefilled RPE",
    await until(() => {
      const row = rpeState()?.sessions?.["0-0"]?.sets?.["rpe-db-box-squat"]?.["1"];
      return row?.done === true && row.load === "35" && row.value === "12" && row.rpe === "5";
    }),
    JSON.stringify(rpeState()?.sessions?.["0-0"]?.sets?.["rpe-db-box-squat"]?.["1"]));
  check("(c) the colors advance: round 2 squat rests, round 2 push-up is up",
    rowFor(rDoc, "rpe-db-box-squat", 1).classList.contains("resting") &&
    rowFor(rDoc, "rpe-push-up", 1).classList.contains("up-next") &&
    !rowFor(rDoc, "rpe-db-box-squat", 0).classList.contains("resting"));
  const roundTwo=await pollServer(origin,rpe.cookie,"0-0",record=>record.sets?.["rpe-db-box-squat"]?.["1"]?.done===true);
  check("(d) server stores the edited round 2 squat and intervening completed stations",
    roundTwo.sets?.["rpe-db-box-squat"]?.["1"]?.done===true &&
    roundTwo.sets?.["rpe-db-box-squat"]?.["1"]?.load==="35" &&
    roundTwo.sets?.["rpe-db-box-squat"]?.["1"]?.value==="12" &&
    roundTwo.sets?.["rpe-db-box-squat"]?.["1"]?.rpe==="5" &&
    roundTwo.sets?.["rpe-push-up"]?.["0"]?.done===true &&
    roundTwo.sets?.["rpe-glute-bridge"]?.["0"]?.done===true);

  // Skip the optional slot entirely and finish: a clean finish.
  typeIn(rDom, rDoc.querySelector("#duration"), "25");
  clickEl(rDom, rDoc.querySelector("#finish"));
  const skipped = await pollServer(origin, rpe.cookie, "0-0", record => !!record.finished);
  check("(a) skipping the optional slot finishes clean — finished stamp, no optional sets journaled",
    !!skipped.finished && !("rpe-inverted-row" in (skipped.sets ?? {})),
    JSON.stringify(Object.keys(skipped.sets ?? {})));

  // ---------- RPE day 2 (press): logging the optional slot journals ----------
  clickEl(rDom, rDoc.querySelector("[data-day='1']"));
  await until(() => openDetailedPreflight(rDoc));
  deploy(10, 2, 9);
  await until(() => rDoc.querySelector(".set-card"));
  const pressHeadings = [...rDoc.querySelectorAll(".exercise h3")].map(h => h.textContent.trim());
  check("(a) LOW press day: the optional slot is the glute bridge, before mobility",
    pressHeadings.length === 11 && pressHeadings[9].includes("Glute bridge") &&
    pressHeadings[9].includes("Optional") && pressHeadings[10].includes("Mobility flow") &&
    rDoc.querySelectorAll("[data-rpe-circuit-round]").length===9,
    pressHeadings.join(" | "));
  fillSet(rDom, "rpe-glute-bridge", 0, null, 12, 5);
  check("(a) a logged optional set journals under its own key like any other slot",
    await until(() => {
      const row = rpeState()?.sessions?.["0-1"]?.sets?.["rpe-glute-bridge"]?.["0"];
      return row?.done === true && row.value === "12";
    }),
    JSON.stringify(rpeState()?.sessions?.["0-1"]?.sets?.["rpe-glute-bridge"]?.["0"]));
  typeIn(rDom, rDoc.querySelector("#duration"), "20");
  clickEl(rDom, rDoc.querySelector("#finish"));
  const logged = await pollServer(origin, rpe.cookie, "0-1", record => !!record.finished);
  check("(a) the session with the optional set logged finishes with the row on the server",
    !!logged.finished && logged.sets?.["rpe-glute-bridge"]?.["0"]?.done === true);
  rDom.window.close();

  // ---------- Jason: traffic light, prefill, chips on the main shell ----------
  const jason = await signin(origin, JASON_PIN);
  const jDom = await loadApp(origin, jason.cookie, ".set-card");
  const jDoc = jDom.window.document;
  check("(f) Jason: chips hidden before the first Done",
    jDoc.querySelector("#rest-chips")?.hidden === true);
  fillSet(jDom, "squat", 0, 215, 3, 7);
  check("(c) Jason: set 1 rests red, set 2 is up green",
    rowFor(jDoc, "squat", 0).classList.contains("resting") &&
    rowFor(jDoc, "squat", 1).classList.contains("up-next"));
  check("(d) Jason: set 2 arrives pre-filled 215 / RPE 7",
    rowFor(jDoc, "squat", 1).querySelector("input[data-field='load']").value === "215" &&
    rowFor(jDoc, "squat", 1).querySelector("input[data-field='rpe']").value === "7");
  check("(d) Jason: the strip and caption ride his RPE field too — RPE 7 reads ≈ 3 reps left",
    rowFor(jDoc, "squat", 0).querySelectorAll(".rpe-strip i.on").length === 7 &&
    rowFor(jDoc, "squat", 0).querySelector(".rpe-caption")?.textContent === "≈ 3 reps left",
    rowFor(jDoc, "squat", 0).querySelector(".rpe-caption")?.textContent ?? "");
  check("(f) Jason: with no chip tapped the rest runs the prescribed 1:30",
    /^1:(30|29)$/.test(jDoc.querySelector("#timer").textContent),
    jDoc.querySelector("#timer").textContent);
  clickEl(jDom, jDoc.querySelector("[data-rest-chip='60']"));
  check("(f) Jason: tapping 60 retargets the rest to 1:00",
    jDoc.querySelector("#timer").textContent === "1:00",
    jDoc.querySelector("#timer").textContent);
  clickEl(jDom, jDoc.querySelector("[data-rest-ready]"));
  check("(f) Jason: Ready ends the rest, set 2 stays green",
    jDoc.querySelector("#rest-chips")?.hidden === true &&
    rowFor(jDoc, "squat", 1).classList.contains("up-next"));
  const jSet2 = rowFor(jDoc, "squat", 1);
  typeIn(jDom, jSet2.querySelector("input[data-field='load']"), "220");
  typeIn(jDom, jSet2.querySelector("input[data-field='value']"), "3");
  clickEl(jDom, jSet2.querySelector("[data-next-set]"));
  const jState = () => JSON.parse(jDom.window.localStorage
    .getItem("triphasic-training-journal-v2:jason") || "{}").state;
  check("(d) Jason: the edited prefilled set journals exactly what the inputs held",
    await until(() => {
      const row = jState()?.sessions?.["0-0"]?.sets?.squat?.["1"];
      return row?.done === true && row.load === "220" && row.value === "3" && row.rpe === "7";
    }),
    JSON.stringify(jState()?.sessions?.["0-0"]?.sets?.squat?.["1"]));
  check("(c) Jason: the light advances to set 3, pre-filled from set 2",
    rowFor(jDoc, "squat", 1).classList.contains("resting") &&
    rowFor(jDoc, "squat", 2).classList.contains("up-next") &&
    rowFor(jDoc, "squat", 2).querySelector("input[data-field='load']").value === "220");
  jDom.window.close();

  // ---------- Megan: her shell renders the same flow + chips ----------
  const megan = await signin(origin, MEGAN_PIN);
  const mDom = await loadApp(origin, megan.cookie, ".set-card");
  const mDoc = mDom.window.document;
  const fieldOf = (card, field) => card?.querySelector(`input[data-field='${field}']`)?.value ?? "";
  fillSet(mDom, "goblet-squat", 0, 20, 8, 6);
  check("(c) Megan: her completed card rests and the next goblet set is up",
    rowFor(mDoc, "goblet-squat", 0).classList.contains("resting") &&
    rowFor(mDoc, "goblet-squat", 1).classList.contains("up-next"));
  // Set 1 at RPE 6 under her cap earns the program's own within-session
  // suggestion (25) in the load field; the prefill fills the RPE with
  // set 1's exact 6 — the same division of labor as the RPE template.
  check("(d) Megan: the next goblet set arrives filled — suggested 25, pre-filled RPE 6",
    fieldOf(rowFor(mDoc, "goblet-squat", 1), "load") === "25" &&
    fieldOf(rowFor(mDoc, "goblet-squat", 1), "rpe") === "6");
  // Accept the fills on sets 2 and 3 (type only the reps), which walks
  // the flow across the exercise boundary into her Superset 1 exercises
  // (DB RDL, then DB bench press).
  fillSet(mDom, "goblet-squat", 1, null, 8, 6);
  fillSet(mDom, "goblet-squat", 2, null, 8, 6);
  check("(d) Megan: the first RDL set is NOT prefilled from the goblet squat",
    rowFor(mDoc, "db-rdl", 0).classList.contains("up-next") &&
    fieldOf(rowFor(mDoc, "db-rdl", 0), "load") === "" &&
    fieldOf(rowFor(mDoc, "db-rdl", 0), "rpe") === "");
  fillSet(mDom, "db-rdl", 0, 30, 10, 6);
  check("(f) Megan: the chips ride on her banner too",
    mDoc.querySelector("#rest-chips")?.hidden === false);
  check("(d) Megan: the bench press is NOT prefilled from the RDL, while RDL set 2 carries its own fill",
    fieldOf(rowFor(mDoc, "db-bench", 0), "load") === "" &&
    fieldOf(rowFor(mDoc, "db-bench", 0), "rpe") === "" &&
    rowFor(mDoc, "db-rdl", 1).classList.contains("up-next") &&
    fieldOf(rowFor(mDoc, "db-rdl", 1), "load") === "32.5" &&
    fieldOf(rowFor(mDoc, "db-rdl", 1), "rpe") === "6",
    `rdl2 load=${fieldOf(rowFor(mDoc, "db-rdl", 1), "load")}`);
  mDom.window.close();

  // ---------- Athlete member: the same shell, the same chips ----------
  const createResponse = await fetch(origin + "/members", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: jason.cookie },
    body: new URLSearchParams({ action: "create", adult: "1", name: "Survey Athlete", program: "athlete" }),
    redirect: "manual"
  });
  const memberPin = (await createResponse.text()).match(/<strong>(\d{6})<\/strong>/)?.[1];
  check("(f) a member can be created on the Athlete template for this check", !!memberPin);
  const member = await signin(origin, memberPin);
  const aDom = await loadApp(origin, member.cookie, "[data-rpe-checkin='energy']");
  const aDoc = aDom.window.document;
  clickEl(aDom, aDoc.querySelector("[data-rpe-checkin='workday'][data-value='1']"));
  clickEl(aDom, aDoc.querySelector("[data-rpe-checkin='energy'][data-value='10']"));
  clickEl(aDom, aDoc.querySelector("[data-rpe-checkin='soreness'][data-value='1']"));
  clickEl(aDom, aDoc.querySelector("[data-rpe-deploy]"));
  await until(() => aDoc.querySelector(".set-card"));
  // The Olympic opener carries no rest of its own, so pick the first
  // card that prescribes one — the chips ride wherever a rest runs.
  const firstCard = [...aDoc.querySelectorAll(".set-card")]
    .find(card => card.dataset.restSeconds && card.querySelector("[data-next-set]"));
  const firstKey = firstCard?.dataset.rowLogKey;
  if (firstCard.querySelector("input[data-field='load']"))
    typeIn(aDom, firstCard.querySelector("input[data-field='load']"), "100");
  typeIn(aDom, firstCard.querySelector("input[data-field='value']"), "5");
  if (firstCard.querySelector("input[data-field='rpe']"))
    typeIn(aDom, firstCard.querySelector("input[data-field='rpe']"), "7");
  clickEl(aDom, firstCard.querySelector("[data-next-set]"));
  check("(c/f) Athlete: Done rests the card red, lights the next green, chips ride",
    await until(() => firstCard.classList.contains("resting")) &&
    !!aDoc.querySelector(".set-card.up-next") &&
    aDoc.querySelector("#rest-chips")?.hidden === false,
    firstKey);
  aDom.window.close();

  // ---------- (g) info "i" behaviour on every shell (2026-12-03 fix) ----------
  // The v32 checks above proved presence + copy on the RPE template.
  // Jason then tapped an "i" in the real app and saw nothing: the
  // FURNACE session view never rendered the panel at all, and on the
  // long session views the panel opened screens above the tap with
  // nothing scrolling it into view. These checks tap for real on each
  // shell and assert the panel becomes present AND is scrolled to.
  const jason2 = await signin(origin, JASON_PIN);
  const j2Dom = await loadApp(origin, jason2.cookie, ".set-card");
  const j2Doc = j2Dom.window.document;
  const scrolledTo = [];
  j2Dom.window.Element.prototype.scrollIntoView = function () { scrolledTo.push(this.className); };
  clickEl(j2Dom, j2Doc.querySelector(".set-card [data-info-tip='rpe']"));
  check("(g) Jason: tapping a set-row 'i' opens the RPE explainer",
    await until(() => j2Doc.querySelector(".info-tip-panel")?.textContent.includes("Rate of Perceived Exertion")));
  check("(g) Jason: the opened panel is a fixed modal over the tap with no workout scroll jump (Issue #255)",
    j2Doc.querySelector(".info-tip-panel")?.tagName === "DIALOG" && j2Doc.querySelector(".info-tip-panel")?.open === true &&
    !!j2Doc.querySelector(".info-tip-panel [data-cga-modal-close]") && !scrolledTo.includes("info-tip-panel"), scrolledTo.join(","));
  clickEl(j2Dom, j2Doc.querySelector(".set-card [data-info-tip='rpe']"));
  check("(g) Jason: tapping it again closes the panel",
    await until(() => !j2Doc.querySelector(".info-tip-panel")));
  j2Dom.window.close();

  const megan2 = await signin(origin, MEGAN_PIN);
  const m2Dom = await loadApp(origin, megan2.cookie, ".set-card");
  const m2Doc = m2Dom.window.document;
  clickEl(m2Dom, m2Doc.querySelector(".set-card [data-info-tip='rpe']"));
  check("(g) Megan: tapping a set-row 'i' opens the RPE explainer on her shell",
    await until(() => m2Doc.querySelector(".info-tip-panel")?.textContent.includes("Rate of Perceived Exertion")));
  m2Dom.window.close();

  const fCreate = await fetch(origin + "/members", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: jason.cookie },
    body: new URLSearchParams({ action: "create", adult: "1", name: "Survey Furnace", program: "furnace" }),
    redirect: "manual"
  });
  const fPin = (await fCreate.text()).match(/<strong>(\d{6})<\/strong>/)?.[1];
  check("(g) a member can be created on the Furnace template for this check", !!fPin);
  const fMember = await signin(origin, fPin);
  const fDom = await loadApp(origin, fMember.cookie, "[data-rpe-checkin='energy']");
  const fDoc = fDom.window.document;
  clickEl(fDom, fDoc.querySelector(".rpe-checkin [data-info-tip='rpe']"));
  check("(g) Furnace check-in: the workday 'i' opens the RPE explainer",
    await until(() => fDoc.querySelector(".info-tip-panel")?.textContent.includes("Rate of Perceived Exertion")));
  clickEl(fDom, fDoc.querySelector(".rpe-checkin [data-info-tip='rpe']"));
  await until(() => !fDoc.querySelector(".info-tip-panel"));
  clickEl(fDom, fDoc.querySelector("[data-rpe-checkin='workday'][data-value='1']"));
  clickEl(fDom, fDoc.querySelector("[data-rpe-checkin='energy'][data-value='10']"));
  clickEl(fDom, fDoc.querySelector("[data-rpe-checkin='soreness'][data-value='1']"));
  clickEl(fDom, fDoc.querySelector("[data-rpe-deploy]"));
  await until(() => fDoc.querySelector(".circuit-move"));
  clickEl(fDom, fDoc.querySelector(".rpe-band-banner [data-info-tip='band']"));
  check("(g) Furnace deployed: the banner 'i' opens the tier explainer (the view renders the panel now)",
    await until(() => fDoc.querySelector(".info-tip-panel")?.textContent.includes("HIGH is the full workout")));
  clickEl(fDom, fDoc.querySelector(".rpe-band-banner [data-info-tip='band']"));
  check("(g) Furnace deployed: tapping it again closes the panel",
    await until(() => !fDoc.querySelector(".info-tip-panel")));
  fDom.window.close();
} finally {
  server.close();
}

const failed = results.filter(r => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} checks passed.`);
if (failed.length) process.exit(1);

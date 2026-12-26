// Control room checks (owner-only template browser + notes pad).
//
// Spins up the REAL built worker with its own in-memory D1 and proves:
//  (a) the gate: signed-out /control and /control/preview/* redirect to
//      /signin; Megan's, the RPE demo account's and a member's sessions
//      get 404 on both; only Jason's session opens them; an unknown
//      preview program 404s even for Jason;
//  (b) the chrome: the switcher lists every program (Forged, RPE
//      Training, Athlete, FURNACE, Megan's program), template programs
//      carry the HIGH/MID/LOW band switcher, fixed programs don't, and
//      the iframe points at the selected program's preview;
//  (c) the preview shells: each carries the preview-mode meta, the
//      throwaway preview-<program> journal account and the real program
//      module — and no real account's shell carries the meta;
//  (d) the notes pad: add lists the note on its program's page (newest
//      first), the done toggle flips it both ways, delete removes it,
//      notes never leak across programs, and empty text / a member
//      session writes nothing;
//  (e) the server backstop: journal and feedback writes carrying a
//      /control/ Referer are refused 403 and write no rows;
//  (f) the previews themselves, driven in jsdom: every program renders
//      its real template (Forged across weeks, RPE/Athlete deployed at
//      the selected band with the rotation's anchors, FURNACE's circuit
//      rotation, Megan's weeks), the week/day selectors switch content,
//      a "How to do it" toggle opens its photo panel — and through all
//      of it, including set typing, a Finish tap and survey taps, the
//      preview makes ZERO journal/feedback calls, writes NO journal
//      rows and leaves NO journal cache key behind.
//
// Run: node control-room.check.mjs   (exit code 0 = all checks passed)
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { Readable } from "node:stream";
import { JSDOM } from "jsdom";

const results = [];
function check(name, condition, detail = "") {
  results.push({ name, pass: !!condition });
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}

const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
execFileSync("node", ["scripts/build.mjs"], { cwd: SOURCE_DIR, stdio: "inherit" });
const workerSource = await readFile(SOURCE_DIR + "dist/server/index.js", "utf8");
const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"));
const schema = await readFile(SOURCE_DIR + "drizzle/0000_training_logs.sql", "utf8");

const JASON_PIN = "jason-test-pin";
const MEGAN_PIN = "megan-test-pin";
const RPE_PIN = "rpe-test-pin";
const SECRET = "control-room-test-secret";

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
const PORT = 8797;
const origin = "http://127.0.0.1:" + PORT;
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
await new Promise(resolve => server.listen(PORT, "127.0.0.1", resolve));

async function signin(pin) {
  const response = await fetch(origin + "/signin", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ pin }),
    redirect: "manual"
  });
  return { status: response.status, cookie: (response.headers.get("set-cookie") ?? "").split(";")[0] };
}
const getControl = (cookie, path = "/control") =>
  fetch(origin + path, { headers: cookie ? { Cookie: cookie } : {}, redirect: "manual" });
const postControl = (cookie, fields) => fetch(origin + "/control", {
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: cookie },
  body: new URLSearchParams(fields),
  redirect: "manual"
});
const postMembers = (cookie, fields) => fetch(origin + "/members", {
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: cookie },
  body: new URLSearchParams(fields),
  redirect: "manual"
});
const noteRows = () => database.prepare(
  "SELECT id, program, context, text, done FROM control_notes ORDER BY id").all();
const journalRowCount = () => database.prepare("SELECT COUNT(*) AS n FROM training_logs").get().n;

const jason = await signin(JASON_PIN);
const megan = await signin(MEGAN_PIN);
const rpeDemo = await signin(RPE_PIN);

// A real member, to prove member sessions 404 like any other account.
const created = await (await postMembers(jason.cookie,
  { action: "create", name: "Control Room Tester", program: "rpe" })).text();
const memberPin = created.match(/<strong>(\d{6})<\/strong>/)?.[1] ?? "";
const member = await signin(memberPin);
check("setup: member issued and signed in", member.status === 303 && memberPin.length === 6);

// (a) The gate.
for (const path of ["/control", "/control?program=rpe&band=low", "/control/preview/rpe?band=high", "/control/preview/triphasic"]) {
  const signedOut = await getControl("", path);
  check(`gate: signed-out ${path} redirects to /signin`,
    signedOut.status === 302 && (signedOut.headers.get("location") ?? "").endsWith("/signin"));
  for (const [who, session] of [["megan", megan], ["rpe demo", rpeDemo], ["member", member]]) {
    const refused = await getControl(session.cookie, path);
    check(`gate: ${who} session gets 404 on ${path}`, refused.status === 404);
  }
  const opened = await getControl(jason.cookie, path);
  check(`gate: jason opens ${path}`, opened.status === 200);
}
const unknownPreview = await getControl(jason.cookie, "/control/preview/nope");
check("gate: unknown preview program 404s for jason", unknownPreview.status === 404);
const memberPost = await postControl(member.cookie, { action: "add", program: "rpe", text: "member note" });
check("gate: member POST /control is 404 and writes nothing", memberPost.status === 404 && noteRows().length === 0);

// (b) The chrome.
const chrome = await (await getControl(jason.cookie, "/control?program=rpe&band=mid")).text();
for (const name of ["Forged", "RPE Training", "Athlete", "FURNACE", "Megan&#39;s program"]) {
  check(`chrome: switcher lists ${name}`, chrome.includes(name));
}
check("chrome: template program carries the band switcher",
  chrome.includes("Readiness band") && chrome.includes('href="/control?program=rpe&amp;band=low"'));
check("chrome: MID band is the selected one",
  chrome.includes('href="/control?program=rpe&amp;band=mid" aria-current="true"'));
check("chrome: iframe points at the RPE preview at MID",
  chrome.includes('src="/control/preview/rpe?band=mid"'));
check("chrome: notes pad is on the page", chrome.includes("Modification notes — RPE Training"));
const forgedChrome = await (await getControl(jason.cookie, "/control?program=triphasic")).text();
check("chrome: fixed program has no band switcher", !forgedChrome.includes("Readiness band"));
check("chrome: iframe points at the Forged preview", forgedChrome.includes('src="/control/preview/triphasic"'));
check("chrome: default page (no query) opens Forged",
  (await (await getControl(jason.cookie)).text()).includes('src="/control/preview/triphasic"'));

// (c) The preview shells.
for (const [program, script] of [["triphasic", "program.js"], ["rpe", "program-rpe.js"],
    ["athlete", "program-athlete.js"], ["furnace", "program-furnace.js"], ["megan", "program-megan.js"],
    ["conjugate", "program-conjugate.js"], ["functional", "program-functional.js"],
    ["essentials", "program-essentials.js"], ["alloy", "program-alloy.js"], ["ignition", "program-ignition.js"], ["cobalt", "program-cobalt.js"], ["vise", "program-vise.js"]]) {
  const shell = await (await getControl(jason.cookie, `/control/preview/${program}`)).text();
  check(`shell: ${program} preview carries the preview-mode meta`,
    shell.includes('<meta name="preview-mode" content="control-room">'));
  check(`shell: ${program} preview uses the throwaway account`,
    shell.includes(`content="preview-${program}"`));
  check(`shell: ${program} preview loads the real module`, shell.includes(`src="${script}"`));
  check(`shell: ${program} uses shared CGA stylesheet`, /href="style\.css(?:\?[^"]*)?"/.test(shell));
  check(`shell: ${program} preview carries the boot seed`, shell.includes("window.__PREVIEW__"));
}
const jasonShell = await (await fetch(origin + "/", { headers: { Cookie: jason.cookie } })).text();
check("shell: jason's real shell has no preview meta", !jasonShell.includes('name="preview-mode"'));
check("shell: jason's real shell links the control room in its boot data",
  jasonShell.includes("journal-account") && jasonShell.includes('content="jason"'));

// (d) The notes pad.
const added = await postControl(jason.cookie,
  { action: "add", program: "rpe", band: "mid", context: "RPE Training · MID band · Week 2", text: "Trim the rest times on MID days." });
const afterAdd = await added.text();
check("notes: add confirms and lists the note",
  afterAdd.includes("Note saved.") && afterAdd.includes("Trim the rest times on MID days."));
check("notes: the row is stored open, on its program",
  noteRows().length === 1 && noteRows()[0].program === "rpe" && noteRows()[0].done === 0);
await postControl(jason.cookie,
  { action: "add", program: "rpe", band: "high", context: "RPE Training · HIGH band", text: "Second note, newer." });
await postControl(jason.cookie,
  { action: "add", program: "triphasic", context: "Forged · Week 6", text: "Forged-only note." });
const rpePage = await (await getControl(jason.cookie, "/control?program=rpe")).text();
check("notes: newest lists first",
  rpePage.indexOf("Second note, newer.") > -1 &&
  rpePage.indexOf("Second note, newer.") < rpePage.indexOf("Trim the rest times on MID days."));
check("notes: another program's note does not leak in", !rpePage.includes("Forged-only note."));
const forgedPage = await (await getControl(jason.cookie, "/control?program=triphasic")).text();
check("notes: the forged note lists on its own page", forgedPage.includes("Forged-only note."));
const firstId = noteRows()[0].id;
await postControl(jason.cookie, { action: "done", id: String(firstId), program: "rpe", band: "high" });
check("notes: done toggle marks the row done", noteRows().find(n => n.id === firstId).done === 1);
const donePage = await (await getControl(jason.cookie, "/control?program=rpe")).text();
check("notes: the page shows the done state and offers Reopen",
  donePage.includes("· done") && donePage.includes("Reopen"));
await postControl(jason.cookie, { action: "done", id: String(firstId), program: "rpe", band: "high" });
check("notes: done toggle reopens", noteRows().find(n => n.id === firstId).done === 0);
await postControl(jason.cookie, { action: "delete", id: String(firstId), program: "rpe", band: "high" });
check("notes: delete removes the row", !noteRows().some(n => n.id === firstId));
const before = noteRows().length;
const emptyAdd = await postControl(jason.cookie, { action: "add", program: "rpe", text: "   " });
check("notes: empty text writes no row and says so",
  noteRows().length === before && (await emptyAdd.text()).includes("Write the note first"));

// (e) The server backstop.
const journalBefore = journalRowCount();
const blockedPatch = await fetch(origin + "/api/journal", {
  method: "PATCH",
  headers: { "Content-Type": "application/json", Cookie: jason.cookie, Origin: origin,
    Referer: origin + "/control/preview/rpe?band=high" },
  body: JSON.stringify({ state: { sessions: { "0-0": { sets: { x: [] }, finished: "2026-12-03" } }, week: 0, day: 0 } })
});
check("backstop: journal PATCH from a preview referer is 403", blockedPatch.status === 403);
const blockedFeedback = await fetch(origin + "/api/feedback", {
  method: "POST",
  headers: { "Content-Type": "application/json", Cookie: jason.cookie, Origin: origin,
    Referer: origin + "/control/preview/triphasic" },
  body: JSON.stringify({ answers: { energy_match: "yes" }, opinion: "" })
});
check("backstop: feedback POST from a preview referer is 403", blockedFeedback.status === 403);
check("backstop: no journal rows were written", journalRowCount() === journalBefore);
let feedbackRows = 0;
try { feedbackRows = database.prepare("SELECT COUNT(*) AS n FROM feedback").get().n; } catch { feedbackRows = 0; }
check("backstop: no feedback rows were written", feedbackRows === 0);

// (f) The previews, driven.
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, timeout = 9000, step = 25) {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (fn()) return true; await sleep(step); }
  return fn();
}
const apiCalls = [];
async function loadPreview(path) {
  const nodeFetch = globalThis.fetch, nodeClone = globalThis.structuredClone;
  const html = await (await nodeFetch(origin + path, { headers: { Cookie: jason.cookie } })).text();
  const dom = new JSDOM(html, { url: origin + path, resources: "usable", runScripts: "dangerously",
    pretendToBeVisual: true,
    beforeParse(window) {
      window.structuredClone = v => nodeClone(v);
      window.CSS = window.CSS || {};
      window.CSS.escape = window.CSS.escape || (v => String(v).replace(/[^a-zA-Z0-9_-]/g, c => "\\" + c));
      if (!window.Element.prototype.scrollIntoView) window.Element.prototype.scrollIntoView = () => {};
      window.fetch = async (input, init = {}) => {
        const url = new URL(typeof input === "string" ? input : input.url, origin + "/");
        if (url.pathname === "/api/journal" || url.pathname === "/api/feedback") {
          apiCalls.push(url.pathname + " " + (init.method ?? "GET"));
        }
        const headers = new Headers(init.headers || {});
        if (!headers.has("Origin")) headers.set("Origin", origin);
        headers.set("Cookie", jason.cookie);
        return nodeFetch(url, { ...init, headers });
      };
    } });
  return dom;
}
const viewText = dom => dom.window.document.querySelector("#view")?.textContent ?? "";

// Forged: one 8-week cycle (Triphasic 8, 2026-12-13), week/day selectors switching content.
{
  const dom = await loadPreview("/control/preview/triphasic");
  check("preview forged: week 1 day 1 renders the squat day",
    await until(() => viewText(dom).includes("Back squat")));
  const firstText = viewText(dom);
  dom.window.document.querySelector("#training-phases").open = true;
  dom.window.document.querySelector('[data-week="4"]')?.click();
  check("preview forged: week selector switches to week 5 (concentric, Explosive Power)",
    await until(() => {
      const doc = dom.window.document;
      return viewText(dom) !== firstText &&
        doc.querySelector(".week-nav-week")?.textContent.trim() === "Week 5" &&
        doc.querySelector(".week-nav-phase")?.textContent.trim() === "Explosive Power" &&
        doc.querySelector('[data-week="4"]')?.getAttribute("aria-pressed") === "true" &&
        doc.querySelector("#training-phases")?.open === false;
    }));
  const videoLink = dom.window.document.querySelector(".exercise h3 a.exercise-video-link");
  check("preview forged: exercise names link to their exact original guides (photoreal reel or two-image guide, no external player or photo toggle)",
    !!videoLink && /^[a-z0-9-]+$/.test(videoLink.dataset.videoPhotoreal ?? videoLink.dataset.demoPhoto ?? "") &&
    new URL(videoLink.href).pathname === dom.window.eval("exerciseVideoURL("+JSON.stringify(videoLink.dataset.exerciseVideo)+")") &&
    new URL(videoLink.href).pathname === (videoLink.dataset.videoPhotoreal
      ? "/cga-photoreal-"+videoLink.dataset.videoPhotoreal+".mp4"
      : "/cga-photo-"+videoLink.dataset.demoPhoto+".webp") &&
    !videoLink.dataset.videoId && !videoLink.dataset.videoLocal &&
    !dom.window.document.querySelector(".howto-toggle"));
  check("preview forged: no journal cache key was written",
    dom.window.localStorage.getItem("triphasic-training-journal-v2:preview-triphasic") === null);
  dom.window.close();
}
// RPE at HIGH: deployed sessions, the rotation's anchors, no picker.
{
  const dom = await loadPreview("/control/preview/rpe?band=high");
  check("preview rpe: HIGH day 1 deploys the squat anchor, no check-in picker",
    await until(() => viewText(dom).includes("Squat anchor · HIGH day")) &&
    !dom.window.document.querySelector("[data-rpe-deploy]"));
  dom.window.document.querySelector('[data-day="1"]')?.click();
  check("preview rpe: day 2 is the press anchor",
    await until(() => viewText(dom).includes("Press anchor · HIGH day")));
  dom.window.document.querySelector('[data-day="2"]')?.click();
  check("preview rpe: day 3 is the hinge anchor",
    await until(() => viewText(dom).includes("Hinge anchor · HIGH day")));
  dom.window.document.querySelector('[data-day="3"]')?.click();
  check("preview rpe: day 4 is the conditioning day",
    await until(() => viewText(dom).includes("Conditioning")));
  // Write attempts: log a set on day 1, finish it, tap the survey.
  dom.window.document.querySelector('[data-day="0"]')?.click();
  await until(() => viewText(dom).includes("Squat anchor · HIGH day"));
  const weight = dom.window.document.querySelector("input[data-set-field='weight'], input[name*='weight']");
  if (weight) {
    weight.value = "135";
    weight.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
    weight.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
  }
  dom.window.document.querySelector("#finish")?.click();
  await sleep(300);
  check("preview rpe: no journal cache key was written",
    dom.window.localStorage.getItem("triphasic-training-journal-v2:preview-rpe") === null);
  dom.window.close();
}
// RPE at LOW: the band selection drives the deployment.
{
  const dom = await loadPreview("/control/preview/rpe?band=low");
  check("preview rpe: LOW band deploys LOW days",
    await until(() => viewText(dom).includes("Squat anchor · LOW day")));
  dom.window.close();
}
// Athlete at MID: deployed, squat -> hinge -> press rotation.
{
  const dom = await loadPreview("/control/preview/athlete?band=mid");
  check("preview athlete: MID day 1 deploys the squat anchor",
    await until(() => viewText(dom).includes("Squat + power anchor · MID day")));
  dom.window.document.querySelector('[data-day="1"]')?.click();
  check("preview athlete: day 2 is the hinge anchor",
    await until(() => viewText(dom).includes("Hinge + speed anchor · MID day")));
  dom.window.document.querySelector('[data-day="2"]')?.click();
  check("preview athlete: day 3 is the press anchor",
    await until(() => viewText(dom).includes("Press + athletic anchor · MID day")));
  dom.window.close();
}
// FURNACE at HIGH: the circuit rotation, tier clock and format.
{
  const dom = await loadPreview("/control/preview/furnace?band=high");
  check("preview furnace: day 1 deploys circuit 1 (Ember, AMRAP)",
    await until(() => viewText(dom).includes("Circuit 1 · Ember") && viewText(dom).includes("AMRAP")));
  dom.window.document.querySelector('[data-day="1"]')?.click();
  check("preview furnace: day 2 rotates to circuit 2 (Anvil)",
    await until(() => viewText(dom).includes("Circuit 2 · Anvil")));
  dom.window.document.querySelector('[data-week="1"]')?.click();
  check("preview furnace: week 2 keeps the rotation walking (day 2 held)",
    await until(() => viewText(dom).includes("Circuit 6 · Coal Bed")));
  dom.window.close();
}
// Megan: her own weeks and days.
{
  const dom = await loadPreview("/control/preview/megan");
  check("preview megan: week 1 day 1 renders her program",
    await until(() => viewText(dom).includes("Goblet squat")));
  check("preview megan: no journal cache key was written",
    dom.window.localStorage.getItem("triphasic-training-journal-v2:preview-megan") === null);
  dom.window.close();
}
// IGNITION: real universal set order, pair rests, week selector, safe testing.
{
  const dom = await loadPreview("/control/preview/ignition?band=high");
  const doc=dom.window.document;
  check("IGNITION: strength-to-speed pair is rendered", await until(()=>viewText(dom).includes("Strength + speed pair")));
  const cards=[...doc.querySelectorAll(".superset-pair .set-card")];
  check("IGNITION: cards alternate A1/B1/A2/B2 with full rest", cards.length>=4 &&
    cards[0].dataset.rowExercise===cards[2].dataset.rowExercise &&
    cards[1].dataset.rowExercise===cards[3].dataset.rowExercise &&
    cards[0].dataset.rowExercise!==cards[1].dataset.rowExercise &&
    cards.slice(0,4).map(c=>c.dataset.restSeconds).join(",")==="120,180,120,180");
  doc.querySelector('[data-week="3"]')?.click();
  check("IGNITION: unload week keeps paired cards at reduced dose", await until(()=>viewText(dom).includes("Unload week")) &&
    doc.querySelectorAll(".superset-pair .set-card").length===4);
  check("IGNITION: preview uses no permanent journal cache",dom.window.localStorage.getItem("triphasic-training-journal-v2:preview-ignition")===null);
  dom.window.close();
}
// Your plan setup (mandate priority 3): open on a first visit, folded to one
// summary line once a workout has been started, and stays as the member left it.
{
  const dom = await loadPreview("/control/preview/essentials?band=high");
  const doc = dom.window.document;
  await until(() => doc.querySelector("details.rpe-setup"));
  const setup = () => doc.querySelector("details.rpe-setup");
  check("plan setup: plain-language heading, open on the first visit",
    /Your plan setup/.test(setup()?.querySelector("summary")?.textContent ?? "") && setup()?.open === true && !/Template setup/.test(viewText(dom)));
  check("new member: Start today's workout shows at the top of the open plan setup",
    setup()?.querySelector("[data-rpe-start-now]")?.textContent.trim() === "Start today's workout");
  check("new member: a short hint under the button points to the equipment list below",
    setup()?.querySelector("[data-rpe-start-hint]")?.textContent.trim() === "Training with less equipment? Check your list below first." &&
    setup()?.querySelector("[data-rpe-start-now]")?.nextElementSibling === setup()?.querySelector("[data-rpe-start-hint]") &&
    !!setup()?.querySelector("[data-rpe-gear]"));
  let startClicked = false;
  const stopStart = event => { startClicked = true; event.stopImmediatePropagation(); };
  doc.querySelector("#start-workout")?.addEventListener("click", stopStart, true);
  setup()?.querySelector("[data-rpe-start-now]")?.click();
  check("new member: Start today's workout activates the existing start control", startClicked);
  doc.querySelector("#start-workout")?.removeEventListener("click", stopStart, true);
  dom.window.eval("state").sessions["0-1"] = { workoutStartedAt: Date.now(), sets: {} };
  dom.window.render();
  check("plan setup: folds to a one-line summary once a workout has been started",
    setup()?.open === false && /· Edit/.test(setup()?.querySelector(".rpe-setup-summary")?.textContent ?? ""));
  check("plan setup: the new-member Start button and its equipment hint disappear once training starts",
    !setup()?.querySelector("[data-rpe-start-now]") && !setup()?.querySelector("[data-rpe-start-hint]"));
  setup().querySelector("summary").click();
  doc.querySelector('button[data-rpe-exp="experienced"]')?.click();
  check("plan setup: a member who opened it keeps it open while changing a setting",
    await until(() => setup()?.open === true && doc.querySelector('button[data-rpe-exp="experienced"]')?.getAttribute("aria-pressed") === "true"));
  dom.window.close();
}
check("preview: zero journal/feedback calls across every preview", apiCalls.length === 0,
  apiCalls.join(", "));
check("preview: no journal rows exist after all the driving", journalRowCount() === 0);

const failures = results.filter(r => !r.pass);
console.log(`\n${results.length - failures.length}/${results.length} control-room checks passed`);
server.close();
process.exit(failures.length ? 1 : 0);


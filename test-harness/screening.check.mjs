import {httpFixture} from "./member-context-fixture.mjs";
// Member safety screening + age gate checks (Phase 1, Card 1).
//
// Three layers, all against the real shipped code:
//  (A) the pure decision in web/screening.js — all 128 PAR-Q+ answer
//      combinations (any "yes" is pending, never cleared: 0 false
//      negatives), the age boundaries 17y364d / 18 / 44 / 45, and the
//      caps that follow from each state;
//  (B) the caps on the deployed session itself — each member template's
//      real getSession, wrapped by screening.js exactly as the shell
//      loads it: a pending member is served no weighted exercise and no
//      cap above RPE 5 on ANY template (swaps included), a 45+ member
//      is capped at RPE 7, and a cleared member's session is untouched;
//  (C) the worker end to end — the station issues a member, the member
//      attests through /api/screening (every single-yes position lands
//      on pending), the shell meta carries the state, the station shows
//      it and clears it, an under-18 attestation holds the account
//      (blocked page, journal refused) until the coach releases it,
//      and fixed accounts are refused the endpoint.
//
// Run: node screening.check.mjs   (exit code 0 = all checks passed)
import { createServer } from "node:http";
import { createHmac } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { Readable } from "node:stream";
import vm from "node:vm";

const results = [];
function check(name, condition, detail = "") {
  results.push({ name, pass: !!condition });
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}
const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
const screeningSource = readFileSync(SOURCE_DIR + "web/screening.js", "utf8");
const swapsSource = readFileSync(SOURCE_DIR + "web/swaps.js", "utf8");

function moduleContext(metaContent) {
  const store = new Map();
  return vm.createContext({
    console,
    localStorage: {
      getItem: key => store.has(key) ? store.get(key) : null,
      setItem: (key, value) => store.set(key, String(value)),
      removeItem: key => store.delete(key)
    },
    state: { sessions: {} },
    document: {
      readyState: "complete",
      querySelector: selector => selector === 'meta[name="screening"]' ? { content: metaContent } : null,
      getElementById: () => null,
      addEventListener: () => {}
    }
  });
}

// --- (A) The pure decision ---------------------------------------------------
{
  const context = moduleContext("");
  vm.runInContext(screeningSource + `
;globalThis.__api = { screeningAge, screeningDecision, screeningCapsFor, PARQ_QUESTIONS };`, context);
  const { screeningAge, screeningDecision, screeningCapsFor, PARQ_QUESTIONS } = context.__api;
  check("the PAR-Q+ carries its seven questions", PARQ_QUESTIONS.length === 7);

  let falseNegatives = 0, wrongStatus = 0, wrongCaps = 0;
  for (let mask = 0; mask < 128; mask++) {
    const answers = Array.from({ length: 7 }, (_, i) => !!(mask & (1 << i)));
    const decision = screeningDecision({ birthDate: "1990-06-15", today: "2026-12-06", answers, coachCleared: false });
    const expected = mask === 0 ? "cleared" : "pending_clearance";
    if (decision.status !== expected) wrongStatus += 1;
    if (mask !== 0 && decision.status === "cleared") falseNegatives += 1;
    const capsOk = mask === 0
      ? !decision.caps.bodyweightOnly && !decision.caps.rpeCap
      : decision.caps.bodyweightOnly === true && decision.caps.rpeCap === 5;
    if (!capsOk) wrongCaps += 1;
  }
  check("all 128 PAR-Q+ combinations resolve to the PAR-Q+ outcome", wrongStatus === 0, `${wrongStatus} wrong`);
  check("0 false negatives across the 128 combinations", falseNegatives === 0);
  check("caps follow the outcome in all 128 combinations", wrongCaps === 0, `${wrongCaps} wrong`);

  const at = (birthDate, today) => screeningDecision({ birthDate, today, answers: Array(7).fill(false), coachCleared: false });
  check("17 years 364 days is under the gate", at("2008-12-07", "2026-12-06").underage === true && at("2008-12-07", "2026-12-06").age === 17);
  check("the 18th birthday passes the gate", at("2008-12-06", "2026-12-06").underage === false && at("2008-12-06", "2026-12-06").age === 18);
  check("44 years 364 days carries no 45+ flag", at("1981-12-07", "2026-12-06").over45 === false && at("1981-12-07", "2026-12-06").age === 44);
  check("the 45th birthday sets the 45+ flag", at("1981-12-06", "2026-12-06").over45 === true && at("1981-12-06", "2026-12-06").age === 45);
  check("a cleared 45+ member is capped at RPE 7 until coach clearance",
    at("1981-12-06", "2026-12-06").caps.rpeCap === 7 && !at("1981-12-06", "2026-12-06").caps.bodyweightOnly);
  check("coach clearance lifts every cap, 45+ included",
    Object.keys(screeningCapsFor({ status: "cleared", coachCleared: true, over45: true })).length === 0 &&
    Object.keys(screeningDecision({ birthDate: "1981-12-06", today: "2026-12-06", answers: Array(7).fill(true), coachCleared: true }).caps).length === 0);
  check("no state (fixed accounts) means no caps at all", screeningCapsFor(null) === null);
  check("age math survives a leap-day birth", screeningAge("2000-02-29", "2026-02-28") === 25 && screeningAge("2000-02-29", "2026-03-01") === 26);
}

// --- (B) Caps on the deployed session, per member template -------------------
const MEMBER_MODULES = [
  { program: "rpe", file: "web/program-rpe.js", record: { sets: {}, band: "high" } },
  { program: "athlete", file: "web/program-athlete.js", record: { sets: {}, band: "high" } },
  { program: "furnace", file: "web/program-furnace.js", record: { sets: {}, band: "high" } },
  { program: "conjugate", file: "web/program-conjugate.js", record: { sets: {} } }
];
function loadTemplate(file, metaContent) {
  const context = moduleContext(metaContent);
  vm.runInContext(readFileSync(SOURCE_DIR + file, "utf8") + "\n" + swapsSource + "\n" + screeningSource + `
;globalThis.__api = { getSession, swapChoices };`, context);
  return context.__api;
}
for (const { program, file, record } of MEMBER_MODULES) {
  const pending = loadTemplate(file, JSON.stringify({ status: "pending_clearance", coachCleared: false, birthYear: 1990, over45: false }));
  const session = pending.getSession(0, 0, record);
  check(`${program}: a pending member is served no weighted exercise`,
    session.exercises.length > 0 && session.exercises.every(exercise => exercise.weighted === false),
    `${session.exercises.filter(exercise => exercise.weighted).length} weighted served`);
  check(`${program}: a pending member is served no cap above RPE 5`,
    session.exercises.every(exercise => exercise.cap === null || exercise.cap <= 5));
  const weightedOriginal = session.exercises.length ? loadTemplate(file, "").getSession(0, 0, record).exercises.find(exercise => exercise.weighted) : null;
  check(`${program}: swaps offer a pending member no weighted alternative`,
    !weightedOriginal || pending.swapChoices(weightedOriginal).every(choice => !choice.weighted));

  const over45 = loadTemplate(file, JSON.stringify({ status: "cleared", coachCleared: false, birthYear: 1980, over45: true }));
  const capped = over45.getSession(0, 0, record);
  check(`${program}: a cleared 45+ member is capped at RPE 7`,
    capped.exercises.every(exercise => exercise.cap === null || exercise.cap <= 7) &&
    capped.exercises.some(exercise => exercise.weighted));

  const cleared = loadTemplate(file, JSON.stringify({ status: "cleared", coachCleared: false, birthYear: 1990, over45: false }));
  const plain = loadTemplate(file, "");
  const a = JSON.stringify(cleared.getSession(0, 0, record).exercises);
  const b = JSON.stringify(plain.getSession(0, 0, record).exercises);
  check(`${program}: a cleared member's session is byte-identical to no screening at all`, a === b);
}

// --- (C) The worker end to end -----------------------------------------------
execFileSync("node", ["scripts/build.mjs"], { cwd: SOURCE_DIR, stdio: "inherit" });
const workerSource = await readFile(SOURCE_DIR + "dist/server/index.js", "utf8");
const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"));
const schema = await readFile(SOURCE_DIR + "drizzle/0000_training_logs.sql", "utf8");
const JASON_PIN = "jason-test-pin";
const SECRET = "screening-test-secret";
const hmac = value => createHmac("sha256", SECRET).update(value).digest("base64url");
const database = new DatabaseSync(":memory:");

// Member IDs are random (Batch 3): look a created member up by display name.
const idOf = name => database.prepare("SELECT user_id FROM accounts WHERE display_name = ? ORDER BY created_at DESC LIMIT 1").get(name)?.user_id;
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
  APP_PIN: JASON_PIN, SESSION_SECRET: SECRET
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
const jasonCookie = "triphasic_session=" + hmac("jason");
async function call(path, { method = "GET", cookie, form, jsonBody } = {}) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  let body;
  if (form) { headers["content-type"] = "application/x-www-form-urlencoded"; body = new URLSearchParams(form).toString(); }
  if (jsonBody !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(jsonBody); }
  if(cookie&&(jsonBody!==undefined||form))headers.Origin=origin;
  const init={method,headers,body,redirect:"manual"};
  const response=cookie&&path==="/api/screening"
    ?await httpFixture(origin).authorized(cookie,path,init,"account")
    :await fetch(origin+path,init);
  return { status: response.status, text: await response.text(), headers: response.headers };
}
async function createMember(name, program) {
  const { text } = await call("/members", { method: "POST", cookie: jasonCookie, form: { action: "create", adult: "1", name, program } });
  const pin = text.match(/their PIN is <strong>(\d{6})<\/strong>/)?.[1];
  const id = text.match(new RegExp(`Account created for ${name}`)) ? null : null;
  return pin;
}
async function signIn(pin) {
  const response = await call("/signin", { method: "POST", form: { pin } });
  const setCookie = response.headers.get("set-cookie") ?? "";
  return setCookie.match(/triphasic_session=([^;]+)/)?.[1] ? "triphasic_session=" + setCookie.match(/triphasic_session=([^;]+)/)[1] : null;
}
async function screeningMeta(cookie) {
  const { text } = await call("/", { cookie });
  const raw = text.match(/<meta name="screening" content="([^"]*)">/)?.[1] ?? "";
  const decoded = raw.replaceAll("&quot;", '"').replaceAll("&amp;", "&");
  try { return JSON.parse(decoded); } catch { return null; }
}
const NO = Array(7).fill(false);
const yesAt = index => Array.from({ length: 7 }, (_, i) => i === index);

try {
  const caseyPin = await createMember("Casey Screen", "rpe");
  check("the station issues the first member", !!caseyPin);
  const casey = await signIn(caseyPin);
  check("a new member starts unscreened in the shell meta", (await screeningMeta(casey))?.status === "unscreened");

  const invalid = await call("/api/screening", { method: "POST", cookie: casey, jsonBody: { birthYear: 1990, answers: NO.slice(0, 6), attested: true } });
  check("a six-answer submission is refused", invalid.status === 400);
  const cleared = await call("/api/screening", { method: "POST", cookie: casey, jsonBody: { birthYear: 1990, underage: false, answers: NO, attested: true } });
  check("all-no answers clear the member", cleared.status === 200 && JSON.parse(cleared.text).status === "cleared");
  check("the shell meta follows the stored clearance", (await screeningMeta(casey))?.status === "cleared");

  const parkerPin = await createMember("Parker Pending", "athlete");
  const parker = await signIn(parkerPin);
  let allPending = true;
  for (let index = 0; index < 7; index++) {
    await call("/members", { method: "POST", cookie: jasonCookie, form: { action: "screenreset", user_id: idOf("Parker Pending") } });
    const reply = await call("/api/screening", { method: "POST", cookie: parker, jsonBody: { birthYear: 1995, underage: false, answers: yesAt(index), attested: true } });
    if (JSON.parse(reply.text).status !== "pending_clearance") allPending = false;
  }
  check("every single-yes position lands on pending_clearance (worker rule)", allPending);
  check("the pending member's shell meta says so", (await screeningMeta(parker))?.status === "pending_clearance");

  const station = await call("/members", { cookie: jasonCookie });
  check("the station shows the pending state and the Sunday numbers",
    station.text.includes("screening PENDING clearance") && station.text.includes("Sunday numbers"));
  await call("/members", { method: "POST", cookie: jasonCookie, form: { action: "screenclear", user_id: idOf("Parker Pending") } });
  const parkerMeta = await screeningMeta(parker);
  check("coach clearance at the station lifts the member", parkerMeta?.status === "cleared" && parkerMeta?.coachCleared === true);

  const seniorPin = await createMember("Senior Clear", "rpe");
  const senior = await signIn(seniorPin);
  await call("/api/screening", { method: "POST", cookie: senior, jsonBody: { birthYear: 1980, underage: false, answers: NO, attested: true } });
  const seniorMeta = await screeningMeta(senior);
  check("a cleared 45+ member carries the flag in the shell meta", seniorMeta?.status === "cleared" && seniorMeta?.over45 === true);

  const youngPin = await createMember("Young Hold", "rpe");
  const young = await signIn(youngPin);
  const held = await call("/api/screening", { method: "POST", cookie: young, jsonBody: { birthYear: 2010, underage: true, answers: NO, attested: true } });
  check("an under-18 attestation records the hold", held.status === 200 && JSON.parse(held.text).status === "underage");
  const blocked = await call("/", { cookie: young });
  check("a held account gets the blocked page, not the app", blocked.text.includes("Adults only"));
  const journalHeld = await call("/api/journal", { cookie: young });
  check("a held account's journal is refused", journalHeld.status === 403);
  await call("/members", { method: "POST", cookie: jasonCookie, form: { action: "screenclear", user_id: idOf("Young Hold") } });
  const released = await call("/", { cookie: young });
  check("coach clearance releases the hold", released.text.includes('name="screening"'));

  const fixed = await call("/api/screening", { method: "POST", cookie: jasonCookie, jsonBody: { birthYear: 1990, underage: false, answers: NO, attested: true } });
  check("fixed accounts are refused the screening endpoint", fixed.status === 403);
} finally {
  server.close();
}

const failed = results.filter(result => !result.pass);
console.log(`\n${results.length - failed.length}/${results.length} screening checks passed`);
if (failed.length) process.exit(1);

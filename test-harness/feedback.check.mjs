import {httpFixture} from "./member-context-fixture.mjs";
import {accountProof} from "./secondary-context-fixture.mjs";
// Feedback (client survey) + rest-prescription checks for v28.
//
// Part A (real built worker, in-memory D1): POST /api/feedback —
//  (a) the gate: signed-out is 401, GET is 405, a cross-origin POST is 403;
//  (b) storage: a valid submission lands in the feedback table under the
//      signed-in account, answers round-trip as JSON, the opinion is
//      trimmed; a second account's submission is stored under its own id;
//  (c) validation: an unknown option, an unknown question, an empty
//      submission, an over-long opinion, and malformed JSON are all 400
//      and store nothing.
// Part B (vm, real program.js + swaps.js): the v28 rest audit —
//  (d) every "Rest ..." prescription in Jason's program parses (with the
//      app's own regex) to a timer of at most 90 seconds;
//  (e) the main lifts (squat/bench/deadlift, non-contrast squat) sit at
//      exactly 90; everything else with a rest sits at 60 or under, the
//      squat primer and the contrast assisted-jump round rest (both part
//      of the main-lift complex) excepted at 90;
//  (f) the deadlift's Romanian-deadlift substitute carries 90 too.
// Part C: the shared workout uses Personal Trainer and the legacy feedback
// endpoint continues to accept its original option lists.
//
// Run: node feedback.check.mjs   (exit code 0 = all checks passed)
import { createHmac } from "node:crypto";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { Readable } from "node:stream";
import vm from "node:vm";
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
  APP_PIN: JASON_PIN, MEGAN_PIN: MEGAN_PIN, RPE_PIN: "rpe-test-pin",
  SESSION_SECRET: "feedback-test-secret"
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
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
}
const postFeedback = (cookie, body, headers = {}) => {
  const init={method:"POST",headers:{Origin:origin,"Content-Type":"application/json",Cookie:cookie,...headers},body:typeof body==="string"?body:JSON.stringify(body)};
  return cookie&&(!headers.Origin||headers.Origin===origin) ? httpFixture(origin).authorized(cookie,"/api/feedback",init,"account") : fetch(origin+"/api/feedback",init);
};
const storedRows = () => database.prepare("SELECT user_id, answers, opinion FROM feedback ORDER BY id").all();

try {
  const jason = await signin(JASON_PIN);
  const megan = await signin(MEGAN_PIN);

  check("(a) signed-out feedback is 401",
    (await postFeedback("", { answers: { feel: "Smooth" } })).status === 401);
  check("(a) GET feedback is 405",
    (await fetch(origin + "/api/feedback", { headers: { Cookie: jason } })).status === 405);
  check("(a) cross-origin feedback is 403",
    (await postFeedback(jason, { answers: { feel: "Smooth" } }, { Origin: "https://elsewhere.example" })).status === 403);

  const full = { feel: "Smooth", match: "Mostly", goal: "Clearly", length: "About right", rest: "Too long" };
  const okResponse = await postFeedback(jason, { answers: full, opinion: "  Love the tiers.  " });
  check("(b) a valid submission is accepted", okResponse.status === 200 &&
    (await okResponse.json()).ok === true);
  let rows = storedRows();
  check("(b) the submission is stored under Jason's account, opinion trimmed",
    rows.length === 1 && rows[0].user_id === "jason" && rows[0].opinion === "Love the tiers." &&
    JSON.stringify(JSON.parse(rows[0].answers)) === JSON.stringify(full));

  check("(b) an opinion-only submission is accepted",
    (await postFeedback(megan, { answers: {}, opinion: "The fold was hard to find" })).status === 200);
  rows = storedRows();
  check("(b) Megan's submission is stored under her own account",
    rows.length === 2 && rows[1].user_id === "megan" && rows[1].opinion === "The fold was hard to find");

  check("(c) an unknown option value is 400",
    (await postFeedback(jason, { answers: { feel: "Meh" } })).status === 400);
  check("(c) an unknown question key is 400",
    (await postFeedback(jason, { answers: { speed: "Fast" } })).status === 400);
  check("(c) an empty submission is 400",
    (await postFeedback(jason, { answers: {}, opinion: "   " })).status === 400);
  check("(c) an over-long opinion is 400",
    (await postFeedback(jason, { answers: { feel: "Smooth" }, opinion: "x".repeat(501) })).status === 400);
  check("(c) malformed JSON is 400",
    (await postFeedback(jason, "{not json")).status === 400);
  check("(c) the rejected submissions stored nothing", storedRows().length === 2);
} finally {
  server.close();
}

// ---------- Part B: the rest audit over the real program ----------
const webDir = new URL("../production-source/web/", import.meta.url);
const auditBody = `
globalThis.__audit = (() => {
  const restOf = detail => {
    const match = String(detail ?? "").match(/\\bRest (?:about )?(\\d+)(?:[–-](\\d+))? (sec|min)\\b/i);
    return match ? Number(match[1]) * (match[3] === "min" ? 60 : 1) : null;
  };
  const rows = [];
  for (let week = 0; week < 17; week++) {
    for (let day = 0; day < 3; day++) {
      const session = getSession(week, day, {sets:{}, swaps:{}});
      for (const exercise of session.exercises) {
        rows.push({week: week + 1, day: day + 1, id: exercise.id, rest: restOf(exercise.detail)});
      }
    }
  }
  const deadlift = getSession(0, 2, {sets:{}, swaps:{}}).exercises.find(e => e.id === "deadlift");
  const rdl = swapChoices(deadlift).find(e => e.name.includes("Romanian"));
  return {rows, rdlRest: restOf(rdl?.detail)};
})();`;
const context = vm.createContext({ console });
vm.runInContext(readFileSync(new URL("program.js", webDir), "utf8"), context);
vm.runInContext(readFileSync(new URL("swaps.js", webDir), "utf8"), context);
vm.runInContext(auditBody, context);
const { rows, rdlRest } = context.__audit;
const withRest = rows.filter(row => row.rest !== null);
check("(d) every rest prescription in Jason's program is 90 seconds or under",
  withRest.every(row => row.rest <= 90),
  `max ${Math.max(...withRest.map(row => row.rest))}s over ${withRest.length} prescriptions`);
const contrastWeeks = new Set([6, 7, 16, 17]);
const mainLifts = withRest.filter(row =>
  row.id === "bench" || row.id === "deadlift" || (row.id === "squat" && !contrastWeeks.has(row.week)));
check("(e) the main lifts rest exactly 90 seconds",
  mainLifts.length > 0 && mainLifts.every(row => row.rest === 90),
  `${mainLifts.length} main-lift prescriptions`);
const complexPieces = new Set(["squat-primer", "assisted"]);
const others = withRest.filter(row =>
  !mainLifts.includes(row) && !complexPieces.has(row.id));
check("(e) everything outside the main-lift complex rests 60 seconds or under",
  others.every(row => row.rest <= 60),
  others.filter(row => row.rest > 60).map(row => `${row.id} w${row.week} ${row.rest}s`).join(", "));
check("(e) the primer and contrast round rests sit at 90 with the main lifts",
  withRest.filter(row => complexPieces.has(row.id)).every(row => row.rest === 90));
check("(f) the Romanian-deadlift substitute rests 90 seconds", rdlRest === 90, `got ${rdlRest}`);

// ---------- Part C: removed survey UI and legacy API compatibility ----------
const EXPECTED = {
  feel: ["Smooth", "About right", "Too much tapping"],
  match: ["Yes", "Mostly", "No"],
  goal: ["Clearly", "Somewhat", "Not yet"],
  length: ["Too long", "About right", "Too short"],
  rest: ["Too long", "About right", "Too short"]
};
const appJs = readFileSync(new URL("app.js", webDir), "utf8");
const workerJs = readFileSync(SOURCE_DIR + "worker/index.mjs", "utf8");
const region = (source, start, end) => {
  const from = source.indexOf(start);
  return source.slice(from, source.indexOf(end, from));
};
const feedbackRegion = region(workerJs, "const FEEDBACK_OPTIONS", "};");
check("(g) the shared workout UI opens Personal Trainer in place of the survey",
  appJs.includes("trainerWorkoutLink()") && !/surveyHTML|data-survey-send/.test(appJs));
check("(g) the worker accepts exactly the expected questions and options",
  Object.entries(EXPECTED).every(([key, options]) =>
    feedbackRegion.includes(`${key}:`) && options.every(option => feedbackRegion.includes(`"${option}"`))));

// ---------- Part D: one-tap product feedback (#207) and optional private
// written feedback (#232) ----------
// Real built worker + fresh in-memory D1. Covers the existing #207 acceptance
// (thumbs-only anonymous survey) plus the #232 privacy-gated written-feedback
// path: invitation-bound eligibility, independent of a vote, validation and
// sanitization, separate storage, idempotency/concurrency, rolling cap and
// cooldown, owner-only escaped review into fixed themes, >=5 distinct-member
// suppression, no raw text in owner reporting, bounded retention and deletion.
const APP = "https://app.cgaathletics.fit";
const SECRET = "feedback-one-tap-secret";
const db2 = new DatabaseSync(":memory:");
db2.exec(schema);
const env2 = {
  DB: { prepare(sql) {
    const statement = db2.prepare(sql);
    const wrap = values => ({
      first: async () => statement.get(...values) ?? null,
      run: async () => { const r = statement.run(...values); return { meta: { changes: Number(r.changes) } }; },
      all: async () => ({ results: statement.all(...values) })
    });
    return { bind: (...values) => wrap(values), ...wrap([]) };
  } },
  APP_PIN: "jason-pin-123", SESSION_SECRET: SECRET
};
const JASON = "triphasic_session=" + createHmac("sha256", SECRET).update("jason").digest("base64url");
async function wcall(path, { method = "GET", body, cookie, origin, form, headers: extra } = {}) {
  const headers = new Headers(extra || {});
  if (cookie) headers.set("Cookie", cookie);
  if (origin) headers.set("Origin", origin);
  let payload;
  if (form) { payload = new URLSearchParams(form).toString(); headers.set("Content-Type", "application/x-www-form-urlencoded"); }
  else if (body !== undefined) { payload = typeof body === "string" ? body : JSON.stringify(body); headers.set("Content-Type", "application/json"); }
  const response = await worker.fetch(new Request(APP + path, { method, headers, body: payload, redirect: "manual" }), env2);
  const text = await response.text();
  let data = null; try { data = JSON.parse(text); } catch { /* html */ }
  const cookies = typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [];
  return { status: response.status, text, data, cookies };
}
let fbMembers = 0, fbFinishedClock = 0;
async function fbMember() {
  fbMembers++;
  const email = `fb${fbMembers}@example.com`;
  const reg = await wcall("/api/app/register", { method: "POST", body: { email, password: "strong-pass-1", name: "FB" } });
  const signin = await wcall("/signin", { method: "POST", form: { email, password: "strong-pass-1" } });
  const cookie = signin.cookies.find(c => c.startsWith("triphasic_session="))?.split(";")[0];
  const userId = db2.prepare("SELECT user_id FROM app_logins WHERE email = ?").get(email)?.user_id;
  return { email, cookie, userId, token: reg.data?.token };
}
function fbSeedSession(member, sessionKey = "0-0", { finishedAt, complete = true } = {}) {
  const ts = finishedAt || new Date(Date.now() - (++fbFinishedClock) * 1000).toISOString();
  const row = db2.prepare("SELECT data FROM training_logs WHERE user_id = ?").get(member.userId);
  const data = row ? JSON.parse(row.data) : { sessions: {}, conditioning: {} };
  data.sessions = data.sessions ?? {};
  data.sessions[sessionKey] = complete ? { finished: ts } : { workoutStartedAt: Date.now(), sets: {} };
  if (row) db2.prepare("UPDATE training_logs SET data = ? WHERE user_id = ?").run(JSON.stringify(data), member.userId);
  else db2.prepare("INSERT INTO training_logs (user_id, data) VALUES (?, ?)").run(member.userId, JSON.stringify(data));
  return { sessionKey, finishedAt: ts };
}
const fbProofs=new Map();
const fbPost = async (cookie, body, opts = {}) => {
  if(!cookie||(opts.origin&&opts.origin!==APP)||(opts.headers?.Referer??"").includes("/control/preview/"))return wcall("/api/product-feedback",{method:"POST",cookie,origin:APP,body,...opts});
  if(!fbProofs.has(cookie)){const page=await wcall("/programs/find",{cookie});if(page.status!==200)throw Error("Cannot obtain real finder proof");fbProofs.set(cookie,accountProof(page.text,"form"));}
  return wcall("/api/product-feedback",{method:"POST",cookie,origin:APP,body,...opts,headers:{...opts.headers,"X-CGA-Account-Context":fbProofs.get(cookie)}});
};
const fbInvite = (cookie, session) => fbPost(cookie, { action: "invite", ...session });
const fbAnswer = (cookie, session, answer) => fbPost(cookie, { action: "answer", ...session, answer });
const fbDismiss = (cookie, session) => fbPost(cookie, { action: "dismiss", ...session });
const fbHasTable = name => db2.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = ?").get(name).n === 1;
const fbPromptRows = userId => fbHasTable("feedback_prompt_state") ? db2.prepare("SELECT * FROM feedback_prompt_state WHERE user_id = ? ORDER BY rowid").all(userId) : [];
const fbCounts = () => fbHasTable("feedback_answers") ? Object.fromEntries(db2.prepare("SELECT question_id, answer, SUM(n) AS n FROM feedback_answers GROUP BY question_id, answer").all().map(r => [r.question_id + ":" + r.answer, Number(r.n)])) : {};
const fbCurrentWeek = ms => { const d = new Date(ms); const day = (d.getUTCDay() + 6) % 7; return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day)).toISOString().slice(0, 10); };
const FB_QUESTION_IDS = ["v1-usability", "v1-experience", "v1-instructions", "v1-navigation"];
const questionTexts = {"v1-usability": "Was this workout easy to follow?", "v1-experience": "Did today's session feel right for you?", "v1-instructions": "Were the exercise guides clear?", "v1-navigation": "Could you find what you needed today?"};
const escText = s => s.replace(/[&<>"']/g, ch => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[ch]));
const weekText = (source, week) => {
  const match = source.match(new RegExp(`<tr><th scope="row">${week}</th>[\\s\\S]*?<\\/tr>`));
  return match ? match[0] : "";
};

// Gates, free-text refusal and real completed-session eligibility.
const gate = await fbMember();
const gateSession = fbSeedSession(gate);
const gateOther = await fbMember();
const gateOtherSession = fbSeedSession(gateOther, "0-1");
check("product feedback signed out: 401", (await fbInvite(null, gateSession)).status === 401);
check("product feedback GET: 405", (await wcall("/api/product-feedback", { cookie: gate.cookie })).status === 405);
check("product feedback cross-origin: 403", (await fbPost(gate.cookie, { action: "invite", ...gateSession }, { origin: "https://evil.example" })).status === 403);
check("product feedback preview referer: 403", (await fbPost(gate.cookie, { action: "invite", ...gateSession }, { headers: { Referer: APP + "/control/preview/rpe" } })).status === 403);
check("product feedback malformed JSON: 400", (await fbPost(gate.cookie, "{not json")).status === 400);
check("unknown action: 400", (await fbPost(gate.cookie, { action: "rate", ...gateSession })).status === 400);
check("arbitrary legacy session token is rejected: 400", (await fbPost(gate.cookie, { action: "invite", session: "rate|s1" })).status === 400);
check("comment action before an invitation is refused: 403", (await fbPost(gate.cookie, { action: "comment", ...gateSession, comment: "my knee hurts" })).status === 403);
check("comment embedded in invite is rejected: 400", (await fbPost(gate.cookie, { action: "invite", ...gateSession, comment: "private note" })).status === 400);
check("comment embedded in answer is rejected: 400", (await fbPost(gate.cookie, { action: "answer", ...gateSession, answer: "up", comment: "private note" })).status === 400);
check("no prompt or answer row is stored by rejected requests", fbPromptRows(gate.userId).length === 0 && Object.keys(fbCounts()).length === 0);
check("the comment table is created only for an eligible comment", db2.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'feedback_comments'").get().n === 0);
fbSeedSession(gate, "0-2", { complete: false });
const incomplete = await fbInvite(gate.cookie, { sessionKey: "0-2", finishedAt: "2026-12-23T10:00:00.000Z" });
check("incomplete workout session is refused: 403", incomplete.status === 403);
check("wrong finished timestamp is refused: 403", (await fbInvite(gate.cookie, { sessionKey: gateSession.sessionKey, finishedAt: "1999-01-01T00:00:00.000Z" })).status === 403);
check("another member's finished session is refused: 403", (await fbInvite(gate.cookie, gateOtherSession)).status === 403);
const noJournal = await fbMember();
check("member without a journal is refused: 403", (await fbInvite(noJournal.cookie, gateSession)).status === 403);
check("eligibility refusals stored no prompt state", fbPromptRows(gate.userId).length === 0 && fbPromptRows(gateOther.userId).length === 0);

// Small cohorts: 4 members in a past week (suppressed) and 5 in the current
// week, with only 2 of those answering the second rotated question.
const pastWeek = "2026-01-05";
const pastMembers = [];
for (let i = 0; i < 4; i++) {
  const m = await fbMember();
  const session = fbSeedSession(m);
  const inv = await fbInvite(m.cookie, session);
  const ans = await fbAnswer(m.cookie, session, "up");
  pastMembers.push({ m, inv, ans });
}
check("four members can answer the first rotated question", pastMembers.every(x => x.inv.data?.show === true && x.inv.data?.question?.id === "v1-usability" && x.inv.data?.question?.version === 1 && x.ans.data?.recorded === true));
db2.prepare(`UPDATE feedback_prompt_state SET week_key = ? WHERE user_id IN (${pastMembers.map(() => "?").join(",")})`).run(pastWeek, ...pastMembers.map(x => x.m.userId));
db2.prepare("UPDATE feedback_answers SET week_key = ? WHERE question_id = 'v1-usability' AND answer = 'up'").run(pastWeek);
const currentMembers = [];
for (let i = 0; i < 5; i++) {
  const m = await fbMember();
  const session = fbSeedSession(m);
  const inv = await fbInvite(m.cookie, session);
  const ans = await fbAnswer(m.cookie, session, "up");
  currentMembers.push({ m, inv, ans });
}
check("five current-week members answer the first question", currentMembers.every(x => x.inv.data?.show === true && x.inv.data?.question?.id === "v1-usability" && x.ans.data?.recorded === true));
for (const { m } of currentMembers.slice(0, 2)) {
  const second = fbSeedSession(m, "0-1");
  db2.prepare("UPDATE feedback_prompt_state SET invited_at = ? WHERE user_id = ?").run(new Date(Date.now() - 49 * 3600 * 1000).toISOString(), m.userId);
  const inv = await fbInvite(m.cookie, second);
  check("second allowed prompt rotates to the next question", inv.data?.show === true && inv.data?.question?.id === "v1-experience");
  check("second question answer saves", (await fbAnswer(m.cookie, second, "down")).data?.recorded === true);
}
const answerCols = db2.prepare("PRAGMA table_info(feedback_answers)").all().map(r => r.name);
check("answer rows are anonymous aggregates only (week_key, question_id, answer, n)", JSON.stringify(answerCols) === JSON.stringify(["week_key", "question_id", "answer", "n"]));
const answerRows = db2.prepare("SELECT * FROM feedback_answers ORDER BY week_key, question_id, answer").all();
check("answer rows hold no member id, session, timestamp or free text", answerRows.every(r => FB_QUESTION_IDS.includes(r.question_id) && ["up", "down"].includes(r.answer) && /^\d{4}-\d{2}-\d{2}$/.test(r.week_key)) && !/example\.com|0-0|0-1|@|comment|note|knee/.test(JSON.stringify(answerRows)));

// Owner dashboard: suppression of the 4-member week and the 2-member question
// split, aligned invited/answered/up/down measures, totals excluding
// suppressed cells, ranked opportunities only for safe cohorts.
const owner = await wcall("/control/business", { cookie: JASON });
const regionStart = owner.text.indexOf("One-tap product feedback");
const regionEnd = owner.text.indexOf("<h2>Apple notifications", regionStart);
const ownerFeedback = regionStart >= 0 && regionEnd > regionStart ? owner.text.slice(regionStart, regionEnd) : "";
const currentWeek = fbCurrentWeek(Date.now());
check("owner dashboard shows the anonymous one-tap feedback report", owner.status === 200 && ownerFeedback.length > 0 && ownerFeedback.includes("Version 1 fixed-choice set") && ownerFeedback.includes("Ranked improvement opportunities"));
check("owner report shows safe weekly invited/answered/up/down counts and percentages",
  ownerFeedback.includes(`<th scope="row">${currentWeek}</th><td>${escText(questionTexts["v1-usability"])}</td><td>5</td><td>5</td><td>5</td><td>5</td><td>0</td><td>100%</td><td>0%</td><td>Unknown</td>`));
const pastRow = weekText(ownerFeedback, pastWeek);
check("a week with fewer than 5 distinct members reports Unknown with no counts", pastRow.includes("Unknown — fewer than 5 distinct members") && !/<td>\s*\d+\s*<\/td>/.test(pastRow));
check("a question split with fewer than 5 distinct members is Unknown", ownerFeedback.includes(`<th scope="row">${currentWeek}</th><td>${escText(questionTexts["v1-experience"])}</td><td colspan="8">Unknown — fewer than 5 distinct members</td>`) && ownerFeedback.includes(`<th scope="row">${escText(questionTexts["v1-experience"])}</th><td colspan="7">Unknown — fewer than 5 distinct members</td>`));
check("totals and ranking exclude suppressed weeks and splits (no subtraction disclosure)",
  ownerFeedback.includes(`<tr><th scope="row">${escText(questionTexts["v1-usability"])}</th><td>5</td><td>5</td><td>5</td><td>5</td><td>0</td><td>100%</td><td>0%</td></tr>`) &&
  !ownerFeedback.includes("<td>9</td>") && !ownerFeedback.includes("<td>4</td>"));
const rankedStart = ownerFeedback.indexOf("<h3>Ranked improvement opportunities");
const rankedRegion = rankedStart >= 0 ? ownerFeedback.slice(rankedStart) : "";
check("ranked improvement opportunities list only safe cohorts with actionable hints",
  rankedRegion.includes(questionTexts["v1-usability"]) && rankedRegion.includes("Review the workout flow and set guidance.") &&
  !rankedRegion.includes(questionTexts["v1-experience"]) && !rankedRegion.includes("Review workout length, load and exercise choices."));
check("owner report contains no member identifiers, session keys or free text",
  !currentMembers.concat(pastMembers).some(({ m }) => owner.text.includes(m.email) || owner.text.includes(m.userId)) &&
  !ownerFeedback.includes("0-0") && !ownerFeedback.includes("0-1") && !ownerFeedback.includes("knee") && !ownerFeedback.includes("comment"));

// Account deletion removes prompt state; anonymous counts stay but the cohort
// drops below five distinct members, so every measure becomes Unknown.
const victim = currentMembers[0];
const beforeDeleteCounts = fbCounts();
const del = await wcall("/api/app/delete", { method: "POST", origin: "capacitor://localhost", headers: { Authorization: "Bearer " + victim.m.token }, body: { password: "strong-pass-1" } });
check("account deletion removes the member's prompt state; anonymous counts stay", del.status === 200 && fbPromptRows(victim.m.userId).length === 0 && JSON.stringify(fbCounts()) === JSON.stringify(beforeDeleteCounts));
const ownerAfterDelete = await wcall("/control/business", { cookie: JASON });
const afterStart = ownerAfterDelete.text.indexOf("One-tap product feedback");
const afterEnd = ownerAfterDelete.text.indexOf("<h2>Apple notifications", afterStart);
const afterRegion = afterStart >= 0 && afterEnd > afterStart ? ownerAfterDelete.text.slice(afterStart, afterEnd) : "";
const currentAfter = weekText(afterRegion, currentWeek);
check("after deletion the cohort falls under 5 distinct members and all measures become Unknown",
  currentAfter.includes("Unknown — fewer than 5 distinct members") && !currentAfter.includes("<td>5</td>") &&
  afterRegion.includes(`<th scope="row">${escText(questionTexts["v1-usability"])}</th><td colspan="7">Unknown — fewer than 5 distinct members</td>`) &&
  !afterRegion.includes("<td>100%</td>"));

// Rolling 7-day cap, 48 h cooldown, deterministic rotation and durable dismissal.
const rate = await fbMember();
const rateSessions = [0, 1, 2, 3].map(i => fbSeedSession(rate, `0-${i}`));
const r1 = await fbInvite(rate.cookie, rateSessions[0]);
const r1Retry = await fbInvite(rate.cookie, rateSessions[0]);
check("first prompt is allowed and retries are not double-counted", r1.data?.show === true && r1.data?.question?.id === "v1-usability" && r1Retry.data?.show === true && r1Retry.data?.question?.id === "v1-usability" && fbPromptRows(rate.userId).length === 1);
check("the prompt stores only a session hash, not the raw session", fbPromptRows(rate.userId).every(row => row.session_hash.length === 43 && !row.session_hash.includes("|")));
const cooldownDenied = await fbInvite(rate.cookie, rateSessions[1]);
check("a second prompt inside the 48 h cooldown is refused", cooldownDenied.data?.show === false && fbPromptRows(rate.userId).length === 1);
const threeDaysAgo = new Date(Date.now() - 3 * 86400000).toISOString();
db2.prepare("UPDATE feedback_prompt_state SET invited_at = ? WHERE user_id = ?").run(threeDaysAgo, rate.userId);
const r2 = await fbInvite(rate.cookie, rateSessions[1]);
check("after the cooldown the second prompt rotates to the next question", r2.data?.show === true && r2.data?.question?.id === "v1-experience" && fbPromptRows(rate.userId).length === 2);
db2.prepare("UPDATE feedback_prompt_state SET invited_at = ? WHERE user_id = ?").run(threeDaysAgo, rate.userId);
const capDenied = await fbInvite(rate.cookie, rateSessions[2]);
check("a third prompt inside the rolling 7 days is refused server-side", capDenied.data?.show === false && fbPromptRows(rate.userId).length === 2);
const eightDaysAgo = new Date(Date.now() - 8 * 86400000).toISOString();
db2.prepare("UPDATE feedback_prompt_state SET invited_at = ? WHERE user_id = ?").run(eightDaysAgo, rate.userId);
const r3 = await fbInvite(rate.cookie, rateSessions[2]);
check("prompts older than 7 days leave room and rotate to the third question", r3.data?.show === true && r3.data?.question?.id === "v1-instructions" && fbPromptRows(rate.userId).length === 3);
db2.prepare("UPDATE feedback_prompt_state SET invited_at = ? WHERE user_id = ? AND question_id = 'v1-instructions'").run(threeDaysAgo, rate.userId);
const r4 = await fbInvite(rate.cookie, rateSessions[3]);
check("fourth allowed prompt rotates to the fourth question", r4.data?.show === true && r4.data?.question?.id === "v1-navigation" && fbPromptRows(rate.userId).length === 4);

const dismissMember = await fbMember();
const dSessions = [0, 1, 2].map(i => fbSeedSession(dismissMember, `0-${i}`));
const d1 = await fbInvite(dismissMember.cookie, dSessions[0]);
const dismissResult = await fbDismiss(dismissMember.cookie, dSessions[0]);
check("explicit dismissal is accepted", d1.data?.show === true && dismissResult.status === 200 && dismissResult.data?.ok === true);
check("dismissal is durable across retries and devices", (await fbInvite(dismissMember.cookie, dSessions[0])).data?.show === false && fbPromptRows(dismissMember.userId).length === 1);
const dismissBefore = fbCounts();
const dismissedAnswer = await fbAnswer(dismissMember.cookie, dSessions[0], "up");
check("a dismissed session cannot add an answer", dismissedAnswer.data?.recorded === false && JSON.stringify(fbCounts()) === JSON.stringify(dismissBefore));
db2.prepare("UPDATE feedback_prompt_state SET invited_at = ? WHERE user_id = ?").run(threeDaysAgo, dismissMember.userId);
const d2 = await fbInvite(dismissMember.cookie, dSessions[1]);
db2.prepare("UPDATE feedback_prompt_state SET invited_at = ? WHERE user_id = ?").run(threeDaysAgo, dismissMember.userId);
const d3Denied = await fbInvite(dismissMember.cookie, dSessions[2]);
check("a dismissed invitation still counts toward the rolling cap", d2.data?.show === true && d3Denied.data?.show === false && fbPromptRows(dismissMember.userId).length === 2);

// Concurrency: duplicate invites, simultaneous different invites, and answers.
const concDup = await fbMember();
const concDupSession = fbSeedSession(concDup);
const dupResults = await Promise.all([fbInvite(concDup.cookie, concDupSession), fbInvite(concDup.cookie, concDupSession)]);
check("concurrent duplicate-session invites create exactly one row and one question", dupResults.every(r => r.status === 200 && r.data?.show === true && r.data?.question?.id === "v1-usability") && fbPromptRows(concDup.userId).length === 1);
const concDiff = await fbMember();
const concDiffSessions = [0, 1].map(i => fbSeedSession(concDiff, `0-${i}`));
const diffResults = await Promise.all([fbInvite(concDiff.cookie, concDiffSessions[0]), fbInvite(concDiff.cookie, concDiffSessions[1])]);
check("concurrent different-session invites respect the cooldown with one row", diffResults.filter(r => r.data?.show === true).length === 1 && diffResults.filter(r => r.data?.show === false).length === 1 && fbPromptRows(concDiff.userId).length === 1);
const concAns = await fbMember();
const concAnsSession = fbSeedSession(concAns);
await fbInvite(concAns.cookie, concAnsSession);
const ansBefore = fbCounts();
const ansResults = await Promise.all([fbAnswer(concAns.cookie, concAnsSession, "up"), fbAnswer(concAns.cookie, concAnsSession, "down")]);
const ansAfter = fbCounts();
const delta = (after) => (after["v1-usability:up"] ?? 0) - (ansBefore["v1-usability:up"] ?? 0) + (after["v1-usability:down"] ?? 0) - (ansBefore["v1-usability:down"] ?? 0);
check("concurrent answers on one session save exactly once", ansResults.filter(r => r.data?.recorded === true).length === 1 && ansResults.filter(r => r.data?.recorded === false).length === 1 && delta(ansAfter) === 1);

// Atomic counter failure and retry.
const atomic = await fbMember();
const atomicSession = fbSeedSession(atomic);
await fbInvite(atomic.cookie, atomicSession);
const atomicBefore = fbCounts();
db2.exec("CREATE TRIGGER test_fail_answer_aggregate BEFORE INSERT ON feedback_answers WHEN NEW.question_id = 'v1-usability' BEGIN SELECT RAISE(ABORT, 'simulated counter failure'); END");
const failedAnswer = await fbAnswer(atomic.cookie, atomicSession, "up");
const atomicRowsAfterFail = fbPromptRows(atomic.userId);
db2.exec("DROP TRIGGER test_fail_answer_aggregate");
check("a counter write failure rolls the answer state back for retry", failedAnswer.status === 503 && atomicRowsAfterFail[0].answered === 0 && JSON.stringify(fbCounts()) === JSON.stringify(atomicBefore));
const retryAnswer = await fbAnswer(atomic.cookie, atomicSession, "up");
const retryAgain = await fbAnswer(atomic.cookie, atomicSession, "up");
const atomicAfter = fbCounts();
check("a retry after failure records exactly one answer", retryAnswer.data?.recorded === true && retryAgain.data?.recorded === false && (atomicAfter["v1-usability:up"] ?? 0) - (atomicBefore["v1-usability:up"] ?? 0) === 1);

// Bounded 90-day retention.
const retention = await fbMember();
const retSessions = [0, 1].map(i => fbSeedSession(retention, `0-${i}`));
await fbInvite(retention.cookie, retSessions[0]);
await fbAnswer(retention.cookie, retSessions[0], "down");
const ninetyOneDaysAgo = new Date(Date.now() - 91 * 86400000).toISOString();
db2.prepare("UPDATE feedback_prompt_state SET invited_at = ? WHERE user_id = ?").run(ninetyOneDaysAgo, retention.userId);
db2.prepare("INSERT OR REPLACE INTO feedback_answers(week_key,question_id,answer,n) VALUES ('2020-01-06','v1-usability','up',99)").run();
await fbInvite(retention.cookie, retSessions[1]);
check("retention removes prompt state and aggregates older than 90 days",
  db2.prepare("SELECT COUNT(*) AS n FROM feedback_prompt_state WHERE user_id = ? AND invited_at < ?").get(retention.userId, new Date(Date.now() - 90 * 86400000).toISOString()).n === 0 &&
  db2.prepare("SELECT COUNT(*) AS n FROM feedback_answers WHERE week_key = '2020-01-06'").get().n === 0);
const prunePlan = db2.prepare("EXPLAIN QUERY PLAN DELETE FROM feedback_prompt_state WHERE rowid IN (SELECT rowid FROM feedback_prompt_state WHERE invited_at < ? LIMIT 100)").all(new Date().toISOString()).map(r => r.detail).join(" | ");
check("the bounded retention prune uses the invited_at index, not a table SCAN",
  prunePlan.includes("feedback_prompt_state_time_idx") && !/SCAN feedback_prompt_state/.test(prunePlan) &&
  db2.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'index' AND name = 'feedback_prompt_state_time_idx'").get().n === 1, prunePlan);
const pruneOnlyInvite = await fbMember();
const pruneSessions = [0, 1].map(i => fbSeedSession(pruneOnlyInvite, `0-${i}`));
await fbInvite(pruneOnlyInvite.cookie, pruneSessions[0]);
db2.prepare("UPDATE feedback_prompt_state SET invited_at = ? WHERE user_id = ?").run(ninetyOneDaysAgo, pruneOnlyInvite.userId);
await fbDismiss(pruneOnlyInvite.cookie, pruneSessions[0]);
const oldAfterDismiss = db2.prepare("SELECT COUNT(*) AS n FROM feedback_prompt_state WHERE user_id = ? AND invited_at < ?").get(pruneOnlyInvite.userId, new Date(Date.now() - 90 * 86400000).toISOString()).n;
await fbInvite(pruneOnlyInvite.cookie, pruneSessions[1]);
const oldAfterInvite = db2.prepare("SELECT COUNT(*) AS n FROM feedback_prompt_state WHERE user_id = ? AND invited_at < ?").get(pruneOnlyInvite.userId, new Date(Date.now() - 90 * 86400000).toISOString()).n;
check("retention pruning runs only on the invite path", oldAfterDismiss === 1 && oldAfterInvite === 0);

// Client contract (real app.js + style.css): one-tap thumbs plus the optional
// accessible private written-feedback dialog.
const fbApp = readFileSync(new URL("app.js", webDir), "utf8");
const fbCss = readFileSync(new URL("style.css", webDir), "utf8");
const fbFunction = fbApp.slice(fbApp.indexOf("function cgaFeedbackOffer"), fbApp.indexOf("function cgaEndBack"));
check("client prompts only from the finished-workout summary, never during a set", /if \(cgaEndStage==="summary" && record\.finished\) cgaFeedbackOffer\(/.test(fbApp) && fbApp.includes('<div class="cga-fb" data-cga-fb hidden></div>\n        <p class="cga-end-saved">'));
check("client skips previews and offline summaries, and automatic failures stay silent", /previewActive\(\) \|\| \(typeof navigator!=="undefined" && navigator\.onLine===false\)/.test(fbApp) && !/Couldn.t save|Feedback temporarily unavailable/.test(fbFunction));
check("client adds a low-clutter Write a comment button below the thumbs", fbFunction.includes('class="cga-fb-write" data-cga-fb-write aria-haspopup="dialog" aria-expanded="false">Write a comment</button>') && fbFunction.indexOf('cga-fb-write') > fbFunction.indexOf('cga-fb-row'));
check("client dialog is hidden until opened and has accessible title, prompt and warning", fbFunction.includes('<div class="cga-fb-modal" data-cga-fb-modal hidden>') && fbFunction.includes('role="dialog" aria-modal="true" aria-labelledby="cga-fb-title" aria-describedby="cga-fb-prompt cga-fb-warning"') && fbFunction.includes('>Share your feedback</h2>') && fbFunction.includes('What worked well, or what could we improve?') && fbFunction.includes('Do not include names, contact information, medical details or other personal information.') && fbFunction.includes('not an anonymous vote, and is never published.'));
check("client dialog has a 500-character multiline field, Send, Cancel and X controls", fbFunction.includes('<textarea class="cga-fb-text" id="cga-fb-text" data-cga-fb-text rows="4" maxlength="500"') && fbFunction.includes('>Send feedback</button>') && fbFunction.includes('>Cancel</button>') && fbFunction.includes('aria-label="Close feedback dialog"'));
check("client comment is independent of a thumbs vote and sends after acknowledgement", fbFunction.includes('if (event.target.closest?.("[data-cga-fb-write]")) { openDialog(); return; }') && fbFunction.includes('post({action:"comment",comment:value})') && fbFunction.indexOf('data-cga-fb-write') > fbFunction.indexOf('cga-fb-row') && /slot\.dataset\.sent="1"/.test(fbFunction) && fbFunction.includes('status.textContent="Thanks — noted."') && !/if \(slot\.dataset\.sent\)[^}]*openDialog/.test(fbFunction));
check("client dialog closes by Escape, backdrop, Cancel and X and restores focus", fbFunction.includes('if (event.key==="Escape") { event.preventDefault(); closeDialog(); return; }') && fbFunction.includes('if (event.key!=="Tab") return;') && (fbFunction.match(/data-cga-fb-cancel/g)??[]).length >= 3 && fbFunction.includes('target.focus({preventScroll:true})') && fbFunction.includes('modal.hidden=true') && fbFunction.includes('modalKeyHandler=null'));
check("client shows the required thanks message after valid submission", fbFunction.includes('Thanks for your feedback.') && fbFunction.includes('dialogBody.hidden=true') && fbFunction.includes('thanks.hidden=false') && fbFunction.includes('Comment sent'));
check("client validates empty/oversized comment and retries safely after failure", fbFunction.includes('Add a comment before sending.') && fbFunction.includes('Keep your comment to 500 characters or fewer.') && fbFunction.includes('send.disabled=true') && fbFunction.includes('send.disabled=false') && fbFunction.includes('Could not send. Check your connection and try again.'));
check("client prompt is explicitly dismissible and sends durable dismissal", fbApp.includes("data-cga-fb-dismiss>Not now") && fbFunction.includes('action:"dismiss"') && fbFunction.includes("cgaFeedbackDismissed=sessionId"));
check("client sends verified journal session key and finished timestamp", fbFunction.includes("sessionKey,finishedAt:record.finished") && fbFunction.includes("finishedAt:record.finished"));
check("client thumbs post once and disable both buttons", fbFunction.includes('slot.dataset.sent="1"') && fbFunction.includes('for (const b of slot.querySelectorAll("[data-cga-fb-answer]")) b.disabled=true'));
check("client targets are thumb-sized with a focus ring", fbCss.includes(".cga-fb-btn{min-width:64px;min-height:52px") && fbCss.includes(".cga-fb-btn:focus-visible{outline:3px solid #7CC4FF") && fbCss.includes(".cga-fb-dismiss{min-width:44px;min-height:44px"));
check("client dialog has a dimmed backdrop, mobile safe area and accessible focus styles", fbCss.includes(".cga-fb-modal{position:fixed;inset:0;z-index:200") && fbCss.includes(".cga-fb-backdrop{position:absolute;inset:0;background:rgba(6,12,20,.74)}") && fbCss.includes(".cga-fb-dialog{position:relative;width:min(480px,100%);max-height:calc(100dvh - 32px)") && fbCss.includes("env(safe-area-inset-bottom)") && fbCss.includes(".cga-fb-write:focus-visible{outline:3px solid #7CC4FF") && fbCss.includes(".cga-fb-send,.cga-fb-cancel{min-height:52px") && fbCss.includes(".cga-fb-x{min-width:44px;min-height:44px"));

// ---------- Part E: optional private written feedback (#232) ----------
const fbComment = (cookie, session, comment, opts = {}) => fbPost(cookie, { action: "comment", ...session, comment }, opts);
const fbCommentRows = userId => fbHasTable("feedback_comments") ? db2.prepare("SELECT rowid AS id, * FROM feedback_comments WHERE user_id = ? ORDER BY rowid").all(userId) : [];
const fbReviewPost = (cookie, form, opts = {}) => wcall("/control/feedback-review", { method: "POST", cookie, origin: APP, form, ...opts });
const fbInvited = async (sessionKey = "0-0") => {
  const m = await fbMember();
  const session = fbSeedSession(m, sessionKey);
  const inv = await fbInvite(m.cookie, session);
  return { m, session, inv };
};
const e1 = await fbInvited();
check("signed-out written feedback is 401", (await fbComment(null, e1.session, "private note")).status === 401);
check("cross-origin written feedback is 403", (await fbComment(e1.m.cookie, e1.session, "private note", { origin: "https://evil.example" })).status === 403);
check("preview written feedback is 403", (await fbComment(e1.m.cookie, e1.session, "private note", { headers: { Referer: APP + "/control/preview/rpe" } })).status === 403);
const noInviteMember = await fbMember();
const noInviteSession = fbSeedSession(noInviteMember);
check("a comment without an existing invitation is refused: 403", (await fbComment(noInviteMember.cookie, noInviteSession, "not invited")).status === 403);
check("a comment on another member's finished session is refused: 403", (await fbComment(e1.m.cookie, noInviteSession, "not mine")).status === 403);
check("a comment with the wrong finished timestamp is refused: 403", (await fbComment(e1.m.cookie, { sessionKey: e1.session.sessionKey, finishedAt: "1999-01-01T00:00:00.000Z" }, "wrong session")).status === 403);
const dismissedComment = await fbInvited();
const dismissed = await fbDismiss(dismissedComment.m.cookie, dismissedComment.session);
const dismissedCommentAttempt = await fbComment(dismissedComment.m.cookie, dismissedComment.session, "after dismissal");
check("a dismissed invitation refuses written feedback: 403", dismissed.data?.ok === true && dismissedCommentAttempt.status === 403 && fbCommentRows(dismissedComment.m.userId).length === 0);
check("comment attempts before eligibility create no comment row", fbCommentRows(e1.m.userId).length === 0 && fbCommentRows(noInviteMember.userId).length === 0);

// Independent of a thumbs vote; separate storage; no text echoed; vote still works.
const voteCountsBefore = fbCounts();
const eComment = await fbComment(e1.m.cookie, e1.session, "  The set guidance was clear.  ");
const eRows = fbCommentRows(e1.m.userId);
check("a comment saves independently of a thumbs vote", eComment.status === 200 && eComment.data?.ok === true && eComment.data?.recorded === true && eRows.length === 1);
check("a comment leaves thumbs state and anonymous counts unchanged", fbCounts() && JSON.stringify(fbCounts()) === JSON.stringify(voteCountsBefore) && Number(fbPromptRows(e1.m.userId)[0].answered) === 0 && Number(fbPromptRows(e1.m.userId)[0].dismissed) === 0);
check("a comment is stored separately under the member's own hashed session, trimmed, without a theme", eRows[0].text === "The set guidance was clear." && eRows[0].theme_id === null && eRows[0].reviewed_at === null && eRows[0].week_key === currentWeek && eRows[0].session_hash.length === 43 && !eRows[0].session_hash.includes("|"));
check("the comment response echoes no text", Object.keys(eComment.data ?? {}).sort().join(",") === "ok,recorded" && !eComment.text.includes("set guidance"));
check("a thumbs vote still records after a comment", (await fbAnswer(e1.m.cookie, e1.session, "up")).data?.recorded === true);
const e2 = await fbInvited();
await fbAnswer(e2.m.cookie, e2.session, "down");
const afterVoteComment = await fbComment(e2.m.cookie, e2.session, "Comment after the vote");
check("a comment is accepted after a thumbs vote and preserves the vote", afterVoteComment.status === 200 && afterVoteComment.data?.recorded === true && fbPromptRows(e2.m.userId)[0].answer === "down" && fbCounts()["v1-usability:down"] >= 1);
const eRetry = await fbComment(e1.m.cookie, e1.session, "a second attempt");
check("retrying the same session comment is idempotent and keeps the first text", eRetry.status === 200 && eRetry.data?.ok === true && eRetry.data?.recorded === false && fbCommentRows(e1.m.userId).length === 1 && fbCommentRows(e1.m.userId)[0].text === "The set guidance was clear.");
const eConc = await fbInvited();
const [concA, concB] = await Promise.all([fbComment(eConc.m.cookie, eConc.session, "concurrent one"), fbComment(eConc.m.cookie, eConc.session, "concurrent two")]);
check("concurrent duplicate comments create exactly one row", concA.status === 200 && concB.status === 200 && [concA.data?.recorded, concB.data?.recorded].filter(Boolean).length === 1 && fbCommentRows(eConc.m.userId).length === 1 && [concA.data?.recorded, concB.data?.recorded].filter(v => v === false).length === 1);

// Validation, redaction and bounded storage.
const eValid = await fbInvited();
check("an empty comment is 400", (await fbComment(eValid.m.cookie, eValid.session, "   ")).status === 400);
check("an oversized comment is 400", (await fbComment(eValid.m.cookie, eValid.session, "x".repeat(501))).status === 400);
check("a non-string comment is 400", (await fbComment(eValid.m.cookie, eValid.session, 42)).status === 400);
check("control-only text is 400", (await fbComment(eValid.m.cookie, eValid.session, "\u0000\u0001")).status === 400);
check("a comment with extra fields is 400", (await fbPost(eValid.m.cookie, { action: "comment", ...eValid.session, comment: "ok", answer: "up" })).status === 400);
check("an oversized request body is 413", (await fbComment(eValid.m.cookie, eValid.session, "x".repeat(9000))).status === 413);
check("invalid comments store nothing", fbCommentRows(eValid.m.userId).length === 0);
const eSan = await fbInvited();
const rawComment = "Great flow! Email person@example.com or see https://example.com/guide, call +1 (555) 123-4567.\r\n\r\n\r\n\r\n<img src=x onerror=alert(1)>";
const sanRes = await fbComment(eSan.m.cookie, eSan.session, rawComment);
const sanRow = fbCommentRows(eSan.m.userId)[0];
check("contact details, links and phone-like numbers are redacted before storage", sanRes.status === 200 && sanRes.data?.recorded === true && !/person@example\.com|example\.com|555/.test(sanRow.text ?? "") && sanRow.text.includes("[contact removed]") && sanRow.text.includes("[link removed]") && sanRow.text.includes("[number removed]"));
check("stored comment text is bounded and strips control characters and excess newlines", (sanRow.text ?? "").length <= 1000 && !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(sanRow.text ?? "") && !/\n{3,}/.test(sanRow.text ?? ""));

// Rolling 7-day cap and 48 h cooldown for comments (aside from invitations).
const eRate = await fbMember();
const eRateSessions = [0, 1, 2].map(i => fbSeedSession(eRate, `0-${i}`));
await fbInvite(eRate.cookie, eRateSessions[0]);
const rateC1 = await fbComment(eRate.cookie, eRateSessions[0], "first comment");
db2.prepare("UPDATE feedback_prompt_state SET invited_at = ? WHERE user_id = ?").run(threeDaysAgo, eRate.userId);
const rateInv2 = await fbInvite(eRate.cookie, eRateSessions[1]);
const rateC2Cooldown = await fbComment(eRate.cookie, eRateSessions[1], "second too soon");
check("a second comment inside the 48 h cooldown is refused: 429", rateC1.data?.recorded === true && rateInv2.data?.show === true && rateC2Cooldown.status === 429 && fbCommentRows(eRate.userId).length === 1);
db2.prepare("UPDATE feedback_comments SET created_at = ? WHERE user_id = ?").run(threeDaysAgo, eRate.userId);
const rateC2 = await fbComment(eRate.cookie, eRateSessions[1], "second comment");
check("after the cooldown the second comment is accepted", rateC2.status === 200 && rateC2.data?.recorded === true && fbCommentRows(eRate.userId).length === 2);
db2.prepare("UPDATE feedback_comments SET created_at = ? WHERE user_id = ?").run(threeDaysAgo, eRate.userId);
db2.prepare("UPDATE feedback_prompt_state SET invited_at = ? WHERE user_id = ?").run(eightDaysAgo, eRate.userId);
const rateInv3 = await fbInvite(eRate.cookie, eRateSessions[2]);
const rateC3 = await fbComment(eRate.cookie, eRateSessions[2], "third this week");
check("a third comment inside the rolling 7 days is refused: 429", rateInv3.data?.show === true && rateC3.status === 429 && fbCommentRows(eRate.userId).length === 2);

// Bounded 90-day retention and index plan.
const eRet = await fbInvited();
await fbComment(eRet.m.cookie, eRet.session, "old comment");
const commentPrunePlan = db2.prepare("EXPLAIN QUERY PLAN DELETE FROM feedback_comments WHERE rowid IN (SELECT rowid FROM feedback_comments WHERE created_at < ? LIMIT 100)").all(new Date().toISOString()).map(r => r.detail).join(" | ");
check("bounded comment retention uses the created_at index, not a table SCAN", commentPrunePlan.includes("feedback_comments_time_idx") && !/SCAN feedback_comments/.test(commentPrunePlan) && db2.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'index' AND name = 'feedback_comments_time_idx'").get().n === 1, commentPrunePlan);
db2.prepare("UPDATE feedback_comments SET created_at = ? WHERE user_id = ?").run(ninetyOneDaysAgo, eRet.m.userId);
db2.prepare("UPDATE feedback_prompt_state SET invited_at = ? WHERE user_id = ?").run(threeDaysAgo, eRet.m.userId);
await fbInvite(eRet.m.cookie, fbSeedSession(eRet.m, "0-1"));
check("written feedback older than 90 days is pruned on the invite path", fbCommentRows(eRet.m.userId).length === 0);

// Owner-only review and privacy reporting.
const ownerReview0 = await wcall("/control/feedback-review", { cookie: JASON });
check("the owner-only review queue opens with sanitization warnings and fixed themes", ownerReview0.status === 200 && ownerReview0.text.includes("Private written-feedback review") && ownerReview0.text.includes("Do not copy or publish it.") && ownerReview0.text.includes("Save theme and delete text") && ownerReview0.text.includes("Delete without theme") && ownerReview0.text.includes('value="usability"'));
const signedOutReview = await wcall("/control/feedback-review", {});
check("signed-out feedback review redirects to sign-in", signedOutReview.status === 302);
const nonOwnerReview = await wcall("/control/feedback-review", { cookie: eSan.m.cookie });
check("a non-owner member gets 404 for the review queue", nonOwnerReview.status === 404 && !nonOwnerReview.text.includes("Private written-feedback review"));
const previewReview = await wcall("/control/feedback-review", { cookie: JASON, headers: { Referer: APP + "/control/preview/rpe" } });
check("control-room previews cannot open the private review queue", previewReview.status === 403);
check("the review queue escapes comment text and shows no member identifiers", ownerReview0.text.includes("&lt;img src=x onerror=alert(1)&gt;") && !ownerReview0.text.includes("<img src=x onerror") && !ownerReview0.text.includes(eSan.m.email) && !ownerReview0.text.includes(eSan.m.userId) && !ownerReview0.text.includes(sanRow.session_hash) && !ownerReview0.text.includes("person@example.com"));
const eSanId = sanRow.id;
check("cross-origin review POST is 403", (await fbReviewPost(JASON, { id: String(eSanId), action: "theme", theme: "usability" }, { origin: "https://evil.example" })).status === 403);
check("review POST without Origin is 403", (await wcall("/control/feedback-review", { method: "POST", cookie: JASON, form: { id: String(eSanId), action: "theme", theme: "usability" } })).status === 403);
check("review with an unknown theme is 400", (await fbReviewPost(JASON, { id: String(eSanId), action: "theme", theme: "not-a-theme" })).status === 400);
check("review with unknown fields is 400", (await fbReviewPost(JASON, { id: String(eSanId), action: "theme", theme: "usability", user_id: "x" })).status === 400);
const eSaved = await fbReviewPost(JASON, { id: String(eSanId), action: "theme", theme: "usability" });
const eSanAfter = fbCommentRows(eSan.m.userId)[0];
check("saving a fixed theme deletes the text and keeps only the theme row", eSaved.status === 303 && eSanAfter.text === null && eSanAfter.theme_id === "usability" && !!eSanAfter.reviewed_at && eSanAfter.reviewed_at !== "");
const reviewAfterSave = await wcall("/control/feedback-review?reviewed=1", { cookie: JASON });
check("the review queue confirms deletion and no longer shows the reviewed text", reviewAfterSave.status === 200 && reviewAfterSave.text.includes("Saved. The written text was deleted.") && !reviewAfterSave.text.includes("Great flow") && !reviewAfterSave.text.includes("onerror"));
const eThemeStart = (await wcall("/control/business", { cookie: JASON }));
const eThemeRegionFor = html => { const start = html.indexOf("Recurring themes from optional private written feedback"); const end = html.indexOf("<h2>Apple notifications", start); return start >= 0 && end > start ? html.slice(start, end) : ""; };
const eSmallThemeRegion = eThemeRegionFor(eThemeStart.text);
check("a reviewed theme with fewer than 5 distinct members is Unknown and never shows raw text", eSmallThemeRegion.includes("Unknown — fewer than 5 distinct members") && !eSmallThemeRegion.includes(`<td>${eSanId}</td>`) && !eSmallThemeRegion.includes("Great flow") && !eSmallThemeRegion.includes("Theme sample") && !eSmallThemeRegion.includes("onerror") && !eSmallThemeRegion.includes("person@example.com"));
const eThemeMembers = [eSan];
for (let i = 0; i < 4; i++) {
  const m = await fbInvited();
  const c = await fbComment(m.m.cookie, m.session, `Theme sample ${i + 2}`);
  const row = fbCommentRows(m.m.userId)[0];
  const rev = await fbReviewPost(JASON, { id: String(row.id), action: "theme", theme: "usability" });
  if (c.data?.recorded === true && rev.status === 303) eThemeMembers.push(m);
}
const eOwnerTheme = await wcall("/control/business", { cookie: JASON });
const eSafeThemeRegion = eThemeRegionFor(eOwnerTheme.text);
check("five distinct members make the reviewed theme reportable", eThemeMembers.length === 5 && eSafeThemeRegion.includes(`<th scope="row">${currentWeek}</th><td>Workout flow and usability</td><td>5</td>`) && eSafeThemeRegion.includes('<th scope="row">Workout flow and usability</th><td>5</td><td>1</td>'));
check("owner reporting never includes written text, contact details, member ids or session hashes", !eSafeThemeRegion.includes("Theme sample") && !eSafeThemeRegion.includes("Great flow") && !eSafeThemeRegion.includes("onerror") && !eSafeThemeRegion.includes("person@example.com") && eThemeMembers.every(x => !eOwnerTheme.text.includes(x.m.email) && !eOwnerTheme.text.includes(x.m.userId)) && !eSafeThemeRegion.includes("session_hash"));
check("delete-without-theme removes the row and its text", await (async () => {
  const x = await fbInvited();
  await fbComment(x.m.cookie, x.session, "A passing note");
  const row = fbCommentRows(x.m.userId)[0];
  const res = await fbReviewPost(JASON, { id: String(row.id), action: "delete" });
  return res.status === 303 && fbCommentRows(x.m.userId).length === 0;
})());
const eDelVictim = eThemeMembers[0];
const eDel = await wcall("/api/app/delete", { method: "POST", origin: "capacitor://localhost", headers: { Authorization: "Bearer " + eDelVictim.m.token }, body: { password: "strong-pass-1" } });
check("account deletion removes the member's written feedback and theme row", eDel.status === 200 && fbCommentRows(eDelVictim.m.userId).length === 0);
const eOwnerAfterDelete = await wcall("/control/business", { cookie: JASON });
const eAfterDeleteRegion = eThemeRegionFor(eOwnerAfterDelete.text);
check("after deletion the theme cohort falls under 5 distinct members and becomes Unknown", eAfterDeleteRegion.includes(`<th scope="row">${currentWeek}</th><td>Workout flow and usability</td><td>Unknown — fewer than 5 distinct members</td>`) && eAfterDeleteRegion.includes('<th scope="row">Workout flow and usability</th><td>Unknown — fewer than 5 distinct members</td><td>—</td>') && !eAfterDeleteRegion.includes("<td>5</td>"));
const privacyRes = await worker.fetch(new Request("https://cgaathletics.fit/privacy", { headers: {} }), env2);
const privacyText = await privacyRes.text();
check("privacy policy covers optional written feedback, retention, deletion and no external AI", privacyRes.status === 200 && privacyText.includes("Last updated December 24, 2026") && privacyText.includes("optional anonymous thumbs up/down and private written feedback") && privacyText.includes("has basic safeguards that remove contact details, is kept for up to 90 days") && privacyText.includes("kept for no more than 90 days") && privacyText.includes("never published, used for advertising, or sent to external AI tools"));
const smokeSource = readFileSync(new URL("../production-readiness-smoke.mjs", import.meta.url), "utf8");
const smokeFeedbackMarkers = smokeSource.slice(smokeSource.indexOf("for(const marker of ['data-cga-fb'"), smokeSource.indexOf("assert.ok(liveApp.includes(marker),'Live app.js is missing feedback marker '"));
check("deploy smoke checks stable written-feedback markers, not exact button HTML", fbApp.includes('data-cga-fb-write') && smokeFeedbackMarkers.includes("'data-cga-fb-write'") && smokeFeedbackMarkers.includes("'Write a comment'") && !smokeFeedbackMarkers.includes("-write>") && !smokeFeedbackMarkers.includes("data-cga-fb-write aria-haspopup") && [...smokeFeedbackMarkers.matchAll(/'([^']+)'/g)].every(m => fbApp.includes(m[1])));

// ---------- Part F: runtime dialog behavior in jsdom (#232) ----------
// Execute the real cgaFeedbackOffer function against a minimal summary DOM and
// a mocked same-origin fetch. Covers opening/closing (Cancel, X, Escape),
// focus restoration, input count, thumbs independence, submission payload,
// thanks state and failure retry.
{
  const dom = new JSDOM('<!doctype html><html><body><div id="screen"><div class="cga-fb" data-cga-fb hidden></div></div></body></html>', { runScripts: "outside-only", url: "https://app.cgaathletics.fit/" });
  const calls = [];
  const servedRuntime=await wcall("/",{cookie:JASON});
  const runtimeProof=accountProof(servedRuntime.text);
  const meta=dom.window.document.createElement("meta");meta.name="account-context";meta.content=runtimeProof;dom.window.document.head.append(meta);
  const journalSource=readFileSync(new URL("../production-source/web/journal.js",import.meta.url),"utf8");
  const accountHeaderSrc=journalSource.slice(journalSource.indexOf("const accountPageContext="),journalSource.indexOf("const journalKey"));
  let commentMode = "ok";
  dom.window.previewActive = () => false;
  dom.window.fetch = async (url, options = {}) => {
    const payload = options.body ? JSON.parse(options.body) : null;
    calls.push({ url, payload });
    if(options.headers?.["X-CGA-Account-Context"]!==runtimeProof)throw Error("runtime feedback did not carry the served account proof");
    if (payload?.action === "invite") return { ok: true, status: 200, json: async () => ({ show: true, question: { id: "v1-usability", version: 1, text: "Was this workout easy to follow?", up: "Easy to follow", down: "Hard to follow" } }) };
    if (payload?.action === "answer") return { ok: true, status: 200, json: async () => ({ ok: true, recorded: true }) };
    if (payload?.action === "dismiss") return { ok: true, status: 200, json: async () => ({ ok: true }) };
    if (payload?.action === "comment") {
      if (commentMode === "fail") throw new Error("network down");
      return { ok: true, status: 200, json: async () => ({ ok: true, recorded: true }) };
    }
    return { ok: false, status: 400, json: async () => ({}) };
  };
  const escapeSrc = fbApp.slice(fbApp.indexOf("function escapeHTML"), fbApp.indexOf("const keyFor ="));
  dom.window.eval("let cgaFeedbackDismissed=null;\n" + accountHeaderSrc + "\n" + escapeSrc + "\n" + fbFunction);
  const screen = dom.window.document.getElementById("screen");
  dom.window.cgaFeedbackOffer(screen, "0-0", { finished: "2026-12-24T10:00:00.000Z" });
  await new Promise(resolve => setTimeout(resolve, 15));
  const slot = screen.querySelector("[data-cga-fb]");
  const write = slot.querySelector("[data-cga-fb-write]");
  const modal = slot.querySelector("[data-cga-fb-modal]");
  const text = slot.querySelector("[data-cga-fb-text]");
  const count = slot.querySelector("[data-cga-fb-count]");
  const dialogStatus = slot.querySelector("[data-cga-fb-dialog-status]");
  const send = slot.querySelector("[data-cga-fb-send]");
  const cancel = slot.querySelector(".cga-fb-cancel");
  const x = slot.querySelector(".cga-fb-x");
  const click = el => el.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true }));
  check("runtime: invite renders the summary prompt and hidden dialog", slot.hidden === false && !!write && !write.disabled && modal.hidden === true && calls[0]?.payload?.action === "invite" && calls[0]?.payload?.sessionKey === "0-0" && calls[0]?.payload?.finishedAt === "2026-12-24T10:00:00.000Z");
  click(write);
  check("runtime: Write a comment opens the dialog and focuses the field", modal.hidden === false && write.getAttribute("aria-expanded") === "true" && dom.window.document.activeElement === text);
  text.value = "Great session";
  text.dispatchEvent(new dom.window.Event("input", { bubbles: true }));
  check("runtime: character count follows the field", count.textContent === "13 / 500");
  click(cancel);
  check("runtime: Cancel closes and restores focus to the Write button", modal.hidden === true && write.getAttribute("aria-expanded") === "false" && dom.window.document.activeElement === write);
  click(write); click(x);
  check("runtime: X closes the dialog", modal.hidden === true && dom.window.document.activeElement === write);
  click(write);
  dom.window.document.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  check("runtime: Escape closes the dialog and removes its listener", modal.hidden === true && dom.window.document.activeElement === write);
  click(slot.querySelector('[data-cga-fb-answer="up"]'));
  await new Promise(resolve => setTimeout(resolve, 15));
  check("runtime: thumbs acknowledgement leaves Write a comment usable", slot.querySelector(".cga-fb-status").textContent === "Thanks — noted." && !write.disabled);
  click(write);
  text.value = "";
  click(send);
  check("runtime: empty submission is blocked before any request", dialogStatus.textContent === "Add a comment before sending." && !calls.some(c => c.payload?.action === "comment"));
  text.value = "Great session";
  click(send);
  await new Promise(resolve => setTimeout(resolve, 15));
  const commentCall = calls.find(c => c.payload?.action === "comment");
  check("runtime: Send posts the comment with the verified session and shows thanks", commentCall?.payload?.comment === "Great session" && commentCall?.payload?.sessionKey === "0-0" && commentCall?.payload?.finishedAt === "2026-12-24T10:00:00.000Z" && slot.querySelector("[data-cga-fb-thanks]").hidden === false && slot.querySelector("[data-cga-fb-thanks]").textContent === "Thanks for your feedback." && slot.querySelector("[data-cga-fb-dialog-body]").hidden === true && write.disabled === true && write.textContent === "Comment sent" && cancel.textContent === "Close");
  const screen2 = dom.window.document.createElement("div");
  screen2.innerHTML = '<div class="cga-fb" data-cga-fb hidden></div>';
  dom.window.document.body.append(screen2);
  commentMode = "fail";
  dom.window.cgaFeedbackOffer(screen2, "0-1", { finished: "2026-12-24T11:00:00.000Z" });
  await new Promise(resolve => setTimeout(resolve, 15));
  const slot2 = screen2.querySelector("[data-cga-fb]");
  click(slot2.querySelector("[data-cga-fb-write]"));
  slot2.querySelector("[data-cga-fb-text]").value = "Try again";
  click(slot2.querySelector("[data-cga-fb-send]"));
  await new Promise(resolve => setTimeout(resolve, 15));
  check("runtime: a failed send keeps the dialog and text and re-enables Send", slot2.querySelector("[data-cga-fb-modal]").hidden === false && slot2.querySelector("[data-cga-fb-dialog-body]").hidden === false && slot2.querySelector("[data-cga-fb-dialog-status]").textContent === "Could not send. Check your connection and try again." && slot2.querySelector("[data-cga-fb-send]").disabled === false && slot2.querySelector("[data-cga-fb-text]").value === "Try again");
}

const failed = results.filter(result => !result.pass);
console.log(`\n${results.length - failed.length}/${results.length} feedback + rest checks passed`);
if (failed.length) process.exit(1);

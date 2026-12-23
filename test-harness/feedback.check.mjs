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
const postFeedback = (cookie, body, headers = {}) => fetch(origin + "/api/feedback", {
  method: "POST",
  headers: { Origin: origin, "Content-Type": "application/json", Cookie: cookie, ...headers },
  body: typeof body === "string" ? body : JSON.stringify(body)
});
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

// ---------- Part D: one-tap product feedback (#207) ----------
// Real built worker + fresh in-memory D1. Covers the latest #207 acceptance:
// no free text; completed member-owned session eligibility; two prompts per
// rolling 7 days with 48 h cooldown and durable dismissal; deterministic
// rotation over the versioned question set; atomic answer + counter trigger
// with failure/retry and concurrent regressions; anonymous answer rows;
// distinct-member suppression for every weekly cell, total and ranking;
// bounded 90-day retention; account deletion; client contract.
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
const fbPost = (cookie, body, opts = {}) => wcall("/api/product-feedback", { method: "POST", cookie, origin: APP, body, ...opts });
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
check("free-text comment action is rejected: 400", (await fbPost(gate.cookie, { action: "comment", ...gateSession, comment: "my knee hurts" })).status === 400);
check("comment embedded in invite is rejected: 400", (await fbPost(gate.cookie, { action: "invite", ...gateSession, comment: "private note" })).status === 400);
check("comment embedded in answer is rejected: 400", (await fbPost(gate.cookie, { action: "answer", ...gateSession, answer: "up", comment: "private note" })).status === 400);
check("no prompt or answer row is stored by rejected requests", fbPromptRows(gate.userId).length === 0 && Object.keys(fbCounts()).length === 0);
check("the unused comment table is not created", db2.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'feedback_comments'").get().n === 0);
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

// Client contract (real app.js + style.css): fixed-choice only, no free text.
const fbApp = readFileSync(new URL("app.js", webDir), "utf8");
const fbCss = readFileSync(new URL("style.css", webDir), "utf8");
const fbFunction = fbApp.slice(fbApp.indexOf("function cgaFeedbackOffer"), fbApp.indexOf("function cgaEndBack"));
check("client prompts only from the finished-workout summary, never during a set", /if \(cgaEndStage==="summary" && record\.finished\) cgaFeedbackOffer\(/.test(fbApp) && fbApp.includes('<div class="cga-fb" data-cga-fb hidden></div>\n        <p class="cga-end-saved">'));
check("client skips previews and offline summaries, and failures stay silent", /previewActive\(\) \|\| \(typeof navigator!=="undefined" && navigator\.onLine===false\)/.test(fbApp) && !/Couldn.t save|Feedback temporarily unavailable/.test(fbFunction));
check("client has no free-text input or comment action", !/data-cga-fb-comment|textarea|type="text"|type="submit"|action:"comment"/.test(fbFunction) && !fbFunction.includes("cga-fb-send"));
check("client prompt is explicitly dismissible and sends durable dismissal", fbApp.includes("data-cga-fb-dismiss>Not now") && fbFunction.includes('action:"dismiss"') && fbFunction.includes("cgaFeedbackDismissed=sessionId"));
check("client sends verified journal session key and finished timestamp", fbFunction.includes("sessionKey,finishedAt:record.finished") && fbFunction.includes("finishedAt:record.finished"));
check("client thumbs post once and disable both buttons", fbFunction.includes('slot.dataset.sent="1"') && fbFunction.includes('for (const b of slot.querySelectorAll("[data-cga-fb-answer]")) b.disabled=true'));
check("client targets are thumb-sized with a focus ring", fbCss.includes(".cga-fb-btn{min-width:64px;min-height:52px") && fbCss.includes(".cga-fb-btn:focus-visible{outline:3px solid #7CC4FF") && fbCss.includes(".cga-fb-dismiss{min-width:44px;min-height:44px"));

const failed = results.filter(result => !result.pass);
console.log(`\n${results.length - failed.length}/${results.length} feedback + rest checks passed`);
if (failed.length) process.exit(1);

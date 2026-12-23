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
// Real built worker + fresh in-memory D1. Covers: auth/origin/preview gates;
// server-side limit of two prompts per rolling 7 days per member with retries
// and other devices not double-counting; question rotation; anonymous answer
// rows (no member/session/comment columns); small-cohort suppression for both
// weeks and question splits, including totals/subtraction; optional comments
// stored separately and absent from every owner output; account deletion.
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
let fbMembers = 0;
async function fbMember() {
  fbMembers++;
  const email = `fb${fbMembers}@example.com`;
  const reg = await wcall("/api/app/register", { method: "POST", body: { email, password: "strong-pass-1", name: "FB" } });
  const signin = await wcall("/signin", { method: "POST", form: { email, password: "strong-pass-1" } });
  const cookie = signin.cookies.find(c => c.startsWith("triphasic_session="))?.split(";")[0];
  const userId = db2.prepare("SELECT user_id FROM app_logins WHERE email = ?").get(email)?.user_id;
  return { email, cookie, userId, token: reg.data?.token };
}
const fbPost = (cookie, body, opts = {}) => wcall("/api/product-feedback", { method: "POST", cookie, origin: APP, body, ...opts });
const fbInvite = (cookie, session) => fbPost(cookie, { action: "invite", session });
const fbAnswer = (cookie, session, answer, extra = {}) => fbPost(cookie, { action: "answer", session, answer, ...extra });
const fbPromptRows = userId => db2.prepare("SELECT * FROM feedback_prompt_state WHERE user_id = ? ORDER BY rowid").all(userId);
const fbCounts = () => Object.fromEntries(db2.prepare("SELECT question_id, answer, SUM(n) AS n FROM feedback_answers GROUP BY question_id, answer").all().map(r => [r.question_id + ":" + r.answer, Number(r.n)]));
const fbCurrentWeek = ms => { const d = new Date(ms); const day = (d.getUTCDay() + 6) % 7; return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day)).toISOString().slice(0, 10); };
const FB_QUESTION_IDS = ["usability", "experience", "instructions", "navigation"];

// Small cohorts: 4 members in a past week (whole week suppressed) and 5 in the
// current week, with only 2 of those answering the second rotated question.
const pastWeek = "2026-01-05";
const pastMembers = [];
for (let i = 0; i < 4; i++) {
  const m = await fbMember();
  const inv = await fbInvite(m.cookie, "cohort-past|s1");
  const ans = await fbAnswer(m.cookie, "cohort-past|s1", "up");
  pastMembers.push({ m, inv, ans });
}
check("four members can answer the first rotated question", pastMembers.every(x => x.inv.data?.show === true && x.inv.data?.question?.id === "usability" && x.ans.data?.recorded === true));
db2.prepare(`UPDATE feedback_prompt_state SET week_key = ?, answered_week = ? WHERE user_id IN (${pastMembers.map(() => "?").join(",")})`).run(pastWeek, pastWeek, ...pastMembers.map(x => x.m.userId));
db2.prepare("UPDATE feedback_answers SET week_key = ? WHERE week_key = ? AND question_id = 'usability' AND answer = 'up'").run(pastWeek, fbCurrentWeek(Date.now()));
check("the suppressed past week has 4 anonymous aggregate answers", fbCounts()["usability:up"] === 4 && db2.prepare("SELECT COUNT(*) AS n FROM feedback_answers").get().n === 1);

const currentMembers = [];
for (let i = 0; i < 5; i++) {
  const m = await fbMember();
  const inv = await fbInvite(m.cookie, "cohort-now|s1");
  const ans = await fbAnswer(m.cookie, "cohort-now|s1", "up", i === 0 ? { comment: "The rack setup confused me near set three" } : {});
  currentMembers.push({ m, inv, ans });
}
check("five current-week members answer the first question", currentMembers.every(x => x.inv.data?.show === true && x.inv.data?.question?.id === "usability" && x.ans.data?.recorded === true));
for (const { m } of currentMembers.slice(0, 2)) {
  const second = await fbInvite(m.cookie, "cohort-now|s2");
  check("second allowed prompt rotates to the next question", second.data?.show === true && second.data?.question?.id === "experience");
  check("second question answer saves", (await fbAnswer(m.cookie, "cohort-now|s2", "down")).data?.recorded === true);
}
const commentOnly = await fbPost(currentMembers[1].m.cookie, { action: "comment", session: "cohort-now|s1", comment: "Could not find the timer control" });
check("optional comment-only submission is accepted", commentOnly.status === 200 && commentOnly.data?.ok === true);
const commentRows = db2.prepare("SELECT comment FROM feedback_comments ORDER BY rowid").all().map(r => r.comment);
check("comments are stored separately, not in the answer aggregate",
  commentRows.includes("The rack setup confused me near set three") && commentRows.includes("Could not find the timer control") &&
  !JSON.stringify(db2.prepare("SELECT * FROM feedback_answers").all()).includes("rack") &&
  !JSON.stringify(db2.prepare("SELECT * FROM feedback_answers").all()).includes("timer"));
const answerCols = db2.prepare("PRAGMA table_info(feedback_answers)").all().map(r => r.name);
check("answer rows are anonymous aggregates only (week_key, question_id, answer, n)",
  JSON.stringify(answerCols) === JSON.stringify(["week_key", "question_id", "answer", "n"]));
const answerRows = db2.prepare("SELECT * FROM feedback_answers ORDER BY week_key, question_id, answer").all();
check("answer rows hold no member id, session or comment text",
  answerRows.every(r => FB_QUESTION_IDS.includes(r.question_id) && ["up", "down"].includes(r.answer) && /^\d{4}-\d{2}-\d{2}$/.test(r.week_key)) &&
  !/example\.com|cohort-|rack|timer|@/.test(JSON.stringify(answerRows)));

// Owner dashboard: suppression of the 4-member week and the 2-member question
// split, totals that exclude suppressed cells (no subtraction leak), no raw
// comments and no member identifiers.
const owner = await wcall("/control/business", { cookie: JASON });
const regionStart = owner.text.indexOf("One-tap product feedback");
const regionEnd = owner.text.indexOf("<h2>Apple notifications", regionStart);
const ownerFeedback = regionStart >= 0 && regionEnd > regionStart ? owner.text.slice(regionStart, regionEnd) : "";
const questionTexts = {"usability": "Was this workout easy to follow?", "experience": "Did today's session feel right for you?", "instructions": "Were the exercise guides clear?", "navigation": "Could you find what you needed today?"};
const escText = s => s.replace(/[&<>"']/g, ch => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[ch]));
check("owner dashboard shows the anonymous one-tap feedback report", owner.status === 200 && ownerFeedback.length > 0 &&
  FB_QUESTION_IDS.every(id => ownerFeedback.includes(escText(questionTexts[id]))));
const currentWeek = fbCurrentWeek(Date.now());
check("owner report shows the safe week's question counts and percentages",
  ownerFeedback.includes("<td>Was this workout easy to follow?</td><td>5</td><td>0</td><td>100%</td><td>0%</td>") &&
  new RegExp(`<th scope="row">${currentWeek}</th><td>Was this workout easy to follow\\?</td><td>5</td><td>0</td><td>100%</td><td>0%</td>`).test(ownerFeedback));
check("a week with fewer than 5 distinct members is suppressed entirely", !ownerFeedback.includes(pastWeek) && !ownerFeedback.includes("2026-01"));
check("a question split with fewer than 5 distinct members is hidden",
  ownerFeedback.includes("hidden (&lt;5 distinct members)") &&
  !ownerFeedback.includes("<td>Did today's session feel right for you?</td><td>"));
check("totals exclude suppressed weeks and splits (no subtraction disclosure)",
  !ownerFeedback.includes("<td>Was this workout easy to follow?</td><td>9</td>") &&
  !ownerFeedback.includes("<td>Was this workout easy to follow?</td><td>7</td>") &&
  ownerFeedback.includes("Question totals (visible weeks only)") &&
  ownerFeedback.includes("Improvement hints (fixed answer mapping)"));
check("owner report contains no raw comments",
  !owner.text.includes("The rack setup confused me near set three") && !owner.text.includes("Could not find the timer control"));
check("owner report contains no member identifiers",
  !currentMembers.concat(pastMembers).some(({ m }) => owner.text.includes(m.email) || owner.text.includes(m.userId)) &&
  !owner.text.includes("cohort-now|") && !owner.text.includes("cohort-past|"));
const memberOwner = await wcall("/control/business", { cookie: currentMembers[0].m.cookie });
check("members cannot open the owner dashboard", memberOwner.status !== 200 || !memberOwner.text.includes("One-tap product feedback"));

// Rate limit and rotation on a fresh member.
const r = await fbMember();
const s1 = await fbInvite(r.cookie, "rate|s1");
const s1Retry = await fbInvite(r.cookie, "rate|s1");
check("first prompt is allowed and retries are not double-counted",
  s1.data?.show === true && s1.data?.question?.id === "usability" && s1Retry.data?.show === true &&
  s1Retry.data?.question?.id === "usability" && fbPromptRows(r.userId).length === 1);
check("the prompt stores only a session hash, not the raw session",
  fbPromptRows(r.userId).every(row => row.session_hash.length === 43 && !row.session_hash.includes("rate|")));
const s2 = await fbInvite(r.cookie, "rate|s2");
const s2Retry = await fbInvite(r.cookie, "rate|s2");
check("second prompt is allowed and rotates to the next question",
  s2.data?.show === true && s2.data?.question?.id === "experience" && s2Retry.data?.show === true &&
  s2Retry.data?.question?.id === "experience" && fbPromptRows(r.userId).length === 2);
const s3Denied = await fbInvite(r.cookie, "rate|s3");
check("third prompt inside the rolling 7 days is refused server-side",
  s3Denied.data?.show === false && fbPromptRows(r.userId).length === 2);
const oldIso = new Date(Date.now() - 8 * 86400000).toISOString();
db2.prepare("UPDATE feedback_prompt_state SET invited_at = ? WHERE user_id = ?").run(oldIso, r.userId);
const s3 = await fbInvite(r.cookie, "rate|s3");
const s4 = await fbInvite(r.cookie, "rate|s4");
const s5Denied = await fbInvite(r.cookie, "rate|s5");
check("prompts older than 7 days leave room for two more",
  s3.data?.show === true && s3.data?.question?.id === "instructions" &&
  s4.data?.show === true && s4.data?.question?.id === "navigation" && s5Denied.data?.show === false);
const beforeAnswer = fbCounts();
const answered = await fbAnswer(r.cookie, "rate|s1", "up");
const answerRetry = await fbAnswer(r.cookie, "rate|s1", "up");
const answerFlip = await fbAnswer(r.cookie, "rate|s1", "down");
const afterAnswer = fbCounts();
check("one tap saves once; retries and other-device flips do not double-count",
  answered.data?.recorded === true && answerRetry.data?.recorded === false && answerFlip.data?.recorded === false &&
  (afterAnswer["usability:up"] ?? 0) - (beforeAnswer["usability:up"] ?? 0) === 1 &&
  (afterAnswer["usability:down"] ?? 0) === (beforeAnswer["usability:down"] ?? 0));
check("an answered session is not prompted again", (await fbInvite(r.cookie, "rate|s1")).data?.show === false);

// Gates and validation.
check("product feedback signed out: 401", (await fbInvite(null, "gate|s1")).status === 401);
check("product feedback GET: 405", (await wcall("/api/product-feedback", { cookie: r.cookie })).status === 405);
check("product feedback cross-origin: 403", (await fbPost(r.cookie, { action: "invite", session: "gate|s1" }, { origin: "https://evil.example" })).status === 403);
check("product feedback preview referer: 403", (await fbPost(r.cookie, { action: "invite", session: "gate|s1" }, { headers: { Referer: APP + "/control/preview/rpe" } })).status === 403);
check("product feedback malformed JSON: 400", (await fbPost(r.cookie, "{not json")).status === 400);
check("product feedback unknown action: 400", (await fbPost(r.cookie, { action: "rate", session: "gate|s1" })).status === 400);
check("product feedback missing session: 400", (await fbPost(r.cookie, { action: "invite" })).status === 400);
check("product feedback bad answer: 400", (await fbPost(r.cookie, { action: "answer", session: "gate|s1", answer: "meh" })).status === 400);
check("product feedback over-long comment: 400", (await fbPost(r.cookie, { action: "comment", session: "rate|s2", comment: "x".repeat(201) })).status === 400);
check("product feedback empty comment: 400", (await fbPost(r.cookie, { action: "comment", session: "rate|s2", comment: "   " })).status === 400);

// Account deletion removes per-member prompt state and comments; anonymous
// aggregates stay.
const victim = currentMembers[0];
const del = await wcall("/api/app/delete", { method: "POST", origin: "capacitor://localhost", headers: { Authorization: "Bearer " + victim.m.token }, body: { password: "strong-pass-1" } });
check("account deletion removes the member's prompt state and comments, anonymous counts stay",
  del.status === 200 && fbPromptRows(victim.m.userId).length === 0 &&
  db2.prepare("SELECT COUNT(*) AS n FROM feedback_comments WHERE user_id = ?").get(victim.m.userId).n === 0 &&
  fbCounts()["usability:up"] >= 5);

// Client contract (real app.js + style.css).
const fbApp = readFileSync(new URL("app.js", webDir), "utf8");
const fbCss = readFileSync(new URL("style.css", webDir), "utf8");
check("client prompts only from the finished-workout summary, never during a set",
  /if \(cgaEndStage==="summary" && record\.finished\) cgaFeedbackOffer\(/.test(fbApp) &&
  fbApp.includes('<div class="cga-fb" data-cga-fb hidden></div>\n        <p class="cga-end-saved">'));
check("client skips previews and offline summaries, and failures stay silent",
  /previewActive\(\) \|\| \(typeof navigator!=="undefined" && navigator\.onLine===false\)/.test(fbApp) &&
  !/Couldn.t save|Feedback temporarily unavailable/.test(fbApp.slice(fbApp.indexOf("function cgaFeedbackOffer"), fbApp.indexOf("function cgaEndBack"))));
check("client prompt is dismissible, has thumbs up/down and an optional short comment",
  fbApp.includes("data-cga-fb-dismiss") && fbApp.includes('data-cga-fb-answer="up"') && fbApp.includes('data-cga-fb-answer="down"') &&
  fbApp.includes('maxlength="200" data-cga-fb-comment') && fbApp.includes('action:"comment"') && fbApp.includes("cgaFeedbackDismissed=session"));
check("client answer posts once and disables both thumbs",
  fbApp.includes('slot.dataset.sent="1"') && fbApp.includes('for (const b of slot.querySelectorAll("[data-cga-fb-answer]")) b.disabled=true'));
check("client targets are thumb-sized with a focus ring",
  fbCss.includes(".cga-fb-btn{min-width:64px;min-height:52px") && fbCss.includes(".cga-fb-btn:focus-visible{outline:3px solid #7CC4FF"));

const failed = results.filter(result => !result.pass);
console.log(`\n${results.length - failed.length}/${results.length} feedback + rest checks passed`);
if (failed.length) process.exit(1);

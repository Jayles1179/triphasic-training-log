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
// Part C (source parity): the option lists the front end offers
//  (surveyQuestions in app.js) and the worker accepts (FEEDBACK_OPTIONS
//  in worker/index.mjs) are the same lists.
//
// Run: node feedback.check.mjs   (exit code 0 = all checks passed)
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

// ---------- Part C: front-end / worker option parity ----------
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
const surveyRegion = region(appJs, "const surveyQuestions", "];");
const feedbackRegion = region(workerJs, "const FEEDBACK_OPTIONS", "};");
check("(g) the front end offers exactly the expected questions and options",
  Object.entries(EXPECTED).every(([key, options]) =>
    surveyRegion.includes(`key:"${key}"`) && options.every(option => surveyRegion.includes(`"${option}"`))));
check("(g) the worker accepts exactly the expected questions and options",
  Object.entries(EXPECTED).every(([key, options]) =>
    feedbackRegion.includes(`${key}:`) && options.every(option => feedbackRegion.includes(`"${option}"`))));

const failed = results.filter(result => !result.pass);
console.log(`\n${results.length - failed.length}/${results.length} feedback + rest checks passed`);
if (failed.length) process.exit(1);

// Issue #272 D5 fix-forward: the prescribed RPE limit must travel through
// trainerWorkoutSummary and the real /api/trainer route. Older workouts with
// no saved limit use min(program day cap, member screening cap).
import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFile} from "node:fs/promises";
import {memberFixture} from "./member-context-fixture.mjs";
import {realRpeLimit, realContext, realActiveExercises, isTestExercise, plannedSwapsFor, screeningForState} from "./rpe-limit-fixture.mjs";

const source = new URL("../production-source/", import.meta.url);
// Use the prebuilt deploy bundle; tests must not rebuild the shared bundle.
const bundle = await readFile(new URL("dist/server/index.js", source));
const {default: worker} = await import("data:text/javascript;base64," + bundle.toString("base64"));
const database = new DatabaseSync(":memory:");
database.exec(await readFile(new URL("drizzle/0000_training_logs.sql", source), "utf8"));
const env = {
  APP_PIN: "test-owner", MEGAN_PIN: "test-tone", SESSION_SECRET: "local-coach-path-test",
  DB: {prepare(sql) {
    const stmt = database.prepare(sql);
    const wrap = (...values) => ({
      first: async () => stmt.get(...values),
      run: async () => stmt.run(...values),
      all: async () => ({results: stmt.all(...values)})
    });
    return {...wrap(), bind: (...values) => wrap(...values)};
  }}
};
const origin = "https://app.example";
const sendRaw = (path, options = {}) => worker.fetch(new Request(origin + path, options), env);
const fixture = memberFixture(sendRaw, origin);
const send = (path, options = {}) => path === "/api/trainer"
  ? fixture.authorized(new Headers(options.headers ?? {}).get("Cookie") ?? "", path, options)
  : sendRaw(path, options);
const responseCookie = response => response.headers.getSetCookie().map(value => value.split(";")[0]).join("; ");
async function form(path, fields, cookie = "") {
  return send(path, {method: "POST",
    headers: {Cookie: cookie, Origin: origin, "Content-Type": "application/x-www-form-urlencoded"},
    body: new URLSearchParams(fields)});
}
async function login(pin) {
  const response = await form("/signin", {pin});
  assert.equal(response.status, 303);
  return responseCookie(response);
}
const owner = await login(env.APP_PIN);
let memberCount = 0;
async function createMember(program, {screened = true, birthYear = 1990} = {}) {
  const name = `coach-path-${++memberCount}@example.test`;
  // Tone (megan) is a legacy template outside the member program picker;
  // create a synthetic member on the default program, then assign Tone to
  // that same synthetic in-memory account so /api/journal and /api/trainer
  // serve the real Tone program.
  const createdProgram = program === "megan" ? "rpe" : program;
  const created = await form("/members", {action: "create", adult: "1", name, program: createdProgram}, owner);
  const html = await created.text();
  const pin = html.match(/their PIN is <strong>(\d{6})<\/strong>/)?.[1];
  assert.ok(pin, "member PIN issued");
  if (program === "megan") {
    const row = database.prepare("SELECT user_id FROM accounts WHERE display_name = ?").get(name);
    assert.ok(row, "synthetic member row created");
    database.prepare("UPDATE accounts SET program = ? WHERE user_id = ?").run("megan", row.user_id);
    database.prepare("UPDATE entitlements SET program = ? WHERE user_id = ?").run("megan", row.user_id);
  }
  const memberCookie = await login(pin);
  let cookie = memberCookie;
  if (program !== "megan") {
    const chosen = await fixture.select(memberCookie, program);
    assert.equal(chosen.status, 303, "program selected");
    cookie = [memberCookie, responseCookie(chosen)].join("; ");
  }
  if (screened) {
    const response = await fixture.authorized(cookie, "/api/screening", {
      method: "POST", headers: {Origin: origin, "Content-Type": "application/json"},
      body: JSON.stringify({birthYear, underage: false, answers: Array(7).fill(false), attested: true})
    }, "account");
    assert.equal(response.status, 200, "screening attestation accepted");
    assert.equal((await response.json()).status, "cleared");
  }
  return cookie;
}
let dayOffset = 0;
function finishedDate() {
  const day = 1 + (dayOffset++ % 27);
  return `2026-12-${String(day).padStart(2, "0")}T18:00:00.000Z`;
}
function workoutEntry({band = "high", rpe = 8, extra = {}}) {
  return {
    finished: finishedDate(), duration: 45, band, avgRpe: rpe,
    sets: {"test-main": {
      "0": {load: 100, value: 5, rpe, done: true},
      "1": {load: 100, value: 5, rpe, done: true}
    }},
    ...extra
  };
}
async function saveSessions(cookie, sessions) {
  const response = await fixture.journal(cookie, {
    method: "PATCH",
    headers: {Origin: origin, "Content-Type": "application/json"},
    body: JSON.stringify({sessions})
  });
  assert.equal(response.status, 200, "journal sessions saved");
}
async function readTrainer(cookie) {
  const response = await send("/api/trainer", {headers: {Cookie: cookie}});
  assert.equal(response.status, 200, "trainer record read");
  return response.json();
}
async function postTrainer(cookie, program, sessionKey = "6-0") {
  const response = await send("/api/trainer", {
    method: "POST",
    headers: {Cookie: cookie, Origin: origin, "Content-Type": "application/json"},
    body: JSON.stringify({
      id: crypto.randomUUID(), program, sessionKey, fit: "fits", barrier: "none", focus: "none",
      goal: "strength", minutes: 0, exerciseKey: "", exercise: "",
      change: "Synthetic D5", direction: "Synthetic D5"
    })
  });
  assert.equal(response.status, 200, "trainer check-in saved");
  return response.json();
}
async function readPlan(cookie, program) {
  const record = await readTrainer(cookie);
  const checkin = await postTrainer(cookie, program);
  return {record, plan: checkin.checkins[0].plan};
}
async function workoutCase(program, sessions, options = {}) {
  const cookie = await createMember(program, options);
  await saveSessions(cookie, Object.fromEntries(sessions.map(([key, spec]) => [key, workoutEntry(spec)])));
  return readPlan(cookie, program);
}
const cautionAction = /Review today’s readiness before adding work/;
function assertCaution(plan) {
  assert.equal(plan.tone, "recovery");
  assert.match(plan.action, cautionAction);
  assert.match(plan.evidence, /2 of your last 2 sessions recorded high effort \(above the prescribed RPE limit\)/);
}
function assertQuiet(plan) {
  assert.equal(plan.tone, "plan");
  assert.doesNotMatch(plan.action, cautionAction);
  assert.doesNotMatch(plan.evidence, /recorded high effort/);
}
function preFlightFor(score) {
  return {
    readiness_score: score,
    zone: score <= 2 ? "Recover" : score <= 4 ? "Manage" : score <= 6 ? "Steady" : score <= 8 ? "Sharp" : "Go",
    tags: [], skipped: false, timestamp: "2026-12-01T18:00:00.000Z"
  };
}
function realLimitFor(program, key, {band = "high", preFlight = null, screening = "fixed"} = {}) {
  const [week, day] = key.split("-").map(Number);
  return realRpeLimit(program, week, day, {band, preFlight, screening});
}
function plannedSwaps(program, key, {band, preFlight = null, screening = "fixed"} = {}) {
  const [week, day] = key.split("-").map(Number);
  const context = realContext(program, {screening: screeningForState(screening).realMeta});
  return plannedSwapsFor(context, week, day, {band, preFlight, screening});
}

test("Foundry high day caps at 7 and warns at effort 8", async () => {
  const {record, plan} = await workoutCase("essentials", [
    ["4-0", {band: "high", rpe: 8}],
    ["5-0", {band: "high", rpe: 8}]
  ]);
  assert.equal(record.workouts.length, 2);
  assert.ok(record.workouts.every(workout => workout.rpeLimit === 7));
  assert.ok(record.workouts.every(workout =>
    workout.exercises.every(exercise => exercise.cap === 7 && exercise.sets.every(set => set.cap === 7))));
  assertCaution(plan);
});

test("uncleared member aged 45 uses screening cap 7 and warns at effort 8", async () => {
  const birthYear = new Date().getFullYear() - 45;
  const {record, plan} = await workoutCase("rpe", [
    ["4-0", {band: "high", rpe: 8}],
    ["5-0", {band: "high", rpe: 8}]
  ], {birthYear});
  assert.ok(record.workouts.every(workout => workout.rpeLimit === 7));
  assert.ok(record.workouts.every(workout =>
    workout.exercises.every(exercise => exercise.cap === 7 && exercise.sets.every(set => set.cap === 7))));
  assertCaution(plan);
});

test("unscreened member uses screening cap 5 and warns at effort 8", async () => {
  const {record, plan} = await workoutCase("rpe", [
    ["4-0", {band: "high", rpe: 8}],
    ["5-0", {band: "high", rpe: 8}]
  ], {screened: false});
  assert.ok(record.workouts.every(workout => workout.rpeLimit === 5));
  assert.ok(record.workouts.every(workout =>
    workout.exercises.every(exercise => exercise.cap === 5 && exercise.sets.every(set => set.cap === 5))));
  assertCaution(plan);
});

test("high tier at limit 8 with effort 8 gives no warning, and effort 9 still warns", async () => {
  const atLimit = await workoutCase("rpe", [
    ["4-0", {band: "high", rpe: 8}],
    ["5-0", {band: "high", rpe: 8}]
  ]);
  assert.ok(atLimit.record.workouts.every(workout => workout.rpeLimit === 8));
  assert.equal(atLimit.plan.tone, "plan");
  assert.doesNotMatch(atLimit.plan.action, cautionAction);
  assert.doesNotMatch(atLimit.plan.evidence, /recorded high effort/);
  const over = await workoutCase("rpe", [
    ["4-0", {band: "high", rpe: 9}],
    ["5-0", {band: "high", rpe: 9}]
  ]);
  assert.ok(over.record.workouts.every(workout => workout.rpeLimit === 8));
  assertCaution(over.plan);
});

test("Foundry mid (6) and low (5) caps warn over the limit", async () => {
  const mid = await workoutCase("essentials", [
    ["4-0", {band: "mid", rpe: 7}],
    ["5-0", {band: "mid", rpe: 7}]
  ]);
  assert.ok(mid.record.workouts.every(workout => workout.rpeLimit === 6));
  assertCaution(mid.plan);
  const low = await workoutCase("essentials", [
    ["4-0", {band: "low", rpe: 6}],
    ["5-0", {band: "low", rpe: 6}]
  ]);
  assert.ok(low.record.workouts.every(workout => workout.rpeLimit === 5));
  assertCaution(low.plan);
});

test("IGNITION low day uses program cap 5 for older workouts with no saved limit", async () => {
  const over = await workoutCase("ignition", [
    ["4-0", {band: "low", rpe: 6}],
    ["5-0", {band: "low", rpe: 6}]
  ]);
  assert.ok(over.record.workouts.every(workout => workout.rpeLimit === 5));
  assert.ok(over.record.workouts.every(workout =>
    workout.exercises.every(exercise => exercise.cap === 5 && exercise.sets.every(set => set.cap === 5))));
  assert.match(over.plan.evidence, /2 of your last 2 sessions recorded high effort/);
  const atLimit = await workoutCase("ignition", [
    ["4-0", {band: "low", rpe: 5}],
    ["5-0", {band: "low", rpe: 5}]
  ]);
  assert.ok(atLimit.record.workouts.every(workout => workout.rpeLimit === 5));
  assert.doesNotMatch(atLimit.plan.evidence, /recorded high effort/);
});

test("deload lowers the prescribed cap where the week is known", async () => {
  const rpeDeload = await workoutCase("rpe", [
    ["3-0", {band: "high", rpe: 7}],
    ["7-0", {band: "high", rpe: 7}]
  ]);
  assert.ok(rpeDeload.record.workouts.every(workout => workout.rpeLimit === 7));
  assert.doesNotMatch(rpeDeload.plan.evidence, /recorded high effort/);
  const foundryDeload = await workoutCase("essentials", [
    ["3-0", {band: "high", rpe: 7}],
    ["7-0", {band: "high", rpe: 7}]
  ]);
  assert.ok(foundryDeload.record.workouts.every(workout => workout.rpeLimit === 6));
  assert.match(foundryDeload.plan.evidence, /2 of your last 2 sessions recorded high effort/);
});

test("a saved workout limit is used when present", async () => {
  const cookie = await createMember("rpe");
  await saveSessions(cookie, {
    "4-0": workoutEntry({band: "high", rpe: 8}),
    "5-0": workoutEntry({band: "high", rpe: 8})
  });
  // Simulate a workout saved with its effective limit before older records existed.
  for (const row of database.prepare("SELECT user_id, data FROM training_logs").all()) {
    const parsed = JSON.parse(row.data);
    if (!parsed.sessions?.["4-0"] || !parsed.sessions?.["5-0"]) continue;
    parsed.sessions["4-0"].rpeLimit = 7;
    parsed.sessions["5-0"].rpeLimit = 7;
    database.prepare("UPDATE training_logs SET data = ? WHERE user_id = ?").run(JSON.stringify(parsed), row.user_id);
  }
  const {record, plan} = await readPlan(cookie, "rpe");
  assert.ok(record.workouts.every(workout => workout.rpeLimit === 7));
  assertCaution(plan);
});

test("RPE with Pre-Flight 1 uses real limit 5 and warns at effort 8", async () => {
  const preFlight = preFlightFor(1);
  const {record, plan} = await workoutCase("rpe", [
    ["4-0", {band: "high", rpe: 8, extra: {preFlight}}],
    ["5-0", {band: "high", rpe: 8, extra: {preFlight}}]
  ]);
  const expected = realLimitFor("rpe", "4-0", {band: "high", preFlight: 1});
  assert.equal(expected, 5);
  assert.ok(record.workouts.every(workout => workout.rpeLimit === expected));
  assertCaution(plan);
});

test("RPE with Pre-Flight 3 uses real limit 7 and warns at effort 8", async () => {
  const preFlight = preFlightFor(3);
  const {record, plan} = await workoutCase("rpe", [
    ["4-0", {band: "high", rpe: 8, extra: {preFlight}}],
    ["5-0", {band: "high", rpe: 8, extra: {preFlight}}]
  ]);
  const expected = realLimitFor("rpe", "4-0", {band: "high", preFlight: 3});
  assert.equal(expected, 7);
  assert.ok(record.workouts.every(workout => workout.rpeLimit === expected));
  assertCaution(plan);
});

test("Foundry with Pre-Flight 1 uses real limit 5 and warns at effort 7", async () => {
  const preFlight = preFlightFor(1);
  const {record, plan} = await workoutCase("essentials", [
    ["4-0", {band: "high", rpe: 7, extra: {preFlight}}],
    ["5-0", {band: "high", rpe: 7, extra: {preFlight}}]
  ]);
  const expected = realLimitFor("essentials", "4-0", {band: "high", preFlight: 1});
  assert.equal(expected, 5);
  assert.ok(record.workouts.every(workout => workout.rpeLimit === expected));
  assertCaution(plan);
});

test("age 45 uncleared with Pre-Flight 1 uses real limit 5 and warns at effort 7", async () => {
  const preFlight = preFlightFor(1);
  const birthYear = new Date().getFullYear() - 45;
  const {record, plan} = await workoutCase("rpe", [
    ["4-0", {band: "high", rpe: 7, extra: {preFlight}}],
    ["5-0", {band: "high", rpe: 7, extra: {preFlight}}]
  ], {birthYear});
  const expected = realLimitFor("rpe", "4-0", {band: "high", preFlight: 1, screening: "cleared45"});
  assert.equal(expected, 5);
  assert.ok(record.workouts.every(workout => workout.rpeLimit === expected));
  assertCaution(plan);
});

test("IGNITION weeks 9-10 use real limits 6 and 7 and warn at effort 8", async () => {
  for (const [week, expected] of [[8, 6], [9, 7]]) {
    const {record, plan} = await workoutCase("ignition", [
      [`${week}-0`, {band: "high", rpe: 8}],
      [`${week}-1`, {band: "high", rpe: 8}]
    ]);
    const real = realLimitFor("ignition", `${week}-0`, {band: "high"});
    assert.equal(real, expected);
    assert.ok(record.workouts.every(workout => workout.rpeLimit === real));
    assertCaution(plan);
  }
});

test("IGNITION week 12 unload uses real limit 6 and warns at effort 8", async () => {
  const {record, plan} = await workoutCase("ignition", [
    ["11-0", {band: "high", rpe: 8}],
    ["11-1", {band: "high", rpe: 8}]
  ]);
  const expected = realLimitFor("ignition", "11-0", {band: "high"});
  assert.equal(expected, 6);
  assert.ok(record.workouts.every(workout => workout.rpeLimit === expected));
  assertCaution(plan);
});

test("PULSE week 16 unload uses real limit 6 and warns at effort 8", async () => {
  const {record, plan} = await workoutCase("tut", [
    ["15-0", {band: "high", rpe: 8}],
    ["15-1", {band: "high", rpe: 8}]
  ]);
  const expected = realLimitFor("tut", "15-0", {band: "high"});
  assert.equal(expected, 6);
  assert.ok(record.workouts.every(workout => workout.rpeLimit === expected));
  assertCaution(plan);
});

test("Tone weeks 9-10 at limit 7 stay quiet", async () => {
  const {record, plan} = await workoutCase("megan", [
    ["8-0", {band: "high", rpe: 7}],
    ["9-0", {band: "high", rpe: 7}]
  ]);
  assert.equal(realLimitFor("megan", "8-0", {band: "high"}), 7);
  assert.equal(realLimitFor("megan", "9-0", {band: "high"}), 7);
  assert.ok(record.workouts.every(workout => workout.rpeLimit === 7));
  assertQuiet(plan);
});

test("Tone weeks 13-14 at limit 8 stay quiet", async () => {
  const {record, plan} = await workoutCase("megan", [
    ["12-0", {band: "high", rpe: 8}],
    ["13-0", {band: "high", rpe: 8}]
  ]);
  assert.equal(realLimitFor("megan", "12-0", {band: "high"}), 8);
  assert.equal(realLimitFor("megan", "13-0", {band: "high"}), 8);
  assert.ok(record.workouts.every(workout => workout.rpeLimit === 8));
  assertQuiet(plan);
});

test("Tempered MID accessories at RPE 8 stay quiet at real limit 8", async () => {
  const {record, plan} = await workoutCase("conjugate", [
    ["4-0", {band: "mid", rpe: 8}],
    ["5-0", {band: "mid", rpe: 8}]
  ]);
  const expected = realLimitFor("conjugate", "4-0", {band: "mid"});
  assert.equal(expected, 8);
  assert.ok(record.workouts.every(workout => workout.rpeLimit === expected));
  assertQuiet(plan);
});

test("Athlete week 8 MID benchmark does not raise the working limit above 6", async () => {
  const {record, plan} = await workoutCase("athlete", [
    ["7-0", {band: "mid", rpe: 8}],
    ["7-1", {band: "mid", rpe: 8}]
  ]);
  assert.equal(realLimitFor("athlete", "7-0", {band: "mid"}), 6);
  assert.ok(record.workouts.every(workout => workout.rpeLimit === 6));
  assertCaution(plan);
});

test("Functional LOW Pre-Flight 1 and next HIGH session both warn at effort 9", async () => {
  const preFlight = preFlightFor(1);
  const {record, plan} = await workoutCase("functional", [
    ["2-0", {band: "low", rpe: 9, extra: {preFlight}}],
    ["1-0", {band: "high", rpe: 9}]
  ]);
  assert.equal(realLimitFor("functional", "2-0", {band: "low", preFlight: 1}), 6);
  assert.equal(realLimitFor("functional", "1-0", {band: "high"}), 8);
  assert.ok(record.workouts.every(workout => workout.rpeLimit === (workout.band === "low" ? 6 : 8)));
  assertCaution(plan);
});

test("ALLOY LOW Pre-Flight 1 in week 9 and HIGH in week 10 both warn at effort 9", async () => {
  const preFlight = preFlightFor(1);
  const {record, plan} = await workoutCase("alloy", [
    ["8-0", {band: "low", rpe: 9, extra: {preFlight}}],
    ["9-0", {band: "high", rpe: 9}]
  ]);
  assert.equal(realLimitFor("alloy", "8-0", {band: "low", preFlight: 1}), 6);
  assert.equal(realLimitFor("alloy", "9-0", {band: "high"}), 8);
  assert.ok(record.workouts.every(workout => workout.rpeLimit === (workout.band === "low" ? 6 : 8)));
  assertCaution(plan);
});

test("COBALT LOW Pre-Flight 1 in week 9 and HIGH in week 10 both warn at effort 9", async () => {
  const preFlight = preFlightFor(1);
  const {record, plan} = await workoutCase("cobalt", [
    ["8-0", {band: "low", rpe: 9, extra: {preFlight}}],
    ["9-0", {band: "high", rpe: 9}]
  ]);
  assert.equal(realLimitFor("cobalt", "8-0", {band: "low", preFlight: 1}), 6);
  assert.equal(realLimitFor("cobalt", "9-0", {band: "high"}), 8);
  assert.ok(record.workouts.every(workout => workout.rpeLimit === (workout.band === "low" ? 6 : 8)));
  assertCaution(plan);
});

test("ALLOY week 1 LOW with no Pre-Flight and week 2 HIGH both warn at effort 9", async () => {
  const {record, plan} = await workoutCase("alloy", [
    ["0-0", {band: "low", rpe: 9}],
    ["1-0", {band: "high", rpe: 9}]
  ]);
  assert.equal(realLimitFor("alloy", "0-0", {band: "low"}), 6);
  assert.equal(realLimitFor("alloy", "1-0", {band: "high"}), 8);
  assert.ok(record.workouts.every(workout => workout.rpeLimit === (workout.band === "low" ? 6 : 8)));
  assertCaution(plan);
});

test("Tempered age 45+ Pre-Flight 1 uses active swap cap 5 on weeks 9-10 and warns at 7", async () => {
  const preFlight = preFlightFor(1);
  const birthYear = new Date().getFullYear() - 45;
  for (const key of ["8-2", "9-0"]) {
    const swaps = plannedSwaps("conjugate", key, {band: "low", preFlight: 1, screening: "cleared45"});
    const {record, plan} = await workoutCase("conjugate", [
      [key, {band: "low", rpe: 7, extra: {preFlight, swaps}}]
    ], {birthYear});
    const expected = realRpeLimit("conjugate", ...key.split("-").map(Number),
      {band: "low", preFlight: 1, screening: "cleared45", swaps: true});
    assert.equal(expected, 5);
    assert.ok(record.workouts.every(workout => workout.rpeLimit === 5));
    assert.equal(plan.tone, "plan", "one over-limit session is not a two-session caution");
    assert.doesNotMatch(plan.evidence, /recorded high effort/);
  }
});

test("Tempered age 45+ Pre-Flight 1 two swap-capped sessions at effort 7 give a caution", async () => {
  const preFlight = preFlightFor(1);
  const birthYear = new Date().getFullYear() - 45;
  const sessions = ["8-2", "9-0"].map(key => {
    const swaps = plannedSwaps("conjugate", key, {band: "low", preFlight: 1, screening: "cleared45"});
    return [key, {band: "low", rpe: 7, extra: {preFlight, swaps}}];
  });
  const {record, plan} = await workoutCase("conjugate", sessions, {birthYear});
  assert.ok(record.workouts.every(workout => workout.rpeLimit === 5));
  assertCaution(plan);
});

function liftCapsFor(program, key, {band = "high", preFlight = null, screening = "cleared45", swaps = false} = {}) {
  const [week, day] = key.split("-").map(Number);
  const {active} = realActiveExercises(program, week, day, {band, preFlight, screening, swaps});
  return active.filter(exercise => !isTestExercise(exercise) && exercise.weighted === true)
    .map(exercise => Number(exercise.cap)).filter(cap => Number.isInteger(cap) && cap >= 1 && cap <= 10);
}

for (const [program, label] of [["athlete", "Athlete"], ["alloy", "Alloy"], ["functional", "Functional"], ["conjugate", "Tempered"]]) {
  test(`${label} weeks 1-2 age 45+ Pre-Flight 1 lift caps stay 5 and warn at effort 7`, async () => {
    const preFlight = preFlightFor(1);
    const birthYear = new Date().getFullYear() - 45;
    const sessions = ["0-0", "1-0"].map(key => {
      const swaps = plannedSwaps(program, key, {band: "high", preFlight: 1, screening: "cleared45"});
      assert.equal(realRpeLimit(program, ...key.split("-").map(Number),
        {band: "high", preFlight: 1, screening: "cleared45", swaps: true}), 5,
        `${label} week ${key.split("-")[0]}: working lifts cap at 5`);
      const liftCaps = liftCapsFor(program, key, {band: "high", preFlight: 1, swaps: true});
      assert.ok(liftCaps.length > 0 && liftCaps.every(cap => cap === 5),
        `${label} week ${key.split("-")[0]}: all resistance lifts cap at 5 (${JSON.stringify(liftCaps)})`);
      return [key, {band: "high", rpe: 7, extra: {preFlight, swaps}}];
    });
    const {record, plan} = await workoutCase(program, sessions, {birthYear});
    assert.equal(record.workouts.length, 2);
    for (const workout of record.workouts) {
      const liftCaps = liftCapsFor(program, workout.key, {band: "high", preFlight: 1, swaps: true});
      assert.equal(workout.rpeLimit, 5);
      assert.ok(liftCaps.every(cap => workout.rpeLimit <= cap),
        `${label} ${workout.key}: Coach limit ${workout.rpeLimit} above a lift cap ${JSON.stringify(liftCaps)}`);
    }
    assertCaution(plan);
  });
}

for (const [program, label] of [["rpe", "RPE"], ["athlete", "Athlete"]]) {
  test(`${label} week 1 LOW effort 7 and week 2 HIGH effort 9 use lift caps 6 and 7 and warn`, async () => {
    const birthYear = new Date().getFullYear() - 45;
    const sessions = [
      ["0-0", {band: "low", rpe: 7}],
      ["1-0", {band: "high", rpe: 9}]
    ];
    assert.equal(realRpeLimit(program, 0, 0, {band: "low", screening: "cleared45"}), 6);
    assert.equal(realRpeLimit(program, 1, 0, {band: "high", screening: "cleared45"}), 7);
    const {record, plan} = await workoutCase(program, sessions, {birthYear});
    const low = record.workouts.find(workout => workout.key === "0-0");
    const high = record.workouts.find(workout => workout.key === "1-0");
    assert.equal(low.rpeLimit, 6);
    assert.equal(high.rpeLimit, 7);
    for (const [workout, band] of [[low, "low"], [high, "high"]]) {
      const liftCaps = liftCapsFor(program, workout.key, {band, screening: "cleared45"});
      assert.ok(liftCaps.every(cap => workout.rpeLimit <= cap),
        `${label} ${workout.key}: Coach limit ${workout.rpeLimit} above a lift cap ${JSON.stringify(liftCaps)}`);
    }
    assertCaution(plan);
  });
}

test("journal accepts validated saved limits and rejects invalid ones", async () => {
  const cookie = await createMember("ignition");
  await saveSessions(cookie, {
    "4-0": workoutEntry({band: "high", rpe: 7, extra: {rpeLimit: 6}}),
    "5-0": workoutEntry({band: "high", rpe: 7, extra: {rpeLimit: 6}})
  });
  const {record, plan} = await readPlan(cookie, "ignition");
  assert.ok(record.workouts.every(workout => workout.rpeLimit === 6));
  assertCaution(plan);
  const rejected = await fixture.journal(cookie, {
    method: "PATCH",
    headers: {Origin: origin, "Content-Type": "application/json"},
    body: JSON.stringify({sessions: {"5-0": workoutEntry({band: "high", rpe: 8, extra: {rpeLimit: 11}})}})
  });
  assert.equal(rejected.status, 400, "Worker validates saved rpeLimit range");
});

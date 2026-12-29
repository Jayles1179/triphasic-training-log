// Issue #272 / #280: Coach must count only performed sets. The performed-set
// rule mirrors production-source/web/app.js (counts = !row.skipped &&
// (row.done === true || (entry.finished && row.done !== false))), applied in
// trainerWorkoutSummary before the numeric-value filter. Every case goes
// through the real /api/trainer route with synthetic .test accounts only.
import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFile} from "node:fs/promises";
import {memberFixture} from "./member-context-fixture.mjs";

const source = new URL("../production-source/", import.meta.url);
// Use the prebuilt deploy bundle; tests must not rebuild the shared bundle.
const bundle = await readFile(new URL("dist/server/index.js", source));
const {default: worker} = await import("data:text/javascript;base64," + bundle.toString("base64"));
const database = new DatabaseSync(":memory:");
database.exec(await readFile(new URL("drizzle/0000_training_logs.sql", source), "utf8"));
const env = {
  APP_PIN: "test-owner", MEGAN_PIN: "test-tone", SESSION_SECRET: "local-coach-performed-test",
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
async function createMember(program = "rpe") {
  const name = `coach-performed-${++memberCount}@example.test`;
  const created = await form("/members", {action: "create", adult: "1", name, program}, owner);
  const html = await created.text();
  const pin = html.match(/their PIN is <strong>(\d{6})<\/strong>/)?.[1];
  assert.ok(pin, "member PIN issued");
  const memberCookie = await login(pin);
  const chosen = await fixture.select(memberCookie, program);
  assert.equal(chosen.status, 303, "program selected");
  const cookie = [memberCookie, responseCookie(chosen)].join("; ");
  const response = await fixture.authorized(cookie, "/api/screening", {
    method: "POST", headers: {Origin: origin, "Content-Type": "application/json"},
    body: JSON.stringify({birthYear: 1990, underage: false, answers: Array(7).fill(false), attested: true})
  }, "account");
  assert.equal(response.status, 200, "screening attestation accepted");
  assert.equal((await response.json()).status, "cleared");
  return cookie;
}
let dayOffset = 0;
function finishedDate() {
  const day = 1 + (dayOffset++ % 27);
  return `2026-12-${String(day).padStart(2, "0")}T18:00:00.000Z`;
}
function workoutEntry({band = "high", avgRpe = 8, sets, finished = true}) {
  const entry = {duration: 45, band, avgRpe,
    sets: {"test-main": sets},
    ...(finished ? {finished: finishedDate()} : {})};
  return entry;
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
async function postTrainer(cookie, program = "rpe", sessionKey = "6-0") {
  const response = await send("/api/trainer", {
    method: "POST",
    headers: {Cookie: cookie, Origin: origin, "Content-Type": "application/json"},
    body: JSON.stringify({
      id: crypto.randomUUID(), program, sessionKey, fit: "fits", barrier: "none", focus: "none",
      goal: "strength", minutes: 0, exerciseKey: "", exercise: "",
      change: "Synthetic #280", direction: "Synthetic #280"
    })
  });
  assert.equal(response.status, 200, "trainer check-in saved");
  return response.json();
}
async function readPlan(cookie, program = "rpe") {
  const record = await readTrainer(cookie);
  const checkin = await postTrainer(cookie, program);
  return {record, plan: checkin.checkins[0].plan};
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
const overLimitSet = {load: 100, value: 5, rpe: 9};

test("(a) a skipped set with a typed value and RPE above the limit is not counted and does not produce the caution", async () => {
  const cookie = await createMember();
  // The app's sessionRpeSummary would save avgRpe 9 for two RPE-9 rows, including skipped ones.
  await saveSessions(cookie, {
    "4-0": workoutEntry({avgRpe: 9, sets: {"0": {...overLimitSet, skipped: true}, "1": {...overLimitSet, skipped: true}}}),
    "5-0": workoutEntry({avgRpe: 9, sets: {"0": {...overLimitSet, skipped: true}, "1": {...overLimitSet, skipped: true}}})
  });
  const {record, plan} = await readPlan(cookie);
  assert.equal(record.workouts.length, 2, "finished sessions still listed");
  assert.ok(record.workouts.every(workout => workout.exercises.length === 0), "skipped sets are not counted in the workout summary");
  assert.ok(record.workouts.every(workout => workout.effort === null), "the saved average from skipped sets is discarded when no performed set has an effort");
  assertQuiet(plan);
});

test("(a mixed) one performed set and two skipped high-effort sets use only the performed set's effort", async () => {
  const cookie = await createMember();
  const mixed = {
    "0": {load: 100, value: 5, rpe: 7, done: true},
    "1": {load: 100, value: 5, rpe: 9.5, skipped: true},
    "2": {load: 100, value: 5, rpe: 9.5, skipped: true}
  };
  // The app would save Math.round(((7 + 9.5 + 9.5) / 3) * 10) / 10 = 8.7.
  await saveSessions(cookie, {
    "4-0": workoutEntry({avgRpe: 8.7, sets: mixed}),
    "5-0": workoutEntry({avgRpe: 8.7, sets: mixed})
  });
  const {record, plan} = await readPlan(cookie);
  assert.equal(record.workouts.length, 2);
  for (const workout of record.workouts) {
    assert.equal(workout.exercises.length, 1);
    assert.equal(workout.exercises[0].sets.length, 1, "only the done set is counted");
    assert.equal(workout.exercises[0].sets[0].rpe, 7);
    assert.equal(workout.effort, 7, "effort comes from the performed set, not the skipped rows");
  }
  assertQuiet(plan);
});

test("(b) an unconfirmed (done:false) set in an unfinished workout is not counted", async () => {
  const cookie = await createMember();
  await saveSessions(cookie, {
    "4-0": workoutEntry({finished: false, sets: {"0": {...overLimitSet, done: false}, "1": {...overLimitSet, done: false}}}),
    "5-0": workoutEntry({finished: false, sets: {"0": {...overLimitSet, done: false}, "1": {...overLimitSet, done: false}}})
  });
  const {record, plan} = await readPlan(cookie);
  assert.equal(record.workouts.length, 0, "unfinished workouts do not reach Coach");
  assert.ok(record.workouts.every(workout => workout.exercises.length === 0), "unconfirmed sets are not counted");
  assertQuiet(plan);
});

test("(c) a done:true set is still counted and the #272 RPE-limit caution still fires", async () => {
  const cookie = await createMember();
  await saveSessions(cookie, {
    "4-0": workoutEntry({avgRpe: 9, sets: {"0": {...overLimitSet, done: true}, "1": {...overLimitSet, done: true}}}),
    "5-0": workoutEntry({avgRpe: 9, sets: {"0": {...overLimitSet, done: true}, "1": {...overLimitSet, done: true}}})
  });
  const {record, plan} = await readPlan(cookie);
  assert.equal(record.workouts.length, 2);
  for (const workout of record.workouts) {
    assert.equal(workout.exercises.length, 1, "performed exercise present");
    assert.equal(workout.exercises[0].sets.length, 2, "both done:true sets counted");
    assert.equal(workout.effort, 9, "saved effort is kept when every rated set is performed");
  }
  assertCaution(plan);
});

test("(d) a finished older workout whose rows have no done flag is still counted", async () => {
  const cookie = await createMember();
  await saveSessions(cookie, {
    "4-0": workoutEntry({avgRpe: 9, sets: {"0": {...overLimitSet}, "1": {...overLimitSet}}}),
    "5-0": workoutEntry({avgRpe: 9, sets: {"0": {...overLimitSet}, "1": {...overLimitSet}}})
  });
  const {record, plan} = await readPlan(cookie);
  assert.equal(record.workouts.length, 2);
  for (const workout of record.workouts) {
    assert.equal(workout.exercises.length, 1, "legacy finished exercise present");
    assert.equal(workout.exercises[0].sets.length, 2, "legacy rows without done are counted");
    assert.equal(workout.effort, 9, "legacy saved effort is kept");
  }
  assertCaution(plan);
});

test("(e) an explicit done:false row in a finished workout is not counted", async () => {
  const cookie = await createMember();
  await saveSessions(cookie, {
    "4-0": workoutEntry({avgRpe: 9, sets: {"0": {...overLimitSet, done: false}, "1": {...overLimitSet, done: false}}}),
    "5-0": workoutEntry({avgRpe: 9, sets: {"0": {...overLimitSet, done: false}, "1": {...overLimitSet, done: false}}})
  });
  const {record, plan} = await readPlan(cookie);
  assert.equal(record.workouts.length, 2, "finished sessions still listed");
  assert.ok(record.workouts.every(workout => workout.exercises.length === 0), "explicit done:false rows are not counted");
  assert.ok(record.workouts.every(workout => workout.effort === null), "the saved average from done:false sets is discarded when no performed set has an effort");
  assertQuiet(plan);
});

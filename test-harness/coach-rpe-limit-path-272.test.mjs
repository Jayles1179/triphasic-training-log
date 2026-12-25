// Issue #272 D5 fix-forward: the prescribed RPE limit must travel through
// trainerWorkoutSummary and the real /api/trainer route. Older workouts with
// no saved limit use min(program day cap, member screening cap).
import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {execFileSync} from "node:child_process";
import {readFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {memberFixture} from "./member-context-fixture.mjs";

const source = new URL("../production-source/", import.meta.url);
execFileSync("node", ["scripts/build.mjs"], {cwd: fileURLToPath(source)});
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
  const name = `Coach Path ${++memberCount}`;
  const created = await form("/members", {action: "create", name, program}, owner);
  const html = await created.text();
  const pin = html.match(/their PIN is <strong>(\d{6})<\/strong>/)?.[1];
  assert.ok(pin, "member PIN issued");
  const memberCookie = await login(pin);
  const chosen = await fixture.select(memberCookie, program);
  assert.equal(chosen.status, 303, "program selected");
  const cookie = [memberCookie, responseCookie(chosen)].join("; ");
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

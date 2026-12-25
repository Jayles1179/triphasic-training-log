// Issue #272 permanent regression coverage for the Coach lane:
// rep-range validation, workout sync, offline recovery, cross-device
// persistence and account isolation. Synthetic .test accounts in ephemeral
// SQLite only; no network, real member data or production secrets.
import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFile} from "node:fs/promises";
import {randomUUID} from "node:crypto";
import {JSDOM} from "jsdom";
import {memberFixture} from "./member-context-fixture.mjs";

const source = new URL("../production-source/", import.meta.url);
const bundle = await readFile(new URL("dist/server/index.js", source));
const {default: worker} = await import("data:text/javascript;base64," + bundle.toString("base64"));
const db = new DatabaseSync(":memory:");
db.exec(await readFile(new URL("drizzle/0000_training_logs.sql", source), "utf8"));
const wrap = (sql, values = []) => {
  const statement = db.prepare(sql);
  return {first: async () => statement.get(...values), run: async () => statement.run(...values),
    all: async () => ({results: statement.all(...values)}), bind: (...next) => wrap(sql, next)};
};
const env = {
  APP_PIN: randomUUID(), SESSION_SECRET: randomUUID(),
  DB: {prepare: sql => wrap(sql), async batch(statements) {
    db.exec("BEGIN");
    try { const out = []; for (const entry of statements) out.push(await entry.run()); db.exec("COMMIT"); return out; }
    catch (error) { db.exec("ROLLBACK"); throw error; }
  }}
};
const origin = "https://fixture.invalid";
const cookieMap = cookie => new Map(String(cookie || "").split(/;\s*/).filter(Boolean).map(pair => {
  const i = pair.indexOf("="); return [pair.slice(0, i), pair.slice(i + 1)];
}));
function updateCookie(cookie, response) {
  const map = cookieMap(cookie);
  for (const entry of response.headers.getSetCookie()) {
    const pair = entry.split(";")[0], i = pair.indexOf("=");
    const name = pair.slice(0, i), value = pair.slice(i + 1);
    if (value === "") map.delete(name); else map.set(name, value);
  }
  return [...map].map(([key, value]) => key + "=" + value).join("; ");
}
const send = (path, {cookie = "", method = "GET", body, form, context, revision} = {}) => {
  const headers = new Headers({Cookie: cookie, Origin: origin});
  if (context !== undefined) headers.set("X-CGA-Journal-Context", context);
  if (revision !== undefined) headers.set("X-CGA-Journal-Revision", revision);
  if (body !== undefined) headers.set("Content-Type", "application/json");
  if (form !== undefined) headers.set("Content-Type", "application/x-www-form-urlencoded");
  return worker.fetch(new Request(new URL(path, origin), {method, headers, redirect: "manual",
    ...(body !== undefined ? {body: JSON.stringify(body)} : form !== undefined ? {body: new URLSearchParams(form)} : {})}), env);
};
const fixture = memberFixture(send, origin);
const signIn = async pin => {
  const response = await send("/signin", {method: "POST", form: {pin}});
  assert.equal(response.status, 303, "fixture sign-in");
  return updateCookie("", response);
};
const owner = await signIn(env.APP_PIN);
async function member(name, program = "conjugate") {
  const response = await send("/members", {method: "POST", cookie: owner,
    form: {action: "create", name: name + "-" + randomUUID().slice(0, 8) + "@example.test", program, all: "0"}});
  const html = await response.text(), pin = html.match(/their PIN is <strong>(\d{6})<\/strong>/)?.[1];
  assert.ok(pin, "synthetic .test account created");
  const display = db.prepare("SELECT user_id FROM accounts WHERE display_name LIKE ? ORDER BY created_at DESC LIMIT 1")
    .get(name + "-%@example.test");
  assert.ok(display?.user_id, "synthetic account row exists");
  let cookie = await signIn(pin);
  const selected = await fixture.select(cookie, program);
  if (selected.status === 303 || selected.status === 302) cookie = updateCookie(cookie, selected);
  return {id: display.user_id, pin, cookie};
}
const field = (html, name) => {
  const dom = new JSDOM(html);
  try { return dom.window.document.querySelector('meta[name="' + name + '"]')?.content ?? null; }
  finally { dom.window.close(); }
};
async function shellFor(cookie) {
  const response = await send("/", {cookie});
  const html = await response.text();
  assert.equal(response.status, 200, "authenticated shell");
  const context = field(html, "journal-context");
  assert.match(context ?? "", /^[A-Za-z0-9_-]{43}$/, "served page context");
  return {html, context, namespace: field(html, "journal-account"), program: field(html, "program-id")};
}
async function journalRead(cookie, context) {
  const response = await send("/api/journal", {cookie, context});
  assert.equal(response.status, 200, "bound journal read");
  const revision = response.headers.get("X-CGA-Journal-Revision");
  assert.match(revision ?? "", /^[A-Za-z0-9_-]{43}$/, "journal revision");
  return {revision, data: await response.json()};
}
const dbData = id => JSON.parse(db.prepare("SELECT data FROM training_logs WHERE user_id=?").get(id)?.data ?? "{}");

const journalSource = await readFile(new URL("web/journal.js", source), "utf8");
async function page(cookie) {
  const {html, namespace, program} = await shellFor(cookie);
  const dom = new JSDOM(html, {url: origin + "/", runScripts: "outside-only"}), w = dom.window;
  const key = "triphasic-training-journal-v2:" + namespace;
  let currentCookie = cookie, offline = false, requests = [];
  w.fetch = async (path, init = {}) => {
    const url = new URL(path, origin), headers = new Headers(init.headers ?? {});
    headers.set("Cookie", currentCookie); headers.set("Origin", origin);
    const method = init.method ?? "GET";
    requests.push({method, path: url.pathname});
    if (offline) throw Error("Synthetic network unavailable");
    return worker.fetch(new Request(url, {method, headers, ...(init.body === undefined ? {} : {body: init.body})}), env);
  };
  w.structuredClone = structuredClone;
  w.eval(journalSource + `
    let state={...emptyJournal(),...journalCache.state};
    let storageAvailable=true;
    const programMeta={program:${JSON.stringify(program)},version:"fixture"};
    const view=document.createElement("div");
    const settleLanding=()=>{};
    const renderWorkoutView=()=>true;
    const activeTab=()=>"workout";
    window.test={
      sync:synchronizeJournal,
      save:record=>{state.sessions["1-0"]=record;saveJournalCache();},
      status:()=>journalStatus.textContent,
      cache:()=>JSON.parse(localStorage.getItem(journalKey)??"null"),
      state:()=>structuredClone(state),
      pending:()=>({...cgaJournalSyncState()})
    };
  `);
  return {w, t: w.test, requests, key, setOffline: value => { offline = value; }, close: () => w.close()};
}
const settle = async p => { await p.t.sync(); await p.t.sync(); };

test("rep ranges: meTopReps 6 and 100 sync; 0, 101 and non-integers are refused", async () => {
  const m = await member("sync-reps");
  const {context} = await shellFor(m.cookie);
  const base = {sets: {}, meLift: "conj-box-squat", meTopLoad: 135, meResult: "clean"};
  for (const reps of [1, 5, 6, 100]) {
    const current = await journalRead(m.cookie, context);
    const response = await send("/api/journal", {cookie: m.cookie, context, revision: current.revision,
      method: "PATCH", body: {sessions: {"1-0": {...base, meTopReps: reps, finished: new Date().toISOString()}}}});
    assert.equal(response.status, 200, `meTopReps ${reps} accepted: ` + await response.clone().text());
    assert.equal((await response.json()).sessions["1-0"].meTopReps, reps, `meTopReps ${reps} stored`);
  }
  for (const reps of [0, 101, 1.5, "six"]) {
    const current = await journalRead(m.cookie, context);
    const response = await send("/api/journal", {cookie: m.cookie, context, revision: current.revision,
      method: "PATCH", body: {sessions: {"1-1": {...base, meTopReps: reps}}}});
    assert.equal(response.status, 400, `meTopReps ${JSON.stringify(reps)} refused`);
    assert.equal(dbData(m.id).sessions?.["1-1"], undefined, "refused write stores nothing");
  }
  assert.equal(dbData(m.id).sessions["1-0"].meTopReps, 100, "last valid top set persists");
});

test("offline recovery and cross-device persistence keep the logged 6-rep Tempered set", async () => {
  const m = await member("sync-offline");
  const p = await page(m.cookie);
  try {
    await settle(p);
    const record = {
      band: "high", cycleVersion: 1, workoutStartedAt: Date.now() - 900000,
      finished: new Date().toISOString(), meLift: "conj-deficit-deadlift",
      meTopLoad: 135, meTopReps: 6, meResult: "clean",
      sets: {"conj-deficit-deadlift": {"0": {load: "135", value: "6", rpe: "8", done: true}}}
    };
    p.t.save(record);
    p.setOffline(true);
    await p.t.sync();
    assert.match(p.t.status(), /Sync paused/, "offline edit stays on the device");
    assert.equal(p.t.cache().state.sessions["1-0"].meTopReps, 6, "offline cache keeps the 6-rep finish");
    assert.equal(dbData(m.id).sessions?.["1-0"], undefined, "server did not get the offline write yet");
    p.setOffline(false);
    await p.t.sync();
    await settle(p);
    assert.equal(p.t.pending().dirty, false, "queued offline edit acknowledged");
    assert.match(p.t.status(), /Log synced/, "journal reports synced after reconnect");
    const saved = dbData(m.id).sessions["1-0"];
    assert.equal(saved.meTopReps, 6, "server keeps the recovered top rep count");
    assert.equal(Number(saved.sets["conj-deficit-deadlift"]["0"].value), 6, "server keeps the recovered set");
  } finally { p.close(); }
  // A second device starts with empty local storage and loads the same record.
  const second = await page(m.cookie);
  try {
    await settle(second);
    const loaded = second.t.state().sessions["1-0"];
    assert.equal(loaded?.meTopReps, 6, "second device loads the synced top rep count");
    assert.equal(Number(loaded?.sets["conj-deficit-deadlift"]["0"].value), 6, "second device loads the synced set");
  } finally { second.close(); }
});

test("account isolation: another synthetic account cannot read or write the first account's journal", async () => {
  const a = await member("sync-account-a"), b = await member("sync-account-b");
  const aShell = await shellFor(a.cookie), bShell = await shellFor(b.cookie);
  const aCurrent = await journalRead(a.cookie, aShell.context);
  const finished = await send("/api/journal", {cookie: a.cookie, context: aShell.context, revision: aCurrent.revision,
    method: "PATCH", body: {sessions: {"1-0": {finished: new Date().toISOString(), sets: {},
      meLift: "conj-box-squat", meTopLoad: 100, meTopReps: 6, meResult: "clean"}}}});
  assert.equal(finished.status, 200, "first account saved its own record");
  const bCurrent = await journalRead(b.cookie, bShell.context);
  assert.equal(bCurrent.data.sessions?.["1-0"], undefined, "second account cannot read the first record");
  assert.equal(dbData(a.id).sessions["1-0"].meTopReps, 6, "first account record stays intact");
  const beforeB = JSON.stringify(dbData(b.id));
  const crossRead = await send("/api/journal", {cookie: b.cookie, context: aShell.context});
  assert.ok([401, 409].includes(crossRead.status), "first account context refused for second account");
  const crossWrite = await send("/api/journal", {cookie: b.cookie, context: aShell.context, revision: aCurrent.revision,
    method: "PATCH", body: {sessions: {"1-0": {meLift: "conj-box-squat", meTopLoad: 100, meTopReps: 6, meResult: "clean"}}}});
  assert.ok([400, 401, 409].includes(crossWrite.status), "cross-account write refused");
  assert.equal(JSON.stringify(dbData(b.id)), beforeB, "second account journal unchanged by isolation checks");
  assert.equal(dbData(a.id).sessions["1-0"].meTopReps, 6, "first account record still intact");
});

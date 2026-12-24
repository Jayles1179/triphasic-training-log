import {test} from 'node:test';
import assert from 'node:assert/strict';
import { openDetailedPreflight } from './preflight-test-helpers.mjs';
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";

import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { Readable } from "node:stream";
import { JSDOM } from "jsdom";

const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
const WEB = SOURCE_DIR + "web/";
const results = [];
function check(name, condition, detail = "") {
  results.push({ name, pass: !!condition });
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, timeout = 8000, step = 25) {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (fn()) return true; await sleep(step); }
  return fn();
}

// ---------- Parts B + C ----------
execFileSync("node", ["scripts/build.mjs"], { cwd: SOURCE_DIR, stdio: "inherit" });
const workerSource = await readFile(SOURCE_DIR + "dist/server/index.js", "utf8");
const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"));
const schema = await readFile(SOURCE_DIR + "drizzle/0000_training_logs.sql", "utf8");
const JASON_PIN = "jason-test-pin", MEGAN_PIN = "megan-test-pin", RPE_PIN = "rpe-test-pin";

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
  }, async batch(statements) { database.exec("BEGIN"); try { const out = []; for (const statement of statements) out.push(await statement.run()); database.exec("COMMIT"); return out; } catch (error) { database.exec("ROLLBACK"); throw error; } } },
  APP_PIN: JASON_PIN, MEGAN_PIN, RPE_PIN, SESSION_SECRET: "video-test-secret"
};
let origin;
const server = createServer(async (incoming, outgoing) => {
  try {
    const method = incoming.method;
    const body = method === "GET" || method === "HEAD" ? undefined : Readable.toWeb(incoming);
    const request = new Request(new URL(incoming.url, origin),
      { method, headers: new Headers(incoming.headers), body, duplex: "half" });
    const response = await worker.fetch(request, env);
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) { outgoing.writeHead(500); outgoing.end(String(error)); }
});
await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
origin="http://127.0.0.1:"+server.address().port;

async function signin(pin) {
  const response = await fetch(origin + "/signin", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ pin }), redirect: "manual"
  });
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
}
async function loadApp(cookie) {
  const nodeFetch = globalThis.fetch, nodeClone = globalThis.structuredClone;
  const html = await (await nodeFetch(origin + "/", { headers: { Cookie: cookie } })).text();
  const dom = new JSDOM(html, {
    url: origin + "/", resources: "usable", runScripts: "dangerously", pretendToBeVisual: true,
    beforeParse(window) {
      window.structuredClone = value => nodeClone(value);
      window.CSS = window.CSS || {};
      window.CSS.escape = window.CSS.escape || (value => String(value).replace(/[^a-zA-Z0-9_-]/g, c => "\\" + c));
      if (!window.Element.prototype.scrollIntoView) window.Element.prototype.scrollIntoView = () => {};
      window.open = () => null;
      window.fetch = async (input, init = {}) => {
        const url = new URL(typeof input === "string" ? input : input.url, origin + "/");
        const headers = new Headers(init.headers || {});
        if (!headers.has("Origin")) headers.set("Origin", origin);
        headers.set("Cookie", cookie);
        return nodeFetch(url, { ...init, headers });
      };
    }
  });
  await until(() => (dom.window.document.querySelector(".exercise") || openDetailedPreflight(dom.window.document)), 10000);
  return dom;
}


test("actual authenticated shell effective tempo cap and RPE circuit order/rest",async()=>{
  let jay,rpe;
  try {
    jay=await loadApp(await signin(JASON_PIN));
    assert.ok(jay.window.document.querySelector(".exercise"),"actual workout DOM");
    const w=jay.window;
    const bench = JSON.parse(w.eval(`JSON.stringify(getSession(0,1,{sets:{},preFlight:{readiness_score:1,skipped:false}}).exercises.find(e=>e.id==="bench"))`));
    assert.equal(bench.cap,5);
    w.__bench=bench;
    assert.match(w.eval("cgaEffectiveDetail(window.__bench)"),/RPE cap 5/);
    assert.doesNotMatch(w.eval("cgaEffectiveTempoGuidance(window.__bench)"),/RPE 6|RPE 7|Add 5/);
    assert.match(w.eval("loadTarget(window.__bench,null)"),/RPE 5 or less/);
    assert.equal(w.eval("cgaInitialLoadNumber(window.__bench)"),null);
    const normal=JSON.parse(w.eval('JSON.stringify(getSession(0,1,{sets:{}}).exercises.find(e=>e.id==="bench"))'));
    w.__normal=normal;
    assert.match(w.eval("loadTarget(window.__normal,null)"),/RPE 6–7/);
    assert.match(w.eval("prescription(window.__bench)"),/RPE cap 5/);
    rpe=await loadApp(await signin(RPE_PIN));
    const v=rpe.window;
    const actual=v.eval(`state.week=0;state.day=4;state.sessions[keyFor(0,4)]={sets:{},band:"low"};renderSession()`);
    const holder=v.document.createElement("div");holder.innerHTML=actual;
    const rounds=Array.from(holder.querySelectorAll("[data-rpe-circuit-round]"));
    assert.equal(rounds.length,2, v.eval("JSON.stringify({program:programMeta.program,session:getSession(state.week,state.day,currentRecord()).rpeCircuit,record:currentRecord()})"));
    const rows=rounds.map(round=>Array.from(round.querySelectorAll(".set-card")).map(c=>({id:c.dataset.rowExercise,set:Number(c.dataset.rowSet),rest:Number(c.dataset.restSeconds)})));
    assert.equal(rows[0].length,4);assert.equal(rows[1].length,4);
    assert.deepEqual(rows[0].map(r=>r.id),rows[1].map(r=>r.id));
    assert.deepEqual(rows[0].map(r=>r.set),[0,0,0,0]);assert.deepEqual(rows[1].map(r=>r.set),[1,1,1,1]);
    assert.deepEqual(rows[0].map(r=>r.rest),[20,20,20,60]);assert.deepEqual(rows[1].map(r=>r.rest),[20,20,20,60]);
    assert.equal(holder.querySelectorAll(".set-card").length,9,"eight stations then one finisher");
    assert.match(Array.from(holder.querySelectorAll(".set-card")).at(-1).dataset.rowExercise,/^rpe-cond-/);
    v.eval("renderWorkoutView()");
    const actualRounds=v.document.querySelectorAll("[data-rpe-circuit-round]");
    assert.equal(actualRounds.length,2);
    const first=actualRounds[0].querySelector(".set-card"),last=Array.from(actualRounds[0].querySelectorAll(".set-card")).at(-1);
    v.__card=first;v.eval("startSetRest(window.__card)");
    assert.ok(v.eval("activeRest.end-Date.now()")>19000 && v.eval("activeRest.end-Date.now()")<=20000);
    v.__card=last;v.eval("startSetRest(window.__card)");
    assert.ok(v.eval("activeRest.end-Date.now()")>59000 && v.eval("activeRest.end-Date.now()")<=60000);
    v.eval("stopRest()");
    for(const [tier,count,stations] of [["mid",2,4],["high",3,5]]){
      v.__tier=tier;
      holder.innerHTML=v.eval('state.sessions[keyFor(0,4)]={sets:{},band:window.__tier};renderSession()');
      const blocks=Array.from(holder.querySelectorAll("[data-rpe-circuit-round]"));
      assert.equal(blocks.length,count);
      for(let round=0;round<count;round++){
        const cards=Array.from(blocks[round].querySelectorAll(".set-card"));
        assert.equal(cards.length,stations);
        assert.deepEqual(cards.map(c=>Number(c.dataset.rowSet)),Array(stations).fill(round));
        assert.deepEqual(cards.map(c=>Number(c.dataset.restSeconds)),[...Array(stations-1).fill(20),60]);
      }
    }
  } finally {jay?.window.close();rpe?.window.close();await new Promise(resolve=>server.close(resolve));database.close();}
});

import test from "node:test";
import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {JSDOM} from "jsdom";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";


import { execFileSync } from "node:child_process";
import { Readable } from "node:stream";


const feedbackCalls=[];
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
      window.innerWidth=390;window.innerHeight=844;window.scrollTo=()=>{};window.HTMLDialogElement.prototype.showModal??=function(){this.open=true};window.HTMLDialogElement.prototype.close??=function(){this.open=false};window.structuredClone = value => nodeClone(value);
      window.CSS = window.CSS || {};
      window.CSS.escape = window.CSS.escape || (value => String(value).replace(/[^a-zA-Z0-9_-]/g, c => "\\" + c));
      if (!window.Element.prototype.scrollIntoView) window.Element.prototype.scrollIntoView = () => {};
      window.open = () => null;
      window.fetch = async (input, init = {}) => {
        const url = new URL(typeof input === "string" ? input : input.url, origin + "/");
        if(url.pathname==="/api/product-feedback"){
          const payload=JSON.parse(init.body);
          feedbackCalls.push(payload.action);
          if(payload.action==="invite")return Response.json({show:true,question:{id:"fixture",version:1,text:"Synthetic summary feedback",up:"Yes",down:"No"}});
          return Response.json({ok:true,recorded:true});
        }
        const headers = new Headers(init.headers || {});
        if (!headers.has("Origin")) headers.set("Origin", origin);
        headers.set("Cookie", cookie);
        return nodeFetch(url, { ...init, headers });
      };
    }
  });
  assert.ok(await until(()=>dom.window.document.querySelector("#start-workout"),10000));assert.ok(await until(()=>{try{return dom.window.eval("journalReady")}catch{return false}},10000));
  return dom;
}


async function newMember(jason, program, name) {
  const created = await (await fetch(origin + "/members", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: jason, Origin: origin },
    body: new URLSearchParams({ action: "create", name, program }), redirect: "manual"
  })).text();
  const pin = created.match(/<strong>(\d{6})<\/strong>/)?.[1];
  if (!pin) return null;
  const cookie = await signin(pin);
  await fetch(origin + "/api/screening", {
    method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie, Origin: origin },
    body: JSON.stringify({ birthYear: 1990, underage: false, answers: [false, false, false, false, false, false, false], attested: true })
  });
  return cookie;
}

test("actual contextual settings and Coach keyboard/focus exit, nested feedback and active rest invariant",async()=>{
  const cookie=await signin(RPE_PIN),dom=await loadApp(cookie),w=dom.window,d=w.document;
  try {
    w.eval('state.week=0;state.day=0;state.sessions[keyFor(0,0)]={sets:{},band:"mid",workoutStartedAt:Date.now()};renderWorkoutView()');
    const recordBefore=w.eval("JSON.stringify(state.sessions)");
    // Tests for media navigation are deliberately owned by the separate
    // exercise-video lane; no competing demo assertion here.
    const restCard=d.querySelector(".set-card.up-next[data-rest-seconds],.set-card[data-rest-seconds]");
    assert.ok(restCard);
    w.__restCard=restCard;w.eval("startSetRest(window.__restCard)");
    const restEnd=w.eval("activeRest.end");
    assert.ok(restEnd>Date.now());
    const settings=d.querySelector(".cga-settings-btn");assert.ok(settings,"actual workout settings");
    settings.focus();settings.click();assert.ok(d.querySelector(".cga-settings-menu"));
    const settingsClose=d.querySelector(".cga-settings-menu [data-cga-settings]");assert.ok(settingsClose);
    settingsClose.focus();settingsClose.click();assert.equal(d.querySelector(".cga-settings-menu"),null);
    const settingsRestore=d.activeElement.matches(".cga-settings-btn");
    d.querySelector(".cga-settings-btn").click();
    d.querySelector(".cga-settings-menu [data-cga-settings]").dispatchEvent(new w.KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true}));
    const settingsEscape=!d.querySelector(".cga-settings-menu");
    if(!settingsEscape)d.querySelector(".cga-settings-menu [data-cga-settings]").click();
    const coach=d.querySelector(".cga-workout-coach,.pulse-pt-bubble");assert.ok(coach,"actual Coach trigger");
    coach.focus();coach.click();assert.ok(d.body.classList.contains("cga-coach-sheet"),"coach sheet open");
    const sheet=d.querySelector(".set-card.up-next .cga-set-coach");assert.ok(sheet?.open);
    const topClose=sheet.querySelector(".cga-coach-head [data-cga-coach-close]");
    assert.ok(topClose&&!topClose.closest(".cga-coach-scroll"),"top X stays outside Coach content scroll");
    assert.ok(sheet.querySelector(".cga-coach-scroll .cga-coach-choices"));
    // A legitimate native child created above this sheet owns its
    // dismissal: neither click nor Escape may close the Coach parent.
    const child=d.createElement("dialog");child.innerHTML="<button>Close child</button>";d.body.append(child);child.showModal();
    child.querySelector("button").addEventListener("click",()=>child.close());
    const childClose=child.querySelector("button");childClose.focus();childClose.click();
    assert.equal(child.open,false);assert.ok(d.body.classList.contains("cga-coach-sheet"));
    child.showModal();
    childClose.dispatchEvent(new w.KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true}));
    assert.ok(d.body.classList.contains("cga-coach-sheet"));child.close();child.remove();
    sheet.querySelector("[data-cga-coach-close]").focus();sheet.querySelector("[data-cga-coach-close]").click();
    assert.ok(!d.body.classList.contains("cga-coach-sheet"));
    const coachRestore=d.activeElement===coach||d.activeElement.matches(".cga-workout-coach,.pulse-pt-bubble");assert.equal(coach.getAttribute("aria-expanded"),"false");
    coach.click();assert.ok(d.body.classList.contains("cga-coach-sheet"));
    sheet.querySelector("summary").dispatchEvent(new w.KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true}));
    const coachEscape=!d.body.classList.contains("cga-coach-sheet");
    if(!coachEscape)sheet.querySelector("[data-cga-coach-close]").click();
    assert.equal(w.eval("JSON.stringify(state.sessions)"),recordBefore);
    console.log("Actual settings/coach close findings",JSON.stringify({settingsRestore,settingsEscape,coachRestore,coachEscape}));
    assert.equal(w.eval("activeRest.end"),restEnd,"dismissal leaves active rest deadline unchanged");
    w.eval("stopRest()");
    // The previous API suite separately proved real invite eligibility;
    // inject a controlled invite here solely to test actual nested frontend.
    w.eval('state.sessions[keyFor(0,0)]={sets:{},band:"mid",finished:new Date().toISOString(),note:"Synthetic fixture"};cgaEndStage="summary";renderWorkoutView()');
    assert.ok(await until(()=>d.querySelector("[data-cga-fb-write]")),"actual summary rendered feedback invite");
    const summary=d.querySelector("#cga-end-screen"),write=d.querySelector("[data-cga-fb-write]");
    assert.ok(summary?.dataset.stage==="summary");
    const doneBefore=w.eval("JSON.stringify(state.sessions)");
    for(const mode of ["X","Escape"]){
      write.click();const modal=d.querySelector("[data-cga-fb-modal]"),text=modal.querySelector("[data-cga-fb-text]");
      assert.equal(modal.hidden,false);assert.equal(d.activeElement,text);
      if(mode==="X")modal.querySelector(".cga-fb-x").click();
      else text.dispatchEvent(new w.KeyboardEvent("keydown",{key:"Escape",bubbles:true,cancelable:true}));
      assert.ok(summary.isConnected);assert.equal(w.eval("cgaEndStage"),"summary");
      assert.equal(modal.hidden,true);assert.equal(d.activeElement,write);
      assert.equal(w.eval("JSON.stringify(state.sessions)"),doneBefore);
    }
    assert.deepEqual(feedbackCalls,["invite"],"dismiss did not submit or duplicate request");
    console.log("Actual nested feedback close/focus passed; no changes to journal");
    // Expected to FAIL on c72312 until the separately assigned contextual
    // navigation corrective batch. Never merge this fixture alone.
    assert.deepEqual({settingsRestore,settingsEscape,coachRestore,coachEscape},
      {settingsRestore:true,settingsEscape:true,coachRestore:true,coachEscape:true},
      "settings/Coach keyboard exit and invoker focus restoration");
  } finally {dom.window.close();await new Promise(resolve=>server.close(resolve));database.close()}
});

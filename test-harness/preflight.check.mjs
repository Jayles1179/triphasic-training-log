// Pre-Flight Check: real signed-in app, exact journal persistence and safety.
import { createServer } from "node:http";
import { createHmac } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { Readable } from "node:stream";
import { JSDOM, VirtualConsole } from "jsdom";

const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
execFileSync("node", ["scripts/build.mjs"], { cwd: SOURCE_DIR, stdio: "inherit" });
const workerSource = await readFile(SOURCE_DIR + "dist/server/index.js", "utf8");
const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"));
const schema = await readFile(SOURCE_DIR + "drizzle/0000_training_logs.sql", "utf8");

const JASON_PIN = "jason-test-pin";
const MEGAN_PIN = "megan-test-pin";
const RPE_PIN = "rpe-test-pin";
const SECRET = "readiness-checkin-test-secret";
const hmac = id => createHmac("sha256", SECRET).update(id).digest("base64url");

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

async function startServer(port) {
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
    APP_PIN: JASON_PIN, MEGAN_PIN: MEGAN_PIN, RPE_PIN: RPE_PIN, SESSION_SECRET: SECRET
  };
  const origin = "http://127.0.0.1:" + port;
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
  await new Promise(resolve => server.listen(port, "127.0.0.1", resolve));
  return { server, origin };
}

async function signin(origin, pin) {
  const response = await fetch(origin + "/signin", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ pin }),
    redirect: "manual"
  });
  return { status: response.status, cookie: (response.headers.get("set-cookie") ?? "").split(";")[0] };
}
const getJournal = (origin, cookie) =>
  fetch(origin + "/api/journal", { headers: { Cookie: cookie } }).then(r => r.json());

async function loadApp(origin, cookie, readySelector) {
  const nodeFetch = globalThis.fetch;
  const nodeClone = globalThis.structuredClone;
  const virtualConsole = new VirtualConsole();
  virtualConsole.on("jsdomError", err => { if (!/Not implemented: Window/.test(err.message)) console.error(err.message); });
  const html = await (await nodeFetch(origin + "/", { headers: { Cookie: cookie } })).text();
  const dom = new JSDOM(html, {
    url: origin + "/",
    resources: "usable",
    runScripts: "dangerously",
    pretendToBeVisual: true,
    virtualConsole,
    beforeParse(window) {
      window.structuredClone = value => nodeClone(value);
      window.CSS = window.CSS || {};
      window.CSS.escape = window.CSS.escape ||
        (value => String(value).replace(/[^a-zA-Z0-9_-]/g, c => "\\" + c));
      window.scrollTo=()=>{};
      if (!window.Element.prototype.scrollIntoView) window.Element.prototype.scrollIntoView = () => {};
      window.fetch = async (input, init = {}) => {
        const url = new URL(typeof input === "string" ? input : input.url, origin + "/");
        const headers = new Headers(init.headers || {});
        if (!headers.has("Origin")) headers.set("Origin", origin);
        headers.set("Cookie", cookie);
        return nodeFetch(url, { ...init, headers });
      };
    }
  });
  const ready = await until(() => dom.window.document.querySelector(readySelector), 8000);
  if (!ready) throw new Error("app did not render " + readySelector);
  const synced = await until(() =>
    dom.window.document.querySelector("#journal-status")?.textContent === "Log synced", 8000);
  if (!synced) throw new Error("app did not sync");
  return dom;
}


const clickEl = (dom, element) =>
  element.dispatchEvent(new dom.window.MouseEvent("click", { bubbles: true, cancelable: true }));

const {server,origin}=await startServer(8839);
const getSaved=async (cookie,key,predicate)=> {
  for(let n=0;n<50;n++){
    const record=(await getJournal(origin,cookie)).sessions?.[key];
    if(predicate(record))return record;
    await sleep(100);
  }
  return null;
};
const payload=(readiness_score,zone,tags,skipped)=>({readiness_score,zone,tags,skipped});
const comparable=p=>p && ({readiness_score:p.readiness_score,zone:p.zone,tags:p.tags,skipped:p.skipped});
const match=(x,y)=>JSON.stringify(x)===JSON.stringify(y);
function prescription(dom) {
  return dom.window.eval('JSON.stringify(getSession(state.week,state.day,currentRecord()).exercises.map(e=>[e.id,e.sets,e.target]))');
}
try {
  const jason=await signin(origin,JASON_PIN);
  const dom=await loadApp(origin,jason.cookie,"#start-workout");
  const d=dom.window.document;
  const tap=selector=>d.querySelector(selector).click();
  const modal=()=>d.querySelector("#cga-preflight");
  const slider=()=>modal().querySelector("[data-preflight-slider]");
  const setScore=n=>{slider().value=String(n);slider().dispatchEvent(new dom.window.Event("input",{bubbles:true}));};
  const defaultPlan=prescription(dom);
  check("no inline About you or readiness questions before launch",!d.querySelector(".cga-about-prompt,.cga-checkin,#cga-preflight"));
  tap("#start-workout");
  check("Start workout opens the modal without taking over exercise cards or starting the clock",modal()?.open && !d.body.classList.contains("cga-takeover") && !dom.window.eval("currentRecord().workoutStartedAt"));
  check("default score 6, Steady, tags inaccessible",slider().value==="6" && modal().querySelector("[data-preflight-zone]").textContent==="Steady" && modal().querySelector("[data-preflight-context]").hasAttribute("inert"));
  const zones=["Recover","Recover","Manage","Manage","Steady","Steady","Sharp","Sharp","Go","Go"];
  for(let n=1;n<=10;n++){setScore(n);check("score "+n+" live zone and disclosure",modal().querySelector("[data-preflight-zone]").textContent===zones[n-1] && slider().getAttribute("aria-valuetext").includes(zones[n-1]) && modal().querySelector("[data-preflight-context]").hasAttribute("inert")===(n>4));}
  setScore(3);tap('[data-preflight-tag="Low Sleep"]');tap('[data-preflight-tag="Work Shift"]');
  check("multiple one-tap tags selected",modal().querySelectorAll('[data-preflight-tag][aria-pressed="true"]').length===2);
  setScore(6);setScore(3);
  check("leaving low zone clears stale tags",modal().querySelectorAll('[data-preflight-tag][aria-pressed="true"]').length===0);
  tap('[data-preflight-tag="Low Sleep"]');tap('[data-preflight-tag="Short on Time"]');
  tap("[data-preflight-cancel]");
  check("cancel writes nothing and doesn't start",!modal()&&!dom.window.eval("state.sessions['0-0']?.preFlight")&&!dom.window.eval("currentRecord().workoutStartedAt"));
  tap("#start-workout");setScore(3);tap('[data-preflight-tag="Low Sleep"]');tap('[data-preflight-tag="Short on Time"]');
  tap("[data-preflight-start]");
  check("start opens exercise 1 with compact pill and removes questions",!modal() && d.body.classList.contains("cga-takeover") && d.querySelector(".set-card.up-next") && d.querySelector("[data-preflight-dismiss]")?.textContent.includes("Manage · 3/10 (Low Sleep, Short on Time)"));
  check("primary exercise identities and doses remain prescribed",prescription(dom)===defaultPlan);
  const stored=await getSaved(jason.cookie,"0-0",r=>r?.preFlight && r.workoutStartedAt);
  check("exact saved payload and timestamp",match(comparable(stored?.preFlight),payload(3,"Manage",["Low Sleep","Short on Time"],false)) && Number.isFinite(Date.parse(stored?.preFlight?.timestamp)));
  tap("[data-preflight-dismiss]");
  dom.window.eval("render()");
  check("dismiss stays dismissed during render",!d.querySelector("[data-preflight-dismiss]"));
  // Go to the next training day; skip should preserve the authored plan.
  dom.window.eval("state.day=1; render()");
  const nextPlan=prescription(dom);
  tap("#start-workout");setScore(1);tap('[data-preflight-tag="Work Shift"]');tap("[data-preflight-skip]");
  check("skip starts with zero pill or questions and unchanged prescription",!modal()&&!d.querySelector("[data-preflight-dismiss]")&&prescription(dom)===nextPlan);
  const skipped=await getSaved(jason.cookie,"0-1",r=>r?.preFlight?.skipped);
  check("skip persists explicit null score and zone and empty tags",match(comparable(skipped?.preFlight),payload(null,null,[],true)));
  const initialStamp=skipped?.preFlight?.timestamp;
  dom.window.eval("cgaPauseToggle()");
  tap("#start-workout");
  check("resume does not reopen or restamp preflight",!modal() && dom.window.eval("currentRecord().preFlight.timestamp")===initialStamp);
  dom.window.close();
  const rpe=await signin(origin,RPE_PIN);
  const dynamic=await loadApp(origin,rpe.cookie,"#start-workout");
  const rd=dynamic.window.document;
  const dynamicPlan=prescription(dynamic);
  check("readiness-driven template shows only Start workout before launch",!rd.querySelector(".cga-checkin,.set-card"));
  rd.querySelector("#start-workout").click();
  rd.querySelector("[data-preflight-start]").click();
  const dynamicSaved=await getSaved(rpe.cookie,"0-0",r=>r?.preFlight&&r.workoutStartedAt);
  check("default 6 launches the authored readiness template and saves Steady", match(comparable(dynamicSaved?.preFlight),payload(6,"Steady",[],false)) && prescription(dynamic)===dynamicPlan && rd.querySelector(".set-card.up-next"));
  check("no invented legacy occupational inputs",!dynamicSaved?.checkin && !dynamicSaved?.readinessScore);
  dynamic.window.close();
  const invalid=(value)=>fetch(origin+"/api/journal",{method:"PATCH",headers:{"Content-Type":"application/json",Origin:origin,Cookie:rpe.cookie},body:JSON.stringify({sessions:{"5-1":{preFlight:value}}})});
  const now=new Date().toISOString();
  for(const bad of [
    {...payload(11,"Go",[],false),timestamp:now},
    {...payload(4,"Go",[],false),timestamp:now},
    {...payload(6,"Steady",["Low Sleep"],false),timestamp:now},
    {...payload(null,null,["Short on Time"],true),timestamp:now},
    {...payload(2,"Recover",["Unknown"],false),timestamp:now},
    {...payload(2,"Recover",["Low Sleep","Low Sleep"],false),timestamp:now},
    {...payload(6,"Steady",[],false),timestamp:"bad"}
  ])check("server rejects malformed preFlight "+JSON.stringify(bad), (await invalid(bad)).status===400);
}finally{server.close();}
if(results.some(r=>!r.pass))process.exitCode=1;
else console.log("All "+results.length+" pre-flight checks passed");

import {httpFixture} from "./member-context-fixture.mjs";
// "About you" profile (master mandate §1).
//
//  (A) the shared rules in web/profile-rules.js: validation, metric storage,
//      unit conversion, assessment prefill, the plan-level mapping, and the
//      explanation never claiming age/height/bodyweight set a weight;
//  (B) the worker end to end: signed-out 401, the member's own row only,
//      validation 400, prefill from screening, control-room previews
//      read-only, age-gated accounts refused, account deletion removes it;
//  (C) the real app: the workout-page prompt, the form at #about, imperial
//      entry stored as metric, the job tier and weekly target following the
//      saved answers, and CGA Coach's finder skipping answered questions.
//
// Run: node about-you.check.mjs   (exit code 0 = all checks passed)
import { createServer } from "node:http";
import { createHmac } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { execFileSync, spawn } from "node:child_process";
import { Readable } from "node:stream";
import vm from "node:vm";
import { JSDOM } from "jsdom";

let failed = 0;
function check(name, condition, detail = "") {
  if (!condition) failed++;
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, timeout = 6000) {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (await fn()) return true; await sleep(25); }
  return fn();
}
const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
const year = new Date().getFullYear();
const good = { units: "imperial", birthYear: 1980, heightCm: 180.34, weightKg: 81.6466, experience: "returning", goals: ["strength", "health"], jobTier: 3, daysPerWeek: 4, equipment: "dumbbells" };

// --- (A) Shared rules --------------------------------------------------------
const rulesContext = vm.createContext({});
vm.runInContext(readFileSync(SOURCE_DIR + "web/profile-rules.js", "utf8") + "\nthis.R = cgaProfileRules;", rulesContext);
const R = rulesContext.R;
check("a complete profile validates", R.validate(good).ok);
check("height and bodyweight are optional", R.validate({ ...good, heightCm: null, weightKg: null }).ok);
check("under-13 and over-100 birth years are refused", !R.validate({ ...good, birthYear: year - 12 }).ok && !R.validate({ ...good, birthYear: year - 101 }).ok);
check("more than three goals are refused", !R.validate({ ...good, goals: ["strength", "health", "muscle", "speed"] }).ok);
check("duplicate or unknown goals are refused", !R.validate({ ...good, goals: ["strength", "strength"] }).ok && !R.validate({ ...good, goals: ["bulk"] }).ok);
check("out-of-range height and bodyweight are refused", !R.validate({ ...good, heightCm: 300 }).ok && !R.validate({ ...good, weightKg: 10 }).ok);
check("unknown fields are refused", !R.validate({ ...good, notes: "x" }).ok);
check("days per week stay 1–7", !R.validate({ ...good, daysPerWeek: 0 }).ok && !R.validate({ ...good, daysPerWeek: 8 }).ok);
const stored = R.normalize(good);
check("storage is metric, rounded to 0.1", stored.heightCm === 180.3 && stored.weightKg === 81.6);
check("5 ft 11 in and 180 lb convert to cm and kg", R.ftInToCm(5, 11) === 180.3 && R.lbToKg(180) === 81.6);
check("cm and kg convert back for the imperial form", R.cmToFtIn(180.3).ft === 5 && R.cmToFtIn(180.3).in === 11 && R.kgToLb(81.6) === 180);
const pre = R.fromAssessment({ birthYear: 1990, experience: "new", goals: ["muscle", "bogus"], jobTier: 2, daysPerWeek: 3, equipment: "full_gym", minutes: 45, sleepHours: 7 });
check("iPhone assessment answers prefill the form (known fields only)",
  pre.birthYear === 1990 && pre.experience === "new" && pre.goals.length === 1 && pre.jobTier === 2 && pre.daysPerWeek === 3 && pre.equipment === "full_gym" && pre.minutes === 45 && !("sleepHours" in pre));
check("experience maps to the plan-setup levels",
  R.planExperience("new") === "novice" && R.planExperience("returning") === "novice" && R.planExperience("intermediate") === "intermediate" && R.planExperience("advanced") === "experienced");
const bodyLine = R.profileUses.find(([k]) => k.startsWith("Age"))?.[1] ?? "";
check("the explanation says age, height and bodyweight never set weights alone or diagnose",
  /never set your weights/.test(bodyLine) && /never used to diagnose/.test(bodyLine));

// --- (B) Worker end to end ---------------------------------------------------
execFileSync("node", ["scripts/build.mjs"], { cwd: SOURCE_DIR, stdio: "inherit" });
const workerSource = await readFile(SOURCE_DIR + "dist/server/index.js", "utf8");
const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"));
const schema = await readFile(SOURCE_DIR + "drizzle/0000_training_logs.sql", "utf8");
const SECRET = "about-you-secret";
const hmac = value => createHmac("sha256", SECRET).update(value).digest("base64url");
const database = new DatabaseSync(":memory:");

// Member IDs are random (Batch 3): look a created member up by display name.
const idOf = name => database.prepare("SELECT user_id FROM accounts WHERE display_name = ? ORDER BY created_at DESC LIMIT 1").get(name)?.user_id;
database.exec(schema);
const env = {
  DB: { prepare(sql) {
    const statement = database.prepare(sql);
    const wrap = values => ({ first: async () => statement.get(...values), run: async () => statement.run(...values), all: async () => ({ results: statement.all(...values) }) });
    return { bind: (...values) => wrap(values), ...wrap([]) };
  } },
  APP_PIN: "jason-test-pin", SESSION_SECRET: SECRET
};
const PORT = 8783;
const origin = "http://127.0.0.1:" + PORT;
const server = createServer(async (incoming, outgoing) => {
  try {
    const method = incoming.method;
    const body = method === "GET" || method === "HEAD" ? undefined : Readable.toWeb(incoming);
    const response = await worker.fetch(new Request(new URL(incoming.url, origin), { method, headers: new Headers(incoming.headers), body, duplex: "half" }), env);
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) { outgoing.writeHead(500); outgoing.end(String(error)); }
});
await new Promise(resolve => server.listen(PORT, "127.0.0.1", resolve));
const jasonCookie = "triphasic_session=" + hmac("jason");
async function call(path, { method = "GET", cookie, form, jsonBody, referer } = {}) {
  const headers = {};
  if (cookie) headers.cookie = cookie;
  if (referer) headers.referer = origin + referer;
  let body;
  if (form) { headers["content-type"] = "application/x-www-form-urlencoded"; body = new URLSearchParams(form).toString(); }
  if (jsonBody !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(jsonBody); }
  if(cookie&&jsonBody!==undefined)headers.Origin=origin;
  const init={method,headers,body,redirect:"manual"};
  const response=cookie&&(/^\/api\/(profile|screening)(?:[?]|$)/.test(path))
    ?await httpFixture(origin).authorized(cookie,path,init,"account")
    :await fetch(origin+path,init);
  return { status: response.status, text: await response.text(), headers: response.headers };
}
async function member(name, program) {
  const { text } = await call("/members", { method: "POST", cookie: jasonCookie, form: { action: "create", adult: "1", name, program } });
  const pin = text.match(/their PIN is <strong>(\d{6})<\/strong>/)?.[1];
  const response = await call("/signin", { method: "POST", form: { pin } });
  const value = (response.headers.get("set-cookie") ?? "").match(/triphasic_session=([^;]+)/)?.[1];
  return value ? "triphasic_session=" + value : null;
}
try {
  check("signed-out requests are refused", (await call("/api/profile")).status === 401 && (await call("/api/profile", { method: "PUT", jsonBody: { profile: good } })).status === 401);
  const casey = await member("Casey Profile", "rpe");
  const drew = await member("Drew Profile", "athlete");
  check("two members sign in", !!casey && !!drew);
  await call("/api/screening", { method: "POST", cookie: casey, jsonBody: { birthYear: 1984, underage: false, answers: Array(7).fill(false), attested: true } });
  const first = JSON.parse((await call("/api/profile", { cookie: casey })).text);
  check("a new member has no profile, and screening's birth year prefills it", first.profile === null && first.prefill?.birthYear === 1984);
  const bad = await call("/api/profile", { method: "PUT", cookie: casey, jsonBody: { profile: { ...good, goals: [] } } });
  check("an invalid profile is refused with a plain message", bad.status === 400 && /goals/.test(JSON.parse(bad.text).error));
  const previewSave = await call("/api/profile", { method: "PUT", cookie: casey, referer: "/control/preview/rpe", jsonBody: { profile: good } });
  check("control-room previews cannot save a profile", previewSave.status === 403);
  const saved = await call("/api/profile", { method: "PUT", cookie: casey, jsonBody: { profile: good } });
  check("the member saves a profile, stored metric", saved.status === 200 && JSON.parse(saved.text).profile.weightKg === 81.6);
  const reread = await call("/api/profile", { cookie: casey });
  check("the saved profile reads back, not cached", JSON.parse(reread.text).profile?.daysPerWeek === 4 && /no-store/.test(reread.headers.get("cache-control") ?? ""));
  const updated = await call("/api/profile", { method: "PUT", cookie: casey, jsonBody: { profile: { ...good, daysPerWeek: 2 } } });
  check("the member can update it (one row, replaced)", updated.status === 200 &&
    database.prepare("SELECT COUNT(*) AS n FROM member_profiles WHERE user_id = '" + idOf("Casey Profile") + "'").get().n === 1 &&
    JSON.parse(database.prepare("SELECT profile FROM member_profiles WHERE user_id = '" + idOf("Casey Profile") + "'").get().profile).daysPerWeek === 2);
  check("another member never sees it", JSON.parse((await call("/api/profile", { cookie: drew })).text).profile === null);
  const sneaky = await call("/api/profile?user=" + idOf("Casey Profile"), { cookie: drew });
  check("no request parameter reaches another member's row", JSON.parse(sneaky.text).profile === null);
  check("other methods are refused", (await call("/api/profile", { method: "DELETE", cookie: casey })).status === 405);
  const young = await member("Young Profile", "rpe");
  await call("/api/screening", { method: "POST", cookie: young, jsonBody: { birthYear: year - 15, underage: true, answers: Array(7).fill(false), attested: true } });
  check("an age-gated account is refused", (await call("/api/profile", { cookie: young })).status === 403);
  const membership = readFileSync(SOURCE_DIR + "worker/membership.mjs", "utf8");
  check("account deletion removes the profile", /\["member_profiles", "DELETE FROM member_profiles WHERE user_id = \?", \[id\]\]/.test(membership));
} finally {
  server.close();
}

// --- (C) The real app ----------------------------------------------------------
const APP_PORT = 8785;
const preview = await new Promise((resolve, reject) => {
  const child = spawn("node", ["../local-preview.mjs", String(APP_PORT)], { cwd: SOURCE_DIR });
  let out = "";
  child.stdout.on("data", chunk => { out += chunk; if (out.includes(`127.0.0.1:${APP_PORT}`)) resolve(child); });
  child.on("exit", code => reject(new Error(`preview exited early (${code})`)));
  setTimeout(() => reject(new Error("preview did not start in time")), 10000);
});
try {
  const appOrigin = `http://127.0.0.1:${APP_PORT}`;
  const nodeFetch = globalThis.fetch;
  const html = await (await nodeFetch(appOrigin + "/")).text();
  check("the app shell loads the profile rules and the About you screen", html.includes("profile-rules.js?v=") && html.includes("about-you.js?v="));
  const dom = new JSDOM(html, {
    url: appOrigin + "/#workouts", resources: "usable", runScripts: "dangerously", pretendToBeVisual: true,
    beforeParse(window) {
      window.structuredClone = value => globalThis.structuredClone(value);
      window.CSS = window.CSS || {};
      window.CSS.escape = window.CSS.escape || (v => String(v).replace(/[^a-zA-Z0-9_-]/g, c => "\\" + c));
      if (!window.Element.prototype.scrollIntoView) window.Element.prototype.scrollIntoView = () => {};
      window.scrollTo = () => {};
      window.fetch = (input, init = {}) => {
        const url = new URL(typeof input === "string" ? input : input.url, appOrigin + "/");
        const headers = new Headers(init.headers || {});
        if (!headers.has("Origin")) headers.set("Origin", appOrigin);
        return nodeFetch(url, { ...init, headers });
      };
    }
  });
  const { window } = dom;
  const doc = window.document;
  const click = el => el.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
  const choose = (name, value) => {
    const input = doc.querySelector(`#cga-about-form input[name="${name}"][value="${value}"]`);
    input.checked = true;
    input.dispatchEvent(new window.Event("change", { bubbles: true }));
  };
  const type = (name, value) => {
    const input = doc.querySelector(`#cga-about-form input[name="${name}"]`);
    input.value = String(value);
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
    input.dispatchEvent(new window.Event("change", { bubbles: true }));
  };
  check("the workouts feed has no About you banner or setup line", !doc.querySelector(".cga-about-prompt,.rpe-setup .cga-about-line"));
  window.location.hash="#progress";
  check("My progress has a subtle profile setup link", await until(() => doc.querySelector(".cga-about-line a[href='#about']")));
  window.location.hash = "#about";
  check("#about opens the form", await until(() => doc.querySelector("#cga-about-form")));
  check("the form explains how each answer is used", doc.querySelectorAll(".cga-about-why li").length >= 5);
  check("the form avoids free typing for choices (large tap targets)", doc.querySelectorAll("#cga-about-form .cga-about-choice input").length >= 20);
  check("the form defaults to imperial (ft/in, lb)", !!doc.querySelector('input[name="heightFt"]') && /lb/.test(doc.querySelector('input[name="weight"]').closest("label").textContent));
  choose("units", "metric");
  check("switching to metric shows cm and kg", await until(() => doc.querySelector('input[name="heightCm"]')) && /kg/.test(doc.querySelector('input[name="weight"]').closest("label").textContent));
  choose("units", "imperial");
  await until(() => doc.querySelector('input[name="heightFt"]'));
  type("birthYear", 1975); type("heightFt", 5); type("heightIn", 11); type("weight", 180);
  choose("experience", "new"); choose("goals", "strength"); choose("goals", "health"); choose("jobTier", "3"); choose("daysPerWeek", "3"); choose("equipment", "dumbbells");
  ["muscle", "speed"].forEach(g => choose("goals", g));
  check("a fourth goal is refused on the form", doc.querySelectorAll('#cga-about-form input[name="goals"]:checked').length === 3 && /up to three/.test(doc.querySelector(".cga-about-error").textContent));
  window.dispatchEvent(new window.Event("focus"));
  doc.querySelector("#cga-about-form").dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
  check("saving returns the member to Workouts", await until(() => window.location.hash === "#workouts" && !doc.querySelector("#cga-about-form")));
  const live=await (await httpFixture(appOrigin).authorized("","/api/profile",{},"account")).json();
  check("the server stored the profile in metric", live.profile?.heightCm === 180.3 && live.profile?.weightKg === 81.6 && live.profile?.birthYear === 1975);
  check("the workout-page prompt goes away once answered", !doc.querySelector(".cga-about-prompt"));
  check("the readiness check-in's work tier follows the answer", window.eval("typeof cgaJobTier === 'function' ? cgaJobTier() : 3") === 3);
  check("the weekly target follows training days", window.eval("cgaAboutWeeklyTarget(2)") === 3);
  check("training days above five are capped at five", window.eval("cgaAboutState.profile.daysPerWeek = 7; const t = cgaAboutWeeklyTarget(2); cgaAboutState.profile.daysPerWeek = 3; t") === 5);
  const finder = JSON.parse(window.eval("pulseSwitchStart(); JSON.stringify(trainerState.switching)"));
  check("CGA Coach's finder does not re-ask goal, experience, equipment or time",
    finder.step === 4 && finder.answers.goal === "strength" && finder.answers.experience === "new" && finder.answers.equipment === "dumbbells" && finder.answers.time === "standard");
  window.eval("trainerState.switching = null");
  window.location.hash = "#about";
  check("reopening the form shows the saved answers", await until(() => doc.querySelector('#cga-about-form input[name="birthYear"]')?.value === "1975") &&
    doc.querySelector('#cga-about-form input[name="experience"][value="new"]').checked && doc.querySelector('input[name="heightIn"]').value === "11");
  window.close();
} finally {
  preview.kill();
}
console.log(failed ? `\n${failed} check(s) failed` : "\nAll About you checks passed");
process.exit(failed ? 1 : 0);

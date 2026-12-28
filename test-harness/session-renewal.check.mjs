import {memberFixture} from "./member-context-fixture.mjs";
// Sliding session renewal checks (v37, Item A).
//
// Spins up the REAL built worker (same in-memory D1 pattern as
// members.check.mjs) and proves the session cookie now renews on use:
//  (a) sign-in is unchanged — one Set-Cookie, Jason's value still the
//      HMAC of "jason", full Max-Age, the usual flags;
//  (b) an ordinary response to a request carrying a VALID session
//      re-issues the session cookie with a fresh full Max-Age (the
//      sliding renewal), on both a page and the journal API;
//  (c) no cookie, or an invalid one, earns no Set-Cookie at all — the
//      fail-closed sign-in redirect is untouched;
//  (d) a member's program-selection cookie renews alongside the
//      session on ordinary responses, the selection response itself is
//      left exactly as it was, and a selection the member no longer
//      holds is NOT renewed;
//  (e) the gateway host never renews (it runs no app);
//  (f) the journal validator now accepts the RPE circuit day's key
//      ("0-4") and still rejects out-of-range keys ("0-5").
//
// Run: node session-renewal.check.mjs   (exit code 0 = all checks passed)
import { createHmac } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";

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
const RPE_PIN = "rpe-test-pin";
const SECRET = "renewal-test-secret";
const hmac = value => createHmac("sha256", SECRET).update(value).digest("base64url");
const MAX_AGE = "Max-Age=34560000";

const database = new DatabaseSync(":memory:");

// Member IDs are random (Batch 3): look a created member up by display name.
const idOf = name => database.prepare("SELECT user_id FROM accounts WHERE display_name = ? ORDER BY created_at DESC LIMIT 1").get(name)?.user_id;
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

const HOST = "app.cgaathletics.fit";
const contextFixture=memberFixture((path,init)=>worker.fetch(new Request("https://"+HOST+path,init),env),"https://"+HOST);
function call(path, { method = "GET", cookie, form, json, host = HOST } = {}) {
  const headers = new Headers();
  if (cookie) headers.set("Cookie", cookie);
  let body;
  if (form) { headers.set("Content-Type", "application/x-www-form-urlencoded"); body = new URLSearchParams(form); }
  if (json) { headers.set("Content-Type", "application/json"); headers.set("Origin", `https://${host}`); body = JSON.stringify(json); }
  if(path==="/api/journal"&&cookie&&host===HOST)return contextFixture.journal(cookie,{method,headers,body});
  return worker.fetch(new Request(`https://${host}${path}`, { method, headers, body, redirect: "manual" }), env);
}
const cookiesOf = response => response.headers.getSetCookie();
const sessionRenewal = response => cookiesOf(response).find(cookie => cookie.startsWith("triphasic_session="));
const programRenewal = response => cookiesOf(response).find(cookie => cookie.startsWith("triphasic_program="));
const flagsOk = cookie => ["Path=/", "HttpOnly", "Secure", "SameSite=Lax", MAX_AGE].every(flag => cookie.includes(flag));

try {
  // (a) sign-in unchanged
  const signin = await call("/signin", { method: "POST", form: { pin: JASON_PIN } });
  const signinCookies = cookiesOf(signin);
  check("(a) sign-in still sets exactly one cookie: Jason's HMAC session, full Max-Age, usual flags",
    signin.status === 303 && signinCookies.length === 1 &&
    signinCookies[0].startsWith(`triphasic_session=${hmac("jason")};`) && flagsOk(signinCookies[0]),
    signinCookies[0] ?? "none");
  const jasonCookie = `triphasic_session=${hmac("jason")}`;

  // (b) renewal on ordinary responses
  const home = await call("/", { cookie: jasonCookie });
  check("(b) the app page renews a valid session with a fresh full Max-Age",
    home.status === 200 && sessionRenewal(home)?.startsWith(`${jasonCookie};`) && flagsOk(sessionRenewal(home)) &&
    programRenewal(home) === undefined,
    sessionRenewal(home) ?? "none");
  const journal = await call("/api/journal", { cookie: jasonCookie });
  check("(b) the journal API renews a valid session the same way",
    journal.status === 200 && sessionRenewal(journal)?.startsWith(`${jasonCookie};`) && flagsOk(sessionRenewal(journal)));

  // (c) absent / invalid sessions get nothing
  const anon = await call("/");
  check("(c) a request with no session is redirected and sets no cookie",
    anon.status === 302 && cookiesOf(anon).length === 0);
  const bogus = await call("/", { cookie: "triphasic_session=not-a-real-session" });
  check("(c) an invalid session is redirected and sets no cookie",
    bogus.status === 302 && cookiesOf(bogus).length === 0);
  const wrongPin = await call("/signin", { method: "POST", form: { pin: "000000" } });
  check("(c) a wrong PIN still fails closed with no cookie",
    wrongPin.status === 401 && cookiesOf(wrongPin).length === 0);

  // (d) the member's program cookie rides the same renewal
  const created = await (await call("/members", { method: "POST", cookie: jasonCookie,
    form: { action: "create", adult: "1", name: "Ren Tester" } })).text();
  const memberPin = created.match(/<strong>(\d{6})<\/strong>/)?.[1];
  await call("/members", { method: "POST", cookie: jasonCookie,
    form: { action: "grant", user_id: idOf("Ren Tester"), program: "athlete" } });
  const memberSignin = await call("/signin", { method: "POST", form: { pin: memberPin } });
  // The grant gave her a fresh session value (a new program asks for the
  // PIN once — Jason, 2026-12-14), so the cookie is what sign-in issued.
  const memberCookie = (cookiesOf(memberSignin)[0] ?? "").split(";")[0];
  const picker = await (await call("/", { cookie: memberCookie })).text();
  check("(d) the two-program member signs in with her own session and lands on the picker",
    memberSignin.status === 303 && memberCookie.startsWith("triphasic_session=") &&
    memberCookie !== `triphasic_session=${hmac(idOf("Ren Tester"))}` && flagsOk(cookiesOf(memberSignin)[0]) &&
    picker.includes('href="/programs?p=athlete"'));
  const fixture=memberFixture((path,init)=>worker.fetch(new Request("https://"+HOST+path,init),env),"https://"+HOST);
  const selection = await fixture.select(memberCookie,"athlete");
  const selectionCookies = cookiesOf(selection);
  const programCookie = `triphasic_program=athlete.${hmac("program:" + idOf("Ren Tester") + ":athlete")}`;
  check("(d) the selection response is untouched by renewal — exactly its own program cookie",
    selection.status === 303 && selectionCookies.length === 1 &&
    selectionCookies[0].startsWith(`${programCookie};`) && flagsOk(selectionCookies[0]),
    selectionCookies.join(" | ") || "none");
  const memberHome = await call("/", { cookie: `${memberCookie}; ${programCookie}` });
  check("(d) an ordinary member response renews BOTH the session and the program cookie",
    memberHome.status === 200 &&
    sessionRenewal(memberHome)?.startsWith(`${memberCookie};`) && flagsOk(sessionRenewal(memberHome)) &&
    programRenewal(memberHome)?.startsWith(`${programCookie};`) && flagsOk(programRenewal(memberHome)));
  await call("/members", { method: "POST", cookie: jasonCookie,
    form: { action: "revoke", user_id: idOf("Ren Tester"), program: "athlete" } });
  const staleHome = await call("/", { cookie: `${memberCookie}; ${programCookie}` });
  check("(d) a revoked selection is not renewed — only the session is",
    sessionRenewal(staleHome) !== undefined && programRenewal(staleHome) === undefined);

  // (e) the gateway host never renews
  const gateway = await call("/", { cookie: jasonCookie, host: "cgaathletics.fit" });
  check("(e) the gateway host sets no cookie even for a valid session",
    cookiesOf(gateway).length === 0);

  // (f) the circuit day's journal key
  const rpeSignin = await call("/signin", { method: "POST", form: { pin: RPE_PIN } });
  const rpeCookie = cookiesOf(rpeSignin)[0].split(";")[0];
  const patchOk = await call("/api/journal", { method: "PATCH", cookie: rpeCookie,
    json: { sessions: { "0-4": { sets: {}, finished: "2026-12-05T15:00:00.000Z" } } } });
  const patchBad = await call("/api/journal", { method: "PATCH", cookie: rpeCookie,
    json: { sessions: { "0-5": { sets: {}, finished: "2026-12-05T15:00:00.000Z" } } } });
  const rpeJournal = await (await call("/api/journal", { cookie: rpeCookie })).json();
  check("(f) the circuit day's key (0-4) is accepted and stored",
    patchOk.status === 200 && !!rpeJournal.sessions?.["0-4"]);
  check("(f) an out-of-range key (0-5) is still rejected",
    patchBad.status === 400 || !rpeJournal.sessions?.["0-5"]);
} finally {
  // nothing to tear down — the worker and database are in-process
}

const failed = results.filter(result => !result.pass);
console.log(`\n${results.length - failed.length}/${results.length} session-renewal checks passed.`);
if (failed.length) process.exit(1);
console.log("PASS  session renewal: sign-in unchanged, valid sessions slide on pages and the API, absent/invalid sessions get nothing, the program cookie renews only while held, the gateway stays cookieless, and the journal takes the circuit day's key.");

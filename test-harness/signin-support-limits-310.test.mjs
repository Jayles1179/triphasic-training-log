// Issue #310: sign-in and support limits.
// Runs the REAL built Worker against an in-memory D1 with synthetic .test
// accounts. Covers:
//  1. the app sign-in route shares the web per-source limit; misses on either
//     route count together (fails on main 485c31f0: the app route had no
//     per-source limit and 60 of 60 attempts were answered normally);
//  2. ten wrong passwords for a victim's email do not lock the member out,
//     while the guesser's own source stays limited;
//  3. public support has a per-source limit and refuses cross-site browser
//     posts; real messages under the limit still work signed-out, signed-in
//     and for an age-held account;
//  4. limiter keys store no raw IP, and a limiter database error does not
//     block a correct sign-in;
//  5. the 429 text is identical for an existing and a nonexistent email.
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";

const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
// node --test runs files in parallel: never rebuild here. The workflows build first.
const workerSource = await readFile(SOURCE_DIR + "dist/server/index.js", "utf8");
const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"));
const schema = await readFile(SOURCE_DIR + "drizzle/0000_training_logs.sql", "utf8");

const database = new DatabaseSync(":memory:");
database.exec(schema);
const env = {
  DB: { prepare(sql) {
    const statement = database.prepare(sql);
    const wrap = values => ({
      first: async () => statement.get(...values) ?? null,
      run: async () => statement.run(...values),
      all: async () => ({ results: statement.all(...values) })
    });
    return { bind: (...values) => wrap(values), ...wrap([]) };
  } },
  APP_PIN: "jason-310-pin",
  SESSION_SECRET: "issue-310-test-secret"
};
const APP = "https://app.cgaathletics.fit";
const APEX = "https://cgaathletics.fit";
const CAP = "capacitor://localhost";

async function call(path, { host = APP, method = "POST", token, ip, origin, headers = {}, form, body } = {}) {
  const h = new Headers(headers);
  if (ip) h.set("CF-Connecting-IP", ip);
  if (origin) h.set("Origin", origin);
  if (token) h.set("Authorization", "Bearer " + token);
  let payload;
  if (form) { payload = new URLSearchParams(form).toString(); h.set("Content-Type", "application/x-www-form-urlencoded"); }
  else if (body !== undefined) { payload = JSON.stringify(body); h.set("Content-Type", "application/json"); }
  const response = await worker.fetch(new Request(host + path, { method, headers: h, body: payload }), env);
  const text = await response.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* html */ }
  return { status: response.status, headers: response.headers, text, data };
}
async function register(email, password) {
  const age = await call("/api/app/age-eligibility", { body: { eligible: true } });
  assert.equal(age.status, 200);
  const reg = await call("/api/app/register", { body: { email, password, name: "Synthetic 310", ageEligibilityToken: age.data.token } });
  assert.equal(reg.status, 201, "synthetic registration failed: " + reg.text.slice(0, 120));
  return reg.data;
}
const appLogin = (email, password, ip, extra = {}) => call("/api/app/login", { ip, origin: CAP, body: { email, password }, ...extra });
const webEmailSignin = (email, password, ip, extra = {}) => call("/signin", { ip, form: { email, password }, ...extra });
const supportCount = contact => database.prepare("SELECT COUNT(*) AS n FROM support_requests WHERE contact = ?").get(contact).n;

const member = await register("member310@example.test", "correct-pass-310");

test("app sign-in has the web per-source limit and misses on both routes count together", async () => {
  // 1a. Ten wrong app-route attempts across many accounts from one source:
  // the 11th is refused, and a correct password from that same source is
  // refused too. Old code answered all of these normally (401 / 200).
  const guesser = "203.0.113.10";
  for (let i = 0; i < 10; i++) {
    const res = await appLogin(`stranger${i}@example.test`, "wrong-pass-310", guesser);
    assert.equal(res.status, 401, `app miss ${i + 1} should be 401`);
  }
  const eleventh = await appLogin("stranger10@example.test", "wrong-pass-310", guesser);
  assert.equal(eleventh.status, 429, "the 11th app attempt from one source must be 429");
  assert.equal(eleventh.headers.get("retry-after"), "900");
  assert.equal((await appLogin(member.account.email, "correct-pass-310", guesser)).status, 429);

  // 1b. Five app misses and five web misses from the same source add up to
  // the limit: both routes then answer 429 for a correct password.
  const shared = "203.0.113.11";
  for (let i = 0; i < 5; i++) assert.equal((await appLogin(`mix${i}@example.test`, "wrong-pass-310", shared)).status, 401);
  for (let i = 0; i < 5; i++) assert.equal((await webEmailSignin(`mix${i}@example.test`, "wrong-pass-310", shared)).status, 401);
  assert.equal((await webEmailSignin("member310@example.test", "correct-pass-310", shared)).status, 429,
    "web sign-in must count the five app-route misses from the same source");
  assert.equal((await appLogin("member310@example.test", "correct-pass-310", shared)).status, 429,
    "app sign-in must count the five web-route misses from the same source");

  // 1c. Another source is not affected and a correct password signs in.
  const clean = "203.0.113.12";
  const appOk = await appLogin("member310@example.test", "correct-pass-310", clean);
  assert.equal(appOk.status, 200);
  assert.ok(appOk.data?.token);
  const webOk = await webEmailSignin("member310@example.test", "correct-pass-310", clean);
  assert.equal(webOk.status, 303);
});

test("ten wrong passwords for a victim's email do not lock the member out; the guesser stays limited", async () => {
  // 2a. Guessing on the app route. Old code set app_logins.locked_until after
  // ten wrong passwords, so the member's correct password got 429.
  const victim = await register("victim310@example.test", "victim-correct-310");
  const appGuesser = "203.0.113.20";
  for (let i = 0; i < 10; i++) {
    assert.equal((await appLogin("victim310@example.test", "wrong-pass-310", appGuesser)).status, 401);
  }
  const memberSource = "203.0.113.21";
  const memberApp = await appLogin("victim310@example.test", "victim-correct-310", memberSource);
  assert.equal(memberApp.status, 200, "the member's correct app password must still sign in while another source guesses");
  assert.equal(memberApp.data?.token, victim.token);
  assert.equal((await webEmailSignin("victim310@example.test", "victim-correct-310", memberSource)).status, 303,
    "the member's correct web password must still sign in while another source guesses");
  // The guesser's own source is still stopped.
  assert.equal((await appLogin("victim310@example.test", "victim-correct-310", appGuesser)).status, 429,
    "the guessing source must not get unlimited tries");
  assert.equal((await webEmailSignin("victim310@example.test", "victim-correct-310", appGuesser)).status, 429);

  // 2b. Guessing on the web route must not lock the member out of the app.
  const victim2 = await register("victim310b@example.test", "victim2-correct-310");
  const webGuesser = "203.0.113.22";
  for (let i = 0; i < 10; i++) {
    assert.equal((await webEmailSignin("victim310b@example.test", "wrong-pass-310", webGuesser)).status, 401);
  }
  const memberApp2 = await appLogin("victim310b@example.test", "victim2-correct-310", "203.0.113.23");
  assert.equal(memberApp2.status, 200, "web-route guessing for an email must not lock the app sign-in");
  assert.equal(memberApp2.data?.token, victim2.token);

  // 2c. The limit message does not reveal whether an email has an account.
  const existing = await appLogin("victim310@example.test", "wrong-pass-310", appGuesser);
  const missing = await appLogin("no-such-account-310@example.test", "wrong-pass-310", appGuesser);
  assert.equal(existing.status, 429);
  assert.equal(missing.status, 429);
  assert.equal(existing.data?.error, missing.data?.error, "429 text must be the same for existing and nonexistent emails");
  assert.ok(!String(existing.data?.error ?? "").includes("victim310"), "429 text must not name the email");
  const webExisting = await webEmailSignin("victim310@example.test", "wrong-pass-310", webGuesser);
  const webMissing = await webEmailSignin("no-such-account-310@example.test", "wrong-pass-310", webGuesser);
  assert.equal(webExisting.status, 429);
  assert.equal(webMissing.status, 429);
});

test("support refuses cross-site posts and limits one source; real messages still work", async () => {
  // 3a. Cross-site browser posts: another website's Origin, a cross-site
  // Sec-Fetch-Site on the public form, and a cross-site app API call with no
  // Origin (the old route only checked Origin).
  const publicPost = (ip, extra = {}) => call("/support", { host: APEX, ip, form: { contact: "cross310@example.test", topic: "other", message: "cross-site attempt" }, ...extra });
  const evilOrigin = await publicPost("203.0.113.30", { origin: "https://evil.example" });
  assert.equal(evilOrigin.status, 403);
  const evilFetchSite = await publicPost("203.0.113.30", { headers: { "Sec-Fetch-Site": "cross-site" } });
  assert.equal(evilFetchSite.status, 403);
  assert.equal(supportCount("cross310@example.test"), 0, "refused cross-site posts must not be stored");
  const appCrossSite = await call("/api/app/support", { ip: "203.0.113.30", headers: { "Sec-Fetch-Site": "cross-site" }, body: { contact: "cross310@example.test", topic: "other", message: "cross-site app attempt" } });
  assert.equal(appCrossSite.status, 403);
  assert.equal(supportCount("cross310@example.test"), 0);

  // 3b. One source can store ten messages in the window; the 11th is 429.
  // Old code stored all 200 posts of 3,900 characters from one source.
  const flood = "203.0.113.31";
  for (let i = 0; i < 10; i++) {
    const res = await call("/support", { host: APEX, ip: flood, form: { contact: "flood310@example.test", topic: "other", message: `Flood message number ${i}` } });
    assert.equal(res.status, 303, `support message ${i + 1} under the limit should be accepted`);
  }
  const eleventh = await call("/support", { host: APEX, ip: flood, form: { contact: "flood310@example.test", topic: "other", message: "Flood message number 11" } });
  assert.equal(eleventh.status, 429, "the 11th support message from one source must be 429");
  assert.ok(Number(eleventh.headers.get("retry-after")) > 0);
  assert.equal(supportCount("flood310@example.test"), 10, "the refused message must not be stored");

  // 3c. Real messages under the limit still work: signed-out, signed-in and
  // an age-held account.
  const signedOut = await call("/support", { host: APEX, ip: "203.0.113.32", form: { contact: "public310@example.test", topic: "account", message: "Signed-out question" } });
  assert.equal(signedOut.status, 303);
  assert.equal(supportCount("public310@example.test"), 1);
  const signedIn = await call("/api/app/support", { ip: "203.0.113.33", origin: CAP, token: member.token, body: { contact: "member310@example.test", topic: "training", message: "Signed-in question" } });
  assert.equal(signedIn.status, 200);
  assert.equal(signedIn.data?.ok, true);
  const kid = await register("kid310@example.test", "kid-pass-310");
  const kidAssess = await call("/api/app/assessment", { token: kid.token, body: { answers: { birthYear: new Date().getFullYear() - 15, experience: "intermediate", goals: ["everyday"], equipment: "full_gym", daysPerWeek: 3, minutes: 45, limitations: ["none"], jobTier: 2, sleepHours: 7, stress: "moderate", readiness: 7 } } });
  assert.equal(kidAssess.data?.underage, true, "synthetic age-held fixture must be on hold");
  const held = await call("/api/app/support", { ip: "203.0.113.34", origin: CAP, token: kid.token, body: { contact: "kid310@example.test", topic: "account", message: "Age-held question" } });
  assert.equal(held.status, 200, "an age-held account keeps support access under the limit");
  assert.equal(held.data?.ok, true);
});

test("limiter keys store no raw IP, and a limiter database error does not block a correct sign-in", async () => {
  // The limiter table is shared by sign-in and support; create it here so the
  // check reports an assertion rather than a missing table on old code.
  database.prepare(`CREATE TABLE IF NOT EXISTS signin_attempts (
    client_key TEXT PRIMARY KEY, window_start INTEGER NOT NULL, failures INTEGER NOT NULL)`).run();
  const rows = database.prepare("SELECT client_key FROM signin_attempts").all();
  assert.ok(rows.length >= 1);
  for (const ip of ["203.0.113.10", "203.0.113.11", "203.0.113.20", "203.0.113.21", "203.0.113.22", "203.0.113.30", "203.0.113.31"]) {
    assert.ok(rows.every(row => !String(row.client_key).includes(ip)), "raw IP found in limiter key: " + ip);
  }
  // A D1 error on the limiter table must not block a correct password.
  const brokenEnv = {
    ...env,
    DB: { prepare(sql) {
      if (/signin_attempts/.test(sql)) {
        return {
          bind: () => ({
            first: async () => { throw new Error("synthetic limiter D1 failure"); },
            run: async () => { throw new Error("synthetic limiter D1 failure"); },
            all: async () => { throw new Error("synthetic limiter D1 failure"); }
          }),
          first: async () => { throw new Error("synthetic limiter D1 failure"); },
          run: async () => { throw new Error("synthetic limiter D1 failure"); },
          all: async () => { throw new Error("synthetic limiter D1 failure"); }
        };
      }
      return env.DB.prepare(sql);
    } }
  };
  const brokenAccount = await register("limiter-error310@example.test", "correct-pass-310");
  const appResp = await worker.fetch(new Request(APP + "/api/app/login", { method: "POST",
    headers: { "Content-Type": "application/json", Origin: CAP, "CF-Connecting-IP": "203.0.113.40" },
    body: JSON.stringify({ email: "limiter-error310@example.test", password: "correct-pass-310" }) }), brokenEnv);
  assert.equal(appResp.status, 200, "app sign-in must still work when the limiter table errors");
  assert.equal((await appResp.json()).token, brokenAccount.token);
  const webResp = await worker.fetch(new Request(APP + "/signin", { method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded", "CF-Connecting-IP": "203.0.113.40" },
    body: new URLSearchParams({ email: "limiter-error310@example.test", password: "correct-pass-310" }) }), brokenEnv);
  assert.equal(webResp.status, 303, "web email sign-in must still work when the limiter table errors");
});

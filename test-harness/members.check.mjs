import {memberFixture} from "./member-context-fixture.mjs";
// Member-account (account station) checks.
//
// Spins up the REAL built worker with its own in-memory D1 and proves:
//  (a) the station gate: signed-out /members redirects to /signin, and
//      Megan's, the RPE demo account's, and any member's /members is 404
//      — only Jason's session opens it;
//  (b) issuing: Jason creates a member from a name; the page shows a
//      fresh 6-digit PIN once; the database stores only its HMAC (the
//      same derivation family as the session cookie, "pin:"-prefixed),
//      never the PIN itself;
//  (c) the member's life: sign-in with the issued PIN (cookie = HMAC of
//      the member id), the RPE shell and program, a journal that round-
//      trips and stays invisible to Jason, Megan and the RPE demo
//      account — and theirs to the member;
//  (d) name collisions: a member named "Jason" gets a suffixed id, and
//      signing in with that member's PIN lands on the member account,
//      never on Jason's;
//  (e) PIN hygiene: several issued PINs are all distinct and none equals
//      a fixed account's PIN;
//  (f) reissue: New PIN kills the old PIN and the new one signs in;
//  (g) disable/enable: disabling blocks sign-in AND an already-issued
//      session cookie; enabling restores sign-in;
//  (h) the survey loop closes: a member's /api/feedback submission shows
//      on Jason's station page under the member's id;
//  (i) the program picker: the create form offers RPE (default) and
//      Athlete; an athlete member's row stores program "athlete", the
//      station list names the Athlete template, sign-in lands on the
//      athlete shell and module, and the journal is the member's own.
//  (j) entitlements at the station: creation records the first program
//      as an entitlement row; each member row carries grant/revoke
//      toggles per registry program, and the row lists the held set.
//      (The member-side lifecycle — picker, journals, migration — is
//      covered by entitlements.check.mjs.)
//
// Run: node members.check.mjs   (exit code 0 = all checks passed)
import { createServer } from "node:http";
import { createHmac } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { Readable } from "node:stream";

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
const SECRET = "members-test-secret";
const hmac = value => createHmac("sha256", SECRET).update(value).digest("base64url");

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
const PORT = 8796;
const origin = "http://127.0.0.1:" + PORT;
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
await new Promise(resolve => server.listen(PORT, "127.0.0.1", resolve));

async function signin(pin) {
  const response = await fetch(origin + "/signin", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ pin }),
    redirect: "manual"
  });
  return { status: response.status, cookie: (response.headers.get("set-cookie") ?? "").split(";")[0] };
}
const getMembers = cookie => fetch(origin + "/members", { headers: { Cookie: cookie }, redirect: "manual" });
const postMembers = (cookie, fields) => fetch(origin + "/members", {
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: cookie },
  body: new URLSearchParams(fields),
  redirect: "manual"
});
const fixture=memberFixture((path,init)=>fetch(origin+path,init),origin);
const getJournal = cookie => fixture.journal(cookie).then(r=>r.json());
const patchJournal = (cookie, body) => fixture.journal(cookie, {
  method: "PATCH",
  headers: { Origin: origin, "Content-Type": "application/json", Cookie: cookie },
  body: JSON.stringify(body)
});
const issuedPin = html => html.match(/<strong>(\d{6})<\/strong>/)?.[1] ?? null;

try {
  const jason = await signin(JASON_PIN);
  const megan = await signin(MEGAN_PIN);
  const rpe = await signin(RPE_PIN);
  check("(a) the fixed accounts still sign in as before",
    jason.status === 303 && jason.cookie === "triphasic_session=" + hmac("jason"));

  const signedOut = await fetch(origin + "/members", { redirect: "manual" });
  check("(a) signed-out /members redirects to /signin",
    signedOut.status === 302 && (signedOut.headers.get("location") ?? "").includes("/signin"));
  check("(a) Megan's /members is 404", (await getMembers(megan.cookie)).status === 404);
  check("(a) the RPE demo account's /members is 404", (await getMembers(rpe.cookie)).status === 404);

  const station = await (await getMembers(jason.cookie)).text();
  check("(a) Jason's station opens with the create form",
    station.includes("Members") && station.includes('name="action" value="create"') &&
    station.includes("No member accounts yet."));
  check("(a) the create form requires an adult confirmation (Issue #294)",
    station.includes('name="adult"') && station.includes("I confirm this person is 18 or older"));
  const beforeNoAdult = database.prepare("SELECT COUNT(*) AS n FROM accounts").get().n;
  const refusedAdult = await (await postMembers(jason.cookie, { action: "create", name: "No Adult" })).text();
  check("(a) creating a member without the adult confirmation is refused and stores nothing",
    refusedAdult.includes("Confirm the person is 18 or older") &&
    !database.prepare("SELECT 1 FROM accounts WHERE display_name = ?").get("No Adult") &&
    database.prepare("SELECT COUNT(*) AS n FROM accounts").get().n === beforeNoAdult);

  const created = await (await postMembers(jason.cookie, { action: "create", adult: "1", name: "Sam Carter" })).text();
  const samPin = issuedPin(created);
  check("(b) creating Sam Carter shows a fresh 6-digit PIN once", !!samPin, samPin ?? "none shown");
  check("(b) the member is listed with a slug id",
    created.includes("Sam Carter") && created.includes(idOf("Sam Carter")));
  check("(b) the internal member ID is random, not derived from the name",
    /^m-[0-9a-f]{12}$/.test(idOf("Sam Carter") ?? "") && !/sam|carter/i.test(idOf("Sam Carter")));
  const samRow = database.prepare("SELECT * FROM accounts WHERE user_id = '" + idOf("Sam Carter") + "'").get();
  check("(b) the database stores the PIN's HMAC, never the PIN",
    !!samRow && samRow.pin_hash === hmac("pin:" + samPin) && samRow.pin_hash !== samPin &&
    samRow.session_hash === hmac(idOf("Sam Carter")) && samRow.program === "rpe" && samRow.disabled === 0);
  check("(b) the new member records the adult confirmation server-side",
    samRow.age_eligible === 1 && !!samRow.adult_attested_at);

  const sam = await signin(samPin);
  check("(c) the member signs in; the cookie is HMAC of the member id",
    sam.status === 303 && sam.cookie === "triphasic_session=" + hmac(idOf("Sam Carter")));
  const samShell = await (await fetch(origin + "/", { headers: { Cookie: sam.cookie } })).text();
  check("(c) the member's shell is the RPE template",
    new RegExp('name="journal-account" content="' + idOf("Sam Carter") + '"').test(samShell) &&
    /name="program-id" content="rpe"/.test(samShell) &&
    /<script src="program-rpe\.js" defer>/.test(samShell) &&
    samShell.includes("RPE") && samShell.includes("TRAINING"));
  check("(c) a member's own /members is 404", (await getMembers(sam.cookie)).status === 404);
  check("(c) the member's journal starts empty",
    JSON.stringify(await getJournal(sam.cookie)) === JSON.stringify({ sessions: {}, conditioning: {} }));
  check("(c) the member's journal write round-trips",
    (await patchJournal(sam.cookie, { sessions: { "0-0": { note: "sam was here" } } })).status === 200 &&
    (await getJournal(sam.cookie)).sessions["0-0"].note === "sam was here");
  check("(c) Jason's journal never shows the member's data",
    JSON.stringify(await getJournal(jason.cookie)) === JSON.stringify({ sessions: {}, conditioning: {} }));
  check("(c) the RPE demo journal never shows the member's data",
    JSON.stringify(await getJournal(rpe.cookie)) === JSON.stringify({ sessions: {}, conditioning: {} }));

  const namesake = await (await postMembers(jason.cookie, { action: "create", adult: "1", name: "Jason" })).text();
  const namesakePin = issuedPin(namesake);
  const namesakeSession = await signin(namesakePin);
  check("(d) a member named Jason gets a suffixed id and lands on the member account",
    !!namesakePin && namesakePin !== JASON_PIN && namesakeSession.status === 303 &&
    namesakeSession.cookie === "triphasic_session=" + hmac(idOf("Jason")) &&
    namesakeSession.cookie !== jason.cookie);

  const morePins = [];
  for (const name of ["Alex One", "Blair Two", "Casey Three"]) {
    morePins.push(issuedPin(await (await postMembers(jason.cookie, { action: "create", adult: "1", name })).text()));
  }
  const allPins = [samPin, namesakePin, ...morePins];
  check("(e) every issued PIN is distinct and none equals a fixed account's PIN",
    allPins.every(Boolean) && new Set(allPins).size === allPins.length &&
    !allPins.includes(JASON_PIN) && !allPins.includes(MEGAN_PIN) && !allPins.includes(RPE_PIN));

  const reissued = await (await postMembers(jason.cookie, { action: "newpin", user_id: idOf("Sam Carter") })).text();
  const samPin2 = issuedPin(reissued);
  check("(f) New PIN shows a fresh PIN", !!samPin2 && samPin2 !== samPin);
  check("(f) the old PIN no longer signs in", (await signin(samPin)).status === 401);
  const sam2 = await signin(samPin2);
  check("(f) renewal (New PIN) ends the old session — the member enters the new PIN once",
    (await getJournal(sam.cookie)).error === "Sign-in required");
  check("(f) the new PIN signs in to the same account and journal",
    sam2.status === 303 && sam2.cookie !== sam.cookie &&
    (await getJournal(sam2.cookie)).sessions["0-0"].note === "sam was here");

  await postMembers(jason.cookie, { action: "disable", user_id: idOf("Sam Carter") });
  check("(g) a disabled member cannot sign in", (await signin(samPin2)).status === 401);
  check("(g) a disabled member's existing session is dead too",
    (await fetch(origin + "/api/journal", { headers: { Cookie: sam2.cookie } })).status === 401);
  await postMembers(jason.cookie, { action: "enable", user_id: idOf("Sam Carter") });
  check("(g) re-enabling restores sign-in", (await signin(samPin2)).status === 303);

  const sam3 = await signin(samPin2);
  await fetch(origin + "/api/feedback", {
    method: "POST",
    headers: { Origin: origin, "Content-Type": "application/json", Cookie: sam3.cookie },
    body: JSON.stringify({ answers: { feel: "Smooth", rest: "Too long" }, opinion: "Rest felt long on squats" })
  });
  const stationAfter = await (await getMembers(jason.cookie)).text();
  check("(h) the member's survey answer shows on the station under the member's id",
    stationAfter.includes(idOf("Sam Carter")) && stationAfter.includes("Rest felt long on squats") &&
    stationAfter.includes("Feel: Smooth"));

  check("(i) the create form offers the program picker with RPE as the default",
    station.includes('name="program" value="rpe" checked') &&
    station.includes('name="program" value="athlete"'));
  const athleteCreated = await (await postMembers(jason.cookie,
    { action: "create", adult: "1", name: "Pat Athlete", program: "athlete" })).text();
  const patPin = issuedPin(athleteCreated);
  check("(i) creating an athlete member shows a fresh PIN once", !!patPin, patPin ?? "none shown");
  const patRow = database.prepare("SELECT * FROM accounts WHERE user_id = '" + idOf("Pat Athlete") + "'").get();
  check("(i) the athlete member's row stores program athlete",
    !!patRow && patRow.program === "athlete" && patRow.pin_hash === hmac("pin:" + patPin));
  check("(i) the station list names the member's program",
    athleteCreated.includes("Pat Athlete") && athleteCreated.includes("Athlete template") &&
    athleteCreated.includes("RPE template"));
  const pat = await signin(patPin);
  check("(i) the athlete member signs in with the member cookie",
    pat.status === 303 && pat.cookie === "triphasic_session=" + hmac(idOf("Pat Athlete")));
  const patShell = await (await fetch(origin + "/", { headers: { Cookie: pat.cookie } })).text();
  check("(i) the athlete member's shell is the Athlete template",
    new RegExp('name="journal-account" content="' + idOf("Pat Athlete") + '"').test(patShell) &&
    /name="program-id" content="athlete"/.test(patShell) &&
    /<script src="program-athlete\.js" defer>/.test(patShell) &&
    patShell.includes("ATHLETE") && patShell.includes("TRAINING"));
  check("(i) the athlete member's journal starts empty",
    JSON.stringify(await getJournal(pat.cookie)) === JSON.stringify({ sessions: {}, conditioning: {} }));
  check("(i) the athlete member's journal write round-trips",
    (await patchJournal(pat.cookie, { sessions: { "0-0": { note: "pat was here" } } })).status === 200 &&
    (await getJournal(pat.cookie)).sessions["0-0"].note === "pat was here");
  check("(i) the RPE member's journal never shows the athlete member's data",
    (await getJournal(sam2.cookie)).sessions["0-0"].note === "sam was here");
  const bogus = await (await postMembers(jason.cookie,
    { action: "create", adult: "1", name: "Default Dan", program: "nonsense" })).text();
  const danRow = database.prepare("SELECT * FROM accounts WHERE user_id = '" + idOf("Default Dan") + "'").get();
  check("(i) an unrecognized program value falls back to the RPE default",
    !!danRow && danRow.program === "rpe" && !!issuedPin(bogus));

  // (j) Entitlements at the station: creating a member records their
  // first program as an entitlement row, and each member row carries a
  // grant/revoke toggle per registry program.
  const samGrants = () => database.prepare(
    "SELECT program FROM entitlements WHERE user_id = '" + idOf("Sam Carter") + "' ORDER BY program").all()
    .map(row => row.program);
  check("(j) creating a member records the first program as an entitlement",
    JSON.stringify(samGrants()) === JSON.stringify(["rpe"]));
  const stationToggles = await (await getMembers(jason.cookie)).text();
  check("(j) the member row offers a revoke for the held program and a grant for the other",
    stationToggles.includes('value="revoke"') && stationToggles.includes("Revoke RPE Training") &&
    stationToggles.includes('value="grant"') && stationToggles.includes("Grant Athlete") &&
    stationToggles.includes("programs: RPE Training"));
  const granted = await (await postMembers(jason.cookie,
    { action: "grant", user_id: idOf("Sam Carter"), program: "athlete" })).text();
  check("(j) granting a second program records the entitlement and the row lists both",
    JSON.stringify(samGrants()) === JSON.stringify(["athlete", "rpe"]) &&
    granted.includes("programs: RPE Training · Athlete") && granted.includes("Revoke Athlete"));
  const revoked = await (await postMembers(jason.cookie,
    { action: "revoke", user_id: idOf("Sam Carter"), program: "athlete" })).text();
  check("(j) revoking removes the entitlement and the toggle flips back to grant",
    JSON.stringify(samGrants()) === JSON.stringify(["rpe"]) &&
    revoked.includes("Grant Athlete") && revoked.includes("programs: RPE Training"));
  const bogusGrant = await (await postMembers(jason.cookie,
    { action: "grant", user_id: idOf("Sam Carter"), program: "nonsense" })).text();
  check("(j) a grant for an unregistered program changes nothing",
    JSON.stringify(samGrants()) === JSON.stringify(["rpe"]) &&
    bogusGrant.includes("isn't on the list"));
} finally {
  server.close();
}

const failed = results.filter(result => !result.pass);
console.log(`\n${results.length - failed.length}/${results.length} member-account checks passed`);
if (failed.length) process.exit(1);

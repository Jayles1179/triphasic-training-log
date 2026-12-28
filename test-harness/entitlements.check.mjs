import {memberFixture} from "./member-context-fixture.mjs";
// Member-entitlement (per-program unlock) checks.
//
// Spins up the REAL built worker with its own in-memory D1 and proves:
//  (a) migration: a member created BEFORE entitlements existed (an
//      accounts row and a journal row, no entitlements table) keeps
//      everything — the first request backfills their home program as
//      their entitlement, their shell is the plain single-program
//      shell, and their journal row survives byte for byte;
//  (b) the picker: a member granted a second program lands on "Your
//      programs", picks one (signed selection cookie, no PIN re-entry),
//      and gets that program's shell and its own fresh journal, keyed
//      apart from the home program's journal — which stays untouched;
//  (c) authorization: a selection naming a program the member does not
//      hold — tampered HMAC, or a validly signed cookie for an
//      ungranted program — never opens that program: the picker (or
//      the member's one held program) answers instead, and the journal
//      API refuses while no program is resolved;
//  (d) revoke / re-grant: revoking the program the member is inside
//      ends that access on the next request (their other program
//      answers; the revoked program's data is never served), and
//      re-granting restores the journal exactly as it was left;
//  (e) revoking the LAST program: sign-in still works, "/" serves the
//      plain no-programs page (not an error), the journal API refuses,
//      and a later grant brings the member's history back;
//  (f) home symmetry: a member whose first program is Athlete keeps
//      the bare-id journal for Athlete and a suffixed one for RPE;
//  (g) the fixed accounts are untouched: Jason's /programs folds back
//      to "/", and a single-program member's shell ignores even a
//      validly signed selection cookie for another program.
//
// Run: node entitlements.check.mjs   (exit code 0 = all checks passed)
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
const SECRET = "entitlements-test-secret";
const hmac = value => createHmac("sha256", SECRET).update(value).digest("base64url");
const canonical = value => JSON.stringify(value, (key, entry) =>
  entry !== null && typeof entry === "object" && !Array.isArray(entry)
    ? Object.fromEntries(Object.entries(entry).sort(([a], [b]) => a < b ? -1 : 1)) : entry);

const database = new DatabaseSync(":memory:");

// Member IDs are random (Batch 3): look a created member up by display name.
const idOf = name => database.prepare("SELECT user_id FROM accounts WHERE display_name = ? ORDER BY created_at DESC LIMIT 1").get(name)?.user_id;
database.exec(schema);
// The pre-entitlement world: the accounts table exactly as the station
// created it before this build (no entitlements table anywhere), one
// member whose home program is RPE, and the journal from their first
// session — tonight's workout, stamps and all.
database.exec(`CREATE TABLE accounts (
  user_id TEXT PRIMARY KEY, pin_hash TEXT NOT NULL, session_hash TEXT NOT NULL,
  program TEXT NOT NULL, display_name TEXT NOT NULL,
  created_at TEXT NOT NULL, disabled INTEGER NOT NULL DEFAULT 0)`);
const COUSIN_PIN = "246810";
const COUSIN_JOURNAL = JSON.stringify({
  sessions: { "0-0": {
    sets: { "back-squat": { "1": { load: "135", value: "5", rpe: "7", done: true } } },
    readiness: 8, band: "high", anchor: "squat", block: 1, blockWeek: 1,
    computedScore: 24, computedBand: "high", avgRpe: 7,
    note: "first session — felt strong", duration: "42",
    finished: "2026-12-04T01:20:00.000Z"
  } },
  conditioning: {},
  program: "rpe", programVersion: "v6"
});
database.prepare(`INSERT INTO accounts
  (user_id, pin_hash, session_hash, program, display_name, created_at, disabled)
  VALUES (?, ?, ?, ?, ?, ?, 0)`)
  .run("chris-cousin", hmac("pin:" + COUSIN_PIN), hmac("chris-cousin"),
    "rpe", "Chris Cousin", "2026-12-03T22:00:00.000Z");
database.prepare("INSERT INTO training_logs (user_id, data) VALUES (?, ?)")
  .run("chris-cousin", COUSIN_JOURNAL);
// A disabled legacy member: migration must leave them exactly as they are.
database.prepare(`INSERT INTO accounts
  (user_id, pin_hash, session_hash, program, display_name, created_at, disabled)
  VALUES (?, ?, ?, ?, ?, ?, 1)`)
  .run("former-member", hmac("pin:135791"), hmac("former-member"), "athlete", "Former Member", "2026-12-02T22:00:00.000Z");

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
  APP_PIN: JASON_PIN, MEGAN_PIN: "megan-test-pin", RPE_PIN: "rpe-test-pin", SESSION_SECRET: SECRET
};
const PORT = 8798;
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
const postMembers = (cookie, fields) => fetch(origin + "/members", {
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: cookie },
  body: new URLSearchParams(fields),
  redirect: "manual"
});
const getRoot = (cookie, programCookie = "") => fetch(origin + "/", {
  headers: { Cookie: programCookie ? `${cookie}; ${programCookie}` : cookie }, redirect: "manual"
});
const fixture=memberFixture((path,init)=>fetch(origin+path,init),origin);
const cookieFor=(cookie,programCookie)=>programCookie?`${cookie}; ${programCookie}`:cookie;
const getJournal = (cookie, programCookie = "") => fixture.journal(cookieFor(cookie,programCookie));
const patchJournal = (cookie, programCookie, body) => fixture.journal(cookieFor(cookie,programCookie), {
  method: "PATCH",
  headers: { Origin: origin, "Content-Type": "application/json",
    Cookie: programCookie ? `${cookie}; ${programCookie}` : cookie },
  body: JSON.stringify(body)
});
const selectProgram = (cookie,program)=>fixture.select(cookie,program);
const rawRow = userId => database.prepare("SELECT data FROM training_logs WHERE user_id = ?")
  .get(userId)?.data ?? null;
const grantsOf = userId => database.prepare(
  "SELECT program FROM entitlements WHERE user_id = ? ORDER BY program").all(userId)
  .map(row => row.program);
const programCookieFor = (userId, program) =>
  `triphasic_program=${program}.${hmac(`program:${userId}:${program}`)}`;

try {
  const jason = await signin(JASON_PIN);

  // (a) Migration: the pre-entitlement member keeps everything.
  let cousin = await signin(COUSIN_PIN);
  check("(a) the pre-entitlement member still signs in with the same cookie",
    cousin.status === 303 && cousin.cookie === "triphasic_session=" + hmac("chris-cousin"));
  // Every-program access (mandate priority 6, 2026-12-19): a legacy PIN
  // member who holds a program is moved onto every current AND future
  // program, with no PIN re-entry, and their journal stays exactly as stored.
  const ALL = ["alloy","athlete","cobalt","conjugate","essentials","functional","furnace","ignition","rpe","tut"];
  check("(a) the first request grants the legacy PIN member every program",
    JSON.stringify(grantsOf("chris-cousin")) === JSON.stringify(ALL));
  await signin("135791");
  check("(a) a disabled legacy member is not widened",
    JSON.stringify(grantsOf("former-member")) === JSON.stringify(["athlete"]) &&
    database.prepare("SELECT all_access FROM accounts WHERE user_id = ?").get("former-member").all_access === 0);
  check("(a) the legacy member is marked every-program (new programs included)",
    database.prepare("SELECT all_access FROM accounts WHERE user_id = ?").get("chris-cousin").all_access === 1);
  check("(a) the home program and its bare-id journal key are unchanged",
    database.prepare("SELECT program FROM accounts WHERE user_id = ?").get("chris-cousin").program === "rpe");
  const legacyPicker = await getRoot(cousin.cookie);
  const legacyPickerText = await legacyPicker.text();
  check("(a) the same session (no PIN re-entry) now opens the full program library",
    legacyPicker.status === 200 && legacyPickerText.includes("every CGA program") && legacyPickerText.includes('href="/programs?p=cobalt"'));
  const legacyHome = await selectProgram(cousin.cookie, "rpe");
  const legacyHomeCookie = (legacyHome.headers.get("set-cookie") ?? "").split(";")[0];
  check("(a) the migrated journal is served exactly as stored",
    canonical(await (await getJournal(cousin.cookie, legacyHomeCookie)).json()) === canonical(JSON.parse(COUSIN_JOURNAL)));
  check("(a) the stored journal row is untouched by the migration",
    rawRow("chris-cousin") === COUSIN_JOURNAL);
  // A future template reaches every-program members automatically.
  database.prepare("DELETE FROM entitlements WHERE user_id = ? AND program = ?").run("chris-cousin", "cobalt");
  await (await fetch(origin + "/members", { headers: { Cookie: jason.cookie } })).text();
  await postMembers(jason.cookie, { action: "enable", user_id: "chris-cousin" });
  check("(a) a program missing from an every-program member is restored by the sync",
    grantsOf("chris-cousin").includes("cobalt"));
  const station = await (await fetch(origin + "/members", { headers: { Cookie: jason.cookie } })).text();
  check("(a) the station shows the member as every program, new programs included",
    station.includes("every program (new programs included)"));
  const ops = await (await fetch(origin + "/api/ops/access-check", { headers: { Cookie: jason.cookie } })).json();
  check("(a) the live access check reports the migration in aggregate, nothing missing",
    ops.allAccessColumn === true && ops.programs === ALL.length && ops.everyProgramMissingATemplate === 0 && ops.everyProgramMembers === 1 && !JSON.stringify(ops).includes("chris"), JSON.stringify(ops));
  check("(a) members cannot read the access check",
    (await fetch(origin + "/api/ops/access-check", { headers: { Cookie: cousin.cookie } })).status === 403);
  // Revoking ends every-program access, so revocations are never undone.
  for (const program of ALL.filter(id => id !== "rpe"))
    await postMembers(jason.cookie, { action: "revoke", user_id: "chris-cousin", program });
  check("(a) a revocation ends every-program access and sticks",
    JSON.stringify(grantsOf("chris-cousin")) === JSON.stringify(["rpe"]) &&
    database.prepare("SELECT all_access FROM accounts WHERE user_id = ?").get("chris-cousin").all_access === 0);
  const cousinShell = await (await getRoot(cousin.cookie)).text();
  check("(a) back to one program, the member's shell is the plain single-program RPE shell",
    /name="journal-account" content="chris-cousin"/.test(cousinShell) &&
    /name="program-id" content="rpe"/.test(cousinShell) &&
    !cousinShell.includes("My programs") && !cousinShell.includes("/programs"));

  // (b) Grant a second program: picker, selection, isolated journal.
  await postMembers(jason.cookie, { action: "grant", user_id: "chris-cousin", program: "athlete" });
  check("(b) the grant records the second entitlement",
    JSON.stringify(grantsOf("chris-cousin")) === JSON.stringify(["athlete", "rpe"]));
  // A new program asks for the PIN once (Jason, 2026-12-14).
  check("(b) a new program ends the old session — the member enters the PIN once",
    (await getJournal(cousin.cookie)).status === 401);
  cousin = await signin(COUSIN_PIN);
  check("(b) the same PIN signs in again with a fresh session",
    cousin.status === 303 && cousin.cookie !== "triphasic_session=" + hmac("chris-cousin"));
  const pickerResponse = await getRoot(cousin.cookie);
  const picker = await pickerResponse.text();
  check("(b) with two programs and no selection, '/' serves the picker",
    pickerResponse.status === 200 && picker.includes("Your programs") &&
    picker.includes("RPE Training") && picker.includes("Athlete") &&
    picker.includes('href="/programs?p=rpe"') && picker.includes('href="/programs?p=athlete"'));
  check("(b) the journal refuses while no program is chosen",
    (await getJournal(cousin.cookie)).status === 403);
  const badSelect = await selectProgram(cousin.cookie, "furnace");
  check("(b) selecting an unregistered program sets no cookie and returns to the picker",
    [302, 303].includes(badSelect.status) &&
    (badSelect.headers.get("location") ?? "").includes("/programs") &&
    !(badSelect.headers.get("set-cookie") ?? "").includes("triphasic_program"));
  const pick = await selectProgram(cousin.cookie, "athlete");
  const pickCookie = (pick.headers.get("set-cookie") ?? "").split(";")[0];
  check("(b) selecting Athlete sets the signed selection cookie and lands on '/'",
    pick.status === 303 && (pick.headers.get("location") ?? "").endsWith("/") &&
    pickCookie === programCookieFor("chris-cousin", "athlete"));
  const athleteShell = await (await getRoot(cousin.cookie, pickCookie)).text();
  check("(b) the Athlete shell carries the suffixed journal id and the My programs link",
    /name="program-id" content="athlete"/.test(athleteShell) &&
    /name="journal-account" content="chris-cousin:athlete"/.test(athleteShell) &&
    athleteShell.includes("My programs") && athleteShell.includes('href="/programs"'));
  check("(b) the second program's journal starts empty",
    JSON.stringify(await (await getJournal(cousin.cookie, pickCookie)).json()) ===
    JSON.stringify({ sessions: {}, conditioning: {} }));
  check("(b) the Athlete journal write round-trips under its own row",
    (await patchJournal(cousin.cookie, pickCookie, { sessions: { "0-0": { note: "athlete day" } } })).status === 200 &&
    (await (await getJournal(cousin.cookie, pickCookie)).json()).sessions["0-0"].note === "athlete day" &&
    rawRow("chris-cousin:athlete") !== null);
  check("(b) the home journal row is still byte for byte tonight's journal",
    rawRow("chris-cousin") === COUSIN_JOURNAL);
  const backPick = await selectProgram(cousin.cookie, "rpe");
  const backCookie = (backPick.headers.get("set-cookie") ?? "").split(";")[0];
  const rpeShell = await (await getRoot(cousin.cookie, backCookie)).text();
  check("(b) switching back needs no PIN and lands on the RPE shell with the bare journal id",
    /name="program-id" content="rpe"/.test(rpeShell) &&
    /name="journal-account" content="chris-cousin"/.test(rpeShell) &&
    canonical(await (await getJournal(cousin.cookie, backCookie)).json()) === canonical(JSON.parse(COUSIN_JOURNAL)));

  // (c) Authorization: selections for unheld programs never open them.
  const tampered = await getRoot(cousin.cookie, "triphasic_program=athlete.forgedproof");
  check("(c) a tampered selection cookie falls back to the picker",
    (await tampered.text()).includes("Your programs") &&
    (await getJournal(cousin.cookie, "triphasic_program=athlete.forgedproof")).status === 403);
  await postMembers(jason.cookie, { action: "revoke", user_id: "chris-cousin", program: "athlete" });
  const stale = await getRoot(cousin.cookie, programCookieFor("chris-cousin", "athlete"));
  const staleShell = await stale.text();
  check("(c) a validly signed selection for a just-revoked program no longer opens it",
    /name="program-id" content="rpe"/.test(staleShell) && !staleShell.includes("My programs"));
  check("(c) the journal then serves the held program, never the revoked one",
    canonical(await (await getJournal(cousin.cookie, programCookieFor("chris-cousin", "athlete"))).json()) ===
    canonical(JSON.parse(COUSIN_JOURNAL)));

  // (d) Re-grant restores the revoked program's journal exactly.
  await postMembers(jason.cookie, { action: "grant", user_id: "chris-cousin", program: "athlete" });
  cousin = await signin(COUSIN_PIN);
  const restored = await (await getJournal(cousin.cookie, programCookieFor("chris-cousin", "athlete"))).json();
  check("(d) re-granting restores the revoked program's journal as it was left",
    restored.sessions["0-0"].note === "athlete day" &&
    rawRow("chris-cousin") === COUSIN_JOURNAL);

  // (e) Revoking the last program: a plain page, not an error.
  await postMembers(jason.cookie, { action: "revoke", user_id: "chris-cousin", program: "athlete" });
  await postMembers(jason.cookie, { action: "revoke", user_id: "chris-cousin", program: "rpe" });
  check("(e) both revocations leave the account with no entitlements",
    JSON.stringify(grantsOf("chris-cousin")) === JSON.stringify([]));
  const noPrograms = await getRoot(cousin.cookie);
  check("(e) '/' serves the no-programs page with a 200, not an error",
    noPrograms.status === 200 && (await noPrograms.text()).includes("No programs yet"));
  check("(e) the journal refuses with no program granted",
    (await getJournal(cousin.cookie)).status === 403);
  check("(e) the member can still sign in — the PIN was never the problem",
    (await signin(COUSIN_PIN)).status === 303);
  await postMembers(jason.cookie, { action: "grant", user_id: "chris-cousin", program: "rpe" });
  cousin = await signin(COUSIN_PIN);
  check("(e) granting a program back restores the member's history whole",
    canonical(await (await getJournal(cousin.cookie)).json()) === canonical(JSON.parse(COUSIN_JOURNAL)) &&
    rawRow("chris-cousin") === COUSIN_JOURNAL);

  // (f) Home symmetry: an Athlete-first member's bare row is Athlete's.
  const created = await (await postMembers(jason.cookie,
    { action: "create", adult: "1", name: "Pat Second", program: "athlete" })).text();
  const patPin = created.match(/<strong>(\d{6})<\/strong>/)?.[1];
  let pat = await signin(patPin);
  check("(f) the Athlete-first member writes under the bare account id",
    (await patchJournal(pat.cookie, "", { sessions: { "0-0": { note: "pat athlete" } } })).status === 200 &&
    rawRow(idOf("Pat Second")) !== null && rawRow(idOf("Pat Second") + ":rpe") === null);
  await postMembers(jason.cookie, { action: "grant", user_id: idOf("Pat Second"), program: "rpe" });
  pat = await signin(patPin);
  const patRpeShell = await (await getRoot(pat.cookie, programCookieFor(idOf("Pat Second"), "rpe"))).text();
  check("(f) their granted RPE journal is the suffixed row, starting empty",
    new RegExp('name="journal-account" content="' + idOf("Pat Second") + ':rpe"').test(patRpeShell) &&
    JSON.stringify(await (await getJournal(pat.cookie, programCookieFor(idOf("Pat Second"), "rpe"))).json()) ===
    JSON.stringify({ sessions: {}, conditioning: {} }));
  check("(f) their Athlete journal is untouched under the bare id",
    (await (await getJournal(pat.cookie, programCookieFor(idOf("Pat Second"), "athlete"))).json())
      .sessions["0-0"].note === "pat athlete");

  // (g) Fixed accounts and single-program members are untouched.
  const jasonPicker = await fetch(origin + "/programs", { headers: { Cookie: jason.cookie }, redirect: "manual" });
  check("(g) Jason's /programs folds straight back to the app",
    [302, 303].includes(jasonPicker.status) && (jasonPicker.headers.get("location") ?? "").endsWith("/"));
  const soloCreated = await (await postMembers(jason.cookie, { action: "create", adult: "1", name: "Solo One" })).text();
  const soloPin = soloCreated.match(/<strong>(\d{6})<\/strong>/)?.[1];
  const solo = await signin(soloPin);
  const soloShell = await (await getRoot(solo.cookie, programCookieFor(idOf("Solo One"), "athlete"))).text();
  check("(g) a single-program member ignores even a signed selection for another program",
    /name="program-id" content="rpe"/.test(soloShell) && !soloShell.includes("My programs"));
} finally {
  server.close();
}

const failed = results.filter(result => !result.pass);
console.log(`\n${results.length - failed.length}/${results.length} entitlement checks passed`);
if (failed.length) process.exit(1);

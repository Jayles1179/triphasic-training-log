import {memberFixture} from "./member-context-fixture.mjs";
// Stay signed in (Jason, 2026-12-14): a member enters the PIN once and is
// not asked again until their service is renewed (New PIN) or they are
// given a new program. Spins up the REAL built worker with its own
// in-memory D1 and proves:
//  (a) sign-in issues a 400-day session cookie (the longest a browser
//      keeps one), renewed on every visit by the existing sliding renewal;
//  (b) the reported bug: opening /signin — the website's "Members — enter
//      with your PIN" door, or a bookmark / Home Screen icon saved from
//      it — with a good session goes straight into the app (303 to "/"),
//      for a member and for the fixed RPE account; signed out, a bad
//      cookie, or a disabled member still get the PIN form;
//  (c) repeat visits over the life of the session never ask again, and
//      unrelated station actions (screening, revoking another program,
//      a duplicate grant) keep the member signed in;
//  (d) a new program ends the session on purpose: the old cookie is
//      refused, /signin shows the PIN form, the member's same PIN signs
//      in once, and the new program is there;
//  (e) renewal (New PIN) ends the session on purpose: the old cookie and
//      the old PIN are refused, the new PIN signs in once to the same
//      journal, and from then on /signin goes straight in again.
//
// Run: node stay-signed-in.check.mjs   (exit code 0 = all checks passed)
import { createServer } from "node:http";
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

const JASON_PIN = "jason-test-pin", MEGAN_PIN = "megan-test-pin", RPE_PIN = "rpe-test-pin";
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
  APP_PIN: JASON_PIN, MEGAN_PIN, RPE_PIN, SESSION_SECRET: "stay-signed-in-secret"
};
const PORT = 8824, origin = "http://127.0.0.1:" + PORT;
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
await new Promise(resolve => server.listen(PORT, "127.0.0.1", resolve));

async function signin(pin) {
  const response = await fetch(origin + "/signin", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ pin }), redirect: "manual"
  });
  const setCookie = response.headers.get("set-cookie") ?? "";
  return { status: response.status, setCookie, cookie: setCookie.split(";")[0] };
}
// What a member sees when they open the website's Members door.
async function openDoor(cookie) {
  const response = await fetch(origin + "/signin", { headers: cookie ? { Cookie: cookie } : {}, redirect: "manual" });
  const text = await response.text();
  return { status: response.status, location: response.headers.get("location") ?? "",
    askedForPin: response.status === 200 && text.includes('name="pin"') };
}
const goesStraightIn = door => door.status === 303 && door.location === "/" && !door.askedForPin;
const fixture=memberFixture((path,init)=>fetch(origin+path,init),origin);
const journalStatus = cookie => fixture.journal(cookie).then(r=>r.status);
const postMembers = (cookie, fields) => fetch(origin + "/members", {
  method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: cookie },
  body: new URLSearchParams(fields), redirect: "manual"
}).then(r => r.text());
const issuedPin = html => html.match(/<strong>(\d{6})<\/strong>/)?.[1] ?? null;
const grantsOf = id => database.prepare("SELECT program FROM entitlements WHERE user_id = ? ORDER BY program")
  .all(id).map(row => row.program);

try {
  const jason = await signin(JASON_PIN);
  const pin = issuedPin(await postMembers(jason.cookie, { action: "create", adult: "1", name: "Chris Cousin", program: "rpe" }));
  check("a member (RPE template) is created with a PIN", !!pin);

  // (a)
  const first = await signin(pin);
  check("(a) the member enters the PIN once and gets a 400-day session cookie",
    first.status === 303 && /Max-Age=34560000/.test(first.setCookie) && /HttpOnly; Secure; SameSite=Lax; Path=\//.test(first.setCookie));
  const home = await fetch(origin + "/", { headers: { Cookie: first.cookie }, redirect: "manual" });
  check("(a) every visit renews the session for another 400 days",
    home.status === 200 && (home.headers.get("set-cookie") ?? "").includes(`${first.cookie}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=34560000`));

  // (b) the reported bug
  check("(b) opening the Members door while signed in goes straight into the app — no PIN",
    goesStraightIn(await openDoor(first.cookie)));
  const rpe = await signin(RPE_PIN);
  check("(b) the same for the fixed RPE account",
    goesStraightIn(await openDoor(rpe.cookie)));
  check("(b) signed out, the door still asks for the PIN", (await openDoor("")).askedForPin);
  check("(b) a forged or stale cookie still gets the PIN form",
    (await openDoor("triphasic_session=not-a-real-session")).askedForPin);

  // (c)
  let straightIn = 0;
  for (let visit = 0; visit < 10; visit++) if (goesStraightIn(await openDoor(first.cookie))) straightIn++;
  check("(c) ten more visits through the door — never asked for the PIN", straightIn === 10, `${straightIn}/10`);
  await postMembers(jason.cookie, { action: "screenclear", user_id: idOf("Chris Cousin") });
  await postMembers(jason.cookie, { action: "grant", user_id: idOf("Chris Cousin"), program: "rpe" }); // already held
  check("(c) coach clearance and a duplicate grant keep the member signed in",
    goesStraightIn(await openDoor(first.cookie)) && await journalStatus(first.cookie) === 200);

  // (d) a new program
  const grantNotice = await postMembers(jason.cookie, { action: "grant", user_id: idOf("Chris Cousin"), program: "athlete" });
  check("(d) the station says the member enters their PIN once for the new program",
    grantNotice.includes("enter their PIN once"));
  check("(d) a new program ends the old session — the old cookie is refused",
    await journalStatus(first.cookie) === 401);
  check("(d) and the Members door asks for the PIN", (await openDoor(first.cookie)).askedForPin);
  const second = await signin(pin);
  check("(d) the member's same PIN signs in once, with a fresh session",
    second.status === 303 && second.cookie !== first.cookie && /Max-Age=34560000/.test(second.setCookie));
  const picker = await (await fetch(origin + "/", { headers: { Cookie: second.cookie } })).text();
  check("(d) the new program is there", picker.includes("Your programs") && picker.includes("Athlete") &&
    JSON.stringify(grantsOf(idOf("Chris Cousin"))) === JSON.stringify(["athlete", "rpe"]));
  check("(d) from then on the door goes straight in again", goesStraightIn(await openDoor(second.cookie)));
  await postMembers(jason.cookie, { action: "revoke", user_id: idOf("Chris Cousin"), program: "athlete" });
  check("(c) revoking a program does not sign the member out",
    goesStraightIn(await openDoor(second.cookie)) && await journalStatus(second.cookie) === 200);

  // (e) renewal
  const renewal = await postMembers(jason.cookie, { action: "newpin", user_id: idOf("Chris Cousin") });
  const newPin = issuedPin(renewal);
  check("(e) renewal (New PIN) issues a fresh PIN and says it is entered once",
    !!newPin && newPin !== pin && renewal.includes("enter this one once"));
  check("(e) the old session is refused and the door asks for the PIN",
    await journalStatus(second.cookie) === 401 && (await openDoor(second.cookie)).askedForPin);
  check("(e) the old PIN no longer works", (await signin(pin)).status === 401);
  const third = await signin(newPin);
  check("(e) the new PIN signs in once to the same journal",
    third.status === 303 && third.cookie !== second.cookie && await journalStatus(third.cookie) === 200);
  check("(e) and from then on the door goes straight in", goesStraightIn(await openDoor(third.cookie)));

  await postMembers(jason.cookie, { action: "disable", user_id: idOf("Chris Cousin") });
  check("a disabled member is signed out and the door asks for the PIN",
    await journalStatus(third.cookie) === 401 && (await openDoor(third.cookie)).askedForPin);
} finally {
  server.close();
}

const failed = results.filter(r => !r.pass);
console.log(`\n${results.length - failed.length}/${results.length} stay-signed-in checks passed`);
process.exit(failed.length ? 1 : 0);

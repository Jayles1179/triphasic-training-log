import {memberFixture} from "./member-context-fixture.mjs";
// Program library checks (Jason, 2026-12-18).
//
// Spins up the REAL built worker with its own in-memory D1 and the real
// front-end modules in a vm, and proves:
//  (a) organization: every member template sits in exactly ONE category of
//      the shared catalog, with its level, weekly shape, length and
//      equipment stated;
//  (b) the finder: quickMatch points speed-and-agility goals to IGNITION
//      (gym, experienced) or Functional Performance, keeps new lifters on
//      Foundry Strength with the goal's programs as the next steps, and
//      refuses unanswered questions; the onboarding assessment knows the
//      new speed goal and offers two alternatives;
//  (c) every program: the station creates members with every program and
//      grants every program in one tap; the App Store assessment grants
//      every program and opens the latest recommendation;
//  (d) the picker is organized by category with the recommendation first,
//      a finder link and the plain-English guide; /programs/find works for
//      members and coach accounts and only navigates;
//  (e) the accountability loop: the momentum panel derives the live
//      weekly streak, this week's workouts and check-ins and the newest
//      personal records from the journal, hides load for capped members,
//      and the session recap names the records set that day;
//  (f) plain language: program descriptions carry none of the old jargon.
//
// Run: node program-library.check.mjs   (exit code 0 = all checks passed)
import { createServer } from "node:http";
import { createHmac } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { Readable } from "node:stream";
import vm from "node:vm";
import { loadStats, makeChecker, read } from "./stats-vm.mjs";

const { check, finish } = makeChecker();
const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
execFileSync("node", ["scripts/build.mjs"], { cwd: SOURCE_DIR, stdio: "inherit" });

// ---------- (a)/(b) the shared catalog and finder ----------
const matchContext = vm.createContext({});
vm.runInContext(read("onboarding-match.js") + "\nglobalThis.M = cgaProgramMatch;", matchContext);
const M = matchContext.M;
const MEMBER_IDS = ["rpe", "athlete", "furnace", "conjugate", "functional", "essentials", "alloy", "ignition", "cobalt", "tut"];
const placed = M.CATEGORIES.flatMap(category => category.programs);
check("(a) every member template is in exactly one category", MEMBER_IDS.every(id => placed.filter(p => p === id).length === 1) && placed.length === MEMBER_IDS.length, placed.join());
check("(a) every template states level, weekly shape, length and equipment",
  MEMBER_IDS.every(id => ["level", "week", "minutes", "equipment"].every(field => typeof M.DETAILS[id]?.[field] === "string" && M.DETAILS[id][field])));
check("(a) categories are goal-based and named plainly",
  M.CATEGORIES.map(category => category.name).join("|") === "Start Here|Strength & Muscle|Speed, Power & Sport|Conditioning & Fat Loss|Move Better");
const knownMember = {birthYear:new Date().getFullYear()-30, screening:{status:"cleared",coachCleared:false}, limitations:["none"]};
const q = answers => M.quickMatch(answers, knownMember);
check("the tempo program has one distinct customer name, with its internal id kept",
  M.PROGRAMS.tut.name === "PULSE" && M.GLOSSARY.some(term => term[0] === "PULSE") && M.GLOSSARY.some(term => term[0] === "CGA Coach"));

const speedGym = q({ goal: "speed", experience: "intermediate", equipment: "gym", time: "standard" });
check("(b) speed & agility with a gym and experience → IGNITION, then Athlete", speedGym.ok && speedGym.program === "ignition" && speedGym.alternatives.includes("athlete"), JSON.stringify(speedGym.alternatives));
const speedHome = q({ goal: "speed", experience: "intermediate", equipment: "dumbbells", time: "standard" });
check("(b) speed & agility without a barbell → Functional Performance, no gym-only alternative",
  speedHome.program === "functional" && speedHome.alternatives.join() === "essentials", speedHome.alternatives.join());
const speedNew = q({ goal: "speed", experience: "new", equipment: "gym", time: "standard" });
check("(b) a new lifter who wants speed starts on Foundry Strength with all-level alternatives only",
  speedNew.program === "essentials" && speedNew.alternatives.join() === "functional,tut", speedNew.alternatives.join());
check("(b) experienced strength, 4+ days in a gym → Tempered", q({ goal: "strength", experience: "advanced", equipment: "gym", time: "more" }).program === "conjugate");
check("(b) conditioning in short sessions → FURNACE", q({ goal: "conditioning", experience: "intermediate", equipment: "gym", time: "short" }).program === "furnace");
check("(b) build muscle with a gym → COBALT, PULSE next", (r => r.program === "cobalt" && r.alternatives[0] === "tut")(q({ goal: "muscle", experience: "intermediate", equipment: "gym", time: "standard" })));
check("(b) build muscle without a barbell → PULSE, no full-gym COBALT alternative", (r => r.program === "tut" && r.alternatives.join() === "functional")(q({ goal: "muscle", experience: "intermediate", equipment: "dumbbells", time: "standard" })));
check("(b) achy joints → PULSE", q({ goal: "joints", experience: "intermediate", equipment: "gym", time: "standard" }).program === "tut");
check("(b) every answer set returns one best fit and at most two eligible alternatives, never padded",
  M.FINDER.goal.every(([goal]) => M.FINDER.experience.every(([experience]) => M.FINDER.equipment.every(([equipment]) => M.FINDER.time.every(([time]) => {
    const r = q({ goal, experience, equipment, time });
    return r.ok && MEMBER_IDS.includes(r.program) && r.alternatives.length <= 2 && !r.alternatives.includes(r.program) && r.alternatives.every(id => MEMBER_IDS.includes(id) && M.eligibility(id, {goal, experience, equipment, time, ...knownMember}).ok);
  })))));
check("(b) beginner and no-gym alternatives never offer an ineligible program",
  [q({goal:"speed",experience:"new",equipment:"gym",time:"standard"}), q({goal:"muscle",experience:"new",equipment:"dumbbells",time:"standard"})]
    .every(r => r.ok && r.alternatives.every(id => ["essentials","functional","tut","furnace"].includes(id))) &&
  q({goal:"speed",experience:"new",equipment:"gym",time:"standard"}).alternatives.join() === "functional,tut" &&
  q({goal:"muscle",experience:"new",equipment:"dumbbells",time:"standard"}).program === "essentials");
const seniorPending = M.quickMatch({goal:"speed",experience:"advanced",equipment:"gym",time:"more"},
  {birthYear:new Date().getFullYear()-70, screening:{status:"pending_clearance",coachCleared:false}});
check("(b) 70+ with pending clearance never gets a high-demand primary or alternative",
  seniorPending.ok && ["essentials","functional","tut","furnace"].includes(seniorPending.program) &&
  seniorPending.alternatives.every(id => ["essentials","functional","tut","furnace"].includes(id)), JSON.stringify(seniorPending));
const minor = M.quickMatch({goal:"speed",experience:"intermediate",equipment:"gym",time:"standard"},
  {birthYear:new Date().getFullYear()-16, screening:{status:"cleared"}, limitations:["none"]});
check("(b) a known under-18 age is refused instead of returning a program", minor.ok === false && minor.program === null && minor.alternatives.length === 0);
check("(b) unanswered questions are refused", q({ goal: "speed" }).ok === false && q({ goal: "flying", experience: "new", equipment: "gym", time: "short" }).ok === false);
const base = { birthYear: 1990, experience: "intermediate", goals: ["speed"], equipment: "full_gym", daysPerWeek: 3, minutes: 45,
  limitations: ["none"], jobTier: 2, sleepHours: 7, stress: "moderate", readiness: 7 };
check("(b) the onboarding assessment accepts the speed goal", M.validate(base).ok);
const rec = M.recommend(base, 2026, {screening:{status:"cleared",coachCleared:false}});
check("(b) the assessment sends cleared speed goals to IGNITION and offers eligible alternatives",
  rec.program === "ignition" && rec.alternatives.join() === "athlete,functional", rec.alternatives.join());
const limitedRec = M.recommend({...base, limitations:["knee"]}, 2026, {screening:{status:"cleared",coachCleared:false}});
check("(b) a limitation keeps both primary and alternatives on all-level programs",
  limitedRec.program === "functional" && limitedRec.alternatives.every(id => ["essentials","functional","tut","furnace"].includes(id)), limitedRec.program + " " + limitedRec.alternatives.join());
check("(b) the adults-only rule is unchanged", M.recommend({ ...base, birthYear: 2012 }, 2026).underage === true);

// ---------- (c)/(d) the real worker ----------
const workerSource = await readFile(SOURCE_DIR + "dist/server/index.js", "utf8");
const { default: worker } = await import("data:text/javascript;base64," + Buffer.from(workerSource).toString("base64"));
const schema = await readFile(SOURCE_DIR + "drizzle/0000_training_logs.sql", "utf8");
const SECRET = "program-library-secret";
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
  APP_PIN: "jason-pin", MEGAN_PIN: "megan-pin", RPE_PIN: "rpe-pin", CGA_TEST_PIN: "test-pin", SESSION_SECRET: SECRET
};
const PORT = 8812;
const origin = "http://127.0.0.1:" + PORT;
const server = createServer(async (incoming, outgoing) => {
  try {
    const method = incoming.method;
    const body = method === "GET" || method === "HEAD" ? undefined : Readable.toWeb(incoming);
    const response = await worker.fetch(new Request(new URL(incoming.url, origin),
      { method, headers: new Headers(incoming.headers), body, duplex: "half" }), env);
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    outgoing.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) { outgoing.writeHead(500); outgoing.end(String(error)); }
});
await new Promise(resolve => server.listen(PORT, "127.0.0.1", resolve));
const signin = async pin => {
  const response = await fetch(origin + "/signin", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ pin }), redirect: "manual" });
  return (response.headers.get("set-cookie") ?? "").split(";")[0];
};
const get = (path, cookie) => fetch(origin + path, { headers: { Cookie: cookie }, redirect: "manual" });
const postMembers = (cookie, fields) => fetch(origin + "/members", { method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded", Cookie: cookie, Origin: origin }, body: new URLSearchParams(fields), redirect: "manual" });
const grantsOf = id => database.prepare("SELECT program FROM entitlements WHERE user_id = ? ORDER BY program").all(id).map(row => row.program);
const sorted = [...MEMBER_IDS].sort().join();

try {
  const jason = await signin("jason-pin");
  const station = await (await get("/members", jason)).text();
  check("(c) the station's create form offers every program, ticked by default", station.includes('name="all" value="1" checked'));
  const created = await (await postMembers(jason, { action: "create", adult: "1", name: "Sam Sprint", program: "ignition", all: "1" })).text();
  const pin = created.match(/<strong>(\d{6})<\/strong>/)?.[1];
  check("(c) a new member gets every program, with their starting program as home",
    grantsOf(idOf("Sam Sprint")).join() === sorted && database.prepare("SELECT program FROM accounts WHERE user_id = '" + idOf("Sam Sprint") + "'").get().program === "ignition");
  check("(c) the notice says every program", created.includes("with every program"));
  await postMembers(jason, { action: "create", adult: "1", name: "Pat One", program: "rpe" });
  check("(c) clearing the box still creates a one-program member", grantsOf(idOf("Pat One")).join() === "rpe");
  const pat = await signin(await (async () => {
    const reissue = await (await postMembers(jason, { action: "newpin", user_id: idOf("Pat One") })).text();
    return reissue.match(/<strong>(\d{6})<\/strong>/)[1];
  })());
  check("(c) the station offers 'Grant every program' to a member without them", (await (await get("/members", jason)).text()).includes('value="grantall"'));
  const granted = await (await postMembers(jason, { action: "grantall", user_id: idOf("Pat One") })).text();
  check("(c) 'Grant every program' grants all of them in one tap", grantsOf(idOf("Pat One")).join() === sorted && granted.includes("now has every program"));
  check("(c) like any new program, it asks for the PIN once", (await get("/", pat)).status !== 200);
  const again = await (await postMembers(jason, { action: "grantall", user_id: idOf("Pat One") })).text();
  check("(c) granting every program twice changes nothing", again.includes("already has every program"));

  const sam = await signin(pin);
  const picker = await (await get("/", sam)).text();
  check("(d) the picker lists the whole library under its categories",
    ["Start Here", "Strength &amp; Muscle", "Speed, Power &amp; Sport", "Conditioning &amp; Fat Loss", "Move Better"].every(name => picker.includes(`<h2>${name}</h2>`)));
  check("(d) the member's starting program comes first, marked recommended",
    picker.indexOf("RECOMMENDED FOR YOU") > -1 && picker.indexOf("RECOMMENDED FOR YOU") < picker.indexOf("<h2>Start Here</h2>") &&
    picker.slice(picker.indexOf("RECOMMENDED FOR YOU") - 200, picker.indexOf("RECOMMENDED FOR YOU")).includes('href="/programs?p=ignition"'));
  check("(d) every card states level, days and equipment", picker.includes("Beginner · 2 days + 1 optional · 15–30 min"));
  check("(d) the picker links the finder and the plain-English guide",
    picker.includes('href="/programs/find"') && picker.includes("Words you’ll see, in plain English") && picker.includes("RPE (effort score)"));
  check("(d) the picker says the member has every program", picker.includes("have every CGA program"));
  const finderForm = await (await get("/programs/find", sam)).text();
  check("(d) the finder asks four plain questions", ["What’s your main goal?", "How much lifting have you done?", "Where will you train?", "How much time do you have?"].every(text => finderForm.includes(text)) &&
    finderForm.includes('value="speed"'));
  const testCookie = await signin("test-pin");
  const testFinder = await (await get("/programs/find", testCookie)).text();
  const testSpeed = await (await get("/programs/find?goal=speed&experience=intermediate&equipment=gym&time=standard&limitations=none", testCookie)).text();
  check("(d) the fixed production preview account's finder result does not depend on a member screening state",
    testFinder.includes("Preview only — no profile is saved.") && testSpeed.includes("IGNITION") && testSpeed.includes("Athlete") &&
    !testSpeed.includes("Complete your safety screening before this program"));
  // Personalized intake: actual routing, private POST, account-scoped save, no grants.
  const fields = {units:"imperial",birthYear:"2003",heightFt:"6",heightIn:"1",weightLb:"200",pathway:"sport",sport:"football",goals:"sport",experience:"intermediate",jobTier:"1",equipment:"full_gym",daysPerWeek:"3",minutes:"60",limitations:"none"};
  const postProfile=(cookie,answers,requestOrigin=origin,referer)=>memberFixture((path,init)=>fetch(origin+path,init),origin).finder(cookie,answers,{headers:{Cookie:cookie,Origin:requestOrigin,"Content-Type":"application/x-www-form-urlencoded",...(referer?{Referer:referer}:{})}});
  const unscreenedFinder = await (await get("/programs/find?goal=speed&experience=intermediate&equipment=gym&time=standard", sam)).text();
  check("(d) an unscreened member's finder result stays on all-level programs and names the missing limitations answer",
    unscreenedFinder.includes("Your best fit") && !unscreenedFinder.includes('href="/programs?p=ignition"') && !unscreenedFinder.includes('href="/programs?p=athlete"') &&
    (unscreenedFinder.includes("Functional Performance") || unscreenedFinder.includes("Foundry Strength")) &&
    unscreenedFinder.includes("Limitations are not answered yet") && unscreenedFinder.includes('name="limitations"'));
  await postMembers(jason, { action: "screenclear", user_id: idOf("Sam Sprint") });
  const profileSaved = await (await postProfile(sam,fields)).text();
  check("(d) a cleared member with known limitations gets their individual match", profileSaved.includes("Your best fit") && profileSaved.includes('href="/programs?p=athlete"'));
  const finderResult = await (await get("/programs/find?goal=speed&experience=intermediate&equipment=gym&time=standard", sam)).text();
  check("(d) the finder answer links straight into the programs the member holds",
    finderResult.includes("Your best fit") && finderResult.includes('href="/programs?p=ignition"') && finderResult.includes('href="/programs?p=athlete"'));
  const before = grantsOf(idOf("Sam Sprint")).join();
  const posted = await fetch(origin + "/programs/find", { method: "POST", headers: { Cookie: sam }, redirect: "manual" });
  check("(d) the finder only navigates: POST is refused and nothing changes", posted.status === 405 && grantsOf(idOf("Sam Sprint")).join() === before);
  const coachFinder = await (await get("/programs/find?goal=speed&experience=new&equipment=gym&time=standard", jason)).text();
  check("(d) a coach account can preview the finder (cards read not switched on)", coachFinder.includes("Foundry Strength") && coachFinder.includes("Not switched on"));
  check("(d) signed-out visitors are sent to sign in", (await fetch(origin + "/programs/find", { redirect: "manual" })).status === 302);

  check("intake has private POST and demographic fields", finderForm.includes('action="/programs/profile-match"') && ["birthYear","heightFt","weightLb","pathway","sport","minutes","jobTier","limitations"].every(name=>finderForm.includes('name="'+name+'"')));
  const athleteCard=await (await postProfile(sam,fields)).text();
  check("college football profile leads to existing Athlete template", athleteCard.includes("Your best fit")&&athleteCard.includes('href="/programs?p=athlete"'));
  const saved = JSON.parse(database.prepare("SELECT profile FROM member_profiles WHERE user_id='" + idOf("Sam Sprint") + "'").get().profile);
  check("intake saves metric context and limitations on the signed-in profile, not entitlements",saved.pathway==="sport"&&saved.sport==="football"&&saved.weightKg===90.7&&saved.heightCm===185.4&&Array.isArray(saved.limitations)&&saved.limitations.includes("none")&&grantsOf(idOf("Sam Sprint")).join()===before);
  const updatedPicker=await (await get("/programs",sam)).text();
  check("program picker reflects the saved profile recommendation without switching the member", /href="\/programs\?p=athlete"><span class="badge">RECOMMENDED FOR YOU/.test(updatedPicker));
  const personal = await (await get("/programs/find?personal=1",sam)).text();
  check("saved profile can immediately regenerate its matching workout card", personal.includes("Your best fit")&&personal.includes('href="/programs?p=athlete"'));
  const busy={...fields,birthYear:"1980",pathway:"work",sport:"none",goals:"conditioning",jobTier:"3",equipment:"dumbbells",daysPerWeek:"2",minutes:"20"};
  const busyCard=await (await postProfile(jason,busy)).text();
  check("short, physically demanding life leads to FURNACE circuit; coach preview not saved", busyCard.includes("Your best fit")&&busyCard.includes("FURNACE")&&database.prepare("SELECT COUNT(*) AS n FROM member_profiles WHERE user_id='jason'").get().n===0);
  check("cross-origin and control preview profile submissions are refused",(await postProfile(sam,fields,"https://untrusted.example")).status===403&&(await postProfile(sam,fields,origin,origin+"/control/preview/rpe")).status===403);

  // (f) plain language in what members read first.
  const jargon = ["deploys the tier", "score the day", "multiplanar", "unilateral strength", "contrast pairs", "waved speed work", "AMRAP, EMOM", "intelligent coaching and adaptive"];
  const fixture=memberFixture((path,init)=>fetch(origin+path,init),origin);
  const selection=await fixture.select(sam,"furnace");
  check("(f) explicit program confirmation succeeds",selection.status===303);
  const shellText=await (await get("/",sam+"; "+(selection.headers.get("set-cookie")??"").split(";")[0])).text();
  check("(f) the picker, finder and program pages carry none of the old jargon", jargon.every(term => !picker.includes(term) && !finderResult.includes(term) && !shellText.includes(term)),
    jargon.filter(term => picker.includes(term) || shellText.includes(term)).join());
  check("(f) the program page explains the clock in plain words", shellText.includes("20 minutes on a strong day"));
  // The durable age hold now stays on this account; run it after the adult selection checks.
  const minor = await (await postProfile(sam,{...fields,birthYear:String(new Date().getFullYear()-16)})).text();
  check("minor intake does not recommend a workout or overwrite the saved profile",(minor.includes("Adults only")||minor.includes("adults 18"))&&!minor.includes("Your best fit")&&JSON.parse(database.prepare("SELECT profile FROM member_profiles WHERE user_id='" + idOf("Sam Sprint") + "'").get().profile).birthYear===2003&&database.prepare("SELECT underage FROM accounts WHERE user_id='" + idOf("Sam Sprint") + "'").get().underage===1);

} finally {
  server.close();
}

// ---------- (e) the momentum panel ----------
const { context, run } = loadStats();
context.document = { querySelector: () => ({ content: "test" }), addEventListener: () => {} };
vm.runInContext(read("dashboard.js"), context, { filename: "dashboard.js" });
const set = (load, value, count) => Object.fromEntries(Array.from({ length: count }, (_, index) => [index, { load, value, rpe: 7, done: true }]));
const fixture = {
  "0-0": { finished: "2026-03-02T12:00:00.000Z", sets: { squat: set(200, 5, 3) }, checkin: { sleepHours: 7 } },
  "0-2": { finished: "2026-03-04T12:00:00.000Z", sets: { deadlift: set(200, 5, 3) } },
  "1-0": { finished: "2026-03-09T12:00:00.000Z", sets: { squat: set(205, 5, 3) }, checkin: { sleepHours: 8 } },
  "1-2": { finished: "2026-03-11T12:00:00.000Z", sets: { deadlift: set(210, 5, 3) }, checkin: { sleepHours: 8 } },
  "2-0": { finished: "2026-03-16T12:00:00.000Z", sets: { squat: set(215, 5, 3) }, checkin: { sleepHours: 6 } },
  "2-1": { checkin: { sleepHours: 7 } }
};
context.state = { week: 2, day: 0, sessions: fixture };
const m = run(`const d = momentumData(state.sessions, 2); return {streak: d.streak, weekDone: d.weekDone, checkins: d.checkins, total: d.totalCheckins, records: d.records.length, newest: d.records[0]?.session};`);
check("(e) the live streak counts consecutive weeks with 2+ workouts (week 3 still underway)", m.streak === 2, JSON.stringify(m));
check("(e) this week's workouts and check-ins are counted from the journal", m.weekDone === 1 && m.checkins === 2 && m.total === 5, JSON.stringify(m));
check("(e) personal records are listed newest first", m.records === 3 && m.newest === "2-0", JSON.stringify(m));
const html = run(`return momentumHTML();`);
check("(e) the progress panel explains consistency, the plan week, check-ins, personal bests and the next milestone",
  ["Consistency", "2 weeks in a row", "Workouts completed", "1 workout", "Week 3 · 1 to the 2-workout milestone", "2 in Week 3", "Personal bests", "Best</strong>", "Next milestone:"].every(text => html.includes(text)), html.slice(0, 300));
check("(e) no lost-streak or 'beat' wording", !/lost|broke|missed|beat /i.test(html));
context.state = { week: 0, day: 0, sessions: {} };
const empty = run(`return momentumHTML();`);
check("(e) with no workouts yet the panel encourages consistency without a score", empty.includes("Build your consistency") && empty.includes("Aim for 2 workouts per plan week") && empty.includes("None recorded yet"));
context.screeningCaps = { bodyweightOnly: true };
context.state = { week: 2, day: 0, sessions: fixture };
const capped = run(`return momentumHTML();`);
check("(e) capped members see consistency and check-ins, never load or PRs", !capped.includes("Personal bests") && !capped.includes(" lb") && capped.includes("Readiness check-ins"));
context.screeningCaps = null;
context.keyFor = (week, day) => `${week}-${day}`;
const recap = run(`return sessionRecordsHTML("2-0", statsHistory(state.sessions));`);
check("(e) the session recap names the personal record set that day", recap.includes("New personal record today") && recap.includes("PR</strong>"));
check("(e) a session without a record shows nothing extra", run(`return sessionRecordsHTML("0-2", statsHistory(state.sessions));`) === "");

finish();

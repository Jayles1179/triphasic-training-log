import {memberFixture} from "./member-context-fixture.mjs";
// PT-guided program switch (Jason, 2026-12-18): a member who tells the PT
// they want a different program — mid-program or not — answers the four
// finder questions one at a time, gets a best fit plus two alternatives, and
// switches with one tap. Their current program's history stays saved.
//
// Part A (vm, the real trainer.js + finder engine): the entry point renders,
// the questions step through in order with Back and Cancel, the result links
// only programs the member holds, says whether they start at week 1 or pick
// up where they left off, recognizes the current program, and a "Need a
// change" check-in offers the flow.
// Part B (the real worker): the app shell loads the finder engine, and an
// every-program member switching mid-program lands in the new program with
// its own journal while the old program's journal is untouched.
//
// Run: node pt-switch.check.mjs   (exit code 0 = all checks passed)
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import vm from "node:vm";
import { makeChecker } from "./stats-vm.mjs";

const { check, finish } = makeChecker();
const web = new URL("../production-source/web/", import.meta.url);
const ALL = ["rpe", "athlete", "furnace", "conjugate", "functional", "essentials", "alloy", "ignition", "cobalt", "tut"];

// ---------- Part A ----------
let currentProgram = "rpe";
const listeners = {};
const ctx = vm.createContext({
  console, state: { week: 2, day: 1 }, keyFor: (w, d) => `${w}-${d}`, previewActive: () => false,
  escapeHTML: v => String(v).replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;"),
  activeTab: () => "other", render: () => {},
  document: { querySelector: () => ({ content: currentProgram }), getElementById: () => null, activeElement: null },
  cgaAboutState: { profile: { birthYear: new Date().getFullYear() - 30, experience: "intermediate", equipment: "full_gym",
    goals: ["speed"], limitations: ["none"], daysPerWeek: 3, minutes: 45 } },
  screeningState: { status: "cleared", coachCleared: false, birthYear: new Date().getFullYear() - 30, over45: false }
});
for (const file of ["onboarding-match.js", "trainer-coaching.js", "trainer.js"]) vm.runInContext(readFileSync(new URL(file, web), "utf8"), ctx);
const run = code => vm.runInContext(code, ctx);
run(`trainerState.record = {checkins:[], workouts:[{program:"athlete", kind:"workout", key:"0-0"}], entitlements:${JSON.stringify(ALL)}};`);
run(`trainerBind({addEventListener:(type, fn) => { globalThis.__listeners = globalThis.__listeners || {}; globalThis.__listeners[type] = fn; }})`);
const click = selectorMatch => run(`__listeners.click({target:{closest:selector => (${selectorMatch})(selector)}})`);
const tapSwitch = command => click(`selector => selector === "[data-pulse-switch]" ? {dataset:{pulseSwitch:${JSON.stringify(command)}}} : null`);
const tapAnswer = (key, value) => click(`selector => selector === "[data-pulse-switch-answer]" ? {dataset:{pulseSwitchAnswer:${JSON.stringify(key)}, value:${JSON.stringify(value)}}} : null`);

const entry = run("pulseSwitchHTML()");
check("the PT offers a program switch, with history kept", entry.includes("I want to switch programs") && entry.includes("history here stays saved") && entry.includes("CGA Coach"));
tapSwitch("start");
let html = run("pulseSwitchHTML()");
check("step 1 asks the goal question with every goal, including speed & agility",
  html.includes("1 OF 4") && html.includes("What do you want from your next program?") && (html.match(/data-pulse-switch-answer="goal"/g) ?? []).length === 7 &&
  html.includes("Speed, agility &amp; explosiveness"));
check("the first question offers a way out but no Back", html.includes("Keep my current program") && !html.includes('data-pulse-switch="back"'));
tapAnswer("goal", "speed");
html = run("pulseSwitchHTML()");
check("step 2 asks about lifting experience, with Back", html.includes("2 OF 4") && html.includes("How much lifting have you done?") && html.includes('data-pulse-switch="back"'));
tapSwitch("back");
check("Back returns to the previous question and keeps the answer", run("pulseSwitchHTML()").includes("1 OF 4") && run("trainerState.switching.answers.goal") === "speed");
tapAnswer("goal", "speed"); tapAnswer("experience", "intermediate"); tapAnswer("equipment", "gym"); tapAnswer("time", "standard");
html = run("pulseSwitchHTML()");
check("after four answers the PT recommends a best fit (speed + gym + experience → IGNITION)",
  html.includes("Here’s your next program") && html.includes("BEST FIT FOR YOU") && html.includes("CGA COACH RECOMMENDATION") && html.indexOf("IGNITION") < html.indexOf("Also a good fit"));
check("one tap switches: the best fit links straight into the program", html.includes('href="/programs?p=ignition"') && html.includes("Switch to IGNITION"));
check("a never-trained program says it starts at week 1", html.includes("start at week 1"));
check("a program trained before says it picks up where they left off", html.includes('href="/programs?p=athlete"') && html.includes("pick up right where you left off"));
check("the switch note promises the current program's history is kept", html.includes("Switching keeps everything you logged in Readiness Training"));
check("reasons explain the pick in plain words", html.includes("jump, throw or sprint drill"));

currentProgram = "ignition";
html = run("pulseSwitchHTML()");
check("when the best fit IS the current program, the PT says so and offers the alternatives",
  html.includes("You’re in the right program") && html.includes("You’re already training this one") && !html.includes('href="/programs?p=ignition"') && html.includes('href="/programs?p=athlete"'));
currentProgram = "rpe";

run(`trainerState.record.entitlements = ["rpe"]`);
html = run("pulseSwitchHTML()");
check("a program the member doesn't hold is never linked — ask Jason instead", !html.includes("/programs?p=ignition") && html.includes("ask Jason to add it"));
run(`trainerState.record.entitlements = ${JSON.stringify(ALL)}`);

tapSwitch("restart");
check("Answer again restarts at question 1", run("trainerState.switching.step") === 0 && run("Object.keys(trainerState.switching.answers).length") === 0);
tapSwitch("cancel");
check("Keep my current program closes the flow and changes nothing", run("trainerState.switching") === null && run("pulseSwitchHTML()").includes("I want to switch programs"));
// Exercise the actual coach screen without any journal or state writes.
Object.assign(ctx,{currentRecord:()=>({}),getSession:()=>({exercises:[]}),cgaCycleOf:()=>0,CGA_CYCLE_WEEKS:8});
run("trainerState.record.workouts = []");
let coach = run("renderTrainer()");
check("coach check-in leads, and the explanation is collapsed below its actions",
  coach.includes("CGA COACH") && coach.indexOf('id="trainer-checkin"') < coach.indexOf("CHANGE PROGRAMS") &&
  coach.indexOf("CHANGE PROGRAMS") < coach.indexOf('<details class="panel pulse-today"'));
tapSwitch("start");
coach = run("renderTrainer()");
check("switching focuses only the finder, with the escape route still available",
  coach.includes("1 OF 4") && coach.includes("Keep my current program") && !coach.includes('id="trainer-checkin"'));
tapSwitch("cancel");
check("cancel returns the member to the coach without writing a check-in", run("renderTrainer()").includes('id="trainer-checkin"') && run("trainerState.record.checkins.length") === 0);


const pivot = run(`trainerResponse({program:"rpe", sessionKey:"0-0", profile:{fit:"pivot", barrier:"none", goal:"maintain"},
  plan:{tone:"plan", action:"Change it up", why:"You asked for a change.", alternative:null}}, {exercises:[]}, {}, {})`);
check("a 'Need a change' check-in offers the four-question program finder", pivot.includes('data-pulse-switch="start"') && pivot.includes("Find my next program"));
const pain = run(`trainerResponse({program:"rpe", sessionKey:"0-0", profile:{fit:"pivot", barrier:"pain", goal:"maintain"},
  plan:{tone:"stop", action:"Stop the movement that causes pain.", why:"Pain holds switching.", alternative:{program:"furnace", why:"should stay hidden"}}}, {exercises:[]}, {}, {})`);
check("pain hides SWITCH and any added work or alternative", !pain.includes("Find my next program") && !pain.includes("data-pulse-switch=") && !pain.includes("Another program to consider") && !pain.includes("should stay hidden"));
run(`trainerState.record.checkins = [{profile:{fit:"pivot",barrier:"pain"},plan:{tone:"stop"}}]`);
{
  const held = run("pulseSwitchHTML()");
  check("a current pain check-in hides the change-programs entry and explains a new check-in clears it",
    held.includes("paused while you report pain") && held.includes("new check-in") && !held.includes("I want to switch programs"));
}
run("trainerState.record.checkins = []");
// Age and screening are used by the Coach switcher, including when unknown.
const elder = run(`(() => { cgaAboutState.profile.birthYear = new Date().getFullYear() - 70; screeningState.status = "pending_clearance";
  return cgaProgramMatch.quickMatch({goal:"speed",experience:"advanced",equipment:"gym",time:"more"}, trainerMatchContext()); })()`);
check("the Coach switcher uses age and screening and never names a high-demand program for 70+ pending",
  elder.ok && ["essentials","functional","tut","furnace"].includes(elder.program) && elder.alternatives.every(id => ["essentials","functional","tut","furnace"].includes(id)), JSON.stringify(elder));
run(`cgaAboutState.profile.birthYear = new Date().getFullYear() - 30; screeningState.status = "cleared"`);
check("the PULSE program name and internal id are distinct from the coach",
  run('trainerPrograms.tut') === "PULSE" && run('cgaProgramMatch.PROGRAMS.tut.name') === "PULSE" &&
  run('cgaProgramMatch.GLOSSARY.some(item => item[0] === "CGA Coach")'));
const fits = run(`trainerResponse({program:"rpe", sessionKey:"0-0", profile:{fit:"fits", barrier:"none", goal:"maintain"},
  plan:{tone:"plan", action:"Keep going", why:"Fits.", alternative:null}}, {exercises:[]}, {}, {})`);
check("a check-in that fits doesn't push a switch", !fits.includes("Find my next program"));
ctx.previewActive = () => true;
tapSwitch("start"); tapAnswer("goal", "muscle"); tapAnswer("experience", "intermediate"); tapAnswer("equipment", "gym"); tapAnswer("time", "standard");
html = run("pulseSwitchHTML()");
check("control-room previews never switch a program", !html.includes("/programs?p=") && html.includes("switching is off here"));
ctx.previewActive = () => false;

// ---------- Part B ----------
const source = new URL("../production-source/", import.meta.url);
execFileSync("node", ["scripts/build.mjs"], { cwd: source });
const bundle = await readFile(new URL("dist/server/index.js", source));
const { default: worker } = await import("data:text/javascript;base64," + bundle.toString("base64"));
const database = new DatabaseSync(":memory:");

// Member IDs are random (Batch 3): look a created member up by display name.
const idOf = name => database.prepare("SELECT user_id FROM accounts WHERE display_name = ? ORDER BY created_at DESC LIMIT 1").get(name)?.user_id;
database.exec(await readFile(new URL("drizzle/0000_training_logs.sql", source), "utf8"));
const env = { APP_PIN: "owner-pin", SESSION_SECRET: "pt-switch-secret",
  DB: { prepare(sql) { const st = database.prepare(sql); const b = (...v) => ({ first: async () => st.get(...v), run: async () => st.run(...v), all: async () => ({ results: st.all(...v) }) }); return { ...b(), bind: b }; } } };
const origin = "https://app.example";
const send = (path, options = {}) => worker.fetch(new Request(origin + path, { redirect: "manual", ...options }), env);
const cookieOf = response => response.headers.getSetCookie().map(v => v.split(";")[0]).join("; ");
const form = (path, fields, Cookie = "") => send(path, { method: "POST", headers: { Cookie, "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields) });
const owner = cookieOf(await form("/signin", { pin: "owner-pin" }));
const made = await (await form("/members", { action: "create", adult: "1", name: "Mid Switch", program: "rpe", all: "1" }, owner)).text();
const member = cookieOf(await form("/signin", { pin: made.match(/<strong>(\d{6})<\/strong>/)[1] }));
const fixture=memberFixture(send,origin);
const pick = async program => {const chosen=await fixture.select(member,program);check("confirmed selection "+program,chosen.status===303);return [member,cookieOf(chosen)].join("; ");};
const rpe = await pick("rpe");
const midProgram = { sessions: { "0-0": { finished: "2026-12-01T18:00:00.000Z", sets: { squat: { "0": { load: 185, value: 5, rpe: 7, done: true } } } },
  "1-0": { finished: "2026-12-08T18:00:00.000Z", sets: { squat: { "0": { load: 190, value: 5, rpe: 7, done: true } } } } } };
check("mid-program journal fixture stored", (await fixture.journal(rpe,{method:"PATCH",headers:{Origin:origin,"Content-Type":"application/json"},body:JSON.stringify(midProgram)})).status===200);
const before = database.prepare("SELECT data FROM training_logs WHERE user_id = '" + idOf("Mid Switch") + "'").get().data;
const shell = await (await send("/", { headers: { Cookie: rpe } })).text();
check("the app shell loads the finder engine the PT uses", shell.includes('<script src="onboarding-match.js?v=20261218-cobalt" defer></script>') &&
  shell.indexOf("onboarding-match.js") < shell.indexOf("trainer.js"));
const chosen = await fixture.select(rpe,"ignition");
check("the PT's switch link and explicit confirmation change programs (signed selection, no PIN)", chosen.status === 303 && chosen.headers.get("location") === "/" && cookieOf(chosen).startsWith("triphasic_program=ignition."));
const ignition = [member, cookieOf(chosen)].join("; ");
const ignitionShell = await (await send("/", { headers: { Cookie: ignition } })).text();
check("mid-program, the member lands in the new program", ignitionShell.includes("program-ignition.js"));
const ignitionJournal = await (await fixture.journal(ignition)).json();
check("the new program starts with its own empty journal", Object.keys(ignitionJournal.sessions ?? {}).length === 0);
check("the old program's journal is untouched by the switch", database.prepare("SELECT data FROM training_logs WHERE user_id = '" + idOf("Mid Switch") + "'").get().data === before);
const back = await (await fixture.journal(await pick("rpe"))).json();
check("switching back brings the old program's history back whole", back.sessions["1-0"]?.sets?.squat?.["0"]?.load === 190);

finish();

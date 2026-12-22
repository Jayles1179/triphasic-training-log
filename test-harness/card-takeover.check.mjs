// Card takeover: once a workout starts, the current set card takes over the
// screen. The header, plan banner, tabs, week/day picker, template setup,
// warm-up, how-to, alternatives, notes, finish and survey are hidden; only the
// top bar (Whole workout, Finish, progress), the current set, a Next line and
// the timer bar (with Pause / Resume) stay. Whole workout opens a read-only
// look-back with Fix on logged sets.
// Drives the REAL app (served by ../local-preview.mjs from the production
// build) in jsdom, then checks the stylesheet rules that do the hiding.
// Run from the repo root after building:  node test-harness/card-takeover.check.mjs
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
const PORT = 8779;
let failed = 0;
function check(name, condition, detail = "") {
  if (!condition) failed++;
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, timeout = 6000) {
  const start = Date.now();
  while (Date.now() - start < timeout) { if (fn()) return true; await sleep(25); }
  return fn();
}

// --- Stylesheet: the takeover rules hide everything but the card ----------
const css = readFileSync(SOURCE_DIR + "web/style.css", "utf8");
const rule = selector => css.includes(selector);

const overview = "body:not(.cga-takeover):not(.cga-lookback) .workout-panel";
check("shared pre-start and full-workout card styling is not limited to active takeover",
  rule(overview + " .set-card{") && rule(overview + " .set-target{") && rule(overview + " .exercise h3{"));
check("shared overview has compact round, demo and advice styling",
  rule(".workout-panel .round{border:0;") && rule(".workout-panel .drill-demo h4{") && rule(".workout-panel .load-advice{"));
check("mobile overview uses full-width Done and preserves a bottom timer clearance",
  rule(overview + " .set-card .set-done{grid-column:1/-1;width:100%}") &&
  rule(overview + ".panel{padding:12px 10px calc(96px + env(safe-area-inset-bottom,0px))}"));

const gateway = readFileSync(SOURCE_DIR + "worker/index.mjs", "utf8");
const originalBadge = gateway.match(/<img src="(data:image\/jpeg;base64,[A-Za-z0-9+/=]+)" alt="CGA Athletics logo">/)?.[1];
check("workout branding uses the exact existing CGA artwork", !!originalBadge && css.includes('--cga-logo:url("' + originalBadge + '")'));
const watermarkRule = css.match(/body\.cga-takeover \.cga-work-bar::before\{([^}]+)\}/)?.[1] ?? "";
check("watermark is decorative, out of flow and noninteractive", watermarkRule.includes("position:absolute") && watermarkRule.includes("pointer-events:none") && watermarkRule.includes("opacity:.14"));

check("CSS hides the header while taking over", rule("body.cga-takeover header.top"));
check("CSS hides the plan banner and tabs", rule("body.cga-takeover .hero") && rule("body.cga-takeover nav.tabs"));
check("CSS hides the week/day picker and template setup",
  rule("body.cga-takeover .workout-layout>:not(.workout-panel)"));
check("CSS keeps only the timer bar, progress bar and exercise inside the workout",
  rule("body.cga-takeover:not(.cga-circuit) .workout-panel>:not(.workout-clock):not(#cga-workout-flow):not(.exercise)"));
check("CSS hides how-to next to the card but keeps the Swap exercise button",
  rule("body.cga-takeover .workout-panel .exercise>.howto{display:none!important}") && !rule(".exercise>.inline-swaps{display:none"));

// --- The real app ----------------------------------------------------------
const server = await new Promise((resolve, reject) => {
  const child = spawn("node", ["../local-preview.mjs", String(PORT)], { cwd: SOURCE_DIR });
  let out = "";
  child.stdout.on("data", chunk => { out += chunk; if (out.includes(`127.0.0.1:${PORT}`)) resolve(child); });
  child.on("exit", code => reject(new Error(`preview exited early (${code})`)));
  setTimeout(() => reject(new Error("preview did not start in time")), 10000);
});
try {
  const origin = `http://127.0.0.1:${PORT}`;
  const nodeFetch = globalThis.fetch;
  const html = await (await nodeFetch(origin + "/")).text();
  const dom = new JSDOM(html, {
    url: origin + "/#workouts", resources: "usable", runScripts: "dangerously", pretendToBeVisual: true,
    beforeParse(window) {
      window.structuredClone = value => globalThis.structuredClone(value);
      window.CSS = window.CSS || {};
      window.CSS.escape = window.CSS.escape || (v => String(v).replace(/[^a-zA-Z0-9_-]/g, c => "\\" + c));
      if (!window.Element.prototype.scrollIntoView) window.Element.prototype.scrollIntoView = () => {};
      window.scrollTo = () => {};
      window.fetch = (input, init = {}) => {
        const url = new URL(typeof input === "string" ? input : input.url, origin + "/");
        const headers = new Headers(init.headers || {});
        if (!headers.has("Origin")) headers.set("Origin", origin);
        return nodeFetch(url, { ...init, headers });
      };
    }
  });
  const { window } = dom;
  const doc = window.document;
  const body = () => doc.body.classList.contains("cga-takeover");
  const shownCards = () => [...doc.querySelectorAll(".set-card")].filter(card => !card.hidden).length;
  const click = el => el.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
  const clickDensity = name => {
    if (!doc.querySelector(`#cga-work-bar [data-cga-density="${name}"]`)) click(doc.querySelector("#cga-work-bar [data-cga-settings]"));
    click(doc.querySelector(`#cga-work-bar [data-cga-density="${name}"]`));
  };
  await until(() => doc.querySelector(".set-card") && doc.querySelector("#start-workout"), 8000);
  const total = doc.querySelectorAll(".set-card").length;

  const shown = el => { for (let n = el; n && n !== doc.documentElement; n = n.parentElement) if (n.hidden) return false; return !!el; };
  const lookBack = () => doc.body.classList.contains("cga-lookback");
  check("before Start workout the page is normal", !body() && shownCards() === total, `${shownCards()}/${total} sets shown`);
  const panel = doc.querySelector(".workout-panel");
  const progress = panel.querySelector("details.workout-momentum");
  const finish = panel.querySelector("#finish");
  const start = panel.querySelector("#start-workout");
  check("Your progress lives after Finish, not between the start and first exercise",
    !!progress && !progress.open && progress.querySelector("summary")?.textContent === "Your progress" &&
    !!finish && !!start && panel.lastElementChild === progress &&
    !!(finish.compareDocumentPosition(progress) & window.Node.DOCUMENT_POSITION_FOLLOWING));
  check("progress has a direct link and an always-available navigation destination",
    progress.querySelector('a[href="#progress"]')?.textContent === "View full progress" &&
    doc.querySelector('[data-tab="progress"]')?.textContent === "My progress");
  progress.open=true;
  check("progress expands on demand without starting a workout", !!progress.querySelector(".momentum-grid") && !body());
  progress.open=false;
  check("coach is clearly named in the workout and accessible from its bubble",
    panel.querySelector(".trainer-workout-link")?.textContent.includes("CGA Coach") &&
    doc.querySelector(".pulse-pt-bubble")?.getAttribute("aria-label").includes("CGA Coach"));

  check("Guided is the default display preference", panel.dataset.density === "guided" && panel.querySelector('[data-cga-density="guided"]')?.getAttribute("aria-pressed") === "true");
  check("pre-start universal cards visible (Jason defect 2026-12-17)", panel.classList.contains("cga-preview") && panel.classList.contains("cga-preview-expanded") && shownCards() === total);
  click(panel.querySelector("[data-cga-preview]"));
  check("overview toggle collapses to exercise overview", !panel.classList.contains("cga-preview-expanded"));
  click(panel.querySelector("[data-cga-preview]"));
  check("review all sets expands without changing the workout", panel.classList.contains("cga-preview-expanded") && panel.querySelector("[data-cga-preview]").getAttribute("aria-expanded") === "true" && shownCards() === total);
  click(panel.querySelector('[data-cga-density="compact"]'));
  check("Compact changes presentation only and persists", panel.dataset.density === "compact" && window.localStorage.getItem("cga-workout-density-v1") === "compact" && shownCards() === total);
  click(panel.querySelector('[data-cga-density="guided"]'));
  check("Guided restores plain-language effort labeling", panel.dataset.density === "guided" && !!panel.querySelector(".cga-effort-guided") && panel.querySelector(".cga-effort-guided").textContent.includes("How hard did that feel? (RPE 1–10)") && !/optional/i.test(panel.querySelector(".cga-effort-field")?.textContent ?? ""));
  check("weight rationale can be expanded on demand (Why this weight?)", panel.querySelectorAll(".cga-live-why").length > 0 && [...panel.querySelectorAll(".cga-live-why")].every(el => el.tagName === "DETAILS" && el.querySelector("summary")?.textContent.includes("Why this weight?")));
  check("the workout logging instructions are expandable", !!panel.querySelector("details.cga-workout-help summary"));

  click(doc.querySelector("#start-workout"));
  if (doc.querySelector("[data-preflight-start]")) click(doc.querySelector("[data-preflight-start]"));
  await until(body);
  check("Start workout turns the card takeover on", body());
  check("only the current set card shows", shownCards() === 1, `${shownCards()} shown`);
  check("active movement has a direct video demonstration", !!doc.querySelector(".set-card.up-next .inline-demo,.set-card.up-next .cga-photo-guide") && !!doc.querySelector(".set-card.up-next .cga-active-exercise-title"));
  check("guidance options live in Workout settings; no Coach banner in the bar", !doc.querySelector("#cga-work-bar [data-cga-density]") && !doc.querySelector("#cga-work-bar .trainer-in-workout") && !!doc.querySelector(".pulse-pt-bubble"));
  click(doc.querySelector("#cga-work-bar [data-cga-settings]"));
  check("Workout settings holds both presentation options and Reset workout", !!doc.querySelector("#cga-work-bar .cga-settings-menu [data-cga-density=guided]") && !!doc.querySelector("#cga-work-bar .cga-settings-menu [data-cga-density=compact]") && !!doc.querySelector("#cga-work-bar .cga-settings-menu [data-restart-day]"));
  const activeCard = doc.querySelector(".set-card.up-next");
  clickDensity("compact");
  check("changing display during a workout preserves the active card", doc.querySelector(".workout-panel").dataset.density === "compact" && doc.querySelector(".set-card.up-next") === activeCard && shownCards() === 1);
  clickDensity("guided");

  const bar = doc.querySelector("#cga-work-bar");
  check("the existing workout header carries the compact CGA wordmark", bar?.querySelector(".cga-work-row strong")?.textContent === "CGA Athletics");
  check("the top bar has Whole workout and Finish", shown(bar) && !!bar.querySelector("[data-cga-lookback]") && !!bar.querySelector("[data-cga-finish]"));
  check("the old progress box is gone (no safety warning today)", doc.querySelector("#cga-workout-flow")?.hidden === true);
  check("the top bar says where you are", /^Exercise 1 of \d+ · (Set|Attempt) 1 of \d+/.test(bar.querySelector(".cga-where")?.textContent ?? ""), bar.querySelector(".cga-where")?.textContent);
  check("a Next line sits under the card", /^Next/.test(doc.querySelector(".cga-next-line")?.textContent ?? ""));

  // Log the first set, then look back.
  const first = doc.querySelector(".set-card.up-next");
  for (const input of first.querySelectorAll("input")) { input.value = input.dataset.field === "rpe" ? "7" : "5"; input.dispatchEvent(new window.Event("input", { bubbles: true })); }
  const firstMeter = first.querySelector(".rpe-strip");
  check("typed effort previews seven yellow lamps, without a completion confirmation",
    firstMeter.dataset.rpeZone==="yellow" && firstMeter.querySelectorAll("i.on").length===7 &&
    !firstMeter.classList.contains("confirmed") && doc.querySelector("#last-set-effort").hidden);
  click(first.querySelector("[data-next-set]"));
  await until(() => first.classList.contains("recorded"));
  const confirmedEffort = doc.querySelector("#last-set-effort");
  check("Complete Set confirms the yellow meter and keeps it visible after advancing",
    firstMeter.classList.contains("confirmed") && !confirmedEffort.hidden &&
    confirmedEffort.textContent.includes("7/10 · Hard") &&
    confirmedEffort.querySelector(".rpe-strip.confirmed")?.dataset.rpeZone==="yellow" &&
    confirmedEffort.querySelectorAll("i.on").length===7 && doc.querySelector(".set-card.up-next")!==first);
  clickDensity("compact");
  check("confirmed effort remains available in Compact mode", !confirmedEffort.hidden &&
    confirmedEffort.querySelectorAll("i.on").length===7);
  clickDensity("guided");
  click(doc.querySelector("[data-cga-lookback]"));
  await until(lookBack);
  check("Whole workout opens the read-only look-back", lookBack() && !body());
  check("the look-back is view only (no input boxes)", !doc.querySelector("#cga-lookback input"));
  check("the logged set has a Fix button", doc.querySelectorAll("#cga-lookback [data-cga-fix]").length === 1);
  click(doc.querySelector("[data-cga-fix]"));
  await until(body);
  check("Fix reopens that logged set as the card", body() && doc.querySelector(".set-card.up-next") === first && /fixing/.test(doc.querySelector(".cga-where").textContent));
  const effortInput = first.querySelector('input[data-field="rpe"]');
  effortInput.value="9";
  effortInput.dispatchEvent(new window.Event("input",{bubbles:true}));
  check("editing logged effort clears the confirmation until Complete Set",
    doc.querySelector("#last-set-effort").hidden && !firstMeter.classList.contains("confirmed"));
  click(first.querySelector("[data-next-set]"));
  await until(() => doc.querySelector(".set-card.up-next") !== first);
  check("edited effort is confirmed as nine red lamps, never the old seven",
    doc.querySelector("#last-set-effort .rpe-strip.confirmed")?.dataset.rpeZone==="red" &&
    doc.querySelector("#last-set-effort").textContent.includes("9/10 · Very hard") &&
    doc.querySelectorAll("#last-set-effort i.on").length===9);
  check("after Fix + Done the next unlogged set returns", doc.querySelector(".set-card.up-next") !== first && shownCards() === 1);

  // Pause freezes the clock and shows the normal page; Resume returns to the card.
  await sleep(1100); // let the clock pass a second so a freeze is visible
  click(doc.querySelector("[data-workout-pause]"));
  await until(() => !body());
  const frozen = doc.querySelector("#workout-clock").textContent;
  await sleep(1300);
  check("Pause shows the normal page", !body() && shownCards() === total);
  check("Pause freezes the workout clock", doc.querySelector("#workout-clock").textContent === frozen && doc.querySelector("[data-workout-pause]").textContent === "Resume" && frozen !== "0:00", frozen);
  click(doc.querySelector("[data-workout-pause]"));
  await until(body);
  check("Resume brings the card back", body() && shownCards() === 1 && doc.querySelector("[data-workout-pause]").textContent === "Pause");

  click(doc.querySelector("[data-cga-finish]"));
  check("Finish opens Pause / Finish / Continue without leaving the card", body() && !!doc.querySelector(".cga-finish-menu [data-cga-menu-pause]") && !!doc.querySelector(".cga-finish-menu [data-cga-menu-finish]") && !!doc.querySelector(".cga-finish-menu [data-cga-menu-continue]"));
  click(doc.querySelector("[data-cga-menu-continue]"));
  check("Continue training closes the menu and keeps the same card", body() && !doc.querySelector(".cga-finish-menu") && shownCards() === 1);
  click(doc.querySelector("[data-cga-finish]"));
  click(doc.querySelector("[data-cga-menu-finish]"));
  await until(() => !body());
  check("Finish leaves the card for the finish section", !body() && shownCards() === total);
  click(doc.querySelector("#start-workout"));
  if (doc.querySelector("[data-preflight-start]")) click(doc.querySelector("[data-preflight-start]"));
  await until(body);
  check("Resume workout goes back to the card", body() && shownCards() === 1);

  window.location.hash = "#progress";
  await until(() => !body());
  check("leaving the Workouts tab ends the takeover", !body() && !lookBack() && !doc.querySelector("#last-set-effort"));
  // Learn/Guided/Compact are reversible visual levels, never a training tier.
  window.location.hash="#workouts";
  await until(() => body() && doc.querySelector(".set-card.up-next"));
  const learningCard=doc.querySelector(".set-card.up-next");
  const initial=Array.from(learningCard.querySelectorAll("input")).map(input=>input.value);
  clickDensity("learn");
  check("Learn adds accessible education without moving or changing the current set",
    doc.querySelector(".workout-panel").dataset.density==="learn" &&
    window.localStorage.getItem("cga-workout-density-v1")==="learn" &&
    learningCard===doc.querySelector(".set-card.up-next") &&
    JSON.stringify(initial)===JSON.stringify(Array.from(learningCard.querySelectorAll("input")).map(input=>input.value)));
  const help=learningCard.querySelector("details.cga-set-coach");
  check("the active set exposes quick contextual help", !!help?.querySelector('[data-cga-coach-action="load"]'));
  help.open=true;
  click(help.querySelector('[data-cga-coach-action="load"]'));
  const answer=help.querySelector(".cga-set-coach-answer");
  check("load coaching is informational, with no field mutation", !answer.hidden && /effort limit/.test(answer.textContent) &&
    JSON.stringify(initial)===JSON.stringify(Array.from(learningCard.querySelectorAll("input")).map(input=>input.value)));
  click(help.querySelector('[data-cga-coach-action="demo"]'));
  check("movement help reveals the exact in-place demo and technique", (learningCard.querySelector("details.inline-demo")?.open===true || !!learningCard.querySelector(".cga-photo-guide")) && learningCard.querySelector("details.technique")?.open===true);
  // Close before external playback can distract from the fixture.
  if (learningCard.querySelector("details.inline-demo")) learningCard.querySelector("details.inline-demo").open=false;
  click(help.querySelector('[data-cga-coach-action="pain"]'));
  await until(()=>doc.querySelector(".cga-quick-answer"));
  const quick=doc.querySelector(".cga-quick-answer");
  check("pain opens CGA Coach with immediate stop guidance and no swap action", window.location.hash==="#trainer" &&
    quick?.dataset.coachingTone==="stop" && /Stop the movement/.test(quick?.textContent??"") && !quick?.querySelector("[data-trainer-return]"));
  check("the relevant check-in is preselected but not saved", doc.querySelector('#trainer-checkin input[name="barrier"][value="pain"]')?.checked===true && !doc.querySelector(".trainer-response"));
  click(doc.querySelector('[data-trainer-quick="time"]'));
  await until(()=>doc.querySelector(".cga-quick-answer")?.dataset.coachingTone!=="stop");
  check("a new coaching choice updates unsaved guidance without applying a workout change",
    doc.querySelector('#trainer-checkin input[name="barrier"][value="time"]')?.checked===true &&
    /No changes have been applied/.test(doc.querySelector(".cga-quick-answer")?.textContent??""));
  window.location.hash="#workouts";
  await until(()=>body() && doc.querySelector(".set-card.up-next"));
  check("returning from coaching preserves the active exercise and logged data", 
    doc.querySelector(".set-card.up-next")?.dataset.rowLogKey===learningCard.dataset.rowLogKey &&
    doc.querySelector(".set-card.up-next")?.dataset.rowSet===learningCard.dataset.rowSet &&
    doc.querySelector(".workout-panel")?.dataset.density==="learn");
  click(doc.querySelector("[data-cga-finish]"));
  click(doc.querySelector("[data-cga-menu-finish]"));
  await until(() => !body());
  const healthToggle = doc.querySelector("#send-apple-health");
  if (healthToggle) healthToggle.checked = false;
  click(doc.querySelector("#finish"));
  await until(() => doc.querySelector("#finish")?.textContent === "Reopen workout");
  check("finished workout hides the transient last-set effort", doc.querySelector("#last-set-effort")?.hidden===true);
  check("Finish lands on the full-screen summary; X closes it",
    !!doc.querySelector("#cga-end-screen.cga-end-summary") &&
    (click(doc.querySelector("[data-cga-end-close]")), !doc.querySelector("#cga-end-screen")));
  const endProgress = doc.querySelector(".workout-panel details.workout-momentum");
  check("completed workout displays progress at the end, expanded for the recap",
    !!endProgress?.open && endProgress === doc.querySelector(".workout-panel")?.lastElementChild &&
    endProgress.textContent.includes("Workouts completed"));
  endProgress.querySelector("a").click();
  await until(() => doc.querySelector("#progress-heading"));
  check("View full progress opens and focuses the My progress report",
    window.location.hash === "#progress" && doc.activeElement === doc.querySelector("#progress-heading") &&
    doc.querySelector('[data-tab="progress"]')?.getAttribute("aria-current") === "page" &&
    !!doc.querySelector('.progress-overview .momentum-grid'));
  window.close();
} finally {
  server.kill();
}
console.log(failed ? `${failed} check(s) failed` : "All card takeover checks passed");
process.exit(failed ? 1 : 0);

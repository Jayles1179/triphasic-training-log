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
const appSource = readFileSync(SOURCE_DIR + "web/app.js", "utf8");
const tempoSource = appSource.slice(appSource.indexOf("function workoutTempoCue("),appSource.indexOf("function logRow("));
const {tempo,motion,banner} = new Function("const escapeHTML = s => String(s).replaceAll('\"','&quot;');\n"+tempoSource+"\nreturn {tempo:workoutTempoCue,motion:workoutTempoMotion,banner:workoutTempoBanner};")();
const cue = (detail,unit="reps") => JSON.stringify(tempo({detail,unit}));
check("tempo banner reads exact eccentric prescription", cue("Lower 5 sec, then drive up. Rest 90 sec.") === JSON.stringify([["Lower","5 sec"],["Lift","Drive up"]]));
check("tempo banner reads exact isometric prescription", cue("Lower for about 2 sec, pause 3 sec, then drive up.") === JSON.stringify([["Lower","~2 sec"],["Pause","3 sec"],["Lift","Drive up"]]));
check("tempo banner distinguishes controlled and explosive phases", cue("Lower under control, then explode up.") === JSON.stringify([["Lower","Controlled"],["Lift","Explosive intent"]]));
check("tempo banner reads three-second challenge lowering", cue("Lower for three seconds; stop before form or effort exceeds the day's cap.") === JSON.stringify([["Lower","3 sec"]]));
check("tempo banner does not mistake rest or timed holds for rep tempo", cue("Rest 90 sec.") === "null" && cue("Lower 5 sec, then drive up.","sec") === "null");
check("tempo banner uses the performed exercise in each working card", appSource.includes("${workoutTempoBanner(exercise)}") && css.includes(".cga-tempo-banner{"));
const isoMotion = motion([["Lower","~2 sec"],["Pause","3 sec"],["Lift","Drive up"]]);
check("visual tracker descends, holds for prescribed pause, and returns", isoMotion.duration===6000 && isoMotion.frames[1].top==="92%" && isoMotion.frames[1].offset===2/6 && isoMotion.frames[2].top==="92%" && isoMotion.frames[2].offset===5/6 && isoMotion.frames.at(-1).top==="8%" && isoMotion.frames.at(-1).offset===1);
const eccentricMotion = motion([["Lower","5 sec"],["Lift","Drive up"]]);
check("visual tracker preserves prescribed five-second descent", eccentricMotion.duration*eccentricMotion.frames[1].offset===5000);
const guideHTML=banner({detail:"Lower 5 sec, then drive up.",unit:"reps"});
check("tempo tracker is collapsed by default and requires an explicit start", guideHTML.startsWith('<details class="cga-tempo-banner"><summary>') && guideHTML.includes("Start tempo guide") && guideHTML.includes('aria-pressed="false"'));
check("guide labels illustrative timing and never claims to sense actual reps", guideHTML.includes("illustrative timing only") && !guideHTML.includes("rep counter"));
check("guide has stop lifecycle and reduced-motion fallback", appSource.includes("function stopWorkoutTempoGuide()") && appSource.includes('document.addEventListener("visibilitychange"') && appSource.includes("prefers-reduced-motion: reduce"));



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
  await until(() => doc.querySelector(".set-card") && doc.querySelector("#start-workout"), 8000);
  const total = doc.querySelectorAll(".set-card").length;

  const shown = el => { for (let n = el; n && n !== doc.documentElement; n = n.parentElement) if (n.hidden) return false; return !!el; };
  const lookBack = () => doc.body.classList.contains("cga-lookback");
  check("before Start workout the page is normal", !body() && shownCards() === total, `${shownCards()}/${total} sets shown`);
  click(doc.querySelector("#start-workout"));
  await until(body);
  check("Start workout turns the card takeover on", body());
  check("only the current set card shows", shownCards() === 1, `${shownCards()} shown`);
  const bar = doc.querySelector("#cga-work-bar");
  check("the existing workout header carries the compact CGA wordmark", bar?.querySelector(".cga-work-row strong")?.textContent === "CGA Athletics");
  check("the top bar has Whole workout and Finish", shown(bar) && !!bar.querySelector("[data-cga-lookback]") && !!bar.querySelector("[data-cga-finish]"));
  check("the old progress box is gone (no safety warning today)", doc.querySelector("#cga-workout-flow")?.hidden === true);
  check("the top bar says where you are", /^Exercise 1 of \d+ · (Set|Attempt) 1 of \d+/.test(bar.querySelector(".cga-where")?.textContent ?? ""), bar.querySelector(".cga-where")?.textContent);
  check("a Next line sits under the card", /^Next/.test(doc.querySelector(".cga-next-line")?.textContent ?? ""));

  // Log the first set, then look back.
  const first = doc.querySelector(".set-card.up-next");
  for (const input of first.querySelectorAll("input")) { input.value = input.dataset.field === "rpe" ? "7" : "5"; input.dispatchEvent(new window.Event("input", { bubbles: true })); }
  click(first.querySelector("[data-next-set]"));
  await until(() => first.classList.contains("recorded"));
  click(doc.querySelector("[data-cga-lookback]"));
  await until(lookBack);
  check("Whole workout opens the read-only look-back", lookBack() && !body());
  check("the look-back is view only (no input boxes)", !doc.querySelector("#cga-lookback input"));
  check("the logged set has a Fix button", doc.querySelectorAll("#cga-lookback [data-cga-fix]").length === 1);
  click(doc.querySelector("[data-cga-fix]"));
  await until(body);
  check("Fix reopens that logged set as the card", body() && doc.querySelector(".set-card.up-next") === first && /fixing/.test(doc.querySelector(".cga-where").textContent));
  click(first.querySelector("[data-next-set]"));
  await until(() => doc.querySelector(".set-card.up-next") !== first);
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
  await until(() => !body());
  check("Finish leaves the card for the finish section", !body() && shownCards() === total);
  click(doc.querySelector("#start-workout"));
  await until(body);
  check("Resume workout goes back to the card", body() && shownCards() === 1);

  window.location.hash = "#progress";
  await until(() => !body());
  check("leaving the Workouts tab ends the takeover", !body() && !lookBack());
  window.close();
} finally {
  server.kill();
}
console.log(failed ? `${failed} check(s) failed` : "All card takeover checks passed");
process.exit(failed ? 1 : 0);

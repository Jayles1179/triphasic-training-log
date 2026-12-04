// Rest-alert checks for the Triphasic Training Log (v26).
//
// History: v18 alerted with Web Audio beeps; v24 moved the alert to a
// media clip (music channel, primed inside the Done tap) because iOS
// mutes Web Audio with the silent switch. Jason's ruling on 2026-11-30
// ends the sound entirely: any playback the app makes takes over the
// phone's sound output and pauses the music he trains to — on Done
// presses and on app switching — so the app must never create or play
// audio, in any account (Jason, Megan, RPE), in any future build. The
// rest timer's alert at zero is the red banner, as it has always
// looked: visual only, silent.
//
// This check proves, without a phone:
//  (a) no audio playback code exists anywhere in the served sources:
//      no AudioContext / webkitAudioContext, no <audio> element, no
//      new Audio(), no .play() call, no oscillator — in every web file
//      and the worker;
//  (b) the timer wiring is silent: startSetRest starts the countdown
//      with no priming or playback, and updateTimer still marks the
//      set rested and toggles the red rest-expired styling at zero;
//  (c) the red expiry styling and the fixed clock bar from v24 are
//      still in the shipped CSS;
//  (d) the v26 wake lock is wired: a screen wake-lock request, a
//      re-acquire when the app returns to the foreground, and a
//      gesture retry — all best-effort inside try/catch.
//  (e) the v35 timer-bar fixes (owner reports, 2026-12-04): the red
//      rest-complete banner dismisses on tap and clears when the next
//      set is logged; the bar is slim — the rest chips ride inline in
//      the bar instead of on their own full-width row; and "Send to
//      Apple Health on finish" renders checked by default, with only
//      a deliberate untick remembered (per session).
//
// Run: node rest-alert.check.mjs   (exit code 0 = all checks passed)
import { readFileSync, readdirSync } from "node:fs";

const webDir = new URL("../production-source/web/", import.meta.url);
const appJs = readFileSync(new URL("app.js", webDir), "utf8");
const styleCss = readFileSync(new URL("style.css", webDir), "utf8");
const worker = readFileSync(new URL("../production-source/worker/index.mjs", import.meta.url), "utf8");

let passed = 0;
function check(name, ok) {
  if (!ok) throw new Error("FAILED: " + name);
  passed++;
  console.log("ok -", name);
}

// (a) no audio playback code in any served source
const audioTokens = ["AudioContext", "webkitAudioContext", "<audio", "new Audio(",
  ".play(", "createOscillator", "restAlertEl", "playRestBeeps", "primeRestAlert", "playRestAlert"];
const servedFiles = readdirSync(webDir).filter(name => /\.(js|html|css)$/.test(name));
for (const name of servedFiles) {
  const source = readFileSync(new URL(name, webDir), "utf8");
  for (const token of audioTokens) {
    check(`${name} contains no ${JSON.stringify(token)}`, !source.includes(token));
  }
}
for (const token of audioTokens) {
  check(`worker contains no ${JSON.stringify(token)}`, !worker.includes(token));
}

// (b) the timer still runs, silently, and expires red
const startSetRest = appJs.slice(appJs.indexOf("function startSetRest"));
check("startSetRest starts the countdown with no audio call",
  startSetRest.slice(0, startSetRest.indexOf("\n}")).includes("activeRest = {") &&
  !/Audio|\.play\(/.test(startSetRest.slice(0, startSetRest.indexOf("\n}"))));
check("updateTimer marks the set rested and toggles rest-expired at zero",
  appJs.includes("restedSets.add(activeRest.key)") &&
  appJs.includes('banner.classList.toggle("rest-expired",Boolean(visible?.finished))') &&
  appJs.includes('card.classList.toggle("rest-expired",restedSets.has(card.dataset.restKey))'));

// (c) the red expiry styling and fixed clock bar survive
check("the expired banner is red in the shipped CSS",
  styleCss.includes(".workout-clock.rest-expired{background:#57262e"));
check("the expired set card is red in the shipped CSS",
  styleCss.includes(".set-card.rest-expired{background:#42242d"));
const clockRule = styleCss.match(/\.workout-clock\{[^}]*\}/)?.[0] ?? "";
check("workout clock is a fixed bottom bar with the safe-area inset",
  clockRule.includes("position:fixed") && clockRule.includes("env(safe-area-inset-bottom"));
const layoutRule = styleCss.match(/\.workout-layout\{[^}]*\}/)?.[0] ?? "";
check("workout layout reserves bottom space for the fixed bar",
  /padding-bottom:\d+px/.test(layoutRule));

// (d) the wake lock is wired, best-effort
check("the app requests a screen wake lock",
  appJs.includes('navigator.wakeLock.request("screen")'));
check("the wake lock re-acquires when the app returns to the foreground",
  appJs.includes('document.addEventListener("visibilitychange"') &&
  appJs.includes('document.visibilityState === "visible") holdScreenAwake()'));
check("the wake lock retries on a tap and fails silently",
  appJs.includes('document.addEventListener("pointerdown"') &&
  /async function holdScreenAwake\(\) \{\s*try \{/.test(appJs));

// (e) the v35 timer-bar fixes
check("tapping the finished rest banner dismisses it",
  appJs.includes('event.target.closest(".workout-clock") && !event.target.closest("button")') &&
  appJs.includes("activeRest?.finished && activeRest.session===keyFor(state.week,state.day)) {\n    stopRest();"));
check("logging the next set clears a finished rest even when it starts none",
  appJs.includes("if (activeRest?.finished && activeRest.key!==restKey) stopRest();"));
check("the bar is slim: compact padding and the chips ride inline, not on their own row",
  clockRule.includes("padding:6px 10px") &&
  styleCss.includes(".rest-chips{display:flex;gap:6px") &&
  !styleCss.includes(".rest-chips{flex-basis:100%"));
check("the Apple Health finish box renders checked unless the session opted out",
  appJs.includes("const healthExportOptOuts = new Set();") &&
  appJs.includes('healthExportOptOuts.has(keyFor(state.week,state.day)) ? "" : "checked"') &&
  appJs.includes("if (input.checked) healthExportOptOuts.delete(key);"));

console.log(`\n${passed} rest-alert checks passed`);

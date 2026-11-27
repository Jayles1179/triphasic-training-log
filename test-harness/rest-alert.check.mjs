// Rest-alert checks for the Triphasic Training Log (v24).
//
// Jason's iPhone report (2026-11-27): the rest banner turned red at zero
// but no sound reached his earbuds. iOS mutes Web Audio beeps with the
// silent switch, so v24 routes the alert through a media element (the
// music channel: not muted, follows earbuds), primed inside the Done tap,
// with the original Web Audio beeps kept as fallback. The workout clock
// also becomes a fixed bottom bar so it stays on screen while scrolling.
//
// This check proves, without a phone:
//  (a) the synthesised alert clip is a valid WAV: 22050 Hz mono 16-bit,
//      ~1.04 s, three beep segments with real signal, silent gaps between;
//  (b) the wiring: startSetRest primes the media element, playRestAlert
//      tries the media element first and falls back to the Web Audio beeps;
//  (c) the clock bar CSS: .workout-clock is position:fixed at the bottom
//      with the safe-area inset, and .workout-layout reserves space for it.
//
// Run: node rest-alert.check.mjs   (exit code 0 = all checks passed)
import { readFileSync } from "node:fs";
import vm from "node:vm";

const webDir = new URL("../production-source/web/", import.meta.url);
const appJs = readFileSync(new URL("app.js", webDir), "utf8");
const styleCss = readFileSync(new URL("style.css", webDir), "utf8");

let passed = 0;
function check(name, ok) {
  if (!ok) throw new Error("FAILED: " + name);
  passed++;
  console.log("ok -", name);
}

// (b) wiring in the real source
const startSetRest = appJs.slice(appJs.indexOf("function startSetRest"));
check("startSetRest primes the media alert inside the Done tap",
  startSetRest.slice(0, startSetRest.indexOf("\n}")).includes("primeRestAlert()"));
const playRestAlert = appJs.slice(appJs.indexOf("function playRestAlert"));
check("playRestAlert plays the media element and falls back to Web Audio beeps",
  playRestAlert.includes("restAlertElement()") && playRestAlert.includes("playRestBeeps()"));

// (a) run the real restAlertWavURL() with a capturing URL stub
const fnStart = appJs.indexOf("function restAlertWavURL()");
const fnEnd = appJs.indexOf("\n}", fnStart);
if (fnStart < 0 || fnEnd < 0) throw new Error("restAlertWavURL not found in app.js");
let captured = null;
const sandbox = {
  URL: { createObjectURL: (blob) => { captured = blob; return "blob:test"; } },
  Blob,
};
vm.createContext(sandbox);
vm.runInContext(appJs.slice(fnStart, fnEnd + 2) + "\nthis.__make = restAlertWavURL;", sandbox);
sandbox.__make();
if (!captured) throw new Error("restAlertWavURL produced no Blob");
const bytes = new DataView(await captured.arrayBuffer());
const text = (off, len) => String.fromCharCode(...new Uint8Array(bytes.buffer, off, len));
check("clip is a RIFF/WAVE file", text(0, 4) === "RIFF" && text(8, 4) === "WAVE");
const rate = bytes.getUint32(24, true);
const dataBytes = bytes.getUint32(40, true);
const count = dataBytes / 2;
check("clip is 22050 Hz mono 16-bit", rate === 22050 && bytes.getUint16(22, true) === 1 && bytes.getUint16(34, true) === 16);
check("clip lasts about 1.04 s", Math.abs(count / rate - 1.04) < 0.02);
const sample = (i) => bytes.getInt16(44 + i * 2, true);
const segmentMax = (fromSec, toSec) => {
  let max = 0;
  for (let i = Math.floor(fromSec * rate); i < Math.floor(toSec * rate); i++) max = Math.max(max, Math.abs(sample(i)));
  return max;
};
check("three beeps carry real signal (last one longer)",
  segmentMax(0.02, 0.20) > 20000 && segmentMax(0.37, 0.55) > 20000 && segmentMax(0.72, 1.00) > 20000);
check("the gaps between beeps are silent",
  segmentMax(0.24, 0.33) === 0 && segmentMax(0.59, 0.68) === 0);

// (c) the fixed clock bar
const clockRule = styleCss.match(/\.workout-clock\{[^}]*\}/)?.[0] ?? "";
check("workout clock is a fixed bottom bar with the safe-area inset",
  clockRule.includes("position:fixed") && clockRule.includes("env(safe-area-inset-bottom"));
const layoutRule = styleCss.match(/\.workout-layout\{[^}]*\}/)?.[0] ?? "";
check("workout layout reserves bottom space for the fixed bar",
  /padding-bottom:\d+px/.test(layoutRule));

console.log(`\n${passed} rest-alert checks passed`);

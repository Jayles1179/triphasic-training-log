// Older-iPhone safety (2026-12-20). The app's baseline is Safari 15.4
// (journal.js uses structuredClone / Object.hasOwn). Regex lookbehind only
// arrived in Safari 16.4 and is a SYNTAX error before that: a single one
// stops the whole script from loading on iOS 15.4–16.3. Voice set logging
// must also stay off (no button, no error) where speech recognition or a
// modal <dialog> is missing.
// Run: node test-harness/legacy-safari.check.mjs   (exit code 0 = all checks passed)
import { readFileSync, readdirSync } from "node:fs";
import vm from "node:vm";

const WEB = new URL("../production-source/web/", import.meta.url).pathname;
let failed = 0;
function check(name, condition, detail = "") {
  if (!condition) failed++;
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}

const scripts = readdirSync(WEB).filter(file => file.endsWith(".js"));
const lookbehind = scripts.filter(file => /\(\?<[=!]/.test(readFileSync(WEB + file, "utf8")));
check(`no web script uses regex lookbehind (Safari < 16.4 syntax error; ${scripts.length} scripts)`, lookbehind.length === 0, lookbehind.join(", "));

const voice = readFileSync(WEB + "voice-set.js", "utf8");
check("voice-set.js avoids Array#at and Object.hasOwn", !/\.at\(/.test(voice) && !/Object\.hasOwn\(/.test(voice));

function loadVoice(windowProps, dialog) {
  const context = vm.createContext({ window: windowProps, ...(dialog ? { HTMLDialogElement: dialog } : {}) });
  vm.runInContext(voice + ";globalThis.__v = { cgaVoiceRecognition, cgaVoiceValues, cgaOpenVoiceReview };", context);
  return context.__v;
}
class Recognition {}
function Dialog() {}
Dialog.prototype.showModal = function () {};
check("no speech recognition → voice is off, file loads without error", loadVoice({}, Dialog).cgaVoiceRecognition === null);
check("speech recognition but no <dialog> (Safari < 15.4) → voice is off", loadVoice({ webkitSpeechRecognition: Recognition }, null).cgaVoiceRecognition === null);
check("speech recognition and <dialog> → voice is on", loadVoice({ webkitSpeechRecognition: Recognition }, Dialog).cgaVoiceRecognition === Recognition);
{
  const v = loadVoice({}, Dialog);
  let threw = false;
  try { v.cgaOpenVoiceReview({}, () => {}); } catch { threw = true; }
  check("opening the voice review where voice is off does nothing (no error)", !threw);
  check("spoken hyphenated numbers still parse (\"fifty-five\" → 55)",
    JSON.stringify(v.cgaVoiceValues("Weight fifty-five, result twelve, RPE seven", ["weight", "result", "rpe"])) === '{"weight":"55","result":"12","rpe":"7"}');
}

if (failed) { console.log(`${failed} check(s) failed`); process.exit(1); }
console.log("PASS legacy Safari: all checks");

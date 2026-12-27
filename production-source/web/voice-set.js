// Browser dictation is opt-in per set. The review inputs have no journal
// bindings. Only the confirmation callback can hand their values to the app.
//
// Older iPhones (Safari before 16.4) must load this file without a syntax
// error, and browsers without speech recognition or a modal <dialog>
// (Safari before 15.4) simply get no voice button — never a console error.
// So: no regex lookbehind, no Array#at, no Object.hasOwn in this file
// (test-harness/legacy-safari.check.mjs enforces it).
const cgaVoiceRecognition = (() => {
  try {
    const recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    const dialogs = typeof HTMLDialogElement === "function" && typeof HTMLDialogElement.prototype.showModal === "function";
    return recognition && dialogs ? recognition : null;
  } catch { return null; }
})();
let cgaVoiceReview = null;

function cgaSpokenNumber(text) {
  if (/^\d+(?:\.\d+)?$/.test(text)) return text;
  const units = ["zero","one","two","three","four","five","six","seven","eight","nine",
    "ten","eleven","twelve","thirteen","fourteen","fifteen","sixteen","seventeen","eighteen","nineteen"];
  const tens = ["twenty","thirty","forty","fifty","sixty","seventy","eighty","ninety"];
  function integer(words) {
    if (/^\d+$/.test(words)) return Number(words);
    const hundred = /^(\w+) hundred(?: (?:and )?(.+))?$/.exec(words);
    if (hundred) {
      const count = units.indexOf(hundred[1]);
      const rest = hundred[2] ? integer(hundred[2]) : 0;
      return count > 0 && count < 10 && rest < 100 ? count * 100 + rest : NaN;
    }
    if (units.includes(words)) return units.indexOf(words);
    const [first, second, extra] = words.split(" ");
    const decade = tens.indexOf(first);
    const digit = second ? units.indexOf(second) : 0;
    return decade >= 0 && digit >= 0 && digit < 10 && !extra ? (decade + 2) * 10 + digit : NaN;
  }
  const [whole, fraction, extra] = text.split(" point ");
  const number = integer(whole);
  const digits = fraction?.split(" ").map(word => /^\d+$/.test(word) ? word : units.indexOf(word));
  if (!Number.isFinite(number) || extra || digits?.some(digit => digit < 0 || (typeof digit === "number" && digit > 9))) return "";
  return digits ? number + "." + digits.join("") : String(number);
}

function cgaVoiceValues(transcript, labels) {
  const text = transcript.toLowerCase().replace(/\br\s+p\s+e\b/g, "rpe")
    .replace(/[.,!?](?!\d)/g, " ").replace(/([a-z])-(?=[a-z])/g, "$1 ").replace(/\s+/g, " ").trim();
  const tokens = text.split(/\b(weight|result|rpe)\b/);
  if (tokens[0].trim()) return {};
  const draft = {};
  for (let i = 1; i < tokens.length; i += 2) {
    const key = tokens[i];
    if (!labels.includes(key) || Object.prototype.hasOwnProperty.call(draft, key)) return {};
    draft[key] = cgaSpokenNumber(tokens[i + 1].trim().replace(/ and$/, ""));
  }
  return draft;
}

function cgaCloseVoiceReview() {
  cgaVoiceReview?.();
}

function cgaOpenVoiceReview(card, confirm) {
  if (!cgaVoiceRecognition) return;
  cgaCloseVoiceReview();
  const fields = [...card.querySelectorAll("input[data-field]")];
  const dialog = document.createElement("dialog");
  dialog.className = "cga-voice-review cga-modal";
  dialog.setAttribute("aria-labelledby", "cga-voice-title");
  dialog.setAttribute("aria-modal", "true");
  dialog.tabIndex = -1;
  dialog.innerHTML = `<form class="cga-modal-shell">
    <div class="cga-modal-head"><h2 id="cga-voice-title">Review voice log</h2>
      <button type="button" class="cga-modal-x" data-voice-close aria-label="Close voice log"><span aria-hidden="true">✕</span></button></div>
    <div class="cga-modal-body"><p data-voice-set></p>
    <p>Your browser may send speech to its recognition provider. CGA receives the set numbers only when you confirm.</p>
    <p data-voice-example></p>
    <button type="button" class="button" data-voice-listen>Start microphone</button>
    <p role="status" data-voice-status></p>
    <div class="cga-voice-fields"></div></div>
    <div class="cga-voice-actions cga-modal-foot"><button type="button" class="button" data-voice-cancel>Cancel</button>
    <button type="submit" class="button primary" disabled>Confirm and log set</button></div>
  </form>`;
  const set = Number(card.dataset.rowSet) + 1;
  dialog.querySelector("[data-voice-set]").textContent = card.querySelector(".cga-active-exercise-title").textContent + " · Set " + set;
  const resultLabel = fields.find(field => field.dataset.field === "value").getAttribute("aria-label").split(", ").slice(-1)[0];
  const weighted = fields.some(field => field.dataset.field === "load");
  const exampleResult = /Second/.test(resultLabel) ? 30 : 5;
  dialog.querySelector("[data-voice-example]").textContent =
    `Say “${weighted ? "weight 50, " : ""}result ${exampleResult}, RPE 7.” Result is in ${resultLabel.toLowerCase()}${weighted ? " and weight is in pounds" : ""}.`;
  const labels = {load:"weight", value:"result", rpe:"rpe"};
  const inputs = fields.map(field => {
    const input = document.createElement("input");
    for (const attr of ["type", "min", "max", "step", "inputmode"]) input.setAttribute(attr, field.getAttribute(attr));
    input.required = true;
    const key = labels[field.dataset.field];
    const label = document.createElement("label");
    label.append({weight:"Weight (lb)", result:resultLabel, rpe:"RPE (1–10)"}[key], input);
    dialog.querySelector(".cga-voice-fields").append(label);
    return {key, field, input};
  });

  const status = dialog.querySelector("[data-voice-status]");
  const listen = dialog.querySelector("[data-voice-listen]");
  const submit = dialog.querySelector('[type="submit"]');
  let recognition = null;
  function stop() {
    const attempt = recognition;
    recognition = null;
    if (attempt) {
      try { attempt.abort(); } catch {}
    }
    listen.disabled = false;
  }
  function dispose() {
    stop();
    document.removeEventListener("visibilitychange", cancelWhenHidden);
    cgaVoiceReview = null;
    if (typeof cgaModalClose === "function") cgaModalClose(dialog);
    else dialog.close();
    dialog.remove();
  }
  function cancelWhenHidden() {
    if (document.hidden) dispose();
  }
  cgaVoiceReview = dispose;
  dialog.addEventListener("cancel", event => { event.preventDefault(); dispose(); });
  dialog.querySelector("[data-voice-cancel]").addEventListener("click", dispose);
  dialog.querySelector("[data-voice-close]")?.addEventListener("click", dispose);
  document.addEventListener("visibilitychange", cancelWhenHidden);

  listen.addEventListener("click", () => {
    status.textContent = "Listening…";
    listen.disabled = true;
    submit.disabled = true;
    for (const {input} of inputs) input.value = "";
    try {
      const attempt = new cgaVoiceRecognition();
      recognition = attempt;
      attempt.lang = "en-US";
      attempt.continuous = false;
      attempt.interimResults = false;
      attempt.onresult = event => {
        if (recognition !== attempt) return;
        const result = event.results[event.resultIndex];
        if (!result?.isFinal) return;
        const draft = cgaVoiceValues(result[0].transcript, inputs.map(({key}) => key));
        stop();
        for (const {key,input} of inputs) input.value = draft[key] ?? "";
        status.textContent = inputs.every(({input}) => input.validity.valid) ?
          "Check the values and correct any errors before confirming." :
          "Check the values, fill in any missing numbers, or try again.";
        submit.disabled = false;
      };
      const unavailable = () => {
        if (recognition !== attempt) return;
        stop();
        status.textContent = "No speech result. Try again or cancel and enter your set manually.";
      };
      attempt.onerror = unavailable;
      attempt.onend = unavailable;
      attempt.start();
    } catch {
      stop();
      status.textContent = "Microphone unavailable. Cancel to enter your set manually.";
    }
  });
  dialog.querySelector("form").addEventListener("submit", event => {
    event.preventDefault();
    if (submit.disabled || inputs.some(({input}) => !input.validity.valid)) return;
    dispose();
    if (card.isConnected) confirm(inputs);
  });
  document.body.append(dialog);
  if (typeof cgaModalOpen === "function") cgaModalOpen(dialog, { onDismiss: dispose, initialFocus: false });
  else dialog.showModal();
}

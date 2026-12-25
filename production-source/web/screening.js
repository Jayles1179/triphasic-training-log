// CGA Athletics — member safety screening + age gate (Phase 1, Card 1).
//
// Member accounts (issued from the station) carry a screening state the
// worker injects into the shell as <meta name="screening">: the member's
// screening status (unscreened / pending_clearance / cleared), whether
// the coach has cleared them at the station, their stored birth YEAR
// (the only birth data ever stored — the full birth date is entered on
// the device, the age computed here, and only the year leaves it), and
// the server-derived 45+ flag. Fixed accounts (Jason, Megan, the RPE
// demo account) get an empty meta and this file is a strict no-op for
// them: no state, no caps, no panel, byte-identical behavior.
//
// The member completes the PAR-Q+ via the authorized external link
// (the PAR-Q+ Collaboration's official page — Decision 4's interim
// route while embed permission is pursued) and records the attestation
// here: the seven PAR-Q+ general questions, answered in-app. The rule
// is the PAR-Q+'s own: all "no" answers clear the member to progress;
// ANY "yes" puts them in pending_clearance until the coach clears them
// at the station. Until a member is cleared they deploy under the
// locked G09 caps — bodyweight only, RPE ≤ 5 — and a 45+ member stays
// capped at RPE ≤ 7 until coach clearance. An under-18 birth date is
// recorded server-side as an age-gate hold: the worker then serves a
// blocked page instead of the app (CGA programs are adult-only in
// Phases 0–1), so this panel is only ever the entry point to that hold.
//
// Enforcement lives in one place: this file wraps the program module's
// getSession (and swapChoices, so a capped member cannot swap back
// into a loaded variation) and rewrites the deployed session's
// prescriptions — weighted exercises deploy as bodyweight and every
// effort cap is clamped — following the same precedent as the check-in
// adaptations, which also live in getSession. With no caps in force
// the wrappers return the session untouched (same object), so cleared
// members and every fixed account see exactly what they saw before.

const PARQ_URL = "https://eparmedx.com/parq-plus/";
const PARQ_QUESTIONS = [
  "Has your doctor ever said that you have a heart condition or high blood pressure?",
  "Do you feel pain in your chest at rest, during your daily activities of living, or when you do physical activity?",
  "Do you lose balance because of dizziness, or have you lost consciousness in the last 12 months?",
  "Have you ever been diagnosed with another chronic medical condition (other than heart disease or high blood pressure)?",
  "Are you currently taking prescribed medications for a chronic medical condition?",
  "Do you currently have, or have you had within the past 12 months, a bone, joint, or soft tissue (muscle, ligament, or tendon) problem that could be made worse by becoming more physically active?",
  "Has your doctor ever said that you should only do medically supervised physical activity?"
];

// Whole years between two ISO dates (yyyy-mm-dd), computed on the
// calendar parts so timezones can never move a boundary. A person is
// 18 on their 18th birthday and 45 on their 45th.
function screeningAge(birthISO, todayISO) {
  const birth = String(birthISO ?? "").split("-").map(Number);
  const today = String(todayISO ?? "").split("-").map(Number);
  if (birth.length !== 3 || today.length !== 3 ||
      birth.some(part => !Number.isInteger(part)) || today.some(part => !Number.isInteger(part))) return null;
  let age = today[0] - birth[0];
  if (today[1] < birth[1] || (today[1] === birth[1] && today[2] < birth[2])) age -= 1;
  return age;
}

// The caps a screening state imposes, or null when the state carries
// no screening at all (fixed accounts). An empty object means the
// member is screened and uncapped. Coach clearance lifts every cap,
// including the 45+ one — clearing is the coach's act at the station.
function screeningCapsFor(state) {
  if (!state || typeof state !== "object") return null;
  if (state.coachCleared) return {};
  if (state.status !== "cleared") return { bodyweightOnly: true, rpeCap: 5 };
  if (state.over45) return { rpeCap: 7 };
  return {};
}

// The full decision from the member's own inputs: exact age from the
// birth date (device-side only), the age-gate and 45+ flags, the
// PAR-Q+ outcome, and the caps that follow. answers is the seven
// yes(true)/no(false) answers, or null before the member attests.
function screeningDecision({ birthDate, today, answers, coachCleared }) {
  const age = screeningAge(birthDate, today);
  const underage = age !== null && age < 18;
  const over45 = age !== null && age >= 45;
  const status = coachCleared ? "cleared"
    : !Array.isArray(answers) ? "unscreened"
    : answers.some(answer => answer === true) ? "pending_clearance" : "cleared";
  return { age, underage, over45, status, caps: screeningCapsFor({ status, coachCleared: !!coachCleared, over45 }) };
}

// Rewrite one deployed session under the caps: weighted work deploys
// as bodyweight, and every exercise's effort cap is clamped to the
// RPE ceiling (an uncapped exercise — Tempered's true singles — gains
// the ceiling as its cap). Anything else about the session is the
// program's own and is not touched.
function screeningCapExercise(exercise, caps) {
  let out = exercise;
  if (caps.bodyweightOnly && out.weighted) {
    out = { ...out, weighted: false, perHand: false, screeningCapped: true };
  }
  if (caps.rpeCap) {
    const cap = out.cap;
    let next = (cap === null || cap === undefined || !Number.isFinite(cap))
      ? caps.rpeCap : Math.min(cap, caps.rpeCap);
    // Readiness runs before screening in the shell. It intentionally leaves
    // uncapped bodyweight slots uncapped, carrying the ceiling for later
    // alternatives. If screening now supplies a finite effort ceiling, it
    // must not be higher than that readiness ceiling. Tests retain their
    // established screening behavior and no-cap members remain untouched.
    const isTest = out.benchmark === true ||
      (typeof cgaIsTestExercise === "function" && cgaIsTestExercise(out));
    const resistance = exercise.weighted || out.unit === "reps";
    if (!isTest && resistance && Number.isFinite(next) && Number.isFinite(out.readinessAlternativeCap)) {
      next = Math.min(next, out.readinessAlternativeCap);
    }
    if (next !== cap) out = { ...out, cap: next, screeningCapped: true };
  }
  return out;
}
function screeningApplyCaps(session, caps) {
  if (!session || !Array.isArray(session.exercises)) return session;
  if (!caps.bodyweightOnly && !caps.rpeCap) return session;
  return { ...session, exercises: session.exercises.map(exercise => screeningCapExercise(exercise, caps)), screeningCaps: caps };
}

// --- Shell wiring -----------------------------------------------------------
const screeningState = (() => {
  try {
    const raw = document.querySelector('meta[name="screening"]')?.content ?? "";
    if (!raw || raw.startsWith("__")) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
})();
const screeningCaps = screeningCapsFor(screeningState);
if (screeningCaps && (screeningCaps.bodyweightOnly || screeningCaps.rpeCap)) {
  const baseGetSession = getSession;
  getSession = function (weekIndex, dayIndex, record) {
    return screeningApplyCaps(baseGetSession(weekIndex, dayIndex, record), screeningCaps);
  };
  if (typeof swapChoices === "function") {
    const baseSwapChoices = swapChoices;
    swapChoices = function (exercise, style) {
      const choices = baseSwapChoices(exercise, style);
      if (screeningCaps.bodyweightOnly) {
        return choices.filter(choice => !choice.weighted)
          .map(choice => screeningCapExercise(choice, screeningCaps));
      }
      return choices.map(choice => screeningCapExercise(choice, screeningCaps));
    };
  }
}

// --- The panel ---------------------------------------------------------------
// A banner (and, while unscreened, the attestation form) rendered into
// #screening-root, outside the app's #view so tab re-renders never
// disturb it. Submission posts only the birth YEAR, the seven answers
// and the underage flag the device computed — never the birth date.
function screeningTodayISO() {
  const now = new Date();
  const pad = value => String(value).padStart(2, "0");
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}
function screeningRenderPanel() {
  const root = document.getElementById("screening-root");
  if (!root || !screeningState) return;
  const caps = screeningCaps ?? {};
  if (screeningState.status === "unscreened") {
    root.innerHTML = `
<section class="screening-banner" aria-label="Safety screening">
<p><strong>Before you train: a 2-minute safety screening.</strong>
Until it is done, your workouts stay capped — bodyweight only, effort at or under RPE 5.</p>
<button type="button" class="screening-open">Complete my screening</button>
<form class="screening-form" hidden>
<label>Date of birth<input name="dob" type="date" required></label>
<p>Complete the PAR-Q+ (the standard readiness questionnaire) on the
<a href="${PARQ_URL}" target="_blank" rel="noopener">official PAR-Q+ page</a>,
then record your answers here — they are the same seven questions.</p>
${PARQ_QUESTIONS.map((question, index) => `
<fieldset class="screening-q"><legend>${index + 1}. ${question}</legend>
<label><input type="radio" name="parq-${index}" value="yes" required> Yes</label>
<label><input type="radio" name="parq-${index}" value="no" required> No</label>
</fieldset>`).join("")}
<label class="screening-attest"><input name="attest" type="checkbox" required>
I completed the PAR-Q+ and these answers are true for me today.</label>
<p class="screening-error" role="alert" hidden></p>
<button type="submit">Save my screening</button>
</form>
</section>`;
    const form = root.querySelector(".screening-form");
    root.querySelector(".screening-open").addEventListener("click", () => { form.hidden = !form.hidden; });
    form.addEventListener("submit", async event => {
      event.preventDefault();
      const error = form.querySelector(".screening-error");
      const dob = form.querySelector('[name="dob"]').value;
      const answers = PARQ_QUESTIONS.map((_, index) =>
        form.querySelector(`[name="parq-${index}"]:checked`)?.value === "yes");
      const decision = screeningDecision({ birthDate: dob, today: screeningTodayISO(), answers, coachCleared: false });
      if (decision.age === null) {
        error.textContent = "Enter your date of birth to continue.";
        error.hidden = false;
        return;
      }
      try {
        const response = await fetch("/api/screening", {
          method: "POST",
          headers:{"Content-Type":"application/json",...(typeof accountContextHeaders==="function"?accountContextHeaders():{})},
          body: JSON.stringify({
            birthYear: Number(dob.slice(0, 4)),
            underage: decision.underage,
            answers,
            attested: true
          })
        });
        if (!response.ok) throw new Error("save failed");
        location.reload();
      } catch {
        error.textContent = "Your screening could not be saved — check your connection and try again.";
        error.hidden = false;
      }
    });
  } else if (screeningState.status === "pending_clearance") {
    root.innerHTML = `
<section class="screening-banner" aria-label="Screening pending">
<p><strong>Screening received — clearance pending.</strong>
One or more of your answers needs your coach's clearance first, so your
workouts stay capped — bodyweight only, effort at or under RPE 5 — until
Jason clears you. Keep training; the caps lift on their own once he does.</p>
</section>`;
  } else if (caps.rpeCap) {
    root.innerHTML = `
<section class="screening-banner" aria-label="Effort cap">
<p><strong>Effort capped at RPE ${caps.rpeCap}.</strong>
Members 45 and over train under an RPE ${caps.rpeCap} ceiling until coach
clearance — your coach can lift it at any time.</p>
</section>`;
  }
}
if (typeof document !== "undefined") {
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", screeningRenderPanel);
  } else {
    screeningRenderPanel();
  }
}

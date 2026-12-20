// CGA Athletics — "About you" (master mandate §1).
//
// One short screen (#about) for every program: age, height, bodyweight
// (imperial or metric), training experience, goals, how physical the member's
// work is, training days per week and equipment. Stored privately on the
// server (GET/PUT /api/profile — the signed-in account's own row only);
// answers already given in the iPhone app's assessment prefill the form.
//
// What the answers change (and nothing else):
//   * work demands      → the readiness check-in's "usual work" tier;
//   * experience        → this program's plan-setup level, when the member saves;
//   * training days     → the weekly target in "Your last 7 days";
//   * goal, experience, equipment, days → CGA Coach's program finder starts
//     with those answers instead of asking again.
// Age, height and bodyweight are context only: they never set a weight, a
// level or a limit on their own, and nothing here diagnoses anything. PAR-Q+
// screening, the age gate, coach clearance and RPE caps are unchanged.

const cgaAboutState = { loaded: false, profile: null, prefill: null, draft: null, saving: false, error: "" };
const CGA_ABOUT_LATER_KEY = "cga-about-later";

function cgaAboutAccountKey(base) {
  let account = "local";
  try { if (typeof journalAccount !== "undefined" && journalAccount) account = journalAccount; } catch {}
  return base + ":" + account;
}
function cgaAboutPreview() {
  try { return typeof previewActive === "function" && previewActive(); } catch { return false; }
}
async function cgaAboutLoad() {
  try {
    const response = await fetch("/api/profile", { credentials: "same-origin", headers: { Accept: "application/json" } });
    if (!response.ok) return;
    const body = await response.json();
    cgaAboutState.profile = body.profile ?? null;
    cgaAboutState.prefill = body.prefill ?? null;
    cgaAboutState.loaded = true;
    if (cgaAboutState.profile) cgaAboutApply(cgaAboutState.profile, false);
    // Only the About you screen re-renders. On Workouts the invitation is
    // inserted on its own so nothing the member is typing is redrawn.
    if (location.hash === "#about") { if (typeof render === "function") render(); }
    else {
      const view = document.querySelector("#view");
      const layout = view?.querySelector(":scope > .workout-layout");
      const prompt = cgaAboutPromptHTML();
      if (layout && prompt && !view.querySelector(".cga-about-prompt")) layout.insertAdjacentHTML("beforebegin", prompt);
      const setup = view?.querySelector(".rpe-setup");
      if (setup && !setup.querySelector(".cga-about-line")) setup.insertAdjacentHTML("beforeend", cgaAboutSummaryHTML());
    }
  } catch { /* offline: the form shows when the profile can be read */ }
}
// Feed the profile into the existing systems. On save the member's explicit
// answers update their readiness work tier and plan level; on load they only
// fill what is still unset on this device.
function cgaAboutApply(profile, saving) {
  if (!profile) return;
  try {
    if (typeof cgaSetJobTier === "function" && typeof cgaJobTier === "function" && (saving || !cgaJobTier())) cgaSetJobTier(profile.jobTier);
  } catch {}
  if (saving && !cgaAboutPreview()) {
    try {
      if (typeof rpeSettings === "function" && typeof rpeSaveSettings === "function") {
        const settings = rpeSettings();
        const level = cgaProfileRules.planExperience(profile.experience);
        if (settings && "experience" in settings && level && ["novice", "intermediate", "experienced"].includes(settings.experience)) {
          settings.experience = level;
          rpeSaveSettings(settings);
        }
      }
    } catch {}
  }
}
// Weekly target for the progress report: the days the member trains, 1–5.
function cgaAboutWeeklyTarget(fallback = 2) {
  const days = cgaAboutState.profile?.daysPerWeek;
  return Number.isInteger(days) ? Math.min(5, Math.max(1, days)) : fallback;
}
// CGA Coach's program finder answers from the profile (never re-asked).
function cgaAboutFinderAnswers() {
  const p = cgaAboutState.profile;
  if (!p) return null;
  const goalMap = { strength: "strength", muscle: "muscle", speed: "speed", sport: "sport", conditioning: "conditioning", fat_loss: "conditioning", everyday: "everyday", health: "everyday" };
  return {
    goal: goalMap[p.goals?.[0]] ?? undefined,
    experience: p.experience,
    equipment: { full_gym: "gym", home_gym: "gym", dumbbells: "dumbbells", minimal: "minimal" }[p.equipment],
    time: p.daysPerWeek <= 2 || (p.minutes != null && p.minutes <= 30) ? "short" : p.daysPerWeek >= 4 ? "more" : "standard"
  };
}
function cgaAboutAge(profile) {
  return profile?.birthYear ? new Date().getFullYear() - profile.birthYear : null;
}
// The workout page's one-line invitation until the member answers or says later.
function cgaAboutPromptHTML() {
  if (!cgaAboutState.loaded || cgaAboutState.profile || cgaAboutPreview()) return "";
  try { if (localStorage.getItem(cgaAboutAccountKey(CGA_ABOUT_LATER_KEY))) return ""; } catch {}
  return `<section class="panel cga-about-prompt" aria-label="About you">
    <div><p class="eyebrow">ABOUT YOU · 1 MINUTE</p><p>Tell CGA a little about you so your plan, readiness and coaching fit${cgaAboutState.prefill ? " — your app answers are already filled in" : ""}.</p></div>
    <div class="cga-about-prompt-actions"><a class="button primary" href="#about">Set up</a><button type="button" class="button" data-cga-about-later>Later</button></div>
  </section>`;
}
function cgaAboutSummaryHTML() {
  const p = cgaAboutState.profile;
  if (!cgaAboutState.loaded || cgaAboutPreview()) return "";
  if (!p) return `<p class="cga-about-line"><a href="#about">About you</a> · not set up yet</p>`;
  const L = cgaProfileRules.LABELS;
  return `<p class="cga-about-line"><a href="#about">About you</a> · ${escapeHTML(L.experience[p.experience] ?? "")} · ${p.daysPerWeek} ${p.daysPerWeek === 1 ? "day" : "days"} a week · Edit</p>`;
}
function cgaAboutDraft() {
  if (cgaAboutState.draft) return cgaAboutState.draft;
  const base = cgaAboutState.profile ?? { units: "imperial", goals: [], ...(cgaAboutState.prefill ?? {}) };
  cgaAboutState.draft = { units: "imperial", goals: [], ...base, goals: [...(base.goals ?? [])] };
  return cgaAboutState.draft;
}
function cgaAboutChoice(name, value, label, checked, type = "radio") {
  return `<label class="cga-about-choice"><input type="${type}" name="${name}" value="${escapeHTML(String(value))}" ${checked ? "checked" : ""}><span>${escapeHTML(label)}</span></label>`;
}
function renderAboutYou() {
  if (!cgaAboutState.loaded) return `<section class="panel"><h2>About you</h2><p>Loading your profile…</p></section>`;
  const d = cgaAboutDraft();
  const R = cgaProfileRules, L = R.LABELS;
  const metric = d.units === "metric";
  const ftIn = d.heightCm ? R.cmToFtIn(d.heightCm) : { ft: "", in: "" };
  const year = new Date().getFullYear();
  const readOnly = cgaAboutPreview();
  return `<section class="panel cga-about" aria-labelledby="cga-about-heading">
    <p class="eyebrow">YOUR PROFILE</p>
    <h2 id="cga-about-heading" tabindex="-1">About you</h2>
    <p class="intro">A few answers so CGA fits your plan to you. You can change them any time.</p>
    ${readOnly ? `<p class="notice">Control-room preview: this form is read-only and saves nothing.</p>` : ""}
    <form id="cga-about-form" novalidate>
      <fieldset class="cga-about-units"><legend>Units</legend>
        ${cgaAboutChoice("units", "imperial", "lb · ft/in", !metric)}${cgaAboutChoice("units", "metric", "kg · cm", metric)}</fieldset>
      <div class="cga-about-grid">
        <label class="field">Birth year<input name="birthYear" type="number" inputmode="numeric" min="${year - 100}" max="${year - 13}" value="${d.birthYear ?? ""}" placeholder="e.g. 1985"></label>
        ${metric ? `<label class="field">Height (cm)<input name="heightCm" type="number" inputmode="decimal" min="120" max="230" step="0.5" value="${d.heightCm ?? ""}" placeholder="optional"></label>` :
          `<div class="field cga-about-height"><span>Height</span><span class="cga-about-pair"><input name="heightFt" aria-label="Height, feet" type="number" inputmode="numeric" min="3" max="7" value="${ftIn.ft}" placeholder="ft"><input name="heightIn" aria-label="Height, inches" type="number" inputmode="numeric" min="0" max="11" value="${ftIn.in}" placeholder="in"></span></div>`}
        <label class="field">Bodyweight (${metric ? "kg" : "lb"})<input name="weight" type="number" inputmode="decimal" min="${metric ? 30 : 66}" max="${metric ? 300 : 660}" step="${metric ? 0.5 : 1}" value="${d.weightKg ? (metric ? d.weightKg : R.kgToLb(d.weightKg)) : ""}" placeholder="optional"></label>
      </div>
      <fieldset><legend>What are you training for?</legend><div class="cga-about-choices">${cgaProgramMatch.PATHWAYS.map(([v,label]) => cgaAboutChoice("pathway",v,label,d.pathway === v)).join("")}</div>
        <label class="field">Sport (if applicable)<select name="sport"><option value="">No specific sport</option>${cgaProgramMatch.SPORTS.filter(([v])=>v !== "none").map(([v,label])=>`<option value="${v}"${d.sport === v ? " selected" : ""}>${escapeHTML(label)}</option>`).join("")}</select></label></fieldset>
      <fieldset><legend>How long can you train?</legend><div class="cga-about-choices">${[20,30,45,60].map(v => cgaAboutChoice("minutes",v,`${v} min${v === 60 ? "+" : ""}`,d.minutes === v)).join("")}</div></fieldset>
      <fieldset><legend>Training experience</legend><div class="cga-about-choices">${R.EXPERIENCE.map(v => cgaAboutChoice("experience", v, L.experience[v], d.experience === v)).join("")}</div></fieldset>
      <fieldset><legend>Main goals <small>(choose up to 3)</small></legend><div class="cga-about-choices">${R.GOALS.map(v => cgaAboutChoice("goals", v, L.goals[v], d.goals.includes(v), "checkbox")).join("")}</div></fieldset>
      <fieldset><legend>How physical is your work?</legend><div class="cga-about-choices">${[1, 2, 3].map(v => cgaAboutChoice("jobTier", v, L.jobTier[v], d.jobTier === v)).join("")}</div></fieldset>
      <fieldset><legend>Days a week you usually train</legend><div class="cga-about-days">${[1, 2, 3, 4, 5, 6, 7].map(v => cgaAboutChoice("daysPerWeek", v, String(v), d.daysPerWeek === v)).join("")}</div></fieldset>
      <fieldset><legend>Equipment you can use</legend><div class="cga-about-choices">${R.EQUIPMENT.map(v => cgaAboutChoice("equipment", v, L.equipment[v], d.equipment === v)).join("")}</div></fieldset>
      <details class="cga-about-why"><summary>How CGA uses this</summary><ul>${R.profileUses.map(([k, v]) => `<li><strong>${escapeHTML(k)}.</strong> ${escapeHTML(v)}</li>`).join("")}</ul>
        <p>Your profile is private to your account, is never shown to other members, and is deleted with your account. Screening, age limits, coach clearance and effort limits always still apply.</p></details>
      <p class="cga-about-error" role="alert">${escapeHTML(cgaAboutState.error)}</p>
      <div class="actions"><button type="submit" class="button primary" name="saveAction" value="match" ${readOnly || cgaAboutState.saving ? "disabled" : ""}>${cgaAboutState.saving ? "Saving…" : "Save &amp; find my program"}</button><button type="submit" class="button" name="saveAction" value="save" ${readOnly || cgaAboutState.saving ? "disabled" : ""}>Save</button><a class="button" href="#workouts">Back to workouts</a></div>
    </form>
  </section>`;
}
// Read the form into a profile in the stored (metric) shape.
function cgaAboutRead(form) {
  const R = cgaProfileRules;
  const data = new FormData(form);
  const num = name => { const v = data.get(name); return v === null || v === "" ? null : Number(v); };
  const units = data.get("units") === "metric" ? "metric" : "imperial";
  let heightCm = null;
  if (units === "metric") heightCm = num("heightCm");
  else if (num("heightFt") != null) heightCm = R.ftInToCm(num("heightFt"), num("heightIn") ?? 0);
  const weight = num("weight");
  return {
    units, birthYear: num("birthYear"),
    heightCm, weightKg: weight == null ? null : units === "metric" ? weight : R.lbToKg(weight),
    experience: data.get("experience") ?? undefined, goals: data.getAll("goals"),
    jobTier: num("jobTier"), daysPerWeek: num("daysPerWeek"), equipment: data.get("equipment") ?? undefined,
    ...(data.get("pathway") ? {pathway:data.get("pathway"),sport:data.get("sport") || "none"} : {}),
    ...(num("minutes") != null ? {minutes:num("minutes")} : {})
  };
}
document.addEventListener("change", event => {
  const form = event.target.closest?.("#cga-about-form");
  if (!form) return;
  const draft = cgaAboutRead(form);
  if (draft.goals.length > 3) { event.target.checked = false; draft.goals = draft.goals.filter(g => g !== event.target.value); cgaAboutState.error = "Choose up to three goals."; }
  else cgaAboutState.error = "";
  const unitsChanged = draft.units !== cgaAboutDraft().units;
  cgaAboutState.draft = draft;
  if (unitsChanged && typeof render === "function") render();
  else form.querySelector(".cga-about-error").textContent = cgaAboutState.error;
});
// Keep typed values in the draft so a background re-render (journal sync)
// never wipes a half-filled form.
document.addEventListener("input", event => {
  const form = event.target.closest?.("#cga-about-form");
  if (!form) return;
  const draft = cgaAboutRead(form);
  if (draft.units === cgaAboutDraft().units) cgaAboutState.draft = draft;
});
document.addEventListener("submit", async event => {
  const form = event.target.closest?.("#cga-about-form");
  if (!form) return;
  event.preventDefault();
  if (cgaAboutPreview()) return;
  const wantsMatch = event.submitter?.value === "match";
  const profile = cgaAboutRead(form);
  const checked = cgaProfileRules.validate(profile);
  if (!checked.ok) { cgaAboutState.error = checked.error; form.querySelector(".cga-about-error").textContent = checked.error; return; }
  cgaAboutState.saving = true; cgaAboutState.draft = profile;
  if (typeof render === "function") render();
  try {
    const response = await fetch("/api/profile", { method: "PUT", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ profile }) });
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || "Couldn't save. Try again.");
    cgaAboutState.profile = body.profile; cgaAboutState.draft = null; cgaAboutState.error = "";
    cgaAboutApply(body.profile, true);
    if (typeof notify === "function") notify("Saved. Your plan setup, readiness and coaching now use your answers.");
    if (wantsMatch) location.href = "/programs/find?personal=1";
    else location.hash = "workouts";
  } catch (error) {
    cgaAboutState.error = error.message || "Couldn't save. Try again.";
  } finally {
    cgaAboutState.saving = false;
    if (typeof render === "function") render();
  }
});
document.addEventListener("click", event => {
  if (!event.target.closest?.("[data-cga-about-later]")) return;
  try { localStorage.setItem(cgaAboutAccountKey(CGA_ABOUT_LATER_KEY), "1"); } catch {}
  event.target.closest(".cga-about-prompt")?.remove();
});
if (typeof window !== "undefined" && typeof fetch === "function") cgaAboutLoad();

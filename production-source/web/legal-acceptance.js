// Versioned legal acceptance (Issue #294) — technical preparation only.
// Inert unless the server sends an active, counsel/owner-approved document
// set in the shell meta. The screen lists each required document (terms and
// privacy notice separately), has its own unchecked checkbox per kind, and
// saves each kind with its own affirmative acceptance. Optional tracker or
// marketing consent is never bundled and never gates a workout. "Not now"
// closes the dialog: account access, subscription management, cancellation,
// support, deletion and existing workouts stay available.
(() => {
  const readMeta = () => {
    try {
      const raw = document.querySelector('meta[name="legal-acceptance"]')?.content ?? "";
      const value = raw ? JSON.parse(raw) : null;
      if (!value || value.active !== true || !Array.isArray(value.documents) || !value.documents.length) return null;
      const valid = value.documents.every(doc => doc && typeof doc.kind === "string" && doc.kind &&
        typeof doc.version === "string" && doc.version &&
        typeof doc.contentSha256 === "string" && /^[0-9a-f]{64}$/.test(doc.contentSha256) &&
        Array.isArray(doc.text) && doc.text.length && doc.text.every(line => typeof line === "string"));
      return valid ? value : null;
    } catch { return null; }
  };
  const config = readMeta();
  const api = {active: false, accepted: false, open(){}, state: {}};
  window.cgaLegalAcceptance = api;
  if (!config) return;
  api.active = true;
  const requiredDocs = config.documents.filter(doc => doc.required === true && doc.kind !== "tracker_consent" && doc.kind !== "marketing_consent");
  const isAccepted = doc => doc.accepted === true;
  const state = {accepted: requiredDocs.every(isAccepted), pending: null, saving: false};
  api.accepted = state.accepted;
  api.state = state;

  const labels = {terms: "Terms of Use", privacy_notice: "Privacy notice"};
  const docLabel = doc => labels[doc.kind] ?? doc.kind;
  if (!requiredDocs.length) return;

  const dialog = document.createElement("div");
  dialog.className = "risk-ack-backdrop";
  dialog.hidden = true;
  const card = document.createElement("section");
  card.className = "risk-ack legal-acceptance";
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-modal", "true");
  card.setAttribute("aria-labelledby", "legal-acceptance-title");
  dialog.append(card);
  document.body.append(dialog);

  const openDialog = () => {
    if (dialog.hidden === false) return;
    card.replaceChildren();
    const kicker = document.createElement("p");
    kicker.className = "risk-ack-kicker";
    kicker.textContent = "BEFORE YOUR NEXT WORKOUT";
    const title = document.createElement("h2");
    title.id = "legal-acceptance-title";
    title.tabIndex = -1;
    title.textContent = "Review the current terms";
    card.append(kicker, title);
    const pending = requiredDocs.filter(doc => !isAccepted(doc));
    const boxes = [];
    for (const doc of pending) {
      const heading = document.createElement("p");
      const strong = document.createElement("strong");
      strong.textContent = docLabel(doc) + " · version " + doc.version;
      heading.append(strong);
      card.append(heading);
      for (const line of doc.text) {
        const p = document.createElement("p");
        p.textContent = line;
        card.append(p);
      }
      const label = document.createElement("label");
      label.className = "risk-ack-check";
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.id = "legal-" + doc.kind + "-checkbox";
      checkbox.checked = false;
      const checkText = document.createElement("span");
      checkText.textContent = "I accept the " + docLabel(doc) + " (version " + doc.version + ").";
      label.append(checkbox, checkText);
      card.append(label);
      boxes.push({doc, checkbox});
    }
    const error = document.createElement("p");
    error.className = "risk-ack-error";
    error.setAttribute("role", "alert");
    error.hidden = true;
    const actions = document.createElement("div");
    actions.className = "risk-ack-actions";
    const continueButton = document.createElement("button");
    continueButton.type = "button";
    continueButton.id = "legal-acceptance-continue";
    continueButton.className = "button primary";
    continueButton.textContent = "Accept & Continue";
    continueButton.disabled = true;
    const backButton = document.createElement("button");
    backButton.type = "button";
    backButton.id = "legal-acceptance-back";
    backButton.className = "button";
    backButton.textContent = "Not now";
    actions.append(continueButton, backButton);
    const note = document.createElement("p");
    note.className = "risk-ack-note";
    note.textContent = "Your account, subscription, cancellation, support, deletion and existing training history stay available. You can review this before a new workout.";
    card.append(error, actions, note);
    dialog.hidden = false;
    const syncButton = () => {
      continueButton.disabled = state.saving || boxes.some(box => !box.checkbox.checked);
    };
    for (const box of boxes) {
      box.checkbox.addEventListener("change", () => { error.hidden = true; syncButton(); });
    }
    backButton.addEventListener("click", () => { dialog.hidden = true; });
    continueButton.addEventListener("click", async () => {
      if (state.saving || boxes.some(box => !box.checkbox.checked)) return;
      state.saving = true;
      continueButton.disabled = true;
      error.hidden = true;
      try {
        for (const box of boxes) {
          if (isAccepted(box.doc)) continue;
          const response = await fetch("/api/legal-acceptance", {
            method: "POST",
            credentials: "same-origin",
            headers: {"Content-Type": "application/json", Accept: "application/json"},
            body: JSON.stringify({kind: box.doc.kind, version: box.doc.version, contentSha256: box.doc.contentSha256, accepted: true})
          });
          const body = await response.json().catch(() => ({}));
          if (!response.ok || body.ok !== true) throw new Error(body.error || "save failed");
          box.doc.accepted = true;
        }
        state.saving = false;
        state.accepted = requiredDocs.every(isAccepted);
        api.accepted = state.accepted;
        dialog.hidden = true;
        const target = state.pending;
        state.pending = null;
        if (target && document.contains(target)) target.click();
      } catch {
        state.saving = false;
        syncButton();
        error.textContent = "Your acceptance could not be saved — check your connection and try again.";
        error.hidden = false;
      }
    });
    title.focus({preventScroll: true});
  };
  api.open = openDialog;

  document.addEventListener("click", event => {
    if (state.accepted) return;
    const target = event.target?.closest?.("#start-workout, [data-rpe-start-now]");
    if (!target) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    state.pending = target;
    openDialog();
  }, true);
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && dialog.hidden === false) dialog.hidden = true;
  });
})();

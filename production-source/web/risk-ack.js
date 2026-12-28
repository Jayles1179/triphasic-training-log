// Health & Exercise Risk Acknowledgment (Issue #216) — technical prep only.
// Inert unless the server sends an active, approved version in the shell meta.
// The screen has one unchecked checkbox and Acknowledge & Continue; it never
// asks for a signature and never blocks account or subscription management.
(() => {
  const readMeta = () => {
    try {
      const raw = document.querySelector('meta[name="risk-ack"]')?.content ?? "";
      const value = raw ? JSON.parse(raw) : null;
      if (!value || value.active !== true || typeof value.version !== "string" ||
          !value.version || !Array.isArray(value.text) || !value.text.length ||
          typeof value.contentSha256 !== "string") return null;
      return value;
    } catch { return null; }
  };
  const config = readMeta();
  const api = {active: false, accepted: false, open(){}, state: {}};
  window.cgaRiskAck = api;
  if (!config) return;
  api.active = true;
  const state = {accepted: !config.required || config.acceptedVersion === config.version,
    pending: null, saving: false, records: null, recordLoaded: false};
  api.accepted = state.accepted;
  api.state = state;

  const dialog = document.createElement("div");
  dialog.className = "risk-ack-backdrop";
  dialog.hidden = true;
  const card = document.createElement("section");
  card.className = "risk-ack";
  card.setAttribute("role", "dialog");
  card.setAttribute("aria-modal", "true");
  card.setAttribute("aria-labelledby", "risk-ack-title");
  dialog.append(card);
  document.body.append(dialog);

  const openDialog = () => {
    if (dialog.hidden === false) return;
    card.replaceChildren();
    const kicker = document.createElement("p");
    kicker.className = "risk-ack-kicker";
    kicker.textContent = "BEFORE YOU BEGIN";
    const title = document.createElement("h2");
    title.id = "risk-ack-title";
    title.tabIndex = -1;
    title.textContent = "Before You Begin";
    card.append(kicker, title);
    for (const line of config.text) {
      const p = document.createElement("p");
      p.textContent = line;
      card.append(p);
    }
    const label = document.createElement("label");
    label.className = "risk-ack-check";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.id = "risk-ack-checkbox";
    checkbox.checked = false;
    const checkText = document.createElement("span");
    checkText.textContent = "I have read and understand this acknowledgment.";
    label.append(checkbox, checkText);
    const error = document.createElement("p");
    error.className = "risk-ack-error";
    error.setAttribute("role", "alert");
    error.hidden = true;
    const actions = document.createElement("div");
    actions.className = "risk-ack-actions";
    const continueButton = document.createElement("button");
    continueButton.type = "button";
    continueButton.id = "risk-ack-continue";
    continueButton.className = "button primary";
    continueButton.textContent = "Acknowledge & Continue";
    continueButton.disabled = true;
    const backButton = document.createElement("button");
    backButton.type = "button";
    backButton.id = "risk-ack-back";
    backButton.className = "button";
    backButton.textContent = "Not now";
    actions.append(continueButton, backButton);
    const note = document.createElement("p");
    note.className = "risk-ack-note";
    note.textContent = "Your account and training history stay saved. You can return to this before your first workout.";
    card.append(label, error, actions, note);
    dialog.hidden = false;
    checkbox.addEventListener("change", () => {
      continueButton.disabled = !checkbox.checked || state.saving;
      error.hidden = true;
    });
    backButton.addEventListener("click", () => { dialog.hidden = true; });
    continueButton.addEventListener("click", async () => {
      if (!checkbox.checked || state.saving) return;
      state.saving = true;
      continueButton.disabled = true;
      error.hidden = true;
      try {
        const response = await fetch("/api/risk-ack", {
          method: "POST",
          credentials: "same-origin",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ acknowledged: true, version: config.version, contentSha256: config.contentSha256 })
        });
        const body = await response.json().catch(() => ({}));
        if (!response.ok || body.ok !== true) throw new Error(body.error || "save failed");
        state.accepted = true;
        api.accepted = true;
        state.saving = false;
        dialog.hidden = true;
        checkbox.checked = false;
        const pending = state.pending;
        state.pending = null;
        if (pending && document.contains(pending)) pending.click();
      } catch {
        state.saving = false;
        continueButton.disabled = !checkbox.checked;
        error.textContent = "Your acknowledgment could not be saved — check your connection and try again.";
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

  const formatDate = value => {
    if (!value) return "";
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? String(value) : date.toLocaleString();
  };
  const recordHash = record => record.version + "|" + record.contentSha256 + "|" + record.acceptedAt;
  const renderRecordPanel = () => {
    const view = document.getElementById("view");
    if (!view || !view.querySelector("#progress-heading") || !state.records?.length) return;
    const existing = view.querySelector("#risk-ack-record");
    const signature = state.records.map(recordHash).join(";");
    if (existing) {
      if (existing.dataset.signature === signature) return;
      existing.remove();
    }
    const details = document.createElement("details");
    details.id = "risk-ack-record";
    details.className = "panel risk-ack-record";
    details.dataset.signature = signature;
    const summary = document.createElement("summary");
    summary.textContent = "Your acknowledgment record";
    details.append(summary);
    for (const record of state.records) {
      const heading = document.createElement("p");
      heading.innerHTML = "<strong></strong>";
      heading.firstChild.textContent = "Version " + record.version + " · accepted " + formatDate(record.acceptedAt);
      const text = document.createElement("div");
      text.className = "risk-ack-record-text";
      text.textContent = record.text.join("\n");
      const copy = document.createElement("button");
      copy.type = "button";
      copy.className = "button";
      copy.textContent = "Copy accepted text";
      copy.addEventListener("click", async () => {
        try { await navigator.clipboard?.writeText(record.text.join("\n")); copy.textContent = "Copied"; }
        catch { copy.textContent = "Select the text to copy"; }
      });
      details.append(heading, text, copy);
    }
    view.append(details);
  };
  const loadRecords = async () => {
    if (state.recordLoaded) return;
    state.recordLoaded = true;
    try {
      const response = await fetch("/api/risk-ack", { credentials: "same-origin", headers: { Accept: "application/json" } });
      if (!response.ok) return;
      const body = await response.json();
      state.records = Array.isArray(body.records) ? body.records : [];
      renderRecordPanel();
    } catch { state.recordLoaded = false; }
  };
  const observer = new MutationObserver(() => renderRecordPanel());
  const view = document.getElementById("view");
  if (view) observer.observe(view, {childList: true, subtree: true});
  window.addEventListener("hashchange", () => { if (state.accepted) loadRecords(); });
  if (state.accepted) loadRecords();
})();

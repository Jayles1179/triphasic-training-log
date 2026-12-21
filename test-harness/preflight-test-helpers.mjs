// Exercise the opt-in detailed safety path via the new launch gate.
export function openDetailedPreflight(doc) {
  let sheet=doc.querySelector("#cga-preflight");
  if (!sheet && doc.querySelector("#start-workout")?.textContent.trim()==="Start workout" &&
      !doc.querySelector(".set-card")) {
    doc.querySelector("#start-workout").click();
    sheet=doc.querySelector("#cga-preflight");
  }
  const details=sheet?.querySelector(".cga-preflight-details");
  if (details && !details.open) details.open=true;
  return sheet?.querySelector("[data-rpe-checkin='energy']") ?? null;
}
export function acceptPreflight(doc) {
  // A workout launch is two taps for a new session; resume is still one tap.
  doc.querySelector("#start-workout")?.click();
  doc.querySelector("[data-preflight-start]")?.click();
}

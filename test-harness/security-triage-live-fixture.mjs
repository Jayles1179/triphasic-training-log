// Synthetic fixture for the isolated live Semgrep triage check (test PR only).
// This file is test data. No app code imports or executes it.
// It is not merged into main.
export function syntheticTriageFixture(element, value) {
  element.innerHTML = value;
}

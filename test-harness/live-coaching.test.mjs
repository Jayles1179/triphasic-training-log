// CGA Live Coaching (Dec 21 2026): direction states, interactive RPE,
// rest tips, and the missing-data contract — null/undefined/empty/invalid
// reps or RPE must never produce a cap conclusion (increase OR reduce) in
// any program module or the stock progression engine.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const root = new URL("../", import.meta.url).pathname;
const read = p => readFileSync(root + p, "utf8");
const app = read("production-source/web/app.js");
const css = read("production-source/web/style.css");

function extractFn(source, name) {
  const start = source.indexOf(`function ${name}(`);
  assert.ok(start >= 0, name);
  const next = source.indexOf("\nfunction ", start + 10);
  return source.slice(start, next < 0 ? undefined : next);
}

// --- Direction states: text + icon, never color alone --------------------
const liveCtx = vm.createContext({ console });
const liveStart = app.indexOf("// ---- CGA Live Coaching");
const liveEnd = app.indexOf("function workoutElapsed", liveStart);
assert.ok(liveStart >= 0 && liveEnd > liveStart);
vm.runInContext(app.slice(liveStart, liveEnd) +
  ";globalThis.api={cgaLiveDirection,cgaRestTipFor,cgaRestTips};", liveCtx);
const live = liveCtx.api;

test("direction states map every engine vocabulary to Increase/Maintain/Reduce", () => {
  for (const raw of ["Increase", "up", "Work up"]) {
    const d = live.cgaLiveDirection({ direction: raw });
    assert.equal(d.key, "increase", raw); assert.equal(d.label, "Increase"); assert.ok(d.icon);
  }
  for (const raw of ["Reduce", "down"]) {
    const d = live.cgaLiveDirection({ direction: raw });
    assert.equal(d.key, "reduce", raw); assert.equal(d.label, "Reduce"); assert.ok(d.icon);
  }
  for (const raw of ["Hold", "maintain", undefined, null, "", "bogus"]) {
    const d = live.cgaLiveDirection(raw == null || raw === "" || raw === "bogus" ? (raw === "bogus" ? { direction: raw } : null) : { direction: raw });
    assert.equal(d.key, "maintain", String(raw)); assert.equal(d.label, "Maintain"); assert.ok(d.icon);
  }
});

test("rest tips are a curated local library, deterministic per rest", () => {
  assert.ok(live.cgaRestTips.length >= 8);
  assert.equal(live.cgaRestTipFor("0-0:squat:0"), live.cgaRestTipFor("0-0:squat:0"));
  for (const tip of live.cgaRestTips) assert.ok(tip.length > 20 && !/https?:/.test(tip));
});

// --- Interactive RPE picker ----------------------------------------------
const rpeCtx = vm.createContext({
  console,
  validNumber: v => v !== "" && v != null && Number.isFinite(Number(v)),
  escapeHTML: v => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))
});
const rpeStart = app.indexOf("function rpeVisual(value)");
const rpeEnd = app.indexOf("function loggedEffortHTML", rpeStart);
vm.runInContext(app.slice(rpeStart, rpeEnd) + ";globalThis.api={cgaRpePickerHTML};", rpeCtx);

test("RPE picker: 1-10 large colored choices, prescribed vs actual, plain language", () => {
  const html = rpeCtx.api.cgaRpePickerHTML({ cap: 8 }, 0, null);
  assert.match(html, /How hard did that feel\?/);
  assert.match(html, /Target RPE ≤ 8/);
  assert.equal((html.match(/data-cga-rpe=/g) || []).length, 10);
  for (const zone of ["easy", "moderate", "hard", "max"]) assert.ok(html.includes(`data-zone="${zone}"`), zone);
  assert.match(html, /1 is very light · 10 is max effort/);
  const rated = rpeCtx.api.cgaRpePickerHTML({ cap: 8 }, 1, 7);
  assert.match(rated, /data-cga-rpe="7"[^>]*aria-pressed="true"/);
  assert.match(rated, /You rated 7\/10/);
  const noCap = rpeCtx.api.cgaRpePickerHTML({}, 0, undefined);
  assert.doesNotMatch(noCap, /Target RPE/);
});

// --- Missing-data contract: every program adjustment ----------------------
const programFiles = [
  ["program-rpe.js", "rpeAdjustment"], ["program-athlete.js", "athAdjustment"],
  ["program-alloy.js", "athAdjustment"], ["program-cobalt.js", "athAdjustment"], ["program-vise.js", "athAdjustment"],
  ["program-conjugate.js", "conjAdjustment"], ["program-functional.js", "athAdjustment"],
  ["program-ignition.js", "athAdjustment"], ["program-essentials.js", "athAdjustment"],
  ["program-tut.js", "athAdjustment"]
];
const badSets = [
  { load: 185, reps: 5, rpe: null }, { load: 185, reps: 5, rpe: undefined },
  { load: 185, reps: 5, rpe: "" }, { load: 185, reps: 5 },
  { load: 185, reps: null, rpe: 5 }, { load: 185, reps: undefined, rpe: 5 },
  { load: 185, reps: "", rpe: 5 }, { load: 185, rpe: 5 },
  { load: 185, reps: 5, rpe: 0 }, { load: 185, reps: 5, rpe: 11 },
  { load: 185, reps: 5, rpe: "hard" }, { load: 185, reps: -1, rpe: 5 },
  { load: 185, reps: "five", rpe: 5 }, { load: null, reps: 5, rpe: 5 },
  { load: "", reps: 5, rpe: 5 }, null, undefined, {}
];
for (const [file, fn] of programFiles) {
  test(`${file}: missing/invalid reps or RPE yields no conclusion`, () => {
    const ctx = vm.createContext({ console });
    vm.runInContext(extractFn(read("production-source/web/" + file), fn) +
      `;globalThis.adjust=${fn};`, ctx);
    const exercise = { weighted: true, cap: 8, target: 5, perHand: false, id: "x" };
    for (const set of badSets) {
      assert.equal(ctx.adjust(exercise, set), null, `${file} ${JSON.stringify(set)}`);
    }
    // Complete data still concludes (engine preserved, not removed).
    assert.ok(ctx.adjust(exercise, { load: 185, reps: 5, rpe: 8 }) != null, file);
    assert.ok(ctx.adjust(exercise, { load: 185, reps: 3, rpe: 9 }) != null, file);
  });
}

test("stock progression: missing/invalid data yields no suggestion", () => {
  const ctx = vm.createContext({ console, exerciseLogKey: e => e.logKey ?? e.id });
  vm.runInContext(read("production-source/web/progression.js") +
    ";globalThis.api={nextSetSuggestion,loggedSetRow};", ctx);
  const squat = { id: "squat", weighted: true, cap: 8, target: 5 };
  for (const set of badSets) {
    assert.equal(ctx.api.nextSetSuggestion(squat, set), null, JSON.stringify(set));
  }
  assert.ok(ctx.api.nextSetSuggestion(squat, { load: 185, reps: 5, rpe: 6 }) != null);
  const row = ctx.api.loggedSetRow(
    { sets: { squat: [{ load: 185, value: 5, rpe: null }] } }, squat, 1);
  assert.equal(row.rpe, null);
  assert.equal(ctx.api.loggedSetRow(
    { sets: { squat: [{ load: 185, value: null, rpe: 7 }] } }, squat, 1), null);
});

// --- Card order, de-duplication, Not recorded, preview, density ----------
test("active card order: panel, tempo, demo, logging, RPE picker", () => {
  const logRow = app.slice(app.indexOf("function logRow("), app.indexOf("function adviceHTML"));
  const order = ["cga-active-exercise-title", "cgaLiveCoachingHTML", "workoutTempoBanner",
    "exerciseInlineDemoHTML", "log-row", "cgaRpePickerHTML", "technique"];
  const positions = order.map(s => logRow.indexOf(s));
  assert.ok(positions.every(p => p >= 0), order.join(","));
  assert.deepEqual([...positions].sort((a, b) => a - b), positions);
  assert.doesNotMatch(logRow, /cga-load-guidance|adviceHTML\(advice\)/);
  assert.doesNotMatch(app.slice(app.indexOf("function exerciseHTML"), app.indexOf("function cgaPracticeRoundHTML")),
    /adviceHTML\(advice\)/);
});

test("missing logged data reads Not recorded, never null", () => {
  assert.match(app, /weight Not recorded/);
  assert.match(app, /result Not recorded/);
  assert.match(app, /RPE Not recorded/);
  assert.match(app, /Previous weight\/reps\/RPE: Not recorded/);
  assert.doesNotMatch(app, /· \$\{escapeHTML\(String\(displayResult\(exercise,values\.value\)\)\)\}/);
});

test("why-this-weight, maintain/reduce framing, manual adjust preserved", () => {
  assert.match(app, /Why this weight\?/);
  assert.match(app, /not a failure/);
  assert.match(app, /maintain is progress/);
  assert.match(app, /adjust the weight by hand any time/);
  assert.match(app, /Readiness today:/);
  assert.match(app, /Safety limits:/);
});

test("preview indicator, rest tip paint, density education in CSS", () => {
  assert.match(app, /Preview · synthetic data/);
  assert.match(app, /synthetic isolation: nothing here is saved/);
  assert.match(app, /cgaRestTipFor\(visible\.key\)/);
  assert.match(css, /\.cga-live-increase\{--live-state:#22C55E\}/);
  assert.match(css, /\.cga-live-maintain\{--live-state:#F59E0B\}/);
  assert.match(css, /\.cga-live-reduce\{--live-state:#38BDF8\}/);
  assert.match(css, /\.set-card\.up-next \.cga-rpe-picker\{display:block\}/);
  assert.match(css, /\[data-density="compact"\] \.cga-live-instruction/);
  assert.match(css, /\.cga-rpe-choice\{min-height:56px/);
});

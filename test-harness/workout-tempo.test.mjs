// Exercise-specific tempo strip (Refs #54): restates only the tempo the
// program already wrote; never invents timing; stays out of the PULSE Tempo
// Line's way; every template's authored cue is matched to the right phases.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import vm from "node:vm";
const web = new URL("../production-source/web/", import.meta.url);
const app = readFileSync(new URL("app.js", web), "utf8");
const css = readFileSync(new URL("style.css", web), "utf8");
const start = app.indexOf("const workoutTempoPatterns"), end = app.indexOf("function logRow(");
const ctx = vm.createContext({ escapeHTML: v => String(v).replaceAll("&","&amp;").replaceAll("<","&lt;") });
vm.runInContext(app.slice(start, end) + ";this.cue=workoutTempoCue;this.banner=workoutTempoBanner;", ctx);
test("authored cues map to exact phases", () => {
  const cases = [
    ["Lower for about 2 sec, pause 3 sec, then drive up.", [["Lower","~2 sec"],["Pause","3 sec"],["Lift","Drive up"]]],
    ["Lower 5 sec, then drive up.", [["Lower","5 sec"],["Lift","Drive up"]]],
    ["Lower for three seconds and stand.", [["Lower","3 sec"]]],
    ["Take a full 3-second pause on the chest.", [["Pause","3 sec"]]],
    ["Control the descent and accelerate up.", [["Lower","Controlled"],["Lift","Accelerate"]]],
    ["Lower under control, then explode up.", [["Lower","Controlled"],["Lift","Explosive intent"]]],
    ["Pause briefly at the top.", [["Top","Brief pause"]]]
  ];
  for (const [detail, phases] of cases) assert.deepEqual(JSON.parse(JSON.stringify(ctx.cue({ unit: "reps", detail }))), phases, detail);
});
test("no tempo is invented", () => {
  assert.equal(ctx.banner({ unit: "reps", detail: "Rest 90 sec. RPE 8." }), "");
  assert.equal(ctx.banner({ unit: "sec", detail: "Lower 5 sec, then drive up." }), "", "timed holds keep their own clock");
  assert.equal(ctx.banner({ unit: "reps", tempo: "3-1-2", detail: "Lower 5 sec, then drive up." }), "", "PULSE Tempo Line owns tempo there");
  assert.equal(ctx.banner(null), "");
});
test("rendered strip is escaped, compact and labelled", () => {
  const html = ctx.banner({ unit: "reps/side", detail: "Lower under control and drive up smoothly." });
  assert.match(html, /^<p class="cga-tempo-banner" data-tempo-cue><span class="cga-tempo-label">Tempo<\/span>/);
  assert.match(html, /Lower<\/small> <strong>Controlled<\/strong>.*Lift<\/small> <strong>Smooth<\/strong>/);
});
test("the strip is placed on unlogged performed sets only and uses CGA tokens", () => {
  assert.match(app, /\$\{alreadyLogged \? "" : workoutTempoBanner\(exercise\)\}/);
  const rule = css.match(/\.cga-tempo-banner\{[^}]+\}/)[0];
  assert.match(rule, /var\(--cga-accent\)/);
  assert.doesNotMatch(rule, /#ff/i);
});
test("every authored tempo phrase in a template still matches", () => {
  const programs = readdirSync(web).filter(f => /^program.*\.js$/.test(f)).map(f => readFileSync(new URL(f, web), "utf8")).join("\n");
  for (const phrase of ["Lower 5 sec, then drive up.", "Lower for about 2 sec, pause 3 sec, then drive up.", "Control the descent and accelerate up."])
    assert.ok(programs.includes(phrase), phrase);
});

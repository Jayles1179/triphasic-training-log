// Live workout fixes (Refs #169, comment 8135106919).
// Source-level tests that fail on main 72876eb and pass with the four fixes.
// Geometry with iPhone safe areas is covered by the updated premium-workout-ui-v2-169.test.mjs landscape checks.
import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

const web=new URL("../production-source/web/",import.meta.url);
const css=readFileSync(new URL("style.css",web),"utf8");
const app=readFileSync(new URL("app.js",web),"utf8");

test("1. sync notice layout applies in landscape and to Furnace",()=>{
  assert.match(css,/@media\(max-width:600px\),\(max-height:500px\)\{[\s\S]*body\.cga-takeover>#journal-action-dock/);
  assert.doesNotMatch(css,/body\.cga-takeover:not\(\.cga-circuit\)>#journal-action-dock/);
});

test("2. landscape FINISH WORKOUT is fixed so the exercise card regains height",()=>{
  assert.match(css,/@media\(max-height:500px\)\{[\s\S]*body\.cga-takeover \.workout-panel>#cga-finish-bottom:not\(\[hidden\]\)\{[\s\S]*position:fixed/);
});

test("3. next set pre-fill does not claim it was already rated",()=>{
  assert.match(app,/Last set was .*\/10 — tap or type to rate this set/);
  assert.match(app,/rpeInput\.dataset\.cgaPrefill = "1"/);
  assert.match(app,/delete field\.dataset\.cgaPrefill/);
});

test("4. summary labels use fewer columns at 320 without shrinking text",()=>{
  assert.match(css,/@media\(max-width:340px\)\{[\s\S]*\.cga-end-notes \.cga-end-metrics\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
  assert.doesNotMatch(css,/cga-end-metric span\{font-size:\.5rem\}/);
});

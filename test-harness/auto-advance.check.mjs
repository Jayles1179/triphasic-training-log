import {httpFixture} from "./member-context-fixture.mjs";
// Auto-advance checks (v37, Item B).
//
// Drives the REAL app (served by ../local-preview.mjs from the production
// build) inside jsdom, seeding Jason's journal through the API before
// each load, and proves the landing rule:
//  (a) a fresh journal lands on Day 1 (week 0, day 0);
//  (b) a finished Day 1 lands on Day 2 — the boot landing comes from the
//      empty device cache, so this also proves the post-sync settle
//      re-lands from the server's journal;
//  (c) a started-but-unfinished day is resumed, never skipped;
//  (d) an untouched OPTIONAL day (Day 4 conditioning) never blocks the
//      next required day;
//  (e) a STARTED optional day is resumed like any other;
//  (f) when every required day is finished, the first untouched
//      optional day is the landing;
//  (g) a fully finished program lands on its last slot.
//
// Run: node auto-advance.check.mjs   (exit code 0 = all checks passed)
import { spawn } from "node:child_process";
import { JSDOM } from "jsdom";

const SOURCE_DIR = new URL("../production-source/", import.meta.url).pathname;
const results = [];
function check(name, condition, detail = "") {
  results.push({ name, pass: !!condition });
  console.log(`${condition ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(fn, timeout = 8000, step = 25) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    if (fn()) return true;
    await sleep(step);
  }
  return fn();
}

function startServer(port) {
  return new Promise((resolve, reject) => {
    const child = spawn("node", ["../local-preview.mjs", String(port)], { cwd: SOURCE_DIR });
    let out = "";
    child.stdout.on("data", chunk => {
      out += chunk;
      if (out.includes(`http://127.0.0.1:${port}`)) resolve(child);
    });
    child.stderr.on("data", chunk => process.stderr.write(`[preview] ${chunk}`));
    child.on("exit", code => reject(new Error(`preview exited early (${code}): ${out}`)));
    setTimeout(() => reject(new Error("preview did not start in time")), 10000);
  });
}

async function loadPage(origin) {
  const nodeFetch = globalThis.fetch;
  const nodeClone = globalThis.structuredClone;
  const html = await (await nodeFetch(origin + "/")).text();
  const dom = new JSDOM(html, {
    url: origin + "/",
    resources: "usable",
    runScripts: "dangerously",
    pretendToBeVisual: true,
    beforeParse(window) {
      window.structuredClone = value => nodeClone(value);
      window.CSS = window.CSS || {};
      window.CSS.escape = window.CSS.escape ||
        (value => String(value).replace(/[^a-zA-Z0-9_-]/g, c => "\\" + c));
      if (!window.Element.prototype.scrollIntoView) {
        window.Element.prototype.scrollIntoView = () => {};
      }
      window.fetch = async (input, init = {}) => {
        const url = new URL(typeof input === "string" ? input : input.url, origin + "/");
        const headers = new Headers(init.headers || {});
        if (!headers.has("Origin")) headers.set("Origin", origin);
        return nodeFetch(url, { ...init, headers });
      };
    }
  });
  const { window } = dom;
  const ready = await until(() => window.document.querySelector(".set-card"), 8000);
  if (!ready) throw new Error("app did not render set cards");
  const synced = await until(() =>
    window.document.querySelector("#journal-status")?.textContent === "Log synced", 8000);
  if (!synced) throw new Error("journal did not sync");
  return window;
}

const FINISHED = "2026-12-04T15:00:00.000Z";
const finishedRecord = () => ({ sets: {}, finished: FINISHED });
const partialRecord = () => ({ sets: { squat: { 0: { load: 100, value: 3, rpe: 7, done: true } } } });

async function seed(origin, sessions) {
  const response = await httpFixture(origin).journal("", {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Origin: origin },
    body: JSON.stringify({ sessions })
  });
  if (response.status !== 200) throw new Error(`seed failed (${response.status})`);
}

async function landingCase(name, sessions, expected) {
  const port = 8930 + Math.floor(Math.random() * 60);
  const server = await startServer(port);
  const origin = `http://127.0.0.1:${port}`;
  try {
    if (sessions) await seed(origin, sessions);
    const window = await loadPage(origin);
    const landed = window.eval("state.week + '-' + state.day");
    const pressed = window.document.querySelector(`[data-day="${landed.split("-")[1]}"]`)?.getAttribute("aria-pressed");
    check(name, landed === expected && pressed === "true", `landed ${landed}, expected ${expected}`);
    window.close();
  } finally {
    server.kill();
  }
}

await landingCase("(a) a fresh journal lands on Day 1", null, "0-0");
await landingCase("(b) a finished Day 1 lands on Day 2",
  { "0-0": finishedRecord() }, "0-1");
await landingCase("(c) a partial Day 1 is resumed, not skipped",
  { "0-0": partialRecord() }, "0-0");
await landingCase("(d) an untouched optional Day 4 does not block Week 2 Day 1",
  { "0-0": finishedRecord(), "0-1": finishedRecord(), "0-2": finishedRecord() }, "1-0");
await landingCase("(e) a started optional Day 4 is resumed",
  { "0-0": finishedRecord(), "0-1": finishedRecord(), "0-2": finishedRecord(), "0-3": partialRecord() }, "0-3");
{
  const all = {};
  for (let week = 0; week <= 47; week++) // six 8-week cycles (2026-12-13)
    for (let day = 0; day <= 2; day++) all[`${week}-${day}`] = finishedRecord();
  await landingCase("(f) with every required day finished, the first optional day is the landing", all, "0-3");
}
{
  const port = 8930 + Math.floor(Math.random() * 60);
  const server = await startServer(port);
  const origin = `http://127.0.0.1:${port}`;
  try {
    const all = {};
    for (let week = 0; week <= 47; week++) // six 8-week cycles (2026-12-13)
      for (let day = 0; day <= 3; day++) all[`${week}-${day}`] = finishedRecord();
    await seed(origin, all);
    const window = await loadPage(origin);
    check("(g) a fully finished program lands on its last slot",
      window.eval("state.week === CGA_TOTAL_WEEKS - 1 && state.day === days.length - 1") === true,
      window.eval("state.week + '-' + state.day"));
    window.close();
  } finally {
    server.kill();
  }
}

const failed = results.filter(result => !result.pass);
console.log(`\n${results.length - failed.length}/${results.length} auto-advance checks passed.`);
if (failed.length) process.exit(1);
console.log("PASS  auto-advance: fresh -> Day 1, finished -> next day, partial -> resumed, optional days never block and resume when started, finished program -> last slot.");

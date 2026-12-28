// Issue #272 P2: real Chromium loads each program, checks the exercise list
// before and after the real Start action for weeks 4, 8 and 9, and verifies
// the planned choices are saved at Start for every program.
import test from "node:test";
import assert from "node:assert/strict";
import {spawn, spawnSync} from "node:child_process";
import {createServer} from "node:http";
import {mkdtempSync, rmSync} from "node:fs";
import {readFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {randomUUID} from "node:crypto";
import {DatabaseSync} from "node:sqlite";
import {Readable} from "node:stream";
import {JSDOM} from "jsdom";
import {memberFixture} from "./member-context-fixture.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const sourceDir = join(root, "production-source");
const browser = [process.env.CHROME_PATH, "google-chrome", "chromium", "chromium-browser"]
  .filter(Boolean).find(cmd => spawnSync(cmd, ["--version"], {encoding: "utf8"}).status === 0);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function waitFor(label, check, timeout = 30000) {
  const deadline = Date.now() + timeout;
  let last;
  while (Date.now() < deadline) {
    try { last = await check(); if (last) return last; } catch (error) { last = error; }
    await sleep(100);
  }
  throw new Error("Timed out waiting for " + label + ": " + (last instanceof Error ? last.message : JSON.stringify(last)));
}
function preFlight() {
  return {readiness_score: 7, zone: "Sharp", tags: [], skipped: false,
    timestamp: "2026-12-01T18:00:00.000Z"};
}

test("real Chromium: planned exercise list stays the same through Start for every program in weeks 4, 8 and 9", async () => {
  assert.ok(browser, "Chrome/Chromium must be installed for the planned-start browser gate");
  const bundle = await readFile(join(sourceDir, "dist/server/index.js"));
  const {default: worker} = await import("data:text/javascript;base64," + bundle.toString("base64"));
  const db = new DatabaseSync(":memory:");
  db.exec(await readFile(join(sourceDir, "drizzle/0000_training_logs.sql"), "utf8"));
  const wrap = (sql, values = []) => {
    const statement = db.prepare(sql);
    return {first: async () => statement.get(...values), run: async () => statement.run(...values),
      all: async () => ({results: statement.all(...values)}), bind: (...next) => wrap(sql, next)};
  };
  const env = {
    DB: {prepare: sql => wrap(sql), async batch(statements) {
      db.exec("BEGIN");
      try { const out = []; for (const entry of statements) out.push(await entry.run()); db.exec("COMMIT"); return out; }
      catch (error) { db.exec("ROLLBACK"); throw error; }
    }},
    APP_PIN: "test-owner", SESSION_SECRET: "planned-start-browser-test"
  };
  let origin = "", originServer;
  await new Promise((resolve, reject) => {
    const server = createServer(async (req, res) => {
      try {
        const method = req.method;
        const body = method === "GET" || method === "HEAD" ? undefined : Readable.toWeb(req);
        const request = new Request(new URL(req.url, origin), {method, headers: new Headers(req.headers), body, duplex: "half"});
        const response = await worker.fetch(request, env);
        res.writeHead(response.status, Object.fromEntries(response.headers));
        res.end(Buffer.from(await response.arrayBuffer()));
      } catch (error) { res.writeHead(500); res.end(String(error)); }
    });
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      origin = "http://127.0.0.1:" + server.address().port;
      originServer = server;
      resolve();
    });
  });
  const send = (path, {cookie = "", method = "GET", body, form, context, revision} = {}) => {
    const headers = new Headers({Cookie: cookie, Origin: origin});
    if (context !== undefined) headers.set("X-CGA-Journal-Context", context);
    if (revision !== undefined) headers.set("X-CGA-Journal-Revision", revision);
    if (body !== undefined) headers.set("Content-Type", "application/json");
    if (form !== undefined) headers.set("Content-Type", "application/x-www-form-urlencoded");
    return Promise.resolve(worker.fetch(new Request(new URL(path, origin), {method, headers, redirect: "manual",
      ...(body !== undefined ? {body: JSON.stringify(body)} : form !== undefined ? {body: new URLSearchParams(form)} : {})}), env));
  };
  const fixture = memberFixture(send, origin);
  const cookieFrom = response => response.headers.getSetCookie().map(value => value.split(";")[0]).join("; ");
  async function signIn(pin) {
    const response = await send("/signin", {method: "POST", form: {pin}});
    assert.equal(response.status, 303, "fixture sign-in");
    return cookieFrom(response);
  }
  const field = (html, name) => {
    const dom = new JSDOM(html);
    try { return dom.window.document.querySelector('meta[name="' + name + '"]')?.content ?? null; }
    finally { dom.window.close(); }
  };
  const owner = await signIn(env.APP_PIN);
  async function accountFor(program, index) {
    const name = `plan-${program}-${index}-${randomUUID().slice(0, 8)}@example.test`;
    const createdProgram = ["triphasic", "megan"].includes(program) ? "rpe" : program;
    const created = await send("/members", {method: "POST", cookie: owner,
      form: {action: "create", adult: "1", name, program: createdProgram, all: "0"}});
    const html = await created.text(), pin = html.match(/their PIN is <strong>(\d{6})<\/strong>/)?.[1];
    assert.ok(pin, "synthetic .test account PIN issued");
    const row = db.prepare("SELECT user_id FROM accounts WHERE display_name=?").get(name);
    assert.ok(row?.user_id, "synthetic account row exists");
    if (createdProgram !== program) {
      db.prepare("UPDATE accounts SET program=? WHERE user_id=?").run(program, row.user_id);
      db.prepare("UPDATE entitlements SET program=? WHERE user_id=?").run(program, row.user_id);
    }
    let cookie = await signIn(pin);
    if (createdProgram === program) {
      const selected = await fixture.select(cookie, program);
      if (selected.status === 303 || selected.status === 302) cookie = [cookie, cookieFrom(selected)].filter(Boolean).join("; ");
    }
    const shell = await (await send("/", {cookie})).text();
    assert.equal(field(shell, "program-id"), program, program + " shell active");
    const cleared = await send("/members", {method: "POST", cookie: owner,
      form: {action: "screenclear", user_id: row.user_id}});
    assert.equal(cleared.status, 200, program + " owner screening clear");
    const ready = await (await send("/", {cookie})).text();
    const journalContext = field(ready, "journal-context");
    assert.match(journalContext ?? "", /^[A-Za-z0-9_-]{43}$/, program + " journal context");
    const before = await send("/api/journal", {cookie, context: journalContext});
    assert.equal(before.status, 200, program + " journal read");
    const revision = before.headers.get("X-CGA-Journal-Revision");
    await before.text();
    const sessions = {};
    for (const week of [3, 4, 7, 8]) sessions[`${week}-0`] = {band: "high", cycleVersion: 1, preFlight: preFlight(), sets: {}};
    const seeded = await send("/api/journal", {cookie, context: journalContext, method: "PATCH",
      revision, body: {sessions}});
    assert.equal(seeded.status, 200, program + " seeded sessions: " + await seeded.text());
    return {cookie, sessionCookie: cookie.match(/triphasic_session=([^;]+)/)?.[1], journalContext};
  }

  const programs = ["triphasic", "megan", "rpe", "athlete", "furnace", "conjugate", "functional", "essentials", "alloy", "tut", "ignition", "cobalt"];
  const profile = mkdtempSync(join(tmpdir(), "cga-planned-start-"));
  const logs = [];
  let chrome, ws;
  const cleanup = () => {
    try { ws?.close(); } catch {}
    try { chrome?.kill("SIGKILL"); } catch {}
    try { originServer?.close(); } catch {}
    try { rmSync(profile, {recursive: true, force: true}); } catch {}
  };
  try {
    const accounts = {};
    for (const [index, program] of programs.entries()) accounts[program] = await accountFor(program, index);
    const debugPort = await new Promise((resolve, reject) => {
      const probe = createServer();
      probe.once("error", reject);
      probe.listen(0, "127.0.0.1", () => { const {port} = probe.address(); probe.close(() => resolve(port)); });
    });
    chrome = spawn(browser, [
      "--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--no-first-run",
      "--remote-debugging-port=" + debugPort, "--user-data-dir=" + profile, "about:blank"
    ], {stdio: "ignore"});
    await waitFor("Chromium debugging endpoint", async () => {
      const response = await fetch("http://127.0.0.1:" + debugPort + "/json/list");
      return response.ok;
    });
    const targets = await (await fetch("http://127.0.0.1:" + debugPort + "/json/list")).json();
    const target = targets.find(item => item.type === "page");
    assert.ok(target?.webSocketDebuggerUrl, "Chromium page target");
    ws = new WebSocket(target.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; });
    let sequence = 0;
    const pending = new Map();
    const pageErrors = [];
    ws.onmessage = event => {
      const message = JSON.parse(event.data);
      if (message.id && pending.has(message.id)) {
        const {resolve, reject} = pending.get(message.id);
        pending.delete(message.id);
        if (message.error) reject(new Error(message.error.message)); else resolve(message.result);
      } else if (message.method === "Runtime.exceptionThrown") {
        pageErrors.push(message.params?.exceptionDetails?.exception?.description ?? message.params?.exceptionDetails?.text ?? "page exception");
      }
    };
    const cdp = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++sequence;
      pending.set(id, {resolve, reject});
      ws.send(JSON.stringify({id, method, params}));
    });
    const evaluate = async expression => {
      const result = await cdp("Runtime.evaluate", {expression, awaitPromise: true, returnByValue: true});
      if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
      return result.result.value;
    };
    await cdp("Page.enable");
    await cdp("Runtime.enable");
    await cdp("Network.enable");
    await cdp("Emulation.setDeviceMetricsOverride", {width: 390, height: 844, deviceScaleFactor: 2, mobile: true});
    const namesExpression = `(() => {
      const cards = [...document.querySelectorAll('.set-card[data-row-log-key]')]
        .map(card => card.querySelector('.cga-active-exercise-title')?.textContent.trim()).filter(Boolean);
      const names = cards.length ? cards : [...document.querySelectorAll('.circuit-move-name')].map(el => el.textContent.trim()).filter(Boolean);
      return [...new Set(names)];
    })()`;

    for (const program of programs) {
      const account = accounts[program];
      await cdp("Storage.clearDataForOrigin", {origin, storageTypes: "all"});
      await cdp("Network.clearBrowserCookies");
      await cdp("Network.setCookie", {name: "triphasic_session", value: account.sessionCookie, url: origin});
      await cdp("Page.navigate", {url: origin + "/?week=3&day=0&program=" + encodeURIComponent(program) + "#workouts"});
      await waitFor(program + " shell", async () => await evaluate(
        `document.readyState === "complete" && document.querySelector('meta[name="program-id"]')?.content === ${JSON.stringify(program)} && document.querySelector('meta[name="journal-context"]')?.content === ${JSON.stringify(account.journalContext)} && !!document.querySelector('#journal-status')`), 8000).catch(async error => {
          throw new Error(error.message + " | program=" + await evaluate("document.querySelector('meta[name=\"program-id\"]')?.content")
            + " expected=" + program + " | context=" + await evaluate("document.querySelector('meta[name=\"journal-context\"]')?.content")
            + " expected=" + account.journalContext + " | cookie=" + account.sessionCookie?.slice(0, 12) + " | body=" + (await evaluate("document.body?.innerText?.slice(0,200)")));
        });
      await waitFor(program + " initial sync", async () => !/Loading your saved log/.test(await evaluate("document.querySelector('#journal-status').textContent")));
      let plannedChoices = 0;
      for (const week of [3, 7, 8]) {
        await evaluate(`landingTouched=true;state.week=${week};state.day=0;render();true`);
        const startSelector = program === "furnace" ? '[data-circuit-timer="start"]' : "#start-workout";
        await waitFor(`${program} week ${week + 1} start control`, () => evaluate(`!!document.querySelector(${JSON.stringify(startSelector)})`));
        const before = await evaluate(`(() => {
          const record = currentRecord();
          const session = getSession(state.week, state.day, record);
          return {
            names: ${namesExpression},
            planned: session.exercises.filter(exercise => exercise.plannedSwap).map(exercise => [exercise.id, exercise.plannedSwap]),
            active: activeExercises(session, record).map(exercise => exercise.logKey ?? exercise.id),
            finished: record.finished ?? null
          };
        })()`);
        assert.ok(before.names.length > 0, `${program} week ${week + 1} exercise list rendered`);
        plannedChoices += before.planned.length;
        assert.equal(before.finished, null, `${program} week ${week + 1} starts unstarted and unfinished`);
        await evaluate(`document.querySelector(${JSON.stringify(startSelector)}).click()`);
        await waitFor(`${program} week ${week + 1} started`, () => evaluate(program === "furnace"
          ? "currentRecord()?.circuitStartedAt != null"
          : "currentRecord()?.workoutStartedAt != null"));
        const after = await evaluate(`(() => {
          const record = currentRecord();
          const session = getSession(state.week, state.day, record);
          return {
            names: ${namesExpression},
            swaps: record.swaps ?? {},
            active: activeExercises(session, record).map(exercise => exercise.logKey ?? exercise.id)
          };
        })()`);
        assert.deepEqual(after.names, before.names, `${program} week ${week + 1}: exercise list unchanged through Start`);
        assert.deepEqual(after.active, before.active, `${program} week ${week + 1}: active exercise keys unchanged through Start`);
        for (const [id, plannedSwap] of before.planned) {
          assert.equal(after.swaps[id], plannedSwap, `${program} week ${week + 1}: planned choice saved for ${id}`);
        }
        // Finish the just-started workout so the synthetic account can start the next test week.
        await evaluate("document.querySelector('#finish').click()");
        await waitFor(`${program} week ${week + 1} local finish`, () => evaluate("!!currentRecord()?.finished"));
        if (await evaluate("!!document.querySelector('[data-cga-end-close]')")) await evaluate("document.querySelector('[data-cga-end-close]').click()");
        await waitFor(`${program} week ${week + 1} server finish`, async () => {
          const response = await send("/api/journal", {cookie: account.cookie, context: account.journalContext});
          if (response.status !== 200) return false;
          const journal = await response.json();
          return Boolean(journal.sessions?.[`${week}-0`]?.finished);
        });
      }
      // Member's own swap before Start is kept, and the original can be restored after Start.
      await evaluate("landingTouched=true;state.week=4;state.day=0;render();true");
      const swapStart = program === "furnace" ? '[data-circuit-timer="start"]' : "#start-workout";
      await waitFor(`${program} member-swap week start control`, () => evaluate(`!!document.querySelector(${JSON.stringify(swapStart)})`));
      const original = await evaluate(`(() => {
        const record = currentRecord();
        const session = getSession(state.week, state.day, record);
        return {names: ${namesExpression}, active: activeExercises(session, record).map(exercise => exercise.logKey ?? exercise.id)};
      })()`);
      const foldId = await evaluate(`(() => {
        const record = currentRecord();
        const session = getSession(state.week, state.day, record);
        const fold = [...document.querySelectorAll('.swap-fold')].find(candidate => {
          const exercise = session.exercises.find(entry => entry.id === candidate.dataset.swapFold);
          return exercise && !exercise.plannedSwap;
        });
        if (!fold) return null;
        fold.click();
        return fold.dataset.swapFold;
      })()`);
      assert.ok(foldId, program + " has a non-planned exercise fold for the member swap test");
      const memberSwap = await evaluate(`(() => {
        const id = ${JSON.stringify(foldId)};
        const box = document.querySelector('.inline-swaps [data-swap-fold="' + id + '"]')?.closest('.inline-swaps');
        const choice = [...(box?.querySelectorAll('[data-inline-swap]') ?? [])].find(option =>
          option.dataset.inlineSwap && option.dataset.inlineSwap !== id && option.getAttribute('aria-pressed') !== 'true');
        if (!choice) return null;
        const key = choice.dataset.inlineSwap;
        choice.click();
        return {id, key};
      })()`);
      assert.ok(memberSwap, program + " has an alternative for the member swap test");
      const swapped = await evaluate(`(() => {
        const record = currentRecord();
        const session = getSession(state.week, state.day, record);
        return {swaps: record.swaps ?? {}, names: ${namesExpression},
          active: activeExercises(session, record).map(exercise => exercise.logKey ?? exercise.id)};
      })()`);
      assert.equal(swapped.swaps[memberSwap.id], memberSwap.key, `${program}: member's own swap saved before Start`);
      await evaluate(`document.querySelector(${JSON.stringify(swapStart)}).click()`);
      await waitFor(`${program} member-swap started`, () => evaluate(program === "furnace"
        ? "currentRecord()?.circuitStartedAt != null" : "currentRecord()?.workoutStartedAt != null"));
      const kept = await evaluate(`(() => {
        const record = currentRecord();
        const session = getSession(state.week, state.day, record);
        return {swaps: record.swaps ?? {}, names: ${namesExpression},
          active: activeExercises(session, record).map(exercise => exercise.logKey ?? exercise.id)};
      })()`);
      assert.equal(kept.swaps[memberSwap.id], memberSwap.key, `${program}: member's own swap kept through Start`);
      assert.deepEqual(kept.names, swapped.names, `${program}: member-swapped exercise list kept through Start`);
      assert.deepEqual(kept.active, swapped.active, `${program}: member-swapped active keys kept through Start`);
      const restore = await evaluate(`(() => {
        const id = ${JSON.stringify(memberSwap.id)};
        let box = document.querySelector('.inline-swaps [data-swap-fold="' + id + '"]')?.closest('.inline-swaps');
        let fold = box?.querySelector('[data-swap-fold]');
        if (!fold) return {missing: "fold"};
        if (fold.getAttribute('aria-expanded') !== 'true') { fold.click(); return {opened: true}; }
        const button = [...box.querySelectorAll('[data-inline-swap]')].find(option =>
          option.dataset.lift === id && option.dataset.inlineSwap === '');
        if (!button) return {missing: "restore button"};
        button.click();
        return {restored: true};
      })()`);
      if (restore.opened) {
        const restoreAgain = await evaluate(`(() => {
          const id = ${JSON.stringify(memberSwap.id)};
          const box = document.querySelector('.inline-swaps [data-swap-fold="' + id + '"]')?.closest('.inline-swaps');
          const button = [...(box?.querySelectorAll('[data-inline-swap]') ?? [])].find(option =>
            option.dataset.lift === id && option.dataset.inlineSwap === '');
          if (!button) return false;
          button.click();
          return true;
        })()`);
        assert.equal(restoreAgain, true, program + ": restore original button present after Start");
      } else {
        assert.equal(restore.restored, true, program + ": restore original button present after Start (" + JSON.stringify(restore) + ")");
      }
      const restored = await evaluate(`(() => {
        const record = currentRecord();
        const session = getSession(state.week, state.day, record);
        return {hasSwap: Object.hasOwn(record.swaps ?? {}, ${JSON.stringify(foldId)}), names: ${namesExpression},
          active: activeExercises(session, record).map(exercise => exercise.logKey ?? exercise.id)};
      })()`);
      assert.equal(restored.hasSwap, false, `${program}: restore removes the member's own swap key`);
      assert.deepEqual(restored.names, original.names, `${program}: restored exercise list matches the original`);
      assert.deepEqual(restored.active, original.active, `${program}: restored active keys match the original`);
      assert.equal(await evaluate("!!currentRecord()?.finished"), false, `${program}: restore kept the workout open`);
      assert.ok(program === "essentials" ? plannedChoices === 0 : plannedChoices > 0,
        `${program} planned choices covered across weeks 4, 8 and 9: ${plannedChoices}`);
      // Existing started and finished records with logged sets keep their shape and swaps.
      const untouched = await evaluate(`(() => {
        state.sessions["5-0"] = {workoutStartedAt: Date.now() - 900000, cycleVersion: 1,
          sets: {"legacy-logged": {"0": {load: "50", value: "5", rpe: "6", done: true}}}};
        state.sessions["6-0"] = {finished: "2026-12-01T18:00:00.000Z", cycleVersion: 1,
          sets: {"legacy-logged": {"0": {load: "55", value: "5", rpe: "6", done: true}}}};
        const check = key => {
          const [w, d] = key.split("-").map(Number);
          state.week = w; state.day = d;
          const record = state.sessions[key];
          const before = JSON.stringify(record);
          mutateCurrent();
          return {same: JSON.stringify(record) === before, swaps: record.swaps ?? null, sets: record.sets};
        };
        return {started: check("5-0"), finished: check("6-0")};
      })()`);
      assert.equal(untouched.started.same, true, program + " started record unchanged by mutateCurrent");
      assert.equal(untouched.finished.same, true, program + " finished record unchanged by mutateCurrent");
      assert.deepEqual(untouched.started.sets, {"legacy-logged": {"0": {load: "50", value: "5", rpe: "6", done: true}}},
        program + " seeded started logged set intact");
      assert.deepEqual(untouched.finished.sets, {"legacy-logged": {"0": {load: "55", value: "5", rpe: "6", done: true}}},
        program + " seeded finished logged set intact");
      assert.equal(untouched.started.swaps, null, program + " started record did not gain swaps");
      assert.equal(untouched.finished.swaps, null, program + " finished record did not gain swaps");
    }
    assert.deepEqual(pageErrors, [], "no page exceptions during planned Start checks");
  } finally {
    cleanup();
  }
});

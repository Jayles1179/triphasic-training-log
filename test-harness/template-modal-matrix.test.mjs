// Real built preview + real Chromium matrix for #263/#255: all 12 applicable
// templates at 320x568, 390x844 and 844x390. Each cell verifies shared info
// modal dismissal by X, Escape and outside/backdrop tap; tab switch while a
// shared modal is open; settings reset confirm cancellation by Escape, X and
// outside/backdrop tap; repeated confirm reset; logged set/RPE, timer/circuit
// state, drafts, history and scroll lock preservation.
import assert from "node:assert/strict";
import { launchRealBrowser, until, sleep } from "./real-app-browser.mjs";

const TEMPLATES = ["triphasic", "megan", "rpe", "athlete", "furnace", "conjugate", "functional", "essentials", "alloy", "ignition", "cobalt", "tut"];
const VIEWPORTS = [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 844, height: 390 }];
let passed = 0;

async function waitPreview(app) {
  assert.ok(await until(() => app.ev("!!document.querySelector('#view')?.children.length && /Control-room preview/.test(document.querySelector('#journal-status')?.textContent || '') && (!!document.querySelector('#start-workout') || !!document.querySelector('.circuit-timer'))"), 12000, 80),
    "preview did not finish loading");
}

async function snapshot(app) {
  return JSON.parse(await app.ev(`JSON.stringify((() => {
    const rec = state.sessions?.['0-0'];
    const rows = Object.values(rec?.sets ?? {}).flatMap(bucket => Object.values(bucket ?? {}));
    return {
      record: !!rec,
      rows,
      doneRows: rows.filter(row => row.done),
      recorded: document.querySelectorAll('.set-card.recorded').length,
      drafts: [...document.querySelectorAll('.set-card.up-next input[data-field]')].map(input => [input.dataset.field, input.value]),
      restKey: activeRest?.key ?? null,
      restEnd: activeRest?.end ?? null,
      restFinished: activeRest?.finished ?? null,
      circuitStartedAt: rec?.circuitStartedAt ?? null,
      workoutStartedAt: rec?.workoutStartedAt ?? null,
      sessionKeys: Object.keys(state.sessions ?? {}).length,
      lock: document.body.classList.contains('cga-modal-open'),
      bodyTop: document.body.style.top,
      dialogs: [...document.querySelectorAll('dialog[open]')].map(dialog => dialog.id || dialog.className),
      bodyClass: document.body.className
    };
  })())`));
}

function assertIntact(now, baseline, label, { dom = true } = {}) {
  assert.equal(now.record, true, label + ": record missing");
  assert.deepEqual(now.rows, baseline.rows, label + ": logged rows changed");
  assert.equal(now.sessionKeys, baseline.sessionKeys, label + ": history/session keys changed");
  assert.equal(now.workoutStartedAt, baseline.workoutStartedAt, label + ": workout start changed");
  assert.equal(now.restKey, baseline.restKey, label + ": rest key changed");
  assert.equal(now.restEnd, baseline.restEnd, label + ": rest end changed");
  assert.equal(now.restFinished, baseline.restFinished, label + ": rest finished state changed");
  assert.equal(now.circuitStartedAt, baseline.circuitStartedAt, label + ": circuit timer start changed");
  if (dom && baseline.recorded) {
    assert.equal(now.recorded, baseline.recorded, label + ": recorded cards changed");
    assert.deepEqual(now.drafts, baseline.drafts, label + ": next-set draft changed");
  }
  assert.equal(now.lock, false, label + ": body lock remained");
  assert.equal(now.bodyTop, "", label + ": body top remained");
  assert.deepEqual(now.dialogs, [], label + ": dialog remained open");
}

async function openInfo(app, selector) {
  await app.tap(selector);
  assert.ok(await until(() => app.ev("!!document.querySelector('#cga-info-modal')?.open && document.body.classList.contains('cga-modal-open')"), 2500, 30),
    "info modal did not open");
}
async function waitInfoClosed(app) {
  assert.ok(await until(() => app.ev("!document.querySelector('#cga-info-modal') && !document.body.classList.contains('cga-modal-open') && document.body.style.top === ''"), 2500, 30),
    "info modal did not close/unlock");
}
async function openSettingsFor(app, selector) {
  await app.tap(selector);
  assert.ok(await until(() => app.ev("!!document.querySelector('#cga-settings-modal')?.open && document.body.classList.contains('cga-modal-open')"), 2500, 30),
    "settings modal did not open");
}
async function armReset(app) {
  await app.tap("[data-restart-day]");
  assert.ok(await until(() => app.ev("/Tap again/.test(document.querySelector('[data-restart-day]')?.textContent || '') && cgaRestartArmed === '0-0'"), 2500, 30),
    "reset did not arm");
}
async function waitSettingsClosed(app) {
  assert.ok(await until(() => app.ev("!document.querySelector('#cga-settings-modal') && !document.body.classList.contains('cga-modal-open') && document.body.style.top === ''"), 2500, 30),
    "settings modal did not close/unlock");
}

const app = await launchRealBrowser({ width: 320, height: 568 });
const origin = app.origin;
try {
  for (const viewport of VIEWPORTS) {
    const tag = `${viewport.width}×${viewport.height}`;
    await app.setViewport(viewport.width, viewport.height);
    for (const template of TEMPLATES) {
      const label = `${tag} ${template}`;
      const errBase = app.pageErrors.length;
      await app.clearLocalStorage();
      await app.navigate(`${origin}/control/preview/${template}?band=high&m=${Date.now()}`);
      await waitPreview(app);
      const isFurnace = template === "furnace";
      const infoTrigger = isFurnace ? '[data-info-tip="band"]' : '.set-card.up-next [data-info-tip]';
      const gear = "#cga-work-bar [data-cga-settings]";

      if (isFurnace) {
        // FURNACE hides the band tip once its circuit starts; exercise all
        // shared-info dismissal paths while the overview tip is visible.
        await openInfo(app, infoTrigger);
        await app.tap("#cga-info-modal .cga-modal-x");
        await waitInfoClosed(app);
        await openInfo(app, infoTrigger);
        await app.pressEscape();
        await waitInfoClosed(app);
        await openInfo(app, infoTrigger);
        await app.tapOutside("#cga-info-modal");
        await waitInfoClosed(app);
        await app.tap('[data-circuit-timer="start"]');
        assert.ok(await until(() => app.ev("document.body.classList.contains('cga-circuit') && !!document.querySelector('#cga-work-bar [data-cga-settings]') && !!state.sessions?.['0-0']?.circuitStartedAt"), 3000, 40),
          "FURNACE circuit clock did not start");
        await sleep(320);
        const timer = await app.ev("document.querySelector('.circuit-timer')?.textContent || ''");
        assert.ok(/[1-9]:\d\d/.test(timer), label + ": FURNACE circuit timer did not advance: " + timer.slice(0, 80));
      } else {
        await app.tap("#start-workout");
        const preflight = await until(() => app.ev("!!document.querySelector('[data-preflight-skip]')"), 1500, 40);
        if (preflight) await app.tap("[data-preflight-skip]");
        assert.ok(await until(() => app.ev("document.body.classList.contains('cga-takeover') && !!document.querySelector('.set-card.up-next') && !!document.querySelector('#cga-work-bar [data-cga-settings]')"), 5000, 40),
          label + ": workout did not start");
        const filled = await app.ev(`(() => {
          const card = document.querySelector('.set-card.up-next');
          if (!card) return null;
          const fields = [];
          for (const input of card.querySelectorAll('input[data-field]')) {
            fields.push(input.dataset.field);
            if (['load', 'value', 'reps', 'rpe'].includes(input.dataset.field)) {
              input.value = input.dataset.field === 'load' ? '100' : input.dataset.field === 'rpe' ? '7' : '5';
              input.dispatchEvent(new Event('input', { bubbles: true }));
            }
          }
          return fields;
        })()`);
        assert.ok(Array.isArray(filled) && filled.length, label + ": active set inputs missing");
        await app.tap(".set-card.up-next [data-next-set]");
        assert.ok(await until(() => app.ev("!!document.querySelector('.set-card.recorded') && Object.values(state.sessions?.['0-0']?.sets ?? {}).some(bucket => Object.values(bucket ?? {}).some(row => row.done))"), 4000, 40),
          label + ": first set was not logged");
        if (filled.includes("rpe")) {
          assert.equal(await app.ev("Object.values(state.sessions['0-0'].sets).flatMap(bucket => Object.values(bucket ?? {})).some(row => row.done && Number(row.rpe) === 7)"), true,
            label + ": logged RPE 7 missing from state");
        }
        await app.ev(`(() => {
          const card = document.querySelector('.set-card.up-next');
          if (!card) return;
          for (const input of card.querySelectorAll('input[data-field]')) {
            if (!['load', 'value', 'reps', 'rpe'].includes(input.dataset.field)) continue;
            input.value = input.dataset.field === 'load' ? '135' : input.dataset.field === 'rpe' ? '8' : '8';
            input.dispatchEvent(new Event('input', { bubbles: true }));
          }
        })()`);
      }
      const baseline = await snapshot(app);
      assert.equal(baseline.record, true, label + ": session 0-0 missing after start");
      if (!isFurnace) assert.equal(baseline.doneRows.length, 1, label + ": expected one completed set");
      if (isFurnace) assert.ok(baseline.circuitStartedAt > 0, label + ": circuit timer not recorded");

      // Info modal: X, Escape, outside/backdrop tap each preserve state.
      if (!isFurnace) {
        await openInfo(app, infoTrigger);
        await app.tap("#cga-info-modal .cga-modal-x");
        await waitInfoClosed(app);
        assertIntact(await snapshot(app), baseline, label + " info X");
        await openInfo(app, infoTrigger);
        await app.pressEscape();
        await waitInfoClosed(app);
        assertIntact(await snapshot(app), baseline, label + " info Escape");
        await openInfo(app, infoTrigger);
        await app.tapOutside("#cga-info-modal");
        await waitInfoClosed(app);
        assertIntact(await snapshot(app), baseline, label + " info outside tap");
      }

      // Tab switch while a modal is open: closes modal/lock, keeps active state.
      if (isFurnace) {
        // No visible band tip once the circuit starts; use armed settings.
        await openSettingsFor(app, gear);
        await armReset(app);
        await app.ev("location.hash = 'progress'");
        assert.ok(await until(() => app.ev("activeTab() === 'progress' && !document.querySelector('#cga-settings-modal') && !document.body.classList.contains('cga-modal-open') && cgaRestartArmed === null && !!state.sessions?.['0-0']"), 3000, 40),
          label + ": FURNACE settings modal survived tab switch or reset happened");
        assertIntact(await snapshot(app), baseline, label + " settings tab switch", { dom: false });
        await app.ev("location.hash = 'workouts'");
        assert.ok(await until(() => app.ev("activeTab() === 'workouts' && document.body.classList.contains('cga-circuit') && !!document.querySelector('#cga-work-bar [data-cga-settings]')"), 4000, 40),
          label + ": FURNACE did not return after tab switch");
        assertIntact(await snapshot(app), baseline, label + " back from tab switch");
      } else {
        await openInfo(app, infoTrigger);
        await app.ev("location.hash = 'progress'");
        assert.ok(await until(() => app.ev("activeTab() === 'progress' && !document.querySelector('#cga-info-modal') && !document.body.classList.contains('cga-modal-open')"), 3000, 40),
          label + ": info modal survived tab switch or kept lock");
        assertIntact(await snapshot(app), baseline, label + " info tab switch", { dom: false });
        await app.ev("location.hash = 'workouts'");
        assert.ok(await until(() => app.ev("activeTab() === 'workouts' && !!document.querySelector('.set-card.recorded') && !!document.querySelector('.set-card.up-next')"), 4000, 40),
          label + ": workout did not return after tab switch");
        assertIntact(await snapshot(app), baseline, label + " back from tab switch");
      }

      // Reset confirm cancellation by Escape, X and outside/backdrop tap.
      for (const method of ["escape", "x", "outside"]) {
        await openSettingsFor(app, gear);
        await armReset(app);
        if (method === "escape") await app.pressEscape();
        else if (method === "x") await app.tap("#cga-settings-modal .cga-modal-x");
        else await app.tapOutside("#cga-settings-modal");
        await waitSettingsClosed(app);
        assert.equal(await app.ev("cgaRestartArmed === null && !!state.sessions?.['0-0']"), true, label + ": reset " + method + " left armed or reset");
        assertIntact(await snapshot(app), baseline, label + " reset " + method);
        await openSettingsFor(app, gear);
        assert.equal(await app.ev("document.querySelector('[data-restart-day]')?.textContent.trim() === 'Reset workout'"), true, label + ": reset stayed armed on reopen after " + method);
        await app.tap("#cga-settings-modal .cga-modal-x");
        await waitSettingsClosed(app);
      }

      // Repeated confirm on the reset button: one unlock, record cleared, no duplicate.
      await app.ev(`(() => {
        window.__mxUnlocks = 0;
        window.__mxLocked = true;
        window.__mxObserver = new MutationObserver(() => {
          const locked = document.body.classList.contains('cga-modal-open');
          if (window.__mxLocked && !locked) window.__mxUnlocks++;
          window.__mxLocked = locked;
        });
        window.__mxObserver.observe(document.body, { attributes: true, attributeFilter: ['class', 'style'] });
      })()`);
      await openSettingsFor(app, gear);
      await armReset(app);
      const historyBeforeReset = await app.ev("history.length");
      await app.ev(`(() => {
        const button = document.querySelector('[data-restart-day]');
        button.click();
        button.click();
        cgaRestartDay();
        cgaRestartDay();
      })()`);
      assert.ok(await until(() => app.ev("!state.sessions?.['0-0'] && !document.querySelector('#cga-settings-modal') && !document.body.classList.contains('cga-modal-open')"), 3500, 40),
        label + ": reset did not complete");
      await sleep(100);
      const reset = JSON.parse(await app.ev(`JSON.stringify({
        session: !!state.sessions?.['0-0'],
        armed: cgaRestartArmed,
        unlocks: window.__mxUnlocks,
        lock: document.body.classList.contains('cga-modal-open'),
        top: document.body.style.top,
        dialogs: document.querySelectorAll('dialog[open]').length,
        history: history.length,
        sessionKeys: Object.keys(state.sessions ?? {}).length,
        restActive: typeof activeRest !== 'undefined' ? !!activeRest : false
      })`));
      assert.equal(reset.session, false, label + ": reset left session");
      assert.equal(reset.armed, null, label + ": reset left armed");
      assert.equal(reset.unlocks, 1, label + ": scroll did not unlock exactly once");
      assert.equal(reset.lock, false, label + ": lock remained after reset");
      assert.equal(reset.top, "", label + ": body top remained after reset");
      assert.equal(reset.dialogs, 0, label + ": dialog remained after reset");
      assert.equal(reset.history, historyBeforeReset, label + ": reset changed history length");
      assert.equal(reset.sessionKeys, baseline.sessionKeys - 1, label + ": reset removed other history entries");
      assert.equal(reset.restActive, false, label + ": rest timer remained after reset");
      await app.ev("window.__mxObserver.disconnect()");
      await app.ev("window.scrollTo(0, 0)");
      await sleep(40);
      const y0 = await app.ev("scrollY");
      await app.ev("window.scrollTo(0, 400)");
      await sleep(80);
      const y1 = await app.ev("scrollY");
      assert.ok(y1 > y0, label + `: page did not scroll after reset (${y0} -> ${y1})`);

      assert.deepEqual(app.pageErrors.slice(errBase), [], label + " page errors: " + app.pageErrors.slice(errBase).join(" | "));
      passed++;
      console.log(`PASS  ${label} modal X/Escape/outside + tab switch + reset Escape/X/outside + repeated confirm reset (unlock=1, scroll ${y0}→${y1})`);
    }
  }
  console.log(`\n${passed}/${TEMPLATES.length * VIEWPORTS.length} template modal matrix checks passed (${TEMPLATES.length} templates × ${VIEWPORTS.length} viewports).`);
} catch (error) {
  console.error("TEMPLATE MODAL MATRIX FAIL:", error?.stack || error);
  console.error("PAGE ERRORS:", app.pageErrors);
  process.exitCode = 1;
} finally {
  await app.close();
}

// Real built app + real Chromium (CDP) modal resilience gate for #263/#255.
// Covers repeated confirms, Escape/X/backdrop/outside-tap cancellation during
// the reset confirm step, two shared modals in sequence with rapid close,
// tab switching/navigation with an active-workout modal open, feedback draft
// and summary preservation, across 320x568, 390x844 and 844x390.
import assert from "node:assert/strict";
import { launchRealBrowser, until, sleep } from "./real-app-browser.mjs";

const VIEWPORTS = [{ width: 320, height: 568 }, { width: 390, height: 844 }, { width: 844, height: 390 }];
let passed = 0;
const pass = message => { passed++; console.log("PASS  " + message); };

async function waitRealLoaded(app) {
  assert.ok(await until(() => app.ev("typeof journalReady !== 'undefined' && journalReady && !!document.querySelector('.set-card') && !!document.querySelector('#start-workout')"), 15000, 80),
    "real app did not finish loading");
}

async function startWorkout(app) {
  await app.tap("#start-workout");
  const preflight = await until(() => app.ev("!!document.querySelector('[data-preflight-skip]')"), 1500, 40);
  if (preflight) await app.tap("[data-preflight-skip]");
  assert.ok(await until(() => app.ev("document.body.classList.contains('cga-takeover') && !!document.querySelector('.set-card.up-next')"), 5000, 50),
    "workout did not start");
}

async function logFirstSetAndDraft(app) {
  const filled = await app.ev(`(() => {
    const card = document.querySelector('.set-card.up-next');
    if (!card) return false;
    for (const input of card.querySelectorAll('input[data-field]')) {
      input.value = input.dataset.field === 'load' ? '100' : input.dataset.field === 'rpe' ? '7' : '5';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return true;
  })()`);
  assert.equal(filled, true, "active set card missing");
  await app.tap(".set-card.up-next [data-next-set]");
  assert.ok(await until(() => app.ev("!!document.querySelector('.set-card.recorded') && !document.querySelector('#rest-chips')?.hidden && typeof activeRest !== 'undefined' && !!activeRest && !activeRest.finished"), 5000, 50),
    "logged set/rest did not start");
  const drafted = await app.ev(`(() => {
    const card = document.querySelector('.set-card.up-next');
    if (!card) return false;
    for (const input of card.querySelectorAll('input[data-field]')) {
      input.value = input.dataset.field === 'load' ? '135' : input.dataset.field === 'rpe' ? '8' : '8';
      input.dispatchEvent(new Event('input', { bubbles: true }));
    }
    return true;
  })()`);
  assert.equal(drafted, true, "next set card missing for draft preservation");
}

async function snapshot(app) {
  return JSON.parse(await app.ev(`JSON.stringify((() => {
    const rec = state.sessions['0-0'];
    const rows = Object.values(rec?.sets ?? {}).flatMap(bucket => Object.values(bucket ?? {}));
    return {
      record: !!rec,
      rows,
      doneRows: rows.filter(row => row.done),
      recorded: document.querySelectorAll('.set-card.recorded').length,
      restKey: activeRest?.key ?? null,
      restEnd: activeRest?.end ?? null,
      restFinished: activeRest?.finished ?? null,
      restHidden: document.querySelector('#rest-chips')?.hidden ?? null,
      lock: document.body.classList.contains('cga-modal-open'),
      bodyTop: document.body.style.top,
      history: history.length,
      drafts: [...document.querySelectorAll('.set-card.up-next input[data-field]')].map(input => [input.dataset.field, input.value]),
      dialogs: [...document.querySelectorAll('dialog[open]')].map(dialog => dialog.id || dialog.className)
    };
  })())`));
}

function assertWorkoutIntact(now, baseline, label, { dom = true } = {}) {
  assert.equal(now.record, true, label + ": session record missing");
  assert.deepEqual(now.rows, baseline.rows, label + ": logged set/RPE/draft rows changed");
  assert.equal(now.doneRows.length, 1, label + ": logged set count changed");
  assert.equal(now.doneRows[0].done, true, label + ": logged set done flag changed");
  assert.ok(Number.isFinite(Number(now.doneRows[0].value)), label + ": logged set value changed");
  assert.equal(Number(now.doneRows[0].rpe), 7, label + ": logged RPE changed");
  assert.equal(now.restKey, baseline.restKey, label + ": rest timer key changed");
  assert.equal(now.restEnd, baseline.restEnd, label + ": rest timer end changed");
  assert.equal(now.restFinished, false, label + ": rest timer finished");
  if (dom) {
    assert.equal(now.recorded, 1, label + ": recorded card count changed");
    assert.equal(now.restHidden, false, label + ": rest timer hidden");
    assert.deepEqual(now.drafts, baseline.drafts, label + ": unsaved next-set draft changed");
  }
  assert.equal(now.lock, false, label + ": body scroll lock remained");
  assert.equal(now.bodyTop, "", label + ": body top remained");
  assert.deepEqual(now.dialogs, [], label + ": dialog remained open");
}

async function openInfo(app) {
  await app.ev("document.querySelector('.set-card.up-next [data-info-tip=\"rpe\"]').click()");
  assert.ok(await until(() => app.ev("!!document.querySelector('#cga-info-modal')?.open && document.body.classList.contains('cga-modal-open')"), 3000, 40),
    "info modal did not open");
}
async function waitInfoClosed(app) {
  assert.ok(await until(() => app.ev("!document.querySelector('#cga-info-modal') && !document.body.classList.contains('cga-modal-open')"), 3000, 40),
    "info modal did not close/unlock");
}
async function openSettings(app) {
  await app.tap("#cga-work-bar [data-cga-settings]");
  assert.ok(await until(() => app.ev("!!document.querySelector('#cga-settings-modal')?.open && document.body.classList.contains('cga-modal-open')"), 3000, 40),
    "settings modal did not open");
}
async function armReset(app) {
  await app.tap("[data-restart-day]");
  assert.ok(await until(() => app.ev("/Tap again/.test(document.querySelector('[data-restart-day]')?.textContent || '') && cgaRestartArmed === '0-0'"), 3000, 40),
    "Reset workout did not arm");
}
async function waitSettingsClosed(app) {
  assert.ok(await until(() => app.ev("!document.querySelector('#cga-settings-modal') && !document.body.classList.contains('cga-modal-open') && document.body.style.top === ''"), 3000, 40),
    "settings modal did not close/unlock");
}

try {
  for (const viewport of VIEWPORTS) {
    // A fresh preview worker per viewport isolates the one-per-week feedback
    // prompt while Chromium's viewport/layout is still exercised for real.
    const app = await launchRealBrowser(viewport);
    const origin = app.origin;
    const tag = `${viewport.width}×${viewport.height}`;
    const errBase = app.pageErrors.length;
    try {
    await app.setViewport(viewport.width, viewport.height);
    await app.clearLocalStorage();
    await app.navigate(`${origin}/?resilience=${Date.now()}#workouts`);
    await waitRealLoaded(app);

    await startWorkout(app);
    await logFirstSetAndDraft(app);
    const baseline = await snapshot(app);
    assert.equal(baseline.doneRows.length, 1);
    assert.equal(baseline.doneRows[0].done, true);
    assert.ok(Number.isFinite(Number(baseline.doneRows[0].value)));
    assert.equal(Number(baseline.doneRows[0].rpe), 7);
    const infoTrigger = ".set-card.up-next [data-info-tip=\"rpe\"]";

    // 1. Shared info modal: X, real Escape, real outside/backdrop tap.
    await openInfo(app);
    await app.tap("#cga-info-modal .cga-modal-x");
    await waitInfoClosed(app);
    assertWorkoutIntact(await snapshot(app), baseline, `${tag} info X`);
    pass(`${tag} info modal X closes and keeps logged set/RPE/rest/draft`);

    await openInfo(app);
    await app.pressEscape();
    await waitInfoClosed(app);
    assertWorkoutIntact(await snapshot(app), baseline, `${tag} info Escape`);
    pass(`${tag} info modal Escape closes and keeps logged set/RPE/rest/draft`);

    await openInfo(app);
    await app.tapOutside("#cga-info-modal");
    await waitInfoClosed(app);
    assertWorkoutIntact(await snapshot(app), baseline, `${tag} info outside tap`);
    pass(`${tag} info modal outside/backdrop tap closes and keeps logged set/RPE/rest/draft`);

    // 2. Reset confirm step: Escape, X and backdrop cancel without resetting.
    await openSettings(app);
    await armReset(app);
    await app.pressEscape();
    await waitSettingsClosed(app);
    assert.equal(await app.ev("cgaRestartArmed === null && !!state.sessions['0-0']"), true, "Escape left reset armed");
    assertWorkoutIntact(await snapshot(app), baseline, `${tag} reset Escape`);
    await openSettings(app);
    assert.equal(await app.ev("document.querySelector('[data-restart-day]')?.textContent.trim() === 'Reset workout'"), true, "reopened reset label after Escape");
    await app.tap("#cga-settings-modal .cga-modal-x");
    await waitSettingsClosed(app);
    assertWorkoutIntact(await snapshot(app), baseline, `${tag} reset Escape reopen close`);
    pass(`${tag} Escape during reset confirm disarms, does not reset, keeps state`);

    await openSettings(app);
    await armReset(app);
    await app.tap("#cga-settings-modal .cga-modal-x");
    await waitSettingsClosed(app);
    assert.equal(await app.ev("cgaRestartArmed === null && !!state.sessions['0-0']"), true, "X left reset armed or reset");
    assertWorkoutIntact(await snapshot(app), baseline, `${tag} reset X`);
    await openSettings(app);
    assert.equal(await app.ev("document.querySelector('[data-restart-day]')?.textContent.trim() === 'Reset workout'"), true, "reopened reset label after X");
    await app.tap("[data-cga-settings-close]:not(.cga-modal-x)");
    await waitSettingsClosed(app);
    assertWorkoutIntact(await snapshot(app), baseline, `${tag} settings footer close`);
    pass(`${tag} X during reset confirm disarms, does not reset, keeps state`);

    await openSettings(app);
    await armReset(app);
    await app.tapOutside("#cga-settings-modal");
    await waitSettingsClosed(app);
    assert.equal(await app.ev("cgaRestartArmed === null && !!state.sessions['0-0']"), true, "outside tap left reset armed or reset");
    assertWorkoutIntact(await snapshot(app), baseline, `${tag} reset outside tap`);
    await openSettings(app);
    assert.equal(await app.ev("document.querySelector('[data-restart-day]')?.textContent.trim() === 'Reset workout'"), true, "reopened reset label after outside tap");
    await app.tap("#cga-settings-modal .cga-modal-x");
    await waitSettingsClosed(app);
    pass(`${tag} backdrop/outside tap during reset confirm disarms, does not reset, keeps state`);

    // 3. Tab switch with an info modal open: render removes it, state stays.
    await openInfo(app);
    await app.ev("location.hash = 'progress'");
    assert.ok(await until(() => app.ev("activeTab() === 'progress' && !document.querySelector('#cga-info-modal') && !document.body.classList.contains('cga-modal-open')"), 4000, 50),
      "info modal survived tab switch or kept lock");
    const tabNow = await snapshot(app);
    assertWorkoutIntact(tabNow, baseline, `${tag} info tab switch`, { dom: false });
    assert.equal(tabNow.history, baseline.history + 1, "tab switch history length");
    await app.ev("location.hash = 'workouts'");
    assert.ok(await until(() => app.ev("activeTab() === 'workouts' && !!document.querySelector('.set-card.recorded') && !!document.querySelector('.set-card.up-next')"), 4000, 50),
      "workout did not return after tab switch");
    assertWorkoutIntact(await snapshot(app), baseline, `${tag} back from info tab switch`);
    pass(`${tag} tab switch with info modal open closes it and keeps workout state`);

    // 4. Tab switch with settings armed: render clears armed + closes lock; no reset.
    await openSettings(app);
    await armReset(app);
    await app.ev("location.hash = 'progress'");
    assert.ok(await until(() => app.ev("activeTab() === 'progress' && !document.querySelector('#cga-settings-modal') && !document.body.classList.contains('cga-modal-open') && cgaRestartArmed === null && !!state.sessions['0-0']"), 4000, 50),
      "settings/armed survived tab switch or reset happened");
    assertWorkoutIntact(await snapshot(app), baseline, `${tag} armed settings tab switch`, { dom: false });
    await app.ev("location.hash = 'workouts'");
    assert.ok(await until(() => app.ev("activeTab() === 'workouts' && !!document.querySelector('.set-card.recorded') && !!document.querySelector('.set-card.up-next')"), 4000, 50),
      "workout did not return after armed settings tab switch");
    assertWorkoutIntact(await snapshot(app), baseline, `${tag} back from armed settings tab switch`);
    await openSettings(app);
    assert.equal(await app.ev("document.querySelector('[data-restart-day]')?.textContent.trim() === 'Reset workout'"), true, "reset was left armed across tab switch");
    await app.tap("#cga-settings-modal .cga-modal-x");
    await waitSettingsClosed(app);
    pass(`${tag} tab switch with armed settings modal cancels reset, closes modal and keeps state`);

    // 5. Navigate an active workout with the exercise demo open: render closes it.
    await app.ev("exerciseVideoOpen('Back squat', document.querySelector('.set-card.up-next [data-info-tip=\"rpe\"]'))");
    assert.ok(await until(() => app.ev("!!document.querySelector('#demo-player')?.open && document.body.classList.contains('cga-modal-open')"), 3000, 40),
      "demo player did not open");
    await app.ev("location.hash = 'progress'");
    assert.ok(await until(() => app.ev("activeTab() === 'progress' && !document.querySelector('#demo-player')?.open && !document.body.classList.contains('cga-modal-open')"), 4000, 50),
      "demo modal survived navigation or kept lock");
    assertWorkoutIntact(await snapshot(app), baseline, `${tag} demo tab switch`, { dom: false });
    await app.ev("location.hash = 'workouts'");
    assert.ok(await until(() => app.ev("activeTab() === 'workouts' && !!document.querySelector('.set-card.recorded') && !!document.querySelector('.set-card.up-next')"), 4000, 50),
      "workout did not return after demo navigation");
    assertWorkoutIntact(await snapshot(app), baseline, `${tag} back from demo tab switch`);
    pass(`${tag} navigating active workout with demo modal open closes it and keeps workout state`);

    // 6. Two shared modals at once, then close both quickly: one scroll unlock.
    const dualOpened = await app.ev(`(() => {
      const trigger = document.querySelector('.set-card.up-next [data-info-tip="rpe"]');
      if (!trigger) return false;
      trigger.click();
      exerciseVideoOpen('Back squat', trigger);
      return !!document.querySelector('#cga-info-modal')?.open && !!document.querySelector('#demo-player')?.open &&
        document.body.classList.contains('cga-modal-open');
    })()`);
    assert.equal(dualOpened, true, "two shared modals did not open together");
    await app.ev(`(() => {
      window.__dualUnlocks = 0;
      window.__dualLocked = document.body.classList.contains('cga-modal-open');
      window.__dualObserver = new MutationObserver(() => {
        const locked = document.body.classList.contains('cga-modal-open');
        if (window.__dualLocked && !locked) window.__dualUnlocks++;
        window.__dualLocked = locked;
      });
      window.__dualObserver.observe(document.body, { attributes: true, attributeFilter: ['class', 'style'] });
    })()`);
    await app.ev(`(() => {
      document.querySelector('#cga-info-modal .cga-modal-x').click();
      document.querySelector('#demo-player [data-demo-close]').click();
    })()`);
    assert.ok(await until(() => app.ev("window.__dualUnlocks === 1 && !document.body.classList.contains('cga-modal-open') && document.body.style.top === '' && !document.querySelector('dialog[open]')"), 3000, 40),
      "two shared modals did not release the single scroll lock exactly once");
    assert.equal(await app.ev("!!document.querySelector('#cga-info-modal') || !!document.querySelector('#demo-player')?.open"), false, "closed shared modals remained");
    await app.ev("window.__dualObserver.disconnect()");
    assertWorkoutIntact(await snapshot(app), baseline, `${tag} dual modals rapid close`);
    pass(`${tag} two shared modals open together close quickly with one scroll unlock`);

    // 7. Repeated confirm: click confirm twice quickly plus repeated direct calls.
    await app.ev(`(() => {
      window.__resetCalls = { queue: 0, notify: 0 };
      const originalQueue = queueJournalReset;
      queueJournalReset = function(key) { window.__resetCalls.queue++; return originalQueue(key); };
      const originalNotify = notify;
      notify = function(message) { if (/Day restarted/i.test(message)) window.__resetCalls.notify++; return originalNotify(message); };
      window.__resetUnlocks = 0;
      window.__resetLocked = true;
      window.__resetObserver = new MutationObserver(() => {
        const locked = document.body.classList.contains('cga-modal-open');
        if (window.__resetLocked && !locked) window.__resetUnlocks++;
        window.__resetLocked = locked;
      });
      window.__resetObserver.observe(document.body, { attributes: true, attributeFilter: ['class', 'style'] });
    })()`);
    await openSettings(app);
    await armReset(app);
    const historyBeforeConfirm = await app.ev("history.length");
    await app.ev(`(() => {
      const button = document.querySelector('[data-restart-day]');
      button.click();
      button.click();
      cgaRestartDay();
      cgaRestartDay();
    })()`);
    assert.ok(await until(() => app.ev("!state.sessions['0-0'] && !document.querySelector('#cga-settings-modal') && !document.body.classList.contains('cga-modal-open')"), 4000, 40),
      "reset did not complete");
    await sleep(120);
    const resetResult = JSON.parse(await app.ev(`JSON.stringify({
      session: !!state.sessions['0-0'],
      armed: cgaRestartArmed,
      calls: window.__resetCalls,
      unlocks: window.__resetUnlocks,
      locks: document.querySelectorAll('dialog[open], #cga-settings-modal').length,
      lock: document.body.classList.contains('cga-modal-open'),
      top: document.body.style.top,
      focus: document.activeElement?.id ?? '',
      restActive: typeof activeRest !== 'undefined' ? !!activeRest : false,
      restHidden: document.querySelector('#rest-chips')?.hidden ?? null,
      history: history.length,
      pending: Object.keys(typeof pendingJournalResets !== 'undefined' ? pendingJournalResets : {}).length,
      status: document.querySelector('#journal-status')?.textContent ?? ''
    })`));
    assert.equal(resetResult.session, false, "reset did not clear session");
    assert.equal(resetResult.armed, null, "reset left armed");
    assert.deepEqual(resetResult.calls, { queue: 1, notify: 1 }, "duplicate reset execution");
    assert.equal(resetResult.unlocks, 1, "scroll did not unlock exactly once");
    assert.equal(resetResult.lock, false, "scroll lock remained after reset");
    assert.equal(resetResult.top, "", "body top remained after reset");
    assert.equal(resetResult.locks, 0, "dialog remained after reset");
    assert.equal(resetResult.focus, "start-workout", "focus did not move to Start workout");
    assert.equal(resetResult.restActive, false, "rest timer remained after reset");
    assert.equal(resetResult.restHidden, true, "rest UI remained after reset");
    assert.equal(resetResult.history, historyBeforeConfirm, "reset changed session history length");
    await app.ev("window.__resetObserver.disconnect()");
    assert.ok(await until(async () => {
      try { const journal = await (await fetch(origin + "/api/journal")).json(); return !journal.sessions?.["0-0"]; } catch { return false; }
    }, 6000, 80), "reset did not reach the server journal");
    assert.ok(await until(() => app.ev("Object.keys(pendingJournalResets).length === 0"), 4000, 80), "pending reset left queued");
    await app.ev("window.scrollTo(0, 0)");
    await sleep(50);
    const scrollBefore = await app.ev("scrollY");
    await app.ev("window.scrollTo(0, 450)");
    await sleep(80);
    const scrollAfter = await app.ev("scrollY");
    assert.ok(scrollAfter > scrollBefore, `page did not scroll after reset: ${scrollBefore} -> ${scrollAfter}`);
    pass(`${tag} repeated confirm executes exactly one reset, one notify, one unlock, no duplicate record/history`);

    // 8. Two shared modals opened in sequence and closed rapidly; no lock left.
    const sequence = await app.ev(`(() => {
      const trigger = document.querySelector('[data-info-tip]');
      if (!trigger) return 'no-trigger';
      cgaOpenInfoTip('rpe', trigger);
      cgaCloseInfoTip();
      cgaCloseInfoTip();
      if (document.body.classList.contains('cga-modal-open') || document.querySelector('dialog[open]')) return 'info-lock';
      exerciseVideoOpen('Back squat', trigger);
      exerciseVideoClose();
      exerciseVideoClose();
      if (document.body.classList.contains('cga-modal-open') || document.querySelector('#demo-player')?.open) return 'demo-lock';
      return 'ok';
    })()`);
    assert.equal(sequence, "ok", "rapid sequential modal close failed: " + sequence);
    pass(`${tag} shared modals opened/closed in sequence rapidly leave no lock or error`);

    // 9. Feedback dialog: draft survives Escape, X, backdrop and tab switch.
    await startWorkout(app);
    await app.ev(`(() => {
      const card = document.querySelector('.set-card.up-next');
      if (!card) return false;
      for (const input of card.querySelectorAll('input[data-field]')) {
        input.value = input.dataset.field === 'load' ? '100' : input.dataset.field === 'rpe' ? '7' : '5';
        input.dispatchEvent(new Event('input', { bubbles: true }));
      }
      return true;
    })()`);
    await app.tap(".set-card.up-next [data-next-set]");
    assert.ok(await until(() => app.ev("!!document.querySelector('.set-card.recorded')"), 4000, 50), "second workout set not logged");
    await app.tap("[data-cga-finish]");
    await until(() => app.ev("!!document.querySelector('[data-cga-menu-finish]')"), 1500, 40);
    await app.tap("[data-cga-menu-finish]");
    assert.ok(await until(() => app.ev("cgaEndStage === 'notes' && !!document.querySelector('#finish')"), 4000, 50), "session notes did not open");
    await app.tap("#finish");
    assert.ok(await until(() => app.ev("cgaEndStage === 'summary' && !!document.querySelector('#cga-end-screen.cga-end-summary') && !!state.sessions['0-0']?.finished"), 5000, 50),
      "workout summary did not open");
    assert.ok(await until(() => app.ev("!!document.querySelector('[data-cga-fb-write]')"), 5000, 80), "feedback prompt did not appear");
    const finishedBefore = await app.ev("state.sessions['0-0'].finished");
    const draftText = "Draft survives every dismissal";
    await app.tap("[data-cga-fb-write]");
    assert.ok(await until(() => app.ev("!document.querySelector('[data-cga-fb-modal]')?.hidden"), 2000, 40), "feedback dialog did not open");
    await app.ev(`(() => {
      const field = document.querySelector('[data-cga-fb-text]');
      field.value = ${JSON.stringify(draftText)};
      field.dispatchEvent(new Event('input', { bubbles: true }));
    })()`);
    assert.equal(await app.ev("cgaFeedbackDraft"), draftText, "draft not tracked");

    const checkFeedbackClosed = async label => {
      assert.ok(await until(() => app.ev("document.querySelector('[data-cga-fb-modal]')?.hidden === true && !document.body.classList.contains('cga-modal-open')"), 2000, 40),
        `feedback dialog did not close via ${label}`);
      assert.equal(await app.ev("cgaEndStage === 'summary' && !!state.sessions['0-0']?.finished && state.sessions['0-0'].finished === " + JSON.stringify(finishedBefore) + " && cgaFeedbackDraft === " + JSON.stringify(draftText)),
        true, `summary/finished/draft lost after feedback ${label}`);
    };
    await app.pressEscape();
    await checkFeedbackClosed("Escape");
    pass(`${tag} feedback dialog Escape keeps summary and draft`);

    await app.tap("[data-cga-fb-write]");
    assert.ok(await until(() => app.ev("document.querySelector('[data-cga-fb-modal]')?.hidden === false && document.querySelector('[data-cga-fb-text]')?.value === " + JSON.stringify(draftText)), 2000, 40),
      "feedback draft not restored on reopen");
    await app.tap(".cga-fb-x");
    await checkFeedbackClosed("X");
    pass(`${tag} feedback dialog X keeps summary and draft`);

    await app.tap("[data-cga-fb-write]");
    assert.ok(await until(() => app.ev("document.querySelector('[data-cga-fb-modal]')?.hidden === false"), 2000, 40), "feedback dialog did not reopen for outside tap");
    await app.tapOutside(".cga-fb-dialog");
    await checkFeedbackClosed("backdrop/outside tap");
    pass(`${tag} feedback dialog backdrop/outside tap keeps summary and draft`);

    await app.tap("[data-cga-fb-write]");
    assert.ok(await until(() => app.ev("document.querySelector('[data-cga-fb-modal]')?.hidden === false && document.querySelector('[data-cga-fb-text]')?.value === " + JSON.stringify(draftText)), 2000, 40),
      "feedback draft not restored before tab switch");
    const historyBeforeFeedbackTab = await app.ev("history.length");
    await app.ev("location.hash = 'progress'");
    assert.ok(await until(() => app.ev("activeTab() === 'progress' && !document.querySelector('[data-cga-fb-modal]') && cgaFeedbackDraft === " + JSON.stringify(draftText)), 4000, 50),
      "feedback modal survived tab switch or draft was lost");
    await app.pressEscape(); // old dialog keydown handler must be gone; no throw
    assert.equal(await app.ev("history.length"), historyBeforeFeedbackTab + 1, "feedback tab switch history length");
    await app.ev("location.hash = 'workouts'");
    assert.ok(await until(() => app.ev("activeTab() === 'workouts' && cgaEndStage === 'summary' && !!document.querySelector('#cga-end-screen.cga-end-summary') && !!state.sessions['0-0']?.finished && !!document.querySelector('[data-cga-fb-write]')"), 5000, 60),
      "summary/did not return after feedback tab switch");
    await app.tap("[data-cga-fb-write]");
    assert.ok(await until(() => app.ev("document.querySelector('[data-cga-fb-modal]')?.hidden === false && document.querySelector('[data-cga-fb-text]')?.value === " + JSON.stringify(draftText)), 3000, 50),
      "feedback draft did not survive tab switch");
    assert.equal(await app.ev("state.sessions['0-0'].finished === " + JSON.stringify(finishedBefore) + " && document.activeElement?.id === 'cga-fb-text'"), true,
      "finished workout/history or dialog focus changed after tab return");
    await app.tap(".cga-fb-cancel");
    await checkFeedbackClosed("Cancel after tab return");
    pass(`${tag} tab switch with feedback dialog open keeps draft and finished summary`);

    assert.deepEqual(app.pageErrors.slice(errBase), [], `${tag} page errors: ` + app.pageErrors.slice(errBase).join(" | "));
    pass(`${tag} no uncaught page errors during modal/reset flows`);
    } finally {
      await app.close();
    }
  }
  console.log(`\n${passed}/${passed} real-Chromium modal resilience checks passed.`);
} catch (error) {
  console.error("MODAL RESILIENCE FAIL:", error?.stack || error);
  process.exitCode = 1;
}

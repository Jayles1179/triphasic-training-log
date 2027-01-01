// Issue #255 — real-browser geometry gate for the shared modal shell.
// Runs in the ubuntu Chrome image used by PR tests/deploy. Checks 390×844 and
// 320×568 phone viewports: the X and Got it footer stay inside the viewport and
// fixed while the body scrolls independently, the sheet fits with no clipping
// or horizontal overflow, takeover CSS does not hide the modal, and TONE's
// shared graphite scope (html[data-program="megan"][data-theme="graphite-dark"])
// applies the shared modal tokens (no light theme remains since #299).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const web = new URL("../production-source/web/", import.meta.url);
const css = readFileSync(new URL("style.css", web), "utf8");
const longBody = Array.from({ length: 40 }, (_, i) =>
  `<p>RPE row ${i + 1}: this explainer text is intentionally long so the body must scroll on its own while the header X and Got it footer stay fixed on screen.</p>`).join("");
const modal = `<dialog id="cga-info-modal" class="cga-modal info-tip-panel" aria-labelledby="cga-info-title" aria-modal="true" tabindex="-1">
  <div class="cga-modal-shell">
    <div class="cga-modal-head"><h2 id="cga-info-title">What is RPE?</h2>
      <button type="button" class="cga-modal-x" data-cga-modal-close aria-label="Close What is RPE?">✕</button></div>
    <div class="cga-modal-body" tabindex="0">${longBody}</div>
    <div class="cga-modal-foot"><button type="button" class="button primary cga-modal-gotit" data-cga-modal-close>Got it</button></div>
  </div>
</dialog>`;
const fixture = `<!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css.replaceAll("</style", "<\\/style")}</style>
<body class="cga-takeover cga-modal-open"><div id="view"><div class="workout-layout"></div></div>${modal}</body></html>`;

const browser = ["google-chrome", "chromium", "chromium-browser"].find(cmd => spawnSync(cmd, ["--version"], { encoding: "utf8" }).status === 0);

test("real mobile browser 390×844 and 320×568: shared modal X, footer, scroll body, safe fit and TONE graphite theme", () => {
  assert.ok(browser, "Chrome/Chromium must be installed for the modal geometry gate");
  const dir = mkdtempSync(join(tmpdir(), "cga-modal-geometry-"));
  try {
    const source = `<!doctype html><meta charset=utf-8><pre id="result">PENDING</pre><script>
    const html = ${JSON.stringify(fixture).replaceAll("<", "\\u003c")};
    const specs = [{width:390,height:844},{width:320,height:568}];
    const out = [];
    let left = specs.length;
    for (const spec of specs) {
      const frame = document.createElement("iframe");
      frame.style.cssText = "display:block;border:0;width:" + spec.width + "px;height:" + spec.height + "px";
      frame.onload = () => setTimeout(() => {
        const d = frame.contentDocument, w = frame.contentWindow;
        const errors = [];
        const dlg = d.querySelector("#cga-info-modal");
        const head = dlg?.querySelector(".cga-modal-head");
        const x = dlg?.querySelector(".cga-modal-x");
        const body = dlg?.querySelector(".cga-modal-body");
        const foot = dlg?.querySelector(".cga-modal-foot");
        const got = dlg?.querySelector(".cga-modal-gotit");
        const r = el => el.getBoundingClientRect();
        if (!dlg || !head || !x || !body || !foot || !got) {
          errors.push("shared modal markup missing");
          out.push({ spec: spec.width + "x" + spec.height, errors });
        } else {
          dlg.showModal();
          if (w.getComputedStyle(dlg).display === "none") errors.push("modal hidden by takeover CSS");
          const dr = r(dlg), xr = r(x), br = r(body), fr = r(foot), gr = r(got), hr = r(head);
          if (Math.round(dr.width) !== spec.width) errors.push("phone modal is not full width: " + dr.width);
          if (dr.top < -1 || dr.bottom > spec.height + 1 || dr.left < -1 || dr.right > spec.width + 1) errors.push("modal outside viewport: " + JSON.stringify(dr));
          if (w.getComputedStyle(body).overflowY !== "auto") errors.push("body is not an independent scroll region");
          if (body.scrollHeight <= body.clientHeight + 10) errors.push("fixture body does not scroll");
          if (xr.width < 44 || xr.height < 44) errors.push("X close target under 44px");
          if (xr.top < 0 || xr.right > spec.width + 1 || xr.left < -1) errors.push("X outside viewport");
          if (gr.height < 44) errors.push("Got it target under 44px");
          if (gr.top < 0 || gr.bottom > spec.height + 1 || gr.left < -1 || gr.right > spec.width + 1) errors.push("Got it outside viewport");
          if (fr.top < 0 || fr.bottom > spec.height + 1) errors.push("footer outside viewport");
          if (hr.top < 0 || hr.right > spec.width + 1) errors.push("header outside viewport");
          body.scrollTop = body.scrollHeight;
          const afterX = r(x), afterFoot = r(foot), afterGot = r(got);
          if (!(body.scrollTop > 0)) errors.push("body did not move when scrolled");
          if (Math.abs(afterX.top - xr.top) > 1 || Math.abs(afterX.right - xr.right) > 1) errors.push("X moved while body scrolled");
          if (Math.abs(afterFoot.top - fr.top) > 1) errors.push("footer moved while body scrolled");
          if (afterGot.bottom > spec.height + 1 || afterGot.top < 0) errors.push("Got it left viewport after body scroll");
          if (body.scrollWidth > body.clientWidth + 1) errors.push("body overflows horizontally");
          if (head.scrollWidth > head.clientWidth + 1) errors.push("header overflows horizontally");
          if (foot.scrollWidth > foot.clientWidth + 1) errors.push("footer overflows horizontally");
          const darkBg = w.getComputedStyle(dlg).backgroundColor;
          const darkInk = w.getComputedStyle(body).color;
          d.documentElement.setAttribute("data-program", "megan");
          d.documentElement.setAttribute("data-theme", "graphite-dark");
          const toneBg = w.getComputedStyle(dlg).backgroundColor;
          const toneInk = w.getComputedStyle(body).color;
          if (darkBg === toneBg) errors.push("TONE graphite theme did not change modal surface: " + darkBg);
          if (darkInk === toneInk) errors.push("TONE graphite theme did not change modal text: " + darkInk);
          if (toneBg !== "rgb(18, 26, 35)") errors.push("TONE modal surface is not raised graphite token: " + toneBg);
          if (toneInk !== "rgb(244, 247, 250)") errors.push("TONE modal text is not platinum token: " + toneInk);
          out.push({ spec: spec.width + "x" + spec.height, errors, x: { w: Math.round(xr.width), h: Math.round(xr.height) }, gotit: { h: Math.round(gr.height) }, dialog: { top: Math.round(dr.top), bottom: Math.round(dr.bottom), height: Math.round(dr.height) }, body: { clientHeight: body.clientHeight, scrollHeight: body.scrollHeight }, darkBg, toneBg, toneInk });
        }
        if (--left === 0) document.querySelector("#result").textContent = JSON.stringify(out);
      }, 100);
      frame.srcdoc = html;
      document.body.append(frame);
    }
    </script>`;
    const file = join(dir, "test.html");
    writeFileSync(file, source);
    const result = spawnSync(browser, ["--headless", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--no-first-run", "--virtual-time-budget=8000", "--dump-dom", "--user-data-dir=" + join(dir, "profile"), "file://" + file], { encoding: "utf8", timeout: 45000, maxBuffer: 4 * 1024 * 1024 });
    assert.equal(result.status, 0, result.stderr?.slice(-1500));
    const raw = result.stdout.match(/<pre id="result">([^<]*)<\/pre>/)?.[1];
    assert.ok(raw && raw !== "PENDING", "browser did not complete the modal geometry fixture");
    const data = JSON.parse(raw);
    for (const entry of data) assert.deepEqual(entry.errors, [], JSON.stringify(entry));
    console.log("MODAL GEOMETRY PASS: " + data.map(entry => entry.spec + " X " + entry.x.w + "x" + entry.x.h + " Got it h" + entry.gotit.h + " body scroll " + entry.body.clientHeight + "/" + entry.body.scrollHeight + " TONE bg " + entry.toneBg).join("; "));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Issue #255 item 3 — Workout settings modal at 320x568 and 844x390.
const settingsBody = Array.from({ length: 24 }, (_, i) =>
  `<p>Setting row ${i + 1}: guidance, voice and recovery controls stay in one independently scrolling body while the header X and Close settings footer stay fixed on screen.</p>`).join("");
const settingsModal = `<dialog class="cga-modal cga-settings-dialog" id="cga-settings-modal" aria-labelledby="cga-settings-title" aria-modal="true" tabindex="-1">
  <div class="cga-modal-shell">
    <div class="cga-modal-head"><h2 id="cga-settings-title">Workout settings</h2>
      <button type="button" class="cga-modal-x" data-cga-settings-close data-cga-modal-close aria-label="Close workout settings"><span aria-hidden="true">✕</span></button></div>
    <div class="cga-modal-body cga-settings-menu" role="group" aria-label="Workout settings">
      <p class="cga-menu-label">Guidance on screen</p>
      <div class="cga-density" role="group" aria-label="Choose your guidance level"><button class="button" type="button" data-cga-density="learn">Learn</button><button class="button" type="button" data-cga-density="guided">Guided</button><button class="button" type="button" data-cga-density="compact">Compact</button></div>
      ${settingsBody}
    </div>
    <div class="cga-modal-foot"><button type="button" class="button" data-cga-settings-close data-cga-modal-close>Close settings</button></div>
  </div>
</dialog>`;
const settingsFixture = `<!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css.replaceAll("</style", "<\\/style")}</style>
<body class="cga-takeover cga-modal-open"><main class="shell"><div id="view"><div class="workout-layout"><section class="panel workout-panel"><div id="cga-work-bar"><div class="cga-work-row"><button>Workout</button><strong>CGA Athletics</strong><button class="button cga-settings-btn">⚙</button><button>Finish</button></div>${settingsModal}</div></section></div></div></main></body></html>`;

test("real mobile browser 320×568 and 844×390: Workout settings has a visible 44px X, independent body scroll and fixed Close footer", () => {
  assert.ok(browser, "Chrome/Chromium must be installed for the modal geometry gate");
  const dir = mkdtempSync(join(tmpdir(), "cga-settings-geometry-"));
  try {
    const source = `<!doctype html><meta charset=utf-8><pre id="result">PENDING</pre><script>
    const html = ${JSON.stringify(settingsFixture).replaceAll("<", "\\u003c")};
    const specs = [{width:320,height:568},{width:844,height:390}];
    const out = [];
    let left = specs.length;
    for (const spec of specs) {
      const frame = document.createElement("iframe");
      frame.style.cssText = "display:block;border:0;width:" + spec.width + "px;height:" + spec.height + "px";
      frame.onload = () => setTimeout(() => {
        const d = frame.contentDocument, w = frame.contentWindow;
        const errors = [];
        const dlg = d.querySelector("#cga-settings-modal");
        const head = dlg?.querySelector(".cga-modal-head");
        const x = dlg?.querySelector(".cga-modal-x");
        const body = dlg?.querySelector(".cga-modal-body");
        const foot = dlg?.querySelector(".cga-modal-foot");
        const close = dlg?.querySelector(".cga-modal-foot [data-cga-modal-close]");
        const r = el => el.getBoundingClientRect();
        if (!dlg || !head || !x || !body || !foot || !close) {
          errors.push("workout settings modal markup missing");
          out.push({ spec: spec.width + "x" + spec.height, errors });
        } else {
          dlg.showModal();
          if (w.getComputedStyle(dlg).display === "none") errors.push("settings modal hidden by takeover CSS");
          const dr = r(dlg), xr = r(x), hr = r(head), fr = r(foot), cr = r(close), br = r(body);
          if (dr.top < -1 || dr.bottom > spec.height + 1 || dr.left < -1 || dr.right > spec.width + 1) errors.push("settings outside viewport: " + JSON.stringify(dr));
          if (xr.width < 44 || xr.height < 44) errors.push("settings X under 44px");
          if (xr.top < 0 || xr.bottom > spec.height + 1 || xr.right > spec.width + 1 || xr.left < -1) errors.push("settings X outside viewport");
          if (hr.top < 0 || hr.bottom > spec.height + 1) errors.push("settings header outside viewport");
          if (fr.top < 0 || fr.bottom > spec.height + 1) errors.push("settings footer outside viewport");
          if (cr.height < 44 || cr.top < 0 || cr.bottom > spec.height + 1 || cr.left < -1 || cr.right > spec.width + 1) errors.push("Close settings outside viewport or under 44px");
          if (w.getComputedStyle(body).overflowY !== "auto") errors.push("settings body is not an independent scroll region");
          if (body.scrollHeight <= body.clientHeight + 10) errors.push("settings body does not scroll");
          body.scrollTop = body.scrollHeight;
          const afterX = r(x), afterFoot = r(foot), afterClose = r(close);
          if (!(body.scrollTop > 0)) errors.push("settings body did not move when scrolled");
          if (Math.abs(afterX.top - xr.top) > 1 || Math.abs(afterX.right - xr.right) > 1) errors.push("settings X moved while body scrolled");
          if (Math.abs(afterFoot.top - fr.top) > 1) errors.push("settings footer moved while body scrolled");
          if (afterClose.bottom > spec.height + 1 || afterClose.top < 0) errors.push("Close settings left viewport after body scroll");
          if (body.scrollWidth > body.clientWidth + 1) errors.push("settings body overflows horizontally");
          if (head.scrollWidth > head.clientWidth + 1) errors.push("settings header overflows horizontally");
          if (foot.scrollWidth > foot.clientWidth + 1) errors.push("settings footer overflows horizontally");
          const bodyStyle = w.getComputedStyle(body), footStyle = w.getComputedStyle(foot);
          if (parseFloat(bodyStyle.paddingLeft) < 18 || parseFloat(bodyStyle.paddingRight) < 18) errors.push("settings body lacks safe-area side padding");
          if (parseFloat(footStyle.paddingBottom) < 12) errors.push("settings footer lacks safe-area bottom padding");
          out.push({ spec: spec.width + "x" + spec.height, errors, x: { w: Math.round(xr.width), h: Math.round(xr.height) }, close: { h: Math.round(cr.height) }, body: { clientHeight: body.clientHeight, scrollHeight: body.scrollHeight } });
        }
        if (--left === 0) document.querySelector("#result").textContent = JSON.stringify(out);
      }, 100);
      frame.srcdoc = html;
      document.body.append(frame);
    }
    </script>`;
    const file = join(dir, "test.html");
    writeFileSync(file, source);
    const result = spawnSync(browser, ["--headless", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--no-first-run", "--virtual-time-budget=8000", "--dump-dom", "--user-data-dir=" + join(dir, "profile"), "file://" + file], { encoding: "utf8", timeout: 45000, maxBuffer: 4 * 1024 * 1024 });
    assert.equal(result.status, 0, result.stderr?.slice(-1500));
    const raw = result.stdout.match(/<pre id="result">([^<]*)<\/pre>/)?.[1];
    assert.ok(raw && raw !== "PENDING", "browser did not complete the settings geometry fixture");
    const data = JSON.parse(raw);
    for (const entry of data) assert.deepEqual(entry.errors, [], JSON.stringify(entry));
    console.log("SETTINGS GEOMETRY PASS: " + data.map(entry => entry.spec + " X " + entry.x.w + "x" + entry.x.h + " Close h" + entry.close.h + " body scroll " + entry.body.clientHeight + "/" + entry.body.scrollHeight).join("; "));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Issue #255 item 4 — Coach sheet fit and focus return at all three sizes.
const coachBody = Array.from({ length: 16 }, (_, i) =>
  `<p>Coach guidance row ${i + 1}: this help text is intentionally long so the body must scroll on its own while the pinned summary header and X stay on screen at every phone size.</p>`).join("");
const coachSheet = `<details class="cga-set-coach" open>
  <summary><span>Ask CGA Coach</span><small>Help with this set</small></summary>
  <button type="button" class="cga-coach-x" data-cga-coach-close aria-label="Close CGA Coach help"><span aria-hidden="true">✕</span></button>
  <div class="cga-coach-body">
    <div class="cga-coach-choices"><button type="button" class="button">Choose my weight</button><button type="button" class="button">Show me the movement</button><button type="button" class="button">Equipment or alternative</button><button type="button" class="button">Short on time</button><button type="button" class="button">Low energy</button><button type="button" class="button">Movement hurts</button></div>
    ${coachBody}
    <p class="cga-coach-more"><a href="#trainer">Open full CGA Coach</a><button type="button" class="button" data-cga-coach-close>Close</button></p>
  </div>
</details>`;
const coachFixture = `<!doctype html><html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css.replaceAll("</style", "<\\/style")}</style>
<body class="cga-takeover cga-coach-sheet"><main class="shell"><div id="view"><div class="workout-layout"><section class="panel workout-panel cga-rest-active" data-density="guided"><div id="cga-work-bar"><div class="cga-work-row"><button>Workout</button><strong>CGA Athletics</strong><button>Finish</button></div></div><div class="workout-clock"><a class="cga-workout-coach" href="#trainer" aria-label="Open CGA Coach, your in-app training guide">Coach</a></div><section class="exercise"><div class="set-card up-next">${coachSheet}</div></section></section></div></div></main><script>
const sheet = document.querySelector("details.cga-set-coach");
const coach = document.querySelector(".cga-workout-coach");
const close = () => { document.body.classList.remove("cga-coach-sheet"); sheet.open = false; if (coach) coach.focus({ preventScroll: true }); };
document.querySelector(".cga-coach-x").addEventListener("click", close);
document.addEventListener("keydown", event => { if (event.key === "Escape") { event.preventDefault(); close(); } });
</script></body></html>`;

test("real mobile browser 320×568, 390×844 and 844×390: Coach sheet X stays visible, body scrolls, and X/Escape return focus to the Coach button", () => {
  assert.ok(browser, "Chrome/Chromium must be installed for the modal geometry gate");
  const dir = mkdtempSync(join(tmpdir(), "cga-coach-geometry-"));
  try {
    const source = `<!doctype html><meta charset=utf-8><pre id="result">PENDING</pre><script>
    const html = ${JSON.stringify(coachFixture).replaceAll("<", "\\u003c")};
    const specs = [{width:320,height:568},{width:390,height:844},{width:844,height:390}];
    const out = [];
    let left = specs.length;
    for (const spec of specs) {
      const frame = document.createElement("iframe");
      frame.style.cssText = "display:block;border:0;width:" + spec.width + "px;height:" + spec.height + "px";
      frame.onload = () => setTimeout(() => {
        const d = frame.contentDocument, w = frame.contentWindow;
        const errors = [];
        const sheet = d.querySelector(".cga-set-coach");
        const summary = sheet?.querySelector(":scope > summary");
        const x = sheet?.querySelector(".cga-coach-x");
        const body = sheet?.querySelector(".cga-coach-body");
        const coach = d.querySelector(".cga-workout-coach");
        const r = el => el.getBoundingClientRect();
        if (!sheet || !summary || !x || !body || !coach) {
          errors.push("coach sheet markup missing");
          out.push({ spec: spec.width + "x" + spec.height, errors });
        } else {
          if (w.getComputedStyle(sheet).display === "none") errors.push("coach sheet hidden");
          if (w.getComputedStyle(coach).display === "none") errors.push("Coach button hidden");
          const sr = r(sheet), xr = r(x), hr = r(summary), br = r(body), cr = r(coach);
          if (sr.top < -1 || sr.bottom > spec.height + 1 || sr.left < -1 || sr.right > spec.width + 1) errors.push("coach sheet outside viewport: " + JSON.stringify(sr));
          if (cr.width < 44 || cr.height < 44) errors.push("Coach button under 44px");
          if (cr.top < 0 || cr.bottom > spec.height + 1 || cr.left < -1 || cr.right > spec.width + 1) errors.push("Coach button outside viewport");
          if (xr.width < 44 || xr.height < 44) errors.push("Coach X under 44px");
          if (xr.top < 0 || xr.bottom > spec.height + 1 || xr.left < -1 || xr.right > spec.width + 1) errors.push("Coach X outside viewport");
          const hit = d.elementFromPoint(xr.left + xr.width / 2, xr.top + xr.height / 2);
          if (!hit || !x.contains(hit)) errors.push("Coach X is obstructed");
          if (w.getComputedStyle(body).overflowY !== "auto") errors.push("coach body is not an independent scroll region");
          if (body.scrollHeight <= body.clientHeight + 10) errors.push("coach body does not scroll");
          body.scrollTop = body.scrollHeight;
          const afterX = r(x), afterHead = r(summary);
          if (!(body.scrollTop > 0)) errors.push("coach body did not move when scrolled");
          if (Math.abs(afterX.top - xr.top) > 1 || Math.abs(afterX.right - xr.right) > 1) errors.push("Coach X moved while body scrolled");
          if (Math.abs(afterHead.top - hr.top) > 1) errors.push("Coach header moved while body scrolled");
          if (body.scrollWidth > body.clientWidth + 1) errors.push("coach body overflows horizontally");
          if (summary.scrollWidth > summary.clientWidth + 1) errors.push("Coach header overflows horizontally");
          const bodyMetrics = { clientHeight: body.clientHeight, scrollHeight: body.scrollHeight };
          coach.focus({ preventScroll: true });
          if (d.activeElement !== coach) errors.push("Coach button cannot take focus");
          x.dispatchEvent(new w.MouseEvent("click", { bubbles: true, cancelable: true }));
          if (d.body.classList.contains("cga-coach-sheet") || sheet.open) errors.push("Coach X did not close the sheet");
          if (d.activeElement !== coach) errors.push("Coach X did not return focus to the Coach button");
          d.body.classList.add("cga-coach-sheet"); sheet.open = true;
          summary.focus({ preventScroll: true });
          d.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }));
          if (d.body.classList.contains("cga-coach-sheet") || sheet.open) errors.push("Escape did not close the sheet");
          if (d.activeElement !== coach) errors.push("Escape did not return focus to the Coach button");
          out.push({ spec: spec.width + "x" + spec.height, errors, x: { w: Math.round(xr.width), h: Math.round(xr.height) }, coach: { w: Math.round(cr.width), h: Math.round(cr.height) }, body: bodyMetrics });
        }
        if (--left === 0) document.querySelector("#result").textContent = JSON.stringify(out);
      }, 100);
      frame.srcdoc = html;
      document.body.append(frame);
    }
    </script>`;
    const file = join(dir, "test.html");
    writeFileSync(file, source);
    const result = spawnSync(browser, ["--headless", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--no-first-run", "--virtual-time-budget=8000", "--dump-dom", "--user-data-dir=" + join(dir, "profile"), "file://" + file], { encoding: "utf8", timeout: 45000, maxBuffer: 4 * 1024 * 1024 });
    assert.equal(result.status, 0, result.stderr?.slice(-1500));
    const raw = result.stdout.match(/<pre id="result">([^<]*)<\/pre>/)?.[1];
    assert.ok(raw && raw !== "PENDING", "browser did not complete the coach geometry fixture");
    const data = JSON.parse(raw);
    for (const entry of data) assert.deepEqual(entry.errors, [], JSON.stringify(entry));
    console.log("COACH GEOMETRY PASS: " + data.map(entry => entry.spec + " X " + entry.x.w + "x" + entry.x.h + " Coach " + entry.coach.w + "x" + entry.coach.h + " body scroll " + entry.body.clientHeight + "/" + entry.body.scrollHeight).join("; "));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

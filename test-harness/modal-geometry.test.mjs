// Issue #255 — real-browser geometry gate for the shared modal shell.
// Runs in the ubuntu Chrome image used by PR tests/deploy. Checks 390×844 and
// 320×568 phone viewports: the X and Got it footer stay inside the viewport and
// fixed while the body scrolls independently, the sheet fits with no clipping
// or horizontal overflow, takeover CSS does not hide the modal, and the light
// theme (html[data-program="megan"]) applies the shared modal tokens.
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

test("real mobile browser 390×844 and 320×568: shared modal X, footer, scroll body, safe fit and light theme", () => {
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
          if (w.getComputedStyle(dlg).display === "none") errors.push("modal hidden by takeover CSS");
          dlg.showModal();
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
          const lightBg = w.getComputedStyle(dlg).backgroundColor;
          const lightInk = w.getComputedStyle(body).color;
          if (darkBg === lightBg) errors.push("light theme did not change modal surface: " + darkBg);
          if (darkInk === lightInk) errors.push("light theme did not change modal text: " + darkInk);
          if (lightBg !== "rgb(255, 255, 255)") errors.push("light modal surface is not white token: " + lightBg);
          out.push({ spec: spec.width + "x" + spec.height, errors, x: { w: Math.round(xr.width), h: Math.round(xr.height) }, gotit: { h: Math.round(gr.height) }, dialog: { top: Math.round(dr.top), bottom: Math.round(dr.bottom), height: Math.round(dr.height) }, body: { clientHeight: body.clientHeight, scrollHeight: body.scrollHeight }, darkBg, lightBg, lightInk });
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
    console.log("MODAL GEOMETRY PASS: " + data.map(entry => entry.spec + " X " + entry.x.w + "x" + entry.x.h + " Got it h" + entry.gotit.h + " body scroll " + entry.body.clientHeight + "/" + entry.body.scrollHeight + " light bg " + entry.lightBg).join("; "));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

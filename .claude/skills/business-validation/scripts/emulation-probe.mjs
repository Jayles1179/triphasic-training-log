#!/usr/bin/env node
// Phone-size probe for the monthly product audit (#292). BROWSER EMULATION ONLY:
// its output is never evidence about a physical iPhone.
//
// Needs Playwright on the machine; the repository does not depend on it.
//   node production-source/scripts/build.mjs
//   (cd production-source && node ../local-preview.mjs 8899) &
//   PLAYWRIGHT_PATH=/path/to/node_modules/playwright \
//     node .claude/skills/business-validation/scripts/emulation-probe.mjs http://127.0.0.1:8899 out-dir
// It only accepts a local preview, so it can never write to production.
import { createRequire } from "node:module";
import { mkdirSync } from "node:fs";
import { resolve, join } from "node:path";

const origin = process.argv[2] ?? "http://127.0.0.1:8899";
if (!["127.0.0.1", "localhost"].includes(new URL(origin).hostname)) {
  console.error("Refusing to run: this probe drives a local preview only.");
  process.exit(2);
}
const out = resolve(process.argv[3] ?? "probe-output");
mkdirSync(out, { recursive: true });
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH ?? "playwright");

const browser = await chromium.launch();
const report = { mode: "browser-emulation", engine: "Chromium", physicalDevice: "NOT TESTED", at: new Date().toISOString(), views: [] };
for (const [width, height] of [[320, 568], [390, 844], [430, 932]]) {
  for (const path of ["/signin", "/"]) {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, hasTouch: true, isMobile: true,
      ...(path === "/signin" ? { extraHTTPHeaders: { "x-preview-no-auth": "1" } } : {}) });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", error => errors.push(String(error).slice(0, 160)));
    await page.goto(origin + path, { waitUntil: "load" });
    await page.waitForTimeout(1500);
    const facts = await page.evaluate(() => {
      const visible = el => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none"; };
      const controls = [...document.querySelectorAll("button,a[href],input,select,summary")].filter(visible);
      const small = controls.filter(el => { const r = el.getBoundingClientRect(); return r.height < 44 || r.width < 44; });
      return { title: document.title, h1: document.querySelector("h1")?.textContent.trim() ?? null,
        overflowX: document.documentElement.scrollWidth - innerWidth, controls: controls.length,
        under44: small.length, under44Examples: small.slice(0, 8).map(el => (el.textContent || el.getAttribute("aria-label") || el.name || el.tagName).trim().slice(0, 40)
          + " " + Math.round(el.getBoundingClientRect().width) + "x" + Math.round(el.getBoundingClientRect().height)) };
    });
    await page.screenshot({ path: join(out, `${path === "/" ? "app" : "signin"}-${width}.png`) });
    report.views.push({ path, width, height, ...facts, errors });
    await context.close();
  }
}
await browser.close();
console.log(JSON.stringify(report, null, 1));

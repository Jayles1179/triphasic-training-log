// App Store screenshots from the REAL app: the bundled iOS screens and the
// real training engine, rendered by the real built worker over a throwaway
// in-memory database with a fresh demo member (no customer data). StoreKit
// is the only stand-in (the paywall shows the StoreKit configuration's
// $7.99 / 1-week trial, the same values App Store Connect will carry).
// Output: ios-app/store/screenshots/raw/*.png at 1290×2796 (6.7"/6.9").
// Run from the repo root after `node production-source/scripts/build.mjs`:
//   node ios-app/store/capture-screenshots.mjs
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { readFile, mkdir } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { makeChain, signJws } from "../../test-harness/apple-test-chain.mjs";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const ROOT = new URL("../../", import.meta.url).pathname;
execFileSync("node", ["scripts/build.mjs"], { cwd: ROOT + "production-source" });
execFileSync("node", ["scripts/copy-shared.mjs"], { cwd: ROOT + "ios-app" });
const { default: worker } = await import("data:text/javascript;base64," +
  Buffer.from(await readFile(ROOT + "production-source/dist/server/index.js", "utf8")).toString("base64"));
const chain = makeChain("shots-");
const db = new DatabaseSync(":memory:");
db.exec(await readFile(ROOT + "production-source/drizzle/0000_training_logs.sql", "utf8"));
const env = { DB: { prepare(sql) { const s = db.prepare(sql); const w = v => ({ first: async () => s.get(...v) ?? null, run: async () => s.run(...v), all: async () => ({ results: s.all(...v) }) }); return { bind: (...v) => w(v), ...w([]) }; } },
  SESSION_SECRET: "screens", APPLE_TEST_ROOT_CA: chain.x5c[2] };
const call = async (path, init = {}) => {
  const r = await worker.fetch(new Request("https://app.cgaathletics.fit" + path, { ...init, headers: { "Content-Type": "application/json", Origin: "capacitor://localhost", ...(init.headers ?? {}) } }), env);
  return r.headers.get("content-type")?.includes("json") ? r.json() : r;
};
// Adult eligibility first: the neutral check returns the short-lived token
// required by server registration before any contact details are stored.
const register = async body => {
  const age = await call("/api/app/age-eligibility", { method: "POST", body: JSON.stringify({ eligible: true }) });
  return call("/api/app/register", { method: "POST", body: JSON.stringify({ ...body, ageEligibilityToken: age.token }) });
};
// demo member
const reg = await register({ email: "demo@screens.test", password: "demo-pass-1", name: "Alex" });
const auth = { Authorization: "Bearer " + reg.token };
const now = Date.now();
await call("/api/app/transactions", { method: "POST", headers: auth, body: JSON.stringify({ signedTransactions: [signJws({ transactionId: "1", originalTransactionId: "1", bundleId: "fit.cgaathletics.app", productId: "fit.cgaathletics.membership.monthly", purchaseDate: now - 2 * 86400000, expiresDate: now + 5 * 86400000, offerType: 1, appAccountToken: reg.appAccountToken, environment: "Sandbox", signedDate: now }, chain)] }) });
const answers = { birthYear: 1986, experience: "intermediate", goals: ["everyday", "strength"], equipment: "full_gym", daysPerWeek: 3, minutes: 45, limitations: ["none"], jobTier: 2, sleepHours: 7.5, stress: "moderate", readiness: 7 };
const result = await call("/api/app/assessment", { method: "POST", headers: auth, body: JSON.stringify({ answers }) });
db.prepare("UPDATE accounts SET screen_status = 'cleared', screened_at = ? WHERE user_id = ?").run(new Date().toISOString(), reg.account.id);
const cookie = "triphasic_session=" + reg.token;
// local servers: the worker (training) and the app bundle (www)
const serve = (port, handler) => new Promise(r => createServer(handler).listen(port, "127.0.0.1", r));
await serve(8791, async (req, res) => {
  const headers = new Headers(req.headers); headers.set("cookie", cookie);
  if (req.method !== "GET" && req.method !== "HEAD") headers.set("origin", "https://app.cgaathletics.fit");
  const body = req.method === "GET" || req.method === "HEAD" ? undefined : await new Promise(r => { const c = []; req.on("data", d => c.push(d)); req.on("end", () => r(Buffer.concat(c))); });
  const response = await worker.fetch(new Request("https://app.cgaathletics.fit" + req.url, { method: req.method, headers, body }), env);
  if (response.status >= 400) console.log("worker", req.method, req.url, response.status);
  res.writeHead(response.status, Object.fromEntries(response.headers)); res.end(Buffer.from(await response.arrayBuffer()));
});
await serve(8792, async (req, res) => {
  const name = (req.url.split("?")[0] === "/" ? "/index.html" : req.url.split("?")[0]).replace(/\.\./g, "");
  try {
    const body = await readFile(ROOT + "ios-app/www" + name);
    const type = name.endsWith(".js") ? "text/javascript" : name.endsWith(".css") ? "text/css" : name.endsWith(".jpg") ? "image/jpeg" : "text/html";
    res.writeHead(200, { "Content-Type": type }); res.end(body);
  } catch { res.writeHead(404); res.end(); }
});
const out = ROOT + "ios-app/store/screenshots/raw/";
await mkdir(out, { recursive: true });
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 430, height: 932 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, colorScheme: "dark" });
// API calls from the bundled screens go to the in-process worker
await context.route("https://app.cgaathletics.fit/**", async route => {
  const req = route.request();
  const response = await worker.fetch(new Request(req.url(), { method: req.method(), headers: { ...req.headers(), origin: "capacitor://localhost" }, body: req.postData() ?? undefined }), env);
  const headers = { ...Object.fromEntries(response.headers), "access-control-allow-origin": req.headers().origin ?? "*",
    "access-control-allow-headers": "Authorization, Content-Type", "access-control-allow-methods": "GET, POST" };
  await route.fulfill({ status: req.method() === "OPTIONS" ? 204 : response.status, headers, body: Buffer.from(await response.arrayBuffer()) });
});
const nativeStub = ({ token, eligible = true }) => `
  window.Capacitor = { isNativePlatform: () => true, Plugins: {
    CGANative: { getProduct: async () => ({ displayPrice: "$7.99", introEligible: ${eligible}, introOffer: { freeTrial: true, periodUnit: "week", periodValue: 1 } }),
      currentEntitlements: async () => ({ transactions: [] }), addListener() {} },
    Preferences: { get: async ({ key }) => ({ value: key === "cga.token" ? ${JSON.stringify(token)} : (key === "cga.reminders" ? "on" : null) }), set: async () => {}, remove: async () => {} },
    LocalNotifications: {} } };`;
async function appScreen(name, token, script) {
  const page = await context.newPage();
  await page.addInitScript(nativeStub({ token }));
  await page.goto("http://127.0.0.1:8792/");
  await page.waitForTimeout(400);
  if (script) await script(page);
  await page.waitForTimeout(500);
  await page.screenshot({ path: out + name });
  await page.close();
}
async function trainScreen(name, hash, script) {
  const page = await context.newPage();
  page.on("pageerror", error => console.log("page error", name, error.message));
  page.on("console", m => { if (m.type() === "error") console.log("console", name, m.text()); });
  await page.goto("http://127.0.0.1:8791/" + hash);
  await page.waitForTimeout(1500);
  if (script) await script(page);
  await page.waitForTimeout(600);
  await page.screenshot({ path: out + name });
  await page.close();
}
// 1 Personalized recommendation
await appScreen("01-recommendation.png", reg.token, async page => { await page.waitForTimeout(600); await page.evaluate(r => { S.result = r; recommendation(); }, result); });
// 2 Simplified workout interface — Day 1 of the recommended program
const openDay = async page => {
  const setupDone = page.locator("button", { hasText: /save|done|use these|continue/i }).first();
  await page.locator("button.day").first().click().catch(() => {});
  await page.waitForTimeout(700);
};
await trainScreen("02-workout.png", "#workouts", async page => {
  await openDay(page);
  await page.locator("button.day").first().evaluate(el => el.scrollIntoView({ block: "start" }));
  await page.evaluate(() => window.scrollBy(0, -260));
});
// 3 Personal Trainer
await trainScreen("03-personal-trainer.png", "#trainer");
// 5 CGA Pulse readiness check-in (captured before any check-in is answered)
await trainScreen("05-readiness.png", "#workouts", async page => {
  await openDay(page);
  await page.locator("#view strong", { hasText: "Feeling sick?" }).first().evaluate(el => el.scrollIntoView({ block: "start" })).catch(() => {});
  await page.evaluate(() => window.scrollBy(0, -330));
});
// 4 Exercise demonstrations & workout tracking — answer the check-in like
// a member would, start today's plan, and show the first set card.
const checkIn = async page => {
  const tap = async sel => { const el = page.locator(sel).first(); if (await el.count()) { await el.click(); await page.waitForTimeout(120); } };
  await tap('[data-cga-ill="none"]');
  await tap('[data-rpe-checkin="workday"][data-value="4"]');
  await tap('[data-rpe-checkin="energy"][data-value="8"]');
  await tap('[data-rpe-checkin="soreness"][data-value="3"]');
  await tap('[data-cga-sleep]:nth-of-type(3)');
  const job = page.locator("[data-cga-job]").first(); if (await job.count()) { await job.click().catch(() => {}); await page.waitForTimeout(120); }
  await tap("[data-rpe-deploy]:not([disabled])");
  await page.waitForTimeout(900);
};
await trainScreen("04-exercise-tracking.png", "#workouts", async page => {
  await openDay(page);
  await checkIn(page);
  await page.locator(".workout-start").first().click().catch(() => {});
  await page.waitForTimeout(900);
  await page.locator(".complete-set").first().evaluate(el => el.scrollIntoView({ block: "center" })).catch(() => {});
});
// 6 Progress
await trainScreen("06-progress.png", "#progress");
// 7 Seven-day trial (new customer, eligible)
const fresh = await register({ email: "new@screens.test", password: "demo-pass-2", name: "Sam" });
await appScreen("07-free-week.png", fresh.token);
// also the Profile (membership controls) for the review notes
await appScreen("08-profile.png", reg.token, async page => { await page.evaluate(() => profile()); await page.waitForTimeout(600); });
await browser.close();
console.log("Screenshots written to " + out);
process.exit(0);

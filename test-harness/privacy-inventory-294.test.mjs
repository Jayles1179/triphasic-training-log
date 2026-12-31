// Issue #294 Batch C — redacted data inventory and privacy-to-code parity.
// Static checks only; no production data, credentials or legal advice.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const ROOT = new URL("../", import.meta.url).pathname;
const read = path => readFileSync(join(ROOT, path), "utf8");
const inventory = read("docs/privacy/DATA_INVENTORY_294.md");
const membership = read("production-source/worker/membership.mjs");
const worker = read("production-source/worker/index.mjs");
const trackerHub = read("production-source/worker/tracker-hub.mjs");
const strava = read("production-source/worker/strava.mjs");
const appPages = read("production-source/worker/app-pages.mjs");

test("inventory is redacted, cites code, and lists retention constants that match code", () => {
  assert.ok(existsSync(join(ROOT, "docs/privacy/DATA_INVENTORY_294.md")));
  assert.doesNotMatch(inventory, /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/, "no email addresses in redacted evidence");
  assert.doesNotMatch(inventory, /Bearer\s+[A-Za-z0-9._-]{10,}/, "no credentials or tokens");
  assert.doesNotMatch(inventory, /\b\d{3}[-.\s]\d{3}[-.\s]\d{4}\b/, "no phone-like values");
  assert.match(inventory, /No member records, credentials, tokens/);
  assert.match(inventory, /Status: engineering evidence only, redacted/);

  assert.match(appPages, /ATTRIBUTION_RETENTION_DAYS = 30/);
  assert.match(inventory, /Attribution tokens: unbound tokens expire after 30 days/);
  assert.match(appPages, /FEEDBACK_RETENTION_MS = 90\*86400000/);
  assert.match(inventory, /Optional written feedback: 90 days maximum/);
  assert.match(read("production-source/src/integrations/trackerCore.ts"), /STRAVA_CACHE_MS = 6 \* 86400000/);
  assert.match(inventory, /technical cap 6 days.*no more than 7 days/);
  assert.match(strava, /STRAVA_REVOKE_RETENTION_MS = 30 \* 24 \* 60 \* 60 \* 1000/);
  assert.match(inventory, /expires 30 days after creation/);
  assert.match(worker, /DELETE FROM signin_attempts WHERE window_start < \?.*now - 24 \* 60 \* 60 \* 1000/);
  assert.match(inventory, /rows older than 24 hours deleted/);
});

test("deletion mapping covers every member-data table in code and inventory", () => {
  const tables = ["training_logs", "achievements", "trainer_checkins", "feedback", "feedback_prompt_state",
    "feedback_comments", "daily_readiness_results", "daily_readiness_checkins", "readiness_biometrics",
    "readiness_profiles", "onboarding_assessments", "member_profiles", "app_handoffs", "attribution_tokens",
    "risk_acknowledgments", "legal_acceptances", "support_requests", "entitlements", "member_id_aliases",
    "app_logins", "accounts", "apple_subscriptions"];
  for (const table of tables) {
    assert.ok(membership.includes(`"${table}"`), `membership deletion handles ${table}`);
    assert.ok(inventory.includes(table), `inventory lists ${table}`);
  }
  for (const table of ["external_workouts", "tracker_connections", "connected_sources", "imported_workouts", "tracker_webhook_events", "strava_revocations"]) {
    assert.ok(trackerHub.includes(table) || strava.includes(table), `tracker deletion/handoff handles ${table}`);
    assert.ok(inventory.includes(table), `inventory lists ${table}`);
  }
  assert.match(membership, /DELETE FROM risk_acknowledgments WHERE user_id = \?/);
  assert.match(membership, /DELETE FROM legal_acceptances WHERE user_id = \?/);
  assert.match(membership, /typeof env\.DB\.batch === "function"/);
  assert.match(membership, /deletion_started_at/);
  assert.match(membership, /UPDATE apple_subscriptions SET user_id = NULL WHERE user_id = \?/);
  assert.match(membership, /DELETE FROM support_requests WHERE user_id = \? OR lower\(trim\(contact\)\) = \?/);
  assert.match(inventory, /account deletion removes those rows/);
  assert.match(inventory, /apple_transactions.*apple_notifications.*remain with no user id/s);
  // The minimal Strava revoke-retry row must not carry user, athlete or fitness columns.
  const revokeTable = strava.match(/const STRAVA_REVOCATIONS_TABLE = `([\s\S]*?)`;/)?.[1] ?? "";
  assert.ok(revokeTable.includes("token_enc"));
  assert.doesNotMatch(revokeTable, /user_id|athlete|workout|fitness|heart/i);
  assert.match(inventory, /no user id, athlete id or fitness data/);
});

test("third-party hosts in shipped worker/web code are inventoried with a provider mapping", () => {
  const hosts = new Set();
  const collect = dir => {
    for (const name of readdirSync(join(ROOT, dir))) {
      if (!/\.(mjs|js|ts)$/.test(name) || name.startsWith("dist")) continue;
      const source = read(join(dir, name));
      for (const match of source.matchAll(/https:\/\/([a-zA-Z0-9.-]+)/g)) hosts.add(match[1]);
    }
  };
  collect("production-source/worker");
  collect("production-source/web");
  collect("production-source/src/integrations");
  const allowed = {
    "cgaathletics.fit": "first-party", "app.cgaathletics.fit": "first-party",
    "www.strava.com": "Strava", "www.youtube-nocookie.com": "YouTube", "www.youtube.com": "YouTube",
    "www.apple.com": "Apple", "reportaproblem.apple.com": "Apple",
    "api.storekit.itunes.apple.com": "Apple", "api.storekit-sandbox.itunes.apple.com": "Apple",
    "eparmedx.com": "PAR-Q+ external link", "api.stripe.com": "Stripe"
  };
  for (const host of hosts) {
    assert.ok(Object.hasOwn(allowed, host), `external host ${host} must be added to the inventory mapping`);
  }
  for (const keyword of ["Cloudflare", "Apple", "Strava", "YouTube (nocookie embed)", "Email (manual support replies)", "Analytics/ad SDKs"]) {
    assert.ok(inventory.includes(keyword), `inventory names provider ${keyword}`);
  }
  assert.ok([...hosts].includes("www.youtube-nocookie.com"));
  assert.ok([...hosts].includes("www.strava.com"));
  assert.match(inventory, /youtube-nocookie\.com/);
  assert.match(inventory, /eparmedx\.com/);
  assert.match(read("production-source/web/screening.js"), /eparmedx\.com/);
});

test("public disclosures remain unactivated and inventory records the open gaps", () => {
  assert.match(appPages, /PRIVACY_UPDATED = "December 24, 2026"/);
  assert.match(appPages, /Global Privacy Control or Do Not Track/);
  assert.match(appPages, /European Economic Area, the United Kingdom or Switzerland/);
  assert.match(appPages, /no more than 7 days/);
  assert.match(appPages, /Cloudflare \(Workers and D1 database\)/);
  assert.match(appPages, /Apple handles all payments/);
  assert.match(appPages, /Exercise demonstration videos are provided by their creators through YouTube/);
  // The public text was not rewritten; the gaps are pending counsel/owner.
  assert.match(inventory, /The public `\/privacy` and `\/terms` pages were \*\*not\*\* edited/);
  for (const gap of ["Strava lifecycle", "First-party vs third-party videos", "Third-party recipients",
    "Export scope", "Agreement mechanics", "Privacy notice / optional consents", "Children/age", "Backups and retention",
    "Apple labels", "Legal applicability matrix", "Incident response", "Session duration",
    "Coach-issued/PIN account deletion", "Unlinked support messages"]) {
    assert.ok(inventory.includes(gap), `gap recorded: ${gap}`);
  }
  assert.match(inventory, /400 days/);
  assert.match(inventory, /SESSION_MAX_AGE = 34560000/);
  assert.match(worker, /const SESSION_MAX_AGE = 34560000/);
  assert.match(inventory, /case-insensitive, trimmed/);
  assert.match(inventory, /PENDING counsel/);
  assert.match(inventory, /PENDING owner/);
  // No legal wording was activated by the framework.
  const legal = read("production-source/worker/legal-acceptance.mjs");
  assert.match(legal, /LEGAL_ACCEPTANCE_DEFAULT_CONFIG = Object\.freeze\(\{active: false, documents: \[\]\}\)/);
  assert.doesNotMatch(legal, /Terms of Use and acknowledge/);
  assert.match(read("production-source/worker/risk-ack.mjs"), /active: false/);
  // Public privacy/terms bodies are not copied into either inactive framework module.
  assert.ok(!legal.includes("Last updated December 24, 2026"));
  assert.ok(!read("production-source/worker/risk-ack.mjs").includes("Exercise and physical activity involve risks"));
});

test("Apple privacy manifest, listing and permissions reconcile with the inventory", () => {
  const manifest = read("ios-app/ios/App/App/PrivacyInfo.xcprivacy");
  const listing = read("ios-app/store/listing.md");
  const plist = read("ios-app/ios/App/App/Info.plist");
  const types = [...manifest.matchAll(/<key>NSPrivacyCollectedDataType<\/key>\s*<string>([^<]+)<\/string>/g)].map(m => m[1]);
  assert.deepEqual([...new Set(types)].sort(), [
    "NSPrivacyCollectedDataTypeCustomerSupport", "NSPrivacyCollectedDataTypeEmailAddress",
    "NSPrivacyCollectedDataTypeFitness", "NSPrivacyCollectedDataTypeHealth",
    "NSPrivacyCollectedDataTypeName", "NSPrivacyCollectedDataTypeOtherUserContent",
    "NSPrivacyCollectedDataTypePurchaseHistory", "NSPrivacyCollectedDataTypeUserID"
  ]);
  assert.match(manifest, /<key>NSPrivacyTracking<\/key>\s*<false\/>/);
  assert.match(manifest, /NSPrivacyAccessedAPICategoryUserDefaults/);
  assert.match(manifest, /CA92\.1/);
  const listingTypes = ["Name", "Email Address", "Fitness", "Health", "Purchase History", "User ID", "Customer Support", "Other User Content"];
  for (const type of listingTypes) assert.ok(listing.includes(type), `listing App Privacy table lists ${type}`);
  assert.match(listing, /Tracking: \*\*No\*\*/);
  assert.match(listing, /18\+/);
  assert.match(plist, /NSHealthShareUsageDescription/);
  assert.match(plist, /NSHealthUpdateUsageDescription/);
  const pkg = JSON.parse(read("ios-app/package.json"));
  const deps = Object.keys({ ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) });
  assert.equal(deps.some(name => /analytics|firebase|sentry|amplitude|mixpanel|facebook|ads|tracking/i.test(name)), false);
  assert.ok(deps.includes("@capgo/capacitor-health"));
  assert.match(inventory, /Name, Email Address, Fitness, Health, Purchase History, User ID, Customer Support, Other User Content/);
  assert.match(inventory, /NSHealthShareUsageDescription/);
  assert.match(inventory, /PENDING owner verification in App Store Connect/);
  assert.match(inventory, /Usage Data \/ Product Interaction/);
});

test("export copy does not claim a complete data export and the gap is recorded", () => {
  const app = read("production-source/web/app.js");
  assert.match(app, /Export journal CSV/);
  assert.match(app, /function exportCSV\(\)/);
  assert.doesNotMatch(app, /export (all|complete|full) (your )?(data|account)/i);
  assert.match(inventory, /self-service "Export journal/);
  assert.match(inventory, /downloads the member's journal/);
  assert.match(inventory, /not a complete data export/);
  assert.match(inventory, /support fulfills complete copies/);
});

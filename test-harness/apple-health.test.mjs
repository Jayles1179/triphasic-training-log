// Apple Health export (mandate priority 5): opt-in, write-only, no duplicates.
// Runs the real app.js helpers with a stub of the native plugin, and checks
// the native HealthKit code, entitlement and usage strings.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
const root = new URL("../", import.meta.url);
const read = path => readFileSync(new URL(path, root), "utf8");
const app = read("production-source/web/app.js");
const start = app.indexOf("const cgaHealthPrefKey"), end = app.indexOf("// iOS app hook: inside the CGA Athletics app");
function load(plugin) {
  const store = new Map(), notes = [];
  const ctx = vm.createContext({
    window: { Capacitor: plugin ? { Plugins: { CGANative: plugin } } : undefined },
    localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
    journalAccount: "member-7", programMeta: { program: "cobalt" },
    durationMinutes: r => r.duration ?? (r.workoutElapsedMs != null ? r.workoutElapsedMs / 60000 : ""),
    notify: text => notes.push(text)
  });
  vm.runInContext(app.slice(start, end) + ";this.api={cgaNativeHealth,cgaHealthOn,cgaHealthSetPref,cgaHealthWorkout,cgaNativeHealthHTML,cgaNativeHealthSave};", ctx);
  return { api: ctx.api, store, notes };
}
const record = { finished: "2026-12-19T15:00:00.000Z", workoutElapsedMs: 45 * 60000 };
test("in a browser (no native plugin) nothing renders and nothing is saved", async () => {
  const { api } = load(null);
  assert.equal(api.cgaNativeHealth(), null);
  assert.equal(api.cgaNativeHealthHTML({}, {}), "");
});
test("off by default; the box shows only for unfinished, non-optional workouts", () => {
  const { api } = load({ healthSaveWorkout() {}, healthAuthorize() {} });
  assert.equal(api.cgaHealthOn(), false);
  assert.match(api.cgaNativeHealthHTML({}, {}), /id="cga-native-health" type="checkbox" >/);
  assert.equal(api.cgaNativeHealthHTML({ finished: "x" }, {}), "");
  assert.equal(api.cgaNativeHealthHTML({}, { optional: true }), "");
  api.cgaHealthSetPref(true);
  assert.match(api.cgaNativeHealthHTML({}, {}), /checked/);
});
test("workout payload: stable sync id, exact start/end, activity type, no training details", () => {
  const { api } = load({ healthSaveWorkout() {}, healthAuthorize() {} });
  const w = api.cgaHealthWorkout(record, "3-1", { name: "Day 2 · Hinge" });
  assert.deepEqual(JSON.parse(JSON.stringify(w)), { syncId: "cga:member-7:cobalt:3-1", start: "2026-12-19T14:15:00.000Z", end: "2026-12-19T15:00:00.000Z", activity: "strength", title: "Day 2 · Hinge" });
  assert.equal(api.cgaHealthWorkout(record, "3-1", { furnaceCircuit: {} }).activity, "hiit");
  assert.equal(api.cgaHealthWorkout({ finished: record.finished }, "3-1", {}), null, "no duration, no save");
  assert.equal(api.cgaHealthWorkout(record, "3-1", {}).syncId, api.cgaHealthWorkout({ ...record, workoutElapsedMs: 50 * 60000 }, "3-1", {}).syncId, "re-finishing keeps the same id, so Health replaces instead of duplicating");
});
test("saves only when opted in; repeat saves reuse one sync id", async () => {
  const calls = [];
  const { api, notes } = load({ healthAuthorize: async () => ({}), healthSaveWorkout: async w => { calls.push(w.syncId); return { saved: true }; } });
  await api.cgaNativeHealthSave(record, "3-1", {});
  assert.equal(calls.length, 0, "not opted in: nothing written");
  api.cgaHealthSetPref(true);
  await api.cgaNativeHealthSave(record, "3-1", {});
  await api.cgaNativeHealthSave(record, "3-1", {});
  assert.deepEqual(calls, ["cga:member-7:cobalt:3-1", "cga:member-7:cobalt:3-1"]);
  assert.match(notes.at(-1), /Apple Health/);
});
test("a refused save never throws into the workout flow", async () => {
  const { api, notes } = load({ healthAuthorize: async () => ({}), healthSaveWorkout: async () => { throw new Error("denied"); } });
  api.cgaHealthSetPref(true);
  await api.cgaNativeHealthSave(record, "3-1", {});
  assert.match(notes.at(-1), /didn't accept it/);
});
test("finish and the opt-in control are wired; the Shortcut box yields to native", () => {
  assert.match(app, /cgaNativeHealthSave\(record, keyFor\(state\.week,state\.day\), getSession\(state\.week,state\.day,record\)\)/);
  assert.match(app, /input\.id==="cga-native-health"/);
  assert.match(app, /plugin\.healthAuthorize\(\)/);
  assert.match(app, /\$\{!cgaNativeHealth\(\) && !saved\.finished/);
});
test("native side: write-only HealthKit with sync-identifier dedupe, entitlement and usage strings", () => {
  const swift = read("ios-app/ios/App/App/CapacitorView.swift");
  assert.match(swift, /requestAuthorization\(toShare: \[workouts\], read: \[\]\)/);
  assert.match(swift, /HKMetadataKeySyncIdentifier: syncId/);
  assert.match(swift, /HKMetadataKeySyncVersion/);
  assert.match(swift, /CAPPluginMethod\(name: "healthSaveWorkout"/);
  assert.match(swift, /syncId\.hasPrefix\("cga:"\)/);
  assert.match(read("ios-app/ios/App/App/App.entitlements"), /com\.apple\.developer\.healthkit<\/key>\s*<true\/>/);
  const plist = read("ios-app/ios/App/App/Info.plist");
  assert.match(plist, /NSHealthUpdateUsageDescription/);
  assert.match(plist, /NSHealthShareUsageDescription/);
  assert.equal((read("ios-app/ios/App/App.xcodeproj/project.pbxproj").match(/CODE_SIGN_ENTITLEMENTS = App\/App\.entitlements;/g) ?? []).length, 2);
});

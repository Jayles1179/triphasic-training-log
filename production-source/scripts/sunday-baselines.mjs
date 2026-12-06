// Sunday baselines over journal exports (Phase 1, Card 2).
//
// Usage: node scripts/sunday-baselines.mjs <dir> [--now <ISO date>]
//
// <dir> holds one JSON file per journal, named <userId>.json, each the
// training_logs document for that account (a member's extra programs
// ride in files named <userId>--<program>.json). Three of the four
// baselines are journal-only and come straight from web/baselines.js;
// rep prediction additionally resolves each set's prescribed target
// through the real program module for the journal's program stamp
// (loaded in a vm, the way the harness loads them), because targets
// live in the program tables, not in the journal. Retention uses a
// first-activity proxy for an account's start when only journals are
// available (the members station computes the same baseline from the
// accounts table itself). Output is the markdown block the Sunday
// review and the master record carry.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

const MODULES = {
  triphasic: "program.js", megan: "program-megan.js", rpe: "program-rpe.js",
  athlete: "program-athlete.js", furnace: "program-furnace.js", conjugate: "program-conjugate.js"
};
const dir = process.argv[2];
if (!dir) { console.error("usage: sunday-baselines.mjs <journal-dir> [--now <ISO>]"); process.exit(2); }
const nowIndex = process.argv.indexOf("--now");
const now = nowIndex > 0 ? new Date(process.argv[nowIndex + 1]).toISOString() : new Date().toISOString();

const webDir = new URL("../web/", import.meta.url).pathname;
const baseContext = vm.createContext({ console });
vm.runInContext(readFileSync(webDir + "baselines.js", "utf8") +
  "\n;globalThis.__api = { cgaBaselines };", baseContext);
const { cgaBaselines } = baseContext.__api;
const swapsSource = readFileSync(webDir + "swaps.js", "utf8");

const journals = [];
for (const file of readdirSync(dir).filter(name => name.endsWith(".json")).sort()) {
  const doc = JSON.parse(readFileSync(join(dir, file), "utf8"));
  const stem = file.slice(0, -5);
  const [userId, suffix] = stem.split("--");
  journals.push({ userId, program: suffix ?? doc.program ?? "triphasic", doc });
}

// One vm per journal, loaded with the journal's own sessions as state,
// resolving prescribed targets for every session the journal holds.
// Returns the target Map itself, as web/baselines.js expects.
function resolverFor(journal) {
  const file = MODULES[journal.program];
  if (!file) return null;
  const store = new Map();
  const context = vm.createContext({
    console,
    localStorage: {
      getItem: key => store.has(key) ? store.get(key) : null,
      setItem: (key, value) => store.set(key, String(value)),
      removeItem: key => store.delete(key)
    },
    state: { sessions: journal.doc.sessions ?? {} }
  });
  vm.runInContext(readFileSync(webDir + file, "utf8") + "\n" + swapsSource +
    "\n;globalThis.__api = { journalExercises, swapChoices };", context);
  const targets = new Map();
  for (const [key, record] of Object.entries(journal.doc.sessions ?? {})) {
    const [week, day] = key.split("-").map(Number);
    if (!Number.isInteger(week) || !Number.isInteger(day)) continue;
    try {
      for (const exercise of context.__api.journalExercises(week, day, record)) {
        const options = [exercise, ...context.__api.swapChoices(exercise)];
        for (const option of options) {
          if (Number.isFinite(option.target)) targets.set(`${key}|${option.logKey ?? option.id}`, option.target);
        }
      }
    } catch { /* a record the module cannot resolve contributes no targets */ }
  }
  return targets;
}

// Retention proxy: an account's start is its earliest finished stamp.
const firstActivity = new Map();
for (const journal of journals) {
  const stamps = [];
  for (const record of Object.values(journal.doc.sessions ?? {})) if (record?.finished) stamps.push(record.finished);
  for (const entry of Object.values(journal.doc.conditioning ?? {})) if (entry?.finished) stamps.push(entry.finished);
  stamps.sort();
  if (stamps.length && (!firstActivity.has(journal.userId) || stamps[0] < firstActivity.get(journal.userId))) {
    firstActivity.set(journal.userId, stamps[0]);
  }
}
const accounts = [...firstActivity.entries()].map(([userId, createdAt]) => ({ userId, createdAt }));

const result = cgaBaselines(journals, { accounts, now, resolveTargets: resolverFor });
const fmtPct = value => value === null ? "not measured" : `${value.toFixed(1)}%`;
console.log(`## Sunday baselines — computed ${now.slice(0, 10)} from ${journals.length} journal document(s)`);
console.log("");
console.log(`- **RPE gap:** ${result.rpeGap.value === null ? "not measured (no banded RPE sets)" : `${result.rpeGap.value.toFixed(2)} average under the cap`} across ${result.rpeGap.sets} done sets in RPE journals (method: stamped band cap HIGH 8 / MID 7 / LOW 6, deload −1, minus logged RPE; bar ≤ 1.0).`);
console.log(`- **Rep prediction:** ${result.repPrediction.unmeasured ? "not measured" : `${fmtPct(result.repPrediction.pct)} of ${result.repPrediction.sets} done sets landed within 2 reps of the prescribed target`} (method: targets resolved through the program modules, swaps included).`);
console.log(`- **Session completion:** ${result.sessionCompletion.finished} of ${result.sessionCompletion.started} started sessions finished (${fmtPct(result.sessionCompletion.pct)}).`);
console.log(`- **Retention to date:** ${result.retention.eligible ? `${result.retention.retained} of ${result.retention.eligible} accounts 7+ days old were active in the last 7 days (${fmtPct(result.retention.pct)})` : `no account is 7+ days old in this data (${result.retention.accounts} accounts, ${result.retention.activeAccounts} with a finished session)`} (method: first-activity proxy for account start when computed from journals).`);

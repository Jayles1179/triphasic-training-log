// Real program-session loader for the #272 D5 Coach RPE-limit parity tests.
// It loads the served program module plus the shared layers in the same order
// as index.html, including cycles.js, readiness.js, unload.js and screening.js.
import {readFileSync} from "node:fs";
import vm from "node:vm";

const sourceRoot = new URL("../production-source/", import.meta.url);
const web = new URL("../production-source/web/", import.meta.url);
const read = name => readFileSync(new URL(name, web), "utf8");
const stripModules = source => source.replace(/^import .*;\s*$/gm, "").replace(/^export /gm, "");
const readinessV2Source = "const cgaReadinessV2 = (()=>{\n" +
  ["config.mjs", "scoring.mjs"].map(name => stripModules(readFileSync(new URL("readiness/" + name, sourceRoot), "utf8"))).join("\n") +
  "\nreturn {CONFIG, scoreReadiness};\n})();";
export const programFiles = {
  triphasic: "program.js",
  megan: "program-megan.js",
  rpe: "program-rpe.js",
  athlete: "program-athlete.js",
  furnace: "program-furnace.js",
  conjugate: "program-conjugate.js",
  functional: "program-functional.js",
  essentials: "program-essentials.js",
  alloy: "program-alloy.js",
  tut: "program-tut.js",
  ignition: "program-ignition.js",
  cobalt: "program-cobalt.js",
  vise: "program-vise.js"
};
const shared = [
  "engine.js", "conditioning.js", "swaps.js", "progression.js", "cycles.js",
  "readiness.js", "unload.js", "screening.js"
];

const stateTable = {
  fixed: {
    realMeta: null,
    context: null
  },
  cleared: {
    realMeta: null,
    context: {status: "cleared", over45: false, coachCleared: false}
  },
  cleared45: {
    realMeta: {status: "cleared", over45: true, coachCleared: false},
    context: {status: "cleared", over45: true, coachCleared: false}
  },
  coachCleared45: {
    realMeta: null,
    context: {status: "cleared", over45: true, coachCleared: true}
  },
  unscreened: {
    realMeta: {status: "unscreened", over45: false, coachCleared: false},
    context: {status: "unscreened", over45: false, coachCleared: false}
  },
  pending: {
    realMeta: {status: "unscreened", over45: false, coachCleared: false},
    context: {status: "pending_clearance", over45: false, coachCleared: false}
  }
};
export const screeningStates = Object.keys(stateTable);
export function screeningForState(state = "fixed") {
  const entry = stateTable[state];
  if (!entry) throw new Error(`Unknown screening state: ${state}`);
  return entry;
}
export function screeningGroups() {
  return [
    {name: "none", realMeta: null, states: ["fixed", "cleared", "coachCleared45"]},
    {name: "over45", realMeta: stateTable.cleared45.realMeta, states: ["cleared45"]},
    {name: "unscreened", realMeta: stateTable.unscreened.realMeta, states: ["unscreened", "pending"]}
  ];
}

const contextCache = new Map();
export function realContext(program, {screening = null, settings = null} = {}) {
  const file = programFiles[program];
  if (!file) throw new Error(`Unknown program: ${program}`);
  const key = JSON.stringify([program, screening, settings]);
  if (contextCache.has(key)) return contextCache.get(key);
  const storage = new Map();
  for (const [name, value] of Object.entries(settings ?? {})) storage.set(name, String(value));
  const context = vm.createContext({
    console, structuredClone, Date, Math, JSON, Intl, URLSearchParams,
    localStorage: {
      getItem: name => storage.get(name) ?? null,
      setItem: (name, value) => storage.set(name, String(value)),
      removeItem: name => storage.delete(name)
    },
    document: {
      readyState: "loading",
      addEventListener() {},
      querySelector(selector) {
        if (selector === 'meta[name="screening"]' && screening) return {content: JSON.stringify(screening)};
        return null;
      }
    }
  });
  context.window = context;
  context.globalThis = context;
  const readinessAt = shared.indexOf("readiness.js");
  const source = [read(file), ...shared.slice(0, readinessAt).map(read), readinessV2Source,
    ...shared.slice(readinessAt).map(read)].join("\n;\n");
  vm.runInContext(source + ";globalThis.api={getSession, activeExercises, days, weeks};", context, {filename: file});
  const api = context.api;
  contextCache.set(key, context);
  return context;
}

export const isTestExercise = exercise => exercise?.benchmark === true || exercise?.test === true ||
  String(exercise?.id ?? "").includes("benchmark") || String(exercise?.id ?? "").startsWith("conj-test-");
export const bandBaseLimit = {high: 8, mid: 7, low: 6};
// Effective working-set limit from the active session exercises: the highest
// cap among resistance lifts (weighted non-test exercises) only, so warm-up,
// core, mobility and conditioning caps never raise a lift's limit. Sessions
// with no weighted lift (bodyweight-only screening or conditioning) fall back
// to the non-test pool. No cap uses the band limit (LOW = 6).
export function sessionLimit(session, band = "high") {
  const nonTest = (session?.exercises ?? []).filter(exercise => !isTestExercise(exercise));
  const lifts = nonTest.filter(exercise => exercise?.weighted === true);
  const pool = lifts.length ? lifts : nonTest;
  const caps = pool.map(exercise => Number(exercise?.cap))
    .filter(cap => Number.isInteger(cap) && cap >= 1 && cap <= 10);
  if (caps.length) return Math.max(...caps);
  return bandBaseLimit[String(band ?? "").toLowerCase()] ?? 8;
}

export function realRecord({band = "high", preFlight = null, readinessScore = null, extra = {}} = {}) {
  const record = {sets: {}, band, cycleVersion: 1, ...extra};
  if (preFlight !== null && preFlight !== undefined) {
    record.preFlight = typeof preFlight === "number"
      ? {readiness_score: preFlight, skipped: false}
      : preFlight;
  }
  if (readinessScore) record.readinessScore = readinessScore;
  return record;
}

// Planned rotations and unload swaps the app stamps onto a record. Passing
// swaps:true to the real* helpers below gives activeExercises the same list.
export function plannedSwapsFor(context, week, day, options = {}) {
  const session = context.api.getSession(week, day, realRecord(options));
  const swaps = {};
  for (const exercise of session.exercises) {
    if (exercise.plannedSwap) swaps[exercise.id] = exercise.plannedSwap;
  }
  return swaps;
}

export function realActiveExercises(program, week, day, options = {}) {
  const screeningState = options.screening ?? "fixed";
  const screen = screeningForState(screeningState);
  const context = realContext(program, {screening: screen.realMeta, settings: options.settings ?? null});
  const record = realRecord(options);
  const session = context.api.getSession(week, day, record);
  const swaps = options.swaps === true ? plannedSwapsFor(context, week, day, options)
    : (options.swaps && typeof options.swaps === "object" ? options.swaps : {});
  const active = context.api.activeExercises(session, {...record, finished: "2026-12-01T00:00:00.000Z", swaps});
  return {context, record, session, swaps, active};
}

export function realRpeLimit(program, week, day, options = {}) {
  const {record, active} = realActiveExercises(program, week, day, options);
  return sessionLimit({exercises: active}, record.band);
}

export function realSession(program, week, day, options = {}) {
  const screeningState = options.screening ?? "fixed";
  const screen = screeningForState(screeningState);
  const context = realContext(program, {screening: screen.realMeta, settings: options.settings ?? null});
  return context.api.getSession(week, day, realRecord(options));
}

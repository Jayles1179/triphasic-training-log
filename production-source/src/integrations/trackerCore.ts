// Canonical tracker schema, de-duplication and source priority (2026-12-21).
// Pure functions shared by the Worker (scripts/build.mjs strips the types and
// inlines this file) and the tests, which import it directly. Use erasable
// TypeScript only (no enums, no parameter properties).

export type TrackerSource = "apple_health" | "health_connect" | "strava" | "file_import" | "manual";
export type Sport = "ride" | "run" | "walk" | "row" | "elliptical" | "swim" | "strength" | "hiit" | "yoga" | "other";

/** What any source hands in. Everything here is untrusted until normalizeWorkout. */
export interface WorkoutInput {
  externalId: string;
  sport: string;
  /** ISO instant, or null/absent when only the day is known. */
  startedAt?: string | null;
  /** The athlete's local calendar day, YYYY-MM-DD. */
  date?: string;
  durationS: number;
  distanceM?: number | null;
  calories?: number | null;
  avgHr?: number | null;
  maxHr?: number | null;
  originApp?: string | null;
}
/** One stored row of external_workouts. user_id is the athlete id. */
export interface CanonicalWorkout {
  user_id: string;
  source: TrackerSource;
  external_id: string;
  dedupe_key: string;
  origin_app: string | null;
  sport: Sport;
  workout_date: string;
  started_at: string | null;
  duration_s: number;
  distance_m: number | null;
  calories: number | null;
  avg_hr: number | null;
  max_hr: number | null;
  is_ai_restricted: 0 | 1;
  retention_expires_at: string | null;
}
export interface ResolvedWorkout { workout: CanonicalWorkout; sources: TrackerSource[]; }

export const TRACKER_SOURCES: TrackerSource[] = ["apple_health", "health_connect", "strava", "file_import", "manual"];
// What the athlete entered wins, then the phone's health hub, then Strava.
export const DEFAULT_PRIORITY: TrackerSource[] = ["manual", "file_import", "apple_health", "health_connect", "strava"];
// Strava's API Policy caps its cache at 7 days. Rows expire after 6 so the
// hourly purge has physically deleted them well inside the limit.
export const STRAVA_CACHE_MS = 6 * 86400000;
const START_BUCKET_S = 300;

const SPORT_RULES: [RegExp, Sport][] = [
  [/hiit|highintensity|crossfit|bootcamp|hybridracing|mixedcardio/, "hiit"],
  [/yoga|pilates|flexib|stretch|barre|taichi|mindandbody/, "yoga"],
  [/swim/, "swim"],
  [/elliptical/, "elliptical"],
  [/walk|hik|snowshoe/, "walk"],
  [/strength|weight|lift|press|curl(?!ing)|squat|lunge|crunch|plank|calisthenics|raise|coretraining/, "strength"],
  [/^(virtual|indoor)?row/, "row"],
  [/cycl|bik|(?<!st)ride/, "ride"],
  [/run|jog|treadmill/, "run"]
];
export function normalizeSport(raw: unknown): Sport {
  const word = String(raw ?? "").toLowerCase().replace(/[^a-z]/g, "");
  return SPORT_RULES.find(([rule]) => rule.test(word))?.[1] ?? "other";
}

/** 5-minute steps up to 50 minutes, then steps of 10%. Continuous at the join. */
export function durationBucket(seconds: number): number {
  return seconds < 3000 ? Math.floor(seconds / 300) : 10 + Math.floor(Math.log(seconds / 3000) / Math.log(1.1));
}
export function dedupeKey(w: {athleteId: string; sport: Sport; startedAt: string | null; date: string; durationS: number}): string {
  const start = w.startedAt ? "t" + Math.floor(Date.parse(w.startedAt) / 1000 / START_BUCKET_S) : "d" + w.date;
  return ["v1", w.athleteId, w.sport, start, durationBucket(w.durationS)].join("|");
}

const fileOf = (id: string) => id.slice(0, id.lastIndexOf("-"));
/** Two records one stream reported separately are two sessions, however alike. */
function sameStream(a: CanonicalWorkout, b: CanonicalWorkout): boolean {
  if (a.source !== b.source) return false;
  if (a.source === "manual" || a.source === "strava") return true;
  if (a.source === "file_import") return fileOf(a.external_id) === fileOf(b.external_id);
  return a.origin_app === b.origin_app;
}
const startGap = (a: CanonicalWorkout, b: CanonicalWorkout) =>
  a.started_at && b.started_at ? Math.abs(Date.parse(a.started_at) - Date.parse(b.started_at)) / 1000 : null;
/**
 * The same session seen by two streams. Equal dedupe keys always match; the
 * tolerance also catches pairs a bucket edge splits (10:04 and 10:06), which
 * a plain key comparison would count twice.
 */
export function sameSession(a: CanonicalWorkout, b: CanonicalWorkout): boolean {
  if (a.user_id !== b.user_id || sameStream(a, b)) return false;
  if (a.sport !== b.sport && a.sport !== "other" && b.sport !== "other") return false;
  const gap = startGap(a, b), longer = Math.abs(a.duration_s - b.duration_s);
  if (gap === null) return a.workout_date === b.workout_date && longer <= 120;
  return gap <= START_BUCKET_S && longer <= Math.max(300, 0.1 * Math.min(a.duration_s, b.duration_s));
}

export function normalizePriority(list: unknown): TrackerSource[] {
  const known = (Array.isArray(list) ? list : []).filter((s, i, all) => TRACKER_SOURCES.includes(s) && all.indexOf(s) === i);
  return [...known, ...DEFAULT_PRIORITY.filter(s => !known.includes(s))];
}
/**
 * One entry per real session. The highest-priority source supplies every
 * number; fields are never blended across sources.
 */
export function resolveWorkouts(rows: CanonicalWorkout[], priority: TrackerSource[] = DEFAULT_PRIORITY): ResolvedWorkout[] {
  const order = normalizePriority(priority);
  const sorted = [...rows].sort((a, b) => order.indexOf(a.source) - order.indexOf(b.source) ||
    (a.started_at ?? a.workout_date).localeCompare(b.started_at ?? b.workout_date) || a.external_id.localeCompare(b.external_id));
  const groups: CanonicalWorkout[][] = [];
  for (const row of sorted) {
    const distinct = (other: CanonicalWorkout) => sameStream(row, other) || (startGap(row, other) ?? 0) > 2 * START_BUCKET_S;
    const group = groups.find(members => members.some(m => sameSession(m, row)) && !members.some(distinct));
    if (group) group.push(row); else groups.push([row]);
  }
  return groups.map(members => ({workout: members[0], sources: [...new Set(members.map(m => m.source))]}))
    .sort((a, b) => (b.workout.workout_date + (b.workout.started_at ?? "")).localeCompare(a.workout.workout_date + (a.workout.started_at ?? "")));
}

/**
 * The ONLY way tracker workouts may reach a prompt, a readiness input or any
 * model. Restricted rows are dropped before resolving, so nothing about them
 * (not even that they existed) can influence what is returned.
 */
export function workoutsForModel(rows: CanonicalWorkout[], priority: TrackerSource[] = DEFAULT_PRIORITY) {
  return resolveWorkouts(rows.filter(row => row.source !== "strava" && !row.is_ai_restricted), priority)
    .map(({workout: w}) => ({sport: w.sport, date: w.workout_date, durationS: w.duration_s, distanceM: w.distance_m, calories: w.calories, avgHr: w.avg_hr}));
}

type Checked = {ok: true; workout: CanonicalWorkout} | {ok: false; error: string};
const DAY = 86400000;
/** Validate one workout. Restriction and expiry come from the source, never the caller. */
export function normalizeWorkout(input: WorkoutInput, source: TrackerSource, athleteId: string, now = new Date()): Checked {
  const fail = (error: string): Checked => ({ok: false, error});
  if (!TRACKER_SOURCES.includes(source)) return fail("Unknown source.");
  const externalId = String(input?.externalId ?? "");
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(externalId)) return fail("Missing workout id.");
  let startedAt: string | null = null;
  if (input.startedAt) {
    const t = Date.parse(String(input.startedAt));
    if (Number.isNaN(t)) return fail("The start time isn’t valid.");
    startedAt = new Date(t).toISOString();
  }
  const date = String(input.date ?? startedAt?.slice(0, 10) ?? "");
  const day = /^\d{4}-\d{2}-\d{2}$/.test(date) ? Date.parse(date + "T00:00:00Z") : NaN;
  if (Number.isNaN(day) || new Date(day).toISOString().slice(0, 10) !== date) return fail("The date isn’t valid.");
  if (startedAt && Math.abs(Date.parse(startedAt.slice(0, 10) + "T00:00:00Z") - day) > DAY) return fail("The start time doesn’t match the date.");
  if (day > now.getTime() + DAY || (startedAt && Date.parse(startedAt) > now.getTime() + 3600000)) return fail("The date can’t be in the future.");
  if (day < now.getTime() - (source === "file_import" ? 3660 : 367) * DAY) return fail("That workout is too old to import.");
  const durationS = Math.round(Number(input.durationS));
  if (!(durationS >= 60 && durationS <= 86400)) return fail("Workouts must be between 1 minute and 24 hours.");
  const optional = (value: unknown, min: number, max: number) => {
    const n = value === null || value === undefined || value === "" ? NaN : Number(value);
    return n >= min && n <= max ? Math.round(n) : null;
  };
  const sport = normalizeSport(input.sport), strava = source === "strava";
  return {ok: true, workout: {
    user_id: athleteId, source, external_id: externalId,
    dedupe_key: dedupeKey({athleteId, sport, startedAt, date, durationS}),
    origin_app: String(input.originApp ?? "").replace(/[^\w .()-]/g, "").trim().slice(0, 60) || null,
    sport, workout_date: date, started_at: startedAt, duration_s: durationS,
    distance_m: optional(input.distanceM, 1, 1000000), calories: optional(input.calories, 1, 20000),
    avg_hr: optional(input.avgHr, 25, 250), max_hr: optional(input.maxHr, 25, 250),
    is_ai_restricted: strava ? 1 : 0,
    retention_expires_at: strava ? new Date(now.getTime() + STRAVA_CACHE_MS).toISOString() : null
  }};
}

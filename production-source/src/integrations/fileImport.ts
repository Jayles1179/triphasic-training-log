// GPX, TCX and CSV workout files -> canonical workout input. Runs in the
// browser (served as /integrations/fileImport.js): a long ride's track points
// would blow the free Worker's 10 ms CPU budget, and raw GPS never leaves the
// device this way. The Worker validates every result again.
import type { WorkoutInput } from "./trackerCore.ts";

export type FileResult =
  | {ok: true; format: "gpx" | "tcx" | "csv"; workouts: WorkoutInput[]; skipped: string[]}
  | {ok: false; error: string};
type Draft = Omit<WorkoutInput, "externalId">;
const MAX_BYTES = 15 * 1024 * 1024, MAX_WORKOUTS = 500;

const two = (n: number) => String(n).padStart(2, "0");
const localDay = (d: Date) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
const decode = (s: string) => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
  .replace(/&(lt|gt|quot|apos|amp);/g, (_, n) => ({lt: "<", gt: ">", quot: '"', apos: "'", amp: "&"} as any)[n]).trim();
const open = (tag: string) => `<(?:[\\w.-]+:)?${tag}(?=[\\s>])([^>]*)>`;
function blocks(xml: string, tag: string) {
  return [...xml.matchAll(new RegExp(`${open(tag)}([\\s\\S]*?)</(?:[\\w.-]+:)?${tag}\\s*>`, "g"))].map(m => ({attrs: m[1], body: m[2]}));
}
const value = (xml: string, tag: string) => { const b = blocks(xml, tag)[0]; return b ? decode(b.body) : null; };
const number = (raw: string | null) => raw !== null && raw !== "" && Number.isFinite(Number(raw)) ? Number(raw) : null;
const attr = (attrs: string, name: string) => attrs.match(new RegExp(`(?:^|\\s)${name}\\s*=\\s*["']([^"']*)["']`))?.[1] ?? null;
const average = (list: number[]) => list.length ? Math.round(list.reduce((a, b) => a + b, 0) / list.length) : null;
const highest = (list: number[]) => list.length ? list.reduce((a, b) => Math.max(a, b)) : null;
function metres(a: number[], b: number[]) {
  const r = Math.PI / 180, h = Math.sin((b[0] - a[0]) * r / 2) ** 2 +
    Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin((b[1] - a[1]) * r / 2) ** 2;
  return 12742000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function gpx(xml: string, skipped: string[]): Draft[] {
  const originApp = attr(xml.match(new RegExp(open("gpx")))?.[1] ?? "", "creator");
  return blocks(xml, "trk").flatMap(({body}, i) => {
    let start = Infinity, seconds = 0, distanceM = 0;
    const beats: number[] = [];
    for (const segment of blocks(body, "trkseg")) {
      let first = NaN, last = NaN, previous: number[] | null = null;
      for (const point of blocks(segment.body, "trkpt")) {
        const at = [Number(attr(point.attrs, "lat")), Number(attr(point.attrs, "lon"))];
        if (at.every(Number.isFinite)) { if (previous) distanceM += metres(previous, at); previous = at; }
        const t = Date.parse(value(point.body, "time") ?? "");
        if (!Number.isNaN(t)) { if (Number.isNaN(first)) first = t; last = t; }
        const hr = number(value(point.body, "hr"));
        if (hr) beats.push(hr);
      }
      if (!Number.isNaN(first)) { start = Math.min(start, first); seconds += (last - first) / 1000; }
    }
    if (!Number.isFinite(start) || seconds < 60) { skipped.push(`Track ${i + 1}: no usable times (a planned route, or under a minute).`); return []; }
    const type = value(body.split(/<(?:[\w.-]+:)?trkseg/)[0], "type") ?? "";
    // Older Strava exports write the type as a number.
    return [{sport: ({"1": "ride", "9": "run"} as Record<string, string>)[type] ?? type, startedAt: new Date(start).toISOString(), date: localDay(new Date(start)),
      durationS: Math.round(seconds), distanceM: distanceM ? Math.round(distanceM) : null, avgHr: average(beats), maxHr: highest(beats), originApp}];
  });
}

function tcx(xml: string, skipped: string[]): Draft[] {
  return blocks(xml, "Activity").flatMap(({attrs, body}, i) => {
    let seconds = 0, distanceM = 0, calories = 0, weighted = 0, timed = 0;
    const highs: number[] = [], laps = blocks(body, "Lap");
    for (const lap of laps) {
      const summary = lap.body.replace(/<(?:[\w.-]+:)?Track[\s>][\s\S]*<\/(?:[\w.-]+:)?Track\s*>/g, "");
      const time = number(value(summary, "TotalTimeSeconds")) ?? 0;
      seconds += time;
      distanceM += number(value(summary, "DistanceMeters")) ?? 0;
      calories += number(value(summary, "Calories")) ?? 0;
      const bpm = number(value(value(summary, "AverageHeartRateBpm") ?? "", "Value"));
      if (bpm) { weighted += bpm * time; timed += time; }
      const high = number(value(value(summary, "MaximumHeartRateBpm") ?? "", "Value"));
      if (high) highs.push(high);
    }
    const start = Date.parse(attr(laps[0]?.attrs ?? "", "StartTime") ?? value(body, "Id") ?? "");
    if (Number.isNaN(start) || seconds < 60) { skipped.push(`Activity ${i + 1}: no usable start time or duration.`); return []; }
    return [{sport: attr(attrs, "Sport") ?? "", startedAt: new Date(start).toISOString(), date: localDay(new Date(start)), durationS: Math.round(seconds),
      distanceM: distanceM || null, calories: calories || null, avgHr: timed ? Math.round(weighted / timed) : null, maxHr: highest(highs),
      originApp: value(blocks(body, "Creator")[0]?.body ?? "", "Name")}];
  });
}

function table(text: string): string[][] {
  const head = text.slice(0, text.indexOf("\n") < 0 ? undefined : text.indexOf("\n"));
  const split = [",", ";", "\t"].reduce((best, c) => head.split(c).length > head.split(best).length ? c : best, ",");
  const rows: string[][] = [];
  let row: string[] = [], cell = "", quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === split) { row.push(cell.trim()); cell = ""; }
    else if (c === "\n") { row.push(cell.trim()); rows.push(row); row = []; cell = ""; }
    else if (c !== "\r") cell += c;
  }
  if (cell || row.length) { row.push(cell.trim()); rows.push(row); }
  return rows.filter(cells => cells.some(Boolean));
}
/** A day alone stays a day; a clock time is local unless the text or utc says otherwise. */
function when(raw: string, utc: boolean): {startedAt: string | null; date: string} | null {
  const parts = raw.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*(Z|[+-]\d{2}:?\d{2})?)?(?:\s*\([^)]*\))?$/);
  const us = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:,?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AP]M)?)?$/i);
  let d: Date;
  if (parts || us) {
    const [y, mo, day] = parts ? [parts[1], parts[2], parts[3]].map(Number) : [us![3], us![1], us![2]].map(Number);
    const check = new Date(Date.UTC(y, mo - 1, day));
    if (check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== day) return null; // 21/12/2026 and the like: never guess
    const m = (parts ?? us)!;
    if (m[4] === undefined) return {startedAt: null, date: `${y}-${two(mo)}-${two(day)}`};
    let hour = Number(m[4]);
    const half = us?.[7]?.toUpperCase();
    if (half) hour = hour % 12 + (half === "PM" ? 12 : 0);
    const zone = parts?.[7];
    d = zone ? new Date(`${y}-${two(mo)}-${two(day)}T${two(hour)}:${m[5]}:${m[6] ?? "00"}${zone === "Z" ? "Z" : zone.slice(0, 3) + ":" + zone.slice(-2)}`)
      : utc ? new Date(Date.UTC(y, mo - 1, day, hour, Number(m[5]), Number(m[6] ?? 0)))
      : new Date(y, mo - 1, day, hour, Number(m[5]), Number(m[6] ?? 0));
  } else {
    if (!/^[A-Za-z]{3,9} \d{1,2}, \d{4}.*\d:\d{2}/.test(raw)) return null; // "Dec 21, 2026, 6:00:00 AM"
    d = new Date(raw + (utc ? " UTC" : ""));
  }
  return Number.isNaN(d.getTime()) ? null : {startedAt: d.toISOString(), date: localDay(d)};
}
function csv(text: string, skipped: string[]): Draft[] | string {
  const [head = [], ...rows] = table(text);
  const names = head.map(h => h.toLowerCase().replace(/[_\s]+/g, " ").trim());
  const column = (...wanted: RegExp[]) => { for (const w of wanted) { const i = names.findIndex(n => w.test(n)); if (i >= 0) return i; } return -1; };
  const dateAt = column(/^(activity date|workout timestamp|start time|started at|start date|start|date|date time|timestamp)$/);
  const timeAt = column(/^(duration|minutes|length|time|total time|moving time|elapsed time)( ?\(.*\))?$/, /duration|moving time|elapsed time/);
  if (dateAt < 0 || timeAt < 0) return "This CSV needs a Date column and a Minutes (or Duration) column.";
  const sportAt = column(/^(activity type|sport|fitness discipline|workout type|type|activity)$/);
  const farAt = column(/^(distance ?\((mi|miles|km|m|meters|metres)\)|miles|kilometers|kilometres|distance (mi|miles|km|m|meters))$/), anyDistance = column(/^distance$/);
  const kcalAt = column(/^(active )?calories/), hrAt = column(/^(avg|average)\.? (hr|heart ?rate)/), highAt = column(/^max\.? (hr|heart ?rate)/);
  const perUnit = /mi/.test(names[farAt] ?? "") ? 1609.344 : /k/.test(names[farAt] ?? "") ? 1000 : 1;
  if (farAt < 0 && anyDistance >= 0) skipped.push("Distance was left out: the column doesn’t say miles or km. Rename it “Distance (mi)” to include it.");
  const label = names[timeAt], strava = names.includes("activity id") && names.includes("activity date");
  // Strava's bulk export writes times in seconds and dates in UTC.
  const unit = /min/.test(label) ? 60 : /sec|\(s\)/.test(label) || (strava && /moving time|elapsed time/.test(label)) ? 1 : /hour|\(h\)/.test(label) ? 3600 : 0;
  const plain = (raw = "") => number(raw.replace(/,/g, ""));
  return rows.flatMap((cells, i) => {
    const at = when(cells[dateAt] ?? "", strava), raw = cells[timeAt] ?? "";
    const clock = raw.match(/^(?:(\d+):)?(\d{1,3}):(\d{2})(?:\.\d+)?$/);
    const durationS = clock ? Number(clock[1] ?? 0) * 3600 + Number(clock[2]) * 60 + Number(clock[3]) : unit ? (plain(raw) ?? 0) * unit : 0;
    if (!at) { skipped.push(`Row ${i + 2}: date not understood. Use YYYY-MM-DD.`); return []; }
    if (durationS < 60) { skipped.push(`Row ${i + 2}: ${raw && !clock && !unit ? "duration has no unit. Name the column “Minutes”" : "no duration of a minute or more"}.`); return []; }
    const far = farAt >= 0 ? plain(cells[farAt]) : null;
    return [{...at, sport: cells[sportAt] ?? "", durationS: Math.round(durationS), distanceM: far ? Math.round(far * perUnit) : null,
      calories: plain(cells[kcalAt]), avgHr: plain(cells[hrAt]), maxHr: plain(cells[highAt]), originApp: null}];
  });
}

export async function parseWorkoutFile(name: string, data: ArrayBuffer): Promise<FileResult> {
  const fail = (error: string): FileResult => ({ok: false, error});
  const bytes = new Uint8Array(data), extension = name.toLowerCase().split(".").pop();
  if (!bytes.length) return fail("That file is empty.");
  if (bytes.length > MAX_BYTES) return fail("That file is over 15 MB. Export a single workout, or a shorter date range.");
  if (extension === "fit" || String.fromCharCode(...bytes.slice(8, 12)) === ".FIT") return fail("FIT files aren’t supported yet. Export the same workout as TCX or GPX and add that instead.");
  if ((bytes[0] === 0x1f && bytes[1] === 0x8b) || (bytes[0] === 0x50 && bytes[1] === 0x4b)) return fail("That file is zipped. Unzip it first, then add the GPX, TCX or CSV inside.");
  const text = new TextDecoder(bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : "utf-8").decode(bytes).replace(/^\uFEFF/, "");
  const xml = text.replace(/<!--[\s\S]*?-->/g, ""), skipped: string[] = [];
  let format: "gpx" | "tcx" | "csv", drafts: Draft[] | string;
  if (new RegExp(open("gpx")).test(xml)) { format = "gpx"; drafts = gpx(xml, skipped); }
  else if (new RegExp(open("TrainingCenterDatabase")).test(xml)) { format = "tcx"; drafts = tcx(xml, skipped); }
  else if (/^\s*</.test(text) || extension === "gpx" || extension === "tcx") return fail("That doesn’t look like a complete GPX or TCX file. Try exporting it again.");
  else { format = "csv"; drafts = csv(text, skipped); }
  if (typeof drafts === "string") return fail(drafts);
  if (!drafts.length) return fail(skipped[0] ? "No workouts to import. " + skipped[0] : "No workouts found in that file.");
  if (drafts.length > MAX_WORKOUTS) return fail(`That file has ${drafts.length} workouts; the limit is ${MAX_WORKOUTS} at a time. Split it by year.`);
  // Same bytes, same ids: importing a file again updates instead of adding.
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  const id = "f-" + [...digest.slice(0, 12)].map(b => b.toString(16).padStart(2, "0")).join("");
  return {ok: true, format, skipped, workouts: drafts.map((draft, i) => ({...draft, externalId: `${id}-${i}`}))};
}

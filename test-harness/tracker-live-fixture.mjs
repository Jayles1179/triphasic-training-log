// Live GPX import check for the tracker hub. It runs the published importer
// script on synthetic GPX text, then the real import API, as the production
// test account only. It starts and ends by removing that account's file
// imports, so no synthetic workout stays behind. Also run against the built
// Worker in connected-equipment.check.mjs, so the check itself is tested.
import assert from "node:assert/strict";

const syntheticGpx = (type, startMs, minutes) => `<?xml version="1.0"?><gpx version="1.1" creator="CGA synthetic check" xmlns="http://www.topografix.com/GPX/1/1"><trk><type>${type}</type><trkseg>${
  Array.from({length: minutes + 1}, (_, i) => `<trkpt lat="${(i * 0.002).toFixed(4)}" lon="0.0000"><time>${new Date(startMs + i * 60000).toISOString()}</time></trkpt>`).join("")
}</trkseg></trk></gpx>`;

export async function checkGpxImportLive({origin, headers, request}) {
  const script = await request(origin + "/integrations/fileImport.js", {headers: {"Cache-Control": "no-cache"}});
  assert.equal(script.status, 200, "Published importer script did not load");
  const {parseWorkoutFile} = await import("data:text/javascript;base64," + Buffer.from(await script.text()).toString("base64"));
  const parse = async (name, text) => {
    const parsed = await parseWorkoutFile(name, new TextEncoder().encode(text).buffer);
    assert.ok(parsed.ok, "Published importer refused the synthetic GPX: " + parsed.error);
    assert.equal(parsed.workouts.length, 1);
    return parsed.workouts;
  };
  const post = (path, body) => request(origin + path, {method: "POST", headers: {...headers, Origin: origin, "Content-Type": "application/json"}, body: JSON.stringify(body)});
  const send = async (mode, workouts) => {
    const response = await post("/api/integrations/import", {source: "file_import", mode, workouts});
    assert.equal(response.status, 200, `GPX ${mode} failed`);
    const {new: fresh, updated, matched, rejected} = await response.json();
    return {fresh, updated, matched, rejected};
  };
  const recent = async () => (await (await request(origin + "/api/connected", {headers: {...headers, "Cache-Control": "no-cache"}})).json()).recent;
  const clear = async () => {
    const response = await request(origin + "/connected", {method: "POST", headers: {...headers, Origin: origin, "Content-Type": "application/x-www-form-urlencoded"},
      body: new URLSearchParams({action: "disconnect", source: "file_import"})});
    assert.equal(response.status, 303, "Synthetic file imports were not removed");
  };
  const imported = rows => rows.filter(row => row.sources.includes("file_import"));

  // Yesterday (UTC), so nothing is ever in the future.
  const day = new Date(Date.now() - 86400000).toISOString().slice(0, 10), noon = Date.parse(day + "T12:00:00Z");
  const run = await parse("synthetic-run.gpx", syntheticGpx("running", noon, 30));
  const ride = await parse("synthetic-ride.gpx", syntheticGpx("cycling", noon + 3 * 3600000, 20));

  await clear();
  try {
    assert.deepEqual(imported(await recent()), [], "Test account did not start without file imports");
    assert.deepEqual(await send("preview", run), {fresh: 1, updated: 0, matched: 0, rejected: 0});
    assert.deepEqual(imported(await recent()), [], "A preview saved a workout");
    assert.deepEqual(await send("commit", run), {fresh: 1, updated: 0, matched: 0, rejected: 0});
    assert.deepEqual(await send("commit", run), {fresh: 0, updated: 1, matched: 0, rejected: 0}, "The same GPX was not recognized the second time");
    const once = imported(await recent());
    assert.equal(once.length, 1, "The same GPX file was counted twice");
    assert.deepEqual([once[0].activity, once[0].workout_date, once[0].duration_s], ["run", day, 1800]);

    // The same session from two trackers: the smoke's fixed-key quick log,
    // moved to the same day, and a GPX of the same ride.
    const log = await post("/api/connected/import", {externalId: "cga-production-smoke-ride", source: "echelon", activity: "ride", date: day, minutes: 20});
    assert.equal(log.status, 200, "Synthetic quick log failed");
    assert.deepEqual(await send("commit", ride), {fresh: 0, updated: 0, matched: 1, rejected: 0}, "A ride logged by two trackers was not matched");
    const rides = (await recent()).filter(row => row.activity === "ride" && row.workout_date === day);
    assert.equal(rides.length, 1, "One ride from two trackers was counted twice");
    assert.deepEqual([...rides[0].sources].sort(), ["file_import", "manual"]);
  } finally { await clear(); }
  assert.deepEqual(imported(await recent()), [], "Synthetic file imports were left behind");
}

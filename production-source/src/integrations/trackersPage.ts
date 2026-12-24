// Behaviour for "Connected trackers & priority" on /connected. The page works
// without it (quick log, priority and disconnect are plain forms); this adds
// file import with a preview, and phone health sync inside the CGA app.
import { createHealthHub } from "./healthHub.ts";
import { parseWorkoutFile } from "./fileImport.ts";
import type { WorkoutInput } from "./trackerCore.ts";

const byId = (id: string) => document.getElementById(id) as any;
const say = (el: any, text: string) => { el.textContent = text; };
const accountContext=document.querySelector<HTMLMetaElement>('meta[name="account-context"]')?.content;
async function send(source: string, mode: "preview" | "commit", workouts: WorkoutInput[]) {
  if(!accountContext)throw new Error("Return to the same signed-in account before importing.");
  const total: any = {new: 0, updated: 0, matched: 0, rejected: 0, results: []};
  for (let i = 0; i === 0 || i < workouts.length; i += 50) {
    const response = await fetch("/api/integrations/import", {method: "POST", headers: {"Content-Type": "application/json", "X-CGA-Account-Context":accountContext},
      body: JSON.stringify({source, mode, workouts: workouts.slice(i, i + 50)})});
    const body = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(body.error || "That didn’t save. Try again.");
    for (const key of ["new", "updated", "matched", "rejected"]) total[key] += body[key];
    total.results.push(...body.results);
  }
  return total;
}

// The Worker only knows UTC, which is already tomorrow on a US evening.
const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
for (const el of document.querySelectorAll("time[datetime]") as any) say(el, localDay(new Date(el.dateTime)));
const day = document.querySelector("input[name=date]") as any;
if (day) day.max = day.value = localDay(new Date());

const file = byId("tracker-file"), fileStatus = byId("tracker-file-status"), list = byId("tracker-preview"), save = byId("tracker-save");
let ready: WorkoutInput[] = [];
file?.addEventListener("change", async () => {
  ready = []; list.replaceChildren(); save.hidden = true;
  const picked = file.files?.[0];
  if (!picked) return;
  say(fileStatus, "Reading the file…");
  try {
    const parsed = await parseWorkoutFile(picked.name, await picked.arrayBuffer());
    if (!parsed.ok) { say(fileStatus, parsed.error); return; }
    const preview = await send("file_import", "preview", parsed.workouts);
    const words: Record<string, string> = {new: "New", updated: "Already imported", matched: "Already logged, counted once"};
    for (const row of preview.results.slice(0, 50)) {
      const item = document.createElement("li"), left = document.createElement("strong"), right = document.createElement("span");
      say(left, row.error ? "Can’t import" : `${row.date} · ${row.sport} · ${Math.round(row.durationS / 60)} min`);
      say(right, row.error ?? words[row.status]);
      item.append(left, right); list.append(item);
    }
    ready = parsed.workouts.filter((_, i) => !preview.results[i].error);
    say(fileStatus, [`${ready.length} workout${ready.length === 1 ? "" : "s"} ready.`, ...parsed.skipped.slice(0, 3)].join(" "));
    save.hidden = !ready.length;
  } catch (error: any) { say(fileStatus, error.message); }
});
save?.addEventListener("click", async () => {
  save.disabled = true;
  try { await send("file_import", "commit", ready); location.href = "/connected?done=import"; }
  catch (error: any) { say(fileStatus, error.message); save.disabled = false; }
});

const hub = createHealthHub();
const state = await hub.isAvailable();
const controls = state.source && byId("hub-" + state.source);
if (controls) {
  const status = controls.querySelector("[data-status]"), sync = controls.querySelector("[data-sync]");
  const settings = controls.querySelector("[data-settings]"), why = controls.querySelector("[data-why]");
  controls.hidden = false;
  if (!state.available) say(status, state.reason === "update_app" ? "Update the CGA app to connect." : "Health data isn’t available on this phone.");
  else {
    sync.hidden = settings.hidden = false;
    why.hidden = state.platform !== "android";
    sync.addEventListener("click", async () => {
      sync.disabled = true; say(status, "Syncing the last 30 days…");
      try {
        const {granted} = await hub.requestPermissions();
        if (!granted) { say(status, "Access is off. " + (await hub.openSettings()).hint); return; }
        const {workouts} = await hub.syncWorkouts();
        const result = await send(state.source!, "commit", workouts);
        if (workouts.length) location.href = "/connected?done=sync";
        else say(status, "No workouts found. If you expected some, check access. " + (state.platform === "ios" ? "Open the Health app, tap your picture, then Apps, then CGA Athletics." : ""));
        return result;
      } catch (error: any) { say(status, error.message || "Sync didn’t finish. Try again."); }
      finally { sync.disabled = false; }
    });
    settings.addEventListener("click", async () => { const r = await hub.openSettings(); if (!r.opened) say(status, r.hint); });
    why.addEventListener("click", () => hub.showRationale());
  }
}

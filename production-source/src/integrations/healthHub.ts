// One adapter over Apple Health (HealthKit) and Android Health Connect, read
// through the @capgo/capacitor-health plugin. Served as /integrations/healthHub.js.
// In a browser, a PWA or an app build without the plugin every call resolves to
// a plain "not available" answer: nothing throws and nothing is stubbed.
// Saving CGA workouts TO Apple Health is separate (CGANative, web/app.js).
import type { TrackerSource, WorkoutInput } from "./trackerCore.ts";

export type HubPlatform = "ios" | "android" | "web";
export interface HubAvailability {
  available: boolean;
  platform: HubPlatform;
  source: TrackerSource | null;
  /** web: no native shell. update_app: shell without the plugin. unavailable: the phone has no health store. */
  reason?: "web" | "update_app" | "unavailable";
}
export interface SyncResult { workouts: WorkoutInput[]; skippedOwn: number; }
export interface HealthHub {
  isAvailable(): Promise<HubAvailability>;
  requestPermissions(): Promise<{granted: boolean}>;
  syncWorkouts(options?: {days?: number}): Promise<SyncResult>;
  openSettings(): Promise<{opened: boolean; hint: string}>;
  /** Health Connect's "why does CGA need this?" screen; false where there is none. */
  showRationale(): Promise<boolean>;
}

const OWN_APP = "fit.cgaathletics.app";
const READ = ["workouts", "calories", "distance", "heartRate"];
const PAGE = 100, MAX_PAGES = 5, MAX_HEART_RATE_LOOKUPS = 50;

const localDay = (iso: string) => {
  const d = new Date(iso), two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
};

export function createHealthHub(host: any = globalThis): HealthHub {
  const platform = (): HubPlatform => {
    const name = host.Capacitor?.isNativePlatform?.() ? host.Capacitor.getPlatform?.() : "web";
    return name === "ios" || name === "android" ? name : "web";
  };
  const plugin = () => {
    const health = host.Capacitor?.Plugins?.Health;
    return typeof health?.queryWorkouts === "function" && typeof health?.requestAuthorization === "function" ? health : null;
  };
  async function isAvailable(): Promise<HubAvailability> {
    const where = platform();
    if (where === "web") return {available: false, platform: where, source: null, reason: "web"};
    const source: TrackerSource = where === "ios" ? "apple_health" : "health_connect";
    const health = plugin();
    if (!health) return {available: false, platform: where, source, reason: "update_app"};
    try {
      if ((await health.isAvailable())?.available) return {available: true, platform: where, source};
    } catch { /* reported as unavailable */ }
    return {available: false, platform: where, source, reason: "unavailable"};
  }
  async function heartRate(health: any, startDate: string, endDate: string) {
    try {
      const {samples = []} = await health.queryAggregated({dataType: "heartRate", startDate, endDate, bucket: "day", aggregation: ["average", "max"]});
      const averages = samples.map((s: any) => s.values?.average).filter(Number.isFinite);
      const highs = samples.map((s: any) => s.values?.max).filter(Number.isFinite);
      return {
        avgHr: averages.length ? Math.round(averages.reduce((a: number, b: number) => a + b, 0) / averages.length) : null,
        maxHr: highs.length ? Math.round(Math.max(...highs)) : null
      };
    } catch { return {avgHr: null, maxHr: null}; } // heart rate is optional
  }
  return {
    isAvailable,
    async requestPermissions() {
      const state = await isAvailable();
      if (!state.available) return {granted: false};
      const status = await plugin().requestAuthorization({read: READ, write: []});
      // iOS never tells an app that a read was refused; it just returns no data.
      return {granted: state.platform === "ios" || (status?.readAuthorized ?? []).includes("workouts")};
    },
    async syncWorkouts({days = 30} = {}) {
      if (!(await isAvailable()).available) return {workouts: [], skippedOwn: 0};
      const health = plugin(), endDate = new Date().toISOString();
      const startDate = new Date(Date.now() - days * 86400000).toISOString();
      const found: any[] = [];
      let anchor: string | undefined;
      for (let page = 0; page < MAX_PAGES; page++) {
        const result = await health.queryWorkouts({startDate, endDate, limit: PAGE, ascending: true, ...(anchor ? {anchor} : {})});
        found.push(...(result?.workouts ?? []));
        if (!result?.anchor || result.anchor === anchor) break;
        anchor = result.anchor;
      }
      // Workouts CGA itself saved to Apple Health are already in the journal.
      const others = found.filter(w => !String(w.sourceId ?? "").startsWith(OWN_APP));
      const usable = [...new Map(others.filter(w => w.platformId && w.duration >= 60).map(w => [w.platformId, w])).values()];
      const workouts: WorkoutInput[] = [];
      for (const [index, w] of usable.entries()) {
        const recent = index >= usable.length - MAX_HEART_RATE_LOOKUPS;
        workouts.push({
          externalId: String(w.platformId), sport: String(w.workoutType ?? "other"), startedAt: w.startDate, date: localDay(w.startDate),
          durationS: w.duration, distanceM: w.totalDistance ?? null, calories: w.totalEnergyBurned ?? null,
          originApp: w.sourceName ?? w.sourceId ?? null,
          ...(recent ? await heartRate(health, w.startDate, w.endDate) : {})
        });
      }
      return {workouts, skippedOwn: found.length - others.length};
    },
    async openSettings() {
      const hint = platform() === "ios" ? "Open the Health app, tap your picture, then Apps, then CGA Athletics."
        : platform() === "android" ? "Open Health Connect, then App permissions, then CGA Athletics."
        : "Open this page in the CGA app on your phone.";
      if (platform() !== "android" || !plugin()?.openHealthConnectSettings) return {opened: false, hint};
      try { await plugin().openHealthConnectSettings(); return {opened: true, hint}; }
      catch { return {opened: false, hint}; }
    },
    async showRationale() {
      if (platform() !== "android" || !plugin()?.showPrivacyPolicy) return false;
      try { await plugin().showPrivacyPolicy(); return true; } catch { return false; }
    }
  };
}

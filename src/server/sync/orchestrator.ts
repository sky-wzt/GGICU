import { decryptJson } from "@/server/crypto/vault";
import {
  getAppSettings,
  getDb,
  mapWellnessRow,
  upsertActivitiesBatch,
  upsertWellnessBatch,
  upsertWorkoutsBatch,
} from "@/server/db";
import {
  GarminConnectClient,
  type GarminCredentials,
  type GarminDailyRaw,
} from "@/server/integrations/garmin/client";
import {
  IntervalsIcuClient,
  type IcuCredentials,
  type IcuWellnessRaw,
} from "@/server/integrations/icu/client";
import type { UnifiedActivity, UnifiedDailyWellness } from "@/shared/schemas/domain";
import { deduplicateActivities, matchWorkoutsWithActivities } from "./deduplicator";
import { seedDemoData } from "./demo-seeder";
import {
  mergeDailyWellness,
  normalizeGarminActivity,
  normalizeIcuActivity,
  normalizeIcuWorkout,
} from "./normalizer";

function formatDateOffset(daysOffset: number): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function ensureInitialized(): void {
  seedDemoData(false);
}

export async function runUnifiedSync(options?: {
  forceDemoReset?: boolean;
}): Promise<{
  mode: "live" | "demo";
  syncedWellness: number;
  syncedActivities: number;
  syncedWorkouts: number;
  errors: string[];
}> {
  const db = getDb();
  const settings = getAppSettings();

  if (options?.forceDemoReset) {
    const res = seedDemoData(true);
    return {
      mode: "demo",
      syncedWellness: res.wellnessCount,
      syncedActivities: res.activityCount,
      syncedWorkouts: res.workoutCount,
      errors: [],
    };
  }

  const gCredRow = db
    .prepare("SELECT encrypted_payload FROM credentials WHERE provider = 'garmin'")
    .get() as { encrypted_payload: string } | undefined;
  const iCredRow = db
    .prepare("SELECT encrypted_payload FROM credentials WHERE provider = 'icu'")
    .get() as { encrypted_payload: string } | undefined;

  // If neither provider has live credentials, refresh demo timestamps and ensure demo data exists
  if (!gCredRow && !iCredRow) {
    const res = seedDemoData(false);
    const nowIso = new Date().toISOString();
    db.prepare(
      `UPDATE sync_state SET last_synced_at = ?, status = 'healthy', last_error = NULL`
    ).run(nowIso);
    return {
      mode: "demo",
      syncedWellness: res.wellnessCount,
      syncedActivities: res.activityCount,
      syncedWorkouts: res.workoutCount,
      errors: [],
    };
  }

  const oldestWellness = formatDateOffset(-Math.max(settings.lookbackDays, 365));
  const oldestActivities = "2010-01-01";
  const todayIso = formatDateOffset(0);
  const futureIso = formatDateOffset(30);
  const nowIso = new Date().toISOString();
  const errors: string[] = [];

  const garminActivities: UnifiedActivity[] = [];
  const icuActivities: UnifiedActivity[] = [];
  const garminDailyMap = new Map<string, GarminDailyRaw>();
  const icuWellnessMap = new Map<string, IcuWellnessRaw>();
  let workouts = [] as ReturnType<typeof normalizeIcuWorkout>[];

  // 1. Sync Intervals.icu if configured (All-time activities + full wellness & workouts)
  if (iCredRow) {
    const icuCreds = decryptJson<IcuCredentials>(iCredRow.encrypted_payload);
    if (icuCreds) {
      try {
        const client = new IntervalsIcuClient(icuCreds);
        const [rawWellness, rawActs, rawEvents] = await Promise.all([
          client.fetchWellness(oldestWellness, todayIso),
          client.fetchActivities(oldestActivities, todayIso),
          client.fetchEvents(oldestWellness, futureIso),
        ]);
        for (const w of rawWellness) icuWellnessMap.set(w.id, w);
        for (const a of rawActs) icuActivities.push(normalizeIcuActivity(a));
        workouts = rawEvents.map(normalizeIcuWorkout);

        db.prepare(
          `INSERT INTO sync_state (provider, mode, last_synced_at, status, last_error)
           VALUES ('icu', 'live', ?, 'healthy', NULL)
           ON CONFLICT(provider) DO UPDATE SET mode = 'live', last_synced_at = excluded.last_synced_at, status = 'healthy', last_error = NULL`
        ).run(nowIso);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "ICU sync failed";
        errors.push(`Intervals.icu: ${msg}`);
        db.prepare(
          `INSERT INTO sync_state (provider, mode, last_synced_at, status, last_error)
           VALUES ('icu', 'live', ?, 'error', ?)
           ON CONFLICT(provider) DO UPDATE SET mode = 'live', status = 'error', last_error = excluded.last_error`
        ).run(nowIso, msg);
      }
    }
  }

  // Load existing cached Garmin wellness fields so historical days are preserved across syncs
  const existingWellnessRows = db
    .prepare("SELECT * FROM unified_daily_wellness")
    .all() as Array<Record<string, unknown>>;
  const existingByDate = new Map<string, UnifiedDailyWellness>();
  for (const row of existingWellnessRows) {
    const mapped = mapWellnessRow(row);
    existingByDate.set(mapped.date, mapped);
  }

  // 2. Sync Garmin Connect if configured (Wellness primary; activities only if ICU is not connected)
  if (gCredRow) {
    const gCreds = decryptJson<GarminCredentials>(gCredRow.encrypted_payload);
    if (gCreds) {
      try {
        const client = new GarminConnectClient(gCreds);
        if (!iCredRow) {
          const rawActs = await client.fetchActivities(50);
          for (const a of rawActs) garminActivities.push(normalizeGarminActivity(a));
        }

        // Seed garminDailyMap with all cached Garmin history first so rate-limits never wipe existing data
        const datesToFetch: string[] = [];
        const lookbackGarmin = 90;
        for (let offset = 0; offset >= -(lookbackGarmin - 1); offset--) {
          const d = formatDateOffset(offset);
          const cached = existingByDate.get(d);
          const hasCachedGarmin =
            cached &&
            (cached.hrvBaselineLow !== null ||
              cached.bodyBatteryHigh !== null);

          if (hasCachedGarmin && cached) {
            garminDailyMap.set(d, {
              date: d,
              bodyBatteryHigh: cached.bodyBatteryHigh,
              bodyBatteryLow: cached.bodyBatteryLow,
              stressAvg: cached.stressAvg,
              restingHr: cached.restingHr,
              sleepDurationSec: cached.sleepDurationSec,
              sleepDeepSec: cached.sleepDeepSec,
              sleepRemSec: cached.sleepRemSec,
              sleepLightSec: cached.sleepLightSec,
              sleepAwakeSec: cached.sleepAwakeSec,
              sleepScore: cached.sleepScore,
              hrvMs: cached.hrvMs,
              hrvStatus: cached.hrvStatus,
              hrvBaselineLow: cached.hrvBaselineLow,
              hrvBaselineHigh: cached.hrvBaselineHigh,
              trainingReadiness: cached.trainingReadiness,
            });
          }

          if (offset >= -2) {
            // Always try to refresh recent 3 days
            datesToFetch.push(d);
          } else if (!hasCachedGarmin && datesToFetch.length < 18) {
            // Incrementally backfill up to 15 missing historical days per sync
            datesToFetch.push(d);
          }
        }

        // Fetch in small parallel chunks of 2 to stay safely below Garmin 429 limits
        const chunkSize = 2;
        for (let i = 0; i < datesToFetch.length; i += chunkSize) {
          const chunk = datesToFetch.slice(i, i + chunkSize);
          const results = await Promise.all(
            chunk.map((d) =>
              client.fetchDailySummary(d).catch(() => null)
            )
          );
          for (const daily of results) {
            if (
              daily &&
              (daily.bodyBatteryHigh !== null ||
                daily.hrvBaselineLow !== null ||
                daily.sleepDurationSec !== null ||
                daily.stressAvg !== null)
            ) {
              garminDailyMap.set(daily.date, daily);
            }
          }
        }

        db.prepare(
          `INSERT INTO sync_state (provider, mode, last_synced_at, status, last_error)
           VALUES ('garmin', 'live', ?, 'healthy', NULL)
           ON CONFLICT(provider) DO UPDATE SET mode = 'live', last_synced_at = excluded.last_synced_at, status = 'healthy', last_error = NULL`
        ).run(nowIso);
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Garmin sync failed";
        errors.push(`Garmin: ${msg}`);
        db.prepare(
          `INSERT INTO sync_state (provider, mode, last_synced_at, status, last_error)
           VALUES ('garmin', 'live', ?, 'error', ?)
           ON CONFLICT(provider) DO UPDATE SET mode = 'live', status = 'error', last_error = excluded.last_error`
        ).run(nowIso, msg);
      }
    }
  }

  // 3. Merge Wellness & Use ICU as sole activity source of truth when ICU is connected
  const allDates = new Set<string>([
    ...garminDailyMap.keys(),
    ...icuWellnessMap.keys(),
  ]);
  const mergedWellness: UnifiedDailyWellness[] = Array.from(allDates)
    .sort()
    .map((date) =>
      mergeDailyWellness(
        date,
        garminDailyMap.get(date),
        icuWellnessMap.get(date),
        settings.precedence
      )
    );

  const finalActivities = iCredRow
    ? icuActivities.sort((a, b) => b.startTimeUtc.localeCompare(a.startTimeUtc))
    : deduplicateActivities(garminActivities, icuActivities, settings);
  const matched = matchWorkoutsWithActivities(workouts, finalActivities, todayIso);

  // In live mode, replace stale/demo records cleanly so demo data never mixes with real data
  if (mergedWellness.length > 0) {
    db.exec("DELETE FROM unified_daily_wellness");
    upsertWellnessBatch(mergedWellness);
  }
  if (matched.activities.length > 0) {
    db.exec("DELETE FROM unified_activities WHERE manual_override = 0");
    upsertActivitiesBatch(matched.activities);
  }
  if (iCredRow && !errors.some((e) => e.startsWith("Intervals.icu:"))) {
    db.exec("DELETE FROM unified_planned_workouts");
    if (matched.workouts.length > 0) {
      upsertWorkoutsBatch(matched.workouts);
    }
  }

  return {
    mode: "live",
    syncedWellness: mergedWellness.length,
    syncedActivities: matched.activities.length,
    syncedWorkouts: matched.workouts.length,
    errors,
  };
}

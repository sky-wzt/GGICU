import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import type {
  AppSettings,
  ProviderStatus,
  UnifiedActivity,
  UnifiedDailyWellness,
  UnifiedPlannedWorkout,
} from "@/shared/schemas/domain";

const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "garmin-icu.db");

declare global {
  // eslint-disable-next-line no-var
  var __garminIcuDb: DatabaseSync | undefined;
}

function initSchema(db: DatabaseSync) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS unified_daily_wellness (
      date TEXT PRIMARY KEY,
      sleep_score INTEGER,
      sleep_duration_sec INTEGER,
      sleep_deep_sec INTEGER,
      sleep_rem_sec INTEGER,
      sleep_light_sec INTEGER,
      sleep_awake_sec INTEGER,
      body_battery_high INTEGER,
      body_battery_low INTEGER,
      stress_avg INTEGER,
      training_readiness INTEGER,
      hrv_ms REAL,
      hrv_baseline_low REAL,
      hrv_baseline_high REAL,
      hrv_status TEXT NOT NULL DEFAULT 'Unknown',
      resting_hr INTEGER,
      vo2_max REAL,
      garmin_training_status TEXT NOT NULL DEFAULT 'Unknown',
      garmin_load_low_aerobic REAL,
      garmin_load_high_aerobic REAL,
      garmin_load_anaerobic REAL,
      garmin_load_ratio REAL,
      ctl_fitness REAL,
      atl_fatigue REAL,
      tsb_form REAL,
      ramp_rate REAL,
      e_ftp REAL,
      lthr INTEGER,
      subjective_feel INTEGER,
      subjective_soreness INTEGER,
      subjective_fatigue INTEGER,
      subjective_mood INTEGER,
      sources_json TEXT NOT NULL DEFAULT '[]'
    );

    CREATE TABLE IF NOT EXISTS unified_activities (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      garmin_activity_id TEXT,
      icu_activity_id TEXT,
      merge_status TEXT NOT NULL,
      manual_override INTEGER NOT NULL DEFAULT 0,
      sport_type TEXT NOT NULL,
      start_time_utc TEXT NOT NULL,
      date TEXT NOT NULL,
      duration_sec INTEGER NOT NULL,
      distance_m REAL NOT NULL,
      elevation_gain_m REAL,
      icu_load_tss REAL,
      garmin_load REAL,
      intensity_factor REAL,
      avg_power REAL,
      normalized_power REAL,
      avg_hr INTEGER,
      max_hr INTEGER,
      avg_cadence REAL,
      avg_speed_mps REAL,
      aerobic_te REAL,
      anaerobic_te REAL,
      decoupling_pct REAL,
      calories INTEGER,
      matched_workout_id TEXT,
      compliance_pct REAL,
      hr_zones_json TEXT NOT NULL DEFAULT '[]',
      power_zones_json TEXT NOT NULL DEFAULT '[]',
      laps_json TEXT NOT NULL DEFAULT '[]',
      streams_json TEXT NOT NULL DEFAULT '[]',
      raw_garmin_json TEXT,
      raw_icu_json TEXT
    );

    CREATE INDEX IF NOT EXISTS idx_activities_date ON unified_activities(date DESC);
    CREATE INDEX IF NOT EXISTS idx_activities_sport ON unified_activities(sport_type);

    CREATE TABLE IF NOT EXISTS unified_planned_workouts (
      id TEXT PRIMARY KEY,
      icu_event_id TEXT NOT NULL,
      date TEXT NOT NULL,
      name TEXT NOT NULL,
      sport_type TEXT NOT NULL,
      planned_duration_sec INTEGER NOT NULL,
      planned_load_tss REAL NOT NULL,
      description_dsl TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'PLANNED',
      matched_activity_id TEXT,
      compliance_pct REAL
    );

    CREATE INDEX IF NOT EXISTS idx_workouts_date ON unified_planned_workouts(date);

    CREATE TABLE IF NOT EXISTS credentials (
      provider TEXT PRIMARY KEY,
      encrypted_payload TEXT NOT NULL,
      region TEXT,
      account_label TEXT,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sync_state (
      provider TEXT PRIMARY KEY,
      mode TEXT NOT NULL DEFAULT 'demo',
      last_synced_at TEXT,
      status TEXT NOT NULL DEFAULT 'idle',
      last_error TEXT
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS activity_routes (
      activity_id TEXT PRIMARY KEY,
      icu_activity_id TEXT NOT NULL,
      date TEXT NOT NULL,
      has_gps INTEGER NOT NULL DEFAULT 0,
      bounds_json TEXT,
      points_json TEXT NOT NULL DEFAULT '[]',
      hd_version INTEGER NOT NULL DEFAULT 1,
      offset_mode TEXT NOT NULL DEFAULT 'none',
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_routes_date ON activity_routes(date DESC);
  `);

  // Safe migration for existing databases missing hd_version or offset_mode
  const routeCols = db
    .prepare("PRAGMA table_info(activity_routes)")
    .all() as Array<{ name: string }>;
  if (!routeCols.some((c) => c.name === "hd_version")) {
    db.exec(
      "ALTER TABLE activity_routes ADD COLUMN hd_version INTEGER NOT NULL DEFAULT 1"
    );
  }
  if (!routeCols.some((c) => c.name === "offset_mode")) {
    db.exec(
      "ALTER TABLE activity_routes ADD COLUMN offset_mode TEXT NOT NULL DEFAULT 'none'"
    );
  }
}

export function getDb(): DatabaseSync {
  if (!globalThis.__garminIcuDb) {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const db = new DatabaseSync(DB_PATH);
    initSchema(db);
    globalThis.__garminIcuDb = db;
  }
  return globalThis.__garminIcuDb;
}

export const DEFAULT_SETTINGS: AppSettings = {
  syncIntervalHours: 4,
  lookbackDays: 90,
  primarySport: "All",
  unitSystem: "metric",
  dedupTimeWindowSec: 120,
  dedupTolerancePct: 5,
  precedence: {
    hrv: "garmin",
    restingHr: "garmin",
    load: "icu",
    zones: "icu",
  },
};

export function getAppSettings(): AppSettings {
  const db = getDb();
  const row = db
    .prepare("SELECT value_json FROM app_settings WHERE key = 'main'")
    .get() as { value_json: string } | undefined;
  if (!row) return DEFAULT_SETTINGS;
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(row.value_json) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveAppSettings(settings: AppSettings): void {
  const db = getDb();
  db.prepare(
    `INSERT INTO app_settings (key, value_json) VALUES ('main', ?)
     ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json`
  ).run(JSON.stringify(settings));
}

export function getProviderStatuses(): ProviderStatus[] {
  const db = getDb();
  const providers: Array<"garmin" | "icu"> = ["garmin", "icu"];
  return providers.map((provider) => {
    const cred = db
      .prepare(
        "SELECT region, account_label FROM credentials WHERE provider = ?"
      )
      .get(provider) as
      | { region: string | null; account_label: string | null }
      | undefined;
    const state = db
      .prepare(
        "SELECT mode, last_synced_at, status, last_error FROM sync_state WHERE provider = ?"
      )
      .get(provider) as
      | {
          mode: "live" | "demo" | "disconnected";
          last_synced_at: string | null;
          status: "healthy" | "warning" | "error" | "idle";
          last_error: string | null;
        }
      | undefined;

    return {
      provider,
      connected: Boolean(cred) || state?.mode === "demo",
      mode: cred ? "live" : (state?.mode ?? "demo"),
      region:
        provider === "garmin"
          ? ((cred?.region as "global" | "cn") ?? "cn")
          : undefined,
      accountLabel:
        cred?.account_label ??
        (state?.mode === "demo"
          ? provider === "garmin"
            ? "Demo · Garmin CN"
            : "Demo · ICU Athlete"
          : null),
      lastSyncedAt: state?.last_synced_at ?? null,
      status: state?.status ?? "idle",
      lastError: state?.last_error ?? null,
    };
  });
}

export function upsertWellnessBatch(items: UnifiedDailyWellness[]): void {
  const db = getDb();
  const stmt = db.prepare(`
    INSERT INTO unified_daily_wellness (
      date, sleep_score, sleep_duration_sec, sleep_deep_sec, sleep_rem_sec,
      sleep_light_sec, sleep_awake_sec, body_battery_high, body_battery_low,
      stress_avg, training_readiness, hrv_ms, hrv_baseline_low, hrv_baseline_high,
      hrv_status, resting_hr, vo2_max, garmin_training_status,
      garmin_load_low_aerobic, garmin_load_high_aerobic, garmin_load_anaerobic,
      garmin_load_ratio, ctl_fitness, atl_fatigue, tsb_form, ramp_rate, e_ftp,
      lthr, subjective_feel, subjective_soreness, subjective_fatigue,
      subjective_mood, sources_json
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
    )
    ON CONFLICT(date) DO UPDATE SET
      sleep_score = excluded.sleep_score,
      sleep_duration_sec = excluded.sleep_duration_sec,
      sleep_deep_sec = excluded.sleep_deep_sec,
      sleep_rem_sec = excluded.sleep_rem_sec,
      sleep_light_sec = excluded.sleep_light_sec,
      sleep_awake_sec = excluded.sleep_awake_sec,
      body_battery_high = excluded.body_battery_high,
      body_battery_low = excluded.body_battery_low,
      stress_avg = excluded.stress_avg,
      training_readiness = excluded.training_readiness,
      hrv_ms = excluded.hrv_ms,
      hrv_baseline_low = excluded.hrv_baseline_low,
      hrv_baseline_high = excluded.hrv_baseline_high,
      hrv_status = excluded.hrv_status,
      resting_hr = excluded.resting_hr,
      vo2_max = excluded.vo2_max,
      garmin_training_status = excluded.garmin_training_status,
      garmin_load_low_aerobic = excluded.garmin_load_low_aerobic,
      garmin_load_high_aerobic = excluded.garmin_load_high_aerobic,
      garmin_load_anaerobic = excluded.garmin_load_anaerobic,
      garmin_load_ratio = excluded.garmin_load_ratio,
      ctl_fitness = excluded.ctl_fitness,
      atl_fatigue = excluded.atl_fatigue,
      tsb_form = excluded.tsb_form,
      ramp_rate = excluded.ramp_rate,
      e_ftp = excluded.e_ftp,
      lthr = excluded.lthr,
      subjective_feel = excluded.subjective_feel,
      subjective_soreness = excluded.subjective_soreness,
      subjective_fatigue = excluded.subjective_fatigue,
      subjective_mood = excluded.subjective_mood,
      sources_json = excluded.sources_json
  `);

  db.exec("BEGIN");
  try {
    for (const w of items) {
      stmt.run(
        w.date,
        w.sleepScore,
        w.sleepDurationSec,
        w.sleepDeepSec,
        w.sleepRemSec,
        w.sleepLightSec,
        w.sleepAwakeSec,
        w.bodyBatteryHigh,
        w.bodyBatteryLow,
        w.stressAvg,
        w.trainingReadiness,
        w.hrvMs,
        w.hrvBaselineLow,
        w.hrvBaselineHigh,
        w.hrvStatus,
        w.restingHr,
        w.vo2Max,
        w.garminTrainingStatus,
        w.garminLoadLowAerobic,
        w.garminLoadHighAerobic,
        w.garminLoadAnaerobic,
        w.garminLoadRatio,
        w.ctlFitness,
        w.atlFatigue,
        w.tsbForm,
        w.rampRate,
        w.eFtp,
        w.lthr,
        w.subjectiveFeel,
        w.subjectiveSoreness,
        w.subjectiveFatigue,
        w.subjectiveMood,
        JSON.stringify(w.sources)
      );
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

export function upsertActivitiesBatch(items: UnifiedActivity[]): void {
  const db = getDb();
  const stmt = db.prepare(`
    INSERT INTO unified_activities (
      id, name, garmin_activity_id, icu_activity_id, merge_status, manual_override,
      sport_type, start_time_utc, date, duration_sec, distance_m, elevation_gain_m,
      icu_load_tss, garmin_load, intensity_factor, avg_power, normalized_power,
      avg_hr, max_hr, avg_cadence, avg_speed_mps, aerobic_te, anaerobic_te,
      decoupling_pct, calories, matched_workout_id, compliance_pct,
      hr_zones_json, power_zones_json, laps_json, streams_json,
      raw_garmin_json, raw_icu_json
    ) VALUES (
      ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
    )
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      garmin_activity_id = excluded.garmin_activity_id,
      icu_activity_id = excluded.icu_activity_id,
      merge_status = excluded.merge_status,
      manual_override = excluded.manual_override,
      sport_type = excluded.sport_type,
      start_time_utc = excluded.start_time_utc,
      date = excluded.date,
      duration_sec = excluded.duration_sec,
      distance_m = excluded.distance_m,
      elevation_gain_m = excluded.elevation_gain_m,
      icu_load_tss = excluded.icu_load_tss,
      garmin_load = excluded.garmin_load,
      intensity_factor = excluded.intensity_factor,
      avg_power = excluded.avg_power,
      normalized_power = excluded.normalized_power,
      avg_hr = excluded.avg_hr,
      max_hr = excluded.max_hr,
      avg_cadence = excluded.avg_cadence,
      avg_speed_mps = excluded.avg_speed_mps,
      aerobic_te = excluded.aerobic_te,
      anaerobic_te = excluded.anaerobic_te,
      decoupling_pct = excluded.decoupling_pct,
      calories = excluded.calories,
      matched_workout_id = excluded.matched_workout_id,
      compliance_pct = excluded.compliance_pct,
      hr_zones_json = excluded.hr_zones_json,
      power_zones_json = excluded.power_zones_json,
      laps_json = excluded.laps_json,
      streams_json = excluded.streams_json,
      raw_garmin_json = excluded.raw_garmin_json,
      raw_icu_json = excluded.raw_icu_json
  `);

  db.exec("BEGIN");
  try {
    for (const a of items) {
      stmt.run(
        a.id,
        a.name,
        a.garminActivityId,
        a.icuActivityId,
        a.mergeStatus,
        a.manualOverride ? 1 : 0,
        a.sportType,
        a.startTimeUtc,
        a.date,
        a.durationSec,
        a.distanceM,
        a.elevationGainM,
        a.icuLoadTss,
        a.garminLoad,
        a.intensityFactor,
        a.avgPower,
        a.normalizedPower,
        a.avgHr,
        a.maxHr,
        a.avgCadence,
        a.avgSpeedMps,
        a.aerobicTe,
        a.anaerobicTe,
        a.decouplingPct,
        a.calories,
        a.matchedWorkoutId,
        a.compliancePct,
        JSON.stringify(a.hrZonesSec),
        JSON.stringify(a.powerZonesSec),
        JSON.stringify(a.laps),
        JSON.stringify(a.streams),
        a.rawGarmin ? JSON.stringify(a.rawGarmin) : null,
        a.rawIcu ? JSON.stringify(a.rawIcu) : null
      );
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

export function upsertWorkoutsBatch(items: UnifiedPlannedWorkout[]): void {
  const db = getDb();
  const stmt = db.prepare(`
    INSERT INTO unified_planned_workouts (
      id, icu_event_id, date, name, sport_type, planned_duration_sec,
      planned_load_tss, description_dsl, status, matched_activity_id, compliance_pct
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      icu_event_id = excluded.icu_event_id,
      date = excluded.date,
      name = excluded.name,
      sport_type = excluded.sport_type,
      planned_duration_sec = excluded.planned_duration_sec,
      planned_load_tss = excluded.planned_load_tss,
      description_dsl = excluded.description_dsl,
      status = excluded.status,
      matched_activity_id = excluded.matched_activity_id,
      compliance_pct = excluded.compliance_pct
  `);

  db.exec("BEGIN");
  try {
    for (const w of items) {
      stmt.run(
        w.id,
        w.icuEventId,
        w.date,
        w.name,
        w.sportType,
        w.plannedDurationSec,
        w.plannedLoadTss,
        w.descriptionDsl,
        w.status,
        w.matchedActivityId,
        w.compliancePct
      );
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
}

type DbRow = Record<string, unknown>;

export function mapWellnessRow(r: DbRow): UnifiedDailyWellness {
  return {
    date: String(r.date),
    sleepScore: (r.sleep_score as number | null) ?? null,
    sleepDurationSec: (r.sleep_duration_sec as number | null) ?? null,
    sleepDeepSec: (r.sleep_deep_sec as number | null) ?? null,
    sleepRemSec: (r.sleep_rem_sec as number | null) ?? null,
    sleepLightSec: (r.sleep_light_sec as number | null) ?? null,
    sleepAwakeSec: (r.sleep_awake_sec as number | null) ?? null,
    bodyBatteryHigh: (r.body_battery_high as number | null) ?? null,
    bodyBatteryLow: (r.body_battery_low as number | null) ?? null,
    stressAvg: (r.stress_avg as number | null) ?? null,
    trainingReadiness: (r.training_readiness as number | null) ?? null,
    hrvMs: (r.hrv_ms as number | null) ?? null,
    hrvBaselineLow: (r.hrv_baseline_low as number | null) ?? null,
    hrvBaselineHigh: (r.hrv_baseline_high as number | null) ?? null,
    hrvStatus: (r.hrv_status as UnifiedDailyWellness["hrvStatus"]) ?? "Unknown",
    restingHr: (r.resting_hr as number | null) ?? null,
    vo2Max: (r.vo2_max as number | null) ?? null,
    garminTrainingStatus:
      (r.garmin_training_status as UnifiedDailyWellness["garminTrainingStatus"]) ??
      "Unknown",
    garminLoadLowAerobic: (r.garmin_load_low_aerobic as number | null) ?? null,
    garminLoadHighAerobic: (r.garmin_load_high_aerobic as number | null) ?? null,
    garminLoadAnaerobic: (r.garmin_load_anaerobic as number | null) ?? null,
    garminLoadRatio: (r.garmin_load_ratio as number | null) ?? null,
    ctlFitness: (r.ctl_fitness as number | null) ?? null,
    atlFatigue: (r.atl_fatigue as number | null) ?? null,
    tsbForm: (r.tsb_form as number | null) ?? null,
    rampRate: (r.ramp_rate as number | null) ?? null,
    eFtp: (r.e_ftp as number | null) ?? null,
    lthr: (r.lthr as number | null) ?? null,
    subjectiveFeel: (r.subjective_feel as number | null) ?? null,
    subjectiveSoreness: (r.subjective_soreness as number | null) ?? null,
    subjectiveFatigue: (r.subjective_fatigue as number | null) ?? null,
    subjectiveMood: (r.subjective_mood as number | null) ?? null,
    sources: JSON.parse(String(r.sources_json ?? "[]")),
  };
}

export function mapActivityRow(
  r: DbRow,
  includeDetails = false
): UnifiedActivity {
  return {
    id: String(r.id),
    name: String(r.name),
    garminActivityId: (r.garmin_activity_id as string | null) ?? null,
    icuActivityId: (r.icu_activity_id as string | null) ?? null,
    mergeStatus: r.merge_status as UnifiedActivity["mergeStatus"],
    manualOverride: Boolean(r.manual_override),
    sportType: r.sport_type as UnifiedActivity["sportType"],
    startTimeUtc: String(r.start_time_utc),
    date: String(r.date),
    durationSec: Number(r.duration_sec),
    distanceM: Number(r.distance_m),
    elevationGainM: (r.elevation_gain_m as number | null) ?? null,
    icuLoadTss: (r.icu_load_tss as number | null) ?? null,
    garminLoad: (r.garmin_load as number | null) ?? null,
    intensityFactor: (r.intensity_factor as number | null) ?? null,
    avgPower: (r.avg_power as number | null) ?? null,
    normalizedPower: (r.normalized_power as number | null) ?? null,
    avgHr: (r.avg_hr as number | null) ?? null,
    maxHr: (r.max_hr as number | null) ?? null,
    avgCadence: (r.avg_cadence as number | null) ?? null,
    avgSpeedMps: (r.avg_speed_mps as number | null) ?? null,
    aerobicTe: (r.aerobic_te as number | null) ?? null,
    anaerobicTe: (r.anaerobic_te as number | null) ?? null,
    decouplingPct: (r.decoupling_pct as number | null) ?? null,
    calories: (r.calories as number | null) ?? null,
    matchedWorkoutId: (r.matched_workout_id as string | null) ?? null,
    compliancePct: (r.compliance_pct as number | null) ?? null,
    hrZonesSec: JSON.parse(String(r.hr_zones_json ?? "[]")),
    powerZonesSec: JSON.parse(String(r.power_zones_json ?? "[]")),
    laps: includeDetails ? JSON.parse(String(r.laps_json ?? "[]")) : [],
    streams: includeDetails ? JSON.parse(String(r.streams_json ?? "[]")) : [],
    rawGarmin:
      includeDetails && r.raw_garmin_json
        ? JSON.parse(String(r.raw_garmin_json))
        : null,
    rawIcu:
      includeDetails && r.raw_icu_json
        ? JSON.parse(String(r.raw_icu_json))
        : null,
  };
}

export function mapWorkoutRow(r: DbRow): UnifiedPlannedWorkout {
  return {
    id: String(r.id),
    icuEventId: String(r.icu_event_id),
    date: String(r.date),
    name: String(r.name),
    sportType: r.sport_type as UnifiedPlannedWorkout["sportType"],
    plannedDurationSec: Number(r.planned_duration_sec),
    plannedLoadTss: Number(r.planned_load_tss),
    descriptionDsl: String(r.description_dsl ?? ""),
    status: r.status as UnifiedPlannedWorkout["status"],
    matchedActivityId: (r.matched_activity_id as string | null) ?? null,
    compliancePct: (r.compliance_pct as number | null) ?? null,
  };
}

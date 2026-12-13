import type {
  ConflictPrecedence,
  GarminTrainingStatus,
  HrvStatus,
  SportType,
  UnifiedActivity,
  UnifiedDailyWellness,
  UnifiedPlannedWorkout,
} from "@/shared/schemas/domain";
import type {
  GarminActivityRaw,
  GarminDailyRaw,
} from "@/server/integrations/garmin/client";
import type {
  IcuActivityRaw,
  IcuEventRaw,
  IcuWellnessRaw,
} from "@/server/integrations/icu/client";

export function normalizeSportType(raw?: string | null): SportType {
  if (!raw) return "Other";
  const k = raw.toLowerCase();
  if (
    k.includes("ride") ||
    k.includes("cycl") ||
    k.includes("bike") ||
    k.includes("gravel") ||
    k.includes("mtb")
  ) {
    return "Ride";
  }
  if (k.includes("run") || k.includes("trail") || k.includes("treadmill")) {
    return "Run";
  }
  if (k.includes("swim") || k.includes("pool") || k.includes("open_water")) {
    return "Swim";
  }
  if (
    k.includes("strength") ||
    k.includes("weight") ||
    k.includes("gym") ||
    k.includes("core")
  ) {
    return "Strength";
  }
  if (k.includes("walk") || k.includes("hik")) {
    return "Walk";
  }
  return "Other";
}

function normalizeHrvStatus(raw?: string | null): HrvStatus {
  if (!raw) return "Unknown";
  const k = raw.toLowerCase();
  if (k.includes("balanced") && !k.includes("unbalanced")) return "Balanced";
  if (k.includes("unbalanced")) return "Unbalanced";
  if (k.includes("low")) return "Low";
  if (k.includes("poor")) return "Poor";
  return "Unknown";
}

function normalizeTrainingStatus(raw?: string | null): GarminTrainingStatus {
  if (!raw) return "Unknown";
  const map: Record<string, GarminTrainingStatus> = {
    productive: "Productive",
    peaking: "Peaking",
    maintaining: "Maintaining",
    recovery: "Recovery",
    unproductive: "Unproductive",
    overreaching: "Overreaching",
    detraining: "Detraining",
  };
  return map[raw.toLowerCase()] ?? "Unknown";
}

export function mergeDailyWellness(
  date: string,
  garmin: GarminDailyRaw | undefined,
  icu: IcuWellnessRaw | undefined,
  precedence: ConflictPrecedence
): UnifiedDailyWellness {
  const sources: Array<"garmin" | "icu"> = [];
  if (garmin) sources.push("garmin");
  if (icu) sources.push("icu");

  const ctl = icu?.ctl ?? null;
  const atl = icu?.atl ?? null;
  const tsb =
    ctl !== null && atl !== null ? Math.round((ctl - atl) * 10) / 10 : null;

  const hrvMs =
    precedence.hrv === "garmin"
      ? (garmin?.hrvMs ?? icu?.hrv ?? null)
      : (icu?.hrv ?? garmin?.hrvMs ?? null);

  const restingHr =
    precedence.restingHr === "garmin"
      ? (garmin?.restingHr ?? icu?.restingHR ?? null)
      : (icu?.restingHR ?? garmin?.restingHr ?? null);

  const rideEftp =
    icu?.sportInfo?.find((s) => s.type.toLowerCase().includes("ride"))?.eftp ??
    icu?.sportInfo?.[0]?.eftp ??
    null;

  return {
    date,
    sleepScore: garmin?.sleepScore ?? icu?.sleepScore ?? null,
    sleepDurationSec: garmin?.sleepDurationSec ?? icu?.sleepSecs ?? null,
    sleepDeepSec: garmin?.sleepDeepSec ?? null,
    sleepRemSec: garmin?.sleepRemSec ?? null,
    sleepLightSec: garmin?.sleepLightSec ?? null,
    sleepAwakeSec: garmin?.sleepAwakeSec ?? null,
    bodyBatteryHigh: garmin?.bodyBatteryHigh ?? null,
    bodyBatteryLow: garmin?.bodyBatteryLow ?? null,
    stressAvg: garmin?.stressAvg ?? null,
    trainingReadiness: garmin?.trainingReadiness ?? null,
    hrvMs,
    hrvBaselineLow: garmin?.hrvBaselineLow ?? null,
    hrvBaselineHigh: garmin?.hrvBaselineHigh ?? null,
    hrvStatus: normalizeHrvStatus(garmin?.hrvStatus),
    restingHr,
    vo2Max: garmin?.vo2Max ?? icu?.vo2max ?? null,
    garminTrainingStatus: normalizeTrainingStatus(garmin?.trainingStatus),
    garminLoadLowAerobic: garmin?.loadLowAerobic ?? null,
    garminLoadHighAerobic: garmin?.loadHighAerobic ?? null,
    garminLoadAnaerobic: garmin?.loadAnaerobic ?? null,
    garminLoadRatio: garmin?.loadRatio ?? null,
    ctlFitness: ctl !== null ? Math.round(ctl * 10) / 10 : null,
    atlFatigue: atl !== null ? Math.round(atl * 10) / 10 : null,
    tsbForm: tsb,
    rampRate:
      icu?.rampRate !== undefined
        ? Math.round(icu.rampRate * 10) / 10
        : null,
    eFtp: rideEftp ? Math.round(rideEftp) : null,
    lthr: null,
    subjectiveFeel: icu?.feel ?? null,
    subjectiveSoreness: icu?.soreness ?? null,
    subjectiveFatigue: icu?.fatigue ?? null,
    subjectiveMood: icu?.mood ?? null,
    sources,
  };
}

export function normalizeGarminActivity(
  raw: GarminActivityRaw
): UnifiedActivity {
  const startIso = raw.startTimeGMT.includes("T")
    ? raw.startTimeGMT
    : raw.startTimeGMT.replace(" ", "T") + "Z";
  const date = raw.startTimeLocal.slice(0, 10);
  const hrZones = [
    raw.hrTimeInZone_1 ?? 0,
    raw.hrTimeInZone_2 ?? 0,
    raw.hrTimeInZone_3 ?? 0,
    raw.hrTimeInZone_4 ?? 0,
    raw.hrTimeInZone_5 ?? 0,
  ].map((n) => Math.round(n));

  return {
    id: `g_${raw.activityId}`,
    name: raw.activityName || "Garmin Activity",
    garminActivityId: String(raw.activityId),
    icuActivityId: null,
    mergeStatus: "GARMIN_ONLY",
    manualOverride: false,
    sportType: normalizeSportType(raw.activityType?.typeKey),
    startTimeUtc: startIso,
    date,
    durationSec: Math.round(raw.duration || 0),
    distanceM: Math.round(raw.distance || 0),
    elevationGainM: raw.elevationGain ? Math.round(raw.elevationGain) : null,
    icuLoadTss: null,
    garminLoad: raw.activityTrainingLoad
      ? Math.round(raw.activityTrainingLoad)
      : null,
    intensityFactor: null,
    avgPower: raw.avgPower ? Math.round(raw.avgPower) : null,
    normalizedPower: raw.normPower ? Math.round(raw.normPower) : null,
    avgHr: raw.averageHR ? Math.round(raw.averageHR) : null,
    maxHr: raw.maxHR ? Math.round(raw.maxHR) : null,
    avgCadence:
      raw.averageBikingCadenceInRevPerMinute ??
      raw.averageRunningCadenceInStepsPerMinute ??
      null,
    avgSpeedMps: raw.averageSpeed ?? null,
    aerobicTe: raw.aerobicTrainingEffect ?? null,
    anaerobicTe: raw.anaerobicTrainingEffect ?? null,
    decouplingPct: null,
    calories: raw.calories ? Math.round(raw.calories) : null,
    matchedWorkoutId: null,
    compliancePct: null,
    hrZonesSec: hrZones,
    powerZonesSec: [],
    laps: [],
    streams: [],
    rawGarmin: raw as unknown as Record<string, unknown>,
    rawIcu: null,
  };
}

export function normalizeIcuActivity(raw: IcuActivityRaw): UnifiedActivity {
  const startIso = raw.start_date || raw.start_date_local || new Date().toISOString();
  const date = (raw.start_date_local || startIso).slice(0, 10);
  const powerZones = raw.icu_zone_times
    ? raw.icu_zone_times.map((z) => Math.round(z.secs || 0))
    : [];

  return {
    id: `i_${raw.id}`,
    name: raw.name || "Intervals.icu Activity",
    garminActivityId: raw.external_id ? String(raw.external_id) : null,
    icuActivityId: String(raw.id),
    mergeStatus: "ICU_ONLY",
    manualOverride: false,
    sportType: normalizeSportType(raw.type),
    startTimeUtc: startIso,
    date,
    durationSec: Math.round(raw.moving_time || raw.elapsed_time || 0),
    distanceM: Math.round(raw.distance || 0),
    elevationGainM: raw.total_elevation_gain
      ? Math.round(raw.total_elevation_gain)
      : null,
    icuLoadTss: raw.icu_training_load
      ? Math.round(raw.icu_training_load)
      : null,
    garminLoad: null,
    intensityFactor: raw.icu_intensity
      ? Math.round((raw.icu_intensity / 100) * 100) / 100
      : null,
    avgPower: raw.icu_average_watts ? Math.round(raw.icu_average_watts) : null,
    normalizedPower: raw.icu_weighted_avg_watts
      ? Math.round(raw.icu_weighted_avg_watts)
      : null,
    avgHr: raw.average_heartrate ? Math.round(raw.average_heartrate) : null,
    maxHr: raw.max_heartrate ? Math.round(raw.max_heartrate) : null,
    avgCadence: raw.average_cadence ? Math.round(raw.average_cadence) : null,
    avgSpeedMps: raw.average_speed ?? null,
    aerobicTe: null,
    anaerobicTe: null,
    decouplingPct:
      raw.decoupling !== undefined
        ? Math.round(raw.decoupling * 10) / 10
        : null,
    calories: raw.calories ? Math.round(raw.calories) : null,
    matchedWorkoutId: raw.paired_event_id ? `w_${raw.paired_event_id}` : null,
    compliancePct: raw.compliance ? Math.round(raw.compliance) : null,
    hrZonesSec: raw.icu_hr_zone_times ?? [],
    powerZonesSec: powerZones,
    laps: [],
    streams: [],
    rawGarmin: null,
    rawIcu: raw as unknown as Record<string, unknown>,
  };
}

export function normalizeIcuWorkout(raw: IcuEventRaw): UnifiedPlannedWorkout {
  return {
    id: `w_${raw.id}`,
    icuEventId: String(raw.id),
    date: raw.start_date_local.slice(0, 10),
    name: raw.name,
    sportType: normalizeSportType(raw.type),
    plannedDurationSec: Math.round(raw.moving_time || 3600),
    plannedLoadTss: Math.round(raw.icu_training_load || 50),
    descriptionDsl: raw.description || "",
    status: raw.paired_activity_id ? "COMPLETED" : "PLANNED",
    matchedActivityId: raw.paired_activity_id
      ? `i_${raw.paired_activity_id}`
      : null,
    compliancePct: null,
  };
}

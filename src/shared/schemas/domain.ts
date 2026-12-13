import { z } from "zod";

export const SportTypeSchema = z.enum([
  "Ride",
  "Run",
  "Swim",
  "Strength",
  "Walk",
  "Other",
]);
export type SportType = z.infer<typeof SportTypeSchema>;

export const MergeStatusSchema = z.enum([
  "MERGED",
  "GARMIN_ONLY",
  "ICU_ONLY",
  "MANUAL",
]);
export type MergeStatus = z.infer<typeof MergeStatusSchema>;

export const HrvStatusSchema = z.enum([
  "Balanced",
  "Unbalanced",
  "Low",
  "Poor",
  "Unknown",
]);
export type HrvStatus = z.infer<typeof HrvStatusSchema>;

export const GarminTrainingStatusSchema = z.enum([
  "Productive",
  "Peaking",
  "Maintaining",
  "Recovery",
  "Unproductive",
  "Overreaching",
  "Detraining",
  "Unknown",
]);
export type GarminTrainingStatus = z.infer<typeof GarminTrainingStatusSchema>;

export const UnifiedDailyWellnessSchema = z.object({
  date: z.string(), // YYYY-MM-DD
  // Garmin primary physiological & recovery metrics
  sleepScore: z.number().nullable(),
  sleepDurationSec: z.number().nullable(),
  sleepDeepSec: z.number().nullable(),
  sleepRemSec: z.number().nullable(),
  sleepLightSec: z.number().nullable(),
  sleepAwakeSec: z.number().nullable(),
  bodyBatteryHigh: z.number().nullable(),
  bodyBatteryLow: z.number().nullable(),
  stressAvg: z.number().nullable(),
  trainingReadiness: z.number().nullable(),
  hrvMs: z.number().nullable(),
  hrvBaselineLow: z.number().nullable(),
  hrvBaselineHigh: z.number().nullable(),
  hrvStatus: HrvStatusSchema,
  restingHr: z.number().nullable(),
  vo2Max: z.number().nullable(),
  garminTrainingStatus: GarminTrainingStatusSchema,
  garminLoadLowAerobic: z.number().nullable(),
  garminLoadHighAerobic: z.number().nullable(),
  garminLoadAnaerobic: z.number().nullable(),
  garminLoadRatio: z.number().nullable(),
  // Intervals.icu primary fitness & subjective metrics
  ctlFitness: z.number().nullable(),
  atlFatigue: z.number().nullable(),
  tsbForm: z.number().nullable(),
  rampRate: z.number().nullable(),
  eFtp: z.number().nullable(),
  lthr: z.number().nullable(),
  subjectiveFeel: z.number().nullable(), // 1 (great) - 5 (poor)
  subjectiveSoreness: z.number().nullable(), // 1 - 5
  subjectiveFatigue: z.number().nullable(), // 1 - 5
  subjectiveMood: z.number().nullable(), // 1 - 5
  sources: z.array(z.enum(["garmin", "icu"])),
});
export type UnifiedDailyWellness = z.infer<typeof UnifiedDailyWellnessSchema>;

export const ActivityLapSchema = z.object({
  lapIndex: z.number(),
  durationSec: z.number(),
  distanceM: z.number(),
  avgPower: z.number().nullable(),
  avgHr: z.number().nullable(),
  avgCadence: z.number().nullable(),
  avgSpeedMps: z.number().nullable(),
});
export type ActivityLap = z.infer<typeof ActivityLapSchema>;

export const ActivityStreamPointSchema = z.object({
  t: z.number(), // elapsed seconds
  power: z.number().nullable(),
  hr: z.number().nullable(),
  cadence: z.number().nullable(),
  altitude: z.number().nullable(),
  speedMps: z.number().nullable(),
});
export type ActivityStreamPoint = z.infer<typeof ActivityStreamPointSchema>;

export const UnifiedActivitySchema = z.object({
  id: z.string(),
  name: z.string(),
  garminActivityId: z.string().nullable(),
  icuActivityId: z.string().nullable(),
  mergeStatus: MergeStatusSchema,
  manualOverride: z.boolean().default(false),
  sportType: SportTypeSchema,
  startTimeUtc: z.string(), // ISO string
  date: z.string(), // YYYY-MM-DD local
  durationSec: z.number(),
  distanceM: z.number(),
  elevationGainM: z.number().nullable(),
  icuLoadTss: z.number().nullable(),
  garminLoad: z.number().nullable(),
  intensityFactor: z.number().nullable(),
  avgPower: z.number().nullable(),
  normalizedPower: z.number().nullable(),
  avgHr: z.number().nullable(),
  maxHr: z.number().nullable(),
  avgCadence: z.number().nullable(),
  avgSpeedMps: z.number().nullable(),
  aerobicTe: z.number().nullable(),
  anaerobicTe: z.number().nullable(),
  decouplingPct: z.number().nullable(),
  calories: z.number().nullable(),
  matchedWorkoutId: z.string().nullable(),
  compliancePct: z.number().nullable(),
  hrZonesSec: z.array(z.number()), // Z1..Z5
  powerZonesSec: z.array(z.number()), // Z1..Z7
  laps: z.array(ActivityLapSchema),
  streams: z.array(ActivityStreamPointSchema),
  rawGarmin: z.record(z.unknown()).nullable(),
  rawIcu: z.record(z.unknown()).nullable(),
});
export type UnifiedActivity = z.infer<typeof UnifiedActivitySchema>;

export const WorkoutStatusSchema = z.enum([
  "PLANNED",
  "COMPLETED",
  "MISSED",
  "PARTIAL",
]);
export type WorkoutStatus = z.infer<typeof WorkoutStatusSchema>;

export const UnifiedPlannedWorkoutSchema = z.object({
  id: z.string(),
  icuEventId: z.string(),
  date: z.string(), // YYYY-MM-DD
  name: z.string(),
  sportType: SportTypeSchema,
  plannedDurationSec: z.number(),
  plannedLoadTss: z.number(),
  descriptionDsl: z.string(),
  status: WorkoutStatusSchema,
  matchedActivityId: z.string().nullable(),
  compliancePct: z.number().nullable(),
});
export type UnifiedPlannedWorkout = z.infer<typeof UnifiedPlannedWorkoutSchema>;

export const ProviderStatusSchema = z.object({
  provider: z.enum(["garmin", "icu"]),
  connected: z.boolean(),
  mode: z.enum(["live", "demo", "disconnected"]),
  region: z.enum(["global", "cn"]).optional(),
  accountLabel: z.string().nullable(),
  lastSyncedAt: z.string().nullable(),
  status: z.enum(["healthy", "warning", "error", "idle"]),
  lastError: z.string().nullable(),
});
export type ProviderStatus = z.infer<typeof ProviderStatusSchema>;

export const ConflictPrecedenceSchema = z.object({
  hrv: z.enum(["garmin", "icu"]).default("garmin"),
  restingHr: z.enum(["garmin", "icu"]).default("garmin"),
  load: z.enum(["icu", "garmin"]).default("icu"),
  zones: z.enum(["icu", "garmin"]).default("icu"),
});
export type ConflictPrecedence = z.infer<typeof ConflictPrecedenceSchema>;

export const AppSettingsSchema = z.object({
  syncIntervalHours: z.number().min(1).max(24).default(4),
  lookbackDays: z.number().min(7).max(365).default(90),
  primarySport: z.enum(["All", "Ride", "Run", "Triathlon"]).default("All"),
  unitSystem: z.enum(["metric", "imperial"]).default("metric"),
  dedupTimeWindowSec: z.number().min(30).max(600).default(120),
  dedupTolerancePct: z.number().min(1).max(20).default(5),
  precedence: ConflictPrecedenceSchema,
});
export type AppSettings = z.infer<typeof AppSettingsSchema>;

export function getFormZone(tsb: number | null): {
  label: string;
  zhLabel: string;
  color: string;
} {
  if (tsb === null) return { label: "Unknown", zhLabel: "未知", color: "#94a3b8" };
  if (tsb > 25) return { label: "Transition", zhLabel: "过渡/退训区", color: "#f59e0b" };
  if (tsb > 5) return { label: "Fresh", zhLabel: "充沛/比赛区", color: "#3b82f6" };
  if (tsb >= -10) return { label: "Grey Zone", zhLabel: "维持/灰区", color: "#94a3b8" };
  if (tsb >= -30) return { label: "Optimal", zhLabel: "最优训练区", color: "#10b981" };
  return { label: "High Risk", zhLabel: "高风险过载区", color: "#ef4444" };
}

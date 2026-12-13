import type {
  AppSettings,
  UnifiedActivity,
  UnifiedPlannedWorkout,
} from "@/shared/schemas/domain";

export function mergeActivityPair(
  garmin: UnifiedActivity,
  icu: UnifiedActivity,
  manual = false
): UnifiedActivity {
  const id = `m_${garmin.garminActivityId || garmin.id}_${icu.icuActivityId || icu.id}`;
  return {
    id,
    name: icu.name && icu.name !== "Intervals.icu Activity" ? icu.name : garmin.name,
    garminActivityId: garmin.garminActivityId,
    icuActivityId: icu.icuActivityId,
    mergeStatus: manual ? "MANUAL" : "MERGED",
    manualOverride: manual,
    sportType: icu.sportType !== "Other" ? icu.sportType : garmin.sportType,
    startTimeUtc: icu.startTimeUtc || garmin.startTimeUtc,
    date: icu.date || garmin.date,
    durationSec: icu.durationSec || garmin.durationSec,
    distanceM: icu.distanceM || garmin.distanceM,
    elevationGainM: icu.elevationGainM ?? garmin.elevationGainM,
    // ICU primary load/intensity/decoupling
    icuLoadTss: icu.icuLoadTss ?? garmin.garminLoad,
    garminLoad: garmin.garminLoad,
    intensityFactor: icu.intensityFactor ?? garmin.intensityFactor,
    avgPower: icu.avgPower ?? garmin.avgPower,
    normalizedPower: icu.normalizedPower ?? garmin.normalizedPower,
    avgHr: garmin.avgHr ?? icu.avgHr,
    maxHr: garmin.maxHr ?? icu.maxHr,
    avgCadence: garmin.avgCadence ?? icu.avgCadence,
    avgSpeedMps: icu.avgSpeedMps ?? garmin.avgSpeedMps,
    // Garmin exclusive physiological TE
    aerobicTe: garmin.aerobicTe,
    anaerobicTe: garmin.anaerobicTe,
    // ICU exclusive decoupling & workout match
    decouplingPct: icu.decouplingPct,
    calories: garmin.calories ?? icu.calories,
    matchedWorkoutId: icu.matchedWorkoutId ?? garmin.matchedWorkoutId,
    compliancePct: icu.compliancePct ?? garmin.compliancePct,
    hrZonesSec:
      icu.hrZonesSec.length > 0 ? icu.hrZonesSec : garmin.hrZonesSec,
    powerZonesSec:
      icu.powerZonesSec.length > 0 ? icu.powerZonesSec : garmin.powerZonesSec,
    laps: garmin.laps.length > 0 ? garmin.laps : icu.laps,
    streams: garmin.streams.length > 0 ? garmin.streams : icu.streams,
    rawGarmin: garmin.rawGarmin,
    rawIcu: icu.rawIcu,
  };
}

export function deduplicateActivities(
  garminList: UnifiedActivity[],
  icuList: UnifiedActivity[],
  settings: AppSettings
): UnifiedActivity[] {
  const usedGarmin = new Set<string>();
  const usedIcu = new Set<string>();
  const merged: UnifiedActivity[] = [];

  const timeWindowMs = settings.dedupTimeWindowSec * 1000;
  const tolRatio = settings.dedupTolerancePct / 100;

  // Tier 1: Exact external_id match
  for (const icu of icuList) {
    if (!icu.garminActivityId) continue;
    const match = garminList.find(
      (g) =>
        !usedGarmin.has(g.id) && g.garminActivityId === icu.garminActivityId
    );
    if (match) {
      usedGarmin.add(match.id);
      usedIcu.add(icu.id);
      merged.push(mergeActivityPair(match, icu, false));
    }
  }

  // Tier 2: Spatiotemporal fingerprint fuzzy match
  for (const icu of icuList) {
    if (usedIcu.has(icu.id)) continue;
    const icuStart = Date.parse(icu.startTimeUtc);

    const candidate = garminList.find((g) => {
      if (usedGarmin.has(g.id)) return false;
      if (g.sportType !== icu.sportType) return false;
      const gStart = Date.parse(g.startTimeUtc);
      if (Math.abs(gStart - icuStart) > timeWindowMs) return false;

      const durDiff =
        Math.abs(g.durationSec - icu.durationSec) /
        Math.max(g.durationSec, icu.durationSec, 1);
      const distDiff =
        g.distanceM > 0 && icu.distanceM > 0
          ? Math.abs(g.distanceM - icu.distanceM) /
            Math.max(g.distanceM, icu.distanceM, 1)
          : 0;

      return durDiff <= tolRatio || (g.distanceM > 0 && distDiff <= tolRatio);
    });

    if (candidate) {
      usedGarmin.add(candidate.id);
      usedIcu.add(icu.id);
      merged.push(mergeActivityPair(candidate, icu, false));
    }
  }

  // Remaining unmatched single-source activities
  for (const g of garminList) {
    if (!usedGarmin.has(g.id)) merged.push(g);
  }
  for (const i of icuList) {
    if (!usedIcu.has(i.id)) merged.push(i);
  }

  return merged.sort((a, b) => b.startTimeUtc.localeCompare(a.startTimeUtc));
}

export function matchWorkoutsWithActivities(
  workouts: UnifiedPlannedWorkout[],
  activities: UnifiedActivity[],
  todayIso: string
): { workouts: UnifiedPlannedWorkout[]; activities: UnifiedActivity[] } {
  const actMap = new Map(activities.map((a) => [a.id, { ...a }]));
  const updatedWorkouts: UnifiedPlannedWorkout[] = [];

  for (const w of workouts) {
    let matched = Array.from(actMap.values()).find(
      (a) =>
        a.matchedWorkoutId === w.id ||
        (a.date === w.date &&
          a.sportType === w.sportType &&
          !a.matchedWorkoutId)
    );

    if (matched) {
      const actualLoad = matched.icuLoadTss ?? matched.garminLoad ?? 0;
      const compliance =
        w.plannedLoadTss > 0
          ? Math.round((actualLoad / w.plannedLoadTss) * 100)
          : Math.round((matched.durationSec / Math.max(w.plannedDurationSec, 1)) * 100);

      matched = {
        ...matched,
        matchedWorkoutId: w.id,
        compliancePct: compliance,
      };
      actMap.set(matched.id, matched);

      updatedWorkouts.push({
        ...w,
        matchedActivityId: matched.id,
        compliancePct: compliance,
        status: compliance >= 75 ? "COMPLETED" : "PARTIAL",
      });
    } else {
      updatedWorkouts.push({
        ...w,
        status: w.date < todayIso ? "MISSED" : "PLANNED",
      });
    }
  }

  return {
    workouts: updatedWorkouts,
    activities: Array.from(actMap.values()),
  };
}

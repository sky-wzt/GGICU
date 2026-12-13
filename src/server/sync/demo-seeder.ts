import type {
  ActivityLap,
  ActivityStreamPoint,
  SportType,
  UnifiedActivity,
  UnifiedDailyWellness,
  UnifiedPlannedWorkout,
} from "@/shared/schemas/domain";
import {
  getDb,
  upsertActivitiesBatch,
  upsertWellnessBatch,
  upsertWorkoutsBatch,
} from "@/server/db";
import { matchWorkoutsWithActivities } from "./deduplicator";

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function addDays(base: Date, days: number): string {
  const d = new Date(base);
  d.setDate(d.getDate() + days);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function buildStreamsAndLaps(
  sport: SportType,
  durationSec: number,
  distanceM: number,
  avgPower: number | null,
  avgHr: number,
  avgCadence: number,
  rand: () => number
): { streams: ActivityStreamPoint[]; laps: ActivityLap[] } {
  const points = 90;
  const step = Math.max(1, Math.floor(durationSec / points));
  const streams: ActivityStreamPoint[] = [];
  let alt = 45 + rand() * 30;

  for (let i = 0; i <= points; i++) {
    const frac = i / points;
    const t = Math.min(durationSec, i * step);
    const warmup = frac < 0.12 ? 0.72 + frac * 2.2 : 1;
    const cooldown = frac > 0.9 ? 1 - (frac - 0.9) * 2.5 : 1;
    const intervalWave =
      frac > 0.15 && frac < 0.85 ? Math.sin(frac * Math.PI * 10) * 0.16 : 0;
    const factor = warmup * cooldown * (1 + intervalWave);

    alt += (Math.sin(frac * Math.PI * 4) * 3 + (rand() - 0.48) * 2.5);
    const hr = Math.round(
      Math.max(105, Math.min(192, avgHr * (0.88 + 0.14 * factor) + (rand() - 0.5) * 4))
    );
    const power =
      avgPower !== null
        ? Math.round(Math.max(60, avgPower * factor + (rand() - 0.5) * 22))
        : null;
    const cadence = Math.round(
      Math.max(55, avgCadence + (rand() - 0.5) * 6 + intervalWave * 8)
    );
    const baseSpeed = durationSec > 0 ? distanceM / durationSec : 0;
    const speedMps =
      baseSpeed > 0
        ? Math.round(Math.max(1, baseSpeed * (0.9 + 0.15 * factor)) * 100) / 100
        : null;

    streams.push({
      t,
      power,
      hr,
      cadence,
      altitude: Math.round(alt * 10) / 10,
      speedMps,
    });
  }

  const lapCount = sport === "Strength" ? 4 : Math.min(8, Math.max(4, Math.round(durationSec / 900)));
  const laps: ActivityLap[] = [];
  for (let l = 0; l < lapCount; l++) {
    const lapDur = Math.round(durationSec / lapCount);
    const lapDist = Math.round(distanceM / lapCount);
    const boost = l === 0 || l === lapCount - 1 ? 0.88 : 1.04 + (l % 2 === 0 ? 0.05 : -0.02);
    laps.push({
      lapIndex: l + 1,
      durationSec: lapDur,
      distanceM: lapDist,
      avgPower: avgPower ? Math.round(avgPower * boost) : null,
      avgHr: Math.round(avgHr * (0.94 + (boost - 0.88) * 0.35)),
      avgCadence: Math.round(avgCadence + (l % 2 === 0 ? 2 : -1)),
      avgSpeedMps: lapDur > 0 && lapDist > 0 ? Math.round((lapDist / lapDur) * 100) / 100 : null,
    });
  }

  return { streams, laps };
}

export function seedDemoData(forceReset = false): {
  wellnessCount: number;
  activityCount: number;
  workoutCount: number;
} {
  const db = getDb();
  if (!forceReset) {
    const existing = db
      .prepare("SELECT COUNT(*) as cnt FROM unified_daily_wellness")
      .get() as { cnt: number };
    if (existing.cnt > 0) {
      const aCnt = (
        db.prepare("SELECT COUNT(*) as cnt FROM unified_activities").get() as {
          cnt: number;
        }
      ).cnt;
      const wCnt = (
        db
          .prepare("SELECT COUNT(*) as cnt FROM unified_planned_workouts")
          .get() as { cnt: number }
      ).cnt;
      return {
        wellnessCount: existing.cnt,
        activityCount: aCnt,
        workoutCount: wCnt,
      };
    }
  } else {
    db.exec(`
      DELETE FROM unified_daily_wellness;
      DELETE FROM unified_activities;
      DELETE FROM unified_planned_workouts;
    `);
  }

  const rand = seededRandom(20261213);
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  const todayIso = addDays(today, 0);

  const activities: UnifiedActivity[] = [];
  const workouts: UnifiedPlannedWorkout[] = [];
  const dailyLoadMap = new Map<string, number>();

  const templates: Array<{
    dow: number;
    name: string;
    sport: SportType;
    durMin: number;
    distKm: number;
    load: number;
    np: number | null;
    avgP: number | null;
    hr: number;
    teAer: number;
    teAna: number;
    dsl: string;
  }> = [
    {
      dow: 1,
      name: "核心力量与稳定训练",
      sport: "Strength",
      durMin: 45,
      distKm: 0,
      load: 32,
      np: null,
      avgP: null,
      hr: 118,
      teAer: 2.0,
      teAna: 0.4,
      dsl: "- 10m 热身激活\n- 3x (深蹲 + 硬拉 + 核心平板)\n- 10m 拉伸放松",
    },
    {
      dow: 2,
      name: "阈值间歇 4×8m (98% FTP)",
      sport: "Ride",
      durMin: 75,
      distKm: 38.5,
      load: 86,
      np: 256,
      avgP: 232,
      hr: 162,
      teAer: 4.1,
      teAna: 1.8,
      dsl: "- 15m 65% FTP 热身\n- 4x (8m 98% FTP, 4m 55% FTP)\n- 12m 55% FTP 放松",
    },
    {
      dow: 3,
      name: "Z2 有氧耐力慢跑",
      sport: "Run",
      durMin: 52,
      distKm: 10.2,
      load: 58,
      np: null,
      avgP: null,
      hr: 146,
      teAer: 3.3,
      teAna: 0.3,
      dsl: "- 10m 轻松跑 Z1\n- 35m 稳定有氧 Z2 (配速 5'05/km)\n- 7m 缓跑放松",
    },
    {
      dow: 4,
      name: "Sweet Spot 甜区骑行 3×15m",
      sport: "Ride",
      durMin: 80,
      distKm: 42.0,
      load: 82,
      np: 242,
      avgP: 224,
      hr: 156,
      teAer: 3.8,
      teAna: 0.9,
      dsl: "- 15m 65% FTP 热身\n- 3x (15m 88-92% FTP, 5m 55% FTP)\n- 10m 放松",
    },
    {
      dow: 5,
      name: "恢复慢跑 + 步频冲刺",
      sport: "Run",
      durMin: 38,
      distKm: 7.2,
      load: 38,
      np: null,
      avgP: null,
      hr: 138,
      teAer: 2.6,
      teAna: 0.6,
      dsl: "- 28m 轻松恢复跑 Z1-Z2\n- 4x 20s 加速跑 (Stride)\n- 6m 慢走放松",
    },
    {
      dow: 6,
      name: "周末长距离有氧骑行",
      sport: "Ride",
      durMin: 145,
      distKm: 74.5,
      load: 128,
      np: 218,
      avgP: 198,
      hr: 148,
      teAer: 4.3,
      teAna: 1.1,
      dsl: "- 20m 渐进热身\n- 110m 稳定耐力 Z2 (70-75% FTP)\n- 15m 放松",
    },
    {
      dow: 0,
      name: "有氧节奏跑 14km",
      sport: "Run",
      durMin: 70,
      distKm: 14.0,
      load: 78,
      np: null,
      avgP: null,
      hr: 155,
      teAer: 3.7,
      teAna: 0.7,
      dsl: "- 15m 热身慢跑\n- 45m 马拉松配速有氧节奏\n- 10m 放松",
    },
  ];

  // Generate 89 days history + today + 14 days future planned workouts
  for (let offset = -89; offset <= 14; offset++) {
    const dateStr = addDays(today, offset);
    const dObj = new Date(dateStr + "T08:00:00Z");
    const dow = dObj.getUTCDay();
    const tpl = templates.find((t) => t.dow === dow)!;

    // Every 4th Monday is a complete rest day
    const isRestDay = dow === 1 && Math.abs(offset) % 14 < 3;
    if (isRestDay) continue;

    const plannedLoad = Math.round(tpl.load * (0.92 + rand() * 0.16));
    const plannedDur = Math.round(tpl.durMin * 60 * (0.95 + rand() * 0.1));
    const workoutId = `w_demo_${dateStr}`;

    workouts.push({
      id: workoutId,
      icuEventId: `ev_${dateStr.replace(/-/g, "")}`,
      date: dateStr,
      name: tpl.name,
      sportType: tpl.sport,
      plannedDurationSec: plannedDur,
      plannedLoadTss: plannedLoad,
      descriptionDsl: tpl.dsl,
      status: offset > 0 ? "PLANNED" : "COMPLETED",
      matchedActivityId: null,
      compliancePct: null,
    });

    if (offset > 0) continue;

    // Occasionally miss a past workout (~10% chance, never today or yesterday)
    if (offset < -2 && rand() < 0.1) continue;

    const scale = 0.86 + rand() * 0.28;
    const durationSec = Math.round(plannedDur * scale);
    const distanceM = Math.round(tpl.distKm * 1000 * scale);
    const icuLoad = Math.round(plannedLoad * scale);
    const garminLoad = Math.round(icuLoad * (0.94 + rand() * 0.14));
    const avgPower = tpl.avgP ? Math.round(tpl.avgP * (0.95 + rand() * 0.1)) : null;
    const normalizedPower = tpl.np ? Math.round(tpl.np * (0.95 + rand() * 0.1)) : null;
    const avgHr = Math.round(tpl.hr + (rand() - 0.5) * 8);
    const maxHr = Math.min(194, avgHr + 18 + Math.round(rand() * 10));
    const avgCadence =
      tpl.sport === "Ride"
        ? Math.round(86 + rand() * 8)
        : tpl.sport === "Run"
          ? Math.round(174 + rand() * 8)
          : 0;

    const hrZones = [
      Math.round(durationSec * 0.14),
      Math.round(durationSec * 0.42),
      Math.round(durationSec * 0.24),
      Math.round(durationSec * 0.15),
      Math.round(durationSec * 0.05),
    ];
    const powerZones = avgPower
      ? [
          Math.round(durationSec * 0.12),
          Math.round(durationSec * 0.36),
          Math.round(durationSec * 0.22),
          Math.round(durationSec * 0.16),
          Math.round(durationSec * 0.08),
          Math.round(durationSec * 0.04),
          Math.round(durationSec * 0.02),
        ]
      : [];

    const includeDetailedStreams = offset >= -21;
    const { streams, laps } = includeDetailedStreams
      ? buildStreamsAndLaps(
          tpl.sport,
          durationSec,
          distanceM,
          avgPower,
          avgHr,
          avgCadence || 80,
          rand
        )
      : { streams: [], laps: [] };

    const gId = `178${Math.abs(offset + 200)}${Math.floor(1000 + rand() * 8999)}`;
    const iId = `i${Math.abs(offset + 500)}${Math.floor(1000 + rand() * 8999)}`;

    // Deliberately keep offset === -3 as two unmerged single-source entries for testing manual merge
    if (offset === -3) {
      const startUtc = `${dateStr}T07:15:00Z`;
      activities.push({
        id: `g_${gId}`,
        name: `${tpl.name} (Garmin 设备记录)`,
        garminActivityId: gId,
        icuActivityId: null,
        mergeStatus: "GARMIN_ONLY",
        manualOverride: false,
        sportType: tpl.sport,
        startTimeUtc: startUtc,
        date: dateStr,
        durationSec,
        distanceM,
        elevationGainM: tpl.sport === "Ride" ? 410 : tpl.sport === "Run" ? 85 : 0,
        icuLoadTss: null,
        garminLoad,
        intensityFactor: null,
        avgPower,
        normalizedPower: null,
        avgHr,
        maxHr,
        avgCadence: avgCadence || null,
        avgSpeedMps: durationSec > 0 ? Math.round((distanceM / durationSec) * 100) / 100 : null,
        aerobicTe: tpl.teAer,
        anaerobicTe: tpl.teAna,
        decouplingPct: null,
        calories: Math.round(durationSec * 0.16),
        matchedWorkoutId: null,
        compliancePct: null,
        hrZonesSec: hrZones,
        powerZonesSec: [],
        laps,
        streams,
        rawGarmin: {
          activityId: gId,
          device: "Forerunner 965 / Edge 840",
          aerobicTrainingEffect: tpl.teAer,
          anaerobicTrainingEffect: tpl.teAna,
          activityTrainingLoad: garminLoad,
        },
        rawIcu: null,
      });

      activities.push({
        id: `i_${iId}`,
        name: `${tpl.name} (Zwift → ICU)`,
        garminActivityId: null,
        icuActivityId: iId,
        mergeStatus: "ICU_ONLY",
        manualOverride: false,
        sportType: tpl.sport,
        startTimeUtc: `${dateStr}T07:19:00Z`,
        date: dateStr,
        durationSec: durationSec - 120,
        distanceM: Math.round(distanceM * 0.98),
        elevationGainM: tpl.sport === "Ride" ? 395 : tpl.sport === "Run" ? 80 : 0,
        icuLoadTss: icuLoad,
        garminLoad: null,
        intensityFactor: avgPower ? Math.round((avgPower / 265) * 100) / 100 : 0.81,
        avgPower,
        normalizedPower,
        avgHr: avgHr - 1,
        maxHr,
        avgCadence: avgCadence || null,
        avgSpeedMps: durationSec > 0 ? Math.round((distanceM / durationSec) * 100) / 100 : null,
        aerobicTe: null,
        anaerobicTe: null,
        decouplingPct: Math.round((2.1 + rand() * 3.5) * 10) / 10,
        calories: Math.round(durationSec * 0.155),
        matchedWorkoutId: null,
        compliancePct: null,
        hrZonesSec: hrZones,
        powerZonesSec: powerZones,
        laps: [],
        streams: [],
        rawGarmin: null,
        rawIcu: {
          id: iId,
          source: "ZWIFT",
          icu_training_load: icuLoad,
          icu_weighted_avg_watts: normalizedPower,
          decoupling: 3.4,
        },
      });
      dailyLoadMap.set(dateStr, (dailyLoadMap.get(dateStr) ?? 0) + icuLoad);
      continue;
    }

    const act: UnifiedActivity = {
      id: `m_${gId}_${iId}`,
      name: tpl.name,
      garminActivityId: gId,
      icuActivityId: iId,
      mergeStatus: "MERGED",
      manualOverride: false,
      sportType: tpl.sport,
      startTimeUtc: `${dateStr}T06:45:00Z`,
      date: dateStr,
      durationSec,
      distanceM,
      elevationGainM:
        tpl.sport === "Ride"
          ? Math.round(distanceM * 0.0085)
          : tpl.sport === "Run"
            ? Math.round(distanceM * 0.006)
            : 0,
      icuLoadTss: icuLoad,
      garminLoad,
      intensityFactor: normalizedPower
        ? Math.round((normalizedPower / 268) * 100) / 100
        : Math.round((0.72 + rand() * 0.18) * 100) / 100,
      avgPower,
      normalizedPower,
      avgHr,
      maxHr,
      avgCadence: avgCadence || null,
      avgSpeedMps:
        durationSec > 0 && distanceM > 0
          ? Math.round((distanceM / durationSec) * 100) / 100
          : null,
      aerobicTe: Math.round((tpl.teAer + (rand() - 0.5) * 0.4) * 10) / 10,
      anaerobicTe: Math.round(Math.max(0, tpl.teAna + (rand() - 0.5) * 0.3) * 10) / 10,
      decouplingPct: Math.round((1.5 + rand() * 5.2) * 10) / 10,
      calories: Math.round(durationSec * (tpl.sport === "Strength" ? 0.1 : 0.165)),
      matchedWorkoutId: null,
      compliancePct: null,
      hrZonesSec: hrZones,
      powerZonesSec: powerZones,
      laps,
      streams,
      rawGarmin: {
        activityId: gId,
        activityName: tpl.name,
        device: tpl.sport === "Ride" ? "Garmin Edge 840" : "Garmin Forerunner 965",
        activityTrainingLoad: garminLoad,
        aerobicTrainingEffect: tpl.teAer,
        anaerobicTrainingEffect: tpl.teAna,
        averageHR: avgHr,
        vo2MaxValue: 57,
      },
      rawIcu: {
        id: iId,
        external_id: gId,
        name: tpl.name,
        icu_training_load: icuLoad,
        icu_weighted_avg_watts: normalizedPower,
        icu_intensity: normalizedPower ? Math.round((normalizedPower / 268) * 100) : 78,
        decoupling: Math.round((1.5 + rand() * 4.5) * 10) / 10,
      },
    };

    activities.push(act);
    dailyLoadMap.set(dateStr, (dailyLoadMap.get(dateStr) ?? 0) + icuLoad);
  }

  // Match workouts with activities
  const matched = matchWorkoutsWithActivities(workouts, activities, todayIso);

  // Build 90 days of daily wellness using real CTL/ATL EWMA math
  let ctl = 52;
  let atl = 50;
  let eFtp = 258;
  let vo2Max = 55.2;
  const wellness: UnifiedDailyWellness[] = [];

  for (let offset = -89; offset <= 0; offset++) {
    const dateStr = addDays(today, offset);
    const load = dailyLoadMap.get(dateStr) ?? 0;
    const prevCtl = ctl;
    ctl = ctl + (load - ctl) / 42;
    atl = atl + (load - atl) / 7;
    const tsb = ctl - atl;
    const rampRate = (ctl - prevCtl) * 7;

    if (offset % 15 === 0 && offset > -80) {
      eFtp = Math.min(278, eFtp + (rand() > 0.3 ? 2 : 0));
      vo2Max = Math.round(Math.min(59.5, vo2Max + (rand() > 0.35 ? 0.3 : 0)) * 10) / 10;
    }

    const fatiguePenalty = Math.max(0, -tsb - 12) * 0.45;
    const hrvMs = Math.round((64 - fatiguePenalty + (rand() - 0.5) * 10) * 10) / 10;
    const hrvStatus =
      hrvMs >= 56 && hrvMs <= 74
        ? "Balanced"
        : hrvMs >= 50
          ? "Unbalanced"
          : "Low";

    const sleepDurationSec = Math.round((6.6 + rand() * 1.6) * 3600);
    const sleepDeepSec = Math.round(sleepDurationSec * (0.17 + rand() * 0.06));
    const sleepRemSec = Math.round(sleepDurationSec * (0.2 + rand() * 0.06));
    const sleepAwakeSec = Math.round(sleepDurationSec * (0.04 + rand() * 0.03));
    const sleepLightSec = Math.max(
      0,
      sleepDurationSec - sleepDeepSec - sleepRemSec - sleepAwakeSec
    );
    const sleepScore = Math.round(
      Math.max(58, Math.min(96, 72 + (sleepDurationSec / 3600 - 6.8) * 11 - fatiguePenalty * 0.4))
    );

    const bbHigh = Math.round(Math.max(62, Math.min(100, sleepScore + 6 + (rand() - 0.5) * 8)));
    const bbLow = Math.round(Math.max(8, Math.min(45, 32 - load * 0.14 + (rand() - 0.5) * 8)));
    const stressAvg = Math.round(Math.max(15, Math.min(54, 24 + fatiguePenalty * 0.8 + (rand() - 0.5) * 8)));
    const readiness = Math.round(
      Math.max(28, Math.min(98, sleepScore * 0.55 + bbHigh * 0.35 - fatiguePenalty * 0.6))
    );
    const restingHr = Math.round(47 + fatiguePenalty * 0.25 + (rand() - 0.5) * 3);

    const loadRatio = Math.round((atl / Math.max(ctl, 1)) * 100) / 100;
    const garminStatus =
      tsb < -24
        ? "Overreaching"
        : tsb > 12
          ? "Recovery"
          : rampRate >= 1.5
            ? "Productive"
            : rampRate >= -0.5
              ? "Maintaining"
              : "Unproductive";

    wellness.push({
      date: dateStr,
      sleepScore,
      sleepDurationSec,
      sleepDeepSec,
      sleepRemSec,
      sleepLightSec,
      sleepAwakeSec,
      bodyBatteryHigh: bbHigh,
      bodyBatteryLow: bbLow,
      stressAvg,
      trainingReadiness: readiness,
      hrvMs,
      hrvBaselineLow: 56,
      hrvBaselineHigh: 73,
      hrvStatus,
      restingHr,
      vo2Max,
      garminTrainingStatus: garminStatus,
      garminLoadLowAerobic: Math.round(820 + (rand() - 0.5) * 90),
      garminLoadHighAerobic: Math.round(640 + (rand() - 0.5) * 110),
      garminLoadAnaerobic: Math.round(210 + (rand() - 0.5) * 55),
      garminLoadRatio: loadRatio,
      ctlFitness: Math.round(ctl * 10) / 10,
      atlFatigue: Math.round(atl * 10) / 10,
      tsbForm: Math.round(tsb * 10) / 10,
      rampRate: Math.round(rampRate * 10) / 10,
      eFtp,
      lthr: 169,
      subjectiveFeel: tsb < -18 ? 4 : tsb < -8 ? 3 : 2,
      subjectiveSoreness: load > 90 ? 3 : 2,
      subjectiveFatigue: tsb < -15 ? 4 : 2,
      subjectiveMood: readiness > 75 ? 1 : 2,
      sources: ["garmin", "icu"],
    });
  }

  upsertWellnessBatch(wellness);
  upsertActivitiesBatch(matched.activities);
  upsertWorkoutsBatch(matched.workouts);

  const nowIso = new Date().toISOString();
  db.prepare(
    `INSERT INTO sync_state (provider, mode, last_synced_at, status, last_error)
     VALUES ('garmin', 'demo', ?, 'healthy', NULL)
     ON CONFLICT(provider) DO UPDATE SET last_synced_at = excluded.last_synced_at, status = 'healthy', last_error = NULL`
  ).run(nowIso);
  db.prepare(
    `INSERT INTO sync_state (provider, mode, last_synced_at, status, last_error)
     VALUES ('icu', 'demo', ?, 'healthy', NULL)
     ON CONFLICT(provider) DO UPDATE SET last_synced_at = excluded.last_synced_at, status = 'healthy', last_error = NULL`
  ).run(nowIso);

  return {
    wellnessCount: wellness.length,
    activityCount: matched.activities.length,
    workoutCount: matched.workouts.length,
  };
}

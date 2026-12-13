import { NextRequest, NextResponse } from "next/server";
import { getDb, mapActivityRow, mapWellnessRow } from "@/server/db";
import { ensureInitialized } from "@/server/sync/orchestrator";

export async function GET(req: NextRequest) {
  ensureInitialized();
  const db = getDb();

  const yearRows = db
    .prepare(
      `SELECT DISTINCT substr(date, 1, 4) as y FROM unified_activities ORDER BY y DESC`
    )
    .all() as Array<{ y: string }>;

  const availableYears = yearRows.map((r) => r.y).filter(Boolean);
  const currentYear = String(new Date().getFullYear());
  const selectedYear =
    req.nextUrl.searchParams.get("year") ||
    (availableYears.includes(currentYear)
      ? currentYear
      : availableYears[0] || currentYear);

  const actRows = db
    .prepare(
      `SELECT * FROM unified_activities WHERE date LIKE ? ORDER BY date ASC`
    )
    .all(`${selectedYear}-%`) as Array<Record<string, unknown>>;

  const activities = actRows.map((r) => mapActivityRow(r, false));

  const wellRows = db
    .prepare(
      `SELECT * FROM unified_daily_wellness WHERE date LIKE ? ORDER BY date ASC`
    )
    .all(`${selectedYear}-%`) as Array<Record<string, unknown>>;

  const wellness = wellRows.map(mapWellnessRow);

  // Totals & active days & longest streak
  let totalDurationSec = 0;
  let totalDistanceM = 0;
  let totalElevationM = 0;
  let totalLoadTss = 0;
  let totalCalories = 0;

  const activeDateSet = new Set<string>();
  const dailyLoadMap = new Map<string, number>();

  const monthly = Array.from({ length: 12 }, (_, idx) => ({
    month: `${idx + 1}月`,
    count: 0,
    durationHours: 0,
    distanceKm: 0,
    elevationM: 0,
    loadTss: 0,
  }));

  const sportMap = new Map<
    string,
    { sport: string; count: number; durationSec: number; distanceM: number; loadTss: number }
  >();

  const hrZonesSec = [0, 0, 0, 0, 0, 0, 0];
  const powerZonesSec = [0, 0, 0, 0, 0, 0, 0];

  let longestDistance: (typeof activities)[number] | null = null;
  let longestDuration: (typeof activities)[number] | null = null;
  let highestLoad: (typeof activities)[number] | null = null;
  let biggestClimb: (typeof activities)[number] | null = null;
  let highestNp: (typeof activities)[number] | null = null;

  for (const a of activities) {
    totalDurationSec += a.durationSec;
    totalDistanceM += a.distanceM;
    totalElevationM += a.elevationGainM ?? 0;
    const load = a.icuLoadTss ?? a.garminLoad ?? 0;
    totalLoadTss += load;
    totalCalories += a.calories ?? 0;

    activeDateSet.add(a.date);
    dailyLoadMap.set(a.date, (dailyLoadMap.get(a.date) ?? 0) + load);

    const monthIdx = Math.max(0, Math.min(11, Number(a.date.slice(5, 7)) - 1));
    monthly[monthIdx].count += 1;
    monthly[monthIdx].durationHours += a.durationSec / 3600;
    monthly[monthIdx].distanceKm += a.distanceM / 1000;
    monthly[monthIdx].elevationM += a.elevationGainM ?? 0;
    monthly[monthIdx].loadTss += load;

    const sp = sportMap.get(a.sportType) ?? {
      sport: a.sportType,
      count: 0,
      durationSec: 0,
      distanceM: 0,
      loadTss: 0,
    };
    sp.count += 1;
    sp.durationSec += a.durationSec;
    sp.distanceM += a.distanceM;
    sp.loadTss += load;
    sportMap.set(a.sportType, sp);

    a.hrZonesSec.forEach((sec, idx) => {
      if (idx < hrZonesSec.length) hrZonesSec[idx] += sec;
    });
    a.powerZonesSec.forEach((sec, idx) => {
      if (idx < powerZonesSec.length) powerZonesSec[idx] += sec;
    });

    if (!longestDistance || a.distanceM > longestDistance.distanceM) {
      longestDistance = a;
    }
    if (!longestDuration || a.durationSec > longestDuration.durationSec) {
      longestDuration = a;
    }
    if (!highestLoad || load > (highestLoad.icuLoadTss ?? highestLoad.garminLoad ?? 0)) {
      highestLoad = a;
    }
    if (
      (a.elevationGainM ?? 0) > 0 &&
      (!biggestClimb || (a.elevationGainM ?? 0) > (biggestClimb.elevationGainM ?? 0))
    ) {
      biggestClimb = a;
    }
    if (
      (a.normalizedPower ?? 0) > 0 &&
      (!highestNp || (a.normalizedPower ?? 0) > (highestNp.normalizedPower ?? 0))
    ) {
      highestNp = a;
    }
  }

  // Compute longest consecutive training days streak
  const sortedDates = Array.from(activeDateSet).sort();
  let longestStreak = 0;
  let currentStreak = 0;
  let prevTime: number | null = null;
  for (const d of sortedDates) {
    const t = Date.parse(d + "T12:00:00Z");
    if (prevTime !== null && Math.round((t - prevTime) / 86400000) === 1) {
      currentStreak += 1;
    } else {
      currentStreak = 1;
    }
    if (currentStreak > longestStreak) longestStreak = currentStreak;
    prevTime = t;
  }

  // Round monthly values
  const monthlyRounded = monthly.map((m) => ({
    ...m,
    durationHours: Math.round(m.durationHours * 10) / 10,
    distanceKm: Math.round(m.distanceKm * 10) / 10,
    elevationM: Math.round(m.elevationM),
    loadTss: Math.round(m.loadTss),
  }));

  // Wellness & Fitness annual averages/peaks
  const avgOf = (vals: Array<number | null>): number | null => {
    const valid = vals.filter((v): v is number => v !== null && v > 0);
    if (valid.length === 0) return null;
    return Math.round((valid.reduce((s, n) => s + n, 0) / valid.length) * 10) / 10;
  };
  const maxOf = (vals: Array<number | null>): number | null => {
    const valid = vals.filter((v): v is number => v !== null && v > 0);
    if (valid.length === 0) return null;
    return Math.round(Math.max(...valid) * 10) / 10;
  };

  const fitnessWellness = {
    peakCtl: maxOf(wellness.map((w) => w.ctlFitness)),
    latestCtl: wellness[wellness.length - 1]?.ctlFitness ?? null,
    peakEftp: maxOf(wellness.map((w) => w.eFtp)),
    peakVo2Max: maxOf(wellness.map((w) => w.vo2Max)),
    avgHrv: avgOf(wellness.map((w) => w.hrvMs)),
    avgRestingHr: avgOf(wellness.map((w) => w.restingHr)),
    avgSleepHours: avgOf(
      wellness.map((w) =>
        w.sleepDurationSec ? w.sleepDurationSec / 3600 : null
      )
    ),
    avgSleepScore: avgOf(wellness.map((w) => w.sleepScore)),
    avgBodyBatteryHigh: avgOf(wellness.map((w) => w.bodyBatteryHigh)),
    wellnessDaysTracked: wellness.length,
  };

  // Heatmap entries [YYYY-MM-DD, load]
  const heatmap: Array<[string, number]> = Array.from(dailyLoadMap.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([date, load]) => [date, Math.round(load)]);

  const pickHighlight = (a: (typeof activities)[number] | null) =>
    a
      ? {
          id: a.id,
          name: a.name,
          date: a.date,
          sportType: a.sportType,
          distanceM: a.distanceM,
          durationSec: a.durationSec,
          elevationGainM: a.elevationGainM,
          loadTss: a.icuLoadTss ?? a.garminLoad,
          normalizedPower: a.normalizedPower,
        }
      : null;

  return NextResponse.json({
    year: selectedYear,
    availableYears,
    summary: {
      totalActivities: activities.length,
      activeDays: activeDateSet.size,
      longestStreak,
      totalDurationSec,
      totalDistanceKm: Math.round((totalDistanceM / 1000) * 10) / 10,
      totalElevationM: Math.round(totalElevationM),
      totalLoadTss: Math.round(totalLoadTss),
      totalCalories: Math.round(totalCalories),
      everestsClimbed: Math.round((totalElevationM / 8848.86) * 100) / 100,
    },
    monthly: monthlyRounded,
    sports: Array.from(sportMap.values()).sort((a, b) => b.loadTss - a.loadTss),
    heatmap,
    zones: {
      hrHours: hrZonesSec.map((s) => Math.round((s / 3600) * 10) / 10),
      powerHours: powerZonesSec.map((s) => Math.round((s / 3600) * 10) / 10),
    },
    highlights: {
      longestDistance: pickHighlight(longestDistance),
      longestDuration: pickHighlight(longestDuration),
      highestLoad: pickHighlight(highestLoad),
      biggestClimb: pickHighlight(biggestClimb),
      highestNp: pickHighlight(highestNp),
    },
    fitnessWellness,
  });
}

import { NextRequest, NextResponse } from "next/server";
import {
  getDb,
  getProviderStatuses,
  mapActivityRow,
  mapWellnessRow,
  mapWorkoutRow,
} from "@/server/db";
import { ensureInitialized } from "@/server/sync/orchestrator";

function buildPmcForecast(
  latestCtl: number,
  latestAtl: number,
  latestDate: string,
  futureWorkouts: Array<{ date: string; plannedLoadTss: number }>
) {
  const byDate = new Map<string, number>();
  for (const w of futureWorkouts) {
    byDate.set(w.date, (byDate.get(w.date) ?? 0) + w.plannedLoadTss);
  }
  const forecast: Array<{
    date: string;
    ctlFitness: number;
    atlFatigue: number;
    tsbForm: number;
    plannedLoad: number;
  }> = [];

  let ctl = latestCtl;
  let atl = latestAtl;
  const start = new Date(latestDate + "T12:00:00Z");

  for (let i = 1; i <= 14; i++) {
    const d = new Date(start);
    d.setUTCDate(d.getUTCDate() + i);
    const dateStr = d.toISOString().slice(0, 10);
    const load = byDate.get(dateStr) ?? 0;
    ctl = ctl + (load - ctl) / 42;
    atl = atl + (load - atl) / 7;
    const tsb = ctl - atl;
    forecast.push({
      date: dateStr,
      ctlFitness: Math.round(ctl * 10) / 10,
      atlFatigue: Math.round(atl * 10) / 10,
      tsbForm: Math.round(tsb * 10) / 10,
      plannedLoad: load,
    });
  }
  return forecast;
}

export async function GET(req: NextRequest) {
  ensureInitialized();
  const db = getDb();
  const rangeDays = Math.min(
    365,
    Math.max(7, Number(req.nextUrl.searchParams.get("days") || 30))
  );
  const sport = req.nextUrl.searchParams.get("sport") || "All";

  const wellnessRows = db
    .prepare(
      `SELECT * FROM unified_daily_wellness ORDER BY date DESC LIMIT ?`
    )
    .all(rangeDays) as Array<Record<string, unknown>>;
  const wellness = wellnessRows.map(mapWellnessRow).reverse();
  const latest = wellness[wellness.length - 1] ?? null;

  const todayIso = latest?.date ?? new Date().toISOString().slice(0, 10);

  const todayWorkouts = (
    db
      .prepare(`SELECT * FROM unified_planned_workouts WHERE date = ?`)
      .all(todayIso) as Array<Record<string, unknown>>
  ).map(mapWorkoutRow);

  const futureWorkouts = (
    db
      .prepare(
        `SELECT * FROM unified_planned_workouts WHERE date > ? ORDER BY date ASC LIMIT 28`
      )
      .all(todayIso) as Array<Record<string, unknown>>
  ).map(mapWorkoutRow);

  const actQuery =
    sport !== "All"
      ? db
          .prepare(
            `SELECT * FROM unified_activities WHERE sport_type = ? ORDER BY start_time_utc DESC LIMIT 8`
          )
          .all(sport)
      : db
          .prepare(
            `SELECT * FROM unified_activities ORDER BY start_time_utc DESC LIMIT 8`
          )
          .all();

  const recentActivities = (actQuery as Array<Record<string, unknown>>).map(
    (r) => mapActivityRow(r, false)
  );

  const forecast =
    latest && latest.ctlFitness !== null && latest.atlFatigue !== null
      ? buildPmcForecast(
          latest.ctlFitness,
          latest.atlFatigue,
          latest.date,
          futureWorkouts
        )
      : [];

  return NextResponse.json({
    today: latest,
    todayWorkout: todayWorkouts[0] ?? null,
    wellnessSeries: wellness,
    pmcForecast: forecast,
    recentActivities,
    providers: getProviderStatuses(),
  });
}

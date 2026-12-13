import { NextRequest, NextResponse } from "next/server";
import {
  getDb,
  mapActivityRow,
  mapWellnessRow,
  mapWorkoutRow,
} from "@/server/db";
import { ensureInitialized } from "@/server/sync/orchestrator";

function getIsoWeekKey(dateStr: string): string {
  const d = new Date(dateStr + "T12:00:00Z");
  const day = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() - day + 1);
  return d.toISOString().slice(0, 10);
}

export async function GET(req: NextRequest) {
  ensureInitialized();
  const db = getDb();
  const days = Math.min(
    365,
    Math.max(14, Number(req.nextUrl.searchParams.get("days") || 90))
  );
  const sport = req.nextUrl.searchParams.get("sport") || "All";

  const wellnessRows = db
    .prepare(`SELECT * FROM unified_daily_wellness ORDER BY date DESC LIMIT ?`)
    .all(days) as Array<Record<string, unknown>>;
  const wellness = wellnessRows.map(mapWellnessRow).reverse();
  const latest = wellness[wellness.length - 1] ?? null;
  const oldestDate = wellness[0]?.date ?? "2020-01-01";
  const todayIso = latest?.date ?? new Date().toISOString().slice(0, 10);

  const futureWorkouts = (
    db
      .prepare(
        `SELECT * FROM unified_planned_workouts WHERE date > ? ORDER BY date ASC LIMIT 28`
      )
      .all(todayIso) as Array<Record<string, unknown>>
  ).map(mapWorkoutRow);

  // 14-day forecast
  const forecast: Array<{
    date: string;
    ctlFitness: number;
    atlFatigue: number;
    tsbForm: number;
    plannedLoad: number;
  }> = [];

  if (latest && latest.ctlFitness !== null && latest.atlFatigue !== null) {
    const byDate = new Map<string, number>();
    for (const w of futureWorkouts) {
      byDate.set(w.date, (byDate.get(w.date) ?? 0) + w.plannedLoadTss);
    }
    let ctl = latest.ctlFitness;
    let atl = latest.atlFatigue;
    const start = new Date(todayIso + "T12:00:00Z");
    for (let i = 1; i <= 14; i++) {
      const d = new Date(start);
      d.setUTCDate(d.getUTCDate() + i);
      const dateStr = d.toISOString().slice(0, 10);
      const load = byDate.get(dateStr) ?? 0;
      ctl = ctl + (load - ctl) / 42;
      atl = atl + (load - atl) / 7;
      forecast.push({
        date: dateStr,
        ctlFitness: Math.round(ctl * 10) / 10,
        atlFatigue: Math.round(atl * 10) / 10,
        tsbForm: Math.round((ctl - atl) * 10) / 10,
        plannedLoad: load,
      });
    }
  }

  // Weekly Time-in-Zones aggregation
  const actRows = (
    sport !== "All"
      ? db
          .prepare(
            `SELECT * FROM unified_activities WHERE date >= ? AND sport_type = ? ORDER BY date ASC`
          )
          .all(oldestDate, sport)
      : db
          .prepare(
            `SELECT * FROM unified_activities WHERE date >= ? ORDER BY date ASC`
          )
          .all(oldestDate)
  ) as Array<Record<string, unknown>>;

  const activities = actRows.map((r) => mapActivityRow(r, false));
  const weeklyMap = new Map<
    string,
    {
      weekStart: string;
      totalLoad: number;
      hrZonesMin: number[];
      powerZonesMin: number[];
    }
  >();

  for (const a of activities) {
    const wk = getIsoWeekKey(a.date);
    const entry = weeklyMap.get(wk) ?? {
      weekStart: wk,
      totalLoad: 0,
      hrZonesMin: [0, 0, 0, 0, 0],
      powerZonesMin: [0, 0, 0, 0, 0, 0, 0],
    };
    entry.totalLoad += a.icuLoadTss ?? a.garminLoad ?? 0;
    a.hrZonesSec.forEach((sec, idx) => {
      if (idx < 5) entry.hrZonesMin[idx] += Math.round(sec / 60);
    });
    a.powerZonesSec.forEach((sec, idx) => {
      if (idx < 7) entry.powerZonesMin[idx] += Math.round(sec / 60);
    });
    weeklyMap.set(wk, entry);
  }

  return NextResponse.json({
    latest,
    wellnessSeries: wellness,
    forecast,
    weeklyZones: Array.from(weeklyMap.values()).slice(-10),
  });
}

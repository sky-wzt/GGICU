import { NextRequest, NextResponse } from "next/server";
import {
  getDb,
  mapActivityRow,
  mapWellnessRow,
  mapWorkoutRow,
} from "@/server/db";
import { ensureInitialized } from "@/server/sync/orchestrator";

export async function GET(req: NextRequest) {
  ensureInitialized();
  const db = getDb();

  const monthParam =
    req.nextUrl.searchParams.get("month") ||
    new Date().toISOString().slice(0, 7); // YYYY-MM

  const [yearStr, monStr] = monthParam.split("-");
  const year = Number(yearStr) || new Date().getFullYear();
  const month = Number(monStr) || new Date().getMonth() + 1;

  // Build full calendar grid (Monday-first) covering the month
  const firstDay = new Date(Date.UTC(year, month - 1, 1));
  const lastDay = new Date(Date.UTC(year, month, 0));

  const startDow = firstDay.getUTCDay() || 7; // 1=Mon .. 7=Sun
  const gridStart = new Date(firstDay);
  gridStart.setUTCDate(firstDay.getUTCDate() - (startDow - 1));

  const endDow = lastDay.getUTCDay() || 7;
  const gridEnd = new Date(lastDay);
  gridEnd.setUTCDate(lastDay.getUTCDate() + (7 - endDow));

  const startIso = gridStart.toISOString().slice(0, 10);
  const endIso = gridEnd.toISOString().slice(0, 10);

  const wellnessList = (
    db
      .prepare(
        `SELECT * FROM unified_daily_wellness WHERE date >= ? AND date <= ? ORDER BY date ASC`
      )
      .all(startIso, endIso) as Array<Record<string, unknown>>
  ).map(mapWellnessRow);

  const activityList = (
    db
      .prepare(
        `SELECT * FROM unified_activities WHERE date >= ? AND date <= ? ORDER BY start_time_utc ASC`
      )
      .all(startIso, endIso) as Array<Record<string, unknown>>
  ).map((r) => mapActivityRow(r, false));

  const workoutList = (
    db
      .prepare(
        `SELECT * FROM unified_planned_workouts WHERE date >= ? AND date <= ? ORDER BY date ASC`
      )
      .all(startIso, endIso) as Array<Record<string, unknown>>
  ).map(mapWorkoutRow);

  const wellnessByDate = new Map(wellnessList.map((w) => [w.date, w]));
  const actsByDate = new Map<string, typeof activityList>();
  for (const a of activityList) {
    const arr = actsByDate.get(a.date) ?? [];
    arr.push(a);
    actsByDate.set(a.date, arr);
  }
  const workoutsByDate = new Map<string, typeof workoutList>();
  for (const w of workoutList) {
    const arr = workoutsByDate.get(w.date) ?? [];
    arr.push(w);
    workoutsByDate.set(w.date, arr);
  }

  const weeks: Array<{
    weekStart: string;
    days: Array<{
      date: string;
      inMonth: boolean;
      wellness: (typeof wellnessList)[number] | null;
      workouts: typeof workoutList;
      activities: typeof activityList;
    }>;
    summary: {
      plannedLoad: number;
      actualLoad: number;
      totalDurationSec: number;
      totalDistanceM: number;
      endCtl: number | null;
      endTsb: number | null;
    };
  }> = [];

  const cursor = new Date(gridStart);
  while (cursor <= gridEnd) {
    const weekStart = cursor.toISOString().slice(0, 10);
    const days = [];
    let plannedLoad = 0;
    let actualLoad = 0;
    let totalDurationSec = 0;
    let totalDistanceM = 0;
    let endCtl: number | null = null;
    let endTsb: number | null = null;

    for (let i = 0; i < 7; i++) {
      const dateIso = cursor.toISOString().slice(0, 10);
      const w = wellnessByDate.get(dateIso) ?? null;
      const dayWorkouts = workoutsByDate.get(dateIso) ?? [];
      const dayActs = actsByDate.get(dateIso) ?? [];

      for (const wk of dayWorkouts) plannedLoad += wk.plannedLoadTss;
      for (const a of dayActs) {
        actualLoad += a.icuLoadTss ?? a.garminLoad ?? 0;
        totalDurationSec += a.durationSec;
        totalDistanceM += a.distanceM;
      }
      if (w?.ctlFitness !== null && w?.ctlFitness !== undefined) {
        endCtl = w.ctlFitness;
        endTsb = w.tsbForm;
      }

      days.push({
        date: dateIso,
        inMonth: dateIso.startsWith(monthParam),
        wellness: w,
        workouts: dayWorkouts,
        activities: dayActs,
      });

      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }

    weeks.push({
      weekStart,
      days,
      summary: {
        plannedLoad: Math.round(plannedLoad),
        actualLoad: Math.round(actualLoad),
        totalDurationSec,
        totalDistanceM: Math.round(totalDistanceM),
        endCtl,
        endTsb,
      },
    });
  }

  return NextResponse.json({
    month: monthParam,
    weeks,
  });
}

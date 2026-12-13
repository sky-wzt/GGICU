import { NextRequest, NextResponse } from "next/server";
import { getDb, mapWellnessRow } from "@/server/db";
import { ensureInitialized } from "@/server/sync/orchestrator";

export async function GET(req: NextRequest) {
  ensureInitialized();
  const db = getDb();
  const days = Math.min(
    180,
    Math.max(7, Number(req.nextUrl.searchParams.get("days") || 30))
  );

  const rows = db
    .prepare(`SELECT * FROM unified_daily_wellness ORDER BY date DESC LIMIT ?`)
    .all(days) as Array<Record<string, unknown>>;
  const series = rows.map(mapWellnessRow).reverse();
  const latest = series[series.length - 1] ?? null;

  // Compute 7-day rolling HRV average and overload risk alerts
  const enriched = series.map((item, idx) => {
    const window = series.slice(Math.max(0, idx - 6), idx + 1);
    const hrvVals = window
      .map((w) => w.hrvMs)
      .filter((v): v is number => v !== null);
    const hrv7dAvg =
      hrvVals.length > 0
        ? Math.round(
            (hrvVals.reduce((s, n) => s + n, 0) / hrvVals.length) * 10
          ) / 10
        : null;

    // Detect mismatch: subjective feel good (<=2) but objective HRV below baseline or high stress
    const objectiveWarning =
      (item.hrvMs !== null &&
        item.hrvBaselineLow !== null &&
        item.hrvMs < item.hrvBaselineLow) ||
      (item.stressAvg !== null && item.stressAvg >= 38);
    const hiddenFatigueAlert =
      objectiveWarning &&
      item.subjectiveFeel !== null &&
      item.subjectiveFeel <= 2;

    return {
      ...item,
      hrv7dAvg,
      hiddenFatigueAlert,
    };
  });

  return NextResponse.json({
    latest,
    series: enriched,
  });
}

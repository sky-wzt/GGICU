import { NextRequest, NextResponse } from "next/server";
import { getDb, mapActivityRow, upsertActivitiesBatch } from "@/server/db";
import { mergeActivityPair } from "@/server/sync/deduplicator";
import { ensureInitialized } from "@/server/sync/orchestrator";

export async function GET(req: NextRequest) {
  ensureInitialized();
  const db = getDb();
  const sport = req.nextUrl.searchParams.get("sport") || "All";
  const mergeStatus = req.nextUrl.searchParams.get("mergeStatus") || "All";
  const daysParam = req.nextUrl.searchParams.get("days") || "all";

  const conditions: string[] = [];
  const params: Array<string | number> = [];

  if (daysParam !== "all" && daysParam !== "0") {
    const days = Math.max(1, Number(daysParam) || 90);
    const cutoff = new Date();
    cutoff.setDate(cutoff.getDate() - days);
    const cutoffIso = cutoff.toISOString().slice(0, 10);
    conditions.push("date >= ?");
    params.push(cutoffIso);
  }

  if (sport !== "All") {
    conditions.push("sport_type = ?");
    params.push(sport);
  }
  if (mergeStatus !== "All") {
    conditions.push("merge_status = ?");
    params.push(mergeStatus);
  }

  const whereClause =
    conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

  const rows = db
    .prepare(
      `SELECT * FROM unified_activities ${whereClause} ORDER BY start_time_utc DESC`
    )
    .all(...params) as Array<Record<string, unknown>>;

  const activities = rows.map((r) => mapActivityRow(r, false));
  const summary = {
    total: activities.length,
    merged: activities.filter(
      (a) => a.mergeStatus === "MERGED" || a.mergeStatus === "MANUAL"
    ).length,
    garminOnly: activities.filter((a) => a.mergeStatus === "GARMIN_ONLY").length,
    icuOnly: activities.filter((a) => a.mergeStatus === "ICU_ONLY").length,
  };

  return NextResponse.json({ activities, summary });
}

export async function POST(req: NextRequest) {
  ensureInitialized();
  const db = getDb();
  const body = (await req.json()) as {
    action: "merge" | "split";
    ids?: string[];
    id?: string;
  };

  if (body.action === "merge" && body.ids && body.ids.length === 2) {
    const [idA, idB] = body.ids;
    const rowA = db
      .prepare("SELECT * FROM unified_activities WHERE id = ?")
      .get(idA) as Record<string, unknown> | undefined;
    const rowB = db
      .prepare("SELECT * FROM unified_activities WHERE id = ?")
      .get(idB) as Record<string, unknown> | undefined;

    if (!rowA || !rowB) {
      return NextResponse.json(
        { error: "未找到待合并的活动记录" },
        { status: 404 }
      );
    }

    const actA = mapActivityRow(rowA, true);
    const actB = mapActivityRow(rowB, true);

    const garminAct =
      actA.mergeStatus === "GARMIN_ONLY" || actA.garminActivityId ? actA : actB;
    const icuAct = garminAct.id === actA.id ? actB : actA;

    const merged = mergeActivityPair(garminAct, icuAct, true);
    db.prepare("DELETE FROM unified_activities WHERE id IN (?, ?)").run(
      idA,
      idB
    );
    upsertActivitiesBatch([merged]);

    return NextResponse.json({ ok: true, merged });
  }

  if (body.action === "split" && body.id) {
    const row = db
      .prepare("SELECT * FROM unified_activities WHERE id = ?")
      .get(body.id) as Record<string, unknown> | undefined;
    if (!row) {
      return NextResponse.json({ error: "未找到活动记录" }, { status: 404 });
    }
    const act = mapActivityRow(row, true);
    if (!act.garminActivityId || !act.icuActivityId) {
      return NextResponse.json(
        { error: "该活动不是双源合并记录，无法拆分" },
        { status: 400 }
      );
    }

    const gSplit = {
      ...act,
      id: `g_${act.garminActivityId}`,
      name: `${act.name} (Garmin)`,
      icuActivityId: null,
      mergeStatus: "GARMIN_ONLY" as const,
      manualOverride: true,
      icuLoadTss: null,
      intensityFactor: null,
      decouplingPct: null,
      rawIcu: null,
    };
    const iSplit = {
      ...act,
      id: `i_${act.icuActivityId}`,
      name: `${act.name} (ICU)`,
      garminActivityId: null,
      mergeStatus: "ICU_ONLY" as const,
      manualOverride: true,
      garminLoad: null,
      aerobicTe: null,
      anaerobicTe: null,
      rawGarmin: null,
    };

    db.prepare("DELETE FROM unified_activities WHERE id = ?").run(body.id);
    upsertActivitiesBatch([gSplit, iSplit]);

    return NextResponse.json({ ok: true, split: [gSplit, iSplit] });
  }

  return NextResponse.json({ error: "不支持的操作参数" }, { status: 400 });
}

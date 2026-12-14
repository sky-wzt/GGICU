import { NextRequest, NextResponse } from "next/server";
import { decryptJson } from "@/server/crypto/vault";
import { getDb } from "@/server/db";
import {
  IntervalsIcuClient,
  type IcuCredentials,
} from "@/server/integrations/icu/client";
import { ensureInitialized } from "@/server/sync/orchestrator";
import {
  computeBounds,
  detectDefaultOffsetMode,
  rectifyPointToWgs84,
  type GpsOffsetMode,
} from "@/server/sync/gps-rectifier";

interface RouteItem {
  activityId: string;
  icuActivityId: string;
  date: string;
  name: string;
  sportType: string;
  distanceM: number;
  durationSec: number;
  elevationGainM: number | null;
  loadTss: number | null;
  bounds: [[number, number], [number, number]] | null;
  points: Array<[number, number]>;
}

function simplifyLatLngs(
  raw: Array<[number, number] | null> | undefined,
  maxPoints = 90,
  offsetMode: GpsOffsetMode = "none"
): Array<[number, number]> {
  if (!Array.isArray(raw)) return [];
  const valid = raw
    .filter(
      (p): p is [number, number] =>
        Array.isArray(p) &&
        typeof p[0] === "number" &&
        typeof p[1] === "number" &&
        Number.isFinite(p[0]) &&
        Number.isFinite(p[1]) &&
        (p[0] !== 0 || p[1] !== 0)
    )
    .map(([lat, lng]) => rectifyPointToWgs84(lat, lng, offsetMode));
  if (valid.length < 2) return [];
  if (valid.length <= maxPoints) {
    return valid.map(([lat, lng]) => [
      Math.round(lat * 1e5) / 1e5,
      Math.round(lng * 1e5) / 1e5,
    ]);
  }
  const step = (valid.length - 1) / (maxPoints - 1);
  const out: Array<[number, number]> = [];
  for (let i = 0; i < maxPoints; i++) {
    const idx = Math.min(valid.length - 1, Math.round(i * step));
    const [lat, lng] = valid[idx];
    out.push([Math.round(lat * 1e5) / 1e5, Math.round(lng * 1e5) / 1e5]);
  }
  return out;
}

function queryYearRoutes(year: string) {
  const db = getDb();
  const candidates = db
    .prepare(
      `SELECT id, icu_activity_id, date, name, sport_type, distance_m, duration_sec, elevation_gain_m, icu_load_tss, raw_icu_json
       FROM unified_activities
       WHERE date LIKE ? AND icu_activity_id IS NOT NULL AND distance_m > 500
       ORDER BY date DESC`
    )
    .all(`${year}-%`) as Array<Record<string, unknown>>;

  const cachedRows = db
    .prepare(
      `SELECT activity_id, has_gps, bounds_json, points_json
       FROM activity_routes
       WHERE date LIKE ?`
    )
    .all(`${year}-%`) as Array<Record<string, unknown>>;

  const cacheMap = new Map(
    cachedRows.map((r) => [String(r.activity_id), r])
  );

  const routes: RouteItem[] = [];
  const missing: Array<{
    id: string;
    icuId: string;
    date: string;
    offsetMode: GpsOffsetMode;
  }> = [];

  for (const a of candidates) {
    const id = String(a.id);
    const cached = cacheMap.get(id);
    if (!cached) {
      missing.push({
        id,
        icuId: String(a.icu_activity_id),
        date: String(a.date),
        offsetMode: detectDefaultOffsetMode(
          (a.raw_icu_json as string | null) ?? null
        ),
      });
      continue;
    }
    if (Number(cached.has_gps) === 1) {
      routes.push({
        activityId: id,
        icuActivityId: String(a.icu_activity_id),
        date: String(a.date),
        name: String(a.name),
        sportType: String(a.sport_type),
        distanceM: Number(a.distance_m),
        durationSec: Number(a.duration_sec),
        elevationGainM: (a.elevation_gain_m as number | null) ?? null,
        loadTss: (a.icu_load_tss as number | null) ?? null,
        bounds: cached.bounds_json
          ? JSON.parse(String(cached.bounds_json))
          : null,
        points: JSON.parse(String(cached.points_json || "[]")),
      });
    }
  }

  return {
    totalCandidates: candidates.length,
    cachedCount: candidates.length - missing.length,
    remainingCount: missing.length,
    missing,
    routes,
  };
}

export async function GET(req: NextRequest) {
  ensureInitialized();
  const year =
    req.nextUrl.searchParams.get("year") || String(new Date().getFullYear());
  const data = queryYearRoutes(year);
  return NextResponse.json({
    year,
    totalCandidates: data.totalCandidates,
    cachedCount: data.cachedCount,
    remainingCount: data.remainingCount,
    routes: data.routes,
  });
}

export async function POST(req: NextRequest) {
  ensureInitialized();
  const body = (await req.json().catch(() => ({}))) as {
    year?: string;
    batchSize?: number;
  };
  const year = body.year || String(new Date().getFullYear());
  const batchSize = Math.min(30, Math.max(5, body.batchSize ?? 18));

  const db = getDb();
  const iCredRow = db
    .prepare("SELECT encrypted_payload FROM credentials WHERE provider = 'icu'")
    .get() as { encrypted_payload: string } | undefined;

  if (!iCredRow) {
    const data = queryYearRoutes(year);
    return NextResponse.json({
      year,
      ...data,
      missing: undefined,
      fetchedNow: 0,
    });
  }

  const creds = decryptJson<IcuCredentials>(iCredRow.encrypted_payload);
  if (!creds) {
    return NextResponse.json({ error: "ICU 凭证解析失败" }, { status: 400 });
  }

  const initial = queryYearRoutes(year);
  const toFetch = initial.missing.slice(0, batchSize);
  const client = new IntervalsIcuClient(creds);
  const nowIso = new Date().toISOString();

  const upsert = db.prepare(`
    INSERT INTO activity_routes (activity_id, icu_activity_id, date, has_gps, bounds_json, points_json, offset_mode, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(activity_id) DO UPDATE SET
      has_gps = excluded.has_gps,
      bounds_json = excluded.bounds_json,
      points_json = excluded.points_json,
      offset_mode = excluded.offset_mode,
      updated_at = excluded.updated_at
  `);

  // Fetch in small parallel chunks (5 concurrent) to keep ICU happy
  const chunkSize = 5;
  for (let i = 0; i < toFetch.length; i += chunkSize) {
    const chunk = toFetch.slice(i, i + chunkSize);
    const results = await Promise.all(
      chunk.map(async (item) => {
        try {
          const mapData = await client.fetchActivityMap(item.icuId);
          const pts = simplifyLatLngs(mapData.latlngs, 90, item.offsetMode);
          const bounds =
            pts.length >= 2 ? computeBounds(pts) : (mapData.bounds ?? null);
          return {
            item,
            hasGps: pts.length >= 2 ? 1 : 0,
            bounds,
            pts,
          };
        } catch {
          return { item, hasGps: 0, bounds: null, pts: [] as Array<[number, number]> };
        }
      })
    );

    db.exec("BEGIN");
    try {
      for (const r of results) {
        upsert.run(
          r.item.id,
          r.item.icuId,
          r.item.date,
          r.hasGps,
          r.bounds ? JSON.stringify(r.bounds) : null,
          JSON.stringify(r.pts),
          r.item.offsetMode,
          nowIso
        );
      }
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      throw err;
    }
  }

  const updated = queryYearRoutes(year);
  return NextResponse.json({
    year,
    totalCandidates: updated.totalCandidates,
    cachedCount: updated.cachedCount,
    remainingCount: updated.remainingCount,
    fetchedNow: toFetch.length,
    routes: updated.routes,
  });
}

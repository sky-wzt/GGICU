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
  convertBetweenModes,
  detectDefaultOffsetMode,
  rectifyPointToWgs84,
  type GpsOffsetMode,
} from "@/server/sync/gps-rectifier";

const CURRENT_HD_VERSION = 2;

export interface CompositeRouteItem {
  activityId: string;
  icuActivityId: string;
  date: string;
  name: string;
  sportType: string;
  distanceM: number;
  durationSec: number;
  elevationGainM: number | null;
  loadTss: number | null;
  offsetMode?: GpsOffsetMode;
  points: Array<[number, number]>;
}

/** Squared perpendicular distance from point p to segment [a, b] */
function sqSegDist(
  p: [number, number],
  a: [number, number],
  b: [number, number]
): number {
  let x = a[0];
  let y = a[1];
  let dx = b[0] - x;
  let dy = b[1] - y;

  if (dx !== 0 || dy !== 0) {
    const t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy);
    if (t > 1) {
      x = b[0];
      y = b[1];
    } else if (t > 0) {
      x += dx * t;
      y += dy * t;
    }
  }
  dx = p[0] - x;
  dy = p[1] - y;
  return dx * dx + dy * dy;
}

/** Iterative Douglas-Peucker polyline simplification preserving tight corners */
function douglasPeucker(
  points: Array<[number, number]>,
  sqTolerance: number
): Array<[number, number]> {
  const len = points.length;
  if (len <= 2) return points;

  const markers = new Uint8Array(len);
  markers[0] = 1;
  markers[len - 1] = 1;

  const stack: Array<[number, number]> = [[0, len - 1]];
  while (stack.length > 0) {
    const [first, last] = stack.pop()!;
    let maxSqDist = 0;
    let index = -1;

    for (let i = first + 1; i < last; i++) {
      const sqDist = sqSegDist(points[i], points[first], points[last]);
      if (sqDist > maxSqDist) {
        index = i;
        maxSqDist = sqDist;
      }
    }

    if (maxSqDist > sqTolerance && index !== -1) {
      markers[index] = 1;
      stack.push([first, index], [index, last]);
    }
  }

  const out: Array<[number, number]> = [];
  for (let i = 0; i < len; i++) {
    if (markers[i]) out.push(points[i]);
  }
  return out;
}

/**
 * High-precision geometry-preserving simplification:
 * - Keeps sharp corners, hairpins, and intersections accurately via Douglas-Peucker
 * - Up to 900 points per ride with 6-decimal (~0.11m) coordinate precision
 */
function simplifyLatLngsHD(
  raw: Array<[number, number] | null> | undefined,
  maxPoints = 900,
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

  let simplified = valid;
  if (valid.length > maxPoints) {
    // Adaptive Douglas-Peucker tolerance (~3m -> ~18m) until within maxPoints
    const tolerances = [0.000025, 0.000045, 0.000075, 0.00012, 0.00018];
    for (const tol of tolerances) {
      simplified = douglasPeucker(valid, tol * tol);
      if (simplified.length <= maxPoints) break;
    }
    if (simplified.length > maxPoints) {
      const step = (simplified.length - 1) / (maxPoints - 1);
      const capped: Array<[number, number]> = [];
      for (let i = 0; i < maxPoints; i++) {
        capped.push(simplified[Math.min(simplified.length - 1, Math.round(i * step))]);
      }
      simplified = capped;
    }
  }

  return simplified.map(([lat, lng]) => [
    Math.round(lat * 1e6) / 1e6,
    Math.round(lng * 1e6) / 1e6,
  ]);
}

function queryCompositeRoutes(year: string, sport: string) {
  const db = getDb();

  const yearRows = db
    .prepare(
      `SELECT DISTINCT substr(date, 1, 4) as y FROM unified_activities WHERE distance_m > 500 ORDER BY y DESC`
    )
    .all() as Array<{ y: string }>;
  const availableYears = yearRows.map((r) => r.y).filter(Boolean);

  const conds = ["icu_activity_id IS NOT NULL", "distance_m > 500"];
  const params: Array<string | number> = [];
  if (year !== "all") {
    conds.push("date LIKE ?");
    params.push(`${year}-%`);
  }
  if (sport !== "All") {
    conds.push("sport_type = ?");
    params.push(sport);
  }

  const candidates = db
    .prepare(
      `SELECT id, icu_activity_id, date, name, sport_type, distance_m, duration_sec, elevation_gain_m, icu_load_tss, raw_icu_json
       FROM unified_activities
       WHERE ${conds.join(" AND ")}
       ORDER BY date DESC`
    )
    .all(...params) as Array<Record<string, unknown>>;

  const cachedRows = db
    .prepare(
      `SELECT activity_id, has_gps, points_json, hd_version, offset_mode FROM activity_routes`
    )
    .all() as Array<Record<string, unknown>>;

  const cacheMap = new Map(
    cachedRows.map((r) => [String(r.activity_id), r])
  );

  const routes: CompositeRouteItem[] = [];
  const missingOrUpgrade: Array<{
    id: string;
    icuId: string;
    date: string;
    offsetMode: GpsOffsetMode;
  }> = [];
  let totalDistanceM = 0;
  let totalElevationM = 0;

  for (const a of candidates) {
    const id = String(a.id);
    const cached = cacheMap.get(id);
    const autoMode = detectDefaultOffsetMode(
      (a.raw_icu_json as string | null) ?? null
    );
    if (!cached) {
      missingOrUpgrade.push({
        id,
        icuId: String(a.icu_activity_id),
        date: String(a.date),
        offsetMode: autoMode,
      });
      continue;
    }

    const storedMode = (cached.offset_mode as GpsOffsetMode | undefined) || "none";
    const hdVer = Number(cached.hd_version ?? 1);
    if (Number(cached.has_gps) === 1 && hdVer < CURRENT_HD_VERSION) {
      missingOrUpgrade.push({
        id,
        icuId: String(a.icu_activity_id),
        date: String(a.date),
        offsetMode: storedMode !== "none" ? storedMode : autoMode,
      });
    }

    if (Number(cached.has_gps) === 1) {
      const dist = Number(a.distance_m);
      const elev = (a.elevation_gain_m as number | null) ?? null;
      totalDistanceM += dist;
      totalElevationM += elev ?? 0;

      routes.push({
        activityId: id,
        icuActivityId: String(a.icu_activity_id),
        date: String(a.date),
        name: String(a.name),
        sportType: String(a.sport_type),
        distanceM: dist,
        durationSec: Number(a.duration_sec),
        elevationGainM: elev,
        loadTss: (a.icu_load_tss as number | null) ?? null,
        offsetMode: storedMode,
        points: JSON.parse(String(cached.points_json || "[]")),
      });
    }
  }

  return {
    availableYears,
    totalCandidates: candidates.length,
    cachedCount: candidates.length - missingOrUpgrade.length,
    remainingCount: missingOrUpgrade.length,
    totalDistanceKm: Math.round((totalDistanceM / 1000) * 10) / 10,
    totalElevationM: Math.round(totalElevationM),
    missing: missingOrUpgrade,
    routes,
  };
}

export async function GET(req: NextRequest) {
  ensureInitialized();
  const year = req.nextUrl.searchParams.get("year") || "all";
  const sport = req.nextUrl.searchParams.get("sport") || "All";
  const data = queryCompositeRoutes(year, sport);

  return NextResponse.json({
    year,
    sport,
    availableYears: data.availableYears,
    totalCandidates: data.totalCandidates,
    cachedCount: data.cachedCount,
    remainingCount: data.remainingCount,
    totalDistanceKm: data.totalDistanceKm,
    totalElevationM: data.totalElevationM,
    routes: data.routes,
  });
}

export async function POST(req: NextRequest) {
  ensureInitialized();
  const body = (await req.json().catch(() => ({}))) as {
    year?: string;
    sport?: string;
    batchSize?: number;
  };
  const year = body.year || "all";
  const sport = body.sport || "All";
  const batchSize = Math.min(40, Math.max(5, body.batchSize ?? 24));

  const db = getDb();
  const iCredRow = db
    .prepare("SELECT encrypted_payload FROM credentials WHERE provider = 'icu'")
    .get() as { encrypted_payload: string } | undefined;

  if (!iCredRow) {
    const data = queryCompositeRoutes(year, sport);
    return NextResponse.json({
      year,
      sport,
      availableYears: data.availableYears,
      totalCandidates: data.totalCandidates,
      cachedCount: data.cachedCount,
      remainingCount: data.remainingCount,
      totalDistanceKm: data.totalDistanceKm,
      totalElevationM: data.totalElevationM,
      fetchedNow: 0,
      routes: data.routes,
    });
  }

  const creds = decryptJson<IcuCredentials>(iCredRow.encrypted_payload);
  if (!creds) {
    return NextResponse.json({ error: "ICU 凭证解析失败" }, { status: 400 });
  }

  const initial = queryCompositeRoutes(year, sport);
  const toFetch = initial.missing.slice(0, batchSize);
  const client = new IntervalsIcuClient(creds);
  const nowIso = new Date().toISOString();

  const upsert = db.prepare(`
    INSERT INTO activity_routes (activity_id, icu_activity_id, date, has_gps, bounds_json, points_json, hd_version, offset_mode, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(activity_id) DO UPDATE SET
      has_gps = excluded.has_gps,
      bounds_json = excluded.bounds_json,
      points_json = excluded.points_json,
      hd_version = excluded.hd_version,
      offset_mode = excluded.offset_mode,
      updated_at = excluded.updated_at
  `);

  const chunkSize = 4;
  for (let i = 0; i < toFetch.length; i += chunkSize) {
    const chunk = toFetch.slice(i, i + chunkSize);
    const results = await Promise.all(
      chunk.map(async (item) => {
        try {
          const mapData = await client.fetchActivityMap(item.icuId);
          const pts = simplifyLatLngsHD(mapData.latlngs, 900, item.offsetMode);
          const bounds =
            pts.length >= 2 ? computeBounds(pts) : (mapData.bounds ?? null);
          return {
            item,
            failed: false,
            hasGps: pts.length >= 2 ? 1 : 0,
            bounds,
            pts,
          };
        } catch {
          return {
            item,
            failed: true,
            hasGps: 0,
            bounds: null,
            pts: [] as Array<[number, number]>,
          };
        }
      })
    );

    db.exec("BEGIN");
    try {
      for (const r of results) {
        if (r.failed) continue;
        upsert.run(
          r.item.id,
          r.item.icuId,
          r.item.date,
          r.hasGps,
          r.bounds ? JSON.stringify(r.bounds) : null,
          JSON.stringify(r.pts),
          CURRENT_HD_VERSION,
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

  const updated = queryCompositeRoutes(year, sport);
  return NextResponse.json({
    year,
    sport,
    availableYears: updated.availableYears,
    totalCandidates: updated.totalCandidates,
    cachedCount: updated.cachedCount,
    remainingCount: updated.remainingCount,
    totalDistanceKm: updated.totalDistanceKm,
    totalElevationM: updated.totalElevationM,
    fetchedNow: toFetch.length,
    routes: updated.routes,
  });
}

export async function PATCH(req: NextRequest) {
  ensureInitialized();
  const body = (await req.json().catch(() => ({}))) as {
    activityId?: string;
    offsetMode?: GpsOffsetMode;
  };
  const activityId = String(body.activityId || "").trim();
  const nextMode = body.offsetMode;
  const validModes: GpsOffsetMode[] = ["none", "undo_gcj2wgs", "gcj2wgs"];
  if (!activityId || !nextMode || !validModes.includes(nextMode)) {
    return NextResponse.json(
      { error: "参数错误：需要合法的 activityId 与 offsetMode" },
      { status: 400 }
    );
  }

  const db = getDb();
  const row = db
    .prepare(
      "SELECT activity_id, points_json, offset_mode FROM activity_routes WHERE activity_id = ?"
    )
    .get(activityId) as
    | { activity_id: string; points_json: string; offset_mode?: string }
    | undefined;

  if (!row) {
    return NextResponse.json({ error: "未找到该轨迹缓存" }, { status: 404 });
  }

  const prevMode = ((row.offset_mode as GpsOffsetMode | undefined) ||
    "none") as GpsOffsetMode;
  const oldPts = JSON.parse(row.points_json || "[]") as Array<[number, number]>;
  const newPts = convertBetweenModes(oldPts, prevMode, nextMode);
  const newBounds = computeBounds(newPts);

  db.prepare(
    `UPDATE activity_routes
     SET points_json = ?, bounds_json = ?, offset_mode = ?, updated_at = ?
     WHERE activity_id = ?`
  ).run(
    JSON.stringify(newPts),
    newBounds ? JSON.stringify(newBounds) : null,
    nextMode,
    new Date().toISOString(),
    activityId
  );

  return NextResponse.json({
    ok: true,
    activityId,
    prevMode,
    offsetMode: nextMode,
    pointsCount: newPts.length,
  });
}

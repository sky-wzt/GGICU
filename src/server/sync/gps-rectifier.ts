/**
 * GPS Coordinate Datum Rectification Engine (WGS-84 <-> GCJ-02)
 *
 * All routes stored in `activity_routes.points_json` are normalized to true **WGS-84**
 * so that:
 * - Gaode/AMap basemaps apply `wgs84ToGcj02` once at render time and align to roads (~1-3m).
 * - Pure canvas/SVG views (`art-void`, Route Matrix, Annual Report gallery) share a uniform datum.
 *
 * Supported offset modes:
 * - `none`: Raw coordinates from Intervals.icu are already true WGS-84 (Garmin Edge/Forerunner, etc.).
 * - `undo_gcj2wgs`: Upstream sync tool (e.g. `sync-igpsport-*`) mistakenly treated raw WGS-84 FIT
 *    coordinates as GCJ-02 and shifted them by `-delta_gcj`. Applying `wgs84ToGcj02` once restores true WGS-84.
 * - `gcj2wgs`: Upstream track was recorded in domestic GCJ-02 (e.g. AMap/Keep/Xingzhe app GPX).
 *    Applying `gcj02ToWgs84` converts it to true WGS-84 so Gaode render doesn't double-shift it.
 */

export type GpsOffsetMode = "none" | "undo_gcj2wgs" | "gcj2wgs";

const PI = Math.PI;
const A = 6378245.0;
const EE = 0.00669342162296594323;

export function outOfChina(lat: number, lng: number): boolean {
  return lng < 72.004 || lng > 137.8347 || lat < 0.8293 || lat > 55.8271;
}

function transformLat(x: number, y: number): number {
  let ret =
    -100.0 +
    2.0 * x +
    3.0 * y +
    0.2 * y * y +
    0.1 * x * y +
    0.2 * Math.sqrt(Math.abs(x));
  ret +=
    ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) /
    3.0;
  ret +=
    ((20.0 * Math.sin(y * PI) + 40.0 * Math.sin((y / 3.0) * PI)) * 2.0) / 3.0;
  ret +=
    ((160.0 * Math.sin((y / 12.0 * PI)) + 320 * Math.sin((y * PI) / 30.0)) *
      2.0) /
    3.0;
  return ret;
}

function transformLng(x: number, y: number): number {
  let ret =
    300.0 +
    x +
    2.0 * y +
    0.1 * x * x +
    0.1 * x * y +
    0.1 * Math.sqrt(Math.abs(x));
  ret +=
    ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) /
    3.0;
  ret +=
    ((20.0 * Math.sin(x * PI) + 40.0 * Math.sin((x / 3.0) * PI)) * 2.0) / 3.0;
  ret +=
    ((150.0 * Math.sin((x / 12.0) * PI) + 300.0 * Math.sin((x / 30.0) * PI)) *
      2.0) /
    3.0;
  return ret;
}

export function wgs84ToGcj02(lat: number, lng: number): [number, number] {
  if (outOfChina(lat, lng)) return [lat, lng];
  let dLat = transformLat(lng - 105.0, lat - 35.0);
  let dLng = transformLng(lng - 105.0, lat - 35.0);
  const radLat = (lat / 180.0) * PI;
  let magic = Math.sin(radLat);
  magic = 1 - EE * magic * magic;
  const sqrtMagic = Math.sqrt(magic);
  dLat = (dLat * 180.0) / (((A * (1 - EE)) / (magic * sqrtMagic)) * PI);
  dLng = (dLng * 180.0) / ((A / sqrtMagic) * Math.cos(radLat) * PI);
  return [lat + dLat, lng + dLng];
}

/** Exact iterative inverse GCJ-02 -> WGS-84 (< 0.01m error) */
export function gcj02ToWgs84(lat: number, lng: number): [number, number] {
  if (outOfChina(lat, lng)) return [lat, lng];
  let wLat = lat;
  let wLng = lng;
  for (let i = 0; i < 3; i++) {
    const [gLat, gLng] = wgs84ToGcj02(wLat, wLng);
    wLat += lat - gLat;
    wLng += lng - gLng;
  }
  return [wLat, wLng];
}

/**
 * Automatically detect whether an Intervals.icu activity requires datum rectification
 * based on its upstream sync source / external_id metadata.
 */
export function detectDefaultOffsetMode(
  rawIcuJson: string | Record<string, unknown> | null | undefined
): GpsOffsetMode {
  if (!rawIcuJson) return "none";
  let raw: Record<string, unknown>;
  if (typeof rawIcuJson === "string") {
    try {
      raw = JSON.parse(rawIcuJson) as Record<string, unknown>;
    } catch {
      return "none";
    }
  } else {
    raw = rawIcuJson;
  }

  const extId = String(raw.external_id ?? "").toLowerCase();
  // `sync-igpsport` pre-applies gcj02ToWgs84 on raw WGS-84 iGPSPORT FIT files
  if (extId.startsWith("sync-igpsport-")) {
    return "undo_gcj2wgs";
  }

  return "none";
}

export function rectifyPointToWgs84(
  lat: number,
  lng: number,
  mode: GpsOffsetMode
): [number, number] {
  if (mode === "undo_gcj2wgs") {
    return wgs84ToGcj02(lat, lng);
  }
  if (mode === "gcj2wgs") {
    return gcj02ToWgs84(lat, lng);
  }
  return [lat, lng];
}

/**
 * Convert an already-stored point from `prevMode` to `nextMode` without needing network re-fetch.
 */
export function convertBetweenModes(
  points: Array<[number, number]>,
  prevMode: GpsOffsetMode,
  nextMode: GpsOffsetMode
): Array<[number, number]> {
  if (prevMode === nextMode) return points;
  return points.map(([lat, lng]) => {
    // Step 1: recover original raw point from prevMode
    let rawLat = lat;
    let rawLng = lng;
    if (prevMode === "undo_gcj2wgs") {
      [rawLat, rawLng] = gcj02ToWgs84(lat, lng);
    } else if (prevMode === "gcj2wgs") {
      [rawLat, rawLng] = wgs84ToGcj02(lat, lng);
    }
    // Step 2: apply nextMode
    const [outLat, outLng] = rectifyPointToWgs84(rawLat, rawLng, nextMode);
    return [Math.round(outLat * 1e6) / 1e6, Math.round(outLng * 1e6) / 1e6];
  });
}

export function computeBounds(
  points: Array<[number, number]>
): [[number, number], [number, number]] | null {
  if (points.length === 0) return null;
  let minLat = Infinity;
  let minLng = Infinity;
  let maxLat = -Infinity;
  let maxLng = -Infinity;
  for (const [lat, lng] of points) {
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
  }
  return [
    [Math.round(minLat * 1e6) / 1e6, Math.round(minLng * 1e6) / 1e6],
    [Math.round(maxLat * 1e6) / 1e6, Math.round(maxLng * 1e6) / 1e6],
  ];
}

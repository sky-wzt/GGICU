import { NextRequest, NextResponse } from "next/server";
import { decryptJson } from "@/server/crypto/vault";
import {
  getDb,
  mapActivityRow,
  mapWorkoutRow,
  upsertActivitiesBatch,
} from "@/server/db";
import {
  IntervalsIcuClient,
  type IcuActivityUpdatePayload,
  type IcuCredentials,
  type IcuIntervalRaw,
  type IcuStreamRaw,
} from "@/server/integrations/icu/client";
import { ensureInitialized } from "@/server/sync/orchestrator";
import type { ActivityStreamPoint } from "@/shared/schemas/domain";

function downsampleStreams(
  rawStreams: IcuStreamRaw[],
  targetPoints = 320
): ActivityStreamPoint[] {
  const byType = new Map<string, Array<number | null>>();
  for (const s of rawStreams) {
    if (s.type && Array.isArray(s.data)) {
      byType.set(s.type, s.data);
    }
  }
  const timeArr = byType.get("time") ?? [];
  const total = timeArr.length;
  if (total === 0) return [];

  const wattsArr = byType.get("watts") ?? [];
  const hrArr = byType.get("heartrate") ?? [];
  const cadArr = byType.get("cadence") ?? [];
  const altArr = byType.get("altitude") ?? [];
  const velArr = byType.get("velocity_smooth") ?? [];

  const step = Math.max(1, Math.floor(total / targetPoints));
  const out: ActivityStreamPoint[] = [];

  for (let i = 0; i < total; i += step) {
    const end = Math.min(total, i + step);
    const avg = (arr: Array<number | null>): number | null => {
      let sum = 0;
      let cnt = 0;
      for (let j = i; j < end; j++) {
        const v = arr[j];
        if (typeof v === "number" && Number.isFinite(v)) {
          sum += v;
          cnt++;
        }
      }
      return cnt > 0 ? sum / cnt : null;
    };

    const t = timeArr[i] ?? i;
    const p = avg(wattsArr);
    const h = avg(hrArr);
    const c = avg(cadArr);
    const a = avg(altArr);
    const v = avg(velArr);

    out.push({
      t: Math.round(t),
      power: p !== null ? Math.round(p) : null,
      hr: h !== null ? Math.round(h) : null,
      cadence: c !== null ? Math.round(c) : null,
      altitude: a !== null ? Math.round(a * 10) / 10 : null,
      speedMps: v !== null ? Math.round(v * 100) / 100 : null,
    });
  }

  return out;
}

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  ensureInitialized();
  const { id } = await context.params;
  const forceRefresh = req.nextUrl.searchParams.get("refresh") === "1";
  const db = getDb();

  const row = db
    .prepare("SELECT * FROM unified_activities WHERE id = ?")
    .get(id) as Record<string, unknown> | undefined;

  if (!row) {
    return NextResponse.json({ error: "活动不存在" }, { status: 404 });
  }

  let activity = mapActivityRow(row, true);
  let intervals: IcuIntervalRaw[] = [];

  // Pull rich on-demand detail + streams + intervals from Intervals.icu if connected
  const hasCachedDetail =
    activity.streams.length > 0 &&
    activity.rawIcu &&
    Array.isArray(
      (activity.rawIcu as Record<string, unknown>)._cached_intervals
    );

  if (activity.icuActivityId && (!hasCachedDetail || forceRefresh)) {
    const iCredRow = db
      .prepare(
        "SELECT encrypted_payload FROM credentials WHERE provider = 'icu'"
      )
      .get() as { encrypted_payload: string } | undefined;

    if (iCredRow) {
      const creds = decryptJson<IcuCredentials>(iCredRow.encrypted_payload);
      if (creds) {
        try {
          const client = new IntervalsIcuClient(creds);
          const [detail, rawStreams, rawIntervals] = await Promise.all([
            client.fetchActivityDetail(activity.icuActivityId),
            client
              .fetchActivityStreams(activity.icuActivityId)
              .catch(() => [] as IcuStreamRaw[]),
            client
              .fetchActivityIntervals(activity.icuActivityId)
              .catch(() => ({ icu_intervals: [] as IcuIntervalRaw[] })),
          ]);

          const streams = downsampleStreams(rawStreams, 320);
          intervals = rawIntervals.icu_intervals ?? [];

          const hrZones = Array.isArray(detail.icu_hr_zone_times)
            ? (detail.icu_hr_zone_times as number[]).map((n) => Math.round(n || 0))
            : activity.hrZonesSec;
          const powerZonesRaw = Array.isArray(detail.icu_zone_times)
            ? (detail.icu_zone_times as Array<{ id: string; secs: number }>)
            : [];
          const powerZones =
            powerZonesRaw.length > 0
              ? powerZonesRaw.map((z) => Math.round(z.secs || 0))
              : activity.powerZonesSec;

          activity = {
            ...activity,
            streams: streams.length > 0 ? streams : activity.streams,
            hrZonesSec: hrZones,
            powerZonesSec: powerZones,
            rawIcu: {
              ...detail,
              _cached_intervals: intervals,
            },
          };

          upsertActivitiesBatch([activity]);
        } catch {
          // fallback to existing cached row
        }
      }
    }
  }

  const rawIcu = (activity.rawIcu ?? {}) as Record<string, unknown>;
  if (intervals.length === 0 && Array.isArray(rawIcu._cached_intervals)) {
    intervals = rawIcu._cached_intervals as IcuIntervalRaw[];
  }

  let matchedWorkout = null;
  if (activity.matchedWorkoutId) {
    const wRow = db
      .prepare("SELECT * FROM unified_planned_workouts WHERE id = ?")
      .get(activity.matchedWorkoutId) as Record<string, unknown> | undefined;
    if (wRow) matchedWorkout = mapWorkoutRow(wRow);
  }

  const num = (v: unknown): number | null =>
    typeof v === "number" && Number.isFinite(v) ? v : null;

  const powerZonesLabeled = Array.isArray(rawIcu.icu_zone_times)
    ? (rawIcu.icu_zone_times as Array<{ id: string; secs: number }>).map(
        (z) => ({
          id: z.id,
          secs: Math.round(z.secs || 0),
        })
      )
    : activity.powerZonesSec.map((secs, i) => ({
        id: `Z${i + 1}`,
        secs,
      }));

  const icuMetrics = {
    maxPower: num(rawIcu.max_watts),
    variabilityIndex: num(rawIcu.icu_variability_index),
    efficiencyFactor: num(rawIcu.icu_efficiency_factor),
    workKj: num(rawIcu.icu_joules)
      ? Math.round((num(rawIcu.icu_joules)! / 1000) * 10) / 10
      : null,
    trimp: num(rawIcu.trimp) ? Math.round(num(rawIcu.trimp)!) : null,
    lrBalance: num(rawIcu.avg_lr_balance)
      ? Math.round(num(rawIcu.avg_lr_balance)! * 10) / 10
      : null,
    polarizationIndex: num(rawIcu.polarization_index),
    rpe: num(rawIcu.icu_rpe),
    feel: num(rawIcu.feel),
    ftpAtActivity: num(rawIcu.icu_ftp),
    wPrime: num(rawIcu.icu_pm_w_prime),
    maxSpeedMps: num(rawIcu.max_speed),
    avgTemp: num(rawIcu.average_temp),
    description:
      typeof rawIcu.description === "string" ? rawIcu.description : null,
  };

  return NextResponse.json({
    activity,
    matchedWorkout,
    icuMetrics,
    powerZonesLabeled,
    intervals,
  });
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  ensureInitialized();
  const { id } = await context.params;
  const db = getDb();

  const row = db
    .prepare("SELECT * FROM unified_activities WHERE id = ?")
    .get(id) as Record<string, unknown> | undefined;

  if (!row) {
    return NextResponse.json({ error: "活动不存在" }, { status: 404 });
  }

  let body: {
    name?: string;
    feel?: number | null;
    rpe?: number | null;
    description?: string | null;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "无效的请求格式" }, { status: 400 });
  }

  const activity = mapActivityRow(row, true);
  const nextName =
    typeof body.name === "string" && body.name.trim().length > 0
      ? body.name.trim()
      : activity.name;
  const nextFeel =
    body.feel === null
      ? null
      : typeof body.feel === "number" && body.feel >= 1 && body.feel <= 5
        ? Math.round(body.feel)
        : undefined;
  const nextRpe =
    body.rpe === null
      ? null
      : typeof body.rpe === "number" && body.rpe >= 1 && body.rpe <= 10
        ? Math.round(body.rpe)
        : undefined;
  const nextDesc =
    body.description === null
      ? ""
      : typeof body.description === "string"
        ? body.description
        : undefined;

  const icuPayload: IcuActivityUpdatePayload = { name: nextName };
  if (nextFeel !== undefined) icuPayload.feel = nextFeel;
  if (nextRpe !== undefined) icuPayload.icu_rpe = nextRpe;
  if (nextDesc !== undefined) icuPayload.description = nextDesc;

  let syncedToIcu = false;
  let updatedIcuDetail: Record<string, unknown> | null = null;

  if (activity.icuActivityId) {
    const iCredRow = db
      .prepare(
        "SELECT encrypted_payload FROM credentials WHERE provider = 'icu'"
      )
      .get() as { encrypted_payload: string } | undefined;

    if (iCredRow) {
      const creds = decryptJson<IcuCredentials>(iCredRow.encrypted_payload);
      if (creds) {
        try {
          const client = new IntervalsIcuClient(creds);
          updatedIcuDetail = await client.updateActivity(
            activity.icuActivityId,
            icuPayload
          );
          syncedToIcu = true;
        } catch (err) {
          return NextResponse.json(
            {
              error:
                err instanceof Error
                  ? err.message
                  : "同步更新至 Intervals.icu 失败",
            },
            { status: 502 }
          );
        }
      }
    }
  }

  const prevRawIcu = (activity.rawIcu ?? {}) as Record<string, unknown>;
  const mergedRawIcu: Record<string, unknown> = {
    ...prevRawIcu,
    ...(updatedIcuDetail ?? {}),
    name: nextName,
    ...(nextFeel !== undefined ? { feel: nextFeel } : {}),
    ...(nextRpe !== undefined ? { icu_rpe: nextRpe } : {}),
    ...(nextDesc !== undefined ? { description: nextDesc } : {}),
    ...(prevRawIcu._cached_intervals
      ? { _cached_intervals: prevRawIcu._cached_intervals }
      : {}),
  };

  const updatedActivity = {
    ...activity,
    name: nextName,
    rawIcu: mergedRawIcu,
  };

  upsertActivitiesBatch([updatedActivity]);

  return NextResponse.json({
    ok: true,
    syncedToIcu,
    activity: updatedActivity,
  });
}

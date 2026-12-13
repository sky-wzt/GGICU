import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NextRequest, NextResponse } from "next/server";
import { decryptJson } from "@/server/crypto/vault";
import { getDb, getProviderStatuses } from "@/server/db";
import {
  GarminConnectClient,
  type GarminCredentials,
} from "@/server/integrations/garmin/client";
import {
  IntervalsIcuClient,
  type IcuCredentials,
} from "@/server/integrations/icu/client";
import { ensureInitialized } from "@/server/sync/orchestrator";

interface ChangelogEntry {
  version: string;
  title: string;
  date: string;
  items: string[];
}

function getDataDir(): string {
  return process.env.DATA_DIR
    ? path.resolve(process.env.DATA_DIR)
    : path.join(process.cwd(), "data");
}

function readAppVersion(): string {
  const candidates = [
    path.join(process.cwd(), "package.json"),
    path.join(process.cwd(), "..", "package.json"),
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        const json = JSON.parse(fs.readFileSync(p, "utf8")) as {
          version?: string;
        };
        if (json.version) return json.version;
      }
    } catch {
      // ignore
    }
  }
  return "1.1.1";
}

function readRecentChangelog(limit = 10): ChangelogEntry[] {
  const candidates = [
    path.join(process.cwd(), "CHANGELOG.md"),
    path.join(process.cwd(), "..", "CHANGELOG.md"),
    "E:\\garmin-icu-dashboard\\CHANGELOG.md",
  ];
  let content = "";
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) {
        content = fs.readFileSync(p, "utf8");
        break;
      }
    } catch {
      // ignore
    }
  }
  if (!content) return [];

  const entries: ChangelogEntry[] = [];
  let current: ChangelogEntry | null = null;
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    const m = line.match(/^##\s+([vV][\d.]+)\s+—\s+(.+?)(?:（(\d{4}-\d{2}-\d{2})）)?$/);
    if (m) {
      if (current) entries.push(current);
      if (entries.length >= limit) {
        current = null;
        break;
      }
      current = {
        version: m[1],
        title: m[2].trim(),
        date: m[3] ?? "",
        items: [],
      };
    } else if (current && line.startsWith("- ")) {
      current.items.push(line.slice(2).replace(/\*\*/g, ""));
    }
  }
  if (current && entries.length < limit) entries.push(current);
  return entries;
}

export async function GET() {
  ensureInitialized();
  const db = getDb();
  const dataDir = getDataDir();
  const dbPath = path.join(dataDir, "garmin-icu.db");

  let dbSizeBytes = 0;
  try {
    if (fs.existsSync(dbPath)) {
      dbSizeBytes = fs.statSync(dbPath).size;
    }
  } catch {
    // ignore
  }

  const counts = {
    activities: (
      db.prepare("SELECT COUNT(*) as c FROM unified_activities").get() as {
        c: number;
      }
    ).c,
    wellnessDays: (
      db.prepare("SELECT COUNT(*) as c FROM unified_daily_wellness").get() as {
        c: number;
      }
    ).c,
    gpsRoutes: (
      db
        .prepare("SELECT COUNT(*) as c FROM activity_routes WHERE has_gps = 1")
        .get() as { c: number }
    ).c,
    plannedWorkouts: (
      db
        .prepare("SELECT COUNT(*) as c FROM unified_planned_workouts")
        .get() as { c: number }
    ).c,
  };

  return NextResponse.json({
    version: readAppVersion(),
    runtime: {
      nodeVersion: process.version,
      platform: `${os.platform()} ${os.arch()}`,
      osRelease: os.release(),
      dataDir,
      dbSizeMb: Math.round((dbSizeBytes / (1024 * 1024)) * 100) / 100,
    },
    counts,
    providers: getProviderStatuses(),
    changelog: readRecentChangelog(10),
  });
}

export async function POST(req: NextRequest) {
  ensureInitialized();
  const db = getDb();
  const dataDir = getDataDir();
  const dbPath = path.join(dataDir, "garmin-icu.db");

  let body: { action?: "ping" | "vacuum" } = {};
  try {
    body = (await req.json()) as { action?: "ping" | "vacuum" };
  } catch {
    // default ping
  }

  if (body.action === "vacuum") {
    const beforeBytes = fs.existsSync(dbPath) ? fs.statSync(dbPath).size : 0;
    const t0 = Date.now();
    db.exec("PRAGMA wal_checkpoint(TRUNCATE); VACUUM;");
    const afterBytes = fs.existsSync(dbPath) ? fs.statSync(dbPath).size : 0;
    return NextResponse.json({
      ok: true,
      action: "vacuum",
      durationMs: Date.now() - t0,
      beforeMb: Math.round((beforeBytes / (1024 * 1024)) * 100) / 100,
      afterMb: Math.round((afterBytes / (1024 * 1024)) * 100) / 100,
    });
  }

  // Run comprehensive live connectivity & integrity diagnostics
  type CheckItem = {
    id: string;
    label: string;
    status: "ok" | "warn" | "error";
    latencyMs: number;
    detail: string;
  };

  const checks: CheckItem[] = [];

  // 1. SQLite integrity check
  {
    const t0 = Date.now();
    try {
      const res = db.prepare("PRAGMA quick_check").get() as {
        quick_check?: string;
      };
      const ok = res?.quick_check === "ok";
      checks.push({
        id: "sqlite",
        label: "本地 SQLite 数据库完整性",
        status: ok ? "ok" : "error",
        latencyMs: Date.now() - t0,
        detail: ok ? "PRAGMA quick_check 通过" : String(res?.quick_check ?? "异常"),
      });
    } catch (err) {
      checks.push({
        id: "sqlite",
        label: "本地 SQLite 数据库完整性",
        status: "error",
        latencyMs: Date.now() - t0,
        detail: err instanceof Error ? err.message : "检查失败",
      });
    }
  }

  // 2. Intervals.icu API connectivity
  {
    const t0 = Date.now();
    const row = db
      .prepare("SELECT encrypted_payload FROM credentials WHERE provider = 'icu'")
      .get() as { encrypted_payload: string } | undefined;
    if (!row) {
      checks.push({
        id: "icu",
        label: "Intervals.icu API 连通性",
        status: "warn",
        latencyMs: 0,
        detail: "尚未配置 Intervals.icu 凭证",
      });
    } else {
      const creds = decryptJson<IcuCredentials>(row.encrypted_payload);
      if (!creds) {
        checks.push({
          id: "icu",
          label: "Intervals.icu API 连通性",
          status: "error",
          latencyMs: Date.now() - t0,
          detail: "本地密钥解密失败，请重新保存凭证",
        });
      } else {
        try {
          const client = new IntervalsIcuClient(creds);
          const profile = await client.testConnection();
          checks.push({
            id: "icu",
            label: "Intervals.icu API 连通性",
            status: "ok",
            latencyMs: Date.now() - t0,
            detail: `连接正常 · 账号 ${profile.name} (${profile.id})`,
          });
        } catch (err) {
          checks.push({
            id: "icu",
            label: "Intervals.icu API 连通性",
            status: "error",
            latencyMs: Date.now() - t0,
            detail: err instanceof Error ? err.message : "连接超时或鉴权失败",
          });
        }
      }
    }
  }

  // 3. Garmin Connect Personal API connectivity
  {
    const t0 = Date.now();
    const row = db
      .prepare(
        "SELECT encrypted_payload FROM credentials WHERE provider = 'garmin'"
      )
      .get() as { encrypted_payload: string } | undefined;
    if (!row) {
      checks.push({
        id: "garmin",
        label: "Garmin Connect 个人 API",
        status: "warn",
        latencyMs: 0,
        detail: "尚未配置 Garmin 个人 API Key",
      });
    } else {
      const creds = decryptJson<GarminCredentials>(row.encrypted_payload);
      if (!creds) {
        checks.push({
          id: "garmin",
          label: "Garmin Connect 个人 API",
          status: "error",
          latencyMs: Date.now() - t0,
          detail: "本地密钥解密失败，请重新保存凭证",
        });
      } else {
        try {
          const client = new GarminConnectClient(creds);
          await client.testConnection();
          checks.push({
            id: "garmin",
            label: "Garmin Connect 个人 API",
            status: "ok",
            latencyMs: Date.now() - t0,
            detail: `JWT 换取成功 · 区域 ${creds.region === "cn" ? "中国区" : "国际区"}`,
          });
        } catch (err) {
          checks.push({
            id: "garmin",
            label: "Garmin Connect 个人 API",
            status: "error",
            latencyMs: Date.now() - t0,
            detail: err instanceof Error ? err.message : "Token 换取失败",
          });
        }
      }
    }
  }

  // 4. Gaode Urban Fabric map tiles reachability
  {
    const t0 = Date.now();
    try {
      const res = await fetch(
        "https://webrd01.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&ltype=11&x=1672&y=893&z=11",
        { method: "HEAD", signal: AbortSignal.timeout(8000) }
      );
      checks.push({
        id: "map-tiles",
        label: "城市肌理地图瓦片服务",
        status: res.ok ? "ok" : "warn",
        latencyMs: Date.now() - t0,
        detail: res.ok
          ? `高德无字底图瓦片可达 (HTTP ${res.status})`
          : `瓦片响应异常 (HTTP ${res.status})`,
      });
    } catch (err) {
      checks.push({
        id: "map-tiles",
        label: "城市肌理地图瓦片服务",
        status: "error",
        latencyMs: Date.now() - t0,
        detail: err instanceof Error ? err.message : "无法访问高德瓦片服务",
      });
    }
  }

  return NextResponse.json({
    ok: checks.every((c) => c.status !== "error"),
    checkedAt: new Date().toISOString(),
    checks,
  });
}

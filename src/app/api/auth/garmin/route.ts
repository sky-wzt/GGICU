import { NextRequest, NextResponse } from "next/server";
import { encryptJson } from "@/server/crypto/vault";
import { getDb, getProviderStatuses } from "@/server/db";
import {
  GarminConnectClient,
  type GarminCredentials,
  type GarminRegion,
} from "@/server/integrations/garmin/client";

export async function POST(req: NextRequest) {
  const body = (await req.json()) as {
    personalApiKey: string;
    region?: GarminRegion;
    label?: string;
    verifyLive?: boolean;
  };

  if (!body.personalApiKey?.trim()) {
    return NextResponse.json(
      { error: "请填写 Garmin Personal API Key" },
      { status: 400 }
    );
  }

  const region: GarminRegion = body.region === "global" ? "global" : "cn";
  const creds: GarminCredentials = {
    region,
    personalApiKey: body.personalApiKey.trim(),
    accountLabel:
      body.label?.trim() ||
      `Garmin Personal API (${region === "cn" ? "中国区" : "国际区"})`,
  };

  if (body.verifyLive !== false) {
    try {
      const client = new GarminConnectClient(creds);
      const tokenInfo = await client.testConnection();
      creds.cachedAccessToken = tokenInfo.accessToken;
      creds.tokenExpiresAt = tokenInfo.expiresAt;
    } catch (err) {
      return NextResponse.json(
        {
          error:
            err instanceof Error
              ? err.message
              : "Garmin Personal API Key 验证失败",
        },
        { status: 400 }
      );
    }
  }

  const db = getDb();
  const encrypted = encryptJson(creds);
  const nowIso = new Date().toISOString();

  db.prepare(
    `INSERT INTO credentials (provider, encrypted_payload, region, account_label, updated_at)
     VALUES ('garmin', ?, ?, ?, ?)
     ON CONFLICT(provider) DO UPDATE SET
       encrypted_payload = excluded.encrypted_payload,
       region = excluded.region,
       account_label = excluded.account_label,
       updated_at = excluded.updated_at`
  ).run(encrypted, region, creds.accountLabel ?? null, nowIso);

  db.prepare(
    `INSERT INTO sync_state (provider, mode, last_synced_at, status, last_error)
     VALUES ('garmin', 'live', NULL, 'idle', NULL)
     ON CONFLICT(provider) DO UPDATE SET mode = 'live', status = 'idle', last_error = NULL`
  ).run();

  return NextResponse.json({
    ok: true,
    accountLabel: creds.accountLabel,
    providers: getProviderStatuses(),
  });
}

export async function DELETE() {
  const db = getDb();
  db.prepare("DELETE FROM credentials WHERE provider = 'garmin'").run();
  db.prepare(
    `UPDATE sync_state SET mode = 'demo', status = 'healthy', last_error = NULL WHERE provider = 'garmin'`
  ).run();
  return NextResponse.json({
    ok: true,
    providers: getProviderStatuses(),
  });
}

import { NextRequest, NextResponse } from "next/server";
import { encryptJson } from "@/server/crypto/vault";
import { getDb, getProviderStatuses } from "@/server/db";
import {
  IntervalsIcuClient,
  type IcuCredentials,
} from "@/server/integrations/icu/client";

export async function POST(req: NextRequest) {
  const body = (await req.json()) as {
    athleteId: string;
    apiKey: string;
    verifyLive?: boolean;
  };

  if (!body.athleteId || !body.apiKey) {
    return NextResponse.json(
      { error: "请填写 Intervals.icu Athlete ID 和 API Key" },
      { status: 400 }
    );
  }

  const creds: IcuCredentials = {
    athleteId: body.athleteId.trim(),
    apiKey: body.apiKey.trim(),
  };

  let label = `ICU · ${creds.athleteId}`;
  if (body.verifyLive !== false) {
    try {
      const client = new IntervalsIcuClient(creds);
      const profile = await client.testConnection();
      label = `${profile.name} (${profile.id})`;
    } catch (err) {
      return NextResponse.json(
        {
          error:
            err instanceof Error
              ? err.message
              : "Intervals.icu API Key 验证失败",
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
     VALUES ('icu', ?, NULL, ?, ?)
     ON CONFLICT(provider) DO UPDATE SET
       encrypted_payload = excluded.encrypted_payload,
       account_label = excluded.account_label,
       updated_at = excluded.updated_at`
  ).run(encrypted, label, nowIso);

  db.prepare(
    `INSERT INTO sync_state (provider, mode, last_synced_at, status, last_error)
     VALUES ('icu', 'live', NULL, 'idle', NULL)
     ON CONFLICT(provider) DO UPDATE SET mode = 'live', status = 'idle', last_error = NULL`
  ).run();

  return NextResponse.json({
    ok: true,
    accountLabel: label,
    providers: getProviderStatuses(),
  });
}

export async function DELETE() {
  const db = getDb();
  db.prepare("DELETE FROM credentials WHERE provider = 'icu'").run();
  db.prepare(
    `UPDATE sync_state SET mode = 'demo', status = 'healthy', last_error = NULL WHERE provider = 'icu'`
  ).run();
  return NextResponse.json({
    ok: true,
    providers: getProviderStatuses(),
  });
}

import { NextRequest, NextResponse } from "next/server";
import {
  getAppSettings,
  getProviderStatuses,
  saveAppSettings,
} from "@/server/db";
import { ensureInitialized } from "@/server/sync/orchestrator";
import { AppSettingsSchema } from "@/shared/schemas/domain";

export async function GET() {
  ensureInitialized();
  return NextResponse.json({
    settings: getAppSettings(),
    providers: getProviderStatuses(),
  });
}

export async function PUT(req: NextRequest) {
  ensureInitialized();
  const body = await req.json();
  const parsed = AppSettingsSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "设置参数格式有误", details: parsed.error.flatten() },
      { status: 400 }
    );
  }
  saveAppSettings(parsed.data);
  return NextResponse.json({
    ok: true,
    settings: parsed.data,
  });
}

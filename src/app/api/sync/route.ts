import { NextRequest, NextResponse } from "next/server";
import { getProviderStatuses } from "@/server/db";
import { ensureInitialized, runUnifiedSync } from "@/server/sync/orchestrator";

export async function GET() {
  ensureInitialized();
  return NextResponse.json({
    providers: getProviderStatuses(),
  });
}

export async function POST(req: NextRequest) {
  ensureInitialized();
  let forceDemoReset = false;
  try {
    const body = (await req.json()) as { forceDemoReset?: boolean };
    forceDemoReset = Boolean(body?.forceDemoReset);
  } catch {
    // empty body allowed
  }

  const result = await runUnifiedSync({ forceDemoReset });
  return NextResponse.json({
    ok: result.errors.length === 0,
    ...result,
    providers: getProviderStatuses(),
  });
}

import { NextResponse } from "next/server";
import { runFirmEdgeDailyRefresh } from "@/lib/firm-edge/snapshot-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Daily scheduled server job (Vercel Cron: 0 6 * * *).
 * Refreshes official prop firm rules and allowed official review APIs.
 * - Any detected rule change is staged in `pendingRuleChanges` and waits for user approval.
 * - If a fetch fails, prior data and its original date are preserved.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const force = url.searchParams.get("force") === "1";
  const snapshot = await runFirmEdgeDailyRefresh({ force });
  return NextResponse.json({ ok: true, snapshot });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { force?: boolean };
  const snapshot = await runFirmEdgeDailyRefresh({ force: Boolean(body?.force) });
  return NextResponse.json({ ok: true, snapshot });
}

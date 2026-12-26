import { NextResponse } from "next/server";
import { clientKey, rateLimited } from "@/lib/server/auth";
import { readBoundedJson, tooManyRequestsResponse } from "@/lib/server/validate";
import {
  approvePendingRuleChange,
  dismissPendingRuleChange,
  loadFirmEdgeSnapshot,
} from "@/lib/firm-edge/snapshot-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  if (rateLimited(`firm-edge-get:${clientKey(req)}`, 120, 60_000)) {
    return tooManyRequestsResponse(60);
  }
  const snapshot = await loadFirmEdgeSnapshot();
  return NextResponse.json({ ok: true, snapshot });
}

export async function POST(req: Request) {
  if (rateLimited(`firm-edge-post:${clientKey(req)}`, 30, 60_000)) {
    return tooManyRequestsResponse(60);
  }
  const parsed = await readBoundedJson<{
    action?: unknown;
    changeId?: unknown;
  }>(req, 16 * 1024);
  if (!parsed.ok) {
    return NextResponse.json({ ok: false, error: parsed.error }, { status: parsed.status });
  }
  const body = parsed.value;

  const changeId = typeof body.changeId === "string" ? body.changeId.trim().slice(0, 128) : "";
  if (!changeId) {
    return NextResponse.json({ ok: false, error: "changeId is required" }, { status: 400 });
  }

  if (body.action === "approve") {
    const { snapshot, applied } = await approvePendingRuleChange(changeId);
    return NextResponse.json({ ok: true, applied, snapshot });
  }

  if (body.action === "dismiss") {
    const { snapshot, dismissed } = await dismissPendingRuleChange(changeId);
    return NextResponse.json({ ok: true, dismissed, snapshot });
  }

  return NextResponse.json({ ok: false, error: "Unsupported action" }, { status: 400 });
}

import { NextResponse } from "next/server";
import {
  approvePendingRuleChange,
  dismissPendingRuleChange,
  loadFirmEdgeSnapshot,
} from "@/lib/firm-edge/snapshot-server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const snapshot = await loadFirmEdgeSnapshot();
  return NextResponse.json({ ok: true, snapshot });
}

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as {
    action?: "approve" | "dismiss";
    changeId?: string;
  };

  const changeId = typeof body?.changeId === "string" ? body.changeId.trim() : "";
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

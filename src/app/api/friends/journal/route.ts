import { NextResponse } from "next/server";
import { clientKey, rateLimited } from "@/lib/server/auth";
import { readFriendJournalDoc, resolveFriendTargetByHandle } from "@/lib/server/friend-drive";
import { listCommentsForOwner } from "@/lib/server/friend-comments";
import { tooManyRequestsResponse } from "@/lib/server/validate";
import { serverTimingHeader } from "@/lib/server/logger";
import type { JournalEntry } from "@/lib/types";

export const dynamic = "force-dynamic";

function sanitizeEntry(e: JournalEntry): JournalEntry {
  return {
    id: e.id,
    date: e.date,
    pnl: e.pnl,
    rr: e.rr,
    instrument: e.instrument,
    direction: e.direction,
    setup: e.setup,
    setupId: e.setupId,
    notes: e.notes ?? "",
    images: (e.images ?? []).slice(0, 4),
    videos: (e.videos ?? []).slice(0, 2),
    compareImage: e.compareImage,
    planId: e.planId,
    tradeNumber: e.tradeNumber,
    entryTime: e.entryTime,
    exitTime: e.exitTime,
    entryPrice: e.entryPrice,
    exitPrice: e.exitPrice,
    stopLoss: e.stopLoss,
    initialStopLoss: e.initialStopLoss,
    stopAdjustments: e.stopAdjustments,
    takeProfit: e.takeProfit,
    maxProfit: e.maxProfit,
    maxProfitPrice: e.maxProfitPrice,
    maxProfitAt: e.maxProfitAt,
    maxLoss: e.maxLoss,
    maxLossPrice: e.maxLossPrice,
    maxLossAt: e.maxLossAt,
    exitReason: e.exitReason,
    exitLinkedStopId: e.exitLinkedStopId,
    profitLeftReasonKey: e.profitLeftReasonKey,
    profitLeftReason: e.profitLeftReason,
    quantity: e.quantity,
    holdDuration: e.holdDuration,
    preTradeChecklist: e.preTradeChecklist,
    reflection: e.reflection,
    review: e.review,
    reviewStatus: e.reviewStatus,
    createdAt: e.createdAt,
    updatedAt: e.updatedAt,
  };
}

/** GET — returns a friend's Drive-synced journal trades & comments (accepted friends or owner).
 * Supports optional backward-compatible cursor pagination via ?limit=N&cursor=entryId|offset.
 */
export async function GET(request: Request) {
  const t0 = performance.now();
  const url = new URL(request.url);
  const resolved = await resolveFriendTargetByHandle(request, url.searchParams.get("handle"));
  if (!resolved.ok) {
    return NextResponse.json({ error: resolved.error }, { status: resolved.status });
  }

  if (rateLimited(`friend-journal:${clientKey(request, resolved.viewerEmail)}`, 60, 60_000)) {
    return tooManyRequestsResponse(60);
  }

  const [doc, comments] = await Promise.all([
    readFriendJournalDoc(resolved.target),
    listCommentsForOwner(resolved.target.email, resolved.viewerEmail),
  ]);

  const rawEntries = (doc?.entries ?? []).slice().sort((a, b) => {
    const cmp = b.date.localeCompare(a.date);
    return cmp !== 0 ? cmp : (b.createdAt ?? 0) - (a.createdAt ?? 0);
  });

  const total = rawEntries.length;
  const limitParam = url.searchParams.get("limit");
  const cursorParam = url.searchParams.get("cursor");

  let startIdx = 0;
  if (cursorParam) {
    const byId = rawEntries.findIndex((e) => e.id === cursorParam);
    if (byId >= 0) {
      startIdx = byId + 1;
    } else if (/^\d+$/.test(cursorParam)) {
      startIdx = Math.min(Number(cursorParam), total);
    }
  }

  let pagedEntries = rawEntries.slice(startIdx);
  let hasMore = false;
  let nextCursor: string | null = null;
  if (limitParam !== null) {
    const limit = Math.max(1, Math.min(500, Math.floor(Number(limitParam) || 50)));
    hasMore = startIdx + limit < total;
    pagedEntries = pagedEntries.slice(0, limit);
    nextCursor = hasMore && pagedEntries.length > 0 ? pagedEntries[pagedEntries.length - 1]!.id : null;
  }

  const displayName =
    resolved.target.name?.trim().split(/\s+/)[0]?.replace(/@.*/, "") ||
    resolved.target.handle ||
    "Trader";

  return NextResponse.json(
    {
      handle: resolved.target.handle,
      displayName,
      isSelf: resolved.isSelf,
      currency: doc?.settings?.currency ?? "USD",
      startingEquity: doc?.settings?.startingEquity ?? 10000,
      entries: pagedEntries.map(sanitizeEntry),
      total,
      hasMore,
      nextCursor,
      plans: (doc?.plans ?? []).map((p) => ({
        id: p.id,
        date: p.date,
        instrument: p.instrument,
        playbookName: p.playbookName,
        thesis: p.thesis,
        drawOnLiquidity: p.drawOnLiquidity,
        emotionalState: p.emotionalState,
      })),
      comments,
    },
    { headers: { "Server-Timing": serverTimingHeader({ total: performance.now() - t0 }) } },
  );
}

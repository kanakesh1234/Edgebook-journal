import { NextResponse } from "next/server";
import { clientKey, rateLimited } from "@/lib/server/auth";
import { getAccount } from "@/lib/server/accounts";
import { resolveFriendTargetByHandle } from "@/lib/server/friend-drive";
import { addComment, deleteComment, listCommentsForOwner } from "@/lib/server/friend-comments";
import { serverTimingHeader } from "@/lib/server/logger";
import { assertPlainObject, readBoundedJson, tooManyRequestsResponse } from "@/lib/server/validate";

export const dynamic = "force-dynamic";

/** GET — list comments on a friend's journal or specific trade (`?handle=...&entryId=...&limit=50&cursor=...`). */
export async function GET(request: Request) {
  const started = performance.now();
  const url = new URL(request.url);
  const resolved = await resolveFriendTargetByHandle(request, url.searchParams.get("handle"));
  if (!resolved.ok) {
    return NextResponse.json({ error: resolved.error }, { status: resolved.status });
  }

  const entryId = url.searchParams.get("entryId")?.trim().slice(0, 80) || undefined;
  const rawLimit = url.searchParams.get("limit");
  const limit = rawLimit != null ? Math.min(100, Math.max(1, Number.parseInt(rawLimit, 10) || 50)) : 50;
  const cursor = url.searchParams.get("cursor")?.trim() || null;

  const all = await listCommentsForOwner(resolved.target.email, resolved.viewerEmail, entryId);
  let startIdx = 0;
  if (cursor) {
    const idx = all.findIndex((c) => c.id === cursor);
    if (idx >= 0) startIdx = idx + 1;
  }
  const page = all.slice(startIdx, startIdx + limit);
  const hasMore = startIdx + limit < all.length;
  const nextCursor = hasMore ? page[page.length - 1]?.id ?? null : null;

  return NextResponse.json(
    { comments: page, nextCursor, hasMore, total: all.length },
    { headers: { "Server-Timing": serverTimingHeader({ total: performance.now() - started }) } },
  );
}

/** POST — post a comment (with optional attached / inline http(s) links) on a friend's shared trade. */
export async function POST(request: Request) {
  const parsed = await readBoundedJson(request, 64 * 1024);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: parsed.status });
  }
  const objCheck = assertPlainObject(parsed.value, "body");
  if (!objCheck.ok) {
    return NextResponse.json({ error: objCheck.error }, { status: 400 });
  }
  const raw = objCheck.value as {
    handle?: unknown;
    entryId?: unknown;
    body?: unknown;
    links?: unknown;
  };
  const resolved = await resolveFriendTargetByHandle(
    request,
    typeof raw.handle === "string" ? raw.handle : null,
  );
  if (!resolved.ok) {
    return NextResponse.json({ error: resolved.error }, { status: resolved.status });
  }

  if (rateLimited(`friend-comment-post:${clientKey(request, resolved.viewerEmail)}`, 40, 60_000)) {
    return tooManyRequestsResponse(30);
  }

  const authorAccount = await getAccount(resolved.viewerEmail);
  const authorHandle = authorAccount?.handle || "trader";
  const authorName = authorAccount?.name || authorHandle;

  const entryId = typeof raw.entryId === "string" ? raw.entryId : "general";
  const body = typeof raw.body === "string" ? raw.body : "";
  const comment = await addComment({
    ownerEmail: resolved.target.email,
    entryId,
    authorEmail: resolved.viewerEmail,
    authorHandle,
    authorName,
    body,
    links: raw.links,
  });

  if (!comment) {
    return NextResponse.json({ error: "empty_comment" }, { status: 400 });
  }
  return NextResponse.json({ comment }, { status: 201 });
}

/** DELETE — remove a comment (permitted for comment author or journal owner). */
export async function DELETE(request: Request) {
  const url = new URL(request.url);
  const resolved = await resolveFriendTargetByHandle(request, url.searchParams.get("handle"));
  if (!resolved.ok) {
    return NextResponse.json({ error: resolved.error }, { status: resolved.status });
  }

  const commentId = url.searchParams.get("commentId")?.trim().slice(0, 80) ?? "";
  if (!commentId) {
    return NextResponse.json({ error: "comment_id_required" }, { status: 400 });
  }

  const deleted = await deleteComment({
    ownerEmail: resolved.target.email,
    commentId,
    actorEmail: resolved.viewerEmail,
  });
  if (!deleted) {
    return NextResponse.json({ error: "not_permitted" }, { status: 403 });
  }
  return NextResponse.json({ ok: true });
}

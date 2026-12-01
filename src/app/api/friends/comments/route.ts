import { NextResponse } from "next/server";
import { clientKey, rateLimited } from "@/lib/server/auth";
import { getAccount } from "@/lib/server/accounts";
import { resolveFriendTargetByHandle } from "@/lib/server/friend-drive";
import { addComment, deleteComment, listCommentsForOwner } from "@/lib/server/friend-comments";

export const dynamic = "force-dynamic";

/** GET — list comments on a friend's journal or specific trade (`?handle=...&entryId=...`). */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const resolved = await resolveFriendTargetByHandle(request, url.searchParams.get("handle"));
  if (!resolved.ok) {
    return NextResponse.json({ error: resolved.error }, { status: resolved.status });
  }

  const entryId = url.searchParams.get("entryId")?.trim().slice(0, 80) || undefined;
  const comments = await listCommentsForOwner(resolved.target.email, resolved.viewerEmail, entryId);
  return NextResponse.json({ comments });
}

/** POST — post a comment (with optional attached / inline http(s) links) on a friend's shared trade. */
export async function POST(request: Request) {
  const raw = (await request.json().catch(() => ({}))) as {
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
    return NextResponse.json({ error: "rate_limited" }, { status: 429 });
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

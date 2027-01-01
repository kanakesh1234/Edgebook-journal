import { NextResponse } from "next/server";
import { clientKey, rateLimited, sessionEmail } from "@/lib/server/auth";
import { listAccounts, findByHandle, setJournalSharing } from "@/lib/server/accounts";
import { listFor, respond, sendRequest, terminate } from "@/lib/server/friends";
import { publicMetricsFor } from "@/lib/server/metrics";
import { readBoundedJson, tooManyRequestsResponse } from "@/lib/server/validate";
import { serverTimingHeader } from "@/lib/server/logger";

export const dynamic = "force-dynamic";

/** Safe public display name — NEVER falls back to an email address. */
function safeDisplayName(name?: string | null, handle?: string | null): string {
  const first = name?.trim().split(/\s+/)[0] ?? "";
  if (first && !first.includes("@")) return first.slice(0, 40);
  return handle || "Trader";
}

/** Bounded-concurrency async mapper so friend metrics fan-out never floods Drive. */
async function mapWithConcurrency<T, R>(
  items: T[],
  concurrency: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await fn(items[idx]!);
    }
  });
  await Promise.all(workers);
  return results;
}

/** GET — friends list (with competition-safe metrics) + pending requests + caller's own handle. */
export async function GET(request: Request) {
  const t0 = performance.now();
  const me = sessionEmail(request);
  if (!me) return NextResponse.json({ error: "not_logged_in" }, { status: 401 });

  const url = new URL(request.url);
  const searchHandle = url.searchParams.get("search");

  // Search by @handle — returns only handle + safe display name, never email.
  if (searchHandle) {
    if (rateLimited(`friend-search:${clientKey(request, me)}`, 30, 60_000)) {
      return tooManyRequestsResponse(60);
    }
    const target = await findByHandle(searchHandle.slice(0, 40));
    if (!target || target.email.toLowerCase() === me.toLowerCase()) {
      return NextResponse.json({ results: [] });
    }
    return NextResponse.json({
      results: [{ handle: target.handle, displayName: safeDisplayName(target.name, target.handle) }],
    });
  }

  if (rateLimited(`friends-list:${clientKey(request, me)}`, 120, 60_000)) {
    return tooManyRequestsResponse(60);
  }

  // Single accounts read + friends list in parallel eliminates per-pending-friend getAccount() N+1 queries.
  const [records, accounts] = await Promise.all([listFor(me), listAccounts()]);
  const accountByEmail = new Map(accounts.map((a) => [a.email.toLowerCase(), a]));
  const myAccount = accountByEmail.get(me.toLowerCase()) ?? null;

  const pendingIncoming: { id: string; handle?: string; displayName: string }[] = [];
  const pendingOutgoing: { id: string; handle?: string; displayName: string }[] = [];
  const acceptedRecords: { id: string; otherEmail: string }[] = [];

  for (const r of records) {
    const isOutgoing = r.from.toLowerCase() === me.toLowerCase();
    const otherEmail = isOutgoing ? r.to : r.from;
    if (r.status === "pending") {
      const acct = accountByEmail.get(otherEmail.toLowerCase());
      const item = {
        id: r.id,
        handle: acct?.handle,
        displayName: safeDisplayName(acct?.name, acct?.handle),
      };
      if (isOutgoing) pendingOutgoing.push(item);
      else pendingIncoming.push(item);
    } else if (r.status === "accepted") {
      acceptedRecords.push({ id: r.id, otherEmail });
    }
  }

  const resolvedMetrics = await mapWithConcurrency(acceptedRecords, 4, async ({ id, otherEmail }) => {
    const metrics = await publicMetricsFor(otherEmail);
    return metrics ? { id, ...metrics } : null;
  });

  const friends = resolvedMetrics.filter(
    (m): m is { id: string } & NonNullable<Awaited<ReturnType<typeof publicMetricsFor>>> => m !== null,
  );

  friends.sort((a, b) => b.processScore - a.processScore);
  return NextResponse.json(
    {
      myHandle: myAccount?.handle ?? null,
      myShareEnabled: myAccount?.shareJournalWithFriends !== false,
      friends,
      pendingIncoming,
      pendingOutgoing,
    },
    { headers: { "Server-Timing": serverTimingHeader({ total: performance.now() - t0 }) } },
  );
}

/** POST — actions: request | respond | remove | block | set_sharing. */
export async function POST(request: Request) {
  const me = sessionEmail(request);
  if (!me) return NextResponse.json({ error: "not_logged_in" }, { status: 401 });

  if (rateLimited(`friends:${clientKey(request, me)}`, 60, 60_000)) {
    return tooManyRequestsResponse(60);
  }

  const parsed = await readBoundedJson<Record<string, unknown>>(request, 64 * 1024);
  if (!parsed.ok) {
    return NextResponse.json({ error: "invalid_body", message: parsed.error }, { status: parsed.status });
  }
  const raw = parsed.value;
  const body = {
    action: typeof raw.action === "string" ? raw.action : "",
    handle: typeof raw.handle === "string" ? raw.handle.trim().slice(0, 40) : "",
    recordId: typeof raw.recordId === "string" ? raw.recordId.trim().slice(0, 80) : "",
    status: (raw.status === "accepted" ? "accepted" : raw.status === "declined" ? "declined" : null) as
      | "accepted"
      | "declined"
      | null,
  };

  if (body.action === "request") {
    if (!body.handle) return NextResponse.json({ error: "handle_required" }, { status: 400 });
    const target = await findByHandle(body.handle);
    if (!target) return NextResponse.json({ error: "not_found" }, { status: 404 });
    if (target.email.toLowerCase() === me.toLowerCase()) return NextResponse.json({ error: "self" }, { status: 400 });
    const record = await sendRequest(me, target.email);
    if (!record) return NextResponse.json({ error: "already_pending_or_friends" }, { status: 409 });
    return NextResponse.json({ ok: true, status: record.status });
  }

  if (body.action === "respond" && body.recordId && body.status) {
    const record = await respond(body.recordId, me, body.status);
    if (!record) return NextResponse.json({ error: "not_permitted" }, { status: 403 });
    return NextResponse.json({ ok: true, status: record.status });
  }

  if (body.action === "remove" && body.recordId) {
    const record = await terminate(body.recordId, me, false);
    if (!record) return NextResponse.json({ error: "not_permitted" }, { status: 403 });
    return NextResponse.json({ ok: true });
  }

  if (body.action === "block" && body.recordId) {
    const record = await terminate(body.recordId, me, true);
    if (!record) return NextResponse.json({ error: "not_permitted" }, { status: 403 });
    return NextResponse.json({ ok: true });
  }

  if (body.action === "set_sharing" && typeof raw.enabled === "boolean") {
    const updated = await setJournalSharing(me, raw.enabled);
    if (updated === null) return NextResponse.json({ error: "no_account" }, { status: 404 });
    return NextResponse.json({ ok: true, enabled: updated });
  }

  return NextResponse.json({ error: "unknown_action" }, { status: 400 });
}

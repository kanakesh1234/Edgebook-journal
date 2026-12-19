import crypto from "node:crypto";
import os from "node:os";
import QRCode from "qrcode";
import { NextResponse, type NextRequest } from "next/server";
import type { BacktestSyncSnapshot } from "@/lib/backtesting/sync-transport";
import {
  CommandDeduplicator,
  PerDeviceRateLimiter,
  SYNC_HEARTBEAT_INTERVAL_MS,
  SYNC_PEER_ALIVE_WINDOW_MS,
  SYNC_PEER_TOUCH_INTERVAL_MS,
  SYNC_SESSION_TTL_MS,
  applySyncPayload,
  isAllowedBacktestControl,
  isSessionExpired,
  isValidSyncId,
  isValidSyncToken,
  pruneActivePeers,
  type SupabaseChannelAuth,
  type SyncCommandEnvelope,
  type SyncTransportMode,
} from "@/lib/backtesting/sync-protocol";
import {
  deleteMetaFile,
  isAdminDriveConfigured,
  readMetaJson,
  updateMetaJson,
  writeMetaJson,
} from "@/lib/server/admin-drive";
import {
  isSupabaseSyncConfigured,
  mintSupabaseSyncJwt,
} from "@/lib/server/supabase-sync-auth";
import { clientKey, rateLimited, requiresAuth, sessionOf } from "@/lib/server/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type SseSender = (event: string, data: unknown) => void;

interface SyncSessionRecord {
  token: string;
  paneId: string;
  createdAt: number;
  expiresAt: number;
  rev: number;
  latestSnapshot: BacktestSyncSnapshot | null;
  hosts: Set<SseSender>;
  clientsByDevice: Map<string, Set<SseSender>>;
  dedupe: CommandDeduplicator;
  rateLimiter: PerDeviceRateLimiter;
}

interface PersistedSyncRecord {
  token: string;
  paneId: string;
  createdAt: number;
  expiresAt: number;
  rev: number;
  latestSnapshot: BacktestSyncSnapshot | null;
  peers: Record<string, number>;
  recentCommandIds: string[];
  pendingControls: SyncCommandEnvelope[];
}

// Keep registry on globalThis so Next.js dev HMR preserves active sessions across reloads.
const g = globalThis as unknown as {
  __edgebookBacktestSync?: Map<string, SyncSessionRecord>;
  __edgebookBacktestSyncPollLimiter?: PerDeviceRateLimiter;
  __edgebookBacktestSyncRevoked?: Map<string, number>;
};
const sessions = (g.__edgebookBacktestSync ??= new Map<string, SyncSessionRecord>());
const pollRateLimiter = (g.__edgebookBacktestSyncPollLimiter ??= new PerDeviceRateLimiter(25, 5_000));
const revokedTokens = (g.__edgebookBacktestSyncRevoked ??= new Map<string, number>());

function metaFileName(token: string): string {
  return `bt-sync-${token}.json`;
}

function isTokenRevoked(token: string): boolean {
  const ts = revokedTokens.get(token);
  if (ts === undefined) return false;
  if (Date.now() - ts > SYNC_SESSION_TTL_MS * 2) {
    revokedTokens.delete(token);
    return false;
  }
  return true;
}

function markTokenRevoked(token: string): void {
  revokedTokens.set(token, Date.now());
  if (revokedTokens.size > 1_000) {
    const oldest = revokedTokens.keys().next().value;
    if (oldest !== undefined) revokedTokens.delete(oldest);
  }
}

/**
 * Selects the active sync transport mode:
 * - Explicit overrides via EDGEBOOK_SYNC_STORE: "memory" | "supabase" | "drive"
 * - On Vercel: prefers "supabase" (Realtime Broadcast + Presence) when configured,
 *   falling back automatically to "poll" (Admin Drive) when Supabase env vars are missing.
 * - On localhost: defaults to zero-latency in-memory "sse" unless overridden.
 */
function activeMode(): SyncTransportMode {
  const override = (process.env.EDGEBOOK_SYNC_STORE ?? "").trim().toLowerCase();
  if (override === "memory" || override === "sse") return "sse";
  if (override === "drive" || override === "poll") {
    return isAdminDriveConfigured() ? "poll" : "sse";
  }
  if (override === "supabase") {
    if (isSupabaseSyncConfigured()) return "supabase";
    return isAdminDriveConfigured() ? "poll" : "sse";
  }
  if (process.env.VERCEL) {
    if (isSupabaseSyncConfigured()) return "supabase";
    if (isAdminDriveConfigured()) return "poll";
  }
  return "sse";
}

function shouldPersistToDrive(mode: SyncTransportMode): boolean {
  if (!isAdminDriveConfigured()) return false;
  // Persist initial session metadata in Drive for both poll and supabase modes so
  // cross-lambda hydration and mid-session supabase -> Drive fallback work seamlessly.
  return mode === "poll" || mode === "supabase";
}

function tryMintChannelAuth(
  token: string,
  role: "host" | "client",
  expiresAt: number,
  clientId?: string,
): SupabaseChannelAuth | null {
  if (!isSupabaseSyncConfigured()) return null;
  try {
    const minted = mintSupabaseSyncJwt({ token, role, clientId, expiresAt });
    return {
      url: minted.url,
      publishableKey: minted.publishableKey,
      channel: minted.channel,
      jwt: minted.jwt,
      expiresAt: minted.expiresAt,
      privateChannel: minted.privateChannel,
    };
  } catch {
    return null;
  }
}

function countConnectedDevices(rec: SyncSessionRecord): number {
  let count = 0;
  for (const senders of rec.clientsByDevice.values()) {
    if (senders.size > 0) count += 1;
  }
  return count;
}

function broadcastToClients(rec: SyncSessionRecord, event: string, data: unknown) {
  for (const senders of rec.clientsByDevice.values()) {
    for (const send of senders) send(event, data);
  }
}

function broadcastPeerCount(rec: SyncSessionRecord) {
  const count = countConnectedDevices(rec);
  const payload = { connected: count > 0, count };
  for (const send of rec.hosts) send("peer", payload);
}

function pruneExpired() {
  const now = Date.now();
  for (const [token, rec] of sessions.entries()) {
    if (isSessionExpired(rec.expiresAt, now)) {
      broadcastToClients(rec, "revoked", { reason: "expired" });
      for (const send of rec.hosts) send("revoked", { reason: "expired" });
      sessions.delete(token);
    }
  }
}

function detectLanIpv4(): string | null {
  try {
    const nets = os.networkInterfaces();
    // Prefer Wi-Fi / Ethernet en0, en1 first on macOS
    const preferred = ["en0", "en1", "wlan0", "eth0"];
    const names = [...preferred, ...Object.keys(nets).filter((k) => !preferred.includes(k))];
    for (const name of names) {
      const addrs = nets[name];
      if (!addrs) continue;
      for (const addr of addrs) {
        if (addr.family === "IPv4" && !addr.internal && !addr.address.startsWith("169.254.")) {
          return addr.address;
        }
      }
    }
  } catch {
    // ignore
  }
  return null;
}

function isLoopbackHost(hostWithPort: string): boolean {
  const hostOnly = hostWithPort.replace(/^\[|\]$/g, "").replace(/:\d+$/, "").toLowerCase();
  return hostOnly === "localhost" || hostOnly === "127.0.0.1" || hostOnly === "0.0.0.0" || hostOnly === "::1";
}

function resolvePhoneUrl(request: NextRequest, token: string): { lanIp: string | null; lanUrl: string } {
  const rawHost =
    request.headers.get("x-forwarded-host") ??
    request.headers.get("host") ??
    "localhost:3000";
  const reqHost = rawHost.split(",")[0].trim();

  const forwardedProto = request.headers.get("x-forwarded-proto")?.split(",")[0].trim().toLowerCase();
  const proto =
    forwardedProto === "https" || forwardedProto === "http"
      ? forwardedProto
      : request.nextUrl.protocol === "https:"
        ? "https"
        : "http";

  let lanIp: string | null = null;
  let hostForPhone = reqHost;
  if (isLoopbackHost(reqHost)) {
    const port = reqHost.includes(":") ? reqHost.split(":").pop() || "3000" : "3000";
    lanIp = detectLanIpv4();
    hostForPhone = lanIp ? `${lanIp}:${port}` : reqHost;
  }

  const lanUrl = `${proto}://${hostForPhone}/backtesting/remote?t=${encodeURIComponent(token)}`;
  return { lanIp, lanUrl };
}

async function readPersistedSession(
  token: string,
): Promise<{ status: "ok"; rec: PersistedSyncRecord } | { status: "expired" | "not_found" }> {
  if (!isValidSyncToken(token) || isTokenRevoked(token)) return { status: "not_found" };
  const rec = await readMetaJson<PersistedSyncRecord | null>(metaFileName(token), null);
  if (!rec) return { status: "not_found" };
  if (isSessionExpired(rec.expiresAt)) {
    void deleteMetaFile(metaFileName(token)).catch(() => {});
    return { status: "expired" };
  }
  return { status: "ok", rec };
}

export async function GET(request: NextRequest) {
  if (request.nextUrl.searchParams.get("lan") === "1") {
    return NextResponse.json(
      { lanIp: detectLanIpv4() },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }
  const token = request.nextUrl.searchParams.get("token") ?? "";
  const initOnly = request.nextUrl.searchParams.get("init") === "1";
  const poll = request.nextUrl.searchParams.get("poll") === "1";
  const role = request.nextUrl.searchParams.get("role") === "host" ? "host" : "client";
  const rawClientId = request.nextUrl.searchParams.get("clientId") ?? "";
  const clientId = isValidSyncId(rawClientId) ? rawClientId : "anon-client";
  const sinceRev = Number(request.nextUrl.searchParams.get("sinceRev") ?? "0") || 0;
  const baseMode = activeMode();
  const mode: SyncTransportMode = poll && baseMode === "supabase" ? "poll" : baseMode;

  if (isTokenRevoked(token)) {
    if (initOnly || poll) {
      return NextResponse.json(
        { status: "not_found", mode, rev: 0, snapshot: null },
        { status: 200, headers: { "Cache-Control": "no-store" } },
      );
    }
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(`event: revoked\ndata: ${JSON.stringify({ reason: "ended" })}\n\n`));
        controller.close();
      },
    });
    return new Response(stream, {
      status: 200,
      headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform" },
    });
  }

  /* ---- Supabase Realtime init handshake (mints short-lived channel-scoped ES256 JWT) ---- */
  if (mode === "supabase" && initOnly) {
    if (rateLimited(`bt-sync-init:${clientKey(request)}`, 30, 60_000)) {
      return NextResponse.json({ error: "rate_limited" }, { status: 429 });
    }
    if (!isValidSyncToken(token)) {
      return NextResponse.json(
        { status: "not_found", mode, rev: 0, snapshot: null },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }
    pruneExpired();
    const memRec = isValidSyncToken(token) ? sessions.get(token) : undefined;
    if (memRec) {
      if (isSessionExpired(memRec.expiresAt)) {
        sessions.delete(token);
        return NextResponse.json(
          { status: "expired", mode, rev: 0, snapshot: null },
          { status: 200, headers: { "Cache-Control": "no-store" } },
        );
      }
      const supabase = tryMintChannelAuth(token, "client", memRec.expiresAt, clientId);
      const effectiveMode: SyncTransportMode = supabase ? "supabase" : "poll";
      return NextResponse.json(
        {
          status: memRec.latestSnapshot ? "ok" : "pending",
          mode: effectiveMode,
          rev: memRec.rev,
          expiresAt: memRec.expiresAt,
          snapshot: memRec.latestSnapshot,
          supabase,
        },
        { status: 200, headers: { "Cache-Control": "no-store" } },
      );
    }

    if (isAdminDriveConfigured()) {
      const lookup = await readPersistedSession(token);
      if (lookup.status !== "ok") {
        return NextResponse.json(
          { status: lookup.status, mode, rev: 0, snapshot: null },
          { status: 200, headers: { "Cache-Control": "no-store" } },
        );
      }
      const rec = lookup.rec;
      const supabase = tryMintChannelAuth(token, "client", rec.expiresAt, clientId);
      const effectiveMode: SyncTransportMode = supabase ? "supabase" : "poll";
      return NextResponse.json(
        {
          status: rec.latestSnapshot ? "ok" : "pending",
          mode: effectiveMode,
          rev: rec.rev,
          expiresAt: rec.expiresAt,
          snapshot: rec.latestSnapshot,
          supabase,
        },
        { status: 200, headers: { "Cache-Control": "no-store" } },
      );
    }

    return NextResponse.json(
      { status: "not_found", mode, rev: 0, snapshot: null },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }

  /* ---- Serverless persistent Drive mode (Vercel / automatic fallback) ---- */
  if (mode === "poll") {
    const now = Date.now();
    // On localhost fallback (no Drive write yet), serve from memory if present
    const memFallback = !process.env.VERCEL && isValidSyncToken(token) ? sessions.get(token) : undefined;
    if (memFallback && !isAdminDriveConfigured()) {
      if (isSessionExpired(memFallback.expiresAt, now)) {
        sessions.delete(token);
        return NextResponse.json({ status: "expired", mode, rev: 0, snapshot: null }, { status: 200 });
      }
      if (role === "host") {
        return NextResponse.json({ status: "ok", mode, connected: false, count: 0, expiresAt: memFallback.expiresAt, controls: [] });
      }
      return NextResponse.json({
        status: memFallback.rev > sinceRev ? "ok" : "unchanged",
        mode,
        rev: memFallback.rev,
        expiresAt: memFallback.expiresAt,
        snapshot: memFallback.rev > sinceRev ? memFallback.latestSnapshot : null,
      });
    }

    if (initOnly || (poll && role === "client")) {
      const lookup = await readPersistedSession(token);
      if (lookup.status !== "ok") {
        return NextResponse.json(
          { status: lookup.status, mode, rev: 0, snapshot: null },
          { status: 200, headers: { "Cache-Control": "no-store" } },
        );
      }
      const rec = lookup.rec;
      const prevSeen = rec.peers?.[clientId] ?? 0;

      if (initOnly || now - prevSeen > SYNC_PEER_TOUCH_INTERVAL_MS) {
        await updateMetaJson<PersistedSyncRecord | null, void>(
          metaFileName(token),
          null,
          (cur) => {
            if (!cur || isSessionExpired(cur.expiresAt)) return { result: undefined };
            const { activePeers } = pruneActivePeers(cur.peers ?? {}, Date.now(), SYNC_PEER_ALIVE_WINDOW_MS);
            activePeers[clientId] = Date.now();
            return { next: { ...cur, peers: activePeers }, result: undefined };
          },
        ).catch(() => {});
      }

      if (initOnly) {
        return NextResponse.json(
          {
            status: rec.latestSnapshot ? "ok" : "pending",
            mode,
            rev: rec.rev,
            expiresAt: rec.expiresAt,
            snapshot: rec.latestSnapshot,
          },
          { status: 200, headers: { "Cache-Control": "no-store" } },
        );
      }

      if (!rec.latestSnapshot) {
        return NextResponse.json(
          { status: "pending", mode, rev: rec.rev, expiresAt: rec.expiresAt, snapshot: null },
          { status: 200, headers: { "Cache-Control": "no-store" } },
        );
      }
      if (rec.rev > sinceRev) {
        return NextResponse.json(
          { status: "ok", mode, rev: rec.rev, expiresAt: rec.expiresAt, snapshot: rec.latestSnapshot },
          { status: 200, headers: { "Cache-Control": "no-store" } },
        );
      }
      return NextResponse.json(
        { status: "unchanged", mode, rev: rec.rev, expiresAt: rec.expiresAt, snapshot: null },
        { status: 200, headers: { "Cache-Control": "no-store" } },
      );
    }

    if (poll && role === "host") {
      const lookup = await readPersistedSession(token);
      if (lookup.status !== "ok") {
        return NextResponse.json(
          { status: lookup.status, mode, connected: false, count: 0, controls: [] },
          { status: 200, headers: { "Cache-Control": "no-store" } },
        );
      }
      const rec = lookup.rec;
      const { connected, count } = pruneActivePeers(rec.peers ?? {}, now, SYNC_PEER_ALIVE_WINDOW_MS);
      let controls: SyncCommandEnvelope[] = [];
      if (rec.pendingControls.length > 0) {
        controls = await updateMetaJson<PersistedSyncRecord | null, SyncCommandEnvelope[]>(
          metaFileName(token),
          null,
          (cur) => {
            if (!cur || cur.pendingControls.length === 0) return { result: [] };
            const drained = [...cur.pendingControls];
            return { next: { ...cur, pendingControls: [] }, result: drained };
          },
        ).catch(() => []);
      }
      return NextResponse.json(
        { status: "ok", mode, connected, count, expiresAt: rec.expiresAt, controls },
        { status: 200, headers: { "Cache-Control": "no-store" } },
      );
    }

    const lookup = await readPersistedSession(token);
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        if (lookup.status !== "ok") {
          controller.enqueue(encoder.encode(`event: revoked\ndata: ${JSON.stringify({ reason: lookup.status })}\n\n`));
        } else if (role === "client" && lookup.rec.latestSnapshot) {
          controller.enqueue(encoder.encode(`event: snapshot\ndata: ${JSON.stringify(lookup.rec.latestSnapshot)}\n\n`));
        }
        controller.close();
      },
    });
    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
      },
    });
  }

  /* ---- Local in-memory SSE mode ---- */
  pruneExpired();
  const rec = isValidSyncToken(token) ? sessions.get(token) : undefined;

  if (initOnly) {
    if (!rec) {
      return NextResponse.json(
        { status: "not_found", mode, rev: 0, snapshot: null },
        { status: 200, headers: { "Cache-Control": "no-store" } },
      );
    }
    return NextResponse.json(
      {
        status: rec.latestSnapshot ? "ok" : "pending",
        mode,
        rev: rec.rev,
        expiresAt: rec.expiresAt,
        snapshot: rec.latestSnapshot,
      },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (!rec) {
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode(`event: revoked\ndata: ${JSON.stringify({ reason: "not_found" })}\n\n`));
        controller.close();
      },
    });
    return new Response(stream, {
      status: 200,
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache, no-transform",
        Connection: "keep-alive",
      },
    });
  }

  const encoder = new TextEncoder();
  let cleanup = () => {};

  const stream = new ReadableStream({
    start(controller) {
      const send: SseSender = (event: string, data: unknown) => {
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          // stream already closed
        }
      };

      const heartbeat = setInterval(() => {
        const now = Date.now();
        if (isSessionExpired(rec.expiresAt, now)) {
          send("revoked", { reason: "expired" });
          cleanup();
          try {
            controller.close();
          } catch {
            // ignore
          }
          sessions.delete(token);
          return;
        }
        send("heartbeat", { ts: now, expiresAt: rec.expiresAt });
      }, SYNC_HEARTBEAT_INTERVAL_MS);

      if (role === "host") {
        rec.hosts.add(send);
        const count = countConnectedDevices(rec);
        send("peer", { connected: count > 0, count });
        send("heartbeat", { ts: Date.now(), expiresAt: rec.expiresAt });
      } else {
        let bucket = rec.clientsByDevice.get(clientId);
        if (!bucket) {
          bucket = new Set<SseSender>();
          rec.clientsByDevice.set(clientId, bucket);
        }
        bucket.add(send);
        send("heartbeat", { ts: Date.now(), expiresAt: rec.expiresAt });
        if (rec.latestSnapshot) {
          send("snapshot", rec.latestSnapshot);
        }
        broadcastPeerCount(rec);
      }

      cleanup = () => {
        clearInterval(heartbeat);
        if (role === "host") {
          rec.hosts.delete(send);
        } else {
          const bucket = rec.clientsByDevice.get(clientId);
          if (bucket) {
            bucket.delete(send);
            if (bucket.size === 0) rec.clientsByDevice.delete(clientId);
          }
          broadcastPeerCount(rec);
        }
      };

      request.signal.addEventListener("abort", () => {
        cleanup();
        try {
          controller.close();
        } catch {
          // ignore
        }
      });
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}

export async function POST(request: NextRequest) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const action = String(body.action ?? "");
  const forcePoll = body.forcePoll === true;
  const baseMode = activeMode();
  const mode: SyncTransportMode = forcePoll && baseMode === "supabase" ? "poll" : baseMode;

  if (action === "create") {
    const session = sessionOf(request);
    if (requiresAuth() && !session) {
      return NextResponse.json({ error: "unauthorized" }, { status: 401 });
    }
    if (rateLimited(`bt-sync-create:${clientKey(request, session?.email)}`, 20, 60_000)) {
      return NextResponse.json({ error: "rate_limited" }, { status: 429 });
    }
    const paneId = String(body.paneId ?? "pane-1");
    const initialSnapshot = (body.snapshot as BacktestSyncSnapshot | undefined) ?? null;
    const requestedToken = body.token;
    const token =
      isValidSyncToken(requestedToken) &&
      !isTokenRevoked(requestedToken) &&
      !sessions.has(requestedToken)
        ? requestedToken
        : crypto.randomBytes(16).toString("base64url");
    const skipQrSvg = body.skipQrSvg === true;
    const now = Date.now();
    const expiresAt = now + SYNC_SESSION_TTL_MS;

    let supabase: SupabaseChannelAuth | null = null;
    let effectiveMode: SyncTransportMode = mode;

    if (mode === "supabase") {
      supabase = tryMintChannelAuth(token, "host", expiresAt);
      if (!supabase) {
        effectiveMode = isAdminDriveConfigured() ? "poll" : "sse";
      }
    }

    if (effectiveMode !== "poll") {
      pruneExpired();
      const rec: SyncSessionRecord = {
        token,
        paneId,
        createdAt: now,
        expiresAt,
        rev: initialSnapshot ? 1 : 0,
        latestSnapshot: initialSnapshot,
        hosts: new Set(),
        clientsByDevice: new Map(),
        dedupe: new CommandDeduplicator(),
        rateLimiter: new PerDeviceRateLimiter(25, 5_000),
      };
      sessions.set(token, rec);
    }

    const { lanIp, lanUrl } = resolvePhoneUrl(request, token);
    const qrPromise = skipQrSvg
      ? Promise.resolve("")
      : QRCode.toString(lanUrl, {
          type: "svg",
          margin: 1,
          errorCorrectionLevel: "M",
          color: { dark: "#0B0B0D", light: "#FFFFFF" },
        });

    const drivePromise = shouldPersistToDrive(effectiveMode)
      ? writeMetaJson(metaFileName(token), {
          token,
          paneId,
          createdAt: now,
          expiresAt,
          rev: initialSnapshot ? 1 : 0,
          latestSnapshot: initialSnapshot,
          peers: {},
          recentCommandIds: [],
          pendingControls: [],
        } satisfies PersistedSyncRecord).catch(() => {
          if (effectiveMode === "poll") effectiveMode = "sse";
        })
      : Promise.resolve();

    const [qrSvg] = await Promise.all([qrPromise, drivePromise]);

    return NextResponse.json({
      token,
      lanIp,
      lanUrl,
      qrSvg,
      expiresAt,
      mode: effectiveMode,
      supabase,
    });
  }

  const token = String(body.token ?? "");
  if (!isValidSyncToken(token) || isTokenRevoked(token)) {
    return NextResponse.json({ error: "session_not_found" }, { status: 404 });
  }

  /* ---- Serverless persistent Drive mode (Vercel or fallback) ---- */
  if (mode === "poll") {
    if (action === "snapshot") {
      const snapshot = body.snapshot as BacktestSyncSnapshot | undefined;
      if (!snapshot) return NextResponse.json({ error: "missing_snapshot" }, { status: 400 });

      const memSeed = sessions.get(token);
      const result = await updateMetaJson<
        PersistedSyncRecord | null,
        { status: "ok" | "not_found" | "expired"; peers: number; needFull: boolean }
      >(metaFileName(token), null, (cur) => {
        if (!cur) {
          if (!forcePoll && !memSeed) return { result: { status: "not_found", peers: 0, needFull: false } };
          const now = Date.now();
          const seededExpiresAt = memSeed?.expiresAt ?? snapshot.expiresAt ?? (now + SYNC_SESSION_TTL_MS);
          if (isSessionExpired(seededExpiresAt, now)) {
            return { result: { status: "expired", peers: 0, needFull: false } };
          }
          const seeded: PersistedSyncRecord = {
            token,
            paneId: memSeed?.paneId ?? snapshot.paneId ?? "pane-1",
            createdAt: memSeed?.createdAt ?? now,
            expiresAt: seededExpiresAt,
            rev: 1,
            latestSnapshot: snapshot,
            peers: {},
            recentCommandIds: [],
            pendingControls: [],
          };
          return { next: seeded, result: { status: "ok", peers: 0, needFull: false } };
        }
        if (isSessionExpired(cur.expiresAt)) return { result: { status: "expired", peers: 0, needFull: false } };
        const { activePeers, count } = pruneActivePeers(cur.peers ?? {}, Date.now(), SYNC_PEER_ALIVE_WINDOW_MS);
        const applied = applySyncPayload(cur.latestSnapshot, snapshot);
        if (applied.status === "ignored_stale") {
          return { result: { status: "ok", peers: count, needFull: false } };
        }
        if (applied.needsResync || !applied.state) {
          return { result: { status: "ok", peers: count, needFull: true } };
        }
        return {
          next: { ...cur, rev: cur.rev + 1, latestSnapshot: applied.state, peers: activePeers },
          result: { status: "ok", peers: count, needFull: false },
        };
      });
      if (result.status === "expired") {
        return NextResponse.json({ error: "session_expired" }, { status: 410 });
      }
      if (result.status !== "ok") {
        return NextResponse.json({ error: "session_not_found" }, { status: 404 });
      }
      return NextResponse.json({ ok: true, peers: result.peers, needFull: result.needFull });
    }

    if (action === "control") {
      const commandId = body.commandId;
      const clientId = body.clientId;
      const control = body.control;
      if (!isValidSyncId(commandId) || !isValidSyncId(clientId) || !isAllowedBacktestControl(control)) {
        return NextResponse.json({ ok: false, status: "rejected", message: "Invalid command" }, { status: 400 });
      }
      if (!pollRateLimiter.allow(clientId)) {
        return NextResponse.json(
          { ok: false, status: "rate_limited", message: "Too many commands — slow down" },
          { status: 429 },
        );
      }

      const envelope: SyncCommandEnvelope = {
        commandId,
        clientId,
        sentAt: typeof body.sentAt === "number" && Number.isFinite(body.sentAt) ? body.sentAt : Date.now(),
        control,
      };

      const res = await updateMetaJson<
        PersistedSyncRecord | null,
        { outcome: "accepted" | "duplicate" | "not_found" | "expired" }
      >(metaFileName(token), null, (cur) => {
        if (!cur) return { result: { outcome: "not_found" } };
        if (isSessionExpired(cur.expiresAt)) return { result: { outcome: "expired" } };
        const recent = cur.recentCommandIds ?? [];
        if (recent.includes(commandId)) {
          return { result: { outcome: "duplicate" } };
        }
        const { activePeers } = pruneActivePeers(cur.peers ?? {}, Date.now(), SYNC_PEER_ALIVE_WINDOW_MS);
        activePeers[clientId] = Date.now();
        return {
          next: {
            ...cur,
            peers: activePeers,
            recentCommandIds: [...recent.slice(-199), commandId],
            pendingControls: [...cur.pendingControls.slice(-24), envelope],
          },
          result: { outcome: "accepted" },
        };
      });

      if (res.outcome === "expired") {
        return NextResponse.json({ ok: false, status: "rejected", error: "session_expired" }, { status: 410 });
      }
      if (res.outcome === "not_found") {
        return NextResponse.json({ ok: false, status: "rejected", error: "session_not_found" }, { status: 404 });
      }
      return NextResponse.json({ ok: true, status: res.outcome, commandId });
    }

    return NextResponse.json({ error: "unknown_action" }, { status: 400 });
  }

  /* ---- Local in-memory SSE mode ---- */
  pruneExpired();
  const rec = sessions.get(token);
  if (!rec) {
    return NextResponse.json({ error: "session_not_found" }, { status: 404 });
  }
  if (isSessionExpired(rec.expiresAt)) {
    broadcastToClients(rec, "revoked", { reason: "expired" });
    sessions.delete(token);
    return NextResponse.json({ error: "session_expired" }, { status: 410 });
  }

  if (action === "snapshot") {
    const snapshot = body.snapshot as BacktestSyncSnapshot | undefined;
    if (!snapshot) return NextResponse.json({ error: "missing_snapshot" }, { status: 400 });
    const applied = applySyncPayload(rec.latestSnapshot, snapshot);
    if (applied.status === "ignored_stale") {
      return NextResponse.json({ ok: true, peers: countConnectedDevices(rec), needFull: false });
    }
    if (applied.needsResync || !applied.state) {
      return NextResponse.json({ ok: true, peers: countConnectedDevices(rec), needFull: true });
    }
    rec.rev += 1;
    rec.latestSnapshot = applied.state;
    broadcastToClients(rec, "snapshot", snapshot);
    return NextResponse.json({ ok: true, peers: countConnectedDevices(rec), needFull: false });
  }

  if (action === "control") {
    const commandId = body.commandId;
    const clientId = body.clientId;
    const control = body.control;
    if (!isValidSyncId(commandId) || !isValidSyncId(clientId) || !isAllowedBacktestControl(control)) {
      return NextResponse.json({ ok: false, status: "rejected", message: "Invalid command" }, { status: 400 });
    }
    if (!rec.rateLimiter.allow(clientId)) {
      return NextResponse.json(
        { ok: false, status: "rate_limited", message: "Too many commands — slow down" },
        { status: 429 },
      );
    }
    if (!rec.dedupe.markIfNew(commandId)) {
      return NextResponse.json({ ok: true, status: "duplicate", commandId });
    }

    const envelope: SyncCommandEnvelope = {
      commandId,
      clientId,
      sentAt: typeof body.sentAt === "number" && Number.isFinite(body.sentAt) ? body.sentAt : Date.now(),
      control,
    };
    for (const send of rec.hosts) send("control", envelope);
    return NextResponse.json({ ok: true, status: "accepted", commandId });
  }

  return NextResponse.json({ error: "unknown_action" }, { status: 400 });
}

export async function DELETE(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token") ?? "";
  if (isValidSyncToken(token)) {
    markTokenRevoked(token);
    const rec = sessions.get(token);
    if (rec) {
      broadcastToClients(rec, "revoked", { reason: "ended" });
      sessions.delete(token);
    }
    if (isAdminDriveConfigured()) {
      await deleteMetaFile(metaFileName(token)).catch(() => {});
    }
  }
  return NextResponse.json({ ok: true });
}

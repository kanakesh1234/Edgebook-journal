import crypto from "node:crypto";
import os from "node:os";
import QRCode from "qrcode";
import { NextResponse, type NextRequest } from "next/server";
import type { BacktestSyncControl, BacktestSyncSnapshot, SyncTransportMode } from "@/lib/backtesting/sync-transport";
import {
  deleteMetaFile,
  isAdminDriveConfigured,
  readMetaJson,
  updateMetaJson,
  writeMetaJson,
} from "@/lib/server/admin-drive";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface SyncSessionRecord {
  token: string;
  paneId: string;
  createdAt: number;
  expiresAt: number;
  rev: number;
  latestSnapshot: BacktestSyncSnapshot | null;
  hosts: Set<(event: string, data: unknown) => void>;
  clients: Set<(event: string, data: unknown) => void>;
}

interface PersistedSyncRecord {
  token: string;
  paneId: string;
  createdAt: number;
  expiresAt: number;
  rev: number;
  latestSnapshot: BacktestSyncSnapshot | null;
  peerLastSeenAt: number;
  pendingControls: Array<{ id: string; control: BacktestSyncControl; at: number }>;
}

// Keep registry on globalThis so Next.js dev HMR preserves active sessions across reloads.
const g = globalThis as unknown as { __edgebookBacktestSync?: Map<string, SyncSessionRecord> };
const sessions = (g.__edgebookBacktestSync ??= new Map<string, SyncSessionRecord>());

const SESSION_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours short-lived single session
const PEER_ALIVE_WINDOW_MS = 15_000;
const PEER_TOUCH_INTERVAL_MS = 4_000;
const TOKEN_RE = /^[A-Za-z0-9_-]{12,64}$/;

function isValidToken(token: string): boolean {
  return TOKEN_RE.test(token);
}

function metaFileName(token: string): string {
  return `bt-sync-${token}.json`;
}

/**
 * Use persistent Admin Drive storage on Vercel serverless deployments (where each
 * request can land on a different Lambda instance and in-memory Maps are not shared).
 * Local dev uses the zero-latency in-memory SSE map unless explicitly overridden.
 */
function usePersistentStore(): boolean {
  if (process.env.EDGEBOOK_SYNC_STORE === "memory") return false;
  if (process.env.EDGEBOOK_SYNC_STORE === "drive") return isAdminDriveConfigured();
  return Boolean(process.env.VERCEL) && isAdminDriveConfigured();
}

function activeMode(): SyncTransportMode {
  return usePersistentStore() ? "poll" : "sse";
}

function pruneExpired() {
  const now = Date.now();
  for (const [token, rec] of sessions.entries()) {
    if (rec.expiresAt <= now) {
      for (const send of rec.clients) send("revoked", { reason: "expired" });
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

function broadcastPeerCount(rec: SyncSessionRecord) {
  const payload = { connected: rec.clients.size > 0, count: rec.clients.size };
  for (const send of rec.hosts) send("peer", payload);
}

async function readPersistedSession(token: string): Promise<PersistedSyncRecord | null> {
  if (!isValidToken(token)) return null;
  const rec = await readMetaJson<PersistedSyncRecord | null>(metaFileName(token), null);
  if (!rec) return null;
  if (rec.expiresAt <= Date.now()) {
    void deleteMetaFile(metaFileName(token)).catch(() => {});
    return null;
  }
  return rec;
}

export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token") ?? "";
  const initOnly = request.nextUrl.searchParams.get("init") === "1";
  const poll = request.nextUrl.searchParams.get("poll") === "1";
  const role = request.nextUrl.searchParams.get("role") === "host" ? "host" : "client";
  const sinceRev = Number(request.nextUrl.searchParams.get("sinceRev") ?? "0") || 0;
  const mode = activeMode();

  /* ---- Serverless persistent Drive mode (Vercel) ---- */
  if (mode === "poll") {
    const now = Date.now();

    if (initOnly || (poll && role === "client")) {
      const rec = await readPersistedSession(token);
      if (!rec) {
        return NextResponse.json(
          { status: "not_found", mode, rev: 0, snapshot: null },
          { status: 200, headers: { "Cache-Control": "no-store" } },
        );
      }

      // Record phone presence when connecting or every 4s so the host sees "Connected"
      if (initOnly || now - rec.peerLastSeenAt > PEER_TOUCH_INTERVAL_MS) {
        await updateMetaJson<PersistedSyncRecord | null, void>(
          metaFileName(token),
          null,
          (cur) => {
            if (!cur || cur.expiresAt <= Date.now()) return { result: undefined };
            return { next: { ...cur, peerLastSeenAt: Date.now() }, result: undefined };
          },
        ).catch(() => {});
      }

      if (initOnly) {
        return NextResponse.json(
          {
            status: rec.latestSnapshot ? "ok" : "pending",
            mode,
            rev: rec.rev,
            snapshot: rec.latestSnapshot,
          },
          { status: 200, headers: { "Cache-Control": "no-store" } },
        );
      }

      if (!rec.latestSnapshot) {
        return NextResponse.json(
          { status: "pending", mode, rev: rec.rev, snapshot: null },
          { status: 200, headers: { "Cache-Control": "no-store" } },
        );
      }
      if (rec.rev > sinceRev) {
        return NextResponse.json(
          { status: "ok", mode, rev: rec.rev, snapshot: rec.latestSnapshot },
          { status: 200, headers: { "Cache-Control": "no-store" } },
        );
      }
      return NextResponse.json(
        { status: "unchanged", mode, rev: rec.rev, snapshot: null },
        { status: 200, headers: { "Cache-Control": "no-store" } },
      );
    }

    if (poll && role === "host") {
      const rec = await readPersistedSession(token);
      if (!rec) {
        return NextResponse.json(
          { status: "not_found", mode, connected: false, count: 0, controls: [] },
          { status: 200, headers: { "Cache-Control": "no-store" } },
        );
      }
      const connected = now - rec.peerLastSeenAt < PEER_ALIVE_WINDOW_MS;
      let controls: BacktestSyncControl[] = [];
      if (rec.pendingControls.length > 0) {
        controls = await updateMetaJson<PersistedSyncRecord | null, BacktestSyncControl[]>(
          metaFileName(token),
          null,
          (cur) => {
            if (!cur || cur.pendingControls.length === 0) return { result: [] };
            const drained = cur.pendingControls.map((c) => c.control);
            return { next: { ...cur, pendingControls: [] }, result: drained };
          },
        ).catch(() => []);
      }
      return NextResponse.json(
        { status: "ok", mode, connected, count: connected ? 1 : 0, controls },
        { status: 200, headers: { "Cache-Control": "no-store" } },
      );
    }

    // Legacy SSE fallback if an older client opens EventSource against a poll-mode deployment:
    // emit latest snapshot once (if found) rather than falsely revoking across Lambdas.
    const rec = await readPersistedSession(token);
    const encoder = new TextEncoder();
    const stream = new ReadableStream({
      start(controller) {
        if (!rec) {
          controller.enqueue(encoder.encode(`event: revoked\ndata: ${JSON.stringify({ reason: "not_found" })}\n\n`));
        } else if (role === "client" && rec.latestSnapshot) {
          controller.enqueue(encoder.encode(`event: snapshot\ndata: ${JSON.stringify(rec.latestSnapshot)}\n\n`));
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
  const rec = sessions.get(token);

  if (initOnly) {
    if (!rec) {
      return NextResponse.json(
        { status: "not_found", mode, rev: 0, snapshot: null },
        { status: 200, headers: { "Cache-Control": "no-store" } },
      );
    }
    return NextResponse.json(
      { status: rec.latestSnapshot ? "ok" : "pending", mode, rev: rec.rev, snapshot: rec.latestSnapshot },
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
      const send = (event: string, data: unknown) => {
        try {
          controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
        } catch {
          // stream already closed
        }
      };

      const ping = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(": ping\n\n"));
        } catch {
          clearInterval(ping);
        }
      }, 15000);

      if (role === "host") {
        rec.hosts.add(send);
        send("peer", { connected: rec.clients.size > 0, count: rec.clients.size });
      } else {
        rec.clients.add(send);
        if (rec.latestSnapshot) {
          send("snapshot", rec.latestSnapshot);
        }
        broadcastPeerCount(rec);
      }

      cleanup = () => {
        clearInterval(ping);
        if (role === "host") {
          rec.hosts.delete(send);
        } else {
          rec.clients.delete(send);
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
  const mode = activeMode();

  if (action === "create") {
    const paneId = String(body.paneId ?? "pane-1");
    const initialSnapshot = (body.snapshot as BacktestSyncSnapshot | undefined) ?? null;
    const token = crypto.randomBytes(16).toString("base64url");
    const now = Date.now();
    const expiresAt = now + SESSION_TTL_MS;

    if (mode === "poll") {
      const persisted: PersistedSyncRecord = {
        token,
        paneId,
        createdAt: now,
        expiresAt,
        rev: initialSnapshot ? 1 : 0,
        latestSnapshot: initialSnapshot,
        peerLastSeenAt: 0,
        pendingControls: [],
      };
      await writeMetaJson(metaFileName(token), persisted);
    } else {
      pruneExpired();
      const rec: SyncSessionRecord = {
        token,
        paneId,
        createdAt: now,
        expiresAt,
        rev: initialSnapshot ? 1 : 0,
        latestSnapshot: initialSnapshot,
        hosts: new Set(),
        clients: new Set(),
      };
      sessions.set(token, rec);
    }

    const { lanIp, lanUrl } = resolvePhoneUrl(request, token);
    const qrSvg = await QRCode.toString(lanUrl, {
      type: "svg",
      margin: 1,
      errorCorrectionLevel: "M",
      color: { dark: "#0B0B0D", light: "#FFFFFF" },
    });

    return NextResponse.json({
      token,
      lanIp,
      lanUrl,
      qrSvg,
      expiresAt,
      mode,
    });
  }

  const token = String(body.token ?? "");

  /* ---- Serverless persistent Drive mode (Vercel) ---- */
  if (mode === "poll") {
    if (!isValidToken(token)) {
      return NextResponse.json({ error: "session_not_found" }, { status: 404 });
    }

    if (action === "snapshot") {
      const snapshot = body.snapshot as BacktestSyncSnapshot | undefined;
      if (!snapshot) return NextResponse.json({ error: "missing_snapshot" }, { status: 400 });

      const result = await updateMetaJson<PersistedSyncRecord | null, { found: boolean; peers: number }>(
        metaFileName(token),
        null,
        (cur) => {
          if (!cur || cur.expiresAt <= Date.now()) return { result: { found: false, peers: 0 } };
          const connected = Date.now() - cur.peerLastSeenAt < PEER_ALIVE_WINDOW_MS;
          return {
            next: { ...cur, rev: cur.rev + 1, latestSnapshot: snapshot },
            result: { found: true, peers: connected ? 1 : 0 },
          };
        },
      );
      if (!result.found) {
        return NextResponse.json({ error: "session_not_found" }, { status: 404 });
      }
      return NextResponse.json({ ok: true, peers: result.peers });
    }

    if (action === "control") {
      const control = body.control as BacktestSyncControl | undefined;
      if (!control) return NextResponse.json({ error: "missing_control" }, { status: 400 });

      const found = await updateMetaJson<PersistedSyncRecord | null, boolean>(
        metaFileName(token),
        null,
        (cur) => {
          if (!cur || cur.expiresAt <= Date.now()) return { result: false };
          const nextControls = [
            ...cur.pendingControls.slice(-19),
            { id: crypto.randomBytes(6).toString("hex"), control, at: Date.now() },
          ];
          return {
            next: { ...cur, peerLastSeenAt: Date.now(), pendingControls: nextControls },
            result: true,
          };
        },
      );
      if (!found) {
        return NextResponse.json({ error: "session_not_found" }, { status: 404 });
      }
      return NextResponse.json({ ok: true });
    }

    return NextResponse.json({ error: "unknown_action" }, { status: 400 });
  }

  /* ---- Local in-memory SSE mode ---- */
  pruneExpired();
  const rec = sessions.get(token);
  if (!rec) {
    return NextResponse.json({ error: "session_not_found" }, { status: 404 });
  }

  if (action === "snapshot") {
    const snapshot = body.snapshot as BacktestSyncSnapshot | undefined;
    if (!snapshot) return NextResponse.json({ error: "missing_snapshot" }, { status: 400 });
    rec.rev += 1;
    rec.latestSnapshot = snapshot;
    for (const send of rec.clients) send("snapshot", snapshot);
    return NextResponse.json({ ok: true, peers: rec.clients.size });
  }

  if (action === "control") {
    const control = body.control as BacktestSyncControl | undefined;
    if (!control) return NextResponse.json({ error: "missing_control" }, { status: 400 });
    for (const send of rec.hosts) send("control", control);
    return NextResponse.json({ ok: true });
  }

  return NextResponse.json({ error: "unknown_action" }, { status: 400 });
}

export async function DELETE(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token") ?? "";
  if (activeMode() === "poll") {
    if (isValidToken(token)) {
      await deleteMetaFile(metaFileName(token)).catch(() => {});
    }
    return NextResponse.json({ ok: true });
  }

  const rec = sessions.get(token);
  if (rec) {
    for (const send of rec.clients) send("revoked", { reason: "ended" });
    sessions.delete(token);
  }
  return NextResponse.json({ ok: true });
}

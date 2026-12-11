import crypto from "node:crypto";
import os from "node:os";
import QRCode from "qrcode";
import { NextResponse, type NextRequest } from "next/server";
import type { BacktestSyncControl, BacktestSyncSnapshot } from "@/lib/backtesting/sync-transport";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface SyncSessionRecord {
  token: string;
  paneId: string;
  createdAt: number;
  expiresAt: number;
  latestSnapshot: BacktestSyncSnapshot | null;
  hosts: Set<(event: string, data: unknown) => void>;
  clients: Set<(event: string, data: unknown) => void>;
}

// Keep registry on globalThis so Next.js dev HMR preserves active sessions across reloads.
const g = globalThis as unknown as { __edgebookBacktestSync?: Map<string, SyncSessionRecord> };
const sessions = (g.__edgebookBacktestSync ??= new Map<string, SyncSessionRecord>());

const SESSION_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours short-lived single session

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

function broadcastPeerCount(rec: SyncSessionRecord) {
  const payload = { connected: rec.clients.size > 0, count: rec.clients.size };
  for (const send of rec.hosts) send("peer", payload);
}

export async function GET(request: NextRequest) {
  pruneExpired();
  const token = request.nextUrl.searchParams.get("token") ?? "";
  const initOnly = request.nextUrl.searchParams.get("init") === "1";
  const role = request.nextUrl.searchParams.get("role") === "host" ? "host" : "client";
  const rec = sessions.get(token);

  if (initOnly) {
    if (!rec) {
      return NextResponse.json(
        { status: "not_found", snapshot: null },
        { status: 200, headers: { "Cache-Control": "no-store" } },
      );
    }
    return NextResponse.json(
      { status: rec.latestSnapshot ? "ok" : "pending", snapshot: rec.latestSnapshot },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }

  if (!rec) {
    // If client connects to an expired/revoked token, immediately send a single "revoked" SSE frame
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
  pruneExpired();
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }

  const action = String(body.action ?? "");

  if (action === "create") {
    const paneId = String(body.paneId ?? "pane-1");
    const token = crypto.randomBytes(16).toString("base64url");
    const now = Date.now();
    const rec: SyncSessionRecord = {
      token,
      paneId,
      createdAt: now,
      expiresAt: now + SESSION_TTL_MS,
      latestSnapshot: null,
      hosts: new Set(),
      clients: new Set(),
    };
    sessions.set(token, rec);

    const reqHost = request.headers.get("host") ?? "localhost:3000";
    const port = reqHost.includes(":") ? reqHost.split(":")[1] : "3000";
    const lanIp = detectLanIpv4();
    const hostForPhone = lanIp ? `${lanIp}:${port}` : reqHost;
    const proto = request.nextUrl.protocol === "https:" ? "https" : "http";
    const lanUrl = `${proto}://${hostForPhone}/backtesting/remote?t=${encodeURIComponent(token)}`;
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
      expiresAt: rec.expiresAt,
    });
  }

  const token = String(body.token ?? "");
  const rec = sessions.get(token);
  if (!rec) {
    return NextResponse.json({ error: "session_not_found" }, { status: 404 });
  }

  if (action === "snapshot") {
    const snapshot = body.snapshot as BacktestSyncSnapshot | undefined;
    if (!snapshot) return NextResponse.json({ error: "missing_snapshot" }, { status: 400 });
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
  const rec = sessions.get(token);
  if (rec) {
    for (const send of rec.clients) send("revoked", { reason: "ended" });
    sessions.delete(token);
  }
  return NextResponse.json({ ok: true });
}

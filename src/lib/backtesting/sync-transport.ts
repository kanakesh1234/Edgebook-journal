/* ------------------------------------------------------------------ */
/*  Backtesting Phone Sync Transport Abstraction                      */
/*  Keep transport behind a small interface so a cloud relay          */
/*  (WebSocket / Drive poll / PartyKit) can swap in without UI edits. */
/* ------------------------------------------------------------------ */

import type { CandleData } from "./data/types";
import type { ChartType, DrawingObject, Timeframe } from "./types";
import type { SimPosition, SimTrade } from "./engine/order-engine";
import type { IndicatorInst } from "./indicators";
import type { ChartAppearance } from "./appearance";
import type { ChartScaleState } from "./layouts";

export type SyncTransportMode = "sse" | "poll";

export interface BacktestSyncSnapshot {
  paneId: string;
  symbol: string;
  timeframe: Timeframe;
  chartType: ChartType;
  theme?: "light" | "dark";
  appearance?: ChartAppearance;
  scale?: ChartScaleState;
  visibleRange?: { from: number; to: number } | null;
  currentTime: number;
  playing: boolean;
  speed: number;
  status: string;
  tickSize: number;
  pointValue: number;
  candles: CandleData[];
  drawings: DrawingObject[];
  drawingsHidden: boolean;
  indicators: IndicatorInst[];
  positions: SimPosition[];
  trades: SimTrade[];
  updatedAt: number;
}

export interface InitialSnapshotResult {
  status: "ok" | "pending" | "not_found";
  snapshot: BacktestSyncSnapshot | null;
  mode?: SyncTransportMode;
  rev?: number;
}

/* ------------------------------------------------------------------ */
/*  Live visible logical range registry per pane (client-side only)   */
/* ------------------------------------------------------------------ */

const paneVisibleRanges = new Map<string, { from: number; to: number }>();

export function setPaneVisibleRange(paneId: string, range: { from: number; to: number } | null): void {
  if (!range || !Number.isFinite(range.from) || !Number.isFinite(range.to)) {
    paneVisibleRanges.delete(paneId);
    return;
  }
  paneVisibleRanges.set(paneId, { from: range.from, to: range.to });
}

export function getPaneVisibleRange(paneId: string): { from: number; to: number } | null {
  return paneVisibleRanges.get(paneId) ?? null;
}

export type BacktestSyncControl =
  | { type: "play" }
  | { type: "pause" }
  | { type: "toggle-play" }
  | { type: "step-fwd" }
  | { type: "step-back" }
  | { type: "set-speed"; speed: number };

export interface CreatedSyncSession {
  token: string;
  lanUrl: string;
  lanIp: string | null;
  qrSvg: string;
  expiresAt: number;
  mode?: SyncTransportMode;
}

export interface HostSyncHandlers {
  onControl: (control: BacktestSyncControl) => void;
  onPeerStatus: (connected: boolean, count: number) => void;
}

export interface ClientSyncHandlers {
  onSnapshot: (snapshot: BacktestSyncSnapshot) => void;
  onRevoked: () => void;
  onConnectionChange: (state: "connecting" | "connected" | "reconnecting" | "ended") => void;
}

export interface BacktestSyncTransport {
  createSession(paneId: string, initialSnapshot?: BacktestSyncSnapshot | null): Promise<CreatedSyncSession>;
  fetchInitialSnapshot(token: string): Promise<InitialSnapshotResult>;
  publishSnapshot(token: string, snapshot: BacktestSyncSnapshot): Promise<void>;
  subscribeHost(token: string, handlers: HostSyncHandlers, mode?: SyncTransportMode): () => void;
  subscribeClient(
    token: string,
    handlers: ClientSyncHandlers,
    mode?: SyncTransportMode,
    initialRev?: number,
  ): () => void;
  sendControl(token: string, control: BacktestSyncControl): Promise<void>;
  revokeSession(token: string): Promise<void>;
}

/**
 * Dual-mode transport backed by Next.js `/api/backtesting/sync`:
 *  - Local dev (`mode: "sse"`): instant in-memory SSE push.
 *  - Serverless / Vercel (`mode: "poll"`): persistent Admin Drive relay + clean HTTP polling
 *    so requests landing on different Lambda instances never falsely trigger "Session ended".
 */
export class LanSseSyncTransport implements BacktestSyncTransport {
  async createSession(
    paneId: string,
    initialSnapshot?: BacktestSyncSnapshot | null,
  ): Promise<CreatedSyncSession> {
    const res = await fetch("/api/backtesting/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", paneId, snapshot: initialSnapshot ?? undefined }),
    });
    if (!res.ok) throw new Error("Failed to create sync session");
    return (await res.json()) as CreatedSyncSession;
  }

  async fetchInitialSnapshot(token: string): Promise<InitialSnapshotResult> {
    try {
      const res = await fetch(`/api/backtesting/sync?token=${encodeURIComponent(token)}&init=1`, {
        cache: "no-store",
      });
      if (res.status === 404) return { status: "not_found", snapshot: null };
      if (!res.ok) return { status: "pending", snapshot: null, mode: "poll" };
      return (await res.json()) as InitialSnapshotResult;
    } catch {
      return { status: "pending", snapshot: null, mode: "poll" };
    }
  }

  async publishSnapshot(token: string, snapshot: BacktestSyncSnapshot): Promise<void> {
    await fetch("/api/backtesting/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "snapshot", token, snapshot }),
    }).catch(() => {});
  }

  subscribeHost(
    token: string,
    handlers: HostSyncHandlers,
    mode: SyncTransportMode = "sse",
  ): () => void {
    if (mode === "poll") {
      let stopped = false;
      let inflight = false;
      let lastConnected: boolean | null = null;
      let lastCount = -1;

      const tick = async () => {
        if (stopped || inflight) return;
        inflight = true;
        try {
          const res = await fetch(
            `/api/backtesting/sync?token=${encodeURIComponent(token)}&role=host&poll=1`,
            { cache: "no-store" },
          );
          if (!res.ok || stopped) return;
          const data = (await res.json()) as {
            status?: string;
            connected?: boolean;
            count?: number;
            controls?: BacktestSyncControl[];
          };
          if (stopped) return;
          const connected = Boolean(data.connected);
          const count = typeof data.count === "number" ? data.count : connected ? 1 : 0;
          if (connected !== lastConnected || count !== lastCount) {
            lastConnected = connected;
            lastCount = count;
            handlers.onPeerStatus(connected, count);
          }
          if (Array.isArray(data.controls)) {
            for (const ctrl of data.controls) {
              handlers.onControl(ctrl);
            }
          }
        } catch {
          // transient poll failure; retry next interval
        } finally {
          inflight = false;
        }
      };

      void tick();
      const timer = setInterval(() => {
        void tick();
      }, 1200);

      return () => {
        stopped = true;
        clearInterval(timer);
      };
    }

    const es = new EventSource(`/api/backtesting/sync?token=${encodeURIComponent(token)}&role=host`);
    const onControl = (ev: MessageEvent) => {
      try {
        handlers.onControl(JSON.parse(ev.data) as BacktestSyncControl);
      } catch {
        // ignore malformed control
      }
    };
    const onPeer = (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(ev.data) as { connected: boolean; count: number };
        handlers.onPeerStatus(parsed.connected, parsed.count);
      } catch {
        // ignore
      }
    };
    es.addEventListener("control", onControl as EventListener);
    es.addEventListener("peer", onPeer as EventListener);
    return () => {
      es.removeEventListener("control", onControl as EventListener);
      es.removeEventListener("peer", onPeer as EventListener);
      es.close();
    };
  }

  subscribeClient(
    token: string,
    handlers: ClientSyncHandlers,
    mode: SyncTransportMode = "sse",
    initialRev = 0,
  ): () => void {
    if (mode === "poll") {
      let stopped = false;
      let inflight = false;
      let lastRev = initialRev;
      let consecutiveErrors = 0;
      let consecutiveNotFound = 0;

      const tick = async () => {
        if (stopped || inflight) return;
        inflight = true;
        try {
          const res = await fetch(
            `/api/backtesting/sync?token=${encodeURIComponent(token)}&role=client&poll=1&sinceRev=${lastRev}`,
            { cache: "no-store" },
          );
          if (stopped) return;
          if (!res.ok) {
            consecutiveErrors++;
            if (consecutiveErrors >= 2) handlers.onConnectionChange("reconnecting");
            return;
          }
          consecutiveErrors = 0;
          const data = (await res.json()) as {
            status?: "ok" | "unchanged" | "pending" | "not_found";
            rev?: number;
            snapshot?: BacktestSyncSnapshot | null;
          };
          if (stopped) return;
          if (data.status === "not_found") {
            consecutiveNotFound++;
            if (consecutiveNotFound < 2) {
              handlers.onConnectionChange("reconnecting");
              return;
            }
            stopped = true;
            handlers.onConnectionChange("ended");
            handlers.onRevoked();
            return;
          }
          consecutiveNotFound = 0;
          if (typeof data.rev === "number" && data.rev > lastRev) {
            lastRev = data.rev;
          }
          if (data.snapshot) {
            handlers.onSnapshot(data.snapshot);
          }
          handlers.onConnectionChange("connected");
        } catch {
          if (!stopped) {
            consecutiveErrors++;
            if (consecutiveErrors >= 2) handlers.onConnectionChange("reconnecting");
          }
        } finally {
          inflight = false;
        }
      };

      void tick();
      const timer = setInterval(() => {
        void tick();
      }, 950);

      return () => {
        stopped = true;
        clearInterval(timer);
      };
    }

    let closed = false;
    handlers.onConnectionChange("connecting");
    const es = new EventSource(`/api/backtesting/sync?token=${encodeURIComponent(token)}&role=client`);

    es.onopen = () => {
      if (!closed) handlers.onConnectionChange("connected");
    };
    const onSnapshot = (ev: MessageEvent) => {
      try {
        handlers.onSnapshot(JSON.parse(ev.data) as BacktestSyncSnapshot);
        if (!closed) handlers.onConnectionChange("connected");
      } catch {
        // ignore
      }
    };
    const onRevoked = () => {
      closed = true;
      handlers.onConnectionChange("ended");
      handlers.onRevoked();
      es.close();
    };
    es.onerror = () => {
      if (!closed) handlers.onConnectionChange("reconnecting");
    };

    es.addEventListener("snapshot", onSnapshot as EventListener);
    es.addEventListener("revoked", onRevoked as EventListener);
    return () => {
      closed = true;
      es.removeEventListener("snapshot", onSnapshot as EventListener);
      es.removeEventListener("revoked", onRevoked as EventListener);
      es.close();
    };
  }

  async sendControl(token: string, control: BacktestSyncControl): Promise<void> {
    await fetch("/api/backtesting/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "control", token, control }),
    }).catch(() => {});
  }

  async revokeSession(token: string): Promise<void> {
    await fetch(`/api/backtesting/sync?token=${encodeURIComponent(token)}`, {
      method: "DELETE",
      keepalive: true,
    }).catch(() => {});
  }
}

export const backtestSyncTransport: BacktestSyncTransport = new LanSseSyncTransport();

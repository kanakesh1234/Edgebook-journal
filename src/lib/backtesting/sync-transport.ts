/* ------------------------------------------------------------------ */
/*  Backtesting Phone Sync Transport Abstraction                      */
/*  Keep transport behind a small interface so a cloud relay          */
/*  (WebSocket / Supabase / PartyKit) can swap in without UI changes. */
/* ------------------------------------------------------------------ */

import type { CandleData } from "./data/types";
import type { ChartType, DrawingObject, Timeframe } from "./types";
import type { SimPosition, SimTrade } from "./engine/order-engine";
import type { IndicatorInst } from "./indicators";
import type { ChartAppearance } from "./appearance";
import type { ChartScaleState } from "./layouts";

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
  createSession(paneId: string): Promise<CreatedSyncSession>;
  fetchInitialSnapshot(token: string): Promise<InitialSnapshotResult>;
  publishSnapshot(token: string, snapshot: BacktestSyncSnapshot): Promise<void>;
  subscribeHost(token: string, handlers: HostSyncHandlers): () => void;
  subscribeClient(token: string, handlers: ClientSyncHandlers): () => void;
  sendControl(token: string, control: BacktestSyncControl): Promise<void>;
  revokeSession(token: string): Promise<void>;
}

/**
 * Default LAN transport backed by Next.js `/api/backtesting/sync` (SSE + REST).
 * No phone login, single-session opaque token, zero secrets in QR.
 */
export class LanSseSyncTransport implements BacktestSyncTransport {
  async createSession(paneId: string): Promise<CreatedSyncSession> {
    const res = await fetch("/api/backtesting/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "create", paneId }),
    });
    if (!res.ok) throw new Error("Failed to create sync session");
    return (await res.json()) as CreatedSyncSession;
  }

  async fetchInitialSnapshot(token: string): Promise<InitialSnapshotResult> {
    try {
      const res = await fetch(`/api/backtesting/sync?token=${encodeURIComponent(token)}&init=1`, {
        cache: "no-store",
      });
      if (!res.ok) return { status: "not_found", snapshot: null };
      return (await res.json()) as InitialSnapshotResult;
    } catch {
      return { status: "pending", snapshot: null };
    }
  }

  async publishSnapshot(token: string, snapshot: BacktestSyncSnapshot): Promise<void> {
    await fetch("/api/backtesting/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "snapshot", token, snapshot }),
    }).catch(() => {});
  }

  subscribeHost(token: string, handlers: HostSyncHandlers): () => void {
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

  subscribeClient(token: string, handlers: ClientSyncHandlers): () => void {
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

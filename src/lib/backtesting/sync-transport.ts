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
import {
  SYNC_STALE_WATCHDOG_MS,
  computeReconnectDelayMs,
  type BacktestSyncControl,
  type HostConnectionState,
  type RemoteConnectionState,
  type SyncCommandEnvelope,
  type SyncPaneSummary,
  type SyncRevokeReason,
  type SyncTransportMode,
} from "./sync-protocol";

export type {
  BacktestSyncControl,
  HostConnectionState,
  RemoteConnectionState,
  SyncCommandEnvelope,
  SyncPaneSummary,
  SyncRevokeReason,
  SyncTransportMode,
};

export interface BacktestSyncSnapshot {
  seq?: number;
  sentAt?: number;
  expiresAt?: number;
  paneId: string;
  availablePanes?: SyncPaneSummary[];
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
  status: "ok" | "pending" | "not_found" | "expired";
  snapshot: BacktestSyncSnapshot | null;
  mode?: SyncTransportMode;
  rev?: number;
  expiresAt?: number;
}

export interface SendControlResult {
  ok: boolean;
  commandId: string;
  status: "accepted" | "duplicate" | "rejected" | "rate_limited" | "network_error";
  message?: string;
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

/* ------------------------------------------------------------------ */
/*  Stable per-tab device identity & unique command IDs               */
/* ------------------------------------------------------------------ */

const CLIENT_ID_STORAGE_KEY = "edgebook.sync.clientId";

function randomId(prefix: string): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return `${prefix}_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
    }
  } catch {
    // fallback below
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

export function getOrCreateSyncClientId(): string {
  if (typeof window === "undefined") return randomId("dev");
  try {
    const existing = window.sessionStorage.getItem(CLIENT_ID_STORAGE_KEY);
    if (existing && /^[A-Za-z0-9_-]{6,80}$/.test(existing)) return existing;
    const created = randomId("dev");
    window.sessionStorage.setItem(CLIENT_ID_STORAGE_KEY, created);
    return created;
  } catch {
    return randomId("dev");
  }
}

export function createSyncCommandId(): string {
  return randomId("cmd");
}

export interface CreatedSyncSession {
  token: string;
  lanUrl: string;
  lanIp: string | null;
  qrSvg: string;
  expiresAt: number;
  mode?: SyncTransportMode;
}

export interface HostSyncHandlers {
  onControl: (envelope: SyncCommandEnvelope) => void;
  onPeerStatus: (connected: boolean, count: number) => void;
  onHostConnectionChange?: (state: HostConnectionState) => void;
  onRevoked?: (reason: SyncRevokeReason) => void;
}

export interface ClientSyncHandlers {
  onSnapshot: (snapshot: BacktestSyncSnapshot) => void;
  onRevoked: (reason: SyncRevokeReason) => void;
  onConnectionChange: (state: RemoteConnectionState) => void;
  onHeartbeat?: (ts: number, expiresAt?: number) => void;
}

export interface BacktestSyncTransport {
  createSession(paneId: string, initialSnapshot?: BacktestSyncSnapshot | null): Promise<CreatedSyncSession>;
  fetchInitialSnapshot(token: string, clientId?: string): Promise<InitialSnapshotResult>;
  publishSnapshot(token: string, snapshot: BacktestSyncSnapshot): Promise<void>;
  subscribeHost(token: string, handlers: HostSyncHandlers, mode?: SyncTransportMode): () => void;
  subscribeClient(
    token: string,
    handlers: ClientSyncHandlers,
    mode?: SyncTransportMode,
    initialRev?: number,
    clientId?: string,
  ): () => void;
  sendControl(
    token: string,
    control: BacktestSyncControl,
    opts?: { clientId?: string; commandId?: string },
  ): Promise<SendControlResult>;
  revokeSession(token: string): Promise<void>;
}

/**
 * Dual-mode transport backed by Next.js `/api/backtesting/sync`:
 *  - Local dev (`mode: "sse"`): instant in-memory SSE push with 5s named heartbeats + 12s watchdog.
 *  - Serverless / Vercel (`mode: "poll"`): persistent Admin Drive relay + resilient HTTP polling.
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

  async fetchInitialSnapshot(token: string, clientId = getOrCreateSyncClientId()): Promise<InitialSnapshotResult> {
    try {
      const res = await fetch(
        `/api/backtesting/sync?token=${encodeURIComponent(token)}&init=1&clientId=${encodeURIComponent(clientId)}`,
        { cache: "no-store" },
      );
      if (res.status === 404) return { status: "not_found", snapshot: null };
      if (res.status === 410) return { status: "expired", snapshot: null };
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
      let consecutiveErrors = 0;

      const tick = async () => {
        if (stopped || inflight) return;
        if (typeof navigator !== "undefined" && navigator.onLine === false) {
          handlers.onHostConnectionChange?.("disconnected");
          return;
        }
        inflight = true;
        try {
          const res = await fetch(
            `/api/backtesting/sync?token=${encodeURIComponent(token)}&role=host&poll=1`,
            { cache: "no-store" },
          );
          if (stopped) return;
          if (!res.ok) {
            consecutiveErrors++;
            handlers.onHostConnectionChange?.(consecutiveErrors >= 3 ? "disconnected" : "reconnecting");
            return;
          }
          consecutiveErrors = 0;
          const data = (await res.json()) as {
            status?: string;
            connected?: boolean;
            count?: number;
            controls?: SyncCommandEnvelope[];
          };
          if (stopped) return;
          if (data.status === "expired" || data.status === "not_found") {
            stopped = true;
            handlers.onHostConnectionChange?.("disconnected");
            handlers.onRevoked?.(data.status === "expired" ? "expired" : "not_found");
            return;
          }
          const connected = Boolean(data.connected);
          const count = typeof data.count === "number" ? data.count : connected ? 1 : 0;
          handlers.onHostConnectionChange?.(connected ? "connected" : "waiting");
          if (connected !== lastConnected || count !== lastCount) {
            lastConnected = connected;
            lastCount = count;
            handlers.onPeerStatus(connected, count);
          }
          if (Array.isArray(data.controls)) {
            for (const env of data.controls) {
              handlers.onControl(env);
            }
          }
        } catch {
          if (!stopped) {
            consecutiveErrors++;
            handlers.onHostConnectionChange?.(consecutiveErrors >= 3 ? "disconnected" : "reconnecting");
          }
        } finally {
          inflight = false;
        }
      };

      const onOnline = () => { void tick(); };
      const onOffline = () => { handlers.onHostConnectionChange?.("disconnected"); };
      const onVis = () => { if (document.visibilityState === "visible") void tick(); };
      if (typeof window !== "undefined") {
        window.addEventListener("online", onOnline);
        window.addEventListener("offline", onOffline);
        document.addEventListener("visibilitychange", onVis);
      }

      void tick();
      const timer = setInterval(() => {
        void tick();
      }, 1200);

      return () => {
        stopped = true;
        clearInterval(timer);
        if (typeof window !== "undefined") {
          window.removeEventListener("online", onOnline);
          window.removeEventListener("offline", onOffline);
          document.removeEventListener("visibilitychange", onVis);
        }
      };
    }

    // SSE mode with named heartbeat watchdog + auto-reconnect on drop / wake
    let stopped = false;
    let es: EventSource | null = null;
    let watchdog: ReturnType<typeof setTimeout> | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;
    let latestPeerCount = 0;

    const clearTimers = () => {
      if (watchdog) { clearTimeout(watchdog); watchdog = null; }
      if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    };

    const closeStream = () => {
      if (es) {
        es.close();
        es = null;
      }
    };

    const scheduleReconnect = () => {
      if (stopped) return;
      clearTimers();
      closeStream();
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        handlers.onHostConnectionChange?.("disconnected");
        return;
      }
      handlers.onHostConnectionChange?.(attempt >= 3 ? "disconnected" : "reconnecting");
      const delay = computeReconnectDelayMs(attempt++);
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        openStream();
      }, delay);
    };

    const armWatchdog = () => {
      if (watchdog) clearTimeout(watchdog);
      watchdog = setTimeout(() => {
        if (!stopped) scheduleReconnect();
      }, SYNC_STALE_WATCHDOG_MS);
    };

    const openStream = () => {
      if (stopped) return;
      clearTimers();
      closeStream();
      const nextEs = new EventSource(`/api/backtesting/sync?token=${encodeURIComponent(token)}&role=host`);
      es = nextEs;
      armWatchdog();

      nextEs.onopen = () => {
        if (stopped) return;
        attempt = 0;
        armWatchdog();
        handlers.onHostConnectionChange?.(latestPeerCount > 0 ? "connected" : "waiting");
      };

      const onHeartbeat = () => {
        if (stopped) return;
        attempt = 0;
        armWatchdog();
      };

      const onControl = (ev: MessageEvent) => {
        if (stopped) return;
        armWatchdog();
        try {
          const parsed = JSON.parse(ev.data) as SyncCommandEnvelope;
          if (parsed && parsed.commandId && parsed.control) {
            handlers.onControl(parsed);
          }
        } catch {
          // ignore malformed control
        }
      };

      const onPeer = (ev: MessageEvent) => {
        if (stopped) return;
        armWatchdog();
        try {
          const parsed = JSON.parse(ev.data) as { connected: boolean; count: number };
          latestPeerCount = parsed.count;
          handlers.onPeerStatus(parsed.connected, parsed.count);
          handlers.onHostConnectionChange?.(parsed.connected ? "connected" : "waiting");
        } catch {
          // ignore
        }
      };

      const onRevoked = (ev: MessageEvent) => {
        if (stopped) return;
        let reason: SyncRevokeReason = "ended";
        try {
          const parsed = JSON.parse(ev.data) as { reason?: SyncRevokeReason };
          if (parsed.reason) reason = parsed.reason;
        } catch {
          // ignore
        }
        stopped = true;
        clearTimers();
        closeStream();
        handlers.onHostConnectionChange?.("disconnected");
        handlers.onRevoked?.(reason);
      };

      nextEs.onerror = () => {
        if (!stopped) scheduleReconnect();
      };

      nextEs.addEventListener("heartbeat", onHeartbeat as EventListener);
      nextEs.addEventListener("control", onControl as EventListener);
      nextEs.addEventListener("peer", onPeer as EventListener);
      nextEs.addEventListener("revoked", onRevoked as EventListener);
    };

    const onOnline = () => {
      if (stopped) return;
      attempt = 0;
      openStream();
    };
    const onOffline = () => {
      if (stopped) return;
      clearTimers();
      closeStream();
      handlers.onHostConnectionChange?.("disconnected");
    };
    const onVis = () => {
      if (stopped || document.visibilityState !== "visible") return;
      if (!es || es.readyState !== EventSource.OPEN) {
        attempt = 0;
        openStream();
      }
    };

    if (typeof window !== "undefined") {
      window.addEventListener("online", onOnline);
      window.addEventListener("offline", onOffline);
      document.addEventListener("visibilitychange", onVis);
    }

    openStream();

    return () => {
      stopped = true;
      clearTimers();
      closeStream();
      if (typeof window !== "undefined") {
        window.removeEventListener("online", onOnline);
        window.removeEventListener("offline", onOffline);
        document.removeEventListener("visibilitychange", onVis);
      }
    };
  }

  subscribeClient(
    token: string,
    handlers: ClientSyncHandlers,
    mode: SyncTransportMode = "sse",
    initialRev = 0,
    clientId = getOrCreateSyncClientId(),
  ): () => void {
    if (mode === "poll") {
      let stopped = false;
      let inflight = false;
      let lastRev = initialRev;
      let consecutiveErrors = 0;
      let consecutiveNotFound = 0;

      const tick = async () => {
        if (stopped || inflight) return;
        if (typeof navigator !== "undefined" && navigator.onLine === false) {
          handlers.onConnectionChange("disconnected");
          return;
        }
        inflight = true;
        try {
          const res = await fetch(
            `/api/backtesting/sync?token=${encodeURIComponent(token)}&role=client&poll=1&sinceRev=${lastRev}&clientId=${encodeURIComponent(clientId)}`,
            { cache: "no-store" },
          );
          if (stopped) return;
          if (!res.ok) {
            consecutiveErrors++;
            handlers.onConnectionChange(consecutiveErrors >= 3 ? "disconnected" : "reconnecting");
            return;
          }
          consecutiveErrors = 0;
          const data = (await res.json()) as {
            status?: "ok" | "unchanged" | "pending" | "not_found" | "expired";
            rev?: number;
            expiresAt?: number;
            snapshot?: BacktestSyncSnapshot | null;
          };
          if (stopped) return;
          if (data.status === "expired") {
            stopped = true;
            handlers.onConnectionChange("ended");
            handlers.onRevoked("expired");
            return;
          }
          if (data.status === "not_found") {
            consecutiveNotFound++;
            if (consecutiveNotFound < 3) {
              handlers.onConnectionChange("reconnecting");
              return;
            }
            stopped = true;
            handlers.onConnectionChange("ended");
            handlers.onRevoked("not_found");
            return;
          }
          consecutiveNotFound = 0;
          if (typeof data.rev === "number" && data.rev > lastRev) {
            lastRev = data.rev;
          }
          handlers.onHeartbeat?.(Date.now(), data.expiresAt);
          if (data.snapshot) {
            handlers.onSnapshot(data.snapshot);
          }
          handlers.onConnectionChange("connected");
        } catch {
          if (!stopped) {
            consecutiveErrors++;
            handlers.onConnectionChange(consecutiveErrors >= 3 ? "disconnected" : "reconnecting");
          }
        } finally {
          inflight = false;
        }
      };

      const onOnline = () => {
        if (stopped) return;
        handlers.onConnectionChange("reconnecting");
        void tick();
      };
      const onOffline = () => {
        if (!stopped) handlers.onConnectionChange("disconnected");
      };
      const onVis = () => {
        if (!stopped && document.visibilityState === "visible") void tick();
      };
      if (typeof window !== "undefined") {
        window.addEventListener("online", onOnline);
        window.addEventListener("offline", onOffline);
        document.addEventListener("visibilitychange", onVis);
      }

      void tick();
      const timer = setInterval(() => {
        void tick();
      }, 950);

      return () => {
        stopped = true;
        clearInterval(timer);
        if (typeof window !== "undefined") {
          window.removeEventListener("online", onOnline);
          window.removeEventListener("offline", onOffline);
          document.removeEventListener("visibilitychange", onVis);
        }
      };
    }

    // SSE mode with named heartbeat watchdog, exponential backoff reconnect, and sleep/offline recovery
    let stopped = false;
    let es: EventSource | null = null;
    let watchdog: ReturnType<typeof setTimeout> | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let attempt = 0;

    const clearTimers = () => {
      if (watchdog) { clearTimeout(watchdog); watchdog = null; }
      if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    };

    const closeStream = () => {
      if (es) {
        es.close();
        es = null;
      }
    };

    const scheduleReconnect = () => {
      if (stopped) return;
      clearTimers();
      closeStream();
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        handlers.onConnectionChange("disconnected");
        return;
      }
      handlers.onConnectionChange(attempt >= 3 ? "disconnected" : "reconnecting");
      const delay = computeReconnectDelayMs(attempt++);
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        openStream();
      }, delay);
    };

    const armWatchdog = () => {
      if (watchdog) clearTimeout(watchdog);
      watchdog = setTimeout(() => {
        if (!stopped) scheduleReconnect();
      }, SYNC_STALE_WATCHDOG_MS);
    };

    const openStream = () => {
      if (stopped) return;
      clearTimers();
      closeStream();
      handlers.onConnectionChange(attempt === 0 ? "connecting" : "reconnecting");

      const nextEs = new EventSource(
        `/api/backtesting/sync?token=${encodeURIComponent(token)}&role=client&clientId=${encodeURIComponent(clientId)}`,
      );
      es = nextEs;
      armWatchdog();

      nextEs.onopen = () => {
        if (stopped) return;
        attempt = 0;
        armWatchdog();
        handlers.onConnectionChange("connected");
      };

      const onHeartbeat = (ev: MessageEvent) => {
        if (stopped) return;
        attempt = 0;
        armWatchdog();
        handlers.onConnectionChange("connected");
        try {
          const parsed = JSON.parse(ev.data) as { ts?: number; expiresAt?: number };
          handlers.onHeartbeat?.(parsed.ts ?? Date.now(), parsed.expiresAt);
        } catch {
          handlers.onHeartbeat?.(Date.now());
        }
      };

      const onSnapshot = (ev: MessageEvent) => {
        if (stopped) return;
        attempt = 0;
        armWatchdog();
        try {
          handlers.onSnapshot(JSON.parse(ev.data) as BacktestSyncSnapshot);
          handlers.onConnectionChange("connected");
        } catch {
          // ignore
        }
      };

      const onRevoked = (ev: MessageEvent) => {
        if (stopped) return;
        let reason: SyncRevokeReason = "ended";
        try {
          const parsed = JSON.parse(ev.data) as { reason?: SyncRevokeReason };
          if (parsed.reason) reason = parsed.reason;
        } catch {
          // ignore
        }
        stopped = true;
        clearTimers();
        closeStream();
        handlers.onConnectionChange("ended");
        handlers.onRevoked(reason);
      };

      nextEs.onerror = () => {
        if (!stopped) scheduleReconnect();
      };

      nextEs.addEventListener("heartbeat", onHeartbeat as EventListener);
      nextEs.addEventListener("snapshot", onSnapshot as EventListener);
      nextEs.addEventListener("revoked", onRevoked as EventListener);
    };

    const onOnline = () => {
      if (stopped) return;
      attempt = 0;
      openStream();
    };
    const onOffline = () => {
      if (stopped) return;
      clearTimers();
      closeStream();
      handlers.onConnectionChange("disconnected");
    };
    const onVis = () => {
      if (stopped || document.visibilityState !== "visible") return;
      if (!es || es.readyState !== EventSource.OPEN) {
        attempt = 0;
        openStream();
      }
    };

    if (typeof window !== "undefined") {
      window.addEventListener("online", onOnline);
      window.addEventListener("offline", onOffline);
      document.addEventListener("visibilitychange", onVis);
    }

    openStream();

    return () => {
      stopped = true;
      clearTimers();
      closeStream();
      if (typeof window !== "undefined") {
        window.removeEventListener("online", onOnline);
        window.removeEventListener("offline", onOffline);
        document.removeEventListener("visibilitychange", onVis);
      }
    };
  }

  async sendControl(
    token: string,
    control: BacktestSyncControl,
    opts?: { clientId?: string; commandId?: string },
  ): Promise<SendControlResult> {
    const clientId = opts?.clientId ?? getOrCreateSyncClientId();
    const commandId = opts?.commandId ?? createSyncCommandId();
    try {
      const res = await fetch("/api/backtesting/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "control",
          token,
          commandId,
          clientId,
          sentAt: Date.now(),
          control,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        status?: SendControlResult["status"];
        message?: string;
        error?: string;
      };
      if (res.status === 429) {
        return {
          ok: false,
          commandId,
          status: "rate_limited",
          message: data.message ?? "Too many commands — slow down",
        };
      }
      if (!res.ok) {
        return {
          ok: false,
          commandId,
          status: "rejected",
          message: data.message ?? data.error ?? "Command rejected",
        };
      }
      return {
        ok: true,
        commandId,
        status: data.status ?? "accepted",
        message: data.message,
      };
    } catch {
      return {
        ok: false,
        commandId,
        status: "network_error",
        message: "Offline — command not sent",
      };
    }
  }

  async revokeSession(token: string): Promise<void> {
    await fetch(`/api/backtesting/sync?token=${encodeURIComponent(token)}`, {
      method: "DELETE",
      keepalive: true,
    }).catch(() => {});
  }
}

export const backtestSyncTransport: BacktestSyncTransport = new LanSseSyncTransport();

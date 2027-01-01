/* ------------------------------------------------------------------ */
/*  Backtesting Phone Sync Transport Abstraction                      */
/*  Keep transport behind a small interface so a cloud relay          */
/*  (WebSocket / Drive poll / PartyKit) can swap in without UI edits. */
/* ------------------------------------------------------------------ */

import type { CandleData } from "./data/types";
import type { ChartType, DrawingObject, DrawingToolType, Timeframe } from "./types";
import type { SimPosition, SimTrade } from "./engine/order-engine";
import type { IndicatorInst } from "./indicators";
import type { ChartAppearance } from "./appearance";
import type { ChartScaleState } from "./layouts";
import type { FavUI } from "./ui-prefs";
import {
  SYNC_STALE_WATCHDOG_MS,
  computeReconnectDelayMs,
  type BacktestSyncControl,
  type ConceptJumpFilter,
  type HostConnectionState,
  type RemoteConnectionState,
  type RemoteOrderAction,
  type RemoteOrderRejectReason,
  type RemoteOrderRequest,
  type RemoteOrderResult,
  type SupabaseChannelAuth,
  type SyncCommandEnvelope,
  type SyncConceptOverlayDelta,
  type SyncConceptOverlayPayload,
  type SyncPaneSummary,
  type SyncPayloadKind,
  type SyncRevokeReason,
  type SyncTransportMode,
  type SyncViewportRange,
} from "./sync-protocol";
import { SupabaseRealtimeAdapter } from "./sync-supabase";

export type {
  BacktestSyncControl,
  ConceptJumpFilter,
  HostConnectionState,
  RemoteConnectionState,
  RemoteOrderAction,
  RemoteOrderRejectReason,
  RemoteOrderRequest,
  RemoteOrderResult,
  SupabaseChannelAuth,
  SyncCommandEnvelope,
  SyncConceptOverlayDelta,
  SyncConceptOverlayPayload,
  SyncPaneSummary,
  SyncPayloadKind,
  SyncRevokeReason,
  SyncTransportMode,
  SyncViewportRange,
};

export interface SyncFavoritesPrefs extends FavUI {
  tools: string[];
}

export interface BacktestSyncSnapshot {
  kind?: SyncPayloadKind;
  seq?: number;
  baseSeq?: number;
  maxCandles?: number;
  sentAt?: number;
  expiresAt?: number;
  paneId: string;
  availablePanes?: SyncPaneSummary[];
  /** All paired instruments in the host session (e.g. ["MNQ", "MES"]), preserved across pane switches. */
  availableInstruments?: string[];
  symbol: string;
  timeframe: Timeframe;
  chartType: ChartType;
  theme?: "light" | "dark";
  appearance?: ChartAppearance;
  scale?: ChartScaleState;
  visibleRange?: { from: number; to: number } | null;
  viewport?: SyncViewportRange | null;
  currentTime: number;
  /** Exact 0-based candle index in the host's base 1m series at `currentTime`. */
  candleIndex?: number;
  /** Loaded session time bounds for remote Jump-to-Time controls. */
  sessionRange?: { startTime: number; endTime: number } | null;
  playing: boolean;
  speed: number;
  status: string;
  tickSize: number;
  pointValue: number;
  candles: CandleData[];
  candleDelta?: CandleData[];
  drawings: DrawingObject[];
  drawingsHidden: boolean;
  drawingsLocked?: boolean;
  magnetMode?: "off" | "weak" | "strong";
  stayInDrawing?: boolean;
  activeEmoji?: string;
  toolStyles?: Partial<Record<DrawingToolType, Partial<DrawingObject>>>;
  favorites?: SyncFavoritesPrefs;
  /** Recent commandIds applied by host so optimistic remote edits reconcile without flicker. */
  appliedCommandIds?: string[];
  indicators: IndicatorInst[];
  positions: SimPosition[];
  trades: SimTrade[];
  /** Host-controlled switch: default false for new pairings. */
  allowRemoteOrders?: boolean;
  /** Host-controlled switch: default true — auto-pauses replay while remote order confirm sheet is open. */
  autoPauseWhileConfirming?: boolean;
  /** True while host replay is temporarily auto-paused for a remote order confirm sheet. */
  pausedForConfirm?: boolean;
  /** Recent host-authoritative order outcomes keyed by commandId. */
  recentOrderResults?: RemoteOrderResult[];
  /** Host account P&L summary so remote stays 1:1 with host. */
  accountSummary?: {
    balance: number;
    equity: number;
    openPnl: number;
    netPnl: number;
  } | null;
  checklistOpenOnHost?: boolean;
  conceptOverlay?: SyncConceptOverlayPayload | null;
  conceptDelta?: SyncConceptOverlayDelta | null;
  updatedAt: number;
}

export interface InitialSnapshotResult {
  status: "ok" | "pending" | "not_found" | "expired";
  snapshot: BacktestSyncSnapshot | null;
  mode?: SyncTransportMode;
  rev?: number;
  expiresAt?: number;
  supabase?: SupabaseChannelAuth | null;
}

export interface PublishSnapshotResult {
  ok: boolean;
  peers?: number;
  needFull?: boolean;
}

export interface SendControlResult {
  ok: boolean;
  commandId: string;
  status: "accepted" | "duplicate" | "rejected" | "rate_limited" | "network_error";
  message?: string;
}

/* ------------------------------------------------------------------ */
/*  Live visible logical range registry per pane (with notifications) */
/* ------------------------------------------------------------------ */

const paneVisibleRanges = new Map<string, SyncViewportRange>();
const paneRangeListeners = new Map<string, Set<(range: SyncViewportRange | null) => void>>();
let viewportRevisionCounter = 0;

export function setPaneVisibleRange(
  paneId: string,
  range: { from: number; to: number } | null,
  tipIndex?: number,
): void {
  if (!range || !Number.isFinite(range.from) || !Number.isFinite(range.to)) {
    if (paneVisibleRanges.delete(paneId)) {
      const listeners = paneRangeListeners.get(paneId);
      if (listeners) for (const cb of listeners) cb(null);
    }
    return;
  }

  const prev = paneVisibleRanges.get(paneId);
  const safeTip = typeof tipIndex === "number" && Number.isFinite(tipIndex) ? tipIndex : range.to - 8;
  const fromOffset = range.from - safeTip;
  const toOffset = range.to - safeTip;

  if (
    prev &&
    Math.abs(prev.fromOffset - fromOffset) < 0.05 &&
    Math.abs(prev.toOffset - toOffset) < 0.05 &&
    Math.abs(prev.from - range.from) < 0.05 &&
    Math.abs(prev.to - range.to) < 0.05
  ) {
    return;
  }

  const next: SyncViewportRange = {
    from: range.from,
    to: range.to,
    fromOffset,
    toOffset,
    revision: ++viewportRevisionCounter,
  };
  paneVisibleRanges.set(paneId, next);
  const listeners = paneRangeListeners.get(paneId);
  if (listeners) {
    for (const cb of listeners) cb(next);
  }
}

export function getPaneVisibleRange(paneId: string): SyncViewportRange | null {
  return paneVisibleRanges.get(paneId) ?? null;
}

export function subscribePaneVisibleRange(
  paneId: string,
  listener: (range: SyncViewportRange | null) => void,
  debounceMs = 100,
): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const wrapped = (range: SyncViewportRange | null) => {
    if (debounceMs <= 0) {
      listener(range);
      return;
    }
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      listener(paneVisibleRanges.get(paneId) ?? null);
    }, debounceMs);
  };
  let set = paneRangeListeners.get(paneId);
  if (!set) {
    set = new Set();
    paneRangeListeners.set(paneId, set);
  }
  set.add(wrapped);
  return () => {
    if (timer) clearTimeout(timer);
    const cur = paneRangeListeners.get(paneId);
    if (cur) {
      cur.delete(wrapped);
      if (cur.size === 0) paneRangeListeners.delete(paneId);
    }
  };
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

/** Generate a 22-char base64url sync session token client-side so Show QR opens instantaneously. */
export function generateSyncToken(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
      const bytes = new Uint8Array(16);
      crypto.getRandomValues(bytes);
      let bin = "";
      for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
      return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    }
  } catch {
    // fallback below
  }
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}_${Math.random().toString(36).slice(2, 8)}`;
}

export interface CreateSyncSessionOptions {
  token?: string;
  skipQrSvg?: boolean;
}

export interface CreatedSyncSession {
  token: string;
  lanUrl: string;
  lanIp: string | null;
  qrSvg: string;
  expiresAt: number;
  mode?: SyncTransportMode;
  supabase?: SupabaseChannelAuth | null;
}

export interface HostSyncHandlers {
  onControl: (envelope: SyncCommandEnvelope) => void;
  onPeerStatus: (connected: boolean, count: number) => void;
  onHostConnectionChange?: (state: HostConnectionState) => void;
  onRevoked?: (reason: SyncRevokeReason) => void;
  onFallbackMode?: (nextMode: SyncTransportMode, reason: string) => void;
}

export interface ClientSyncHandlers {
  onSnapshot: (snapshot: BacktestSyncSnapshot) => void;
  onRevoked: (reason: SyncRevokeReason) => void;
  onConnectionChange: (state: RemoteConnectionState) => void;
  onHeartbeat?: (ts: number, expiresAt?: number) => void;
  onFallbackMode?: (nextMode: SyncTransportMode, reason: string) => void;
}

export interface BacktestSyncTransport {
  createSession(
    paneId: string,
    initialSnapshot?: BacktestSyncSnapshot | null,
    opts?: CreateSyncSessionOptions,
  ): Promise<CreatedSyncSession>;
  fetchInitialSnapshot(token: string, clientId?: string): Promise<InitialSnapshotResult>;
  publishSnapshot(token: string, snapshot: BacktestSyncSnapshot, mode?: SyncTransportMode): Promise<PublishSnapshotResult>;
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
    opts?: { clientId?: string; commandId?: string; mode?: SyncTransportMode },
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
    opts?: CreateSyncSessionOptions,
  ): Promise<CreatedSyncSession> {
    const res = await fetch("/api/backtesting/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "create",
        paneId,
        token: opts?.token,
        skipQrSvg: opts?.skipQrSvg,
        snapshot: initialSnapshot ?? undefined,
      }),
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

  async publishSnapshot(
    token: string,
    snapshot: BacktestSyncSnapshot,
    mode?: SyncTransportMode,
  ): Promise<PublishSnapshotResult> {
    try {
      const res = await fetch("/api/backtesting/sync", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "snapshot", token, snapshot, forcePoll: mode === "poll" }),
      });
      if (!res.ok) return { ok: false };
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; peers?: number; needFull?: boolean };
      return { ok: Boolean(data.ok ?? true), peers: data.peers, needFull: Boolean(data.needFull) };
    } catch {
      return { ok: false };
    }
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
    opts?: { clientId?: string; commandId?: string; mode?: SyncTransportMode },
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
          forcePoll: opts?.mode === "poll",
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

/**
 * Hybrid transport router:
 * - Local LAN (`mode: "sse"`): direct in-memory SSE via LanSseSyncTransport.
 * - Cloud realtime (`mode: "supabase"`): Supabase Broadcast + Presence via SupabaseRealtimeAdapter,
 *   with automatic graceful fallback to Drive `mode: "poll"` if unreachable or rate-limited.
 * - Fallback (`mode: "poll"`): Admin Drive polling via LanSseSyncTransport.
 */
export class HybridSyncTransport implements BacktestSyncTransport {
  private readonly lan: LanSseSyncTransport;
  private readonly supabase: SupabaseRealtimeAdapter;
  private readonly authByToken = new Map<string, SupabaseChannelAuth>();

  constructor(lan?: LanSseSyncTransport, supabase?: SupabaseRealtimeAdapter) {
    this.lan = lan ?? new LanSseSyncTransport();
    this.supabase = supabase ?? new SupabaseRealtimeAdapter();
  }

  async createSession(
    paneId: string,
    initialSnapshot?: BacktestSyncSnapshot | null,
    opts?: CreateSyncSessionOptions,
  ): Promise<CreatedSyncSession> {
    const created = await this.lan.createSession(paneId, initialSnapshot, opts);
    if (created.supabase) {
      this.authByToken.set(created.token, created.supabase);
    }
    return created;
  }

  async fetchInitialSnapshot(token: string, clientId?: string): Promise<InitialSnapshotResult> {
    const res = await this.lan.fetchInitialSnapshot(token, clientId);
    if (res.supabase) {
      this.authByToken.set(token, res.supabase);
    }
    return res;
  }

  async publishSnapshot(
    token: string,
    snapshot: BacktestSyncSnapshot,
    mode?: SyncTransportMode,
  ): Promise<PublishSnapshotResult> {
    if (mode === "supabase" || (mode === undefined && this.supabase.hasActiveHostChannel(token))) {
      const res = await this.supabase.publishSnapshot(token, snapshot);
      if (res.ok) return res;
      if (mode === "supabase" && this.authByToken.has(token)) {
        return res;
      }
    }
    return this.lan.publishSnapshot(token, snapshot, mode);
  }

  subscribeHost(
    token: string,
    handlers: HostSyncHandlers,
    mode: SyncTransportMode = "sse",
  ): () => void {
    if (mode === "supabase") {
      const auth = this.authByToken.get(token);
      if (auth) {
        return this.supabase.subscribeHost(token, auth, handlers);
      }
      handlers.onFallbackMode?.("poll", "missing_supabase_auth");
      return this.lan.subscribeHost(token, handlers, "poll");
    }
    return this.lan.subscribeHost(token, handlers, mode);
  }

  subscribeClient(
    token: string,
    handlers: ClientSyncHandlers,
    mode: SyncTransportMode = "sse",
    initialRev = 0,
    clientId = getOrCreateSyncClientId(),
  ): () => void {
    if (mode === "supabase") {
      const auth = this.authByToken.get(token);
      if (auth) {
        return this.supabase.subscribeClient(token, auth, handlers, clientId);
      }
      handlers.onFallbackMode?.("poll", "missing_supabase_auth");
      return this.lan.subscribeClient(token, handlers, "poll", initialRev, clientId);
    }
    return this.lan.subscribeClient(token, handlers, mode, initialRev, clientId);
  }

  async sendControl(
    token: string,
    control: BacktestSyncControl,
    opts?: { clientId?: string; commandId?: string; mode?: SyncTransportMode },
  ): Promise<SendControlResult> {
    const clientId = opts?.clientId ?? getOrCreateSyncClientId();
    const commandId = opts?.commandId ?? createSyncCommandId();
    if (opts?.mode === "supabase" || (opts?.mode !== "poll" && this.supabase.hasActiveClientChannel(token))) {
      return this.supabase.sendControl(token, control, clientId, commandId);
    }
    return this.lan.sendControl(token, control, { ...opts, clientId, commandId });
  }

  async revokeSession(token: string): Promise<void> {
    this.authByToken.delete(token);
    await Promise.allSettled([
      this.supabase.revokeHostChannel(token, "ended"),
      this.lan.revokeSession(token),
    ]);
  }
}

export const backtestSyncTransport: BacktestSyncTransport = new HybridSyncTransport();

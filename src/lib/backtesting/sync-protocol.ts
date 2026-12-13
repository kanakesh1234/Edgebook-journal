/* ------------------------------------------------------------------ */
/*  Backtesting Device Sync Protocol, Validation & Security Helpers   */
/*  Pure TypeScript (zero DOM/Next dependencies) so both server and   */
/*  client share identical rules and unit tests can verify them.      */
/* ------------------------------------------------------------------ */

import type { Timeframe, ChartType } from "./types";
import type { CandleData } from "./data/types";

export type SyncTransportMode = "sse" | "supabase" | "poll";

export interface SupabaseChannelAuth {
  url: string;
  publishableKey: string;
  channel: string;
  jwt: string;
  expiresAt: number;
  privateChannel?: boolean;
}

export type RemoteConnectionState =
  | "connecting"
  | "connected"
  | "reconnecting"
  | "disconnected"
  | "ended";

export type HostConnectionState =
  | "waiting"
  | "connected"
  | "reconnecting"
  | "disconnected";

export type SyncRevokeReason = "ended" | "expired" | "not_found";

export type SyncPayloadKind = "full" | "delta";

export interface SyncViewportRange {
  /** Raw host logical range (for backward compatibility / diagnostics). */
  from: number;
  to: number;
  /** Offset from the host's current tip bar logical index (`from - tipIdx`, `to - tipIdx`). */
  fromOffset: number;
  toOffset: number;
  /** Monotonic counter bumped whenever the host viewport changes. */
  revision: number;
}

export interface SyncPaneSummary {
  paneId: string;
  symbol: string;
  timeframe: Timeframe;
  chartType: ChartType;
}

export type BacktestSyncControl =
  | { type: "play" }
  | { type: "pause" }
  | { type: "toggle-play" }
  | { type: "step-fwd" }
  | { type: "step-back" }
  | { type: "set-speed"; speed: number }
  | { type: "request-resync"; lastSeq?: number };

export interface SyncCommandEnvelope {
  commandId: string;
  clientId: string;
  sentAt: number;
  control: BacktestSyncControl;
}

export interface SyncCommandAck {
  commandId: string;
  clientId: string;
  ok: boolean;
  status: "accepted" | "applied" | "duplicate" | "rejected" | "rate_limited";
  message?: string;
  handledAt: number;
}

export const SYNC_SESSION_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours
export const SYNC_HEARTBEAT_INTERVAL_MS = 5_000;
export const SYNC_STALE_WATCHDOG_MS = 12_000;
export const SYNC_PEER_ALIVE_WINDOW_MS = 15_000;
export const SYNC_PEER_TOUCH_INTERVAL_MS = 4_000;
export const SYNC_MAX_CANDLES = 450;
export const SYNC_MAX_DELTA_CANDLES = 60;

const TOKEN_RE = /^[A-Za-z0-9_-]{12,64}$/;
const ID_RE = /^[A-Za-z0-9_-]{6,80}$/;

const ALLOWED_SPEEDS = new Set([0.25, 0.5, 1, 2, 3, 5, 10, 20, 50]);

export function isValidSyncToken(token: unknown): token is string {
  return typeof token === "string" && TOKEN_RE.test(token);
}

export function isValidSyncId(id: unknown): id is string {
  return typeof id === "string" && ID_RE.test(id);
}

export function isSessionExpired(expiresAt: number, now = Date.now()): boolean {
  return !Number.isFinite(expiresAt) || expiresAt <= now;
}

/**
 * Strictly allowlist backtesting-session-only controls.
 * Remote commands must never touch journal data, Drive data, or app settings.
 */
export function isAllowedBacktestControl(control: unknown): control is BacktestSyncControl {
  if (!control || typeof control !== "object") return false;
  const c = control as Record<string, unknown>;
  switch (c.type) {
    case "play":
    case "pause":
    case "toggle-play":
    case "step-fwd":
    case "step-back":
      return true;
    case "set-speed":
      return typeof c.speed === "number" && Number.isFinite(c.speed) && ALLOWED_SPEEDS.has(c.speed);
    case "request-resync":
      return c.lastSeq === undefined || (typeof c.lastSeq === "number" && Number.isFinite(c.lastSeq) && c.lastSeq >= 0);
    default:
      return false;
  }
}

export function formatExpiryCountdown(expiresAt: number, now = Date.now()): string {
  const remainingMs = expiresAt - now;
  if (!Number.isFinite(remainingMs) || remainingMs <= 0) return "Expired";
  const totalSec = Math.ceil(remainingMs / 1000);
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) return `${hours}h ${String(mins).padStart(2, "0")}m`;
  if (mins > 0) return `${mins}m ${String(secs).padStart(2, "0")}s`;
  return `${secs}s`;
}

export function computeReconnectDelayMs(attempt: number): number {
  const clamped = Math.max(0, Math.min(attempt, 5));
  return Math.min(10_000, 1_000 * Math.pow(2, clamped));
}

/**
 * Prunes stale peer timestamps in poll mode and returns active peer count.
 */
export function pruneActivePeers(
  peers: Record<string, number>,
  now = Date.now(),
  aliveWindowMs = SYNC_PEER_ALIVE_WINDOW_MS,
): { activePeers: Record<string, number>; count: number; connected: boolean } {
  const activePeers: Record<string, number> = {};
  for (const [cid, lastSeen] of Object.entries(peers)) {
    if (isValidSyncId(cid) && Number.isFinite(lastSeen) && now - lastSeen < aliveWindowMs) {
      activePeers[cid] = lastSeen;
    }
  }
  const count = Object.keys(activePeers).length;
  return { activePeers, count, connected: count > 0 };
}

/**
 * Bounded command deduplicator so double taps or retried requests
 * carrying the same commandId can never be applied twice.
 */
export class CommandDeduplicator {
  private readonly seen = new Map<string, number>();
  private readonly maxEntries: number;
  private readonly ttlMs: number;

  constructor(maxEntries = 500, ttlMs = 10 * 60 * 1000) {
    this.maxEntries = maxEntries;
    this.ttlMs = ttlMs;
  }

  /**
   * Returns true if commandId is NEW (and records it), or false if DUPLICATE.
   */
  markIfNew(commandId: string, now = Date.now()): boolean {
    if (!isValidSyncId(commandId)) return false;
    this.prune(now);
    const existing = this.seen.get(commandId);
    if (existing !== undefined && now - existing < this.ttlMs) {
      return false;
    }
    this.seen.set(commandId, now);
    if (this.seen.size > this.maxEntries) {
      const oldestKey = this.seen.keys().next().value;
      if (oldestKey !== undefined) this.seen.delete(oldestKey);
    }
    return true;
  }

  has(commandId: string, now = Date.now()): boolean {
    const existing = this.seen.get(commandId);
    return existing !== undefined && now - existing < this.ttlMs;
  }

  clear(): void {
    this.seen.clear();
  }

  private prune(now: number): void {
    for (const [id, ts] of this.seen) {
      if (now - ts >= this.ttlMs) this.seen.delete(id);
      else break; // Map preserves insertion order
    }
  }
}

/**
 * Sliding-window per-device command rate limiter.
 */
export class PerDeviceRateLimiter {
  private readonly buckets = new Map<string, number[]>();
  private readonly maxPerWindow: number;
  private readonly windowMs: number;

  constructor(maxPerWindow = 25, windowMs = 5_000) {
    this.maxPerWindow = maxPerWindow;
    this.windowMs = windowMs;
  }

  allow(clientId: string, now = Date.now()): boolean {
    if (!isValidSyncId(clientId)) return false;
    const cutoff = now - this.windowMs;
    const existing = this.buckets.get(clientId) ?? [];
    const recent = existing.filter((ts) => ts > cutoff);
    if (recent.length >= this.maxPerWindow) {
      this.buckets.set(clientId, recent);
      return false;
    }
    recent.push(now);
    this.buckets.set(clientId, recent);
    return true;
  }

  reset(clientId?: string): void {
    if (clientId) this.buckets.delete(clientId);
    else this.buckets.clear();
  }
}

/* ------------------------------------------------------------------ */
/*  M2: Incremental Delta Sync, No-Lookahead Clamp & Viewport Sync    */
/* ------------------------------------------------------------------ */

export function isSubMinuteTimeframe(timeframe: string): boolean {
  return /^\d+s$/i.test(timeframe);
}

/**
 * Strict zero-lookahead guard: never allow any candle whose timestamp exceeds
 * the host's replayTime (with the standard +59s sub-minute bucket allowance).
 */
export function clampCandlesToReplayTime(
  candles: readonly CandleData[],
  currentTime: number,
  timeframe: string,
  maxCandles = SYNC_MAX_CANDLES,
): CandleData[] {
  if (!Array.isArray(candles) || candles.length === 0) return [];
  const limit = Number.isFinite(currentTime) && currentTime > 0
    ? (isSubMinuteTimeframe(timeframe) ? currentTime + 59 : currentTime)
    : Infinity;

  const out: CandleData[] = [];
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    if (!c || !Number.isFinite(c.time)) continue;
    if (c.time > limit) continue;
    out.push(c);
  }
  return out.length > maxCandles ? out.slice(-maxCandles) : out;
}

/**
 * Maps a host tip-relative viewport into the remote chart's logical index space.
 * Preserves both host zoom (span) and host pan (offset from live tip bar) even
 * when host and remote hold different candle buffer lengths.
 */
export function mapHostViewportToRemote(
  viewport: SyncViewportRange | null | undefined,
  remoteCandleCount: number,
): { from: number; to: number } | null {
  if (remoteCandleCount <= 0) return null;
  const tipIdx = remoteCandleCount - 1;
  if (
    viewport &&
    Number.isFinite(viewport.fromOffset) &&
    Number.isFinite(viewport.toOffset) &&
    viewport.toOffset > viewport.fromOffset
  ) {
    const span = Math.max(8, Math.min(350, viewport.toOffset - viewport.fromOffset));
    const to = tipIdx + viewport.toOffset;
    const from = to - span;
    return { from, to };
  }
  if (
    viewport &&
    Number.isFinite(viewport.from) &&
    Number.isFinite(viewport.to) &&
    viewport.to > viewport.from
  ) {
    const span = Math.max(20, Math.min(240, viewport.to - viewport.from));
    return { from: tipIdx - span * 0.8, to: tipIdx + span * 0.2 };
  }
  return { from: Math.max(-5, tipIdx - 52), to: tipIdx + 8 };
}

export interface SyncPayloadBase {
  kind?: SyncPayloadKind;
  seq?: number;
  baseSeq?: number;
  maxCandles?: number;
  symbol: string;
  timeframe: Timeframe;
  chartType: ChartType;
  currentTime: number;
  candles: CandleData[];
  candleDelta?: CandleData[];
  viewport?: SyncViewportRange | null;
}

export interface PublishedSyncMeta {
  seq: number;
  symbol: string;
  timeframe: Timeframe;
  chartType: ChartType;
  currentTime: number;
  lastCandleTime: number;
  candleCount: number;
}

/**
 * Builds either a lightweight `"delta"` payload (only changed/appended candles
 * since `prev.lastCandleTime`, naturally batching multiple ticks in slow mode)
 * or a `"full"` snapshot (on initial load, symbol/TF/chartType change, rewind,
 * big jump, or explicit resync).
 */
export function buildIncrementalSyncPayload<T extends SyncPayloadBase>(
  prev: PublishedSyncMeta | null,
  nextFull: T,
  forceFull = false,
): { payload: T; meta: PublishedSyncMeta } {
  const maxCandles = nextFull.maxCandles ?? SYNC_MAX_CANDLES;
  const safeCandles = clampCandlesToReplayTime(
    nextFull.candles,
    nextFull.currentTime,
    nextFull.timeframe,
    maxCandles,
  );
  const seq = nextFull.seq ?? (prev ? prev.seq + 1 : 1);
  const lastCandleTime = safeCandles.length > 0 ? safeCandles[safeCandles.length - 1].time : 0;
  const meta: PublishedSyncMeta = {
    seq,
    symbol: nextFull.symbol,
    timeframe: nextFull.timeframe,
    chartType: nextFull.chartType,
    currentTime: nextFull.currentTime,
    lastCandleTime,
    candleCount: safeCandles.length,
  };

  const canDelta =
    !forceFull &&
    prev !== null &&
    prev.seq > 0 &&
    prev.symbol === nextFull.symbol &&
    prev.timeframe === nextFull.timeframe &&
    prev.chartType === nextFull.chartType &&
    nextFull.currentTime >= prev.currentTime &&
    safeCandles.length >= prev.candleCount &&
    prev.lastCandleTime > 0 &&
    safeCandles.length > 0;

  if (canDelta) {
    const delta: CandleData[] = [];
    for (let i = safeCandles.length - 1; i >= 0; i--) {
      const c = safeCandles[i];
      if (c.time >= prev.lastCandleTime) delta.push(c);
      else break;
    }
    delta.reverse();

    if (delta.length > 0 && delta.length <= SYNC_MAX_DELTA_CANDLES) {
      const deltaPayload: T = {
        ...nextFull,
        kind: "delta",
        seq,
        baseSeq: prev.seq,
        maxCandles,
        candles: [],
        candleDelta: delta,
      };
      return { payload: deltaPayload, meta };
    }
  }

  const fullPayload: T = {
    ...nextFull,
    kind: "full",
    seq,
    baseSeq: undefined,
    maxCandles,
    candles: safeCandles,
    candleDelta: undefined,
  };
  return { payload: fullPayload, meta };
}

export interface ApplySyncResult<T extends SyncPayloadBase> {
  status: "applied" | "ignored_stale" | "needs_resync";
  updateMode: "full" | "delta" | "none";
  state: T | null;
  appliedCandles: CandleData[];
  needsResync: boolean;
  reason?: string;
}

/**
 * Pure state-merger for both the server (materializing latest full snapshot for
 * new/reconnecting clients) and the remote chart (applying incremental ticks via
 * `series.update` or triggering a clean full resync on missed `seq`).
 */
export function applySyncPayload<T extends SyncPayloadBase>(
  current: T | null,
  incoming: T,
): ApplySyncResult<T> {
  const incomingSeq = typeof incoming.seq === "number" && Number.isFinite(incoming.seq) ? incoming.seq : 0;
  const currentSeq = current && typeof current.seq === "number" && Number.isFinite(current.seq) ? current.seq : 0;

  // Enforce monotonic seq ordering when both sides carry seq numbers
  if (current && incomingSeq > 0 && currentSeq > 0 && incomingSeq <= currentSeq) {
    return {
      status: "ignored_stale",
      updateMode: "none",
      state: current,
      appliedCandles: [],
      needsResync: false,
      reason: "stale_seq",
    };
  }

  const maxCandles = incoming.maxCandles ?? SYNC_MAX_CANDLES;
  const kind: SyncPayloadKind = incoming.kind === "delta" ? "delta" : "full";

  if (kind === "full") {
    const safeCandles = clampCandlesToReplayTime(
      incoming.candles,
      incoming.currentTime,
      incoming.timeframe,
      maxCandles,
    );
    const nextState: T = {
      ...incoming,
      kind: "full",
      candles: safeCandles,
      candleDelta: undefined,
    };
    return {
      status: "applied",
      updateMode: "full",
      state: nextState,
      appliedCandles: safeCandles,
      needsResync: false,
    };
  }

  // Delta path: verify contiguous baseSeq and matching instrument/timeframe/chartType
  if (!current) {
    return {
      status: "needs_resync",
      updateMode: "none",
      state: null,
      appliedCandles: [],
      needsResync: true,
      reason: "no_base_state",
    };
  }
  if (
    current.symbol !== incoming.symbol ||
    current.timeframe !== incoming.timeframe ||
    current.chartType !== incoming.chartType
  ) {
    return {
      status: "needs_resync",
      updateMode: "none",
      state: current,
      appliedCandles: [],
      needsResync: true,
      reason: "context_mismatch",
    };
  }
  if (incoming.baseSeq !== undefined && currentSeq > 0 && incoming.baseSeq !== currentSeq) {
    return {
      status: "needs_resync",
      updateMode: "none",
      state: current,
      appliedCandles: [],
      needsResync: true,
      reason: "missed_seq",
    };
  }
  if (incoming.currentTime < current.currentTime) {
    return {
      status: "needs_resync",
      updateMode: "none",
      state: current,
      appliedCandles: [],
      needsResync: true,
      reason: "rewind_in_delta",
    };
  }

  const rawDelta = Array.isArray(incoming.candleDelta) ? incoming.candleDelta : [];
  const safeDelta = clampCandlesToReplayTime(rawDelta, incoming.currentTime, incoming.timeframe, maxCandles);
  const merged = current.candles.slice();
  const applied: CandleData[] = [];

  for (const c of safeDelta) {
    const last = merged[merged.length - 1];
    if (!last || c.time > last.time) {
      merged.push(c);
      applied.push(c);
    } else if (c.time === last.time) {
      merged[merged.length - 1] = c;
      applied.push(c);
    } else {
      return {
        status: "needs_resync",
        updateMode: "none",
        state: current,
        appliedCandles: [],
        needsResync: true,
        reason: "out_of_order_candle",
      };
    }
  }

  const finalCandles = clampCandlesToReplayTime(merged, incoming.currentTime, incoming.timeframe, maxCandles);
  const nextState: T = {
    ...incoming,
    kind: "full",
    candles: finalCandles,
    candleDelta: undefined,
  };

  return {
    status: "applied",
    updateMode: "delta",
    state: nextState,
    appliedCandles: applied,
    needsResync: false,
  };
}

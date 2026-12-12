/* ------------------------------------------------------------------ */
/*  Backtesting Device Sync Protocol, Validation & Security Helpers   */
/*  Pure TypeScript (zero DOM/Next dependencies) so both server and   */
/*  client share identical rules and unit tests can verify them.      */
/* ------------------------------------------------------------------ */

import type { Timeframe, ChartType } from "./types";

export type SyncTransportMode = "sse" | "poll";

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
  | { type: "set-speed"; speed: number };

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

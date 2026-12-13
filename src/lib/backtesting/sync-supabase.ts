/* ------------------------------------------------------------------ */
/*  Supabase Realtime (Broadcast + Presence) Backtesting Sync Adapter */
/*  Implements the cloud relay behind BacktestSyncTransport while     */
/*  keeping LAN SSE and Admin Drive fallback intact.                  */
/* ------------------------------------------------------------------ */

import { createClient, type RealtimeChannel, type SupabaseClient } from "@supabase/supabase-js";
import {
  CommandDeduplicator,
  PerDeviceRateLimiter,
  isAllowedBacktestControl,
  isSessionExpired,
  isValidSyncId,
  isValidSyncToken,
  type BacktestSyncControl,
  type SupabaseChannelAuth,
  type SyncCommandAck,
  type SyncCommandEnvelope,
  type SyncRevokeReason,
  type SyncTransportMode,
} from "./sync-protocol";
import type {
  BacktestSyncSnapshot,
  ClientSyncHandlers,
  HostSyncHandlers,
  PublishSnapshotResult,
  SendControlResult,
} from "./sync-transport";

export const SUPABASE_MAX_MSGS_PER_SEC = 8;
export const SUPABASE_MAX_MSGS_PER_SESSION = 50_000;
export const SUPABASE_SUBSCRIBE_TIMEOUT_MS = 7_500;

/**
 * Coalesced publish cadence tuned for the 2M messages/month Supabase free tier:
 * - Normal speed (1x-2x): 95 ms debounce (~1-2 msg/s)
 * - Fast replay (5x-20x): 180 ms debounce (~5.5 msg/s, batching 3-4 ticks per delta)
 */
export function publishDebounceMsForMode(mode: SyncTransportMode, speed = 1): number {
  if (mode === "poll") return 650;
  if (mode === "supabase") return speed >= 5 ? 180 : 95;
  return 45;
}

/**
 * Per-session sliding-window message rate capper & session budget guard.
 * Prevents runaway replay loops from exhausting the 2M/month free tier.
 */
export class SyncMessageBudget {
  private readonly timestamps: number[] = [];
  private totalSent = 0;
  private readonly maxPerSecond: number;
  private readonly maxPerSession: number;

  constructor(
    maxPerSecond = SUPABASE_MAX_MSGS_PER_SEC,
    maxPerSession = SUPABASE_MAX_MSGS_PER_SESSION,
  ) {
    this.maxPerSecond = maxPerSecond;
    this.maxPerSession = maxPerSession;
  }

  /**
   * Returns:
   * - `"allow"` when under both per-second and per-session limits (records the send)
   * - `"defer"` when per-second cap is reached (caller should coalesce and retry shortly)
   * - `"budget_exceeded"` when per-session cap is reached (caller should fall back to Drive)
   */
  tryConsume(now = Date.now()): { status: "allow" | "defer" | "budget_exceeded"; retryAfterMs: number } {
    if (this.totalSent >= this.maxPerSession) {
      return { status: "budget_exceeded", retryAfterMs: 0 };
    }
    const cutoff = now - 1_000;
    while (this.timestamps.length > 0 && this.timestamps[0] <= cutoff) {
      this.timestamps.shift();
    }
    if (this.timestamps.length >= this.maxPerSecond) {
      const retryAfterMs = Math.max(25, this.timestamps[0] + 1_000 - now);
      return { status: "defer", retryAfterMs };
    }
    this.timestamps.push(now);
    this.totalSent += 1;
    return { status: "allow", retryAfterMs: 0 };
  }

  getTotalSent(): number {
    return this.totalSent;
  }

  reset(): void {
    this.timestamps.length = 0;
    this.totalSent = 0;
  }
}

export interface SupabaseControlBroadcast extends SyncCommandEnvelope {
  token: string;
}

export type SupabaseClientFactory = (url: string, publishableKey: string) => SupabaseClient;

interface ActiveChannelHandle {
  role: "host" | "client";
  token: string;
  auth: SupabaseChannelAuth;
  client: SupabaseClient;
  channel: RealtimeChannel;
  subscribed: boolean;
  revoked: boolean;
  budget: SyncMessageBudget;
  pendingSnapshot: BacktestSyncSnapshot | null;
  deferTimer: ReturnType<typeof setTimeout> | null;
  onFallback?: (reason: string) => void;
}

/**
 * Counts unique connected remote devices from a Supabase Presence state object.
 * Excludes any host presence entries so Connected (N) reflects only paired remotes.
 */
export function countRemotePeersFromPresence(
  presenceState: Record<string, Array<Record<string, unknown>>>,
): number {
  const uniqueClients = new Set<string>();
  for (const [key, metas] of Object.entries(presenceState)) {
    if (!Array.isArray(metas)) continue;
    for (const meta of metas) {
      if (meta && meta.role === "client") {
        const cid = typeof meta.clientId === "string" && meta.clientId ? meta.clientId : key;
        uniqueClients.add(cid);
      }
    }
  }
  return uniqueClients.size;
}

/**
 * Supabase Realtime (Broadcast + Presence) transport helper managed by HybridSyncTransport.
 */
export class SupabaseRealtimeAdapter {
  private readonly factory: SupabaseClientFactory;
  private readonly maxTransientRetries: number;
  private readonly retryDelayMs: number;
  private readonly hostHandles = new Map<string, ActiveChannelHandle>();
  private readonly clientHandles = new Map<string, ActiveChannelHandle>();
  private readonly pendingAcks = new Map<
    string,
    { resolve: (res: SendControlResult) => void; timer: ReturnType<typeof setTimeout> }
  >();

  constructor(
    factory?: SupabaseClientFactory,
    opts?: { maxTransientRetries?: number; retryDelayMs?: number },
  ) {
    this.maxTransientRetries = opts?.maxTransientRetries ?? 1;
    this.retryDelayMs = opts?.retryDelayMs ?? 600;
    this.factory =
      factory ??
      ((url, key) =>
        createClient(url, key, {
          auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
          realtime: { params: { eventsPerSecond: 10 } },
        }));
  }

  private async sendSnapshotOverChannel(
    handle: ActiveChannelHandle,
    snapshot: BacktestSyncSnapshot,
  ): Promise<PublishSnapshotResult> {
    if (handle.revoked || isSessionExpired(handle.auth.expiresAt)) {
      return { ok: false };
    }
    const check = handle.budget.tryConsume();
    if (check.status === "budget_exceeded") {
      handle.onFallback?.("message_budget_exceeded");
      return { ok: false };
    }
    if (check.status === "defer") {
      // Coalesce: keep only the latest snapshot and flush once the 1s window opens
      handle.pendingSnapshot = snapshot;
      if (!handle.deferTimer) {
        handle.deferTimer = setTimeout(() => {
          handle.deferTimer = null;
          const next = handle.pendingSnapshot;
          handle.pendingSnapshot = null;
          if (next && !handle.revoked && handle.subscribed) {
            void this.sendSnapshotOverChannel(handle, next);
          }
        }, check.retryAfterMs);
      }
      return { ok: true };
    }

    try {
      const status = await handle.channel.send({
        type: "broadcast",
        event: "snapshot",
        payload: { token: handle.token, snapshot },
      });
      if (status !== "ok") {
        if (status === "rate_limited") {
          handle.onFallback?.("supabase_rate_limited");
        }
        return { ok: false };
      }
      return { ok: true };
    } catch {
      return { ok: false };
    }
  }

  async publishSnapshot(token: string, snapshot: BacktestSyncSnapshot): Promise<PublishSnapshotResult> {
    const handle = this.hostHandles.get(token);
    if (!handle || !handle.subscribed) {
      if (handle && !handle.revoked) {
        handle.pendingSnapshot = snapshot;
      }
      return { ok: false };
    }
    return this.sendSnapshotOverChannel(handle, snapshot);
  }

  subscribeHost(
    token: string,
    auth: SupabaseChannelAuth,
    handlers: HostSyncHandlers,
  ): () => void {
    const client = this.factory(auth.url, auth.publishableKey);
    void client.realtime.setAuth(auth.jwt);

    const dedupe = new CommandDeduplicator();
    const rateLimiter = new PerDeviceRateLimiter(25, 5_000);
    const budget = new SyncMessageBudget();

    let stopped = false;
    let fallbackFired = false;
    let lastConnected: boolean | null = null;
    let lastCount = -1;
    let transientRetries = 0;
    let subscribeTimer: ReturnType<typeof setTimeout> | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let expiryTimer: ReturnType<typeof setTimeout> | null = null;

    const triggerFallback = (reason: string) => {
      if (stopped || fallbackFired) return;
      fallbackFired = true;
      cleanup();
      handlers.onFallbackMode?.("poll", reason);
    };

    const channel = client.channel(auth.channel, {
      config: {
        broadcast: { self: false, ack: false },
        presence: { key: "host" },
        private: Boolean(auth.privateChannel),
      },
    });

    const handle: ActiveChannelHandle = {
      role: "host",
      token,
      auth,
      client,
      channel,
      subscribed: false,
      revoked: false,
      budget,
      pendingSnapshot: null,
      deferTimer: null,
      onFallback: triggerFallback,
    };
    this.hostHandles.set(token, handle);

    const updatePresenceCount = () => {
      if (stopped || handle.revoked) return;
      const state = channel.presenceState() as Record<string, Array<Record<string, unknown>>>;
      const count = countRemotePeersFromPresence(state);
      const connected = count > 0;
      handlers.onHostConnectionChange?.(connected ? "connected" : "waiting");
      if (connected !== lastConnected || count !== lastCount) {
        lastConnected = connected;
        lastCount = count;
        handlers.onPeerStatus(connected, count);
      }
    };

    channel.on("presence", { event: "sync" }, updatePresenceCount);
    channel.on("presence", { event: "join" }, updatePresenceCount);
    channel.on("presence", { event: "leave" }, updatePresenceCount);

    channel.on("broadcast", { event: "control" }, ({ payload }) => {
      if (stopped || handle.revoked) return;
      if (isSessionExpired(auth.expiresAt)) {
        handle.revoked = true;
        handlers.onHostConnectionChange?.("disconnected");
        handlers.onRevoked?.("expired");
        return;
      }
      const msg = payload as Partial<SupabaseControlBroadcast> | null;
      if (!msg || msg.token !== token) return;
      if (!isValidSyncId(msg.commandId) || !isValidSyncId(msg.clientId) || !isAllowedBacktestControl(msg.control)) {
        const ack: SyncCommandAck = {
          commandId: typeof msg.commandId === "string" ? msg.commandId : "invalid",
          clientId: typeof msg.clientId === "string" ? msg.clientId : "unknown",
          ok: false,
          status: "rejected",
          message: "Invalid command",
          handledAt: Date.now(),
        };
        void channel.send({ type: "broadcast", event: "control-ack", payload: { token, ack } });
        return;
      }
      if (!rateLimiter.allow(msg.clientId)) {
        const ack: SyncCommandAck = {
          commandId: msg.commandId,
          clientId: msg.clientId,
          ok: false,
          status: "rate_limited",
          message: "Too many commands — slow down",
          handledAt: Date.now(),
        };
        void channel.send({ type: "broadcast", event: "control-ack", payload: { token, ack } });
        return;
      }
      if (!dedupe.markIfNew(msg.commandId)) {
        const ack: SyncCommandAck = {
          commandId: msg.commandId,
          clientId: msg.clientId,
          ok: true,
          status: "duplicate",
          handledAt: Date.now(),
        };
        void channel.send({ type: "broadcast", event: "control-ack", payload: { token, ack } });
        return;
      }

      const envelope: SyncCommandEnvelope = {
        commandId: msg.commandId,
        clientId: msg.clientId,
        sentAt: typeof msg.sentAt === "number" && Number.isFinite(msg.sentAt) ? msg.sentAt : Date.now(),
        control: msg.control,
      };
      handlers.onControl(envelope);

      const ack: SyncCommandAck = {
        commandId: msg.commandId,
        clientId: msg.clientId,
        ok: true,
        status: "accepted",
        handledAt: Date.now(),
      };
      void channel.send({ type: "broadcast", event: "control-ack", payload: { token, ack } });
    });

    const armSubscribeTimeout = () => {
      if (subscribeTimer) clearTimeout(subscribeTimer);
      subscribeTimer = setTimeout(() => {
        if (!stopped && !handle.subscribed) {
          triggerFallback("supabase_subscribe_timeout");
        }
      }, SUPABASE_SUBSCRIBE_TIMEOUT_MS);
    };

    const remainingMs = auth.expiresAt - Date.now();
    if (remainingMs > 0) {
      expiryTimer = setTimeout(() => {
        if (stopped) return;
        handle.revoked = true;
        void channel
          .send({ type: "broadcast", event: "revoked", payload: { token, reason: "expired" satisfies SyncRevokeReason } })
          .catch(() => {});
        cleanup();
        handlers.onHostConnectionChange?.("disconnected");
        handlers.onRevoked?.("expired");
      }, remainingMs);
    }

    const attachSubscribe = () => {
      if (stopped || handle.revoked) return;
      armSubscribeTimeout();
      channel.subscribe((status) => {
        if (stopped || handle.revoked) return;
        if (status === "SUBSCRIBED") {
          if (subscribeTimer) { clearTimeout(subscribeTimer); subscribeTimer = null; }
          if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
          transientRetries = 0;
          handle.subscribed = true;
          void channel.track({ role: "host", joinedAt: Date.now() }).catch(() => {});
          updatePresenceCount();
          if (handle.pendingSnapshot) {
            const queued = handle.pendingSnapshot;
            handle.pendingSnapshot = null;
            void this.sendSnapshotOverChannel(handle, queued);
          }
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          handle.subscribed = false;
          if (typeof navigator !== "undefined" && navigator.onLine === false) {
            handlers.onHostConnectionChange?.("disconnected");
          } else if (transientRetries < this.maxTransientRetries) {
            transientRetries += 1;
            handlers.onHostConnectionChange?.("reconnecting");
            if (retryTimer) clearTimeout(retryTimer);
            retryTimer = setTimeout(() => {
              retryTimer = null;
              attachSubscribe();
            }, this.retryDelayMs);
          } else {
            triggerFallback(`supabase_${status.toLowerCase()}`);
          }
        } else if (status === "CLOSED") {
          handle.subscribed = false;
          if (!stopped && !handle.revoked) {
            handlers.onHostConnectionChange?.("reconnecting");
          }
        }
      });
    };

    const onOffline = () => {
      if (!stopped) {
        handle.subscribed = false;
        handlers.onHostConnectionChange?.("disconnected");
      }
    };
    const onOnline = () => {
      if (!stopped && !handle.revoked) {
        handlers.onHostConnectionChange?.("reconnecting");
        if (!handle.subscribed) {
          transientRetries = 0;
          attachSubscribe();
        } else {
          updatePresenceCount();
        }
      }
    };
    if (typeof window !== "undefined") {
      window.addEventListener("offline", onOffline);
      window.addEventListener("online", onOnline);
    }

    attachSubscribe();

    const cleanup = () => {
      if (stopped) return;
      stopped = true;
      handle.subscribed = false;
      if (subscribeTimer) { clearTimeout(subscribeTimer); subscribeTimer = null; }
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
      if (expiryTimer) { clearTimeout(expiryTimer); expiryTimer = null; }
      if (handle.deferTimer) { clearTimeout(handle.deferTimer); handle.deferTimer = null; }
      if (typeof window !== "undefined") {
        window.removeEventListener("offline", onOffline);
        window.removeEventListener("online", onOnline);
      }
      if (this.hostHandles.get(token) === handle) {
        this.hostHandles.delete(token);
      }
      void client.removeChannel(channel).catch(() => {});
    };

    return cleanup;
  }

  subscribeClient(
    token: string,
    auth: SupabaseChannelAuth,
    handlers: ClientSyncHandlers,
    clientId: string,
  ): () => void {
    const client = this.factory(auth.url, auth.publishableKey);
    void client.realtime.setAuth(auth.jwt);
    const budget = new SyncMessageBudget();

    let stopped = false;
    let fallbackFired = false;
    let transientRetries = 0;
    let subscribeTimer: ReturnType<typeof setTimeout> | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let expiryTimer: ReturnType<typeof setTimeout> | null = null;

    const triggerFallback = (reason: string) => {
      if (stopped || fallbackFired) return;
      fallbackFired = true;
      cleanup();
      handlers.onFallbackMode?.("poll", reason);
    };

    const channel = client.channel(auth.channel, {
      config: {
        broadcast: { self: false, ack: false },
        presence: { key: clientId },
        private: Boolean(auth.privateChannel),
      },
    });

    const handle: ActiveChannelHandle = {
      role: "client",
      token,
      auth,
      client,
      channel,
      subscribed: false,
      revoked: false,
      budget,
      pendingSnapshot: null,
      deferTimer: null,
      onFallback: triggerFallback,
    };
    this.clientHandles.set(token, handle);

    channel.on("broadcast", { event: "snapshot" }, ({ payload }) => {
      if (stopped || handle.revoked) return;
      if (isSessionExpired(auth.expiresAt)) {
        handle.revoked = true;
        cleanup();
        handlers.onConnectionChange("ended");
        handlers.onRevoked("expired");
        return;
      }
      const msg = payload as { token?: string; snapshot?: BacktestSyncSnapshot } | null;
      if (!msg || msg.token !== token || !msg.snapshot) return;
      handlers.onSnapshot(msg.snapshot);
      handlers.onConnectionChange("connected");
    });

    channel.on("broadcast", { event: "revoked" }, ({ payload }) => {
      if (stopped) return;
      const msg = payload as { token?: string; reason?: SyncRevokeReason } | null;
      if (msg?.token && msg.token !== token) return;
      const reason: SyncRevokeReason = msg?.reason ?? "ended";
      handle.revoked = true;
      cleanup();
      handlers.onConnectionChange("ended");
      handlers.onRevoked(reason);
    });

    channel.on("broadcast", { event: "control-ack" }, ({ payload }) => {
      if (stopped || handle.revoked) return;
      const msg = payload as { token?: string; ack?: SyncCommandAck } | null;
      if (!msg || msg.token !== token || !msg.ack?.commandId) return;
      const pending = this.pendingAcks.get(msg.ack.commandId);
      if (pending) {
        clearTimeout(pending.timer);
        this.pendingAcks.delete(msg.ack.commandId);
        pending.resolve({
          ok: msg.ack.ok,
          commandId: msg.ack.commandId,
          status: msg.ack.status === "applied" ? "accepted" : msg.ack.status,
          message: msg.ack.message,
        });
      }
    });

    const armSubscribeTimeout = () => {
      if (subscribeTimer) clearTimeout(subscribeTimer);
      subscribeTimer = setTimeout(() => {
        if (!stopped && !handle.subscribed) {
          triggerFallback("supabase_subscribe_timeout");
        }
      }, SUPABASE_SUBSCRIBE_TIMEOUT_MS);
    };

    const remainingMs = auth.expiresAt - Date.now();
    if (remainingMs > 0) {
      expiryTimer = setTimeout(() => {
        if (stopped) return;
        handle.revoked = true;
        cleanup();
        handlers.onConnectionChange("ended");
        handlers.onRevoked("expired");
      }, remainingMs);
    }

    const attachSubscribe = () => {
      if (stopped || handle.revoked) return;
      armSubscribeTimeout();
      channel.subscribe((status) => {
        if (stopped || handle.revoked) return;
        if (status === "SUBSCRIBED") {
          if (subscribeTimer) { clearTimeout(subscribeTimer); subscribeTimer = null; }
          if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
          transientRetries = 0;
          handle.subscribed = true;
          handlers.onConnectionChange("connected");
          void channel
            .track({ role: "client", clientId, joinedAt: Date.now() })
            .catch(() => {});
          // Ask host for a fresh full snapshot on connect/reconnect
          void this.sendControl(token, { type: "request-resync" }, clientId, `cmd_init_${Date.now().toString(36)}`);
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
          handle.subscribed = false;
          if (typeof navigator !== "undefined" && navigator.onLine === false) {
            handlers.onConnectionChange("disconnected");
          } else if (transientRetries < this.maxTransientRetries) {
            transientRetries += 1;
            handlers.onConnectionChange("reconnecting");
            if (retryTimer) clearTimeout(retryTimer);
            retryTimer = setTimeout(() => {
              retryTimer = null;
              attachSubscribe();
            }, this.retryDelayMs);
          } else {
            triggerFallback(`supabase_${status.toLowerCase()}`);
          }
        } else if (status === "CLOSED") {
          handle.subscribed = false;
          if (!stopped && !handle.revoked) {
            handlers.onConnectionChange("reconnecting");
          }
        }
      });
    };

    const onOffline = () => {
      if (!stopped && !handle.revoked) {
        handle.subscribed = false;
        handlers.onConnectionChange("disconnected");
      }
    };
    const onOnline = () => {
      if (!stopped && !handle.revoked) {
        handlers.onConnectionChange("reconnecting");
        if (!handle.subscribed) {
          transientRetries = 0;
          attachSubscribe();
        } else {
          void this.sendControl(token, { type: "request-resync" }, clientId, `cmd_re_${Date.now().toString(36)}`);
        }
      }
    };
    if (typeof window !== "undefined") {
      window.addEventListener("offline", onOffline);
      window.addEventListener("online", onOnline);
    }

    handlers.onConnectionChange("connecting");
    attachSubscribe();

    const cleanup = () => {
      if (stopped) return;
      stopped = true;
      handle.subscribed = false;
      if (subscribeTimer) { clearTimeout(subscribeTimer); subscribeTimer = null; }
      if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
      if (expiryTimer) { clearTimeout(expiryTimer); expiryTimer = null; }
      if (typeof window !== "undefined") {
        window.removeEventListener("offline", onOffline);
        window.removeEventListener("online", onOnline);
      }
      if (this.clientHandles.get(token) === handle) {
        this.clientHandles.delete(token);
      }
      void client.removeChannel(channel).catch(() => {});
    };

    return cleanup;
  }

  hasActiveClientChannel(token: string): boolean {
    const h = this.clientHandles.get(token);
    return Boolean(h && h.subscribed && !h.revoked && !isSessionExpired(h.auth.expiresAt));
  }

  hasActiveHostChannel(token: string): boolean {
    const h = this.hostHandles.get(token);
    return Boolean(h && h.subscribed && !h.revoked && !isSessionExpired(h.auth.expiresAt));
  }

  async sendControl(
    token: string,
    control: BacktestSyncControl,
    clientId: string,
    commandId: string,
  ): Promise<SendControlResult> {
    if (!isValidSyncToken(token) || !isValidSyncId(clientId) || !isValidSyncId(commandId) || !isAllowedBacktestControl(control)) {
      return { ok: false, commandId, status: "rejected", message: "Invalid command" };
    }
    const handle = this.clientHandles.get(token);
    if (!handle || handle.revoked || isSessionExpired(handle.auth.expiresAt)) {
      return { ok: false, commandId, status: "rejected", message: "Session ended or expired" };
    }
    if (!handle.subscribed) {
      return { ok: false, commandId, status: "network_error", message: "Reconnecting…" };
    }

    const payload: SupabaseControlBroadcast = {
      token,
      commandId,
      clientId,
      sentAt: Date.now(),
      control,
    };

    return new Promise<SendControlResult>((resolve) => {
      const timer = setTimeout(() => {
        this.pendingAcks.delete(commandId);
        // Broadcast was sent over WebSocket; resolve optimistically if host didn't reject
        resolve({ ok: true, commandId, status: "accepted" });
      }, 900);
      this.pendingAcks.set(commandId, { resolve, timer });

      void handle.channel
        .send({ type: "broadcast", event: "control", payload })
        .then((status) => {
          if (status !== "ok") {
            const p = this.pendingAcks.get(commandId);
            if (p) {
              clearTimeout(p.timer);
              this.pendingAcks.delete(commandId);
              resolve({
                ok: false,
                commandId,
                status: status === "rate_limited" ? "rate_limited" : "network_error",
                message: status === "rate_limited" ? "Too many commands — slow down" : "Offline — command not sent",
              });
            }
          }
        })
        .catch(() => {
          const p = this.pendingAcks.get(commandId);
          if (p) {
            clearTimeout(p.timer);
            this.pendingAcks.delete(commandId);
            resolve({ ok: false, commandId, status: "network_error", message: "Offline — command not sent" });
          }
        });
    });
  }

  async revokeHostChannel(token: string, reason: SyncRevokeReason = "ended"): Promise<void> {
    const handle = this.hostHandles.get(token);
    if (!handle) return;
    handle.revoked = true;
    handle.subscribed = false;
    if (handle.deferTimer) {
      clearTimeout(handle.deferTimer);
      handle.deferTimer = null;
    }
    try {
      await handle.channel.send({
        type: "broadcast",
        event: "revoked",
        payload: { token, reason },
      });
    } catch {
      // ignore broadcast send error during teardown
    }
    this.hostHandles.delete(token);
    await handle.client.removeChannel(handle.channel).catch(() => {});
  }
}

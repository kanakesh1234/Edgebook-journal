import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  AutoPauseConfirmTracker,
  CommandDeduplicator,
  PerDeviceRateLimiter,
  SYNC_MAX_CONCEPTS,
  SYNC_MAX_REACTIONS,
  SYNC_SESSION_TTL_MS,
  applySyncPayload,
  buildIncrementalSyncPayload,
  clampCandlesToReplayTime,
  clampConceptOverlayToReplayTime,
  computeReconnectDelayMs,
  formatExpiryCountdown,
  isAllowedBacktestControl,
  isSessionExpired,
  isValidSyncId,
  isValidSyncToken,
  mapHostViewportToRemote,
  pruneActivePeers,
  validateRemoteOrderCommand,
  type RemoteOrderRequest,
  type RemoteOrderValidationContext,
  type SupabaseChannelAuth,
  type SyncConceptOverlayPayload,
  type SyncPayloadBase,
  type SyncTransportMode,
} from "@/lib/backtesting/sync-protocol";
import { buildConceptOverlayForSync, filterConceptsForDisplay, findAdjacentConceptTime, type SyncConceptUiPrefs } from "@/lib/backtesting/sync-concepts";
import { OrderEngine } from "@/lib/backtesting/engine/order-engine";
import { resolveInstrumentSpec } from "@/lib/backtesting/instruments";
import { TIMEFRAMES } from "@/lib/backtesting/types";
import { generateSyncToken } from "@/lib/backtesting/sync-transport";
import type { ConceptObject, ReactionEvent } from "@/lib/concept-engine/types";
import {
  getPaneVisibleRange,
  setPaneVisibleRange,
  subscribePaneVisibleRange,
  type BacktestSyncSnapshot,
} from "@/lib/backtesting/sync-transport";
import {
  SupabaseRealtimeAdapter,
  SyncMessageBudget,
  countRemotePeersFromPresence,
  publishDebounceMsForMode,
  type SupabaseClientFactory,
} from "@/lib/backtesting/sync-supabase";
import {
  BT_SYNC_JWT_AUDIENCE,
  BT_SYNC_JWT_USE,
  channelTopicForToken,
  mintSupabaseSyncJwt,
  verifySupabaseSyncJwt,
} from "@/lib/server/supabase-sync-auth";
import {
  USER_RLS_JWT_AUDIENCE,
  USER_RLS_JWT_USE,
  mintEdgebookRlsJwt,
  verifyEdgebookRlsJwt,
} from "@/lib/supabase/rls-jwt";
import type { CandleData } from "@/lib/backtesting/data/types";

function mkBar(time: number, close: number): CandleData {
  return { time, open: close - 1, high: close + 2, low: close - 2, close, volume: 100 };
}

function mkSnap(overrides: Partial<SyncPayloadBase> = {}): SyncPayloadBase {
  return {
    kind: "full",
    seq: 1,
    symbol: "MNQ",
    timeframe: "1m",
    chartType: "candlestick",
    currentTime: 1_700_000_120,
    candles: [
      mkBar(1_700_000_000, 21000),
      mkBar(1_700_000_060, 21005),
      mkBar(1_700_000_120, 21010),
    ],
    viewport: { from: 0, to: 10, fromOffset: -2, toOffset: 8, revision: 1 },
    ...overrides,
  };
}

test("token and client/command ID validation rejects malformed inputs", () => {
  assert.equal(isValidSyncToken("abc123XYZ_-987654"), true);
  assert.equal(isValidSyncToken("short"), false);
  assert.equal(isValidSyncToken("has space token 123456"), false);
  assert.equal(isValidSyncToken("../traversal-token"), false);

  assert.equal(isValidSyncId("cmd_abc12345"), true);
  assert.equal(isValidSyncId("dev_phone1"), true);
  assert.equal(isValidSyncId("x"), false);
  assert.equal(isValidSyncId("bad/id"), false);
});

test("session expiry detection and countdown formatting", () => {
  const now = 1_700_000_000_000;
  assert.equal(isSessionExpired(now - 1, now), true);
  assert.equal(isSessionExpired(now, now), true);
  assert.equal(isSessionExpired(now + 60_000, now), false);

  assert.equal(formatExpiryCountdown(now - 1000, now), "Expired");
  assert.equal(formatExpiryCountdown(now + 45_000, now), "45s");
  assert.equal(formatExpiryCountdown(now + 125_000, now), "2m 05s");
  assert.equal(formatExpiryCountdown(now + (3 * 3600 + 59 * 60) * 1000, now), "3h 59m");
});

test("command allowlist blocks non-backtesting or invalid controls", () => {
  assert.equal(isAllowedBacktestControl({ type: "play" }), true);
  assert.equal(isAllowedBacktestControl({ type: "pause" }), true);
  assert.equal(isAllowedBacktestControl({ type: "toggle-play" }), true);
  assert.equal(isAllowedBacktestControl({ type: "step-fwd" }), true);
  assert.equal(isAllowedBacktestControl({ type: "step-back" }), true);
  assert.equal(isAllowedBacktestControl({ type: "set-speed", speed: 5 }), true);
  assert.equal(isAllowedBacktestControl({ type: "request-resync", lastSeq: 12 }), true);

  // Reject disallowed speeds and non-session commands (journal / Drive / settings)
  assert.equal(isAllowedBacktestControl({ type: "set-speed", speed: 999 }), false);
  assert.equal(isAllowedBacktestControl({ type: "delete-journal" }), false);
  assert.equal(isAllowedBacktestControl({ type: "drive-sync" }), false);
  assert.equal(isAllowedBacktestControl({ type: "update-settings" }), false);
  assert.equal(isAllowedBacktestControl(null), false);
});

test("CommandDeduplicator ignores duplicate commandIds so double-taps never apply twice", () => {
  const dedupe = new CommandDeduplicator(5, 10_000);
  const t0 = 1_000_000;

  assert.equal(dedupe.markIfNew("cmd_000001", t0), true);
  assert.equal(dedupe.markIfNew("cmd_000001", t0 + 100), false);
  assert.equal(dedupe.has("cmd_000001", t0 + 500), true);

  // After TTL expires, the ID is pruned cleanly
  assert.equal(dedupe.markIfNew("cmd_000001", t0 + 11_000), true);

  // Bounded capacity evicts oldest
  for (let i = 0; i < 6; i++) {
    assert.equal(dedupe.markIfNew(`cmd_evict_${i}`, t0 + 12_000 + i), true);
  }
  assert.equal(dedupe.has("cmd_evict_0", t0 + 12_010), false);
});

test("PerDeviceRateLimiter enforces per-device window without cross-device interference", () => {
  const limiter = new PerDeviceRateLimiter(3, 1_000);
  const t0 = 5_000;

  assert.equal(limiter.allow("dev_phoneA", t0), true);
  assert.equal(limiter.allow("dev_phoneA", t0 + 100), true);
  assert.equal(limiter.allow("dev_phoneA", t0 + 200), true);
  assert.equal(limiter.allow("dev_phoneA", t0 + 300), false);

  // A second device has its own independent bucket
  assert.equal(limiter.allow("dev_ipadB", t0 + 300), true);

  // After window slides past t0, phoneA is allowed again
  assert.equal(limiter.allow("dev_phoneA", t0 + 1_100), true);
});

test("pruneActivePeers tracks multiple simultaneous devices and drops stale peers", () => {
  const now = 100_000;
  const res = pruneActivePeers(
    {
      dev_phone1: now - 2_000,
      dev_tablet2: now - 10_000,
      dev_stale3: now - 20_000,
    },
    now,
    15_000,
  );
  assert.equal(res.connected, true);
  assert.equal(res.count, 2);
  assert.deepEqual(Object.keys(res.activePeers).sort(), ["dev_phone1", "dev_tablet2"]);

  const none = pruneActivePeers({ dev_stale3: now - 20_000 }, now, 15_000);
  assert.equal(none.connected, false);
  assert.equal(none.count, 0);
});

test("computeReconnectDelayMs uses capped exponential backoff", () => {
  assert.equal(computeReconnectDelayMs(0), 1_000);
  assert.equal(computeReconnectDelayMs(1), 2_000);
  assert.equal(computeReconnectDelayMs(2), 4_000);
  assert.equal(computeReconnectDelayMs(3), 8_000);
  assert.equal(computeReconnectDelayMs(4), 10_000);
  assert.equal(computeReconnectDelayMs(10), 10_000);
});

/* ---------------- M2: Seq ordering, incremental delta, resync, slow batching, no-lookahead, viewport ---------------- */

test("M2: monotonic seq ordering ignores duplicate or out-of-order updates", () => {
  const s1 = mkSnap({ seq: 5 });
  const r1 = applySyncPayload(null, s1);
  assert.equal(r1.status, "applied");
  assert.equal(r1.updateMode, "full");
  assert.equal(r1.state?.seq, 5);

  // Same seq is ignored
  const dup = applySyncPayload(r1.state, mkSnap({ seq: 5, currentTime: 1_700_000_180 }));
  assert.equal(dup.status, "ignored_stale");
  assert.equal(dup.state?.currentTime, 1_700_000_120);

  // Older seq is ignored
  const older = applySyncPayload(r1.state, mkSnap({ seq: 3, currentTime: 1_700_000_060 }));
  assert.equal(older.status, "ignored_stale");
  assert.equal(older.state?.seq, 5);
});

test("M2: buildIncrementalSyncPayload emits lightweight deltas on ticks and full snapshots on TF/symbol/rewind", () => {
  const full1 = mkSnap({ seq: 1 });
  const b1 = buildIncrementalSyncPayload(null, full1);
  assert.equal(b1.payload.kind, "full");
  assert.equal(b1.payload.candles.length, 3);

  // Forward tick appends 1 bar → emits lightweight delta with empty candles[]
  const full2 = mkSnap({
    seq: 2,
    currentTime: 1_700_000_180,
    candles: [...full1.candles, mkBar(1_700_000_180, 21015)],
  });
  const b2 = buildIncrementalSyncPayload(b1.meta, full2);
  assert.equal(b2.payload.kind, "delta");
  assert.equal(b2.payload.baseSeq, 1);
  assert.equal(b2.payload.candles.length, 0);
  assert.equal(b2.payload.candleDelta?.length, 2); // previous forming bar + new bar

  // Apply delta on remote
  const r1 = applySyncPayload(null, b1.payload);
  const r2 = applySyncPayload(r1.state, b2.payload);
  assert.equal(r2.status, "applied");
  assert.equal(r2.updateMode, "delta");
  assert.equal(r2.state?.candles.length, 4);
  assert.equal(r2.state?.candles[3].close, 21015);

  // Timeframe switch forces full snapshot
  const tfSwitch = mkSnap({ seq: 3, timeframe: "5m", currentTime: 1_700_000_180 });
  const b3 = buildIncrementalSyncPayload(b2.meta, tfSwitch);
  assert.equal(b3.payload.kind, "full");

  // Backward jump / step-back forces full snapshot
  const rewind = mkSnap({
    seq: 4,
    currentTime: 1_700_000_060,
    candles: full1.candles.slice(0, 2),
  });
  const b4 = buildIncrementalSyncPayload(b2.meta, rewind);
  assert.equal(b4.payload.kind, "full");
  assert.equal(b4.payload.candles.length, 2);
});

test("M2: missed delta seq triggers full resync without corrupting remote state", () => {
  const base = applySyncPayload(null, mkSnap({ seq: 10 })).state;
  assert.ok(base);

  // Delta claims baseSeq: 12 (remote missed seq 11 & 12)
  const gapDelta = mkSnap({
    kind: "delta",
    seq: 13,
    baseSeq: 12,
    currentTime: 1_700_000_240,
    candles: [],
    candleDelta: [mkBar(1_700_000_240, 21050)],
  });

  const res = applySyncPayload(base, gapDelta);
  assert.equal(res.status, "needs_resync");
  assert.equal(res.needsResync, true);
  assert.equal(res.reason, "missed_seq");
  // Remote state remains intact at seq 10 (never shows a corrupted chart)
  assert.equal(res.state?.seq, 10);
  assert.equal(res.state?.candles.length, 3);

  // Host responds with full resync at seq 14 → remote recovers cleanly
  const fullRecovery = mkSnap({
    kind: "full",
    seq: 14,
    currentTime: 1_700_000_240,
    candles: [
      mkBar(1_700_000_000, 21000),
      mkBar(1_700_000_060, 21005),
      mkBar(1_700_000_120, 21010),
      mkBar(1_700_000_180, 21030),
      mkBar(1_700_000_240, 21050),
    ],
  });
  const recovered = applySyncPayload(res.state, fullRecovery);
  assert.equal(recovered.status, "applied");
  assert.equal(recovered.updateMode, "full");
  assert.equal(recovered.state?.seq, 14);
  assert.equal(recovered.state?.candles.length, 5);
});

test("M2: slow poll mode batches multiple ticks into one delta at exact replayTime", () => {
  const initFull = mkSnap({ seq: 1 });
  const b1 = buildIncrementalSyncPayload(null, initFull);
  const remote1 = applySyncPayload(null, b1.payload).state;

  // Simulate 6 replay ticks occurring between slow poll writes (coalesced into 1 publish at seq 2)
  const batchedCandles = [
    ...initFull.candles,
    mkBar(1_700_000_180, 21015),
    mkBar(1_700_000_240, 21020),
    mkBar(1_700_000_300, 21018),
    mkBar(1_700_000_360, 21025),
    mkBar(1_700_000_420, 21032),
    mkBar(1_700_000_480, 21040),
  ];
  const batchedFull = mkSnap({
    seq: 2,
    currentTime: 1_700_000_480,
    candles: batchedCandles,
  });

  const b2 = buildIncrementalSyncPayload(b1.meta, batchedFull);
  assert.equal(b2.payload.kind, "delta");
  assert.equal(b2.payload.baseSeq, 1);
  assert.equal(b2.payload.candles.length, 0);
  assert.equal(b2.payload.candleDelta?.length, 7); // last bar from seq 1 + 6 new bars

  const remote2 = applySyncPayload(remote1, b2.payload);
  assert.equal(remote2.status, "applied");
  assert.equal(remote2.updateMode, "delta");
  assert.equal(remote2.state?.currentTime, 1_700_000_480);
  assert.equal(remote2.state?.candles.length, 9);
  assert.equal(remote2.state?.candles.at(-1)?.time, 1_700_000_480);
  assert.equal(remote2.state?.candles.at(-1)?.close, 21040);
});

test("M2: strict no-lookahead on remote strips any candle beyond host replayTime", () => {
  const replayTime = 1_700_000_120;
  const leakyCandles = [
    mkBar(1_700_000_000, 21000),
    mkBar(1_700_000_060, 21005),
    mkBar(1_700_000_120, 21010),
    mkBar(1_700_000_180, 21099), // FUTURE BAR — must never appear
    mkBar(1_700_000_240, 21150), // FUTURE BAR — must never appear
  ];

  const clamped = clampCandlesToReplayTime(leakyCandles, replayTime, "1m");
  assert.equal(clamped.length, 3);
  assert.equal(clamped.at(-1)?.time, replayTime);

  // Full snapshot containing future bars is clamped on apply
  const fullRes = applySyncPayload(null, mkSnap({ seq: 1, currentTime: replayTime, candles: leakyCandles }));
  assert.equal(fullRes.state?.candles.length, 3);
  assert.ok(fullRes.state?.candles.every((c) => c.time <= replayTime));

  // Delta containing future bars is also clamped on apply
  const deltaRes = applySyncPayload(
    fullRes.state,
    mkSnap({
      kind: "delta",
      seq: 2,
      baseSeq: 1,
      currentTime: 1_700_000_180,
      candles: [],
      candleDelta: [
        mkBar(1_700_000_180, 21020),
        mkBar(1_700_000_240, 21999), // FUTURE BAR beyond 180
      ],
    }),
  );
  assert.equal(deltaRes.status, "applied");
  assert.equal(deltaRes.state?.candles.length, 4);
  assert.equal(deltaRes.state?.candles.at(-1)?.time, 1_700_000_180);
});

test("M2: viewport sync notifies subscribers and maps host pan/zoom accurately to remote", async () => {
  const received: Array<{ fromOffset: number; toOffset: number; revision: number }> = [];
  const unsub = subscribePaneVisibleRange(
    "pane-test-vp",
    (vp) => {
      if (vp) received.push({ fromOffset: vp.fromOffset, toOffset: vp.toOffset, revision: vp.revision });
    },
    10,
  );

  // Host has 1200 bars (tipIdx = 1199), user zoomed to 60 bars wide and panned 40 bars left of tip
  setPaneVisibleRange("pane-test-vp", { from: 1100, to: 1160 }, 1199);
  await new Promise((r) => setTimeout(r, 30));
  unsub();

  assert.equal(received.length, 1);
  assert.equal(received[0].fromOffset, -99);
  assert.equal(received[0].toOffset, -39);

  const stored = getPaneVisibleRange("pane-test-vp");
  assert.ok(stored);

  // Remote only holds 450 bars (tipIdx = 449): mapped range preserves exact offset & 60-bar zoom span
  const mapped = mapHostViewportToRemote(stored, 450);
  assert.deepEqual(mapped, { from: 350, to: 410 });

  // After rolling-cap eviction, incremental series.update() grows rendered count past 450 (e.g. 482 bars)
  // while snap.candles.length stays capped at 450; mapping against renderedCount keeps live tip in view
  const mappedAfterGrowth = mapHostViewportToRemote(stored, 482);
  assert.deepEqual(mappedAfterGrowth, { from: 382, to: 442 });

  // Clean up test pane entry
  setPaneVisibleRange("pane-test-vp", null);
});

/* ---------------- M2.5: Supabase Realtime JWT scope, message budget, Presence, revocation & Drive fallback ---------------- */

function createMockRealtimeBus() {
  type Listener = { type: string; event: string; cb: (payload: { payload: unknown }) => void };
  interface MockChannel {
    topic: string;
    presenceKey: string;
    listeners: Listener[];
    statusCb?: (status: string) => void;
    closed: boolean;
  }
  const channels = new Set<MockChannel>();
  const presenceByTopic = new Map<string, Map<string, Array<Record<string, unknown>>>>();
  const wrapperMap = new WeakMap<object, MockChannel>();
  let forceStatus: string | null = null;

  const emitPresence = (topic: string, event: "sync" | "join" | "leave") => {
    for (const ch of channels) {
      if (ch.topic !== topic || ch.closed) continue;
      for (const l of ch.listeners) {
        if (l.type === "presence" && l.event === event) l.cb({ payload: {} });
      }
    }
  };

  const factory: SupabaseClientFactory = () =>
    ({
      realtime: { setAuth: async () => {} },
      channel: (topic: string, opts?: { config?: { presence?: { key?: string } } }) => {
        const ch: MockChannel = {
          topic,
          presenceKey: opts?.config?.presence?.key ?? "anon",
          listeners: [],
          closed: false,
        };
        channels.add(ch);
        const wrapper = {
          on: (type: string, filter: { event: string }, cb: (payload: { payload: unknown }) => void) => {
            ch.listeners.push({ type, event: filter.event, cb });
            return wrapper;
          },
          subscribe: (cb?: (status: string) => void) => {
            ch.statusCb = cb;
            queueMicrotask(() => {
              if (!ch.closed) cb?.(forceStatus ?? "SUBSCRIBED");
            });
            return wrapper;
          },
          track: async (meta: Record<string, unknown>) => {
            if (ch.closed) return "error";
            let map = presenceByTopic.get(topic);
            if (!map) {
              map = new Map();
              presenceByTopic.set(topic, map);
            }
            map.set(ch.presenceKey, [meta]);
            emitPresence(topic, "join");
            emitPresence(topic, "sync");
            return "ok";
          },
          presenceState: () => {
            const map = presenceByTopic.get(topic);
            const out: Record<string, Array<Record<string, unknown>>> = {};
            if (map) {
              for (const [k, v] of map.entries()) out[k] = v;
            }
            return out;
          },
          send: async (msg: { type: string; event: string; payload: unknown }) => {
            if (ch.closed) return "error";
            for (const peer of channels) {
              if (peer === ch || peer.topic !== topic || peer.closed) continue;
              for (const l of peer.listeners) {
                if (l.type === "broadcast" && l.event === msg.event) {
                  l.cb({ payload: msg.payload });
                }
              }
            }
            return "ok";
          },
        };
        wrapperMap.set(wrapper, ch);
        return wrapper;
      },
      removeChannel: async (wrapper: object) => {
        const ch = wrapperMap.get(wrapper);
        if (ch) {
          ch.closed = true;
          channels.delete(ch);
          const map = presenceByTopic.get(ch.topic);
          if (map && map.delete(ch.presenceKey)) {
            emitPresence(ch.topic, "leave");
            emitPresence(ch.topic, "sync");
          }
        }
        return "ok";
      },
    }) as unknown as ReturnType<SupabaseClientFactory>;

  return {
    factory,
    setForceStatus: (s: string | null) => { forceStatus = s; },
  };
}

test("M2.5: ES256 channel-scoped JWT minting enforces channel scope, tamper resistance, expiry, and 4h cap", () => {
  const { privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const privateKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const cfg = {
    url: "https://example.supabase.co",
    publishableKey: "sb_publishable_test_key",
    privateKeyPem,
    keyId: "11111111-2222-3333-4444-555555555555",
    privateChannel: false,
  };

  const token = "tok_session_1234567890";
  const now = 1_750_000_000_000;
  const minted = mintSupabaseSyncJwt({
    token,
    role: "client",
    clientId: "dev_phone1",
    expiresAt: now + 24 * 60 * 60 * 1000,
    now,
    config: cfg,
  });

  assert.equal(minted.channel, channelTopicForToken(token));
  assert.equal(minted.expiresAt, now + SYNC_SESSION_TTL_MS);

  const ok = verifySupabaseSyncJwt({
    jwt: minted.jwt,
    expectedChannel: minted.channel,
    privateKeyPem,
    now: now + 60_000,
  });
  assert.equal(ok.valid, true);
  if (ok.valid) {
    assert.equal(ok.claims.bt_channel, "bt-sync:tok_session_1234567890");
    assert.equal(ok.claims.bt_role, "client");
  }

  const wrongChannel = verifySupabaseSyncJwt({
    jwt: minted.jwt,
    expectedChannel: "bt-sync:other_session_999",
    privateKeyPem,
    now: now + 60_000,
  });
  assert.equal(wrongChannel.valid, false);
  if (!wrongChannel.valid) assert.equal(wrongChannel.reason, "channel_scope_mismatch");

  const parts = minted.jwt.split(".");
  const tampered = `${parts[0]}.${parts[1].slice(0, -2)}AA.${parts[2]}`;
  const badSig = verifySupabaseSyncJwt({
    jwt: tampered,
    expectedChannel: minted.channel,
    privateKeyPem,
    now: now + 60_000,
  });
  assert.equal(badSig.valid, false);

  const expired = verifySupabaseSyncJwt({
    jwt: minted.jwt,
    expectedChannel: minted.channel,
    privateKeyPem,
    now: now + SYNC_SESSION_TTL_MS + 10_000,
  });
  assert.equal(expired.valid, false);
  if (!expired.valid) assert.equal(expired.reason, "expired");
});

test("M2.5: SyncMessageBudget enforces per-second cap, session limit, and mode-aware debounce", () => {
  assert.equal(publishDebounceMsForMode("sse", 1), 45);
  assert.equal(publishDebounceMsForMode("supabase", 1), 95);
  assert.equal(publishDebounceMsForMode("supabase", 20), 180);
  assert.equal(publishDebounceMsForMode("poll", 1), 650);

  const budget = new SyncMessageBudget(3, 5);
  const t0 = 10_000;
  assert.equal(budget.tryConsume(t0).status, "allow");
  assert.equal(budget.tryConsume(t0 + 100).status, "allow");
  assert.equal(budget.tryConsume(t0 + 200).status, "allow");
  const deferred = budget.tryConsume(t0 + 300);
  assert.equal(deferred.status, "defer");
  assert.ok(deferred.retryAfterMs > 0);

  assert.equal(budget.tryConsume(t0 + 1_100).status, "allow");
  assert.equal(budget.tryConsume(t0 + 1_200).status, "allow");
  assert.equal(budget.tryConsume(t0 + 1_300).status, "budget_exceeded");
});

test("M2.5: countRemotePeersFromPresence counts distinct remotes and excludes host", () => {
  const count = countRemotePeersFromPresence({
    host: [{ role: "host" }],
    dev_phone1: [{ role: "client", clientId: "dev_phone1" }],
    dev_ipad2: [{ role: "client", clientId: "dev_ipad2" }],
  });
  assert.equal(count, 2);
});

test("M2.5: SupabaseRealtimeAdapter handles Presence, snapshot delivery, dedupe, revocation, and Drive fallback", async () => {
  const bus = createMockRealtimeBus();
  const adapter = new SupabaseRealtimeAdapter(bus.factory);
  const token = "tok_live_supabase_1234";
  const auth: SupabaseChannelAuth = {
    url: "https://example.supabase.co",
    publishableKey: "sb_publishable_test",
    channel: channelTopicForToken(token),
    jwt: "mock.jwt.token",
    expiresAt: Date.now() + 60_000,
  };

  const hostPeerCounts: number[] = [];
  const hostControls: string[] = [];
  const unsubHost = adapter.subscribeHost(token, auth, {
    onControl: (env) => hostControls.push(env.commandId),
    onPeerStatus: (_connected, count) => hostPeerCounts.push(count),
  });

  const c1Snaps: number[] = [];
  const c1Revoked: string[] = [];
  const unsubC1 = adapter.subscribeClient(
    token,
    auth,
    {
      onSnapshot: (s) => c1Snaps.push(s.seq ?? 0),
      onRevoked: (r) => c1Revoked.push(r),
      onConnectionChange: () => {},
    },
    "dev_phone1",
  );

  const c2Snaps: number[] = [];
  const unsubC2 = adapter.subscribeClient(
    token,
    auth,
    {
      onSnapshot: (s) => c2Snaps.push(s.seq ?? 0),
      onRevoked: () => {},
      onConnectionChange: () => {},
    },
    "dev_tablet2",
  );

  await new Promise((r) => setTimeout(r, 20));
  assert.ok(hostPeerCounts.includes(2));

  const fullSnap = { ...mkSnap({ seq: 1 }), paneId: "p1", playing: false, speed: 1, status: "paused", tickSize: 0.25, pointValue: 2, drawings: [], drawingsHidden: false, indicators: [], positions: [], trades: [], updatedAt: Date.now() } as BacktestSyncSnapshot;
  const deltaSnap = { ...fullSnap, kind: "delta" as const, seq: 2, baseSeq: 1, candles: [], candleDelta: [mkBar(1_700_000_180, 21020)] };
  assert.equal((await adapter.publishSnapshot(token, fullSnap)).ok, true);
  assert.equal((await adapter.publishSnapshot(token, deltaSnap)).ok, true);
  assert.deepEqual(c1Snaps, [1, 2]);
  assert.deepEqual(c2Snaps, [1, 2]);

  const firstCmd = await adapter.sendControl(token, { type: "step-fwd" }, "dev_phone1", "cmd_dup_test_01");
  const secondCmd = await adapter.sendControl(token, { type: "step-fwd" }, "dev_phone1", "cmd_dup_test_01");
  assert.equal(firstCmd.status, "accepted");
  assert.equal(secondCmd.status, "duplicate");
  assert.equal(hostControls.filter((id) => id === "cmd_dup_test_01").length, 1);

  const badCmd = await adapter.sendControl(token, { type: "delete-journal" } as never, "dev_phone1", "cmd_bad_01");
  assert.equal(badCmd.ok, false);
  assert.equal(badCmd.status, "rejected");

  await adapter.revokeHostChannel(token, "ended");
  assert.deepEqual(c1Revoked, ["ended"]);
  const afterRevoke = await adapter.sendControl(token, { type: "play" }, "dev_phone1", "cmd_after_rev_01");
  assert.equal(afterRevoke.ok, false);
  assert.equal(afterRevoke.status, "rejected");

  unsubHost();
  unsubC1();
  unsubC2();

  const fallbackBus = createMockRealtimeBus();
  fallbackBus.setForceStatus("CHANNEL_ERROR");
  const fallbackAdapter = new SupabaseRealtimeAdapter(fallbackBus.factory, { maxTransientRetries: 1, retryDelayMs: 5 });
  const fallbacks: Array<{ mode: SyncTransportMode; reason: string }> = [];
  const unsubFallback = fallbackAdapter.subscribeHost("tok_fallback_test_123", auth, {
    onControl: () => {},
    onPeerStatus: () => {},
    onFallbackMode: (mode, reason) => fallbacks.push({ mode, reason }),
  });
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(fallbacks.length, 1);
  assert.equal(fallbacks[0].mode, "poll");
  unsubFallback();
});

test("Key Separation Audit: backtesting sync token has no sub, distinct aud/use, and is denied by every staged RLS policy", () => {
  const { privateKey } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const privateKeyPem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  const now = 1_760_000_000_000;

  const syncToken = mintSupabaseSyncJwt({
    token: "tok_isolation_123456",
    role: "client",
    clientId: "dev_phone9",
    expiresAt: now + 60 * 60 * 1000,
    now,
    config: {
      url: "https://example.supabase.co",
      publishableKey: "test-key",
      privateKeyPem,
      keyId: "11111111-2222-3333-4444-555555555555",
      privateChannel: true,
    },
  });

  const userRlsToken = mintEdgebookRlsJwt({
    session: { email: "trader@example.com", sub: "google-sub-123" },
    ttlSeconds: 900,
    nowMs: now,
    config: {
      url: "https://example.supabase.co",
      publishableKey: "test-key",
      privateKeyPem,
      keyId: "11111111-2222-3333-4444-555555555555",
    },
  });

  const decodePayload = (jwt: string) =>
    JSON.parse(Buffer.from(jwt.split(".")[1], "base64url").toString("utf8")) as Record<string, unknown>;
  const syncClaims = decodePayload(syncToken.jwt);
  const userClaims = decodePayload(userRlsToken.jwt);

  // 1. Distinct audiences, explicit token_use, and short TTL caps
  assert.equal(syncClaims.aud, BT_SYNC_JWT_AUDIENCE);
  assert.equal(syncClaims.token_use, BT_SYNC_JWT_USE);
  assert.notEqual(syncClaims.aud, userClaims.aud);
  assert.equal(userClaims.aud, USER_RLS_JWT_AUDIENCE);
  assert.equal(userClaims.token_use, USER_RLS_JWT_USE);
  assert.equal("sub" in syncClaims, false, "backtesting sync token must carry NO sub claim");
  assert.equal("bt_channel" in userClaims, false, "user RLS token must carry NO bt_channel claim");
  assert.equal("bt_token" in userClaims, false, "user RLS token must carry NO bt_token claim");

  // 2. Bidirectional wrong-purpose rejection
  const syncAsUser = verifyEdgebookRlsJwt({ jwt: syncToken.jwt, privateKeyPem, nowMs: now + 1_000 });
  assert.equal(syncAsUser.valid, false);
  if (!syncAsUser.valid) assert.equal(syncAsUser.reason, "wrong_token_purpose");

  const userAsSync = verifySupabaseSyncJwt({
    jwt: userRlsToken.jwt,
    expectedChannel: syncToken.channel,
    privateKeyPem,
    now: now + 1_000,
  });
  assert.equal(userAsSync.valid, false);
  if (!userAsSync.valid) assert.equal(userAsSync.reason, "wrong_token_purpose");

  // 3. User RLS token cannot join any private backtesting channel (realtime.topic() = auth.jwt() ->> 'bt_channel')
  assert.notEqual(userClaims.bt_channel, syncToken.channel);

  // 4. Prove sync token is denied by EVERY RLS policy in the staged migration
  const migrationPath = path.join(
    process.cwd(),
    "supabase",
    "migrations",
    "20261213000001_edgebook_core_schema.sql",
  );
  const sql = fs.readFileSync(migrationPath, "utf8");
  const policyBlocks = [...sql.matchAll(/create\s+policy\s+"([^"]+)"\s+on\s+public\.([a-z0-9_]+)([\s\S]*?);/gi)];
  assert.ok(policyBlocks.length >= 14, `expected at least 14 RLS policies, found ${policyBlocks.length}`);

  // In Postgres, auth.uid() evaluates to NULL when JWT has no `sub`, so every `= auth.uid()` comparison is UNKNOWN/FALSE.
  const authUid = typeof syncClaims.sub === "string" ? syncClaims.sub : null;
  assert.equal(authUid, null);
  for (const [, policyName, tableName, body] of policyBlocks) {
    const gatesOnAuthUid = /auth\.uid\(\)/i.test(body);
    assert.equal(
      gatesOnAuthUid,
      true,
      `Policy ${policyName} on public.${tableName} must reference auth.uid() so a sub-less sync token is denied`,
    );
  }

  // 5. Tamper & expiry rejection for user RLS token
  const uParts = userRlsToken.jwt.split(".");
  const uTampered = `${uParts[0]}.${uParts[1].slice(0, -2)}ZZ.${uParts[2]}`;
  assert.equal(verifyEdgebookRlsJwt({ jwt: uTampered, privateKeyPem, nowMs: now + 1_000 }).valid, false);
  const uExpired = verifyEdgebookRlsJwt({ jwt: userRlsToken.jwt, privateKeyPem, nowMs: now + 901_000 });
  assert.equal(uExpired.valid, false);
  if (!uExpired.valid) assert.equal(uExpired.reason, "expired");
});

/* ---------------- M3: Concept Engine, SMT, Reaction Notes, Checklist & Coach Remote Sync ---------------- */

function mkConcept(id: string, startTime: number, confirmedAt = startTime): ConceptObject {
  return {
    id,
    symbol: "MNQ",
    type: "bisi",
    category: "fvg",
    timeframe: "1m",
    direction: "bullish",
    status: "active",
    startTime,
    endTime: null,
    confirmedAt,
    high: 21010,
    low: 21000,
    midpoint: 21005,
    label: "1m BISI",
    priority: 5,
    reason: "Three-candle bullish imbalance leaving price untested.",
    lectureRef: "ICT 2022 Mentorship",
  };
}

function mkReaction(id: string, conceptId: string, time: number): ReactionEvent {
  return {
    id,
    conceptId,
    symbol: "MNQ",
    time,
    price: 21005,
    kind: "ce_respect",
    headline: "Respected BISI CE",
    detail: "Price tapped CE and rejected cleanly.",
    confluenceIds: [],
  };
}

function mkDefaultUiPrefs(overrides: Partial<SyncConceptUiPrefs> = {}): SyncConceptUiPrefs {
  return {
    enabled: true,
    mode: "learn",
    practiceRevealed: false,
    density: "normal",
    showReactionNotes: true,
    categories: {
      liquidity: true,
      fvg: true,
      blocks: true,
      structure: true,
      smt: true,
      sessions: true,
    },
    timeframes: {
      "1m": true,
      "5m": true,
      "15m": true,
      "1h": true,
      "4h": true,
      "1D": true,
      "1W": true,
    },
    showSwept: false,
    showUnqualifiedFpfvg: true,
    ...overrides,
  };
}

test("M3: clampConceptOverlayToReplayTime enforces strict zero-lookahead and Practice-mode redaction", () => {
  const replayTime = 1_700_000_120;
  const overlay: SyncConceptOverlayPayload = {
    enabled: true,
    mode: "learn",
    practiceRevealed: false,
    density: "normal",
    showReactionNotes: true,
    pairedSymbol: "MES",
    concepts: [
      mkConcept("c_past", 1_700_000_060, 1_700_000_120),
      mkConcept("c_future_confirm", 1_700_000_060, 1_700_000_180), // future confirmedAt must be stripped
      mkConcept("c_future_start", 1_700_000_180, 1_700_000_180),   // future startTime must be stripped
    ],
    reactions: [
      mkReaction("r_past", "c_past", 1_700_000_120),
      mkReaction("r_future", "c_past", 1_700_000_180),             // future reaction must be stripped
      mkReaction("r_orphan", "c_future_start", 1_700_000_060),     // reaction referencing stripped concept must be stripped
    ],
    checklist: null,
    liveCoach: null,
    closedReview: null,
  };

  const clamped = clampConceptOverlayToReplayTime(overlay, replayTime);
  assert.ok(clamped);
  assert.deepEqual(clamped.concepts.map((c) => c.id), ["c_past"]);
  assert.deepEqual(clamped.reactions.map((r) => r.id), ["r_past"]);

  // Practice mode before Reveal redacts all concepts, reactions, checklist, and coach
  const practiceHidden = clampConceptOverlayToReplayTime(
    { ...overlay, mode: "practice", practiceRevealed: false },
    replayTime,
  );
  assert.ok(practiceHidden);
  assert.equal(practiceHidden.concepts.length, 0);
  assert.equal(practiceHidden.reactions.length, 0);
  assert.equal(practiceHidden.checklist, null);
  assert.equal(practiceHidden.liveCoach, null);
  assert.equal(practiceHidden.closedReview, null);

  // Disabled overlay returns null
  assert.equal(clampConceptOverlayToReplayTime({ ...overlay, enabled: false }, replayTime), null);
});

test("M3: unchanged concept overlay is omitted on delta ticks and carried forward on remote", () => {
  const overlay: SyncConceptOverlayPayload = {
    enabled: true,
    mode: "learn",
    practiceRevealed: false,
    density: "normal",
    showReactionNotes: true,
    pairedSymbol: "MES",
    concepts: [mkConcept("c1", 1_700_000_060, 1_700_000_120)],
    reactions: [mkReaction("r1", "c1", 1_700_000_120)],
    checklist: null,
    liveCoach: null,
    closedReview: null,
  };

  const full1 = mkSnap({ seq: 1, conceptOverlay: overlay });
  const b1 = buildIncrementalSyncPayload(null, full1);
  assert.equal(b1.payload.kind, "full");
  assert.equal(b1.payload.conceptOverlay?.concepts.length, 1);

  // Next bar with identical overlay -> delta omits conceptOverlay (undefined) to keep tick ~1 KB
  const full2 = mkSnap({
    seq: 2,
    currentTime: 1_700_000_180,
    candles: [...full1.candles, mkBar(1_700_000_180, 21015)],
    conceptOverlay: overlay,
  });
  const b2 = buildIncrementalSyncPayload(b1.meta, full2);
  assert.equal(b2.payload.kind, "delta");
  assert.equal(b2.payload.conceptOverlay, undefined);

  // Remote applies full then delta -> carries forward the existing overlay cleanly
  const r1 = applySyncPayload(null, b1.payload);
  const r2 = applySyncPayload(r1.state, b2.payload);
  assert.equal(r2.status, "applied");
  assert.equal(r2.state?.conceptOverlay?.concepts.length, 1);
  assert.equal(r2.state?.conceptOverlay?.concepts[0].id, "c1");

  // Turning Concepts OFF emits explicit null and clears remote overlay
  const full3 = mkSnap({
    seq: 3,
    currentTime: 1_700_000_240,
    candles: [...full2.candles, mkBar(1_700_000_240, 21020)],
    conceptOverlay: null,
  });
  const b3 = buildIncrementalSyncPayload(b2.meta, full3);
  assert.equal(b3.payload.conceptOverlay, null);
  const r3 = applySyncPayload(r2.state, b3.payload);
  assert.equal(r3.state?.conceptOverlay, null);
});

test("M3: buildConceptOverlayForSync enforces size budget (<65 KB), caps, and zero-overhead OFF path", () => {
  // 600 realistic 1m MNQ + MES bars crossing NY 9:30 Open
  const startTs = Math.floor(Date.parse("2026-12-01T08:00:00-05:00") / 1000);
  const mnq: CandleData[] = [];
  const mes: CandleData[] = [];
  let pN = 21200;
  let pE = 6050;
  for (let i = 0; i < 600; i++) {
    const t = startTs + i * 60;
    const wave = Math.sin(i / 7) * 6 + Math.cos(i / 19) * 10;
    const openN = pN;
    const closeN = +(pN + wave * 0.35 + (i % 13 === 0 ? 12 : -1.5)).toFixed(2);
    mnq.push({ time: t, open: openN, high: Math.max(openN, closeN) + 5, low: Math.min(openN, closeN) - 5, close: closeN, volume: 250 });
    pN = closeN;

    const openE = pE;
    const closeE = +(pE + wave * 0.1 + (i % 17 === 0 ? -3 : 0.4)).toFixed(2);
    mes.push({ time: t, open: openE, high: Math.max(openE, closeE) + 1.5, low: Math.min(openE, closeE) - 1.5, close: closeE, volume: 400 });
    pE = closeE;
  }
  const replayTime = mnq[mnq.length - 1].time;

  // Concepts OFF returns null immediately (zero overhead, v1 untouched)
  const off = buildConceptOverlayForSync({
    symbol: "MNQ",
    currentTime: replayTime,
    allCandles: { MNQ: mnq, MES: mes },
    historyCandles: {},
    hourlyHistoryCandles: {},
    dailyHistoryCandles: {},
    availableSymbols: ["MNQ", "MES"],
    openPositions: [],
    closedTrades: [],
    ui: mkDefaultUiPrefs({ enabled: false }),
  });
  assert.equal(off, null);

  // Concepts ON at full density stays capped and well below Supabase's 256 KB Broadcast cap
  const on = buildConceptOverlayForSync({
    symbol: "MNQ",
    currentTime: replayTime,
    allCandles: { MNQ: mnq, MES: mes },
    historyCandles: {},
    hourlyHistoryCandles: {},
    dailyHistoryCandles: {},
    availableSymbols: ["MNQ", "MES"],
    openPositions: [],
    closedTrades: [],
    ui: mkDefaultUiPrefs({ enabled: true, density: "full" }),
  });
  assert.ok(on);
  assert.equal(on.pairedSymbol, "MES");
  assert.ok(on.concepts.length > 0 && on.concepts.length <= SYNC_MAX_CONCEPTS);
  assert.ok(on.reactions.length <= SYNC_MAX_REACTIONS);
  assert.ok(on.checklist !== null && on.checklist.steps.length === 6);
  assert.ok(on.concepts.every((c) => c.startTime <= replayTime && (c.confirmedAt ?? c.startTime) <= replayTime));
  assert.ok(on.reactions.every((r) => r.time <= replayTime));

  const payloadBytes = Buffer.byteLength(JSON.stringify(on), "utf8");
  assert.ok(payloadBytes < 65_000, `expected M3 overlay < 65 KB, got ${payloadBytes} B`);
});

test("M3: true per-id/status conceptDelta ordering, resync on gap, and zero-lookahead on remote", () => {
  assert.equal(isAllowedBacktestControl({ type: "set-practice-reveal", revealed: true }), true);
  assert.equal(isAllowedBacktestControl({ type: "set-practice-reveal", revealed: "yes" }), false);

  const c1 = mkConcept("c1", 1_700_000_060, 1_700_000_120);
  const c2 = mkConcept("c2", 1_700_000_060, 1_700_000_120);
  const overlay1: SyncConceptOverlayPayload = {
    enabled: true,
    mode: "learn",
    practiceRevealed: false,
    density: "normal",
    showReactionNotes: true,
    pairedSymbol: "MES",
    concepts: [c1, c2],
    reactions: [mkReaction("r1", "c1", 1_700_000_120)],
    checklist: null,
    liveCoach: null,
    closedReview: null,
  };

  const b1 = buildIncrementalSyncPayload(null, mkSnap({ seq: 1, conceptOverlay: overlay1 }));
  assert.equal(b1.payload.kind, "full");
  const r1 = applySyncPayload(null, b1.payload);
  assert.equal(r1.status, "applied");

  // Next tick: c1 changes status to "mitigated", c2 is removed, c3 is added
  const c1Mitigated: ConceptObject = { ...c1, status: "mitigated", endTime: 1_700_000_180 };
  const c3 = mkConcept("c3", 1_700_000_180, 1_700_000_180);
  const overlay2: SyncConceptOverlayPayload = {
    ...overlay1,
    concepts: [c1Mitigated, c3],
    reactions: [mkReaction("r1", "c1", 1_700_000_120), mkReaction("r2", "c3", 1_700_000_180)],
  };
  const b2 = buildIncrementalSyncPayload(
    b1.meta,
    mkSnap({
      seq: 2,
      currentTime: 1_700_000_180,
      candles: [...mkSnap().candles, mkBar(1_700_000_180, 21015)],
      conceptOverlay: overlay2,
    }),
  );
  assert.equal(b2.payload.kind, "delta");
  assert.equal(b2.payload.conceptOverlay, undefined);
  assert.ok(b2.payload.conceptDelta);
  assert.deepEqual(b2.payload.conceptDelta.conceptsUpserted?.map((c) => c.id), ["c1", "c3"]);
  assert.deepEqual(b2.payload.conceptDelta.conceptsRemovedIds, ["c2"]);
  assert.deepEqual(b2.payload.conceptDelta.reactionsUpserted?.map((r) => r.id), ["r2"]);

  const r2 = applySyncPayload(r1.state, b2.payload);
  assert.equal(r2.status, "applied");
  assert.deepEqual(r2.state?.conceptOverlay?.concepts.map((c) => `${c.id}:${c.status}`), ["c1:mitigated", "c3:active"]);
  assert.deepEqual(r2.state?.conceptOverlay?.reactions.map((r) => r.id), ["r1", "r2"]);

  // Zero lookahead through conceptDelta: a future concept inside conceptsUpserted is stripped
  const leakyDelta = mkSnap({
    kind: "delta",
    seq: 3,
    baseSeq: 2,
    currentTime: 1_700_000_180,
    candles: [],
    candleDelta: [mkBar(1_700_000_180, 21015)],
    conceptOverlay: undefined,
    conceptDelta: {
      enabled: true,
      conceptsUpserted: [mkConcept("c_future", 1_700_000_240, 1_700_000_240)],
      reactionsUpserted: [mkReaction("r_future", "c_future", 1_700_000_240)],
    },
  });
  const r3 = applySyncPayload(r2.state, leakyDelta);
  assert.equal(r3.status, "applied");
  assert.equal(r3.state?.conceptOverlay?.concepts.some((c) => c.id === "c_future"), false);
  assert.equal(r3.state?.conceptOverlay?.reactions.some((r) => r.id === "r_future"), false);

  // Missing seq gap triggers resync without corrupting remote concepts
  const gap = applySyncPayload(
    r3.state,
    mkSnap({
      kind: "delta",
      seq: 7,
      baseSeq: 6,
      currentTime: 1_700_000_300,
      candles: [],
      candleDelta: [mkBar(1_700_000_300, 21030)],
      conceptOverlay: undefined,
      conceptDelta: { enabled: true, conceptsUpserted: [mkConcept("c_gap", 1_700_000_300, 1_700_000_300)] },
    }),
  );
  assert.equal(gap.status, "needs_resync");
  assert.equal(gap.state?.conceptOverlay?.concepts.some((c) => c.id === "c_gap"), false);
});

test("M3: Concepts OFF sends zero concept payload on both full and delta snapshots", () => {
  const fullOff = mkSnap({ seq: 1, conceptOverlay: null });
  const b1 = buildIncrementalSyncPayload(null, fullOff);
  assert.equal(b1.payload.kind, "full");
  assert.equal("conceptOverlay" in b1.payload && b1.payload.conceptOverlay !== undefined, false);
  assert.equal(b1.payload.conceptDelta, undefined);
  assert.equal(JSON.stringify(b1.payload).includes("conceptOverlay"), false);
  assert.equal(JSON.stringify(b1.payload).includes("conceptDelta"), false);

  const deltaOff = mkSnap({
    seq: 2,
    currentTime: 1_700_000_180,
    candles: [...fullOff.candles, mkBar(1_700_000_180, 21015)],
    conceptOverlay: null,
  });
  const b2 = buildIncrementalSyncPayload(b1.meta, deltaOff);
  assert.equal(b2.payload.kind, "delta");
  assert.equal(b2.payload.conceptOverlay, undefined);
  assert.equal(b2.payload.conceptDelta, undefined);
  assert.equal(JSON.stringify(b2.payload).includes("conceptOverlay"), false);
});

test("M3: host and remote have identical concept IDs and prices at the same replayTime, and local override stays local", () => {
  const startTs = Math.floor(Date.parse("2026-12-01T08:00:00-05:00") / 1000);
  const mnq: CandleData[] = [];
  const mes: CandleData[] = [];
  let pN = 21200;
  let pE = 6050;
  for (let i = 0; i < 180; i++) {
    const t = startTs + i * 60;
    const wave = Math.sin(i / 6) * 8 + Math.cos(i / 17) * 12;
    const openN = pN;
    const closeN = +(pN + wave * 0.4 + (i % 11 === 0 ? 14 : -1.5)).toFixed(2);
    mnq.push({ time: t, open: openN, high: Math.max(openN, closeN) + 6, low: Math.min(openN, closeN) - 6, close: closeN, volume: 250 });
    pN = closeN;
    const openE = pE;
    const closeE = +(pE + wave * 0.12 + (i % 13 === 0 ? -3 : 0.5)).toFixed(2);
    mes.push({ time: t, open: openE, high: Math.max(openE, closeE) + 1.5, low: Math.min(openE, closeE) - 1.5, close: closeE, volume: 400 });
    pE = closeE;
  }

  const hostUi = mkDefaultUiPrefs({ enabled: true, density: "full" });
  let prevMeta: ReturnType<typeof buildIncrementalSyncPayload>["meta"] | null = null;
  let remoteState: SyncPayloadBase | null = null;
  let lastHostOverlay: SyncConceptOverlayPayload | null = null;

  for (let step = 0; step < 5; step++) {
    const barIdx = 140 + step;
    const replayTime = mnq[barIdx].time;
    const slicedMnq = mnq.slice(0, barIdx + 1);
    const hostOverlay = buildConceptOverlayForSync({
      symbol: "MNQ",
      currentTime: replayTime,
      allCandles: { MNQ: mnq, MES: mes },
      historyCandles: {},
      hourlyHistoryCandles: {},
      dailyHistoryCandles: {},
      availableSymbols: ["MNQ", "MES"],
      openPositions: [],
      closedTrades: [],
      ui: hostUi,
      visibleWindow: { minTime: slicedMnq[0].time, maxTime: replayTime },
    });
    assert.ok(hostOverlay);
    lastHostOverlay = hostOverlay;

    const built: ReturnType<typeof buildIncrementalSyncPayload> = buildIncrementalSyncPayload(
      prevMeta,
      mkSnap({
        seq: step + 1,
        currentTime: replayTime,
        candles: slicedMnq,
        conceptOverlay: hostOverlay,
      }),
    );
    prevMeta = built.meta;
    const applied: ReturnType<typeof applySyncPayload> = applySyncPayload(remoteState, built.payload);
    assert.equal(applied.status, "applied");
    remoteState = applied.state;
  }

  assert.ok(lastHostOverlay && remoteState?.conceptOverlay);
  const hostSig = lastHostOverlay.concepts.map((c) => `${c.id}|${c.high}|${c.low}|${c.status}`);
  const remoteSig = remoteState.conceptOverlay.concepts.map((c) => `${c.id}|${c.high}|${c.low}|${c.status}`);
  assert.deepEqual(remoteSig, hostSig);

  // Local Density & Layers override filters remote display without mutating host overlay or hostUi
  const hostDensityBefore = hostUi.density;
  const hostConceptCountBefore = lastHostOverlay.concepts.length;
  const filteredMinimal = filterConceptsForDisplay(
    remoteState.conceptOverlay.concepts,
    remoteState.conceptOverlay.reactions,
    {
      density: "minimal",
      categories: { liquidity: true, fvg: false, blocks: false, structure: false, smt: true, sessions: true },
      showReactionNotes: false,
    },
  );
  assert.equal(filteredMinimal.reactions.length, 0);
  assert.equal(filteredMinimal.concepts.some((c) => c.category === "fvg" || c.category === "blocks"), false);
  assert.equal(hostUi.density, hostDensityBefore);
  assert.equal(lastHostOverlay.concepts.length, hostConceptCountBefore);
});

test("M3: chartTimeframe filtering runs before SYNC_MAX_CONCEPTS cap so 1m concepts never evict 5m concepts", () => {
  const t0 = 1_700_000_000;
  // Create 80 recent 1m concepts (more than SYNC_MAX_CONCEPTS = 60) plus 4 older 5m concepts
  const concepts: ConceptObject[] = [];
  for (let i = 0; i < 80; i++) {
    concepts.push({
      ...mkConcept(`c_1m_${i}`, t0 + 1000 + i * 60, t0 + 1000 + i * 60),
      timeframe: "1m",
      priority: 10,
    });
  }
  const fiveMinIds = ["c_5m_smt", "c_5m_sibi", "c_5m_eql", "c_15m_smt"];
  concepts.push(
    { ...mkConcept("c_5m_smt", t0 + 300, t0 + 300), timeframe: "5m", category: "smt", type: "smt_divergence", priority: 6 },
    { ...mkConcept("c_5m_sibi", t0 + 300, t0 + 300), timeframe: "5m", category: "fvg", type: "sibi", priority: 5 },
    { ...mkConcept("c_5m_eql", t0 + 300, t0 + 300), timeframe: "5m", category: "liquidity", type: "eql", priority: 4 },
    { ...mkConcept("c_15m_smt", t0 + 300, t0 + 300), timeframe: "15m", category: "smt", type: "smt_divergence", priority: 7 },
  );

  const filtered = filterConceptsForDisplay(concepts, [], {
    density: "normal",
    categories: mkDefaultUiPrefs().categories,
    chartTimeframe: "5m",
    currentTime: t0 + 10_000,
  });

  // Zero 1m concepts should leak into 5m chart display, and all four 5m/15m concepts must survive
  assert.equal(filtered.concepts.some((c) => c.timeframe === "1m"), false);
  for (const id of fiveMinIds) {
    assert.equal(
      filtered.concepts.some((c) => c.id === id),
      true,
      `expected ${id} to survive 5m chartTimeframe filtering without being evicted by 1m concepts`,
    );
  }
});

/* ---------------- M4: Remote Controls, Allowlist & Safe Order Lifecycle ---------------- */

function mkOrderCtx(overrides: Partial<RemoteOrderValidationContext> = {}): RemoteOrderValidationContext {
  const now = 1_760_000_000_000;
  return {
    tokenValid: true,
    tokenRevoked: false,
    expiresAt: now + 60 * 60 * 1000,
    now,
    allowRemoteOrders: true,
    sessionStatus: "paused",
    hostSymbol: "MNQ",
    hostReplayTime: 1_760_000_120,
    hostCandleIndex: 42,
    marketPrice: 21_450.25,
    tickSize: 0.25,
    openPositionQty: 0,
    ...overrides,
  };
}

function mkOrderReq(overrides: Partial<RemoteOrderRequest> = {}): RemoteOrderRequest {
  return {
    action: "buy",
    symbol: "MNQ",
    quantity: 2,
    expectedReplayTime: 1_760_000_120,
    expectedCandleIndex: 42,
    stopLoss: 21_440.25,
    takeProfit: 21_480.25,
    ...overrides,
  };
}

test("M4: control allowlist accepts all Part A/B remote controls and blocks journal/Drive/settings", () => {
  assert.equal(isAllowedBacktestControl({ type: "jump-to-time", time: 1_760_000_120 }), true);
  assert.equal(isAllowedBacktestControl({ type: "jump-concept", direction: "next", filter: "smt" }), true);
  assert.equal(isAllowedBacktestControl({ type: "set-timeframe", timeframe: "5m" }), true);
  assert.equal(isAllowedBacktestControl({ type: "switch-instrument", symbol: "MES" }), true);
  assert.equal(isAllowedBacktestControl({ type: "set-concepts-enabled", enabled: false }), true);
  assert.equal(isAllowedBacktestControl({ type: "set-teaching-mode", mode: "practice" }), true);
  assert.equal(isAllowedBacktestControl({ type: "set-density", density: "full" }), true);
  assert.equal(isAllowedBacktestControl({ type: "set-concept-category", category: "fvg", enabled: false }), true);
  assert.equal(isAllowedBacktestControl({ type: "set-show-reactions", show: false }), true);
  assert.equal(isAllowedBacktestControl({ type: "set-checklist-open", open: true }), true);
  assert.equal(isAllowedBacktestControl({ type: "place-order", order: mkOrderReq() }), true);

  // Invalid parameters & out-of-scope mutations must be rejected
  assert.equal(isAllowedBacktestControl({ type: "set-timeframe", timeframe: "99m" }), false);
  assert.equal(isAllowedBacktestControl({ type: "jump-concept", direction: "sideways" }), false);
  assert.equal(isAllowedBacktestControl({ type: "place-order", order: { ...mkOrderReq(), action: "withdraw" } }), false);
  assert.equal(isAllowedBacktestControl({ type: "place-order", order: { ...mkOrderReq(), stopLoss: -10 } }), false);
  assert.equal(isAllowedBacktestControl({ type: "write-drive-file" }), false);
  assert.equal(isAllowedBacktestControl({ type: "edit-journal-entry" }), false);
});

test("M4: validateRemoteOrderCommand enforces orders_disabled, revoked/expired tokens, stale time/index, wrong instrument, position state, size & SL/TP sanity", () => {
  // Valid buy passes
  assert.deepEqual(validateRemoteOrderCommand(mkOrderReq(), mkOrderCtx()), { ok: true });

  // Orders disabled by host (default OFF)
  const disabled = validateRemoteOrderCommand(mkOrderReq(), mkOrderCtx({ allowRemoteOrders: false }));
  assert.equal(disabled.ok, false);
  if (!disabled.ok) assert.equal(disabled.reasonCode, "orders_disabled");

  // Revoked token (Disconnect during order) & expired token
  const revoked = validateRemoteOrderCommand(mkOrderReq(), mkOrderCtx({ tokenRevoked: true }));
  assert.equal(revoked.ok, false);
  if (!revoked.ok) assert.equal(revoked.reasonCode, "token_revoked");

  const expired = validateRemoteOrderCommand(mkOrderReq(), mkOrderCtx({ expiresAt: 1_760_000_000_000 - 1 }));
  assert.equal(expired.ok, false);
  if (!expired.ok) assert.equal(expired.reasonCode, "token_expired");

  // Stale order (replay time moved or candle index advanced)
  const staleTime = validateRemoteOrderCommand(mkOrderReq(), mkOrderCtx({ hostReplayTime: 1_760_000_180 }));
  assert.equal(staleTime.ok, false);
  if (!staleTime.ok) assert.equal(staleTime.reasonCode, "stale_replay_time");

  const staleIdx = validateRemoteOrderCommand(mkOrderReq(), mkOrderCtx({ hostCandleIndex: 43 }));
  assert.equal(staleIdx.ok, false);
  if (!staleIdx.ok) assert.equal(staleIdx.reasonCode, "stale_candle_index");

  // Wrong instrument
  const wrongSym = validateRemoteOrderCommand(mkOrderReq({ symbol: "MES" }), mkOrderCtx({ hostSymbol: "MNQ" }));
  assert.equal(wrongSym.ok, false);
  if (!wrongSym.ok) assert.equal(wrongSym.reasonCode, "wrong_instrument");

  // Close / partial_close with no open position
  const closeFlat = validateRemoteOrderCommand(mkOrderReq({ action: "close", quantity: 1 }), mkOrderCtx({ openPositionQty: 0 }));
  assert.equal(closeFlat.ok, false);
  if (!closeFlat.ok) assert.equal(closeFlat.reasonCode, "no_open_position");

  const partialOver = validateRemoteOrderCommand(mkOrderReq({ action: "partial_close", quantity: 3 }), mkOrderCtx({ openPositionQty: 2 }));
  assert.equal(partialOver.ok, false);
  if (!partialOver.ok) assert.equal(partialOver.reasonCode, "exceeds_open_quantity");

  // Size limits
  const zeroQty = validateRemoteOrderCommand(mkOrderReq({ quantity: 0 }), mkOrderCtx());
  assert.equal(zeroQty.ok, false);
  if (!zeroQty.ok) assert.equal(zeroQty.reasonCode, "invalid_quantity");

  const hugeQty = validateRemoteOrderCommand(mkOrderReq({ quantity: 51 }), mkOrderCtx());
  assert.equal(hugeQty.ok, false);
  if (!hugeQty.ok) assert.equal(hugeQty.reasonCode, "invalid_quantity");

  // Stop / Target sanity
  const badBuySl = validateRemoteOrderCommand(mkOrderReq({ action: "buy", stopLoss: 21_460 }), mkOrderCtx());
  assert.equal(badBuySl.ok, false);
  if (!badBuySl.ok) assert.equal(badBuySl.reasonCode, "invalid_stop_loss");

  const badBuyTp = validateRemoteOrderCommand(mkOrderReq({ action: "buy", takeProfit: 21_440 }), mkOrderCtx());
  assert.equal(badBuyTp.ok, false);
  if (!badBuyTp.ok) assert.equal(badBuyTp.reasonCode, "invalid_take_profit");

  const badSellSl = validateRemoteOrderCommand(mkOrderReq({ action: "sell", stopLoss: 21_440, takeProfit: 21_420 }), mkOrderCtx());
  assert.equal(badSellSl.ok, false);
  if (!badSellSl.ok) assert.equal(badSellSl.reasonCode, "invalid_stop_loss");

  const insaneSl = validateRemoteOrderCommand(mkOrderReq({ action: "buy", stopLoss: 1_000 }), mkOrderCtx());
  assert.equal(insaneSl.ok, false);
  if (!insaneSl.ok) assert.equal(insaneSl.reasonCode, "invalid_stop_loss");
});

test("M4: end-to-end order lifecycle — dedupe prevents double-fill, partial close & full close keep host/remote positions equal, disconnect aborts in-flight", () => {
  const engine = new OrderEngine(resolveInstrumentSpec("MNQ"));
  const dedupe = new CommandDeduplicator();
  let hostRevoked = false;
  const now = 1_760_000_000_000;
  const replayTime = 1_760_000_120;
  const candleIndex = 10;

  const runHostOrder = (commandId: string, req: RemoteOrderRequest, price: number) => {
    if (hostRevoked) return { status: "rejected" as const, reasonCode: "token_revoked" };
    if (!dedupe.markIfNew(commandId, now)) return { status: "duplicate" as const };
    const openQty = engine.openPositions.reduce((s, p) => s + p.quantity, 0);
    const v = validateRemoteOrderCommand(req, {
      tokenValid: true,
      tokenRevoked: hostRevoked,
      expiresAt: now + 3_600_000,
      now,
      allowRemoteOrders: true,
      sessionStatus: "paused",
      hostSymbol: "MNQ",
      hostReplayTime: replayTime,
      hostCandleIndex: candleIndex,
      marketPrice: price,
      tickSize: 0.25,
      openPositionQty: openQty,
    });
    if (!v.ok) return { status: "rejected" as const, reasonCode: v.reasonCode };
    if (req.action === "buy" || req.action === "sell") {
      engine.executeMarket(req.action, req.quantity, price, replayTime, req.stopLoss ?? undefined, req.takeProfit ?? undefined);
    } else if (req.action === "partial_close") {
      const closeSide = engine.openPositions[0].side === "buy" ? "sell" : "buy";
      engine.executeMarket(closeSide, req.quantity, price, replayTime);
    } else if (req.action === "close") {
      for (const pos of [...engine.openPositions]) engine.closePosition(pos.orderId, price, replayTime);
    }
    return { status: "filled" as const, openQty: engine.openPositions.reduce((s, p) => s + p.quantity, 0) };
  };

  // 1. Buy 3 MNQ, then duplicate retry of same commandId -> must NOT double-fill
  const buyReq = mkOrderReq({ action: "buy", quantity: 3, expectedReplayTime: replayTime, expectedCandleIndex: candleIndex });
  assert.equal(runHostOrder("cmd_buy_001", buyReq, 21_450.25).status, "filled");
  assert.equal(runHostOrder("cmd_buy_001", buyReq, 21_450.25).status, "duplicate");
  assert.equal(engine.openPositions.reduce((s, p) => s + p.quantity, 0), 3);

  // 2. Partial close 1 MNQ -> remaining open qty = 2, 1 closed trade recorded
  const partialReq = mkOrderReq({ action: "partial_close", quantity: 1, expectedReplayTime: replayTime, expectedCandleIndex: candleIndex, stopLoss: null, takeProfit: null });
  assert.equal(runHostOrder("cmd_part_001", partialReq, 21_460.25).status, "filled");
  assert.equal(engine.openPositions.reduce((s, p) => s + p.quantity, 0), 2);
  assert.equal(engine.closedTrades.length, 1);

  // 3. Full close remaining 2 MNQ -> flat (0 open), 2 closed trades
  const closeReq = mkOrderReq({ action: "close", quantity: 2, expectedReplayTime: replayTime, expectedCandleIndex: candleIndex, stopLoss: null, takeProfit: null });
  assert.equal(runHostOrder("cmd_close_001", closeReq, 21_470.25).status, "filled");
  assert.equal(engine.openPositions.length, 0);
  assert.equal(engine.closedTrades.length, 2);

  // 4. Host disconnects during an in-flight order -> rejected immediately, zero fill
  hostRevoked = true;
  const inFlight = runHostOrder("cmd_inflight_001", buyReq, 21_470.25);
  assert.equal(inFlight.status, "rejected");
  assert.equal(engine.openPositions.length, 0);
});

test("M4: findAdjacentConceptTime locates previous and next concepts within session bounds", () => {
  const startTs = Math.floor(Date.parse("2026-12-01T08:00:00-05:00") / 1000);
  const mnq: CandleData[] = [];
  let p = 21200;
  for (let i = 0; i < 180; i++) {
    const t = startTs + i * 60;
    const open = p;
    const close = +(p + Math.sin(i / 5) * 8 + (i % 10 === 0 ? 15 : -1)).toFixed(2);
    mnq.push({ time: t, open, high: Math.max(open, close) + 6, low: Math.min(open, close) - 6, close, volume: 200 });
    p = close;
  }
  const midTime = mnq[90].time;
  const prev = findAdjacentConceptTime({
    symbol: "MNQ",
    currentTime: midTime,
    direction: "prev",
    filter: "all",
    allCandles: { MNQ: mnq },
    historyCandles: {},
    hourlyHistoryCandles: {},
    dailyHistoryCandles: {},
    availableSymbols: ["MNQ"],
  });
  const next = findAdjacentConceptTime({
    symbol: "MNQ",
    currentTime: midTime,
    direction: "next",
    filter: "all",
    allCandles: { MNQ: mnq },
    historyCandles: {},
    hourlyHistoryCandles: {},
    dailyHistoryCandles: {},
    availableSymbols: ["MNQ"],
  });
  assert.ok(prev && prev.time < midTime && prev.time >= mnq[0].time);
  assert.ok(next && next.time > midTime && next.time <= mnq[mnq.length - 1].time);
});

test("M4.1: AutoPauseConfirmTracker pauses on confirm open, resumes exact prior speed on close/disconnect, and preserves stale-candle safety net", () => {
  assert.equal(isAllowedBacktestControl({ type: "order-confirm-state", active: true }), true);
  assert.equal(isAllowedBacktestControl({ type: "order-confirm-state", active: false }), true);
  assert.equal(isAllowedBacktestControl({ type: "order-confirm-state", active: "yes" }), false);

  const tracker = new AutoPauseConfirmTracker();

  // 1. When auto-pause is OFF, opening confirm sheet does NOT pause replay (stale-candle net still guards orders)
  const offRes = tracker.beginConfirm("dev_phone1", { enabled: false, playing: true, speed: 5 });
  assert.deepEqual(offRes, { shouldPause: false, pausedForConfirm: false });
  assert.equal(tracker.isPausedForConfirm(), false);

  // 2. When replay is already paused, opening confirm sheet does NOT mark pausedForConfirm or auto-resume later
  const alreadyPaused = tracker.beginConfirm("dev_phone1", { enabled: true, playing: false, speed: 5 });
  assert.deepEqual(alreadyPaused, { shouldPause: false, pausedForConfirm: false });
  const closeAfterPaused = tracker.endConfirm("dev_phone1");
  assert.deepEqual(closeAfterPaused, { shouldResume: false, resumeSpeed: null, pausedForConfirm: false });

  // 3. When playing at 5x and auto-pause is ON, opening sheet pauses and cancel/confirm resumes at 5x
  const pause5x = tracker.beginConfirm("dev_phone1", { enabled: true, playing: true, speed: 5 });
  assert.deepEqual(pause5x, { shouldPause: true, pausedForConfirm: true });
  assert.equal(tracker.isPausedForConfirm(), true);

  // Another client closing its sheet cannot prematurely resume phone1's active confirm
  const otherClose = tracker.endConfirm("dev_ipad2");
  assert.deepEqual(otherClose, { shouldResume: false, resumeSpeed: null, pausedForConfirm: true });

  const resume5x = tracker.endConfirm("dev_phone1");
  assert.deepEqual(resume5x, { shouldResume: true, resumeSpeed: 5, pausedForConfirm: false });
  assert.equal(tracker.isPausedForConfirm(), false);

  // 4. Playing at 20x, remote disconnects (no clientId passed) -> host unconditionally resumes at 20x
  const pause20x = tracker.beginConfirm("dev_phone1", { enabled: true, playing: true, speed: 20 });
  assert.deepEqual(pause20x, { shouldPause: true, pausedForConfirm: true });
  const resumeOnDisconnect = tracker.endConfirm();
  assert.deepEqual(resumeOnDisconnect, { shouldResume: true, resumeSpeed: 20, pausedForConfirm: false });

  // 5. Stale-candle rejection still works as a second safety net when auto-pause is OFF
  const stale = validateRemoteOrderCommand(
    mkOrderReq({ expectedReplayTime: 1_760_000_120, expectedCandleIndex: 42 }),
    mkOrderCtx({ hostReplayTime: 1_760_000_180, hostCandleIndex: 43 }),
  );
  assert.equal(stale.ok, false);
  if (!stale.ok) assert.equal(stale.reasonCode, "stale_replay_time");
});

test("Timeframe allowlist matches all website TIMEFRAMES and rejects unknown intervals", () => {
  for (const tf of TIMEFRAMES) {
    assert.equal(
      isAllowedBacktestControl({ type: "set-timeframe", timeframe: tf }),
      true,
      `Expected ${tf} to be allowed`,
    );
  }
  assert.equal(isAllowedBacktestControl({ type: "set-timeframe", timeframe: "2D" }), false);
  assert.equal(isAllowedBacktestControl({ type: "set-timeframe", timeframe: "45m" }), false);
  assert.equal(isAllowedBacktestControl({ type: "set-timeframe", timeframe: "" }), false);
});

test("Drawing and Favorites Bar sync controls validate strictly and round-trip across incremental sync", () => {
  const validDrawing = {
    id: "drw_test_1",
    type: "trend-line",
    points: [
      { time: 1_760_000_000, price: 21450.25 },
      { time: 1_760_000_600, price: 21480.5 },
    ],
    color: "#2962FF",
    lineWidth: 2,
    lineStyle: "solid",
  };
  assert.equal(isAllowedBacktestControl({ type: "add-drawing", symbol: "MNQ", drawing: validDrawing }), true);
  assert.equal(
    isAllowedBacktestControl({
      type: "add-drawing",
      symbol: "MNQ",
      drawing: { ...validDrawing, points: [{ time: 100, price: NaN }] },
    }),
    false,
  );
  assert.equal(
    isAllowedBacktestControl({
      type: "add-drawing",
      symbol: "BAD SYMBOL!",
      drawing: validDrawing,
    }),
    false,
  );
  assert.equal(
    isAllowedBacktestControl({
      type: "update-drawing",
      symbol: "MNQ",
      id: "drw_test_1",
      patch: { color: "#F59E0B", lineWidth: 3, lineStyle: "dashed", locked: true },
      record: true,
      beginHistory: true,
    }),
    true,
  );
  assert.equal(
    isAllowedBacktestControl({
      type: "update-drawing",
      symbol: "MNQ",
      id: "drw_test_1",
      patch: { lineWidth: 99 },
    }),
    false,
  );
  assert.equal(isAllowedBacktestControl({ type: "remove-drawing", symbol: "MNQ", drawingId: "drw_test_1" }), true);
  assert.equal(isAllowedBacktestControl({ type: "clear-drawings", symbol: "MNQ" }), true);
  assert.equal(isAllowedBacktestControl({ type: "undo-drawing", symbol: "MNQ" }), true);
  assert.equal(isAllowedBacktestControl({ type: "redo-drawing", symbol: "MNQ" }), true);
  assert.equal(isAllowedBacktestControl({ type: "set-drawings-hidden", hidden: true }), true);
  assert.equal(isAllowedBacktestControl({ type: "set-drawings-locked", locked: true }), true);
  assert.equal(isAllowedBacktestControl({ type: "set-magnet-mode", mode: "strong" }), true);
  assert.equal(isAllowedBacktestControl({ type: "set-magnet-mode", mode: "turbo" }), false);
  assert.equal(isAllowedBacktestControl({ type: "set-stay-in-drawing", stay: true }), true);
  assert.equal(isAllowedBacktestControl({ type: "set-active-emoji", emoji: "🔥" }), true);
  assert.equal(
    isAllowedBacktestControl({ type: "set-tool-style", tool: "trend-line", patch: { color: "#10B981", lineWidth: 2 } }),
    true,
  );
  assert.equal(
    isAllowedBacktestControl({ type: "set-tool-style", tool: "not-a-tool", patch: { color: "#10B981" } }),
    false,
  );
  assert.equal(
    isAllowedBacktestControl({
      type: "set-favorites-prefs",
      tools: ["crosshair", "trend-line", "rectangle"],
      ui: { visible: true, vertical: false, compact: true, autoHide: false, pos: { x: 0.25, y: 0.5 } },
    }),
    true,
  );
  assert.equal(
    isAllowedBacktestControl({
      type: "set-favorites-prefs",
      ui: { pos: { x: 2.5, y: 0.5 } },
    }),
    false,
  );

  // Client sync token format matches server expectation
  const tok = generateSyncToken();
  assert.equal(isValidSyncToken(tok), true);

  // Incremental delta sync carries forward favorites, drawing settings, and appliedCommandIds
  const fullSnap: BacktestSyncSnapshot = {
    ...mkSnap({ seq: 1 }),
    paneId: "pane-1",
    playing: false,
    speed: 1,
    status: "paused",
    tickSize: 0.25,
    pointValue: 20,
    drawings: [],
    drawingsHidden: false,
    indicators: [],
    positions: [],
    trades: [],
    updatedAt: 1_700_000_120_000,
    drawingsLocked: true,
    magnetMode: "strong",
    stayInDrawing: true,
    activeEmoji: "🚀",
    toolStyles: { "trend-line": { color: "#2962FF", lineWidth: 2 } },
    favorites: {
      tools: ["crosshair", "trend-line", "fib-retracement"],
      visible: true,
      vertical: false,
      compact: true,
      autoHide: false,
      pos: null,
    },
    appliedCommandIds: ["cmd_draw_1"],
  };
  const builtFull = buildIncrementalSyncPayload(null, fullSnap, true);
  const resFull = applySyncPayload(null, builtFull.payload);
  assert.equal(resFull.status, "applied");
  assert.equal(resFull.updateMode, "full");
  assert.equal(resFull.state?.magnetMode, "strong");
  assert.equal(resFull.state?.favorites?.compact, true);
  assert.deepEqual(resFull.state?.appliedCommandIds, ["cmd_draw_1"]);

  // Next tick delta carries forward unchanged favorites & drawing mode fields
  const tickSnap: BacktestSyncSnapshot = {
    ...fullSnap,
    seq: 2,
    candles: [...fullSnap.candles, { time: fullSnap.currentTime + 60, open: 101, high: 102, low: 100, close: 101.5, volume: 50 }],
    currentTime: fullSnap.currentTime + 60,
    candleIndex: fullSnap.candles.length,
  };
  const builtDelta = buildIncrementalSyncPayload(builtFull.meta, tickSnap, false);
  const resDelta = applySyncPayload(resFull.state ?? null, builtDelta.payload);
  assert.equal(resDelta.status, "applied");
  assert.equal(resDelta.updateMode, "delta");
  assert.equal(resDelta.state?.favorites?.compact, true);
  assert.equal(resDelta.state?.drawingsLocked, true);
  assert.equal(resDelta.state?.activeEmoji, "🚀");
});

test("QR simplification & chart price-scale anti-clipping invariants hold in components", () => {
  const popoverSrc = fs.readFileSync(path.join(process.cwd(), "src/components/backtesting/qr-sync-popover.tsx"), "utf8");
  assert.equal(popoverSrc.includes("host-allow-remote-orders-toggle"), false);
  assert.equal(popoverSrc.includes("host-auto-pause-confirm-toggle"), false);
  assert.equal(popoverSrc.includes("Allow orders from remote"), false);
  assert.equal(popoverSrc.includes("Auto-pause while confirming"), false);

  const chartSrc = fs.readFileSync(path.join(process.cwd(), "src/components/backtesting/chart.tsx"), "utf8");
  assert.equal(chartSrc.includes("entireTextOnly: true"), true);

  const remoteSrc = fs.readFileSync(path.join(process.cwd(), "src/app/backtesting/remote/page.tsx"), "utf8");
  assert.equal(remoteSrc.includes("entireTextOnly: true"), true);
});

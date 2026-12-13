import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {
  CommandDeduplicator,
  PerDeviceRateLimiter,
  SYNC_SESSION_TTL_MS,
  applySyncPayload,
  buildIncrementalSyncPayload,
  clampCandlesToReplayTime,
  computeReconnectDelayMs,
  formatExpiryCountdown,
  isAllowedBacktestControl,
  isSessionExpired,
  isValidSyncId,
  isValidSyncToken,
  mapHostViewportToRemote,
  pruneActivePeers,
  type SupabaseChannelAuth,
  type SyncPayloadBase,
  type SyncTransportMode,
} from "@/lib/backtesting/sync-protocol";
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
  channelTopicForToken,
  mintSupabaseSyncJwt,
  verifySupabaseSyncJwt,
} from "@/lib/server/supabase-sync-auth";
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
  const fallbackAdapter = new SupabaseRealtimeAdapter(fallbackBus.factory);
  const fallbacks: Array<{ mode: SyncTransportMode; reason: string }> = [];
  const unsubFallback = fallbackAdapter.subscribeHost("tok_fallback_test_123", auth, {
    onControl: () => {},
    onPeerStatus: () => {},
    onFallbackMode: (mode, reason) => fallbacks.push({ mode, reason }),
  });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(fallbacks.length, 1);
  assert.equal(fallbacks[0].mode, "poll");
  unsubFallback();
});

import test from "node:test";
import assert from "node:assert/strict";
import {
  CommandDeduplicator,
  PerDeviceRateLimiter,
  computeReconnectDelayMs,
  formatExpiryCountdown,
  isAllowedBacktestControl,
  isSessionExpired,
  isValidSyncId,
  isValidSyncToken,
  pruneActivePeers,
} from "@/lib/backtesting/sync-protocol";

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
  // 4th command in 1s window is rate-limited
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

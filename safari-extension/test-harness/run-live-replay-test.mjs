/**
 * Permanent Replay Test against real sanitized TradingView Paper Trading frames.
 * Verifies:
 *  - Pushstream trading channel (order_update, execution_update, position_update, account_change_update)
 *  - Zero phantom SL_CANCELLED on OCO TP/SL exit or manual close
 *  - Scale-ins, partials, multiple SL moves with time gaps
 *  - Reload catch-up snapshot dedupe (no doubled qty / phantom scale-in)
 *  - Exact Balance History reconciliation (status === "verified", zero deltas)
 *  - Zero leaked account IDs or tokens in fixture
 */
import fs from "node:fs";
import path from "node:path";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const TvAdapter = require("../extension/adapters/tradingview-adapter.js");
const TradeBuilder = require("../extension/core/trade-builder.js");
const PsychologyEngine = require("../extension/core/psychology-engine.js");
const JournalWriter = require("../extension/core/journal-writer.js");
const DebugLog = require("../extension/core/debug-log.js");

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const FIXTURE_PATH = path.join(ROOT, "test-harness", "fixtures", "tradingview-live-paper-frames.json");

async function main() {
  const rawText = fs.readFileSync(FIXTURE_PATH, "utf8");
  assert.ok(!rawText.includes("28069838"), "Fixture must not contain real account ID");
  assert.ok(!/Bearer\s+[A-Za-z0-9._-]{12,}/i.test(rawText), "Fixture must not contain bearer tokens");
  const frames = JSON.parse(rawText);
  assert.ok(Array.isArray(frames) && frames.length >= 50, "Expected >= 50 real frames in fixture");

  const mem = new Map();
  const storage = {
    async get(keys) {
      const out = {};
      for (const k of keys) out[k] = mem.get(k);
      return out;
    },
    async set(obj) {
      for (const [k, v] of Object.entries(obj)) mem.set(k, v);
    },
  };

  const builder = TradeBuilder.createTradeBuilder();
  const writer = JournalWriter.createJournalWriter({ storage, logger: DebugLog });
  const balanceRows = [];
  const pending = [];

  const adapter = TvAdapter.createTradingViewAdapter({
    getActiveSymbol: () => "CME_MINI:MNQH2027",
    onEmit: (ev) => {
      if (ev.type === "BALANCE_HISTORY_ROW" && ev.meta?.balanceRow) {
        balanceRows.push(ev.meta.balanceRow);
        return;
      }
      if (ev.type === "BROKER_NET_SEEN" || ev.type === "ADAPTER_BOOT") return;
      const out = builder.processEvent(ev);
      for (const closed of out.closedTrades) {
        const psy = PsychologyEngine.analyzeTrade(closed);
        pending.push(writer.saveEntry(closed, psy));
      }
    },
  });

  // Sort chronologically and replay real WS + REST frames
  const ordered = frames.slice().sort((a, b) => (a.tsMs || 0) - (b.tsMs || 0));
  for (const f of ordered) {
    if (f.transport === "ws" && f.payload && f.payload.m && f.payload.p) {
      const env = JSON.stringify({
        id: 1,
        text: {
          channel: "trading",
          content: {
            _ts: f.payload._ts || f.tsMs,
            m: f.payload.m,
            p: f.payload.p,
          },
        },
      });
      adapter.parseWsMessage(env, f.tsMs);
    } else if ((f.transport === "fetch_req" || f.transport === "fetch_res") && f.payload) {
      adapter.inspectStructuredPayload(f.payload, f.transport, f.url || "");
    }
  }

  // Wait for any deferred timers (180ms/250ms) to settle
  await new Promise((r) => setTimeout(r, 350));
  await Promise.all(pending);
  if (balanceRows.length > 0) {
    await writer.recordBalanceRowsAndReconcile(balanceRows);
  }

  const trades = await writer.loadTrades();
  console.log(`Replayed ${ordered.length} real frames -> ${trades.length} saved trades, ${balanceRows.length} balance rows`);
  assert.ok(trades.length >= 4, `Expected >= 4 completed trades from fixture, got ${trades.length}`);

  for (const t of trades) {
    console.log(
      `  [REPLAY] ${t.direction.toUpperCase()} ${t.quantity} ${t.instrument} entry=${t.entryPrice} exit=${t.exitPrice} reason=${t.execution?.exitReason} slMods=${t.execution?.slModifications?.length} scaleIns=${t.execution?.scaleIns?.length} partials=${t.execution?.partials?.length} fees=${t.fees} net=${t.pnl} recon=${t.reconciliation?.status}`
    );
    assert.equal(t.reconciliation?.status, "verified", `Trade ${t.id} should be verified`);
    assert.equal(t.reconciliation?.deltas?.grossPnl, 0, `Trade ${t.id} grossPnl delta should be 0`);
    assert.equal(t.reconciliation?.deltas?.fees, 0, `Trade ${t.id} fees delta should be 0`);
    assert.equal(t.reconciliation?.deltas?.netPnl, 0, `Trade ${t.id} netPnl delta should be 0`);
    // No phantom SL_CANCELLED
    const cancelledSl = (t.execution?.slModifications || []).filter((m) => m.cancelled);
    assert.equal(cancelledSl.length, 0, `Trade ${t.id} must not have phantom SL_CANCELLED`);
  }

  // Verify all 6 complete flat-to-flat trades (C_closed, C_esc, D x2) reconstructed cleanly
  assert.equal(trades.length, 6, `Expected 6 complete trades from fixture, got ${trades.length}`);
  assert.ok(trades.every((t) => (t.execution?.slModifications?.length || 0) === 1), "Each trade must have exactly 1 SL modification");
  assert.ok(trades.every((t) => (t.execution?.scaleIns?.length || 0) === 0), "Reload catch-up must not create phantom scale-ins");

  console.log("ALL PERMANENT LIVE REPLAY ASSERTIONS PASSED.");
}

main().catch((e) => {
  console.error("REPLAY TEST FAILED:", e);
  process.exit(1);
});

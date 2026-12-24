import { strict as assert } from "node:assert";
import {
  computeBacktestFailureBreakdown,
  computeBacktestTightestDays,
} from "../../src/lib/backtesting/firm-analytics.ts";
import type { PersistedSession } from "../../src/lib/backtesting/persistence.ts";
import type { SimTrade } from "../../src/lib/backtesting/engine/order-engine.ts";

function makeTrade(id: string, isoUtc: string, netPnl: number): SimTrade {
  const ts = Math.floor(Date.parse(isoUtc) / 1000);
  return {
    id,
    orderId: `ord-${id}`,
    symbol: "NQ",
    side: netPnl >= 0 ? "buy" : "sell",
    quantity: 1,
    entryPrice: 20000,
    exitPrice: 20000 + netPnl / 20,
    entryTime: ts - 120,
    exitTime: ts,
    stopLoss: null,
    takeProfit: null,
    grossPnl: netPnl,
    commission: 0,
    fees: 0,
    netPnl,
    ticks: netPnl / 5,
    points: netPnl / 20,
    durationSeconds: 120,
    mae: Math.min(0, netPnl),
    mfe: Math.max(0, netPnl),
  };
}

function makeSession(overrides: {
  id: string;
  name?: string;
  status?: PersistedSession["status"];
  trades?: SimTrade[];
  breached?: boolean;
  breachKind?: "max_drawdown" | "daily_loss" | "inactivity";
  breachRule?: string;
  breachReason?: string;
  drawdownRemaining?: number | null;
}): PersistedSession {
  return {
    id: overrides.id,
    config: {
      sessionName: overrides.name ?? overrides.id,
      accountType: "prop",
      startingBalance: 50000,
      currency: "USD",
      instrumentSymbol: "NQ",
      instruments: ["NQ"],
      timeframe: "1m",
      periodStartUtc: "2026-10-01T00:00:00Z",
      periodEndUtc: "2026-12-01T00:00:00Z",
    },
    status: overrides.status ?? "paused",
    clockPosition: 1793000000,
    activeInstrument: "NQ",
    timeframe: "1m",
    playbackSpeed: 1,
    trades: overrides.trades ?? [],
    accountState: {
      startingBalance: 50000,
      balance: 50000,
      equity: 50000,
      openPnl: 0,
      dailyPnl: 0,
      netPnl: 0,
      totalTrades: overrides.trades?.length ?? 0,
      winCount: 0,
      lossCount: 0,
      winRate: 0,
      profitFactor: 0,
      maxDrawdown: 0,
      currentDrawdown: 0,
      largestWin: 0,
      largestLoss: 0,
      peakEquity: 50000,
      stage: "evaluation",
      payouts: [],
      totalWithdrawnGross: 0,
      totalWithdrawnNet: 0,
      totalFirmSplitPaid: 0,
      payoutEligibility: null,
      drawdownThreshold: 48000,
      drawdownRemaining: overrides.drawdownRemaining ?? 2000,
      floorLocked: false,
      dailyLossRemaining: null,
      dailyLossMode: "hard",
      dailyLossPaused: false,
      dailyLossPausedDate: null,
      consistencyPct: null,
      consistencyWarning: null,
      tradingDays: 1,
      targetProgressPct: 0,
      breached: overrides.breached ?? false,
      breachInfo:
        overrides.breachKind || overrides.breachRule || overrides.breachReason
          ? {
              kind: overrides.breachKind ?? "max_drawdown",
              rule: overrides.breachRule ?? "Max drawdown",
              reason: overrides.breachReason ?? "Breached",
              time: 1793000000,
              price: 20000,
              threshold: 48000,
              actual: 47950,
            }
          : null,
      passed: false,
      passInfo: null,
    },
    chartSettings: {} as PersistedSession["chartSettings"],
    drawings: {},
    createdAt: 1000,
    updatedAt: 2000,
  } as PersistedSession;
}

// 1) computeBacktestTightestDays: groups by NY date, sorts worst P&L first, attributes worst session
{
  const s1 = makeSession({
    id: "sess-a",
    name: "Lucid 50K",
    trades: [
      makeTrade("t1", "2026-11-09T15:00:00Z", -50.5),
      makeTrade("t2", "2026-11-04T15:00:00Z", -30),
      makeTrade("t3", "2026-10-13T15:00:00Z", -49),
      makeTrade("t4", "2026-10-27T15:00:00Z", -30),
      makeTrade("t5", "2026-11-15T15:00:00Z", 180),
    ],
  });
  const s2 = makeSession({
    id: "sess-b",
    name: "Topstep 50K",
    trades: [
      // Same day as t2 (-30), adds -20 -> day total -50; sess-a (-30) is still worst contributor
      makeTrade("t6", "2026-11-04T16:30:00Z", -20),
    ],
  });

  const tightest = computeBacktestTightestDays([s1, s2], 4);
  assert.equal(tightest.length, 4);
  assert.equal(tightest[0].date, "2026-11-09");
  assert.equal(tightest[0].pnl, -50.5);
  assert.equal(tightest[0].trades, 1);
  assert.equal(tightest[0].sessionId, "sess-a");

  assert.equal(tightest[1].date, "2026-11-04");
  assert.equal(tightest[1].pnl, -50);
  assert.equal(tightest[1].trades, 2);
  assert.equal(tightest[1].sessionId, "sess-a");

  assert.equal(tightest[2].date, "2026-10-13");
  assert.equal(tightest[2].pnl, -49);

  assert.equal(tightest[3].date, "2026-10-27");
  assert.equal(tightest[3].pnl, -30);

  assert.deepEqual(computeBacktestTightestDays([]), []);
}

// 2) computeBacktestFailureBreakdown: categorizes drawdown, daily loss, and manual/other
{
  const empty = computeBacktestFailureBreakdown([
    makeSession({ id: "active-1", status: "paused" }),
  ]);
  assert.equal(empty.total, 0);
  assert.equal(empty.rows.every((r) => r.count === 0), true);

  const mixed = computeBacktestFailureBreakdown([
    makeSession({
      id: "fail-dd",
      status: "failed",
      breached: true,
      breachKind: "max_drawdown",
      breachRule: "Max drawdown (EOD)",
    }),
    makeSession({
      id: "fail-dll",
      status: "breached",
      breached: true,
      breachKind: "daily_loss",
      breachRule: "Daily loss limit",
    }),
    makeSession({
      id: "fail-other",
      status: "failed",
      breached: true,
      breachKind: "inactivity",
      breachRule: "Inactivity timeout",
      breachReason: "No trades in 30 days",
    }),
    makeSession({
      id: "still-ok",
      status: "passed",
      breached: false,
    }),
  ]);

  assert.equal(mixed.total, 3);
  assert.equal(mixed.rows[0].label, "Trailing / max drawdown");
  assert.equal(mixed.rows[0].count, 1);
  assert.equal(mixed.rows[1].label, "Daily loss limit");
  assert.equal(mixed.rows[1].count, 1);
  assert.equal(mixed.rows[2].label, "Manual / other");
  assert.equal(mixed.rows[2].count, 1);
}

console.log("insights-parity.test.ts passed");

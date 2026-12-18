import { strict as assert } from "node:assert";
import { AccountTracker } from "../../src/lib/backtesting/engine/account-tracker.ts";
import type { SimTrade } from "../../src/lib/backtesting/engine/order-engine.ts";
import { PROP_FIRMS, PROP_PRESETS } from "../../src/lib/prop-presets.ts";
import {
  computeBufferHealth,
  firmMatchesInstrumentScope,
  formatPropRulesSummaryLine,
  parseMaxContractsCount,
  propMarketForInstruments,
  propRulesFromPreset,
} from "../../src/lib/backtesting/prop-challenge.ts";
import { sessionToSummary, type PersistedSession } from "../../src/lib/backtesting/persistence.ts";
import { useBacktest } from "../../src/lib/backtesting/store.ts";
import { buildFirmFilterOptions, filterSessions } from "../../src/components/lab/lab-model.ts";

const makeTrade = (id: string, exitTime: number, grossPnl: number): SimTrade => ({
  id,
  orderId: `ord-${id}`,
  symbol: "NQ",
  side: "buy",
  quantity: 1,
  entryPrice: 20000,
  exitPrice: 20000 + grossPnl / 20,
  entryTime: exitTime - 60,
  exitTime,
  stopLoss: null,
  takeProfit: null,
  grossPnl,
  commission: 0,
  fees: 0,
  netPnl: grossPnl,
  ticks: grossPnl / 5,
  points: grossPnl / 20,
  durationSeconds: 60,
  mae: 0,
  mfe: Math.max(0, grossPnl),
});

// 1) Canonical prop firm presets + market scoping + rules loading
{
  const futuresOnlyFirm = PROP_FIRMS.find(
    (f) => f.markets.includes("futures") && !f.markets.includes("cfd"),
  )!;
  const cfdFirm = PROP_FIRMS.find((f) => f.markets.includes("cfd"))!;
  assert.ok(futuresOnlyFirm, "canonical futures-only firm present");
  assert.ok(cfdFirm, "canonical CFD firm present");

  assert.equal(propMarketForInstruments(["NQ", "ES"]), "futures");
  assert.equal(propMarketForInstruments(["EURUSD"]), "cfd");
  assert.equal(propMarketForInstruments(["BTCUSD"]), "perps");

  assert.equal(firmMatchesInstrumentScope(futuresOnlyFirm, "futures"), true);
  assert.equal(firmMatchesInstrumentScope(futuresOnlyFirm, "cfd"), false);
  assert.equal(firmMatchesInstrumentScope(cfdFirm, "cfd"), true);

  const topstep50k = PROP_PRESETS.find((p) => p.firmId === "topstep" && p.startingBalance === 50000)!;
  assert.ok(topstep50k, "Topstep 50K preset exists");
  const rules = propRulesFromPreset(topstep50k);
  assert.equal(rules.firmId, "topstep");
  assert.equal(rules.firmName, topstep50k.firmName);
  assert.equal(rules.sizeLabel, topstep50k.sizeLabel);
  assert.equal(rules.maxDrawdown, topstep50k.maxLoss);
  assert.equal(rules.profitTarget, topstep50k.profitTarget);
  assert.match(formatPropRulesSummaryLine(rules, topstep50k.startingBalance, topstep50k.sizeLabel), /Target/);

  assert.equal(parseMaxContractsCount("5 contracts (2 minis / 10 micros)"), 5);
  assert.equal(computeBufferHealth(500, 2000).tone, "normal");
  assert.equal(computeBufferHealth(400, 2000).tone, "warn");
  assert.equal(computeBufferHealth(150, 2000).tone, "crit");
}

// 2) AccountTracker: Static vs Intraday Trailing vs EOD Trailing & Lock Floor
{
  // Static DD breach
  const st = new AccountTracker({
    accountType: "prop",
    startingBalance: 50000,
    maxDrawdown: 2000,
    drawdownMode: "static",
    dailyLossLimit: null,
    consistencyRule: null,
  });
  st.setOpenPnl(-1500, 1704114000, "2024-01-01", true);
  assert.equal(st.state.breached, false);
  assert.equal(st.state.drawdownRemaining, 500);
  st.setOpenPnl(-2000, 1704114060, "2024-01-01", true);
  assert.equal(st.state.breached, true);
  assert.equal(st.state.breachInfo?.kind, "max_drawdown");

  // Intraday trailing with lock at starting balance ($50,000)
  const tr = new AccountTracker({
    accountType: "prop",
    startingBalance: 50000,
    maxDrawdown: 2000,
    drawdownMode: "trailing",
    trailingBasis: "live",
    lockLevelDelta: 0,
    dailyLossLimit: null,
    consistencyRule: null,
  });
  tr.setOpenPnl(2500, 1704114000, "2024-01-01", true); // HWM = 52,500 -> floor locks at 50,000
  assert.equal(tr.state.drawdownThreshold, 50000, "trailing threshold locks at starting balance");
  assert.equal(tr.state.floorLocked, true);
  tr.setOpenPnl(-100, 1704114060, "2024-01-01", true);
  assert.equal(tr.state.breached, true);

  // EOD trailing does not lift floor intrabar until the day rolls over
  const eod = new AccountTracker({
    accountType: "prop",
    startingBalance: 50000,
    maxDrawdown: 2000,
    drawdownMode: "trailing",
    trailingBasis: "eod",
    lockLevelDelta: 0,
    dailyLossLimit: null,
    consistencyRule: null,
  });
  eod.syncDate("2024-01-01");
  eod.setOpenPnl(1800, 1704114060, "2024-01-01", true);
  assert.equal(eod.state.drawdownThreshold, 48000, "EOD trailing keeps initial threshold intrabar");
  eod.setOpenPnl(0, 1704114120, "2024-01-01", false);
  eod.recordTrade(makeTrade("t1", 1704114120, 1500), "2024-01-01"); // closes day at 51,500
  assert.equal(eod.state.drawdownThreshold, 48000, "still same NY day");
  eod.syncDate("2024-01-02"); // next NY day -> settles previous EOD (51,500 - 2000 = 49,500)
  assert.equal(eod.state.drawdownThreshold, 49500);
}

// 3) Daily loss limit + rollover + consistency warning + profit target pass
{
  const day1 = 1704114000;
  const day2 = 1704200400;
  const day3 = 1704286800;

  const dailyBreach = new AccountTracker({
    accountType: "prop",
    startingBalance: 50000,
    maxDrawdown: 3000,
    drawdownMode: "trailing",
    dailyLossLimit: 1000,
    consistencyRule: null,
  });
  dailyBreach.syncDate("2024-01-01");
  dailyBreach.recordTrade(makeTrade("d1", day1 + 60, -600), "2024-01-01");
  dailyBreach.setOpenPnl(-450, day1 + 120, "2024-01-01", true);
  assert.equal(dailyBreach.state.breached, true);
  assert.equal(dailyBreach.state.breachInfo?.kind, "daily_loss");

  const passer = new AccountTracker({
    accountType: "prop",
    startingBalance: 50000,
    maxDrawdown: 2000,
    drawdownMode: "static",
    dailyLossLimit: null,
    profitTarget: 3000,
    minTradingDays: 2,
    consistencyRule: { enabled: true, maxDailyProfitPct: 50 },
  });
  passer.recordTrade(makeTrade("p1", day1, 2000), "2024-01-01");
  assert.equal(passer.state.passed, false, "min 2 trading days not met yet");
  passer.recordTrade(makeTrade("p2", day2, 1000), "2024-01-02");
  assert.equal(passer.state.passed, true, "target and min trading days satisfied");
  assert.ok(passer.state.consistencyWarning, "consistency warning shown when best day > 50%");
  assert.equal(passer.state.tradingDays, 2);

  passer.enableFundedContinuation();
  passer.recordTrade(makeTrade("p3", day3, 250), "2024-01-03");
  assert.equal(passer.state.balance, 53250);
  assert.equal(passer.state.passed, false, "funded continuation continues without re-triggering challenge pass");
}

// 4) Store integration: max contracts block, auto-liquidation & freeze on breach, retry, pass -> funded
{
  const S = () => useBacktest.getState();
  const topstep50k = PROP_PRESETS.find((p) => p.firmId === "topstep" && p.startingBalance === 50000)!;
  const rules = propRulesFromPreset(topstep50k);
  rules.dailyLossLimit = 500;
  rules.maxContracts = 2;
  rules.profitTarget = 1000;
  rules.minTradingDays = 1;

  const t0 = 1704114000; // 2024-01-01 08:00 EST
  const bars = [
    { time: t0, open: 20000, high: 20010, low: 19995, close: 20000, volume: 10 },
    { time: t0 + 60, open: 20000, high: 20002, low: 19970, close: 19972, volume: 10 },
    { time: t0 + 120, open: 19972, high: 20060, low: 19970, close: 20055, volume: 10 },
  ];

  S().initSession({
    instrumentSymbol: "NQ",
    sessionName: "Topstep 50K Test",
    instruments: ["NQ"],
    sessionId: "custom",
    accountType: "prop",
    startingBalance: 50000,
    propRules: rules,
    currency: "USD",
    periodStartUtc: "2024-01-01T09:00:00Z",
    periodEndUtc: "2024-01-05T16:00:00Z",
    timeframe: "1m",
  });
  S().setCandleData("NQ", bars);
  useBacktest.setState({ currentTime: t0, status: "paused" });
  S().updateVisibleCandles();

  // Max contracts rejection (trying 3 when maxContracts = 2)
  S().placeOrder("buy", 3);
  assert.equal(S().openPositions.length, 0, "order exceeding maxContracts must be blocked");
  assert.ok(S().orderViolation?.message.includes("Max contracts"), "violation notice recorded");

  // Open 1 contract cleanly, place a pending limit order too
  S().placeOrder("buy", 1);
  S().placeOrder("buy", 1, { type: "limit", price: 19900 });
  assert.equal(S().openPositions.length, 1);
  assert.equal(S().pendingOrders.length, 1);

  // Advance to bar that triggers daily loss breach -> auto-liquidate + cancel pending + freeze
  S().advanceClock();
  assert.equal(S().status, "failed", "status transitions to failed");
  assert.equal(S().playing, false, "replay freezes");
  assert.equal(S().showResults, true, "result sheet opens automatically");
  assert.equal(S().openPositions.length, 0, "all open positions liquidated on breach");
  assert.equal(S().pendingOrders.length, 0, "pending orders cancelled on breach");
  assert.equal(S().accountState?.breachInfo?.kind, "daily_loss");

  // Cannot advance or place orders while failed
  const frozenTime = S().currentTime;
  S().advanceClock();
  S().placeOrder("buy", 1);
  assert.equal(S().currentTime, frozenTime, "advanceClock frozen after failure");
  assert.equal(S().openPositions.length, 0, "orders blocked after failure");

  // Retry from start resets challenge state cleanly
  S().restartSession();
  assert.equal(S().status, "paused");
  assert.equal(S().currentTime, t0);
  assert.equal(S().closedTrades.length, 0);
  assert.equal(S().accountState?.breached, false);
  assert.equal(S().accountState?.balance, 50000);

  // Win trade passing target: buy 1 at t0 + 60 close (19972) -> bar 20055 (+$1660 >= $1000)
  S().advanceClock();
  S().placeOrder("buy", 1);
  S().advanceClock();
  assert.equal(S().status, "passed", "target reached marks challenge passed");
  assert.equal(S().showResults, true);
  assert.equal(S().playing, false);

  // Continue as funded simulation
  S().continueFundedSimulation();
  assert.equal(S().fundedContinuation, true);
  assert.equal(S().showResults, false);
  S().placeOrder("sell", 1);
  assert.equal(S().openPositions.length, 0, "funded continuation allows trading again");
}

// 5) Persistence summary metadata + History/Journal/Analytics firm & result filtering
{
  const dummySession = {
    id: "sess-1",
    config: {
      sessionName: "Topstep NQ",
      accountType: "prop",
      startingBalance: 50000,
      propRules: {
        firmId: "topstep",
        firmName: "Topstep",
        planName: "Trading Combine",
        sizeLabel: "$50K",
        maxDrawdown: 2000,
        drawdownMode: "trailing",
        trailingBasis: "eod",
      },
      instrumentSymbol: "NQ",
      instruments: ["NQ"],
      periodStartUtc: "2024-01-01T00:00:00Z",
      periodEndUtc: "2024-01-10T00:00:00Z",
      timeframe: "5m",
      currency: "USD",
      commissionPerContract: 0,
      sessionId: "custom",
    },
    status: "failed",
    accountState: {
      startingBalance: 50000,
      balance: 47900,
      equity: 47900,
      openPnl: 0,
      dailyPnl: -2100,
      netPnl: -2100,
      totalTrades: 1,
      winCount: 0,
      lossCount: 1,
      winRate: 0,
      profitFactor: 0,
      maxDrawdown: 2100,
      currentDrawdown: 2100,
      largestWin: 0,
      largestLoss: -2100,
      peakEquity: 50000,
      drawdownThreshold: 48000,
      drawdownRemaining: 0,
      floorLocked: false,
      dailyLossRemaining: 0,
      consistencyPct: null,
      consistencyWarning: null,
      tradingDays: 1,
      targetProgressPct: 0,
      breached: true,
      breachInfo: { kind: "max_drawdown", reason: "Max drawdown breached ($0 left)", threshold: 48000, equity: 47900, time: 1704200400 },
      passed: false,
      passInfo: null,
    },
    currentTime: 1704200400,
    timeframe: "5m",
    activeInstrument: "NQ",
    speed: 1,
    closedTrades: [],
    openPositions: [],
    pendingOrders: [],
    drawings: {},
    indicators: [],
    alerts: [],
    chartType: "candlestick",
    createdAt: 1000,
    lastModified: 2000,
  } as unknown as PersistedSession;

  const summary = sessionToSummary(dummySession);
  assert.equal(summary.firmId, "topstep");
  assert.equal(summary.firmName, "Topstep");
  assert.equal(summary.sizeLabel, "$50K");
  assert.equal(summary.challengeOutcome, "failed");
  assert.equal(summary.failureReason, "Max drawdown breached ($0 left)");

  const realSummary = {
    ...summary,
    id: "sess-real",
    sessionName: "Real ES Replay",
    accountType: "personal" as const,
    firmId: null,
    firmName: null,
    sizeLabel: null,
    status: "completed" as const,
    challengeOutcome: null,
    failureReason: null,
  };
  const passedSummary = {
    ...summary,
    id: "sess-ftmo",
    sessionName: "FTMO EURUSD",
    firmId: "ftmo",
    firmName: "FTMO",
    sizeLabel: "$100K",
    status: "passed" as const,
    challengeOutcome: "passed" as const,
    failureReason: null,
    instruments: ["EURUSD"],
  };

  const firmOpts = buildFirmFilterOptions([summary, realSummary, passedSummary]);
  assert.deepEqual(
    firmOpts.map((o) => o.id),
    ["all", "ftmo", "topstep", "real"],
  );

  assert.equal(filterSessions([summary, realSummary, passedSummary], "", "recent", "failed", "all", "all").length, 1);
  assert.equal(filterSessions([summary, realSummary, passedSummary], "", "recent", "passed", "all", "ftmo").length, 1);
  assert.equal(filterSessions([summary, realSummary, passedSummary], "", "recent", "all", "all", "real").length, 1);
  assert.equal(filterSessions([summary, realSummary, passedSummary], "Max drawdown", "recent", "all", "all", "all")[0]?.id, "sess-1");
}

console.log("prop-challenge.test.ts passed");

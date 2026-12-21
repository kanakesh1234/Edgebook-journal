import { strict as assert } from "node:assert";
import { AccountTracker } from "../../src/lib/backtesting/engine/account-tracker.ts";
import type { SimTrade } from "../../src/lib/backtesting/engine/order-engine.ts";
import { applyPropRuleOverrides, challengePatchFromPreset, presetById, PROP_FIRMS, PROP_PRESETS } from "../../src/lib/prop-presets.ts";
import {
  buildBacktestPlans,
  computeBufferHealth,
  contractMiniEquivalent,
  firmMatchesInstrumentScope,
  formatMaxContractsDisplay,
  formatPropRulesSummaryLine,
  isMicroFuturesSymbol,
  parseMaxContractsCount,
  propMarketForInstruments,
  propRulesFromPreset,
  resolveEffectiveMaxContracts,
} from "../../src/lib/backtesting/prop-challenge.ts";
import {
  adaptBacktestConfigToPreset,
  computeNextRefreshAt,
  getFirmStageConsistency,
  isPropRefreshDue,
  reconcileChallengesWithPresets,
} from "../../src/lib/prop-refresh.ts";
import {
  extractConsistencySignalsFromText,
  extractOfficialPlanLinks,
  htmlToReadableText,
} from "../../src/lib/server/prop-scraper.ts";
import { DEFAULT_DAILY_WINDOW } from "../../src/lib/backtesting/time-window.ts";
import type { Challenge } from "../../src/lib/types.ts";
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

// 3) Daily loss limit + rollover + consistency rule blocking pass until diluted
{
  const day1 = 1704114000;
  const day2 = 1704200400;
  const day3 = 1704286800;
  const day4 = 1704373200;

  const dailyBreach = new AccountTracker({
    accountType: "prop",
    startingBalance: 50000,
    maxDrawdown: 3000,
    drawdownMode: "trailing",
    dailyLossLimit: 1000,
    dailyLossMode: "hard",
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
    consistencyScope: "pass",
    consistencyBasis: "total_profit",
  });
  passer.recordTrade(makeTrade("p1", day1, 2000), "2024-01-01");
  assert.equal(passer.state.passed, false, "min 2 trading days not met yet");
  passer.recordTrade(makeTrade("p2", day2, 1000), "2024-01-02");
  assert.equal(passer.state.passed, false, "consistency violated (66.7% > 50%) must block passing");
  assert.equal(passer.state.consistencyViolated, true);
  assert.equal(passer.state.consistencyMoreProfitNeeded, 1000);
  assert.ok(passer.state.consistencyWarning, "consistency warning shown when best day > 50%");
  assert.equal(passer.state.tradingDays, 2);

  // Dilute best day to <= 50% on day 3 (+1000 -> 2000 / 4000 = 50%)
  passer.recordTrade(makeTrade("p2b", day3, 1000), "2024-01-03");
  assert.equal(passer.state.passed, true, "passes once consistency rule is satisfied");
  assert.equal(passer.state.consistencyViolated, false);
  assert.equal(passer.state.tradingDays, 3);

  passer.enableFundedContinuation();
  passer.recordTrade(makeTrade("p3", day4, 250), "2024-01-04");
  assert.equal(passer.state.balance, 54250);
  assert.equal(passer.state.passed, false, "funded continuation continues without re-triggering challenge pass");
}

// 4) Store integration: max contracts block, auto-liquidation & freeze on breach, retry, pass -> funded
{
  const S = () => useBacktest.getState();
  const topstep50k = PROP_PRESETS.find((p) => p.firmId === "topstep" && p.startingBalance === 50000)!;
  const rules = propRulesFromPreset(topstep50k);
  rules.dailyLossLimit = 500;
  rules.dailyLossMode = "hard";
  rules.maxContracts = 2;
  rules.profitTarget = 1000;
  rules.minTradingDays = 1;
  rules.consistencyRule = undefined;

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
      currency: "USD" as const,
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

// 5) Mini vs Micro max contracts (1 mini = 10 micros)
{
  assert.equal(isMicroFuturesSymbol("MNQ"), true);
  assert.equal(isMicroFuturesSymbol("MES"), true);
  assert.equal(isMicroFuturesSymbol("NQ"), false);
  assert.equal(contractMiniEquivalent("MNQ", 20), 2);
  assert.equal(contractMiniEquivalent("NQ", 2), 2);

  assert.equal(parseMaxContractsCount("2"), 2);
  assert.equal(parseMaxContractsCount("2", "NQ"), 2);
  assert.equal(parseMaxContractsCount("2", "MNQ"), 20);
  assert.equal(parseMaxContractsCount("5/50", "MNQ"), 50);
  assert.equal(parseMaxContractsCount("5/50", "ES"), 5);
  assert.equal(formatMaxContractsDisplay("2", true), "2 minis / 20 micros");

  const topstepStatic25k = presetById("topstep-labs-static-combine-evaluation-25k")!;
  assert.ok(topstepStatic25k, "Topstep Labs Static 25K preset exists");
  const staticRules = propRulesFromPreset(topstepStatic25k);
  assert.equal(resolveEffectiveMaxContracts(staticRules, "NQ"), 2);
  assert.equal(resolveEffectiveMaxContracts(staticRules, "MNQ"), 20);
}

// 6) Soft vs Hard Daily Loss Limit in AccountTracker
{
  // Soft DLL pauses the day and resumes on next session rollover
  const softTracker = new AccountTracker({
    accountType: "prop",
    startingBalance: 50000,
    maxDrawdown: 2000,
    drawdownMode: "static",
    dailyLossLimit: 1000,
    dailyLossMode: "soft",
    consistencyRule: null,
  });
  softTracker.syncDate("2024-01-01");
  softTracker.setOpenPnl(-1000, 1704114000, "2024-01-01", true);
  assert.equal(softTracker.state.dailyLossPaused, true, "soft DLL pauses trading for the day");
  assert.equal(softTracker.state.breached, false, "soft DLL does not fail the account");

  // Next NY session automatically unpauses
  softTracker.setOpenPnl(0, 1704200400, "2024-01-02", false);
  assert.equal(softTracker.state.dailyLossPaused, false, "soft DLL resets on next session");
  assert.equal(softTracker.state.breached, false);

  // Hard DLL breaches/fails the account permanently
  const hardTracker = new AccountTracker({
    accountType: "prop",
    startingBalance: 50000,
    maxDrawdown: 2000,
    drawdownMode: "static",
    dailyLossLimit: 1000,
    dailyLossMode: "hard",
    consistencyRule: null,
  });
  hardTracker.syncDate("2024-01-01");
  hardTracker.setOpenPnl(-1000, 1704114000, "2024-01-01", true);
  assert.equal(hardTracker.state.breached, true, "hard DLL breaches account");
  assert.equal(hardTracker.state.breachInfo?.kind, "daily_loss");
}

// 7) Daily Prop Rules Refresh & Auto-Adapt
{
  const nowMs = Date.UTC(2026, 11, 19, 10, 0, 0);
  const nextAt = computeNextRefreshAt(nowMs);
  assert.equal(nextAt, "2026-12-20T05:00:00.000Z");
  assert.equal(isPropRefreshDue({ lastRefreshedAt: "2026-12-19T05:01:00.000Z", nextRefreshAt: nextAt }, nowMs), false);
  assert.equal(isPropRefreshDue({ lastRefreshedAt: "2026-12-19T05:01:00.000Z", nextRefreshAt: nextAt }, Date.parse(nextAt) + 1), true);

  const basePreset = presetById("topstep-combine-evaluation-50k")!;
  const patch = challengePatchFromPreset(basePreset);
  const existingChallenge: Challenge = {
    id: "ch-1",
    name: "Topstep 50K",
    startingBalance: basePreset.startingBalance,
    maxDrawdown: basePreset.maxLoss,
    drawdownMode: basePreset.drawdownMode,
    dailyLossLimit: basePreset.dailyLossLimit,
    createdAt: 1,
    ...patch,
    // User customized dailyLossLimit only
    overriddenFields: ["dailyLossLimit"],
  };
  existingChallenge.dailyLossLimit = 750;

  try {
    applyPropRuleOverrides({
      "topstep-combine-evaluation-50k": {
        maxLoss: 2500,
        maxContracts: "6",
        dailyLossLimit: 1200,
        verifiedAt: "2026-12-19",
      },
    });
    const { challenges, updatedCount } = reconcileChallengesWithPresets([existingChallenge]);
    assert.equal(updatedCount, 1);
    assert.equal(challenges[0].maxDrawdown, 2500, "non-overridden field auto-adapts");
    assert.equal(challenges[0].maxContracts, "6", "maxContracts auto-adapts");
    assert.equal(challenges[0].dailyLossLimit, 750, "overridden field is preserved");

    const cfg = {
      sessionName: "Test",
      strategyId: null,
      strategyName: null,
      instruments: ["MNQ"],
      instrumentSymbol: "MNQ",
      dailyWindow: DEFAULT_DAILY_WINDOW,
      accountType: "prop" as const,
      startingBalance: 50000,
      currency: "USD" as const,
      periodStartUtc: "2026-01-01T00:00:00Z",
      periodEndUtc: "2026-01-31T23:59:59Z",
      timeframe: "1m" as const,
      propRules: propRulesFromPreset(basePreset),
    };
    // Simulate stale config before refresh
    cfg.propRules.maxDrawdown = 2000;
    const adapted = adaptBacktestConfigToPreset(cfg, presetById("topstep-combine-evaluation-50k")!);
    assert.equal(adapted.changed, true);
    assert.equal(adapted.config.propRules?.maxDrawdown, 2500);
    assert.equal(resolveEffectiveMaxContracts(adapted.config.propRules, "MNQ"), 60);
  } finally {
    applyPropRuleOverrides({}, {});
  }
}

// 8) Consistency rule enforcement variants: profit_target basis, exactIsOver, payout scope, and store replay
{
  const day1 = 1704114000; // 2024-01-01
  const day2 = 1704200400; // 2024-01-02
  const day3 = 1704286800; // 2024-01-03

  // 8a) profit_target basis (e.g. FundedNext Flex 40% of $2,500 target -> max $1,000/day before target scales)
  const ptTracker = new AccountTracker({
    accountType: "prop",
    startingBalance: 50000,
    maxDrawdown: 1500,
    drawdownMode: "static",
    dailyLossLimit: null,
    profitTarget: 2500,
    minTradingDays: 0,
    consistencyRule: { enabled: true, maxDailyProfitPct: 40 },
    consistencyScope: "pass",
    consistencyBasis: "profit_target",
  });
  ptTracker.recordTrade(makeTrade("pt1", day1, 1200), "2024-01-01");
  assert.equal(ptTracker.state.consistencyViolated, true, "1200 > 40% of 2500 target");
  ptTracker.recordTrade(makeTrade("pt2", day2, 1300), "2024-01-02");
  assert.equal(ptTracker.state.netPnl, 2500);
  assert.equal(ptTracker.state.passed, false, "1300 / 2500 = 52% > 40% blocks pass and scales target to $3,250");
  assert.equal(ptTracker.state.consistencyMoreProfitNeeded, 750);
  ptTracker.recordTrade(makeTrade("pt3", day3, 750), "2024-01-03");
  assert.equal(ptTracker.state.passed, true, "1300 / 3250 = 40% satisfies scaled target and passes");

  // 8b) consistencyExactIsOver: exact 50% is still over
  const exactTracker = new AccountTracker({
    accountType: "prop",
    startingBalance: 50000,
    maxDrawdown: 2000,
    drawdownMode: "static",
    dailyLossLimit: null,
    profitTarget: 2000,
    minTradingDays: 1,
    consistencyRule: { enabled: true, maxDailyProfitPct: 50 },
    consistencyScope: "pass",
    consistencyBasis: "total_profit",
    consistencyExactIsOver: true,
  });
  exactTracker.recordTrade(makeTrade("ex1", day1, 1000), "2024-01-01");
  exactTracker.recordTrade(makeTrade("ex2", day2, 1000), "2024-01-02");
  assert.equal(exactTracker.state.passed, false, "exact 50% is blocked when consistencyExactIsOver is true");
  exactTracker.recordTrade(makeTrade("ex3", day3, 1), "2024-01-03");
  assert.equal(exactTracker.state.passed, true, "49.98% < 50% passes");

  // 8c) consistencyScope: 'payout' does not block passing an evaluation
  const payoutScopeTracker = new AccountTracker({
    accountType: "prop",
    startingBalance: 50000,
    maxDrawdown: 2000,
    drawdownMode: "static",
    dailyLossLimit: null,
    profitTarget: 2000,
    minTradingDays: 1,
    consistencyRule: { enabled: true, maxDailyProfitPct: 40 },
    consistencyScope: "payout",
    consistencyBasis: "since_last_payout",
  });
  payoutScopeTracker.recordTrade(makeTrade("ps1", day1, 2000), "2024-01-01");
  assert.equal(payoutScopeTracker.state.passed, true, "payout-scoped consistency does not block eval pass");

  // 8d) Store integration: hitting profit target in 1 day with Topstep 55% consistency blocks pass until Day 2 dilutes it
  const S = () => useBacktest.getState();
  const topstep50k = PROP_PRESETS.find((p) => p.firmId === "topstep" && p.startingBalance === 50000)!;
  const rules = propRulesFromPreset(topstep50k);
  rules.profitTarget = 1000;
  rules.minTradingDays = 1;
  rules.consistencyRule = { enabled: true, maxDailyProfitPct: 55 };

  // Day 1 (2024-01-01 09:00 EST) -> Day 2 (2024-01-02 09:00 EST)
  const d1 = 1704117600;
  const d2 = 1704204000;
  const bars = [
    { time: d1, open: 20000, high: 20005, low: 19995, close: 20000, volume: 10 },
    { time: d1 + 60, open: 20000, high: 20060, low: 19998, close: 20055, volume: 10 }, // +$1100 in 1 day (100% > 55%)
    { time: d2, open: 20055, high: 20060, low: 20050, close: 20055, volume: 10 },
    { time: d2 + 60, open: 20055, high: 20110, low: 20052, close: 20105, volume: 10 }, // +$1000 on Day 2 (best day $1100 / $2100 = 52.4% <= 55%)
  ];

  S().initSession({
    instrumentSymbol: "NQ",
    sessionName: "Consistency Store Test",
    instruments: ["NQ"],
    sessionId: "custom",
    accountType: "prop",
    startingBalance: 50000,
    propRules: rules,
    currency: "USD",
    periodStartUtc: "2024-01-01T00:00:00Z",
    periodEndUtc: "2024-01-05T00:00:00Z",
    timeframe: "1m",
  });
  S().setCandleData("NQ", bars);
  useBacktest.setState({ currentTime: d1, status: "paused" });
  S().updateVisibleCandles();

  S().placeOrder("buy", 1);
  S().advanceClock(); // d1 + 60: unrealized +$1100 >= $1000 target, but 100% on day 1 > 55%
  S().closePositionForSymbol("NQ");
  assert.ok((S().accountState?.netPnl ?? 0) >= 1000, "net P&L exceeds $1000 target after fees");
  assert.notEqual(S().status, "passed", "1-day profit target hit violates 55% consistency so challenge cannot pass");
  assert.equal(S().accountState?.passed, false);
  assert.equal(S().accountState?.consistencyViolated, true);

  S().advanceClock(); // d2
  S().placeOrder("buy", 1);
  S().advanceClock(); // d2 + 60: +$1000 on Day 2 -> total $2100, best day 52.4% <= 55%
  assert.equal(S().status, "passed", "challenge passes once Day 2 dilutes best day <= 55%");
  assert.equal(S().accountState?.passed, true);
  assert.equal(S().showResults, true);
}

// 9) Live official-website scraper helpers, stage consistency detection, and new plan merging
{
  const sampleHtml = `
    <html><head><style>.x{}</style><script>const secret=1;</script></head>
    <body>
      <h1>Trading Combine &amp; Express Funded Rules</h1>
      <table><tr><th>Plan</th><th>Consistency</th></tr>
      <tr><td>Evaluation Combine</td><td>50% consistency rule during evaluation</td></tr>
      <tr><td>Express Funded (XFA)</td><td>40% consistency rule before payout</td></tr></table>
      <a href="/en/articles/new-pro-plan-rules">New Pro Plan Rules</a>
      <a href="https://evil.example.com/rules">External</a>
      <a href="/login">Login</a>
    </body></html>
  `;
  const readable = htmlToReadableText(sampleHtml);
  assert.ok(!readable.includes("const secret"), "strips script tags");
  assert.ok(readable.includes("50% consistency rule during evaluation"), "preserves evaluation consistency text");
  assert.ok(readable.includes("40% consistency rule before payout"), "preserves funded consistency text");

  const seen = new Set<string>(["https://help.topstep.com/en/articles/8284197"]);
  const discovered = extractOfficialPlanLinks(
    sampleHtml,
    "https://help.topstep.com/en/articles/8284197",
    new Set(["help.topstep.com", "topstep.com"]),
    seen,
  );
  assert.deepEqual(discovered, ["https://help.topstep.com/en/articles/new-pro-plan-rules"]);

  const signals = extractConsistencySignalsFromText(
    readable,
    "topstep",
    PROP_PRESETS.filter((p) => p.firmId === "topstep"),
  );
  assert.equal(signals.evaluation.hasConsistency, true);
  assert.equal(signals.evaluation.limitPct, 50);
  assert.equal(signals.funded.hasConsistency, true);
  assert.equal(signals.funded.limitPct, 40);
  assert.equal(signals.funded.basis, "since_last_payout");

  const noRuleSignals = extractConsistencySignalsFromText(
    "Evaluation phase: No consistency rule on 1-Step.\nFunded account: 30% consistency rule for payout (30% or more is over).",
    "demo",
    [],
  );
  assert.equal(noRuleSignals.evaluation.hasConsistency, false);
  assert.equal(noRuleSignals.funded.hasConsistency, true);
  assert.equal(noRuleSignals.funded.limitPct, 30);
  assert.equal(noRuleSignals.funded.exactIsOver, true);

  // Newly discovered plan merges dynamically into PROP_PRESETS and resets cleanly
  const newPreset = {
    ...presetById("topstep-combine-evaluation-50k")!,
    id: "topstep-new-live-plan-evaluation-75k",
    planName: "Live Discovered Plan",
    sizeLabel: "$75K",
    startingBalance: 75000,
    profitTarget: 4500,
    consistencyLimitPct: 45,
  };
  try {
    applyPropRuleOverrides({}, { topstep: "2026-12-21" }, [newPreset], {
      topstep: ["Live verified note"],
    });
    assert.ok(presetById("topstep-new-live-plan-evaluation-75k"), "newly discovered preset is registered in PROP_PRESETS");
    const stageSummary = getFirmStageConsistency("topstep", {
      firmId: "topstep",
      verifiedAt: "2026-12-21",
      reachable: true,
      fetchedUrls: ["https://help.topstep.com/"],
      evaluationConsistency: signals.evaluation,
      fundedConsistency: signals.funded,
    });
    assert.equal(stageSummary.source, "live");
    assert.equal(stageSummary.evaluation.limitPct, 50);
    assert.equal(stageSummary.funded.limitPct, 40);
  } finally {
    applyPropRuleOverrides({}, {}, [], {});
  }
  assert.equal(presetById("topstep-new-live-plan-evaluation-75k"), undefined, "reset removes temporary added preset");
}

// 10) Backtesting plan grouping: exact evaluation sizes, no Stage clutter, no funded mirrors/duplicates
{
  const mffuPlans = buildBacktestPlans("myfundedfutures");
  assert.deepEqual(
    mffuPlans.map((p) => p.label),
    ["Builder", "Rapid", "Pro", "Pro One Day", "Signature"],
  );
  const rapid = mffuPlans.find((p) => p.label === "Rapid")!;
  assert.deepEqual(rapid.presets.map((p) => p.sizeLabel), ["$25K", "$50K", "$100K", "$150K"]);
  const sig = mffuPlans.find((p) => p.label === "Signature")!;
  assert.deepEqual(sig.presets.map((p) => p.sizeLabel), ["$5K", "$10K", "$20K"]);

  const topstepPlans = buildBacktestPlans("topstep");
  assert.deepEqual(topstepPlans.map((p) => p.label), ["Combine", "Labs Static Combine"]);

  const apexPlans = buildBacktestPlans("apex");
  assert.deepEqual(apexPlans.map((p) => p.label), ["Standard"]);
  assert.deepEqual(apexPlans[0]!.presets.map((p) => p.sizeLabel), ["$25K", "$50K", "$100K", "$150K"]);
  assert.equal(apexPlans[0]!.allVariants.length, 8, "Apex EOD and Intraday preserved as drawdown rule variants");

  const tradedayPlans = buildBacktestPlans("tradeday");
  assert.deepEqual(tradedayPlans.map((p) => p.label), ["Quick Pay", "Fast Pass"]);
  assert.equal(tradedayPlans[0]!.allVariants.length, 8, "Quick Pay EOD and Intraday unified under Quick Pay");

  const bulenoxPlans = buildBacktestPlans("bulenox");
  assert.deepEqual(bulenoxPlans.map((p) => p.label), ["Standard"]);

  const alphaZero = buildBacktestPlans("alpha-futures").find((p) => p.label === "Zero")!;
  assert.deepEqual(alphaZero.presets.map((p) => p.sizeLabel), ["$25K", "$50K", "$100K"]);

  const fxifyLightning = buildBacktestPlans("fxify").find((p) => p.label === "Lightning")!;
  assert.deepEqual(fxifyLightning.presets.map((p) => p.sizeLabel), ["$10K", "$25K", "$50K", "$100K"]);

  const ftmoPlans = buildBacktestPlans("ftmo");
  assert.deepEqual(ftmoPlans.map((p) => p.label), ["2-Step", "1-Step", "Growth", "Pro"]);

  const lucidPlans = buildBacktestPlans("lucid-trading");
  assert.deepEqual(
    lucidPlans.map((p) => p.label),
    ["LucidPro", "LucidFlex", "LucidDaily", "LucidDirect"],
    "LucidDaily EOD/Intraday and consistency add-ons do not split Plan pills",
  );
  const lucidDaily = lucidPlans.find((p) => p.label === "LucidDaily")!;
  assert.equal(lucidDaily.allVariants.length, 8, "LucidDaily EOD and Intraday preserved as drawdown rule variants");
  const lucidFlex = lucidPlans.find((p) => p.label === "LucidFlex")!;
  assert.equal(lucidFlex.addonPresets.length, 4, "consistency add-ons preserved as rule variants");

  const tradeifyPerpsPlans = buildBacktestPlans("tradeify-perps");
  assert.deepEqual(tradeifyPerpsPlans.map((p) => p.label), ["Limitless"]);
}

console.log("prop-challenge.test.ts passed");

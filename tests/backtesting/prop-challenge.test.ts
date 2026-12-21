import { strict as assert } from "node:assert";
import { AccountTracker } from "../../src/lib/backtesting/engine/account-tracker.ts";
import type { SimTrade } from "../../src/lib/backtesting/engine/order-engine.ts";
import {
  applyPayoutPolicyOverrides,
  buildFundedAccountRulesFromEval,
  resolveFundedCandidates,
  resolveInactivityDays,
} from "../../src/lib/prop-payout-policies.ts";
import {
  compareSessionAcrossFirms,
  computePortfolioEconomics,
} from "../../src/lib/backtesting/firm-analytics.ts";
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

// 11) Funded promotion & official mandatory payout engine
{
  // A) MyFundedFutures Rapid 50K: EOD in evaluation -> Intraday trailing in funded + $2,100 buffer + $500 min + 90/10 + 24h cadence
  const rapidEval = presetById("myfundedfutures-rapid-evaluation-50k")!;
  const rapidEvalRules = propRulesFromPreset(rapidEval);
  assert.equal(rapidEvalRules.trailingBasis, "eod");

  const rapidFundedResolved = buildFundedAccountRulesFromEval(rapidEvalRules, 50000);
  assert.equal(rapidFundedResolved.fundedPreset?.id, "myfundedfutures-rapid-funded-50k");
  assert.equal(rapidFundedResolved.rules.trailingBasis, "live", "Rapid switches from EOD eval to Intraday funded");
  assert.equal(rapidFundedResolved.payoutPolicy.bufferUsd, 2100);
  assert.equal(rapidFundedResolved.payoutPolicy.keepBufferOnWithdrawal, true);
  assert.equal(rapidFundedResolved.payoutPolicy.minPayoutUsd, 500);
  assert.equal(rapidFundedResolved.payoutPolicy.profitSplitPct, 90);

  const tracker = new AccountTracker({
    startingBalance: 50000,
    accountType: "prop",
    maxDrawdown: rapidEvalRules.maxDrawdown,
    drawdownMode: rapidEvalRules.drawdownMode,
    trailingBasis: rapidEvalRules.trailingBasis,
    lockLevelDelta: rapidEvalRules.lockLevelDelta,
    dailyLossLimit: rapidEvalRules.dailyLossLimit,
    dailyLossMode: rapidEvalRules.dailyLossMode,
    profitTarget: rapidEvalRules.profitTarget,
    minTradingDays: rapidEvalRules.minTradingDays,
    consistencyRule: rapidEvalRules.consistencyRule ?? null,
    consistencyScope: rapidEvalRules.consistencyScope,
    consistencyBasis: rapidEvalRules.consistencyBasis,
    sessionClock: rapidEvalRules.sessionClock,
  });

  // Pass Rapid eval across 2 days ($1,500 + $1,500)
  const day1 = Date.UTC(2025, 0, 6, 15, 0, 0) / 1000;
  const day2 = Date.UTC(2025, 0, 7, 15, 0, 0) / 1000;
  tracker.recordTrade(makeTrade("ev1", day1, 1500), "2025-01-06");
  tracker.recordTrade(makeTrade("ev2", day2, 1500), "2025-01-07");
  assert.equal(tracker.state.passed, true);
  assert.equal(tracker.state.stage, "evaluation");

  // Promote to Funded Stage -> fresh $50,000 funded ledger + Intraday rules
  tracker.promoteToFunded(
    {
      maxDrawdown: rapidFundedResolved.rules.maxDrawdown,
      drawdownMode: rapidFundedResolved.rules.drawdownMode,
      trailingBasis: rapidFundedResolved.rules.trailingBasis,
      lockLevelDelta: rapidFundedResolved.rules.lockLevelDelta,
      payoutLocksFloor: rapidFundedResolved.rules.payoutLocksFloor,
      dailyLossLimit: rapidFundedResolved.rules.dailyLossLimit,
      profitTarget: null,
      consistencyRule: null,
      payoutPolicy: rapidFundedResolved.payoutPolicy,
    },
    day2 + 60,
  );
  assert.equal(tracker.state.stage, "funded");
  assert.equal(tracker.state.balance, 50000);
  assert.equal(tracker.state.netPnl, 0);

  // Day 1 funded trade: +$2,200 (clears $2,100 buffer, only $100 above buffer -> below $500 min payout & 24h wait unmet)
  const f1 = Date.UTC(2025, 0, 8, 15, 0, 0) / 1000;
  tracker.recordTrade(makeTrade("f1", f1, 2200), "2025-01-08");
  let elig = tracker.evaluatePayoutEligibility(f1 + 3600, false)!;
  assert.equal(elig.eligible, false);
  assert.ok(elig.blockingReasons.some((r) => /24|window|Minimum withdrawal/i.test(r)));
  const blockedEarly = tracker.requestPayout(500, f1 + 3600, false);
  assert.equal(blockedEarly.ok, false);

  // Day 2 funded (>24h later): +$500 more ($2,700 profit = $600 above $2,100 buffer), open position blocks payout!
  const f2 = f1 + 86400 + 60;
  tracker.recordTrade(makeTrade("f2", f2, 500), "2025-01-09");
  elig = tracker.evaluatePayoutEligibility(f2 + 60, true)!;
  assert.equal(elig.eligible, false);
  assert.ok(elig.blockingReasons.includes("All open positions closed"));

  // Once flat & >24h elapsed, $600 is withdrawable above $2,100 buffer at 90/10 split
  elig = tracker.evaluatePayoutEligibility(f2 + 60, false)!;
  assert.equal(elig.eligible, true);
  assert.equal(elig.withdrawableGrossMax, 600);
  assert.equal(elig.profitSplitPct, 90);

  // Requesting more than $600 or less than $500 fails
  assert.equal(tracker.requestPayout(499, f2 + 60, false).ok, false);
  assert.equal(tracker.requestPayout(601, f2 + 60, false).ok, false);

  const po = tracker.requestPayout(600, f2 + 60, false);
  assert.equal(po.ok, true);
  if (po.ok) {
    assert.equal(po.payout.grossAmount, 600);
    assert.equal(po.payout.netPayout, 540);
    assert.equal(po.payout.firmShare, 60);
    assert.equal(tracker.state.balance, 52100);
    assert.equal(tracker.state.totalWithdrawnNet, 540);
    assert.equal(tracker.state.floorLocked, true);
    assert.equal(tracker.state.drawdownThreshold, 50100);
  }

  // B) Topstep Combine -> XFA Standard & XFA Consistency track selection + 50% cap + $0 floor lock + 40% consistency
  const tsEval = presetById("topstep-combine-evaluation-50k")!;
  const tsCandidates = resolveFundedCandidates(propRulesFromPreset(tsEval), 50000);
  assert.equal(tsCandidates.length, 2, "Topstep offers Standard XFA and XFA Consistency");
  const tsConsResolved = buildFundedAccountRulesFromEval(
    propRulesFromPreset(tsEval),
    50000,
    "topstep-xfa-consistency-funded-50k",
  );
  assert.equal(tsConsResolved.payoutPolicy.payoutConsistencyPct, 40);
  assert.equal(tsConsResolved.payoutPolicy.maxPayoutPctOfProfit, 50);
  assert.equal(tsConsResolved.payoutPolicy.lockLevelDeltaUsd, 0);

  const tsTracker = new AccountTracker({
    startingBalance: 50000,
    accountType: "prop",
    stage: "funded",
    fundedContinuation: true,
    maxDrawdown: tsConsResolved.rules.maxDrawdown,
    drawdownMode: tsConsResolved.rules.drawdownMode,
    trailingBasis: tsConsResolved.rules.trailingBasis,
    lockLevelDelta: tsConsResolved.rules.lockLevelDelta,
    payoutLocksFloor: tsConsResolved.rules.payoutLocksFloor,
    dailyLossLimit: tsConsResolved.rules.dailyLossLimit,
    consistencyRule: tsConsResolved.rules.consistencyRule ?? null,
    consistencyScope: tsConsResolved.rules.consistencyScope,
    consistencyBasis: tsConsResolved.rules.consistencyBasis,
    payoutPolicy: tsConsResolved.payoutPolicy,
  });
  const d1 = Date.UTC(2025, 1, 3, 15, 0, 0) / 1000;
  tsTracker.recordTrade(makeTrade("t1", d1, 2000), "2025-02-03");
  tsTracker.recordTrade(makeTrade("t2", d1 + 86400, 1000), "2025-02-04");
  tsTracker.recordTrade(makeTrade("t3", d1 + 2 * 86400, 1000), "2025-02-05");
  // Best day 2000 / 4000 = 50% > 40% limit -> blocked despite 3 days!
  let tsElig = tsTracker.evaluatePayoutEligibility(d1 + 2 * 86400 + 60, false)!;
  assert.equal(tsElig.eligible, false);
  assert.ok(tsElig.blockingReasons.some((r) => /consistency/i.test(r)));

  // Day 4 adds $1,000 -> total $5,000, best day 2000 / 5000 = 40% <= 40% -> eligible up to 50% = $2,500
  tsTracker.recordTrade(makeTrade("t4", d1 + 3 * 86400, 1000), "2025-02-06");
  tsElig = tsTracker.evaluatePayoutEligibility(d1 + 3 * 86400 + 60, false)!;
  assert.equal(tsElig.eligible, true);
  assert.equal(tsElig.withdrawableGrossMax, 2500);
  const tsPo = tsTracker.requestPayout(2500, d1 + 3 * 86400 + 60, false);
  assert.equal(tsPo.ok, true);
  if (tsPo.ok) {
    assert.equal(tsPo.payout.netPayout, 2250);
    assert.equal(tsTracker.state.drawdownThreshold, 50000, "Topstep locks floor at $0 ($50,000) on 1st payout");
  }

  // Live payout override support
  try {
    applyPayoutPolicyOverrides({ "myfundedfutures:rapid": { minPayoutUsd: 750 } });
    const overridden = buildFundedAccountRulesFromEval(rapidEvalRules, 50000);
    assert.equal(overridden.payoutPolicy.minPayoutUsd, 750);
  } finally {
    applyPayoutPolicyOverrides({});
  }
}

// 12) Store promoteToFunded + requestPayout + sessionToSummary funded metadata
{
  const S = () => useBacktest.getState();
  const baseTime = Date.UTC(2025, 2, 3, 14, 30, 0) / 1000;
  const rapidEval = propRulesFromPreset(presetById("myfundedfutures-rapid-evaluation-50k")!);
  S().initSession({
    sessionName: "Rapid E2E Funded",
    accountType: "prop",
    startingBalance: 50000,
    currency: "USD",
    instrumentSymbol: "NQ",
    instruments: ["NQ"],
    timeframe: "1m",
    periodStartUtc: new Date((baseTime - 3600) * 1000).toISOString(),
    periodEndUtc: new Date((baseTime + 3 * 86400) * 1000).toISOString(),
    propRules: rapidEval,
  });
  S().setCandleData("NQ", [
    { time: baseTime, open: 20000, high: 20010, low: 19995, close: 20000, volume: 10 },
    { time: baseTime + 86400, open: 20000, high: 20090, low: 19995, close: 20080, volume: 10 },
    { time: baseTime + 2 * 86400, open: 20080, high: 20170, low: 20070, close: 20160, volume: 10 },
    { time: baseTime + 3 * 86400, open: 20160, high: 20320, low: 20150, close: 20300, volume: 10 },
    { time: baseTime + 4 * 86400, open: 20300, high: 20320, low: 20290, close: 20300, volume: 10 },
  ]);
  S().setCurrentTime(baseTime);
  S().setStatus("paused");
  S().placeOrder("buy", 1);
  S().advanceClock(); // Day 2 (+$1596 closed)
  S().closePositionForSymbol("NQ");
  S().placeOrder("buy", 1);
  S().advanceClock(); // Day 3 (+$1596 closed -> $3192 total, 50.0% <= 50% consistency, target $3000 passed!)
  S().closePositionForSymbol("NQ");
  assert.equal(S().status, "passed");

  await S().promoteToFunded();
  assert.equal(S().fundedStage?.promoted, true);
  assert.equal(S().accountState?.stage, "funded");
  assert.equal(S().accountState?.balance, 50000);
  assert.equal(S().config?.propRules?.trailingBasis, "live");

  // Trade +$2,800 on Day 4 (+140 pts @ $20) then advance >24h for payout
  S().placeOrder("buy", 1);
  S().advanceClock();
  S().closePositionForSymbol("NQ");
  S().advanceClock(); // Day 5 (>24h after first funded trade)
  const res = await S().requestPayout(600);
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.payout.netPayout, 540);
    assert.equal(S().fundedStage?.payouts.length, 1);
    assert.equal(S().accountState?.totalWithdrawnNet, 540);
  }
}

// 13) Regression suite: hydration preserves closedTrades, legacy recovery, and LucidFlex consistency -> funded -> payout
{
  const prevLS = (globalThis as Record<string, unknown>).localStorage;
  const prevIDB = (globalThis as Record<string, unknown>).indexedDB;
  const idbMap = new Map<string, unknown>();
  const lsMap = new Map<string, string>();

  (globalThis as Record<string, unknown>).localStorage = {
    getItem: (k: string) => lsMap.get(k) ?? null,
    setItem: (k: string, v: string) => {
      lsMap.set(k, v);
    },
    removeItem: (k: string) => {
      lsMap.delete(k);
    },
  };
  (globalThis as Record<string, unknown>).indexedDB = {
    open: () => {
      const req: Record<string, unknown> = {
        result: {
          objectStoreNames: { contains: () => true },
          createObjectStore: () => ({}),
          transaction: () => ({
            objectStore: () => ({
              put: (v: { id: string }) => {
                idbMap.set(v.id, JSON.parse(JSON.stringify(v)));
                const r: Record<string, unknown> = {};
                queueMicrotask(() => (r.onsuccess as (() => void) | undefined)?.());
                return r;
              },
              get: (id: string) => {
                const r: Record<string, unknown> = { result: idbMap.get(id) };
                queueMicrotask(() => (r.onsuccess as (() => void) | undefined)?.());
                return r;
              },
              getAll: () => {
                const r: Record<string, unknown> = { result: [...idbMap.values()] };
                queueMicrotask(() => (r.onsuccess as (() => void) | undefined)?.());
                return r;
              },
              delete: (id: string) => {
                idbMap.delete(id);
                const r: Record<string, unknown> = {};
                queueMicrotask(() => (r.onsuccess as (() => void) | undefined)?.());
                return r;
              },
            }),
          }),
        },
      };
      queueMicrotask(() => (req.onsuccess as (() => void) | undefined)?.());
      return req;
    },
  };

  try {
    const S = () => useBacktest.getState();

    // 13a) loadSession + syncEngineState NEVER wipes closedTrades (OrderEngine.hydrateState restores _closedTrades)
    const tBase = Date.UTC(2025, 3, 7, 14, 30, 0) / 1000;
    const rapidEval = propRulesFromPreset(presetById("myfundedfutures-rapid-evaluation-50k")!);
    S().initSession({
      sessionName: "Hydration Guard Test",
      accountType: "prop",
      startingBalance: 50000,
      currency: "USD",
      instrumentSymbol: "NQ",
      instruments: ["NQ"],
      timeframe: "1m",
      periodStartUtc: new Date((tBase - 3600) * 1000).toISOString(),
      periodEndUtc: new Date((tBase + 86400) * 1000).toISOString(),
      propRules: rapidEval,
    });
    S().setCandleData("NQ", [
      { time: tBase, open: 20000, high: 20010, low: 19995, close: 20000, volume: 10 },
      { time: tBase + 60, open: 20000, high: 20090, low: 19995, close: 20080, volume: 10 },
    ]);
    S().setCurrentTime(tBase);
    S().setStatus("paused");
    S().placeOrder("buy", 1);
    S().advanceClock();
    S().closePositionForSymbol("NQ");
    const savedNetPnl = S().accountState?.netPnl ?? 0;
    assert.ok(savedNetPnl > 1500, "trade profit recorded before save");
    const hydrateId = S().sessionId!;
    await S().saveSession();

    // Simulate opening /backtesting/detail with a clean store and no candles loaded yet
    S().reset();
    await S().loadSession(hydrateId);
    assert.equal(S().sessionId, hydrateId, "loadSession restores active sessionId");
    assert.equal(S().closedTrades.length, 1, "loadSession preserves closedTrades in store");
    assert.equal(S().accountState?.totalTrades, 1);
    assert.equal(S().accountState?.netPnl, savedNetPnl);

    // Calling syncEngineState again without candles must still keep closedTrades & P&L intact
    S().syncEngineState();
    assert.equal(S().closedTrades.length, 1, "syncEngineState must never wipe closedTrades");
    assert.equal(S().accountState?.netPnl, savedNetPnl);

    // 13b) Legacy recovery: session with trades: [] and populated accountState (+$2,806.68, 1 trade)
    const lucidPreset =
      presetById("lucid-trading-lucidflex-evaluation-25k") ??
      PROP_PRESETS.find((p) => p.firmId === "lucid-trading" && /lucidflex/i.test(p.planName) && p.startingBalance === 25000)!;
    assert.ok(lucidPreset, "LucidFlex 25K preset exists");
    const lucidRules = propRulesFromPreset(lucidPreset);
    lucidRules.profitTarget = 1250;
    lucidRules.consistencyRule = { enabled: true, maxDailyProfitPct: 40 };
    lucidRules.consistencyScope = "pass";
    lucidRules.consistencyBasis = "total_profit";
    lucidRules.minTradingDays = 1;

    const legacyTime = Date.UTC(2025, 4, 5, 15, 0, 0) / 1000;
    const legacyId = "legacy-lucidflex-2806";
    const legacyPersisted = {
      id: legacyId,
      version: 2,
      config: {
        sessionName: "LucidFlex 25K Legacy",
        accountType: "prop",
        startingBalance: 25000,
        currency: "USD",
        instrumentSymbol: "NQ",
        instruments: ["NQ"],
        timeframe: "1m",
        periodStartUtc: new Date((legacyTime - 3600) * 1000).toISOString(),
        periodEndUtc: new Date((legacyTime + 5 * 86400) * 1000).toISOString(),
        propRules: lucidRules,
      },
      status: "paused",
      currentTime: legacyTime,
      timeframe: "1m",
      activeInstrument: "NQ",
      speed: 1,
      trades: [], // Wiped by the old bug
      openPositions: [],
      pendingOrders: [],
      accountState: {
        startingBalance: 25000,
        balance: 27806.68,
        equity: 27806.68,
        openPnl: 0,
        dailyPnl: 2806.68,
        netPnl: 2806.68,
        totalTrades: 1,
        winCount: 1,
        lossCount: 0,
        winRate: 100,
        profitFactor: Infinity,
        maxDrawdown: 0,
        currentDrawdown: 0,
        largestWin: 2806.68,
        largestLoss: 0,
        peakEquity: 27806.68,
        drawdownThreshold: 24000,
        drawdownRemaining: 3806.68,
        floorLocked: false,
        dailyLossRemaining: null,
        dailyLossPaused: false,
        consistencyPct: 100,
        consistencyViolated: true,
        consistencyMoreProfitNeeded: 4210.02,
        consistencyWarning: "Best day is 100% (max 40%)",
        tradingDays: 1,
        targetProgressPct: 100,
        breached: false,
        breachInfo: null,
        passed: false,
        passInfo: null,
        stage: "evaluation",
        payouts: [],
        totalWithdrawnGross: 0,
        totalWithdrawnNet: 0,
      },
      drawings: {},
      indicators: [],
      alerts: [],
      chartType: "candlestick",
      createdAt: 1000,
      lastModified: 2000,
    } as unknown as PersistedSession;
    idbMap.set(legacyId, JSON.parse(JSON.stringify(legacyPersisted)));

    S().reset();
    await S().loadSession(legacyId);
    assert.equal(S().sessionId, legacyId);
    assert.equal(S().closedTrades.length, 1, "legacy recovery synthesizes missing trade record");
    assert.equal(S().accountState?.totalTrades, 1, "legacy trade count preserved (not zeroed)");
    assert.ok(Math.abs((S().accountState?.balance ?? 0) - 27806.68) < 0.01, "legacy balance preserved (not reset to $25,000)");
    assert.ok(Math.abs((S().accountState?.netPnl ?? 0) - 2806.68) < 0.01, "legacy net P&L preserved (not reset to $0)");
    assert.equal(S().status, "paused", "still active because 40% consistency blocks pass");
    assert.equal(S().accountState?.consistencyViolated, true);
    assert.ok(
      Math.abs((S().accountState?.consistencyMoreProfitNeeded ?? 0) - 4210.02) < 0.02,
      `expected consistencyMoreProfitNeeded ≈ 4210.02, got ${S().accountState?.consistencyMoreProfitNeeded}`,
    );

    // Wait a microtask for async re-save of healed session
    await new Promise((r) => setTimeout(r, 10));
    const healedRecord = idbMap.get(legacyId) as PersistedSession | undefined;
    assert.equal(healedRecord?.trades.length, 1, "healed session re-saved with recovered trade");

    // 13c) Diluting consistency -> pass -> promoteToFunded -> blocked payout -> clear rules -> requestPayout
    const d1 = legacyTime; // Mon May 5, 2025
    const d2 = d1 + 86400; // Tue May 6
    const d3 = d1 + 2 * 86400; // Wed May 7
    const d4 = d1 + 3 * 86400; // Thu May 8 (Funded Day 1)
    const d5 = d1 + 4 * 86400; // Fri May 9 (Funded Day 2)
    const d6 = d1 + 7 * 86400; // Mon May 12 (Funded Day 3)
    const d7 = d1 + 8 * 86400; // Tue May 13 (Funded Day 4)
    const d8 = d1 + 9 * 86400; // Wed May 14 (Funded Day 5)
    const d9 = d1 + 10 * 86400; // Thu May 15

    // Load bars onto the healed session and dilute +$2,806.68 across Day 2 (+$2,200) and Day 3 (+$2,200)
    // Total profit ≈ $7,200 -> best day $2,806.68 / $7,200 = 38.98% <= 40% -> PASSES!
    S().setCandleData("NQ", [
      { time: d1, open: 20000, high: 20005, low: 19995, close: 20000, volume: 10 },
      { time: d2, open: 20000, high: 20115, low: 19995, close: 20111, volume: 10 }, // +111 pts = +$2,220 gross
      { time: d3, open: 20111, high: 20230, low: 20105, close: 20222, volume: 10 }, // +111 pts = +$2,220 gross
      { time: d4, open: 20222, high: 20250, low: 20215, close: 20245, volume: 10 }, // +23 pts = +$460
      { time: d5, open: 20245, high: 20275, low: 20240, close: 20270, volume: 10 }, // +25 pts = +$500
      { time: d6, open: 20270, high: 20300, low: 20265, close: 20295, volume: 10 }, // +25 pts = +$500
      { time: d7, open: 20295, high: 20325, low: 20290, close: 20320, volume: 10 }, // +25 pts = +$500
      { time: d8, open: 20320, high: 20350, low: 20315, close: 20345, volume: 10 }, // +25 pts = +$500
      { time: d9, open: 20345, high: 20355, low: 20340, close: 20350, volume: 10 },
    ]);
    S().setCurrentTime(d1);
    S().placeOrder("buy", 1);
    S().advanceClock(); // d2 (+$2,216 net) -> total ~$5,022, best day 55.9% > 40%
    S().closePositionForSymbol("NQ");
    assert.notEqual(S().status, "passed", "still blocked at 55.9% > 40% consistency");

    S().placeOrder("buy", 1);
    S().advanceClock(); // d3 (+$2,216 net) -> total ~$7,238, best day 38.8% <= 40%
    S().closePositionForSymbol("NQ");
    assert.equal(S().status, "passed", "diluting consistency to <= 40% passes evaluation");
    assert.equal(S().accountState?.passed, true);

    await S().promoteToFunded();
    assert.equal(S().fundedStage?.promoted, true);
    assert.equal(S().accountState?.stage, "funded");
    assert.equal(S().accountState?.balance, 25000);

    // Attempt payout immediately before clearing funded rules -> blocked
    const blockedPayout = await S().requestPayout(500);
    assert.equal(blockedPayout.ok, false, "payout blocked before clearing funded buffer and winning days");

    // Trade 5 winning days in funded stage (+$460 + $500 + $500 + $500 + $500 ≈ +$2,440 net, clearing buffer & min days)
    for (let i = 0; i < 5; i++) {
      S().placeOrder("buy", 1);
      S().advanceClock();
      S().closePositionForSymbol("NQ");
    }
    S().advanceClock(); // d9
    const eligAfter = S().accountState?.payoutEligibility;
    assert.ok(eligAfter, "funded payout eligibility computed");
    assert.equal(eligAfter.eligible, true, `expected eligible after 5 winning days; blockers: ${eligAfter.blockingReasons.join(", ")}`);
    const reqAmt = Math.min(eligAfter.withdrawableGrossMax, Math.max(eligAfter.minPayoutUsd, 500));
    const payoutRes = await S().requestPayout(reqAmt);
    assert.equal(payoutRes.ok, true, "payout succeeds once all mandatory rules are cleared");
    if (payoutRes.ok) {
      assert.equal(S().fundedStage?.payouts.length, 1);
      assert.ok((S().accountState?.totalWithdrawnNet ?? 0) > 0);
    }
  } finally {
    if (prevLS === undefined) delete (globalThis as Record<string, unknown>).localStorage;
    else (globalThis as Record<string, unknown>).localStorage = prevLS;
    if (prevIDB === undefined) delete (globalThis as Record<string, unknown>).indexedDB;
    else (globalThis as Record<string, unknown>).indexedDB = prevIDB;
  }
}

// 14) Portfolio Purchase/Payout ROI & Counterfactual Firm Rule Edge Comparison
{
  const rapidFundedPreset = presetById("myfundedfutures-rapid-funded-50k")!;
  const rapidFundedRules = propRulesFromPreset(rapidFundedPreset);
  const rapidEvalPrice = presetById("myfundedfutures-rapid-evaluation-50k")!.listPrice!;

  const lucidFlexPreset = presetById("lucid-trading-lucidflex-evaluation-25k")!;
  const lucidFlexRules = propRulesFromPreset(lucidFlexPreset);
  const lucidPrice = lucidFlexPreset.listPrice!;

  const t1 = Date.UTC(2026, 4, 18, 14, 0, 0) / 1000;
  const fundedSession: PersistedSession = {
    id: "econ-funded-1",
    config: {
      instrumentSymbol: "NQ",
      instruments: ["NQ"],
      sessionName: "MFFU Funded Run",
      accountType: "prop",
      startingBalance: 50000,
      currency: "USD",
      periodStartUtc: "2026-05-01T00:00:00Z",
      periodEndUtc: "2026-05-20T00:00:00Z",
      timeframe: "1m",
      propRules: rapidFundedRules,
    },
    status: "paused",
    clockPosition: t1,
    activeInstrument: "NQ",
    trades: [makeTrade("mff1", t1, 2800)],
    accountState: {
      startingBalance: 50000,
      balance: 52200,
      equity: 52200,
      openPnl: 0,
      dailyPnl: 0,
      netPnl: 2200,
      totalTrades: 1,
      winCount: 1,
      lossCount: 0,
      winRate: 1,
      profitFactor: Infinity,
      maxDrawdown: 0,
      currentDrawdown: 0,
      largestWin: 2800,
      largestLoss: 0,
      peakEquity: 52800,
      stage: "funded",
      payouts: [],
      totalWithdrawnGross: 600,
      totalWithdrawnNet: 540,
      totalFirmSplitPaid: 60,
      payoutEligibility: null,
      drawdownThreshold: 50100,
      drawdownRemaining: 2100,
      floorLocked: true,
      dailyLossRemaining: null,
      dailyLossMode: "soft",
      dailyLossPaused: false,
      dailyLossPausedDate: null,
      consistencyPct: null,
      consistencyWarning: null,
      tradingDays: 1,
      targetProgressPct: null,
      breached: false,
      breachInfo: null,
      passed: false,
      passInfo: null,
    },
    fundedStage: {
      promoted: true,
      promotedAt: t1 - 3600,
      promotedTradeIndex: 0,
      fundedPresetId: rapidFundedPreset.id,
      payouts: [
        {
          id: "po1",
          requestedAt: t1 + 86400,
          createdAt: Date.now(),
          grossAmount: 600,
          profitSplitPct: 90,
          netPayout: 540,
          firmShare: 60,
          balanceBefore: 52800,
          balanceAfter: 52200,
          drawdownFloorAfter: 50100,
          floorLockedAfter: true,
          cycleTradingDays: 2,
          cycleProfitBefore: 2800,
        },
      ],
    },
    chartSettings: {} as PersistedSession["chartSettings"],
    drawings: {},
    timeframe: "1m",
    playbackSpeed: 1,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  const singleDayLucidSession: PersistedSession = {
    id: "econ-eval-lucid",
    config: {
      instrumentSymbol: "MNQ",
      instruments: ["MNQ"],
      sessionName: "Single-Day $2.8K Run",
      accountType: "prop",
      startingBalance: 25000,
      currency: "USD",
      periodStartUtc: "2026-05-18T00:00:00Z",
      periodEndUtc: "2026-05-29T00:00:00Z",
      timeframe: "1m",
      propRules: lucidFlexRules,
      resetsCount: 1,
    },
    status: "paused",
    clockPosition: t1,
    activeInstrument: "MNQ",
    trades: [makeTrade("lf1", t1, 2806.68)],
    accountState: {
      ...fundedSession.accountState,
      startingBalance: 25000,
      balance: 27806.68,
      equity: 27806.68,
      netPnl: 2806.68,
      totalTrades: 1,
      stage: "evaluation",
      totalWithdrawnGross: 0,
      totalWithdrawnNet: 0,
      totalFirmSplitPaid: 0,
    },
    chartSettings: {} as PersistedSession["chartSettings"],
    drawings: {},
    timeframe: "1m",
    playbackSpeed: 1,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };

  const econ = computePortfolioEconomics([fundedSession, singleDayLucidSession]);
  assert.equal(econ.totalPropAccounts, 2);
  assert.equal(econ.totalAttemptsWithResets, 3, "1 reset counted in total attempts");
  const expectedSpend = rapidEvalPrice + lucidPrice + (lucidFlexPreset.resetFee ?? lucidPrice);
  assert.equal(econ.totalSpentUsd, expectedSpend);
  assert.equal(econ.totalNetPayoutsUsd, 540);
  assert.equal(econ.fundedCount, 1);

  const cmp = compareSessionAcrossFirms(singleDayLucidSession, { exactSizeOnly: true });
  assert.ok(cmp.rows.length >= 4, "compares multiple futures firms at $25K");
  assert.equal(cmp.currentRow?.outcome, "consistency_blocked", "LucidFlex 40% rule blocks 1-day profit");
  assert.ok(
    cmp.rows.some((r) => (r.outcome === "passed" || r.outcome === "funded_ready") && r.evalConsistencyPct == null),
    "at least one competing firm with no eval consistency passes on the exact same trade",
  );
  assert.ok(
    cmp.bestEdgeRow && cmp.bestEdgeRow.edgeReasons.length > 0,
    "bestEdgeRow highlights concrete rule edge reasons",
  );
}


// 15) Expanded 32-firm catalog: 7 high-Trustpilot firms, plan grouping, payout policies, and Firm Edge comparison
{
  const newFirmIds = [
    "city-traders-imperium",
    "hola-prime",
    "breakout",
    "blusky-trading",
    "rebelsfunding",
    "lark-funding",
    "hyrotrader",
  ] as const;

  assert.equal(PROP_FIRMS.length, 32, "catalog expanded cleanly from 25 to 32 firms");

  // Ensure zero duplicate firm IDs or preset IDs
  const firmIdSet = new Set(PROP_FIRMS.map((f) => f.id));
  assert.equal(firmIdSet.size, PROP_FIRMS.length, "zero duplicate firm IDs");
  const presetIdSet = new Set(PROP_PRESETS.map((p) => p.id));
  assert.equal(presetIdSet.size, PROP_PRESETS.length, "zero duplicate preset IDs");

  for (const firmId of newFirmIds) {
    const firm = PROP_FIRMS.find((f) => f.id === firmId);
    assert.ok(firm, `firm "${firmId}" exists in PROP_FIRMS`);
    const plans = buildBacktestPlans(firmId);
    assert.ok(plans.length >= 1, `buildBacktestPlans("${firmId}") returns at least 1 plan`);
    for (const plan of plans) {
      assert.ok(plan.presets.length >= 1, `${firmId} plan "${plan.label}" has account sizes`);
      const sample = plan.presets[0]!;
      const evalRules = propRulesFromPreset(sample);
      const funded = buildFundedAccountRulesFromEval(evalRules, sample.startingBalance);
      assert.ok(funded.payoutPolicy.profitSplitPct >= 70, `${firmId} payout split >= 70%`);
      assert.ok(funded.payoutPolicy.minPayoutUsd >= 25, `${firmId} min payout >= $25`);
    }
  }

  // Spot-check specific verified payout policies
  const breakoutPreset = PROP_PRESETS.find((p) => p.firmId === "breakout" && p.accountKind === "evaluation")!;
  const breakoutFunded = buildFundedAccountRulesFromEval(propRulesFromPreset(breakoutPreset), breakoutPreset.startingBalance);
  assert.equal(breakoutFunded.payoutPolicy.profitSplitPct, 80);
  assert.equal(breakoutFunded.payoutPolicy.minPayoutUsd, 50);
  assert.equal(breakoutFunded.payoutPolicy.minCalendarDaysBetweenPayouts, 0);

  const bluskyPreset = PROP_PRESETS.find((p) => p.firmId === "blusky-trading" && p.startingBalance === 50000)!;
  const bluskyFunded = buildFundedAccountRulesFromEval(propRulesFromPreset(bluskyPreset), 50000);
  assert.equal(bluskyFunded.payoutPolicy.profitSplitPct, 90);
  assert.equal(bluskyFunded.payoutPolicy.maxPayoutUsd, 2500);
  assert.equal(bluskyFunded.payoutPolicy.payoutLocksFloor, true);

  const hyroPreset = PROP_PRESETS.find((p) => p.firmId === "hyrotrader" && p.startingBalance === 50000)!;
  const hyroFunded = buildFundedAccountRulesFromEval(propRulesFromPreset(hyroPreset), 50000);
  assert.equal(hyroFunded.payoutPolicy.minPayoutUsd, 25);
  assert.equal(hyroFunded.payoutPolicy.maxPayoutUsd, 2500);

  const bfInstant = PROP_PRESETS.find((p) => p.firmId === "brightfunded" && /instant/i.test(p.planName))!;
  assert.ok(bfInstant, "BrightFunded Instant preset present");
  const bfInstantPolicy = buildFundedAccountRulesFromEval(propRulesFromPreset(bfInstant), bfInstant.startingBalance).payoutPolicy;
  assert.equal(bfInstantPolicy.profitSplitPct, 90);
  assert.equal(bfInstantPolicy.payoutConsistencyPct, 15);

  const fpLabs = PROP_PRESETS.find((p) => p.firmId === "fundingpips" && /labs/i.test(p.planName))!;
  assert.ok(fpLabs, "FundingPips 1-Step Labs 001 preset present");
  const fpLabsPolicy = buildFundedAccountRulesFromEval(propRulesFromPreset(fpLabs), fpLabs.startingBalance).payoutPolicy;
  assert.equal(fpLabsPolicy.profitSplitPct, 85);
  assert.equal(fpLabsPolicy.minCalendarDaysBetweenPayouts, 1);

  // Counterfactual Firm Edge comparison across CFD firms includes new CFD additions
  const ctiPreset = PROP_PRESETS.find((p) => p.firmId === "city-traders-imperium" && p.startingBalance === 25000 && p.accountKind === "evaluation")!;
  assert.ok(ctiPreset, "CTI 25K evaluation preset present");
  const tCfd = Date.UTC(2026, 4, 18, 14, 0, 0) / 1000;
  const cfdSession: PersistedSession = {
    id: "cfd-edge-cti",
    config: {
      instrumentSymbol: "EURUSD",
      instruments: ["EURUSD"],
      sessionName: "CTI EURUSD Run",
      accountType: "prop",
      startingBalance: 25000,
      currency: "USD",
      periodStartUtc: "2026-05-01T00:00:00Z",
      periodEndUtc: "2026-05-20T00:00:00Z",
      timeframe: "5m",
      propRules: propRulesFromPreset(ctiPreset),
    },
    status: "paused",
    clockPosition: tCfd,
    activeInstrument: "EURUSD",
    trades: [
      makeTrade("cfd1", tCfd, 1200),
      makeTrade("cfd2", tCfd + 86400, 1200),
      makeTrade("cfd3", tCfd + 2 * 86400, 1200),
    ],
    accountState: {
      startingBalance: 25000,
      balance: 28600,
      equity: 28600,
      openPnl: 0,
      dailyPnl: 1200,
      netPnl: 3600,
      totalTrades: 3,
      winCount: 3,
      lossCount: 0,
      winRate: 1,
      profitFactor: Infinity,
      maxDrawdown: 0,
      currentDrawdown: 0,
      largestWin: 1200,
      largestLoss: 0,
      peakEquity: 28600,
      stage: "evaluation",
      payouts: [],
      totalWithdrawnGross: 0,
      totalWithdrawnNet: 0,
      totalFirmSplitPaid: 0,
      payoutEligibility: null,
      drawdownThreshold: 23500,
      drawdownRemaining: 5100,
      floorLocked: false,
      dailyLossRemaining: null,
      dailyLossMode: "hard",
      dailyLossPaused: false,
      dailyLossPausedDate: null,
      consistencyPct: 33.3,
      consistencyWarning: null,
      tradingDays: 3,
      targetProgressPct: 100,
      breached: false,
      breachInfo: null,
      passed: true,
      passInfo: null,
    },
    chartSettings: {} as PersistedSession["chartSettings"],
    drawings: {},
    timeframe: "5m",
    playbackSpeed: 1,
    createdAt: Date.now(),
    updatedAt: Date.now(),
  };
  const cfdCmp = compareSessionAcrossFirms(cfdSession, { exactSizeOnly: true });
  assert.ok(cfdCmp.rows.some((r) => r.firmId === "city-traders-imperium"), "Firm Edge includes CTI");
  assert.ok(cfdCmp.rows.some((r) => r.firmId === "hola-prime"), "Firm Edge includes Hola Prime");
  assert.ok(cfdCmp.rows.some((r) => r.firmId === "rebelsfunding"), "Firm Edge includes RebelsFunding");
  assert.ok(cfdCmp.rows.some((r) => r.firmId === "lark-funding"), "Firm Edge includes Lark Funding");
}

// 16) Inactivity rule resolution & breach enforcement
{
  assert.equal(resolveInactivityDays("myfundedfutures"), 7);
  assert.equal(resolveInactivityDays("ftmo"), 30);
  assert.equal(resolveInactivityDays("e8-markets"), 60);
  assert.equal(resolveInactivityDays("vest-markets"), null);

  const mffuInact = new AccountTracker({
    startingBalance: 50000,
    accountType: "prop",
    maxDrawdown: 2000,
    drawdownMode: "trailing",
    trailingBasis: "eod",
    dailyLossLimit: null,
    consistencyRule: null,
    inactivityDays: 7,
  });
  const base = Date.UTC(2026, 0, 5, 15, 0, 0) / 1000;
  mffuInact.recordTrade(makeTrade("ia1", base, 200), "2026-01-05");
  mffuInact.setOpenPnl(0, base + 5 * 86400, "2026-01-10", false);
  assert.equal(mffuInact.state.breached, false);
  mffuInact.setOpenPnl(0, base + 8 * 86400, "2026-01-13", false);
  assert.equal(mffuInact.state.breached, true);
  assert.equal(mffuInact.state.breachInfo?.kind, "inactivity");
  assert.match(mffuInact.state.breachInfo?.reason ?? "", /Inactivity breached/i);
}

console.log("prop-challenge.test.ts passed");

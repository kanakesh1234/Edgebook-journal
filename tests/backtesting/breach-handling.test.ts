import { strict as assert } from "node:assert";
import {
  computeSafeMaxPayout,
  evaluateAccountBreach,
  isSessionFailed,
  validatePayoutAmount,
} from "../../src/lib/backtesting/engine/breach.ts";
import { AccountTracker } from "../../src/lib/backtesting/engine/account-tracker.ts";
import type { SimTrade } from "../../src/lib/backtesting/engine/order-engine.ts";
import {
  computePayoutMath,
  computeSessionTradeMetrics,
  evaluateSessionEligibility,
} from "../../src/lib/backtesting/payout-simulator/session-engine.ts";
import type { ResolvedFirmPlanRules } from "../../src/lib/backtesting/payout-simulator/types.ts";
import { presetById } from "../../src/lib/prop-presets.ts";
import { propRulesFromPreset } from "../../src/lib/backtesting/prop-challenge.ts";
import { useBacktest } from "../../src/lib/backtesting/store.ts";
import { sessionToSummary, type PersistedSession } from "../../src/lib/backtesting/persistence.ts";

const makeTrade = (id: string, exitTime: number, netPnl: number, exitPrice = 20000): SimTrade => ({
  id,
  orderId: `ord-${id}`,
  symbol: "NQ",
  side: "buy",
  quantity: 1,
  entryPrice: 20000,
  exitPrice,
  entryTime: exitTime - 60,
  exitTime,
  stopLoss: null,
  takeProfit: null,
  grossPnl: netPnl,
  commission: 0,
  fees: 0,
  netPnl,
  ticks: netPnl / 5,
  points: netPnl / 20,
  durationSeconds: 60,
  mae: 0,
  mfe: Math.max(0, netPnl),
});

// 1) Shared pure breach evaluation + closed-trade breach
{
  const evalHit = evaluateAccountBreach({
    accountType: "prop",
    balance: 490,
    openPnl: 0,
    dailyPnl: -10,
    drawdownThreshold: 490,
    drawdownAnchor: 500,
    maxDrawdown: 10,
    drawdownMode: "static",
    dailyLossLimit: null,
    time: 1779100000,
    price: 29100.25,
  });
  assert.equal(evalHit.breached, true, "equity equal to floor must breach");
  assert.equal(evalHit.breachInfo?.kind, "max_drawdown");
  assert.equal(evalHit.breachInfo?.time, 1779100000);
  assert.equal(evalHit.breachInfo?.price, 29100.25);
  assert.equal(evalHit.breachInfo?.rule, "Max drawdown (static)");
  assert.equal(evalHit.breachInfo?.threshold, 490);

  // Closed trade breaching static floor in AccountTracker
  const tracker = new AccountTracker({
    accountType: "prop",
    startingBalance: 500,
    maxDrawdown: 10,
    drawdownMode: "static",
    dailyLossLimit: null,
    consistencyRule: null,
  });
  tracker.recordTrade(makeTrade("loss-1", 1779100120, -12, 28990.5), "2026-05-18");
  assert.equal(tracker.state.breached, true);
  assert.equal(tracker.state.balance, 488);
  assert.equal(tracker.state.breachInfo?.kind, "max_drawdown");
  assert.equal(tracker.state.breachInfo?.time, 1779100120);
  assert.equal(tracker.state.breachInfo?.price, 28990.5);
  assert.equal(tracker.state.breachInfo?.rule, "Max drawdown (static)");
  assert.equal(isSessionFailed("failed", tracker.state), true);
  assert.equal(isSessionFailed("paused", tracker.state), true);
}

// 2) Live open-loss breach on tick (store.checkLiveTickBreach) + view-only lock
{
  const S = () => useBacktest.getState();
  const t0 = 1779100000;
  const bars = [
    { time: t0, open: 20000, high: 20005, low: 19995, close: 20000, volume: 10 },
    { time: t0 + 60, open: 20000, high: 20002, low: 19990, close: 19999, volume: 10 },
    { time: t0 + 120, open: 19999, high: 20010, low: 19998, close: 20005, volume: 10 },
  ];

  S().initSession({
    instrumentSymbol: "NQ",
    sessionName: "Live Tick Breach Test",
    instruments: ["NQ"],
    accountType: "prop",
    startingBalance: 50000,
    currency: "USD",
    periodStartUtc: "2026-05-18T00:00:00Z",
    periodEndUtc: "2026-05-20T00:00:00Z",
    timeframe: "1m",
    propRules: {
      firmId: "topstep",
      firmName: "Topstep",
      planName: "Combine",
      sizeLabel: "$50K",
      maxDrawdown: 500,
      drawdownMode: "static",
      dailyLossLimit: null,
      profitTarget: 2000,
      maxContracts: null,
    },
  });
  S().setCandleData("NQ", bars);
  useBacktest.setState({ currentTime: t0, status: "paused" });
  S().updateVisibleCandles();

  // Open 1 NQ long at 20,000 and add a resting limit order
  S().placeOrder("buy", 1);
  S().placeOrder("buy", 1, { type: "limit", price: 19900 });
  assert.equal(S().openPositions.length, 1);
  assert.equal(S().pendingOrders.length, 1);

  // Mid-bar tick drops 26 points (-$520 open loss > $500 static floor)
  const triggered = S().checkLiveTickBreach("NQ", 19974, t0 + 30);
  assert.equal(triggered, true, "live tick dropping equity below floor triggers breach");
  assert.equal(S().status, "failed");
  assert.equal(S().playing, false);
  assert.equal(S().openPositions.length, 0, "open positions liquidated on tick breach");
  assert.equal(S().pendingOrders.length, 0, "pending orders cancelled on tick breach");
  assert.equal(S().accountState?.breached, true);
  assert.equal(S().accountState?.breachInfo?.time, t0 + 30);
  assert.equal(S().accountState?.breachInfo?.price, 19974);
  assert.equal(S().accountState?.breachInfo?.rule, "Max drawdown (static)");

  // View-only enforcement: cannot place orders, step, or navigate days when failed
  const frozenTime = S().currentTime;
  S().placeOrder("buy", 1);
  S().advanceClock();
  S().navigateNextDay();
  S().navigatePrevDay();
  assert.equal(S().openPositions.length, 0, "cannot open positions after breach");
  assert.equal(S().currentTime, frozenTime, "cannot advance or navigate after breach");
}

// 3) Payout guards: never exceed profit, never push to/below floor, Vest $500 reproduction
{
  // Safe max payout on $500 Instant account with $490 floor and +$43.63 profit
  assert.equal(
    computeSafeMaxPayout({
      balance: 543.63,
      startingBalance: 500,
      floor: 490,
      breached: false,
    }),
    43.63,
    "full realized profit ($43.63) is safe when floor is $490 (leaves $500 > $490)",
  );

  // If floor were locked at $500, withdrawing full $43.63 would hit $500 floor -> capped to $43.62
  assert.equal(
    computeSafeMaxPayout({
      balance: 543.63,
      startingBalance: 500,
      floor: 500,
      breached: false,
    }),
    43.62,
    "payout capped strictly above floor ($500.01 left)",
  );

  // Cannot exceed realized profit even if floor is below startingBalance
  const overProfit = validatePayoutAmount({
    grossAmount: 50,
    balance: 543.63,
    startingBalance: 500,
    floor: 490,
    breached: false,
  });
  assert.equal(overProfit.ok, false);

  // Cannot push balance to or below floor
  const hitFloor = validatePayoutAmount({
    grossAmount: 43.63,
    balance: 543.63,
    startingBalance: 500,
    floor: 500,
    breached: false,
  });
  assert.equal(hitFloor.ok, false);

  // Reproducing the "vest" Instant $500 sequence:
  // Trade 1 (+$43.63) -> Payout 1 ($43.63) -> balance $500.00
  // Trade 2 (+$281.25) -> Payout 2 ($281.25) -> balance $500.00
  // Payout 3 ($324.88) MUST be blocked (profit is $0, would drop balance to $175.12 < $490 floor!)
  const vestTracker = new AccountTracker({
    accountType: "prop",
    stage: "funded",
    fundedContinuation: true,
    startingBalance: 500,
    maxDrawdown: 10,
    drawdownMode: "static",
    dailyLossLimit: null,
    consistencyRule: null,
    payoutPolicy: {
      profitSplitPct: 95,
      minPayoutUsd: 1,
      bufferUsd: 0,
      keepBufferOnWithdrawal: false,
      minQualifyingDays: 0,
      minDayProfitUsd: 0,
      minCalendarDaysBetweenPayouts: 0,
      payoutConsistencyPct: null,
      maxPayoutPctOfProfit: 100,
      maxPayoutUsd: null,
      payoutLocksFloor: false,
      lockLevelDeltaUsd: 0,
    },
  });

  const t1 = Date.UTC(2026, 4, 18, 14, 0, 0) / 1000;
  vestTracker.recordTrade(makeTrade("v1", t1, 43.63), "2026-05-18");
  const po1 = vestTracker.requestPayout(43.63, t1 + 60, false);
  assert.equal(po1.ok, true);
  assert.equal(vestTracker.state.balance, 500);

  vestTracker.recordTrade(makeTrade("v2", t1 + 3600, 281.25), "2026-05-18");
  const po2 = vestTracker.requestPayout(281.25, t1 + 3660, false);
  assert.equal(po2.ok, true);
  assert.equal(vestTracker.state.balance, 500);

  // Attempt Payout 3 ($324.88): blocked because realized profit is $0 and would breach $490 floor
  const po3 = vestTracker.requestPayout(324.88, t1 + 3720, false);
  assert.equal(po3.ok, false, "3rd payout exceeding remaining profit / floor must be blocked");
  assert.equal(vestTracker.state.balance, 500, "balance stays intact at $500");
  assert.equal(vestTracker.state.breached, false);

  // Also verify session-engine evaluateSessionEligibility & computePayoutMath
  const vestRules = {
    firmId: "vest-markets",
    firmName: "Vest Markets",
    planName: "Instant",
    sizeLabel: "$500",
    traderSplitPct: 95,
    liveFundSplitPct: 0,
    firmSplitPct: 5,
    minPayoutGross: 1,
    maxPayoutGross: null,
    maxPayoutPctOfProfit: 100,
    bufferAboveStart: 0,
    minProfitGoal: 0,
    minQualifyingDays: 0,
    minDayProfitUsd: 0,
    consistencyPct: null,
    consistencyExactIsOver: false,
    maxSimPayouts: null,
    mllAfterPayout: 490,
    requiresFlatStatus: "verified",
    processingStatus: "verified",
    methods: [],
  } as unknown as ResolvedFirmPlanRules;

  const breachedMetrics = computeSessionTradeMetrics({
    trades: [
      makeTrade("v1", t1, 43.63),
      makeTrade("v2", t1 + 3600, 281.25),
      makeTrade("v3", t1 + 7200, 111.25),
    ],
    startingBalance: 500,
    currentBalance: 936.13,
    currentEquity: 936.13,
    currentMllFloor: 490,
    floorLocked: false,
    minDayProfitUsd: 0,
    withdrawnGrossSoFar: 649.76, // Legacy over-withdrawn state -> effective balance $286.37
  });
  assert.equal(breachedMetrics.balance, 286.37);
  const elig = evaluateSessionEligibility({
    rules: vestRules,
    metrics: breachedMetrics,
    payoutCountCompleted: 3,
    breached: true,
  });
  assert.equal(elig.eligible, false, "breached session cannot withdraw");
  assert.equal(elig.withdrawableGrossMax, 0);

  const healthyMetrics = computeSessionTradeMetrics({
    trades: [makeTrade("v1", t1, 43.63)],
    startingBalance: 500,
    currentBalance: 543.63,
    currentEquity: 543.63,
    currentMllFloor: 490,
    floorLocked: false,
    minDayProfitUsd: 0,
    withdrawnGrossSoFar: 0,
  });
  const overMath = computePayoutMath({
    rules: vestRules,
    metrics: healthyMetrics,
    grossAmountInput: 50,
    usualRiskPerTrade: 5,
  });
  assert.equal(overMath.wouldBreach, true, "payout exceeding profit sets wouldBreach=true");
}

// 4) Reload persistence: failed session survives refresh; legacy breached session detected without mutating IDB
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
    const topstep50k = presetById("topstep-combine-evaluation-50k")!;
    const rules = propRulesFromPreset(topstep50k);
    rules.maxDrawdown = 500;
    rules.drawdownMode = "static";
    rules.dailyLossLimit = null;

    const t0 = Date.UTC(2026, 4, 18, 14, 0, 0) / 1000;
    S().initSession({
      sessionName: "Reload Breach Persistence",
      accountType: "prop",
      startingBalance: 50000,
      currency: "USD",
      instrumentSymbol: "NQ",
      instruments: ["NQ"],
      timeframe: "1m",
      periodStartUtc: "2026-05-18T00:00:00Z",
      periodEndUtc: "2026-05-20T00:00:00Z",
      propRules: rules,
    });
    S().setCandleData("NQ", [
      { time: t0, open: 20000, high: 20005, low: 19995, close: 20000, volume: 10 },
      { time: t0 + 60, open: 20000, high: 20001, low: 19960, close: 19970, volume: 10 },
    ]);
    useBacktest.setState({ currentTime: t0, status: "paused" });
    S().updateVisibleCandles();

    S().placeOrder("buy", 1);
    S().checkLiveTickBreach("NQ", 19972.5, t0 + 25);
    assert.equal(S().status, "failed");
    const savedId = S().sessionId!;
    const origBreach = S().accountState?.breachInfo;
    assert.ok(origBreach);
    assert.equal(origBreach.time, t0 + 25);
    assert.equal(origBreach.price, 19972.5);
    assert.equal(origBreach.rule, "Max drawdown (static)");
    await S().saveSession();

    // Simulate full page reload
    S().reset();
    await S().loadSession(savedId);
    assert.equal(S().status, "failed", "failed status survives reload");
    assert.equal(S().accountState?.breached, true);
    assert.equal(S().accountState?.breachInfo?.time, t0 + 25, "breach time survives reload");
    assert.equal(S().accountState?.breachInfo?.price, 19972.5, "breach price survives reload");
    assert.equal(S().accountState?.breachInfo?.rule, "Max drawdown (static)", "breach rule survives reload");

    // Still view-only after reload
    S().placeOrder("buy", 1);
    assert.equal(S().openPositions.length, 0, "trading remains blocked after reload");

    // 4b) Legacy affected "vest" session ($286.37 balance vs $490 floor) detected on load without mutating IDB
    const legacyVestId = "legacy-vest-500";
    const legacyVest = {
      id: legacyVestId,
      version: 2,
      config: {
        sessionName: "vest",
        accountType: "prop",
        startingBalance: 500,
        currency: "USD",
        instrumentSymbol: "NQ",
        instruments: ["NQ"],
        timeframe: "1m",
        periodStartUtc: "2026-05-18T00:00:00Z",
        periodEndUtc: "2026-05-30T00:00:00Z",
        propRules: {
          firmId: "vest-markets",
          firmName: "Vest Markets",
          planName: "Instant",
          sizeLabel: "$500",
          maxDrawdown: 10,
          drawdownMode: "static",
          dailyLossLimit: null,
        },
      },
      status: "completed",
      clockPosition: t0 + 7200,
      activeInstrument: "NQ",
      timeframe: "1m",
      playbackSpeed: 1,
      trades: [
        makeTrade("v1", t0, 43.63),
        makeTrade("v2", t0 + 3600, 281.25),
        makeTrade("v3", t0 + 7200, 111.25),
      ],
      openPositions: [],
      pendingOrders: [],
      fundedStage: {
        promoted: true,
        promotedAt: null,
        promotedTradeIndex: 0,
        payouts: [],
        payoutRequests: [
          { id: "p1", outcome: "paid", grossAmount: 43.63, traderNetUsd: 41.45, firmShareUsd: 2.18, createdAtMs: 1000, stageHistory: [] },
          { id: "p2", outcome: "paid", grossAmount: 281.25, traderNetUsd: 267.19, firmShareUsd: 14.06, createdAtMs: 2000, stageHistory: [] },
          { id: "p3", outcome: "paid", grossAmount: 324.88, traderNetUsd: 308.64, firmShareUsd: 16.24, createdAtMs: 3000, stageHistory: [] },
        ],
      },
      accountState: {
        startingBalance: 500,
        balance: 936.13,
        equity: 936.13,
        openPnl: 0,
        dailyPnl: 0,
        netPnl: 436.13,
        totalTrades: 3,
        winCount: 3,
        lossCount: 0,
        winRate: 1,
        profitFactor: Infinity,
        maxDrawdown: 0,
        currentDrawdown: 0,
        largestWin: 281.25,
        largestLoss: 0,
        peakEquity: 936.13,
        stage: "funded",
        payouts: [],
        totalWithdrawnGross: 0,
        totalWithdrawnNet: 0,
        totalFirmSplitPaid: 0,
        payoutEligibility: null,
        drawdownThreshold: 490,
        drawdownRemaining: 446.13,
        floorLocked: false,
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
      chartSettings: {},
      drawings: {},
      createdAt: 1000,
      updatedAt: 2000,
    } as unknown as PersistedSession;
    idbMap.set(legacyVestId, JSON.parse(JSON.stringify(legacyVest)));

    // sessionToSummary stays accurate without double-subtracting
    const sum = sessionToSummary(legacyVest);
    assert.equal(Math.round(sum.netPnl * 100) / 100, -213.63);
    assert.equal(sum.totalWithdrawnNet, 617.28);

    // Loading legacy session detects breach in memory (status=failed, balance=$286.37)
    // WITHOUT auto-overwriting the stored IDB record (preserves user approval gate)
    S().reset();
    await S().loadSession(legacyVestId);
    assert.equal(S().status, "failed", "legacy breached session is detected on page load");
    assert.equal(S().accountState?.breached, true);
    assert.equal(Math.round((S().accountState?.balance ?? 0) * 100) / 100, 286.37);
    assert.equal(S().accountState?.breachInfo?.kind, "max_drawdown");

    await new Promise((r) => setTimeout(r, 10));
    const untouchedRecord = idbMap.get(legacyVestId) as PersistedSession;
    assert.equal(untouchedRecord.status, "completed", "legacy persisted session is NOT auto-mutated before user approval");
  } finally {
    if (prevLS === undefined) delete (globalThis as Record<string, unknown>).localStorage;
    else (globalThis as Record<string, unknown>).localStorage = prevLS;
    if (prevIDB === undefined) delete (globalThis as Record<string, unknown>).indexedDB;
    else (globalThis as Record<string, unknown>).indexedDB = prevIDB;
  }
}

// Regression: closing a losing position above the floor must NOT double-count open + realized P&L into a false breach
{
  const tracker = new AccountTracker({
    startingBalance: 500,
    accountType: "prop",
    maxDrawdown: 10,
    drawdownMode: "static",
    dailyLossLimit: null,
    consistencyRule: null,
    stage: "funded",
    fundedContinuation: true,
  });
  // Position currently down -$5.12 (equity $494.88, above $490 floor)
  tracker.setOpenPnl(-5.12, 1_700_000_060, "2026-12-21", true, 28224.0);
  assert.equal(tracker.state.breached, false);
  // Closing the position realizes -$5.12 and leaves $0 open P&L — must stay active ($494.88 > $490)
  tracker.recordTrade(
    {
      id: "close-no-double-count-1",
      orderId: "ord-1",
      symbol: "NQ",
      side: "sell",
      quantity: 0.5,
      entryPrice: 28213.75,
      entryTime: 1_700_000_000,
      exitPrice: 28224.0,
      exitTime: 1_700_000_060,
      stopLoss: null,
      takeProfit: null,
      grossPnl: -5.12,
      commission: 0,
      fees: 0,
      netPnl: -5.12,
      ticks: -41,
      points: -10.25,
      durationSeconds: 60,
      mae: -5.12,
      mfe: 0,
    },
    "2026-12-21",
    0,
  );
  assert.equal(tracker.state.balance, 494.88);
  assert.equal(tracker.state.equity, 494.88);
  assert.equal(tracker.state.openPnl, 0);
  assert.equal(tracker.state.breached, false, "Closing -$5.12 loss above $490 floor must not falsely breach");

  // Second -$5.12 closed trade brings balance to $489.76 <= $490 -> NOW it must breach
  tracker.setOpenPnl(-4.0, 1_700_000_120, "2026-12-21", true, 28232.0);
  assert.equal(tracker.state.breached, false);
  tracker.recordTrade(
    {
      id: "close-no-double-count-2",
      orderId: "ord-2",
      symbol: "NQ",
      side: "sell",
      quantity: 0.5,
      entryPrice: 28224.0,
      entryTime: 1_700_000_060,
      exitPrice: 28234.25,
      exitTime: 1_700_000_120,
      stopLoss: null,
      takeProfit: null,
      grossPnl: -5.12,
      commission: 0,
      fees: 0,
      netPnl: -5.12,
      ticks: -41,
      points: -10.25,
      durationSeconds: 60,
      mae: -5.12,
      mfe: 0,
    },
    "2026-12-21",
    0,
  );
  assert.equal(tracker.state.balance, 489.76);
  assert.equal(tracker.state.breached, true, "Second closed loss pushing balance below $490 must breach");
}

console.log("breach-handling.test.ts passed");

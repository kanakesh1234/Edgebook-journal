import assert from "node:assert/strict";
import {
  buildMathEdgeReport,
  classifySlChange,
  computeCoreStats,
  computeMathEdgeScore,
  computeWinRateAnalysis,
  evaluateTradeDecisions,
  replayPricePath,
  type MathEdgeTrade,
} from "../src/lib/math-edge";

let passed = 0;
function test(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`PASS  ${name}`);
}

function approx(actual: number | null, expected: number, tol = 1e-4, label = "") {
  assert.notEqual(actual, null, `Expected ${expected} for ${label}, got null`);
  assert.ok(
    Math.abs(actual! - expected) <= tol,
    `${label}: expected ${expected} ± ${tol}, got ${actual}`
  );
}

const T0 = Date.parse("2026-06-15T13:35:00.000Z");

// =========================================================================
// 1. THREE HAND-CHECKED DECISION EDGE TRADES
// =========================================================================

test("Hand-checked Trade 1 (Long): Move to BE saves a full -1.00R loss -> Value = +1.00R", () => {
  const trade: MathEdgeTrade = {
    id: "hc-1",
    source: "live",
    date: "2026-06-15",
    entryTimeMs: T0,
    exitTimeMs: T0 + 180_000,
    entryHourNy: 9,
    instrument: "MNQ",
    direction: "long",
    setup: "ORB",
    entryPrice: 100,
    exitPrice: 100,
    initialSl: 90,
    initialTp: 130,
    initialSlAddedAtMs: null,
    quantity: 10,
    pointValue: 1,
    tickSize: 0.25,
    fees: 0,
    netPnl: 0,
    initialRiskMoney: 100,
    initialRiskPoints: 10,
    r: 0,
    mfePoints: 12,
    maePoints: 2,
    mfeR: 1.2,
    maeR: 0.2,
    pricePath: [
      { t: T0, p: 100 },
      { t: T0 + 20_000, p: 98 },
      { t: T0 + 60_000, p: 112 },
      { t: T0 + 120_000, p: 100 }, // hits BE stop
      { t: T0 + 160_000, p: 88 },  // would have hit initial SL 90
    ],
    actions: [
      {
        id: "hc-1-sl-1",
        kind: "sl",
        tsMs: T0 + 60_000,
        oldPrice: 90,
        newPrice: 100,
        marketPrice: 112,
        sizeLeft: 10,
      },
    ],
    hasExtensionTelemetry: true,
  };

  const tl = evaluateTradeDecisions(trade);
  assert.equal(tl.actions.length, 1);
  const act = tl.actions[0];
  assert.equal(act.type, "sl_breakeven");
  assert.equal(act.status, "resolved");
  approx(act.currentR, 1.2, 1e-4, "currentR");
  approx(act.bestRSoFar, 1.2, 1e-4, "bestRSoFar");
  approx(act.worstRSoFar, -0.2, 1e-4, "worstRSoFar");
  approx(act.distanceMovedPoints, 10, 1e-4, "distanceMovedPoints");
  approx(act.distanceMovedR, 1.0, 1e-4, "distanceMovedR");
  approx(act.withoutActionResultR, -1.0, 1e-4, "withoutActionResultR");
  approx(act.valueR, 1.0, 1e-4, "valueR");
  approx(tl.untouchedR, -1.0, 1e-4, "untouchedR");
});

test("Hand-checked Trade 2 (Short): Partial (-1.00R) + Widened SL (+2.00R) with exact counterfactuals", () => {
  // Short 2 @ 200, initial SL 210 (10 pts = $200 risk at $10/pt), TP 170 (+3R)
  // Partial 1 @ 190 (+$100 = +0.5R), widen SL 210 -> 215, price spikes 212 then drops to TP 170 (+$300)
  // Actual net = +$400 = +2.00R
  const trade: MathEdgeTrade = {
    id: "hc-2",
    source: "live",
    date: "2026-06-15",
    entryTimeMs: T0,
    exitTimeMs: T0 + 300_000,
    entryHourNy: 10,
    instrument: "MES",
    direction: "short",
    setup: "VWAP Reject",
    entryPrice: 200,
    exitPrice: 170,
    initialSl: 210,
    initialTp: 170,
    initialSlAddedAtMs: null,
    quantity: 2,
    pointValue: 10,
    tickSize: 0.25,
    fees: 0,
    netPnl: 400,
    initialRiskMoney: 200,
    initialRiskPoints: 10,
    r: 2.0,
    mfePoints: 30,
    maePoints: 12,
    mfeR: 3.0,
    maeR: 1.2,
    pricePath: [
      { t: T0, p: 200 },
      { t: T0 + 60_000, p: 190 },  // Partial 1 @ 190 (+1R)
      { t: T0 + 120_000, p: 208 }, // Widen SL 210 -> 215
      { t: T0 + 180_000, p: 212 }, // Would have stopped old SL 210!
      { t: T0 + 300_000, p: 170 }, // Hits TP 170
    ],
    actions: [
      {
        id: "hc-2-p1",
        kind: "partial",
        tsMs: T0 + 60_000,
        oldPrice: null,
        newPrice: 190,
        price: 190,
        qty: 1,
        marketPrice: 190,
        sizeLeft: 1,
        partialNumber: 1,
      },
      {
        id: "hc-2-sl1",
        kind: "sl",
        tsMs: T0 + 120_000,
        oldPrice: 210,
        newPrice: 215,
        marketPrice: 208,
        sizeLeft: 1,
      },
    ],
    hasExtensionTelemetry: true,
  };

  const tl = evaluateTradeDecisions(trade);
  assert.equal(tl.actions.length, 2);

  // Action 1: Partial 1 @ 190 -> without partial, all 2 contracts hit TP 170 = +3.00R -> value = 2.0 - 3.0 = -1.00R
  const p1 = tl.actions[0];
  assert.equal(p1.type, "partial");
  assert.equal(p1.status, "resolved");
  approx(tl.firstPartialR, 1.0, 1e-4, "firstPartialR");
  approx(p1.withoutActionResultR, 3.0, 1e-4, "withoutPartialR");
  approx(p1.valueR, -1.0, 1e-4, "partialValueR");

  // Action 2: Widen SL 210 -> 215 -> without widening (keeping partial), hits old SL 210 at 212 = (+100 - 100)/200 = 0.00R -> value = +2.00R
  const sl1 = tl.actions[1];
  assert.equal(sl1.type, "sl_widened");
  assert.equal(sl1.status, "resolved");
  approx(sl1.withoutActionResultR, 0.0, 1e-4, "withoutWidenR");
  approx(sl1.valueR, 2.0, 1e-4, "widenValueR");
});

test("Hand-checked Trade 3: Same-candle SL+TP tie counts SL; unfinished path marks unresolved", () => {
  // 3A: Same-candle SL+TP tie -> SL wins
  const tieTrade: MathEdgeTrade = {
    id: "hc-3a",
    source: "live",
    date: "2026-06-15",
    entryTimeMs: T0,
    exitTimeMs: T0 + 60_000,
    entryHourNy: 9,
    instrument: "MNQ",
    direction: "long",
    setup: "ORB",
    entryPrice: 100,
    exitPrice: 90,
    initialSl: 90,
    initialTp: 130,
    initialSlAddedAtMs: null,
    quantity: 1,
    pointValue: 10,
    tickSize: 0.25,
    fees: 0,
    netPnl: -100,
    initialRiskMoney: 100,
    initialRiskPoints: 10,
    r: -1,
    mfePoints: 35,
    maePoints: 12,
    mfeR: 3.5,
    maeR: 1.2,
    pricePath: [
      { t: T0, p: 100 },
      { t: T0 + 60_000, p: 110, low: 88, high: 135, close: 110 },
    ],
    actions: [],
    hasExtensionTelemetry: true,
  };
  const tieReplay = replayPricePath(tieTrade, []);
  assert.equal(tieReplay.status, "resolved");
  assert.equal(tieReplay.exitReason, "SL");
  approx(tieReplay.resultR, -1.0, 1e-4, "same-candle tie SL wins");

  // 3B: Path ends at 96 after BE stop-out -> counterfactual without BE never hits 90 or 130 => unresolved!
  const unresTrade: MathEdgeTrade = {
    ...tieTrade,
    id: "hc-3b",
    exitPrice: 100,
    netPnl: 0,
    r: 0,
    pricePath: [
      { t: T0, p: 100 },
      { t: T0 + 30_000, p: 110 },
      { t: T0 + 60_000, p: 100 },
      { t: T0 + 90_000, p: 96 },
    ],
    actions: [
      {
        id: "hc-3b-sl1",
        kind: "sl",
        tsMs: T0 + 30_000,
        oldPrice: 90,
        newPrice: 100,
        marketPrice: 110,
        sizeLeft: 1,
      },
    ],
  };
  const tl = evaluateTradeDecisions(unresTrade);
  assert.equal(tl.actions[0].status, "unresolved");
  assert.equal(tl.actions[0].valueR, null);
});

test("SL classification covers all 4 categories for both longs and shorts", () => {
  // Long (entry 100, initial SL 90, tick 0.25)
  assert.equal(
    classifySlChange({ direction: "long", avgEntry: 100, oldSl: 90, newSl: 85, fees: 0, qty: 1, pointValue: 1, tickSize: 0.25 }),
    "sl_widened"
  );
  assert.equal(
    classifySlChange({ direction: "long", avgEntry: 100, oldSl: 90, newSl: 95, fees: 0, qty: 1, pointValue: 1, tickSize: 0.25 }),
    "sl_tightened_below_be"
  );
  assert.equal(
    classifySlChange({ direction: "long", avgEntry: 100, oldSl: 95, newSl: 100.25, fees: 0, qty: 1, pointValue: 1, tickSize: 0.25 }),
    "sl_breakeven"
  );
  assert.equal(
    classifySlChange({ direction: "long", avgEntry: 100, oldSl: 100, newSl: 108, fees: 0, qty: 1, pointValue: 1, tickSize: 0.25 }),
    "sl_locked_profit"
  );

  // Short (entry 100, initial SL 110, tick 0.25)
  assert.equal(
    classifySlChange({ direction: "short", avgEntry: 100, oldSl: 110, newSl: 115, fees: 0, qty: 1, pointValue: 1, tickSize: 0.25 }),
    "sl_widened"
  );
  assert.equal(
    classifySlChange({ direction: "short", avgEntry: 100, oldSl: 110, newSl: 105, fees: 0, qty: 1, pointValue: 1, tickSize: 0.25 }),
    "sl_tightened_below_be"
  );
  assert.equal(
    classifySlChange({ direction: "short", avgEntry: 100, oldSl: 105, newSl: 99.75, fees: 0, qty: 1, pointValue: 1, tickSize: 0.25 }),
    "sl_breakeven"
  );
  assert.equal(
    classifySlChange({ direction: "short", avgEntry: 100, oldSl: 100, newSl: 92, fees: 0, qty: 1, pointValue: 1, tickSize: 0.25 }),
    "sl_locked_profit"
  );
});

// =========================================================================
// 2. 10-TRADE HAND-CHECKED MATH EDGE FORMULAS
// =========================================================================

test("10-trade hand-checked Math Edge formulas across Levels 1–5 (Basics, Statistics + Kurtosis, Probability, Risk, Robustness)", () => {
  const rs = [2, -1, 1.5, -1, 3, -1, 0.5, 2, -1, 1];
  const stats = computeCoreStats(rs);
  assert.equal(stats.n, 10);
  // Level 1: Basics
  approx(stats.expectancy, 0.6, 1e-6, "expectancy");
  approx(stats.median, 0.75, 1e-6, "median");
  const expectedVar = 20.9 / 9; // 2.322222...
  const expectedSd = Math.sqrt(expectedVar); // 1.5238839...
  const expectedSe = expectedSd / Math.sqrt(10); // 0.4818944...
  approx(stats.variance, expectedVar, 1e-6, "variance");
  approx(stats.sd, expectedSd, 1e-6, "sd");
  approx(stats.winRate, 0.6, 1e-6, "winRate");
  approx(stats.avgWinR, 10 / 6, 1e-6, "avgWinR");
  approx(stats.avgLossR, 1.0, 1e-6, "avgLossR");
  approx(stats.payoffRatio, 10 / 6, 1e-6, "payoffRatio");
  approx(stats.profitFactor, 2.5, 1e-6, "profitFactor");
  approx(stats.breakevenWinRate, 1 / (10 / 6 + 1), 1e-6, "breakevenWinRate"); // 0.375

  // Level 2: Statistics (SE, t-stat, skew, excess kurtosis, Sharpe, Sortino, SQN)
  approx(stats.se, expectedSe, 1e-6, "se");
  approx(stats.tStat, 0.6 / expectedSe, 1e-5, "tStat");
  approx(stats.sqn, (0.6 / expectedSd) * Math.sqrt(10), 1e-5, "sqn");
  approx(stats.sharpe, 0.6 / expectedSd, 1e-5, "sharpe");
  // Downside SD = sqrt(((-1)^2 * 4) / 10) = sqrt(0.4) = 0.63245553
  approx(stats.sortino, 0.6 / Math.sqrt(0.4), 1e-5, "sortino");
  assert.ok(stats.skew != null && Number.isFinite(stats.skew), "skew finite");
  assert.ok(stats.kurtosis != null && Number.isFinite(stats.kurtosis), "excess kurtosis finite");
  // Verify exact Fisher-Pearson g2 excess kurtosis formula on rs
  const m4 = rs.reduce((acc, x) => acc + Math.pow((x - 0.6) / expectedSd, 4), 0);
  const expectedKurt = ((10 * 11) / (9 * 8 * 7)) * m4 - (3 * 9 * 9) / (8 * 7);
  approx(stats.kurtosis, expectedKurt, 1e-5, "excess kurtosis");

  // Level 3: Win rate Wilson + Beta
  const wr = computeWinRateAnalysis(stats.wins, stats.losses, stats.avgWinR, stats.avgLossR);
  approx(wr.observed, 0.6, 1e-6, "winRate");
  approx(wr.breakevenRate, 0.375, 1e-6, "breakevenRate");
  assert.ok(wr.wilsonLow! > 0.25 && wr.wilsonHigh! < 0.9, "Wilson 95% CI reasonable");
  assert.ok(wr.probBeatsBreakeven! > 0.85, "P(WR > 37.5%) should be high");

  // Full 10-trade report check (Level 3 bootstrap determinism, Level 4 Risk, Level 5 Robustness)
  const trades: MathEdgeTrade[] = rs.map((r, i) => ({
    id: `hc10-${i}`,
    source: "live",
    date: `2026-06-${String(10 + Math.floor(i / 2)).padStart(2, "0")}`,
    entryTimeMs: T0 + i * 3600_000,
    exitTimeMs: T0 + i * 3600_000 + 600_000,
    entryHourNy: 10,
    instrument: "MNQ",
    direction: i % 2 === 0 ? "long" : "short",
    setup: "ORB",
    entryPrice: 100,
    exitPrice: 100 + r * 10,
    initialSl: 90,
    initialTp: 120,
    initialSlAddedAtMs: null,
    quantity: 1,
    pointValue: 10,
    tickSize: 0.25,
    fees: 0,
    netPnl: r * 100,
    initialRiskMoney: 100,
    initialRiskPoints: 10,
    r,
    mfePoints: null,
    maePoints: null,
    mfeR: null,
    maeR: null,
    pricePath: [],
    actions: [],
    hasExtensionTelemetry: true,
  }));

  const repA = buildMathEdgeReport(trades, { source: "live", sourceLabel: "Live", firmMaxDrawdown: 500, firmTrailing: true });
  const repB = buildMathEdgeReport(trades, { source: "live", sourceLabel: "Live", firmMaxDrawdown: 500, firmTrailing: true });
  assert.equal(repA.bootstrap.iterations, 10_000);
  assert.equal(repA.bootstrap.ciLow, repB.bootstrap.ciLow, "Seeded bootstrap must be deterministic");
  assert.equal(repA.bootstrap.ciHigh, repB.bootstrap.ciHigh);
  assert.equal(repA.risk.maxDrawdownR, 1.0, "Max DD across [2,-1,1.5,-1,3,-1,0.5,2,-1,1] is 1.0R");
  assert.equal(repA.risk.maxLosingStreak, 1);
  // First 70% = first 7 trades [2,-1,1.5,-1,3,-1,0.5] sum=4.0, mean=4/7; Last 30% = [2,-1,1] sum=2.0, mean=2/3
  approx(repA.robustness.first70Expectancy, 4 / 7, 1e-6, "first70Expectancy");
  approx(repA.robustness.last30Expectancy, 2 / 3, 1e-6, "last30Expectancy");
  // Without best 5% (1 trade = 3R removed): sum=3.0 over 9 trades = 1/3
  approx(repA.robustness.withoutTop5Expectancy, 1 / 3, 1e-6, "withoutTop5Expectancy");
  assert.equal(repA.score.status, "locked", "10 trades must be locked (<30)");
});

// =========================================================================
// 3. EDGE CASES: 0 TRADES, 1 TRADE, ALL WINS, ALL LOSSES, SCORE GATING, POST-EXIT
// =========================================================================

test("Zero trades and 1 trade: clean locked state with zero NaNs", () => {
  const rep0 = buildMathEdgeReport([], { source: "live", sourceLabel: "Live (Extension)" });
  assert.equal(rep0.coreStats.n, 0);
  assert.equal(rep0.coreStats.expectancy, null);
  assert.equal(rep0.coreStats.kurtosis, null);
  assert.equal(rep0.score.status, "locked");
  assert.equal(rep0.score.score, null);
  assert.equal(rep0.execution.locked, true);
  assert.equal(rep0.decisionEdge.byType.every((d) => d.status === "too_early"), true);

  const oneTrade: MathEdgeTrade = {
    id: "single-1",
    source: "live",
    date: "2026-06-15",
    entryTimeMs: T0,
    exitTimeMs: T0 + 60_000,
    entryHourNy: 9,
    instrument: "MNQ",
    direction: "long",
    setup: "ORB",
    entryPrice: 100,
    exitPrice: 120,
    initialSl: 90,
    initialTp: 120,
    initialSlAddedAtMs: null,
    quantity: 1,
    pointValue: 10,
    tickSize: 0.25,
    fees: 0,
    netPnl: 200,
    initialRiskMoney: 100,
    initialRiskPoints: 10,
    r: 2.0,
    mfePoints: 20,
    maePoints: 2,
    mfeR: 2.0,
    maeR: 0.2,
    pricePath: [],
    actions: [],
    hasExtensionTelemetry: true,
  };
  const rep1 = buildMathEdgeReport([oneTrade], { source: "live", sourceLabel: "Live" });
  assert.equal(rep1.coreStats.n, 1);
  approx(rep1.coreStats.expectancy, 2.0, 1e-6, "1-trade expectancy");
  assert.equal(rep1.coreStats.variance, null, "1-trade variance is null");
  assert.equal(rep1.coreStats.sd, null, "1-trade SD is null");
  assert.equal(rep1.coreStats.skew, null, "1-trade skew is null");
  assert.equal(rep1.coreStats.kurtosis, null, "1-trade kurtosis is null");
  assert.equal(rep1.coreStats.sqn, null, "1-trade SQN is null");
  assert.equal(rep1.score.status, "locked");
});

test("Post-exit tracking summary aggregates BE saved vs cost, stop-outs -> TP, extra room, and money left", () => {
  const mkPeTrade = (id: string, exitType: "breakeven" | "original_sl" | "manual", sd: Record<string, unknown>): MathEdgeTrade => ({
    id,
    source: "live",
    date: "2026-06-15",
    entryTimeMs: T0,
    exitTimeMs: T0 + 60_000,
    entryHourNy: 10,
    instrument: "MNQ",
    direction: "long",
    setup: "ORB",
    entryPrice: 100,
    exitPrice: 100,
    initialSl: 90,
    initialTp: 120,
    initialSlAddedAtMs: null,
    quantity: 1,
    pointValue: 10,
    tickSize: 0.25,
    fees: 0,
    netPnl: 0,
    initialRiskMoney: 100,
    initialRiskPoints: 10,
    r: 0,
    mfePoints: null,
    maePoints: null,
    mfeR: null,
    maeR: null,
    pricePath: [],
    actions: [],
    hasExtensionTelemetry: true,
    postExitTracking: {
      status: "complete",
      sameDayStatus: "complete",
      nextDayStatus: "complete",
      startedAtMs: T0 + 60_000,
      updatedAtMs: T0 + 120_000,
      exitType,
      originalSl: 90,
      originalTp: 120,
      main: {
        legId: `${id}-main`,
        exitType,
        isPartial: false,
        partialIndex: null,
        qty: 1,
        exitPrice: 100,
        exitR: 0,
        exitTimeMs: T0 + 60_000,
        originalSl: 90,
        originalTp: 120,
        sameDay: {
          status: "complete",
          firstHit: "original_sl",
          hitPrice: 90,
          hitAtMs: T0 + 120_000,
          timeToOutcomeMs: 60_000,
          wentOnToTp: null,
          maxPastStopPoints: 0,
          maxPastStopR: null,
          survivingStopSizeR: null,
          breakevenVerdict: null,
          breakevenDeltaR: null,
          maxFavorableAfterExitPoints: 0,
          maxFavorableAfterExitR: null,
          worstPullbackBeforePeakPoints: 0,
          worstPullbackBeforePeakR: null,
          endClosePrice: 90,
          endCloseR: -1,
          untouchedResultR: -1,
          finestResolution: "1m",
          ...sd,
        },
        nextDay: {
          status: "complete",
          firstHit: "neither",
          hitPrice: null,
          hitAtMs: null,
          timeToOutcomeMs: null,
          wentOnToTp: null,
          maxPastStopPoints: 0,
          maxPastStopR: null,
          survivingStopSizeR: null,
          breakevenVerdict: null,
          breakevenDeltaR: null,
          maxFavorableAfterExitPoints: 0,
          maxFavorableAfterExitR: null,
          worstPullbackBeforePeakPoints: 0,
          worstPullbackBeforePeakR: null,
          endClosePrice: null,
          endCloseR: null,
          untouchedResultR: null,
          finestResolution: "1m",
        },
      },
      partials: [],
      firstHit: "original_sl",
      timeToOutcomeMs: 60_000,
      untouchedResultR: -1,
    },
  });

  const rep = buildMathEdgeReport(
    [
      mkPeTrade("pe-1", "breakeven", { breakevenVerdict: "saved_loss", breakevenDeltaR: 1.0 }),
      mkPeTrade("pe-2", "original_sl", { firstHit: "original_tp", wentOnToTp: true, maxPastStopR: 0.35 }),
      mkPeTrade("pe-3", "manual", { firstHit: "original_tp", maxFavorableAfterExitR: 1.4 }),
    ],
    { source: "live", sourceLabel: "Live" }
  );

  const pe = rep.decisionEdge.postExit;
  assert.equal(pe.trackedCount, 3);
  assert.equal(pe.breakevenSavedCount, 1);
  approx(pe.breakevenNetDeltaR, 1.0, 1e-6, "breakevenNetDeltaR");
  assert.equal(pe.stopOutsTotal, 1);
  assert.equal(pe.stopOutsHitTpCount, 1);
  approx(pe.extraStopRoomP50R, 0.35, 1e-6, "extraStopRoomP50R");
  approx(pe.avgMoneyLeftR, 1.4, 1e-6, "avgMoneyLeftR");
});

test("All wins & All losses edge cases + Score cap at 30 when expectancy <= 0", () => {
  const allWins = computeCoreStats([1.5, 2.0, 1.0, 2.5]);
  assert.equal(allWins.profitFactor, Infinity);
  assert.equal(allWins.losses, 0);
  assert.equal(allWins.sortino, null);

  const allLosses = computeCoreStats([-1, -1, -0.5, -1]);
  assert.equal(allLosses.profitFactor, 0);
  assert.equal(allLosses.wins, 0);
  assert.ok(allLosses.expectancy! < 0);

  // Score capped at 30 if expectancy <= 0 even with n=50
  const negScore = computeMathEdgeScore({
    n: 50,
    expectancy: -0.1,
    probAboveZero: 0.9,
    sqn: 2,
    riskOfRuin: 0,
    first70Expectancy: 0.5,
    last30Expectancy: 0.5,
    withoutTop5Expectancy: 0.5,
  });
  assert.equal(negScore.cappedAt30, true);
  assert.ok(negScore.score! <= 30, `Expected <= 30, got ${negScore.score}`);
  assert.equal(negScore.status, "provisional");

  // Locked under 30 trades
  const lockedScore = computeMathEdgeScore({
    n: 29,
    expectancy: 0.8,
    probAboveZero: 0.98,
    sqn: 3,
    riskOfRuin: 0,
    first70Expectancy: 0.8,
    last30Expectancy: 0.8,
    withoutTop5Expectancy: 0.7,
  });
  assert.equal(lockedScore.status, "locked");
  assert.equal(lockedScore.score, null);
});

test("Selection-bias warning flags when excluded trades without R differ materially from included", () => {
  const mk = (i: number, hasR: boolean, pnl: number): MathEdgeTrade => ({
    id: `sb-${i}`,
    source: "live",
    date: "2026-06-15",
    entryTimeMs: T0 + i * 60_000,
    exitTimeMs: T0 + (i + 1) * 60_000,
    entryHourNy: 9,
    instrument: "MNQ",
    direction: "long",
    setup: "ORB",
    entryPrice: 100,
    exitPrice: 100 + pnl / 10,
    initialSl: hasR ? 90 : null,
    initialTp: 120,
    initialSlAddedAtMs: null,
    quantity: 1,
    pointValue: 10,
    tickSize: 0.25,
    fees: 0,
    netPnl: pnl,
    initialRiskMoney: hasR ? 100 : null,
    initialRiskPoints: hasR ? 10 : null,
    r: hasR ? pnl / 100 : null,
    mfePoints: null,
    maePoints: null,
    mfeR: null,
    maeR: null,
    pricePath: [],
    actions: [],
    hasExtensionTelemetry: true,
  });

  // 5 included winners, 5 excluded losers
  const trades = [
    mk(1, true, 200),
    mk(2, true, 150),
    mk(3, true, 180),
    mk(4, true, 120),
    mk(5, true, -50),
    mk(6, false, -200),
    mk(7, false, -180),
    mk(8, false, -150),
    mk(9, false, -120),
    mk(10, false, -100),
  ];

  const report = buildMathEdgeReport(trades, { source: "live", sourceLabel: "Live (Extension)" });
  assert.equal(report.coverage.withR, 5);
  assert.equal(report.coverage.excludedWithoutR, 5);
  assert.equal(report.coverage.selectionBias.flagged, true);
  assert.ok(report.coverage.selectionBias.warning?.includes("may be biased"));
});

// =========================================================================
// 4. ADVANCED MATHEMATICS (PAPER-VERIFIED + NULL & KNOWN-EDGE SIMULATIONS)
// =========================================================================

import {
  ANYTIME_R_MAX,
  ANYTIME_R_MIN,
  benjaminiHochberg,
  computeAnytimeValidBetting,
  computeHierarchicalSetupShrinkage,
  computePBO,
  computePortfolioPosteriorExpectancy,
  computeRiskConstrainedKellyAndCVaR,
  computeSharpeInference,
  computeUpgradedMathEdgeScore,
  createSeededRng,
  detectChangepointBOCPD,
  stationaryBootstrap,
} from "../src/lib/math-edge";

test("PSR, DSR, MinTRL (Bailey & López de Prado): trial deflation lowers DSR and MinTRL scales", () => {
  const rng = createSeededRng(42);
  const rs = Array.from({ length: 80 }, () => (rng() < 0.52 ? 1.65 : -1.0));
  const singleTrial = computeSharpeInference(rs, { trialsCounted: 1 });
  const manyTrials = computeSharpeInference(rs, {
    trialsCounted: 24,
    trialSharpes: Array.from({ length: 24 }, (_, k) => (k - 12) * 0.04),
  });
  assert.ok(singleTrial.psr != null && singleTrial.dsr != null);
  approx(singleTrial.psr, singleTrial.dsr, 1e-6, "DSR === PSR when trialsCounted=1");
  assert.ok(manyTrials.sr0Benchmark! > 0, "Expected max null Sharpe SR0 > 0 for N=24");
  assert.ok(manyTrials.dsr! < singleTrial.dsr!, "DSR must strictly deflate as trials increase");
  assert.ok(singleTrial.minTrackRecordLength != null && singleTrial.minTrackRecordLength > 0);
  assert.ok(singleTrial.psr! < 1 && manyTrials.dsr! < 1, "Probabilities never round to 1.0");
});

test("PBO (CSCV — Bailey et al.): high PBO on pure noise rules, low PBO on a true dominant rule", () => {
  const rng = createSeededRng(77);
  const noiseMatrix = Array.from({ length: 48 }, () =>
    Array.from({ length: 6 }, () => (rng() < 0.5 ? 1.0 : -1.0)),
  );
  const pboNoise = computePBO(noiseMatrix, 8);
  assert.equal(pboNoise.splitsEvaluated, 70);
  assert.ok(pboNoise.pbo! >= 0.35, `Expected high PBO on pure noise, got ${pboNoise.pbo}`);

  const realMatrix = Array.from({ length: 48 }, () => [
    rng() < 0.72 ? 1.8 : -0.8,
    ...Array.from({ length: 5 }, () => (rng() < 0.5 ? 1.0 : -1.0)),
  ]);
  const pboReal = computePBO(realMatrix, 8);
  assert.ok(pboReal.pbo! <= 0.1, `Expected low PBO on dominant rule, got ${pboReal.pbo}`);
});

test("Stationary Bootstrap (Politis & Romano): deterministic, valid CI, never rounds to 100%", () => {
  const rng = createSeededRng(99);
  const rs = Array.from({ length: 100 }, () => (rng() < 0.62 ? 1.5 : -1.0));
  const b1 = stationaryBootstrap(rs, { iterations: 2000, seed: 1234 });
  const b2 = stationaryBootstrap(rs, { iterations: 2000, seed: 1234 });
  assert.equal(b1.ciLow, b2.ciLow);
  assert.equal(b1.ciHigh, b2.ciHigh);
  assert.ok(b1.ciLow! > 0, "Positive edge should have CI low > 0");
  assert.ok(b1.probAboveZero! > 0.95 && b1.probAboveZero! < 1.0, "Never equals 1.0");
});

test("Anytime-Valid Betting CS & E-Value (Waudby-Smith & Ramdas): R bounds, null FPR <= 5%, known-edge power", () => {
  const clipped = computeAnytimeValidBetting([-5.0, 12.0, 1.0, -1.0]);
  assert.deepEqual(clipped.rBounds, { min: ANYTIME_R_MIN, max: ANYTIME_R_MAX });
  assert.equal(clipped.clippedCount, 2);

  const rng = createSeededRng(2026);
  const trials = 300;
  let falsePositives = 0;
  for (let s = 0; s < trials; s++) {
    const seq = Array.from({ length: 120 }, () => (rng() < 0.5 ? 1.0 : -1.0));
    const res = computeAnytimeValidBetting(seq, { alpha: 0.05 });
    if (res.edgeIsReal) falsePositives += 1;
  }
  const fpr = falsePositives / trials;
  console.log(`      [Sim] Anytime-valid null FPR across ${trials} zero-edge paths: ${(fpr * 100).toFixed(2)}% (alpha=5%)`);
  assert.ok(fpr <= 0.06, `Anytime-valid null FPR must be <= ~0.05, got ${(fpr * 100).toFixed(2)}%`);

  const edgeSeq = Array.from({ length: 120 }, () => (rng() < 0.62 ? 1.5 : -1.0));
  const edgeRes = computeAnytimeValidBetting(edgeSeq, { alpha: 0.05 });
  assert.equal(edgeRes.edgeIsReal, true, "Known strong edge must trigger edgeIsReal");
  assert.ok(edgeRes.lowerBoundR! > 0, `Expected anytime lower bound > 0, got ${edgeRes.lowerBoundR}`);
  assert.ok(edgeRes.maxEValue >= 20, `Expected maxEValue >= 20, got ${edgeRes.maxEValue}`);
});

test("Bayesian Hierarchical Shrinkage: small cells shrink, NO significance on 5 trades (<20 gate)", () => {
  const cells = [
    { setup: "ORB", timeBucket: "NY Open", side: "long" as const, rs: [2, 2, 2, 2, 2] },
    {
      setup: "FVG",
      timeBucket: "NY Open",
      side: "long" as const,
      rs: Array.from({ length: 30 }, (_, i) => (i % 3 === 0 ? -1.0 : 2.0)),
    },
    {
      setup: "VWAP",
      timeBucket: "NY Mid",
      side: "short" as const,
      rs: Array.from({ length: 25 }, (_, i) => (i % 2 === 0 ? 1.0 : -1.0)),
    },
  ];
  const out = computeHierarchicalSetupShrinkage(cells, 0.3, 1.5, benjaminiHochberg);
  const orb = out.find((c) => c.setup === "ORB")!;
  const fvg = out.find((c) => c.setup === "FVG")!;

  assert.equal(orb.lowSample, true, "n=5 must be lowSample");
  assert.equal(orb.pValue, null, "n=5 must not compute significance p-value");
  assert.equal(orb.significant, false, "NO significance on 5 trades");
  assert.ok(orb.shrunkExpectancy < orb.rawExpectancy, "Small cell must shrink toward grand mean");

  assert.equal(fvg.lowSample, false, "n=30 is not lowSample");
  assert.ok(fvg.posteriorLower95 > 0, "Strong n=30 cell has positive posterior lower bound");
  assert.equal(fvg.significant, true, "Strong n=30 cell earns star");
});

test("Changepoint Detection (Adams & MacKay BOCPD): stable edge vs. abrupt edge decay", () => {
  const rng = createSeededRng(31415);
  const stable = Array.from({ length: 90 }, () => (rng() < 0.6 ? 1.5 : -1.0));
  const cpStable = detectChangepointBOCPD(stable);
  assert.equal(cpStable.edgeDecayDetected, false, "Stable edge should not flag decay");
  assert.ok(cpStable.stabilityScore >= 0.75, `Expected high stabilityScore, got ${cpStable.stabilityScore}`);

  const decayed = [
    ...Array.from({ length: 60 }, () => (rng() < 0.72 ? 1.5 : -1.0)),
    ...Array.from({ length: 30 }, () => (rng() < 0.15 ? 1.0 : -0.9)),
  ];
  const cpDecayed = detectChangepointBOCPD(decayed);
  assert.equal(cpDecayed.edgeDecayDetected, true, "Abrupt edge decay must be detected");
  assert.ok(cpDecayed.decayProb >= 0.45, `Expected high decayProb, got ${cpDecayed.decayProb}`);
  assert.ok(cpDecayed.stabilityScore < cpStable.stabilityScore, "Decayed series must have lower stability");
});

test("Risk-Constrained Kelly & CVaR (Busseti, Ryu, Boyd): zero on no edge, <= unconstrained, dollars of DD room", () => {
  const noEdge = computeRiskConstrainedKellyAndCVaR([-1, 0.5, -1, 0.8, -1, 0.7], {
    cautiousEdgeR: -0.2,
    remainingDrawdownRoomDollars: 2000,
  });
  assert.equal(noEdge.constrainedFraction, 0, "Zero Kelly when no edge");
  assert.equal(noEdge.safeRiskDollars, 0);

  const rng = createSeededRng(88);
  const strong = Array.from({ length: 100 }, () => (rng() < 0.62 ? 1.8 : -1.0));
  const rk = computeRiskConstrainedKellyAndCVaR(strong, {
    cautiousEdgeR: 0.35,
    remainingDrawdownRoomDollars: 2000,
  });
  assert.ok(rk.constrainedFraction > 0, "Positive constrained Kelly on strong edge");
  assert.ok(rk.constrainedFraction <= rk.unconstrainedFraction + 1e-6, "Constrained <= unconstrained Kelly");
  approx(rk.cvar95R, 1.0, 1e-4, "CVaR95 on clean -1R stops is 1.0R");
  approx(rk.safeRiskDollars, rk.constrainedFraction * 2000, 1e-4, "Safe risk in dollars of DD room");
  approx(rk.cvar95Dollars, rk.cvar95R! * rk.safeRiskDollars!, 1e-4, "CVaR in dollars");
});

test("Upgraded Score (30/25/20/15/10), Sample data never says 'verified', and Old vs New comparison", () => {
  const sampleScore = computeUpgradedMathEdgeScore({
    n: 138,
    expectancy: 0.4,
    dsr: 0.96,
    posteriorLower95R: 0.18,
    riskOfRuin: 0.08,
    first70Expectancy: 0.35,
    last30Expectancy: 0.45,
    changepointStability: 0.95,
    cvar95R: 1.05,
    anytimeEdgeIsReal: true,
    isSample: true,
    oldScore: 88,
  });
  assert.equal(sampleScore.edgeIsReal, false, "Sample data cannot claim edgeIsReal");
  assert.ok(!sampleScore.verdict.toLowerCase().includes("verified"), "Sample verdict must never say verified");
  assert.equal(sampleScore.oldScore, 88);

  const unprovenLive = computeUpgradedMathEdgeScore({
    n: 110,
    expectancy: 0.25,
    dsr: 0.88,
    posteriorLower95R: 0.1,
    riskOfRuin: 0.05,
    first70Expectancy: 0.25,
    last30Expectancy: 0.25,
    changepointStability: 0.9,
    cvar95R: 1.0,
    anytimeEdgeIsReal: false,
    isSample: false,
  });
  assert.notEqual(unprovenLive.verdict, "Edge is real");

  const realLive = computeUpgradedMathEdgeScore({
    n: 110,
    expectancy: 0.5,
    dsr: 0.99,
    posteriorLower95R: 0.26,
    riskOfRuin: 0.02,
    first70Expectancy: 0.5,
    last30Expectancy: 0.52,
    changepointStability: 0.98,
    cvar95R: 1.0,
    anytimeEdgeIsReal: true,
    isSample: false,
  });
  assert.equal(realLive.verdict, "Edge is real");
  assert.ok(realLive.score! >= 90, `Expected high score on strong live edge, got ${realLive.score}`);

  const pp = computePortfolioPosteriorExpectancy(Array.from({ length: 50 }, (_, i) => (i % 2 === 0 ? 2.0 : -1.0)));
  assert.ok(pp.posteriorMeanR! > 0 && pp.posteriorLower95R! > 0);
});

console.log(`\nAll Math Edge + Decision Edge tests passed: ${passed}/${passed}`);

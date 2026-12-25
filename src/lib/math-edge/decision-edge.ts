/* ------------------------------------------------------------------ */
/*  Decision Edge — Action Classifier, Counterfactual Replay & Rules   */
/* ------------------------------------------------------------------ */

import {
  DECISION_TYPE_META,
  type BestRuleResult,
  type DecisionActionType,
  type DecisionEdgeReport,
  type DecisionHeatmapCell,
  type DecisionTypeSummary,
  type EvaluatedDecision,
  type MathEdgeTrade,
  type PostExitSummary,
  type PricePoint,
  type RawTradeAction,
  type TradeDecisionTimeline,
} from "./types";
import { bootstrapMeanCI, mean, quantile } from "./stats";

const EPS = 1e-8;
const ALL_DECISION_TYPES: DecisionActionType[] = [
  "sl_widened",
  "sl_tightened_below_be",
  "sl_breakeven",
  "sl_locked_profit",
  "tp_change",
  "partial",
  "add",
];

const R_BUCKETS = ["< 0R", "0–0.5R", "0.5–1R", "1–2R", "2R+"] as const;
const TIME_BUCKETS = ["< 2m", "2–10m", "10–30m", "30m+"] as const;

export function bucketR(r: number | null): string | null {
  if (r == null || !Number.isFinite(r)) return null;
  if (r < 0) return "< 0R";
  if (r < 0.5) return "0–0.5R";
  if (r < 1.0) return "0.5–1R";
  if (r < 2.0) return "1–2R";
  return "2R+";
}

export function bucketTime(ms: number): string {
  const mins = ms / 60_000;
  if (mins < 2) return "< 2m";
  if (mins < 10) return "2–10m";
  if (mins < 30) return "10–30m";
  return "30m+";
}

/**
 * Classify an SL modification for both longs and shorts:
 * - sl_widened (more risk)
 * - sl_tightened_below_be (cutting loss, still on losing side of entry)
 * - sl_breakeven (within fees and a small tolerance)
 * - sl_locked_profit (past breakeven in profit)
 */
export function classifySlChange(params: {
  direction: "long" | "short";
  avgEntry: number;
  oldSl: number | null;
  newSl: number;
  fees: number;
  qty: number;
  pointValue: number;
  tickSize: number;
}): DecisionActionType {
  const sign = params.direction === "long" ? 1 : -1;
  if (params.oldSl != null && (params.newSl - params.oldSl) * sign < -EPS) {
    return "sl_widened";
  }
  const tick = params.tickSize > 0 ? params.tickSize : 0.01;
  const denom = Math.max(EPS, params.qty * params.pointValue);
  const feeCoverPts = params.fees > 0 ? params.fees / denom : 0;
  const beLowTol = Math.max(tick, Math.abs(params.avgEntry) * 1e-5);
  const beHighTol = Math.max(tick, feeCoverPts + tick * 0.5, Math.abs(params.avgEntry) * 1e-5);
  const deltaFromEntry = (params.newSl - params.avgEntry) * sign;

  if (deltaFromEntry < -beLowTol) return "sl_tightened_below_be";
  if (deltaFromEntry <= beHighTol) return "sl_breakeven";
  return "sl_locked_profit";
}

interface ReplayResult {
  status: "resolved" | "unresolved";
  resultR: number | null;
  exitPrice: number | null;
  exitReason?: "SL" | "TP" | "CLOSED";
  reason?: string;
}

/**
 * Deterministic price-path replay engine.
 * - Keeps earlier actions in `scheduledActions`.
 * - If a candle hits BOTH SL and TP, SL wins.
 * - If the path ends before SL or TP is hit (while size remains), returns `unresolved` (never guesses).
 */
export function replayPricePath(
  trade: MathEdgeTrade,
  scheduledActions: RawTradeAction[],
  opts?: { allowTerminalExitForRemaining?: boolean }
): ReplayResult {
  if (trade.initialRiskMoney == null || trade.initialRiskMoney <= EPS) {
    return { status: "unresolved", resultR: null, exitPrice: null, reason: "Missing initial risk" };
  }
  const path: PricePoint[] = trade.pricePath.slice().sort((a, b) => a.t - b.t);
  if (path.length === 0) {
    return { status: "unresolved", resultR: null, exitPrice: null, reason: "No price path recorded" };
  }

  const sign = trade.direction === "long" ? 1 : -1;
  const actions = scheduledActions.slice().sort((a, b) => a.tsMs - b.tsMs);

  let activeSl = trade.initialSl;
  let activeTp = trade.initialTp;
  let avgEntry = trade.entryPrice;
  let remainingQty = trade.quantity;
  let realizedPnl = 0;
  let actionIdx = 0;

  const applyAction = (act: RawTradeAction) => {
    if (act.kind === "sl" && act.newPrice != null) {
      activeSl = act.newPrice;
    } else if (act.kind === "tp" && act.newPrice != null) {
      activeTp = act.newPrice;
    } else if (act.kind === "partial" && act.qty != null && act.qty > 0 && act.price != null) {
      const closeQty = Math.min(remainingQty, act.qty);
      if (closeQty > EPS) {
        realizedPnl += (act.price - avgEntry) * sign * closeQty * trade.pointValue;
        remainingQty = Math.max(0, remainingQty - closeQty);
      }
    } else if (act.kind === "add" && act.qty != null && act.qty > 0 && act.price != null) {
      const totalCost = avgEntry * remainingQty + act.price * act.qty;
      remainingQty += act.qty;
      if (remainingQty > EPS) avgEntry = totalCost / remainingQty;
    }
  };

  for (let i = 0; i < path.length; i++) {
    const pt = path[i];
    if (pt.t < trade.entryTimeMs) continue;

    while (actionIdx < actions.length && actions[actionIdx].tsMs <= pt.t) {
      applyAction(actions[actionIdx]);
      actionIdx++;
    }

    if (remainingQty <= EPS) {
      const netPnl = realizedPnl - trade.fees;
      return {
        status: "resolved",
        resultR: netPnl / trade.initialRiskMoney,
        exitPrice: pt.p,
        exitReason: "CLOSED",
      };
    }

    // Skip entry tick itself before checking SL/TP hit
    if (pt.t <= trade.entryTimeMs && i === 0) continue;

    const hi = pt.high != null ? pt.high : pt.p;
    const lo = pt.low != null ? pt.low : pt.p;

    const hitSl =
      activeSl != null && (trade.direction === "long" ? lo <= activeSl + EPS : hi >= activeSl - EPS);
    const hitTp =
      activeTp != null && (trade.direction === "long" ? hi >= activeTp - EPS : lo <= activeTp + EPS);

    // Rule: if both SL and TP fall in one candle, count SL.
    if (hitSl) {
      const exitPx = activeSl!;
      const remPnl = (exitPx - avgEntry) * sign * remainingQty * trade.pointValue;
      const netPnl = realizedPnl + remPnl - trade.fees;
      return {
        status: "resolved",
        resultR: netPnl / trade.initialRiskMoney,
        exitPrice: exitPx,
        exitReason: "SL",
      };
    }
    if (hitTp) {
      const exitPx = activeTp!;
      const remPnl = (exitPx - avgEntry) * sign * remainingQty * trade.pointValue;
      const netPnl = realizedPnl + remPnl - trade.fees;
      return {
        status: "resolved",
        resultR: netPnl / trade.initialRiskMoney,
        exitPrice: exitPx,
        exitReason: "TP",
      };
    }
  }

  // Apply any trailing actions at/after last path timestamp
  while (actionIdx < actions.length) {
    applyAction(actions[actionIdx]);
    actionIdx++;
  }

  if (remainingQty <= EPS) {
    const netPnl = realizedPnl - trade.fees;
    return {
      status: "resolved",
      resultR: netPnl / trade.initialRiskMoney,
      exitPrice: trade.exitPrice,
      exitReason: "CLOSED",
    };
  }

  // Only used for partials/adds where the remaining position exited at the known final exit price
  if (opts?.allowTerminalExitForRemaining) {
    const remPnl = (trade.exitPrice - avgEntry) * sign * remainingQty * trade.pointValue;
    const netPnl = realizedPnl + remPnl - trade.fees;
    return {
      status: "resolved",
      resultR: netPnl / trade.initialRiskMoney,
      exitPrice: trade.exitPrice,
      exitReason: "CLOSED",
    };
  }

  return {
    status: "unresolved",
    resultR: null,
    exitPrice: null,
    reason: "Price path ended before SL or TP was hit",
  };
}

/** Compute excursions (bestRSoFar, worstRSoFar) up to tsMs directly from pricePath when not pre-stored. */
function excursionsUpTo(trade: MathEdgeTrade, tsMs: number): { bestR: number | null; worstR: number | null; lastPrice: number | null } {
  if (trade.initialRiskPoints == null || trade.initialRiskPoints <= EPS || trade.pricePath.length === 0) {
    return { bestR: null, worstR: null, lastPrice: null };
  }
  const sign = trade.direction === "long" ? 1 : -1;
  let bestPts = 0;
  let worstPts = 0;
  let lastPrice: number | null = null;
  for (const pt of trade.pricePath) {
    if (pt.t > tsMs) break;
    lastPrice = pt.p;
    const hi = pt.high != null ? pt.high : pt.p;
    const lo = pt.low != null ? pt.low : pt.p;
    const fav = Math.max((hi - trade.entryPrice) * sign, (lo - trade.entryPrice) * sign);
    const adv = Math.min((hi - trade.entryPrice) * sign, (lo - trade.entryPrice) * sign);
    if (fav > bestPts) bestPts = fav;
    if (adv < worstPts) worstPts = adv;
  }
  return {
    bestR: bestPts / trade.initialRiskPoints,
    worstR: worstPts / trade.initialRiskPoints,
    lastPrice,
  };
}

/** Evaluate every decision on a single trade and return its timeline + untouched comparison. */
export function evaluateTradeDecisions(trade: MathEdgeTrade): TradeDecisionTimeline {
  const actions = trade.actions.slice().sort((a, b) => a.tsMs - b.tsMs);
  const sign = trade.direction === "long" ? 1 : -1;

  // Compare untouched original SL/TP
  let untouchedR: number | null = null;
  let untouchedStatus: "resolved" | "unresolved" | "no_data" = "no_data";
  if (trade.r != null && trade.pricePath.length > 0 && (trade.initialSl != null || trade.initialTp != null)) {
    const untouched = replayPricePath(trade, []);
    untouchedStatus = untouched.status;
    untouchedR = untouched.resultR;
  }

  let runningSl = trade.initialSl;
  let runningAvgEntry = trade.entryPrice;
  let runningSize = trade.quantity;
  let prevActionTs = trade.entryTimeMs;
  let firstPartialR: number | null = null;
  const evaluated: EvaluatedDecision[] = [];

  for (let i = 0; i < actions.length; i++) {
    const act = actions[i];
    const timeSinceEntryMs =
      act.timeSinceEntryMs != null ? act.timeSinceEntryMs : Math.max(0, act.tsMs - trade.entryTimeMs);
    const timeSinceLastActionMs =
      act.timeSinceLastActionMs != null ? act.timeSinceLastActionMs : Math.max(0, act.tsMs - prevActionTs);
    prevActionTs = act.tsMs;

    const ex = excursionsUpTo(trade, act.tsMs);
    const mktPrice = act.marketPrice ?? act.price ?? ex.lastPrice ?? null;
    const currentR =
      mktPrice != null && trade.initialRiskPoints != null && trade.initialRiskPoints > EPS
        ? ((mktPrice - runningAvgEntry) * sign) / trade.initialRiskPoints
        : null;
    const bestRSoFar = act.bestRSoFar ?? ex.bestR;
    const worstRSoFar = act.worstRSoFar ?? ex.worstR;

    let type: DecisionActionType;
    let distanceMovedPoints: number | null = null;
    let distanceMovedR: number | null = null;
    let pctClosed: number | null = null;
    let partialNumber: number | null = null;

    if (act.kind === "sl") {
      const oldSl = act.oldPrice ?? runningSl;
      const newSl = act.newPrice ?? runningSl ?? trade.entryPrice;
      type = classifySlChange({
        direction: trade.direction,
        avgEntry: runningAvgEntry,
        oldSl,
        newSl,
        fees: trade.fees,
        qty: runningSize,
        pointValue: trade.pointValue,
        tickSize: trade.tickSize,
      });
      if (oldSl != null) {
        distanceMovedPoints = Math.abs(newSl - oldSl);
        distanceMovedR =
          trade.initialRiskPoints != null && trade.initialRiskPoints > EPS
            ? distanceMovedPoints / trade.initialRiskPoints
            : null;
      }
      runningSl = newSl;
    } else if (act.kind === "tp") {
      type = "tp_change";
      if (act.oldPrice != null && act.newPrice != null) {
        distanceMovedPoints = Math.abs(act.newPrice - act.oldPrice);
        distanceMovedR =
          trade.initialRiskPoints != null && trade.initialRiskPoints > EPS
            ? distanceMovedPoints / trade.initialRiskPoints
            : null;
      }
    } else if (act.kind === "partial") {
      type = "partial";
      partialNumber = act.partialNumber ?? evaluated.filter((e) => e.type === "partial").length + 1;
      const qty = act.qty ?? 0;
      pctClosed = trade.quantity > EPS ? (qty / trade.quantity) * 100 : null;
      if (partialNumber === 1 && currentR != null) {
        firstPartialR = currentR;
      }
      runningSize = act.sizeLeft ?? Math.max(0, runningSize - qty);
    } else {
      type = "add";
      const qty = act.qty ?? 0;
      if (qty > 0 && act.price != null) {
        const totalCost = runningAvgEntry * runningSize + act.price * qty;
        runningSize = act.sizeLeft ?? runningSize + qty;
        if (runningSize > EPS) runningAvgEntry = totalCost / runningSize;
      }
    }

    // Counterfactual: replay WITH all actions vs WITHOUT action i (keeping earlier actions 0..i-1)
    let actualResultR: number | null = trade.r;
    let withoutActionResultR: number | null = null;
    let valueR: number | null = null;
    let status: "resolved" | "unresolved" = "unresolved";
    let unresolvedReason: string | undefined;

    if (trade.r == null) {
      unresolvedReason = "Missing initial risk (R unknown)";
    } else if (trade.pricePath.length === 0) {
      unresolvedReason = "No price path recorded";
    } else {
      // Keep earlier actions (0..i-1) and subsequent actions (i+1..end), omitting ONLY action i.
      // For SL/TP moves, omitting action i leaves the previous SL/TP active until any later SL/TP move or exit.
      const withoutThis = actions.filter((_, idx) => idx !== i);
      const allowTerminal = act.kind === "partial" || act.kind === "add";
      const cf = replayPricePath(trade, withoutThis, { allowTerminalExitForRemaining: allowTerminal });
      if (cf.status === "resolved" && cf.resultR != null) {
        withoutActionResultR = cf.resultR;
        valueR = actualResultR! - withoutActionResultR;
        status = "resolved";
      } else {
        unresolvedReason = cf.reason ?? "Path ended before SL or TP hit";
      }
    }

    evaluated.push({
      id: act.id,
      tradeId: trade.id,
      tradeDate: trade.date,
      instrument: trade.instrument,
      direction: trade.direction,
      type,
      tsMs: act.tsMs,
      timeSinceEntryMs,
      timeSinceLastActionMs,
      oldPrice: act.oldPrice,
      newPrice: act.newPrice ?? act.price ?? null,
      qty: act.qty ?? null,
      sizeLeft: act.sizeLeft ?? runningSize,
      pctClosed,
      partialNumber,
      currentR,
      bestRSoFar,
      worstRSoFar,
      distanceMovedPoints,
      distanceMovedR,
      actualResultR,
      withoutActionResultR,
      valueR,
      status,
      unresolvedReason,
    });
  }

  const resolvedVals = evaluated.filter((d) => d.status === "resolved" && d.valueR != null).map((d) => d.valueR!);
  const unresolvedCount = evaluated.length - resolvedVals.length;
  const netDecisionValueR = resolvedVals.length > 0 ? resolvedVals.reduce((s, v) => s + v, 0) : null;

  return {
    tradeId: trade.id,
    date: trade.date,
    instrument: trade.instrument,
    direction: trade.direction,
    actualR: trade.r,
    untouchedR,
    untouchedStatus,
    firstPartialR,
    netDecisionValueR,
    unresolvedCount,
    actions: evaluated,
  };
}

/** Group by current R and time to discover best rules on first 70% of trades and validate on last 30%. */
function findBestRules(
  chronologicalTimelines: TradeDecisionTimeline[]
): BestRuleResult[] {
  const n = chronologicalTimelines.length;
  const splitIdx = Math.floor(n * 0.7);
  const trainSet = new Set(chronologicalTimelines.slice(0, splitIdx).map((t) => t.tradeId));
  const allDecisions = chronologicalTimelines.flatMap((t) => t.actions);

  const evaluateRuleDiscovery = (
    id: BestRuleResult["id"],
    title: string,
    filterFn: (d: EvaluatedDecision) => boolean,
    keyFn: (d: EvaluatedDecision) => string | null
  ): BestRuleResult => {
    const trainBuckets = new Map<string, number[]>();
    const testBuckets = new Map<string, number[]>();

    for (const d of allDecisions) {
      if (d.status !== "resolved" || d.valueR == null || !filterFn(d)) continue;
      const key = keyFn(d);
      if (!key) continue;
      const target = trainSet.has(d.tradeId) ? trainBuckets : testBuckets;
      const arr = target.get(key);
      if (arr) arr.push(d.valueR);
      else target.set(key, [d.valueR]);
    }

    let bestKey: string | null = null;
    let bestTrainMean = -Infinity;
    let bestTrainCount = 0;

    for (const [k, vals] of trainBuckets.entries()) {
      if (vals.length < 3) continue;
      const m = mean(vals)!;
      if (m > bestTrainMean) {
        bestTrainMean = m;
        bestKey = k;
        bestTrainCount = vals.length;
      }
    }

    if (!bestKey) {
      return {
        id,
        title,
        ruleLabel: null,
        status: "insufficient",
        trainCount: 0,
        trainAvgR: null,
        testCount: 0,
        testAvgR: null,
        heldUp: null,
        note: "Need at least 3 resolved cases in one bucket on the first 70% of trades.",
      };
    }

    const testVals = testBuckets.get(bestKey) ?? [];
    const testAvg = mean(testVals);
    const heldUp = testVals.length >= 2 && testAvg != null ? testAvg > 0 : null;

    return {
      id,
      title,
      ruleLabel: bestKey,
      status: "ready",
      trainCount: bestTrainCount,
      trainAvgR: bestTrainMean,
      testCount: testVals.length,
      testAvgR: testAvg,
      heldUp,
      note:
        testVals.length < 2
          ? `Found on first 70% (n=${bestTrainCount}); fewer than 2 matching cases in last 30% to verify.`
          : heldUp
            ? `Held up out-of-sample on last 30% (${testAvg! >= 0 ? "+" : ""}${testAvg!.toFixed(2)}R across ${testVals.length} cases).`
            : `Did not hold up on last 30% (${testAvg! >= 0 ? "+" : ""}${testAvg!.toFixed(2)}R across ${testVals.length} cases).`,
    };
  };

  const pctBucket = (pct: number | null) => {
    if (pct == null) return null;
    if (pct <= 25) return "≤25% size";
    if (pct <= 50) return "26–50% size";
    if (pct <= 75) return "51–75% size";
    return ">75% size";
  };

  return [
    evaluateRuleDiscovery(
      "when_to_tighten",
      "When to tighten SL",
      (d) => d.type === "sl_tightened_below_be",
      (d) => {
        const rb = bucketR(d.currentR);
        return rb ? `${rb} · ${bucketTime(d.timeSinceEntryMs)}` : null;
      }
    ),
    evaluateRuleDiscovery(
      "when_to_breakeven",
      "When to move to breakeven",
      (d) => d.type === "sl_breakeven",
      (d) => {
        const rb = bucketR(d.currentR);
        return rb ? `${rb} · ${bucketTime(d.timeSinceEntryMs)}` : null;
      }
    ),
    evaluateRuleDiscovery(
      "first_partial_size",
      "How much to take at first partial",
      (d) => d.type === "partial" && d.partialNumber === 1,
      (d) => {
        const pb = pctBucket(d.pctClosed);
        const rb = bucketR(d.currentR);
        return pb && rb ? `${pb} at ${rb}` : pb;
      }
    ),
  ];
}

export function computeDecisionEdge(chronologicalTrades: MathEdgeTrade[]): DecisionEdgeReport {
  const timelines = chronologicalTrades.map((t) => evaluateTradeDecisions(t));
  const allDecisions = timelines.flatMap((t) => t.actions);
  const resolved = allDecisions.filter((d) => d.status === "resolved" && d.valueR != null);
  const unresolvedCount = allDecisions.length - resolved.length;
  const tradesEvaluated = timelines.filter((t) => t.actions.length > 0).length;

  const netDecisionValueR =
    resolved.length > 0 ? resolved.reduce((s, d) => s + d.valueR!, 0) : null;

  const headline =
    netDecisionValueR == null
      ? "No resolved in-trade decisions yet"
      : netDecisionValueR >= 0
        ? `Your decisions added +${netDecisionValueR.toFixed(2)} R`
        : `Your decisions cost ${netDecisionValueR.toFixed(2)} R`;

  // Per-type summary (under 30 resolved cases => "Too early")
  const byType: DecisionTypeSummary[] = ALL_DECISION_TYPES.map((type) => {
    const meta = DECISION_TYPE_META[type];
    const items = allDecisions.filter((d) => d.type === type);
    const resItems = items.filter((d) => d.status === "resolved" && d.valueR != null);
    const vals = resItems.map((d) => d.valueR!);
    const ci = bootstrapMeanCI(vals);
    const helpedCount = resItems.filter((d) => d.valueR! > 1e-6).length;
    const lossesSaved = resItems.filter(
      (d) => d.valueR! > 1e-6 && d.withoutActionResultR != null && d.withoutActionResultR < -1e-6
    ).length;
    const winnersCut = resItems.filter(
      (d) => d.valueR! < -1e-6 && d.withoutActionResultR != null && d.withoutActionResultR > 1e-6
    ).length;

    return {
      type,
      label: meta.label,
      shortLabel: meta.shortLabel,
      color: meta.color,
      timesUsed: items.length,
      resolvedCount: resItems.length,
      unresolvedCount: items.length - resItems.length,
      status: resItems.length >= 30 ? "ready" : "too_early",
      avgValueR: ci.mean,
      ciLow: ci.ciLow,
      ciHigh: ci.ciHigh,
      helpedCount,
      helpedRate: resItems.length > 0 ? helpedCount / resItems.length : null,
      lossesSaved,
      winnersCut,
      netEffectR: vals.length > 0 ? vals.reduce((s, v) => s + v, 0) : null,
    };
  });

  // Heatmap of currentR vs timeSinceEntry
  const cellMap = new Map<string, { count: number; values: number[] }>();
  for (const d of allDecisions) {
    const rb = bucketR(d.currentR);
    if (!rb) continue;
    const tb = bucketTime(d.timeSinceEntryMs);
    const k = `${rb}|${tb}`;
    const cell = cellMap.get(k) ?? { count: 0, values: [] };
    cell.count += 1;
    if (d.status === "resolved" && d.valueR != null) cell.values.push(d.valueR);
    cellMap.set(k, cell);
  }

  const cells: DecisionHeatmapCell[] = [];
  for (const rb of R_BUCKETS) {
    for (const tb of TIME_BUCKETS) {
      const c = cellMap.get(`${rb}|${tb}`);
      cells.push({
        rBucket: rb,
        timeBucket: tb,
        count: c?.count ?? 0,
        resolvedCount: c?.values.length ?? 0,
        avgValueR: c && c.values.length > 0 ? mean(c.values) : null,
        netValueR: c && c.values.length > 0 ? c.values.reduce((s, v) => s + v, 0) : null,
      });
    }
  }

  const firstPartials = timelines
    .map((t) => t.firstPartialR)
    .filter((r): r is number => r != null && Number.isFinite(r));

  const postExit = computePostExitSummary(chronologicalTrades);

  return {
    tradesEvaluated,
    totalTrades: chronologicalTrades.length,
    totalDecisions: allDecisions.length,
    resolvedDecisions: resolved.length,
    unresolvedDecisions: unresolvedCount,
    netDecisionValueR,
    headline,
    byType,
    heatmap: {
      rBuckets: [...R_BUCKETS],
      timeBuckets: [...TIME_BUCKETS],
      cells,
    },
    bestRules: findBestRules(timelines),
    timelines: timelines.filter((t) => t.actions.length > 0).reverse(),
    firstPartialAvgR: mean(firstPartials),
    firstPartialCount: firstPartials.length,
    postExit,
  };
}

/** Aggregate post-exit tracking (same-day window) into R metrics with 95% bootstrap CIs. */
export function computePostExitSummary(trades: MathEdgeTrade[]): PostExitSummary {
  let trackedCount = 0;
  let trackingInProgressCount = 0;
  let unresolvedCount = 0;
  let breakevenSavedCount = 0;
  let breakevenCutWinnerCount = 0;
  const breakevenDeltas: number[] = [];
  let stopOutsTotal = 0;
  let stopOutsHitTpCount = 0;
  const extraStopRooms: number[] = [];
  const moneyLeftVals: number[] = [];

  for (const t of trades) {
    const pe = t.postExitTracking;
    if (!pe) continue;
    trackedCount += 1;
    if (pe.status === "tracking" || pe.sameDayStatus === "tracking") {
      trackingInProgressCount += 1;
    }
    const main = pe.main;
    const sd = main?.sameDay;
    if (!main || !sd) continue;

    if (sd.firstHit === "unknown" || sd.breakevenVerdict === "unknown") {
      unresolvedCount += 1;
      continue;
    }

    // Breakeven exits
    if (main.exitType === "breakeven") {
      if (sd.breakevenVerdict === "saved_loss") breakevenSavedCount += 1;
      else if (sd.breakevenVerdict === "cut_winner") breakevenCutWinnerCount += 1;
      if (sd.breakevenDeltaR != null && Number.isFinite(sd.breakevenDeltaR)) {
        breakevenDeltas.push(sd.breakevenDeltaR);
      }
    }

    // Stop-outs (original SL or moved SL)
    if (main.exitType === "original_sl" || main.exitType === "moved_sl") {
      stopOutsTotal += 1;
      if (sd.wentOnToTp === true) {
        stopOutsHitTpCount += 1;
        if (sd.maxPastStopR != null && Number.isFinite(sd.maxPastStopR) && sd.maxPastStopR > 0) {
          extraStopRooms.push(sd.maxPastStopR);
        }
      }
    }

    // Early exits (TP, manual, profit stop)
    if (main.exitType === "tp" || main.exitType === "manual" || main.exitType === "profit_stop") {
      if (sd.maxFavorableAfterExitR != null && Number.isFinite(sd.maxFavorableAfterExitR) && sd.maxFavorableAfterExitR >= 0) {
        moneyLeftVals.push(sd.maxFavorableAfterExitR);
      }
    }
  }

  const beCi = bootstrapMeanCI(breakevenDeltas);
  const mlCi = bootstrapMeanCI(moneyLeftVals);
  extraStopRooms.sort((a, b) => a - b);

  return {
    trackedCount,
    trackingInProgressCount,
    unresolvedCount,
    breakevenCount: breakevenDeltas.length,
    breakevenSavedCount,
    breakevenCutWinnerCount,
    breakevenAvgDeltaR: beCi.mean,
    breakevenCiLow: beCi.ciLow,
    breakevenCiHigh: beCi.ciHigh,
    breakevenNetDeltaR: breakevenDeltas.length > 0 ? breakevenDeltas.reduce((s, v) => s + v, 0) : null,
    stopOutsTotal,
    stopOutsHitTpCount,
    stopOutsHitTpRate: stopOutsTotal > 0 ? stopOutsHitTpCount / stopOutsTotal : null,
    extraStopRoomP50R: extraStopRooms.length > 0 ? quantile(extraStopRooms, 0.5) : null,
    extraStopRoomP75R: extraStopRooms.length > 0 ? quantile(extraStopRooms, 0.75) : null,
    extraStopRoomP95R: extraStopRooms.length > 0 ? quantile(extraStopRooms, 0.95) : null,
    earlyExitCount: moneyLeftVals.length,
    avgMoneyLeftR: mlCi.mean,
    moneyLeftCiLow: mlCi.ciLow,
    moneyLeftCiHigh: mlCi.ciHigh,
  };
}
